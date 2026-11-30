# Plugin Control Center 集成调研与实施建议

调研日期：2026-11-30（Asia/Shanghai）。目标应用：Statusline Studio。目标客户端：Antigravity CLI (`agy`)、Claude Code、Codex CLI。

状态：只读调研与方案，尚未实施。未安装、卸载或启停插件；未修改客户端配置、marketplace 或缓存。现有工作区有用户未提交的 Control Center 代码和计划，本文件为新增未跟踪计划，不修改这些变更。

## 结论

建议新增独立的「Plugins」维护中心，并将其作为三种客户端原生插件管理器的控制面板。每个客户端的 marketplace、插件身份、安装状态和作用域各自独立；用各自官方 CLI/界面执行生命周期操作。不要把插件拆解成现有的 MCP/Skills 条目再通过「同步」分发。

三家都已有插件/市场能力，但不是一个互通的插件市场：

| 客户端                  | 官方插件能力与发现                                                                                                                                                           | 官方管理入口                                                                                                                                                                                                                                                              | 主要边界                                                                                                                                                                                                                     |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Antigravity CLI (`agy`) | 插件可包含 Skills、MCP、agents、rules、hooks 和 scripts；支持 Google/partner marketplace，以及 GitHub、本地来源。支持根 `plugin.json` 与 `.antigravity-plugin/plugin.json`。 | `agy plugin list --json`；官方 CLI 列出 `install`、`inspect`、`enable`、`disable`、`uninstall`、`validate` 等命令。                                                                                                                                                       | 有全局及 workspace 情境；需由实际 CLI 版本确认作用域参数和更新语义。插件可包含运行时代码及 hook。                                                                                                                            |
| Claude Code             | 插件可包含 skills、commands、agents、hooks、MCP servers、LSP servers；marketplace 可来自 Git、本地路径或受管配置。                                                           | `claude plugin` 与 `claude plugin marketplace` 提供 list/install/update/enable/disable/uninstall 和来源管理；有 user、project、local、managed scopes。                                                                                                                    | 项目 marketplace 和插件启用受项目/来源信任设置影响；安装流程可能需要审核安装命令，不能在 UI 中无提示地自动接受。移除最后一个引用该 marketplace 的 scope 会连带卸载其插件并清理缓存/保存数据，必须提示级联影响。              |
| Codex CLI               | 插件包可组合 skills、MCP 配置、assets 和 hooks；既有 Codex 插件目录，也可使用本地/Git marketplace。                                                                          | 当前 CLI reference 将 `codex plugin` 和 `codex plugin marketplace` 标为 Stable。插件命令为 `add`、`list`、`remove`；marketplace 命令为 `add`、`list`、`remove`、`upgrade`。`list --json` 提供 installed/available、version、enabled、source、install/auth policy 等状态。 | CLI 没有 plugin update/enable/disable 子命令；`marketplace upgrade` 是刷新 Git marketplace source，不等于更新插件。交互式 `/plugins` 可浏览、启用/停用；`/hooks` 单独处理 hook 信任。项目插件设置还要求 trusted repository。 |

插件中的组件和各客户端支持度不同。安装同一 GitHub 仓库到三个客户端，不保证得到同样能力、作用域、安全状态或版本。因此插件记录应按客户端原生身份建模，跨客户端关联只能作为可选分组，不能表现为一次同步。

## 官方资料

以下为本轮核对的官方资料入口；文档与 CLI 能力会随客户端版本变化，实施时仍应与最低支持版本的 `--help`/JSON 输出做契约测试。

### Antigravity

- Plugins: https://antigravity.google/docs/plugins/
- Marketplace: https://antigravity.google/docs/marketplace/
- Build plugins: https://antigravity.google/docs/build-plugins/

### Claude Code

- Plugins: https://code.claude.com/docs/en/plugins
- Plugin CLI reference: https://code.claude.com/docs/en/plugins/cli-reference
- Install and manage plugins: https://code.claude.com/docs/en/plugins/install
- Plugin security: https://code.claude.com/docs/en/plugins/security
- Plugin marketplaces: https://code.claude.com/docs/en/plugin-marketplaces

### Codex

- Codex plugins: https://developers.openai.com/codex/plugins
- Codex CLI reference (`codex plugin`, marketplace commands): https://learn.chatgpt.com/docs/cli/reference
- Codex CLI slash commands (`/plugins`, `/hooks`): https://developers.openai.com/codex/cli/slash-commands
- Package your plugin: https://developers.openai.com/plugins/build/plugins
- Local marketplace: https://developers.openai.com/plugins/build/local-marketplace

## 当前代码的复用边界

- `src/components/control-center/ControlCenter.tsx` 已提供控制中心导航、查询刷新、全局/项目切换和操作确认；可复用页面外壳及 typed-command / TanStack Query 组织方式。
- `src-tauri/src/control_center/mod.rs` 的 `ResourceKind`/`Payload` 仅表达 MCP 与 Skill；其 catalog、revision、目标选择和文件部署契约不适合承载 native plugin lifecycle。
- `src-tauri/src/control_center/marketplace.rs` 的市场类型只覆盖 MCP Registry、Skills.sh 和 GitHub Skill 目录；不能将这些数据模型扩展成通用插件市场协议。
- `src-tauri/src/commands/control_center.rs` 的 `work()` 在文件配置操作期间持有 `CONFIG_LOCK`。插件 CLI 可能联网、等待确认或修改客户端自己的 cache/config，应在独立的插件命令路径运行，不能在持有该锁时等待子进程。
- `src-tauri/src/control_center/discovery.rs` 已有固定 CLI 解析、限时和限输出的版本检测，可复用其边界设计；插件命令还需要分离 stdout/stderr、解析 JSON、处理退出码、取消和超时。
- 现有项目 scope 是本应用按项目路径写 MCP/Skill 文件；它不等价于 Claude 的 `local` scope、Codex 的 trusted project 设置或 agy workspace 安装。应从每端原生状态读取和呈现 scope。

## 推荐设计

### 1. 独立的 Plugin Center 域

新增 Plugin 页面/面板，后端由按客户端区分的 adapter 调用各自 CLI。可先放在 `src-tauri/src/plugin_center/`，生命周期及状态模型不进入 MCP/Skills 的 `Catalog`、`Deployment` 或市场下载缓存。

插件记录采用 native identity，例如 `(client, marketplace/source, plugin id, native scope)`，状态由客户端查询结果主导。至少展示：来源和 marketplace、插件 ID/名称、版本或 Git ref、已安装/可用、enabled 状态、native scope、可识别的组件清单，以及客户端返回的 trust/install/auth policy。未知字段应保留原始信息或明示“不支持解析”，不可默默丢弃。

marketplace 来源也按客户端单独管理。V1 先显示和管理原生来源及其可用项；不做跨三端统一搜索、不把 MCP Registry/Skills.sh 冒充插件目录，也不下载并自行展开插件包。

### 2. 原生命令矩阵

| 能力              | agy                                            | Claude Code                                   | Codex CLI                                                                               |
| ----------------- | ---------------------------------------------- | --------------------------------------------- | --------------------------------------------------------------------------------------- |
| 读取安装/可用清单 | `agy plugin list --json`                       | `claude plugin list --json`（按支持版本解析） | `codex plugin list --json`，需用 `--available --json` 获取可用项                        |
| 来源管理          | 使用 CLI 支持的 marketplace/Git/local 能力     | `claude plugin marketplace ...`               | `codex plugin marketplace add/list/remove/upgrade`                                      |
| 安装/添加         | `agy plugin install ...`                       | `claude plugin install ...`，逐项处理命令审核 | `codex plugin add ...`                                                                  |
| 启用/停用         | `agy plugin enable/disable ...`                | `claude plugin enable/disable ...`            | 转到 `/plugins`；CLI 当前只提供 enabled 状态查询                                        |
| 移除/卸载         | `agy plugin uninstall ...`                     | `claude plugin uninstall ...`                 | `codex plugin remove ...`                                                               |
| 更新              | 先核实受测版本提供的 plugin 更新命令及版本结果 | `claude plugin update ...`                    | 不把 marketplace `upgrade` 误报成 plugin update；交由原生 `/plugins` 或后续官方接口处理 |

所有调用都必须由 adapter 构造固定可执行文件与 argv，不能将 marketplace URL、插件名或用户输入拼进 shell 命令字符串。Windows 上 `.cmd`/`.exe` 的启动方式需要单独做参数传递和引号测试。只使用官方 CLI 支持的 JSON 输出；不要从易变的人类可读文本推断 installed/enabled 状态。

### 3. 权限和信任体验

插件可能添加 hooks、scripts、commands、MCP servers 等行为。插件中心应在执行前展示准确的客户端、来源、版本/ref、安装 scope 和组件清单，并将 CLI 请求的命令审核、repo trust、hook trust、auth policy 原样反馈给用户。

初版禁止后台自动安装、启用、更新或执行插件代码；不在应用进程中运行插件 hook、validate script 或依赖安装器。更新与卸载都应明确确认。Codex 的 plugin enable 状态和 hook trust 是两件不同的事；Claude 项目 marketplace trust 也不能由本应用绕过。

命令 runner 限制可执行文件和命令集合，设置超时、输出上限、取消能力；记录操作结果但不记录凭据或敏感 stdout。外部 CLI 可能改写自身的原生配置，不能用本应用的 `CONFIG_LOCK` 声称可避免跨进程冲突；操作后重新读状态并提示关闭/刷新客户端。

### 4. 作用域与交付范围

第一阶段建议只提供各客户端官方 CLI 明确支持的 user/global scope，并从原生输出显示其他 scope。确认每种 CLI 的项目/workspace API 后，再逐端启用项目 scope；不把现有 project picker 的 scope 字符串直接传给插件命令。

V1 交付分三段：

1. 建立三端 CLI capability/version matrix，并用 JSON fixture 锁定清单、marketplace 和状态字段。
2. 增加只读 Plugins 页面：显示已安装项、可用项、marketplace、版本、scope、enabled/trust 状态及 CLI 不可用原因。
3. 在各 adapter 已验证的能力内增加来源/安装/卸载/启停/更新动作；对 Codex 尚无 CLI 动作的启停和更新直接引导原生管理器，不伪装成功。

以后如需跨市场搜索，可另做公共目录适配器；每个插件仍要提供逐客户端兼容声明，安装仍由原生 adapter 负责。

## 验收与验证计划

实现后必须满足：

- 三端 installed/available 状态来自原生 CLI，JSON 不兼容或 CLI 缺失时显示具体错误；只读扫描不写配置和插件缓存。
- 安装/卸载/启停/更新预览清楚显示客户端、来源、插件、目标 scope 和将调用的操作；用户取消时客户端状态不变。
- 同名插件在不同 marketplace/client/scope 下不会误合并；Codex marketplace refresh 不显示为插件更新。
- 插件动作不会触碰 MCP/Skills 的 catalog、备份、journal 或三端 MCP/skills 目录。
- 测试使用假的 CLI 可执行程序和临时配置根，覆盖 stdout/stderr、JSON schema 变化、非零退出、超时、取消、路径/argv 转义和版本差异；不得运行真实插件脚本或 hooks。

建议在仓库根目录 PowerShell 执行：

```powershell
npm.cmd run test:run -- src/components/control-center/plugins
cargo test --manifest-path src-tauri/Cargo.toml --locked plugin_center
npm.cmd run check:all
npm.cmd run build
git diff --check
```

手动验收使用 disposable CLI profile / 临时 marketplace，避免修改真实用户 plugin 状态；分别通过各原生客户端确认安装、enabled、trust、卸载及重启后的状态。现有 `check:all` 曾出现与 Control Center 无关的 `daily-cost` 并发测试失败，实施时应区分基线失败和新增回归。

## 回滚

应用代码仅撤销 Plugin Center 新模块和入口；不直接备份、覆盖或删除各 CLI 的 plugin cache。来源、安装、更新及卸载的恢复按对应 CLI 的原生命令进行；发现外部更改或版本漂移时停止并重新读取状态。移除本应用不会卸载任何插件或 marketplace。

## 待评审事项

本设计先限定为本机 Windows 三个 CLI 的原生管理；不涵盖桌面客户端之间的插件状态同步、跨机器团队目录、自建插件执行环境或统一安全审查服务。实现前应确定最低支持 CLI 版本及是否接受 Codex 启停/更新暂由原生 `/plugins` 管理器处理。按仓库规则，本轮到方案交付为止，未开始功能实现。
