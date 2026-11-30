# 公共 MCP / Skills 资源市场接入方案

日期：2026-11-29。状态：用户以“OK”确认，功能实现及验证完成；默认并发检查的一次既有失败已记录。

用户目标：从公共市场或公开仓库搜索 MCP / Skills，直接下载、配置并纳入三端统一管理；来源不限于 Agent 厂商。延续 `feat/agent-control-center`，不使用子 agent，不新增生产依赖，不提交代码。

## 1. 首批范围

| 来源            | 资源类型 | 首批行为                                                                | 当前证据与限制                                                                         |
| --------------- | -------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| MCP Registry    | MCP      | 按名称搜索、分页、查看版本和安装方式，生成 HTTP / npm / PyPI 配置       | 匿名 API 实测成功；该公共目录包含第三方发布者，不能把条目统一标为“官方服务”            |
| Skills.sh       | Skills   | 搜索公共 Skill，展示源仓库和安装量，选中后解析仓库、下载完整目录        | 当前开源 CLI 使用的 `/api/search` 实测匿名 200；它与需要 OIDC 的 `/api/v1/` 是两套接口 |
| GitHub 公开仓库 | Skills   | 添加仓库源或指定子目录，列出 Skill，预览并下载；支持粘贴 Skill 目录链接 | 匿名 Git Trees / Commits API 实测成功；按 commit 固定下载，受 GitHub 匿名限流约束      |

Skills 仓库默认示例使用 `vercel-labs/agent-skills`、`anthropics/skills`，用户可以添加其他公开仓库。不限定作者或 Agent 厂商。

首批安装流程：搜索或选择来源 → 查看说明、文件和版本 → 填写参数并选择客户端 → 下载并加入中央资源库 → 进入现有“同步与恢复”预检 → 确认同步。

- Skill 的下载按钮实际取得整个目录，保留辅助脚本、资源和二进制文件。
- HTTP MCP 保存服务 URL 和认证配置，无需下载服务程序。
- npm / PyPI MCP 生成固定版本的 `npx` / `uvx` 启动配置，包在客户端首次启动时下载；界面明确显示这一行为。
- 接入完成表示资源已保存或配置已同步，不表示远程连接、运行环境、OAuth 或第三方服务授权已验证。
- 保持现有四个顶层分区，分别在 MCP、Skills 内增加“公共市场”标签；库内管理与市场浏览独立。
- 首批仅实现显式下载和接入，不增加后台自动更新，也不在浏览过程中执行第三方代码。

## 2. 已核实的公共源状态

### MCP Registry

- [Registry API 文档](https://registry.modelcontextprotocol.io/docs)
- [消费者接入说明](https://github.com/modelcontextprotocol/registry/blob/main/docs/modelcontextprotocol-io/registry-aggregators.mdx)
- [OpenAPI](https://github.com/modelcontextprotocol/registry/blob/main/docs/reference/api/openapi.yaml)

`GET /v0.1/servers?search=...&version=latest&limit=...` 支持名称子串搜索和 cursor 分页。具体版本通过 URL 编码后的 `serverName`、`version` 查询。搜索并不是全文或语义搜索，界面不能误称为全文检索。

实际读取 `io.github.upstash/context7`，取得 `@upstash/context7-mcp` 的 npm 包版本、可选 API key 环境变量、Streamable HTTP URL 和 headers。Registry 是元数据目录，程序包仍来自 npm / PyPI 等包仓库。

默认展示 active 条目；deprecated / deleted 不允许作为普通新安装选项。缓存保存来源和读取时间；按请求缓存，避免每次打开页面全量爬取目录。已发现搜索结果中仍有指向停用 Smithery 域名的 active 记录，因此 `active` 不能等同于服务在线；已公告停用的代理地址显示说明并阻止快速接入。

### Skills.sh

- [网站文档](https://skills.sh/docs)
- [当前 CLI 搜索实现](https://github.com/vercel-labs/skills/blob/main/src/find.ts)
- [正式 API 文档](https://skills.sh/docs/api)
- [CLI 程序化接口](https://github.com/vercel-labs/skills/blob/main/docs/api.md)

本次实测 `/api/search?q=react&limit=3` 返回 200，记录含 `id`、`source`、`skillId`、`name`、`installs`。结果可能来自 GitHub，也可能来自普通网站；首批只为可解析的 GitHub 源提供下载，其他结果保留原站链接并说明暂不支持。

`/api/search` 是上游 CLI 正在使用的公开接口，不能承诺与正式版本化 API 相同的稳定性。接口失败时显示失败及原站入口，不把失败显示为“没有结果”，也不自动改用需登录的 API。GitHub 自定义源始终是独立入口。

正式 `/api/v1/skills/search` 本次匿名请求返回 401；当前文档要求 Vercel OIDC。这不适合直接作为无需账户的桌面首批依赖。

Skills 搜索的名称不一定等于目录名。实测 `vercel-react-best-practices` 位于 `skills/react-best-practices/`。解析时须核对候选目录的 SKILL.md 元数据；歧义交由用户选择，不能简单拼接 `skills/{skillId}`。仅在下载详情时读取必要候选文件，控制请求量。

### 其他来源的取舍

| 来源                                                                    | 本次验证                                                                              | 处理建议                                                                     |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| [Glama](https://glama.ai/mcp/api)                                       | 文档要求 API key；匿名 connectors 请求实际 401；数据展示要求显著署名和条目回链        | 后续作为可选的带凭据 MCP 源，不将其包装为免登录来源                          |
| [Smithery](https://smithery.ai/future)                                  | 公告说明 2026-10-31 停止旧 API、CLI、SDK、账户和代理，保留公共目录及服务直连信息      | 保留资料入口，不开发基于已停止的旧 API 或代理的适配器                        |
| [SkillsMP](https://skillsmp.com/docs/api)                               | 文档请求收到 403 浏览器校验，未核实当前机器接口契约                                   | 本批不承诺自动搜索，后续取得可验证契约后再接入                               |
| [OpenAI Plugins](https://github.com/openai/plugins)                     | `openai/skills` README 当前标记弃用并推荐此仓库；插件包含 skills、MCP、apps、hooks 等 | 可以通过 GitHub 源浏览其中独立 Skill；不把整个插件当作可跨端复制的单个 Skill |
| [Claude Plugins](https://github.com/anthropics/claude-plugins-official) | README 说明第三方目录正在迁移，插件可含多个能力                                       | 同上，不自动执行插件 hooks，也不静默遗漏所需插件依赖                         |

## 3. 代码探索与复用点

- `src/components/control-center/ControlCenter.tsx`：现有四区导航和操作编排。
- `src/components/control-center/ResourcePanel.tsx`：现有资源库 / 本地发现标签、查询和筛选；市场的搜索状态必须与这两者独立。
- `src/services/control-center.ts`、`src/lib/commands/control-center-commands.ts`：Query 与 typed action 的既有入口。
- `src-tauri/src/commands/control_center.rs`：IO 命令统一通过 `work` 获取 `CONFIG_LOCK`；远程请求不应持有此锁。
- `src-tauri/src/control_center/store.rs:101`：`save_mcp` 负责中央 MCP 保存，凭据按现有 DPAPI 契约处理。
- `src-tauri/src/control_center/store.rs:204`：`import_skill` 读取完整快照，支持 revision 校验；网络下载可接在此入口前。
- `src-tauri/src/control_center/skills.rs:83`：`snapshot` 已限制 2048 项、16 MiB、32 层，拒绝链接和不安全路径。
- `src-tauri/src/control_center/deployment.rs:194`：`preview` 生成全库部署计划；市场入库不得直接调用 `apply`。
- `src-tauri/src/providers/models.rs`：已有 reqwest 限时、限响应体和禁重定向的实现风格，参考其约定，不复用 provider 业务类型。
- `src-tauri/Cargo.toml`：Windows 已有 reqwest、serde_json、tempfile；采用这些已有依赖即可完成首批。

## 4. 架构选项

| 方案                                | 实现                                                                             | 收益                                                                         | 成本 / 约束                                                                                  |
| ----------------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| A：应用原生目录适配与下载，推荐     | Rust 请求目录与 GitHub，生成中央资源；既有部署模块负责三端写入                   | 与当前路径、备份、预检、冲突检查一致；无需额外安装 Node / Git 才能下载 Skill | 需要维护上游字段映射和 GitHub 目录解析                                                       |
| B：使用外部 skills CLI 做下载后导入 | 固定 CLI 版本，隔离临时目录调用其 API / 命令，再将产物导入中央库；MCP 仍单独适配 | 可使用 CLI 已有的多来源解析                                                  | 需要额外运行时和工具获取，须验证其不会提前写三端配置或创建链接；与当前“不增加依赖”约束不匹配 |

选择 A。适配器只有当前需要的 Registry、Skills.sh 搜索和 GitHub 下载职责，不新增通用插件执行框架或自建服务器。

## 5. 接口与数据不变量

### 市场查询与下载

- 新增 `src-tauri/src/control_center/marketplace.rs`，组织来源模型、查询结果、安装草稿和外部请求；若文件过大，再按 Registry / GitHub 的实际职责拆分。
- typed commands 提供来源列表、保存 / 移除 GitHub 源、搜索、读取详情、准备下载和确认入库。命令注册及 bindings 使用现有生成流程。
- 远程读取在锁外；网络完成后由锁内操作重新检查资源修订、同名冲突和 recoveryPending，再一次持久化入库。
- 来源身份与用户可编辑的本地名称分开保存：稳定 ID 使用 Registry 服务名或 GitHub owner/repo + 目录，版本 / commit 单独记录，以避免同源资源随版本变化重复入库。详情请求与下载固定版本 / commit，列表以来源身份判断“已入库”，不只比较显示名称。
- 公开来源配置单独保存在应用数据目录，具有自身版本字段。添加 / 删除来源不卸载已经入库的资源。
- 资源增加可选来源元数据，旧 catalog 缺字段时正常读取；下载目录保留在应用管理的缓存路径，原有 Skill `source: PathBuf` 继续指向实际存在的目录。
- 缓存文件不作为部署的唯一依据；入库后继续采用已有加密完整快照。来源元数据与资源在同一次 catalog 写入中保存，不能先保存资源再补来源导致半成功。
- 旧版本应用不能保留新来源字段，回退前需要备份 catalog；继续使用旧版本编辑后，不保证保留来源关联，但现有部署内容不能因此丢失。

### MCP 配置

- 首批支持 Streamable HTTP、npm stdio、PyPI stdio。多个安装方式让用户选择，不能混合包与远程连接的参数。
- 基于目录声明显示 env、headers、命名 / 位置参数及必填变量；支持的模板在边界替换后校验，不执行 shell 字符串。
- npm / PyPI 固定包版本；未能完整映射的包类型、runtime 参数或模板给出具体原因，禁止静默丢弃字段。SSE、Docker、MCPB 等首批只展示来源说明。
- 凭据经一次性表单传入 Rust 并按现有逻辑加密，不进入 Query 缓存、来源文件、命令行参数或日志。
- 用户可以继续在现有 MCP 编辑器检查配置。OAuth 继续由客户端登录，不从“无静态密钥”推断“不需要认证”。

### Skills 下载

- 仅接收 HTTPS GitHub 公开仓库 / 目录引用；通过 Commits API 固定 commit，再读取对应树及文件，不在下载过程中跟随移动的 branch。
- 支持带斜线的 ref 解析；不能可靠区分 ref 与目录时要求明确输入，不能猜测后下载错误目录。
- 枚举 `SKILL.md`；按选定目录下载全部普通文件，保留二进制内容，展示文件列表、实际路径和来源 commit。
- 网络边界拒绝路径穿越、Windows 保留名称、大小写冲突、链接 / 子模块和 Git LFS 指针；超过现有限制或 GitHub 返回 truncated 时失败并提示缩小目录。
- 延用现有文件数、总字节和深度限制，另对 HTTP 请求设置连接超时、总耗时、响应体和并发上限。只请求已允许的 GitHub API / raw 主机，不跟随任意外部重定向。
- 使用临时目录完整下载和验证后才保留缓存、导入资源。取消或下载失败不修改 catalog 与三端配置；错误不伪装为空列表或已安装。
- GitHub 限流显示错误和可重试时间，保留已有资源正常管理能力；首批不要求用户提供 token，也不实现私有仓库登录。
- SKILL.md 以安全文本方式预览；保留原内容和许可证。显示已知运行时 / 插件依赖；未知依赖不宣称已兼容三端。

## 6. 分阶段实施清单

- [x] 建立模型与来源存储：`control_center/mod.rs`、`marketplace.rs`、`store.rs`；旧数据可读取，来源 ID 与本地名称独立，旧导入和部署测试无回归。
- [x] Registry 查询及配置草稿：搜索、分页、状态、包版本、参数模板、unsupported 原因，HTTP / npm / PyPI 样例可完整映射。
- [x] Skills.sh 搜索与 GitHub 源：解析非同名目录、固定 commit、全目录下载、来源元数据与原子入库；故障不留下半个资源。
- [x] typed commands / bindings / Query：`commands/control_center.rs`、`bindings.rs`、`src/lib/bindings.ts`、`src/lib/tauri-bindings.ts`、`src/services/control-center.ts`、`src/lib/commands/control-center-commands.ts`。
- [x] 市场 UI：新增 `MarketplacePanel.tsx`、`MarketplaceInstallDialog.tsx`、`MarketplaceSourcesDialog.tsx`，接入 `ResourcePanel.tsx` / `ControlCenter.tsx`。继续使用现有 shadcn Tabs、Select、Dialog、Field、Button、Alert；中英文完整，错误 / 空结果 / 取消可区分。
- [x] 交互验收：MCP / Skills 搜索互不影响；下载 / 入库状态可见；重复资源不重建；入库后可进入同步页；同步明确展示全库待变更，不暗中只同步或只展示当前选中的条目。
- [x] 故障与回归测试：用本地 HTTP fixtures、临时目录及假凭据，覆盖分页、限流、名称与目录不一致、二进制附件、路径攻击、下载中断、并发 revision 变化、已有 catalog、必填参数、取消、来源删除后保留资源。
- [x] 文档：更新 `docs/developer/control-center.md`、`docs/userguide/userguide.md`，说明真实下载时机、来源限制、依赖和客户端重启 / 登录要求。
- [x] 已执行完整质量检查、构建与 diff 审查，结果及现有并发测试失败见下文；不启动 dev server，不向真实三端配置部署测试资源。后续若用户需要，再用既有 NSIS 命令打包。

## 7. 验证策略

实施后在 PowerShell 执行，工作目录均为 `C:\Users\KGMCW\Desktop\agy配置\statusline-studio`：

```powershell
Set-Location 'C:\Users\KGMCW\Desktop\agy配置\statusline-studio'
npm.cmd run rust:bindings
cargo test --manifest-path src-tauri/Cargo.toml --locked control_center
npm.cmd run test:run -- src/components/control-center
npm.cmd run check:all
npm.cmd run build
git diff --check
```

`check:all` 若仍遇此前的并发时序失败，保留真实结果，再使用 `npm.cmd run test:run -- --maxWorkers=1` 分辨基线；不得把串行通过写成默认并发通过。手工 UI 验证使用构建后的桌面程序，检查中文 / 英文、来源选择、键盘、滚动及取消；网络冒烟只读公共端点。

设计阶段已执行：Registry 匿名查询成功；Skills.sh CLI 搜索接口 200；Skills.sh 正式 API 匿名 401；GitHub Trees / Commits 200；Glama 匿名 401；Smithery 停止服务公告 200。SkillsMP 文档 403，未验证接口。

实施验证：控制中心 Rust 38 项、前端 33 项通过；前端构建与 custom-protocol 桌面构建通过。真实桌面已检查 Registry Context7 的 HTTP/npm 参数、Skills.sh 搜索、固定 commit 的 Skill 原文及 77 项文件目录、独立滚动、Esc 焦点返回、仓库源弹窗和中英文布局。现场发现的无效候选文档阻断详情、详情失败误报已入库已修复并补充回归测试。写入流程仅使用临时配置根验证。

本轮前一次 `check:all` 完整通过（前端 246 项、Rust 91 项）。最终修复后再次执行，静态检查全部通过，前端 246 通过、1 失败：既有 `daily-cost` 的 Claude PS5 并发用例发生 `Daily cost ledger is busy`；该脚本及测试本轮未修改。另行执行 `npm.cmd run rust:test`，91 项通过、2 项显式忽略，doctest 2 项忽略。`npm.cmd run test:run -- --maxWorkers=1` 全量复跑 23 个文件、247 项通过，不能将串行通过视作默认并发检查通过。最终结果记录在 `.git/testagent/marketplace/status.md`。本轮未重建 NSIS 安装包。

## 8. 回滚与审阅边界

- 新增市场代码可独立撤回，保留当前控制中心及用户已有改动；不对整个工作区执行 reset / revert。
- 实施前保留真实 catalog，禁止测试写入真实资源目录；测试 fixtures 使用临时目录。
- 删除来源或清理下载缓存不自动删除已入库 / 已部署资源；卸载仍走已有取消目标、预检、同步流程。
- 部署恢复仍由现有 journal 与 backup 执行，源码回退不代替配置恢复。
- 本计划保持 untracked。已遵循用户提供的 AGENTS.md 和 feature-dev 的先审阅要求，在用户“OK”确认后开始实施；未提交代码，原有暂存内容保持不变。
