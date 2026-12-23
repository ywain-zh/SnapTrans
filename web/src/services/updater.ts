import { getVersion } from "@tauri-apps/api/app";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type DownloadEvent, type Update } from "@tauri-apps/plugin-updater";

export type UpdateInfo = {
  available: boolean;
  currentVersion: string;
  version?: string;
  date?: string;
  body?: string;
};

export type UpdateProgress = {
  downloaded: number;
  contentLength?: number;
  percent?: number;
};

export type UpdateStage = "check" | "install";

export async function getCurrentVersion(): Promise<string> {
  try {
    return await getVersion();
  } catch {
    return "1.0.1";
  }
}

export async function checkForUpdate(): Promise<{ update: Update | null; info: UpdateInfo }> {
  const currentVersion = await getCurrentVersion();
  const update = await check({ timeout: 15000 });
  if (!update) {
    return { update: null, info: { available: false, currentVersion } };
  }
  return {
    update,
    info: {
      available: true,
      currentVersion: update.currentVersion,
      version: update.version,
      date: update.date,
      body: update.body,
    },
  };
}

export async function downloadAndInstallUpdate(
  update: Update,
  onProgress: (progress: UpdateProgress) => void,
): Promise<void> {
  let downloaded = 0;
  let contentLength: number | undefined;

  await update.downloadAndInstall((event: DownloadEvent) => {
    if (event.event === "Started") {
      downloaded = 0;
      contentLength = event.data.contentLength;
    } else if (event.event === "Progress") {
      downloaded += event.data.chunkLength;
    } else if (event.event === "Finished" && contentLength) {
      downloaded = contentLength;
    }

    onProgress({
      downloaded,
      contentLength,
      percent: contentLength ? Math.min(100, Math.round((downloaded / contentLength) * 100)) : undefined,
    });
  });

  await relaunch();
}

export function toUpdateErrorMessage(error: unknown, stage: UpdateStage): string {
  const lower = String(error).toLowerCase();
  if (lower.includes("signature")) return "更新包签名校验失败";
  if (
    lower.includes("network") ||
    lower.includes("fetch") ||
    lower.includes("dns") ||
    lower.includes("timed") ||
    lower.includes("connect") ||
    lower.includes("sending request") ||
    lower.includes("404")
  ) {
    return "无法连接更新服务器";
  }
  if (stage === "install") {
    if (lower.includes("download")) return "更新包下载失败";
    if (lower.includes("install")) return "更新安装失败，请稍后重试";
    return "更新失败，请稍后重试";
  }
  return "检查更新失败，请稍后重试";
}
