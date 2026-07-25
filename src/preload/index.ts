import { contextBridge, ipcRenderer } from "electron";
import type {
  AIModel,
  AppConfig,
  CaptureResetPayload,
  CaptureRect,
  OcrOptions,
  ResultWindowState,
  TestResult,
  TranslationEngine,
} from "../shared/types";

const api = {
  capture: {
    cancel: () => ipcRenderer.send("capture:cancel"),
    confirm: (rect: CaptureRect) => ipcRenderer.send("capture:confirm", { rect }),
    copy: (text: string) => ipcRenderer.invoke("result:copy", text) as Promise<TestResult>,
    getOcrOptions: () => ipcRenderer.invoke("ocr:get-options") as Promise<OcrOptions>,
    saveOcrOptions: (options: OcrOptions) => ipcRenderer.invoke("ocr:save-options", options) as Promise<TestResult>,
    retryTranslate: (engine: TranslationEngine) => ipcRenderer.send("result:retry-translate", engine),
    openResult: () => ipcRenderer.send("capture:open-result"),
    onState: (callback: (state: ResultWindowState) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, state: ResultWindowState) => callback(state);
      ipcRenderer.on("capture:state", listener);
      return () => ipcRenderer.removeListener("capture:state", listener);
    },
    onReset: (callback: (payload: CaptureResetPayload) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, payload: CaptureResetPayload) => callback(payload);
      ipcRenderer.on("capture:reset", listener);
      return () => ipcRenderer.removeListener("capture:reset", listener);
    },
  },
  result: {
    ready: () => ipcRenderer.invoke("result:get-state") as Promise<ResultWindowState>,
    onState: (callback: (state: ResultWindowState) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, state: ResultWindowState) => callback(state);
      ipcRenderer.on("result:state", listener);
      return () => ipcRenderer.removeListener("result:state", listener);
    },
    copy: (text: string) => ipcRenderer.invoke("result:copy", text) as Promise<TestResult>,
    getOcrOptions: () => ipcRenderer.invoke("ocr:get-options") as Promise<OcrOptions>,
    saveOcrOptions: (options: OcrOptions) => ipcRenderer.invoke("ocr:save-options", options) as Promise<TestResult>,
    retryOcr: () => ipcRenderer.send("result:retry-ocr"),
    translateText: (text: string, engine: TranslationEngine, sourceLanguage?: string, targetLanguage?: string) =>
      ipcRenderer.invoke("result:translate-text", { text, engine, sourceLanguage, targetLanguage }) as Promise<TestResult>,
    retryTranslate: (engine: TranslationEngine) => ipcRenderer.send("result:retry-translate", engine),
    close: () => ipcRenderer.send("result:close"),
  },
  settings: {
    getConfig: () => ipcRenderer.invoke("settings:get-config") as Promise<AppConfig>,
    saveConfig: (config: AppConfig, validateGoogle = false) =>
      ipcRenderer.invoke("settings:save-config", config, validateGoogle) as Promise<TestResult>,
    getConfigPath: () => ipcRenderer.invoke("settings:get-config-path") as Promise<string>,
    testOcr: (config: AppConfig) => ipcRenderer.invoke("settings:test-ocr", config) as Promise<TestResult>,
    testBaiduOcr: (config: AppConfig) => ipcRenderer.invoke("settings:test-baidu-ocr", config) as Promise<TestResult>,
    testTencentOcr: (config: AppConfig) => ipcRenderer.invoke("settings:test-tencent-ocr", config) as Promise<TestResult>,
    testDeepLX: (config: AppConfig) => ipcRenderer.invoke("settings:test-deeplx", config) as Promise<TestResult>,
    testAI: (config: AppConfig) => ipcRenderer.invoke("settings:test-ai", config) as Promise<TestResult>,
    testGoogle: (config: AppConfig) => ipcRenderer.invoke("settings:test-google", config) as Promise<TestResult>,
    getAIModels: (config: AppConfig) => ipcRenderer.invoke("settings:get-ai-models", config) as Promise<AIModel[]>,
  },
};

contextBridge.exposeInMainWorld("snaptrans", api);

export type SnapTransApi = typeof api;
