# Statusline / Title 官方能力覆盖

基线日期：2026-12-04。二次复核：Codex 稳定版与本机为 `0.174.0`；agy 稳定版与本机均为 `1.5.24`；Claude 官方 stable 通道 `2.1.332`、latest 正式版 `2.1.336`、本机 `2.1.334`。在线文档按版本差异解释，不将 latest 与 stable 通道混称。此表覆盖已公开输入的全部叶子字段，包括数组和动态字典；不把 provider 未提供的数据列为可用能力。本轮不升级 CLI。

## 来源与配置

- [agy statusline](https://antigravity.google/docs/cli/statusline/)、[title](https://antigravity.google/docs/cli/title/)、[settings](https://antigravity.google/docs/settings?tab=cli)
- [Claude statusline](https://code.claude.com/docs/en/statusline)、[settings-reference](https://code.claude.com/docs/en/settings-reference)、[env-vars](https://code.claude.com/docs/en/env-vars)
- [Codex 0.174.0 release](https://github.com/openai/codex/releases/tag/rust-v0.174.0)、[schema](https://github.com/openai/codex/blob/rust-v0.174.0/codex-rs/core/config.schema.json)、[statusline 枚举](https://github.com/openai/codex/blob/rust-v0.174.0/codex-rs/tui/src/bottom_pane/status_line_setup.rs)、[title 枚举](https://github.com/openai/codex/blob/rust-v0.174.0/codex-rs/tui/src/bottom_pane/title_setup.rs)、[MCP 类型](https://github.com/openai/codex/blob/rust-v0.174.0/codex-rs/skills/src/assets/samples/create-statusline/references/statusline.d.ts)
- [Claude 更新通道](https://code.claude.com/docs/en/setup#configure-release-channel)、[stable 端点](https://downloads.claude.ai/claude-code-releases/stable)、[latest 端点](https://downloads.claude.ai/claude-code-releases/latest)、[2.1.336 release](https://github.com/anthropics/claude-code/releases/tag/v2.1.336)
- [agy 1.5.24 release](https://github.com/google-antigravity/antigravity-cli/releases/tag/1.5.24)。官网 changelog 在首轮核对时只到 1.5.16，以官方 GitHub release 核对新版行为。

| CLI    | 支持的配置                                                                                                                                                        | 模式语义                                                                                                        |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| agy    | statusLine.type/command/enabled/stack_with_default/padding；title.type/command/enabled                                                                            | native 命令、osc 自定义同步、paused 保留 command 并设 enabled=false、unmanaged 按所有权恢复                     |
| Claude | statusLine.type/command/padding/refreshInterval/hideVimModeIndicator；terminalTitleFromRename；terminalProgressBarEnabled；env.CLAUDE_CODE_DISABLE_TERMINAL_TITLE | native 写环境变量 0；disabled / osc 写 1；unmanaged 恢复旧值。两个可选设置 null 保留、false 显式覆盖            |
| Codex  | tui.status_line/status_line_use_colors/terminal_title/status_line_provider；features.tui_extensions_statusline；MCP server 与 tool                                | 原生 provider 显式 default，覆盖较低配置层；TitleOnly 不修改状态栏；空标题列表关闭，取消管理不写 terminal_title |

Claude 的 disabled / osc 同时关闭自动会话命名和终端会话状态报告；terminalProgressBarEnabled 不能保证覆盖该禁用行为。rename 选项只在 native 模式写入，其他模式保留草稿选择。终端进度报告适用 ConEmu、Ghostty 1.2+、iTerm2 3.6.6+ 等官方支持终端。

## 字段规则

Codex 0.174.0 的原生枚举仍为 33/25 项。MCP 新增 `col`、`box`、`spacer`、`badge`、`code`、`list`、`list-item`、`icon`，以及 `row.justify`、`text.preserveWhitespace/maxLines`。工作台提供对应布局与模块控件；MCP provider 仍需 `/experimental` 的 Custom status line。新能力仅对实际请求 `app.cli_version >= 0.174.0` 的稳定版本输出；旧、未知或预发布客户端返回整个 JSON literal string，保留已选数据。布局与限制见[扩展契约](statusline-extensions.md)。

Claude 的 `total_input_tokens/total_output_tokens` 是最近响应后的当前上下文值，不是累计消费；input 已包含缓存。`used_percentage/remaining_percentage` 在 stable 2.1.332 使用完整模型窗口；2.1.336 本地会话改用 auto-compact window，关闭自动压缩时仍用完整窗口。工作台保留官方百分比，另提供默认关闭的派生模块与标题项 `contextFull = total_input_tokens * 100 / context_window_size`，不加 output、不重复加缓存，缺失输入/窗口或窗口为零时隐藏。

Claude 2.1.333+（晚于当前 stable）把标题忙碌标记与终端进度条移到 `/plugin → Built-in` 的内置插件。现有设置仍保留；工作台不代管插件。`CLAUDE_CODE_DISABLE_TERMINAL_TITLE=1` 同时关闭自动标题、后台自动命名与 OSC 7501 会话状态报告。2.1.336 修复 agents view 打开会话时未尊重该开关的问题。

agy 1.5.24 修复旧 statusline 调用乱序覆盖新结果，1.5.23 修复 `/btw` 布局，1.5.22 修复 workflow 子代理用量/费用计数。未发现新增自定义 payload 字段或配置键；这些修复由 CLI 提供。

每行都有独立模块，ID 固定为 `data:<路径>`，默认关闭。agy / Claude 同一 ID 也可进入纯文本标题；Codex MCP 字段只供状态栏，标题只能使用原生枚举。模块列表以 `JSON · 顶层组名` 分类，未启用的高级项按需展开或通过搜索显示，已启用项始终显示，避免首页同时挂载大量字段控件。标题可按分类、名称或路径搜索。原有常用组合模块保留。

`[]` 为数组成员，显示 `1=值, 2=值`；`*` 为字典动态键，按 ordinal 顺序显示 `键=值`。字典键本身已经包含在每个明细模块的输出中。缺失、null、空集合不显示；0、false、负的字符差值正常显示。原始值不作隐式单位换算，单位见字段名称。路径只显示，不读取 transcript。

类型：string 为文本；private 为敏感文本，捕获和导出变成 `[redacted]`；number 为非负有限数；delta 允许负数；percent 范围 0–100；fraction 范围 0–1；boolean 为 true/false。所有字段可因 CLI 状态或版本缺失，导入接受 null。Claude spend_limit / Codex rate_limits 的已用百分比采用 number，允许超过 100。

隐私规则适用于完整路径、邮箱、会话/线程/提示 ID、会话名、仓库身份、子代理名与角色。只筛选表内叶子，不保留未知对象成员。输入上限 256 KiB；字符串上限 4096 UTF-16 单元；数组和字典最多 256 项，键最多 256 单元且无控制字符。标题去除 C0/C1 控制字符。Codex UI 仍限制 64 KiB JSON、16 KiB 文本、256 非空节点和深度 16。

Claude 版本条件：prompt_cache 与 spend_limit 百分比/重置字段需要 v2.1.251+；缓存失效原因需要 v2.1.260+；spend_limit 金额和 period 需要 CLI 与 gateway 均为 v2.1.284+；GitLab MR 需要 v2.1.234+；嵌套 GitLab namespace 的 workspace.repo 修正在 v2.1.260。首次响应前、未登录、无仓库或无会话名称时相关字段可缺失，见官方文档。

## agy（46 个叶子字段）

来源为上方 agy statusline。标题可用：是（每项可独立勾选和排序）。

| 字段路径                                                   | 模块 / 标题 ID                                                  | 名称与单位          | 类型 / 捕获隐私 |
| ---------------------------------------------------------- | --------------------------------------------------------------- | ------------------- | --------------- |
| `model.id`                                                 | `data:model.id`                                                 | 模型 ID             | string          |
| `model.display_name`                                       | `data:model.display_name`                                       | 模型名称            | string          |
| `cwd`                                                      | `data:cwd`                                                      | 启动目录            | private / 脱敏  |
| `workspace.current_dir`                                    | `data:workspace.current_dir`                                    | 当前完整路径        | private / 脱敏  |
| `workspace.project_dir`                                    | `data:workspace.project_dir`                                    | 项目完整路径        | private / 脱敏  |
| `session_id`                                               | `data:session_id`                                               | 完整会话 ID         | private / 脱敏  |
| `transcript_path`                                          | `data:transcript_path`                                          | 转录文件路径        | private / 脱敏  |
| `version`                                                  | `data:version`                                                  | CLI 版本            | string          |
| `agent.name`                                               | `data:agent.name`                                               | 代理名称            | private / 脱敏  |
| `vim.mode`                                                 | `data:vim.mode`                                                 | Vim 模式            | string          |
| `context_window.context_window_size`                       | `data:context_window.context_window_size`                       | 上下文容量（Token） | number          |
| `context_window.total_input_tokens`                        | `data:context_window.total_input_tokens`                        | 上下文输入 Token    | number          |
| `context_window.total_output_tokens`                       | `data:context_window.total_output_tokens`                       | 上下文输出 Token    | number          |
| `context_window.used_percentage`                           | `data:context_window.used_percentage`                           | 上下文已用百分比    | percent         |
| `context_window.remaining_percentage`                      | `data:context_window.remaining_percentage`                      | 上下文剩余百分比    | percent         |
| `context_window.current_usage.input_tokens`                | `data:context_window.current_usage.input_tokens`                | 本次输入 Token      | number          |
| `context_window.current_usage.output_tokens`               | `data:context_window.current_usage.output_tokens`               | 本次输出 Token      | number          |
| `context_window.current_usage.cache_read_input_tokens`     | `data:context_window.current_usage.cache_read_input_tokens`     | 本次缓存读取 Token  | number          |
| `context_window.current_usage.cache_creation_input_tokens` | `data:context_window.current_usage.cache_creation_input_tokens` | 本次缓存写入 Token  | number          |
| `exceeds_200k_tokens`                                      | `data:exceeds_200k_tokens`                                      | 超过 200K Token     | boolean         |
| `model.effort`                                             | `data:model.effort`                                             | 推理档位            | string          |
| `conversation_id`                                          | `data:conversation_id`                                          | 完整对话 ID         | private / 脱敏  |
| `conversation_title`                                       | `data:conversation_title`                                       | 完整对话标题        | private / 脱敏  |
| `product`                                                  | `data:product`                                                  | 产品名称            | string          |
| `cost.total_usd`                                           | `data:cost.total_usd`                                           | 总估算费用（USD）   | number          |
| `cost.subagent_usd`                                        | `data:cost.subagent_usd`                                        | 子代理费用（USD）   | number          |
| `cost.estimated`                                           | `data:cost.estimated`                                           | 费用为估算值        | boolean         |
| `agent_state`                                              | `data:agent_state`                                              | 代理原始状态        | string          |
| `tool_confirmation_pending`                                | `data:tool_confirmation_pending`                                | 等待工具确认        | boolean         |
| `subagents.[].name`                                        | `data:subagents.[].name`                                        | 子代理名称明细      | private / 脱敏  |
| `subagents.[].role`                                        | `data:subagents.[].role`                                        | 子代理角色明细      | private / 脱敏  |
| `subagents.[].status`                                      | `data:subagents.[].status`                                      | 子代理状态明细      | string          |
| `task_count`                                               | `data:task_count`                                               | 后台任务数          | number          |
| `artifact_count`                                           | `data:artifact_count`                                           | 产物数              | number          |
| `pending_input_count`                                      | `data:pending_input_count`                                      | 待处理输入数        | number          |
| `terminal_width`                                           | `data:terminal_width`                                           | 终端宽度（列）      | number          |
| `vcs.type`                                                 | `data:vcs.type`                                                 | 版本控制类型        | string          |
| `cycle_mode`                                               | `data:cycle_mode`                                               | 执行模式            | string          |
| `sandbox.enabled`                                          | `data:sandbox.enabled`                                          | 沙盒已启用          | boolean         |
| `plan_tier`                                                | `data:plan_tier`                                                | 订阅档位            | string          |
| `email`                                                    | `data:email`                                                    | 账户邮箱            | private / 脱敏  |
| `quota.*.remaining_fraction`                               | `data:quota.*.remaining_fraction`                               | 各配额剩余比例      | fraction        |
| `quota.*.remaining_amount`                                 | `data:quota.*.remaining_amount`                                 | 各配额剩余数量      | number          |
| `quota.*.reset_time`                                       | `data:quota.*.reset_time`                                       | 各配额重置时间      | string          |
| `quota.*.reset_in_seconds`                                 | `data:quota.*.reset_in_seconds`                                 | 各配额重置秒数      | number          |
| `quota.*.disabled`                                         | `data:quota.*.disabled`                                         | 各配额禁用状态      | boolean         |

## claude（71 个叶子字段）

来源为上方 claude statusline。标题可用：是（每项可独立勾选和排序）。

| 字段路径                                                   | 模块 / 标题 ID                                                  | 名称与单位                | 类型 / 捕获隐私 |
| ---------------------------------------------------------- | --------------------------------------------------------------- | ------------------------- | --------------- |
| `model.id`                                                 | `data:model.id`                                                 | 模型 ID                   | string          |
| `model.display_name`                                       | `data:model.display_name`                                       | 模型名称                  | string          |
| `cwd`                                                      | `data:cwd`                                                      | 启动目录                  | private / 脱敏  |
| `workspace.current_dir`                                    | `data:workspace.current_dir`                                    | 当前完整路径              | private / 脱敏  |
| `workspace.project_dir`                                    | `data:workspace.project_dir`                                    | 项目完整路径              | private / 脱敏  |
| `session_id`                                               | `data:session_id`                                               | 完整会话 ID               | private / 脱敏  |
| `transcript_path`                                          | `data:transcript_path`                                          | 转录文件路径              | private / 脱敏  |
| `version`                                                  | `data:version`                                                  | CLI 版本                  | string          |
| `agent.name`                                               | `data:agent.name`                                               | 代理名称                  | private / 脱敏  |
| `vim.mode`                                                 | `data:vim.mode`                                                 | Vim 模式                  | string          |
| `context_window.context_window_size`                       | `data:context_window.context_window_size`                       | 上下文容量（Token）       | number          |
| `context_window.total_input_tokens`                        | `data:context_window.total_input_tokens`                        | 上下文输入 Token          | number          |
| `context_window.total_output_tokens`                       | `data:context_window.total_output_tokens`                       | 上下文输出 Token          | number          |
| `context_window.used_percentage`                           | `data:context_window.used_percentage`                           | 上下文已用百分比          | percent         |
| `context_window.remaining_percentage`                      | `data:context_window.remaining_percentage`                      | 上下文剩余百分比          | percent         |
| `context_window.current_usage.input_tokens`                | `data:context_window.current_usage.input_tokens`                | 本次输入 Token            | number          |
| `context_window.current_usage.output_tokens`               | `data:context_window.current_usage.output_tokens`               | 本次输出 Token            | number          |
| `context_window.current_usage.cache_read_input_tokens`     | `data:context_window.current_usage.cache_read_input_tokens`     | 本次缓存读取 Token        | number          |
| `context_window.current_usage.cache_creation_input_tokens` | `data:context_window.current_usage.cache_creation_input_tokens` | 本次缓存写入 Token        | number          |
| `exceeds_200k_tokens`                                      | `data:exceeds_200k_tokens`                                      | 超过 200K Token           | boolean         |
| `workspace.added_dirs.[]`                                  | `data:workspace.added_dirs.[]`                                  | 额外工作目录              | private / 脱敏  |
| `workspace.git_worktree`                                   | `data:workspace.git_worktree`                                   | Git Worktree 名称         | private / 脱敏  |
| `workspace.repo.host`                                      | `data:workspace.repo.host`                                      | 仓库主机                  | private / 脱敏  |
| `workspace.repo.owner`                                     | `data:workspace.repo.owner`                                     | 仓库所有者                | private / 脱敏  |
| `workspace.repo.name`                                      | `data:workspace.repo.name`                                      | 仓库名称                  | private / 脱敏  |
| `cost.total_cost_usd`                                      | `data:cost.total_cost_usd`                                      | 会话估算费用（USD）       | number          |
| `cost.total_duration_ms`                                   | `data:cost.total_duration_ms`                                   | 会话耗时（毫秒）          | number          |
| `cost.total_api_duration_ms`                               | `data:cost.total_api_duration_ms`                               | API 等待耗时（毫秒）      | number          |
| `cost.total_lines_added`                                   | `data:cost.total_lines_added`                                   | 新增行数                  | number          |
| `cost.total_lines_removed`                                 | `data:cost.total_lines_removed`                                 | 删除行数                  | number          |
| `fast_mode`                                                | `data:fast_mode`                                                | Fast 模式                 | boolean         |
| `effort.level`                                             | `data:effort.level`                                             | 推理档位                  | string          |
| `thinking.enabled`                                         | `data:thinking.enabled`                                         | Thinking 模式             | boolean         |
| `session_name`                                             | `data:session_name`                                             | 完整会话名称              | private / 脱敏  |
| `prompt_id`                                                | `data:prompt_id`                                                | 当前提示 ID               | private / 脱敏  |
| `output_style.name`                                        | `data:output_style.name`                                        | 输出风格                  | string          |
| `worktree.name`                                            | `data:worktree.name`                                            | 会话 Worktree 名称        | private / 脱敏  |
| `worktree.path`                                            | `data:worktree.path`                                            | Worktree 路径             | private / 脱敏  |
| `worktree.branch`                                          | `data:worktree.branch`                                          | Worktree 分支             | private / 脱敏  |
| `worktree.original_cwd`                                    | `data:worktree.original_cwd`                                    | Worktree 原始目录         | private / 脱敏  |
| `worktree.original_branch`                                 | `data:worktree.original_branch`                                 | Worktree 原始分支         | private / 脱敏  |
| `pr.number`                                                | `data:pr.number`                                                | PR / MR 编号              | number          |
| `pr.url`                                                   | `data:pr.url`                                                   | PR / MR 链接              | private / 脱敏  |
| `pr.kind`                                                  | `data:pr.kind`                                                  | PR / MR 原始类型          | string          |
| `pr.review_state`                                          | `data:pr.review_state`                                          | PR / MR 审核状态          | string          |
| `rate_limits.five_hour.used_percentage`                    | `data:rate_limits.five_hour.used_percentage`                    | 5 小时配额已用百分比      | percent         |
| `rate_limits.five_hour.resets_at`                          | `data:rate_limits.five_hour.resets_at`                          | 5 小时重置时间（Unix 秒） | number          |
| `rate_limits.seven_day.used_percentage`                    | `data:rate_limits.seven_day.used_percentage`                    | 每周配额已用百分比        | percent         |
| `rate_limits.seven_day.resets_at`                          | `data:rate_limits.seven_day.resets_at`                          | 每周重置时间（Unix 秒）   | number          |
| `rate_limits.spend_limit.used_percentage`                  | `data:rate_limits.spend_limit.used_percentage`                  | 消费限额已用百分比        | number          |
| `rate_limits.spend_limit.resets_at`                        | `data:rate_limits.spend_limit.resets_at`                        | 消费限额重置（Unix 秒）   | number          |
| `rate_limits.spend_limit.used_usd`                         | `data:rate_limits.spend_limit.used_usd`                         | 已消费估算（USD）         | number          |
| `rate_limits.spend_limit.limit_usd`                        | `data:rate_limits.spend_limit.limit_usd`                        | 消费限额（USD）           | number          |
| `rate_limits.spend_limit.period`                           | `data:rate_limits.spend_limit.period`                           | 消费限额周期              | string          |
| `prompt_cache.warm`                                        | `data:prompt_cache.warm`                                        | 缓存为热                  | boolean         |
| `prompt_cache.caching_observed`                            | `data:prompt_cache.caching_observed`                            | 已观察到缓存              | boolean         |
| `prompt_cache.ttl`                                         | `data:prompt_cache.ttl`                                         | 缓存 TTL                  | string          |
| `prompt_cache.expires_at`                                  | `data:prompt_cache.expires_at`                                  | 缓存到期（Unix 秒）       | number          |
| `prompt_cache.requests`                                    | `data:prompt_cache.requests`                                    | 缓存请求数                | number          |
| `prompt_cache.misses`                                      | `data:prompt_cache.misses`                                      | 缓存未命中次数            | number          |
| `prompt_cache.expected_rebuilds`                           | `data:prompt_cache.expected_rebuilds`                           | 预期缓存重建次数          | number          |
| `prompt_cache.hit_ratio`                                   | `data:prompt_cache.hit_ratio`                                   | 缓存命中比例              | fraction        |
| `prompt_cache.cache_write_tokens`                          | `data:prompt_cache.cache_write_tokens`                          | 缓存写入总 Token          | number          |
| `prompt_cache.miss_recache_tokens`                         | `data:prompt_cache.miss_recache_tokens`                         | 未命中重写 Token          | number          |
| `prompt_cache.last_miss_at`                                | `data:prompt_cache.last_miss_at`                                | 最近未命中（Unix 秒）     | number          |
| `prompt_cache.last_miss_cause.causes.[]`                   | `data:prompt_cache.last_miss_cause.causes.[]`                   | 最近未命中原因            | string          |
| `prompt_cache.last_miss_cause.tools_added`                 | `data:prompt_cache.last_miss_cause.tools_added`                 | 未命中时增加工具数        | number          |
| `prompt_cache.last_miss_cause.tools_removed`               | `data:prompt_cache.last_miss_cause.tools_removed`               | 未命中时移除工具数        | number          |
| `prompt_cache.last_miss_cause.system_char_delta`           | `data:prompt_cache.last_miss_cause.system_char_delta`           | 系统提示字符变化          | delta           |
| `prompt_cache.miss_causes.*`                               | `data:prompt_cache.miss_causes.*`                               | 各缓存未命中原因次数      | number          |
| `prompt_cache.recache_tokens_if_cold`                      | `data:prompt_cache.recache_tokens_if_cold`                      | 缓存变冷后重写 Token      | number          |

## codex（41 个叶子字段）

来源为上方 Codex MCP 类型。标题可用：否，使用原生 25 项。

| 字段路径                                                | 模块 / 标题 ID                                               | 名称与单位            | 类型 / 捕获隐私 |
| ------------------------------------------------------- | ------------------------------------------------------------ | --------------------- | --------------- |
| `app.cli_version`                                       | `data:app.cli_version`                                       | CLI 版本              | string          |
| `app.display_mode`                                      | `data:app.display_mode`                                      | 终端显示模式          | string          |
| `config.profile`                                        | `data:config.profile`                                        | 配置 Profile          | string          |
| `config.statusline_items.[]`                            | `data:config.statusline_items.[]`                            | 原生状态栏选项        | string          |
| `account.workspace.headline`                            | `data:account.workspace.headline`                            | 工作区通知            | private / 脱敏  |
| `thread.id`                                             | `data:thread.id`                                             | 完整线程 ID           | private / 脱敏  |
| `thread.name`                                           | `data:thread.name`                                           | 线程名称              | private / 脱敏  |
| `thread.agent.state`                                    | `data:thread.agent.state`                                    | 代理原始状态          | string          |
| `thread.model.display_name`                             | `data:thread.model.display_name`                             | 模型名称              | string          |
| `thread.model.id`                                       | `data:thread.model.id`                                       | 模型 ID               | string          |
| `thread.model.provider`                                 | `data:thread.model.provider`                                 | 模型提供商            | string          |
| `thread.model.reasoning_level`                          | `data:thread.model.reasoning_level`                          | 推理档位              | string          |
| `thread.model.access_program`                           | `data:thread.model.access_program`                           | 访问计划              | string          |
| `thread.model.service_tier`                             | `data:thread.model.service_tier`                             | 服务层级              | string          |
| `thread.model.service_tier_display_name`                | `data:thread.model.service_tier_display_name`                | 服务层级名称          | string          |
| `thread.workspace.cwd`                                  | `data:thread.workspace.cwd`                                  | 完整工作目录          | private / 脱敏  |
| `thread.approval.policy`                                | `data:thread.approval.policy`                                | 审批策略              | string          |
| `thread.approval.reviewer`                              | `data:thread.approval.reviewer`                              | 审批执行方            | string          |
| `thread.permissions.display_name`                       | `data:thread.permissions.display_name`                       | 权限名称              | string          |
| `thread.permissions.profile_id`                         | `data:thread.permissions.profile_id`                         | 权限 Profile          | string          |
| `thread.permissions.type`                               | `data:thread.permissions.type`                               | 权限类型              | string          |
| `thread.permissions.file_system.type`                   | `data:thread.permissions.file_system.type`                   | 文件系统权限          | string          |
| `thread.permissions.network`                            | `data:thread.permissions.network`                            | 网络权限              | string          |
| `thread.usage.context.context_window_size`              | `data:thread.usage.context.context_window_size`              | 上下文容量（Token）   | number          |
| `thread.usage.context.used_tokens`                      | `data:thread.usage.context.used_tokens`                      | 上下文已用 Token      | number          |
| `thread.usage.context.used_percentage`                  | `data:thread.usage.context.used_percentage`                  | 上下文已用百分比      | percent         |
| `thread.usage.total.total_input_tokens`                 | `data:thread.usage.total.total_input_tokens`                 | 总输入 Token          | number          |
| `thread.usage.total.cache_read_input_tokens`            | `data:thread.usage.total.cache_read_input_tokens`            | 缓存读取 Token        | number          |
| `thread.usage.total.cache_write_input_tokens`           | `data:thread.usage.total.cache_write_input_tokens`           | 缓存写入 Token        | number          |
| `thread.usage.total.other_input_tokens`                 | `data:thread.usage.total.other_input_tokens`                 | 其他输入 Token        | number          |
| `thread.usage.total.output_tokens`                      | `data:thread.usage.total.output_tokens`                      | 总输出 Token          | number          |
| `thread.usage.cost.total_cost_usd`                      | `data:thread.usage.cost.total_cost_usd`                      | 线程估算费用（USD）   | number          |
| `thread.usage.cost.total_credits`                       | `data:thread.usage.cost.total_credits`                       | 线程估算 Credits      | number          |
| `account.rate_limits.[].limit_id`                       | `data:account.rate_limits.[].limit_id`                       | 配额 ID               | string          |
| `account.rate_limits.[].limit_name`                     | `data:account.rate_limits.[].limit_name`                     | 配额名称              | string          |
| `account.rate_limits.[].primary_limit.used_percent`     | `data:account.rate_limits.[].primary_limit.used_percent`     | 主配额已用百分比      | number          |
| `account.rate_limits.[].primary_limit.window_minutes`   | `data:account.rate_limits.[].primary_limit.window_minutes`   | 主配额窗口（分钟）    | number          |
| `account.rate_limits.[].primary_limit.resets_at`        | `data:account.rate_limits.[].primary_limit.resets_at`        | 主配额重置（Unix 秒） | number          |
| `account.rate_limits.[].secondary_limit.used_percent`   | `data:account.rate_limits.[].secondary_limit.used_percent`   | 次配额已用百分比      | number          |
| `account.rate_limits.[].secondary_limit.window_minutes` | `data:account.rate_limits.[].secondary_limit.window_minutes` | 次配额窗口（分钟）    | number          |
| `account.rate_limits.[].secondary_limit.resets_at`      | `data:account.rate_limits.[].secondary_limit.resets_at`      | 次配额重置（Unix 秒） | number          |

## Codex 原生枚举

状态栏 33 项与标题 25 项分别由独立 fixture `officialStatusIds`、`officialTitleIds` 验证，见 `src/lib/statusline/official-fixtures.ts`。原生标题支持：

`app-name`、`project-name`、`current-dir`、`activity`、`run-state`、`thread-name`、`thread-title`、`git-branch`、`context-remaining`、`context-used`、`five-hour-limit`、`weekly-limit`、`codex-version`、`used-tokens`、`total-input-tokens`、`total-output-tokens`、`thread-credits`、`estimated-thread-cost`、`thread-id`、`fast-mode`、`daybreak`、`model`、`model-with-reasoning`、`reasoning`、`task-progress`。

旧标题别名 spinner/project/thread 在草稿加载边界归一化为 activity/project-name/thread-title，保持顺序和启用状态；新增项默认关闭。普通项以 `|` 分隔，activity 相邻项使用空格。空闲时不显示 activity；thread-title 缺失时由官方使用线程 ID 回退，thread-name 缺失则隐藏。MCP snapshot 不包含 PR 或 task-progress，不能为这些值增加伪造模块。Codex 不提供边框。

## 实现与验证

2026-12-04 二次审查同时核对固定 tag 的 `ui_tree/decode.rs`、`ui_tree/render.rs` 与 `ui_tree/render/prepare.rs`。修正诊断边界对孤立/嵌套 list-item 的误拒绝、无 props 节点接受空 props 的漏检、节点类型和枚举数组被隐式转成字符串的漏检，以及预览空白继承和 code 外层样式重置。列表计数包含最近 list 内的嵌套显式 item，内层 list 独立计数。

本机真实 TUI 使用临时脚本和会话参数完成空会话验证：Codex `--strict-config` 接受 MCP provider 与标题配置，实际 `resources/read` 的 `app.cli_version=0.174.0`，返回两行 code/badge 树并更新 Starting/Ready 标题；`codex features list` 返回 `tui_extensions_statusline experimental true`。Claude `--settings` 显示模型、`0% full`、`v2.1.334`，真实启动 payload 的百分比为 null，input=0、window=1000000；agy 经本机 `agy` shell 入口加载 `--settings`，显示模型与 READY/version 两行，自定义标题由 AUTH/INIT 转 READY，payload 的百分比为 0、input=0、window=1048576。直接调用 agy.exe 未继承该 shell 入口的认证环境，不能等同用户日常启动方式。

最终复核重新读取官方发布端点、类型、schema 与在线文档，版本和接口保持一致。补修草稿 iconName 数组被属性键转换误接受的问题，新增用例先失败后通过。另按 [0.174.0 FooterLayout](https://github.com/openai/codex/blob/rust-v0.174.0/codex-rs/tui/src/bottom_pane/chat_composer/composer_layout.rs) 校正多行说明：普通布局中状态与提示共用 2 行，独立状态区域按高度共用 2–4 行；实测快捷提示占一行时，两行输出会裁成一行加省略号。生成树的行数不保证等于终端可见行数。

以上未发送模型请求，未覆盖全局 statusline/title 设置。Claude 2.1.336 的百分比口径依据官方文档与发行说明，并通过构造输入执行生成脚本验证；未声称运行过本机未安装的 2.1.336，亦未验证计费请求后的完整交互。复杂嵌套布局的浏览器预览仍为近似。

目录 `official-fields.ts` 驱动 modules、titles、payload schema；`shell-fields.ts` 提供 PowerShell / Python 格式器。常用组合模块仍使用既有脚本。仅计算启用的数据项，不增加网络请求或转录扫描。模拟值明确为示例；真实诊断调用实际生成脚本。

`official-fixtures.ts` 从官方表独立抄录正常、0、false、负数、未知字典键与 null 数据，测试验证目录路径集合与 fixture 叶子集合完全一致。覆盖测试位于 `official-alignment.test.ts`、`TitleOptions.test.tsx` 与 Rust `commands::statusline::tests`，同时保留布局/自定义样式/资源上限的原有回归测试。新旧草稿、备份恢复和外部修改均在临时目录中验证。

在项目根目录运行：

```powershell
npm.cmd run test:run -- src/lib/statusline src/components/statusline
cargo test --manifest-path src-tauri/Cargo.toml --locked commands::statusline
npm.cmd run check:all
npm.cmd run tauri:check
```
