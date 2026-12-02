# 跟进三端 Statusline / Title 官方更新

日期：2026-12-01（Asia/Shanghai）

状态：方案 A 已完成，单代理实施、审查与验证结束；未提交或部署。

分支：`fea/statusline-title-updates`，从本地 `main` 的 `e8f6a1c` 创建。

执行方式：后续全部由主代理单独完成，不使用子 agent。已停止此前启动的只读探索子 agent。

## 目标与依据

在 Statusline Studio 中跟进已核实的上游变化，使新布局能够从设置、预览、生成脚本到真实 CLI 保持一致，同时保留已部署稳定版的行为。

| CLI         | 已核实基线                                                       | 本次适配                                                                                             |
| ----------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Codex       | 本机和最新稳定版均为 0.172.0；已比较 0.174.0-alpha.13 的官方类型 | 为 MCP 新节点和布局属性提供可选支持及版本判断；原生状态栏 33 项、title 25 项不扩项                   |
| Claude Code | 本机 2.1.317；最新 2.1.333                                       | 更新标题忙碌标记、终端进度条的内置插件依赖说明；保留仍有官方文档的设置项；记录新版状态栏修复与移除项 |
| agy         | 本机 1.5.20；官网日志到 1.5.16，本机 changelog 到 1.5.19         | 校正 title 操作说明，记录状态刷新改进；不依据缺失的 1.5.20 说明推测新增字段                          |

官方证据：

- [Codex 稳定版发布记录](https://github.com/openai/codex/releases/tag/rust-v0.172.0)
- [Codex alpha 类型](https://github.com/openai/codex/blob/rust-v0.174.0-alpha.13/codex-rs/skills/src/assets/samples/create-statusline/references/statusline.d.ts)
- [Codex alpha 编写指南](https://github.com/openai/codex/blob/rust-v0.174.0-alpha.13/codex-rs/skills/src/assets/samples/create-statusline/SKILL.md)
- [Claude 2.1.333 发布说明](https://github.com/anthropics/claude-code/releases/tag/v2.1.333)
- [Claude changelog](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md)、[statusline](https://code.claude.com/docs/en/statusline)、[settings-reference](https://code.claude.com/docs/en/settings-reference)
- [agy statusline](https://antigravity.google/docs/cli/statusline/)、[title](https://antigravity.google/docs/cli/title/)、[/title 操作](https://antigravity.google/docs/cli/commands/title/)

本次只读核查的缓存位于 `C:\Users\KGMCW\AppData\Local\Temp\statusline-audit-20261201`；正式覆盖文档需保留版本和官方链接，不依赖临时缓存长期存在。

## 代码探索结论

- 设置链路：`src/components/statusline/StatuslineStudio.tsx` → `LayoutFields.tsx` / `ModuleFields.tsx` / `TitleOptions.tsx` → `src/lib/statusline/model.ts` 的 `Draft`、`readDraft`、`generateOutput`。
- Codex 生成器：`src/lib/statusline/codex-script.ts:188` 的 `render_statusline` 已取得 `app.cli_version`，但目前仅用于显示版本；输出为一个 `row`，没有新节点的版本判断。
- `src/lib/statusline/diagnostic-ui.ts:4` 的 `codexUiRows` 只接受 `text/row/link/bold/italic/underline`。新的 `icon`、`spacer` 允许省略 children，与当前解析和生成器的遍历假设不同。
- 预览链路：`src/lib/statusline/payload.ts` → `codexUiRows` → `src/lib/statusline/preview.ts` 的 `Token` → `src/components/statusline/PreviewToken.tsx`。目前只表达横向排列和换行，需同步处理纵向布局、对齐、行数限制和列表。
- `src/components/statusline/LayoutFields.tsx:27` 的 Codex 分支只有 wrap 选项，不能直接利用已有 agy/Claude 的多行控件而不核对语义。
- Claude 的 `terminalTitleFromRename` / `terminalProgressBarEnabled` 已贯穿 Draft、界面、导出和 Rust 部署；`null` 保留，Boolean 显式覆盖。现有实现没有 `subagentStatusLine`，无需增加迁移删除逻辑。
- `src/lib/statusline/claude-script.ts` 已按 `COLUMNS - 4 - 2 * padding` 计算宽度，纠正旧手册即可，不重复修改正确的运行逻辑。
- 根目录旧手册位于仓库外：`../claude code/claude_code_cli.md`、`../agy/antigravity_cli_agy.md`、`../codex/openai_codex_cli_codex.md`。后续修改需单独报告，不会出现在本 Git 分支的 diff 中。

## 范围与验收条件

### Codex

1. 旧草稿、新建默认草稿继续输出稳定版支持的布局；新能力需要用户明确启用。
2. 支持已核实的 alpha 节点 `col`、`box`、`spacer`、`badge`、`code`、`list`、`list-item`、`icon`，以及 `row.justify`、`text.preserveWhitespace`、`text.maxLines`。
3. 新能力必须有可操作入口、可见预览和生成脚本，不以“诊断接受节点”代替完整支持。采用有限布局选项和模块样式，不新增任意代码执行或无限嵌套的页面搭建器。
4. 用 `app.cli_version` 判断实际渲染客户端是否支持选中能力；不要仅用工作台探测到的本机版本，因为导出的脚本可在其他机器运行。以已验证的 `0.174.0-alpha.13` 为本次新能力基线，实施时再核实精确支持边界。
5. 官方明确要求：选用了新能力而客户端支持未知或不足时，整个 UI tree 返回完整的 literal string。实现该显式兼容输出，保留全部非空模块信息；诊断中说明兼容输出原因，不把未知版本冒充已支持。
6. 兼容转换只处理版本能力不足；非法树、非法属性、超限、IO 错误仍报错，不 catch 后返回空白或伪成功。有效 JSON 字符串才是资源内容，不能混入日志或 ANSI 控制序列。
7. 验证节点和 props 的官方限制，包括 badge 子节点组合、icon 名称、list-item 放置、box 方向、spacer 的无子节点约束；保持 64 KiB JSON、16 KiB 文本、256 非空节点、深度 16。
8. 处理预发布版本的数字序号比较，不用字符串字典序判断 alpha.9 / alpha.13；对未知格式保留明确的“不确定”结果。新旧版本样本都执行真实 Python 生成脚本。
9. 原生 statusline 和 title 的字段、顺序、空选择以及 TitleOnly 的独立部署语义保持现有契约。

### Claude Code

1. 将 2.1.333 中标题忙碌标记、终端进度条依赖可启停内置插件的事实加入标题设置说明和用户文档，并指引到 `/plugin` 的 Built-in 页面。
2. 区分标题文本、忙碌标记和进度条。不要承诺单独开启 `terminalProgressBarEnabled` 一定能覆盖插件被禁用的状态。
3. 当前官方仍记录 `terminalTitleFromRename`、`terminalProgressBarEnabled`、`CLAUDE_CODE_DISABLE_TERMINAL_TITLE`，继续保留其导出和恢复行为；不因插件化而擅自删除设置。
4. 不猜测内置插件 ID 或未公开配置键；本轮不直接启停真实 Claude 插件。若后续希望在工作台管理这些插件，需要先验证官方操作契约再另定范围。
5. 标注 2.1.323 / 326 / 327 / 329 的修复已在新版 CLI 内实现；工作台不复制 CLI 的补丁。`subagentStatusLine` 已在 2.1.323 移除，说明文档应反映这一点。

### agy 与文档

1. `/title` 是切换开关，`/title on/off` 是显式开关；自定义字段由 `title.command` 脚本输出。修正旧手册“交互勾选并排序字段”的说法。
2. Claude `padding` 是左右水平留白；费用字段为 `cost.total_cost_usd`。校正旧手册对应说明和示例。
3. 更新覆盖表和使用说明的日期、稳定/预发布范围、版本条件和信息缺口。agy 1.5.20 未取得说明的事实必须保留。

## 方案比较与推荐

| 方案                          | 落点与方式                                                                                                                 | 成本与限制                                                                                       |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| A：在现有模块编辑器扩展，推荐 | 在 Draft 增加可选布局/展示属性，现有布局和模块面板提供选择；生成器、诊断解析、预览同步支持；版本能力判断集中到小型契约模块 | 延续已有操作方式；需要为新字段补默认值及旧草稿迁移；控件只表达本轮明确支持的布局，不开放任意嵌套 |
| B：增加独立的高级结构模板入口 | 保留现有模块编辑器，在高级面板编辑有类型的布局树；同样使用版本判断、校验、预览和生成器                                     | 也能覆盖本轮节点，但形成两套作者入口，新增模板保存、编辑交互和文档负担，现阶段改动面更大         |

推荐 A。通过现有行/模块顺序实现纵向布局与列表；通过模块展示属性实现 badge、code、命名 icon；通过行属性和分隔位置实现 justify/spacer。box 作为明确方向的分组输出，预览和诊断均按官方类型接受。计划确认后先收敛具体 Draft 字段，再逐层实现，不建立通用解释器。

## 实施清单

- [x] 核查 Git 状态并从当前 main 创建 `fea/statusline-title-updates`。
- [x] 只读核查三端官方证据、生成器、预览、诊断和旧草稿加载入口。
- [x] 编写本计划，保持未跟踪、不暂存。
- [x] 用户审阅推荐方案 A 及上述范围。
- [x] 固定官方 fixture 和版本能力边界；新增 `codex-layout.ts` 契约，列明节点和属性约束及兼容输出规则。
- [x] 在 `model.ts` 和专用契约增加可选字段及边界校验；沿用 `capabilities.ts`，旧草稿补默认值，保存重读保持原有内容。
- [x] 修改 `codex-script.ts` 的节点生成、版本判断、完整文本兼容输出和大小统计；资源 URI、MIME、MCP 请求 ID、stderr/stdout 隔离保持原有契约。
- [x] 修改 `diagnostic-ui.ts`、`preview.ts`、`PreviewToken.tsx`，沿用 `payload.ts` 输入契约。浏览器展示布局方向、间隔、对齐、限行及 CJK 文本；真实 alpha 终端显示仍待验证。
- [x] 在 `LayoutFields.tsx`、`ModuleFields.tsx`、样式控件和双语文案接入新选项；区分 alpha 预览与稳定版兼容效果。
- [x] 通过双语文案更新 `TitleOptions.tsx` 的 Claude 提示，保持现有设置三态及模式语义；不写 plugin 配置。
- [x] 更新仓库内三份文档和仓库外三端旧手册。
- [x] 补充真实生成脚本、旧草稿迁移、交互、非法输入和资源限制测试，复用既有协议及部署回归测试。
- [x] 运行针对性测试、完整质量检查、生产构建；单代理审查完整 diff，无新增 catch、生产依赖或无用抽象。
- [x] 记录改动、准确验证命令、已执行结果及未验证限制；未提交、不推送。

## 验证策略与命令

全部命令工作目录：`C:\Users\KGMCW\Desktop\agy配置\statusline-studio`。

已执行完整质量检查及构建，收尾时另跑受影响用例：

```powershell
npm.cmd run test:run -- src/lib/statusline/codex-layout.test.ts src/lib/statusline/capabilities.test.ts src/components/statusline/CodexLayout.test.tsx src/components/statusline/Capabilities.test.tsx src/components/statusline/TitleOptions.test.tsx src/components/statusline/Extensions.test.tsx --maxWorkers=1
npm.cmd run check:all
npm.cmd run tauri:check
git diff --check
```

新增协议测试文件应补入针对性命令。只有 typed Rust contract 改动时才执行 `npm.cmd run rust:bindings`，随后检查生成文件差异。

重点用例：

- 稳定版 0.172.0、已验证 alpha、较早 alpha、未知/缺失版本，分别检查资源实际内容及诊断说明；旧布局在稳定版仍输出原有合法树。
- 每个新增节点的有效样本、非法属性和组合、嵌套布局、文本继承、保留空白、maxLines、列表编号和弹性间隔；比较官方 fixture、真实 Python 输出与前端可见结果。
- 版本不支持时保留模块内容和顺序的完整字符串输出；未知节点和超限报错，不能经兼容输出隐藏坏数据。
- 旧草稿 round-trip、个人预设、原生 33/25 项、TitleOnly、Claude 三态配置和备份恢复；确认没有引入 alpha 默认启用。
- 窄终端、CJK/emoji 和多行预览的视觉检查。仓库规定不自行启动 dev server，可用现有运行实例或构建产物；真实 alpha CLI 当前未安装，若未实际运行需明确标为未验证。

## 不变量、风险与回退

- 保留现有未跟踪计划，不更改 API Key、provider、用户插件启用状态、真实 CLI settings、费用账本和已部署脚本；本轮适配在源代码与临时 fixtures 中完成。
- 不安装或升级 CLI，不新增 production dependencies。若后续需要真实部署，先生成可审阅结果并按用户授权执行。
- alpha 协议可能继续变动；本轮记录固定 tag，未来未验证版本不宣称已验证。浏览器预览的字体和主题色只能近似终端，不能承诺像素一致。
- `row.justify`、相邻字符串合并、spacer、maxLines 可能影响布局语义，需以官方源码和测试补充类型说明，不能只根据 CSS 外观猜测。
- 新字段默认关闭并保持旧输入有效；回退时可选择稳定布局重新生成。尚未部署时无需恢复真实配置；已有预设要在迁移测试中证明可重读，不破坏旧字段。
- 若需撤销本轮代码，仅针对本轮 diff 操作，不使用 `reset --hard`、`clean` 或删除已有计划；仓库外手册按各自 diff 恢复。

## 验证记录

`npm.cmd run check:all` 通过：28 个前端测试文件，334 passed / 2 skipped；Rust 133 passed / 2 ignored，doc tests 2 ignored。前端跳过项为现有账本测试的 Codex 不适用分支；Rust 的 generated_agy_title_only_contract 由 TypeScript 集成测试执行，bindings 导出与 doc examples 保持原有 ignored 配置。

版本条件突变 `>= 13` → `> 13` 被 baseline alpha 测试捕获，已还原；新增两文件 26 项测试恢复后通过。最后边界收尾增加数组/空值拒绝及浅色终端徽章前景色，另跑定向验证。

生产构建、Rust cargo check 通过；浏览器静态预览使用模拟 Tauri 接口，检查 1920px 列表与 720px 窄窗徽章/模块样式入口，无页面横向溢出及控制台错误。临时页面及静态服务器已关闭。未启动 dev server，未安装 alpha CLI、未修改真实 CLI 配置、未提交或推送。

最终单 worker 定向回归 6 文件 / 65 项全部通过（保留 5 秒默认超时）；最终 `tauri:check`、受影响文件 ESLint、Prettier 和 `git diff --check` 全部通过。一次并行构建期间的定向运行有两项 UI 超时；串行重跑已通过，没有提高超时或削弱断言。

测试过程、需求证据表及断言审查保存在仓库外临时目录 `C:\Users\KGMCW\AppData\Local\Temp\statusline-audit-20261201\tests`。依赖、lockfile、Rust bindings 和暂存区无变更；三个已有/本轮计划均保持未跟踪。
