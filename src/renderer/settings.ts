import "./styles/global.css";
import "./settings.css";
import appIconUrl from "../../build/tray.png";
import { DEFAULT_CONFIG, type AppConfig, type OcrProvider, type TestResult, type TranslationEngine } from "../shared/types";
import { SUPPORTED_LANGUAGES, normalizeLanguageCode } from "../shared/languages";

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) throw new Error("App root not found");

let config: AppConfig = cloneConfig(DEFAULT_CONFIG);

app.innerHTML = `
  <div class="settings-window">
    <aside class="sidebar">
      <div class="nav-item active" data-target="basic">常规设置</div>
      <div class="nav-item" data-target="ocr">OCR 配置</div>
      <div class="nav-item" data-target="deeplx">DeepLX</div>
      <div class="nav-item" data-target="ai">AI 翻译</div>
      <div class="nav-item" data-target="shortcuts">快捷键</div>
      <div class="nav-item" data-target="about">关于</div>
    </aside>
    <main class="content-area">
      <section id="basic" class="panel active">
        <h1>常规设置</h1>
        <label>默认翻译引擎<select id="defaultEngine" class="form-input"><option value="deeplx">DeepLX</option><option value="ai">AI 翻译智能体</option></select></label>
        <label>默认目标语言<select id="defaultTargetLanguage" class="form-input">${languageOptionsHtml()}</select></label>
        <label class="check"><input id="autoStart" type="checkbox" /> 开机自动启动</label>
        <label class="check"><input id="minimizeToTray" type="checkbox" /> 启动后最小化到系统托盘</label>
        <button id="save-basic" class="btn-base btn-primary">保存配置</button>
      </section>
      <section id="ocr" class="panel">
        <h1>OCR 配置</h1>
        <div class="settings-card compact-card">
          <div class="card-header">
            <div>
              <h2>识别选项</h2>
              <p>这些选项会同时影响腾讯云 OCR 和百度云 OCR。</p>
            </div>
            <button id="save-ocr-options" class="btn-base btn-primary">保存选项</button>
          </div>
          <div class="switch-row">
            <label>优先 OCR 厂商<select id="preferredOcrProvider" class="form-input"><option value="tencent">腾讯云 OCR</option><option value="baidu">百度云 OCR</option></select></label>
            <label class="check"><input id="multiLanguage" type="checkbox" /> 多语言识别</label>
            <label class="check"><input id="ignoreLineBreaks" type="checkbox" /> 忽略 OCR 自动换行</label>
          </div>
          <p id="ocrOptionsStatus" class="card-status"></p>
        </div>
        <div class="ocr-grid">
          <div class="settings-card">
            <div class="card-header">
              <div>
                <h2>腾讯云 OCR</h2>
                <p id="tencentProviderNote">优先使用高精度版，失败后使用标准版。</p>
              </div>
              <span id="tencentPriorityBadge" class="priority-badge">优先</span>
            </div>
            <label>SecretId<input id="tencentSecretId" class="form-input" autocomplete="off" /></label>
            <label>SecretKey<input id="tencentSecretKey" type="password" class="form-input" autocomplete="off" /></label>
            <div class="button-row"><button id="save-tencent-ocr" class="btn-base btn-primary">保存配置</button><button id="test-tencent-ocr" class="btn-base btn-default">测试腾讯云 OCR</button></div>
            <p id="tencentStatus" class="card-status">密钥仅保存在本地配置文件。</p>
          </div>
          <div class="settings-card">
            <div class="card-header">
              <div>
                <h2>百度云 OCR</h2>
                <p id="baiduProviderNote">作为高精度和标准版兜底，继续使用现有免费额度。</p>
              </div>
              <span id="baiduPriorityBadge" class="priority-badge secondary">兜底</span>
            </div>
            <label>API Key<input id="baiduApiKey" class="form-input" autocomplete="off" /></label>
            <label>Secret Key<input id="baiduSecretKey" type="password" class="form-input" autocomplete="off" /></label>
            <div class="button-row"><button id="save-baidu-ocr" class="btn-base btn-primary">保存配置</button><button id="test-baidu-ocr" class="btn-base btn-default">测试百度云 OCR</button></div>
            <p id="baiduStatus" class="card-status">密钥仅保存在本地配置文件。</p>
          </div>
        </div>
        <div class="button-row ocr-chain-row"><button id="test-ocr" class="btn-base btn-default">测试 OCR 调用链</button><span id="ocrChainHint" class="hint-text"></span></div>
      </section>
      <section id="deeplx" class="panel">
        <h1>DeepLX</h1>
        <label>Base URL<input id="deeplxBaseUrl" class="form-input" /></label>
        <label>API Key<input id="deeplxApiKey" type="password" class="form-input" /></label>
        <label>超时时间(ms)<input id="deeplxTimeout" type="number" class="form-input" /></label>
        <div class="button-row"><button id="save-deeplx" class="btn-base btn-primary">保存配置</button><button id="test-deeplx" class="btn-base btn-default">测试 DeepLX</button></div>
      </section>
      <section id="ai" class="panel">
        <h1>AI 翻译</h1>
        <label>Base URL<input id="aiBaseUrl" class="form-input" /></label>
        <label>API Key<input id="aiApiKey" type="password" class="form-input" /></label>
        <label>Model<input id="aiModel" class="form-input" /></label>
        <label>超时时间(ms)<input id="aiTimeout" type="number" class="form-input" /></label>
        <label>失败重试次数<input id="aiRetries" type="number" class="form-input" /></label>
        <label>AI 翻译提示词<textarea id="aiPrompt" class="form-input"></textarea></label>
        <div class="button-row"><button id="save-ai" class="btn-base btn-primary">保存配置</button><button id="test-ai" class="btn-base btn-default">测试 AI 翻译</button></div>
      </section>
      <section id="shortcuts" class="panel">
        <h1>快捷键</h1>
        <div class="shortcut-grid">
          <label>截屏翻译<input id="shortcut" class="form-input shortcut-input" readonly placeholder="点击后直接按快捷键" /></label>
          <label>截屏 OCR<input id="ocrShortcut" class="form-input shortcut-input" readonly placeholder="点击后直接按快捷键" /></label>
        </div>
        <p class="hint-text">点击输入框后直接按键盘组合键，系统会自动记录并反显。建议使用 Ctrl、Alt、Shift 加一个字母或功能键。</p>
        <button id="save-shortcut" class="btn-base btn-primary">保存配置</button>
      </section>
      <section id="about" class="panel">
        <div class="about">
          <img class="app-icon" src="${appIconUrl}" alt="SnapTrans" />
          <h1>SnapTrans</h1>
          <p>轻量、快速、隐私友好的桌面截屏翻译工具。</p>
          <p id="configPath" class="hint-text"></p>
        </div>
      </section>
      <div id="status" class="status-line"></div>
    </main>
  </div>
`;

bindNavigation();
bindActions();
renderConfig();
void init();

async function init(): Promise<void> {
  try {
    const settings = getSettingsApi();
    config = await settings.getConfig();
    renderConfig();
    document.querySelector<HTMLParagraphElement>("#configPath")!.textContent = `配置文件：${await settings.getConfigPath()}`;
  } catch (error) {
    showResult({ ok: false, message: `设置初始化失败：${errorMessage(error)}` });
  }
}

function bindNavigation(): void {
  document.querySelectorAll<HTMLElement>(".nav-item").forEach((item) => {
    item.addEventListener("click", () => {
      document.querySelectorAll(".nav-item").forEach((nav) => nav.classList.remove("active"));
      document.querySelectorAll(".panel").forEach((panel) => panel.classList.remove("active"));
      item.classList.add("active");
      document.querySelector(`#${item.dataset.target}`)?.classList.add("active");
    });
  });
}

function bindActions(): void {
  ["save-basic", "save-deeplx", "save-ai"].forEach((id) => {
    document.querySelector(`#${id}`)?.addEventListener("click", () => saveConfig());
  });
  document.querySelector("#save-shortcut")?.addEventListener("click", () => saveShortcutConfig());
  bindShortcutRecorder();
  document.querySelector("#preferredOcrProvider")?.addEventListener("change", () => updateOcrProviderPreview(ocrProviderValue()));
  document.querySelector("#save-ocr-options")?.addEventListener("click", () => saveConfig("ocrOptionsStatus"));
  document.querySelector("#save-tencent-ocr")?.addEventListener("click", () => saveConfig("tencentStatus"));
  document.querySelector("#save-baidu-ocr")?.addEventListener("click", () => saveConfig("baiduStatus"));
  document.querySelector("#test-ocr")?.addEventListener("click", () => runAction(() => getSettingsApi().testOcr(readConfig())));
  document.querySelector("#test-tencent-ocr")?.addEventListener("click", () => runCardAction("tencentStatus", () => getSettingsApi().testTencentOcr(readConfig())));
  document.querySelector("#test-baidu-ocr")?.addEventListener("click", () => runCardAction("baiduStatus", () => getSettingsApi().testBaiduOcr(readConfig())));
  document.querySelector("#test-deeplx")?.addEventListener("click", () => runAction(() => getSettingsApi().testDeepLX(readConfig())));
  document.querySelector("#test-ai")?.addEventListener("click", () => runAction(() => getSettingsApi().testAI(readConfig())));
}

function bindShortcutRecorder(): void {
  document.querySelectorAll<HTMLInputElement>(".shortcut-input").forEach((input) => bindShortcutInput(input));
}

function bindShortcutInput(input: HTMLInputElement): void {
  input.addEventListener("focus", () => {
    input.classList.add("recording");
    input.placeholder = "请按新的快捷键";
  });
  input.addEventListener("blur", () => {
    input.classList.remove("recording");
    input.placeholder = "点击后直接按快捷键";
  });
  input.addEventListener("keydown", (event) => {
    event.preventDefault();
    event.stopPropagation();

    if (event.key === "Escape") {
      input.blur();
      return;
    }
    if (event.key === "Backspace" || event.key === "Delete") {
      input.value = "";
      return;
    }

    const shortcut = acceleratorFromEvent(event);
    if (shortcut) input.value = shortcut;
  });
}

async function saveShortcutConfig(): Promise<void> {
  if (!value("shortcut")) {
    showResult({ ok: false, message: "请先设置截屏翻译快捷键" });
    return;
  }
  if (!value("ocrShortcut")) {
    showResult({ ok: false, message: "请先设置截屏 OCR 快捷键" });
    return;
  }
  if (value("shortcut").toLowerCase() === value("ocrShortcut").toLowerCase()) {
    showResult({ ok: false, message: "截屏翻译和截屏 OCR 不能使用同一个快捷键" });
    return;
  }
  await saveConfig();
}

async function saveConfig(statusId?: string): Promise<void> {
  await runAction(async () => {
    config = readConfig();
    const result = await getSettingsApi().saveConfig(config);
    if (statusId) showCardResult(statusId, result);
    return result;
  });
}

function renderConfig(): void {
  setValue("defaultEngine", config.defaultEngine);
  setValue("defaultTargetLanguage", normalizeLanguageCode(config.defaultTargetLanguage, "ZH"));
  setChecked("autoStart", config.autoStart);
  setChecked("minimizeToTray", config.minimizeToTray);
  setValue("baiduApiKey", config.baiduOcr.apiKey);
  setValue("baiduSecretKey", config.baiduOcr.secretKey);
  setValue("tencentSecretId", config.tencentOcr.secretId);
  setValue("tencentSecretKey", config.tencentOcr.secretKey);
  setValue("preferredOcrProvider", config.preferredOcrProvider);
  setChecked("multiLanguage", config.baiduOcr.multiLanguage);
  setChecked("ignoreLineBreaks", config.baiduOcr.ignoreLineBreaks);
  setValue("deeplxBaseUrl", config.deeplx.baseUrl);
  setValue("deeplxApiKey", config.deeplx.apiKey);
  setValue("deeplxTimeout", String(config.deeplx.timeoutMs));
  setValue("aiBaseUrl", config.ai.baseUrl);
  setValue("aiApiKey", config.ai.apiKey);
  setValue("aiModel", config.ai.model);
  setValue("aiTimeout", String(config.ai.timeoutMs));
  setValue("aiRetries", String(config.ai.retries));
  setValue("aiPrompt", config.ai.prompt);
  setValue("shortcut", config.shortcut);
  setValue("ocrShortcut", config.ocrShortcut);
  updateOcrProviderPreview(config.preferredOcrProvider);
}

function readConfig(): AppConfig {
  return {
    baiduOcr: {
      apiKey: value("baiduApiKey"),
      secretKey: value("baiduSecretKey"),
      multiLanguage: checked("multiLanguage"),
      ignoreLineBreaks: checked("ignoreLineBreaks"),
    },
    tencentOcr: { secretId: value("tencentSecretId"), secretKey: value("tencentSecretKey") },
    preferredOcrProvider: ocrProviderValue(),
    deeplx: { baseUrl: value("deeplxBaseUrl"), apiKey: value("deeplxApiKey"), timeoutMs: numberValue("deeplxTimeout", 15000) },
    ai: { baseUrl: value("aiBaseUrl"), apiKey: value("aiApiKey"), model: value("aiModel"), prompt: value("aiPrompt"), timeoutMs: numberValue("aiTimeout", 20000), retries: integerValue("aiRetries", 1, 0) },
    defaultEngine: value("defaultEngine") as TranslationEngine,
    defaultTargetLanguage: normalizeLanguageCode(value("defaultTargetLanguage"), "ZH"),
    shortcut: value("shortcut"),
    ocrShortcut: value("ocrShortcut"),
    autoStart: checked("autoStart"),
    minimizeToTray: checked("minimizeToTray"),
  };
}

function ocrProviderValue(): OcrProvider {
  return value("preferredOcrProvider") === "baidu" ? "baidu" : "tencent";
}

function updateOcrProviderPreview(preferredProvider: OcrProvider): void {
  const tencentPreferred = preferredProvider === "tencent";
  updatePriorityBadge("tencentPriorityBadge", tencentPreferred);
  updatePriorityBadge("baiduPriorityBadge", !tencentPreferred);

  const tencentNote = document.querySelector<HTMLParagraphElement>("#tencentProviderNote");
  const baiduNote = document.querySelector<HTMLParagraphElement>("#baiduProviderNote");
  const chainHint = document.querySelector<HTMLSpanElement>("#ocrChainHint");

  if (tencentNote) {
    tencentNote.textContent = tencentPreferred
      ? "优先使用高精度版，失败后使用标准版。"
      : "作为高精度和标准版兜底。";
  }
  if (baiduNote) {
    baiduNote.textContent = tencentPreferred
      ? "作为高精度和标准版兜底，继续使用现有免费额度。"
      : "优先使用高精度版和含位置版，失败后使用标准版。";
  }
  if (chainHint) {
    chainHint.textContent = tencentPreferred
      ? "调用顺序：腾讯高精度 -> 腾讯标准 -> 百度高精度 -> 百度高精度含位置 -> 百度标准。"
      : "调用顺序：百度高精度 -> 百度高精度含位置 -> 百度标准 -> 腾讯高精度 -> 腾讯标准。";
  }
}

function updatePriorityBadge(id: string, isPreferred: boolean): void {
  const badge = document.querySelector<HTMLSpanElement>(`#${id}`);
  if (!badge) return;
  badge.textContent = isPreferred ? "优先" : "兜底";
  badge.classList.toggle("secondary", !isPreferred);
}

function value(id: string): string {
  return (document.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`#${id}`)?.value ?? "").trim();
}

function numberValue(id: string, fallback: number): number {
  const parsed = Number(value(id));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function integerValue(id: string, fallback: number, min: number): number {
  const parsed = Number(value(id));
  return Number.isInteger(parsed) && parsed >= min ? parsed : fallback;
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

function setValue(id: string, value: string): void {
  const el = document.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`#${id}`);
  if (el) el.value = value;
}

function setChecked(id: string, value: boolean): void {
  const el = document.querySelector<HTMLInputElement>(`#${id}`);
  if (el) el.checked = value;
}

function showResult(result: { ok: boolean; message: string }): void {
  const status = document.querySelector<HTMLDivElement>("#status")!;
  status.textContent = result.message;
  status.dataset.ok = String(result.ok);
}

function showCardResult(id: string, result: { ok: boolean; message: string }): void {
  const status = document.querySelector<HTMLParagraphElement>(`#${id}`);
  if (!status) return;
  status.textContent = result.message;
  status.dataset.ok = String(result.ok);
}

async function runAction(action: () => Promise<TestResult>): Promise<void> {
  try {
    showResult(await action());
  } catch (error) {
    showResult({ ok: false, message: errorMessage(error) });
  }
}

async function runCardAction(id: string, action: () => Promise<TestResult>): Promise<void> {
  try {
    showCardResult(id, { ok: true, message: "正在测试..." });
    const result = await action();
    showCardResult(id, result);
    showResult(result);
  } catch (error) {
    const result = { ok: false, message: errorMessage(error) };
    showCardResult(id, result);
    showResult(result);
  }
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
  };
}

function languageOptionsHtml(): string {
  return SUPPORTED_LANGUAGES.map((language) => `<option value="${language.code}">${language.label}</option>`).join("");
}
