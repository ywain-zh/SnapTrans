import type { AppConfig } from "../../shared/types";

const secretKeys = ["apiKey", "secretKey", "secretId", "password", "access_token", "accessToken", "Authorization", "authorization"];

export function sanitizeSecret(input: unknown, config?: AppConfig): string {
  let text = typeof input === "string" ? input : JSON.stringify(input, null, 2);

  if (!text) return "";

  const googlePassword = config?.google?.password;
  if (googlePassword) text = text.split(googlePassword).join("***");

  for (const value of collectSecretValues(config)) {
    if (value) text = text.split(value).join(mask(value));
  }

  for (const key of secretKeys) {
    text = text.replace(new RegExp(`("?${key}"?\\s*[:=]\\s*")[^"]+(")`, "gi"), `$1***$2`);
    text = text.replace(new RegExp(`(${key}=)[^&\\s]+`, "gi"), "$1***");
  }

  text = text.replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, "Bearer ***");
  text = text.replace(/Basic\s+[A-Za-z0-9+/=]+/gi, "Basic ***");
  text = text.replace(/sk-[A-Za-z0-9._\-]+/g, "sk-***");
  return text;
}

function collectSecretValues(config?: AppConfig): string[] {
  if (!config) return [];
  return [
    config.baiduOcr.apiKey,
    config.baiduOcr.secretKey,
    config.tencentOcr.secretId,
    config.tencentOcr.secretKey,
    config.deeplx.apiKey,
    config.ai.apiKey,
  ].filter(Boolean);
}

function mask(value: string): string {
  if (value.length <= 6) return "***";
  return `${value.slice(0, 2)}***${value.slice(-2)}`;
}

export function errorMessage(error: unknown, config?: AppConfig): string {
  if (error instanceof Error) return sanitizeSecret(error.message, config);
  return sanitizeSecret(String(error), config);
}
