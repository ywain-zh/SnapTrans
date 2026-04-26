const { execFileSync } = require("node:child_process");
const { existsSync, readdirSync } = require("node:fs");
const { join, resolve } = require("node:path");

module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== "win32") return;

  const projectDir = context.packager.projectDir;
  const productFilename = context.packager.appInfo.productFilename;
  const exePath = join(context.appOutDir, `${productFilename}.exe`);
  const iconPath = resolve(projectDir, "build", "icon.ico");
  const rceditPath = findRcedit(projectDir);

  execFileSync(rceditPath, [exePath, "--set-icon", iconPath], { stdio: "inherit" });
};

function findRcedit(projectDir) {
  const candidates = [
    join(projectDir, "node_modules", "electron-winstaller", "vendor", "rcedit.exe"),
    join(projectDir, "node_modules", "rcedit", "bin", "rcedit-x64.exe"),
  ];

  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }

  const searchRoots = [
    join(projectDir, "node_modules", ".pnpm"),
    join(process.env.LOCALAPPDATA || "", "electron-builder", "Cache", "winCodeSign"),
  ];

  for (const root of searchRoots) {
    const found = findFile(root, new Set(["rcedit.exe", "rcedit-x64.exe"]), 9);
    if (found) return found;
  }

  throw new Error("Could not find rcedit.exe to apply the Windows app icon.");
}

function findFile(root, names, maxDepth) {
  if (!root || maxDepth < 0 || !existsSync(root)) return null;

  let entries;
  try {
    entries = readdirSync(root, { withFileTypes: true });
  } catch {
    return null;
  }

  for (const entry of entries) {
    const path = join(root, entry.name);
    if (entry.isFile() && names.has(entry.name)) return path;
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const found = findFile(join(root, entry.name), names, maxDepth - 1);
    if (found) return found;
  }

  return null;
}
