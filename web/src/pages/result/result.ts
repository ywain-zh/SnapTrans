import "../../styles/global.css";
import "./result.css";
import type { OcrOptions, ResultWindowState, TranslationEngine, TranslationServiceCatalog } from "../../shared/types";
import { AUTO_LANGUAGE, SUPPORTED_LANGUAGES, languageLabel, normalizeLanguageCode } from "../../shared/languages";

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) throw new Error("App root not found");

app.innerHTML = `
  <div class="snap-window-container result-window">
    <header class="snap-drag-header result-header">
      <div class="title-wrap">SnapTrans <span id="status" class="status-tag">等待</span></div>
      <button id="close" class="close-btn">×</button>
    </header>
    <main class="result-body">
      <div class="language-row">
        <select id="source-language" class="language-select"></select>
      </div>
      <section class="text-box source-box">
        <div class="box-header"><span id="source-label">识别原文</span><button id="copy-source" class="copy-btn">复制</button></div>
        <textarea id="source" class="box-content source-input" placeholder="输入或粘贴要翻译的原文"></textarea>
      </section>
      <div class="language-row">
        <select id="target-language" class="language-select"></select>
      </div>
      <section class="text-box target-box">
        <div class="box-header"><span id="target-label">翻译结果</span><button id="copy-target" class="copy-btn">复制</button></div>
        <div id="target" class="box-content">等待翻译</div>
      </section>
      <div id="message" class="message"></div>
    </main>
    <footer class="result-footer">
      <div class="footer-controls">
        <select id="engine" class="engine-select">
        </select>
        <button id="retry-ocr" class="btn-base btn-default">重新识别</button>
        <button id="retry-translate" class="btn-base btn-primary">重新翻译</button>
        <button id="ai-polish" class="btn-base btn-ai">AI润色</button>
        <div class="footer-options">
          <label class="switch-option"><input id="result-multi-language" type="checkbox" /><span class="switch-control"></span><span>多语言识别</span></label>
          <label class="switch-option"><input id="result-ignore-line-breaks" type="checkbox" /><span class="switch-control"></span><span>忽略换行</span></label>
        </div>
      </div>
    </footer>
  </div>
`;

const statusEl = document.querySelector<HTMLSpanElement>("#status")!;
const sourceEl = document.querySelector<HTMLTextAreaElement>("#source")!;
const targetEl = document.querySelector<HTMLDivElement>("#target")!;
const messageEl = document.querySelector<HTMLDivElement>("#message")!;
const engineEl = document.querySelector<HTMLSelectElement>("#engine")!;
const sourceLabelEl = document.querySelector<HTMLSpanElement>("#source-label")!;
const targetLabelEl = document.querySelector<HTMLSpanElement>("#target-label")!;
const sourceLanguageEl = document.querySelector<HTMLSelectElement>("#source-language")!;
const targetLanguageEl = document.querySelector<HTMLSelectElement>("#target-language")!;
const retryOcrButton = document.querySelector<HTMLButtonElement>("#retry-ocr")!;
const retryTranslateButton = document.querySelector<HTMLButtonElement>("#retry-translate")!;
const aiPolishButton = document.querySelector<HTMLButtonElement>("#ai-polish")!;
const multiLanguageInput = document.querySelector<HTMLInputElement>("#result-multi-language")!;
const ignoreLineBreaksInput = document.querySelector<HTMLInputElement>("#result-ignore-line-breaks")!;
let state: ResultWindowState | null = null;
let catalog: TranslationServiceCatalog = { services: [], defaultEngine: "deeplx" };
let ocrOptions: OcrOptions = { multiLanguage: false, ignoreLineBreaks: true };

window.snaptrans.result.ready().then(render);
window.snaptrans.result.onState(render);
void loadOcrOptions();
void window.snaptrans.result.getServices().then(renderServices).catch(() => { messageEl.textContent = "读取翻译服务失败，请重新打开窗口"; });
window.snaptrans.result.onServicesChanged(renderServices);

document.querySelector<HTMLButtonElement>("#close")?.addEventListener("click", () => window.snaptrans.result.close());
document.querySelector<HTMLButtonElement>("#copy-source")?.addEventListener("click", async () => {
  await copyText(sourceEl.value);
});
document.querySelector<HTMLButtonElement>("#copy-target")?.addEventListener("click", async () => {
  await copyText(state?.translatedText ?? "");
});
retryOcrButton.addEventListener("click", () => window.snaptrans.result.retryOcr());
retryTranslateButton.addEventListener("click", () => {
  void translateCurrentText();
});
aiPolishButton.addEventListener("click", () => {
  void translateCurrentText("ai", "正在使用 AI 润色");
});
multiLanguageInput.addEventListener("change", () => {
  void saveOcrOptionsFromInputs();
});
ignoreLineBreaksInput.addEventListener("change", () => {
  void saveOcrOptionsFromInputs();
});
targetLanguageEl.addEventListener("change", () => {
  if (state) targetLabelEl.textContent = `翻译结果 (${engineLabel(state.engine)} → ${languageLabel(targetLanguageEl.value)})`;
});

function render(next: ResultWindowState): void {
  const previousSourceText = state?.sourceText ?? "";
  state = next;
  statusEl.textContent = statusText(next.status);
  statusEl.dataset.status = next.status;
  const sourceChangedOutsideEditor = next.sourceText !== previousSourceText;
  if ((sourceChangedOutsideEditor || document.activeElement !== sourceEl) && sourceEl.value !== next.sourceText) {
    sourceEl.value = next.sourceText;
  }
  targetEl.textContent = next.translatedText || placeholderTarget(next.status);
  messageEl.textContent = next.message;
  if (catalog.services.some((service) => service.id === next.engine && service.enabled)) engineEl.value = next.engine;
  renderLanguageOptions(next);
  sourceLabelEl.textContent = "识别原文";
  targetLabelEl.textContent = `翻译结果 (${engineLabel(next.engine)} → ${languageLabel(next.targetLanguage)})`;
  retryTranslateButton.textContent = shouldShowRetryText(next) ? "重新翻译" : "翻译";
  setBusy(isBusy(next.status));
  retryOcrButton.disabled = isBusy(next.status) || !next.rect;
}

async function copyText(text: string): Promise<void> {
  if (!text) return;
  const result = await window.snaptrans.result.copy(text);
  messageEl.textContent = result.message;
}

async function loadOcrOptions(): Promise<void> {
  ocrOptions = await window.snaptrans.result.getOcrOptions();
  renderOcrOptions();
}

async function saveOcrOptionsFromInputs(): Promise<void> {
  ocrOptions = {
    multiLanguage: multiLanguageInput.checked,
    ignoreLineBreaks: ignoreLineBreaksInput.checked,
  };
  const result = await window.snaptrans.result.saveOcrOptions(ocrOptions);
  messageEl.textContent = result.message;
}

function renderOcrOptions(): void {
  multiLanguageInput.checked = ocrOptions.multiLanguage;
  ignoreLineBreaksInput.checked = ocrOptions.ignoreLineBreaks;
}

async function translateCurrentText(engine: TranslationEngine = engineEl.value as TranslationEngine, busyMessage = "正在翻译"): Promise<void> {
  const sourceText = sourceEl.value.trim();
  if (!sourceText) {
    messageEl.textContent = "请输入要翻译的原文";
    return;
  }

  setBusy(true);
  if (engine === "ai") engineEl.value = "ai";
  messageEl.textContent = busyMessage;
  try {
    const result = await window.snaptrans.result.translateText(sourceText, engine, sourceLanguageEl.value, targetLanguageEl.value);
    messageEl.textContent = result.message;
  } catch {
    messageEl.textContent = "翻译请求失败";
    setBusy(false);
  }
}

function setBusy(busy: boolean): void {
  engineEl.disabled = busy;
  sourceLanguageEl.disabled = busy;
  targetLanguageEl.disabled = busy;
  retryTranslateButton.disabled = busy;
  aiPolishButton.disabled = busy || !catalog.services.some((service) => service.id === "ai" && service.enabled);
}

function engineLabel(engine: TranslationEngine): string {
  return catalog.services.find((service) => service.id === engine)?.name ?? engine;
}

function renderServices(next: TranslationServiceCatalog): void {
  const selected = engineEl.value || state?.engine || next.defaultEngine;
  catalog = next;
  const enabled = next.services.filter((service) => service.enabled);
  engineEl.replaceChildren(...enabled.map((service) => new Option(service.name, service.id)));
  engineEl.value = enabled.some((service) => service.id === selected) ? selected : next.defaultEngine;
  if (state) targetLabelEl.textContent = `翻译结果 (${engineLabel(state.engine)} → ${languageLabel(state.targetLanguage)})`;
  setBusy(state ? isBusy(state.status) : false);
}

function renderLanguageOptions(next: ResultWindowState): void {
  const detectedSource = normalizeLanguageCode(next.sourceLanguage);
  const target = normalizeLanguageCode(next.targetLanguage, "ZH");

  sourceLanguageEl.innerHTML = "";
  const detectedOption = new Option(
    detectedSource === AUTO_LANGUAGE ? "检测语言" : `${languageLabel(detectedSource)} - 检测到的语言`,
    detectedSource,
  );
  sourceLanguageEl.add(detectedOption);
  SUPPORTED_LANGUAGES.filter((item) => item.code !== detectedSource).forEach((item) => {
    sourceLanguageEl.add(new Option(item.label, item.code));
  });
  sourceLanguageEl.value = detectedSource;

  targetLanguageEl.innerHTML = "";
  SUPPORTED_LANGUAGES.forEach((item) => {
    targetLanguageEl.add(new Option(item.label, item.code));
  });
  targetLanguageEl.value = targetLanguageEl.querySelector(`option[value="${target}"]`) ? target : "ZH";
}

function isBusy(status: ResultWindowState["status"]): boolean {
  return status === "capturing" || status === "recognizing" || status === "translating";
}

function statusText(status: ResultWindowState["status"]): string {
  const map: Record<ResultWindowState["status"], string> = {
    idle: "等待",
    capturing: "正在截图",
    recognizing: "正在识别",
    translating: "正在翻译",
    "ocr-done": "识别完成",
    done: "翻译完成",
    "ocr-error": "识别失败",
    "translate-error": "翻译失败",
  };
  return map[status];
}

function placeholderTarget(status: ResultWindowState["status"]): string {
  if (status === "translating") return "正在翻译...";
  return "暂无译文";
}

function shouldShowRetryText(next: ResultWindowState): boolean {
  return Boolean(next.translatedText.trim()) || next.status === "done" || next.status === "translate-error";
}
