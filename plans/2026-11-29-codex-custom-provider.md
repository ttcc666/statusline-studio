# Codex 固定供应商 ID

用户已确认供应商 ID 使用 `custom`，切换后提示重启 Codex；按已确认方案实施。

## 范围与不变量

- 应用供应商库的多条记录、ID 和 Key 文件保持独立。
- Codex 自定义切换统一写 `model_provider = "custom"` 和 `model_providers.custom`。
- 在现有 custom 表中更新 name/base_url/wire_api/auth 及顶层 model，保留额外字段；移除直接冲突的 env_key/requires_openai_auth/experimental_bearer_token。
- 保留其他 provider、旧 studio_* 配置、会话历史和 auth.json。已存在但不是表的 custom/auth 拒绝写入。
- 沿用预检、快照备份、冲突检查和恢复；不操作真实 CLI 配置，不自动重启。
- 字段说明准确展示 custom 与每条记录自己的加密 Key 文件，成功提示重启对应 CLI。

## 步骤

- [x] 修改 Codex 配置合并。
- [x] 更新中英文说明与应用成功提示。
- [x] 更新回归测试和开发/用户文档。
- [x] 运行供应商专项测试和 check:all，检查 diff。静态检查通过；全量前端 213 通过、1 项既有账本锁超时，失败项的全部 5 个运行时用例单独复测通过；全量 Rust 51 通过。
- [x] 构建 Windows 安装包并核对复制件 SHA256。

## 验证与回退

验证 A→B→恢复仍为 custom，连接/Key 正确切换，已有额外配置和旧 ID 不变，保存不部署，非法 TOML 形状不写文件。UI 验证固定字段映射和重启提示。使用临时目录和假 Key。

运行 `npm.cmd run test:run -- src/components/providers`、`cargo test --manifest-path src-tauri/Cargo.toml --locked providers::deployment::tests`、`npm.cmd run check:all`、`npm.cmd run tauri -- build --bundles nsis --ci`。

部署回退使用已有「恢复上次切换」还原配置与活动记录的完整快照。代码仅撤回本轮差异；保留原有未提交修改。不暂存本计划。
