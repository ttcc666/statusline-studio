# Statusline 扩展契约

沿用 Draft → preview / generateOutput → typed commands → Rust 预检/快照/原子写入。新增字段由 `extra-modules.ts` 注册；`presentation.ts` 保存展示规则，`shell-presentation.ts` 将同一规则生成 PowerShell。Codex 保持 MCP `resources/read` 与 `wrap: wrap` 协议。

## 数据边界

`payload.ts` 定义三端叶子字段白名单及输入验证；`capture-script.ts` 从同一 schema 生成 PowerShell/Python 脱敏器。不能以整个 model、usage 等对象替换叶子筛选，否则可能保存 provider 附带的秘密。新增字段需同时验证类型、缺失与零值语义。真实预览调用生成脚本的 Diagnostic 模式，避免再复制一套字段转换。

`statusline_diagnostics.rs` 只运行前端当前生成的脚本及固定版本查询，不读取并执行配置中的第三方命令。命令使用隐藏窗口、临时目录、文件管道，限时及限输出。Diagnostic 模式不更新账本、计时、标题、捕获或 Git 缓存。导入 payload 不可影响脚本路径、可执行文件或命令参数。

## 一次捕获

每次请求使用独立随机目录 `request-<id>/`，Rust 写入完整 `pending/request.json` 后原子更新 `current.json` 指针。生成脚本读取一次指针，将该请求的 `pending/` 原子 rename 为 `working/`。成功完成 sample 后 rename 为 `captured/`，超时为 `expired/`，失败为 `failed/`。取消通过 rename 为 `cancelled/` 撤销 pending/working；消费者只有仍拥有 working 时才能发布结果。请求目录从不复用，取消后仍在运行的旧进程无法误写新请求。新请求仅清理协议自己生成的文件；未知文件或链接导致失败。检查真实配置是否使用工作台 provider，旧脚本提示重新部署。

## 标题与恢复

agy 原生标题使用独立 PS1/CMD，TitleOnly 只修改 settings.title 与标题文件。Backup 的 `original_agy_title` / `managed_agy_title` 与 Claude 的 `original_title` 分离，使用 serde default 读取旧备份。切换 OSC 禁用原生 title；切到 unmanaged 仅在值仍为本应用管理值时恢复。新增标题文件进入恢复、冲突快照和导出白名单保护。

## 验证

在项目根目录执行：

```powershell
npm.cmd run rust:bindings
npm.cmd run test:run -- src/lib/statusline/extensions.test.ts src/components/statusline/Extensions.test.tsx
cargo test --manifest-path src-tauri/Cargo.toml --locked commands::statusline
npm.cmd run check:all
npm.cmd run build
```

脚本测试执行 PowerShell 5.1、7 和 Python；Git 测试构建临时仓库，部署测试使用临时配置目录。不启动开发服务器，也不修改真实 CLI 配置。费用账本迁移、历史扫描和实时监控不在本批范围。
