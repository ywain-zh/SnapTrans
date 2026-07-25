import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { AppConfig } from "../../shared/types";
import { DEFAULT_CONFIG } from "../../shared/types";

export class ConfigStore {
  constructor(private readonly path: string) {}

  getPath(): string {
    return this.path;
  }

  read(): AppConfig {
    if (!existsSync(this.path)) return structuredClone(DEFAULT_CONFIG);

    try {
      const saved = JSON.parse(readFileSync(this.path, "utf-8")) as Partial<AppConfig>;
      return mergeConfig(saved);
    } catch {
      return structuredClone(DEFAULT_CONFIG);
    }
  }

  write(config: AppConfig): void {
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, JSON.stringify(config, null, 2));
  }
}

function mergeConfig(saved: Partial<AppConfig>): AppConfig {
  return {
    ...DEFAULT_CONFIG,
    ...saved,
    baiduOcr: { ...DEFAULT_CONFIG.baiduOcr, ...saved.baiduOcr },
    tencentOcr: { ...DEFAULT_CONFIG.tencentOcr, ...saved.tencentOcr },
    deeplx: { ...DEFAULT_CONFIG.deeplx, ...saved.deeplx },
    ai: { ...DEFAULT_CONFIG.ai, ...saved.ai },
    google: { ...DEFAULT_CONFIG.google, ...saved.google },
  };
}
