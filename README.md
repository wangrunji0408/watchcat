# WatchCat（DSH 插件）

在 DeepSeek Harness 里只读查看本机及远程 SSH 主机上其他 Agent Harness 的会话日志。

![WatchCat 面板](docs/preview.svg)

## 功能

- 按工作区整理 Claude Code、Codex、Kimi Code、Cetus、OpenClaw、Hermes 会话。
- 以 DSH 风格显示对话、思考、工具调用、图片/视频和子代理事件。
- 按公开单价估算费用；统计看板支持费用 / Token、时间范围、按模型堆叠、热力图和工作区 Top 10。
- 只读：不写日志、不发起模型请求，不能继续、fork、归档或删除会话。

## 安装

DSH → **插件** → **添加插件** → **本地目录**，选择本目录。插件包名为 `@local/watchcat`。

## 数据来源

| Harness | 本机日志位置 |
| --- | --- |
| Claude Code | `~/.claude/projects/<project>/<session>.jsonl` |
| Codex | `~/.codex/sessions/**/rollout-*.jsonl` 或 `.jsonl.zst`（`CODEX_HOME` 可覆盖） |
| Kimi Code | `~/.kimi-code/sessions`（`KIMI_CODE_HOME`）与旧版 `~/.kimi/sessions`（`KIMI_SHARE_DIR`） |
| Cetus | `~/Library/Application Support/dev.cetus.app/sessions/*.jsonl` |
| OpenClaw | `~/.openclaw/agents/<agent>/sessions/*.jsonl`（`OPENCLAW_STATE_DIR`） |
| Hermes | `~/.hermes/state.db`（Node 内置 `node:sqlite` 只读打开） |

DSH 自己的会话不会被读取。

## 远程 SSH

点击会话列表左上角的远程 SSH 图标，添加 `user@host`，或设置 `WATCHCAT_SSH_HOSTS`（逗号分隔）。支持远端 Claude Code、Codex 和 DSH；远端只执行只读命令，日志缓存在本地。

- `WATCHCAT_REMOTE_HISTORY_SESSIONS`：缓存历史条数，默认不限；`0` 关闭。
- `WATCHCAT_REMOTE_MAX_BYTES`：单文件上限，默认 64 MB。
- `WATCHCAT_REMOTE_PROJECT_ALIASES`：可选 JSON 工作区别名映射；不内置任何主机名或路径。
- 缓存目录：`~/.dsh/cache/watchcat/remote`。
- 使用本机 `~/.ssh/config` 与密钥认证，非交互执行。

## 只读与限制

- 路由仅接受 owner 的 GET 请求；文件预览仅限用户主目录和临时目录。
- 各 Harness 日志格式可能随版本变化；Hermes 需要运行环境支持 `node:sqlite`。
- 费用按公开价目估算，未知模型显示「费用未知」；子代理日志计入看板，但不单独列出。

## 开发

```sh
npm test
```

CI 在 `.github/workflows/ci.yml` 中运行 Node 22 / 24 的语法检查和测试。
