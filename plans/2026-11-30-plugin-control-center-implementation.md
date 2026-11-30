# 插件维护中心实施记录

日期：2026-11-30。用户已确认按 `2026-11-30-plugin-control-center-research.md` 实施。保留既有 staged 内容，不提交、不修改用户真实插件或配置；本记录保持未暂存。

## 不变量

- Plugin Center 独立于 MCP/Skills 目录与部署恢复，三端状态来自原生 CLI。
- 只提供本机 Windows 用户级动作；Claude 项目/managed 安装只读，Codex 启停/更新引导原生管理器。
- 固定程序与 argv；临时工作目录、关闭 stdin、限时限输出、进程树取消。
- 操作先预览、单次消费计划；Claude 命令审核用 CLI 原生哈希，绝不 blanket 自动接受。
- 准确报告失败/取消与已完成部分的边界，不承诺 native CLI 事务回滚。

## 实施清单

- [x] 复核工作区、本机 CLI 帮助与 JSON 格式。
- [x] Rust 模型、原生命令映射、进程 runner、计划和取消。
- [x] typed commands、注册和 bindings 生成。
- [x] 插件面板、来源维护、确认/二次审核、中英文本。
- [x] Rust 临时进程测试、前端 mocks 测试及文档。
- [x] 完成全部质量门禁分项、构建与最终 diff 审查。
- [x] 核对运行中的桌面实例并记录新构建界面未手动验收的限制。

## 验证进度

已执行并通过：

- `npm.cmd run rust:bindings`：导出测试通过，生成四个 typed commands 与相关类型。
- `cargo test --manifest-path src-tauri/Cargo.toml --locked plugin_center`：11 项通过。
- `npm.cmd run test:run -- src/components/control-center/plugins src/components/control-center/ControlCenter.test.tsx`：35 项通过，含新增分页回归测试。
- `npm.cmd run test:run`：25 个文件、275 项通过、2 项跳过。
- `npm.cmd run rust:test`：132 项通过、2 项忽略；2 项 doctest 忽略。bindings 的忽略导出用例已按上条单独执行。
- `typecheck`、`lint`、`ast:lint`、`format:check`、`rust:fmt:check`、`rust:clippy` 分项均通过。`check:all` 初次在测试 mock 的 lint、原调研计划格式以及 Rust `collapsible_if` 处先后停止；修复后继续验证失败项与其余阶段，没有将中断的单次链写成退出 0。
- `npm.cmd run build` 及 `cargo build --manifest-path src-tauri/Cargo.toml --locked --features tauri/custom-protocol` 通过；Vite 既有 configLoader 与大 chunk 提示保留。
- `git diff --check` 通过。本轮未暂存、未提交，原有 staged 改动保留。

审查按正确性、架构、错误处理、权限及性能逐项检查。对 Claude 用户级只读判断做过一次反转 mutation，`keeps_non_user_claude_installations_read_only` 按预期失败；已立即恢复，随后完整前端套件通过。新增测试不存在只验证 presence 的空断言或无断言用例，命令、返回状态、禁止的副作用、取消焦点与错误分支均有具体断言。内部研究和审查记录位于 `.git/testagent/plugins/`，不进入版本控制。

未执行：新构建的桌面手动布局/键盘验收，以及真实插件安装、更新、卸载、启停和认证。本机已运行 `D:/Program/Statusline Studio/statusline-studio.exe`，单实例机制会将新启动请求转给现有安装版；本轮未关闭或替换该实例。用户关闭旧版后可从 `src-tauri` 工作目录启动本轮 custom-protocol debug 构建，或重新构建安装包。UI 行为通过 mocks 验证，真实 CLI 生命周期只用临时假进程测试，不代表真实插件或 OAuth 已验证。

回滚只涉及新增插件模块、入口和文档；不调用原生卸载或删除插件缓存，不还原用户已有 staged 改动。
