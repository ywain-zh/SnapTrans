import { DEFAULT_CONFIG, type AppConfig, type GoogleTranslateConfig, type TestResult, type TranslateResult } from "../../shared/types";
import { AUTO_LANGUAGE, detectLanguageFromText, languageLabel, normalizeLanguageCode } from "../../shared/languages";
import { errorMessage } from "./security";

type GoogleTranslateResponse = {
  data?: unknown;
  translated_text?: unknown;
  message?: unknown;
  error?: unknown;
  msg?: unknown;
};

export type GoogleTranslateRequest = {
  be: string;
  to: string;
  message: string;
  type: 1;
};

const GOOGLE_LANGUAGE_CODES: Record<string, string> = {
  ZH: "zh-CN",
  EN: "en",
  JA: "ja",
  KO: "ko",
  DE: "de",
  FR: "fr",
  ES: "es",
  IT: "it",
  NL: "nl",
  PT: "pt",
  RU: "ru",
  AR: "ar",
  TR: "tr",
  ID: "id",
  VI: "vi",
  TH: "th",
  PL: "pl",
  UK: "uk",
};

export async function translateWithGoogle(
  text: string,
  targetLanguage: string,
  config: AppConfig,
  sourceLanguage = AUTO_LANGUAGE,
): Promise<TranslateResult> {
  const request = buildGoogleRequest(text, targetLanguage, sourceLanguage, config);
  const response = await requestGoogleTranslation(request, config);
  const translated = await readGoogleResponse(response);
  const normalizedSource = normalizeSourceLanguage(text, sourceLanguage);
  const normalizedTarget = normalizeLanguageCode(targetLanguage, "ZH");

  return {
    text: translated,
    engine: "google",
    sourceLanguage: normalizedSource,
    targetLanguage: languageLabel(normalizedTarget),
  };
}

export async function testGoogle(config: AppConfig): Promise<TestResult> {
  try {
    await translateWithGoogle("今天天气不错", "EN", config, "ZH");
    return { ok: true, message: "Google 翻译配置可用" };
  } catch (error) {
    return { ok: false, message: errorMessage(error, config) };
  }
}

export function validateGoogleCredentials(config: AppConfig): TestResult {
  const googleConfig = getGoogleConfig(config);
  const username = googleConfig.username.trim();
  const password = googleConfig.password;
  if (Boolean(username) !== Boolean(password)) {
    return { ok: false, message: "Google 翻译用户名和密码必须同时填写" };
  }
  return { ok: true, message: "Google 翻译凭据校验通过" };
}

export function buildGoogleRequest(
  text: string,
  targetLanguage: string,
  sourceLanguage: string,
  _config: AppConfig,
): GoogleTranslateRequest {
  const message = text.trim();
  if (!message) throw new Error("没有可翻译的文本");

  return {
    be: toGoogleLanguageCode(normalizeSourceLanguage(message, sourceLanguage)),
    to: toGoogleLanguageCode(normalizeLanguageCode(targetLanguage, "ZH")),
    message,
    type: 1,
  };
}

export function toGoogleLanguageCode(language: string): string {
  const normalized = normalizeLanguageCode(language);
  if (normalized === AUTO_LANGUAGE) return "auto";
  return GOOGLE_LANGUAGE_CODES[normalized] ?? normalized.toLowerCase();
}

async function requestGoogleTranslation(request: GoogleTranslateRequest, config: AppConfig): Promise<Response> {
  const googleConfig = getGoogleConfig(config);
  const baseUrl = googleConfig.baseUrl.trim();
  if (!baseUrl) throw new Error("Google 翻译 Base URL 未配置");

  const credentials = validateGoogleCredentials(config);
  if (!credentials.ok) throw new Error(credentials.message);
  const username = googleConfig.username.trim();
  const password = googleConfig.password;

  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
  };
  if (username && password) {
    headers.Authorization = `Basic ${Buffer.from(`${username}:${password}`, "utf8").toString("base64")}`;
  }

  const controller = new AbortController();
  const timeoutMs = Number.isFinite(googleConfig.timeoutMs) && googleConfig.timeoutMs > 0 ? googleConfig.timeoutMs : 15000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(baseUrl, {
      method: "POST",
      headers,
      body: JSON.stringify(request),
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw new Error("Google 翻译请求超时");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function readGoogleResponse(response: Response): Promise<string> {
  const body = await response.text();
  let parsed: unknown;

  try {
    parsed = JSON.parse(body) as unknown;
  } catch {
    throw new Error("Google 翻译返回内容不是有效 JSON");
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Google 翻译返回内容格式无效");
  }

  const payload = parsed as GoogleTranslateResponse;
  const translated = firstNonEmptyString(payload.data, payload.translated_text);
  if (!response.ok) throw new Error(responseError(payload, httpErrorMessage(response)));
  if (!translated) throw new Error("Google 翻译返回空译文");
  return translated;
}

function firstNonEmptyString(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value !== "string") continue;
    const normalized = value.trim();
    if (normalized) return normalized;
  }
  return "";
}

function responseError(payload: GoogleTranslateResponse, fallback: string): string {
  for (const value of [payload.message, payload.error, payload.msg]) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return fallback;
}

function normalizeSourceLanguage(text: string, sourceLanguage: string): string {
  const normalized = normalizeLanguageCode(sourceLanguage);
  return normalized === AUTO_LANGUAGE ? detectLanguageFromText(text) : normalized;
}

function getGoogleConfig(config: AppConfig): GoogleTranslateConfig {
  return { ...DEFAULT_CONFIG.google, ...(config.google ?? {}) };
}

function httpErrorMessage(response: Response): string {
  const suffix = response.statusText ? ` ${response.statusText}` : "";
  return `Google 翻译请求失败（HTTP ${response.status}${suffix}）`;
}
