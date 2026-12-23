// Stable service IDs also identify user-created instances of the same protocol.
export type TranslationEngine = string;
export type TranslationProtocol =
  | "google-proxy" | "deeplx" | "openai-chat-completions" | "openai-responses"
  | "google-free" | "google-browser" | "microsoft-free" | "doubao-web" | "index-translate";
export type TranslationServiceConfig = AIConfig & { username: string; password: string };
export type TranslationService = {
  id: string; name: string; protocol: TranslationProtocol; enabled: boolean; builtIn: boolean;
  config: TranslationServiceConfig;
};
export type TranslationServiceSummary = Pick<TranslationService, "id" | "name" | "protocol" | "enabled">;
export type TranslationServiceCatalog = { services: TranslationServiceSummary[]; defaultEngine: string };
export type CaptureMode = "translate" | "ocr";
export type CloudOcrProvider = "tencent" | "baidu";
export type OcrProvider = "windows" | CloudOcrProvider;
export type OcrSystemInfo = {languages:string[];maxImageDimension:number;available:boolean;message:string};
export type OcrUsageSnapshot = {
  month: string; limit: number; counts: Record<CloudOcrProvider, number>;
  blocked: Record<CloudOcrProvider, boolean>; preferredProvider: OcrProvider;
  activeProvider: OcrProvider | null;
  history: Record<string, Record<CloudOcrProvider, number>>;
  error?:string|null;
};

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

export type GPTChatConfig = {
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
  gptChat: GPTChatConfig;
  translationServices: TranslationService[];
  defaultEngine: TranslationEngine;
  defaultTargetLanguage: string;
  shortcut: string;
  ocrShortcut: string;
  autoStart: boolean;
  minimizeToTray: boolean;
  windowsOcr: {language:string;autoUpscale:boolean};
  memoryProfile: "balanced" | "ultra-low";
};

export type CapturePayload = {
  rect: CaptureRect;
};

export type CaptureResetPayload = {
  mode: CaptureMode;
  displayBounds: CaptureRect;
  displayId?:string;
  captureSessionId?:string;
  physicalBounds?:CaptureRect;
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
  taskId?:string;revision?:number;captureSessionId?:string;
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

export const DEFAULT_GPT_CHAT_PROMPT =
  "你是一个专业翻译助手。请把用户提供的原文翻译成目标语言。要求准确、自然、符合上下文；保留专有名词、代码、变量名、网址、邮箱、数字和单位；不要解释，不要总结，不要添加额外内容，只输出翻译结果。";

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
  gptChat: {
    baseUrl: "https://aurora.zyspeed.xyz/v1",
    apiKey: "",
    model: "auto",
    prompt: DEFAULT_GPT_CHAT_PROMPT,
    timeoutMs: 30000,
    retries: 1,
  },
  defaultEngine: "deeplx",
  defaultTargetLanguage: "中文",
  shortcut: "Alt+Q",
  ocrShortcut: "Alt+S",
  autoStart: false,
  minimizeToTray: true,
  windowsOcr: {language:"auto",autoUpscale:true},
  memoryProfile: "balanced",
  translationServices: [],
};

export const INDEX_MODELS = ["Index-Translate-35B-A3B", "index-mt-9b", "index-mt-2b"];
export const DOUBAO_SERVICES: Record<string, string> = {
  "builtin-doubao": "1", "builtin-doubao-volc": "0", "builtin-doubao-microsoft": "3",
};

export function createDefaultTranslationServices(config: Pick<AppConfig, "google" | "deeplx" | "ai" | "gptChat">): TranslationService[] {
  const make = (id: string, name: string, protocol: TranslationProtocol, values: Partial<TranslationServiceConfig>, enabled = true): TranslationService => ({
    id, name, protocol, enabled, builtIn: true,
    config: { baseUrl: "", apiKey: "", model: "", prompt: DEFAULT_AI_PROMPT, timeoutMs: 15000, retries: 1, username: "", password: "", ...values },
  });
  return [
    make("builtin-google", "谷歌翻译", "google-free", { baseUrl: "https://translate.googleapis.com/translate_a/t" }),
    make("builtin-google-2", "谷歌翻译2", "google-browser", { baseUrl: "https://translate-pa.googleapis.com/v1/translateHtml" }),
    make("builtin-microsoft", "微软翻译", "microsoft-free", { baseUrl: "https://edge.microsoft.com/translate/translatetext" }),
    ...Object.keys(DOUBAO_SERVICES).map((id, index) => make(id, ["豆包翻译", "豆包·火山翻译", "豆包·微软翻译"][index], "doubao-web", { baseUrl: "https://www.doubao.com/samantha/plugin/stream_article_translate", timeoutMs: 30000 })),
    make("builtin-index-translate", "哔哩翻译", "index-translate", { baseUrl: "https://index-translate.bilibili.com/v1", model: INDEX_MODELS[0], timeoutMs: 30000 }),
    make("google", "Google 翻译代理", "google-proxy", config.google),
    make("deeplx", "DeepLX", "deeplx", config.deeplx),
    make("ai", "AI 翻译", "openai-chat-completions", config.ai),
    make("openai-responses", "OpenAI Responses", "openai-responses", { ...config.ai, timeoutMs: Math.max(1000, Math.min(600000, config.ai.timeoutMs)), retries: 1 }, false),
  ];
}

DEFAULT_CONFIG.translationServices = createDefaultTranslationServices(DEFAULT_CONFIG);
