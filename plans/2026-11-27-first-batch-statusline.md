# 首批状态栏扩展集成计划

日期：2026-11-27（Asia/Shanghai）

状态：方案 A 的 S1–S6 实现、独立审查与自动验证完成。实际 CLI 配置仅通过应用内预检部署；尚未执行真实桌面／三端 CLI 的手动验收。

工作目录：`C:\Users\KGMCW\Desktop\agy配置\statusline-studio`

基线：`b72c8fa`，开始时工作区干净。计划保持 untracked，不暂存、不提交。

执行约束：用户已要求不使用子代理；后续探索、实现、验证和审查均由主代理独立完成。

## 1. 目标与范围

在现有 Windows 工作台中集成上一轮建议的首批能力，保持“编辑草稿 → 预览 → 预检 → 应用 → 恢复”的操作流程。

| 方向               | 本批交付与验收                                                                                                                                                                                                       |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude 官方字段    | 新增 5 小时／7 天配额与重置倒计时；缓存冷热、TTL、会话命中率、失效原因；推理档位、Fast／Thinking、会话名称、PR 编号与审核状态模块。字段缺失时显示未提供或隐藏可选模块；合法 0／false 必须正确处理                    |
| agy 配额           | 展示当前模型对应的配额池及 5 小时／每周窗口，支持显式选择配额池；不能确认模型映射时展示带名称的可用窗口，不任意选第一个。支持百分比及只有数量的窗口，数量窗口不伪造百分比                                            |
| agy 原生标题       | 生成并部署独立标题脚本，通过官方 `title.command` 输出单行纯文本；支持仅预检标题。原生标题与 OSC 同步互斥，工作中／等待输入／错误／子代理运行状态可区分                                                               |
| Codex 缓存         | MCP 模式新增缓存读取、写入、其他输入 Token，以及会话缓存读取占比；不承诺缺失的缓存到期时间、TTFT、审批或子代理状态                                                                                                   |
| 阈值与进度条       | 三端自定义模式统一配置上下文／配额警告和危险阈值、可选按模型 ID 覆盖；提供分段、方块、圆点、ASCII 样式和关闭进度条选项。配额剩余越低越危险，上下文已用越高越危险                                                     |
| 窄终端布局         | agy／Claude 按优先级缩短路径、隐藏次要模块，最后按字符显示宽度截断。优先保留警告、上下文和配额。Codex MCP 沿用原生自动换行；当前 provider 没有终端宽度字段，不虚构等价的自动隐藏能力                                 |
| Git 增强           | agy／Claude 增加 Git dirty 与增删行数；Codex 完善现有模块。区分工作区 Git diff 与 Claude 官方“会话修改行数”；统计暂存及未暂存变更，未跟踪文件显示计数；二进制变更显示文件数，不当成文本行数                          |
| 环境与真实数据诊断 | 检查 CLI／PowerShell／Python／Git 的可用性和版本、配置解析、provider 与脚本存在性；支持粘贴／导入真实 JSON、一次性脱敏捕获、以真实字段预览，以及执行本应用生成脚本的诊断模式。结果明确区分失败、未提供、不适用与通过 |

本批不包含：跨 CLI 实时监控、历史数据库扫描、热力图、长期账本迁移、完成通知、精确 TTFT、代理启动器、联网价格同步、macOS／Linux 部署。

## 2. 代码证据与现有边界

- `src/components/statusline/StatuslineStudio.tsx`：工作台组合 `Draft`、`preview()`、`generateOutput()`，服务使用 TanStack Query，已有预检与恢复确认。
- `src/lib/statusline/catalog.ts`：三端模块和标题项的目录；新增模块应继续从这里进入编辑器。
- `src/lib/statusline/model.ts`：草稿默认值、旧草稿读取、预设、脚本及配置导出。新设置应在此定义并验证持久化输入。
- `src/lib/statusline/preview.ts`、`terminal-width.ts`：预览和 Unicode／ANSI 宽度处理；当前窄屏处理以尾部截断为主。
- `src/lib/statusline/agy-script.ts:257`：当前只输出 `qParts[0]`；原生标题目前未生成脚本。
- `src/lib/statusline/claude-script.ts:172`：缓存失效原因读取位置错误；官方路径是 `prompt_cache.last_miss_cause.causes`。
- `src/lib/statusline/codex-script.ts:218`：已读总输入／输出量，尚未使用 provider 的缓存读写字段；UI tree 使用 `wrap: wrap`。
- `src-tauri/src/commands/statusline.rs`：Rust 负责配置合并、快照冲突检查、原子写入、备份和恢复；当前可管理路径为配置文件和三个脚本文件。
- `src/lib/statusline/statusline.test.ts`：现有测试会真正运行 Windows PowerShell 5.1、PowerShell 7、Python MCP，不限于检查生成字符串。
- `src/components/statusline/Controls.test.tsx`：已有配置控件和预检确认测试。

官方字段依据：

- [agy statusline](https://antigravity.google/docs/cli/statusline/)
- [agy title command](https://antigravity.google/docs/cli/title/)
- [Claude statusline](https://code.claude.com/docs/en/statusline)
- [Codex provider state](https://github.com/openai/codex/blob/main/codex-rs/tui/src/chatwidget/statusline_state.rs)
- [Codex provider usage](https://github.com/openai/codex/blob/main/codex-rs/tui/src/chatwidget/statusline_state/usage.rs)
- [agy-bar 参考提交](https://github.com/xy-tuoren/agy-bar/tree/299a6d5cf1fff8ba14b4c56c384f084b4e36fbfd)

实际能力以接收到的字段为准，版本只用于解释缺失原因。Claude `prompt_cache` 自 v2.1.251 起提供，失效原因自 v2.1.260 起提供；各配额窗口可能独立缺失。

## 3. 架构选择

| 方案                      | 实现                                                                                                        | 优点                                                         | 代价                                                                     |
| ------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------ |
| A：扩展现有生成器（推荐） | 保留 agy／Claude PowerShell 和 Codex Python；TypeScript 共用展示设置与字段契约，Rust 增加标题部署及诊断命令 | 沿用现有导出、运行要求、预检与测试；不用新生产依赖或常驻服务 | 需要用同一组 fixture 验证预览与三个运行时的规则一致                      |
| B：引入统一 Rust helper   | 新增独立可执行程序负责渲染、采集和 Git，现有脚本转为调用 helper                                             | 后端运行规则集中                                             | 增加分发、安装路径、进程协议和更新耦合；导出不再自包含，首批改动明显扩大 |

推荐 A。只提取有多个真实调用方的纯展示逻辑；不建立通用插件框架或动态执行模块。

## 4. 不变量与具体行为

1. **无新增生产依赖**：复用现有 React、Tauri、Rust 标准库及 Python／PowerShell 能力。实现时如确实需要新依赖，先说明原因，不能直接安装。
2. **配置仍需用户在应用中预检并应用**：开发与测试使用临时目录和 fixture，不自动部署到真实 `~/.claude`、`~/.codex` 或 `~/.gemini`。
3. **缺失与零不同**：字段未上报不显示伪造的 0、100% 或“通过”；到期只显示“待刷新”，不能推断服务端额度已恢复。
4. **费用语义不变**：保留 CLI 上报估算值优先；缓存占比不被用于推算整场费用。agy 的 `cost.total_usd` 已包含子代理，不重复累加。
5. **缓存语义明确**：Claude 使用 `prompt_cache` 官方统计；Codex 使用 `cache_read_input_tokens / total_input_tokens`，输入总量已包含缓存，不能重复相加。agy 不加入假定五分钟的服务端 TTL。
6. **阈值校验位于边界**：上下文满足 `0 <= warn < danger <= 100`，配额剩余满足 `0 <= danger < warn <= 100`；模型覆盖使用明确 ID，不接受任意可执行表达式。输入未完成时不强制纠正，失焦／提交后显示可修正的错误。
7. **标题无副作用**：标题脚本只读状态并输出纯文本，不写费用账本、不更新计时、不触发捕获、不发 ANSI。手工会话名称优先，自动名称其次，无名称时使用项目／模型等已选项。
8. **原生与 OSC 互斥**：切换时只恢复或停用本应用管理的配置值；第三方标题命令的变更必须出现在预检中。不能把 Claude 的 `original_title` 备份字段误当成 agy 的标题备份。
9. **预览真实反映能力**：模拟模式和真实数据模式有明确标识；真实模式缺失的模块不能借用模拟值。Codex 原生模式不显示只对自定义脚本生效的控件。
10. **Git 不影响用户工作树**：只读 Git，按工作区缓存并限制耗时；仓库外属于“不适用”，执行错误必须在诊断中可见。关闭 Git 模块时不执行相关查询。
11. **捕获默认关闭**：由应用内按钮明确触发一次捕获，支持取消和超时。生成器只保存允许的状态字段，排除凭据及对话正文；导出时脱敏路径、邮箱、标题、会话 ID。多个终端竞争时通过原子认领请求只产生一个样本，并显示样本来源。
12. **诊断执行边界**：只执行工作台本次生成的脚本或固定版本查询命令，不执行导入 JSON／已配置第三方 `command`；诊断模式禁止账本、标题及捕获副作用，有超时和输出上限。所有 Windows helper 隐藏窗口。
13. **错误可见**：新增流程不使用空 catch、静默成功默认值或假数据；输入／IO 边界返回具体错误。既有无关代码不顺手重构。
14. **既有数据与备份**：旧草稿缺少的新配置使用明确默认值，保留现有顺序、颜色及启用状态；旧备份仍可读取，新标题文件进入同一快照、恢复白名单与导出保护。

## 5. 按依赖排序的实施清单

### S1：草稿和展示契约

- [x] 用相邻 `extra-modules.ts` 扩展目录，在 `model.ts` 注册三端字段、阈值、进度条、布局优先级、agy 配额池与标题方式。
- [x] 新增 `presentation.ts`，集中预览和生成器共同使用的样式定义、阈值选择及模型覆盖数据。
- [x] 修改 `Options.tsx`、`ModuleFields.tsx`，新增 `PresentationFields.tsx`：配置入口、字段说明和按 CLI 能力显示的控件。
- [x] 修改 `locales/zh.json`、`locales/en.json`：新增功能有中文／英文文案。
- [x] 验证旧草稿读取、保存往返、非法阈值、预设及 Codex 原生模式不受自定义设置影响。

### S2：三端数据与脚本输出

- [x] 更新 `claude-script.ts`：配额、官方缓存统计、失效原因解析、模型模式、会话名、PR。
- [x] 更新 `agy-script.ts`：具名多窗口配额、模型池选择、正确的到期状态。
- [x] 更新 `codex-script.ts`：缓存读写量与比例、阈值、进度条，保留原生 provider 输出契约。
- [x] 更新 `preview.ts` 及模拟控件，正常、缺失、零值、缓存冷却和窗口到期场景可预览。
- [x] 用 fixture 执行 PowerShell 5.1、7、Python，检查 stdout／stderr、颜色阈值、缺失字段及时间边界。

### S3：agy 原生标题部署

- [x] 新增 `agy-title-script.ts`，生成独立的 `statusline-studio-title.ps1` 和 `.cmd`，避免标题刷新重复触发状态栏副作用。
- [x] 扩展 `DeployRequest` 与 `generateOutput()`，支持标题脚本和 agy `TitleOnly`；该模式不重写状态栏配置或脚本，并对已存在的状态栏脚本保留只读冲突快照。
- [x] 修改 Rust `statusline.rs` 的配置合并、受管路径、备份信息、恢复与导出保护；配置 `title.type/command`，保留其他 settings 键。
- [x] 原生标题／OSC／不管理标题的切换可预检；恢复原来缺失、关闭或第三方 `title`。旧脚本仍输出 OSC 时要求完整预检应用一次。
- [x] 重新生成 tauri-specta bindings，不手改生成文件。
- [x] 自动测试覆盖中文、空格、`&`、括号路径，纯文本标题，以及子代理运行与后台任务的不同状态。

### S4：布局与 Git

- [x] 预览和 PowerShell 使用一致的缩短／省略顺序与用户模块优先级，复用 `terminal-width.ts`。
- [x] 窄屏优先保留警告和核心指标，最后按显示宽度截断；覆盖 ANSI 和 Unicode。
- [x] Codex 保持原生自动换行，不虚构运行时终端宽度。
- [x] 三端 Git 模块统计 staged／unstaged、dirty、未跟踪文件和唯一二进制文件；同一目录共享短期查询结果。
- [x] 现有宽度测试与新增临时 Git 仓库测试覆盖上述边界；最终全量检查见下方执行记录。

### S5：环境诊断与真实样本

- [x] 新增 `DiagnosticsPanel.tsx`，沿用 typed commands、TanStack mutation 与 tabs／form 控件。
- [x] 新增 `payload.ts`，验证三端 JSON、限制 256 KiB、识别错误 CLI 格式；真实预览直接执行生成脚本。
- [x] 新增 `statusline_diagnostics.rs` 并注册检查、捕获与样本读取命令。
- [x] 检查依赖和配置解析，从 payload 显示已提供／未提供字段；不将缺字段臆断为登录或版本问题。
- [x] 三端一次性叶子字段白名单捕获，原子认领；每次请求使用独立目录，避免取消后旧进程写入新请求。
- [x] 支持取消、读取、导出脱敏样本；诊断运行使用临时目录和无副作用模式，限时 10 秒、输出上限 256 KiB。
- [x] 测试覆盖坏 JSON、缺字段、零值、超时、缺运行时、第三方 provider、取消、并发认领和脱敏。

### S6：整体验证与文档

- [x] 在现有测试旁新增 `extensions.test.ts`、`Extensions.test.tsx` 并扩展 Rust 测试，实际执行生成脚本。
- [x] 更新 README、用户指南与 `docs/developer/statusline-extensions.md`。
- [x] 独立审阅 diff，删除冗余 catch 和无用颜色转换；修正取消竞争、PowerShell 7 输出和预览过期结果问题。
- [x] 针对性测试、`npm.cmd run check:all` 与 `npm.cmd run build` 已实际通过。71 项前端测试、17 项 Rust 测试；bindings 导出测试单独执行通过。
- [x] 未启动 dev server；真实桌面、已安装 CLI 和 Windows Terminal 手动验收未执行。

## 6. 验证命令与验收矩阵

以下命令均在项目根目录执行；实际结果见第 9 节。

```powershell
Set-Location -LiteralPath 'C:\Users\KGMCW\Desktop\agy配置\statusline-studio'
npm.cmd run rust:bindings
npm.cmd run test:run -- src/lib/statusline/statusline.test.ts src/components/statusline/Controls.test.tsx
cargo test --manifest-path src-tauri/Cargo.toml --locked commands::statusline
npm.cmd run check:all
npm.cmd run build
git diff --check
git status --short
```

新增测试文件在对应阶段补入针对性命令；完整 `check:all` 覆盖全部 Vitest 和 Rust 测试。

| 层级       | 必须验证                                                                             |
| ---------- | ------------------------------------------------------------------------------------ |
| 草稿／UI   | 旧草稿、新字段、阈值关系、键盘操作、错误信息、模拟／真实切换                         |
| PowerShell | 5.1 与 7 均可通过 stdin 解析 fixture；含 BOM、特殊路径、ANSI 与显示宽度              |
| Python MCP | initialize／resources/read、可选缓存字段、0／missing、UI tree 与纯文本输出           |
| 配额／缓存 | 0%、100%、字段缺失、disabled、仅数量窗口、已到期、Claude 5m／1h、不同统计口径        |
| 部署／恢复 | 标题独立变更、已有 title、无 title、外部修改冲突、部分写入失败、旧备份、新路径白名单 |
| 诊断       | 不执行第三方命令、不改真实账本、超时失败可见、样本脱敏、一次捕获竞争                 |
| 实际运行   | 安装后的应用、三个 CLI、Windows Terminal 标题与窄屏显示；未执行的项目明确列出        |

## 7. 回滚与范围变更

- 源码保持未提交，由本任务的精确 diff 识别改动；回退时只撤销本任务变更，不执行 `reset --hard` 或覆盖用户新改动。
- 应用部署继续使用已有备份恢复，新增标题脚本与设置必须同批保存，应用和恢复都检查文件是否被外部修改。
- 应用降级前，使用新版工作台恢复新版部署，避免旧版恢复白名单不认识新增标题文件。
- 新增草稿字段可以在读取时补默认值；不迁移或清空已有费用账本。
- 诊断样本不进入版本库；本批不自动扫描历史对话数据库。
- 只有必须引入新运行时依赖、改动本批范围或改变已确认行为时再次提出取舍；常规实现细节由主代理按上述约束完成。

## 8. 当前进展与待审阅事项

- [x] 已核对基线、仓库规则、现有生成器、预览、部署与测试入口。
- [x] 已核对 Claude 配额／缓存字段和 Codex provider 能力边界。
- [x] 已确认继续独立工作，不使用子代理。
- [x] 已应用 Modern Web Guidance 的 `forms` 与 `validate-input-after-interaction`；阈值控件在失焦后校验，错误有文字提示与关联标签。
- [x] 用户审阅并确认方案 A 及本文件首批范围（2026-11-27：“按计划实施”）。
- [x] S1–S6 实施、审查与自动验证；2026-11-27 按用户要求提交为 `16e056c`，未推送。

## 9. 执行结果

- `npm.cmd run rust:bindings`：通过，生成 typed bindings。
- `npm.cmd run check:all`：通过，含类型、ESLint、ast-grep、Prettier、Rust fmt、Clippy、71 项 Vitest 与 17 项 Rust 测试。1 个 bindings 测试常规忽略（已单独执行），2 个原有文档测试忽略。
- `npm.cmd run build`：通过。Vite 仍提示配置加载器兼容性与主 bundle 超过 600 KiB 的非阻断告警。
- `git diff --check`：通过。
- 变异验证：临时将上下文危险阈值比较从 `>=` 改为 `>`，边界测试按预期失败；恢复后全量测试通过。
- Windows release NSIS 安装包构建：`npm.cmd run tauri -- build --bundles nsis --ci` 通过；生成 `Statusline Studio_0.1.0_x64-setup.exe`（3.39 MiB），核对主程序为 x64 Windows GUI。
- 真实桌面／已安装 CLI／Windows Terminal 手动验收：未执行。遵循仓库不启动 dev server 的要求，没有部署真实 CLI 配置。
- 2026-11-27 提交前再次执行 `npm.cmd run check:all` 与 `git diff --cached --check`，均通过。提交 `16e056c` 包含 31 个文件；未推送，`plans/` 未暂存。
- 使用方式与限制已记入 `docs/userguide/userguide.md`；无新增生产依赖、无子代理。
