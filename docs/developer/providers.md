# 自定义供应商接入

2026-11-28 核实：agy 1.5.19、Claude Code 2.1.317、Codex CLI 0.172.0。仅管理 Windows 用户级配置，三个平台各自支持多供应商。保存与部署分开，所有切换和恢复都先预检；支持用户主动获取模型列表，不提供模型调用代理或隐式连通性测试。

## 官方依据

| 平台    | 官方资料                                                                                                                                                                                                                                    | 采用的契约                                                                            |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| agy     | [认证](https://antigravity.google/docs/install#using-a-gemini-api-key)、[CLI 设置](https://antigravity.google/docs/cli/using)、[headless](https://antigravity.google/docs/cli/headless)                                                     | `modelProvider="gemini"`，`GEMINI_API_KEY`，可选 `GOOGLE_GEMINI_BASE_URL`             |
| Claude  | [Gateway](https://code.claude.com/docs/en/llm-gateway-connect)、[settings](https://code.claude.com/docs/en/settings)、[model config](https://code.claude.com/docs/en/model-config)                                                          | `env.ANTHROPIC_BASE_URL`，Bearer token 或 API key，默认模型与模型别名                 |
| Codex   | [Advanced config](https://learn.chatgpt.com/docs/config-file/config-advanced)、[reference](https://learn.chatgpt.com/docs/config-file/config-reference)、[gateway](https://learn.chatgpt.com/docs/enterprise/connect-to-a-gateway)          | `model_provider`、`model_providers`、`wire_api="responses"`，原生 `auth.command/args` |
| Windows | [DPAPI](https://learn.microsoft.com/en-us/windows/win32/api/dpapi/nf-dpapi-cryptprotectdata)、[PowerShell profiles](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_profiles?view=powershell-7.5) | CurrentUser 加密；沿用用户已有 profile                                                |

agy 按本项目外部现有文档 `../agy/any-agy配置.md` 与 `../agy/antigravity_cli_agy.md` 指定的 `.agy_env` + `$PROFILE` 函数方式接入。函数只需按文档配置一次，应用不发现、改写或接管 profile。日常切换仅更新连接字段和必要的 `modelProvider`。官方 [settings schema](https://antigravity.google/schemas/v1/settings.json) 明确 `model` 保存 `/model` 的标签，不是任意供应商模型 ID，因此保留 CLI 选择，不生成 runtime 或注入 `--model`；供应商表单的 agy 模型仅为参考记录。

Codex `auth.command` 已用隔离的 `CODEX_HOME`、假 Key 和 localhost HTTP server 实测：0.172.0 的 `/v1/models` 与 `/v1/responses` 请求均带 helper 返回的 Bearer token。0.172.0 是本功能的保守支持下限，不是对官方首次引入版本的断言。预检运行本机 `codex --version`，拒绝低于下限或无法识别的版本；不访问模型接口。

## 代码边界

| 文件                                                                  | 职责                                                                             |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `src/components/providers/ProviderStudio.tsx`                         | 平台列表、切换/恢复/复制/删除与查询刷新                                          |
| `ProviderEditor.tsx` / `ProviderConfirmation.tsx`                     | 连接表单与原生模态 dialog；Key 只保留在表单短期状态，不进入 Query mutation cache |
| `src/services/providers.ts` / `src/lib/commands/provider-commands.ts` | TanStack Query 只缓存脱敏 summary；typed command bridge                          |
| `src-tauri/src/commands/providers.rs`                                 | IPC 边界，解析目标位置与共享锁                                                   |
| `src-tauri/src/providers/store.rs`                                    | 供应商 CRUD、修订检查、输入验证、加密目录                                        |
| `src-tauri/src/providers/models.rs`                                   | 显式获取模型、协议解析、分页与请求限制                                           |
| `src/components/providers/ModelPicker.tsx`                            | 按名称/ID 搜索模型，默认模型和 Claude 映射共用候选                               |
| `src-tauri/src/providers/adapters.rs`                                 | JSON/TOML 合并与脱敏字段变化                                                     |
| `src-tauri/src/providers/deployment.rs`                               | 服务端预检、快照、应用和恢复、活动供应商记录                                     |
| `src-tauri/src/providers/shell.rs` / `credential.ps1`                 | agy env 连接字段合并、Codex 版本检查与凭据读取                                   |
| `src-tauri/src/config_deployment.rs` / `protected_storage.rs`         | 与状态栏共用的原子文件事务、配置锁及 DPAPI                                       |

新增命令通过 `src-tauri/src/bindings.rs` 注册，`npm.cmd run rust:bindings` 生成绑定。Zustand 只保存工作区视图和选中 CLI；供应商数据不放进 UI store。

供应商页面的配置说明与字段提示来自 `locales/en.json` / `locales/zh.json` 的 `providers.guide.*` / `providers.help.*`。`ProviderFieldHelp.tsx` 复用 Tooltip，支持 hover/focus、点击及触屏，保持焦点并允许 Escape 关闭；按钮使用 `type="button"`。只传入描述和配置路径，不传入 Key；Claude 凭据映射跟随所选 auth，Codex 配置路径固定为 `model_providers.custom`，加密 Key 文件路径使用供应商库记录的 ID。说明描述当前部署行为，后端写入契约改变时须同步更新。

## 落盘与应用规则

应用目录由 Tauri `app_local_data_dir` 解析。数据按 `providers/<cli>/targets/<config-path-hash>/` 隔离，支持 `CLAUDE_CONFIG_DIR` 和 `CODEX_HOME`。hash 沿用现有状态栏的路径散列，仅用于目录命名，不作为安全校验。

| 文件                               | 内容与保护                                                 |
| ---------------------------------- | ---------------------------------------------------------- |
| `providers.bin`                    | 版本化目录、稳定 ID、配置与 Key；整个文件 DPAPI 加密       |
| `state.bin`                        | 活动 ID/修订、首次模型基线、部署快照和上次备份；加密       |
| `backup-*.bin`                     | 文件 before/after 与状态快照；加密                         |
| `key-studio_<n>.bin`               | Codex 每个 provider 已应用的 Key；加密，保存草稿不会更新它 |
| `statusline-studio-credential.ps1` | 通用解密脚本，无 Key；stdout 只输出 token，错误非零退出    |

DPAPI 封装使用 `SSDPAPI1\0` 文件头和 CurrentUser、UI_FORBIDDEN；失败直接报错，释放 Windows 分配的缓冲区。`windows-sys = 0.61.2` 为 Windows 专用直接依赖，沿用锁文件已有版本。该保护不防御同一用户权限下的进程，也不支持直接把密文复制给另一用户/电脑使用。

- **agy**：只合并 settings 的 `modelProvider`；路由字段无变化时保持整个 JSON 原始字节。`.agy_env` 仅修改 `GEMINI_API_KEY` 和 `GOOGLE_GEMINI_BASE_URL`，保留其他行、注释顺序、BOM 和原有换行，拒绝重复目标键和非 UTF-8 文件。PowerShell profile 和 CLI 模型不在切换范围内。
- **Claude**：合并 settings；移除与自定义路由冲突的 `apiKeyHelper`、另一种认证字段、cloud 开关和旧模型映射。预检逐项列出字段名，不返回凭据值。保留其他 env、状态栏与标题。
- **Codex**：统一使用 `model_provider="custom"`。供应商库仍以 `studio_<n>` 独立保存多条配置和加密 Key。切换在 `model_providers.custom` 内更新 `name/base_url/wire_api/auth.command/auth.args` 和顶层 `model`；保留额外字段、其他 provider 表及现有 auth 超时/刷新设置（缺省分别为 5000/300000 ms）。移除直接冲突的 `env_key/requires_openai_auth/experimental_bearer_token`；非表类型的 custom/auth 拒绝写入。用固定 PowerShell 路径及参数数组调用 helper；不改 `auth.json`，也不自动添加 `/v1`。界面提示退出并重启 Codex，不自动管理进程。

Codex 会话保存 provider ID，官方 [#59503](https://github.com/openai/codex/pull/59503) 明确恢复时使用会话原 provider。固定 `custom` 让该 ID 下的会话在重启后使用新连接；旧模型仍需供应商支持。旧版 `studio_*` 表和凭据保留，不改历史会话或批量重映射旧 ID；已有旧 ID 会话仍使用其原定义。

切回官方会移除自定义认证/路由、恢复 Claude/Codex 首次管理前的模型（Codex 指向 `openai`），agy 始终保留当前模型，不删除账号登录信息。已生成的 Codex 非活动 provider 表和加密凭据快照保留，避免破坏用户其他配置引用；从库删除供应商不等同于吊销上游 API Key。agy 切换后退出 CLI，再通过已有函数启动即可；首次安装按项目文档准备函数。Base URL 留空时写入空 URL 值，确保文档函数清除旧进程中的地址。

## Codex 供应商独立连接设置

按 Codex CLI 0.174.0 的[官方供应商定义](https://github.com/openai/codex/blob/rust-v0.174.0/codex-rs/model-provider-info/src/lib.rs)维护以下字段，仍使用 `wire_api="responses"`：

| 字段                           | Studio 可填写范围     | 留空时 CLI 默认值                     |
| ------------------------------ | --------------------- | ------------------------------------- |
| `supports_websockets`          | HTTP / 优先 WebSocket | 启用自定义时必须明确选择，初始为 HTTP |
| `websocket_connect_timeout_ms` | 0–4294967295 整数     | 15000 ms                              |
| `stream_idle_timeout_ms`       | 0–4294967295 整数     | 300000 ms                             |
| `request_max_retries`          | 0–100 整数            | 4                                     |
| `stream_max_retries`           | 0–100 整数            | 5                                     |

`ProviderConfig.codexConnection` 为可空结构，旧记录缺字段与新建记录均为 `null`，默认不改变上述五字段。仅对需要的供应商显式启用；保存、复制和修订检查均包含该结构，保存不部署。前端使用原生数值范围与整数约束；Rust IPC 反序列化拒绝负数、小数、字符串及 u32 溢出，保存边界进一步限制重试次数与 CLI 类型。

首次应用自定义连接前，`State.codex_connection_baseline` 捕获当时配置（文件不存在用空字节表示），经 DPAPI 加密并参与已有事务与备份。自定义供应商之间切换共享该基线，明确覆盖五字段；可空整数为 `null` 时删除对应 TOML 键以使用 CLI 默认，不沿用前一供应商或基线的数值。切到未启用的供应商、关闭并应用自定义设置或切回官方时，仅恢复五字段并清除连接基线，不回滚状态栏、其他 provider、headers 或其他配置。完整备份恢复会同时恢复连接基线状态。

`ProviderPlan.warnings` 只返回固定枚举。预检提示 `features.responses_websockets` / `responses_websockets_v2` 在 0.174.0 已移除，但不擅自删除。变化列表输出实际字段路径，不输出 TOML 值或凭据。开启 WebSocket 只表示优先采用该传输，CLI 仍可回退 HTTP；握手、模型列表和配置应用成功均不等于完整推理成功。

2026-12-05 隔离实测：本机 Codex 0.174.0 使用 `--strict-config` 接受这五个字段。假 Key 与 localhost 接收端记录到 HTTP 模式直接 POST `/v1/responses`；WebSocket 模式先发送 Upgrade GET，接收端以 426 拒绝后回退 HTTP POST。验证脚本退出 0；CLI 因接收端有意拒绝模型请求而退出 1，未验证真实供应商的完整推理。

## 事务与冲突

预检只返回 plan ID、目标路径、字段名和固定配置警告。后台持有目录原始密文、文件前后字节和配置路径；目录修订、文件或路径变化都会使应用失败。状态栏和供应商共用 `CONFIG_LOCK`，并在每次文件写入前再次比较快照。文件采用同目录临时文件与原子替换，失败按逆序恢复；活动记录也参与事务。

供应商配置的生成、首次基线与事务快照共用同一次读取结果；`.agy_env` 合并也保留原始读取快照。预检期间 CLI 或编辑器对文件的修改、新建或删除，会在应用时触发冲突，不会被重新读取的快照掩盖。

恢复使用上次备份的完整字节，拒绝覆盖部署之后的外部修改；已删除的前一活动供应商不能被恢复。正常重新预检切换会读取最新文件，合并无关改动。共享配置被状态栏重新部署后，供应商旧备份恢复也会因快照不符被阻止，避免抹去新的状态栏配置。

旧版 agy 部署记录如果包含 profile/runtime，读取时排除这些越界快照并禁用其旧备份恢复；下次正常切换重新建立两文件范围的备份。不自动重写或删除用户启动脚本。曾使用旧版接管函数的用户应从自己的备份恢复原函数一次。

## agy 流式错误诊断

`iterateResponseStream: invalid stream chunk: : PING` 是网关 SSE 心跳与客户端解析的兼容问题。SSE 标准允许冒号开头的注释行，但 [Google Go GenAI 解析实现](https://github.com/googleapis/go-genai/blob/main/api_client.go) 的默认分支会对此报错。应由网关关闭/调整该心跳或由客户端修复解析；本应用不代理模型流。`400 INVALID_ARGUMENT` 若没有 details，需要供应商按 request ID 查询参数拒绝原因，不能仅凭状态码断言是 Key 或模型错误。

包含完整 CLI 配置的新状态栏备份同样加密为 `backup.bin`，避免再次复制 Claude Key。旧 `backup.json` 保留只读兼容。切回旧版应用前应先使用新版恢复，因为旧版不会读取 DPAPI 备份。

## 主动获取模型

`list_provider_models` 接受当前 `cli/baseUrl/auth/KeyChange` 和可选的 `id/revision`，不要求名称或模型。`prepare` 在共享锁内读取凭据快照；随后释放锁，使用 Windows 专用 reqwest 0.13.5 异步 GET。Key 留空使用保存值，Clear 不借用旧 Key；不写目录、配置或部署记录。

| 协议   | 路径与认证                                                                                                                     | 分页与解析                                                                         | 官方依据                                                                                                                         |
| ------ | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Gemini | 空地址用官方 host；保留前缀和 v1/v1beta/v1alpha，默认补 `/v1beta/models`；`x-goog-api-key`                                     | `pageToken/nextPageToken`；去掉 `models/`，明确不支持 `generateContent` 的条目排除 | [List models](https://aistudio.google.com/api-reference/models/list-models)、[API key](https://aistudio.google.com/docs/api-key) |
| Claude | root/prefix 补 `/v1/models`，已有 `/v1` 只补 `/models`；Bearer 或 `x-api-key`；`anthropic-version: 2026-10-21`（当前官方示例） | `after_id/has_more/last_id`；`id/display_name`                                     | [List models](https://platform.claude.com/docs/en/api/models/list)                                                               |
| Codex  | Base URL 仅补 `/models`；Bearer                                                                                                | `data[].id`，不按名称过滤；官方 list 没有分页参数                                  | [List models](https://developers.openai.com/api/reference/resources/models/methods/list)                                         |

总 deadline 20 秒，连接超时 5 秒，累计响应 2 MiB、20 页、5000 条上限，重复分页游标直接报错。模型按服务端顺序去重。保持证书验证，关闭重定向和自动重试，认证 header 标记 sensitive；错误仅返回固定分类和 HTTP 状态，不透传 URL、响应正文或 headers。使用系统 TLS 与代理；无额外 Tokio runtime。

`ProviderEditor` 以本地 state 保存候选，使用递增请求序号丢弃地址/认证/Key 变化、刷新、保存和卸载前的旧响应。平台与供应商由 `ProviderStudio` 的 React key 隔离。输入 Key 不进入 Query cache。`ModelPicker` 复用现有 Popover/Command，按名称和 ID 搜索、选择真实 ID；保留手填，不自动选第一项，不提交表单。

## 验证

所有命令在仓库根目录执行：

```powershell
npm.cmd run rust:bindings
npm.cmd run test:run -- src/components/providers
cargo test --manifest-path src-tauri/Cargo.toml --locked providers
cargo test --manifest-path src-tauri/Cargo.toml --locked statusline
npm.cmd run check:all
npm.cmd run build
git diff --check
```

测试使用临时目录和假凭据，实际执行 Windows DPAPI 和 Codex PowerShell helper；覆盖 agy 切换/恢复不修改 profile、模型与无关配置。不会修改真实 profile、CLI 配置或登录信息，不发付费模型请求。桌面视觉/键盘验收由本地启动应用完成；应用文件写入成功不等于 API 连通成功。
