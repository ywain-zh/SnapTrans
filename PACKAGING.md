# SnapTrans 标准打包与 GitHub Release 发布流程

当前项目基于 Tauri v2 + Rust，同时支持绿色单文件目录运行（`release/win-unpacked/SnapTrans.exe`）与正式安装版在线升级发布（NSIS + MSI + Tauri Updater）。

## 1. 项目固定信息

- GitHub 仓库：`https://github.com/ywain-zh/SnapTrans`
- 默认发布分支：`main`
- Windows updater endpoint：`https://github.com/ywain-zh/SnapTrans/releases/latest/download/latest.json`
- updater 平台键：`windows-x86_64`
- updater 使用的安装包：NSIS `SnapTrans_<version>_x64-setup.exe`
- 版本号同步文件：
  1. `package.json`
  2. `Cargo.toml`（`[workspace.package]`）
  3. `src-tauri/tauri.conf.json`
  4. `Cargo.lock`（通过 `cargo check --workspace` 自动同步）
- updater 清单生成脚本：`scripts/generate-latest-json.ps1`
- 独立私钥环境变量（User scope）：`SNAPTRANS_TAURI_SIGNING_PRIVATE_KEY`（与 Vaultick 的 `TAURI_SIGNING_PRIVATE_KEY` 隔离）
- GitHub 推送 / Release Token：`GITHUB_TOKEN`（归属 `ywain-zh`）

## 2. 本地绿色包与日常验证

- `pnpm dev`：启动 Vite 和 Rust 桌面应用。
- `pnpm build:web`：TypeScript 类型检查与 Vite 三页构建。
- `pnpm test`：前端契约测试 + Rust workspace 测试。
- `pnpm dist`：构建并复制单文件发布版至 `release/win-unpacked/SnapTrans.exe`。
- `pnpm validate:tauri`：在独立临时数据目录运行启动与窗口生命周期烟雾验证。

## 3. 正式安装包与 GitHub Release 发布

### 3.1 核对版本号一致性与测试

```powershell
$Version = '1.0.0'
$Tag = "v$Version"
$RepoSlug = 'ywain-zh/SnapTrans'

pnpm run build:web
pnpm run test
```

### 3.2 加载 SnapTrans 签名私钥并构建 NSIS / MSI

切勿打印、记录或提交私钥；构建时仅加载到当前进程的 `TAURI_SIGNING_PRIVATE_KEY`：

```powershell
$env:TAURI_SIGNING_PRIVATE_KEY = [Environment]::GetEnvironmentVariable('SNAPTRANS_TAURI_SIGNING_PRIVATE_KEY', 'User')
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = ''
if ([string]::IsNullOrWhiteSpace($env:TAURI_SIGNING_PRIVATE_KEY)) {
  throw 'Missing user environment variable SNAPTRANS_TAURI_SIGNING_PRIVATE_KEY'
}

try {
  & .\node_modules\.bin\tauri.cmd build --bundles nsis,msi --config .\src-tauri\tauri.conf.json --ci
  if ($LASTEXITCODE -ne 0) { throw 'Tauri release build failed' }
} finally {
  Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY, Env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD -ErrorAction SilentlyContinue
}
```

### 3.3 生成 `latest.json`

产物位于 `target\release\bundle\`：

```powershell
$BundleDir = '.\target\release\bundle'
$Nsis = Join-Path $BundleDir "nsis\SnapTrans_${Version}_x64-setup.exe"
$NsisSig = "$Nsis.sig"
$Msi = Join-Path $BundleDir "msi\SnapTrans_${Version}_x64_en-US.msi"
$MsiSig = "$Msi.sig"
$LatestJson = Join-Path $BundleDir 'latest.json'
$InstallerUrl = "https://github.com/$RepoSlug/releases/download/$Tag/$(Split-Path -Leaf $Nsis)"

& .\scripts\generate-latest-json.ps1 `
  -Version $Version `
  -InstallerUrl $InstallerUrl `
  -SignaturePath $NsisSig `
  -OutputPath $LatestJson `
  -Notes '填写本版本更新说明'
```

### 3.4 推送代码/Tag 与发布 GitHub Release

按认证规范，使用 `GITHUB_TOKEN` 通过 `http.https://github.com/.extraheader` 推送 `main` 与 `$Tag`，再通过 `gh release create` 上传全部 5 个资产（NSIS + `.sig`、MSI + `.sig`、`latest.json`），发布后验证 `https://github.com/ywain-zh/SnapTrans/releases/latest/download/latest.json` 版本号、下载链接与签名一致。

## 4. 在线升级机制

- 用户在设置页「关于」点击「检查更新」或右键系统托盘选择「检查更新」，客户端会请求 GitHub 最新正式 Release 的 `latest.json`。
- 下载完成后自动校验 Minisign `.sig` 签名，使用 NSIS `passive` 模式安静安装并自动重启应用。
- 用户配置、密钥、月度 OCR 额度与豆包会话保存在 `%APPDATA%\com.snaptrans.desktop`，升级过程不会丢失数据。
