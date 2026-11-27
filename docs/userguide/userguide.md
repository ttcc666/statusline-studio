# Statusline Studio 用户指南

## Windows 安装与界面

日常使用请选择 `src-tauri/target/release/bundle/nsis/` 下的 release 安装包。构建命令为 `npm.cmd run tauri -- build --bundles nsis --ci`（工作目录为 `statusline-studio`），不带 `--debug`，启动时不会打开日志控制台。

工作台下拉菜单和颜色面板均在应用内打开。颜色可从色板选择，或输入 `#RRGGBB` 后点击「使用此颜色」。模块列表可独立滚动，搜索栏保持可见；图标按钮选择符号，旁边的勾选框控制是否显示。预览已内置离线 Nerd Font 符号字体，实际 CLI 终端仍需选择兼容字体。

设置中的「外观与语言」可调整主题和语言，「常规」可更改快捷面板快捷键。设置自动保存，CLI 草稿使用工作台的「保存草稿」。预检按文件展示变更前后值，路径和命令可以选择复制。

Windows/Linux 点击主窗口右上角的关闭按钮会退出整个应用，同时关闭隐藏的快捷面板并释放快捷键。需要保留后台运行时，请使用最小化；再次启动应用会显示并还原现有窗口。

## Getting Started

1. 在左侧选择 Antigravity CLI、Claude Code 或 Codex。修改状态栏、标题栏和外观，再用模拟数据核对预览。点击「保存草稿」将当前 CLI 的草稿保存到应用数据目录。
2. 在右侧的源码页签中检查生成的脚本与配置片段，可复制或另存。Windows PowerShell 5.1 可直接使用导出的带 BOM 的 `.ps1`。
3. 点击「预检变更」，核对文件和配置项后应用。关闭并重开对应 CLI，用实际终端确认生效。Nerd Font 图标需要在终端中配置相应字体。

agy 的 Windows 状态栏命令使用 `cmd` 的 `^` 转义路径中的空格和特殊字符，不要再给整条路径添加双引号。如果旧版本启动提示 `statusline-studio.cmd` 无法识别，请用新版本重新预检并应用配置。

Codex 默认提供原生字段。开启实验 MCP 模式需要 Codex 0.171.0 或更新版本，以及 PATH 上的 Python 3。实验模式根据终端宽度自动换行。PR 编号和任务进度请在原生模式选择。只改终端标题时，可用标题页中的「仅预检标题变更」。从 MCP 切回原生会清除活动的 `status_line_provider`，已有 MCP server 的定义仍保留。

Antigravity CLI 标题页可选原生 `title.command`、`OSC 0` 或不管理标题。原生模式生成独立 `statusline-studio-title.ps1/.cmd`，支持「仅预检标题变更」，不改写状态栏脚本。原生与 OSC 互斥；切到不管理时恢复本应用覆盖的值，保留部署后被其他程序修改过的标题配置。选择「会话标题」字段后，手动名称优先于 CLI 自动标题。标题脚本不写费用账本或计时数据；主代理空闲而子代理运行时显示 `SUB N`，后台服务器不会导致工作中误报。Claude Code 的 `OSC 0` 模式启用时会设置 `CLAUDE_CODE_DISABLE_TERMINAL_TITLE`，关闭时会恢复本应用覆盖过的值。

### 扩展指标与显示规则

- Claude：完整预设包含 5 小时/7 天剩余配额、重置倒计时、缓存冷热/TTL/失效原因、推理档位、Fast/Thinking、会话名称和 PR 审核。`prompt_cache` 需要 v2.1.251+，失效原因需要 v2.1.260+，且缓存/配额通常在首次响应后才出现。窗口可独立缺失；已到期显示 `refresh pending`，不假定额度恢复。
- Claude 缓存命中率优先使用 `prompt_cache.hit_ratio`；旧版本没有整个 `prompt_cache` 时，使用当前响应的缓存输入占比。两者统计范围不同，不能据此推算整场费用。
- agy：配额池可选 `auto`、`all` 或具体池。无法确认模型映射时显示所有可用具名窗口。只有数量的窗口显示剩余数量，不伪造百分比。`cost.total_usd` 已含子代理成本，单独显示子代理费用不再累加。
- Codex MCP：缓存读取占比为 `cache_read_input_tokens / total_input_tokens`；输入总量已含缓存。分别显示 read/write/other 输入；分母为零时不显示比率。provider 不提供缓存 TTL、TTFT 或终端宽度，布局沿用 CLI 原生换行。
- 外观页可选择分段、方块、圆点、ASCII 进度条或关闭。上下文使用越多越危险；配额剩余越少越危险。阈值在失焦后校验，非法输入有文字提示且不会应用。模型覆盖使用完整且区分大小写的 ID。
- agy/Claude 开启截断及自适应布局后，先缩短路径，再隐藏低优先级模块，最后按字符显示宽度截断。已触发的警告优先保留。模块优先级 0 最低、2 最高。
- Git 工作区变更合计 staged 与 unstaged 的增删行，以 `*` 表示 dirty、`?N` 表示未跟踪文件数、`bin:N` 表示二进制文件数。两个 diff 都涉及的同一二进制文件只计一次。Claude「会话修改行数」仍来自官方 cost 字段，与 Git 工作区统计独立。Git 查询只读、限时并缓存，关闭相关模块不查询 Git。

### 环境与真实数据诊断

诊断页可检查 CLI、PowerShell、Python、Git、配置解析及生成文件。缺失字段显示「未提供」，不将缺字段直接归因于登录或版本；Codex 原生模式没有可供工作台执行的生成脚本。

粘贴或导入最多 256 KiB 的 JSON，点击「执行并预览真实数据」，右侧将标记「真实数据预览」。实际执行的是当前草稿生成的脚本，不执行 JSON 或已有配置中的第三方命令。缺失字段不借用模拟值，诊断不会写账本、计时、标题或捕获，也不会显示本机今日累计；进程限时 10 秒、输出限额 256 KiB。修改草稿或输入后返回模拟预览。

一次性捕获默认关闭。先重新预检并应用新版生成脚本，再点击「捕获下次刷新」，在两分钟内让相应 CLI 刷新状态，随后点击「刷新捕获状态」。多个终端只会有一个认领请求；支持取消和超时。文件位于 CLI 配置目录的 `.statusline-studio-capture`，包含来源 CLI 与请求 ID。白名单只保留状态字段，排除凭据和对话正文；路径、邮箱、名称与会话 ID 在落盘前脱敏。导出按钮也应用相同脱敏。脱敏路径不能再查询原工作区 Git，这是预期行为；需要验证 Git 可本地导入包含工作区路径的样本。

升级应用不会自动覆盖 CLI 脚本。使用新版能力需要重新预检应用；降级到旧应用前，应先用新版「恢复备份」，因为旧版不认识新增标题文件。

### 费用数据

三个 CLI 的费用字段分别为：

- agy：[`cost.total_usd`](https://antigravity.google/docs/cli/statusline/)。
- Claude Code：[`cost.total_cost_usd`](https://code.claude.com/docs/en/statusline#available-data)。这是 CLI 按模型定价计算的会话估算费用，可能与实际账单不同。缺失时显示 `--`，不使用上下文 Token 数推算整场会话费用；官方提供的 `0` 会正常显示为 `$0.00`。
- Codex MCP：[`thread.usage.cost.total_cost_usd`](https://github.com/openai/codex/blob/main/codex-rs/tui/src/chatwidget/statusline_state/usage.rs)。

Claude 的「上下文 In/Out」表示最近一次响应后的上下文用量，不是整场会话累计用量。今日累计来自本机账本：新数据会更新当前会话的记录，缺失数据保留已有记录。旧版本已记录但未再次打开的会话费用不会自动重新计算。

### 恢复和冲突

预检发现配置格式无效时，先修正目标 JSON 或 TOML，再重新预检。应用前若 CLI 或编辑器改动了文件，也需要重新预检。点击「恢复备份」可查看备份路径。只要已修改文件的内容仍匹配上次部署，就可以恢复到应用前的版本。

当前部署范围为 Windows 用户级配置。Codex 的 `CODEX_HOME`、Claude Code 的 `CLAUDE_CONFIG_DIR` 可在启动应用前由环境指定；预检会显示解析后的真实路径。

## Keyboard Shortcuts

### Global Shortcuts

| Shortcut        | Mac          | Windows/Linux | Action                |
| --------------- | ------------ | ------------- | --------------------- |
| Command Palette | Cmd+K        | Ctrl+K        | Open command palette  |
| Preferences     | Cmd+,        | Ctrl+,        | Open preferences      |
| Quick Pane      | Configurable | Configurable  | Open quick entry pane |
| Left Sidebar    | Cmd+1        | Ctrl+1        | Toggle left sidebar   |
| Right Sidebar   | Cmd+2        | Ctrl+2        | Toggle right sidebar  |

## Core Features

### Command Palette

Press **Cmd+K** to open the command palette - a quick way to find and run any action. Start typing to search through available commands.

### Quick Pane

The Quick Pane is a small floating window that can be summoned with a global keyboard shortcut, even when the app is in the background. Use it for quick data entry or actions without switching to the main window.

Configure the Quick Pane shortcut in **Preferences → Keyboard Shortcuts**.

### Preferences

Press **Cmd+,** to open preferences:

- **Theme**: Light, Dark, or System
- **Language**: Select your preferred language
- **Keyboard Shortcuts**: Customize the Quick Pane shortcut

### Native Menus

Access features from the menu bar:

- **App Menu**: About, Check for Updates, Preferences, Quit
- **View Menu**: Toggle sidebars

All menu items have keyboard shortcuts and are also available in the command palette.

## Layout

- **Title Bar**: Window controls and app title
- **Left Sidebar**: Collapsible panel (Cmd+1)
- **Main Content**: Primary app content
- **Right Sidebar**: Collapsible panel (Cmd+2)

## Updates

The app checks for updates automatically:

- Manual check: App menu → Check for Updates
- Updates download from GitHub releases
- You'll be notified when updates are available

---

_This user guide should be expanded as new features are added to the app._
