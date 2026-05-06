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
const accurateTestImageUrl =
  "https://ocr-demo-1254418846.cos.ap-guangzhou.myqcloud.com/general/GeneralAccurateOCR/GeneralAccurateOCR1.jpg";
const basicTestImageUrl =
  "https://ocr-demo-1254418846.cos.ap-guangzhou.myqcloud.com/general/GeneralBasicOCR/GeneralBasicOCR1.jpg";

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
    await requestTencentOcr("GeneralAccurateOCR", { ImageUrl: accurateTestImageUrl, ConfigID: "OCR" }, config);
    return { ok: true, message: "腾讯云 OCR 高精度版可用" };
  } catch (error) {
    const accurateError = errorMessage(error, config);
    try {
      await requestTencentOcr("GeneralBasicOCR", { ImageUrl: basicTestImageUrl, LanguageType: "zh" }, config);
      return { ok: true, message: `腾讯云 OCR 标准版可用，高精度版暂不可用：${accurateError}` };
    } catch (fallbackError) {
      return { ok: false, message: `高精度版：${accurateError}；标准版：${errorMessage(fallbackError, config)}` };
    }
  }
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
