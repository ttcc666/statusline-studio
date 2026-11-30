<img src="public/Icon.svg" alt="Statusline Studio" width="96" height="96" />

# Statusline Studio

为 **Antigravity CLI（agy）、Claude Code 和 Codex CLI** 配置状态栏、终端标题、自定义供应商以及 MCP / Skills 的 Windows 桌面工具。通过可视化编辑、终端预览和变更预检，把配置生成、部署与恢复放在同一个工作台中。

当前部署功能面向 **Windows**：MCP / Skills 支持全局及指定项目安装，状态栏和供应商管理使用用户级配置。项目保留 Tauri 的其他平台配置，但尚未完成 macOS、Linux 的部署适配与验收。

## 主要功能

- **Agent 控制中心**：一份 MCP / Skills 资源库，可安装到全局或指定项目，分别预检、同步和恢复。支持公共市场、本地导入、Skill 上游更新、跨项目复用，以及移除、冲突检测和失败补偿。
- **三个 CLI 工作区**：分别保存草稿，提供默认、精简和完整预设。
- **多供应商管理**：每个平台独立保存、编辑、复制和删除供应商；支持 Base URL、API Key、模型及 Claude 模型映射。切换前脱敏预检，支持恢复上次切换和切回官方配置。
- **模型列表拉取**：使用当前连接或已保存 Key 获取三平台模型，按名称/ID 搜索选择；Claude 三种模型映射共用候选，保留手动输入。只查询列表，不发起推理或自动保存配置。
- **凭据保护**：供应商库与新备份使用 Windows CurrentUser DPAPI 加密；agy 遵循 `.agy_env` 与 PowerShell profile 方式，Claude 使用原生 settings，Codex 0.172.0+ 使用原生 credential helper。
- **可视化编辑**：调整模块位置、显示行、图标、颜色与分隔符；支持拖拽和上下移动。
- **对齐的操作列**：列标题对应各项操作，滚动时固定；窄面板下模块名称与操作分行。
- **实时模拟预览**：调整模型、上下文、费用和终端宽度等示例数据，预览显示效果。模拟数据不会发起模型请求。
- **官方配额与缓存**：Claude 显示 5h/7d 配额、缓存 TTL/失效原因、Fast/Thinking 与 PR；agy 按具名配额池显示多个窗口；Codex MCP 显示缓存读写量和读取占比。
- **自定义展示规则**：上下文与配额阈值、精确模型 ID 覆盖、四种进度条，以及 agy/Claude 窄终端模块优先级；Git 统计包含暂存、未暂存、未跟踪及二进制变更。
- **原生标题与诊断**：agy 独立原生标题命令支持仅部署标题；诊断页可检查环境、导入 JSON、执行真实数据预览和请求一次脱敏捕获。
- **源码查看与导出**：使用 CodeMirror 查看生成的 PowerShell、Python 和配置片段，可复制或保存到文件。
- **预检、应用与恢复**：按文件展示变更，应用前检查文件是否被外部修改，保存可恢复备份。
- **主题与语言**：支持浅色、深色及跟随系统主题，提供中文和英文工作台界面。

## CLI 支持

| CLI             | 状态栏方式                              | 默认配置文件                              | 运行要求                                                   |
| --------------- | --------------------------------------- | ----------------------------------------- | ---------------------------------------------------------- |
| Antigravity CLI | PowerShell 脚本与 Windows `.cmd` 启动器 | `~/.gemini/antigravity-cli/settings.json` | 已安装 agy；Windows PowerShell 5.1 或 PowerShell 7         |
| Claude Code     | PowerShell 脚本与 Windows `.cmd` 启动器 | `~/.claude/settings.json`                 | 已安装 Claude Code；Windows PowerShell 5.1 或 PowerShell 7 |
| Codex CLI       | 原生状态栏，或实验 MCP 状态栏           | `~/.codex/config.toml`                    | MCP 模式要求 Codex 0.171.0+，并可通过 PATH 运行 Python 3   |

`~` 表示当前用户目录。Claude Code 的 `CLAUDE_CONFIG_DIR` 和 Codex 的 `CODEX_HOME` 可覆盖默认配置目录；请在启动工作台前设置，实际目标路径会显示在预检中。

Codex 原生模式直接配置 CLI 支持的字段；MCP 模式生成 Python provider，用于自定义图标、颜色与布局。从 MCP 切回原生模式时会清除活动的 `status_line_provider`，已有 MCP server 定义保留。

## 使用

统一管理扩展时，点击顶部「Agent 控制中心」，选择「全局」或「添加项目文件夹」。新增 MCP、导入包含 `SKILL.md` 的文件夹或复用资源库条目，选择客户端，点击「预检同步」后应用。保存和勾选只更新草稿；取消目标再同步仅移除当前作用域的受管副本。完整操作与边界见[用户指南](docs/userguide/userguide.md#agent-控制中心)。

配置状态栏时：

1. 安装并打开 Statusline Studio，在左侧选择目标 CLI。
2. 选择预设，调整状态栏、终端标题和外观，在右侧预览效果。
3. 点击「保存草稿」保存编辑状态。保存草稿不会修改 CLI 配置。
4. 点击「预检变更」，核对目标文件及变更内容后确认应用。
5. 重启对应 CLI，查看实际状态栏；需要撤销时使用「恢复备份」。

预检后如果目标文件被其他程序修改，需要重新预检。恢复备份也会检查文件是否仍匹配上次部署，避免覆盖后续修改。草稿与备份存储在 Windows 应用本地数据目录的 `app.statusline-studio.desktop/statusline/` 下。

Windows 关闭主窗口会退出应用；需要保留运行时请最小化。再次启动已运行的应用会显示现有窗口。

### 字体、图标与费用

- 工作台预览内置 Nerd Font 符号字体，可离线显示图标。**实际 CLI 终端仍需设置兼容的 Nerd Font**，否则可能出现方框或缺字。
- 导航中的三个 CLI 图标来自 [LobeHub Icons](https://lobehub.com/zh/icons)，已随应用打包，无需在线加载。
- 不同 CLI 的费用字段不同：agy 使用 `cost.total_usd`，Claude 使用 `cost.total_cost_usd`，Codex MCP 使用 `thread.usage.cost.total_cost_usd`。
- Claude 费用未提供时显示 `--`；有效的零费用显示为 `$0.00`。今日累计来自本机账本，旧会话记录不会自动重算。CLI 估算费用可能与实际账单不同。
- 终端标题、特殊路径和配置恢复的详细说明见[用户指南](docs/userguide/userguide.md)。

## 开发环境

项目使用 **npm** 管理依赖。

- Node.js **22.12+**（建议当前 LTS），或满足 Vite 要求的 Node.js 20.19+。
- Rust stable，Windows 使用 MSVC 工具链。
- Microsoft C++ Build Tools 与 Windows SDK。
- Microsoft Edge WebView2 Runtime。
- 平台依赖安装方法见 [Tauri v2 官方指南](https://v2.tauri.app/start/prerequisites/)。

以下命令均在本 README 所在的 `statusline-studio/` 目录执行：

```powershell
npm.cmd ci
npm.cmd run tauri -- dev
```

`tauri dev` 会启动 Vite 和桌面窗口；开发构建可能显示日志控制台。

## 检查与构建

完整检查包含 TypeScript、ESLint、ast-grep、Prettier、Rust fmt、Clippy，以及前端和 Rust 测试：

```powershell
npm.cmd run check:all
```

构建 Windows release 安装包：

```powershell
npm.cmd run tauri -- build --bundles nsis --ci
```

产物位置：

- 安装包：`src-tauri/target/release/bundle/nsis/Statusline Studio_<版本>_x64-setup.exe`
- 应用程序：`src-tauri/target/release/statusline-studio.exe`

日常使用请选择 release 安装包，不要加 `--debug`。Release 程序使用 Windows GUI 子系统，启动时不会附带控制台窗口。更新应用后，已有 CLI 脚本不会自动重写；需要采用新版生成逻辑时，在工作台重新预检并应用对应 CLI 配置。

## 应用 Logo

应用 Logo 使用「终端提示符 + 三段状态栏」图形，SVG 为源文件：

| 文件                                     | 用途                               |
| ---------------------------------------- | ---------------------------------- |
| [public/Icon.svg](public/Icon.svg)       | 矢量源文件、页面图标与 README 标识 |
| [public/Icon512.png](public/Icon512.png) | 512 × 512 PNG 副本                 |
| `src-tauri/icons/icon.ico`               | Windows 应用及安装包图标           |
| `src-tauri/icons/icon.icns`              | macOS 图标资源                     |
| `src-tauri/icons/*.png`                  | 不同尺寸的打包图标                 |

修改 SVG 后，可统一重新生成资源，再构建安装包：

```powershell
npm.cmd run tauri -- icon public/Icon.svg
Copy-Item -LiteralPath 'src-tauri/icons/icon.png' -Destination 'public/Icon512.png'
npm.cmd run tauri -- build --bundles nsis --ci
```

图标文件更新后，需要安装新构建的程序才能更新已安装应用的图标。

## 项目结构

```text
src/components/statusline/       工作台、预览、操作控件与源码面板
src/components/providers/        供应商列表、连接表单和确认窗口
src/lib/statusline/              模块定义、脚本生成与模拟数据
src/services/statusline.ts       前后端状态栏服务
src-tauri/src/commands/          配置读写、预检、应用与备份恢复
src-tauri/src/providers/         供应商存储、平台适配与凭据脚本
locales/                        界面文案
public/                         应用 Logo、CLI 图标与字体
docs/                           用户与开发文档
```

前端采用 React 19、TypeScript、Vite、Tailwind CSS、shadcn/ui 与 CodeMirror 6；桌面后端采用 Tauri v2 和 Rust。界面状态使用 Zustand，持久化查询使用 TanStack Query，前后端通过 tauri-specta 生成的类型绑定通信。

## 文档与致谢

- [用户指南](docs/userguide/userguide.md)
- [开发文档索引](docs/developer/README.md)
- [架构说明](docs/developer/architecture-guide.md)
- [供应商接入与安全存储](docs/developer/providers.md)
- 基础工程来自 [dannysmith/tauri-template](https://github.com/dannysmith/tauri-template)。
- CLI 图标来自 [LobeHub Icons](public/icons/lobehub/README.md)，遵循其 [MIT 许可](public/icons/lobehub/LICENSE)。
- 符号字体来自 Nerd Fonts，许可见 [LICENSE-NerdFonts.txt](public/LICENSE-NerdFonts.txt)。

项目采用 [MIT License](LICENSE.md)。
