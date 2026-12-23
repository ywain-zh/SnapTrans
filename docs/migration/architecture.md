# SnapTrans 代码架构

## Cargo 依赖方向

~~~mermaid
flowchart TD
  Desktop["src-tauri：桌面壳、窗口、命令、会话交接"] --> App["snaptrans-app：任务编排与状态"]
  Desktop --> Win["snaptrans-win：GDI / WinRT / DPI / DPAPI / 代理"]
  Desktop --> Storage["snaptrans-storage：配置 / 账本 / 会话"]
  Desktop --> Providers["snaptrans-providers：HTTP / OCR / 翻译"]
  App --> Core["snaptrans-core：模型 / 接口 / 纯规则"]
  Win --> Core
  Storage --> Core
  Providers --> Core
~~~

核心层不引用 Tauri、Windows 或 Tokio。应用层依赖抽象端口。平台适配与业务编排在桌面壳的 Composition Root 中装配。

## 运行时交互

~~~mermaid
flowchart TB
  subgraph UI["web：共享前端"]
    Capture["capture：框选与框内结果"] --> Bridge["DesktopBridge：握手、快照、事件"]
    Result["result：译文、重译、复制"] --> Bridge
    Settings["settings：服务与 OCR 设置"] --> Bridge
  end
  Bridge --> Commands["Tauri Commands：权限校验与薄路由"]
  Commands --> Workflow["CaptureWorkflow：任务 ID、取消、结果提交"]
  Commands --> Config["配置与服务用例"]
  Workflow --> OCR["OCR 调度：按首选服务回退"]
  Workflow --> Translator["翻译协议分发"]
  OCR --> GDI["GDI：同进程 BGRA 截图"]
  OCR --> MTA["专用 MTA 线程：WinRT 引擎"]
  OCR --> Cloud["腾讯 / 百度 OCR"]
  Cloud --> Ledger["请求前原子预占额度"]
  Translator --> HTTP["懒加载 HTTP / 系统代理 / SSE"]
  Config --> Repository["配置迁移与原子保存"]
  Workflow --> State["AppState：文本、选区、递增版本"]
  State --> Host["TauriHost：窗口行为与事件"]
  Host --> Bridge
~~~

## 本地 OCR 链路

~~~mermaid
sequenceDiagram
  participant UI as Capture UI
  participant App as CaptureWorkflow
  participant Win as GDI Capturer
  participant OCR as MTA OCR Worker
  UI->>App: 局部选区、视口、显示器与会话标识
  App->>Win: 物理像素选区
  Win-->>App: RawImage BGRA
  App->>OCR: 图片与 OCR 配置
  OCR->>OCR: 小图放大、白边、尺寸限制
  OCR->>OCR: SoftwareBitmap + RecognizeAsync
  OCR-->>App: 文本与实际提供方
  App->>App: CJK 清理、取消校验、释放图片
  App-->>UI: 带任务 ID 和版本的状态
~~~

## 关键文件

| 子系统 | 入口 | 职责 |
|---|---|---|
| 核心 | crates/snaptrans-core/src/model | 配置、状态与图片模型 |
| 规则 | crates/snaptrans-core/src/domain | 迁移、语言判断、文本完整性、脱敏 |
| 编排 | crates/snaptrans-app/src/capture_workflow.rs | 截图、回退、翻译与取消 |
| 原生 | crates/snaptrans-win/src/ocr.rs | 专用工作线程与引擎释放 |
| 存储 | crates/snaptrans-storage/src | 配置、额度和加密会话 |
| 服务 | crates/snaptrans-providers/src | HTTP、签名、全部翻译协议 |
| 装配 | src-tauri/src/lib.rs | 依赖装配和插件注册 |
| 窗口 | src-tauri/src/windows.rs | 按需创建、握手、定位和回收 |
| 登录 | src-tauri/src/session.rs | WebView2 Cookie 与 Rust 会话交接 |
| 桥接 | web/src/bridge | Tauri 命令、事件与页面初始化契约 |

前端与共享模型统一位于 web；旧 src、native 和 Electron 兼容入口已移出项目。默认开发、构建和打包只使用 Tauri。

## 生命周期与兼容保护

- ProtectedCapturer 在 GDI 采样期间隐藏本应用窗口，结束后按任务版本、窗口实例和代次恢复。即使系统排除捕获能力不可用，也避免识别自己的遮罩或结果。
- 窗口使用目标显示器的 DPI 计算尺寸，计入边框和标题栏，并在移动后设置尺寸，避免跨屏 DPI 自动缩放改变最终大小。
- 豆包登录交接和退出使用异步互斥；SessionStore 在退出和替换登录时改变代次，旧 Set-Cookie 响应不能恢复旧登录。
- 会话代次只存在内存中，不改变持久化文件兼容性；加密会话仍由 DPAPI 保护。
