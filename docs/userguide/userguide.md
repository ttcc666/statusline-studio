# Statusline Studio 用户指南

## Windows 安装与界面

日常使用请选择 `src-tauri/target/release/bundle/nsis/` 下的 release 安装包。构建命令为 `npm.cmd run tauri -- build --bundles nsis --ci`（工作目录为 `statusline-studio`），不带 `--debug`，启动时不会打开日志控制台。

工作台下拉菜单和颜色面板均在应用内打开。颜色可从色板选择，或输入 `#RRGGBB` 后点击「使用此颜色」。模块列表可独立滚动，搜索栏保持可见；图标按钮选择符号，旁边的勾选框控制是否显示。预览已内置离线 Nerd Font 符号字体，实际 CLI 终端仍需选择兼容字体。

设置中的「外观与语言」可调整主题和语言，「常规」可更改快捷面板快捷键。设置自动保存，CLI 草稿使用工作台的「保存草稿」。预检按文件展示变更前后值，路径和命令可以选择复制。

Windows/Linux 点击主窗口右上角的关闭按钮会退出整个应用，同时关闭隐藏的快捷面板并释放快捷键。需要保留后台运行时，请使用最小化；再次启动应用会显示并还原现有窗口。

## Getting Started

### Agent 控制中心

点击工作台顶部「Agent 控制中心」，可在同一个资源库维护 agy、Claude Code、Codex 的 MCP 和 Skills，安装到 Windows 当前用户目录或指定项目。顶部「安装作用域」切换全局与项目；「添加项目文件夹」选择现有目录，仅登记路径，不写配置，也不要求 Git 仓库。插件缓存、远程团队分发和共享 MCP 进程不在管理范围内。

左侧按「MCP 服务」「Skills」「客户端」「同步与恢复」分区，各区只显示自己的操作。MCP 与 Skills 各自提供「资源库 / 从客户端导入 / 公共市场」视图。资源库按名称和部署目标筛选，导入视图按来源客户端筛选；公共市场独立搜索网络资源。

1. 在「MCP 服务」点击「新增 MCP」，在弹窗内填写服务标识，选择 `Streamable HTTP` 或 `stdio`。HTTP 填地址和可选请求头；stdio 填可执行程序、JSON 参数数组和可选环境变量。控制中心不会运行这些第三方命令。
2. 在「Skills」点击「导入技能文件夹」，选择包含 `SKILL.md` 的文件夹。会保存整个目录快照，包括子目录、脚本、二进制资源和空目录；不会执行脚本。更新技能时，点击条目的「更新」重新选择来源。
3. 也可以在对应资源分区切换到「从客户端导入」，把客户端现有定义导入资源库。原客户端专属参数和禁用状态保留；无法翻译的专属参数会阻止跨端同步。需要跨端使用时，创建一份使用公共字段的新 MCP 定义，并自行确认等价的权限与运行参数。
4. 勾选资源在当前作用域的部署目标，前往「同步与恢复」，点击「预检同步」，核对项目路径、客户端和动作，再点击「应用到客户端」。同步覆盖当前作用域中 MCP 与 Skills 的全部已选目标，不受列表筛选影响。保存和勾选不会直接修改客户端。已有同名非受管资源内容不同时会报冲突，避免覆盖。
5. 需要移除当前作用域的受管副本时，取消对应目标，再预检并同步。只有全局和所有项目都已取消选择并移除部署，才可删除中央资源。恢复上次部署也只影响当前作用域；恢复后最新中央定义仍保留。
6. 在「客户端」查看三端实际配置路径、检测 CLI 版本，以及查看各自的重载与 OAuth 登录说明。

| 客户端      | MCP 用户配置                       | Skills 用户目录           |
| ----------- | ---------------------------------- | ------------------------- |
| agy         | `~/.gemini/config/mcp_config.json` | `~/.gemini/config/skills` |
| Claude Code | `~/.claude.json`                   | `~/.claude/skills`        |
| Codex       | `~/.codex/config.toml`             | `~/.agents/skills`        |

`CLAUDE_CONFIG_DIR` 覆盖 Claude 的根目录，此时 MCP 文件为该目录下的 `.claude.json`；`CODEX_HOME` 覆盖 Codex 的配置目录，Skills 仍使用 `~/.agents/skills`。请在启动应用前设置环境变量，页面显示实际路径。重叠目录不支持同步；链接、junction 和 `statusline_studio` MCP 保持只读。

项目安装使用以下相对所选项目根目录的原生路径：

| 客户端      | MCP                       | Skills           |
| ----------- | ------------------------- | ---------------- |
| agy         | `.agents/mcp_config.json` | `.agents/skills` |
| Claude Code | `.mcp.json`               | `.claude/skills` |
| Codex       | `.codex/config.toml`      | `.agents/skills` |

agy 与 Codex 的项目 Skill 共用目录，显示一个「agy + Codex（共享目录）」选项，一起安装或移除。MCP 及全局 Skill 仍可分别选择三端。中央定义与版本共享，各作用域的安装选择、备份和恢复独立；资源库可筛选「仅显示当前作用域已选资源」。

项目使用时仍需在客户端完成信任/批准：Codex 要求可信项目，Claude 的 `.mcp.json` 需要项目 MCP 批准。客户端可能同时加载全局或祖先目录资源，移除项目副本不代表全局同名资源停用。项目配置可能被 Git 收录，包含凭据时请自行决定排除或保存方式；应用不会改 `.gitignore` 或提交文件。

「移除项目登记」只移除列表记录，不删除项目文件夹；须先取消该项目的所有资源并同步移除，且没有待恢复部署。项目文件夹移动/删除后会报错，不会自动重建旧路径；有受管记录时先将目录恢复到登记路径再处理。

「文件已部署」仅表示配置文件与受管副本的状态。agy 可在 `/mcp` 中重载服务、执行 `/skills reload`；Claude 可在 `/mcp` 中重连或开启新会话，必要时运行 `/reload-skills`；Codex 需要重启后查看 `/mcp` 或 `/skills`。OAuth 仍在每个客户端完成，勾选 OAuth 只是登录需求标记，不会代理登录。技能中的平台专属指令和脚本依赖仍需要对应环境。

资源库、受管状态、备份使用 Windows 当前用户 DPAPI 加密，不能作为跨电脑分发包。MCP 的 `env` / `headers` 按原生契约写入客户端配置，可能包含明文凭据；预检会提示，列表与预检不回传内容。编辑时这些字段留空保留，填写 `{}` 清除。恢复部署只恢复文件和受管状态，资源库仍保留最新草稿。

应用前和恢复前都会检测外部修改。失败时会逆序补偿已完成的写入，并保留恢复记录；看到「恢复中断的部署」时，先完成恢复再继续编辑。遇到外部修改时会停止，不强制覆盖；先保留外部内容并修复冲突。恢复记录保存在应用数据目录的 `control-center` 中。该流程不是跨文件系统的原子事务，进程在目录切换中被强制终止等情况下可能需要人工处理，详见[开发文档](../developer/control-center.md)。

Skill 导入限制为 2048 个文件与目录、总文件内容 16 MiB、目录深度 32 层，`SKILL.md` 最大 512 KiB，需 UTF-8 和包含 `name`、`description` 的 frontmatter。控制中心只做基本结构检查；实际加载以各客户端为准。

### 从公共市场接入 MCP / Skills

在对应分区打开「公共市场」：

1. **MCP**：搜索 MCP Registry，打开条目详情，选择 HTTP、npm 或 PyPI 方式，填写必需参数/密钥，勾选目标后「配置并入库」。不支持的方式会显示具体原因。HTTP 保存远程地址；npm / PyPI 保存固定版本启动命令，包会在客户端首次启动时下载，需要本机已有 Node.js/npm 或 uv。
2. **Skills**：选择 Skills.sh 或 GitHub 来源，再输入关键词搜索（Skills.sh 至少 2 个字符）。GitHub 可以留空列出该目录中的 Skills。详情显示 `SKILL.md`、完整文件列表和固定 Commit；确认后「下载到资源库」。搜索名称与目录不同时会解析真实目录，无法唯一匹配时由你选择。
3. **管理来源**：Skills 的「管理仓库源」支持添加公开 GitHub 仓库、分支/标签/Commit 和子目录。默认提供 `vercel-labs/agent-skills`、`anthropics/skills`；也可粘贴 GitHub 目录 URL，此时要明确填入 URL 中的完整分支或标签（含斜线）。移除来源只影响搜索列表。
4. **统一接入**：入库成功后前往「同步与恢复」，核对当前作用域待变更，预检后应用到所选客户端。同源条目不会重复创建；切换到另一个项目后可直接「从资源库安装」，复用本地定义与凭据，无需重新下载或填写参数。

下载可取消；网络、限流或文件验证失败会明确显示错误，不会导入残缺 Skill。取消等待当前网络请求结束，最多受单次 20 秒超时限制。Skill 脚本不会在下载时执行，其 Python/Node、插件、环境变量等依赖仍需按原文准备；客户端重启与 OAuth 登录要求保持不变。公开市场不要求目录账户，但具体 MCP 服务可能需要自己的凭据。当前不支持私有 GitHub 仓库、自动版本升级、Git LFS 资源、链接和子模块。

### 更新 Skill

公共市场入库的 Skill 可在「Skills → 资源库」点击「检查上游更新」。应用查询原 GitHub 仓库默认分支中的同一目录，展示当前与上游 commit、两版 `SKILL.md` 和文件增删；确认「下载并更新」后下载完整目录，校验通过才替换中央库，随后进入「同步与恢复」预检并应用到所选客户端。已与上游 commit 一致时提示无需更新。

更新中央内容不会直接修改任何项目或全局副本。使用该资源的作用域会显示待更新，分别切换、预检和同步；本期不提供每项目参数覆盖或独立版本固定。仅改变项目 B 的安装选择，不会把项目 A 标记成内容待更新。

更新跟随仓库默认分支，不跟随最初下载时选用的其他分支或标签。仓库 commit 变化可能仅涉及其他目录，预览不代表所有同名文件的内容差异。上游目录移动/删除、网络或下载失败时会报错并保留旧版；不会自动寻找同名 Skill 替换。本地导入的 Skill 使用「从文件夹更新」。不在后台自动升级。

### 维护原生插件

打开「Agent 控制中心 → 插件」，选择 agy、Claude Code 或 Codex CLI。页面读取该端原生清单；「已安装」可筛选名称并查看原生元数据、版本和启用状态，「可用插件」显示客户端目录中的候选项，也可填写准确的 `plugin@marketplace` 标识进行安装。agy 还可填写其支持的 GitHub URL 或本地插件绝对路径。

Claude 与 Codex 的「市场来源」支持添加、移除和刷新来源；刷新只更新目录，不会更新已安装插件。所有更改先核对客户端、目标和命令参数，再执行；Claude 若要求审核市场声明的安装命令，会再次显示命令，需单独批准。

agy 支持安装、启停和卸载；Claude 还支持更新插件；Codex 当前的启停与更新需在原生 `/plugins` 中处理，hook 信任由 `/hooks` 管理。插件页只操作原生用户级配置，不使用上方 MCP / Skills 的项目作用域，Claude 项目级和受管安装在此只读。

插件可能包含 hooks、脚本、MCP 和其他组件，未报告的组件不代表不存在。来源信任、依赖和认证由原生客户端负责。移除市场可能连带卸载插件及删除缓存/保存数据，请核对影响。运行时可「停止 CLI 操作」；停止、超时或失败可能保留已完成的更改，应刷新清单并在原生客户端核实。本页不参与 MCP / Skills 的「同步与恢复」，也不在后台自动安装或更新。

### 自定义供应商

每个平台的供应商页面都有可展开/收起的「配置说明」，介绍保存与切换流程、协议要求和实际修改范围。字段旁的「?」支持悬停、键盘聚焦和点击，展示用途及对应的 CLI 文件/字段，按 Esc 关闭；Claude 的 Key 提示会跟随认证方式变化。仅保存在本应用的名称、agy 模型备忘等字段会明确标注，不会让人误以为它们直接写入 CLI。

在左侧选平台，点击工作区顶部的「供应商」。每个平台可保存多条配置：填写名称、Base URL、API Key 和模型，点击「保存供应商」，再点击列表中的「切换」，核对脱敏文件和字段后应用。保存不会改变 CLI；修改活动供应商后会显示「有待应用更改」。已有 Key 不回填，留空保留，勾选清除才删除保存的 Key。没有 Key 的供应商可以保存，不能切换。

| 平台        | 接入方式                                                                                                   | 生效要求                                                                      |
| ----------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| agy         | Gemini-compatible；Base URL 可留空使用官方 Gemini API。仅更新 `.agy_env` 和必要的 `modelProvider="gemini"` | 退出 CLI 后用已有 `agy` 函数重新启动；模型保留，在 CLI 中用 `/model` 选择     |
| Claude Code | Anthropic Messages-compatible；选择 Bearer 或 `x-api-key`；可选 Opus/Sonnet/Haiku 映射                     | 重启 Claude；应用写入用户 settings 的 env/model                               |
| Codex CLI   | Responses API；Base URL 包含供应商要求的路径（通常 `/v1`），不会自动补路径                                 | 0.172.0 或更新版本，重启 Codex；凭据由本地 PowerShell helper 解密，应用可关闭 |

agy 保留你已有的 `function agy`，不需要在每次切换时重写。首次接入请按项目文档 `agy/any-agy配置.md` 配置一次读取 `.agy_env` 的 PowerShell 函数；直接执行 `agy.exe` 会绕过该函数。模型拉取仍可使用，表单模型 ID 作为备忘，不会覆盖 CLI 当前选择。如果曾安装会注入默认模型的旧版函数，请从备份恢复原函数一次，然后新开终端。切到 Base URL 留空的官方 Gemini API 时会显式清空旧地址。

Codex 的供应商 ID 固定为 `custom`。列表中仍可保存多个供应商，切换时更新同一个 `model_providers.custom` 的连接与凭据引用，保留额外配置字段。切换成功后请退出并重新启动 Codex 才会生效。绑定 `custom` 的会话可继续使用新连接；旧会话可能保留自己的模型，需确保新供应商支持。以前绑定 `studio_*` 或其他 ID 的会话及其配置不自动迁移。

「恢复上次切换」恢复前一份配置和活动供应商；文件已被其他程序修改或前一供应商已删除时会拒绝覆盖。旧版包含 agy 启动脚本的备份不再允许恢复，下次切换会创建新的连接配置备份。「切回官方配置」清除自定义路由和认证，Codex 切到 `openai`；Claude/Codex 默认模型恢复到首次管理前的值，agy 保留当前模型。它不会登录账号或删除已有登录缓存。活动供应商须先切走才能删除。

供应商库、部署记录和新备份使用 Windows 当前用户 DPAPI 加密，只适用于同一 Windows 用户/电脑。按 CLI 契约，当前 agy Key 会出现在 `~/.agy_env`，Claude Key 会出现在用户 settings；Codex TOML 不含 Key。旧明文状态栏备份保持只读兼容，不自动重写。项目设置、受管设置、环境变量及 CLI 参数仍可能覆盖用户级配置。

填写 Base URL 和 API Key 后可点击「获取模型」，无需先填名称、模型或保存供应商。Key 留空会使用该供应商已保存的 Key；勾选清除时必须重新提供 Key 才能取模。拉取后点击默认模型或 Claude 三个映射字段旁的选择按钮，按名称/ID 搜索，选中后填写真实模型 ID；也可继续手填。拉取不会自动覆盖已填模型。

「刷新模型」重新查询当前连接。修改地址、认证方式、Key 或切换平台后旧列表失效。不支持列表接口的网关会显示 404/405；认证失败、限流、网络/证书异常和超时分别提示，可重试或手填。仅主动点击才联网读取模型元数据，不发送对话或推理请求，不保存或部署配置。

应用成功只代表本地文件写入成功；模型列表可读取也不保证模型具有推理权限或支持 Responses/工具调用。字段与实现依据见[供应商开发文档](../developer/providers.md)。

### 状态栏与标题

1. 在左侧选择 Antigravity CLI、Claude Code 或 Codex。修改状态栏、标题栏和外观，再用模拟数据核对预览。点击「保存草稿」将当前 CLI 的草稿保存到应用数据目录。
2. 在右侧的源码页签中检查生成的脚本与配置片段，可复制或另存。Windows PowerShell 5.1 可直接使用导出的带 BOM 的 `.ps1`。
3. 点击「预检变更」，核对文件和配置项后应用。关闭并重开对应 CLI，用实际终端确认生效。Nerd Font 图标需要在终端中配置相应字体。

agy 的 Windows 状态栏命令使用 `cmd` 的 `^` 转义路径中的空格和特殊字符，不要再给整条路径添加双引号。如果旧版本启动提示 `statusline-studio.cmd` 无法识别，请用新版本重新预检并应用配置。

Codex 默认提供原生字段。本轮官方能力对齐基线为 Codex 0.172.0，建议使用此版本或更新版本；实验 MCP 模式还需要 PATH 上的 Python 3。实验模式根据终端宽度自动换行。PR 编号和任务进度请在原生模式选择。只改终端标题时，可用标题页中的「仅预检标题变更」。从 MCP 切回原生显式设置 `status_line_provider="default"`，可以覆盖较低配置层的 MCP provider；已有 MCP server 定义仍保留。

Antigravity CLI 标题页可选原生 `title.command`、`OSC 0`、暂停更新或不管理标题。原生模式生成独立 `statusline-studio-title.ps1/.cmd`，支持「仅预检标题变更」。暂停仅设置 `title.enabled=false`，保留原 command；从 OSC 切换时要完整预检并应用，才能同时停止状态栏脚本的标题写入。原生与 OSC 互斥；切到不管理时恢复本应用覆盖的值，保留部署后被其他程序修改过的标题配置。选择「会话标题」字段后，手动名称优先于 CLI 自动标题。标题脚本不写费用账本或计时数据；主代理空闲而子代理运行时显示 `SUB N`，后台服务器不会导致工作中误报。活动指示器为固定 `*`，不是连续动画。

Claude Code 标题页支持「原生标题」「OSC 自定义标题」「关闭标题更新」「不管理标题」：原生交给 Claude，OSC 使用勾选的字段，关闭模式停止原生和自定义写入，不管理按所有权恢复工作台原先覆盖的值。原生模式还可设置「标题跟随会话重命名」；「终端标签页/任务栏进度」与状态栏字符进度条独立。两项均有保留现有、开启、关闭三个选择。

Claude 的 OSC 和关闭模式设置 `CLAUDE_CODE_DISABLE_TERMINAL_TITLE=1`，也会停止自动会话命名和终端会话状态报告。因此「会话名称」可显示已有名称或 `/rename` 手动名称；新会话不能依赖自动命名。终端进度设置不能保证覆盖这个禁用行为。见 [Claude 官方环境变量说明](https://code.claude.com/docs/en/env-vars)。agy 原生标题支持「后台任务数」；零或缺失时省略，空闲主代理仍显示 `READY`。

### 官方数据字段与标题

1. 在模块列表中打开「显示高级官方字段」、搜索 JSON 路径，或选择 `JSON · 分组`，可启用官方原始字段：agy 46 项、Claude 71 项、Codex MCP 41 项。例如 agy 的子代理角色/状态和各配额窗口，Claude 的工作目录、消费限额金额、缓存未命中明细，Codex 的审批执行方、权限、Credits 和配额窗口分钟数。新增项默认关闭，已启用的高级项始终出现在默认列表中，原有常用组合模块仍可使用。
2. agy / Claude 的「标题」支持同一批官方数据，可按名称、路径搜索、按分组筛选，并独立勾选、排序。数组显示 `1=值, 2=值`；字典显示 `键=值`。缺失/null/空集合隐藏，0 和 false 正常显示。原始字段不换算单位，字段名称会注明 Token、毫秒、Unix 秒等。
3. Codex 原生标题已支持全部 25 项，包括上下文、配额、Token、Credits、费用、线程 ID、推理档位、Fast、Daybreak 和版本。普通项以 `|` 分隔，活动指示器旁用空格。勾选管理标题但清空所有项会关闭标题；取消管理则保留现有配置。旧草稿的 spinner/project/thread 自动迁移，不改变原顺序或启用状态。
4. 原始路径和标识会在真实终端中按选择显示，捕获及导出样本会脱敏。transcript_path 只显示路径，不打开文件。模拟值仅用于布局；使用「诊断」验证真实 CLI 提供的数据。
5. Claude Prompt Cache 与消费限额比例需要 v2.1.251+，缓存失效原因需要 v2.1.260+；消费金额/限额/周期需要 CLI 和 gateway 均为 v2.1.284+。部分字段只有首次响应、关联仓库或获得对应账户能力后才出现。字段详表见[官方能力覆盖](../developer/statusline-official-coverage.md)。

### 扩展指标与显示规则

- Claude：完整预设包含 5 小时/7 天剩余配额、重置倒计时、缓存冷热/TTL/失效原因、推理档位、Fast/Thinking、会话名称和 PR 审核。`prompt_cache` 需要 v2.1.251+，失效原因需要 v2.1.260+，且缓存/配额通常在首次响应后才出现。窗口可独立缺失；已到期显示 `refresh pending`，不假定额度恢复。
- Claude 缓存命中率优先使用 `prompt_cache.hit_ratio`；旧版本没有整个 `prompt_cache` 时，使用当前响应的缓存输入占比。两者统计范围不同，不能据此推算整场费用。
- agy：配额池可选 `auto`、`all` 或具体池。无法确认模型映射时显示所有可用具名窗口。只有数量的窗口显示剩余数量，不伪造百分比。`cost.total_usd` 已含子代理成本，单独显示子代理费用不再累加。
- Codex MCP：缓存读取占比为 `cache_read_input_tokens / total_input_tokens`；输入总量已含缓存。分别显示 read/write/other 输入；分母为零时不显示比率。provider 不提供缓存 TTL、TTFT 或终端宽度，布局沿用 CLI 原生换行。
- 外观页可选择分段、方块、圆点、ASCII 进度条或关闭。上下文使用越多越危险；配额剩余越少越危险。阈值在失焦后校验，非法输入有文字提示且不会应用。模型覆盖使用完整且区分大小写的 ID。
- agy/Claude 开启截断及自适应布局后，先缩短路径，再隐藏低优先级模块，最后按字符显示宽度截断。已触发的警告优先保留。模块优先级 0 最低、2 最高。
- Claude 的 padding 是左右每侧的留白。开启自动截断且已知终端宽度时，内容预算为 `COLUMNS - 4 - 2 × padding`；80 列、每侧 10 列时可用 56 列。预算耗尽显示空行；关闭自动截断时不限制脚本内容宽度。
- Git 工作区变更合计 staged 与 unstaged 的增删行，以 `*` 表示 dirty、`?N` 表示未跟踪文件数、`bin:N` 表示二进制文件数。两个 diff 都涉及的同一二进制文件只计一次。Claude「会话修改行数」仍来自官方 cost 字段，与 Git 工作区统计独立。Git 查询只读、限时并缓存，关闭相关模块不查询 Git。

### 多行、文字样式和边框

1. 在 agy 或 Claude 的「外观」中用「新增内容行」增加行，在模块列表的行号选择器中分配模块。内容行可以上下移动；仅空行可以删除，输出时会省略空行。最多 128 个内容行，默认仍是两行。
2. 点击每个模块的「文字效果」，分别启用加粗、斜体和下划线。颜色面板可以选择终端默认色或 RGB；「自定义背景」控制状态栏背景。颜色关闭后仍可保留文字效果，实际显示取决于终端支持。
3. agy / Claude 的「字符边框」支持无、单线、圆角、双线和 ASCII；可包围整个区块或逐行包围，设置边框颜色、左右/上下内边距，以及适应内容或填满可用宽度。宽高不足时先缩减留白，再按需去掉边框或减少内容行。关闭自动截断时不保证外框适合终端宽度。Codex 不提供边框。
4. Claude 模块的「链接」填写完整 HTTP(S) 地址，失焦后应用；非法地址显示错误并保留之前的有效值。终端以 OSC 8 输出，右侧预览可点击打开。agy 不展示链接控件。
5. Claude 开启「按终端高度限制输出」后，预算为 `LINES - 主区域保留行数`，最低为 0，边框也计入预算。默认保留 8 行；模拟页可以填写终端高度，0 代表未知、不限制；真实诊断沿用模拟页的 COLUMNS 和 LINES。未启用此选项时不会按高度删行。
6. agy 的「自定义状态栏」可保留现有、启用或禁用；「内置状态栏」可保留、叠加或替换；上方空行可选择由工作台管理。默认均保留已有设置。这里的空行不同于边框内边距，脚本不会重复添加。右侧展示自定义脚本输出，CLI 内置内容由 agy 自己显示。agy 刷新最短 300ms，超时 5 秒，不提供自定义刷新间隔。
7. Codex MCP 模式的颜色面板增加基础命名色、主题色和全部 `status-*` 语义色；模块、分隔符和背景均适用。支持文字效果、链接及提示、非负安全整数间距，以及自动换行/保持单行。预览主题色为近似值，实际颜色由 Codex 主题决定。开启阈值颜色时，告警色优先于模块颜色。
8. Codex 原生模式可选择、排序或删除全部 33 个官方字段；空列表隐藏状态栏。切换原生/MCP 会保留两种模式的草稿。MCP UI 超出官方大小、节点、深度或文本限制时会报错，诊断页可查看详情。

调整后先保存草稿，再使用「预检更改」检查并应用到目标 CLI。安装新版应用不会自动更新已部署的脚本。旧草稿默认不开启边框、新文字效果或链接。

### 自定义边框和进度条

1. agy / Claude：进入「外观」→「字符边框」→「自定义」，分别填写左上、右上、左下、右下、横线、竖线。每项须为占一列的可见字符（例如 `╭ ╮ ╰ ╯ ─ │` 或 `+ + + + = !`）；不接受汉字、emoji、组合符和控制符，以保持框线对齐。边框颜色、范围、留白和宽度仍在原来的设置中调整。
2. agy / Claude / Codex MCP：在「进度条」选择「自定义」，设置填充字符、空白字符、1–64 格长度、左右装饰（各最多 8 个字符，可留空），以及是否显示百分比。例如填充 `=`、空白 `.`、10 格、装饰 `[` / `]`，50% 显示为 `[=====.....] 50%`。空白字符可以使用空格；百分比开关只影响带进度条的上下文和配额模块。Codex 原生模式不提供这些设置，也不提供边框。
3. 点击「应用自定义样式」更新预览；输入非法时显示文字说明并聚焦错误字段，继续使用上一份有效样式。切换到内置样式不会清除已应用的自定义参数。
4. 填写「个人预设名称」，点击「应用并保存预设」，即可在列表中载入或删除。每个 CLI 的边框和进度条各最多 32 个预设，名称不能重复。边框预设只保存六个字符，进度条预设保存全部进度条参数；预设随当前 CLI 的草稿保存，需点击「保存草稿」才能在重启后保留。
5. 保存草稿后，使用「预检更改」并应用，才会更新终端中已部署的样式。实际字符字形受终端字体影响。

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

Claude 的「上下文 In/Out」表示最近一次响应后的上下文用量，不是整场会话累计用量。「今日累计」保存本机已观察会话的最新累计费用，并减去本日基线：昨天记录 $9，今天同一会话累计 $10，则今日显示 $1。重复刷新不会重复累加；费用下调和明确的零值更新记录，缺失或 null 保留已有记录。当日增量最低为零。

换日以此前最后观察到的累计费用作为基线，不能精确分摊午夜附近未采样的费用。首次看到且没有历史基线的会话会计入其完整累计值；已经丢失的历史和旧版错误分摊无法恢复。该统计是本地估算，不是账户账单，也不会扫描聊天历史。

重新部署新版脚本后，首次读取旧账本会在同目录保存逐字节副本 `daily_cost.json.before-baseline.bak`（agy/Claude）或 `daily_cost_cache.json.before-baseline.bak`（Codex），随后增加 `baseline` 字段。同日升级保留原金额，跨日升级用旧累计值建立基线。备份仅创建一次；后续刷新不会覆盖它。并发刷新通过锁协调，锁或写入失败会报错，原账本保持完整。

需要回退账本时，先退出对应 CLI 的所有会话，另外保存当前账本，再把 `.before-baseline.bak` 复制回同目录原文件名，并部署旧版脚本。该备份只包含升级时的数据，回退后不含升级后的费用记录；界面的「恢复备份」用于配置及脚本，不自动恢复费用账本。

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
