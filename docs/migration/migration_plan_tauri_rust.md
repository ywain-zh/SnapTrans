# SnapTrans 改造方案：Tauri v2 + Rust 分层架构与 Windows 原生 OCR

本计划接续 Gemini 创建的 feat/tauri-rust-v2 分支。实施以当前工作区为基线，保留已有翻译协议、服务管理、额度账本、豆包登录及设置页改动。

完整架构图见 [architecture.md](architecture.md)，实际完成状态见 [migration-progress.md](migration-progress.md)。本文件描述目标与验收，不代替运行证据。

## 1. 目标与默认决策

- 首版完整迁移当前 Electron 的功能，不增加云端中转服务。
- 面向 Windows 10/11 x64，使用系统 Evergreen WebView2。
- 保留短文本框内结果，超过 500 个 UTF-16 字符时打开独立结果窗。
- 默认平衡模式，所有 WebView 按需创建。
- 最终前端使用 web 目录，旧 Electron 代码已清理，统一使用 Tauri。
- 固定产物使用 release/win-unpacked，旧运行目录和归档已永久删除。

| 指标 | 优化目标 | 测量口径 |
|---|---|---|
| 运行目录 | 8–15 MiB | 完整目录；系统 WebView2 单列依赖 |
| 后台就绪 | 150 ms | 进程启动到托盘与快捷键注册完成 |
| 空闲内存 | 20 MiB | 所有应用进程的 Working Set / Private Bytes |
| 本地截图与 OCR | 标准样本 60 ms | 首次与热识别分别记录 |
| 生命周期 | 回收后稳定 | 至少 50 次创建、使用与销毁 |

这些为优化目标。原 PowerShell OCR 实验只能证明独立 API 能力；完整应用必须重新测量，未达目标时记录差距。

## 2. 分层架构

~~~mermaid
flowchart TD
  Web["web / TypeScript + CSS"] --> Bridge["DesktopBridge"]
  Bridge --> Shell["src-tauri / Commands + WindowManager"]
  Shell --> App["snaptrans-app / Workflow + State"]
  App --> Core["snaptrans-core / Models + Ports + Rules"]
  Shell --> Win["snaptrans-win / Windows 原生适配"]
  Shell --> Storage["snaptrans-storage / 持久化"]
  Shell --> Providers["snaptrans-providers / 外部服务"]
  Win --> Core
  Storage --> Core
  Providers --> Core
~~~

核心层不引入框架、OS 或运行时。应用层通过端口操作平台与服务。项目自身的 unsafe 集中在 Windows 适配；其他 crate 禁止 unsafe。壳层只负责权限校验、装配、窗口和系统集成。

核心端口包括 ScreenCapturer、LocalOcr、CloudOcr、Translator、ConfigRepository、OcrUsageLedger、AtomicFileWriter、SessionStore、SecretProtector 和 ProxyResolver。异步接口使用 boxed Future，不将 Tokio 引入核心层。

## 3. 生命周期与截图模型

启动顺序：单实例 → 配置与迁移 → 托盘 → 快捷键 → 后台就绪。初始窗口列表为空，不初始化 OCR 模型、HTTP 客户端或登录窗口。

| 窗口 | 创建 | 隐藏后回收 |
|---|---|---|
| capture | 首次截图 | 平衡模式 180 秒 |
| result | 长文本或主页 | 60 秒 |
| settings | 用户打开 | 关闭即销毁 |
| 豆包登录 | 用户点击登录 | Cookie 交接后销毁 |

极致省内存模式在隐藏后尽快销毁；可见窗口不会因空闲计时器被关闭。计时器绑定实例与代次，旧计时器不得销毁重建窗口。状态保存在 Rust，窗口重建从快照恢复。

~~~mermaid
stateDiagram-v2
  [*] --> TrayIdle
  TrayIdle --> Selecting: 截图快捷键
  Selecting --> Processing: 确认选区
  Selecting --> Hidden: Esc
  Processing --> InlineResult: 短文本
  Processing --> ResultVisible: 长文本
  InlineResult --> Hidden: 用户关闭
  ResultVisible --> Hidden: 用户关闭
  Hidden --> Selecting: 再次截图
  Hidden --> TrayIdle: 窗口回收
~~~

前端提交局部选区、视口尺寸、显示器和会话标识。后端依据显示器物理边界转换，不直接将全局坐标乘以单屏缩放。支持负坐标、不同 DPI、竖屏及布局变化检测。首版仍在光标所在屏幕框选。

GDI 作为库直接返回 BGRA 图片，RAII 释放原生资源。图片不通过 IPC，不保存临时文件。自身窗口使用排除捕获能力。重新识别仍重新截取最后选区。

实施中增加采样保护：短暂隐藏本应用窗口后采样，按任务版本与窗口实例恢复，兼容排除捕获不可用的系统。窗口布局计入边框和标题栏，移动后再设置目标 DPI 下的尺寸。

## 4. OCR、配置与任务

Windows OCR 使用专用 MTA 工作线程，线程内创建、调用、缓存与释放引擎。一次执行一个任务；空闲 180 秒释放缓存。执行前跳过失效任务，执行完成后丢弃过期结果。

小图高度小于 128 物理像素时最多放大 2 倍；补 16 像素白边，按系统 MaxImageDimension 等比例限制。输入为 BGRA → SoftwareBitmap，不做 PNG 编解码。此 API 存在内存复制。

后处理只执行 CJK 空格清理和换行规则，保留英文词间空格、数字与代码，不增加固定错字替换。语言设置支持 auto 和已安装语言包。

OCR 服务分为 windows、tencent、baidu；额度仅记录后两者。

- 新安装默认 Windows → 腾讯 → 百度。
- 迁移腾讯首选保留腾讯 → 百度 → Windows。
- 迁移百度首选保留百度 → 腾讯 → Windows。
- 跳过缺少配置或额度耗尽的云端服务；异常和空结果触发回退。
- 每次云端识别 API 请求前原子预占，失败与重试也计数，OAuth 不计数。
- 第 1000 次允许，第 1001 次阻止；账本损坏只阻止云端调用。

配置继续使用 camelCase，新增 windowsOcr 和 memoryProfile。旧目录复制迁移，不删除源文件；重复启动不覆盖新配置。服务列表优先于旧连接投影，自定义实例保持独立。配置损坏保留原文件；保存使用临时文件、同步写入和 Windows 原子覆盖。

任务增加 taskId、revision、captureSessionId。Esc 和新任务使旧任务失效；取消 HTTP 请求，检查每次回退与状态提交。只在当前任务期间持有图片。

## 5. 翻译、代理与登录

完整迁移 google-proxy、deeplx、openai-chat-completions、openai-responses、google-free、google-browser、microsoft-free、index-translate、doubao-web。

保持协议各自的请求格式、服务实例凭据、模型、提示词、超时和重试。保留长文本顺序、空白、UTF-16 字符边界、Google 原文回显完整性校验，以及 Responses / SSE 完成检查。HTTP 客户端按需初始化，响应上限 8 MiB，超时覆盖响应体读取。

系统代理解析通过 Windows 实现，支持静态代理、绕过规则和 PAC，并按目标 URL 处理。

豆包使用独立 WebView2 profile。关闭前异步读取 Cookie，交给 Rust HTTP，再通过 DPAPI 保存会话快照；后续请求不驻留登录窗口。三个引擎共享会话，Rust 接收的 Set-Cookie 更新存储。退出时清理快照与 profile。首次升级需重新登录，不复制 Electron Cookie 数据库。

登录交接和退出串行处理。会话使用内存代次校验，退出或更换登录后，旧请求的响应无法恢复之前的会话。

远程登录页面没有本地应用 IPC 权限；本地命令按窗口角色限制。

## 6. 前端桥接

保留 window.snaptrans 的 capture、result、settings 接口。先注册事件，再加载页面，读取初始快照，最后完成窗口就绪握手。过滤旧版本状态，销毁时解绑，重建时重新初始化。

新增 Windows OCR 卡片、语言选择、小图放大与本地测试，以及内存模式设置。现有页面和样式保持复用；src 的兼容入口转发到 web 单一源码。

## 7. 接续实施步骤

| 步骤 | 实施内容 | 验证 |
|---|---|---|
| 1 / Phase 0 | 保存工作区基线、功能矩阵和采样脚本 | 原 44 项测试、类型检查、基准来源 |
| 2 / Phase 0 | Workspace、Tauri 托盘、双构建入口 | workspace 检查、纯托盘启动 |
| 3 / Phase 1 | 配置、规则、存储、额度账本 | 迁移幂等、独立实例、额度与损坏文件 |
| 4 / Phase 2 | GDI、DPI、MTA、WinRT | 无临时图片、真实本地样本 |
| 5 / Phase 3 | 编排、取消、窗口、系统集成 | 本地 OCR 闭环与过期结果过滤 |
| 6 / Phase 3–4 | 共享前端、全部协议、代理、豆包会话 | 页面 IPC、协议回归、登录场景 |
| 7 / Phase 5 | Release、性能、打包与文档 | 20 次启动、50 次窗口循环、固定路径 |

每一步记录实际交付和验证。不能仅因文件存在标记完成；外部认证和手工 DPI 场景单独记录。

## 8. 测试与验收

- 配置：旧字段、服务列表优先、默认修复、自定义实例、迁移幂等、原子保存失败。
- 文本：超过 10000 字、CRLF、空行、emoji、混合脚本、缺失片段与部分回显。
- 额度：并发预占、1000/1001、跨月、写入失败、损坏账本、本地免额度。
- 任务：快速重复快捷键、Esc、旧 OCR 完成、新手动翻译和窗口关闭。
- 窗口：就绪握手、重建恢复、旧计时器、单实例、自启与快捷键回滚。
- OCR：语言包缺失、小字、中英混排、负坐标与多 DPI、自身窗口排除。
- 协议：不同请求格式、增量 UTF-8 / SSE、未完成响应、超时与重试。
- 登录：关闭前交接、重启恢复、三个引擎共享、退出和会话隔离。

实测报告记录启动 P50/P95、首次/热截图与识别、所有应用进程内存、窗口循环和运行目录体积。原始证据保存在 evidence。

## 9. 构建与交付

当前只保留 Tauri + Rust。pnpm dev、build、dist、test 均指向新版；dev:tauri、build:tauri、dist:tauri 作为别名。前端单独构建用 build:web，Rust 测试用 test:rust。

唯一运行目录为 release/win-unpacked，包含 SnapTrans.exe 与第三方许可证。旧 Electron 依赖、src、native、构建配置、测试与历史产物已移出项目，记录见 legacy-cleanup.md。

托盘“更新”重启当前程序，不增加在线更新系统。多 DPI、系统语言包和带账号服务的实机验收仍按测试清单进行。
