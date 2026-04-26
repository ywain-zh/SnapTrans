import type { AppConfig, TestResult, TranslateResult } from "../../shared/types";
import { AUTO_LANGUAGE, languageLabel, normalizeLanguageCode } from "../../shared/languages";
import { errorMessage } from "./security";

type DeepLXResponse = {
  data?: string;
  alternatives?: string[];
  message?: string;
  code?: number;
};

export async function translateWithDeepLX(
  text: string,
  targetLanguage: string,
  config: AppConfig,
  sourceLanguage = AUTO_LANGUAGE,
): Promise<TranslateResult> {
  if (!config.deeplx.baseUrl) throw new Error("DeepLX Base URL 未配置");
  const normalizedSource = normalizeLanguageCode(sourceLanguage);
  const normalizedTarget = normalizeLanguageCode(targetLanguage, "ZH");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.deeplx.timeoutMs);

  try {
    const response = await fetch(config.deeplx.baseUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(config.deeplx.apiKey ? { Authorization: `Bearer ${config.deeplx.apiKey}` } : {}),
      },
      body: JSON.stringify({
        text,
        source_lang: normalizedSource === AUTO_LANGUAGE ? AUTO_LANGUAGE : normalizedSource,
        target_lang: normalizedTarget,
      }),
      signal: controller.signal,
    });
    const data = await readJson<DeepLXResponse>(response, "DeepLX 返回内容不是有效 JSON");
    const translated = data.data || data.alternatives?.[0] || "";

    if (!response.ok || !translated) {
      throw new Error(data.message || response.statusText || "DeepLX 返回异常");
    }

    return { text: translated, engine: "deeplx", sourceLanguage: normalizedSource, targetLanguage: languageLabel(normalizedTarget) };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw new Error("DeepLX 请求超时");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export async function testDeepLX(config: AppConfig): Promise<TestResult> {
  try {
    await translateWithDeepLX("Hello", config.defaultTargetLanguage, config);
    return { ok: true, message: "DeepLX 配置可用" };
  } catch (error) {
    return { ok: false, message: errorMessage(error, config) };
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
