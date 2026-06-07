import type { AppConfig, OcrProvider, OcrResult, TestResult } from "../../shared/types";
import { recognizeBaiduOcrAttempt, testBaiduOcr } from "./baiduOcr";
import { errorMessage } from "./security";
import { recognizeTencentOcr, testTencentOcr } from "./tencentOcr";

type OcrAttempt = {
  label: string;
  recognize: () => Promise<OcrResult>;
};

export async function recognizeOcr(imageBase64: string, config: AppConfig): Promise<OcrResult> {
  const errors: string[] = [];
  for (const attempt of buildOcrAttempts(imageBase64, config)) {
    try {
      return await attempt.recognize();
    } catch (error) {
      errors.push(`${attempt.label}：${errorMessage(error, config)}`);
    }
  }

  throw new Error(`OCR 全部失败：${errors.join("；") || "没有可用 OCR 配置"}`);
}

export async function testOcr(config: AppConfig): Promise<TestResult> {
  const tests = sortByPreferredProvider(config.preferredOcrProvider, [
    { label: "腾讯云 OCR", test: () => testTencentOcr(config) },
    { label: "百度云 OCR", test: () => testBaiduOcr(config) },
  ]);
  const errors: string[] = [];

  for (const item of tests) {
    const result = await item.test();
    if (result.ok) return { ok: true, message: `OCR 配置可用：${item.label}` };
    errors.push(`${item.label}：${result.message}`);
  }

  return { ok: false, message: `OCR 配置不可用：${errors.join("；")}` };
}

function buildOcrAttempts(imageBase64: string, config: AppConfig): OcrAttempt[] {
  const baiduHighLanguage = config.baiduOcr.multiLanguage ? "auto_detect" : "CHN_ENG";
  const tencentAttempts = [
    {
      label: "腾讯云 OCR 高精度版",
      recognize: () => recognizeTencentOcr(imageBase64, config, true),
    },
    {
      label: "腾讯云 OCR 标准版",
      recognize: () => recognizeTencentOcr(imageBase64, config, false),
    },
  ];
  const baiduAttempts = [
    {
      label: "百度 OCR 高精度版",
      recognize: () => recognizeBaiduOcrAttempt(imageBase64, config, "accurate_basic", baiduHighLanguage),
    },
    {
      label: "百度 OCR 高精度含位置版",
      recognize: () => recognizeBaiduOcrAttempt(imageBase64, config, "accurate", baiduHighLanguage),
    },
    {
      label: "百度 OCR 标准版",
      recognize: () => recognizeBaiduOcrAttempt(imageBase64, config, "general_basic", "CHN_ENG"),
    },
  ];

  return config.preferredOcrProvider === "baidu"
    ? [...baiduAttempts, ...tencentAttempts]
    : [...tencentAttempts, ...baiduAttempts];
}

function sortByPreferredProvider<T extends { label: string }>(preferredProvider: OcrProvider, items: T[]): T[] {
  const providerName = preferredProvider === "baidu" ? "百度" : "腾讯";
  return [...items].sort((left, right) => Number(!left.label.includes(providerName)) - Number(!right.label.includes(providerName)));
}
