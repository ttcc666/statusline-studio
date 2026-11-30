# Statusline / Title 六项缺陷修复计划

状态：已按用户确认计划完成修复及验证。

基线：`16e056c`，仅第一批功能。依据：父目录 `plans/2026-11-27-statusline-official-audit.md` 的六项已确认缺陷和官方契约。本计划保持未跟踪，不提交。

## 范围与不变量

- 修复 agy 标题单独部署误判、agy 输入识别、agy 原生标题任务数、Claude padding 宽度、Codex 超额配额校验、三端跨日费用累计。
- 补充 Claude 自定义标题会停止自动会话命名的说明；继续支持手动 `/rename` 和已有名称。
- 不恢复第二批监控、历史扫描、图表或 Hooks；不增加生产依赖，不使用子代理。
- 不改真实 CLI 配置、真实费用账本，不启动开发服务器；所有部署和运行验证使用临时目录。
- 不提交、不推送。此次默认交付源码修复和验证；未包含安装包构建。
- 保留官方有效的 Codex 字段和别名，继续允许缺失的可选字段，不影响现有标题恢复与配置快照检查。

## 实施清单

### 1. agy 标题单独部署

- [x] 修改 `src-tauri/src/commands/statusline.rs` 的冲突判断，避免把包含 `CONOUT$` 的注释认定为 OSC 写入。
- [x] 为生成脚本提供明确的 OSC 模式标识；对当前已部署的第一批脚本，识别其实际写入代码而非无条件全文命中。该判断只用于工作台生成脚本，不声称能够分析任意第三方 PowerShell。
- [x] 验证完整部署原生模式后，再执行 `TitleOnly` 可以修改标题且保持状态栏脚本字节不变。
- [x] 验证真实 OSC 脚本仍被拦截，配置在预检后变化仍触发快照冲突。

### 2. agy 官方输入

- [x] 在 `payload.ts` 中移除以 `session_id` 判定 Claude 的逻辑，加入 agy 的私密字段白名单。
- [x] 使用官方示例证明原始 JSON 可导入、预览、脱敏；保留对真正 Claude 专属字段的拒绝。
- [x] 核对生成的捕获脚本随白名单同步更新，避免会话 ID 泄漏。

### 3. agy 原生标题任务数

- [x] 为 `agy-title-script.ts` 增加 `taskCount` 映射。
- [x] `task_count > 0` 显示计数；缺失或零时省略；保持后台任务不把主代理空闲状态误判为忙碌。
- [x] 在 PowerShell 5.1 / 7 执行生成脚本，验证单独选择任务数和与其他标题字段组合。

### 4. Claude padding

- [x] 脚本与模拟预览统一使用 `COLUMNS - 4 - 2 * padding` 的内容宽度预算。
- [x] 明确区分“无宽度信息 / 关闭自动截断”与“剩余内容宽度为零”；后者不输出超宽内容。
- [x] 修正文案为左右留白；覆盖 80 列、padding=10 的 56 列预算、零预算、默认 padding=0、关闭自动截断以及 Unicode 字符宽度。
- [x] 保留窄终端的模块优先级和警告保留规则。

### 5. Codex 超额配额

- [x] `primary_limit.used_percent` 与 `secondary_limit.used_percent` 接受有限非负数，不设 100 上限。
- [x] 保持上下文等真正百分比字段的既有校验。
- [x] 验证 125% 样本可导入，并渲染为剩余 0%；负数、错误类型仍拒绝。

### 6. 三端费用跨日累计

- [x] 保留每个会话/线程的最新累计费用，并保存本日开始时的累计基线；当日金额使用 `max(0, 最新累计 - 本日基线)`。
- [x] 换日只更新日期和本日基线，不丢弃之前观察到的累计金额；重复刷新不重复累加，其他会话记录保持完整。
- [x] 复用现有文件名和 `sessions` / `threads` 累计记录，在账本内增加基线字段，避免引入历史数据库。
- [x] 旧账本同日升级时保留已显示金额；旧账本日期早于今天时，以其累计值建立本日基线。例如昨天 $9、今天累计 $10，显示 $1。
- [x] 对上报费用更正保留最新官方值，当日金额最低为零；缺失或 null 不覆盖已记录金额，明确的零值仍有效。
- [x] 共享两端 PowerShell 的相同账本逻辑，Python 使用等价规则。诊断模式仍不写账本。
- [x] 写入前保留原账本；使用原子替换及必要的并发互斥，防止多个 CLI 会话刷新时覆盖另一会话的基线或留下半个 JSON。锁和写入失败必须可诊断，不能吞错后展示成功。
- [x] 说明统计是本地已观察会话的估算。首次看到且没有历史基线的会话无法准确判断旧费用所属日期；不会伪称账户账单或精确午夜分摊，也不自动扫描聊天历史。

## 验证策略

使用现有 Vitest/Rust 测试框架；先补能复现缺陷的用例，再实现修复。测试证据按以下要求对应，不以总测试数代替行为覆盖。

| 要求           | 验证结果                                                                                            |
| -------------- | --------------------------------------------------------------------------------------------------- |
| agy TitleOnly  | 原生部署后标题独立更新成功；状态栏文件不变；真实 OSC 仍冲突                                         |
| agy payload    | 官方含 session_id 的样本接受且脱敏；Claude 样本仍拒绝                                               |
| agy taskCount  | 3 个任务显示计数；0 / 缺失省略；idle 保持 READY                                                     |
| Claude padding | 80/10 输出及预览不超过 56 列；零预算不超宽；Unicode 与关闭截断不回归                                |
| Codex 配额     | 两个窗口均接受 125%；剩余显示 0%；非法输入拒绝                                                      |
| 费用账本       | 旧账本同日升级、昨日 $9 到今日 $10、重复刷新、多会话、费用下降/归零、缺失值、并发写入、诊断无副作用 |

从项目根目录执行：

```powershell
Set-Location -LiteralPath 'C:\Users\KGMCW\Desktop\agy配置\statusline-studio'
npm.cmd run test:run -- src/lib/statusline/statusline.test.ts src/lib/statusline/extensions.test.ts src/lib/statusline/daily-cost.test.ts src/components/statusline/Extensions.test.tsx
cargo test --manifest-path src-tauri/Cargo.toml --locked commands::statusline
npm.cmd run check:all
npm.cmd run build
git diff --check
```

新增测试文件名可按最终模块组织调整，最终记录提供实际执行命令。正式结束前审查全部 diff，移除不必要的抽象、防御分支和未使用导入。

## 回退与风险

- 源码只改本计划覆盖的文件；若取消，按本次 diff 逐项撤回，不清空已有未跟踪计划。
- 原账本在升级写入前保存一份，支持恢复到旧脚本；本次不触碰用户真实账本。
- 原始旧账本已丢弃的历史无法恢复；旧版已显示错误的跨日金额也不能无依据重新分摊。
- 缺少采样的午夜时间段只能按观察时点记账；UI 文案明确是估算。
- 不自动覆盖 agy 已有 `statusLine.enabled=false`，保留用户显式禁用设置。

## 最终验证记录

- 定向回归：`npm.cmd run test:run -- src/lib/statusline/contracts.test.ts src/lib/statusline/daily-cost.test.ts src/lib/statusline/statusline.test.ts src/lib/statusline/extensions.test.ts src/components/statusline/Extensions.test.tsx`，5 个文件、74 项测试通过。
- `npm.cmd run check:all`：exit 0；TypeScript、ESLint、ast-grep、Prettier、Rust fmt/Clippy 全部通过；Vitest 12 个文件、116 项测试通过；Rust 常规测试 17 项通过。
- Rust 常规运行有 2 项 ignored（bindings 导出、由 Vitest 提供生成请求的集成测试）；其中 `generated_agy_title_only_contract` 已在上述 Vitest 运行中显式执行并通过。另有 2 项原有 doctest ignored。
- `npm.cmd run build`：exit 0，已生成生产前端产物；Vite 的未来 native config 兼容性与包体积提示不影响构建。
- `git diff --check`：通过。已逐项审查生产 diff 与新增测试；测试证据保存在 `.git/testagent/contract-fixes/status.md`。
- 所有运行与部署测试使用临时目录。未修改真实 CLI 配置或费用账本；未恢复第二批功能，未提交、推送或构建安装包。计划保持未跟踪。
