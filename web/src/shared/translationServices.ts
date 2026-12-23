import { DEFAULT_CONFIG, createDefaultTranslationServices, type AppConfig, type TranslationService, type TranslationServiceCatalog } from "./types";

const configurableEndpoints = new Set(["google", "deeplx", "ai", "openai-responses"]);

/** Migrate once; the service list wins over compatibility fields thereafter. */
export function normalizeTranslationServices(config: AppConfig, migrate = false): AppConfig {
  const defaults = createDefaultTranslationServices(config);
  const fixed = new Map(defaults.map((service) => [service.id, service]));
  const source = migrate ? defaults : config.translationServices;
  if (!Array.isArray(source)) throw new Error("翻译服务列表无效");
  const retiredWasEnabled = source.some((service) => service?.id === "gpt-chat" && service.enabled);
  const ids = new Set<string>();
  const services = source.filter((service) => service?.id !== "gpt-chat").map((service): TranslationService => {
    if (!service || typeof service.id !== "string" || !service.id || ids.has(service.id)) throw new Error("翻译服务 ID 无效或重复");
    ids.add(service.id);
    const preset = fixed.get(service.id);
    if (!preset && !["openai-chat-completions", "openai-responses"].includes(service.protocol)) throw new Error("自定义服务仅支持 Chat Completions 和 Responses");
    if (preset && service.protocol !== preset.protocol) throw new Error("内置服务协议不可修改");
    if (typeof service.name !== "string" || !service.name.trim()) throw new Error("请填写翻译服务名称");
    const values = { ...(preset?.config ?? { ...DEFAULT_CONFIG.ai, username: "", password: "" }), ...service.config };
    for (const key of ["baseUrl", "apiKey", "model", "prompt", "username", "password"] as const) {
      if (typeof values[key] !== "string") throw new Error("翻译服务配置无效");
    }
    const legacy = ["google", "deeplx", "ai"].includes(service.id);
    if (!Number.isFinite(values.timeoutMs) || values.timeoutMs <= 0 || !legacy && (values.timeoutMs < 1000 || values.timeoutMs > 600000)) throw new Error("新增服务超时时间应为 1000–600000 ms");
    if (!Number.isInteger(values.retries) || values.retries < 0 || !legacy && values.retries > 1) throw new Error("新增服务重试次数应为 0 或 1");
    // Preserve legacy retry settings; their adapters retain their original behavior.
    return { ...service, name: service.name.trim(), builtIn: !!preset, enabled: Boolean(service.enabled), config: { ...values, ...preset && !configurableEndpoints.has(service.id) ? { baseUrl: preset.config.baseUrl, apiKey: "", username: "", password: "" } : {} } };
  });
  for (const preset of defaults) if (!ids.has(preset.id)) services.push(preset);
  if (retiredWasEnabled && !services.some((service) => service.enabled)) {
    services.find((service) => service.id === "ai")!.enabled = true;
  }
  const enabled = services.filter((service) => service.enabled);
  if (!enabled.length) throw new Error("请至少启用一个翻译服务");
  const defaultEngine = enabled.some((service) => service.id === config.defaultEngine) ? config.defaultEngine
    : config.defaultEngine === "gpt-chat" && enabled.some((service) => service.id === "ai") ? "ai" : enabled[0].id;
  const byId = (id: string) => services.find((service) => service.id === id)!.config;
  const google = byId("google"), deeplx = byId("deeplx"), ai = byId("ai");
  const aiFields = ({ baseUrl, apiKey, model, prompt, timeoutMs, retries }: typeof ai) => ({ baseUrl, apiKey, model, prompt, timeoutMs, retries });
  return { ...config, translationServices: services, defaultEngine,
    google: { baseUrl: google.baseUrl, username: google.username, password: google.password, timeoutMs: google.timeoutMs },
    deeplx: { baseUrl: deeplx.baseUrl, apiKey: deeplx.apiKey, timeoutMs: deeplx.timeoutMs },
    ai: aiFields(ai),
  };
}

export function translationServiceCatalog(config: AppConfig): TranslationServiceCatalog {
  return { defaultEngine: config.defaultEngine, services: config.translationServices.map(({ id, name, protocol, enabled }) => ({ id, name, protocol, enabled })) };
}
