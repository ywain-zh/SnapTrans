import "../../styles/global.css";
import "./settings.css";
import appIconUrl from "../../../../src-tauri/icons/128x128.png";
import { DEFAULT_CONFIG, type AppConfig, type OcrProvider, type TestResult, type TranslationEngine } from "../../shared/types";
import { SUPPORTED_LANGUAGES, normalizeLanguageCode } from "../../shared/languages";
import { normalizeTranslationServices } from "../../shared/translationServices";
import { TranslationServiceSettings } from "../../components/translationServiceSettings";
import { OcrServiceSettings, ocrServiceSettingsHtml } from "../../components/ocrServiceSettings";
import { checkForUpdate, downloadAndInstallUpdate, getCurrentVersion, toUpdateErrorMessage } from "../../services/updater";
import type { Update } from "@tauri-apps/plugin-updater";

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) throw new Error("App root not found");

let config: AppConfig = cloneConfig(DEFAULT_CONFIG);
let serviceSettings: TranslationServiceSettings;
let ocrSettings: OcrServiceSettings;
let pendingUpdate: Update | null = null;
let updateBusy = false;
type ProviderTestState = "idle" | "loading" | "success" | "error";

const navIcons = {
  general: `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 6h13M3.5 14h13M7.5 3.75v4.5M12.5 11.75v4.5"/></svg>`,
  ocr: `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6.25 3.25H4.5a1.25 1.25 0 0 0-1.25 1.25v1.75M13.75 3.25h1.75a1.25 1.25 0 0 1 1.25 1.25v1.75M6.25 16.75H4.5a1.25 1.25 0 0 1-1.25-1.25v-1.75M13.75 16.75h1.75a1.25 1.25 0 0 0 1.25-1.25v-1.75M6.5 7.5h7v5h-7z"/></svg>`,
  services: `<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.25"/><path d="M2.9 10h14.2M10 2.75c2 1.95 3 4.37 3 7.25s-1 5.3-3 7.25M10 2.75c-2 1.95-3 4.37-3 7.25s1 5.3 3 7.25"/></svg>`,
  about: `<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.25"/><path d="M10 8.5v4.25M10 5.9h.01"/></svg>`,
};

const secretVisibilityIcons = {
  show: `<svg class="secret-toggle-icon secret-toggle-icon--show" viewBox="0 0 24 24" aria-hidden="true"><path d="M2.06 12.35a1 1 0 0 1 0-.7C3.8 7.8 7.2 5.5 12 5.5s8.2 2.3 9.94 6.15a1 1 0 0 1 0 .7C20.2 16.2 16.8 18.5 12 18.5S3.8 16.2 2.06 12.35Z"/><circle cx="12" cy="12" r="3"/></svg>`,
  hide: `<svg class="secret-toggle-icon secret-toggle-icon--hide" viewBox="0 0 24 24" aria-hidden="true"><path d="m3 3 18 18"/><path d="M10.6 5.6A10.7 10.7 0 0 1 12 5.5c4.8 0 8.2 2.3 9.94 6.15a1 1 0 0 1 0 .7 11 11 0 0 1-2.1 3.1M6.4 6.4a10.4 10.4 0 0 0-4.34 5.25 1 1 0 0 0 0 .7C3.8 16.2 7.2 18.5 12 18.5c1.6 0 3-.25 4.25-.72"/><path d="M9.9 9.9A3 3 0 0 0 14.1 14.1"/></svg>`,
};

function secretFieldHtml(label: string, inputId: string, autocomplete = "off"): string {
  return `<div class="field"><label class="field-label" for="${inputId}">${label}</label><div class="secret-input-control"><input id="${inputId}" type="password" class="form-input" autocomplete="${autocomplete}" /><button type="button" class="secret-toggle" data-secret-toggle="${inputId}" data-secret-label="${label}" aria-label="显示 ${label}" aria-pressed="false" title="显示 ${label}">${secretVisibilityIcons.show}${secretVisibilityIcons.hide}</button></div></div>`;
}

app.innerHTML = `
  <div class="settings-window">
    <aside class="sidebar">
      <nav class="sidebar-nav" aria-label="设置导航">
        <button type="button" class="nav-item active" data-target="basic" aria-current="page">${navIcons.general}<span>常规</span></button>
        <button type="button" class="nav-item" data-target="ocr">${navIcons.ocr}<span>OCR 服务</span></button>
        <button type="button" class="nav-item" data-target="services">${navIcons.services}<span>翻译服务</span></button>
        <button type="button" class="nav-item" data-target="about">${navIcons.about}<span>关于</span></button>
      </nav>
    </aside>
    <main class="content-area">
      <section id="basic" class="panel active" aria-labelledby="basic-title">
        <div class="panel-inner">
          <header class="panel-header">
            <h1 id="basic-title">常规</h1>
          </header>

          <section class="setting-section">
            <div class="setting-row">
              <label class="setting-row-title" for="defaultEngine">默认翻译引擎</label>
              <div class="setting-row-control">
                <select id="defaultEngine" class="form-input">
                  <option value="builtin-google">谷歌翻译</option>
                  <option value="ai">AI 翻译</option>
                </select>
              </div>
            </div>
            <div class="setting-row">
              <label class="setting-row-title" for="defaultTargetLanguage">默认目标语言</label>
              <div class="setting-row-control">
                <select id="defaultTargetLanguage" class="form-input">${languageOptionsHtml()}</select>
              </div>
            </div>
          </section>

          <section class="setting-section">
            <div class="setting-row">
              <label class="setting-row-title" for="shortcut">截屏翻译快捷键</label>
              <div class="setting-row-control">
                <input id="shortcut" class="form-input shortcut-input" readonly placeholder="点击录入" />
              </div>
            </div>
            <div class="setting-row">
              <label class="setting-row-title" for="ocrShortcut">截屏 OCR 快捷键</label>
              <div class="setting-row-control">
                <input id="ocrShortcut" class="form-input shortcut-input" readonly placeholder="点击录入" />
              </div>
            </div>
          </section>

          <section class="setting-section">
            <label class="setting-row" for="autoStart">
              <span class="setting-row-title">开机自动启动</span>
              <span class="setting-row-control">
                <span class="ui-switch">
                  <input id="autoStart" type="checkbox" />
                  <span class="ui-switch-track" aria-hidden="true"></span>
                </span>
              </span>
            </label>
            <label class="setting-row" for="minimizeToTray">
              <span class="setting-row-title">启动后最小化到托盘</span>
              <span class="setting-row-control">
                <span class="ui-switch">
                  <input id="minimizeToTray" type="checkbox" />
                  <span class="ui-switch-track" aria-hidden="true"></span>
                </span>
              </span>
            </label>
            <div class="setting-row">
              <label class="setting-row-title" for="memoryProfile">窗口回收策略</label>
              <div class="setting-row-control">
                <select id="memoryProfile" class="form-input">
                  <option value="balanced">平衡模式</option>
                  <option value="ultra-low">极致省内存</option>
                </select>
              </div>
            </div>
          </section>
        </div>
      </section>

      <section id="ocr" class="panel panel--workspace" aria-label="OCR 服务">
        <div id="ocr-service-settings">${ocrServiceSettingsHtml(secretFieldHtml)}</div>
      </section>

      <section id="services" class="panel panel--workspace" aria-label="翻译服务">
        <div id="translation-service-settings"></div>
      </section>

      <section id="about" class="panel panel--about" aria-labelledby="about-title">
        <div class="panel-inner about-inner">
          <header class="about-brand-header">
            <img class="about-app-icon" src="${appIconUrl}" alt="SnapTrans" />
            <div class="about-brand-copy">
              <div class="about-title-row">
                <h1 id="about-title">SnapTrans</h1>
                <span id="appVersion" class="ui-pill ui-pill--accent">v1.0.1</span>
              </div>
              <p class="about-tagline">轻量、快速的 Windows 桌面截屏翻译与 OCR 工具</p>
            </div>
          </header>

          <section class="about-section">
            <div class="about-row">
              <span class="about-row-label">版本更新</span>
              <div class="about-row-value about-row-value--inline">
                <button id="check-update" type="button" class="btn-base btn-default btn-sm">检查更新</button>
                <button id="install-update" type="button" class="btn-base btn-primary btn-sm" hidden>立即更新</button>
                <span id="updateStatus" class="inline-status" role="status" aria-live="polite"></span>
              </div>
            </div>
            <div id="updateDetails" class="about-update-card" hidden>
              <div id="updateVersionMeta" class="about-update-meta"></div>
              <pre id="updateNotes" class="about-update-notes"></pre>
              <progress id="updateProgress" class="about-update-progress" max="100" value="0" hidden></progress>
            </div>
          </section>

          <section class="about-section">
            <div class="about-row">
              <span class="about-row-label">配置文件</span>
              <div class="about-row-value about-path-row">
                <code id="configPath" class="about-path-code">读取中…</code>
                <button id="copy-config-path" type="button" class="btn-base btn-ghost btn-xs">复制</button>
              </div>
            </div>
            <div class="about-row">
              <span class="about-row-label">项目主页</span>
              <div class="about-row-value">
                <span class="about-text-muted">github.com/ywain-zh/SnapTrans</span>
              </div>
            </div>
            <div class="about-row">
              <span class="about-row-label">开源协议</span>
              <div class="about-row-value">
                <span class="about-text-muted">MIT License</span>
              </div>
            </div>
          </section>
        </div>
      </section>

      <footer id="floating-save-bar" class="save-bar" data-visible="true" data-dirty="false">
        <div class="save-bar-left">
          <span class="save-dirty-dot" aria-hidden="true"></span>
          <span id="floatingSaveStatus" class="inline-status" role="status" aria-live="polite"></span>
        </div>
        <button id="save-config" type="button" class="btn-base btn-primary">保存设置</button>
      </footer>
      <div id="status" class="status-line" role="status" aria-live="polite"></div>
    </main>
  </div>
`;

ocrSettings = new OcrServiceSettings(document.querySelector<HTMLElement>("#ocr-service-settings")!, () => markDirty());
serviceSettings = new TranslationServiceSettings(
  document.querySelector<HTMLElement>("#translation-service-settings")!,
  () => config,
  readConfig,
  showResult,
  () => markDirty(),
);
bindNavigation();
bindActions();
renderConfig();
void init();

async function init(): Promise<void> {
  try {
    const settings = getSettingsApi();
    config = await settings.getConfig();
    renderConfig();
    setDirty(false);
    const [configPath, version] = await Promise.all([settings.getConfigPath(), getCurrentVersion()]);
    document.querySelector<HTMLParagraphElement>("#configPath")!.textContent = configPath;
    document.querySelector<HTMLElement>("#appVersion")!.textContent = `v${version}`;
    settings.onCheckUpdateRequested(() => {
      switchPanel("about");
      void handleCheckUpdate();
    });
  } catch (error) {
    showResult({ ok: false, message: `设置初始化失败：${errorMessage(error)}` });
  }
}

function switchPanel(target: string): void {
  const navItems = Array.from(document.querySelectorAll<HTMLElement>(".nav-item"));
  const panels = Array.from(document.querySelectorAll<HTMLElement>(".panel"));
  navItems.forEach((nav) => {
    const active = nav.dataset.target === target;
    nav.classList.toggle("active", active);
    if (active) nav.setAttribute("aria-current", "page");
    else nav.removeAttribute("aria-current");
  });
  panels.forEach((panel) => panel.classList.toggle("active", panel.id === target));
  updateFloatingSaveBar(target);
}

function bindNavigation(): void {
  const navItems = Array.from(document.querySelectorAll<HTMLElement>(".nav-item"));
  navItems.forEach((item) => {
    item.addEventListener("click", () => {
      switchPanel(item.dataset.target ?? "basic");
    });
  });

  updateFloatingSaveBar(document.querySelector<HTMLElement>(".nav-item.active")?.dataset.target ?? "basic");
}

function updateFloatingSaveBar(target: string): void {
  const bar = document.querySelector<HTMLElement>("#floating-save-bar");
  if (!bar) return;
  const visible = target !== "about";
  bar.dataset.visible = String(visible);
  bar.setAttribute("aria-hidden", String(!visible));
  clearFloatingSaveStatus();
}

function setDirty(dirty: boolean): void {
  const bar = document.querySelector<HTMLElement>("#floating-save-bar");
  if (bar) bar.dataset.dirty = String(dirty);
}

function markDirty(): void {
  clearFloatingSaveStatus();
  setDirty(true);
}

function bindActions(): void {
  document.querySelector("#save-config")?.addEventListener("click", () => {
    void handleSave();
  });

  const contentArea = document.querySelector<HTMLElement>(".content-area");
  const handleFieldDirty = (event: Event) => {
    const target = event.target as HTMLElement | null;
    if (!target || target.closest("dialog")) return;
    markDirty();
  };
  contentArea?.addEventListener("input", handleFieldDirty);
  contentArea?.addEventListener("change", handleFieldDirty);

  window.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      if (document.activeElement?.classList.contains("shortcut-input")) return;
      if (document.querySelector("dialog[open]")) return;
      const activePanel = document.querySelector<HTMLElement>(".panel.active")?.id ?? "";
      if (activePanel === "about") return;
      event.preventDefault();
      void handleSave();
    }
  });

  document.querySelector("#check-update")?.addEventListener("click", () => {
    void handleCheckUpdate();
  });
  document.querySelector("#install-update")?.addEventListener("click", () => {
    void handleInstallUpdate();
  });
  document.querySelector("#copy-config-path")?.addEventListener("click", () => {
    const pathText = document.querySelector<HTMLElement>("#configPath")?.textContent?.trim() ?? "";
    if (!pathText) return;
    const copyBtn = document.querySelector<HTMLButtonElement>("#copy-config-path");
    const done = () => {
      if (!copyBtn) return;
      copyBtn.textContent = "已复制";
      window.setTimeout(() => {
        copyBtn.textContent = "复制";
      }, 1500);
    };
    const apiCopy = window.snaptrans?.result?.copy;
    if (apiCopy) {
      void apiCopy(pathText).then((res) => {
        if (res.ok) done();
      });
    } else if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(pathText).then(done);
    }
  });

  bindShortcutRecorder();
  bindSecretVisibility();
  bindTestAction("test-windows-ocr", "windowsOcrStatus", () => getSettingsApi().testWindowsOcr(readConfig()));
  bindProviderTestReset("tencentProviderStatus", "tencentStatus", ["tencentSecretId", "tencentSecretKey"]);
  bindProviderTestReset("baiduProviderStatus", "baiduStatus", ["baiduApiKey", "baiduSecretKey"]);
  bindTestAction("test-tencent-ocr", "tencentStatus", () => getSettingsApi().testTencentOcr(readConfig()), "tencentProviderStatus");
  bindTestAction("test-baidu-ocr", "baiduStatus", () => getSettingsApi().testBaiduOcr(readConfig()), "baiduProviderStatus");
}

function bindTestAction(buttonId: string, statusId: string, action: () => Promise<TestResult>, providerStatusId?: string): void {
  document.querySelector(`#${buttonId}`)?.addEventListener("click", () => {
    void runTestAction(buttonId, statusId, action, providerStatusId);
  });
}

function bindSecretVisibility(): void {
  document.querySelectorAll<HTMLButtonElement>("[data-secret-toggle]").forEach((button) => {
    button.addEventListener("click", () => {
      const inputId = button.dataset.secretToggle;
      if (!inputId) return;
      const input = document.querySelector<HTMLInputElement>(`#${inputId}`);
      if (!input) return;

      const shouldReveal = input.type === "password";
      input.type = shouldReveal ? "text" : "password";
      button.setAttribute("aria-pressed", String(shouldReveal));
      const label = button.dataset.secretLabel || "密钥";
      const action = shouldReveal ? "隐藏" : "显示";
      button.setAttribute("aria-label", `${action} ${label}`);
      button.title = `${action} ${label}`;
      input.focus({ preventScroll: true });
      input.setSelectionRange(input.value.length, input.value.length);
    });
  });
}

function bindProviderTestReset(providerStatusId: string, statusId: string, inputIds: string[]): void {
  inputIds.forEach((inputId) => {
    document.querySelector(`#${inputId}`)?.addEventListener("input", () => {
      setProviderTestState(providerStatusId, "idle");
      const status = document.querySelector<HTMLElement>(`#${statusId}`);
      if (!status) return;
      status.textContent = "";
      delete status.dataset.ok;
      delete status.dataset.state;
    });
  });
}

function bindShortcutRecorder(): void {
  document.querySelectorAll<HTMLInputElement>(".shortcut-input").forEach((input) => bindShortcutInput(input));
}

function bindShortcutInput(input: HTMLInputElement): void {
  input.addEventListener("focus", () => {
    input.classList.add("recording");
    input.placeholder = "按下组合键…";
  });
  input.addEventListener("blur", () => {
    input.classList.remove("recording");
    input.placeholder = "点击录入";
  });
  input.addEventListener("keydown", (event) => {
    event.preventDefault();
    event.stopPropagation();

    if (event.key === "Escape") {
      input.blur();
      return;
    }
    if (event.key === "Backspace" || event.key === "Delete") {
      if (input.value !== "") {
        input.value = "";
        markDirty();
      }
      return;
    }

    const shortcut = acceleratorFromEvent(event);
    if (shortcut && input.value !== shortcut) {
      input.value = shortcut;
      markDirty();
    }
  });
}

async function handleSave(): Promise<void> {
  if (!value("shortcut")) {
    showSaveResult({ ok: false, message: "请先设置截屏翻译快捷键" });
    return;
  }
  if (!value("ocrShortcut")) {
    showSaveResult({ ok: false, message: "请先设置截屏 OCR 快捷键" });
    return;
  }
  if (value("shortcut").toLowerCase() === value("ocrShortcut").toLowerCase()) {
    showSaveResult({ ok: false, message: "截屏翻译和截屏 OCR 不能使用同一个快捷键" });
    return;
  }
  await saveConfig(false);
}

async function saveConfig(validateGoogle = false): Promise<void> {
  const button = document.querySelector<HTMLButtonElement>("#save-config");
  const wasDisabled = button?.disabled ?? false;
  if (button) {
    button.disabled = true;
    button.classList.add("is-loading");
    button.setAttribute("aria-busy", "true");
  }
  showFloatingSaveStatus({ ok: true, message: "正在保存…" }, "loading");

  try {
    config = readConfig();
    const result = await getSettingsApi().saveConfig(config, validateGoogle);
    if (result.ok) setDirty(false);
    showSaveResult(result);
  } catch (error) {
    showSaveResult({ ok: false, message: errorMessage(error) });
  } finally {
    if (button) {
      button.disabled = wasDisabled;
      button.classList.remove("is-loading");
      button.removeAttribute("aria-busy");
    }
  }
}

function showSaveResult(result: TestResult): void {
  clearStatus();
  showFloatingSaveStatus(result, result.ok ? "success" : "error");
}

function showFloatingSaveStatus(result: TestResult, state: "loading" | "success" | "error" = result.ok ? "success" : "error"): void {
  const status = document.querySelector<HTMLElement>("#floatingSaveStatus");
  if (!status) return;
  status.textContent = result.message;
  status.dataset.state = state;
  if (state === "loading") {
    delete status.dataset.ok;
    return;
  }
  status.dataset.ok = String(result.ok);
}

function clearFloatingSaveStatus(): void {
  const status = document.querySelector<HTMLElement>("#floatingSaveStatus");
  if (!status) return;
  status.textContent = "";
  delete status.dataset.ok;
  delete status.dataset.state;
}

function renderConfig(): void {
  setValue("defaultEngine", config.defaultEngine);
  setValue("defaultTargetLanguage", normalizeLanguageCode(config.defaultTargetLanguage, "ZH"));
  setChecked("autoStart", config.autoStart);
  setChecked("minimizeToTray", config.minimizeToTray);
  setValue("memoryProfile", config.memoryProfile ?? "balanced");
  const localLanguage = config.windowsOcr?.language ?? "auto";
  const languageSelect = document.querySelector<HTMLSelectElement>("#windowsOcrLanguage")!;
  if (!Array.from(languageSelect.options).some((o) => o.value === localLanguage)) {
    languageSelect.add(new Option(localLanguage, localLanguage));
  }
  setValue("windowsOcrLanguage", localLanguage);
  setChecked("windowsOcrUpscale", config.windowsOcr?.autoUpscale ?? true);
  setValue("baiduApiKey", config.baiduOcr.apiKey);
  setValue("baiduSecretKey", config.baiduOcr.secretKey);
  setValue("tencentSecretId", config.tencentOcr.secretId);
  setValue("tencentSecretKey", config.tencentOcr.secretKey);
  setValue("preferredOcrProvider", config.preferredOcrProvider);
  setChecked("multiLanguage", config.baiduOcr.multiLanguage);
  setChecked("ignoreLineBreaks", config.baiduOcr.ignoreLineBreaks);
  serviceSettings.refresh();
  setValue("shortcut", config.shortcut);
  setValue("ocrShortcut", config.ocrShortcut);
  ocrSettings.refresh(config.preferredOcrProvider);
}

function readConfig(): AppConfig {
  return normalizeTranslationServices({
    ...config,
    baiduOcr: {
      apiKey: value("baiduApiKey"),
      secretKey: value("baiduSecretKey"),
      multiLanguage: checked("multiLanguage"),
      ignoreLineBreaks: checked("ignoreLineBreaks"),
    },
    tencentOcr: { secretId: value("tencentSecretId"), secretKey: value("tencentSecretKey") },
    preferredOcrProvider: ocrProviderValue(),
    deeplx: config.deeplx,
    ai: config.ai,
    google: config.google,
    gptChat: config.gptChat,
    translationServices: config.translationServices,
    defaultEngine: value("defaultEngine") as TranslationEngine,
    defaultTargetLanguage: normalizeLanguageCode(value("defaultTargetLanguage"), "ZH"),
    shortcut: value("shortcut"),
    ocrShortcut: value("ocrShortcut"),
    autoStart: checked("autoStart"),
    minimizeToTray: checked("minimizeToTray"),
    memoryProfile: value("memoryProfile") === "ultra-low" ? "ultra-low" : "balanced",
    windowsOcr: { language: value("windowsOcrLanguage") || "auto", autoUpscale: checked("windowsOcrUpscale") },
  });
}

function ocrProviderValue(): OcrProvider {
  const provider = value("preferredOcrProvider");
  return provider === "windows" ? "windows" : provider === "baidu" ? "baidu" : "tencent";
}

function value(id: string): string {
  return (document.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`#${id}`)?.value ?? "").trim();
}

function acceleratorFromEvent(event: KeyboardEvent): string {
  const key = acceleratorKey(event);
  if (!key) return "";
  const parts: string[] = [];
  if (event.ctrlKey) parts.push("Ctrl");
  if (event.altKey) parts.push("Alt");
  if (event.shiftKey) parts.push("Shift");
  if (event.metaKey) parts.push("Meta");
  if (parts.length === 0) return "";
  parts.push(key);
  return parts.join("+");
}

function acceleratorKey(event: KeyboardEvent): string {
  const modifierKeys = new Set(["Control", "Shift", "Alt", "Meta"]);
  if (modifierKeys.has(event.key)) return "";

  if (/^Key[A-Z]$/.test(event.code)) return event.code.slice(3);
  if (/^Digit[0-9]$/.test(event.code)) return event.code.slice(5);
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(event.code)) return event.code;

  const codeMap: Record<string, string> = {
    ArrowUp: "Up",
    ArrowDown: "Down",
    ArrowLeft: "Left",
    ArrowRight: "Right",
    Backquote: "`",
    Backslash: "\\",
    BracketLeft: "[",
    BracketRight: "]",
    Comma: ",",
    Equal: "=",
    Escape: "Esc",
    Insert: "Insert",
    Minus: "-",
    Numpad0: "num0",
    Numpad1: "num1",
    Numpad2: "num2",
    Numpad3: "num3",
    Numpad4: "num4",
    Numpad5: "num5",
    Numpad6: "num6",
    Numpad7: "num7",
    Numpad8: "num8",
    Numpad9: "num9",
    NumpadAdd: "numadd",
    NumpadDecimal: "numdec",
    NumpadDivide: "numdiv",
    NumpadMultiply: "nummult",
    NumpadSubtract: "numsub",
    PageDown: "PageDown",
    PageUp: "PageUp",
    Period: ".",
    Quote: "'",
    Semicolon: ";",
    Slash: "/",
    Space: "Space",
  };

  if (codeMap[event.code]) return codeMap[event.code];
  if (event.key.length === 1) return event.key.toUpperCase();
  return event.key;
}

function checked(id: string): boolean {
  return document.querySelector<HTMLInputElement>(`#${id}`)?.checked ?? false;
}

function setValue(id: string, val: string): void {
  const el = document.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`#${id}`);
  if (el) el.value = val;
}

function setChecked(id: string, val: boolean): void {
  const el = document.querySelector<HTMLInputElement>(`#${id}`);
  if (el) el.checked = val;
}

let statusTimer: number | undefined;
function showResult(result: { ok: boolean; message: string }): void {
  const status = document.querySelector<HTMLDivElement>("#status")!;
  status.textContent = result.message;
  status.dataset.ok = String(result.ok);
  window.clearTimeout(statusTimer);
  if (result.message) {
    statusTimer = window.setTimeout(() => clearStatus(), 4000);
  }
}

async function runTestAction(buttonId: string, statusId: string, action: () => Promise<TestResult>, providerStatusId?: string): Promise<void> {
  const button = document.querySelector<HTMLButtonElement>(`#${buttonId}`);
  const status = document.querySelector<HTMLElement>(`#${statusId}`);
  if (!button || !status) return;

  clearStatus();
  const wasDisabled = button.disabled;
  button.disabled = true;
  button.classList.add("is-loading");
  button.setAttribute("aria-busy", "true");
  status.textContent = "测试中…";
  status.dataset.state = "loading";
  delete status.dataset.ok;
  if (providerStatusId) setProviderTestState(providerStatusId, "loading");

  try {
    const result = await action();
    showInlineResult(status, result);
    if (providerStatusId) setProviderTestState(providerStatusId, result.ok ? "success" : "error");
  } catch (error) {
    showInlineResult(status, { ok: false, message: errorMessage(error) });
    if (providerStatusId) setProviderTestState(providerStatusId, "error");
  } finally {
    button.disabled = wasDisabled;
    button.classList.remove("is-loading");
    button.removeAttribute("aria-busy");
    void ocrSettings.loadUsage();
  }
}

function setProviderTestState(providerStatusId: string, state: ProviderTestState): void {
  const indicator = document.querySelector<HTMLElement>(`#${providerStatusId}`);
  if (!indicator) return;
  const labels: Record<ProviderTestState, string> = {
    idle: "未测试",
    loading: "测试中",
    success: "服务可用",
    error: "测试失败",
  };
  indicator.dataset.state = state;
  indicator.setAttribute("aria-label", labels[state]);
  indicator.title = labels[state];
}

function showInlineResult(status: HTMLElement, result: TestResult): void {
  status.textContent = result.message;
  status.dataset.ok = String(result.ok);
  status.dataset.state = result.ok ? "success" : "error";
}

function clearStatus(): void {
  const status = document.querySelector<HTMLDivElement>("#status");
  if (!status) return;
  status.textContent = "";
  delete status.dataset.ok;
}

function getSettingsApi(): Window["snaptrans"]["settings"] {
  const settings = window.snaptrans?.settings;
  if (!settings) throw new Error("预加载脚本未就绪，请重新打开设置窗口");
  return settings;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function cloneConfig(source: AppConfig): AppConfig {
  return {
    ...source,
    baiduOcr: { ...source.baiduOcr },
    tencentOcr: { ...source.tencentOcr },
    deeplx: { ...source.deeplx },
    ai: { ...source.ai },
    google: { ...source.google },
    gptChat: { ...source.gptChat },
    translationServices: source.translationServices.map((service) => ({ ...service, config: { ...service.config } })),
  };
}

function setUpdateStatus(message: string, state: "idle" | "loading" | "success" | "error" = "idle"): void {
  const status = document.querySelector<HTMLElement>("#updateStatus");
  if (!status) return;
  status.textContent = message;
  if (state === "idle") {
    delete status.dataset.ok;
    delete status.dataset.state;
  } else if (state === "loading") {
    delete status.dataset.ok;
    status.dataset.state = "loading";
  } else {
    status.dataset.ok = String(state === "success");
    status.dataset.state = state;
  }
}

async function handleCheckUpdate(): Promise<void> {
  if (updateBusy) return;
  updateBusy = true;
  const checkBtn = document.querySelector<HTMLButtonElement>("#check-update")!;
  const installBtn = document.querySelector<HTMLButtonElement>("#install-update")!;
  const details = document.querySelector<HTMLElement>("#updateDetails")!;
  const progress = document.querySelector<HTMLProgressElement>("#updateProgress")!;

  checkBtn.disabled = true;
  checkBtn.classList.add("is-loading");
  installBtn.hidden = true;
  details.hidden = true;
  progress.hidden = true;
  pendingUpdate = null;
  setUpdateStatus("正在检查更新…", "loading");

  try {
    const { update, info } = await checkForUpdate();
    document.querySelector<HTMLElement>("#appVersion")!.textContent = `v${info.currentVersion}`;
    if (!update || !info.available) {
      setUpdateStatus("已是最新版本", "success");
      return;
    }
    pendingUpdate = update;
    setUpdateStatus(`发现新版本 v${info.version}`, "success");
    document.querySelector<HTMLElement>("#updateVersionMeta")!.textContent = `v${info.currentVersion} → v${info.version}`;
    const notesEl = document.querySelector<HTMLElement>("#updateNotes")!;
    notesEl.textContent = info.body?.trim() || "";
    notesEl.hidden = !notesEl.textContent;
    details.hidden = false;
    installBtn.hidden = false;
    installBtn.disabled = false;
    installBtn.textContent = "立即更新";
  } catch (error) {
    setUpdateStatus(toUpdateErrorMessage(error, "check"), "error");
  } finally {
    updateBusy = false;
    checkBtn.disabled = false;
    checkBtn.classList.remove("is-loading");
  }
}

async function handleInstallUpdate(): Promise<void> {
  if (updateBusy || !pendingUpdate) return;
  updateBusy = true;
  const checkBtn = document.querySelector<HTMLButtonElement>("#check-update")!;
  const installBtn = document.querySelector<HTMLButtonElement>("#install-update")!;
  const progress = document.querySelector<HTMLProgressElement>("#updateProgress")!;

  checkBtn.disabled = true;
  installBtn.disabled = true;
  installBtn.classList.add("is-loading");
  installBtn.textContent = "下载中…";
  progress.hidden = false;
  progress.value = 0;
  setUpdateStatus("正在下载更新…", "loading");

  try {
    await downloadAndInstallUpdate(pendingUpdate, ({ percent }) => {
      if (percent !== undefined) {
        progress.value = percent;
        setUpdateStatus(`正在下载 ${percent}%`, "loading");
      }
    });
    setUpdateStatus("正在安装并重启…", "loading");
  } catch (error) {
    setUpdateStatus(toUpdateErrorMessage(error, "install"), "error");
    installBtn.disabled = false;
    installBtn.textContent = "重试更新";
    checkBtn.disabled = false;
    updateBusy = false;
  } finally {
    installBtn.classList.remove("is-loading");
  }
}

function languageOptionsHtml(): string {
  return SUPPORTED_LANGUAGES.map((language) => `<option value="${language.code}">${language.label}</option>`).join("");
}
