# SnapTrans 打包说明

当前项目仅使用 Tauri v2 + Rust，固定运行产物：release/win-unpacked/SnapTrans.exe。

## 标准流程

依次运行 pnpm install --frozen-lockfile、pnpm test、pnpm dist、pnpm start。

构建需要 Rust MSVC 与 Visual Studio C++ 工具链。运行需要系统 Evergreen WebView2。Windows OCR 使用系统语言组件。

pnpm dist 依次执行 TypeScript 检查、Vite 三页构建、Cargo release 构建和产物复制。前端、图标及后端嵌入 exe，第三方许可证随运行目录发布。

打包前退出发布版。脚本检测固定路径的运行进程，避免覆盖被锁定的 exe。无需 Electron、Chromium 运行包或截图 helper。

## 开发与验证

- pnpm dev：启动 Vite 和 Rust 桌面应用。
- pnpm build:web：只检查并构建前端。
- pnpm test：新版前端契约与 Rust workspace 测试。
- pnpm validate:tauri：独立数据目录的启动和窗口生命周期验证。
- pnpm generate:defaults：从前端契约生成 Rust 非秘密默认配置。

保留 dev:tauri、build:tauri、dist:tauri 作为新版命令别名。

托盘“更新”重启当前 exe，不进行在线下载。配置保存在 AppData；打包与代码清理不会修改用户密钥、额度或登录信息。

## 清理说明

旧 Electron 源码、构建脚本、helper、研究副本和历史产物已移出项目归档。当前仅保留 crates、src-tauri、web、测试、迁移文档和 Tauri 脚本。target、node_modules、out/web 是当前构建缓存。

详细记录见 [旧版清理](docs/migration/legacy-cleanup.md)。
