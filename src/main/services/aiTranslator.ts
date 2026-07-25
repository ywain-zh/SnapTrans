import type { AIModel, AppConfig, TestResult, TranslateResult } from "../../shared/types";
import { AUTO_LANGUAGE, languageLabel, normalizeLanguageCode } from "../../shared/languages";
import { errorMessage } from "./security";

type ChatCompletionResponse = {
  choices?: Array<{ message?: { content?: string } }>;
  error?: { message?: string };
};

type ModelListResponse = {
  data?: unknown;
  models?: unknown;
  error?: { message?: string };
};

export async function translateWithAI(
  text: string,
  targetLanguage: string,
  config: AppConfig,
  sourceLanguage = AUTO_LANGUAGE,
): Promise<TranslateResult> {
  if (!config.ai.baseUrl) throw new Error("AI Base URL 未配置");
  if (!config.ai.apiKey) throw new Error("AI API Key 未配置");
  if (!config.ai.model) throw new Error("AI 模型未配置");
  const normalizedSource = normalizeLanguageCode(sourceLanguage);
  const normalizedTarget = normalizeLanguageCode(targetLanguage, "ZH");

  let lastError: unknown;
  const attempts = Math.max(1, config.ai.retries + 1);

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const translated = await requestAI(text, languageLabel(normalizedTarget), config, normalizedSource);
      return { text: translated, engine: "ai", sourceLanguage: normalizedSource, targetLanguage: languageLabel(normalizedTarget) };
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError instanceof Error ? lastError : new Error("AI 翻译失败");
}

export async function testAI(config: AppConfig): Promise<TestResult> {
  try {
    await translateWithAI("Hello", config.defaultTargetLanguage, config);
    return { ok: true, message: "AI 翻译配置可用" };
  } catch (error) {
    return { ok: false, message: errorMessage(error, config) };
  }
}

export async function getAIModels(config: AppConfig): Promise<AIModel[]> {
  if (!config.ai.baseUrl) throw new Error("AI Base URL 未配置");
  if (!config.ai.apiKey) throw new Error("AI API Key 未配置");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), getAITimeout(config));

  try {
    const response = await fetch(buildAIEndpoint(config.ai.baseUrl, "models"), {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${config.ai.apiKey}`,
      },
      signal: controller.signal,
    });
    const data = await readJson<ModelListResponse>(response, "AI 模型列表不是有效 JSON");

    if (!response.ok) {
      throw new Error(data.error?.message || response.statusText || "获取 AI 模型失败");
    }

    const models = parseAIModels(data);
    if (models.length === 0) throw new Error("AI 接口没有返回可用模型");
    return models;
  } catch (error) {
    const normalizedError = error instanceof Error && error.name === "AbortError" ? new Error("获取 AI 模型请求超时") : error;
    throw new Error(errorMessage(normalizedError, config));
  } finally {
    clearTimeout(timer);
  }
}

async function requestAI(text: string, targetLanguage: string, config: AppConfig, sourceLanguage: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), getAITimeout(config));

  try {
    const response = await fetch(buildAIEndpoint(config.ai.baseUrl, "chat/completions"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.ai.apiKey}`,
      },
      body: JSON.stringify({
        model: config.ai.model,
        messages: [
          { role: "system", content: config.ai.prompt },
          {
            role: "user",
            content: `源语言：${sourceLanguage === AUTO_LANGUAGE ? "自动检测" : languageLabel(sourceLanguage)}\n目标语言：${targetLanguage}\nOCR 文本：\n${text}`,
          },
        ],
        temperature: 0.2,
      }),
      signal: controller.signal,
    });
    const data = await readJson<ChatCompletionResponse>(response, "AI 返回内容不是有效 JSON");
    const content = data.choices?.[0]?.message?.content?.trim() ?? "";

    if (!response.ok || !content) {
      throw new Error(data.error?.message || response.statusText || "AI 返回内容为空");
    }

    return content;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw new Error("AI 翻译请求超时");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function buildAIEndpoint(baseUrl: string, path: string): string {
  return `${baseUrl.trim().replace(/\/+$/, "")}/${path}`;
}

function getAITimeout(config: AppConfig): number {
  return Number.isFinite(config.ai.timeoutMs) && config.ai.timeoutMs > 0 ? config.ai.timeoutMs : 20_000;
}

function parseAIModels(payload: unknown): AIModel[] {
  const candidates = getModelCandidates(payload);
  const seen = new Set<string>();
  const models: AIModel[] = [];

  for (const candidate of candidates) {
    const model = normalizeAIModel(candidate);
    if (!model || seen.has(model.id)) continue;
    seen.add(model.id);
    models.push(model);
  }

  return models.sort((left, right) => left.id.localeCompare(right.id));
}

function getModelCandidates(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (!isRecord(payload)) return [];
  if (Array.isArray(payload.data)) return payload.data;
  if (Array.isArray(payload.models)) return payload.models;
  return [];
}

function normalizeAIModel(value: unknown): AIModel | null {
  if (typeof value === "string") {
    const id = value.trim();
    return id ? { id } : null;
  }
  if (!isRecord(value)) return null;

  const id = firstString(value.id, value.name, value.model);
  if (!id) return null;
  const name = typeof value.name === "string" && value.name.trim() && value.name.trim() !== id ? value.name.trim() : undefined;
  return name ? { id, name } : { id };
}

function firstString(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value !== "string") continue;
    const normalized = value.trim();
    if (normalized) return normalized;
  }
  return "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function readJson<T>(response: Response, fallbackMessage: string): Promise<T> {
  const text = await response.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(text.trim() || fallbackMessage);
  }
}
