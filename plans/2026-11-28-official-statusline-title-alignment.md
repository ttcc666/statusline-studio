# 三端 Statusline / Title 官方能力对齐

日期：2026-11-28

状态：已完成并通过最终验收。全程单代理。

## 1. 目标、范围和验收定义

按本次官方契约审查补齐 agy、Claude Code、Codex 的 statusline / title 能力，并修复已复现的问题。官方基线为 2026-11-28 抓取的 agy / Claude 在线文档，以及 Codex 稳定版 `rust-v0.172.0`。实施时核对缓存对应的官方页面，出现变更时记录版本差异。

“对齐完成”必须同时满足：

- 官方配置项均有适用端的入口、导出和部署语义。
- 官方 payload 的每个已记录字段都有映射：现有模块、新模块、组合模块中的可选字段，或明确标注的运行时元数据；可显示字段不能仅以“诊断可以导入”代替可配置模块。
- 标量、数组成员和字典成员都纳入覆盖表；原始 ID、路径、时间戳等低频数据归入高级分类，默认关闭。
- agy / Claude 的官方数据也可选择进入纯文本标题；Codex 标题严格按官方枚举开放。
- 状态栏、标题、模拟预览、导入诊断、捕获、导出和真实生成脚本在同一样本上的语义一致。
- Codex 原生 statusline 维持 33/33，title 达到 25/25；存在条件限制的值在缺失时隐藏，不伪造账户或会话信息。
- 保留现有布局、自定义边框、进度条、个人预设、已有选项顺序和启用状态。新增项默认关闭。

当前任务包括源代码、测试、开发文档和使用说明。不修改真实 CLI 配置、不安装应用、不提交或推送；产品构建作为验证。本次不启动 dev server，不新增 production dependencies，不使用子代理。

## 2. 已有链路与架构选择

现有链路：`StatuslineStudio.tsx` / `ModuleFields.tsx` → `model.ts` 的 Draft / readDraft / generateOutput → 三端脚本生成器与 `preview.ts` → `DeployRequest` → Rust `statusline.rs` 的预检、合并、备份与恢复。`payload.ts` 白名单同时服务诊断与 `capture-script.ts` 的脱敏捕获。

| 方案    | 实现方式                                                                                                                                                | 收益与代价                                                                                                       |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| A，推荐 | 扩展有限的官方字段目录，记录路径、类型、格式、隐私级别和可用界面；复用现有模块选择器。简单字段渲染由目录驱动，状态、Git、费用等已有复杂逻辑保留独立实现 | 适合现有结构；可明确检查遗漏；标题和状态栏共享新字段读取规则；需同步 PowerShell、Python、TypeScript 的少量格式器 |
| B       | 增加任意 JSON 路径/模板编辑器，由用户编写表达式选择字段；通过模板覆盖相同数据和标题能力                                                                 | 能覆盖字段，但还需设计表达式语法、编辑器、错误诊断和迁移；官方字段标签、隐私标注与默认格式仍需另外维护           |

采用 A。预计新增 `src/lib/statusline/official-fields.ts` 存放官方新增字段目录，`shell-fields.ts` 生成 agy / Claude 共用的纯数据字段读取和格式化片段。只有存在多调用方的逻辑才抽取；不构建通用模板引擎，不整体重写已验证的脚本。

标题处理在 `title-fields.ts` / `shell-title.ts` 中集中共用的字段选择、模型档位和控制字符处理。独立 agy title 脚本只计算选中标题需要的数据，不复用会写账本、捕获或计时状态的完整 statusline 脚本。

## 3. 官方配置与标题模式

### agy

- statusLine 保留 `type/command/enabled/stack_with_default/padding`，继续区分“不修改”与显式 false。padding 是 CLI 添加的上方空行。
- title 增加明确的 `paused` 管理方式：仅设置 `title.enabled=false`，保留原 command 和其他属性，并关闭生成脚本的 OSC 写入。
- 保留 `native`、`osc`、`unmanaged`；native 设置官方 title 命令，osc 禁用官方命令后由状态栏同步标题，unmanaged 按现有所有权比较恢复原配置。
- 暂停后恢复 native 使用保存的标题字段；旧草稿仍按原模式运行。
- TitleOnly 按模式验证安全性。涉及从 OSC 切离时，不能只改 settings 而留下活动 OSC 脚本；沿用冲突检测，必要时要求在应用中执行完整预检/部署。

### Claude Code

- statusLine 继续支持 `type/command/padding/refreshInterval/hideVimModeIndicator`。检查显式 false 与省略的配置层语义，关闭开关需要覆盖继承值时写 false。
- 标题管理改为清晰的四种模式：`unmanaged`（恢复原管理值）、`native`（使用官方标题）、`disabled`（关闭官方标题且不发 OSC）、`osc`（使用自定义标题）。配置环境变量通过现有 `env.CLAUDE_CODE_DISABLE_TERMINAL_TITLE` 管理。
- 增加 `terminalTitleFromRename` 和 `terminalProgressBarEnabled`：`null` 表示保持现有值，true / false 显式覆盖；新草稿与旧草稿迁移默认 null。
- `terminalTitleFromRename` 在原生标题模式下可编辑；其他模式说明当前不生效并保留已选值。
- 明确说明 disabled / osc 使用禁用原生标题变量，也会停止自动会话命名及终端会话状态报告。terminalProgressBarEnabled 的具体终端支持范围按官方说明展示，不承诺覆盖该变量关闭的所有状态报告。
- 旧 `oscTitleSync=true` 迁移为 osc，false 迁移为 unmanaged；迁移后以新模式为唯一运行时来源。
- 新配置进入预检差异、备份和恢复测试；不因切换模式覆盖用户在应用外修改的环境变量。

### Codex

- 原生部署和导出显式写入 `tui.status_line_provider="default"`；只更新 title 时不改变 provider、status_line 或 MCP 配置。
- 补齐 17 个 title 项，使用官方规范化 ID；读取旧草稿时将 `spinner/project/thread` 等有效旧别名归一化，保持启用状态和顺序。
- title 普通项使用 `|`，activity 相邻项使用空格；未启用项、缺失值、无名线程按官方语义处理。
- 保留 `terminal_title=[]` 的官方关闭行为，与“不管理标题”区分。
- 原生 statusline 33 项继续使用官方枚举；MCP provider / feature flag / server / tool 配置沿用当前官方契约。

Codex title 新增清单：`current-dir`、`thread-name`、`thread-id`、`context-remaining`、`context-used`、`five-hour-limit`、`weekly-limit`、`used-tokens`、`total-input-tokens`、`total-output-tokens`、`thread-credits`、`estimated-thread-cost`、`model-with-reasoning`、`reasoning`、`fast-mode`、`daybreak`、`codex-version`。

## 4. 官方数据覆盖

先建立 `docs/developer/statusline-official-coverage.md`，逐字段记录官方来源、类型/可空、模块 ID、标题可用性、捕获脱敏、测试样本和版本要求。下表是必须补齐的主要分组；实施以官方完整字段表逐项核对，不仅依赖此摘要。

| CLI       | 必须覆盖的数据组                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| agy       | context_window 的容量、输入/输出、current_usage 中输入/输出/缓存读/缓存写；cost.estimated；subagents 的 name/role/status 明细；product；完整 session_id/conversation_id/transcript_path；cwd/current_dir/project_dir 原始路径；vcs.type；quota 字典的 bucket ID、remaining_fraction/remaining_amount/reset_time/reset_in_seconds/disabled；现有计数、状态、账户与其他字段逐项核对                                                                                      |
| Claude    | workspace.project_dir/added_dirs/git_worktree/repo.host/owner/name；cost.total_api_duration_ms；context_window.context_window_size/current_usage 各明细；exceeds_200k_tokens；output_style.name；worktree.name/path/branch/original_cwd/original_branch；pr.number/url/review_state/kind；session_id/prompt_id/transcript_path；消费限额和缓存详细字段见下文                                                                                                           |
| Codex MCP | app.display_mode；config.profile/statusline_items；account.workspace.headline；thread.id；model.id/provider/access_program/service_tier/service_tier_display_name/reasoning_level；approval.policy/reviewer；permissions.display_name/profile_id/type/file_system.type/network；usage.context.context_window_size；usage.cost.total_credits；完整 Token 明细；account.rate_limits 各项 limit_id/limit_name、primary/secondary 的 used_percent/window_minutes/resets_at |

Claude 消费限额：`rate_limits.spend_limit.used_percentage/resets_at/used_usd/limit_usd/period` 全部覆盖。百分比可超过 100；金额和周期可能晚于百分比到达，分别处理缺失。

Claude Prompt Cache：保留 warm/ttl/expires_at/hit_ratio，补齐 caching_observed/requests/misses/expected_rebuilds/cache_write_tokens/miss_recache_tokens/last_miss_at/recache_tokens_if_cold；last_miss_cause 包含 causes/tools_added/tools_removed/system_char_delta；miss_causes 支持官方原因名称到计数的字典。`system_char_delta` 允许负数，不能复用仅非负的 number 校验。

数组和字典以稳定顺序显示；允许选择组合明细，必要时按终端布局规则裁切。quota bucket、cache miss 原因等动态键不能因为固定白名单而静默丢失。对字典仅放行官方字段结构，限制大小与深度，禁止遍历原型属性。

标题字段：agy / Claude 官方可显示数据项都可独立勾选和排序。标题渲染纯文本，不带颜色、超链接序列、边框或换行。现有标题项 ID 保留兼容；别名映射只在草稿输入边界处理，不能出现同义项重复输出。

隐私字段：完整路径、邮箱、会话/线程/提示 ID、会话名、仓库身份、子代理名和角色等按含义标记；本地真实显示由用户选择，捕获继续脱敏。transcript_path 仅显示路径，不打开或扫描对应文件。

## 5. 已确认问题修复

- Codex provider 切回原生：显式 default，覆盖较低配置层；导出一致。
- agy / Claude OSC 标题：在真实输出边界过滤 C0/C1 控制字符，不能仅依赖诊断导入；测试捕获序列字节，不向真实控制台发危险序列。
- agy 原生、OSC、预览共用模型与档位语义，避免缺档位或 display_name 已含档位时重复。
- product 纳入 agy 导入与捕获白名单，实际/诊断版本标签一致。
- Claude PR：官方 `kind="mr"` 对应 MR，缺 kind 对应 PR；缺 review_state 时不产生 undefined/null 等文字。pr.url 可供链接模块使用。
- agy spinner 保留为“活动指示器”，统一原生/OSC/预览语义；不承诺 CLI 未触发刷新时仍连续动画，不引入常驻计时进程。
- Codex 标题分隔符与官方一致；线程标题与线程名称的缺失行为分开。
- 同时修正此次字段扩展直接触及的预览差异，例如审批策略不能用 permissions.display_name 伪装，整数 Token 缩写不能仅靠更换测试输入规避。

## 6. 不变量与边界

- 每端只展示其支持的属性；Codex MCP snapshot 没有 PR/task-progress，不用模拟值冒充实际可用字段。
- agy / Claude 边框继续由多行脚本绘制。Codex 不添加边框；字体、字号仍由终端管理。
- Codex MCP 官方样式属性已覆盖。本次复核类型和资源限制；任意嵌套 UI 树的图形编辑器不属于 statusline/title 配置和字段补齐范围，现有诊断解析仍支持官方节点结构。
- 缺失/null 表示未提供；有效 0、false、负的字符差值分别按官方定义显示。未知字段不转换成成功默认值。
- 异常配置在输入/部署边界报错，避免空 catch 或静默吞错；运行时可选字段缺失按明确契约隐藏。
- 新模块计算按已启用项执行；纯元数据不触发额外网络、Git 查询、转录扫描或定时采集。
- agy 独立标题执行保持纯 stdin → stdout，不写账本、捕获或计时文件。
- 捕获与诊断继续沿用受限输入、超时、输出大小、脱敏和临时目录隔离。
- Codex UI 保持 64 KiB JSON、16 KiB 文本、256 非空节点、深度 16 限制；增加字段不能绕过现有校验。

## 7. 实施顺序与检查清单

- [x] 读取审查证据、现有 Draft / 生成器 / 部署恢复链路与官方缓存。
- [x] 比较架构，确定推荐方案和兼容原则。
- [x] 用户确认本方案。
- [x] **S0：记录基线与官方覆盖表。** 在 `.git/testagent/official-alignment/` 保存本轮前暂存/未暂存差异及本轮将修改文件的原始副本，包括已有 untracked 文件。建立覆盖文档和独立官方 fixture，核对字段可空性、单位和版本要求。
- [x] **S1：修复现有行为问题。** 改 `statusline.rs`、`model.ts`、三端生成器、`payload.ts`、`preview.ts`。先补审查复现对应的回归测试，再修复；验收所有已确认差异已消失。
- [x] **S2：配置开关与草稿迁移。** 扩展 Draft、AgyTitleMode、DeployRequest、备份字段和预检；增加 agy 暂停、Claude 模式与两个官方设置；补齐 Codex 25 项标题；通过 tauri-specta 重新生成 bindings。旧草稿顺序、布局、预设不变，新增字段默认关闭。
- [x] **S3：补齐官方 payload 与渲染。** 扩展 `payload.ts` / `capture-script.ts`，新增官方字段目录和共用 PowerShell 片段，接入三端生成器、模块目录与纯文本标题。逐字段填完覆盖表。
- [x] **S4：界面与预览。** 更新 `ModuleFields.tsx`、`Options.tsx`、`StatuslineStudio.tsx`，必要时新增职责明确的 `TitleOptions.tsx`；提供标题搜索/分组以容纳新增项。同步 `locales/zh.json`、`locales/en.json`，显示条件限制和原生标题禁用副作用。
- [x] **S5：行为、恢复与兼容验证。** 运行 PowerShell 5.1/7、Python 生成脚本测试、Rust 临时配置部署/恢复测试和组件测试；检查官方集合、字段覆盖、动态字典、旧草稿、敏感数据脱敏及资源限制。
- [x] **S6：全量检查与交付。** 更新用户指南与开发文档，执行 check:all 和产品构建，检查本轮 diff，移除新增的冗余防御代码。报告实际验证结果和仍依赖终端的行为。

S1 可先独立验证；S2/S3 完成后进入 S4，最后统一进行 S5/S6。全程单代理完成，独立读取可并行，代码编辑顺序执行。

## 8. 验证策略和命令

验证重点：

1. **独立契约集合**：固定官方 33 个 statusline / 25 个 title ID、字段样本和来源；期望值不能由生产目录生成后再与自身比较。
2. **真实脚本**：正常、字段缺失、null、0、false、超额配额、负 system_char_delta、数组/字典、宽 Unicode、控制字符。PowerShell 5.1/7 与 Python 的文本输出对照独立期望值。
3. **标题输出**：模型档位去重、PR/MR、Codex 分隔符、关闭与不管理、纯文本格式、无写账本/捕获/计时副作用。控制字符测试通过捕获输出验证。
4. **配置合并**：原生 provider 显式 default；TitleOnly 不改状态栏；null 保持现有设置；false 显式写入；模式切换、外部编辑冲突与恢复不覆盖用户更改。
5. **迁移**：历史草稿（无新字段）、已有自定义样式/个人预设、旧 Codex 别名、旧 Claude oscTitleSync，重新保存后再读取结果一致。
6. **诊断/隐私**：字段与实际脚本一致；动态字典不漏合法项；敏感数组与对象成员脱敏；无效类型在边界失败。
7. **界面**：新增选项可访问、搜索/排序/启用与输出联动；不同 CLI 不出现不支持的控件；新项默认关闭。

执行目录：`C:\Users\KGMCW\Desktop\agy配置\statusline-studio`。

```powershell
# 阶段性前端、生成脚本和组件测试
npm.cmd run test:run -- src/lib/statusline src/components/statusline

# Rust 部署与诊断契约；这些是 Rust 测试，不涉及 .NET
cargo test --manifest-path src-tauri/Cargo.toml --locked commands::statusline

# 更新 IPC 类型时执行
npm.cmd run rust:bindings

# 最终质量门禁与产品构建
npm.cmd run check:all
npm.cmd run tauri:check

# 交付前检查本轮差异与暂存区
git diff --check
git diff --stat
git diff --cached --stat
git status --short
```

实施前按技能规则读取 UI 与测试相关指导。测试失败时修复并重跑受影响检查；最终说明区分本轮实际通过与未运行，不沿用上轮结果冒充本轮验证。不得通过启动 dev server 或部署真实配置补齐测试。

## 9. 回滚与已有变更保护

- 当前工作区含前序已暂存、未暂存和 untracked 内容，全部属于本轮基线，不能用 HEAD 覆盖。
- 每阶段记录本轮修改，必要时仅用保存副本和逐块反向补丁撤回本轮变更，不使用 reset --hard、checkout 整文件或批量清理。
- 不修改暂存区；交付前对比本轮开始时的暂存差异。
- 旧草稿迁移只在加载边界补全新字段；没有用户保存就不写回。正式部署使用现有备份/快照/冲突恢复流程。
- 新版本读取旧备份新增可选字段使用明确缺省值；旧二进制读取已保存的新模块草稿不承诺兼容，回退应用前应使用本轮基线草稿备份。
- 本计划保持 untracked，不 stage、不 commit；已有其他计划的暂存状态不变。

## 10. 官方依据

- [agy statusline](https://antigravity.google/docs/cli/statusline/)、[title](https://antigravity.google/docs/cli/title/)、[settings](https://antigravity.google/docs/settings?tab=cli)
- [Claude statusline](https://code.claude.com/docs/en/statusline)、[settings-reference](https://code.claude.com/docs/en/settings-reference)、[env-vars](https://code.claude.com/docs/en/env-vars)
- [Codex config reference](https://learn.chatgpt.com/docs/config-file/config-reference)
- [Codex 0.172.0 config schema](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/core/config.schema.json)
- [Codex statusline enum](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/tui/src/bottom_pane/status_line_setup.rs)
- [Codex title enum](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/tui/src/bottom_pane/title_setup.rs)
- [Codex MCP official types](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/skills/src/assets/samples/create-statusline/references/statusline.d.ts)

## 11. 最终验收记录

2026-11-28 本轮实际执行：

- `npm.cmd run check:all` 通过：TypeScript、ESLint、ast-grep、Prettier、Rust fmt / Clippy 均通过；18 个 Vitest 文件共 186 项测试通过；Rust 22 项通过、2 项按既有设计忽略，另有 2 项文档测试忽略。bindings 导出另行执行，生成的 agy 标题部署契约由 Vitest 调用验证。
- `npm.cmd run tauri:check` 通过：生产前端构建与 `cargo check --locked` 成功。现有 Vite native loader 兼容性和大资源块警告保留，不影响构建结果。
- `npm.cmd run rust:bindings` 通过。PowerShell 5.1 / 7 与 Python 的真实生成脚本、临时配置部署恢复、捕获脱敏和组件交互均纳入验证。
- 本轮变更已相对保存的工作区基线审查；暂存区与 `baseline-index.patch` 一致。没有新增 production dependencies，未启动 dev server，未提交或推送。
- 未执行真实 CLI 配置部署、终端逐项人工验收、应用安装或安装包生成；这些不在本轮计划范围。终端进度显示等仍取决于终端和 CLI 版本支持。
