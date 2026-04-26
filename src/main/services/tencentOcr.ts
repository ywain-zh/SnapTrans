import { createHash, createHmac } from "node:crypto";
import type { AppConfig, OcrResult, TestResult } from "../../shared/types";
import { normalizeOcrText } from "./ocrText";
import { errorMessage } from "./security";

type TencentAction = "GeneralAccurateOCR" | "GeneralBasicOCR";

type TencentTextDetection = {
  DetectedText?: string;
};

type TencentOcrResponse = {
  Response?: {
    TextDetections?: TencentTextDetection[];
    Language?: string;
    Error?: {
      Code?: string;
      Message?: string;
    };
    RequestId?: string;
  };
};

const endpoint = "https://ocr.tencentcloudapi.com/";
const host = "ocr.tencentcloudapi.com";
const service = "ocr";
const version = "2018-11-19";
const algorithm = "TC3-HMAC-SHA256";
const testImageBase64 =
  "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";

export async function recognizeTencentOcr(imageBase64: string, config: AppConfig, accurate = true): Promise<OcrResult> {
  validateTencentConfig(config);
  const data = accurate
    ? await requestTencentOcr("GeneralAccurateOCR", { ImageBase64: imageBase64, ConfigID: config.baiduOcr.multiLanguage ? "MulOCR" : "OCR" }, config)
    : await requestTencentOcr("GeneralBasicOCR", { ImageBase64: imageBase64, LanguageType: config.baiduOcr.multiLanguage ? "mix" : "zh" }, config);

  const response = data.Response ?? {};
  const lines = (response.TextDetections ?? [])
    .map((item) => item.DetectedText?.trim() ?? "")
    .filter(Boolean);
  const text = normalizeOcrText(lines, config.baiduOcr.ignoreLineBreaks);

  return { text: text || "未识别到文字", language: response.Language || "auto" };
}

export async function testTencentOcr(config: AppConfig): Promise<TestResult> {
  try {
    validateTencentConfig(config);
    await requestTencentOcr("GeneralAccurateOCR", { ImageBase64: testImageBase64, ConfigID: "OCR" }, config);
    return { ok: true, message: "腾讯云 OCR 配置可用" };
  } catch (error) {
    if (isTencentTestImageError(error)) {
      return { ok: true, message: "腾讯云 OCR 鉴权和接口可用，真实截图会使用实际截屏图片识别" };
    }
    return { ok: false, message: errorMessage(error, config) };
  }
}

function isTencentTestImageError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes("ImageDecodeFailed") || message.includes("图片解码失败");
}

function validateTencentConfig(config: AppConfig): void {
  if (!config.tencentOcr.secretId || !config.tencentOcr.secretKey) {
    throw new Error("腾讯云 OCR 未配置，请先填写 SecretId 和 SecretKey");
  }
}

async function requestTencentOcr(action: TencentAction, payload: Record<string, unknown>, config: AppConfig): Promise<TencentOcrResponse> {
  const timestamp = Math.floor(Date.now() / 1000);
  const body = JSON.stringify(payload);
  const headers = buildHeaders(action, timestamp, body, config);
  const response = await fetch(endpoint, {
    method: "POST",
    headers,
    body,
  });
  const data = await readJson<TencentOcrResponse>(response, "腾讯云 OCR 返回内容不是有效 JSON");
  const error = data.Response?.Error;

  if (!response.ok || error) {
    const message = error?.Message || response.statusText;
    const code = error?.Code ? `${error.Code}: ` : "";
    throw new Error(`腾讯云 OCR 识别失败：${code}${message}`);
  }

  return data;
}

function buildHeaders(action: TencentAction, timestamp: number, body: string, config: AppConfig): Record<string, string> {
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10);
  const hashedPayload = hash(body);
  const canonicalHeaders = `content-type:application/json; charset=utf-8\nhost:${host}\nx-tc-action:${action.toLowerCase()}\n`;
  const signedHeaders = "content-type;host;x-tc-action";
  const canonicalRequest = ["POST", "/", "", canonicalHeaders, signedHeaders, hashedPayload].join("\n");
  const credentialScope = `${date}/${service}/tc3_request`;
  const stringToSign = [algorithm, String(timestamp), credentialScope, hash(canonicalRequest)].join("\n");
  const secretDate = hmac(`TC3${config.tencentOcr.secretKey}`, date);
  const secretService = hmac(secretDate, service);
  const secretSigning = hmac(secretService, "tc3_request");
  const signature = hmacHex(secretSigning, stringToSign);
  const authorization = `${algorithm} Credential=${config.tencentOcr.secretId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return {
    Authorization: authorization,
    "Content-Type": "application/json; charset=utf-8",
    Host: host,
    "X-TC-Action": action,
    "X-TC-Timestamp": String(timestamp),
    "X-TC-Version": version,
    "X-TC-Region": "ap-guangzhou",
    "X-TC-Language": "zh-CN",
  };
}

async function readJson<T>(response: Response, fallbackMessage: string): Promise<T> {
  const text = await response.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(text.trim() || fallbackMessage);
  }
}

function hash(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function hmac(key: string | Buffer, value: string): Buffer {
  return createHmac("sha256", key).update(value, "utf8").digest();
}

function hmacHex(key: Buffer, value: string): string {
  return createHmac("sha256", key).update(value, "utf8").digest("hex");
}
