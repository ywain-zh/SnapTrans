import type { OcrProvider, OcrUsageSnapshot } from "../shared/types";
import "./translationServices.css";

type SecretField = (label: string, id: string, autocomplete?: string) => string;

const OCR_PROVIDER_META: Record<OcrProvider, { name: string; badge: string; tone: string }> = {
  windows: { name: "Windows 原生 OCR", badge: "W", tone: "windows" },
  tencent: { name: "腾讯云 OCR", badge: "云", tone: "tencent" },
  baidu: { name: "百度云 OCR", badge: "百", tone: "baidu" },
};

export function ocrServiceSettingsHtml(secretField: SecretField): string {
  return `
    <select id="preferredOcrProvider" aria-label="优先 OCR 厂商" hidden>
      <option value="windows">Windows 原生 OCR</option>
      <option value="tencent">腾讯云 OCR</option>
      <option value="baidu">百度云 OCR</option>
    </select>
    <input id="windowsOcrUpscale" type="checkbox" checked hidden />

    <div class="service-workspace">
      <aside class="service-list" aria-label="OCR 识别引擎">
        <div class="service-list-group">
          <h2>OCR 引擎</h2>

          <div class="service-row ocr-row" data-ocr-row="windows">
            <button type="button" class="service-select" data-ocr-select="windows" aria-pressed="false">
              <span class="provider-badge" data-tone="windows" aria-hidden="true">W</span>
              <span class="ocr-row-copy">
                <span class="ocr-row-top">
                  <span class="service-name-text">Windows 原生</span>
                </span>
                <span class="ocr-row-sub">
                  <span id="windowsPriorityBadge" class="ui-pill ui-pill--muted">本地</span>
                  <span class="ocr-row-usage">免额度</span>
                </span>
              </span>
            </button>
          </div>

          <div class="service-row ocr-row selected" data-ocr-row="tencent">
            <button type="button" class="service-select" data-ocr-select="tencent" aria-pressed="true">
              <span class="provider-badge" data-tone="tencent" aria-hidden="true">云</span>
              <span class="ocr-row-copy">
                <span class="ocr-row-top">
                  <span class="service-name-text">腾讯云 OCR</span>
                  <span id="tencentProviderStatus" class="provider-dot" data-state="idle" role="img" aria-label="未测试" title="未测试"></span>
                </span>
                <span class="ocr-row-sub">
                  <span id="tencentPriorityBadge" class="ui-pill ui-pill--accent">优先</span>
                  <span class="ocr-row-usage" data-ocr-count="tencent">0 / 1000</span>
                </span>
              </span>
            </button>
          </div>

          <div class="service-row ocr-row" data-ocr-row="baidu">
            <button type="button" class="service-select" data-ocr-select="baidu" aria-pressed="false">
              <span class="provider-badge" data-tone="baidu" aria-hidden="true">百</span>
              <span class="ocr-row-copy">
                <span class="ocr-row-top">
                  <span class="service-name-text">百度云 OCR</span>
                  <span id="baiduProviderStatus" class="provider-dot" data-state="idle" role="img" aria-label="未测试" title="未测试"></span>
                </span>
                <span class="ocr-row-sub">
                  <span id="baiduPriorityBadge" class="ui-pill ui-pill--muted">兜底</span>
                  <span class="ocr-row-usage" data-ocr-count="baidu">0 / 1000</span>
                </span>
              </span>
            </button>
          </div>
        </div>

        <div class="ocr-sidebar-usage">
          <div class="ocr-sidebar-usage-head">
            <h3 id="ocrUsageTitle">本月额度</h3>
            <button type="button" id="refresh-ocr-usage" class="btn-base btn-ghost">刷新</button>
          </div>
          <div id="ocrUsageMeters" class="ocr-usage-stack"></div>
        </div>
      </aside>

      <div class="service-editor">
        <header class="service-editor-header">
          <div class="service-editor-title-wrap">
            <span id="ocrSelectedBadge" class="provider-badge provider-badge--lg" data-tone="tencent" aria-hidden="true">云</span>
            <div class="service-editor-title-copy">
              <h2 id="ocrSelectedTitle">腾讯云 OCR</h2>
            </div>
          </div>
          <div class="service-editor-header-actions">
            <button id="ocr-set-preferred" type="button" class="btn-base btn-default btn-sm">设为优先</button>
          </div>
        </header>

        <div class="service-editor-body">
          <section class="ocr-editor-pane" data-ocr-editor="windows" hidden>
            <div class="setting-row">
              <label class="setting-row-title" for="windowsOcrLanguage">识别语言</label>
              <div class="setting-row-control">
                <select id="windowsOcrLanguage" class="form-input">
                  <option value="auto">跟随系统语言</option>
                </select>
              </div>
            </div>
            <div class="ocr-pane-actions">
              <span id="windowsOcrStatus" class="inline-status" role="status" aria-live="polite"></span>
              <button id="test-windows-ocr" type="button" class="btn-base btn-accent-soft btn-sm test-button">测试服务</button>
            </div>
          </section>

          <section class="ocr-editor-pane" data-ocr-editor="tencent" aria-labelledby="ocrSelectedTitle">
            ${secretField("SecretId", "tencentSecretId")}
            ${secretField("SecretKey", "tencentSecretKey")}
            <div class="ocr-pane-actions">
              <span id="tencentStatus" class="inline-status" role="status" aria-live="polite"></span>
              <button id="test-tencent-ocr" type="button" class="btn-base btn-accent-soft btn-sm test-button">测试服务</button>
            </div>
          </section>

          <section class="ocr-editor-pane" data-ocr-editor="baidu" aria-labelledby="ocrSelectedTitle" hidden>
            ${secretField("API Key", "baiduApiKey")}
            ${secretField("Secret Key", "baiduSecretKey")}
            <div class="ocr-pane-actions">
              <span id="baiduStatus" class="inline-status" role="status" aria-live="polite"></span>
              <button id="test-baidu-ocr" type="button" class="btn-base btn-accent-soft btn-sm test-button">测试授权</button>
            </div>
          </section>

          <div class="ocr-section-divider">
            <div class="ocr-section-head">
              <h3>通用识别</h3>
            </div>
            <label class="setting-row" for="multiLanguage">
              <span class="setting-row-title">多语言识别</span>
              <span class="ui-switch">
                <input id="multiLanguage" type="checkbox" />
                <span class="ui-switch-track" aria-hidden="true"></span>
              </span>
            </label>
            <label class="setting-row" for="ignoreLineBreaks">
              <span class="setting-row-title">忽略自动换行</span>
              <span class="ui-switch">
                <input id="ignoreLineBreaks" type="checkbox" />
                <span class="ui-switch-track" aria-hidden="true"></span>
              </span>
            </label>
          </div>

          <details class="service-advanced">
            <summary>
              <span class="service-advanced-title">历史调用记录</span>
            </summary>
            <div class="service-advanced-body">
              <p id="ocrUsageStatus" class="inline-status" role="status" aria-live="polite"></p>
              <div id="ocrUsageHistory"></div>
            </div>
          </details>
        </div>
      </div>
    </div>
  `;
}

/** Keep all provider editors mounted so switching providers retains drafts and test results. */
export class OcrServiceSettings {
  private selected: OcrProvider = "tencent";
  private usage: OcrUsageSnapshot | undefined;

  constructor(private readonly root: HTMLElement, private readonly onDirty?: () => void) {
    const api = window.snaptrans?.settings;
    if (api) {
      void api.getWindowsOcrInfo().then((info) => {
        const select = root.querySelector<HTMLSelectElement>("#windowsOcrLanguage")!;
        const current = select.value;
        for (const language of info.languages) {
          if (!Array.from(select.options).some((opt) => opt.value === language)) {
            select.add(new Option(language, language));
          }
        }
        select.value = current;
        if (!info.available) root.querySelector<HTMLButtonElement>("#test-windows-ocr")!.disabled = true;
      }).catch(() => {});

      api.onOcrUsageChanged((usage) => {
        this.usage = usage;
        this.render();
      });
    }

    root.addEventListener("click", (event) => {
      const button = (event.target as Element).closest<HTMLButtonElement>("[data-ocr-select]");
      if (button) {
        this.selected = button.dataset.ocrSelect as OcrProvider;
        this.render();
      }
    });

    root.querySelector("#ocr-set-preferred")!.addEventListener("click", () => {
      const select = root.querySelector<HTMLSelectElement>("#preferredOcrProvider")!;
      select.value = this.selected;
      select.dispatchEvent(new Event("change", { bubbles: true }));
      this.onDirty?.();
    });

    root.querySelector("#preferredOcrProvider")!.addEventListener("change", () => this.render());
    root.querySelector("#refresh-ocr-usage")!.addEventListener("click", () => {
      void this.loadUsage();
    });
    document.querySelector('[data-target="ocr"]')?.addEventListener("click", () => {
      void this.loadUsage();
    });
    window.addEventListener("focus", () => {
      void this.loadUsage();
    });
  }

  async loadUsage(): Promise<void> {
    const api = window.snaptrans?.settings;
    if (!api) return;
    try {
      this.usage = await api.getOcrUsage();
      this.render();
    } catch {
      const status = this.root.querySelector("#ocrUsageStatus");
      if (status) status.textContent = "额度记录读取失败";
    }
  }

  refresh(preferred: OcrProvider): void {
    this.selected = preferred;
    this.render();
    void this.loadUsage();
  }

  private render(): void {
    const preferred = this.root.querySelector<HTMLSelectElement>("#preferredOcrProvider")!.value as OcrProvider;
    const blocked = this.usage?.blocked;
    const isBlocked = (provider: OcrProvider) => provider !== "windows" && !!blocked?.[provider];
    const other = preferred === "tencent" ? "baidu" : "tencent";
    const active = this.usage?.activeProvider ?? (!isBlocked(preferred) ? preferred : !isBlocked(other) ? other : "windows");

    this.root.querySelectorAll<HTMLElement>("[data-ocr-row]").forEach((row) => {
      row.classList.toggle("selected", row.dataset.ocrRow === this.selected);
    });
    this.root.querySelectorAll<HTMLButtonElement>("[data-ocr-select]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.ocrSelect === this.selected));
    });
    this.root.querySelectorAll<HTMLElement>("[data-ocr-editor]").forEach((editor) => {
      editor.hidden = editor.dataset.ocrEditor !== this.selected;
    });

    const meta = OCR_PROVIDER_META[this.selected];
    const badgeEl = this.root.querySelector<HTMLElement>("#ocrSelectedBadge")!;
    badgeEl.textContent = meta.badge;
    badgeEl.dataset.tone = meta.tone;
    this.root.querySelector("#ocrSelectedTitle")!.textContent = meta.name;

    const priorityButton = this.root.querySelector<HTMLButtonElement>("#ocr-set-preferred")!;
    priorityButton.disabled = preferred === this.selected || isBlocked(this.selected);
    priorityButton.textContent = isBlocked(this.selected) ? "已达上限" : preferred === this.selected ? "当前优先" : "设为优先";

    const label = (provider: OcrProvider) => OCR_PROVIDER_META[provider].name;
    const shortLabel = (provider: "tencent" | "baidu") => (provider === "tencent" ? "腾讯云" : "百度云");

    const winBadge = this.root.querySelector<HTMLElement>("#windowsPriorityBadge")!;
    winBadge.textContent = active === "windows" ? "优先" : "本地";
    winBadge.className = `ui-pill ${active === "windows" ? "ui-pill--accent" : "ui-pill--muted"}`;

    for (const provider of ["tencent", "baidu"] as const) {
      const badge = this.root.querySelector<HTMLElement>(provider === "tencent" ? "#tencentPriorityBadge" : "#baiduPriorityBadge")!;
      const isProviderBlocked = !!blocked?.[provider];
      const isActive = active === provider;
      badge.textContent = isProviderBlocked ? "已停用" : isActive ? "优先" : "兜底";
      badge.className = `ui-pill ${isProviderBlocked ? "ui-pill--danger" : isActive ? "ui-pill--accent" : "ui-pill--muted"}`;

      this.root.querySelector<HTMLElement>(`[data-ocr-count="${provider}"]`)!.textContent = this.usage
        ? `${this.usage.counts[provider]} / ${this.usage.limit}`
        : "0 / 1000";

      const test = this.root.querySelector<HTMLButtonElement>(provider === "tencent" ? "#test-tencent-ocr" : "#test-baidu-ocr")!;
      if (!test.classList.contains("is-loading")) test.disabled = isProviderBlocked;
    }

    if (!this.usage) {
      this.root.querySelector("#ocrUsageMeters")!.innerHTML = (["tencent", "baidu"] as const)
        .map(
          (provider) =>
            `<div class="ocr-usage-meter"><div class="ocr-usage-meter-head"><span>${shortLabel(provider)}</span><strong>0 / 1000</strong></div><progress max="1000" value="0" aria-label="${label(provider)} 本月调用次数"></progress></div>`,
        )
        .join("");
      return;
    }

    const usage = this.usage;
    this.root.querySelector("#ocrUsageTitle")!.textContent = `${usage.month} 额度`;
    this.root.querySelector("#ocrUsageMeters")!.innerHTML = (["tencent", "baidu"] as const)
      .map((provider) => {
        const count = usage.counts[provider];
        const ratio = usage.limit > 0 ? count / usage.limit : 0;
        const level = count >= usage.limit ? "full" : ratio >= 0.8 ? "warn" : "normal";
        return `<div class="ocr-usage-meter" data-level="${level}"><div class="ocr-usage-meter-head"><span>${shortLabel(provider)}</span><strong>${count} / ${usage.limit}</strong></div><progress max="${usage.limit}" value="${Math.min(usage.limit, count)}" aria-label="${label(provider)} 本月调用次数"></progress></div>`;
      })
      .join("");

    const usageStatus = this.root.querySelector("#ocrUsageStatus")!;
    usageStatus.textContent = usage.error ?? (isBlocked(preferred) ? `当前优先已达上限，自动使用 ${label(active)}` : "");

    const months = Object.keys(usage.history)
      .filter((month) => month !== usage.month)
      .sort()
      .reverse();
    this.root.querySelector("#ocrUsageHistory")!.innerHTML = months.length
      ? `<table><thead><tr><th>月份</th><th>腾讯云</th><th>百度云</th></tr></thead><tbody>${months
          .map((month) => `<tr><td>${month}</td><td>${usage.history[month].tencent}</td><td>${usage.history[month].baidu}</td></tr>`)
          .join("")}</tbody></table>`
      : "<p>暂无记录</p>";
  }
}
