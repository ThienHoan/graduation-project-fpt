import { afterEach, describe, expect, it } from "vitest";
import {
  defaultModelForProvider,
  isOpenRouter,
  readAiModel,
  readAiPositiveNumber,
  readAiProviderConfig,
  readAiSecondaryModel,
  readAiSecondaryProviderConfig,
  readVisionModel,
  readVisionProviderConfig,
} from "./ai-provider";

const ENV_KEYS = [
  "AI_BASE_URL",
  "AI_API_KEY",
  "AI_MODEL",
  "AI_FALLBACK_MODEL",
  "AI_TIMEOUT_MS",
  "AI_MAX_TOKENS",
  "AI_FALLBACK_BASE_URL",
  "AI_FALLBACK_API_KEY",
  "AI_FALLBACK_PROVIDER_MODEL",
  "AI_FALLBACK_PROVIDER_FALLBACK_MODEL",
  "AI_PROMPT_MAX_PRODUCTS",
  "AI_HISTORY_LIMIT",
  "AI_RETRY_BASE_MS",
  "VISION_BASE_URL",
  "VISION_API_KEY",
  "VISION_MODEL",
  "OPENROUTER_BASE_URL",
  "OPENROUTER_API_KEY",
  "OPENROUTER_MODEL",
  "OPENROUTER_FALLBACK_MODEL",
  "OPENROUTER_VISION_MODEL",
  "OPENROUTER_TIMEOUT_MS",
  "OPENROUTER_MAX_TOKENS",
] as const;

const originalEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

function clearAiEnv() {
  for (const key of ENV_KEYS) delete process.env[key];
}

afterEach(() => {
  clearAiEnv();
  for (const key of ENV_KEYS) {
    const value = originalEnv[key];
    if (value !== undefined) process.env[key] = value;
  }
});

describe("ai provider config", () => {
  it("defaults to Gemini's OpenAI-compatible endpoint when nothing is configured", () => {
    clearAiEnv();
    const config = readAiProviderConfig();
    expect(config.baseUrl).toBe(
      "https://generativelanguage.googleapis.com/v1beta/openai",
    );
    expect(config.chatCompletionsUrl).toBe(
      "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    );
    expect(config.apiKey).toBe("");
  });

  it("points to Gemini's OpenAI-compatible endpoint", () => {
    clearAiEnv();
    process.env.AI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/";
    process.env.AI_API_KEY = "AQ.zzzz";

    const config = readAiProviderConfig();
    expect(config.baseUrl).toBe("https://generativelanguage.googleapis.com/v1beta/openai");
    expect(config.chatCompletionsUrl).toBe(
      "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    );
    expect(config.apiKey).toBe("AQ.zzzz");
  });

  it("ignores the legacy OPENROUTER_* variables for text", () => {
    clearAiEnv();
    process.env.OPENROUTER_API_KEY = "sk-or-legacy";
    process.env.OPENROUTER_MODEL = "openai/gpt-4o";

    const config = readAiProviderConfig();
    expect(config.apiKey).toBe("");
    expect(readAiModel("text")).toBeUndefined();
  });

  it("keeps image inspection on OpenRouter even when text AI points to Gemini", () => {
    clearAiEnv();
    process.env.AI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai";
    process.env.AI_API_KEY = "AQ.gemini";
    process.env.AI_MODEL = "gemini-2.5-flash";
    process.env.OPENROUTER_API_KEY = "sk-or-vision";
    process.env.OPENROUTER_VISION_MODEL = "nvidia/nemotron-3.5-super-vl:free";

    const vision = readVisionProviderConfig();
    expect(vision.chatCompletionsUrl).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(vision.apiKey).toBe("sk-or-vision");
    expect(readVisionModel()).toBe("nvidia/nemotron-3.5-super-vl:free");

    // Provider text vẫn là Gemini.
    expect(readAiProviderConfig().apiKey).toBe("AQ.gemini");
  });

  it("falls back to OPENROUTER_MODEL when no vision model is set", () => {
    clearAiEnv();
    process.env.OPENROUTER_MODEL = "openai/gpt-4o";
    expect(readVisionModel()).toBe("openai/gpt-4o");
  });

  it("allows overriding the vision provider explicitly", () => {
    clearAiEnv();
    process.env.VISION_BASE_URL = "https://vision.example.com/v1";
    process.env.VISION_API_KEY = "vision-key";
    process.env.VISION_MODEL = "vision-model";

    const vision = readVisionProviderConfig();
    expect(vision.chatCompletionsUrl).toBe("https://vision.example.com/v1/chat/completions");
    expect(vision.apiKey).toBe("vision-key");
    expect(readVisionModel()).toBe("vision-model");
  });

  it("returns undefined when no vision model is configured", () => {
    clearAiEnv();
    process.env.AI_MODEL = "gemini-2.5-flash";
    expect(readVisionModel()).toBeUndefined();
  });

  it("returns undefined for an unset optional model", () => {
    clearAiEnv();
    expect(readAiModel("fallback")).toBeUndefined();
  });

  it("reads numbers from the new env name before the legacy one", () => {
    clearAiEnv();
    process.env.OPENROUTER_MAX_TOKENS = "512";
    process.env.AI_MAX_TOKENS = "2048";
    expect(readAiPositiveNumber("AI_MAX_TOKENS", "OPENROUTER_MAX_TOKENS", 1024)).toBe(2048);

    delete process.env.AI_MAX_TOKENS;
    expect(readAiPositiveNumber("AI_MAX_TOKENS", "OPENROUTER_MAX_TOKENS", 1024)).toBe(512);

    delete process.env.OPENROUTER_MAX_TOKENS;
    expect(readAiPositiveNumber("AI_MAX_TOKENS", "OPENROUTER_MAX_TOKENS", 1024)).toBe(1024);
  });

  it("detects the OpenRouter host only", () => {
    expect(isOpenRouter("https://openrouter.ai/api/v1")).toBe(true);
    expect(isOpenRouter("https://generativelanguage.googleapis.com/v1beta/openai")).toBe(false);
    expect(isOpenRouter("not-a-url")).toBe(false);
  });

  it("returns no secondary provider when the fallback key is missing", () => {
    clearAiEnv();
    process.env.AI_FALLBACK_BASE_URL = "https://api.groq.com/openai/v1";
    expect(readAiSecondaryProviderConfig()).toBeNull();
  });

  it("reads the optional secondary (Groq-style) provider", () => {
    clearAiEnv();
    process.env.AI_FALLBACK_BASE_URL = "https://api.groq.com/openai/v1/";
    process.env.AI_FALLBACK_API_KEY = "gsk-test";
    process.env.AI_FALLBACK_PROVIDER_MODEL = "openai/gpt-oss-120b";

    const config = readAiSecondaryProviderConfig();
    expect(config?.baseUrl).toBe("https://api.groq.com/openai/v1");
    expect(config?.chatCompletionsUrl).toBe(
      "https://api.groq.com/openai/v1/chat/completions",
    );
    expect(config?.apiKey).toBe("gsk-test");
    expect(readAiSecondaryModel("text")).toBe("openai/gpt-oss-120b");
  });

  it("keeps AI_FALLBACK_MODEL separate from the secondary provider model", () => {
    clearAiEnv();
    process.env.AI_FALLBACK_MODEL = "same-provider-fallback";
    process.env.AI_FALLBACK_BASE_URL = "https://api.groq.com/openai/v1";
    process.env.AI_FALLBACK_API_KEY = "gsk-test";

    expect(readAiModel("fallback")).toBe("same-provider-fallback");
    expect(readAiSecondaryModel("text")).toBeUndefined();
  });

  it("defaults the secondary model by provider host", () => {
    expect(defaultModelForProvider("https://api.groq.com/openai/v1")).toBe(
      "openai/gpt-oss-120b",
    );
    expect(defaultModelForProvider("https://openrouter.ai/api/v1")).toBe(
      "openai/gpt-4o-mini",
    );
  });

  it("reads numeric limits without a legacy env name", () => {
    clearAiEnv();
    process.env.AI_PROMPT_MAX_PRODUCTS = "15";
    process.env.AI_HISTORY_LIMIT = "12";

    expect(readAiPositiveNumber("AI_PROMPT_MAX_PRODUCTS", undefined, 30)).toBe(15);
    expect(readAiPositiveNumber("AI_HISTORY_LIMIT", undefined, 15)).toBe(12);

    delete process.env.AI_HISTORY_LIMIT;
    expect(readAiPositiveNumber("AI_HISTORY_LIMIT", undefined, 15)).toBe(15);
  });
});
