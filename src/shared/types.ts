export type TranslationEngine = "deeplx" | "ai" | "google";
export type CaptureMode = "translate" | "ocr";
export type OcrProvider = "tencent" | "baidu";

export type CaptureRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type BaiduOcrConfig = {
  apiKey: string;
  secretKey: string;
  multiLanguage: boolean;
  ignoreLineBreaks: boolean;
};

export type TencentOcrConfig = {
  secretId: string;
  secretKey: string;
};

export type OcrOptions = Pick<BaiduOcrConfig, "multiLanguage" | "ignoreLineBreaks">;

export type DeepLXConfig = {
  baseUrl: string;
  apiKey: string;
  timeoutMs: number;
};

export type AIConfig = {
  baseUrl: string;
  apiKey: string;
  model: string;
  prompt: string;
  timeoutMs: number;
  retries: number;
};

export type GoogleTranslateConfig = {
  baseUrl: string;
  username: string;
  password: string;
  timeoutMs: number;
};

export type AIModel = {
  id: string;
  name?: string;
};

export type AppConfig = {
  baiduOcr: BaiduOcrConfig;
  tencentOcr: TencentOcrConfig;
  preferredOcrProvider: OcrProvider;
  deeplx: DeepLXConfig;
  ai: AIConfig;
  google: GoogleTranslateConfig;
  defaultEngine: TranslationEngine;
  defaultTargetLanguage: string;
  shortcut: string;
  ocrShortcut: string;
  autoStart: boolean;
  minimizeToTray: boolean;
};

export type CapturePayload = {
  rect: CaptureRect;
};

export type CaptureResetPayload = {
  mode: CaptureMode;
  displayBounds: CaptureRect;
};

export type OcrResult = {
  text: string;
  language?: string;
};

export type TranslateResult = {
  text: string;
  engine: TranslationEngine;
  sourceLanguage: string;
  targetLanguage: string;
};

export type ResultStatus =
  | "idle"
  | "capturing"
  | "recognizing"
  | "translating"
  | "ocr-done"
  | "done"
  | "ocr-error"
  | "translate-error";

export type ResultWindowState = {
  status: ResultStatus;
  mode: CaptureMode;
  sourceText: string;
  translatedText: string;
  engine: TranslationEngine;
  sourceLanguage: string;
  targetLanguage: string;
  message: string;
  rect?: CaptureRect;
};

export type TestResult = {
  ok: boolean;
  message: string;
};

export const DEFAULT_AI_PROMPT =
  "你是一个专业截屏翻译助手。请把用户提供的 OCR 文本翻译成目标语言。要求准确、自然、符合上下文；保留专有名词、代码、变量名、网址、邮箱、数字和单位；不要解释，不要总结，不要添加额外内容，只输出翻译结果。";

export const DEFAULT_CONFIG: AppConfig = {
  baiduOcr: {
    apiKey: "",
    secretKey: "",
    multiLanguage: false,
    ignoreLineBreaks: true,
  },
  tencentOcr: {
    secretId: "",
    secretKey: "",
  },
  preferredOcrProvider: "tencent",
  deeplx: {
    baseUrl: "http://127.0.0.1:1188/translate",
    apiKey: "",
    timeoutMs: 15000,
  },
  ai: {
    baseUrl: "https://api.openai.com/v1",
    apiKey: "",
    model: "gpt-4o-mini",
    prompt: DEFAULT_AI_PROMPT,
    timeoutMs: 20000,
    retries: 1,
  },
  google: {
    baseUrl: "https://translate.zyspeed.xyz/v1/translate",
    username: "translator",
    password: "",
    timeoutMs: 15000,
  },
  defaultEngine: "deeplx",
  defaultTargetLanguage: "中文",
  shortcut: "Alt+Q",
  ocrShortcut: "Alt+S",
  autoStart: false,
  minimizeToTray: true,
};
