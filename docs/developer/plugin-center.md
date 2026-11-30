# 原生插件维护中心

入口为「Agent 控制中心 → 插件」，当前支持 Windows。插件属于各 CLI 的原生生命周期，独立于 MCP / Skills 中央资源库和同步恢复；应用不解析或重建插件缓存，不创建插件执行环境，也不迁移原生插件数据。

## 模块与状态

- `src-tauri/src/plugin_center/mod.rs`：插件模型、固定命令映射、单次预览计划、原生操作互斥、取消与 Claude 命令审核。
- `src-tauri/src/plugin_center/inventory.rs`：agy 数组、Claude/Codex `installed` / `available` 清单与市场 JSON 解析。Claude Git/URL 市场读取 `url`，directory/file 市场读取 `path`；Codex 优先显示 `marketplaceSource.source`，未报告来源时保留 `root`。插件身份保留市场和原生 scope；未知元数据以原文保留。格式或 enabled 类型错误报错，不解释为无插件。
- `src-tauri/src/plugin_center/runner.rs`：解析 `.exe`；只有 npm Codex 安装没有 `.exe` 时，定位对应 `codex.js` 并直接通过 `node.exe` 启动。固定 PowerShell 只负责寻找程序，插件参数不进入 shell 字符串。所有原生命令使用 `Command::args`。
- `src-tauri/src/commands/plugin_center.rs`：typed commands，阻塞 IO 通过 `spawn_blocking` 执行，插件进程不持有配置部署的 `CONFIG_LOCK`。
- `src/components/control-center/plugins/`：已安装、可用插件、市场来源，原生元数据，操作确认及命令审核。
- `src/services/plugins.ts` / `src/lib/commands/plugin-commands.ts`：按客户端区分 TanStack Query key，typed action 入口。仅读取当前所选端，手动刷新，不在窗口重新聚焦时自动调用 CLI。

原生操作使用临时工作目录和继承的用户级环境；不传现有项目选择器的 scope。Claude 安装、启停、更新、卸载显式传 `--scope user`；项目和受管安装在 UI 中只读。尊重 `CODEX_HOME` / `CLAUDE_CONFIG_DIR`，覆盖路径需为绝对路径。Codex 没有 scope 参数，结果标为原生 CLI 上下文，不伪造原生 scope。

## 已实现的管理矩阵

| 操作          | agy                     | Claude                                              | Codex                                  |
| ------------- | ----------------------- | --------------------------------------------------- | -------------------------------------- |
| 读取清单      | `plugin list --json`    | `plugin list --available --json`                    | `plugin list --available --json`       |
| 安装          | `plugin install`        | `plugin install --scope user --json`                | `plugin add --json`                    |
| 启停          | `plugin enable/disable` | `plugin enable/disable --scope user --json`         | 引导 `/plugins`                        |
| 卸载          | `plugin uninstall`      | `plugin uninstall --scope user --json`              | `plugin remove --json`                 |
| 更新插件      | 引导原生管理器          | `plugin update --scope user --json`                 | 引导 `/plugins`                        |
| 市场清单      | 原生管理器              | `plugin marketplace list --json`                    | `plugin marketplace list --json`       |
| 添加/移除市场 | 原生管理器              | `plugin marketplace add/remove --scope user --json` | `plugin marketplace add/remove --json` |
| 刷新来源      | 原生管理器              | `plugin marketplace update --json`                  | `plugin marketplace upgrade --json`    |

市场刷新只更新目录来源，不代表更新已安装插件。Codex hook 信任继续由 `/hooks` 处理。agy 部分子命令不支持 `--help`，不能用 `install --help` 探测能力。

## 预览、执行及失败

UI 请求预览后，Rust 校验目标和操作映射，解析实际可执行程序，将原生 argv 和计划保存在内存。执行只接受计划 ID；执行前消费一次，成功、失败和取消后均不能重放。新的预览替换旧计划；应用重启清空计划。输入不能插入选项或 shell 命令，来源 URL 不接受明文认证、密码或 token query。

Claude 安装/更新返回 `shownCommand` 时，后端验证 `sha256` 并生成新计划。界面显示命令，用户再次确认后才传 `--accept-command`，不使用 blanket `-y`。如果 CLI 再次要求审核，继续展示新计划；本应用不自行执行这条命令。安装依赖、hooks、MCP、信任和认证仍由原生 CLI 管理。

同一时间仅允许一个插件操作，前端在预览/运行/读取时锁定会引起卸载面板的导航。标准输入关闭；Git 禁止交互提示。程序解析 5 秒、清单命令每次 30 秒、修改命令 120 秒，stdout + stderr 上限 4 MiB。取消或超时使用 Windows `taskkill /T /F` 结束本次启动的进程树。输出读取也有上限，非零退出和无效 JSON 明确报错。

原生 CLI 操作不是可回滚的跨客户端事务。取消、超时或失败前可能已写入部分状态；界面重新读取清单，提示在原生客户端核实。不会对插件缓存做整目录备份或恢复。移除市场可能连带卸载插件和删除保存数据，确认框对此单独提示。未知组件明确标为未报告，不能据清单缺少 hooks 字段断言插件不含可执行代码。

Claude 单插件卸载确认还会提示：最后一个安装作用域被卸载时，原生 CLI 会删除保存的选项、密钥和持久数据目录。应用不改变原生卸载参数；需要保留 data 目录时，用户应取消并在终端使用 `--keep-data`。该参数不保留选项和密钥。启停及其他客户端不会显示这条 Claude 专属提示。

## 官方文档复核（2026-11-30）

本次重新读取了 Codex [插件指南](https://developers.openai.com/codex/plugins)、[CLI reference](https://learn.chatgpt.com/docs/cli/reference) 和[交互命令](https://developers.openai.com/codex/cli/slash-commands)。旧的 OpenAI 文档入口会跳转到 ChatGPT Learn；本次文档已成功获取，不再仅依赖源码替代。文档仍列出 `plugin add/list/remove`、`marketplace add/list/remove/upgrade` 与 JSON 输出；市场 `upgrade` 刷新来源，插件启停/更新交由 `/plugins`，hook 信任交由 `/hooks`。现有命令映射保持不变。

## 验证

在仓库根目录 PowerShell 执行：

```powershell
npm.cmd run rust:bindings
cargo test --manifest-path src-tauri/Cargo.toml --locked plugin_center
npm.cmd run test:run -- src/components/control-center/plugins src/components/control-center/ControlCenter.test.tsx
npm.cmd run check:all
npm.cmd run build
git diff --check
```

Rust 测试使用原生格式 fixtures、临时目录及假 Node/PowerShell 进程，覆盖身份/scope、参数、非零退出、输出限制、超时、运行中取消、哈希审核和计划重放；不安装真实插件。前端 mocks 验证筛选、客户端隔离、取消焦点、确认执行、二次命令审核、失败状态、只读 scope、市场级联提示和控制中心独立入口。

本轮只读核对了本机 agy 1.5.20、Claude Code 2.1.317、Codex app-bundled CLI 0.171.0-alpha.13.2 的帮助和 JSON 清单。界面显示实际选中的 CLI 版本；旧版缺命令/JSON 格式变化会报错，不通过模糊解析伪造安装状态。真实安装/更新/卸载与认证需用 disposable profile 手动验收。
