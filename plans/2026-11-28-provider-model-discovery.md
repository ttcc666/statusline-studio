# 供应商模型列表拉取：补充实施方案

日期：2026-11-28。状态：用户回复“补充”批准方案 A 与新增依赖；实现、质量检查和 NSIS 打包已完成。继续使用 `feat/custom-agent-providers`；不使用子代理、不提交，保留全部已有修改。本文件保持未跟踪。

## 目标和用户行为

在供应商表单加入「获取模型」按钮。填写 Base URL 和 API Key 后即可拉取，无需先填模型或保存供应商；已有供应商可直接使用后台保存的 Key。拉取完成后，默认模型及 Claude 的 Opus/Sonnet/Haiku 映射都支持搜索选择，并保留手动输入。

1. 请求由明确点击触发；使用当前编辑中的地址、认证方式和新输入的 Key，Key 留空时使用该供应商已保存的 Key。勾选清除 Key 时不能借用旧 Key。
2. 模型显示名称和真实 ID，选择后写入 ID；不自动选择第一项，不覆盖用户已填模型。
3. 显示加载、结果数量、空列表和错误；可再次点击刷新。修改地址、认证方式、Key 或平台后清除旧候选项并忽略旧请求结果。
4. 未提供模型列表接口的网关明确显示 404/405；401/403 提示认证问题，429 提示限流，网络/超时/格式错误单独说明。失败不生成假模型或静默尝试其他协议，手填始终可用。
5. 只请求模型元数据，不发送对话、生成或计费模型请求。列表可获取不代表模型支持 Responses、工具调用或用户具有推理权限。
6. 拉取不写供应商库、CLI 配置、profile 或部署状态；后续保存、预检、切换继续沿用已有流程。

## 已取得的官方证据

本次已实际下载文档，原始内容保存在 `.git/testagent/`，不包含用户凭据。

| 平台                      | 官方接口和解析                                                                                                                                                       | 来源                                                                                                                                                                                         |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| agy / Gemini              | `GET /v1beta/models`；`models[].name`、`displayName`、`supportedGenerationMethods`；使用 `pageToken/nextPageToken` 翻页；API Key 可通过 `x-goog-api-key` header 传递 | [Models](https://aistudio.google.com/api-reference/models)、[List models](https://aistudio.google.com/api-reference/models/list-models)、[API key](https://aistudio.google.com/docs/api-key) |
| Claude                    | `GET /v1/models`；`data[].id/display_name`；`has_more/last_id` 配合 `after_id` 翻页；认证沿用当前供应商的 Bearer 或 x-api-key，并设置官方支持的 `anthropic-version`  | [List models](https://platform.claude.com/docs/en/api/models/list)、[CLI gateway](https://code.claude.com/docs/en/llm-gateway-connect)                                                       |
| Codex / OpenAI-compatible | `GET <Base URL>/models`，官方示例为 `https://api.openai.com/v1/models`；Bearer；解析 `data[].id`；当前官方 list 契约没有分页参数                                     | [List models](https://developers.openai.com/api/reference/resources/models/methods/list)                                                                                                     |

Gemini 的 `models/` 资源前缀在写入模型字段时移除；有 capabilities 时排除明确不支持 `generateContent` 的条目。能力字段缺失的兼容网关条目保留，以免依据名称臆测。Codex 列表不按 `gpt-` 等名称过滤，第三方模型 ID 没有统一命名。

URL 拼接遵循各平台契约：保留网关前缀和已有版本段，避免重复 `/v1` 或 `/v1beta`。agy 空地址使用官方 Gemini host；Claude root/prefix 补 `/v1/models`，已以 `/v1` 结束时仅补 `/models`；Codex 使用已保存的 Responses base path，只补 `/models`。在测试中固定这些行为，不自动探测多个地址。

## 架构选择与依赖

| 方案      | 具体实现                                                                            | 取舍                                                                                                   |
| --------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| A（推荐） | Rust 后端增加异步 HTTP client 和三个响应适配器，经 typed Tauri command 返回模型列表 | 能使用后台加密保存的 Key；统一超时/分页/错误；不受 WebView CORS 限制；需增加直接 production dependency |
| B         | 使用当前 windows-sys 的 WinHTTP FFI 实现 GET、TLS、headers 和响应读取               | 无新 crate 名称，但需新增 WinHTTP feature、大量句柄/缓冲区/异步处理，维护和测试成本明显更高            |

推荐新增 Windows 专用依赖：

```toml
reqwest = { version = "=0.13.5", default-features = false, features = ["native-tls", "system-proxy"] }
```

该版本已在 Cargo.lock 作为 Tauri 跨目标依赖出现，但目前 Windows production target 未使用，native TLS/proxy features 仍可能加入间接依赖；不能声称锁文件只增加一行。Context7 已查询 `/seanmonstar/reqwest/v0.13.5`，并核对本机源码的 redirect、timeout、connect_timeout、Response::chunk API。Windows 使用系统 TLS/证书与代理；复用 Tauri 异步 runtime，不新增独立 Tokio runtime。JSON 使用现有 serde_json。

## 实现边界与不变量

- 新增 `src-tauri/src/providers/models.rs`：请求类型、URL/认证构造、受限 HTTP 读取、分页解析和 `ProviderModel { id, name }`。
- 新增 typed command `list_provider_models`：仅接受 cli、可选 provider id/revision、当前 baseUrl/auth 和 `KeyChange`；模型和供应商名称不是拉取前置条件。
- 保存 Key 由 Rust 解密读取，不返回前端。输入新 Key 随 IPC 请求短期使用，不进入 TanStack Query cache、全局 store 或磁盘。
- 锁只覆盖目录读取与凭据快照，网络等待期间释放 `CONFIG_LOCK`，避免阻塞状态栏或供应商保存。
- URL 和 Key 复用保存功能的边界校验，提取实际共用的小函数，不用虚构 model/name 绕过完整表单校验。
- HTTP header 标记 sensitive；不把 Key 放 URL。关闭自动重定向，保留证书校验。错误只返回固定分类和 HTTP 状态码，不回显完整 response body、headers 或上游错误文本。
- 整次请求设总 deadline 20 秒，连接超时 5 秒；响应累计上限 2 MiB，最多 20 页、5000 个模型。检测重复分页 token、缺失必需 cursor、无效结构与超限；不将不完整列表伪装为成功。
- 模型去重保留服务端顺序；UI 搜索按名称/ID。列表只保存在当前表单状态，连接配置变化后作废。
- 使用已安装的 Popover/Command 组件或原生选择控件，保留可输入字段，明确 label、键盘操作与加载状态。辅助按钮必须 `type="button"`，获取/选择不提交表单。
- 没有目录 schema 迁移；原有 `.agy_env`/profile、Claude settings 和 Codex helper 部署方式不变。

## 顺序实施清单

- [x] 检查现有 ProviderEditor、typed bridge、目录读取与 KeyChange、现有依赖和组件。
- [x] 获取三平台官方模型列表文档与固定版本 reqwest 文档，核对分页和认证规则。
- [x] 确认方案 A 与新增 production dependency。
- [x] 增加 Windows reqwest 依赖并生成锁文件，审查实际新增包/feature；不升级无关依赖。
- [x] 实现 models.rs 与接口测试；抽取 URL/Key 共用校验；命令注册到 providers.rs / bindings.rs，生成 TypeScript 类型。
- [x] 增加 typed command、模型选择组件与 ProviderEditor 取模状态；补中文/英文加载、空列表、错误与操作文案。
- [x] 扩充前端测试，更新用户指南、开发文档与原计划“不提供模型发现”的过时说明。
- [x] 执行项目质量检查与生产构建；自审 diff 和凭据处理；按此前打包要求重新生成 NSIS 安装包。

实施结果：`check:all` 全部通过（203 前端测试、49 Rust 测试）；新增 12 项前端与 12 项 Rust 模型发现测试。绑定已重新生成，Windows 仅启用 reqwest native-tls/system-proxy；锁文件新增 19 个相关间接包，没有升级已有包。

release 程序已编译通过，x64 GUI、7,892,992 字节。Tauri bundle 最终复制失败：旧同名安装包仍有运行中的进程，拒绝覆盖。已使用生成的 `installer.nsi` 直接运行 makensis（退出 0），将产物复制并校验到 `src-tauri/target/release/bundle/nsis/Statusline Studio_0.1.0_x64-models-setup.exe`（3,818,971 字节；SHA256 `8A9AF119ED21413AA5E32D0B133579CAFD3245B7D00B6793D958E3AA271B654A`）。没有关闭用户进程。未执行真实供应商联网或安装后的 GUI 验收。

## 验收矩阵

| 行为                                 | 验证方式                                                                                             |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| 三平台模型列表与 URL 路径            | Rust 临时 localhost server 断言请求 method/path/header、返回解析，覆盖 root/prefix/已有版本段/尾斜线 |
| 已保存 Key、新输入 Key、清除与无 Key | 临时 DPAPI catalog + HTTP fixture；断言正确 header、revision 不匹配拒绝、Key 不返回或落盘            |
| 分页、去重和 Gemini capabilities     | 两页/多页 fixture、重复 token、缺 cursor、重复 ID、含 generateContent 与仅 embedding 模型            |
| 空/失败/不支持接口                   | 200 空列表、401/403、404/405、429、500、无效 JSON、非预期 schema、超时、超大响应                     |
| 重定向和秘密保护                     | 302 不跟随；恶意 upstream error body 含假 Key 时前端 error 不回显；配置及目录前后字节一致            |
| 手填、选择和 Claude 映射             | Testing Library 真实输入/搜索/选项交互；选择 ID 而非 display name，未点击保存不调用 save/apply       |
| 竞态                                 | 请求中修改连接或切平台、旧请求后返回不能覆盖当前列表；失败可重试，旧列表不会标作新结果               |
| 回归与打包                           | check:all、build、NSIS；保留原有用户修改与暂存状态                                                   |

命令均在 `C:\Users\KGMCW\Desktop\agy配置\statusline-studio`：

```powershell
npm.cmd run rust:bindings
cargo test --manifest-path src-tauri/Cargo.toml --locked providers
npm.cmd run test:run -- src/components/providers
npm.cmd run check:all
npm.cmd run build
npm.cmd run tauri -- build --bundles nsis --ci
git diff --check
```

测试使用 localhost 和假 Key，不读取或使用用户真实凭据。真实网关集成由用户填写信息后主动点击取模；此次开发不自动对用户已保存的供应商发送请求。

## 回滚和确认依据

新增能力不改变持久化 schema；若需要回退，回退模型发现相关代码/依赖即可，已有供应商及 CLI 部署继续可用。上一版安装包已经成功生成，本次实现完成后会重新打包交付。

用户提供的全局 AGENTS.md 要求：“Do not add production dependencies ... without explicit confirmation”；第 3 节要求高风险/鉴权改动写可执行计划并在实现前审阅。原已批准计划明确把模型发现排除首版，本次增加了携带凭据的外部 HTTP 请求与 HTTP client，故先确认这个新增范围。feature-dev 第 4 阶段也要求“取得实施确认”。本次确认不涉及重新选择已确定的平台、多供应商范围或 agy 部署方式。
