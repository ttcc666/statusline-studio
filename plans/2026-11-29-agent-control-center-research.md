# 三 Agent 控制中心：MCP 与 Skills 集成调研及实施建议

调研日期：2026-11-29（Asia/Shanghai）。目标应用：Statusline Studio。目标客户端：Antigravity CLI（agy）、Claude Code、Codex CLI。

本文为调研与待评审方案，尚未实施功能。未使用子 agent，未安装 MCP/skill，未修改三个客户端的真实配置。方案文件保持未暂存。

## 1. 结论与范围

建议在现有 Tauri + Rust + React 应用中增加「MCP」「Skills」「组合包」「同步记录」，形成一个本地控制中心：

**维护一份资源定义，选择目标客户端，通过三套适配器生成原生配置；用户只在控制中心维护，三个客户端继续按各自机制运行。**

建议第一版优先解决 Windows 当前用户的全局配置。项目级配置放在第二阶段；跨机器和团队分发再增加远程目录服务及本地执行端。

必须区分三件事：

| 用户期望                      | 可实现方式                           | 实际边界                                     |
| ----------------------------- | ------------------------------------ | -------------------------------------------- |
| 配置一次，三个 agent 都能使用 | 中央资源库 + 原生配置分发            | MCP JSON/TOML、技能目录和认证各有差异        |
| 编辑一次，三个地方一起更新    | 修订版本 + 部署记录 + 同步与冲突检查 | 同步成功不代表运行中的会话已重新加载         |
| 三个 agent 共用一个 MCP 进程  | 远程 HTTP 服务或专门的本地 Gateway   | stdio 配置相同，通常仍由各客户端分别启动进程 |

本次推荐前两项。若以后明确需要统一代理、调用审计或共享进程，再评估 Gateway。MCP 协议本身不提供通用的「向三种客户端安装 SKILL.md」接口，skills 仍需文件或原生插件分发。[S1][S2]

## 2. 本机与项目核验

### 2.1 已执行的版本检查

| CLI         | 本机结果  | 本次检查程度                                 |
| ----------- | --------- | -------------------------------------------- |
| agy         | `1.5.19`  | `--version`、顶层及 MCP/add/list 的 `--help` |
| Claude Code | `2.1.317` | `--version`、MCP/add 的 `--help`             |
| Codex CLI   | `0.172.0` | `--version`、MCP/add 的 `--help`             |

本机帮助确认三者均有 MCP 管理命令；agy 支持 add/remove/list/enable/disable，Claude 支持 add/add-json/list/get/login/logout/remove，Codex 支持 add/list/get/login/logout/remove。

未执行 `mcp list` 实际健康检查、安装、登录或模型推理。尤其 Claude 的 `mcp list` 可能连接已批准的服务器，不能把它当作完全不启动服务的配置读取。

### 2.2 已有代码可复用，但存在边界

| 现有文件 / 符号                                             | 可以复用的能力                       | 集成注意点                                                         |
| ----------------------------------------------------------- | ------------------------------------ | ------------------------------------------------------------------ |
| `src-tauri/src/commands/statusline.rs:34` / `Cli`           | agy/claude/codex 三种目标            | 当前 `Cli::config` 返回状态栏配置文件，不能直接充当 MCP 路径解析器 |
| `src-tauri/src/config_deployment.rs:12` / `CONFIG_LOCK`     | 本应用内部串行修改配置               | 不能锁住其他 CLI 进程，需要外部修改检测                            |
| `src-tauri/src/config_deployment.rs:46` / `atomic_write`    | 同目录临时文件和原子替换             | 只保证单文件替换，不保证三客户端跨文件原子提交                     |
| `src-tauri/src/config_deployment.rs:62` / `check_snapshot`  | 写入前比较原文件                     | 可用于拒绝预检后发生的外部变更                                     |
| `src-tauri/src/config_deployment.rs:95` / `commit_files`    | 顺序提交、失败逆序恢复               | 当前是文件 before/after，不覆盖目录树发布、崩溃恢复和链接切换      |
| `src-tauri/src/protected_storage.rs:65` / `protect`         | Windows CurrentUser DPAPI            | 可加密控制中心凭据与备份；不能据此宣称目标 CLI 配置也是加密的      |
| `src-tauri/src/providers/deployment.rs:61` / `ProviderPlan` | 预检后应用、版本与漂移状态           | 可借鉴交互和事务结构，不宜把 MCP 强塞进 provider 类型              |
| `src/services/providers.ts:4`                               | TanStack Query + typed Tauri command | 适合新资源管理服务的组织方式                                       |
| `src/components/layout/MainWindowContent.tsx:1`             | 主工作区入口                         | 当前渲染 StatuslineStudio，新增控制中心需引入明确的页面导航        |

现有 `FileChange.after` 必定有字节内容，暂不能直接表达「部署时删除文件」；skills 的卸载、目录迁移需单独设计，不能假定当前事务已支持。

## 3. 三个平台的真实接入点

以下为当前官方文档中的默认路径，`~` 表示当前用户目录；非默认配置根目录需在预检中显示实际解析结果。

| 项目                 | Antigravity CLI                    | Claude Code                        | Codex CLI                               |
| -------------------- | ---------------------------------- | ---------------------------------- | --------------------------------------- |
| 用户级 MCP           | `~/.gemini/config/mcp_config.json` | `~/.claude.json` 的 `mcpServers`   | `~/.codex/config.toml` 的 `mcp_servers` |
| 项目级 MCP           | `<repo>/.agents/mcp_config.json`   | `<repo>/.mcp.json`                 | `<repo>/.codex/config.toml`，需可信项目 |
| 推荐用户 skills 目录 | `~/.gemini/config/skills`          | `~/.claude/skills`                 | `~/.agents/skills`                      |
| 项目 skills 目录     | `<repo>/.agents/skills`            | `<repo>/.claude/skills`            | `<repo>/.agents/skills`                 |
| 本地 MCP             | `command/args/env`，支持 `cwd`     | `type: stdio`、`command/args/env`  | `command/args/env`，支持 `cwd/env_vars` |
| 远程 MCP             | `serverUrl`，支持 `url` 别名       | `type: http` + `url`               | `url`                                   |
| 静态 HTTP headers    | `headers`                          | `headers`                          | `http_headers`                          |
| 原生禁用方式         | `disabled: true`                   | 需区分项目开关、项目批准和条目移除 | `enabled: false`                        |

依据：[S3][S4][S5][S6][S7][S8][S9]。

关键限制：

1. **agy 的状态栏 settings 与 MCP 文件不同。** MCP 不应写入 `~/.gemini/antigravity-cli/settings.json`。agy CLI 不是 Gemini CLI，不能套用 Gemini CLI 的 `httpUrl` 或 settings 结构；agy 官方明确仅支持远程 Streamable HTTP，不支持旧式 HTTP+SSE 和 `httpUrl`。[S3]
2. **Claude 的 MCP 不在普通 settings.json。** 用户级和 local 级 MCP 都在 `~/.claude.json`，但 local 级放在 `projects[项目路径].mcpServers`；项目级放在 `.mcp.json`。`claude mcp add` 默认是 local，统一全局安装必须显式选择 user。[S6]
3. **不要把所有 skills 写到 `.codex/skills`。** 当前 Codex 文档推荐用户目录 `~/.agents/skills`；已存在的 `.codex/skills` 应作为存量配置发现项保留，不能无条件迁移、删除或重复安装。[S9]
4. **目录覆盖要分别解析。** Codex 配置根目录受 `CODEX_HOME` 影响；Claude 的 `CLAUDE_CONFIG_DIR` 会影响 skills 和 `.claude.json` 所在位置。不能只拼接当前 `Cli::config` 的父目录。[S7][S8]
5. **项目目录可能共享。** agy 和 Codex 都读取 `<repo>/.agents/skills`。同一个物理文件应只生成一次、记录多个使用方；只停用其中一个客户端时不能直接删掉共享文件。
6. **同名规则不同。** Claude MCP local > project > user（还有 managed/plugin 等来源）；agy 的旧 CLI skills 目录可能覆盖新目录；Codex 同名 skills 可能同时出现。控制中心应展示来源和实际覆盖关系，不能只按名称去重。[S5][S6][S9]

### 3.1 同一个 HTTP MCP 如何生成三种配置

下面只演示映射，`https://mcp.example.com/mcp` 是占位地址，未进行安装或连通性测试。

agy：

```json
{
  "mcpServers": {
    "team_docs": {
      "serverUrl": "https://mcp.example.com/mcp"
    }
  }
}
```

Claude Code：

```json
{
  "mcpServers": {
    "team_docs": {
      "type": "http",
      "url": "https://mcp.example.com/mcp"
    }
  }
}
```

Codex：

```toml
[mcp_servers.team_docs]
url = "https://mcp.example.com/mcp"
```

这些片段必须合并到现有文件，只修改归控制中心管理的条目。不得整文件覆盖用户原有账号信息、供应商、状态栏和其他 MCP。

### 3.2 认证与生效方式

| 场景                             | 建议处理                                                                                                                       |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| OAuth MCP                        | 写入 endpoint 后分别引导各客户端原生登录；显示「待授权」，不能把配置写入成功显示为已连接                                       |
| Bearer token / API Key           | 控制中心使用 DPAPI 保存；生成时按客户端能力选择环境变量、原生 helper 或 headers                                                |
| 无法安全引用凭据的目标           | 明确展示其凭据落盘方式；如需要明文原生配置，不得隐藏。可延后支持，或单独设计运行时注入                                         |
| stdio 需要环境变量               | 使用独立参数数组及 env；核实运行 CLI 的进程能拿到变量，GUI 拥有变量不等于已启动终端拥有变量                                    |
| MCP 更新                         | agy 可从 `/mcp` 重载；Claude/Codex 按客户端支持使用重连或新会话/重启，并验证实际加载                                           |
| skill 文本更新                   | Claude/Codex 文档说明可自动发现；agy 每轮重读。若列表未更新，Claude 用 `/reload-skills`，agy 用 `/skills reload`，Codex 可重启 |
| skill 启用策略或 plugin 结构更新 | 与普通 SKILL.md 文本不同，按对应配置/插件刷新规则处理，不能统一承诺热更新                                                      |

Claude 的 `${VAR}` 展开、Codex 的 `env_http_headers` / `bearer_token_env_var` 等不是跨客户端标准。当前 provider 的 Codex credential helper 服务于模型认证，不能原样认定为三端 MCP 的凭据接口。[S6][S8]

## 4. 控制中心的结构

### 4.1 推荐：中央资源库 + 原生适配器

数据放在应用现有本地数据目录的新子目录，例如 `control-center/`，先采用版本化 JSON 和加密凭据文件。当前三客户端规模不要求提前引入数据库或后台服务。

| 对象       | 最小必要内容                                                                               |
| ---------- | ------------------------------------------------------------------------------------------ |
| MCP 定义   | 稳定 ID、名称、transport、command/args 或 URL、非敏感 env/headers、secretRef、来源、修订号 |
| Skill 定义 | 稳定 ID、标准 name/description、来源、本地完整目录、固定 commit/tag、内容 hash、兼容目标   |
| 目标绑定   | 客户端、用户/项目作用域、项目根、native name/path、启用状态、必要的平台专属设置            |
| 组合包     | 一组 MCP ID 和 Skill ID、版本、目标客户端；用于「开发套装」等一次部署                      |
| 部署记录   | 目标路径、归属条目、上次生成内容/hash、资源修订、备份、部署结果、待刷新/授权状态           |

平台专属字段应保留在该平台设置中；不认识的已有字段应保留，不能在导入时丢失后又全量写回。

内部资源 ID 不依赖展示名称，重命名不会误删旧资源。MCP 调用名和 Skill 内容中的工具引用需要稳定映射，不能随意加前缀导致技能找不到工具。

控制中心是已接管资源的维护来源；对用户手工修改采用显式「导入为新修订 / 重新部署 / 暂停管理」选择，避免两个方向自动互相覆盖。

### 4.2 MCP 用结构化合并，CLI 用于辅助核验与授权

主要写入推荐由 Rust 解析 JSON / TOML 后生成预检、执行写入和回滚。现有 `serde_json`、`toml_edit` 和部署模块可复用。

CLI add/remove 适合用户手动接入或部分兼容路径，但不适合作为跨三端事务的唯一实现：命令的默认 scope、输出格式、自动登录和写入副作用不同，无法天然形成统一 diff 和回滚。

Windows 上 `.cmd`、`npx`、`uvx`、exe 和绝对路径应分别检查，避免把用户输入直接拼成 PowerShell 命令。版本固定到明确 release/包版本，首次接入不默认追随 `latest`。

### 4.3 Skills 用标准内容，分发保留完整目录

共用核心为 Agent Skills 标准的 `SKILL.md`（YAML frontmatter + Markdown）以及 `scripts/`、`references/`、`assets/` 等附属文件。仅复制 SKILL.md 会破坏相对引用。[S2]

兼容性分为：

- **可直接共享**：标准 name、description、普通 Markdown 工作流和通用脚本。
- **需要适配**：工具名称、Windows/POSIX 脚本、依赖的 MCP server、路径和运行环境。
- **平台专属**：Claude 的 `context: fork` 等行为字段、Codex 的 `agents/openai.yaml`、特定 plugin/hook 协议；保留来源并标注兼容性，不能静默删除限制字段后宣称等价。

在技能导入时显示所需 MCP/运行时；组合包可一起补齐这些依赖。本文的组合包清单是应用自己的格式，不冒充跨厂商官方标准。

Windows 第一版建议用**受管目录复制**：中央只维护一份源目录，自动把同一版本部署到三端。无需额外 symlink 权限，便于按目标升级及恢复。更新在暂存目录准备、校验后切换，部署期间避免让客户端读取半套文件。

后续可增加显式的链接模式：Claude、Codex 官方支持 skill 目录 symlink；agy 可通过 `~/.gemini/config/skills.json` 的 `entries` 引用共享目录，使用绝对路径，不能依赖 `~` 展开。[S5][S7][S9]

链接模式必须验证本机权限、目标存在及扫描行为；不进行用户不可见的 symlink→copy 降级。第三方 skill 目录含链接时要检查越界、循环、路径穿越和解压边界，防止把源目录外的文件纳入安装。

### 4.4 受管与非受管资源

第一次启动扫描现有 MCP 和 skills，并区分：

- 已被控制中心管理：可同步、升级、禁用、恢复。
- 手工安装：先查看，可显式导入/接管；不自动删除或覆盖。
- plugin/marketplace/系统提供：通过原生安装归属显示，默认只读，不写入其缓存目录。
- 管理员策略或高优先级项目覆盖：显示「被策略限制 / 被覆盖」，不伪装成可以统一强制开启。

Codex 现有 `statusline_studio` MCP 是状态栏功能的运行依赖，应标为系统关联资源。通用 MCP 页面不能随意删除它导致已启用状态栏失效。

## 5. 「一键接入」的用户流程与成功标准

1. 添加一个 MCP / 导入一个 skill / 选择一个组合包。
2. 勾选 agy、Claude、Codex，第一版默认用户级。
3. 自动检测版本、路径、所需运行时、同名冲突及平台支持情况。
4. 展示一次脱敏预检：三端分别修改什么、认证是否完成、是否需要刷新。
5. 用户点击一次「应用到所选客户端」，顺序提交变更并记录结果。
6. 分层核验，分别显示配置写入、客户端加载、服务连接或技能可见性；OAuth 未完成保持「待授权」。

预检后发现文件发生变化则停止并重新预检。对三端采用全部预检后提交；出现部分写入失败时只回滚本批已写内容，并保留每端结果和恢复入口。跨文件没有真正的系统级原子事务，不能承诺崩溃时三个文件绝不会出现中间状态。

Claude 会主动更新 `.claude.json` 的账号/项目状态。除写前快照检查外，还应缩短读改写窗口；第一版明确提示关闭冲突会话后再应用。未来若支持运行中可靠更新，须专门验证 CLI 写入协调机制，不能将本应用的 Mutex 当作跨进程锁。

卸载和恢复只处理受管内容；如果资源已被外部修改则先显示冲突。长期回滚宜保存受管键的前后值并条件合并，不能因整文件恢复抹掉后续新增的服务器。现有整文件恢复的冲突拒绝机制可以作为初版边界。

## 6. 是否需要 Gateway 或云平台

| 路线                | 优点                                            | 成本 / 约束                                            | 建议                       |
| ------------------- | ----------------------------------------------- | ------------------------------------------------------ | -------------------------- |
| 本地配置分发        | 复用现有应用；关闭控制中心后三个 agent 仍可运行 | 每端独立认证；stdio 通常多实例                         | 第一版采用                 |
| 本地 MCP Gateway    | 一个入口统一连接、认证和观测                    | 常驻进程、端口、会话隔离、版本协商、工具命名和单点故障 | 有明确共享运行时需求后再做 |
| 云目录 + 本地执行端 | 团队/多机器统一版本与授权分配                   | 登录、签名/来源校验、网络、离线和设备管理              | 第三阶段                   |
| 三端原生插件分发    | 各平台已有安装/卸载体验                         | 插件 manifest、marketplace、hook 和认证机制不同        | 后续从同一源生成三种包     |

纯网页后台通常不能直接维护本机这些配置文件；要实现跨设备平台，应保留 Tauri 作为本地执行端。云端分发目录和固定版本，本地执行解析、凭据解析与原生部署。DPAPI 密文不能直接复制给另一台机器或用户，凭据需要各机器重新配置。

不要为了配置同步先引入模型代理：现有 provider 管理可以保持独立，MCP 的工具调用连接与 LLM Base URL 是不同链路。

## 7. 可借鉴项目

| 资料 / 项目       | 已核实能力                                                                                         | 在本项目的使用建议                                                                                   |
| ----------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Agent Skills 标准 | 目录格式、frontmatter、渐进加载                                                                    | 作为技能内容的共同契约                                                                               |
| Vercel `skills`   | 支持 Claude、Codex、Antigravity 及 Antigravity CLI；提供来源安装、检查更新、lock/hash 和程序化 API | 参考来源解析与版本锁定；可选外部导入工具，不急于添加运行时依赖                                       |
| CC Switch         | README 明确统一 MCP/Skills 面板、导入现有配置、按目标同步、copy/symlink 模式，MIT                  | 是接近本需求的产品和实现参考；其当前 MCP 目标清单未明确列出 agy，不能把 Gemini CLI 适配视作 agy 支持 |
| 官方 MCP Registry | MCP 元数据目录                                                                                     | 可作为后续资源发现入口；目录条目不等于已通过三端兼容性或安全验收                                     |

参考：[S10][S11][S12]。本次只阅读文档，未安装、运行或审计这些第三方项目的实现。

## 8. 待评审的实施顺序

### 阶段一：用户级 MCP 与 Skills 最小闭环

- [ ] 增加控制中心导航、资源列表、目标开关、来源与同步状态。
- [ ] 实现三个客户端的版本发现和按资源类型区分的路径解析；处理 CODEX_HOME / CLAUDE_CONFIG_DIR。
- [ ] 读取已有用户级资源，保留非受管数据及 plugin 归属。
- [ ] 实现 MCP stdio / Streamable HTTP 的统一定义、平台字段映射、脱敏 diff、备份和条件写入。
- [ ] 实现本地 skill 完整目录导入、兼容性检查、受管复制、更新与卸载。
- [ ] 实现三端批量预检与一次提交，展示每端成功、失败、待授权、待刷新。
- [ ] 实现最小恢复机制并验证不破坏现有 provider/statusline。
- [ ] 用临时目录及测试服务完成验证后，再进行用户真实环境验收。

建议新增模块边界（均尚未创建）：`src-tauri/src/mcp/`、`src-tauri/src/skills/`、对应 commands/services/components。路径解析只在确有三模块共用时提取小型模块，不提前建设通用插件框架。

### 阶段二：维护效率

- [ ] 支持 Git 固定 commit/tag 导入、更新预览和版本回退。
- [ ] 支持组合包，将 MCP 和依赖技能一起发布到勾选的目标。
- [ ] 支持项目级 scope、有效配置来源和共享物理目录的多目标归属。
- [ ] 支持外部变更检测、冲突处理、失败重试和同步历史。
- [ ] 按需求增加原生 symlink / agy discovery manifest 模式。

### 阶段三：团队与运行时

- [ ] 有多机器需求时增加云资源目录和本地执行端同步。
- [ ] 有统一连接/审计需求时再设计 MCP Gateway。
- [ ] 有原生 marketplace 分发需求时，再生成各平台 plugin 包。

进入代码实现前需要评审阶段一范围。依据本次提供的全局 AGENTS.md 第 3 节，大型或高风险变更须先写计划并通知评审；本文件同时给出可执行清单，本轮到调研与方案交付为止。

## 9. 验证策略、回退与未决项

实施后的验收必须覆盖：

1. 同一 MCP 生成三端正确结构，第二次同步无额外变更。
2. 合并后保留未知字段、其他 MCP、模型供应商、状态栏、账号和信任信息。
3. 非法 JSON/TOML、同名冲突、版本不支持、依赖缺失均明确报错，不以空配置代替。
4. 三端中途失败时恢复已经提交的受管内容；恢复失败可定位备份和残余状态。
5. 用户外部编辑后拒绝覆盖；卸载不删除其他来源的同名资源。
6. skills 的相对 references/scripts/assets 正常，升级与回退使用完整版本。
7. agy/Codex 项目级共享目录不能重复写入，单目标停用不能破坏其他使用方。
8. 凭据不会出现在预检、日志、明文中央目录或未加密备份；目标原生凭据落盘方式有真实说明。
9. CLI 能发现配置与 skills；MCP 以适合所协商协议版本的连接和工具目录读取核验，不以 HTTP 200 代替 MCP 成功，也不自动调用业务写入工具。
10. 更新后的会话生效方式与本机版本实测一致。

开发验证使用临时目录和假凭据；端到端验证使用无业务副作用的 MCP fixture。第一阶段不要自动向真实服务发起工具调用。

开发阶段计划运行的命令（**本轮没有运行这些实现测试，因为未写实现**）：

```powershell
Set-Location -LiteralPath 'C:\Users\KGMCW\Desktop\agy配置\statusline-studio'
npm.cmd run check:all
npm.cmd run build
git diff --check
```

回退分两层：源代码只撤销本功能修改；客户端部署根据受管条目/文件快照恢复，遇到外部更改停止并提供差异，不覆盖用户后续配置。技能回退保留完整目录版本；OAuth token 的吊销由原生客户端/上游执行，删除配置不代表吊销授权。

仍需在实施前或首轮适配测试中确认：

- 是否只管理这台 Windows 的三个 CLI，还是还要覆盖桌面客户端与 WSL。本文先按现有 README 的 Windows CLI 范围设计；共享配置可能影响同生态桌面客户端。
- 是否要求「一个 MCP 运行实例」，或仅要求「一份配置统一维护」。本文采用后者。
- 真实存量资源的冲突数量、plugin 来源及自定义根路径尚未扫描；本轮未读取用户秘密配置全文。
- OAuth/原生权限无法跨三个客户端一键授予；用户需在相应客户端完成必要授权。
- 官方文档随版本变化；能力表应绑定受测 CLI 版本，不能把网页最新功能无条件用于旧版本。

## 10. 资料索引

以下页面或仓库文档均在本轮实际获取；官方指南和本机帮助用于能力判断，第三方 README 只用于方案参考。

- [S1] [MCP Transports](https://modelcontextprotocol.io/specification/latest/basic/transports)，本次跳转至 `2026-07-28` 版本；stdio 与 Streamable HTTP 定义。
- [S2] [Agent Skills specification](https://agentskills.io/specification)，技能目录、必需字段和可选资源。
- [S3] [Antigravity MCP](https://antigravity.google/docs/mcp/)，CLI 的真实配置路径、字段、transport 和 OAuth。
- [S4] [Antigravity Skills](https://antigravity.google/docs/skills/)，用户/项目目录、CLI reload。
- [S5] [Antigravity Customization discovery](https://antigravity.google/docs/customization-discovery/)，manifest、目录扫描、优先级及生效时间。
- [S6] [Claude Code MCP](https://code.claude.com/docs/en/mcp)，scopes、headers/env、认证和重连。
- [S7] [Claude Code Skills](https://code.claude.com/docs/en/skills)、[Claude directory](https://code.claude.com/docs/en/claude-directory)，skills 路径、symlink、实时更新和配置根目录。
- [S8] [Codex MCP](https://developers.openai.com/codex/mcp)、[Config reference](https://learn.chatgpt.com/docs/config-file/config-reference)，TOML、用户/项目配置、认证及字段。
- [S9] [Build skills / Codex local discovery](https://learn.chatgpt.com/docs/build-skills)，`.agents/skills`、symlink、禁用和 `agents/openai.yaml`；通过本轮更新的官方 Codex manual 核对。
- [S10] [Vercel skills](https://github.com/vercel-labs/skills)、[supported agents](https://github.com/vercel-labs/skills/blob/main/docs/agents.md)，已核对三个目标的安装目录。
- [S11] [CC Switch](https://github.com/farion1231/cc-switch)，统一 MCP/Skills 管理与同步模式。
- [S12] [Official MCP Registry](https://registry.modelcontextprotocol.io/docs)，后续目录接入入口；本次仅确认文档入口可访问，未评估其 API。

## 11. 本轮检查记录

已执行：官方资料获取、本机版本与命令帮助检查、项目现有部署/凭据/路径模块阅读。文件格式与工作区差异检查结果见本轮交付说明。

未执行：产品实现测试、实际 MCP 安装和认证、skills 分发、跨客户端调用及 UI 验收。原因：本轮需求是资料搜集和集成分析，尚未进入实施。

可重复的只读 CLI 核验命令（工作目录不限；agy 依赖本机已有 PowerShell profile 函数）：

```powershell
agy --version
claude --version
codex --version
agy mcp --help
agy mcp add --help
agy mcp list --help
claude mcp --help
claude mcp add --help
codex mcp --help
codex mcp add --help
```
