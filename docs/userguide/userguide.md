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

Antigravity CLI 的原生标题在 CLI 内用 `/title` 按界面顺序设置，也可以在工作台启用 `OSC 0`。Claude Code 的 `OSC 0` 模式启用时会设置 `CLAUDE_CODE_DISABLE_TERMINAL_TITLE`，关闭时会恢复本应用覆盖过的值。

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
