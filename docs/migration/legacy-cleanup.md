# 旧版目录清理记录

项目只保留 Tauri + Rust 架构。旧内容曾移出项目，随后按用户要求永久删除。已复查原归档目录和两份备份 ZIP 均不存在。

## 移出的内容

- Electron 后端、preload、renderer 兼容入口和 shared 转发：src。
- 旧截图 helper 与原构建缓存：native。
- 参考仓库和历史 OCR 研究源码：_tmp_glance_review、docs/research。
- Electron 构建配置、after-pack、native-helper 构建和一次性迁移脚本。
- Electron 专用测试、旧 Node 业务实现测试；Rust 回归和新版共享前端契约测试保留。
- out/main、out/preload、out/renderer。
- 旧 release/win-unpacked、translation-fix、translation-backup、validation，以及根目录的旧打包验证目录。
- 原始计划备份和临时排错日志。

旧版归档和备份已由用户执行 PowerShell 命令删除，不再保留或新增归档。

## 当前结构与入口

- crates：Rust 核心、编排、平台、存储和服务。
- src-tauri：桌面壳与系统集成。
- web：TypeScript 前端。
- tests：新版前端契约测试；Rust 测试在对应 crate 内。
- docs/migration：计划、架构与验证证据。
- scripts：Tauri 开发、构建、打包、验证和配置生成。
- release/win-unpacked/SnapTrans.exe：唯一发布运行路径。
- target、node_modules、out/web：当前构建缓存，可按需重建。

默认 pnpm dev / build / dist / test 已切到新版。Electron、electron-builder、electron-vite、languagedetect 依赖已移除；Rust 使用已保留的语言模型数据和许可证。

用户 AppData 配置和登录数据未清理。旧配置路径兼容读取继续保留，以支持已有用户升级。

## 最终复查

- 旧目录、历史 release 副本和原始计划备份均已移除。
- node_modules 已 prune，未发现 Electron 或 languagedetect 的旧包目录。
- 默认开发、测试和打包均指向 Tauri；发布目录只保留 SnapTrans.exe 与第三方许可证。
- 曾经运行的 tauri-staging 路径已停止，固定路径重新打包后使用 win-unpacked。
- 打包检测覆盖本项目 release 下的运行程序，兼容 Windows 仍报告重命名前路径的情况。
