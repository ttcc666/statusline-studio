# Statusline 扩展契约

沿用 Draft → preview / generateOutput → typed commands → Rust 预检/快照/原子写入。组合指标由 `extra-modules.ts` 注册，官方原始字段由 `official-fields.ts` 注册；`presentation.ts` 保存展示规则，`shell-presentation.ts` 将同一规则生成 PowerShell。Codex 保持 MCP `resources/read` 协议，支持 `wrap` / `nowrap`，旧草稿默认 `wrap`。

## 样式与布局契约（2026-12-04）

官方来源为 [agy](https://antigravity.google/docs/cli/statusline/)、[Claude Code](https://code.claude.com/docs/en/statusline) 和 [Codex 0.174.0 UI 类型](https://github.com/openai/codex/blob/rust-v0.174.0/codex-rs/skills/src/assets/samples/create-statusline/references/statusline.d.ts)。版本/通道及固定发行证据见[官方覆盖](statusline-official-coverage.md)。字体、字号仍由终端管理。

- `capabilities.ts` 管理颜色、边框和 URL 边界。旧草稿默认两行、无边框、无新增文字效果/链接；agy 管理项为 null，表示保留现有配置。草稿与导出边界拒绝非法颜色、URL、行号和非安全整数 gap。
- `layout.ts` 与 `shell-layout.ts` 使用等价宽高预算：先减小留白，宽度不足 3 列或高度不足 3 行时去掉边框；空内容不输出空框。边框是脚本字符，不能写入官方不存在的 settings 属性。内容行最多 128，删除非空行须先移动模块。
- `terminal-width.ts` 的 PowerShell 字符宽度计算忽略 SGR / OSC 8；Unicode 标量保持完整，截断后关闭链接及重置样式。终端字体对组合 emoji 的宽度仍可能不同；ASCII 边框可避免框线字形差异。
- agy 的 enabled / stack_with_default / padding 各自可选，padding 是上方空行，由 CLI 添加；TitleOnly 不改这些字段。Claude padding 是左右各侧，宽度预算仍为 `COLUMNS - 4 - 2 * padding`。`autoHeight` 仅是脚本选项，以 `max(0, LINES - reserveRows)` 限制总输出行（含边框）；0 / 未知高度不限制，默认关闭。模拟高度字段为 `sim.terminalLines`，与原有 `sim.lines` 增删行数分开。
- Codex MCP 支持官方全部颜色 token、normal/bold、italic/underline、gap、background、wrap、HTTP(S) href 和 title；默认颜色在节点中写 null 或省略。`diagnostic-ui.ts` 递归验证所有官方节点，样式继承并保留嵌套行；JSON 最多 64 KiB、256 非空节点、根深度 0 到 16、文本合计 16 KiB。Python 生成器使用相同限制并紧凑序列化资源。超限报错，不输出伪造成功结果。
- `PreviewToken.tsx` 只在用户点击链接后调用 opener；解析和模拟不发网络请求。语义颜色仅为近似展示，导出保留 token。Codex 原生模式只编辑 33 项官方字段和主题色开关，不生成 MCP 样式或边框。

## 数据边界

### Codex 稳定布局与 Claude 上下文（2026-12-04）

`codex-layout.ts` 定义 `Draft.codexLayout`（row/rows/col/box-row/box-col/list、justify、columnGap、marker）和可选的 `StatusModule.codex`（text/badge/code、badgeColor、iconName、spacerBefore、preserveWhitespace、maxLines）。旧草稿补默认单行，不改变选项顺序。多行按模块 row 分组；切回单行把启用项归到第 1 行。其他布局使用所有 row>0 项。box 是 flex 布局，不是边框。spacer 仅由横向布局生成。

图标统一由 `ModuleFields.tsx` 的 ChooseIcon 面板选择，Codex 内置命名图标作为独立分类加入原有图标网格。触发按钮和选中标记读取实际 iconName/hex；选择 Nerd Font、自定义 hex 或动态圆环时清空 iconName，选择命名图标时保留原 hex，均保留其他 codex 样式并开启 showIcon。高级显示不再提供重复的命名图标下拉框。

草稿导入只接受字符串 iconName；不能让数组经属性键转换成为有效图标名。布局描述的是生成树，不保证可见行数：Codex 0.174.0 的 FooterLayout 在普通布局中给状态与提示合计 2 行，独立状态区域按高度给 2–4 行，提示会占用其中的行数。实际显示还受输入区和终端高度约束，超出时可裁剪并出现省略号。

TS 模拟树与生成的 Python 树遵守相同结构；`diagnostic-ui.ts` 在外部输入边界拒绝非法属性、badge 子节点组合、未知 icon、非法 gap/maxLines 及资源超限。没有 props 的节点也拒绝空 props 对象。list-item 可独立出现或经过容器嵌套；最近 list 的计数涵盖嵌套显式 item，内层 list 独立计数。icon/spacer 可以没有 children，不能按必有 children 遍历。Python 通过 `app.cli_version` 数字元组判断稳定版 >=0.174.0；未知、旧版或 prerelease 在选用新能力时整个树返回 literal string，诊断附带 `compatibility: "plain-text"`。未使用新能力的旧单行不强制降级。无数据仍为 null，兼容路径不吞错误或丢弃字段。

`PreviewToken.tsx` 使用 flex 展示列、列表、对齐、spacer、badge 和 code；列中的空元素保留行槽，嵌套横向 row 按内容宽度。`codex-text.ts` 按终端字符宽度换行并限制 maxLines。同一 text 的 maxLines 优先于自身 preserveWhitespace，但不会取消从父节点继承的空白保留；子节点 false 也不取消继承。code 保留空白、重置外层粗体与颜色，内部可显式重设样式。省略号不继承链接，命名图标作为整体截断。模拟中使用预览列宽；实际可用宽度由 Codex 终端决定。浏览器主题色、字体、组合 emoji、复杂嵌套分配宽度仅为近似，不能据模拟声称完成真实 TUI 验收。

模拟预览仅将 `CodexUiLimitError` 转换为明确的错误结果；其他异常继续抛出。超限时工作台仍可编辑和保存草稿，并支持独立标题预检，但禁止完整配置预检与源码复制、导出。错误提示不依赖预览侧栏是否展开；减少模块、文本或嵌套样式后自动恢复。真实数据的最终容量限制仍由 Python 生成器校验。

Claude 组合上下文的 Token 值优先取 `total_input_tokens`，缺失时用当前 input+cache_read+cache_creation，不加 output。`contextFull` 是默认关闭的派生模块和标题项，使用 `total_input_tokens / context_window_size`，不覆盖 CLI 自带百分比。缺失/零窗口、缺失 input 时隐藏，明确 input=0 时显示 0%。stable 2.1.332 与 latest 2.1.336 的百分比窗口差异见官方覆盖。TitleOnly、所有权恢复和可选 bool/null 的语义不变。

### 运行预算与共享状态（2026-12-01）

`runtime-script.ts` 为 agy、Claude 和 agy 原生标题提供统一运行边界。内部等待使用脚本入口起算的 3000ms 预算（不含 PowerShell 启动）；Git 的等待、进程和输出管道共用 1200ms 子预算，缓存锁最多等待 150ms。缓存读取与原子替换共用互斥锁，避免 Windows 读取句柄阻止并发替换。分支模式仅调用 symbolic-ref（detached HEAD 再读取短 commit），diff 模式才扫描工作区和暂存区。Git 超时显示 `Git unavailable` 并输出明确 stderr；其它 IO/数据错误继续失败，不能把失败解释成非仓库。

费用账本仍在锁内重读、验证和原子提交；仅金额、日期或迁移发生变化时写文件，保留零值、官方下调修正和缺失金额语义。费用锁竞争失败不返回伪造金额。agy 的 duration/speed 仅在启用模块时生成状态机，使用 session_id（缺失时 conversation_id）的 SHA256 文件名；没有会话标识就显示未知，不共用 default 状态。读改写使用短文件锁，落盘采用原子替换，旧 turn_state.json 仅在身份匹配时读取，不改写旧文件。

Codex 保持常驻 Python 服务。Git 每个工作区独立记录成功或失败，某个目录失败不阻断其他目录；初次请求显示 `Git pending`，超过 6 秒未更新显示 `Git stale`，探测失败显示 `Git unavailable`。显示状态以主渲染读取时为准，不将旧分支冒充最新结果。

可选环境变量 `STATUSLINE_STUDIO_TRACE=1` 开启分阶段诊断，默认不写诊断文件。脚本目录中每种脚本最多 32 个 `.statusline-runtime-*.json` 槽位，仅记录阶段、时间与错误类型，不存 payload 或会话标识。PowerShell 诊断槽位竞争时将记录写入 stderr，不阻塞渲染；业务错误仍传播。`running` 记录表示未记录完成，可能是宿主终止，不能单凭它断言超时。Diagnostic 模式不写诊断记录。

### 自定义样式

`custom-styles.ts` 定义 `Draft.customStyles`：六字符边框、进度条参数和两组具名个人预设，沿用现有草稿持久化。旧草稿缺少此顶层字段时由 `defaultDraft` 补齐，原有内置样式输出不变；不增加 CLI 配置键或后端存储。边框与进度条样式选择器各新增 `custom`，`resolveBorder` / `resolveBar` 供预览和脚本生成共用。

边框和填充须为单个可见单列 Unicode 标量；空白格可为空格。拒绝宽字符、emoji presentation、组合标记、控制符、方向格式符和孤立代理项。进度条长 1–64，装饰各不超过 8 个标量；每类预设最多 32 个，名称 1–40 字符且唯一。UI 点击应用后校验，错误不写入 Draft；`readDraft` / `generateOutput` 在导入及导出边界再次验证。字符按现有 `psSafeLiteral` / JSON 字符串转义嵌入脚本，不能拼接进可执行表达式。

`showPercentage` 仅影响选择自定义进度条后的上下文和配额模块，不影响其它独立百分比字段及 Codex 原生字段。填充格数用 `floor(clamp(value, 0, 100) * length / 100 + 0.5)`，显示百分比沿用各 CLI 的数值格式。边框继续使用原有终端宽高预算。个人预设不进入生成脚本。

`official-fields.ts` 定义三端官方叶子字段目录（agy 46、Claude 71、Codex MCP 41 项），生成模块、agy/Claude 标题和 schema；完整映射见[官方能力覆盖](./statusline-official-coverage.md)。`payload.ts` 在输入边界校验，`capture-script.ts` 从同一 schema 生成 PowerShell/Python 脱敏器。动态字典保留键身份但限定条数、键长度和叶子类型，数组保留顺序；不保留未知对象成员。`delta` 接受负数，超过 100 的消费/配额用量采用非负 number。真实预览调用生成脚本的 Diagnostic 模式，避免再复制一套字段转换。

`statusline_diagnostics.rs` 只运行前端当前生成的脚本及固定版本查询，不读取并执行配置中的第三方命令。命令使用隐藏窗口、临时目录、文件管道，限时及限输出。Diagnostic 模式不更新账本、计时、标题、捕获或 Git 缓存。导入 payload 不可影响脚本路径、可执行文件或命令参数。

## 一次捕获

每次请求使用独立随机目录 `request-<id>/`，Rust 写入完整 `pending/request.json` 后原子更新 `current.json` 指针。生成脚本读取一次指针，将该请求的 `pending/` 原子 rename 为 `working/`。成功完成 sample 后 rename 为 `captured/`，超时为 `expired/`，失败为 `failed/`。取消通过 rename 为 `cancelled/` 撤销 pending/working；消费者只有仍拥有 working 时才能发布结果。请求目录从不复用，取消后仍在运行的旧进程无法误写新请求。新请求仅清理协议自己生成的文件；未知文件或链接导致失败。检查真实配置是否使用工作台 provider，旧脚本提示重新部署。

## 标题与恢复

agy 原生标题使用独立 PS1/CMD，TitleOnly 只修改 settings.title 与标题文件。Backup 的 `original_agy_title` / `managed_agy_title` 与 Claude 的 `original_title` 分离，使用 serde default 读取旧备份。切换 OSC 禁用原生 title；切到 unmanaged 仅在值仍为本应用管理值时恢复。新增标题文件进入恢复、冲突快照和导出白名单保护。

生成的 agy 状态栏使用 `# Statusline Studio OSC title: on/off` 标记。TitleOnly 拒绝显式 on 或非注释行中的 `CONOUT$` / `[Console]::Title` 写入；旧版原生脚本的说明注释不构成冲突。此检查针对工作台生成脚本，不作为任意 PowerShell 的静态分析器。标题先移除 C0/C1 控制字符，再用 Windows `[Console]::Title` 写控制台标题；ConPTY 将其传给终端，不污染重定向的状态栏 stdout。不能使用 File.WriteAllText 打开 CONOUT$，该方式在 .NET Framework 下不支持设备句柄。

agy paused 仅写 title.enabled=false，保留 command；native / paused / unmanaged 可独立预检标题，从活动 OSC 切换时必须完整应用以更新状态栏脚本。Claude 使用 native / osc / disabled / unmanaged 四种模式；native 写禁用变量 "0"，osc / disabled 写 "1"，unmanaged 按所有权比较恢复。Backup 新增 managed_claude_title，serde default 读取旧备份；旧备份仅有 original_title 时视为拥有 "1"。外部修改不会被 unmanaged 恢复覆盖。该变量也控制自动命名和终端会话状态报告。

Claude 的 terminalTitleFromRename / terminalProgressBarEnabled 以 null 保留、bool 显式覆盖；rename 只在 native 模式下写入，其他模式保留草稿值。hideVimModeIndicator 显式写 false/true，避免继承层导致关闭失效。Codex 原生模式显式写 status_line_provider="default"；标题补齐到 25 项，旧 spinner/project/thread 别名在加载边界归一化。readDraft 补入未出现的模块和标题时全部关闭，保留空选择、原有顺序、自定义样式与个人预设；generateOutput 使用归一化后的草稿。

PowerShell 7.5+ 解析 payload 时使用 DateKind=String，避免 ISO 时间被自动变成 DateTime。PowerShell 5.1 使用原解析参数。元数据字段只在启用时读取，不访问网络、转录文件或 Git。真实渲染和捕获测试覆盖两个 PowerShell 运行时与 Python；模拟预览中原始 JSON 值为示例，不表示真实账户状态。

## 费用账本

`daily-cost.ts` 共享 agy/Claude 的 PowerShell 代码，并提供等价 Python 实现。继续使用 `daily_cost.json` / `daily_cost_cache.json`，分别保存 `sessions` / `threads` 最新累计值，新增 `baseline`。按本地日期汇总 `max(0, cumulative - baseline)`；换日将此前完整累计映射复制为基线，保留未再次打开的会话。明确的零值和下调采用最新官方值；缺失或 null 不写当前会话记录。

旧账本先保留一次逐字节 `.before-baseline.bak`：同日升级用空基线保留旧金额，跨日升级用旧累计映射作为基线。每次读改写都持有旁路 `.lock` 文件锁。PowerShell 使用 Stopwatch 单调计时，遇 Windows 锁冲突（错误码 33）每 10ms 重试，最多等待 2 秒；其他 I/O 错误直接报错。仅成功取得锁后才在 finally 中显式 Unlock，并保证关闭句柄。Python 继续使用 500ms 单调计时等待。持锁期间写同目录临时文件，再原子替换目标；临时文件在失败时清理，损坏数据及锁/写入失败直接报错。锁文件保留供下次使用，不按文件是否存在判断锁状态。

Diagnostic / Codex `--test` 不读写费用账本或其锁与备份。首次观察且无基线的会话从零开始计算，因此仅是本地增量估算；不保证精确午夜切分，不扫描历史。回退须先停 CLI、保留当前账本，再恢复升级备份及旧脚本。

## 验证

在项目根目录执行：

```powershell
npm.cmd run rust:bindings
npm.cmd run test:run -- src/lib/statusline/contracts.test.ts src/lib/statusline/daily-cost.test.ts src/lib/statusline/extensions.test.ts src/components/statusline/Extensions.test.tsx
npm.cmd run test:run -- src/lib/statusline/capabilities.test.ts src/components/statusline/Capabilities.test.tsx
cargo test --manifest-path src-tauri/Cargo.toml --locked commands::statusline
npm.cmd run check:all
npm.cmd run build
```

脚本测试执行 PowerShell 5.1、7 和 Python；子进程设置 `windowsHide: true`，与实际诊断启动方式一致，也避免 PowerShell 启动时进入任务栏 JumpList 的 COM 路径。Git 测试构建临时仓库，部署测试使用临时配置目录。`contracts.test.ts` 将真实生成的 agy 请求交给 Rust 的 `generated_agy_title_only_contract`，验证原生完整部署后的标题独立更新、快照冲突及真实 OSC 拒绝。不启动开发服务器，也不修改真实 CLI 配置。历史扫描和实时监控仍不在范围内。
