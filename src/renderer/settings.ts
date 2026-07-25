import "./styles/global.css";
import "./settings.css";
import appIconUrl from "../../build/tray.png";
import { DEFAULT_CONFIG, type AIModel, type AppConfig, type OcrProvider, type TestResult, type TranslationEngine } from "../shared/types";
import { SUPPORTED_LANGUAGES, normalizeLanguageCode } from "../shared/languages";

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) throw new Error("App root not found");

let config: AppConfig = cloneConfig(DEFAULT_CONFIG);
let aiModels: AIModel[] = [];

const navIcons = {
  general: `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.75a7.25 7.25 0 1 0 0 14.5 7.25 7.25 0 0 0 0-14.5Zm0 3.1v4.25l2.75 1.65"/><circle cx="10" cy="10" r="1.1"/></svg>`,
  keyboard: `<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="4.25" width="15" height="11.5" rx="2.2"/><path d="M5.25 8h.01M8 8h.01M10.75 8h.01M13.5 8h.01M5.25 11h.01M8 11h.01M10.75 11h.01M13.5 11h.01M6.25 13.6h7.5"/></svg>`,
  ocr: `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6.25 3.25H4.5a1.25 1.25 0 0 0-1.25 1.25v1.75M13.75 3.25h1.75a1.25 1.25 0 0 1 1.25 1.25v1.75M6.25 16.75H4.5a1.25 1.25 0 0 1-1.25-1.25v-1.75M13.75 16.75h1.75a1.25 1.25 0 0 0 1.25-1.25v-1.75M6.25 7.25h7.5v5.5h-7.5z"/></svg>`,
  deeplx: `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 5.25h8.25M7.25 3v4.5M5.25 9.25h9.5M9 7v4.5M3.5 16.5 16.5 3.5"/><path d="m13.25 13.25 3.25 3.25M15.1 14.1l1.4-1.4"/></svg>`,
  ai: `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m10 2.75.85 3.4a4.1 4.1 0 0 0 3 3l3.4.85-3.4.85a4.1 4.1 0 0 0-3 3L10 17.25l-.85-3.4a4.1 4.1 0 0 0-3-3l-3.4-.85 3.4-.85a4.1 4.1 0 0 0 3-3L10 2.75Z"/><path d="m16.2 2.8.25 1.05a1.45 1.45 0 0 0 1.05 1.05l1.05.25-1.05.25a1.45 1.45 0 0 0-1.05 1.05l-.25 1.05-.25-1.05a1.45 1.45 0 0 0-1.05-1.05l-1.05-.25 1.05-.25A1.45 1.45 0 0 0 15.95 3l.25-.2Z"/></svg>`,
  google: `<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.25"/><path d="M2.9 10h14.2M10 2.75c2 1.95 3 4.37 3 7.25s-1 5.3-3 7.25M10 2.75c-2 1.95-3 4.37-3 7.25s1 5.3 3 7.25"/></svg>`,
  about: `<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.25"/><path d="M10 8.5v4.25M10 5.9h.01"/></svg>`,
};

app.innerHTML = `
  <div class="settings-window">
    <aside class="sidebar">
      <div class="sidebar-brand">
        <div class="brand-mark" aria-hidden="true"><span></span><span></span><span></span></div>
        <div class="brand-copy"><strong>SnapTrans</strong><span>设置中心</span></div>
      </div>
      <nav class="sidebar-nav" aria-label="设置导航">
        <div class="sidebar-group">
          <p class="sidebar-group-title">偏好设置</p>
          <button type="button" class="nav-item active" data-target="basic" aria-current="page">${navIcons.general}<span>常规设置</span></button>
          <button type="button" class="nav-item" data-target="shortcuts">${navIcons.keyboard}<span>快捷键</span></button>
        </div>
        <div class="sidebar-group">
          <p class="sidebar-group-title">服务</p>
          <button type="button" class="nav-item" data-target="ocr">${navIcons.ocr}<span>OCR 配置</span></button>
          <button type="button" class="nav-item" data-target="deeplx">${navIcons.deeplx}<span>DeepLX</span></button>
          <button type="button" class="nav-item" data-target="ai">${navIcons.ai}<span>AI 翻译</span></button>
          <button type="button" class="nav-item" data-target="google">${navIcons.google}<span>Google 翻译</span></button>
        </div>
        <div class="sidebar-group sidebar-group--last">
          <p class="sidebar-group-title">其他</p>
          <button type="button" class="nav-item" data-target="about">${navIcons.about}<span>关于</span></button>
        </div>
      </nav>
      <div class="sidebar-footer"><span class="sidebar-footer-dot" aria-hidden="true"></span><span>配置仅保存在本机</span></div>
    </aside>
    <main class="content-area">
      <section id="basic" class="panel active" aria-labelledby="basic-title">
        <header class="panel-header">
          <div class="panel-eyebrow">偏好设置</div>
          <h1 id="basic-title">常规设置</h1>
          <p>让每次截屏翻译都按你的习惯工作。</p>
        </header>
        <div class="panel-stack">
          <div class="settings-card settings-card--wide">
            <div class="card-header">
              <div><h2>翻译偏好</h2><p>选择默认使用的翻译服务和目标语言。</p></div>
              <span class="card-mark" aria-hidden="true">偏好</span>
            </div>
            <div class="field-grid">
              <label class="field">默认翻译引擎<select id="defaultEngine" class="form-input"><option value="deeplx">DeepLX</option><option value="ai">AI 翻译智能体</option><option value="google">Google 翻译</option></select></label>
              <label class="field">默认目标语言<select id="defaultTargetLanguage" class="form-input">${languageOptionsHtml()}</select></label>
            </div>
          </div>
          <div class="settings-card settings-card--wide">
            <div class="card-header">
              <div><h2>启动行为</h2><p>决定 SnapTrans 启动后如何出现在你的桌面上。</p></div>
            </div>
            <div class="toggle-grid">
              <label class="check setting-toggle"><input id="autoStart" type="checkbox" /><span class="toggle-control" aria-hidden="true"></span><span class="toggle-copy"><strong>开机自动启动</strong><small>登录 Windows 后自动运行 SnapTrans。</small></span></label>
              <label class="check setting-toggle"><input id="minimizeToTray" type="checkbox" /><span class="toggle-control" aria-hidden="true"></span><span class="toggle-copy"><strong>启动后最小化到系统托盘</strong><small>启动时保持安静，不打开设置窗口。</small></span></label>
            </div>
          </div>
          <div class="panel-actions"><button id="save-basic" class="btn-base btn-primary">保存配置</button></div>
        </div>
      </section>
      <section id="ocr" class="panel" aria-labelledby="ocr-title">
        <header class="panel-header">
          <div class="panel-eyebrow">服务</div>
          <h1 id="ocr-title">OCR 配置</h1>
          <p>配置识别服务、优先级与调用链。</p>
        </header>
        <div class="panel-stack">
          <div class="settings-card settings-card--wide compact-card">
          <div class="card-header">
            <div>
              <h2>识别选项</h2>
              <p>这些选项会同时影响腾讯云 OCR 和百度云 OCR。</p>
            </div>
            <button id="save-ocr-options" class="btn-base btn-primary">保存选项</button>
          </div>
          <div class="switch-row field-grid field-grid--ocr-options">
            <label class="field">优先 OCR 厂商<select id="preferredOcrProvider" class="form-input"><option value="tencent">腾讯云 OCR</option><option value="baidu">百度云 OCR</option></select></label>
            <div class="toggle-grid toggle-grid--inline">
              <label class="check setting-toggle"><input id="multiLanguage" type="checkbox" /><span class="toggle-control" aria-hidden="true"></span><span class="toggle-copy"><strong>多语言识别</strong><small>识别更多语言并自动判断。</small></span></label>
              <label class="check setting-toggle"><input id="ignoreLineBreaks" type="checkbox" /><span class="toggle-control" aria-hidden="true"></span><span class="toggle-copy"><strong>忽略 OCR 自动换行</strong><small>让识别结果更适合连续阅读。</small></span></label>
            </div>
          </div>
          <p id="ocrOptionsStatus" class="card-status"></p>
        </div>
          <div class="ocr-grid">
          <div class="settings-card provider-card">
            <div class="card-header">
              <div class="provider-heading">
                <span class="provider-dot provider-dot--tencent" aria-hidden="true"></span>
                <div>
                <h2>腾讯云 OCR</h2>
                <p id="tencentProviderNote">优先使用高精度版，失败后使用标准版。</p>
                </div>
              </div>
              <span id="tencentPriorityBadge" class="priority-badge">优先</span>
            </div>
            <div class="field-stack">
              <label class="field">SecretId<input id="tencentSecretId" class="form-input" autocomplete="off" /></label>
              <label class="field">SecretKey<input id="tencentSecretKey" type="password" class="form-input" autocomplete="off" /></label>
            </div>
            <div class="button-row test-row provider-actions"><button id="save-tencent-ocr" class="btn-base btn-primary">保存配置</button><button id="test-tencent-ocr" class="btn-base btn-default test-button">测试腾讯云 OCR</button><span id="tencentStatus" class="inline-status" role="status" aria-live="polite">密钥仅保存在本地配置文件。</span></div>
          </div>
          <div class="settings-card provider-card">
            <div class="card-header">
              <div class="provider-heading">
                <span class="provider-dot provider-dot--baidu" aria-hidden="true"></span>
                <div>
                <h2>百度云 OCR</h2>
                <p id="baiduProviderNote">作为高精度和标准版兜底，继续使用现有免费额度。</p>
                </div>
              </div>
              <span id="baiduPriorityBadge" class="priority-badge secondary">兜底</span>
            </div>
            <div class="field-stack">
              <label class="field">API Key<input id="baiduApiKey" class="form-input" autocomplete="off" /></label>
              <label class="field">Secret Key<input id="baiduSecretKey" type="password" class="form-input" autocomplete="off" /></label>
            </div>
            <div class="button-row test-row provider-actions"><button id="save-baidu-ocr" class="btn-base btn-primary">保存配置</button><button id="test-baidu-ocr" class="btn-base btn-default test-button">测试百度云 OCR</button><span id="baiduStatus" class="inline-status" role="status" aria-live="polite">密钥仅保存在本地配置文件。</span></div>
          </div>
        </div>
          <div class="settings-card chain-card">
            <div class="chain-card-copy"><span class="chain-icon" aria-hidden="true">↗</span><div><h2>调用链测试</h2><p>按当前优先级依次验证可用的 OCR 服务。</p><span id="ocrChainHint" class="hint-text"></span></div></div>
            <div class="button-row ocr-chain-row test-row"><button id="test-ocr" class="btn-base btn-default test-button">测试 OCR 调用链</button><span id="ocrChainStatus" class="inline-status" role="status" aria-live="polite"></span></div>
          </div>
        </div>
      </section>
      <section id="deeplx" class="panel" aria-labelledby="deeplx-title">
        <header class="panel-header"><div class="panel-eyebrow">服务</div><h1 id="deeplx-title">DeepLX</h1><p>连接兼容 DeepL 的本地或远程翻译服务。</p></header>
        <div class="panel-stack">
          <div class="settings-card settings-card--wide service-card">
            <div class="card-header"><div><h2>服务连接</h2><p>填写服务地址和访问密钥，然后测试连接。</p></div><span class="card-mark">DeepLX</span></div>
            <div class="field-grid">
              <label class="field field--full">Base URL<input id="deeplxBaseUrl" class="form-input" /></label>
              <label class="field">API Key<input id="deeplxApiKey" type="password" class="form-input" /></label>
              <label class="field">超时时间 (ms)<input id="deeplxTimeout" type="number" class="form-input" /></label>
            </div>
            <div class="button-row test-row service-actions"><button id="save-deeplx" class="btn-base btn-primary">保存配置</button><button id="test-deeplx" class="btn-base btn-default test-button">测试 DeepLX</button><span id="deeplxStatus" class="inline-status" role="status" aria-live="polite"></span></div>
          </div>
        </div>
      </section>
      <section id="ai" class="panel" aria-labelledby="ai-title">
        <header class="panel-header"><div class="panel-eyebrow">服务</div><h1 id="ai-title">AI 翻译</h1><p>连接 OpenAI 兼容接口并选择用于翻译的模型。</p></header>
        <div class="panel-stack">
          <div class="settings-card settings-card--wide service-card">
            <div class="card-header"><div><h2>接口连接</h2><p>Base URL 和 API Key 只保存在本机配置中。</p></div><span class="card-mark">AI</span></div>
            <div class="field-grid">
              <label class="field field--full">Base URL<input id="aiBaseUrl" class="form-input" /></label>
              <label class="field field--full">API Key<input id="aiApiKey" type="password" class="form-input" /></label>
            </div>
            <div class="field model-field">
              <label class="field-label" for="aiModel">Model</label>
              <div class="ai-model-row">
                <select id="aiModel" class="form-input" aria-describedby="aiModelsStatus"></select>
                <button id="fetch-ai-models" type="button" class="btn-base btn-default test-button">获取模型</button>
                <span id="aiModelsStatus" class="inline-status ai-model-status" role="status" aria-live="polite">填写 Base URL 和 API Key 后获取模型</span>
              </div>
            </div>
          </div>
          <div class="settings-card settings-card--wide service-card">
            <div class="card-header"><div><h2>翻译行为</h2><p>调整超时、重试策略和提示词。</p></div></div>
            <div class="field-grid">
              <label class="field">超时时间 (ms)<input id="aiTimeout" type="number" class="form-input" /></label>
              <label class="field">失败重试次数<input id="aiRetries" type="number" class="form-input" /></label>
              <label class="field field--full">AI 翻译提示词<textarea id="aiPrompt" class="form-input"></textarea></label>
            </div>
            <div class="button-row test-row service-actions"><button id="save-ai" class="btn-base btn-primary">保存配置</button><button id="test-ai" class="btn-base btn-default test-button">测试 AI 翻译</button><span id="aiStatus" class="inline-status" role="status" aria-live="polite"></span></div>
          </div>
        </div>
      </section>
      <section id="google" class="panel" aria-labelledby="google-title">
        <header class="panel-header"><div class="panel-eyebrow">服务</div><h1 id="google-title">Google 翻译</h1><p>通过自定义代理接口调用 Google 翻译，不需要安装额外 SDK。</p></header>
        <div class="panel-stack">
          <div class="settings-card settings-card--wide service-card">
            <div class="card-header"><div><h2>代理连接</h2><p>请求使用 Basic Auth，并发送 be、to、message 和 type 字段。</p></div><span class="card-mark">代理</span></div>
            <div class="field-grid">
              <label class="field field--full">Base URL<input id="googleBaseUrl" class="form-input" autocomplete="url" placeholder="https://translate.example.com/v1/translate" /></label>
              <label class="field">用户名<input id="googleUsername" class="form-input" autocomplete="username" /></label>
              <label class="field">密码<input id="googlePassword" type="password" class="form-input" autocomplete="current-password" /></label>
              <label class="field">超时时间 (ms)<input id="googleTimeout" type="number" class="form-input" /></label>
            </div>
            <p class="hint-text shortcut-hint">密码只保存在本机配置中，不会写入日志。用户名和密码需要同时填写。</p>
            <div class="button-row test-row service-actions"><button id="save-google" class="btn-base btn-primary">保存配置</button><button id="test-google" class="btn-base btn-default test-button">测试 Google 翻译</button><span id="googleStatus" class="inline-status" role="status" aria-live="polite"></span></div>
          </div>
        </div>
      </section>
      <section id="shortcuts" class="panel" aria-labelledby="shortcuts-title">
        <header class="panel-header"><div class="panel-eyebrow">偏好设置</div><h1 id="shortcuts-title">快捷键</h1><p>用键盘快速开始截屏翻译或 OCR。</p></header>
        <div class="panel-stack">
          <div class="settings-card settings-card--wide">
            <div class="card-header"><div><h2>全局快捷键</h2><p>点击输入框后直接按键盘组合键，系统会自动记录并反显。</p></div><span class="card-mark">⌘</span></div>
            <div class="shortcut-grid">
              <label class="field">截屏翻译<input id="shortcut" class="form-input shortcut-input" readonly placeholder="点击后直接按快捷键" /></label>
              <label class="field">截屏 OCR<input id="ocrShortcut" class="form-input shortcut-input" readonly placeholder="点击后直接按快捷键" /></label>
            </div>
            <p class="hint-text shortcut-hint">建议使用 Ctrl、Alt、Shift 加一个字母或功能键。两个动作不能使用同一个组合键。</p>
            <div class="panel-actions"><button id="save-shortcut" class="btn-base btn-primary">保存配置</button></div>
          </div>
        </div>
      </section>
      <section id="about" class="panel panel--about" aria-labelledby="about-title">
        <div class="about-card">
          <div class="about-icon-wrap"><img class="app-icon" src="${appIconUrl}" alt="SnapTrans" /></div>
          <div class="panel-eyebrow">关于 SnapTrans</div>
          <h1 id="about-title">SnapTrans</h1>
          <p>轻量、快速、隐私友好的桌面截屏翻译工具。</p>
          <p id="configPath" class="hint-text"></p>
        </div>
      </section>
      <div id="status" class="status-line" role="status" aria-live="polite"></div>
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
  const navItems = Array.from(document.querySelectorAll<HTMLElement>(".nav-item"));
  const panels = Array.from(document.querySelectorAll<HTMLElement>(".panel"));

  navItems.forEach((item) => {
    item.addEventListener("click", () => {
      navItems.forEach((nav) => {
        nav.classList.remove("active");
        nav.removeAttribute("aria-current");
      });
      panels.forEach((panel) => panel.classList.remove("active"));
      item.classList.add("active");
      item.setAttribute("aria-current", "page");
      document.querySelector(`#${item.dataset.target}`)?.classList.add("active");
    });
  });
}

function bindActions(): void {
  ["save-basic", "save-deeplx", "save-ai"].forEach((id) => {
    document.querySelector(`#${id}`)?.addEventListener("click", () => saveConfig());
  });
  document.querySelector("#save-google")?.addEventListener("click", () => saveConfig("googleStatus", true));
  document.querySelector("#save-shortcut")?.addEventListener("click", () => saveShortcutConfig());
  bindShortcutRecorder();
  document.querySelector("#preferredOcrProvider")?.addEventListener("change", () => updateOcrProviderPreview(ocrProviderValue()));
  document.querySelector("#save-ocr-options")?.addEventListener("click", () => saveConfig("ocrOptionsStatus"));
  document.querySelector("#save-tencent-ocr")?.addEventListener("click", () => saveConfig("tencentStatus"));
  document.querySelector("#save-baidu-ocr")?.addEventListener("click", () => saveConfig("baiduStatus"));
  document.querySelector("#fetch-ai-models")?.addEventListener("click", () => {
    void fetchAIModels();
  });
  ["aiBaseUrl", "aiApiKey"].forEach((id) => {
    document.querySelector(`#${id}`)?.addEventListener("change", resetAIModelOptions);
  });
  bindTestAction("test-ocr", "ocrChainStatus", () => getSettingsApi().testOcr(readConfig()));
  bindTestAction("test-tencent-ocr", "tencentStatus", () => getSettingsApi().testTencentOcr(readConfig()));
  bindTestAction("test-baidu-ocr", "baiduStatus", () => getSettingsApi().testBaiduOcr(readConfig()));
  bindTestAction("test-deeplx", "deeplxStatus", () => getSettingsApi().testDeepLX(readConfig()));
  bindTestAction("test-ai", "aiStatus", () => getSettingsApi().testAI(readConfig()));
  bindTestAction("test-google", "googleStatus", () => getSettingsApi().testGoogle(readConfig()));
}

function bindTestAction(buttonId: string, statusId: string, action: () => Promise<TestResult>): void {
  document.querySelector(`#${buttonId}`)?.addEventListener("click", () => {
    void runTestAction(buttonId, statusId, action);
  });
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

async function saveConfig(statusId?: string, validateGoogle = false): Promise<void> {
  await runAction(async () => {
    config = readConfig();
    const result = await getSettingsApi().saveConfig(config, validateGoogle);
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
  renderAIModelOptions(config.ai.model);
  setValue("aiTimeout", String(config.ai.timeoutMs));
  setValue("aiRetries", String(config.ai.retries));
  setValue("aiPrompt", config.ai.prompt);
  setValue("googleBaseUrl", config.google.baseUrl);
  setValue("googleUsername", config.google.username);
  setValue("googlePassword", config.google.password);
  setValue("googleTimeout", String(config.google.timeoutMs));
  setValue("shortcut", config.shortcut);
  setValue("ocrShortcut", config.ocrShortcut);
  updateOcrProviderPreview(config.preferredOcrProvider);
}

function renderAIModelOptions(selectedModel = config.ai.model): void {
  const select = document.querySelector<HTMLSelectElement>("#aiModel");
  if (!select) return;

  const selected = selectedModel.trim();
  const fetchedIds = new Set(aiModels.map((model) => model.id));
  const options = [...aiModels];
  if (selected && !fetchedIds.has(selected)) options.unshift({ id: selected });

  select.replaceChildren();
  if (options.length === 0) {
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "请先获取模型";
    placeholder.disabled = true;
    placeholder.selected = true;
    select.append(placeholder);
    return;
  }

  for (const model of options) {
    const option = document.createElement("option");
    option.value = model.id;
    option.textContent = formatAIModelLabel(model, selected, fetchedIds.has(model.id));
    select.append(option);
  }

  select.value = selected && options.some((model) => model.id === selected) ? selected : options[0].id;
}

function formatAIModelLabel(model: AIModel, selectedModel: string, isFetched: boolean): string {
  if (model.name && model.name !== model.id) return `${model.id} · ${model.name}`;
  if (!isFetched && model.id === selectedModel) return `${model.id}（当前配置）`;
  return model.id;
}

function resetAIModelOptions(): void {
  const selected = value("aiModel") || config.ai.model;
  aiModels = [];
  renderAIModelOptions(selected);
  setAIModelsStatus("配置已变更，请重新获取模型");
}

async function fetchAIModels(): Promise<void> {
  const button = document.querySelector<HTMLButtonElement>("#fetch-ai-models");
  const select = document.querySelector<HTMLSelectElement>("#aiModel");
  if (!button) return;
  const configToFetch = readConfig();
  const wasDisabled = button.disabled;
  const wasSelectDisabled = select?.disabled ?? false;

  clearStatus();
  button.disabled = true;
  button.classList.add("is-loading");
  button.setAttribute("aria-busy", "true");
  if (select) select.disabled = true;
  setAIModelsStatus("正在获取模型…", "loading");

  try {
    const models = await getSettingsApi().getAIModels(configToFetch);
    aiModels = models;
    renderAIModelOptions(configToFetch.ai.model);
    setAIModelsStatus(`已获取 ${models.length} 个模型，请选择`, "success");
  } catch (error) {
    setAIModelsStatus(errorMessage(error), "error");
  } finally {
    button.disabled = wasDisabled;
    button.classList.remove("is-loading");
    button.removeAttribute("aria-busy");
    if (select) select.disabled = wasSelectDisabled;
  }
}

function setAIModelsStatus(message: string, state?: "loading" | "success" | "error"): void {
  const status = document.querySelector<HTMLElement>("#aiModelsStatus");
  if (!status) return;
  status.textContent = message;
  delete status.dataset.ok;
  delete status.dataset.state;
  if (!state) return;
  status.dataset.state = state;
  if (state !== "loading") status.dataset.ok = String(state === "success");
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
    google: { baseUrl: value("googleBaseUrl"), username: value("googleUsername"), password: value("googlePassword"), timeoutMs: numberValue("googleTimeout", 15000) },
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
  const status = document.querySelector<HTMLElement>(`#${id}`);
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

async function runTestAction(buttonId: string, statusId: string, action: () => Promise<TestResult>): Promise<void> {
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

  try {
    showInlineResult(status, await action());
  } catch (error) {
    showInlineResult(status, { ok: false, message: errorMessage(error) });
  } finally {
    button.disabled = wasDisabled;
    button.classList.remove("is-loading");
    button.removeAttribute("aria-busy");
  }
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
  };
}

function languageOptionsHtml(): string {
  return SUPPORTED_LANGUAGES.map((language) => `<option value="${language.code}">${language.label}</option>`).join("");
}
