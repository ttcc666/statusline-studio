# Agent 控制中心实施记录

用户在阅读调研方案后要求「新开分支，帮我实现功能」，按已提交方案实施第一阶段。分支：`feat/agent-control-center`。不使用子 agent，不增加生产依赖，不修改真实 CLI 配置，不提交。

## 范围和不变量

- Windows 用户级 MCP / Skills 中央资源库；MCP 新增、编辑、存量导入，Skills 完整本地目录导入和更新。
- 每项资源可选择 agy/Claude/Codex，统一预检、同步、撤销部署和恢复上次操作。
- 原生配置按受管条目合并；同名非受管条目只允许内容相同的显式接管，不覆盖其他设置。
- 中央资源和备份 DPAPI 加密，预检只返回路径、动作和数量；原生 MCP env/headers 可能明文保存，在界面说明。
- Skills 采用完整目录快照及暂存目录切换，拒绝链接/重解析点与越界路径；所有更新检查外部变更。
- 保存资源不部署；部署结果只表示文件状态，不假装已连接或已 OAuth 授权。
- 保留现有 provider/statusline。Codex `statusline_studio` 为保留名称。

## 实施清单

- [x] 新建分支，复核仓库规则和已有状态。
- [x] 后端资源模型、路径解析、加密目录、MCP 映射与存量发现。
- [x] Skills 导入、三端批量预检/提交/回滚与受管归属。
- [x] typed Tauri commands、控制中心 UI、中英文文案。
- [x] 后端临时目录测试、前端交互测试和代码审查。
- [x] `npm.cmd run check:all`、`npm.cmd run build`、`git diff --check`。
- [x] 更新用户/开发文档并交付。

## 验证与恢复

工作目录为 `C:\Users\KGMCW\Desktop\agy配置\statusline-studio`。测试使用临时目录、假凭据和完整目录样本，覆盖三端映射、加密、外部变更、同名冲突、幂等同步、更新/卸载/恢复与前端确认流程。

先运行 `cargo test --manifest-path src-tauri/Cargo.toml --locked control_center` 和 `npm.cmd run test:run -- src/components/control-center`，再执行完整检查。

应用保存每次部署的加密备份和受管状态；恢复前检查当前文件仍匹配，遇外部变更拒绝覆盖。技能文件夹切换不是跨目录原子事务，失败按逆序恢复并报告恢复失败。代码回退只涉及本次变更。

## 验证结果

- 控制中心 targeted tests：Rust 16 / Vitest 8，全部通过。
- `npm.cmd run check:all` 退出 0：前端 22 文件、222 tests；Rust 69 passed / 2 ignored，2 doctests ignored。生成 bindings 的 ignored test 已单独通过；另一项由 TS contracts 集成套件调用。
- `npm.cmd run rust:bindings`、`npm.cmd run build`、`cargo build --manifest-path src-tauri/Cargo.toml --locked --features tauri/custom-protocol`、`git diff --check` 通过。
- 碰撞判断做一次反转 mutation：`mcp_collision_invalid_config_and_reserved_statusline_fail_without_writes` 按预期失败；恢复后全量测试通过。
- 已运行打包前端的 debug 桌面程序（无 dev server），验证中文控制中心、三端路径、发现 64 项资源、MCP 表单打开/取消、预检 dialog 和 Esc 取消。未保存新资源或应用到真实三端配置。
- Vite 现有 configLoader 兼容提示与 chunk size 提示仍存在，不影响构建。

## 审查与范围

修复空目录遗漏、重复错误提示、未知原生 MCP 参数跨端丢失、禁用状态被清除、配置损坏使整个资源页失效，以及配置根重叠。采用保守的跨端参数检查；Skills 只做 frontmatter 基础校验，进程强制退出在目录切换中间的恢复边界已写入文档。未实现项目级、组合包、Git 更新或云端分发。未使用子 agent，未新增依赖，未提交；保留既有暂存 plans。
