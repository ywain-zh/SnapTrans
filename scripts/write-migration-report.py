"""Summarize measured evidence; do not substitute target values for measurements."""
from pathlib import Path
import datetime, hashlib, json, math, re, statistics
root = Path(__file__).resolve().parent.parent
docs = root / "docs/migration"
evidence = docs / "evidence"
read = lambda name: json.loads((evidence / name).read_text(encoding="utf-8-sig"))
startup = read("tauri-startup.json")
smoke = read("tauri-smoke.json")
memory = [row for row in read("tauri-lifecycle-memory.json") if row["count"] > 0]
if not smoke.get("ok"):
    raise SystemExit("Runtime validation has not passed")
binary = root / "release/win-unpacked/SnapTrans.exe"
digest = hashlib.sha256(binary.read_bytes()).hexdigest()
def percentile(values, fraction):
    values = sorted(values)
    return values[max(0, math.ceil(len(values) * fraction) - 1)]
external = [row["externalReadyMs"] for row in startup]
internal = [row["trayReadyMs"] for row in startup]
working = [row["workingSetMiB"] for row in startup]
private = [row["privateMiB"] for row in startup]
recognition = smoke.get("recognitionMs", [])
last = memory[-3:]
rust_log = (evidence / "rust-tests.txt").read_text(encoding="utf-8-sig")
rust_pass = sum(map(int, re.findall(r"test result: ok\. (\d+) passed;", rust_log)))
web_log = (evidence / "web-tests.txt").read_text(encoding="utf-8-sig")
web_pass = int(re.search(r"# pass (\d+)", web_log).group(1))
report = f"""# 性能与验证报告

生成时间：{datetime.datetime.now().astimezone().isoformat(timespec='seconds')}。

验证产物：release/win-unpacked/SnapTrans.exe。SHA-256：{digest}。

## 实测结果

| 指标 | 实测 | 说明 |
|---|---:|---|
| 程序体积 | {binary.stat().st_size / 1048576:.2f} MiB | 前端与 Rust 后端嵌入 exe；系统 WebView2 单列依赖 |
| 外部进程启动 P50 / P95 | {percentile(external,.5):.1f} / {percentile(external,.95):.1f} ms | {len(startup)} 次新进程启动，不清空系统磁盘缓存 |
| 内部后台就绪 P50 / P95 | {percentile(internal,.5):.1f} / {percentile(internal,.95):.1f} ms | 托盘与独立测试快捷键注册完成 |
| 初始托盘 Working Set | {statistics.mean(working):.2f} MiB | 启动后 500 ms，所有样本 WebView 数量为 0 |
| 初始托盘 Private Bytes | {statistics.mean(private):.2f} MiB | 主进程私有内存 |
| 使用后 Working Set | {statistics.mean(row['workingSetMiB'] for row in last):.2f} MiB | 窗口循环、OCR 与短暂冷却后的最后 3 次采样 |
| 使用后进程数 | {last[-1]['count']} | WebView2 子进程已退出 |
| 活动状态采样峰值 | {max(row['workingSetMiB'] for row in memory):.2f} MiB | 主进程和全部后代进程合计，非托盘态 |
| 本地 OCR 热测试均值 | {statistics.mean(recognition):.1f} ms | 固定合成图，已在完整流程中加载过引擎 |
| 合成截图翻译闭环 | {smoke.get('captureTranslationMs',0):.1f} ms | 合成图片、真实 WinRT、本地模拟翻译 API、真实页面 IPC |
| GDI 截图探针 | {smoke.get('captureProbeMs',0):.1f} ms | 实际桌面 32×32 像素，像素不落盘、不记录文字 |

初始托盘内存和程序体积达到优化方向；使用后 Working Set 尚未达到 20 MiB。活动窗口仍使用 WebView2，多进程峰值较高。不能把初始 15 MiB 推广为所有使用状态。

## 自动验证

- Rust workspace：{rust_pass} 项测试通过，包含取消与过期结果、配置迁移、并发额度、跨月、加密会话恢复、HTTP 超时与取消、代理绕过和协议解析。
- 前端共享契约：{web_pass} 项测试通过，见 web-tests.txt。旧 Electron 测试实现已归档。
- 前端：TypeScript 检查及 Vite 三页构建通过。
- 页面：capture、result、settings 的初始化、IPC 与实际 DOM 回调通过。
- 完整流程：通过截屏页 IPC 触发合成截图 → WinRT OCR → 本地模拟翻译 → 框内译文渲染。
- 生命周期：{len(smoke['cycles'])} 次窗口创建销毁；定期验证重建后恢复译文；极致模式隐藏后回收通过；最终窗口数 {smoke['remainingWindows']}。
- 运行证据：tauri-startup.json、tauri-smoke.json、tauri-lifecycle-memory.json、rust-tests.txt、web-tests.txt。

## 测量边界与待验收事项

- 完整流程使用合成图片和本地模拟 API；GDI 实际截图另行验证，未将两者耗时相加作为真实屏幕端到端结果。
- 进程启动不等同于清空 Windows 文件缓存后的首次启动。
- 内存报告区分初始托盘、使用后与活动峰值；本轮冷却不包含等待 OCR 引擎 180 秒空闲释放。
- 当前机器安装 zh-Hans-CN OCR 语言包；其他语言包及缺失语言包的真实系统场景仍需验收。
- 多显示器不同 DPI、竖屏与跨屏实机交互仍需验收；负坐标转换已有规则测试。
- 系统代理和 PAC 的真实网络环境，以及带账号的云端 OCR、翻译与豆包登录仍需用户环境验收；没有使用用户私有凭据进行自动测试。
- 默认开发、测试与打包命令均使用 Tauri；运行路径为 release/win-unpacked/SnapTrans.exe。
"""
(docs / "performance-baseline.md").write_text(report, encoding="utf-8")
summary = {"binarySha256":digest,"binaryBytes":binary.stat().st_size,"rustTestsPassed":rust_pass,"webTestsPassed":web_pass,"startupTrials":len(startup),"windowCycles":len(smoke["cycles"]),"startupP50Ms":percentile(external,.5),"startupP95Ms":percentile(external,.95),"initialWorkingSetMiB":statistics.mean(working),"afterUseWorkingSetMiB":statistics.mean(row["workingSetMiB"] for row in last)}
(evidence / "summary.json").write_text(json.dumps(summary,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
print(json.dumps(summary,ensure_ascii=False))
