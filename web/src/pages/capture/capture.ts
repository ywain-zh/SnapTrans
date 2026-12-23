import "../../styles/global.css";
import "./capture.css";
import type { CaptureMode, CaptureRect, CaptureResetPayload, OcrOptions, ResultWindowState } from "../../shared/types";

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) throw new Error("App root not found");

app.innerHTML = `
  <div class="capture-layer">
    <div class="hint">拖拽选择要翻译的区域，松开后自动翻译，Esc 取消</div>
    <div class="capture-options">
      <label class="switch-option"><input id="capture-multi-language" type="checkbox" /><span class="switch-control"></span><span>多语言识别</span></label>
      <label class="switch-option"><input id="capture-ignore-line-breaks" type="checkbox" /><span class="switch-control"></span><span>忽略换行</span></label>
    </div>
    <div class="selection hidden">
      <div class="size-label"></div>
      <div class="inline-result hidden">
        <div id="inline-text" class="inline-result-text"></div>
      </div>
      <div class="handle handle-tl"></div>
      <div class="handle handle-tr"></div>
      <div class="handle handle-bl"></div>
      <div class="handle handle-br"></div>
      <div class="toolbar">
        <button id="toolbar-drag" class="toolbar-drag" title="移动菜单栏" aria-label="移动菜单栏"></button>
        <span class="toolbar-status">已选择区域</span>
        <button id="compare" class="toolbar-btn hidden">对照</button>
        <button id="cancel" class="toolbar-btn">取消</button>
        <button id="reset" class="toolbar-btn">重新选择</button>
        <button id="toggle-source" class="toolbar-btn hidden">显示原文</button>
        <button id="copy" class="toolbar-btn copy-action hidden">复制</button>
        <span class="divider"></span>
        <button id="ai-retry" class="toolbar-btn ai-action hidden">AI翻译</button>
        <button id="confirm" class="toolbar-btn primary">翻译</button>
        <button id="close" class="toolbar-btn close-action" title="关闭" aria-label="关闭截屏窗口">X</button>
      </div>
    </div>
  </div>
`;

const hint = document.querySelector<HTMLDivElement>(".hint")!;
const selection = document.querySelector<HTMLDivElement>(".selection")!;
const sizeLabel = document.querySelector<HTMLDivElement>(".size-label")!;
const inlineResult = document.querySelector<HTMLDivElement>(".inline-result")!;
const inlineText = document.querySelector<HTMLDivElement>("#inline-text")!;
const toolbarStatus = document.querySelector<HTMLSpanElement>(".toolbar-status")!;
const confirmButton = document.querySelector<HTMLButtonElement>("#confirm")!;
const closeButton = document.querySelector<HTMLButtonElement>("#close")!;
const compareButton = document.querySelector<HTMLButtonElement>("#compare")!;
const copyButton = document.querySelector<HTMLButtonElement>("#copy")!;
const toggleSourceButton = document.querySelector<HTMLButtonElement>("#toggle-source")!;
const aiRetryButton = document.querySelector<HTMLButtonElement>("#ai-retry")!;
const toolbar = document.querySelector<HTMLDivElement>(".toolbar")!;
const toolbarDragButton = document.querySelector<HTMLButtonElement>("#toolbar-drag")!;
const multiLanguageInput = document.querySelector<HTMLInputElement>("#capture-multi-language")!;
const ignoreLineBreaksInput = document.querySelector<HTMLInputElement>("#capture-ignore-line-breaks")!;

let start: { x: number; y: number } | null = null;
let current: CaptureRect | null = null;
let currentState: ResultWindowState | null = null;
let captureMode: CaptureMode = "translate";
let displayBounds: CaptureRect = { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight };
let displayMode: "translated" | "source" = "translated";
let dragging = false;
let toolbarDragging = false;
let confirming = false;
let autoConfirmTimer: number | null = null;
let toolbarPosition: { x: number; y: number } | null = null;
let toolbarDragOffset = { x: 0, y: 0 };
let ocrOptions: OcrOptions = { multiLanguage: false, ignoreLineBreaks: true };

window.snaptrans.capture.onReset(resetSelection);
window.snaptrans.capture.onState(renderState);
void loadOcrOptions();

document.addEventListener("mousedown", (event) => {
  if ((event.target as HTMLElement).closest(".toolbar, .inline-result, .capture-options")) return;
  if (isBusy()) return;
  clearAutoConfirmTimer();
  currentState = null;
  dragging = true;
  start = { x: event.clientX, y: event.clientY };
  current = { x: start.x, y: start.y, width: 1, height: 1 };
  renderSelection();
  renderInlineIdle();
});

document.addEventListener("mousemove", (event) => {
  if (toolbarDragging) {
    moveToolbar(event.clientX - toolbarDragOffset.x, event.clientY - toolbarDragOffset.y);
    return;
  }
  if (!dragging || !start) return;
  const x = Math.min(start.x, event.clientX);
  const y = Math.min(start.y, event.clientY);
  current = {
    x,
    y,
    width: Math.max(1, Math.abs(event.clientX - start.x)),
    height: Math.max(1, Math.abs(event.clientY - start.y)),
  };
  renderSelection();
});

document.addEventListener("mouseup", () => {
  if (toolbarDragging) {
    toolbarDragging = false;
    toolbar.classList.remove("dragging");
    return;
  }
  if (!dragging) return;
  dragging = false;
  start = null;
  if (!current || current.width < 4 || current.height < 4) {
    resetSelection();
    return;
  }
  scheduleAutoConfirm();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeCapture();
  if (event.key === "Enter") confirmSelection();
});

document.querySelector<HTMLButtonElement>("#cancel")?.addEventListener("click", () => {
  closeCapture();
});

closeButton.addEventListener("click", (event) => {
  event.preventDefault();
  event.stopPropagation();
  closeCapture();
});

compareButton.addEventListener("click", (event) => {
  event.preventDefault();
  event.stopPropagation();
  if (!currentState?.sourceText) return;
  window.snaptrans.capture.openResult();
});

document.querySelector<HTMLButtonElement>("#reset")?.addEventListener("click", () => {
  resetSelection();
});

multiLanguageInput.addEventListener("change", () => {
  void saveOcrOptionsFromInputs();
});

ignoreLineBreaksInput.addEventListener("change", () => {
  void saveOcrOptionsFromInputs();
});

toolbarDragButton.addEventListener("mousedown", (event) => {
  event.preventDefault();
  event.stopPropagation();
  clearAutoConfirmTimer();
  const bounds = toolbar.getBoundingClientRect();
  toolbarDragging = true;
  toolbar.classList.add("dragging");
  toolbarDragOffset = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
});

confirmButton.addEventListener("click", (event) => {
  event.preventDefault();
  event.stopPropagation();
  displayMode = "translated";
  confirmSelection();
});

aiRetryButton.addEventListener("click", (event) => {
  event.preventDefault();
  event.stopPropagation();
  if (!currentState?.sourceText || isBusy()) return;
  displayMode = "translated";
  toolbarStatus.textContent = "正在使用 AI 翻译";
  aiRetryButton.disabled = true;
  confirmButton.disabled = true;
  copyButton.classList.add("hidden");
  window.snaptrans.capture.retryTranslate("ai");
});

toggleSourceButton.addEventListener("click", (event) => {
  event.preventDefault();
  event.stopPropagation();
  if (!currentState?.sourceText) return;
  displayMode = displayMode === "source" ? "translated" : "source";
  renderState(currentState);
});

copyButton.addEventListener("click", async (event) => {
  event.preventDefault();
  event.stopPropagation();
  const text = getDisplayedText();
  if (!text) return;
  const result = await window.snaptrans.capture.copy(text);
  toolbarStatus.textContent = result.message;
  if (result.ok && currentState?.mode === "ocr") {
    window.snaptrans.capture.cancel();
  }
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && !confirming && !currentState) resetSelection();
});

function confirmSelection(): void {
  if (confirming) return;
  if (!current || current.width < 4 || current.height < 4) return;
  clearAutoConfirmTimer();
  displayMode = "translated";
  confirming = true;
  toolbarStatus.textContent = captureMode === "ocr" ? "正在截图识别" : "正在截图";
  confirmButton.disabled = true;
  aiRetryButton.disabled = true;
  toggleSourceButton.classList.add("hidden");
  copyButton.classList.add("hidden");
  inlineResult.classList.remove("hidden");
  inlineText.textContent = captureMode === "ocr" ? "正在准备 OCR..." : "正在准备截图...";
  window.snaptrans.capture.confirm(toGlobalRect(current));
}

function closeCapture(): void {
  clearAutoConfirmTimer();
  window.snaptrans.capture.cancel();
}

function resetSelection(payload?: CaptureResetPayload): void {
  clearAutoConfirmTimer();
  if (payload) {
    captureMode = payload.mode;
    displayBounds = payload.displayBounds;
  }
  start = null;
  current = null;
  currentState = null;
  displayMode = "translated";
  dragging = false;
  toolbarDragging = false;
  confirming = false;
  toolbarPosition = null;
  selection.classList.add("hidden");
  toolbar.classList.remove("dragging");
  toolbar.classList.toggle("ocr-mode", captureMode === "ocr");
  resetToolbarPosition();
  inlineResult.classList.add("hidden");
  inlineText.textContent = "";
  hint.textContent =
    captureMode === "ocr" ? "拖拽选择要识别的区域，松开后自动 OCR，Esc 取消" : "拖拽选择要翻译的区域，松开后自动翻译，Esc 取消";
  toolbarStatus.textContent = "已选择区域";
  confirmButton.disabled = false;
  confirmButton.textContent = captureMode === "ocr" ? "识别" : "翻译";
  compareButton.classList.add("hidden");
  aiRetryButton.disabled = false;
  aiRetryButton.classList.add("hidden");
  toggleSourceButton.disabled = false;
  toggleSourceButton.textContent = "显示原文";
  toggleSourceButton.classList.add("hidden");
  copyButton.classList.add("hidden");
}

function scheduleAutoConfirm(): void {
  clearAutoConfirmTimer();
  toolbarStatus.textContent = captureMode === "ocr" ? "正在自动识别" : "正在自动翻译";
  confirmButton.textContent = captureMode === "ocr" ? "识别中" : "翻译中";
  autoConfirmTimer = window.setTimeout(() => {
    autoConfirmTimer = null;
    confirmSelection();
  }, 120);
}

function clearAutoConfirmTimer(): void {
  if (autoConfirmTimer === null) return;
  window.clearTimeout(autoConfirmTimer);
  autoConfirmTimer = null;
}

async function loadOcrOptions(): Promise<void> {
  ocrOptions = await window.snaptrans.capture.getOcrOptions();
  renderOcrOptions();
}

async function saveOcrOptionsFromInputs(): Promise<void> {
  ocrOptions = {
    multiLanguage: multiLanguageInput.checked,
    ignoreLineBreaks: ignoreLineBreaksInput.checked,
  };
  const result = await window.snaptrans.capture.saveOcrOptions(ocrOptions);
  if (!result.ok) toolbarStatus.textContent = result.message;
}

function renderOcrOptions(): void {
  multiLanguageInput.checked = ocrOptions.multiLanguage;
  ignoreLineBreaksInput.checked = ocrOptions.ignoreLineBreaks;
}

function renderSelection(): void {
  if (!current) return;
  selection.classList.remove("hidden");
  selection.style.left = `${current.x}px`;
  selection.style.top = `${current.y}px`;
  selection.style.width = `${current.width}px`;
  selection.style.height = `${current.height}px`;
  applyInlineTextLayout(current);
  applyToolbarPosition();
  sizeLabel.textContent = `${Math.round(current.width)} x ${Math.round(current.height)}`;
}

function moveToolbar(x: number, y: number): void {
  const bounds = toolbar.getBoundingClientRect();
  const maxX = window.innerWidth - bounds.width - 4;
  const maxY = window.innerHeight - bounds.height - 4;
  toolbarPosition = {
    x: Math.round(Math.min(Math.max(4, x), Math.max(4, maxX))),
    y: Math.round(Math.min(Math.max(4, y), Math.max(4, maxY))),
  };
  applyToolbarPosition();
}

function applyToolbarPosition(): void {
  if (!current || !toolbarPosition) return;
  toolbar.style.left = `${toolbarPosition.x - current.x}px`;
  toolbar.style.top = `${toolbarPosition.y - current.y}px`;
  toolbar.style.right = "auto";
  toolbar.style.bottom = "auto";
}

function resetToolbarPosition(): void {
  toolbar.style.left = "";
  toolbar.style.top = "";
  toolbar.style.right = "";
  toolbar.style.bottom = "";
}

function applyInlineTextLayout(rect: CaptureRect): void {
  const layout = getInlineTextLayout(rect);
  selection.style.setProperty("--inline-font-size", `${layout.fontSize}px`);
  selection.style.setProperty("--inline-line-height", `${layout.lineHeight}`);
  selection.style.setProperty("--inline-padding-y", `${layout.paddingY}px`);
  selection.style.setProperty("--inline-padding-x", `${layout.paddingX}px`);
}

function getInlineTextLayout(rect: CaptureRect): { fontSize: number; lineHeight: number; paddingY: number; paddingX: number } {
  const width = Math.round(rect.width);
  const height = Math.round(rect.height);
  let fontSize = 14;

  if (height < 28 || width < 90) fontSize = 8;
  else if (height < 40 || width < 130) fontSize = 9;
  else if (height < 56 || width < 180) fontSize = 10;
  else if (height < 80) fontSize = 11;
  else if (height < 120) fontSize = 12;
  else if (height < 160) fontSize = 13;

  return {
    fontSize,
    lineHeight: fontSize <= 8 ? 1.25 : fontSize <= 10 ? 1.3 : fontSize <= 12 ? 1.4 : 1.55,
    paddingY: fontSize <= 8 ? 1 : fontSize <= 10 ? 2 : fontSize <= 12 ? 4 : fontSize === 13 ? 6 : 8,
    paddingX: fontSize <= 8 ? 4 : fontSize <= 10 ? 5 : fontSize <= 12 ? 7 : fontSize === 13 ? 8 : 10,
  };
}

function renderState(next: ResultWindowState): void {
  currentState = next;
  captureMode = next.mode;
  toolbar.classList.toggle("ocr-mode", next.mode === "ocr");
  if (next.rect) {
    current = toLocalRect(next.rect);
    renderSelection();
  }

  inlineResult.classList.remove("hidden");
  inlineResult.dataset.status = next.status;
  toolbarStatus.textContent = next.message;
  inlineText.textContent = resultText(next);
  confirmButton.disabled = isBusy();
  aiRetryButton.disabled = isBusy() || (next.engine === "ai" && Boolean(next.translatedText));
  toggleSourceButton.disabled = isBusy();
  toggleSourceButton.textContent = displayMode === "source" ? "显示译文" : "显示原文";
  confirmButton.textContent = buttonText(next);
  compareButton.classList.toggle("hidden", !next.sourceText);
  copyButton.classList.toggle("hidden", !getDisplayedText());
  toggleSourceButton.classList.toggle("hidden", !next.sourceText);
  aiRetryButton.classList.toggle("hidden", !next.sourceText);

  if (!isBusy()) confirming = false;
}

function toGlobalRect(rect: CaptureRect): CaptureRect {
  return {
    x: rect.x + displayBounds.x,
    y: rect.y + displayBounds.y,
    width: rect.width,
    height: rect.height,
  };
}

function toLocalRect(rect: CaptureRect): CaptureRect {
  return {
    x: rect.x - displayBounds.x,
    y: rect.y - displayBounds.y,
    width: rect.width,
    height: rect.height,
  };
}

function renderInlineIdle(): void {
  inlineResult.classList.add("hidden");
  inlineText.textContent = "";
  toolbarStatus.textContent = "已选择区域";
  confirmButton.disabled = false;
  confirmButton.textContent = captureMode === "ocr" ? "识别" : "翻译";
  compareButton.classList.add("hidden");
  aiRetryButton.disabled = false;
  aiRetryButton.classList.add("hidden");
  toggleSourceButton.disabled = false;
  toggleSourceButton.textContent = "显示原文";
  toggleSourceButton.classList.add("hidden");
  copyButton.classList.add("hidden");
}

function resultText(state: ResultWindowState): string {
  if (state.status === "capturing") return "正在截图...";
  if (state.status === "recognizing") return "正在识别文字...";
  if (state.status === "translating") return state.sourceText ? `正在翻译...\n\n${state.sourceText}` : "正在翻译...";
  if (state.status === "ocr-error" || state.status === "translate-error") return state.message;
  if (state.status === "ocr-done") return state.sourceText || state.message;
  if (displayMode === "source") return state.sourceText || state.message;
  return state.translatedText || state.sourceText || state.message;
}

function buttonText(state: ResultWindowState): string {
  if (state.mode === "ocr") {
    if (isBusy()) return "识别中";
    return state.sourceText ? "重新识别" : "识别";
  }
  return state.status === "done" ? "重新翻译" : "翻译";
}

function getDisplayedText(): string {
  if (!currentState) return "";
  const text = resultText(currentState);
  if (currentState.status === "capturing" || currentState.status === "recognizing" || currentState.status === "translating") return "";
  if (currentState.status === "ocr-error" || currentState.status === "translate-error") return "";
  return text;
}

function isBusy(): boolean {
  return currentState?.status === "capturing" || currentState?.status === "recognizing" || currentState?.status === "translating";
}
