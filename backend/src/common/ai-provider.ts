/**
 * Cấu hình provider cho các lời gọi "chat completions" kiểu OpenAI.
 *
 * Text (auto-reply, gợi ý, gợi ý giá) đọc từ env:
 *
 *   AI_BASE_URL  — base URL của provider chính (mặc định Gemini)
 *   AI_API_KEY   — key của provider chính
 *   AI_MODEL / AI_FALLBACK_MODEL — tên model
 *
 * Provider dự phòng cấp 2 (Groq) đọc từ AI_FALLBACK_BASE_URL /
 * AI_FALLBACK_API_KEY / AI_FALLBACK_PROVIDER_MODEL.
 *
 * Text KHÔNG còn đọc OPENROUTER_*; các biến đó chỉ dùng cho luồng giám định
 * ảnh (readVisionProviderConfig / readVisionModel).
 *
 * Gemini có endpoint tương thích OpenAI:
 *   AI_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai
 *   AI_MODEL=gemini-2.5-flash
 */

export type AiProviderConfig = {
  /** Base URL đã bỏ dấu "/" ở cuối, ví dụ `https://openrouter.ai/api/v1`. */
  baseUrl: string;
  /** URL đầy đủ để gọi chat completions. */
  chatCompletionsUrl: string;
  /** Rỗng khi chưa cấu hình key. */
  apiKey: string;
};

const DEFAULT_BASE_URL = "https://openrouter.ai/api/v1";
const DEFAULT_TEXT_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai";

/** Provider có cần header riêng của OpenRouter không (HTTP-Referer, X-Title). */
export function isOpenRouter(baseUrl: string): boolean {
  return /(^|\.)openrouter\.ai$/i.test(safeHostname(baseUrl));
}

function safeHostname(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

export function readAiProviderConfig(): AiProviderConfig {
  const rawBaseUrl =
    process.env.AI_BASE_URL?.trim() || DEFAULT_TEXT_BASE_URL;
  const baseUrl = rawBaseUrl.replace(/\/+$/, "");

  const apiKey = process.env.AI_API_KEY?.trim() || "";

  return { baseUrl, chatCompletionsUrl: `${baseUrl}/chat/completions`, apiKey };
}

const MODEL_ENV_BY_KIND = {
  text: ["AI_MODEL"],
  fallback: ["AI_FALLBACK_MODEL"],
} as const;

/**
 * Đọc tên model theo loại từ biến AI_*.
 * Trả `undefined` nếu chưa cấu hình để nơi gọi tự dùng default.
 */
export function readAiModel(kind: keyof typeof MODEL_ENV_BY_KIND): string | undefined {
  for (const name of MODEL_ENV_BY_KIND[kind]) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  return undefined;
}

/**
 * Provider dự phòng cấp 2 (tuỳ chọn), ví dụ Groq:
 *
 *   AI_FALLBACK_BASE_URL — base URL, vd https://api.groq.com/openai/v1
 *   AI_FALLBACK_API_KEY  — key của provider này
 *   AI_FALLBACK_PROVIDER_MODEL — model (mặc định theo host: Groq → openai/gpt-oss-120b)
 *
 * KHÔNG nhầm với `AI_FALLBACK_MODEL` (model dự phòng cùng provider chính).
 */
export function readAiSecondaryProviderConfig(): AiProviderConfig | null {
  const rawBaseUrl = process.env.AI_FALLBACK_BASE_URL?.trim();
  const apiKey = process.env.AI_FALLBACK_API_KEY?.trim() || "";
  if (!rawBaseUrl || !apiKey) return null;

  const baseUrl = rawBaseUrl.replace(/\/+$/, "");
  return { baseUrl, chatCompletionsUrl: `${baseUrl}/chat/completions`, apiKey };
}

const SECONDARY_MODEL_ENV_BY_KIND = {
  text: ["AI_FALLBACK_PROVIDER_MODEL"],
  fallback: ["AI_FALLBACK_PROVIDER_FALLBACK_MODEL"],
} as const;

/** Model của provider dự phòng cấp 2; `undefined` để nơi gọi dùng default. */
export function readAiSecondaryModel(
  kind: keyof typeof SECONDARY_MODEL_ENV_BY_KIND,
): string | undefined {
  for (const name of SECONDARY_MODEL_ENV_BY_KIND[kind]) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  return undefined;
}

/** Model mặc định hợp lý theo host của provider dự phòng cấp 2. */
export function defaultModelForProvider(baseUrl: string): string {
  const host = safeHostname(baseUrl);
  // Groq đã ngừng llama-3.3-70b-versatile với nhiều key; gpt-oss-120b là model
  // text còn mở và hỗ trợ JSON mode.
  if (/(^|\.)groq\.com$/i.test(host)) return "openai/gpt-oss-120b";
  if (isOpenRouter(baseUrl)) return "openai/gpt-4o-mini";
  return "openai/gpt-4o-mini";
}

/**
 * Provider riêng cho giám định ảnh trả hàng.
 *
 * Giám định ảnh luôn chạy trên OpenRouter như trước, KHÔNG đi theo AI_* —
 * để đổi provider cho chat/gợi ý/giá mà không ảnh hưởng luồng đọc ảnh.
 * Chỉ cần `OPENROUTER_API_KEY` + `OPENROUTER_VISION_MODEL` (hoặc `OPENROUTER_MODEL`).
 */
export function readVisionProviderConfig(): AiProviderConfig {
  const rawBaseUrl =
    process.env.VISION_BASE_URL?.trim() ||
    process.env.OPENROUTER_BASE_URL?.trim() ||
    DEFAULT_BASE_URL;
  const baseUrl = rawBaseUrl.replace(/\/+$/, "");

  const apiKey =
    process.env.VISION_API_KEY?.trim() ||
    process.env.OPENROUTER_API_KEY?.trim() ||
    "";

  return { baseUrl, chatCompletionsUrl: `${baseUrl}/chat/completions`, apiKey };
}

/** Model đọc ảnh: OPENROUTER_VISION_MODEL → OPENROUTER_MODEL → default ở nơi gọi. */
export function readVisionModel(): string | undefined {
  return (
    process.env.VISION_MODEL?.trim() ||
    process.env.OPENROUTER_VISION_MODEL?.trim() ||
    process.env.OPENROUTER_MODEL?.trim() ||
    undefined
  );
}

/** Số dương từ env, thử biến mới trước rồi tới biến cũ, cuối cùng là default. */
export function readAiPositiveNumber(
  primaryEnv: string,
  legacyEnv: string | undefined,
  fallback: number,
): number {
  for (const name of [primaryEnv, legacyEnv]) {
    if (!name) continue;
    const parsed = Number(process.env[name]);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return fallback;
}
