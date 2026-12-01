# Agent 控制中心

Windows MCP / Skills 中央资源库，支持全局和指定项目安装，入口为 `src/components/statusline/StatuslineStudio.tsx`。实现只分发原生配置与文件；应用关闭后 CLI 仍独立工作。未引入 Gateway、数据库或新增生产依赖。

控制中心另有独立的「插件」分区，通过各 CLI 的原生管理接口维护插件；它不加入本文 MCP / Skills 的 catalog、同步或恢复流程，详见[原生插件维护中心](./plugin-center.md)。

## 模块与数据流

| 文件                                                         | 职责                                                                  |
| ------------------------------------------------------------ | --------------------------------------------------------------------- |
| `src/components/control-center/ControlCenter.tsx`            | 四区导航、状态读取与操作编排                                          |
| `src/components/control-center/ResourcePanel.tsx`            | MCP / Skills 各自的资源库、发现导入、公共市场与本地筛选               |
| `src/components/control-center/MarketplacePanel.tsx`         | 公共目录搜索、分页、来源选择与入库后同步入口                          |
| `src/components/control-center/MarketplaceInstallDialog.tsx` | 安装方式、参数与目标选择，Skill 文档/文件预览及取消下载               |
| `src/components/control-center/MarketplaceSourcesDialog.tsx` | GitHub 公开仓库、ref 和子目录管理                                     |
| `src/components/control-center/ResourceEntry.tsx`            | 资源条目、编辑与删除入口、目标勾选和逐端状态                          |
| `src/components/control-center/ClientPanel.tsx`              | 三端配置路径、版本检测与加载说明                                      |
| `src/components/control-center/SyncPanel.tsx`                | 待核对资源、全库预检与部署恢复                                        |
| `src/components/control-center/McpEditor.tsx`                | shadcn Dialog 表单、提交校验、一次性凭据输入                          |
| `src/components/control-center/ControlConfirmation.tsx`      | 模态确认、路径与动作清单                                              |
| `src/services/control-center.ts`                             | TanStack Query 状态读取                                               |
| `src/lib/commands/control-center-commands.ts`                | typed commands 入口；凭据不进入 mutation cache                        |
| `src-tauri/src/commands/control_center.rs`                   | typed Tauri commands、原生目录选择、`spawn_blocking` 与 `CONFIG_LOCK` |
| `src-tauri/src/control_center/mod.rs`                        | 模型、用户目录与环境覆盖解析                                          |
| `src-tauri/src/control_center/mcp.rs`                        | JSON / TOML 保留式合并、原生字段映射                                  |
| `src-tauri/src/control_center/skills.rs`                     | 目录快照、链接拒绝、暂存与目录切换                                    |
| `src-tauri/src/control_center/store.rs`                      | DPAPI 资源库、修订校验、发现与状态                                    |
| `src-tauri/src/control_center/deployment.rs`                 | 预检快照、受管归属、批次补偿、恢复 journal                            |
| `src-tauri/src/control_center/discovery.rs`                  | 显式检测 CLI 版本，固定 `--version` 命令，限时限输出                  |
| `src-tauri/src/control_center/marketplace.rs`                | 市场模型、来源存储、并发下载状态与入库提交                            |
| `src-tauri/src/control_center/marketplace/network.rs`        | 公共 HTTPS 请求、缓存、取消与 Skills.sh 名称解析                      |
| `src-tauri/src/control_center/marketplace/registry.rs`       | Registry 目录和 HTTP / npm / PyPI 参数转换                            |
| `src-tauri/src/control_center/marketplace/github.rs`         | 固定 commit、完整 Skill 目录验证与下载                                |

表单保存中央定义，目标勾选保存修订。预检生成仅含名称、路径、动作、文件数量的计划，完整 before/after 留在 Rust 内存。应用通过计划 ID 消费一次计划，任何失败后都必须重新预检。版本检测不调用 `mcp list`，避免自动启动现有第三方服务。

控制中心复用现有 shadcn/ui：垂直 Tabs 划分 MCP、Skills、客户端、同步与恢复；资源分区内使用二级 Tabs 切换资源库、发现导入和公共市场，Item 展示资源，Checkbox / RadioGroup / Field 组织输入。客户端筛选在资源库匹配所选目标，在发现页匹配来源端；公共市场使用自己的搜索和来源选择。同步始终覆盖两个资源库的全部已选目标，与当前列表筛选无关。编辑使用 Dialog，部署/删除使用 AlertDialog；内容独立滚动，按钮固定在底部，关闭后返回触发按钮，忙碌时禁止关闭。Tabs 以边框标识选中状态，支持键盘方向键。

范围工具栏使用 DropdownMenu 管理项目；完整路径和资源来源版本通过原生 details 按需展示，CopyControlValue 复用 command 层的剪贴板操作。TargetPicker 使用 Badge 与图标表达部署状态，共享目录仍成组选择；文件部署与客户端运行状态分开说明。MCP / Skills 的待核对操作条置于滚动容器之外，数量由完整 ControlStatus 计算，直接复用预检确认流程并遵守范围锁定。PluginPanel 保留自己的刷新入口和原生状态，客户端 ToggleGroup 为受控单选，不能取消当前选中项。

客户端筛选使用 Select 的应用内弹层，删除说明使用 Tooltip；受管资源的删除按钮保留键盘焦点以阅读禁用原因，通过 `aria-disabled` 和操作入口共同阻止删除。MCP 表单设置 `noValidate`，提交时读取约束有效性并用 FieldError 展示必填、地址格式和 JSON 错误；错误与字段关联，焦点移到错误摘要，不使用浏览器原生校验气泡。

## 配置适配契约

| 平台   | MCP 文件                                         | 远程地址 / headers              | Skills                    |
| ------ | ------------------------------------------------ | ------------------------------- | ------------------------- |
| agy    | `~/.gemini/config/mcp_config.json`，`mcpServers` | `serverUrl` / `headers`         | `~/.gemini/config/skills` |
| Claude | `~/.claude.json`，`mcpServers`                   | `type: http`、`url` / `headers` | `~/.claude/skills`        |
| Codex  | `$CODEX_HOME/config.toml`，`mcp_servers`         | `url` / `http_headers`          | `~/.agents/skills`        |

`CODEX_HOME` 缺省为 `~/.codex`。`CLAUDE_CONFIG_DIR` 设置时，Claude 使用该根目录中的 `.claude.json` 与 `skills`。仅接收绝对路径，部署禁止目标路径相互包含或重合。agy 的 MCP 路径与状态栏的 `antigravity-cli/settings.json` 不同。

发现阶段独立扫描每个客户端的 MCP 与 Skills：MCP 配置损坏不影响有效 Skill 的发现和导入，Skill 目录读取失败也不隐藏已发现的 MCP。两类错误同时保留在客户端状态中，并标明 `MCP` / `Skills` 来源；同步预检仍拒绝损坏配置。

支持 stdio 的 `command`、字符串数组 `args`、`env`；支持 Streamable HTTP 的地址、静态 headers 与 OAuth 需求标记。不支持 SSE。`oauth` 需求标记不写成通用原生字段，也不代表完成认证。原始 JSON/TOML 中不相关条目保留，TOML 使用 `toml_edit` 保留未修改部分的格式与注释。

存量导入保留来源客户端的未知字段和 disabled/enabled 设置。若这些字段不能通过公共模型表达，部署到其他客户端会明确报错，避免丢失权限限制、工作目录、动态凭据或 OAuth 参数。编辑已导入条目不能改变 transport。资源标识固定，改名需新建。`statusline_studio` 由原状态栏模块管理，不能接管。

MCP 名称按所选客户端检查：选择 Claude 时只允许字母、数字、连字符和下划线，并拒绝内置 MCP 保留名称 `workspace`、`computer-use` 和 `claude-in-chrome`；仅选择 agy / Codex 时仍允许安全名称中的点号及这些名称。手动保存、目标切换、市场入库、存量导入及同步预检共用校验，旧资源可取消 Claude 目标后继续同步；Skill 文件夹名称规则不变。

从 Claude 导入的 `command`、`args`、`env`、`url` 或 `headers` 中包含 `${VAR}` / `${VAR:-default}` 等占位表达式时，仅在 Claude 保留原值。跨端预检明确报错，不将表达式当作静态值分发，也不在工作台展开或固化凭据。用户将当前定义改为静态值后可重新跨端同步。

## 持久化和部署

数据在应用 local data 的 `control-center/` 下，`catalog.bin`、`state.bin`、`backup-*.bin`、`pending.bin` 都使用 CurrentUser DPAPI。中央版本为 2，最多 256 项资源、128 个项目；单次序列化超过 128 MiB 会在任何目标写入前失败。资源配置和备份可能较大，尚未做增量压缩、历史清理或跨电脑导出。

### 项目作用域

`projects.rs` 负责项目注册、路径校验与 `Locations` 解析。命令显式接收 `scope: Option<String>`：`None` 为全局，字符串为已注册项目 ID，不接收客户端提供的任意目标路径。`catalog.projects` 保存规范化绝对路径；注册不写项目文件。拒绝不存在的目录、符号链接/junction、全局配置根、中央数据目录和跨作用域物理目标重叠。全局和项目入口都会重新检查目标重叠，防止更改全局配置根后误写已登记项目。每次项目 IO 重新检查路径，删除/移动不会静默重建。

项目原生路径：agy MCP `.agents/mcp_config.json`，Claude MCP `.mcp.json`，Codex MCP `.codex/config.toml`；Claude Skill `.claude/skills`，agy/Codex Skill 共享 `.agents/skills`。后端校验共享 Skill 目标成组选择，只由 agy 生成物理补丁，但为两端记录 binding。只有这对精确相同的路径允许重叠。

`Resource.targets` 保持全局含义，`project_targets[id]` 保存项目安装选择。定义、凭据、下载和来源版本共享；`Locations.state_dir()` 将项目 state/backup/journal 放在 `projects/<id>/`，全局保留原路径。判断部署状态时比较内容而非 catalog 修订号，避免另一项目选择变化触发多余更新或备份。中央资源删除检查所有作用域；项目移除要求无安装选择、部署记录或 pending。

v1 catalog 读取时以空项目集合解释；首次写入 v2 前将原始加密字节保存为 `catalog-v1.bin`，之后原子写 catalog。写入失败保留原 catalog。旧 `Backup.locations` 缺少 project 字段按全局解释；存在任意作用域 pending 时先恢复，再允许中央库修改。恢复兼容旧全局备份和 journal，回退旧程序前需保留新版数据并先处理项目副本，不能直接覆盖升级后的修改。

UI 使用 `['control-center', scope]` 查询键；切换后重新挂载工作区，清除旧计划与编辑状态。编辑、下载和应用期间锁定作用域，命令始终捕获发起时的 scope；预检计划包含项目路径，apply 校验完整 Locations 和 catalog/state 快照。公共市场匹配已有 origin 时直接保存当前安装选择，复用中央定义且不请求详情。Skill 上游更新只改中央快照，各作用域需分别同步。

客户端信任、Claude 项目 MCP 批准和 OAuth 由客户端处理；应用不改信任设置或 `.gitignore`。本期不做每项目参数覆盖、版本固定或路径重映射，也不汇总全局/祖先配置的最终加载结果。

### 写入和恢复流程

1. 预检检查已受管条目未漂移；同名非受管 MCP 只有当前内容匹配期望值或显式导入的原值才可接管。Skill 需完整树内容一致。
2. 计划记录 catalog/state 与所有相关目标的快照。确认时再次验证；`CONFIG_LOCK` 只协调本应用内部的配置模块，不锁其他 CLI。
3. 写入加密备份及 `pending.bin` 后，顺序应用配置与目录补丁，最后写受管状态。文件通过现有 `atomic_write` 发布，技能在同父目录暂存，依次 rename 原目录与新目录。
4. 失败时逆序补偿已完成的补丁；补偿也检查当前内容，外部改动不会被强制覆盖。journal 在失败时保留，阻止进一步编辑与同步。
5. 恢复检查各补丁处于 before 或 after 状态，只撤销实际完成的部分。恢复上次部署同样验证所有目标；恢复成功后删除 journal。恢复文件和受管状态，保留中央最新草稿。

这是有补偿的顺序批次，不是跨多个配置目录的原子事务。外部进程在检查和写入之间仍有竞争窗口，UI 提醒先关闭会写配置的会话。进程在技能目录的两次 rename 之间退出时，原目录可能在 `.studio-skill-*/old`；恢复会因快照不匹配而拒绝覆盖，应保留目录与加密 journal、人工将原目录放回原位后重新恢复。目录写入失败且原目录恢复也失败时，错误会给出保留路径。

Skills 使用完整文件/目录树，二进制保留原字节，空目录用 `None` 表示；不保留 ACL、时间戳和 NTFS alternate streams。拒绝 symlink、junction、祖先 reparse point、相对路径逃逸与大小写重复。文件内容上限 16 MiB，条目数 2048，深度 32，`SKILL.md` 512 KiB。frontmatter 只检查基本结构和必需字段，不包含完整 YAML / Skill 语义验证。

## 公共市场契约

- MCP 使用 MCP Registry `/v0.1/servers` 的匿名搜索、cursor 分页和固定版本详情，仅展示 active 条目。支持 Streamable HTTP，以及 `npx -y package@version` / `uvx package==version` 的 stdio 配置。完整映射具名/位置参数、环境变量、headers、模板变量、必填值和 choices；不执行安装命令。MCP 包由客户端首次启动时下载，因此 Node.js/npm 或 uv 仍需用户环境提供。
- SSE、OCI、MCPB、自定义 registry/runtime、重复参数、未声明变量和无法表达的参数明确显示原因，不自动降级。停用的 Smithery 代理地址不自动接入。OAuth 仍由各客户端负责。
- 切换 MCP 安装方式会清除参数和 OAuth 选择。后端在应用全部安装选项后重新校验，拒绝 stdio 携带 OAuth 等 HTTP 设置，避免资源入库后无法编辑。
- Skills.sh 使用当前 CLI 的匿名 `/api/search`（非需要 OIDC 的 `/api/v1/`）。非 GitHub 搜索结果提供来源链接，不伪装成可下载资源。Skill 名称按 `SKILL.md` frontmatter 核实，不假设名称等于目录；无效候选单独标出原因，不阻断其余候选，有歧义时展示候选目录。网络读取失败仍明确报错。
- GitHub 浏览列表最多返回 200 项，超限需缩小搜索或子目录。单个 Skills.sh 详情不受这个列表上限影响：先从完整树索引定位同名目录并核实文档；仓库超过 200 项且无法唯一核实时，直接提供固定 commit 的目录供用户选择，避免逐个读取数百份文档。较小仓库仍通过元数据解析名称与目录不一致的 Skill。
- GitHub 默认来源为 `vercel-labs/agent-skills` 与 `anthropics/skills`，支持添加任意公开 `owner/repo`、ref 和子目录。目录 URL 需要显式输入完整 ref，以支持包含斜线的分支。通过 Commits API 固定 commit、读取目录 tree、从 raw 下载全部普通文件。二进制与子目录保留；不执行 Skill 脚本、不安装其外部依赖，也不保证平台专属指令跨端兼容。
- 请求使用现有 reqwest/native TLS 和系统代理，只允许 Registry、Skills.sh、GitHub API/raw，禁止重定向。连接 5 秒、单次请求 20 秒、完整操作 120 秒、最多 256 次请求；JSON 8 MiB、Skill 16 MiB/2048 条目/32 层。GitHub truncated tree、路径穿越、Windows 保留名称、大小写冲突、链接/子模块、LFS 指针与中断下载均报错。限流显示 HTTP 状态及 retry/reset 信息；不自动重试。
- 网络请求位于 `CONFIG_LOCK` 外；完整下载到临时目录、按现有 Skills snapshot 验证后才入库。入库时在锁内重读 catalog，复核同名/同源冲突、取消与恢复状态。网络错误、取消或保存失败不会留下半个 catalog 条目。取消等待当前请求返回或超时后生效；已经完成提交的操作不撤销。
- `market-sources.bin` 使用 CurrentUser DPAPI 保存 GitHub 来源；catalog 新增可选 `origin`（稳定来源 ID、发现 ID、URL、版本/commit），旧版无 origin 数据可直接读取。Skill 源目录保留在 `control-center/downloads/`，catalog 同时包含完整快照。手动导入不同 Skill 内容会清除旧 commit 标记。删除来源不会移除已入库资源；缓存尚不自动清理。
- 查询和详情使用 5 分钟缓存；后端缓存最多 32 项且单项不超过 1 MiB。用户填写的凭据仅在表单与 typed command 中传递，进入 DPAPI catalog，不进入查询缓存和日志。最多同时下载 3 项，安装按钮在操作中禁用。

所有市场资源先保存到中央资源库，客户端写入统一通过既有「预检同步 → 应用到客户端」。下载与入库不直接接管三端配置。

### Skill 上游更新

`marketplace/updates.rs` 从旧 `origin.id` 的 `github:owner/repo/path` 还原仓库与精确目录，不改 catalog schema。`check_control_skill_update` 查询默认分支 HEAD，显式绕过网络缓存；相同 commit 返回无更新，否则返回固定 commit 详情、旧 SKILL.md 和文件增删。原始下载分支没有保存在 origin 中，因此界面明确说明更新跟随默认分支。

`update_control_skill` 在锁内读取资源和 revision，在锁外复用 GitHub 固定 commit 的完整下载/校验，再在锁内重读资源、复核 revision 和来源身份，递增修订并复用安装的 `publish` 发布。新目录独立暂存，catalog 原子保存失败时自动清理新缓存，旧目录与快照保留；名称、ID、所选客户端和发现来源保持不变。下载使用既有取消注册；恢复中断状态阻止提交。更新成功仅进入同步页，不直接写客户端配置。

## 验证命令

在仓库根目录 PowerShell 执行：

```powershell
cargo test --manifest-path src-tauri/Cargo.toml --locked control_center
npm.cmd run test:run -- src/components/control-center
npm.cmd run check:all
npm.cmd run build
```

Rust 测试全部使用临时配置根，不修改真实三端配置。覆盖映射、未知字段、加密、完整技能目录、外部变更、修订冲突、接管/移除/恢复、文件占用失败补偿、进程中断 journal 和 junction。前端使用 typed command mocks，验证分区隔离、名称/客户端筛选、空结果、键盘切换、弹窗取消及焦点返回，以及保存与部署分离、三端计划确认、失败后计划失效、导入、恢复及凭据保留/清除。

市场测试使用本地 HTTP fixtures 验证分页、限流、固定 commit、名称/目录不同、二进制、LFS、truncated tree 和下载中断；临时目录测试验证旧 catalog、重复入库、取消、保存失败缓存清理与客户端无写入。界面测试验证公共源选择、参数必填、unsupported 方法、文件预览、分页返回首页与取消下载。

手动验收：通过 `npm.cmd run tauri:dev` 打开工作台，检查中英文、窄窗口、键盘对话框、原生文件夹选择器；选择测试资源完成一次预检，再确认是否应用。版本检测和客户端实际加载需要本机 CLI，自动测试不证明 MCP 联通、OAuth 或技能执行。

## 资料来源

接口按 2026-11-29 调研与本机 CLI help 核实：agy 1.5.19、Claude Code 2.1.317、Codex 0.172.0。

- [MCP transports](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)
- [Agent Skills specification](https://agentskills.io/specification)
- [Claude Code MCP](https://code.claude.com/docs/en/mcp)
- [Claude Code Skills](https://code.claude.com/docs/en/skills)
- [Codex MCP](https://developers.openai.com/codex/mcp)
- [Codex Skills](https://developers.openai.com/codex/skills)
- [MCP Registry API](https://registry.modelcontextprotocol.io/docs)
- [Skills.sh](https://skills.sh)
- [Skills CLI](https://github.com/vercel-labs/skills)
- [GitHub Trees API](https://docs.github.com/en/rest/git/trees)
- [Smithery 服务调整公告](https://smithery.ai/future)
