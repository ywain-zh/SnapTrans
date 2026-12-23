# 英文截图显示原文的问题修复

## 原因

英文 OCR 文本中出现了少量误识别的汉字。原语言判断只要看到一个汉字就判为 ZH，默认谷歌翻译因此收到 zh-CN → zh-CN 请求，原样返回英文。接口成功响应导致状态显示“翻译完成”。

同一段文本的公开谷歌接口对照请求已验证：sl=zh-CN 返回原文，sl=en 和 sl=auto 返回中文译文。此诊断没有读取或发送用户 API 密钥。

另一个相关问题是普通段落中的多个分号被当作代码，使英文检测返回 auto。

## 修改

- 至少 20 个拉丁字母且占全部字母 80% 以上时，优先用拉丁语种模型检测，避免少量 OCR 汉字噪声改成中文。
- 分号不再单独作为代码判断证据；保留代码运算符、括号和标识符规则。
- 不修改或删除 OCR 原文；短文本与中文、日文主体继续使用原脚本判断。

## 回归验证

新增 OCR 噪声、英文分号、短中文和日文的规则测试，以及截图工作流源语言传递测试。修复前两个规则测试失败（分别为 ZH 和 auto），修复后通过。

公开接口验证入口：cargo run -p snaptrans-desktop --example verify_ocr_translation。已通过真实接口验证：detectedSource=EN、target=ZH、unchanged=false，返回中文译文。

完整 Rust workspace 37 项测试通过，TypeScript / Vite 与 Release 构建通过。修复产物现统一部署至 release/win-unpacked/SnapTrans.exe；语言修复时的运行回归保存为 evidence/tauri-language-fix-smoke.json。

此修复只调整语言判断。OCR 本身识别错误的字词仍会影响译文准确性，不会凭空恢复遗漏的原文。
