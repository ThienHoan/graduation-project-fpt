import { Logger } from "@nestjs/common";
import {
  defaultModelForProvider,
  readAiModel,
  readAiPositiveNumber,
  readAiProviderConfig,
  readAiSecondaryModel,
  readAiSecondaryProviderConfig,
  type AiProviderConfig,
} from "./ai-provider";

/**
 * Gọi chat-completions (kiểu OpenAI) cho các tác vụ text: auto-reply, gợi ý,
 * gợi ý giá.
 *
 * Thứ tự thử được xếp theo "cùng hạng model, khác provider trước":
 *   model chính của provider 1 → model chính provider 2
 *   → model dự phòng provider 1 → ...
 * Nhờ vậy provider chính timeout/503 là nhảy sang provider khác NGAY, không
 * phải chờ thêm một lượt timeout của model dự phòng cùng provider.
 *
 * Xử lý những lỗi hay gặp:
 * - 503/429 do quá tải tạm thời → retry có backoff, rồi chuyển target kế tiếp.
 * - Timeout → bỏ model đang nghẽn, sang target kế tiếp (không retry cùng model).
 * - Provider chính sập hoàn toàn → failover sang provider dự phòng cấp 2
 *   (AI_FALLBACK_*, vd Groq). Text không dùng OpenRouter.
 * - JSON bị cắt vì model tính cả token "thinking" vào max_tokens
 *   (`finish_reason=length`) → thử lại với max_tokens lớn hơn.
 * - `deadlineAt` (epoch ms) chặn toàn bộ chuỗi thử để không vượt ngân sách của
 *   caller (auto-reply/gợi ý), kể cả khi provider treo.
 *
 * Backoff khi gặp 429/5xx đọc `AI_RETRY_BASE_MS` (mặc định 300ms, có jitter và
 * tôn trọng header `Retry-After`).
 */
export type ChatCompletionOptions = {
  systemPrompt: string;
  userMessage: string;
  /** Mặc định đọc AI_MAX_TOKENS, cuối cùng là 2048. */
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  /** Tiền tố log, ví dụ "Pricing AI". */
  label?: string;
  /** Mặc định true — mọi caller hiện tại đều cần JSON. */
  jsonMode?: boolean;
  /** Số lần thử tối đa cho mỗi model (mặc định 2). */
  attempts?: number;
  /**
   * Mốc thời gian tuyệt đối (epoch ms) phải trả lời xong. Khi tới hạn, client
   * dừng retry/failover và trả lỗi cuối thay vì treo thêm.
   */
  deadlineAt?: number;
};

const DEFAULT_MAX_TOKENS = 2048;
const MAX_TOKENS_CEILING = 8192;
const MAX_ATTEMPTS = 2;
// Nghỉ giữa 2 lần thử cùng model khi gặp 429/5xx.
const RETRY_BASE_DELAY_MS = 300;
const RETRY_JITTER_MS = 200;
const RETRY_AFTER_CEILING_MS = 5_000;
// Dưới ngưỡng này thì không đáng mở thêm một request (chưa kịp model trả lời).
const MIN_ATTEMPT_BUDGET_MS = 1_000;
// Ngưỡng tối thiểu để còn thử lại khi provider báo không đủ credit cho max_tokens.
const MIN_MAX_TOKENS = 256;
const logger = new Logger("AiChatClient");

type ProviderPlan = {
  provider: AiProviderConfig;
  host: string;
  models: string[];
};

type AttemptTarget = {
  plan: ProviderPlan;
  model: string;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function safeHostname(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

/**
 * Một số provider trả 402 kèm câu "You requested up to 2048 tokens, but can
 * only afford 1916" khi credit còn ít. Đọc con số đó để hạ max_tokens và thử
 * lại thay vì bỏ luôn provider.
 */
function parseAffordableMaxTokens(text: string): number | null {
  const match = text.match(/can only afford\s+(\d+)/i);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function defaultTimeoutMs(): number {
  return readAiPositiveNumber("AI_TIMEOUT_MS", undefined, 12_000);
}

function retryBaseDelayMs(): number {
  const configured = Number(process.env.AI_RETRY_BASE_MS);
  return Number.isFinite(configured) && configured > 0
    ? Math.min(configured, RETRY_AFTER_CEILING_MS)
    : RETRY_BASE_DELAY_MS;
}

function remainingBudget(deadlineAt?: number): number {
  return deadlineAt ? deadlineAt - Date.now() : Number.POSITIVE_INFINITY;
}

/** Timeout cho lần gọi kế tiếp, không vượt quá ngân sách còn lại. */
function resolveAttemptTimeout(
  timeoutMs: number,
  deadlineAt?: number,
): number | null {
  const remaining = remainingBudget(deadlineAt);
  if (remaining < MIN_ATTEMPT_BUDGET_MS) return null;
  return Math.min(timeoutMs, remaining);
}

function hasBudgetAfter(delayMs: number, deadlineAt?: number): boolean {
  return remainingBudget(deadlineAt) - delayMs >= MIN_ATTEMPT_BUDGET_MS;
}

/**
 * Đọc header `Retry-After` (giây hoặc HTTP date) và trả về ms, có trần để
 * không treo quá lâu. Không có header → backoff mũ + jitter.
 */
function retryDelayMs(
  attempt: number,
  headerValue?: string | null,
  baseDelayMs = retryBaseDelayMs(),
): number {
  if (headerValue) {
    const seconds = Number(headerValue);
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.min(seconds * 1000, RETRY_AFTER_CEILING_MS);
    }
    const dateMs = Date.parse(headerValue);
    if (Number.isFinite(dateMs)) {
      return Math.min(Math.max(dateMs - Date.now(), 0), RETRY_AFTER_CEILING_MS);
    }
  }

  const base = baseDelayMs * 2 ** (attempt - 1);
  const jitter = Math.floor(Math.random() * RETRY_JITTER_MS);
  return Math.min(base + jitter, RETRY_AFTER_CEILING_MS);
}

function uniqueModels(models: Array<string | undefined>): string[] {
  return [...new Set(models.filter((model): model is string => Boolean(model)))];
}

function addProviderPlan(
  plans: ProviderPlan[],
  provider: AiProviderConfig,
  models: Array<string | undefined>,
): void {
  // Cùng base URL + key = cùng provider, chỉ khác cách khai báo → bỏ qua.
  const isDuplicate = plans.some(
    (plan) =>
      plan.provider.baseUrl === provider.baseUrl &&
      plan.provider.apiKey === provider.apiKey,
  );
  if (isDuplicate) return;

  const unique = uniqueModels(models);
  if (unique.length === 0) return;

  plans.push({
    provider,
    host: safeHostname(provider.baseUrl),
    models: unique,
  });
}

/**
 * Danh sách provider theo thứ tự ưu tiên:
 *   1. provider chính (AI_*)
 *   2. provider dự phòng cấp 2 (AI_FALLBACK_BASE_URL / AI_FALLBACK_API_KEY, vd Groq)
 */
function buildProviderPlans(): ProviderPlan[] {
  const plans: ProviderPlan[] = [];

  const primary = readAiProviderConfig();
  if (primary.apiKey) {
    addProviderPlan(plans, primary, [
      readAiModel("text") || "openai/gpt-4o-mini",
      readAiModel("fallback"),
    ]);
  }

  const secondary = readAiSecondaryProviderConfig();
  if (secondary) {
    addProviderPlan(plans, secondary, [
      readAiSecondaryModel("text") || defaultModelForProvider(secondary.baseUrl),
      readAiSecondaryModel("fallback"),
    ]);
  }

  return plans;
}

/**
 * Xếp target theo "hạng model" (modelIndex) rồi mới tới provider: model chính
 * của tất cả provider trước, sau đó mới tới model dự phòng. Đây là điểm quyết
 * định để failover chéo provider xảy ra ngay sau lần timeout/503 đầu tiên.
 */
function buildAttemptTargets(plans: ProviderPlan[]): AttemptTarget[] {
  const targets: AttemptTarget[] = [];
  const maxModels = plans.reduce(
    (max, plan) => Math.max(max, plan.models.length),
    0,
  );

  for (let modelIndex = 0; modelIndex < maxModels; modelIndex++) {
    for (const plan of plans) {
      const model = plan.models[modelIndex];
      if (model) targets.push({ plan, model });
    }
  }

  return targets;
}

export async function requestChatCompletion(
  options: ChatCompletionOptions,
): Promise<string> {
  const plans = buildProviderPlans();
  if (plans.length === 0) {
    throw new Error("AI text provider not configured (AI_API_KEY / AI_FALLBACK_API_KEY)");
  }

  const targets = buildAttemptTargets(plans);
  const timeoutMs = options.timeoutMs ?? defaultTimeoutMs();
  const maxAttempts = Math.max(1, options.attempts ?? MAX_ATTEMPTS);
  const initialMaxTokens =
    options.maxTokens ??
    readAiPositiveNumber("AI_MAX_TOKENS", undefined, DEFAULT_MAX_TOKENS);
  const label = options.label ?? "AI";
  const jsonMode = options.jsonMode ?? true;
  const temperature = options.temperature ?? 0.2;
  const deadlineAt = options.deadlineAt;

  let lastError: Error | null = null;

  for (let targetIndex = 0; targetIndex < targets.length; targetIndex++) {
    const { plan, model } = targets[targetIndex];
    let maxTokens = initialMaxTokens;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const attemptTimeout = resolveAttemptTimeout(timeoutMs, deadlineAt);
      if (attemptTimeout === null) {
        logger.warn(
          `${label}: hết ngân sách thời gian trước khi gọi ${model}@${plan.host}`,
        );
        throw lastError ?? new Error("AI deadline exceeded");
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), attemptTimeout);

      try {
        const res = await fetch(plan.provider.chatCompletionsUrl, {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${plan.provider.apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model,
            messages: [
              { role: "system", content: options.systemPrompt },
              { role: "user", content: options.userMessage },
            ],
            max_tokens: maxTokens,
            temperature,
            ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
          }),
          signal: controller.signal,
        });

        const text = await res.text();
        if (!res.ok) {
          const error = new Error(
            `AI API ${res.status}: ${text.substring(0, 200)}`,
          );
          if (res.status === 402 && attempt < maxAttempts) {
            const affordable = parseAffordableMaxTokens(text);
            // Chừa 16 token cho phần chênh lệch làm tròn của provider.
            const nextMax = affordable === null ? null : affordable - 16;
            if (nextMax !== null && nextMax >= MIN_MAX_TOKENS && nextMax < maxTokens) {
              lastError = error;
              maxTokens = nextMax;
              logger.warn(
                `${label}: HTTP 402 (model=${model}@${plan.host}) — giảm max_tokens xuống ${maxTokens} và thử lại`,
              );
              continue;
            }
          }
          if (isRetryableStatus(res.status) && attempt < maxAttempts) {
            const delay = retryDelayMs(
              attempt,
              res.headers?.get?.("retry-after"),
            );
            if (hasBudgetAfter(delay, deadlineAt)) {
              lastError = error;
              logger.warn(
                `${label}: HTTP ${res.status} (model=${model}@${plan.host}) — thử lại sau ${delay}ms`,
              );
              await sleep(delay);
              continue;
            }
          }
          throw error;
        }

        let data: { choices?: Array<{ message?: { content?: string }; finish_reason?: string }> };
        try {
          data = JSON.parse(text) as typeof data;
        } catch {
          throw new Error(`AI trả về JSON không hợp lệ: ${text.substring(0, 200)}`);
        }

        const choice = data.choices?.[0];
        const content = choice?.message?.content;

        if (!content) {
          if (choice?.finish_reason === "length" && attempt < maxAttempts) {
            maxTokens = Math.min(maxTokens * 2, MAX_TOKENS_CEILING);
            logger.warn(
              `${label}: phản hồi rỗng do hết token (model=${model}@${plan.host}) — thử lại với max_tokens=${maxTokens}`,
            );
            continue;
          }
          throw new Error("AI returned empty response");
        }

        if (choice?.finish_reason === "length") {
          // JSON bị cắt giữa chừng (Gemini 3 tính cả token thinking).
          if (attempt < maxAttempts && maxTokens < MAX_TOKENS_CEILING) {
            maxTokens = Math.min(maxTokens * 2, MAX_TOKENS_CEILING);
            logger.warn(
              `${label}: phản hồi bị cắt (model=${model}@${plan.host}) — thử lại với max_tokens=${maxTokens}`,
            );
            continue;
          }
          logger.warn(
            `${label}: phản hồi bị cắt (finish_reason=length, model=${model}@${plan.host})`,
          );
        }

        if (targetIndex > 0) {
          logger.log(`${label}: thành công bằng ${model}@${plan.host}`);
        }
        return content;
      } catch (error) {
        const err = error instanceof Error ? error : new Error(String(error));
        const isAbort = err.name === "AbortError";
        const isNetworkError =
          err instanceof TypeError || /fetch failed|network|aborted/i.test(err.message);
        lastError = isAbort ? new Error(`AI timeout after ${attemptTimeout}ms`) : err;

        logger.warn(
          `${label} thất bại (model=${model}@${plan.host}, attempt=${attempt}): ${lastError.message}`,
        );

        if (isAbort) {
          // Model đã treo hết timeout: thử lại cùng model gần như chắc chắn
          // treo tiếp và ăn hết ngân sách → sang target kế tiếp.
          break;
        }

        if (isNetworkError && attempt < maxAttempts) {
          const delay = retryDelayMs(attempt);
          if (hasBudgetAfter(delay, deadlineAt)) {
            await sleep(delay);
            continue;
          }
        }

        // Lỗi không retry được (401/400...) hoặc đã hết lượt → target kế tiếp.
        break;
      } finally {
        clearTimeout(timer);
      }
    }

    const next = targets[targetIndex + 1];
    if (next) {
      const reason = lastError?.message ?? "unknown error";
      if (next.plan !== plan) {
        logger.warn(
          `${label}: provider ${plan.host} thất bại — chuyển provider dự phòng ${next.plan.host} (${reason})`,
        );
      } else {
        logger.warn(
          `${label}: model ${model} thất bại — chuyển model dự phòng ${next.model} (${reason})`,
        );
      }
    }
  }

  throw lastError ?? new Error("AI call failed");
}
