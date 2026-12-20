# WatchCat（DSH 插件）

在 DeepSeek Harness 里像查看 DSH 自己的会话一样，只读查看本机及远程 SSH 主机上其它 Agent Harness 的会话日志。

- 侧边栏出现「WatchCat」图标，点开后是 DSH 原生面板。
- 会话**按工作区（cwd）分组**，同一个工作区里混排 Claude Code、Codex、Kimi Code、Cetus、OpenClaw、Hermes 的会话。
- 右侧以 DSH 会话的呈现方式显示日志：用户消息为右对齐气泡，助手输出按 DSH 风格渲染 Markdown；思考与工具调用折叠成 DSH 的「工作步骤」行，展开后按原生工具格式显示（Bash 终端、读取文件、编辑 diff、搜索/网页结果、任务清单、提问等）；打开时先显示最新一页，向上可加载更早的消息。
- 会话头部显示估算费用（USD，按公开单价计算）；未知模型显示「费用未知」，估算不含子代理会话。
- 会话列表左上角的「统计看板」图标打开用量看板：可切换费用 / Token 口径和最近 7 / 30 / 90 天 / 全部范围，展示每日按模型堆叠的图表、模型占比、活跃度热力图和工作区 Top 10。看板与列表使用同一批只读会话摘要，覆盖本机与已配置的远程主机。
- Codex 的 review 注释提交（`<response-annotations>`）按 Codex 的样式显示：编号、所选文本、用户评论、注释数胶囊；请求文本（如 `commit`）按普通用户消息显示。
- 助手回复里的 `:codex-annotation{index="N" id="…"}` 标记会替换为蓝色「注释 N」链接；悬停或聚焦时浮层显示对应的所选文本与用户评论。
- Markdown 图片会内联显示并可点击放大；图片语法指向 `.mp4`/`.webm` 等视频时会渲染为原生视频播放器，支持 Range 流式读取。
- 只读：不写入任何日志，不追加 DSH 会话事件，不发起模型请求；没有 composer，也不能继续、fork、归档或删除会话。

插件默认完全本地读取会话日志。配置远程 SSH 主机后，Host 半会调用本机 `ssh`，只读远端的 Claude Code / Codex / DSH 日志，并把会话增量缓存到本地 `~/.dsh/cache/watchcat/remote`；远端不会被写入。

## 数据来源

| Harness | 本机日志位置 |
| --- | --- |
| Claude Code | `~/.claude/projects/<project>/<session>.jsonl` |
| Codex | `~/.codex/sessions/**/rollout-*.jsonl` 或 `.jsonl.zst`（`CODEX_HOME` 可覆盖） |
| Kimi Code | `~/.kimi-code/sessions`（`KIMI_CODE_HOME`）与旧版 `~/.kimi/sessions`（`KIMI_SHARE_DIR`） |
| Cetus | `~/Library/Application Support/dev.cetus.app/sessions/*.jsonl` |
| OpenClaw | `~/.openclaw/agents/<agent>/sessions/*.jsonl`（`OPENCLAW_STATE_DIR`） |
| Hermes | `~/.hermes/state.db`（Node 内置 `node:sqlite` 只读打开） |

Host 半边提供只读接口，供 Client 半边读取：

| 面板请求 | 内容 |
| --- | --- |
| `GET /watchcat/sessions` | 按工作区分组的会话摘要（标题、来源、模型、轮次、时间、Token、状态），以及看板用的每日/模型/工作区聚合序列 |
| `GET /watchcat/session?file=…` | 一个会话的规范化消息（对话、思考、工具调用与结果、压缩、子代理事件） |
| `GET /watchcat/file?path=…` | 侧边预览用的文本文件 |
| `GET /watchcat/raw?path=…` | 图片/视频等原始字节，支持 Range |

## 统计看板

打开面板后点击左上角的柱状图图标即可进入看板，再点一次回到之前的会话视图。看板只读同一批会话摘要：

- 费用口径使用与单个会话相同的公开单价估算，未知模型不计入费用，Token 口径只统计未缓存输入 + 输出；
- 子代理日志的用量计入看板，但不在会话列表中单独列出；
- 顶部显示估算总费用（或 Token）、日均值、活跃天数与请求数；
- 下方依次是每日按模型堆叠图、模型占比环图、按请求数的活跃热力图，以及按工作区累计的 Top 10；
- 时间范围与费用 / Token 切换只影响看板展示，不改变日志读取。

看板数据在每次 `/watchcat/sessions` 刷新时重新聚合，与列表共用 5 秒缓存和 60 秒自动刷新。

## 安装

在 DSH 的 **插件**（Plugins）页面选择 **添加插件** → 本地目录，指向本目录。安装后新开或刷新会话，侧边栏即出现入口。

插件包名 `@local/watchcat`，作为一个 bundle 安装；Host 半边注册只读 HTTP 路由，Client 半边注册 `sidebar.panellist` 与 `main` 两个 slot。

## 只读与安全

- 路由使用 `auth: 'required'`，只接受 owner 身份；非 GET 请求返回 405。
- 会话读取只允许上述已知目录下的 `.jsonl`、`hermes:` 会话 id，以及显式配置的 SSH 主机缓存下来的远端 `.jsonl`；DSH 自己的会话不会被读取。侧边文件/媒体预览只允许用户主目录、`/tmp` 和系统临时目录。
- 日志中的图片会内联显示，视频使用原生播放器；单条工具输出最多保留 8000 字符，单条正文最多保留 20000 字符，超出的部分会被截断。
- 子代理自己的 transcript 不单独列出；父会话中相关的调用与事件仍会显示。

## 限制

- 各 Harness 的日志格式会随版本变化；插件尽量只做兼容读取，不猜测语义。
- 没有任何 harness 进程或日志时，面板显示为空或读取失败，而不是回退到其它数据源。
- 只读面板不能与外部会话交互。
- Hermes 依赖运行环境提供 `node:sqlite`；不可用时 Hermes 会话静默跳过。

## 文件

- `index.js` — Host 半边：只读 HTTP 路由。
- `reader/` — 各 Harness 的发现、摘要与详情解析（独立实现），以及看板聚合（`reader/stats.js`）。
- `client.js` — Client 半边：侧边栏入口、按工作区分组的列表、DSH 风格的日志视图、统计看板与本地化。
- `cordis.patch.yml`、`locale/`、`docs/`、`icon.svg` — bundle 行、插件管理页元数据、详情图与图标。

## 远程 SSH

点击会话列表左上角的「远程 SSH」图标，按行填写主机（如 `user@host`），保存后会立即刷新。也可以设置环境变量 `WATCHCAT_SSH_HOSTS`（逗号分隔）作为默认主机。

- 支持远端 Claude Code（`~/.claude/projects`）、Codex（`~/.codex/sessions`，含 `.jsonl.zst`）和 DSH（`~/.dsh/sessions`）；
- 首次同步（该主机尚无时间戳）会同步远端全部 Claude Code / Codex / DSH 会话；之后按每个主机单独记录的时间戳做增量同步，只拉取自上次同步以来新增或变更的会话；
- 每次同步成功后把该主机的同步时间戳写入 `~/.dsh/cache/watchcat/remote/.sync-state.json`；刷新失败时不推进时间戳，下次会重试，已缓存且未变化的会话不会重复下载；
- 首次打开和自动刷新只读取本地缓存；只有点击列表或看板的刷新按钮才会 SSH 扫描并做增量同步；
- 本地已有的远程缓存全部显示；需要限制时可用 `WATCHCAT_REMOTE_HISTORY_SESSIONS`（默认不限制，0 关闭缓存历史）；主机离线时缓存会话仍会列出；
- 单个文件默认上限 64 MB，可通过 `WATCHCAT_REMOTE_MAX_BYTES` 调整；
- 使用本机 `~/.ssh/config` 与密钥认证，非交互执行；
- 不内置任何主机名或路径别名；可用 `WATCHCAT_REMOTE_PROJECT_ALIASES` 提供 JSON 别名映射（`{"主机": {"原路径前缀": "规范路径"}}`），仅用于远程会话的工作区分组；
- 读取结果缓存到本地，远端只执行只读的 `stat` / `find` / `cat` / `gzip`；普通 JSONL 在远端先 gzip 再传输，DSH 的 `session.v4.jsonl.zstd` 已压缩，直接传输不再二次压缩；
- 缓存文件为 `<sha256>.jsonl` 或 `<sha256>.jsonl.gz`，元数据为同名 `.json`（`version: 2`、`kind`、`host`、`path`、`mtimeMs`、`size`）；更新时优先写未压缩的 `.jsonl`，旧缓存可直接是 `.gz`；DSH 缓存额外带 `remoteSize`，内容是解压后的 JSONL。
