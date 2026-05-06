import { app, desktopCapturer, nativeImage, screen } from "electron";
import type { Display, NativeImage } from "electron";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import type { CaptureRect } from "../../shared/types";

const execFileAsync = promisify(execFile);
const helperName = "snaptrans-capture-helper.exe";
const captureTempDirName = "captures";
const staleCaptureMaxAgeMs = 24 * 60 * 60 * 1000;

type HelperResult = {
  ok: boolean;
  path?: string;
  width?: number;
  height?: number;
  durationMs?: number;
  error?: string;
};

export async function captureSelection(rect: CaptureRect): Promise<string> {
  const display = screen.getDisplayNearestPoint({
    x: Math.round(rect.x + rect.width / 2),
    y: Math.round(rect.y + rect.height / 2),
  });
  const snapshotPath = createSnapshotPath();
  try {
    return await captureNativeRect(rect, display, snapshotPath);
  } catch (error) {
    console.warn("[SnapTrans] native selection capture failed, falling back to desktopCapturer:", messageOf(error));
    safeUnlink(snapshotPath);
  }

  return captureWithDesktopCapturer(rect, display);
}

export function cleanupStaleCaptureFiles(maxAgeMs = staleCaptureMaxAgeMs): void {
  const dir = getCaptureTempDir();
  if (!existsSync(dir)) return;

  const now = Date.now();
  for (const name of readdirSync(dir)) {
    if (!name.startsWith("capture-") || !name.endsWith(".png")) continue;
    const path = join(dir, name);
    try {
      const stat = statSync(path);
      if (now - stat.mtimeMs > maxAgeMs) safeUnlink(path);
    } catch {
      safeUnlink(path);
    }
  }
}

async function captureNativeRect(rect: CaptureRect, display: Display, snapshotPath: string): Promise<string> {
  const parsed = await runNativeHelper(toPhysicalRect(rect, display), snapshotPath);
  if (!parsed.ok) throw new Error(parsed.error || "helper returned failure");

  const image = nativeImage.createFromPath(snapshotPath);
  if (image.isEmpty()) throw new Error("helper produced an empty image");
  try {
    return image.toPNG().toString("base64");
  } finally {
    safeUnlink(snapshotPath);
  }
}

async function runNativeHelper(physicalRect: CaptureRect, snapshotPath: string): Promise<HelperResult> {
  const helperPath = getHelperPath();
  if (!existsSync(helperPath)) throw new Error(`helper not found: ${helperPath}`);

  const args = [
    "--x",
    String(physicalRect.x),
    "--y",
    String(physicalRect.y),
    "--width",
    String(physicalRect.width),
    "--height",
    String(physicalRect.height),
    "--out",
    snapshotPath,
  ];
  const { stdout } = await execFileAsync(helperPath, args, {
    windowsHide: true,
    timeout: 5000,
    maxBuffer: 1024 * 1024,
  });
  return parseHelperOutput(stdout);
}

function toPhysicalRect(rect: CaptureRect, display: Display): CaptureRect {
  const scaleFactor = display.scaleFactor || 1;
  return {
    x: Math.round(rect.x * scaleFactor),
    y: Math.round(rect.y * scaleFactor),
    width: Math.max(1, Math.round(rect.width * scaleFactor)),
    height: Math.max(1, Math.round(rect.height * scaleFactor)),
  };
}

async function captureWithDesktopCapturer(rect: CaptureRect, display: Display): Promise<string> {
  const scaleFactor = display.scaleFactor || 1;
  const thumbnailSize = {
    width: Math.max(1, Math.round(display.bounds.width * scaleFactor)),
    height: Math.max(1, Math.round(display.bounds.height * scaleFactor)),
  };
  const sources = await desktopCapturer.getSources({
    types: ["screen"],
    thumbnailSize,
    fetchWindowIcons: false,
  });
  const source =
    sources.find((item) => item.display_id === String(display.id)) ??
    sources.find((item) => item.name.includes(String(display.id))) ??
    sources[0];
  if (!source) throw new Error("截图失败：未找到可用屏幕");

  const image = source.thumbnail;
  if (image.isEmpty()) throw new Error("截图失败：desktopCapturer 返回空图片");
  const cropped = image.crop(getDesktopCapturerCrop(display, image, rect));
  if (cropped.isEmpty()) throw new Error("截图失败：裁剪结果为空");
  return cropped.toPNG().toString("base64");
}

function getDesktopCapturerCrop(display: Display, image: NativeImage, rect: CaptureRect): Electron.Rectangle {
  const imageSize = image.getSize();
  const scaleX = imageSize.width / Math.max(1, display.bounds.width);
  const scaleY = imageSize.height / Math.max(1, display.bounds.height);
  const localX = rect.x - display.bounds.x;
  const localY = rect.y - display.bounds.y;
  const x = clamp(Math.round(localX * scaleX), 0, Math.max(0, imageSize.width - 1));
  const y = clamp(Math.round(localY * scaleY), 0, Math.max(0, imageSize.height - 1));
  const width = clamp(Math.round(rect.width * scaleX), 1, Math.max(1, imageSize.width - x));
  const height = clamp(Math.round(rect.height * scaleY), 1, Math.max(1, imageSize.height - y));
  return { x, y, width, height };
}

function createSnapshotPath(): string {
  const dir = getCaptureTempDir();
  mkdirSync(dir, { recursive: true });
  const name = `capture-${Date.now()}-${Math.random().toString(16).slice(2)}.png`;
  return join(dir, name);
}

function getCaptureTempDir(): string {
  return join(app.getPath("temp"), "SnapTrans", captureTempDirName);
}

function getHelperPath(): string {
  if (app.isPackaged) return join(process.resourcesPath, "bin", helperName);
  return join(app.getAppPath(), "native", "snaptrans-capture-helper", "target", "release", helperName);
}

function parseHelperOutput(stdout: string): HelperResult {
  const line = stdout
    .trim()
    .split(/\r?\n/)
    .reverse()
    .find(Boolean);
  if (!line) throw new Error("helper returned empty output");
  return JSON.parse(line) as HelperResult;
}

function safeUnlink(path: string): void {
  try {
    unlinkSync(path);
  } catch {
    // Temp cleanup is best-effort.
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
