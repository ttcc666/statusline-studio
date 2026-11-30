# Skill 上游更新

状态：用户在确认「检查上游 → 预览新版 → 下载完整目录并更新中央库 → 现有流程同步」后要求“修复呗”，沿用该授权实施；现已完成并通过全量检查。不使用子 agent。

## 范围与约束

- 公共源 Skill 的更新入口查询原仓库默认分支 HEAD；旧来源仅保存固定 commit，不能还原最初选择的分支。界面明确说明更新跟随默认分支。
- 本地 Skill 仍从文件夹更新。MCP 更新不在本次范围。
- 复用现有 GitHub 详情、固定 commit 下载、校验、取消与原子入库机制，不新增生产依赖、不改 catalog schema。
- 下载前后检查资源 revision/来源；失败、取消、并发修改不能覆盖旧快照。网络 IO 不持有 CONFIG_LOCK；三端写入仍由预检同步完成。

## 方案

采用两阶段 typed command：检查返回固定 commit 详情及旧 SKILL.md/文件列表，确认后按该 commit 下载并替换。相比缓存完整待更新快照的方案，复用当前市场生命周期，无新增全局暂存状态；预览不声称已下载所有文件或检查所有文件的逐字差异。

## 实施与验收

- [x] 后端检查与更新命令、默认分支新鲜查询、revision/身份保护、复用下载缓存发布。
- [x] 使用现有 shadcn Dialog/Button/Tabs，区分上游检查与文件夹更新，展示版本及 SKILL.md 前后内容、文件增删，提供取消和同步入口。
- [x] 临时目录与本地 HTTP fixture 验证更新、无新版、失败/取消/并发保护；界面验证分流和确认后固定版本下载。
- [x] 更新中英文与文档，生成 bindings，执行 cargo test --manifest-path src-tauri/Cargo.toml --locked control_center（45 passed）、npm.cmd run test:run -- src/components/control-center（36 passed）、npm.cmd run check:all（前端 250 passed，Rust 98 passed / 2 ignored，doctest 2 ignored）、npm.cmd run build（成功）。

## 回退

旧 catalog 仍可读；更新发布前保留旧缓存，catalog 使用 atomic_write。部署回退继续使用已有同步恢复机制。仅回退本次代码，不清理既有工作区改动或真实客户端配置。
