# SnapTrans 截屏翻译

基于 Tauri v2 + Rust 的 Windows 桌面截屏翻译工具。默认托盘启动，窗口按需创建，截图在同进程内完成。

## 使用

- Alt+Q：截屏翻译；Alt+S：只识别文字。
- 短文本在选区内显示，长文本或“主页”使用独立结果窗。
- 结果支持复制、原文对照、重新识别、切换服务与重新翻译。
- 设置支持快捷键、自启、窗口回收和翻译服务管理。
- 默认平衡回收；极致模式隐藏后尽快释放窗口。

## 开发与构建

需要 Rust stable MSVC、Visual Studio C++ 构建工具、Node.js、pnpm 和 Windows WebView2 Runtime。

依次运行 pnpm install、pnpm dev、pnpm test、pnpm dist。pnpm start 从发布目录启动。

pnpm dist 生成 release/win-unpacked/SnapTrans.exe。构建前退出正在运行的发布版，防止 exe 被锁定。前端单独构建使用 pnpm build:web。

## OCR

支持 Windows 原生 OCR、腾讯云和百度云。Windows 引擎自带，语言组件按需安装。英语文本推荐在 Windows 设置中安装英语（美国）的“光学字符识别”，然后在本地 OCR 设置中选择 en-US。

Windows OCR 离线、免额度。腾讯和百度需要配置密钥；每家按本机月份记录最多 1000 次，请求前预占，失败和识别重试也计数。账本损坏时阻止云端调用，本地 OCR 可继续使用。

## 翻译

支持谷歌、微软、Google 翻译代理、DeepLX、OpenAI Chat Completions / Responses、哔哩 Index 和豆包三个引擎。自定义 AI 服务可配置独立地址、密钥、模型、提示词、超时和重试。

豆包在独立登录窗口完成登录，关闭后向 Rust 交接会话，并通过 Windows DPAPI 保存。三个引擎共享登录；退出会清除会话。旧版升级后首次需要重新登录。

## 配置与文档

配置保存在 %APPDATA%/com.snaptrans.desktop，设置页显示实际路径。升级时兼容读取旧 %APPDATA%/snaptrans 配置；用户文件不会被清理。

- [打包说明](PACKAGING.md)
- [实施计划](docs/migration/migration_plan_tauri_rust.md)
- [代码架构图](docs/migration/architecture.md)
- [实施进度](docs/migration/migration-progress.md)
- [性能报告](docs/migration/performance-baseline.md)
- [旧版清理记录](docs/migration/legacy-cleanup.md)

运行验证使用 pnpm validate:tauri：独立数据目录、20 次启动和 50 次窗口循环，结果写入 docs/migration/evidence。带账号服务和多屏 DPI 的真实场景仍需实机验收。
