# SnapTrans 简易截屏翻译

SnapTrans 是一个轻量桌面截屏翻译工具：按快捷键选择屏幕区域，自动调用百度 OCR 识别文字，再使用 DeepLX、Google 翻译代理或 OpenAI 兼容接口翻译，并在选区附近显示悬浮结果窗口。

## 功能范围

MVP 已包含：

- 系统托盘常驻。
- 默认快捷键 `Alt+Q` 启动截屏翻译。
- 全屏半透明截屏遮罩、鼠标框选、尺寸显示。
- `Esc` 取消，`Enter` 确认选区。
- 百度 OCR 通用文字识别。
- DeepLX 翻译。
- Google 翻译自定义代理接口。
- OpenAI 兼容 AI 翻译智能体。
- 悬浮结果窗展示原文、译文、状态、复制、重新识别、重新翻译、切换引擎。
- 设置页保存 OCR、DeepLX、AI、快捷键、开机启动等配置。

不包含：录屏、贴图、滚动截屏、以图搜图、搜索、Anki、复杂图片编辑、插件市场、本地 OCR 模型、账号系统或服务端后台。

## 安装和启动

```bash
pnpm install
pnpm dev
```

如果 pnpm 提示忽略了 `electron` 或 `esbuild` 的构建脚本，需先批准这些依赖的构建脚本，否则 Electron 二进制不会下载，应用无法启动：

```bash
pnpm approve-builds
pnpm rebuild electron esbuild
```

## 打包

```bash
pnpm pack
pnpm dist
```

`pnpm pack` 生成可运行目录，`pnpm dist` 生成安装包。

## 百度 OCR 配置

1. 打开设置页的“百度 OCR”。
2. 填写百度智能云 OCR 的 `API Key` 和 `Secret Key`。
3. 点击“测试 OCR 配置”。

应用会自动获取并缓存百度 `access_token`，过期后刷新。密钥和 token 不会写入日志或错误提示。

## DeepLX 配置

1. 打开设置页的“DeepLX”。
2. 填写 DeepLX `Base URL`，例如 `http://127.0.0.1:1188/translate`。
3. 如服务需要鉴权，填写 API Key。
4. 点击“测试 DeepLX”。

## AI 翻译配置

1. 打开设置页的“AI 翻译”。
2. 填写 OpenAI 兼容接口的 `Base URL`，例如 `https://api.openai.com/v1`。
3. 填写 API Key，点击“获取模型”。
4. 在模型下拉框中选择当前 Key 可用的模型。
5. 可按需修改翻译提示词。
6. 点击“测试 AI 翻译”。

AI 翻译只输出译文，不输出解释或总结。

## Google 翻译代理配置

1. 打开设置页的“Google 翻译”。
2. 填写代理接口地址，例如 `https://translate.example.com/v1/translate`。
3. 填写用户名和密码；两者需要同时填写，密码只保存在本机配置中。
4. 设置超时时间并点击“测试 Google 翻译”。

应用会以等价于以下请求的方式调用代理，不会执行 shell `curl`：

```http
POST https://translate.example.com/v1/translate
Authorization: Basic base64(<username>:<password>)
Content-Type: application/json

{"be":"zh-CN","to":"en","message":"今天天气不错","type":1}
```

代理成功响应需要是 `{ "data": "译文" }` 格式。`be` 和 `to` 会根据当前源语言、目标语言自动转换为 Google 风格语言码。

## 快捷键

默认截屏翻译快捷键：`Alt+Q`。

设置页可修改为 Electron 支持的 accelerator 格式，例如：

- `Alt+Q`
- `CommandOrControl+Shift+S`
- `Ctrl+Alt+T`

## 配置文件位置

配置保存在 Electron 的 `userData` 目录下：

```text
<userData>/config.json
```

设置页“关于”面板会显示当前配置文件完整路径。

## 常见问题

### 快捷键不可用

可能被其他应用占用。请在设置页修改快捷键并保存。

### 截图失败

Windows 下会优先使用内置的 `snaptrans-capture-helper.exe` 做轻量截图；如果 helper 不可用，程序会自动回退 Electron 截图能力。打包前请确认 `cargo --version` 可用。

### OCR 提示未配置

请在设置页填写百度 OCR 的 API Key 和 Secret Key，并保存配置。

### DeepLX 或 AI 超时

请检查 Base URL、网络连通性、API Key、模型名和代理/中转服务状态。

## 后续 TODO

- 根据真实使用反馈继续优化多屏、高 DPI 和窗口遮挡场景。
- 优化 OCR 文本排序和段落合并。
- 增加更细致的错误状态和引擎切换提示。
- 补充端到端 UI 自动化验证。
