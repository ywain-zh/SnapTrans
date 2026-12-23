# SnapTrans

轻量、快速的 Windows 桌面截屏翻译与 OCR 工具，基于 Tauri v2 与 Rust 构建。

## 特性

- **轻量与低占用**：纯原生 Rust 后端与系统 WebView2 渲染，体积小巧、启动迅速，默认静默驻留系统托盘。
- **多引擎 OCR 识别**：支持 Windows 原生离线 OCR、腾讯云 OCR 与百度云 OCR，支持优先级切换与故障降级。
- **丰富的翻译服务**：内置谷歌、微软、豆包、哔哩翻译、DeepLX 及 OpenAI 兼容协议（Chat Completions / Responses），支持自定义多个 AI 模型与提示词。
- **框内直译与结果对照**：短文本可直接在截屏选区内呈现译文，长文本支持在独立结果窗口中对照、编辑与多引擎切换。
- **隐私本地化**：配置、API 密钥与会话均保存在本机，敏感凭据通过 Windows DPAPI 加密保护。
- **在线升级**：支持在应用内检测并安装 GitHub Releases 新版本。

## 下载与安装

前往 [GitHub Releases](https://github.com/ywain-zh/SnapTrans/releases/latest) 下载最新的 Windows 安装包（推荐使用 `x64-setup.exe`）。

### 系统要求

- Windows 10 / 11（x64）
- Microsoft Edge WebView2 Runtime（Windows 11 默认自带）

## License

MIT
