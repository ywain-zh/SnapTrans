import { app, BrowserWindow, clipboard, globalShortcut, ipcMain, Menu, nativeImage, screen, Tray } from "electron";
import { join } from "node:path";
import type { AppConfig, CaptureMode, CapturePayload, CaptureRect, OcrOptions, ResultWindowState, TestResult, TranslationEngine } from "../shared/types";
import { DEFAULT_CONFIG } from "../shared/types";
import { AUTO_LANGUAGE, detectLanguageFromText, normalizeLanguageCode } from "../shared/languages";
import { testBaiduOcr } from "./services/baiduOcr";
import { ConfigStore } from "./services/configStore";
import { getAIModels, testAI } from "./services/aiTranslator";
import { testDeepLX } from "./services/deeplxTranslator";
import { testGoogle, validateGoogleCredentials } from "./services/googleTranslator";
import { captureSelection, cleanupStaleCaptureFiles } from "./services/screenshot";
import { errorMessage } from "./services/security";
import { recognizeOcr, testOcr } from "./services/ocrService";
import { testTencentOcr } from "./services/tencentOcr";
import { translateText } from "./services/translator";

const isDev = !app.isPackaged;
const preload = join(__dirname, "../preload/index.cjs");
const configStore = new ConfigStore(join(app.getPath("userData"), "config.json"));
const windowsAppId = "com.snaptrans.desktop";
const resultHomeSize = { width: 1040, height: 630 };
const longTextThreshold = 500;

let tray: Tray | null = null;
let captureWindow: BrowserWindow | null = null;
let captureWindowReady: Promise<void> | null = null;
let resultWindow: BrowserWindow | null = null;
let settingsWindow: BrowserWindow | null = null;
let registeredShortcuts: Partial<Record<CaptureMode, string>> = {};
let activeCaptureMode: CaptureMode = "translate";
let captureInProgress = false;
let lastRect: CaptureRect | null = null;
let lastImageBase64 = "";
let currentState: ResultWindowState = {
  status: "idle",
  mode: "translate",
  sourceText: "",
  translatedText: "",
  engine: DEFAULT_CONFIG.defaultEngine,
  sourceLanguage: AUTO_LANGUAGE,
  targetLanguage: DEFAULT_CONFIG.defaultTargetLanguage,
  message: "等待截屏",
};

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

if (process.platform === "win32") {
  app.setAppUserModelId(windowsAppId);
}

app.on("second-instance", () => {
  createSettingsWindow();
});

app.whenReady().then(() => {
  cleanupStaleCaptureFiles();
  ensureConfig();
  registerIpc();
  createTray();
  registerShortcuts();
  prewarmCaptureWindow();
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  registeredShortcuts = {};
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    settingsWindow = null;
  }
});

function ensureConfig(): AppConfig {
  const config = configStore.read();
  configStore.write(config);
  app.setLoginItemSettings({ openAtLogin: config.autoStart });
  return config;
}

function createTray(): void {
  tray = new Tray(getTrayIcon());
  tray.setToolTip("SnapTrans 简易截屏翻译");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "开始截屏翻译", click: () => startCapture("translate") },
    { label: "开始 OCR 识别", click: () => startCapture("ocr") },
    { label: "主页", click: () => createResultWindow() },
    { label: "设置", click: () => createSettingsWindow() },
    { label: "更新", click: () => relaunchForUpdate() },
    { type: "separator" },
    { label: "退出", click: () => app.exit() },
  ]));
  tray.on("double-click", () => startCapture("translate"));
}

function relaunchForUpdate(): void {
  app.relaunch({ execPath: process.execPath });
  app.exit(0);
}

function registerShortcuts(config = configStore.read()): TestResult {
  const shortcuts = getConfiguredShortcuts(config);
  const validation = validateShortcuts(shortcuts);
  if (!validation.ok) return validation;

  const previous = { ...registeredShortcuts };
  unregisterRegisteredShortcuts();

  const registered: Partial<Record<CaptureMode, string>> = {};
  const registerResult = registerShortcutForMode("translate", shortcuts.translate, registered);
  if (!registerResult.ok) {
    restoreShortcuts(previous);
    return registerResult;
  }

  const registerOcrResult = registerShortcutForMode("ocr", shortcuts.ocr, registered);
  if (!registerOcrResult.ok) {
    unregisterShortcutMap(registered);
    restoreShortcuts(previous);
    return registerOcrResult;
  }

  registeredShortcuts = registered;
  return { ok: true, message: "快捷键已注册" };
}

function getConfiguredShortcuts(config: AppConfig): Record<CaptureMode, string> {
  return {
    translate: (config.shortcut || DEFAULT_CONFIG.shortcut).trim(),
    ocr: (config.ocrShortcut || DEFAULT_CONFIG.ocrShortcut).trim(),
  };
}

function validateShortcuts(shortcuts: Record<CaptureMode, string>): TestResult {
  if (!shortcuts.translate) return { ok: false, message: "截屏翻译快捷键不能为空" };
  if (!shortcuts.ocr) return { ok: false, message: "截屏 OCR 快捷键不能为空" };
  if (shortcuts.translate.toLowerCase() === shortcuts.ocr.toLowerCase()) {
    return { ok: false, message: "截屏翻译和截屏 OCR 不能使用同一个快捷键" };
  }
  return { ok: true, message: "快捷键校验通过" };
}

function registerShortcutForMode(mode: CaptureMode, shortcut: string, target: Partial<Record<CaptureMode, string>>): TestResult {
  let ok = false;
  try {
    ok = globalShortcut.register(shortcut, () => startCapture(mode));
  } catch {
    ok = false;
  }

  if (!ok) {
    const label = mode === "ocr" ? "截屏 OCR" : "截屏翻译";
    const message = `${label}快捷键注册失败：${shortcut}`;
    currentState = { ...currentState, status: "idle", message };
    return { ok: false, message };
  }

  target[mode] = shortcut;
  return { ok: true, message: "快捷键已注册" };
}

function unregisterRegisteredShortcuts(): void {
  unregisterShortcutMap(registeredShortcuts);
  registeredShortcuts = {};
}

function unregisterShortcutMap(shortcuts: Partial<Record<CaptureMode, string>>): void {
  Object.values(shortcuts).forEach((shortcut) => {
    if (shortcut) globalShortcut.unregister(shortcut);
  });
}

function restoreShortcuts(shortcuts: Partial<Record<CaptureMode, string>>): void {
  const restored: Partial<Record<CaptureMode, string>> = {};
  if (shortcuts.translate) registerShortcutForMode("translate", shortcuts.translate, restored);
  if (shortcuts.ocr) registerShortcutForMode("ocr", shortcuts.ocr, restored);
  registeredShortcuts = restored;
}

function startCapture(mode: CaptureMode = "translate"): void {
  void startCaptureInternal(mode);
}

function prewarmCaptureWindow(): void {
  if (captureWindow && !captureWindow.isDestroyed()) return;
  captureWindow = createCaptureWindow();
}

async function startCaptureInternal(mode: CaptureMode = "translate"): Promise<void> {
  if (captureInProgress) {
    captureWindow?.show();
    captureWindow?.focus();
    return;
  }
  const config = configStore.read();
  try {
    activeCaptureMode = mode;
    const targetDisplay = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    if (!captureWindow || captureWindow.isDestroyed()) captureWindow = createCaptureWindow();
    await waitForCaptureWindowReady(captureWindow);
    if (!captureWindow || captureWindow.isDestroyed()) return;
    captureWindow.setBounds(targetDisplay.bounds);
    prepareCaptureLaunch(captureWindow, mode, targetDisplay.bounds);
    captureWindow.show();
    captureWindow.focus();
    captureWindow.setAlwaysOnTop(true, "screen-saver");
  } catch (error) {
    updateState({
      ...currentState,
      mode,
      status: "ocr-error",
      message: errorMessage(error, config),
    });
  }
}

function createCaptureWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: screen.getPrimaryDisplay().bounds.width,
    height: screen.getPrimaryDisplay().bounds.height,
    x: screen.getPrimaryDisplay().bounds.x,
    y: screen.getPrimaryDisplay().bounds.y,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    fullscreenable: true,
    hasShadow: false,
    icon: getWindowIcon(),
    autoHideMenuBar: true,
    webPreferences: {
      preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  win.setAlwaysOnTop(true, "screen-saver");
  win.setContentProtection(true);
  captureWindowReady = new Promise((resolve) => {
    win.webContents.once("did-finish-load", () => resolve());
    win.webContents.once("did-fail-load", () => resolve());
  });
  loadRenderer(win, "capture.html");
  win.on("closed", () => {
    if (captureWindow === win) {
      captureWindow = null;
      captureWindowReady = null;
    }
  });
  return win;
}

function createResultWindow(rect?: CaptureRect): BrowserWindow {
  const bounds = rect ? getResultBounds(rect) : getResultHomeBounds();
  const shouldFloat = true;
  if (resultWindow && !resultWindow.isDestroyed()) {
    resultWindow.setBounds(bounds);
    resultWindow.setAlwaysOnTop(shouldFloat, shouldFloat ? "floating" : "normal");
    if (!resultWindow.isVisible()) resultWindow.show();
    resultWindow.focus();
    return resultWindow;
  }

  resultWindow = new BrowserWindow({
    ...bounds,
    show: false,
    frame: false,
    transparent: true,
    resizable: true,
    minWidth: 760,
    minHeight: 480,
    skipTaskbar: false,
    alwaysOnTop: shouldFloat,
    icon: getWindowIcon(),
    autoHideMenuBar: true,
    webPreferences: {
      preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  resultWindow.setAlwaysOnTop(shouldFloat, shouldFloat ? "floating" : "normal");
  loadRenderer(resultWindow, "result.html");
  resultWindow.once("ready-to-show", () => resultWindow?.show());
  return resultWindow;
}

function createSettingsWindow(): void {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.focus();
    return;
  }

  settingsWindow = new BrowserWindow({
    width: 820,
    height: 620,
    minWidth: 760,
    minHeight: 560,
    title: "SnapTrans 设置",
    icon: getWindowIcon(),
    autoHideMenuBar: true,
    webPreferences: {
      preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  lockWindowTitle(settingsWindow, "SnapTrans 设置");
  loadRenderer(settingsWindow, "settings.html");
  settingsWindow.on("closed", () => {
    settingsWindow = null;
  });
}

function registerIpc(): void {
  ipcMain.on("capture:cancel", () => hideCapture());
  ipcMain.on("capture:open-result", () => {
    createResultWindow();
    hideCapture();
  });
  ipcMain.on("capture:confirm", (_event, payload: CapturePayload) => {
    void handleCapture(payload.rect, activeCaptureMode);
  });

  ipcMain.handle("result:get-state", () => currentState);
  ipcMain.handle("result:copy", (_event, text: string): TestResult => {
    try {
      clipboard.writeText(text);
      return { ok: true, message: "已复制" };
    } catch (error) {
      return { ok: false, message: errorMessage(error, configStore.read()) };
    }
  });
  ipcMain.handle("ocr:get-options", () => getOcrOptions());
  ipcMain.handle("ocr:save-options", (_event, options: OcrOptions): TestResult => saveOcrOptions(options));
  ipcMain.handle("result:translate-text", (_event, payload: { text: string; engine: TranslationEngine; sourceLanguage?: string; targetLanguage?: string }) =>
    translateManualText(payload.text, payload.engine, payload.sourceLanguage, payload.targetLanguage),
  );
  ipcMain.on("result:retry-ocr", () => {
    if (lastRect) {
      void handleCapture(lastRect, currentState.mode);
      return;
    }
    updateState({ ...currentState, status: "idle", message: "暂无可重新识别的截屏" });
  });
  ipcMain.on("result:retry-translate", (_event, engine: TranslationEngine) => {
    void retryTranslate(engine);
  });
  ipcMain.on("result:close", () => resultWindow?.hide());

  ipcMain.handle("settings:get-config", () => configStore.read());
  ipcMain.handle("settings:get-config-path", () => configStore.getPath());
  ipcMain.handle("settings:save-config", (_event, config: AppConfig, validateGoogle = false): TestResult => {
    try {
      const shortcutValidation = validateShortcuts(getConfiguredShortcuts(config));
      if (!shortcutValidation.ok) return shortcutValidation;
      if (validateGoogle || config.defaultEngine === "google") {
        const googleValidation = validateGoogleCredentials(config);
        if (!googleValidation.ok) return googleValidation;
      }
      configStore.write(config);
      app.setLoginItemSettings({ openAtLogin: config.autoStart });
      const shortcutResult = registerShortcuts(config);
      if (!shortcutResult.ok) return { ok: false, message: `配置已保存，但${shortcutResult.message}` };
      return { ok: true, message: "配置已保存" };
    } catch (error) {
      return { ok: false, message: errorMessage(error, config) };
    }
  });
  ipcMain.handle("settings:test-ocr", (_event, config: AppConfig) => testOcr(config));
  ipcMain.handle("settings:test-baidu-ocr", (_event, config: AppConfig) => testBaiduOcr(config));
  ipcMain.handle("settings:test-tencent-ocr", (_event, config: AppConfig) => testTencentOcr(config));
  ipcMain.handle("settings:test-deeplx", (_event, config: AppConfig) => testDeepLX(config));
  ipcMain.handle("settings:test-ai", (_event, config: AppConfig) => testAI(config));
  ipcMain.handle("settings:test-google", (_event, config: AppConfig) => testGoogle(config));
  ipcMain.handle("settings:get-ai-models", (_event, config: AppConfig) => getAIModels(config));
}

async function handleCapture(rect: CaptureRect, mode: CaptureMode = "translate"): Promise<void> {
  if (captureInProgress) return;
  captureInProgress = true;
  activeCaptureMode = mode;
  lastRect = rect;
  const config = configStore.read();
  try {
    updateState({
      status: "capturing",
      mode,
      sourceText: "",
      translatedText: "",
      engine: config.defaultEngine,
      sourceLanguage: AUTO_LANGUAGE,
      targetLanguage: config.defaultTargetLanguage,
      message: mode === "ocr" ? "正在截图识别" : "正在截图",
      rect,
    });

    lastImageBase64 = await captureSelection(rect);
    updateState({ ...currentState, status: "recognizing", mode, message: "正在识别文字" });
    const ocr = await recognizeOcr(lastImageBase64, config);
    const sourceLanguage = normalizeLanguageCode(ocr.language === AUTO_LANGUAGE ? detectLanguageFromText(ocr.text) : ocr.language);
    const shouldOpenResultWindow = ocr.text.trim().length > longTextThreshold;

    if (mode === "ocr") {
      updateState({
        ...currentState,
        mode,
        sourceText: ocr.text,
        translatedText: "",
        sourceLanguage,
        status: "ocr-done",
        message: "识别完成",
      });
      if (shouldOpenResultWindow) {
        hideCapture();
        createResultWindow();
      }
      return;
    }

    updateState({ ...currentState, mode, sourceText: ocr.text, sourceLanguage, status: "translating", message: "正在翻译" });
    if (shouldOpenResultWindow) {
      hideCapture();
      createResultWindow();
    }
    const translated = await translateText(config.defaultEngine, ocr.text, config.defaultTargetLanguage, config, sourceLanguage);
    updateState({
      ...currentState,
      mode,
      status: "done",
      sourceText: ocr.text,
      translatedText: translated.text,
      engine: translated.engine,
      sourceLanguage: translated.sourceLanguage,
      targetLanguage: translated.targetLanguage,
      message: "翻译完成",
    });
  } catch (error) {
    const message = errorMessage(error, config);
    updateState({
      ...currentState,
      mode,
      status: currentState.sourceText ? "translate-error" : "ocr-error",
      message,
    });
  } finally {
    captureInProgress = false;
  }
}

async function retryTranslate(engine: TranslationEngine): Promise<void> {
  await translateManualText(currentState.sourceText, engine, currentState.sourceLanguage, currentState.targetLanguage);
}

async function translateManualText(text: string, engine: TranslationEngine, sourceLanguage = AUTO_LANGUAGE, targetLanguage?: string): Promise<TestResult> {
  const config = configStore.read();
  const sourceText = text.trim();
  const normalizedSource = normalizeLanguageCode(sourceLanguage === AUTO_LANGUAGE ? detectLanguageFromText(sourceText) : sourceLanguage);
  const normalizedTarget = normalizeLanguageCode(targetLanguage || config.defaultTargetLanguage, "ZH");
  if (!sourceText) {
    const message = "请输入要翻译的原文";
    updateState({
      ...currentState,
      status: "idle",
      sourceText: "",
      translatedText: "",
      engine,
      sourceLanguage: AUTO_LANGUAGE,
      targetLanguage: normalizedTarget,
      message,
    });
    return { ok: false, message };
  }

  try {
    updateState({
      ...currentState,
      status: "translating",
      sourceText,
      translatedText: "",
      engine,
      sourceLanguage: normalizedSource,
      targetLanguage: normalizedTarget,
      message: "正在翻译",
    });
    const translated = await translateText(engine, sourceText, normalizedTarget, config, normalizedSource);
    updateState({
      ...currentState,
      status: "done",
      sourceText,
      translatedText: translated.text,
      engine: translated.engine,
      sourceLanguage: translated.sourceLanguage,
      targetLanguage: translated.targetLanguage,
      message: "翻译完成",
    });
    return { ok: true, message: "翻译完成" };
  } catch (error) {
    const message = errorMessage(error, config);
    updateState({ ...currentState, status: "translate-error", message });
    return { ok: false, message };
  }
}

function updateState(state: ResultWindowState): void {
  currentState = state;
  captureWindow?.webContents.send("capture:state", currentState);
  resultWindow?.webContents.send("result:state", currentState);
}

function getOcrOptions(): OcrOptions {
  const config = configStore.read();
  return {
    multiLanguage: config.baiduOcr.multiLanguage,
    ignoreLineBreaks: config.baiduOcr.ignoreLineBreaks,
  };
}

function saveOcrOptions(options: OcrOptions): TestResult {
  try {
    const config = configStore.read();
    configStore.write({
      ...config,
      baiduOcr: {
        ...config.baiduOcr,
        multiLanguage: Boolean(options.multiLanguage),
        ignoreLineBreaks: Boolean(options.ignoreLineBreaks),
      },
    });
    return { ok: true, message: "OCR 选项已保存" };
  } catch (error) {
    return { ok: false, message: errorMessage(error, configStore.read()) };
  }
}

function hideCapture(): void {
  captureWindow?.hide();
}

async function waitForCaptureWindowReady(win: BrowserWindow): Promise<void> {
  if (captureWindowReady) await captureWindowReady;
  if (win.isDestroyed()) return;
}

function prepareCaptureLaunch(win: BrowserWindow, mode: CaptureMode, displayBounds: CaptureRect): void {
  win.webContents.send("capture:reset", {
    mode,
    displayBounds,
  });
}

function loadRenderer(win: BrowserWindow, file: string): void {
  if (isDev) {
    const port = process.env.ELECTRON_RENDERER_URL;
    if (port) {
      win.loadURL(`${port}/${file}`);
      return;
    }
  }
  win.loadFile(join(__dirname, `../renderer/${file}`));
}

function lockWindowTitle(win: BrowserWindow, title: string): void {
  win.on("page-title-updated", (event) => {
    event.preventDefault();
    win.setTitle(title);
  });
}

function getAssetPath(file: string): string {
  const assetRoot = app.isPackaged ? join(process.resourcesPath, "build") : join(app.getAppPath(), "build");
  return join(assetRoot, file);
}

function getTrayIcon(): Electron.NativeImage {
  const trayIcon = nativeImage.createFromPath(getAssetPath(process.platform === "win32" ? "tray.ico" : "tray.png"));
  if (!trayIcon.isEmpty()) return trayIcon;

  const fallback = getWindowIcon();
  return fallback.isEmpty() ? nativeImage.createEmpty() : fallback.resize({ width: 16, height: 16 });
}

function getWindowIcon(): Electron.NativeImage {
  const appIcon = nativeImage.createFromPath(getAssetPath("app.png"));
  if (!appIcon.isEmpty()) return appIcon;

  return nativeImage.createFromPath(getAssetPath("icon.ico"));
}

function getResultHomeBounds(): Electron.Rectangle {
  const { workArea } = screen.getPrimaryDisplay();
  const margin = 24;
  const width = Math.min(resultHomeSize.width, workArea.width - margin * 2);
  const height = Math.min(resultHomeSize.height, workArea.height - margin * 2);
  const x = Math.round(workArea.x + (workArea.width - width) / 2);
  const y = Math.round(workArea.y + (workArea.height - height) / 2);
  return { x, y, width, height };
}

function getResultBounds(rect: CaptureRect): Electron.Rectangle {
  const display = screen.getDisplayNearestPoint({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
  const width = Math.min(resultHomeSize.width, display.workArea.width - 16);
  const height = Math.min(resultHomeSize.height, display.workArea.height - 16);
  const margin = 8;
  const right = display.workArea.x + display.workArea.width;
  const bottom = display.workArea.y + display.workArea.height;
  let x = Math.round(rect.x);
  let y = Math.round(rect.y + rect.height + margin);

  if (x + width > right) x = right - width - margin;
  if (y + height > bottom) y = Math.round(rect.y - height - margin);
  if (x < display.workArea.x) x = display.workArea.x + margin;
  if (y < display.workArea.y) y = display.workArea.y + margin;

  return { x, y, width, height };
}
