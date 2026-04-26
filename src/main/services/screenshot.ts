import { nativeImage, screen } from "electron";
import type { CaptureRect } from "../../shared/types";

type MonitorCapture = {
  bounds?: { x: number; y: number; width: number; height: number };
  captureImageSync: () => {
    toPngSync: (includeAlpha?: boolean) => Buffer;
  };
};

export async function captureSelection(rect: CaptureRect): Promise<string> {
  const screenshots = await import("node-screenshots");
  const monitors = (screenshots.default ?? screenshots) as unknown as {
    Monitor: { all: () => MonitorCapture[] };
  };
  const display = screen.getDisplayNearestPoint({
    x: Math.round(rect.x + rect.width / 2),
    y: Math.round(rect.y + rect.height / 2),
  });
  const monitor = monitors.Monitor.all().find((item) => {
    const bounds = item.bounds;
    return !bounds || (bounds.x === display.bounds.x && bounds.y === display.bounds.y);
  }) ?? monitors.Monitor.all()[0];

  if (!monitor) throw new Error("截图失败：未找到可用屏幕");

  const image = nativeImage.createFromBuffer(monitor.captureImageSync().toPngSync(true));
  const imageSize = image.getSize();
  const scaleFactor = display.scaleFactor || 1;
  const cropX = Math.max(0, Math.round((rect.x - display.bounds.x) * scaleFactor));
  const cropY = Math.max(0, Math.round((rect.y - display.bounds.y) * scaleFactor));
  const crop = {
    x: Math.min(cropX, Math.max(0, imageSize.width - 1)),
    y: Math.min(cropY, Math.max(0, imageSize.height - 1)),
    width: Math.max(1, Math.round(rect.width * scaleFactor)),
    height: Math.max(1, Math.round(rect.height * scaleFactor)),
  };
  const clampedCrop = {
    x: crop.x,
    y: crop.y,
    width: Math.min(crop.width, Math.max(1, imageSize.width - crop.x)),
    height: Math.min(crop.height, Math.max(1, imageSize.height - crop.y)),
  };
  const cropped = image.crop(clampedCrop);
  return cropped.toPNG().toString("base64");
}
