import { DEFAULT_CONFIG, DEFAULT_AI_PROMPT, INDEX_MODELS, type AppConfig, type TestResult, type TranslationProtocol, type TranslationService } from "../shared/types";
import "./translationServices.css";

export const PROTOCOL_LABELS: Record<TranslationProtocol, string> = {
  "google-free": "谷歌翻译",
  "google-browser": "谷歌翻译2",
  "microsoft-free": "微软翻译",
  "doubao-web": "豆包网页翻译",
  "index-translate": "哔哩翻译",
  "google-proxy": "Google 翻译代理",
  deeplx: "DeepLX",
  "openai-chat-completions": "OpenAI Chat Completions",
  "openai-responses": "OpenAI Responses",
};

const editableEndpoints = new Set<TranslationProtocol>(["google-proxy", "deeplx", "openai-chat-completions", "openai-responses"]);
const aiProtocols = new Set<TranslationProtocol>(["openai-chat-completions", "openai-responses", "index-translate"]);

const secretVisibilityIcons = {
  show: `<svg class="secret-toggle-icon secret-toggle-icon--show" viewBox="0 0 24 24" aria-hidden="true"><path d="M2.06 12.35a1 1 0 0 1 0-.7C3.8 7.8 7.2 5.5 12 5.5s8.2 2.3 9.94 6.15a1 1 0 0 1 0 .7C20.2 16.2 16.8 18.5 12 18.5S3.8 16.2 2.06 12.35Z"/><circle cx="12" cy="12" r="3"/></svg>`,
  hide: `<svg class="secret-toggle-icon secret-toggle-icon--hide" viewBox="0 0 24 24" aria-hidden="true"><path d="m3 3 18 18"/><path d="M10.6 5.6A10.7 10.7 0 0 1 12 5.5c4.8 0 8.2 2.3 9.94 6.15a1 1 0 0 1 0 .7 11 11 0 0 1-2.1 3.1M6.4 6.4a10.4 10.4 0 0 0-4.34 5.25 1 1 0 0 0 0 .7C3.8 16.2 7.2 18.5 12 18.5c1.6 0 3-.25 4.25-.72"/><path d="M9.9 9.9A3 3 0 0 0 14.1 14.1"/></svg>`,
};

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

export class TranslationServiceSettings {
  private selectedId = "builtin-google";
  private models = new Map<string, string[]>();
  private statuses = new Map<string, TestResult>();
  private busy = new Set<string>();
  private doubaoStatus: TestResult = { ok: false, message: "" };

  constructor(
    private root: HTMLElement,
    private getConfig: () => AppConfig,
    private readConfig: () => AppConfig,
    private notify: (result: TestResult) => void,
    private onDirty?: () => void,
  ) {
    window.snaptrans?.settings?.onDoubaoLoginChanged((result) => {
      this.doubaoStatus = result;
      const status = this.root.querySelector<HTMLElement>(".doubao-status");
      if (status) {
        status.textContent = result.message;
        status.dataset.ok = String(result.ok);
      }
    });
    root.addEventListener("click", (event) => {
      void this.onClick(event);
    });
    root.addEventListener("input", (event) => this.onInput(event));
    root.addEventListener("change", (event) => this.onChange(event));
    document.querySelector("#defaultEngine")?.addEventListener("change", (event) => {
      this.getConfig().defaultEngine = (event.target as HTMLSelectElement).value;
      this.renderList();
      this.renderEditor();
    });
  }

  refresh(): void {
    const config = this.getConfig();
    if (!config.translationServices.some((service) => service.id === this.selectedId)) {
      this.selectedId = config.translationServices[0].id;
    }
    this.root.innerHTML = `<div class="service-workspace">
        <aside class="service-list" aria-label="翻译服务"></aside>
        <div class="service-editor"></div>
      </div>
      <dialog class="service-dialog" aria-labelledby="new-service-title">
        <form id="new-service-form">
          <h2 id="new-service-title">添加自定义翻译服务</h2>
          <label class="field">服务名称<input name="name" class="form-input" required maxlength="100" placeholder="例如：我的 OpenAI 翻译" /></label>
          <label class="field">接口协议<select name="protocol" class="form-input"><option value="openai-chat-completions">OpenAI Chat Completions</option><option value="openai-responses">OpenAI Responses</option></select></label>
          <div class="service-dialog-actions">
            <button type="button" data-action="cancel-add" class="btn-base btn-default">取消</button>
            <button type="submit" class="btn-base btn-primary">添加服务</button>
          </div>
        </form>
      </dialog>`;
    this.root.querySelector("#new-service-form")!.addEventListener("submit", (event) => {
      event.preventDefault();
      this.addService(event.target as HTMLFormElement);
    });
    this.renderList();
    this.renderEditor();
    this.renderDefaultOptions();
  }

  private current(): TranslationService {
    return this.getConfig().translationServices.find((service) => service.id === this.selectedId)!;
  }

  isGoogleProxySelected(): boolean {
    return this.current().protocol === "google-proxy";
  }

  private badge(service: TranslationService, large = false): string {
    const tone =
      service.protocol.startsWith("google")
        ? "google"
        : service.protocol === "microsoft-free"
          ? "microsoft"
          : service.protocol === "doubao-web"
            ? "doubao"
            : service.protocol === "index-translate"
              ? "bilibili"
              : service.protocol === "deeplx"
                ? "deeplx"
                : "ai";
    const symbol =
      tone === "google"
        ? "G"
        : tone === "microsoft"
          ? "M"
          : tone === "doubao"
            ? "豆"
            : tone === "bilibili"
              ? "B"
              : tone === "deeplx"
                ? "D"
                : "AI";
    return `<span class="provider-badge${large ? " provider-badge--lg" : ""}" data-tone="${tone}" aria-hidden="true">${symbol}</span>`;
  }

  private renderList(): void {
    const config = this.getConfig();
    const groupsHtml = [true, false]
      .map((builtIn) => {
        const services = config.translationServices.filter((service) => service.builtIn === builtIn);
        return `<div class="service-list-group"><h2>${builtIn ? "内置" : "自定义"}</h2>${
          services.length
            ? services
                .map(
                  (service) => `
        <div class="service-row${service.id === this.selectedId ? " selected" : ""}${service.enabled ? "" : " disabled-service"}">
          <button type="button" class="service-select" data-select="${escapeHtml(service.id)}" aria-pressed="${service.id === this.selectedId}">
            ${this.badge(service)}
            <span class="service-name">
              <span class="service-name-text">${escapeHtml(service.name)}</span>
              ${service.id === config.defaultEngine ? '<span class="service-default-tag">默认</span>' : ""}
            </span>
          </button>
          <label class="ui-switch ui-switch--sm">
            <input type="checkbox" name="enable-${escapeHtml(service.id)}" data-enable="${escapeHtml(service.id)}" ${service.enabled ? "checked" : ""} aria-label="启用 ${escapeHtml(service.name)}" />
            <span class="ui-switch-track" aria-hidden="true"></span>
          </label>
        </div>`,
                )
                .join("")
            : '<p class="service-list-empty">暂无</p>'
        }</div>`;
      })
      .join("");

    this.root.querySelector(".service-list")!.innerHTML = `
      <div class="service-list-toolbar">
        <span>服务列表</span>
        <button type="button" id="add-service" class="btn-base btn-ghost btn-sm" data-action="open-add">+ 添加</button>
      </div>
      ${groupsHtml}
    `;
  }

  private field(
    label: string,
    key: string,
    val: string,
    options: { secret?: boolean; readonly?: boolean; mono?: boolean; type?: string; min?: number; max?: number; placeholder?: string } = {},
  ): string {
    const inputClasses = `form-input${options.mono ? " form-input--mono" : ""}`;
    const attrs = [
      `class="${inputClasses}"`,
      `name="${key}"`,
      `data-config="${key}"`,
      `value="${escapeHtml(val)}"`,
      `type="${options.secret ? "password" : (options.type ?? "text")}"`,
      options.readonly ? "readonly" : "",
      options.min !== undefined ? `min="${options.min}" max="${options.max}"` : "",
      options.placeholder ? `placeholder="${escapeHtml(options.placeholder)}"` : "",
      `autocomplete="off"`,
    ]
      .filter(Boolean)
      .join(" ");

    if (options.secret) {
      return `<div class="field"><span class="field-label">${label}</span><div class="secret-input-control"><input ${attrs} /><button type="button" class="secret-toggle" data-reveal="${key}" data-secret-label="${label}" aria-label="显示 ${label}" aria-pressed="false" title="显示 ${label}">${secretVisibilityIcons.show}${secretVisibilityIcons.hide}</button></div></div>`;
    }
    return `<label class="field">${label}<input ${attrs} /></label>`;
  }

  private renderEditor(): void {
    const service = this.current();
    const cfg = service.config;
    const isAi = aiProtocols.has(service.protocol);
    const isDoubao = service.protocol === "doubao-web";
    const canEditEndpoint = editableEndpoints.has(service.protocol);
    const isDefault = service.id === this.getConfig().defaultEngine;
    const status = this.statuses.get(service.id);
    const busy = this.busy.has(service.id);

    const modelOptions = (this.models.get(service.id) ?? (service.protocol === "index-translate" ? INDEX_MODELS : [cfg.model]))
      .map((model) => `<option value="${escapeHtml(model)}"></option>`)
      .join("");

    const identityFields = service.builtIn
      ? `<label class="field">服务名称<input class="form-input" name="serviceName" data-service-name value="${escapeHtml(service.name)}" maxlength="100" autocomplete="off" /></label>`
      : `<div class="form-grid-2">
          <label class="field">服务名称<input class="form-input" name="serviceName" data-service-name value="${escapeHtml(service.name)}" maxlength="100" autocomplete="off" /></label>
          <label class="field">接口协议<select class="form-input" name="serviceProtocol" data-service-protocol>${(["openai-chat-completions", "openai-responses"] as TranslationProtocol[])
            .map((protocol) => `<option value="${protocol}" ${protocol === service.protocol ? "selected" : ""}>${PROTOCOL_LABELS[protocol]}</option>`)
            .join("")}</select></label>
        </div>`;

    const endpointBlock = canEditEndpoint ? this.field("Base URL", "baseUrl", cfg.baseUrl, { mono: true }) : "";

    const aiBlock = isAi
      ? `<div class="field">
          <span class="field-label">模型</span>
          ${
            service.protocol !== "index-translate"
              ? `<div class="model-input-row">
                  <input class="form-input form-input--mono" name="model" data-config="model" value="${escapeHtml(cfg.model)}" list="service-models" placeholder="输入或选择模型" autocomplete="off" />
                  <button type="button" class="btn-base btn-default" data-action="models">获取模型</button>
                </div>`
              : `<input class="form-input form-input--mono" name="model" data-config="model" value="${escapeHtml(cfg.model)}" list="service-models" placeholder="输入或选择模型" autocomplete="off" />`
          }
          <datalist id="service-models">${modelOptions}</datalist>
          <span class="service-model-status inline-status" role="status" aria-live="polite"></span>
        </div>
        ${service.protocol === "index-translate" ? "" : this.field("API Key", "apiKey", cfg.apiKey, { secret: true })}`
      : "";

    const proxyBlock =
      service.protocol === "google-proxy"
        ? `<div class="form-grid-2">${this.field("用户名", "username", cfg.username)}${this.field("密码", "password", cfg.password, { secret: true })}</div>`
        : "";

    const deeplxBlock = service.protocol === "deeplx" ? this.field("API Key", "apiKey", cfg.apiKey, { secret: true }) : "";

    const doubaoBlock = isDoubao
      ? `<div class="doubao-login-box">
          <div class="service-login-actions">
            <button type="button" class="btn-base btn-default btn-sm" data-action="login">登录豆包</button>
            <button type="button" class="btn-base btn-default btn-sm" data-action="check-login">检查状态</button>
            <button type="button" class="btn-base btn-ghost btn-sm" data-action="logout">退出登录</button>
          </div>
          <p class="doubao-status inline-status" role="status" aria-live="polite">${escapeHtml(this.doubaoStatus.message)}</p>
        </div>`
      : "";

    this.root.querySelector(".service-editor")!.innerHTML = `
      <header class="service-editor-header">
        <div class="service-editor-title-wrap">
          ${this.badge(service, true)}
          <div class="service-editor-title-copy">
            <h2>${escapeHtml(service.name)}</h2>
          </div>
        </div>
        <div class="service-editor-header-actions">
          ${!service.builtIn ? '<button type="button" class="btn-base btn-danger-ghost btn-sm" data-action="delete">删除</button>' : ""}
          ${
            isDefault
              ? '<span class="ui-pill ui-pill--accent">默认</span>'
              : `<button type="button" class="btn-base btn-default btn-sm" data-action="set-default" ${!service.enabled ? "disabled" : ""}>设为默认</button>`
          }
        </div>
      </header>

      <div class="service-editor-body">
        ${
          !service.enabled
            ? `<div class="service-disabled-banner">
                <span>服务已停用</span>
                <button type="button" class="btn-base btn-default btn-sm" data-action="enable">启用</button>
              </div>`
            : ""
        }
        ${identityFields}
        ${endpointBlock}
        ${aiBlock}
        ${proxyBlock}
        ${deeplxBlock}
        ${doubaoBlock}
        <details class="service-advanced">
          <summary>
            <span class="service-advanced-title">高级配置</span>
          </summary>
          <div class="service-advanced-body">
            <div class="form-grid-2">
              ${this.field("超时 (ms)", "timeoutMs", String(cfg.timeoutMs), { type: "number", min: 1000, max: 600000, mono: true })}
              ${this.field("重试次数", "retries", String(cfg.retries), { type: "number", min: 0, max: service.id === "ai" ? 10 : 1, mono: true })}
            </div>
            ${isAi ? `<label class="field">提示词<textarea class="form-input" name="prompt" data-config="prompt" rows="4">${escapeHtml(cfg.prompt)}</textarea></label>` : ""}
          </div>
        </details>
      </div>

      <footer class="service-editor-footer">
        <span class="service-test-status inline-status" role="status" aria-live="polite" ${status ? `data-ok="${status.ok}"` : ""}>${busy ? "测试中…" : escapeHtml(status?.message ?? "")}</span>
        <button type="button" class="btn-base btn-accent-soft btn-sm ${busy ? "is-loading" : ""}" data-action="test" ${busy || !service.enabled ? "disabled" : ""}>${busy ? "测试中…" : "测试服务"}</button>
      </footer>`;
  }

  private renderDefaultOptions(): void {
    const select = document.querySelector<HTMLSelectElement>("#defaultEngine");
    if (!select) return;
    select.replaceChildren(
      ...this.getConfig().translationServices.filter((service) => service.enabled).map((service) => new Option(service.name, service.id)),
    );
    select.value = this.getConfig().defaultEngine;
  }

  private onInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    const service = this.current();
    if (input.hasAttribute("data-service-name")) service.name = input.value;
    const key = input.dataset.config as keyof typeof service.config | undefined;
    if (key) {
      if (key === "timeoutMs" || key === "retries") {
        service.config[key] = input.valueAsNumber;
        const summaryMeta = this.root.querySelector(".service-advanced-summary-meta");
        if (summaryMeta) {
          const timeoutDisplay = Number.isFinite(service.config.timeoutMs) ? service.config.timeoutMs : 0;
          const retriesDisplay = Number.isFinite(service.config.retries) ? service.config.retries : 0;
          summaryMeta.textContent = `超时 ${timeoutDisplay} ms · 重试 ${retriesDisplay} 次`;
        }
      } else {
        service.config[key] = input.value;
      }
      this.statuses.delete(service.id);
      if (key === "baseUrl" || key === "apiKey") {
        this.models.delete(service.id);
        this.setModelStatus("配置已变更，可重新获取模型");
      }
    }
  }

  private onChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const config = this.getConfig();
    if (input.dataset.enable) {
      const service = config.translationServices.find((item) => item.id === input.dataset.enable)!;
      if (!input.checked && config.translationServices.filter((item) => item.enabled).length === 1) {
        input.checked = true;
        this.notify({ ok: false, message: "请至少保留一个启用的翻译服务" });
        return;
      }
      service.enabled = input.checked;
      this.repairDefault();
      this.renderList();
      this.renderEditor();
      this.renderDefaultOptions();
      this.onDirty?.();
    } else if (input.hasAttribute("data-service-protocol") && !this.current().builtIn) {
      this.current().protocol = input.value as TranslationProtocol;
      this.renderEditor();
      this.renderList();
      this.onDirty?.();
    } else if (input.hasAttribute("data-service-name")) {
      this.renderList();
      this.renderDefaultOptions();
      const title = this.root.querySelector(".service-editor-title-copy h2");
      if (title) title.textContent = this.current().name;
    }
  }

  private repairDefault(): void {
    const config = this.getConfig();
    if (!config.translationServices.some((item) => item.id === config.defaultEngine && item.enabled)) {
      const next = config.translationServices.find((item) => item.enabled)!;
      config.defaultEngine = next.id;
      this.notify({ ok: true, message: `默认翻译服务已改为“${next.name}”，保存后生效` });
    }
  }

  openAddDialog(): void {
    (this.root.querySelector(".service-dialog") as HTMLDialogElement).showModal();
  }

  private addService(form: HTMLFormElement): void {
    const data = new FormData(form);
    const name = String(data.get("name") ?? "").trim();
    if (!name) return;
    const service: TranslationService = {
      id: `custom-${crypto.randomUUID()}`,
      name,
      protocol: data.get("protocol") as TranslationProtocol,
      enabled: true,
      builtIn: false,
      config: { ...DEFAULT_CONFIG.ai, prompt: DEFAULT_AI_PROMPT, username: "", password: "" },
    };
    this.getConfig().translationServices.push(service);
    this.selectedId = service.id;
    (this.root.querySelector(".service-dialog") as HTMLDialogElement).close();
    form.reset();
    this.renderList();
    this.renderEditor();
    this.renderDefaultOptions();
    this.onDirty?.();
  }

  private setModelStatus(message: string): void {
    const status = this.root.querySelector(".service-model-status");
    if (status) status.textContent = message;
  }

  private async onClick(event: Event): Promise<void> {
    const button = (event.target as Element).closest<HTMLButtonElement>("button");
    if (!button) return;

    if (button.dataset.select) {
      this.selectedId = button.dataset.select;
      this.renderList();
      this.renderEditor();
      return;
    }

    if (button.dataset.reveal) {
      const input = this.root.querySelector<HTMLInputElement>(`[data-config="${button.dataset.reveal}"]`)!;
      const shouldReveal = input.type === "password";
      input.type = shouldReveal ? "text" : "password";
      const label = button.dataset.secretLabel || "密钥";
      const verb = shouldReveal ? "隐藏" : "显示";
      button.setAttribute("aria-pressed", String(shouldReveal));
      button.setAttribute("aria-label", `${verb} ${label}`);
      button.title = `${verb} ${label}`;
      input.focus({ preventScroll: true });
      input.setSelectionRange(input.value.length, input.value.length);
      return;
    }

    const action = button.dataset.action;
    if (action === "open-add") {
      this.openAddDialog();
      return;
    }
    if (action === "cancel-add") {
      (this.root.querySelector(".service-dialog") as HTMLDialogElement).close();
      return;
    }

    const service = this.current();
    const id = service.id;

    if (action === "enable") {
      service.enabled = true;
      this.renderList();
      this.renderEditor();
      this.renderDefaultOptions();
      this.onDirty?.();
      return;
    }

    if (action === "set-default") {
      this.getConfig().defaultEngine = id;
      this.renderList();
      this.renderEditor();
      this.renderDefaultOptions();
      this.onDirty?.();
      return;
    }

    if (action === "delete") {
      if (service.builtIn) return;
      if (service.enabled && this.getConfig().translationServices.filter((item) => item.enabled).length === 1) {
        this.notify({ ok: false, message: "请先启用另一个翻译服务再删除" });
        return;
      }
      this.getConfig().translationServices = this.getConfig().translationServices.filter((item) => item.id !== id);
      this.statuses.delete(id);
      this.models.delete(id);
      this.repairDefault();
      this.selectedId = this.getConfig().translationServices[0].id;
      this.renderList();
      this.renderEditor();
      this.renderDefaultOptions();
      this.onDirty?.();
      return;
    }

    if (!action) return;
    button.disabled = true;
    try {
      const api = window.snaptrans.settings;
      if (action === "test") {
        const draft = this.readConfig();
        const snapshot = JSON.stringify(draft.translationServices.find((item) => item.id === id));
        this.busy.add(id);
        this.renderEditor();
        const result = await api.testService(draft, id);
        const current = this.getConfig().translationServices.find((item) => item.id === id);
        if (current) {
          this.statuses.set(id, JSON.stringify(current) === snapshot ? result : { ok: false, message: "配置已变更，请重新测试" });
        }
      } else if (action === "models") {
        const connection = { ...service.config };
        this.setModelStatus("正在获取模型…");
        const models = await api.getServiceModels(this.readConfig(), id);
        const latest = this.getConfig().translationServices.find((item) => item.id === id);
        if (!latest || latest.config.baseUrl !== connection.baseUrl || latest.config.apiKey !== connection.apiKey) return;
        this.models.set(
          id,
          models.map((model) => model.id),
        );
        if (this.selectedId === id) {
          this.root.querySelector("#service-models")?.replaceChildren(
            ...models.map((model) => {
              const option = document.createElement("option");
              option.value = model.id;
              return option;
            }),
          );
          this.setModelStatus(`已获取 ${models.length} 个模型，也可手动输入`);
        }
      } else if (["login", "check-login", "logout"].includes(action)) {
        this.doubaoStatus = await (action === "login"
          ? api.loginDoubao()
          : action === "check-login"
            ? api.checkDoubaoLogin()
            : api.logoutDoubao());
        const status = this.root.querySelector<HTMLElement>(".doubao-status");
        if (status) {
          status.textContent = this.doubaoStatus.message;
          status.dataset.ok = String(this.doubaoStatus.ok);
        }
      }
    } catch (error) {
      const result = { ok: false, message: error instanceof Error ? error.message : String(error) };
      if (action === "models" && this.selectedId === id) this.setModelStatus(`${result.message}；可手动输入模型名称`);
      else if (action === "test") this.statuses.set(id, result);
      else this.notify(result);
    } finally {
      this.busy.delete(id);
      button.disabled = false;
      if (action === "test" && this.selectedId === id && this.getConfig().translationServices.some((item) => item.id === id)) {
        this.renderEditor();
      }
    }
  }
}
