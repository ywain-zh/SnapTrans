import type { AppConfig, TestResult, TranslateResult } from "../../shared/types";
import { AUTO_LANGUAGE, languageLabel, normalizeLanguageCode } from "../../shared/languages";
import { errorMessage } from "./security";

type ChatCompletionResponse = {
  choices?: Array<{ message?: { content?: string } }>;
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

async function requestAI(text: string, targetLanguage: string, config: AppConfig, sourceLanguage: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.ai.timeoutMs);

  try {
    const response = await fetch(`${config.ai.baseUrl.replace(/\/$/, "")}/chat/completions`, {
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

async function readJson<T>(response: Response, fallbackMessage: string): Promise<T> {
  const text = await response.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(text.trim() || fallbackMessage);
  }
}
