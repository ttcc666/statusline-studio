# 三个平台自定义供应商：调研与实施方案

日期：2026-11-28。状态：已按用户批准的方案 A 完成实现与本地验证（包括 Windows 直接依赖与凭据存储方式）。全程不使用子代理。

## 1. 已确认范围与 Git 基线

- 用户明确要求：从最新 main 开新分支；先收集官方资料再分析；agy 按现有文档实现；不使用子代理。
- 用户已选择：**每个平台保存多个供应商，支持一键切换**。
- 平台为 Antigravity CLI（agy）、Claude Code、Codex CLI；首版沿用项目的 Windows 用户级配置范围。
- 已执行 `git fetch origin main`，新分支为 `feat/custom-agent-providers`，起点为 `0f2b88a28701fbceeee952bcd63b66b4ddc3ae7a`。随后 `git ls-remote origin refs/heads/main` 返回同一提交。
- 保留原来已暂存的两个计划文件，以及两个未跟踪的计划文件；本文件保持未跟踪，不提交、不暂存。
- 本机只读版本检查：agy `1.5.18`、Claude Code `2.1.317`、Codex CLI `0.172.0`。版本输出不等于已验证供应商连接成功。

## 2. 官方资料与已证实契约

以下资料在本次会话实际获取。OpenAI 原 developers.openai.com 文档地址已重定向到 learn.chatgpt.com。

| 来源                                                                                                                                                                    | 已确认内容                                                                                                                                                                                    | 实施用途                                                 |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| [agy Authenticate](https://antigravity.google/docs/install#using-a-gemini-api-key)                                                                                      | 必须同时配置 `modelProvider: "gemini"` 和进程中的 `GEMINI_API_KEY`；可用 `GOOGLE_GEMINI_BASE_URL` 指向 Gemini-compatible endpoint；CLI 不自动读取 `.env`；移除 `modelProvider` 可恢复账号认证 | agy 适配器、启动函数、恢复默认                           |
| [agy CLI settings](https://antigravity.google/docs/cli/using)                                                                                                           | 用户配置为 `~/.gemini/antigravity-cli/settings.json`                                                                                                                                          | 保留现有配置路径和状态栏字段                             |
| [agy Headless mode](https://antigravity.google/docs/cli/headless)                                                                                                       | 支持 `--model`；无效模型可能直接报错                                                                                                                                                          | 默认模型以启动参数传递，不猜测未证实的 JSON 字段         |
| [Claude gateway connection](https://code.claude.com/docs/en/llm-gateway-connect)                                                                                        | `ANTHROPIC_BASE_URL`；Bearer 使用 `ANTHROPIC_AUTH_TOKEN`，x-api-key 使用 `ANTHROPIC_API_KEY`；可以持久化到用户 `settings.json.env`；设置中的 env 优先于 shell 同名值                          | Claude URL、认证类型与 Key 映射                          |
| [Claude gateway protocol](https://code.claude.com/docs/en/llm-gateway-protocol)                                                                                         | 自定义 Anthropic endpoint 使用 Messages API；推理路径为 `/v1/messages`；模型发现是另外的能力                                                                                                  | 不把任意 OpenAI-compatible endpoint 当作 Claude endpoint |
| [Claude settings](https://code.claude.com/docs/en/settings)                                                                                                             | 用户级路径；支持 `CLAUDE_CONFIG_DIR`；存在项目和 managed 配置优先级                                                                                                                           | 用户级写入与配置覆盖提示                                 |
| [Claude model configuration](https://code.claude.com/docs/en/model-config)                                                                                              | `model` 及 `ANTHROPIC_DEFAULT_OPUS_MODEL`、`ANTHROPIC_DEFAULT_SONNET_MODEL`、`ANTHROPIC_DEFAULT_HAIKU_MODEL` 等模型映射                                                                       | 默认模型与可选别名映射                                   |
| [Codex advanced configuration](https://learn.chatgpt.com/docs/config-file/config-advanced#custom-model-providers)                                                       | `model`、`model_provider`、`[model_providers.<id>]`；自定义 provider ID 不得占用内置 ID；支持 `env_key` 或原生 `auth.command`                                                                 | Codex TOML 合并、凭据交付                                |
| [Codex configuration reference](https://learn.chatgpt.com/docs/config-file/config-reference)                                                                            | `wire_api` 当前唯一支持值是 `responses`；`experimental_bearer_token` 不推荐；`auth.command` 与 `env_key`、`experimental_bearer_token`、`requires_openai_auth` 不可混用                        | 固定协议、互斥校验、避免把 Key 写入 TOML                 |
| [Codex authentication](https://learn.chatgpt.com/docs/auth#alternative-model-providers)                                                                                 | `requires_openai_auth=true` 使用 OpenAI 认证且忽略 `env_key`；登录缓存可能为文件或系统凭据库                                                                                                  | 不改写 `auth.json` 或清除现有 ChatGPT 登录               |
| [Codex gateway connection](https://learn.chatgpt.com/docs/enterprise/connect-to-a-gateway)                                                                              | 自定义 provider 可使用 API Key 环境变量或外部 credential helper；顶层键必须位于正确 TOML 层级                                                                                                 | 选用原生凭据 helper 并保持 TOML 注释和其他表             |
| [PowerShell profiles](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_profiles?view=powershell-7.5)                           | profile 按 PowerShell 版本和 host 区分；Documents 可能被重定向                                                                                                                                | 发现真实 `$PROFILE`，不能硬编码 Documents 路径           |
| [PowerShell environment variables](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_environment_variables?view=powershell-7.5) | Process scope 包括当前 PowerShell 会话，并被子进程继承                                                                                                                                        | 修正 agy 函数退出后的环境变量残留                        |
| [Windows CryptProtectData](https://learn.microsoft.com/en-us/windows/win32/api/dpapi/nf-dpapi-cryptprotectdata)                                                         | DPAPI 通常由同一用户、同一计算机解密；支持禁止 UI；输出内存须释放；失败必须检查系统错误                                                                                                       | 加密供应商密钥与包含密钥的备份                           |

agy 的用户指定依据为仓库上级目录中的 [any-agy配置.md](../../agy/any-agy配置.md:1) 和 [antigravity_cli_agy.md](../../agy/antigravity_cli_agy.md:116)。它们不是 Git 仓库中的已跟踪文档；实施时应把必要接入说明补入本仓库开发文档，仍以用户指定方式为准。

### 证据边界

- agy 官方资料已直接证实两个环境变量和 `modelProvider`；本机 `agy.exe --help` 也确认 `--model`。
- 现有 agy 样例把变量设到当前 PowerShell 进程，却没有恢复。不能声称其变量严格只存在于 agy 子进程；拟以 `try/finally` 恢复原值。这里的 finally 用于资源恢复，不吞异常。
- 已对本机 Codex `0.172.0` 完成隔离配置与假凭据 helper 验证：localhost 的 `/v1/models` 与 `/v1/responses` 均收到预期 Bearer token。本功能采用实测版本作为保守支持下限，不宣称它是官方首次支持版本。
- Context7 返回了 windows-rs 新版 API 布局；已另行读取本机缓存 `windows-sys 0.61.2` 的实际声明，确认该版本具有 `Win32_Security_Cryptography`、`Win32_Foundation`、`CryptProtectData`、`CryptUnprotectData` 与 `LocalFree`。实施按固定版本，不混用最新文档布局。
- 本次未读取或输出真实 API Key，也未改动三个 CLI 的配置、PowerShell profile 或登录信息。

## 3. 现有工程可复用点

| 位置                                                 | 当前职责与约束                                                         |
| ---------------------------------------------------- | ---------------------------------------------------------------------- |
| `src/components/statusline/StatuslineStudio.tsx:645` | 已有三个 CLI 的导航与独立状态栏工作区，可增加“状态栏 / 供应商”视图入口 |
| `src/services/statusline.ts:5`                       | TanStack Query 承担持久化查询；保持这一模式                            |
| `src/lib/commands/statusline-commands.ts:8`          | UI 操作经过集中 command 入口和类型绑定                                 |
| `src-tauri/src/commands/statusline.rs:46`            | 已处理默认目录、`CLAUDE_CONFIG_DIR` 与 `CODEX_HOME`                    |
| `src-tauri/src/commands/statusline.rs:195`           | 已有临时文件加原子替换                                                 |
| `src-tauri/src/commands/statusline.rs:1025`          | 已有服务端预检快照，前端只持有 plan ID                                 |
| `src-tauri/src/commands/statusline.rs:1049`          | 应用/恢复前检查外部修改                                                |
| `src-tauri/src/commands/statusline.rs:1082`          | 多文件提交失败时逆序恢复，并返回恢复失败详情                           |
| `src-tauri/src/commands/statusline.rs:150`           | 备份包含文件前后完整字节，并以 JSON 写入；不能直接用于新供应商密钥     |
| `src-tauri/src/bindings.rs:8`                        | Tauri commands 注册与自动生成 TypeScript bindings                      |

JSON 使用现有 `serde_json`；TOML 使用已有 `toml_edit` 保留其他表与注释。供应商与状态栏只共享配置路径、文件事务和必要的安全存储，不把新字段塞进状态栏 `Draft`。

## 4. 架构选项

| 方案                                           | 实现                                                                                                                                   | 优点                                                                                | 代价                                                                                                     |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| **A：供应商领域 + 三个原生配置适配器（推荐）** | 新增供应商列表、加密密钥库与独立部署命令；agy 按文档写 env/profile；Claude 合并 settings；Codex 合并 TOML 并使用官方 credential helper | 符合各平台原生契约，Claude/Codex 不依赖 shell profile；保留现有应用的预检与恢复体验 | 要扩展共享文件事务和备份保护；Codex helper 要验证版本兼容                                                |
| B：三个 CLI 都通过 PowerShell 包装函数启动     | 供应商信息由统一启动脚本读取，密钥解密后注入子进程                                                                                     | 凭据交付方式接近，可少写部分原生认证设置                                            | 额外接管 Claude/Codex 命令解析；直接执行 exe、cmd 或从其他程序启动时可能绕过包装函数；profile 冲突面更大 |

推荐 A。B 仅作为架构比较，不自动实现。供应商配置无须引入模型请求代理或常驻服务；HTTP 客户端在后续用户批准的模型发现补充方案中引入。

## 5. 推荐方案的用户行为

1. 三个平台各自维护供应商列表，支持新增、编辑、复制、删除；至少两个供应商可反复切换。
2. 基本字段为名称、Base URL、API Key、默认模型。按平台显示认证类型或模型映射，不提供无效的通用协议选项。
3. 保存只改变应用内供应商数据。明文 Key 仅在密码输入框和 Rust 请求边界短暂存在；重新加载只返回“已设置”，空输入表示保留，清除使用明确操作。
4. 点击“切换”自动生成脱敏预检，确认后一次性应用配置与活动供应商记录。供应商切换沿用此前选择的“预检后应用”，无需用户再手工复制配置。
5. 编辑当前活动供应商时显示“有待应用更改”；保存 Key 不会提前替换已部署的 Key。
6. 提供“恢复上次切换”和“切回官方配置”两个明确动作。删除正在使用的供应商前要求先切换或恢复默认，不能留下悬空的凭据引用。
7. UI 显示实际目标文件、当前活动供应商、尚未应用的变更和外部修改冲突；不把“文件写入成功”显示成“API 连通成功”。
8. 不内置商业供应商目录或自动请求模型列表。2026-11-28 用户批准[模型发现补充方案](2026-11-28-provider-model-discovery.md)，增加显式「获取模型」和搜索选择，继续支持手填；只查询元数据，不发送推理请求。

## 6. 各平台具体落盘规则

### agy：遵循项目已有文档

- `~/.agy_env` 管理 `GEMINI_API_KEY` 与可选 `GOOGLE_GEMINI_BASE_URL`。官方 Gemini endpoint 模式允许不设置 Base URL。
- 合并 `~/.gemini/antigravity-cli/settings.json` 的 `modelProvider: "gemini"`，保留 `statusLine`、title 以及其他用户设置。
- 通过两个 shell 的 `-NoProfile -NonInteractive` 查询真实 `$PROFILE.CurrentUserCurrentHost`。只为已安装且用户选中的 PowerShell 5.1/7 管理对应 profile。
- 使用明确起止标记幂等维护 `function agy`；保留标记外所有文本、编码和终端主题。发现现有非托管 `function agy` 时显示冲突，不能盲目重复追加。可对照指定文档精确识别旧版函数，在预检中提供明确接管选项。
- 不执行 `.agy_env` 内容，不使用 `Invoke-Expression`。只解析两个允许的键；拒绝换行注入、重复键或非法字段，值支持 `=` 等合法字符。
- 调用真正的 `Get-Command agy -CommandType Application`，传递原始参数；保存原环境变量并在 finally 中恢复，包括原先不存在的情况。
- 用户设定默认模型时，从单独托管的运行配置读取模型，并通过已证实的 `--model` 参数传递；显式传入 `--model` 时以用户参数为准。对 help/version/管理子命令不强塞会话参数。
- 切回官方时移除托管 `modelProvider`、停止注入托管 Key/URL，并移除应用自己的 profile 块；不删其他函数或账号登录缓存。已有终端要重新加载配置或重新打开。
- `.agy_env` 必须含明文凭据才能按指定机制启动；应用自身保存的其他供应商密钥仍加密。该文件不进入源码、日志或普通草稿，预检只显示“凭据将更新”。

### Claude Code：官方 settings/env

- 合并当前 `CLAUDE_CONFIG_DIR` 下的 `settings.json`，默认目录为 `~/.claude`。
- Base URL 写入 `env.ANTHROPIC_BASE_URL`。
- 认证可选 Bearer / x-api-key，分别写入 `env.ANTHROPIC_AUTH_TOKEN` / `env.ANTHROPIC_API_KEY`；只启用当前选择的一种。
- 默认模型写入官方 `model`；可选 Opus/Sonnet/Haiku 映射使用官方环境变量。未填写的映射不臆造。
- 预检列出已有 `apiKeyHelper`、另一种凭据、cloud provider 开关等冲突；只有列入已确认预检的项目才可替换或移除。保留其他 env 和状态栏/title。
- Key 按官方模式落在 CLI 的用户配置中；应用的供应商库和后续完整文件备份必须加密，不额外复制到明文草稿。
- 切回官方恢复/移除应用托管的路由与认证项，保留账号缓存。外部环境、项目或 managed 配置仍可能覆盖用户级设置，UI 如实显示这一边界。

### Codex CLI：官方 model_providers 与凭据 helper

- 合并当前 `CODEX_HOME/config.toml`，默认目录为 `~/.codex`。
- 为每条供应商生成稳定且不占用内置名称的 ID；更新顶层 `model_provider`、可选 `model`，维护对应 `[model_providers.<id>]`。
- 显式 `wire_api="responses"`，保留用户填写的 Base URL 路径，不自动重复拼接 `/v1`，不宣称支持仅实现 Chat Completions 的服务。
- 已保存 API Key 通过原生 `[model_providers.<id>.auth]` 提供。部署一个本地 PowerShell credential helper，用 Windows DPAPI 解密已应用的凭据快照，仅在 stdout 输出该 Key。
- helper 使用固定脚本路径和参数数组，不把 Key 拼进命令行；在应用关闭后仍可工作；本身失败必须非零退出、stderr 不包含 Key。
- helper 模式不与 `env_key`、`experimental_bearer_token` 或 `requires_openai_auth` 混用，不改写 `auth.json`。
- 切换时才更新“已应用凭据快照”；保存供应商草稿不能改变 helper 当前读取的凭据。
- 先用隔离目录与假 Key 验证本机 Codex 是否支持此契约；若不支持，明确版本要求或提交 `env_key` 配合独立启动注入的替代方案，不静默降级为 TOML 明文 Key。
- 切回官方设置原生 `openai` provider，并恢复/移除应用管理的默认模型；保留其他 provider、MCP、tui、项目配置及认证缓存。

## 7. 存储、事务与不变量

- 新增版本化供应商数据，存于应用本地数据目录 `providers/`；明文元数据不含 Key。密钥与敏感备份采用 Windows DPAPI 的 CurrentUser 范围，禁用交互提示，不使用 LocalMachine 范围。
- 已按批准方案将锁文件中已有的 `windows-sys = 0.61.2` 声明为 Windows 专用直接 dependency，启用必要 Win32 features；未升级其他依赖版本。
- 原生 CLI 按自身契约消费凭据；加密密钥库不改变 agy 文档规定的 `.agy_env` 格式。
- JSON/TOML 输入、URL、环境变量名和路径只在 IO/Tauri 边界校验。URL 只接受 http/https，拒绝内嵌用户名密码、换行和不支持的结构；所有解析错误不得带出原始敏感内容。
- 预检快照包括目标路径、配置文件、受影响的 profile、运行凭据、供应商修订号和活动状态。前端只接收脱敏变更及 plan ID；任一相关内容变化都要求重新预检。
- 共用一把配置写入锁，避免状态栏部署与供应商部署并发覆盖同一文件。操作成功后同时刷新两个领域的查询。
- 复用现有原子写入和失败逆序回滚；只允许写入后台解析的已知目标，不接受前端任意路径。一次失败不能留下配置已切换但 UI 活动记录未切换的状态。
- Claude 配置加入 Key 后，后续状态栏备份也可能包含 Key。因此**所有新建的完整配置备份都必须走加密写入**；旧明文备份保留只读兼容与原有冲突检查，不批量改写用户历史文件。
- 恢复时若文件已被其他程序修改，明确拒绝覆盖并要求重新评估；不自动强制恢复整个旧文件。
- DPAPI 加密不阻止同一 Windows 用户权限下的其他进程访问密钥；首版不承诺跨用户/跨电脑直接复制密钥库即可使用。

## 8. 按依赖排列的实施清单

- [x] 确认仓库规则、已有修改、官方资料和 agy 用户文档。
- [x] 从最新 `origin/main` 创建分支。
- [x] 确认每平台多供应商和切换范围。
- [x] 用户审阅并确认本方案，包括 Windows 直接依赖与凭据落盘规则。
- [x] 在隔离目录验证 Codex credential helper 能力；对 agy 函数做假可执行文件验证，确定参数、退出码与环境变量恢复契约。
- [x] 新增 `src-tauri/src/providers/` 中的供应商类型、加密存储、三个适配器和 profile/helper 资源；按实际职责拆分，不建立泛用插件框架。
- [x] 从 `src-tauri/src/commands/statusline.rs` 提取被两个领域实际复用的文件事务到 `src-tauri/src/config_deployment.rs`；保持原状态栏测试通过；新增加密备份写入及旧备份读取支持。
- [x] 新增 `src-tauri/src/commands/providers.rs`：列表、保存、删除、读取当前状态、预检、应用、恢复默认、恢复备份；注册到 `commands/mod.rs`、`bindings.rs`、`lib.rs`。
- [x] 新增 `src/services/providers.ts`、`src/lib/commands/provider-commands.ts`，重新生成 `src/lib/bindings.ts` 并更新 `tauri-bindings.ts` 的类型导出。
- [x] 新增 `src/components/providers/` 工作区，在 `StatuslineStudio.tsx` 增加视图切换；只将全局 UI 选择放入 Zustand，持久化数据走 TanStack Query，Key 输入保留在组件短生命周期状态中。
- [x] 完成供应商 CRUD、活动状态、待应用提示、脱敏预检和恢复流程，补齐 `locales/en.json`、`locales/zh.json` 文案。
- [x] 新增业务测试并覆盖下面的验收矩阵；按项目要求运行质量检查和构建。
- [x] 更新 `README.md`、`docs/userguide/userguide.md`、新增 `docs/developer/providers.md` 并加入文档索引；记录官方链接、凭据位置、支持版本和重启要求。
- [x] 审查完整 diff，排除无关改动、未使用代码、静默兜底与密钥泄漏；不提交。

## 9. 验证策略与验收矩阵

| 维度           | 必须验证                                                                                                                                            |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| 多供应商       | 同平台 A/B 保存后可交替切换；重启应用仍存在；其他平台不变                                                                                           |
| 保存与应用分离 | 修改活动供应商的 URL、模型或 Key 后，仅保存不改变 CLI 配置和 helper 凭据                                                                            |
| agy            | 两种 PowerShell profile、中文/空格/引号路径、BOM 与换行、重复部署不重复追加、文档旧函数冲突、参数透传与退出码、finally 恢复环境、默认模型参数优先级 |
| Claude         | 认证类型互斥；保留 statusLine/env/title；别名映射准确；原有认证冲突列入预检                                                                         |
| Codex          | Responses 配置层级正确；注释与 MCP/tui 保留；helper 在应用关闭时可用且只输出假 token；不改 auth.json；不支持的 CLI 版本明确失败                     |
| 保护密钥       | 列表/重读/预检/错误/日志不出现假 Key；加密文件不存在明文假 Key；损坏密文不返回空 Key 假成功；状态栏后续备份不泄漏 Claude Key                        |
| 事务           | 预检后文件变化、修订号变化、配置目录变化、并发部署、任一步失败回滚、恢复时外部修改、已有旧备份读取                                                  |
| 兼容           | 无供应商数据的已有用户正常启动；现有状态栏草稿、预检、应用和恢复通过回归                                                                            |

所有自动化测试使用临时目录和假 Key，不触碰用户真实 CLI 配置或真实 `$PROFILE`，不发付费模型请求。Windows DPAPI 测试必须实际验证加解密与错误传播，不能用恒等 mock 假装通过。

实施后的命令（以下命令均在 `C:\Users\KGMCW\Desktop\agy配置\statusline-studio` 执行）：

```powershell
npm.cmd run rust:bindings
npm.cmd run test:run -- src/components/providers
cargo test --manifest-path src-tauri/Cargo.toml --locked providers
cargo test --manifest-path src-tauri/Cargo.toml --locked statusline
npm.cmd run check:all
npm.cmd run build
git diff --check
```

具体 PowerShell 假 CLI 集成验证接入新增 Rust 测试，在本机 PowerShell 5.1/7 分别执行；断言退出码、收到的参数和变量恢复，不只做脚本字符串匹配。桌面 UI 手验由用户启动开发窗口，遵守仓库“不自动启动 dev server”要求。

## 10. 回滚与当前验证状态

- 实施过程中仅修改本功能文件；保留原暂存状态和未跟踪文件，不 reset、不清理其他计划、不自动提交。
- 应用层回滚使用预检快照与加密备份；出现外部修改则停止，不覆盖用户后续内容。切回官方和恢复上次配置分别实现。
- 删除本功能数据前必须先解除活动配置引用；不自动删除 CLI 登录缓存或其他供应商配置。
- **Executed & Passed**：官方资料与 Git 基线检查、Codex 假凭据本地 HTTP probe、TypeScript bindings 生成、13 项 provider Rust 测试、5 项 UI 测试；`npm.cmd run check:all` 通过（191 项前端测试、37 项 Rust 测试），`npm.cmd run build` 与 `git diff --check` 通过。目录快照条件 mutation 被测试捕获；恢复源文件后单测重新通过。逐项测试证据与断言审查记录位于 `.git/testagent/status.md`。
- **Not Run**：真实供应商 API 连通性（无用户凭据、不发送付费请求）；桌面视觉与键盘手验（遵循仓库不自动启动 dev server 要求）。

用户已以“按计划帮我进行”批准实施。本计划保持未跟踪；没有新增暂存或提交。
