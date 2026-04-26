import type { AppConfig, OcrResult, TestResult } from "../../shared/types";
import { normalizeOcrText } from "./ocrText";
import { errorMessage } from "./security";

type BaiduToken = {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
};

type BaiduOcrResponse = {
  words_result?: Array<{ words?: string }>;
  language?: string;
  error_code?: number;
  error_msg?: string;
};

type BaiduOcrAttempt = {
  endpoint: "general_basic" | "accurate_basic" | "accurate";
  label: string;
  languageType: string;
};

let cachedToken: { token: string; expiresAt: number; cacheKey: string } | null = null;

export async function recognizeBaiduOcr(imageBase64: string, config: AppConfig): Promise<OcrResult> {
  if (!config.baiduOcr.apiKey || !config.baiduOcr.secretKey) {
    throw new Error("百度 OCR 未配置，请先在设置中填写 API Key 和 Secret Key");
  }

  const attempts = buildOcrAttempts(config.baiduOcr.multiLanguage);

  let lastError: unknown;
  for (const attempt of attempts) {
    try {
      return await recognizeBaiduOcrAttempt(imageBase64, config, attempt.endpoint, attempt.languageType);
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError instanceof Error ? lastError : new Error("百度 OCR 识别失败");
}

export async function recognizeBaiduOcrAttempt(
  imageBase64: string,
  config: AppConfig,
  endpoint: BaiduOcrAttempt["endpoint"],
  languageType: string,
): Promise<OcrResult> {
  if (!config.baiduOcr.apiKey || !config.baiduOcr.secretKey) {
    throw new Error("百度 OCR 未配置，请先在设置中填写 API Key 和 Secret Key");
  }

  const token = await getAccessToken(config);
  const data = await requestBaiduOcr(imageBase64, token, config, endpoint, languageType);
  const lines = (data.words_result ?? [])
    .map((item) => item.words?.trim() ?? "")
    .filter(Boolean);
  const text = normalizeOcrText(lines, config.baiduOcr.ignoreLineBreaks);

  return { text: text || "未识别到文字", language: data.language || "auto" };
}

function buildOcrAttempts(multiLanguage: boolean): BaiduOcrAttempt[] {
  if (multiLanguage) {
    return [
      { endpoint: "accurate_basic", label: "通用文字识别（高精度版）", languageType: "auto_detect" },
      { endpoint: "accurate", label: "通用文字识别（高精度含位置版）", languageType: "auto_detect" },
      { endpoint: "general_basic", label: "通用文字识别（标准版）", languageType: "CHN_ENG" },
    ];
  }

  return [
    { endpoint: "general_basic", label: "通用文字识别（标准版）", languageType: "CHN_ENG" },
    { endpoint: "accurate_basic", label: "通用文字识别（高精度版）", languageType: "CHN_ENG" },
    { endpoint: "accurate", label: "通用文字识别（高精度含位置版）", languageType: "CHN_ENG" },
  ];
}

async function requestBaiduOcr(
  imageBase64: string,
  token: string,
  config: AppConfig,
  endpoint: BaiduOcrAttempt["endpoint"],
  languageType: string,
): Promise<BaiduOcrResponse> {
  const body = new URLSearchParams({
    image: imageBase64,
    language_type: languageType,
    detect_direction: "true",
    paragraph: "false",
  });

  const response = await fetch(`https://aip.baidubce.com/rest/2.0/ocr/v1/${endpoint}?access_token=${encodeURIComponent(token)}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });

  const data = await readJson<BaiduOcrResponse>(response, "百度 OCR 返回内容不是有效 JSON");
  if (!response.ok || data.error_code) {
    throw new Error(`百度 OCR 识别失败：${data.error_msg || response.statusText}`);
  }

  return data;
}

export async function testBaiduOcr(config: AppConfig): Promise<TestResult> {
  try {
    await getAccessToken(config);
    return { ok: true, message: "百度 OCR 配置可用" };
  } catch (error) {
    return { ok: false, message: errorMessage(error, config) };
  }
}

async function getAccessToken(config: AppConfig): Promise<string> {
  const cacheKey = `${config.baiduOcr.apiKey}:${config.baiduOcr.secretKey}`;
  if (cachedToken && cachedToken.cacheKey === cacheKey && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.token;

  const body = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: config.baiduOcr.apiKey,
    client_secret: config.baiduOcr.secretKey,
  });
  const response = await fetch("https://aip.baidubce.com/oauth/2.0/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const data = await readJson<BaiduToken>(response, "百度 OCR token 返回内容不是有效 JSON");

  if (!response.ok || !data.access_token) {
    throw new Error(`百度 OCR token 获取失败：${data.error_description || data.error || response.statusText}`);
  }

  cachedToken = {
    token: data.access_token,
    cacheKey,
    expiresAt: Date.now() + Math.max(60, data.expires_in ?? 3600) * 1000,
  };
  return cachedToken.token;
}

async function readJson<T>(response: Response, fallbackMessage: string): Promise<T> {
  const text = await response.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(text.trim() || fallbackMessage);
  }
}
