# SnapTrans 打包文档

以后打包统一按照本文档执行，产物固定放在 `release` 目录，不再换其他位置。

## 固定产物位置

- 主运行版本：`release\win-unpacked\SnapTrans.exe`

日常本机只使用 `release\win-unpacked\SnapTrans.exe`。打包后仍然在这个路径运行，右下角托盘菜单点击“更新”会重启当前 exe，从而使用刚打好的新版本。

## 标准打包步骤

在项目根目录执行：

```powershell
cd C:\Users\zhouyuan\Desktop\Project\Code\eSearch\SnapTrans
Stop-Process -Name SnapTrans -Force -ErrorAction SilentlyContinue
pnpm run dist
Start-Process .\release\win-unpacked\SnapTrans.exe
```

`pnpm run dist` 会自动先构建 Windows 原生截屏 helper，再执行类型检查、前端/主进程构建，并只重新生成 `release\win-unpacked` 目录包，同时清理外层残留的 portable exe。不要再保留或运行外层的 portable exe。

## Native Helper 依赖

当前 Windows 版本内置 `resources\bin\snaptrans-capture-helper.exe`，用于轻量预截图。打包机需要安装 Rust stable MSVC 工具链，并能在命令行执行：

```powershell
cargo --version
```

如果这条命令不可用，先安装 Rust stable MSVC 后再打包。项目的 `pnpm run build:native` 会生成：

```text
native\snaptrans-capture-helper\target\release\snaptrans-capture-helper.exe
```

## 更新菜单说明

右下角托盘菜单里的“更新”不会联网下载，它的作用是退出并重新启动当前正在运行的 `SnapTrans.exe`。

正确使用方式：

1. 按上面的固定流程重新打包。
2. 确认运行的是 `release\win-unpacked\SnapTrans.exe`。
3. 右键托盘图标，点击“更新”。

这样应用会在原有路径基础上重新启动，加载新打包出来的版本。

## 注意事项

- 打包前必须先关闭 SnapTrans，否则 Windows 可能锁住 exe 或 dll，导致产物没有真正覆盖。
- 不要从 `out` 目录运行应用，`out` 只是构建中间产物。
- 不要运行或保留外层 `SnapTrans-*-portable.exe`，统一使用 `release\win-unpacked\SnapTrans.exe`。
- 不要手动改 `release` 输出目录，固定使用 `package.json` 里的 `build.directories.output`。
- 图标资源固定在 `build` 目录，打包时会复制到 `release\win-unpacked\resources\build`。
- 原生截屏 helper 固定复制到 `release\win-unpacked\resources\bin\snaptrans-capture-helper.exe`。
