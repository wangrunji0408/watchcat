window.__ModuleLoader__.load({
  id: '@local/watchcat',
  factory(require) {
    const React = require('react')
    const { createPortal } = require('react-dom')
    const h = React.createElement
    const PreviewContext = React.createContext(null)
    /** The live Client context, used to reach DSH's native right Sidebar lazily. */
    let clientContext = null

    /** Bilingual copy owned by this plugin; the slot layer re-reads it per locale. */
    const NS = 'watchcat'

    const zh = {
      panel: 'WatchCat',
      title: 'WatchCat',
      subtitle: '本机其它 Agent 的会话，按工作区整理',
      untitled: '未命名会话',
      'search.placeholder': '搜索会话或工作区',
      'search.aria': '搜索会话',
      'search.clear': '清除搜索',
      refresh: '刷新',
      'list.summary': '{count} 个会话 · {projects} 个工作区',
      'list.more': '显示更多（剩余 {count}）',
      'list.empty': '没有找到会话',
      'list.emptyHint': '没有发现本机其它 Harness 的会话日志。',
      'list.noMatch': '没有匹配的会话',
      'list.clear': '清除搜索',
      'state.loading': '正在读取本机会话…',
      'state.error': '无法读取本机会话',
      'state.retry': '重试',
      'workspace.aria': '{name}，{count} 个会话',
      'detail.empty': '选择一个会话',
      'detail.emptyHint': '日志只读显示，不会写入、修改或继续任何会话。',
      'detail.loading': '正在读取日志…',
      'detail.error': '无法读取该会话的日志',
      'detail.refresh': '刷新日志',
      'detail.back': '返回列表',
      'detail.messages': '{count} 条消息',
      'detail.loadEarlier': '加载更早的消息（还有 {count} 条）',
      'detail.loadingEarlier': '正在读取更早的消息…',
      'detail.noMessages': '这条日志没有可显示的消息。',
      'divider.summary': '摘要',
      'unknownProject': '未知工作区',
      'stat.turns': '{n} 轮',
      'stat.tokens': '{n} tok',
      'stat.costUnknown': '费用未知',
      'stat.effort': '{effort}',
      'effort.minimal': '极低',
      'effort.low': '低',
      'effort.medium': '中',
      'effort.high': '高',
      'effort.xhigh': '极高',
      'effort.max': '最高',
      'effort.none': '无',
      'stat.costNote': '费用为按公开单价估算的值，不含子代理会话。',
      'annotation.selected': '所选文本:',
      'annotation.comment': '用户评论:',
      'annotation.countOne': '1 条注释',
      'annotation.countMany': '{count} 条注释',
      'annotation.link': '注释 {index}',
      'tool.bash': '运行命令',
      'tool.read': '读取',
      'tool.readImage': '读取图片',
      'tool.edit': '编辑',
      'tool.write': '写入',
      'tool.search': '搜索',
      'tool.glob': '查找文件',
      'tool.webSearch': '网页搜索',
      'tool.webFetch': '访问网页',
      'tool.todo': '更新任务清单',
      'tool.question': '提问',
      'tool.subagent': '子代理',
      'tool.code': '代码',
      'tool.generic': '工具调用',
      'tool.imageOmitted': '图片已省略',
      'tool.answer': '回答',
      'tool.todoProgress': '{done}/{total} 项',
      'tool.readFile': '已读取 {name}',
      'tool.searchIn': '已在 {name} 中搜索 “{query}”',
      'tool.searchQuery': '已搜索 “{query}”',
      'tool.imageView': '已查看 {name}',
      'tool.imageViewMany': '已查看 {count} 张图像',
      'tool.commandFailed': '命令执行失败',
      'role.thinking': '思考',
      'role.toolUse': '工具调用',
      'role.toolResult': '工具结果',
      'role.subagent': '子代理',
      'role.background': '后台任务',
      'role.compaction': '上下文已压缩',
      'role.system': '系统',
      'role.error': '错误',
      'role.unknown': '其它',
      'process.thinking': '已完成分析',
      'process.read': '已读取文件',
      'process.readImage': '已读取图片',
      'process.write': '写入了文件',
      'process.search': '已搜索代码',
      'process.edit': '编辑了文件',
      'process.commands': '运行了命令',
      'process.code': '运行了代码',
      'process.webSearch': '已搜索网页',
      'process.webFetch': '已访问网页',
      'process.subagents': '已协调子智能体',
      'process.plan': '更新了计划',
      'process.questions': '向用户提出了问题',
      'process.tools': '已调用工具',
      'process.images': '已查看 {count} 张图像',
      'process.joinTwo': '{first}{second}',
      'process.separator': '',
      'process.more': '{title}等',
      'process.sharedPrefix': '已',
      'process.count': '{count} 步',
      'markdown.copy': '复制',
      'markdown.copied': '已复制',
      'markdown.code': '代码',
      'markdown.image': '图片',
      'image.open': '查看大图',
      'image.close': '关闭图片预览',
      'remote.configure': '远程 SSH',
      'remote.title': '远程 SSH 主机',
      'remote.hint': '每行一个主机，例如 user@host。只读取该主机的 Claude Code / Codex / DSH 日志，远端不会被写入。',
      'remote.placeholder': 'user@host',
      'remote.save': '保存并刷新',
      'remote.cancel': '取消',
      'remote.error': '{host}: {message}',
      'preview.open': '在侧边栏打开',
      'preview.close': '关闭预览',
      'preview.external': '在新标签页打开',
      'preview.loading': '加载中…',
      'preview.error': '无法加载',
      'preview.binary': '此文件无法以文本预览',
      'preview.tooLarge': '文件过大，无法预览',
      'role.btwUser': '顺便问 · 用户',
      'role.btwAssistant': '顺便答 · 助手',
      'tool.input': 'IN',
      'tool.output': 'OUT',
      'tool.noResult': '没有记录结果',
      'event.started': '已创建',
      'event.completed': '已完成',
      'event.failed': '失败',
      'event.running': '运行中',
      'compaction.tokens': '{before} → {after} tok',
      'text.more': '显示全部（另有 {count} 字符）',
      'text.less': '收起',
      'relative.now': '刚刚',
      'relative.minutes': '{n} 分钟前',
      'relative.hours': '{n} 小时前',
      'relative.days': '{n} 天前',
      'status.running': '运行中',
      'status.idle': '空闲',
      'stats.open': '统计看板',
      'stats.title': '统计看板',
      'stats.subtitle': '本机与远程其它 Harness 会话的估算用量',
      'stats.back': '返回会话',
      'stats.last7': '最近 7 天',
      'stats.last30': '最近 30 天',
      'stats.last90': '最近 90 天',
      'stats.all': '全部',
      'stats.costMode': '费用',
      'stats.tokenMode': 'Token',
      'stats.totalCost': '估算总费用',
      'stats.tokenUsage': 'Token 用量',
      'stats.avgDailyCost': '日均费用（活跃日）',
      'stats.avgDailyTokens': '日均 Token（活跃日）',
      'stats.activeDays': '活跃天数',
      'stats.requests': '请求数',
      'stats.dailyCost': '每日费用',
      'stats.dailyTokens': '每日 Token 用量',
      'stats.dailyCostSub': '按模型堆叠的估算费用（USD）',
      'stats.dailyTokensSub': '仅统计输入 + 输出，不包含缓存',
      'stats.modelShare': '模型费用占比',
      'stats.modelTokenShare': '模型 Token 占比',
      'stats.modelShareSub': '所选时间范围内各模型累计估算费用',
      'stats.modelTokenShareSub': '所选时间范围内各模型累计输入 + 输出',
      'stats.activity': '活跃度',
      'stats.activitySub': '每日请求数；颜色越深越活跃',
      'stats.projectTop': '工作区费用 Top 10',
      'stats.projectTokenTop': '工作区 Token Top 10',
      'stats.projectTopSub': '按会话所属工作区累计估算费用',
      'stats.projectTokenTopSub': '按会话所属工作区累计输入 + 输出',
      'stats.other': '其他',
      'stats.unknownModel': '未知模型',
      'stats.requestsUnit': '请求',
      'stats.sessionsUnit': '会话',
      'stats.noCostData': '这段时间没有可估算的费用数据',
      'stats.noTokenData': '这段时间没有 Token 用量数据',
      'stats.unknownPrices': '未收录价格的模型：{names}',
      'stats.remainingProjects': '其余 {n} 个工作区 · {cost}',
      'stats.remainingProjectsTokens': '其余 {n} 个工作区 · {tokens}',
      'stats.note': '费用按公开单价估算，仅包含本插件读取到的其它 Harness 会话；子代理日志的用量计入统计，但不单独列出。',
      'stats.empty': '还没有可统计的用量数据。',
      'stats.loading': '正在统计用量…',
      'stats.error': '无法读取统计数据',
      'stats.total': '合计',
      'stats.monthLabel': '{m}月',
      'stats.mon': '周一',
      'stats.wed': '周三',
      'stats.fri': '周五',
      'stats.less': '少',
      'stats.more': '多',
    }

    const en = {
      panel: 'WatchCat',
      title: 'WatchCat',
      subtitle: 'Other agent sessions on this machine, grouped by workspace',
      untitled: 'Untitled session',
      'search.placeholder': 'Search sessions or workspaces',
      'search.aria': 'Search sessions',
      'search.clear': 'Clear search',
      refresh: 'Refresh',
      'list.summary': '{count} sessions · {projects} workspaces',
      'list.more': 'Show more ({count} left)',
      'list.empty': 'No sessions found',
      'list.emptyHint': 'No other-harness session logs were found on this machine.',
      'list.noMatch': 'No matching sessions',
      'list.clear': 'Clear search',
      'state.loading': 'Reading local sessions…',
      'state.error': 'Cannot read local sessions',
      'state.retry': 'Retry',
      'workspace.aria': '{name}, {count} sessions',
      'detail.empty': 'Select a session',
      'detail.emptyHint': 'Logs are shown read-only. Nothing is written, edited, or resumed.',
      'detail.loading': 'Reading the log…',
      'detail.error': 'Cannot read this session log',
      'detail.refresh': 'Refresh log',
      'detail.back': 'Back to list',
      'detail.messages': '{count} messages',
      'detail.loadEarlier': 'Load earlier messages ({count} left)',
      'detail.loadingEarlier': 'Loading earlier messages…',
      'detail.noMessages': 'This log has no displayable messages.',
      'divider.summary': 'Summary',
      'unknownProject': 'Unknown workspace',
      'stat.turns': '{n} turns',
      'stat.tokens': '{n} tok',
      'stat.costUnknown': 'Cost unknown',
      'stat.effort': '{effort}',
      'effort.minimal': 'minimal',
      'effort.low': 'low',
      'effort.medium': 'medium',
      'effort.high': 'high',
      'effort.xhigh': 'extra high',
      'effort.max': 'max',
      'effort.none': 'none',
      'stat.costNote': 'Estimated from public list prices; excludes subagent sessions.',
      'annotation.selected': 'Selected text:',
      'annotation.comment': 'User comment:',
      'annotation.countOne': '1 annotation',
      'annotation.countMany': '{count} annotations',
      'annotation.link': 'Annotation {index}',
      'tool.bash': 'Bash',
      'tool.read': 'Read',
      'tool.readImage': 'Read image',
      'tool.edit': 'Edit',
      'tool.write': 'Write',
      'tool.search': 'Search',
      'tool.glob': 'Glob',
      'tool.webSearch': 'Web search',
      'tool.webFetch': 'Web fetch',
      'tool.todo': 'Update to-do list',
      'tool.question': 'Ask question',
      'tool.subagent': 'Subagent',
      'tool.code': 'Code',
      'tool.generic': 'Tool call',
      'tool.imageOmitted': 'Images omitted',
      'tool.answer': 'Answer',
      'tool.todoProgress': '{done}/{total}',
      'tool.readFile': 'Read {name}',
      'tool.searchIn': 'Searched “{query}” in {name}',
      'tool.searchQuery': 'Searched “{query}”',
      'tool.imageView': 'Viewed {name}',
      'tool.imageViewMany': 'Viewed {count} images',
      'tool.commandFailed': 'Command failed',
      'role.thinking': 'Reasoning',
      'role.toolUse': 'Tool call',
      'role.toolResult': 'Tool result',
      'role.subagent': 'Subagent',
      'role.background': 'Background task',
      'role.compaction': 'Context compacted',
      'role.system': 'System',
      'role.error': 'Error',
      'role.unknown': 'Other',
      'process.thinking': 'Analysis completed',
      'process.read': 'Read files',
      'process.readImage': 'Read images',
      'process.write': 'Wrote files',
      'process.search': 'Searched code',
      'process.edit': 'Edited files',
      'process.commands': 'Ran commands',
      'process.code': 'Ran code',
      'process.webSearch': 'Searched the web',
      'process.webFetch': 'Visited web pages',
      'process.subagents': 'Coordinated subagents',
      'process.plan': 'Updated the plan',
      'process.questions': 'Asked questions',
      'process.tools': 'Called tools',
      'process.images': 'Viewed {count} images',
      'process.joinTwo': '{first} and {second}',
      'process.separator': ', ',
      'process.more': '{title}, etc.',
      'process.sharedPrefix': '',
      'process.count': '{count} steps',
      'markdown.copy': 'Copy',
      'markdown.copied': 'Copied',
      'markdown.code': 'Code',
      'markdown.image': 'Image',
      'image.open': 'View full image',
      'image.close': 'Close image preview',
      'remote.configure': 'Remote SSH',
      'remote.title': 'Remote SSH hosts',
      'remote.hint': 'One host per line, for example user@host. Only Claude Code, Codex, and DSH logs are read; nothing is written on the remote host.',
      'remote.placeholder': 'user@host',
      'remote.save': 'Save and refresh',
      'remote.cancel': 'Cancel',
      'remote.error': '{host}: {message}',
      'preview.open': 'Open in side panel',
      'preview.close': 'Close preview',
      'preview.external': 'Open in new tab',
      'preview.loading': 'Loading…',
      'preview.error': 'Unable to load',
      'preview.binary': 'This file cannot be previewed as text',
      'preview.tooLarge': 'File is too large to preview',
      'role.btwUser': 'BTW · user',
      'role.btwAssistant': 'BTW · assistant',
      'tool.input': 'IN',
      'tool.output': 'OUT',
      'tool.noResult': 'No result recorded',
      'event.started': 'Started',
      'event.completed': 'Completed',
      'event.failed': 'Failed',
      'event.running': 'Running',
      'compaction.tokens': '{before} → {after} tok',
      'text.more': 'Show all ({count} more characters)',
      'text.less': 'Collapse',
      'relative.now': 'just now',
      'relative.minutes': '{n} min ago',
      'relative.hours': '{n} h ago',
      'relative.days': '{n} d ago',
      'status.running': 'Running',
      'status.idle': 'Idle',
      'stats.open': 'Usage dashboard',
      'stats.title': 'Usage dashboard',
      'stats.subtitle': 'Estimated usage of the other harness sessions, local and remote',
      'stats.back': 'Back to sessions',
      'stats.last7': 'Last 7 days',
      'stats.last30': 'Last 30 days',
      'stats.last90': 'Last 90 days',
      'stats.all': 'All',
      'stats.costMode': 'Cost',
      'stats.tokenMode': 'Tokens',
      'stats.totalCost': 'Estimated cost',
      'stats.tokenUsage': 'Token usage',
      'stats.avgDailyCost': 'Avg daily cost (active days)',
      'stats.avgDailyTokens': 'Avg daily tokens (active days)',
      'stats.activeDays': 'Active days',
      'stats.requests': 'Requests',
      'stats.dailyCost': 'Daily cost',
      'stats.dailyTokens': 'Daily token usage',
      'stats.dailyCostSub': 'Estimated cost stacked by model (USD)',
      'stats.dailyTokensSub': 'Input + output only; cache tokens excluded',
      'stats.modelShare': 'Cost by model',
      'stats.modelTokenShare': 'Tokens by model',
      'stats.modelShareSub': 'Cumulative estimated cost per model in the selected range',
      'stats.modelTokenShareSub': 'Cumulative input + output per model in the selected range',
      'stats.activity': 'Activity',
      'stats.activitySub': 'Requests per day; darker means busier',
      'stats.projectTop': 'Top workspaces by cost',
      'stats.projectTokenTop': 'Top workspaces by tokens',
      'stats.projectTopSub': 'Cumulative estimated cost per workspace',
      'stats.projectTokenTopSub': 'Cumulative input + output per workspace',
      'stats.other': 'Other',
      'stats.unknownModel': 'Unknown model',
      'stats.requestsUnit': 'requests',
      'stats.sessionsUnit': 'sessions',
      'stats.noCostData': 'No priced usage in this range',
      'stats.noTokenData': 'No token usage in this range',
      'stats.unknownPrices': 'Models without a known price: {names}',
      'stats.remainingProjects': '{n} more workspaces · {cost}',
      'stats.remainingProjectsTokens': '{n} more workspaces · {tokens}',
      'stats.note': 'Costs are estimated from public list prices and cover the other harness sessions this plugin reads; subagent logs count toward the totals but are not listed separately.',
      'stats.empty': 'No usage data to summarize yet.',
      'stats.loading': 'Summarizing usage…',
      'stats.error': 'Cannot read the usage data',
      'stats.total': 'Total',
      'stats.monthLabel': '{m}',
      'stats.mon': 'Mon',
      'stats.wed': 'Wed',
      'stats.fri': 'Fri',
      'stats.less': 'Less',
      'stats.more': 'More',
    }

    /** Product names stay untranslated. */
    const SOURCE_LABELS = {
      claude: 'Claude Code',
      codex: 'Codex',
      kimi: 'Kimi Code',
      cetus: 'Cetus',
      openclaw: 'OpenClaw',
      hermes: 'Hermes',
      dsh: 'DSH',
    }

    const CATALOG_URL = '/watchcat/sessions'
    const SESSION_URL = '/watchcat/session'
    const AUTO_REFRESH_MS = 60_000
    const SSH_HOSTS_KEY = 'watchcat.sshHosts.v1'

    /** Read configured remote SSH hosts from this browser. */
    function readSshHosts() {
      try {
        const value = JSON.parse(window.localStorage.getItem(SSH_HOSTS_KEY) ?? '[]')
        return Array.isArray(value) ? value.filter(host => typeof host === 'string') : []
      } catch {
        return []
      }
    }

    /** Persist remote SSH hosts in this browser. */
    function writeSshHosts(hosts) {
      try { window.localStorage.setItem(SSH_HOSTS_KEY, JSON.stringify(hosts)) } catch { /* private mode */ }
    }
    const WORKSPACE_PAGE = 30
    const MESSAGE_PAGE = 120

    const CSS = `
.wc-page{container-type:inline-size;display:flex;width:100%;height:100%;min-height:0;overflow:hidden;box-sizing:border-box;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-size:var(--dsh-content-font-size,14px);line-height:1.6;text-align:left}
.wc-listPane{display:flex;flex:none;flex-direction:column;width:300px;min-width:260px;min-height:0;border-right:.5px solid var(--dsw-alias-border-l1)}
.wc-head{flex:none;padding:20px 14px 0}
.wc-headRow{display:flex;align-items:center;gap:8px}
.wc-headRow h1{flex:1;min-width:0;margin:0;font-size:18px;line-height:26px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wc-sub{margin:2px 0 0;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}
.wc-toolbar{flex:none;padding:12px 14px 8px}
.wc-search{position:relative;display:flex;align-items:center}
.wc-searchIcon{position:absolute;left:9px;display:flex;color:var(--dsw-alias-label-tertiary);pointer-events:none}
.wc-search input{box-sizing:border-box;width:100%;height:32px;padding:0 28px 0 30px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md,8px);background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;outline:none}
.wc-search input:focus{border-color:var(--dsw-alias-brand-primary)}
.wc-search input::placeholder{color:var(--dsw-alias-label-tertiary)}
.wc-searchClear{position:absolute;right:4px;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border:0;border-radius:var(--dsw-radius-sm,6px);background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer}
@media (hover:hover){.wc-searchClear:hover{background:var(--dsw-alias-interactive-bg-hover)}}
.wc-listScroll{flex:1;min-height:0;overflow:auto;padding:2px 8px 24px}
.wc-workspace{margin-bottom:2px}
.wc-workspaceHead{display:flex;align-items:center;gap:7px;width:100%;padding:6px 8px;border:0;border-radius:var(--dsw-radius-sm,6px);background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:13px;line-height:20px;text-align:left;cursor:pointer}
@media (hover:hover){.wc-workspaceHead:hover{background:var(--dsw-alias-interactive-bg-hover)}}
.wc-chevron{display:flex;flex:none;color:var(--dsw-alias-label-tertiary);transition:transform .12s}
.wc-workspace[data-open="true"] .wc-chevron{transform:rotate(90deg)}
.wc-workspaceName{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500}
.wc-workspaceCount{flex:none;color:var(--dsw-alias-label-tertiary);font-size:11px;font-variant-numeric:tabular-nums}
.wc-liveDot{flex:none;width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-state-success-primary);box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-state-success-primary) 16%,transparent)}
.wc-sessions{list-style:none;margin:0 0 4px;padding:0 0 0 18px}
.wc-session{display:flex;align-items:flex-start;gap:7px;width:100%;padding:5px 8px;border:0;border-radius:var(--dsw-radius-sm,6px);background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
@media (hover:hover){.wc-session:hover{background:var(--dsw-alias-interactive-bg-hover)}}
.wc-session[data-selected="true"]{background:var(--dsw-alias-interactive-bg-hover)}
.wc-dot{flex:none;width:6px;height:6px;margin-top:8px;border-radius:50%;background:var(--dsw-alias-state-idle-primary)}
.wc-dot[data-running="true"]{background:var(--dsw-alias-state-success-primary)}
.wc-sessionBody{display:flex;flex:1;flex-direction:column;min-width:0;gap:0}
.wc-sessionTitle{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary)}
.wc-session[data-selected="true"] .wc-sessionTitle{color:var(--dsw-alias-label-primary)}
.wc-sessionMeta{display:flex;align-items:center;gap:5px;min-width:0;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px;white-space:nowrap}
.wc-sessionMeta span{overflow:hidden;text-overflow:ellipsis}
.wc-src{flex:none;font-weight:500}
.wc-sep{flex:none;opacity:.7}
.wc-time{flex:none;font-variant-numeric:tabular-nums}
.wc-moreRow{display:flex;justify-content:flex-start;padding:2px 0 8px 18px}
.wc-earlierRow{display:flex;justify-content:center;padding:0 0 14px}
.wc-linkBtn{padding:0;border:0;background:transparent;color:var(--dsw-alias-brand-primary);font:inherit;font-size:12px;line-height:18px;cursor:pointer}
.wc-btn{display:inline-flex;align-items:center;justify-content:center;height:28px;padding:0 12px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-sm,6px);background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:18px;cursor:pointer}
@media (hover:hover){.wc-btn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}
.wc-iconBtn{display:inline-flex;flex:none;align-items:center;justify-content:center;width:26px;height:26px;border:0;border-radius:var(--dsw-radius-sm,6px);background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}
@media (hover:hover){.wc-iconBtn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}
.wc-iconBtn:disabled{opacity:.45;cursor:default}
.wc-spin{animation:wc-spin 1s linear infinite;display:flex}
@keyframes wc-spin{to{transform:rotate(360deg)}}
.wc-empty{display:flex;flex:1;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:48px 24px;text-align:center;color:var(--dsw-alias-label-tertiary);font-size:13px;line-height:20px}
.wc-empty h3{margin:0;color:var(--dsw-alias-label-secondary);font-size:14px;line-height:21px;font-weight:500}
.wc-empty p{max-width:32em;margin:0}
.wc-emptyGlyph{margin-bottom:4px;opacity:.7}
.wc-srcHost{color:var(--dsw-alias-brand-primary)}
.wc-remoteErrors{max-height:88px;overflow:auto;white-space:pre-wrap}
.wc-dialogOverlay{position:fixed;inset:0;z-index:1350;display:flex;align-items:center;justify-content:center;padding:24px;background:rgb(0 0 0 / 55%)}
.wc-dialog{display:flex;flex-direction:column;gap:10px;width:min(480px,100%);padding:18px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg,14px);background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-layer-1));box-shadow:var(--dsw-elevation-prominent,0 16px 44px rgb(0 0 0 / 32%))}
.wc-dialog h3{margin:0;font-size:15px;line-height:22px;font-weight:500;color:var(--dsw-alias-label-primary)}
.wc-dialog p{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.wc-dialogInput{box-sizing:border-box;width:100%;min-height:110px;resize:vertical;padding:8px 10px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-family:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:12px;line-height:18px}
.wc-dialogInput:focus{outline:1.5px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.wc-dialogActions{display:flex;justify-content:flex-end;gap:8px}
.wc-notice{display:flex;flex-direction:column;align-items:flex-start;gap:6px;margin:4px 6px 10px;padding:9px 11px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;overflow-wrap:anywhere}
.wc-refLink{display:inline;margin:0;padding:0;border:0;background:none;color:var(--dsw-alias-brand-primary);font:inherit;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px;cursor:pointer}
.wc-refLink svg{display:inline-block;margin-right:3px;vertical-align:-2px}
@media (hover:hover){.wc-refLink:hover{text-decoration-thickness:2px}}
.wc-detailBody{display:flex;flex:1;min-width:0;min-height:0;position:relative}
.wc-detailBody .wc-logScroll{flex:1;min-width:0}
.wc-previewPanel{flex:none;display:flex;flex-direction:column;width:min(560px,46%);min-width:0;min-height:0;border-left:.5px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1)}
.wc-previewHead{flex:none;display:flex;align-items:center;gap:8px;padding:9px 12px;border-bottom:.5px solid var(--dsw-alias-border-l1)}
.wc-previewGlyph{flex:none;display:inline-flex;color:var(--dsw-alias-label-secondary)}
.wc-previewTitles{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}
.wc-previewTitle{font-size:13px;line-height:18px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary)}
.wc-previewPath{font-size:11px;line-height:16px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-tertiary)}
.wc-previewBody{flex:1;min-height:0;overflow:auto;background:var(--dsw-alias-bg-layer-1)}
.wc-previewFrame{display:block;width:100%;height:100%;border:0;background:#fff}
.wc-previewImageWrap{display:flex;justify-content:center;padding:12px}
.wc-previewImage{display:block;max-width:100%;height:auto;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-bg-layer-1)}
.wc-previewText{margin:0;padding:12px 14px;font-family:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:12px;line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--dsw-alias-label-secondary)}
.wc-previewState{display:flex;align-items:center;justify-content:center;height:100%;padding:24px;color:var(--dsw-alias-label-tertiary);font-size:13px;line-height:20px;text-align:center}
@media (max-width:760px){.wc-previewPanel{position:absolute;inset:0 0 0 auto;z-index:20;width:100%}}

.wc-detailPane{display:flex;flex:1;flex-direction:column;min-width:0;min-height:0}
.wc-detailHead{flex:none;padding:14px 20px 10px;border-bottom:.5px solid var(--dsw-alias-border-l1)}
.wc-detailTitleRow{display:flex;align-items:center;gap:8px}
.wc-detailTitleRow h2{flex:1;min-width:0;margin:0;font-size:15px;line-height:23px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wc-back{display:none}
.wc-detailMeta{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;margin:2px 0 0;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}
.wc-detailMeta b{color:var(--dsw-alias-label-secondary);font-weight:500}
.wc-detailMeta .wc-metaItem{min-width:0;overflow-wrap:anywhere}
.wc-logScroll{flex:1;min-height:0;overflow:auto}
.wc-column{max-width:var(--dsh-chat-content-width,748px);margin:0 auto;padding:16px 24px 40px;box-sizing:border-box}
.wc-flow{display:flex;flex-direction:column;gap:12px}
.wc-msg{min-width:0}
.wc-userRow{display:flex;justify-content:flex-end}
.wc-bubble{max-width:82%;min-width:0;padding:8px 14px;border-radius:var(--dsw-radius-lg,12px);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);white-space:pre-wrap;overflow-wrap:anywhere;box-sizing:border-box}
.wc-bubble + .wc-bubble{margin-top:4px}
.wc-assistant{margin:2px 0 6px;font-size:inherit;color:var(--dsw-alias-label-primary);white-space:pre-wrap;overflow-wrap:anywhere}
.wc-disclosure{min-width:0}
.wc-disclosure > summary{display:flex;align-items:center;gap:6px;min-height:24px;padding:1px 2px;border-radius:var(--dsw-radius-sm,6px);list-style:none;cursor:pointer;user-select:none;color:var(--dsw-alias-label-tertiary);font-size:var(--dsh-content-font-size-secondary,13px);line-height:calc(22px + var(--dsh-content-font-delta-secondary,0px))}
.wc-disclosure > summary::-webkit-details-marker{display:none}
@media (hover:hover){.wc-disclosure > summary:hover{color:var(--dsw-alias-label-secondary)}}
.wc-disclosure > summary:focus-visible{outline:1.5px solid var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary));outline-offset:1px}
.wc-discGlyph{display:flex;flex:none;color:var(--dsw-alias-label-tertiary)}
.wc-discLabel{flex:none;color:var(--dsw-alias-label-secondary);font-size:var(--dsh-content-font-size-secondary,13px);line-height:calc(22px + var(--dsh-content-font-delta-secondary,0px))}
.wc-discHint{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wc-discError .wc-discLabel,.wc-discError .wc-discHint{color:var(--dsw-alias-state-error-primary)}
.wc-discBody{padding:2px 0 8px 20px}
.wc-pre{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--dsw-alias-label-secondary);font-family:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:calc(var(--dsh-content-font-size-secondary,13px) - 1px);line-height:1.55;max-height:320px;overflow:auto}
.wc-ioCard{margin:2px 0 6px 2px;border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg,12px);background:var(--dsw-alias-markdown-code-block,var(--dsw-alias-bg-layer-1));overflow:hidden}
.wc-ioSection{display:grid;grid-template-columns:max-content minmax(0,1fr);column-gap:12px;align-items:baseline;padding:9px 12px;max-height:220px;overflow:auto}
.wc-ioSection + .wc-ioSection{border-top:.5px solid var(--dsw-alias-border-l1)}
.wc-ioLabel{position:sticky;top:0;align-self:start;color:var(--dsw-alias-label-caption,var(--dsw-alias-label-tertiary));font-size:11px;line-height:18px;font-weight:500}
.wc-ioText{min-width:0;margin:0;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--dsw-alias-label-secondary);font-family:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:calc(var(--dsh-content-font-size-secondary,13px) - 1px);line-height:1.55}
.wc-ioError .wc-ioText,.wc-ioError .wc-ioLabel{color:var(--dsw-alias-state-error-primary)}
.wc-eventRow{display:flex;align-items:baseline;gap:7px;min-height:24px;padding:1px 2px;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;min-width:0}
.wc-eventTag{flex:none;color:var(--dsw-alias-label-secondary)}
.wc-eventBody{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wc-eventRow details{min-width:0}
.wc-eventRow summary{list-style:none;cursor:pointer;display:flex;align-items:baseline;gap:7px;min-width:0}
.wc-eventRow summary::-webkit-details-marker{display:none}
.wc-divider{display:flex;align-items:center;gap:10px;margin:10px 0;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:18px;white-space:nowrap}
.wc-divider::before,.wc-divider::after{content:'';flex:1;border-top:.5px solid var(--dsw-alias-border-l2)}
.wc-compaction .wc-discLabel{color:var(--dsw-alias-label-secondary)}
.wc-hint{margin:24px 0;text-align:center;color:var(--dsw-alias-label-tertiary);font-size:13px;line-height:20px}
.wc-discGlyphToggle{position:relative;display:inline-flex;flex:none;align-items:center;justify-content:center;width:16px;height:16px}
.wc-discIcon,.wc-discChevron{position:absolute;inset:0;display:inline-flex;align-items:center;justify-content:center;transition:opacity .1s}
.wc-discChevron{opacity:0}
.wc-discChevron svg{transition:transform .1s}
@media (hover:hover){.wc-disclosure > summary:hover .wc-discIcon{opacity:0}.wc-disclosure > summary:hover .wc-discChevron{opacity:1}}
.wc-disclosure > summary:focus-visible .wc-discIcon{opacity:0}
.wc-disclosure > summary:focus-visible .wc-discChevron{opacity:1}
.wc-disclosure[open] > summary .wc-discIcon{opacity:0}
.wc-disclosure[open] > summary .wc-discChevron{opacity:1;transform:rotate(180deg)}
.wc-sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
/* Markdown output, following the host conversation's block rhythm. */
.wc-md{display:flex;flex-direction:column;gap:16px;min-width:0;font-size:var(--dsh-content-font-size,14px);line-height:calc(24px + var(--dsh-content-font-delta,0px));color:var(--dsw-alias-label-primary)}
.wc-md-p{margin:0;overflow-wrap:anywhere;white-space:normal}
.wc-md-h{margin:0;font-weight:600;line-height:1.4}
.wc-md-h1{font-size:calc(var(--dsh-content-font-size,14px) + 8px)}
.wc-md-h2{font-size:calc(var(--dsh-content-font-size,14px) + 5px)}
.wc-md-h3{font-size:calc(var(--dsh-content-font-size,14px) + 2px)}
.wc-md-h4,.wc-md-h5,.wc-md-h6{font-size:var(--dsh-content-font-size,14px)}
.wc-md-list{margin:0;padding-left:1.5em}
.wc-md-list > li{margin:2px 0;overflow-wrap:anywhere}
.wc-md-quote{margin:0;padding:0 0 0 12px;border-left:2px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary)}
.wc-md-hr{margin:0;border:0;border-top:.5px solid var(--dsw-alias-border-l2)}
.wc-md-link{color:var(--dsw-alias-brand-primary);text-decoration:none}
@media (hover:hover){.wc-md-link:hover{text-decoration:underline}}
.wc-md-media{display:block;margin:14px 0}
.wc-md-video{display:block;width:100%;max-width:100%;height:auto;border-radius:var(--dsw-radius-lg,12px);background:#000;outline:none}
.wc-md-imageButton{display:block;max-width:100%;margin:0;padding:0;border:0;background:none;cursor:zoom-in}
.wc-md-imageMedia{display:block;max-width:100%;height:auto;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg,12px);background:var(--dsw-alias-bg-layer-1)}
.wc-md-mediaCaption{display:block;margin-top:6px;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}
.wc-md-image,.wc-md-linkText{color:var(--dsw-alias-label-tertiary)}
.wc-md-inlineCode{padding:1px 5px;border-radius:var(--dsw-radius-sm,6px);background:var(--dsw-alias-markdown-code-inline,var(--dsw-alias-bg-layer-1));font-family:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:calc(var(--dsh-content-font-size-secondary,13px) - 1px);overflow-wrap:anywhere}
.wc-md-code{margin:0;max-width:100%;border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg,12px);background:var(--dsw-alias-markdown-code-block,var(--dsw-alias-bg-layer-1));overflow:hidden;box-sizing:border-box}
.wc-md-codeHead{display:flex;align-items:center;gap:8px;padding:5px 10px;border-bottom:.5px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}
.wc-md-codeLang{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,monospace)}
.wc-md-copy{flex:none;padding:0 2px;border:0;background:transparent;color:inherit;font:inherit;font-size:11px;cursor:pointer}
@media (hover:hover){.wc-md-copy:hover{color:var(--dsw-alias-label-primary)}}
.wc-md-codeBody{margin:0;padding:10px 12px;overflow:auto;max-height:360px;font-family:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:calc(var(--dsh-content-font-size-secondary,13px) - 1px);line-height:1.55;color:var(--dsw-alias-label-secondary);white-space:pre;tab-size:2}
.wc-md-tableWrap{max-width:100%;overflow:auto}
.wc-md-table{border-collapse:collapse;font-size:var(--dsh-content-font-size-secondary,13px);line-height:1.6}
.wc-md-table th,.wc-md-table td{border:.5px solid var(--dsw-alias-border-l2);padding:5px 10px;text-align:left;vertical-align:top}
.wc-md-table th{background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font-weight:500}
.wc-md-table td{color:var(--dsw-alias-label-primary)}
/* Codex review submission: numbered selected-text cards and the request chip. */
.wc-annotation{display:flex;flex-direction:column;align-items:stretch;gap:10px;margin:0 0 0 auto;width:fit-content;max-width:min(82%,720px)}
.wc-annotationCard{box-sizing:border-box;padding:14px 16px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg,14px);background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-layer-1))}
.wc-annotationItem{display:flex;align-items:flex-start;gap:12px;min-width:0}
.wc-annotationItem + .wc-annotationItem{margin-top:14px;padding-top:14px;border-top:.5px solid var(--dsw-alias-border-l1)}
.wc-annotationIndex{flex:none;min-width:18px;color:var(--dsw-alias-label-tertiary);font-size:14px;line-height:24px}
.wc-annotationBody{display:flex;flex:1;flex-direction:column;gap:4px;min-width:0}
.wc-annotationBlock{display:flex;flex-direction:column;gap:2px}
.wc-annotationLabel{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}
.wc-annotationQuote{color:var(--dsw-alias-label-primary);font-size:14px;line-height:24px;font-weight:600;white-space:pre-wrap;overflow-wrap:anywhere}
.wc-annotationComment{color:var(--dsw-alias-label-primary);font-size:14px;line-height:24px;white-space:pre-wrap;overflow-wrap:anywhere}
.wc-annotationActions{display:flex;flex-direction:column;align-items:center;gap:10px;padding-top:2px}
.wc-annotationPill{display:inline-flex;align-items:center;gap:6px;height:32px;margin:0;padding:0 14px;border:.5px solid var(--dsw-alias-border-l2);border-radius:999px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font:inherit;font-size:13px;line-height:18px;cursor:pointer}
.wc-annotationPill svg{flex:none;color:var(--dsw-alias-label-tertiary)}
.wc-annotationCardFloat{position:fixed;z-index:1250;overflow:auto;box-shadow:var(--dsw-elevation-prominent,0 12px 32px rgb(0 0 0 / 28%))}

.wc-userStack{display:flex;flex-direction:column;align-items:flex-end;gap:8px;max-width:82%;min-width:0}
.wc-userStack .wc-bubble{max-width:100%}
.wc-userImages{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;min-width:0}
.wc-userImageButton{display:block;margin:0;padding:0;border:0;background:none;cursor:zoom-in;max-width:100%}
.wc-userImage{display:block;max-width:min(100%,360px);max-height:260px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg,12px);background:var(--dsw-alias-bg-layer-1);object-fit:cover}
.wc-galleryImageButton{display:block;margin:0;padding:0;border:0;background:none;cursor:zoom-in;max-width:100%}
.wc-imageClose{position:fixed;top:18px;right:18px;z-index:1301;display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;padding:0;border:.5px solid rgb(255 255 255 / 22%);border-radius:999px;background:rgb(0 0 0 / 45%);color:#fff;cursor:pointer}
.wc-imageClose:hover{background:rgb(0 0 0 / 68%)}
.wc-imageFull{cursor:default}
.wc-imageOverlay{position:fixed;inset:0;z-index:1300;display:flex;align-items:center;justify-content:center;padding:24px;background:rgb(0 0 0 / 72%);cursor:zoom-out}
.wc-imageFull{max-width:92vw;max-height:92vh;border-radius:var(--dsw-radius-lg,12px);box-shadow:var(--dsw-elevation-prominent,0 16px 48px rgb(0 0 0 / 40%))}

/* Inline annotation reference and its hover card. */
.wc-annotationLinkWrap{display:inline}
.wc-annotationLink{display:inline;margin:0;padding:0;border:0;background:none;color:var(--dsw-alias-brand-primary);font:inherit;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px;cursor:pointer}
@media (hover:hover){.wc-annotationLink:hover{text-decoration-thickness:2px}}
.wc-annotationLink:focus-visible{outline:1.5px solid var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary));outline-offset:2px;border-radius:2px}
.wc-annotationPopover{position:fixed;z-index:1200;box-sizing:border-box;display:flex;flex-direction:column;gap:12px;max-height:min(360px,70vh);overflow:auto;padding:14px 16px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg,14px);background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-layer-1));box-shadow:var(--dsw-elevation-prominent,0 12px 32px rgb(0 0 0 / 28%));color:var(--dsw-alias-label-primary)}
.wc-annotationPopover .wc-annotationBlock{gap:2px}

.wc-discMono{font-family:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:calc(var(--dsh-content-font-size-secondary,13px) - 1px)}
.wc-discLabelFill{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wc-imageGallery{display:flex;flex-wrap:wrap;gap:8px;padding:2px 0 6px}
.wc-imageThumb{display:block;max-width:min(280px,100%);max-height:180px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-bg-layer-1);object-fit:cover}

/* Native tool cards: terminal, file, diff, results, to-do, and question. */
.wc-toolStat{flex:none;margin-left:6px;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:18px;font-variant-numeric:tabular-nums;white-space:nowrap}
.wc-term,.wc-file,.wc-diff,.wc-result,.wc-todo,.wc-question{max-width:100%;box-sizing:border-box;border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg,12px);background:var(--dsw-alias-markdown-code-block,var(--dsw-alias-bg-layer-1));overflow:hidden}
.wc-termHead,.wc-diffHead,.wc-resultHead{display:flex;align-items:center;gap:8px;min-width:0;padding:6px 10px;border-bottom:.5px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}
.wc-termPrompt{flex:none;font-family:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,monospace);color:var(--dsw-alias-label-tertiary)}
.wc-termCmd{flex:1;min-width:0;margin:0;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--dsw-alias-label-secondary);font-family:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:calc(var(--dsh-content-font-size-secondary,13px) - 1px);line-height:1.55}
.wc-termOut,.wc-fileBody,.wc-resultBody{margin:0;padding:9px 12px;max-height:260px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--dsw-alias-label-secondary);font-family:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:calc(var(--dsh-content-font-size-secondary,13px) - 1px);line-height:1.55}
.wc-termError .wc-termOut{color:var(--dsw-alias-state-error-primary)}
.wc-fileHead{padding:6px 10px;border-bottom:.5px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);font-family:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:11px;line-height:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wc-diffPath,.wc-resultHead{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,monospace);color:var(--dsw-alias-label-secondary)}
.wc-diffStat{flex:none;font-variant-numeric:tabular-nums}
.wc-diffBody{padding:6px 0;max-height:320px;overflow:auto;font-family:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:calc(var(--dsh-content-font-size-secondary,13px) - 1px);line-height:1.55}
.wc-diffLine{padding:0 10px;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--dsw-alias-label-secondary)}
.wc-diffLine[data-kind="add"]{color:var(--dsw-alias-state-success-primary);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 9%,transparent)}
.wc-diffLine[data-kind="del"]{color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 9%,transparent)}
.wc-diffLine[data-kind="hunk"]{color:var(--dsw-alias-label-tertiary)}
.wc-todo{padding:8px 12px}
.wc-todoList{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px}
.wc-todoItem{display:flex;align-items:baseline;gap:8px;color:var(--dsw-alias-label-secondary);font-size:var(--dsh-content-font-size-secondary,13px);line-height:20px}
.wc-todoMark{flex:none;width:14px;color:var(--dsw-alias-label-tertiary);text-align:center}
.wc-todoText{min-width:0;overflow-wrap:anywhere}
.wc-todoItem[data-status="completed"] .wc-todoText{color:var(--dsw-alias-label-tertiary);text-decoration:line-through}
.wc-todoItem[data-status="in_progress"] .wc-todoMark{color:var(--dsw-alias-brand-primary)}
.wc-todo .wc-resultBody{margin:8px -12px -8px;border-top:.5px solid var(--dsw-alias-border-l1);padding:8px 12px}
.wc-question{display:flex;flex-direction:column;gap:10px;padding:9px 12px}
.wc-questionItem{display:flex;flex-direction:column;gap:4px}
.wc-questionText{color:var(--dsw-alias-label-primary);font-size:var(--dsh-content-font-size-secondary,13px);line-height:20px}
.wc-options{list-style:none;margin:0;padding:0 0 0 2px;display:flex;flex-direction:column;gap:2px}
.wc-options li{position:relative;padding-left:12px;color:var(--dsw-alias-label-secondary);font-size:var(--dsh-content-font-size-secondary,13px);line-height:20px}
.wc-options li::before{content:'·';position:absolute;left:0;color:var(--dsw-alias-label-tertiary)}
.wc-answer{display:flex;align-items:baseline;gap:8px;border-top:.5px solid var(--dsw-alias-border-l1);padding-top:6px;color:var(--dsw-alias-label-secondary);font-size:var(--dsh-content-font-size-secondary,13px);line-height:20px}
.wc-answerLabel{flex:none;color:var(--dsw-alias-label-tertiary)}
.wc-answerText{min-width:0;white-space:pre-wrap;overflow-wrap:anywhere}

/* Work steps folded in the host conversation's process-row style. */
.wc-process{min-width:0}
.wc-processHead{display:flex;align-items:center;gap:6px;max-width:100%;padding:0;border:0;background:none;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:var(--dsh-content-font-size,14px);line-height:calc(24px + var(--dsh-content-font-delta,0px));text-align:left;cursor:pointer;transition:color .1s}
@media (hover:hover){.wc-processHead:hover{color:var(--dsw-alias-label-secondary)}}
.wc-processHead:focus-visible{outline:1.5px solid var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary));outline-offset:2px;border-radius:var(--dsw-radius-sm,6px)}
.wc-processLeading{position:relative;flex:none;display:inline-flex;align-items:center;justify-content:center;width:calc(16px + var(--dsh-content-font-delta,0px));height:calc(16px + var(--dsh-content-font-delta,0px));color:inherit}
.wc-processLeading svg{width:calc(14px + var(--dsh-content-font-delta,0px));height:calc(14px + var(--dsh-content-font-delta,0px))}
.wc-processIcon{position:absolute;inset:0;display:inline-flex;align-items:center;justify-content:center}
.wc-processHead[aria-expanded="true"]{padding-bottom:8px}
.wc-processLabel{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wc-processTrailing{flex:none;display:flex;color:inherit;transition:transform .1s}
.wc-processHead[aria-expanded="true"] .wc-processTrailing{transform:rotate(180deg)}
.wc-processBody{display:flex;flex-direction:column;gap:4px;max-height:min(400px,50vh);overflow-y:auto;overscroll-behavior-y:auto;scrollbar-gutter:stable;padding:0 0 8px 20px}
.wc-processBody .wc-msg{margin:0;padding:0}
@media (prefers-reduced-motion:reduce){.wc-processHead,.wc-processTrailing{transition:none}}

/* Usage dashboard, following WatchCat's stats layout. */
.wc-statsPage{display:flex;flex:1;flex-direction:column;min-width:0;min-height:0;background:var(--dsw-alias-bg-base)}
.wc-statsHead{flex:none;padding:14px 20px 10px;border-bottom:.5px solid var(--dsw-alias-border-l1)}
.wc-statsTitleRow{display:flex;align-items:center;gap:8px}
.wc-statsTitleRow h2{flex:1;min-width:0;margin:0;font-size:15px;line-height:23px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wc-statsSub{margin:2px 0 0;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}
.wc-statsScroll{flex:1;min-height:0;overflow:auto}
.wc-statsInner{width:100%;max-width:1080px;margin:0 auto;padding:14px 20px 40px;box-sizing:border-box}
.wc-statsFilter{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:12px}
.wc-rangeBtn{padding:3px 12px;border:.5px solid var(--dsw-alias-border-l2);border-radius:999px;background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:12.5px;line-height:18px;cursor:pointer}
@media (hover:hover){.wc-rangeBtn:hover{color:var(--dsw-alias-label-primary)}}
.wc-rangeBtn[data-active="true"]{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-brand-primary);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,transparent)}
.wc-metricToggle{display:inline-flex;margin-left:auto;border:.5px solid var(--dsw-alias-border-l2);border-radius:7px;overflow:hidden}
.wc-metricBtn{padding:4px 12px;border:0;background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:12.5px;line-height:18px;cursor:pointer}
.wc-metricBtn + .wc-metricBtn{border-left:.5px solid var(--dsw-alias-border-l2)}
.wc-metricBtn[data-active="true"]{color:var(--dsw-alias-label-primary);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 16%,transparent)}
.wc-statsNote{margin:0 0 14px;color:var(--dsw-alias-label-tertiary);font-size:11.5px;line-height:18px}
.wc-kpiRow{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:16px}
.wc-kpi{padding:12px 14px;border:.5px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1)}
.wc-kpiLabel{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}
.wc-kpiValue{margin-top:2px;font-size:24px;line-height:30px;font-weight:600;font-variant-numeric:tabular-nums}
.wc-chartCard{margin-bottom:16px;padding:14px 16px 12px;border:.5px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1)}
.wc-chartTitle{font-weight:600;font-size:13px;line-height:20px}
.wc-chartSub{margin-bottom:10px;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}
.wc-chartSvg{display:block;width:100%}
.wc-chartSvg text{font:11px -apple-system,"PingFang SC",sans-serif;fill:var(--dsw-alias-label-tertiary)}
.wc-tick{font-variant-numeric:tabular-nums}
.wc-grid{stroke:color-mix(in srgb,var(--dsw-alias-border-l2) 70%,transparent);stroke-width:1}
.wc-axis{stroke:var(--dsw-alias-border-l2);stroke-width:1}
.wc-barSeg{shape-rendering:crispEdges}
.wc-barHit{fill:transparent;cursor:pointer}
.wc-barHit:hover{fill:color-mix(in srgb,var(--dsw-alias-label-primary) 6%,transparent)}
.wc-chartLegend{display:flex;flex-wrap:wrap;gap:4px 14px;margin-top:8px;color:var(--dsw-alias-label-tertiary);font-size:12px}
.wc-legendKey{display:inline-flex;align-items:center;gap:5px}
.wc-swatch{width:10px;height:10px;border-radius:2px;flex:none}
.wc-chartEmpty{padding:20px 4px;color:var(--dsw-alias-label-tertiary);font-size:12.5px;line-height:20px}
.wc-pieWrap{display:flex;flex-wrap:wrap;align-items:center;gap:8px 24px}
.wc-pieSvg{display:block;flex:0 0 auto}
.wc-pieList{flex:1 1 240px;min-width:0}
.wc-pieRow{display:grid;grid-template-columns:10px minmax(0,1fr) auto auto;align-items:center;gap:8px;padding:3px 0;font-size:12.5px;line-height:18px}
.wc-pieName{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wc-pieVal{text-align:right;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;white-space:nowrap}
.wc-projectRow{display:grid;grid-template-columns:minmax(120px,260px) minmax(0,1fr) auto;align-items:center;gap:10px;padding:4px 0;font-size:12.5px;line-height:18px}
.wc-projectName{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--dsw-alias-label-primary)}
.wc-hbarTrack{position:relative;height:16px;min-width:0}
.wc-hbarFill{position:absolute;inset:0 auto 0 0;min-width:2px;border-radius:0 4px 4px 0;background:var(--dsw-alias-brand-primary)}
.wc-hbarVal{text-align:right;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;white-space:nowrap}
.wc-heatmapScroll{overflow-x:auto;-webkit-overflow-scrolling:touch}
.wc-heatmapCell{cursor:pointer}
.wc-heatmapCell:hover{stroke:var(--dsw-alias-label-primary);stroke-width:1}
.wc-heatmapScale{display:flex;align-items:center;gap:4px;margin-top:6px;color:var(--dsw-alias-label-tertiary);font-size:11px}
.wc-heatDot{width:10px;height:10px;border-radius:2px}
.wc-vizTooltip{position:fixed;z-index:1400;box-sizing:border-box;max-width:320px;padding:8px 11px;border:.5px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-layer-1));box-shadow:var(--dsw-elevation-prominent,0 8px 24px rgb(0 0 0 / 30%));color:var(--dsw-alias-label-primary);font-size:12px;line-height:1.5;pointer-events:none}
.wc-ttTitle{margin-bottom:4px;color:var(--dsw-alias-label-tertiary)}
.wc-ttRow{display:flex;align-items:center;gap:6px;line-height:1.7}
.wc-ttKey{width:10px;height:3px;border-radius:2px;flex:none}
.wc-ttName{max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-tertiary)}
.wc-ttVal{margin-left:auto;padding-left:14px;font-weight:600;font-variant-numeric:tabular-nums}
.wc-statsEmpty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;min-height:220px;padding:32px 16px;color:var(--dsw-alias-label-tertiary);font-size:13px;line-height:20px;text-align:center}
.wc-iconBtn[data-active="true"]{color:var(--dsw-alias-brand-primary);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,transparent)}

@container (max-width:720px){
.wc-listPane{width:100%;border-right:0}
.wc-detailPane{display:none}
.wc-page[data-open="true"] .wc-listPane{display:none}
.wc-page[data-open="true"] .wc-detailPane{display:flex}
.wc-back{display:inline-flex}
.wc-column{padding:12px 16px 32px}
.wc-statsHead{padding:12px 16px 10px}
.wc-statsInner{padding:12px 16px 32px}
.wc-metricToggle{margin-left:0}
.wc-projectRow{grid-template-columns:minmax(0,1fr) auto}
.wc-projectName{grid-column:1 / -1}
}
`

    function PanelIcon({ size }) {
      const edge = typeof size === 'number' && size > 0 ? size : 18
      return h(
        'svg',
        { width: edge, height: edge, viewBox: '0 0 36 36', fill: 'none', 'aria-hidden': true },
        h('path', {
          d: 'M7 15.4C7 13 8.9 11 11.3 11h13.4C27.1 11 29 13 29 15.4v9.9c0 2.4-1.9 4.3-4.3 4.3H11.3C8.9 29.6 7 27.7 7 25.3Z',
          stroke: 'currentColor', strokeWidth: 1.7,
        }),
        h('path', { d: 'M9.2 12.6 8 5.4l6.9 3.4Z', stroke: 'currentColor', strokeWidth: 1.7, strokeLinejoin: 'round' }),
        h('path', { d: 'm26.8 12.6 1.2-7.2-6.9 3.4Z', stroke: 'currentColor', strokeWidth: 1.7, strokeLinejoin: 'round' }),
        h('path', { d: 'M11.6 18.4h12.8', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', opacity: .85 }),
        h('path', { d: 'M11.6 23h8.4', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', opacity: .55 }),
      )
    }

    function RefreshIcon() {
      return h('svg', {
        width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.35, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
        h('path', { d: 'M13.3 6.4A5.6 5.6 0 0 0 3 5.2' }),
        h('path', { d: 'M13.6 3.1v3.4h-3.4' }),
        h('path', { d: 'M2.7 9.6A5.6 5.6 0 0 0 13 10.8' }),
        h('path', { d: 'M2.4 12.9v-3.4h3.4' }),
      )
    }

    function StatsIcon() {
      return h('svg', {
        width: 15, height: 15, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.35, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
        h('path', { d: 'M2.2 13.4h11.6' }),
        h('path', { d: 'M3.5 11.2V8.1' }),
        h('path', { d: 'M6.8 11.2V4.3' }),
        h('path', { d: 'M10.1 11.2V6.6' }),
        h('path', { d: 'M13.4 11.2V2.9' }),
      )
    }

    function SearchIcon() {
      return h('svg', {
        width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.4, strokeLinecap: 'round', 'aria-hidden': true,
      },
        h('circle', { cx: 7, cy: 7, r: 4.4 }),
        h('path', { d: 'm10.4 10.4 2.9 2.9' }),
      )
    }

    function CloseIcon() {
      return h('svg', {
        width: 12, height: 12, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.5, strokeLinecap: 'round', 'aria-hidden': true,
      }, h('path', { d: 'm4 4 8 8M12 4l-8 8' }))
    }

    function BackIcon() {
      return h('svg', {
        width: 15, height: 15, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      }, h('path', { d: 'M9.8 3.4 5.2 8l4.6 4.6' }))
    }

    function ChevronIcon() {
      return h('svg', {
        width: 10, height: 10, viewBox: '0 0 12 12', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      }, h('path', { d: 'm4.5 2.5 3.5 3.5-3.5 3.5' }))
    }

    function FileRefGlyph() {
      return h('svg', {
        width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
        h('path', { d: 'M4 1.8h5l3 3v9.4H4z' }),
        h('path', { d: 'M9 1.8v3h3' }),
      )
    }

    function ExternalGlyph() {
      return h('svg', {
        width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
        h('path', { d: 'M6.5 3.5H3v9.5h9.5V9.8' }),
        h('path', { d: 'M9.5 3.5h3v3' }),
        h('path', { d: 'm12.5 3.5-6 6' }),
      )
    }

    function CloseGlyph() {
      return h('svg', {
        width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.5, strokeLinecap: 'round', 'aria-hidden': true,
      },
        h('path', { d: 'M4 4l8 8M12 4l-8 8' }),
      )
    }

    function ChevronDownGlyph() {
      return h('svg', {
        width: 12, height: 12, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      }, h('path', { d: 'm4 6.5 4 4 4-4' }))
    }

    function BrowseGlyph() {
      return h('svg', {
        width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.3, strokeLinecap: 'round', 'aria-hidden': true,
      }, h('circle', { cx: 7, cy: 7, r: 4.3 }), h('path', { d: 'm10.3 10.3 3 3' }))
    }

    function EditGlyph() {
      return h('svg', {
        width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.25, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
        h('path', { d: 'M11.1 2.8 13.2 4.9 5.7 12.4 2.8 13.2 3.6 10.3Z' }),
        h('path', { d: 'm9.6 4.3 2.1 2.1' }),
      )
    }

    function CodeGlyph() {
      return h('svg', {
        width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.25, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      }, h('path', { d: 'm5.4 4.6-3 3.4 3 3.4' }), h('path', { d: 'm10.6 4.6 3 3.4-3 3.4' }))
    }

    function GlobeGlyph() {
      return h('svg', {
        width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
        h('circle', { cx: 8, cy: 8, r: 5.5 }),
        h('path', { d: 'M2.5 8h11' }),
        h('path', { d: 'M8 2.5c1.7 1.8 2.6 3.6 2.6 5.5S9.7 12.2 8 13.5C6.3 12.2 5.4 10.4 5.4 8S6.3 3.8 8 2.5Z' }),
      )
    }

    function PlanGlyph() {
      return h('svg', {
        width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.3, strokeLinecap: 'round', 'aria-hidden': true,
      },
        h('path', { d: 'M5.8 3.4h7M5.8 8h7M5.8 12.6h7' }),
        h('path', { d: 'M2.9 3.4h.01M2.9 8h.01M2.9 12.6h.01' }),
      )
    }

    function QuestionGlyph() {
      return h('svg', {
        width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
        h('circle', { cx: 8, cy: 8, r: 5.5 }),
        h('path', { d: 'M6.2 6.1a1.9 1.9 0 0 1 3.7.6c0 1.3-1.9 1.6-1.9 2.9' }),
        h('path', { d: 'M8 12.1h.01' }),
      )
    }



    function BookGlyph() {
      return h('svg', {
        width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
        h('path', { d: 'M8 4.2C6.8 3.3 5.2 3 3.2 3.2v9.2c2-.2 3.6.1 4.8 1 1.2-.9 2.8-1.2 4.8-1V3.2C10.8 3 9.2 3.3 8 4.2Z' }),
        h('path', { d: 'M8 4.2v9.2' }),
      )
    }

    function ImageGlyph() {
      return h('svg', {
        width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
        h('rect', { x: 2.4, y: 3.2, width: 11.2, height: 9.6, rx: 2 }),
        h('circle', { cx: 5.8, cy: 6.4, r: 1.1 }),
        h('path', { d: 'm3.4 11.6 3.2-3.2 2.1 2.1 1.7-1.7 2.2 2.8' }),
      )
    }

    function AnnotationGlyph() {
      return h('svg', {
        width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.25, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
        h('path', { d: 'M2.8 3.2h10.4v7.2H7.1L4 13V10.4H2.8Z' }),
        h('path', { d: 'M5.4 5.9h5.2M5.4 8.1h3.4' }),
      )
    }

    function CatGlyph() {
      return h('svg', {
        width: 34, height: 34, viewBox: '0 0 36 36', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
        h('path', { d: 'M7 16.2C7 13.5 9.2 11.3 11.9 11.3h12.2C26.8 11.3 29 13.5 29 16.2v8.6c0 2.7-2.2 4.9-4.9 4.9H11.9C9.2 29.7 7 27.5 7 24.8Z' }),
        h('path', { d: 'm9 13.6-1.4-7 6.8 3.4Z' }),
        h('path', { d: 'm27 13.6 1.4-7-6.8 3.4Z' }),
        h('path', { d: 'M13 19.2h.01M23 19.2h.01' }),
        h('path', { d: 'M15 23.4c1 .9 2 1.3 3 1.3s2-.4 3-1.3' }),
      )
    }

    /** Tool glyphs keep rows scannable without copying the host icon set. */
    function ToolGlyph() {
      return h('svg', {
        width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
        h('path', { d: 'm5.4 4.2-3 3.8 3 3.8' }),
        h('path', { d: 'm10.6 4.2 3 3.8-3 3.8' }),
      )
    }

    function ThinkGlyph() {
      return h('svg', {
        width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
        h('path', { d: 'M8 2.6a4.6 4.6 0 0 0-2.6 8.4v1.6h5.2v-1.6A4.6 4.6 0 0 0 8 2.6Z' }),
        h('path', { d: 'M6.4 14.2h3.2' }),
      )
    }

    function AgentGlyph() {
      return h('svg', {
        width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
        h('circle', { cx: 8, cy: 5.2, r: 2.4 }),
        h('path', { d: 'M3.2 14c.4-2.7 2.3-4.3 4.8-4.3s4.4 1.6 4.8 4.3' }),
      )
    }

    function CompactGlyph() {
      return h('svg', {
        width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
        h('path', { d: 'M3 5.4h10M3 10.6h10' }),
        h('path', { d: 'm6.2 7.2-1.8 1.6 1.8 1.6M9.8 7.2l1.8 1.6-1.8 1.6' }),
      )
    }

    const shortDate = new Intl.DateTimeFormat(undefined, { month: 'numeric', day: 'numeric' })

    function relativeTime(ts, now, t) {
      if (typeof ts !== 'string' || ts === '') return ''
      const parsed = Date.parse(ts)
      if (!Number.isFinite(parsed)) return ''
      const minutes = Math.floor(Math.max(0, now - parsed) / 60_000)
      if (minutes < 1) return t('relative.now')
      if (minutes < 60) return t('relative.minutes', { n: minutes })
      const hours = Math.floor(minutes / 60)
      if (hours < 24) return t('relative.hours', { n: hours })
      const days = Math.floor(hours / 24)
      if (days < 7) return t('relative.days', { n: days })
      return shortDate.format(parsed)
    }

    /** Estimated session price in USD; incomplete pricing is marked with ≈. */
    function formatCost(cost) {
      if (cost === null || typeof cost !== 'object' || !Number.isFinite(cost.usd)) return null
      const value = Math.max(0, cost.usd)
      const digits = value > 0 && value < 0.01 ? 3 : 2
      return `${cost.complete === false ? '≈' : ''}$${value.toFixed(digits)}`
    }

    function formatTokens(value) {
      if (!Number.isFinite(value) || value <= 0) return '0'
      const scaled = next => (next >= 100 ? String(Math.round(next)) : String(Math.round(next * 10) / 10))
      if (value < 1000) return String(Math.round(value))
      if (value < 1_000_000) return `${scaled(value / 1000)}K`
      return `${scaled(value / 1_000_000)}M`
    }

    /** USD label for chart axes, KPIs, and tooltips. */
    function formatUsdValue(value) {
      if (!Number.isFinite(value)) return ''
      if (value === 0) return '$0.00'
      if (value < 0.005) return '<$0.01'
      if (value < 1) return '$' + value.toFixed(3)
      return '$' + value.toFixed(2)
    }

    // Categorical and heatmap colors follow WatchCat's validated stats palette.
    const SERIES_COLORS = ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300', '#9085e9', '#e66767']
    const OTHER_COLOR = '#565f89'
    const HEAT_COLORS = [
      'color-mix(in srgb,var(--dsw-alias-brand-primary) 9%,transparent)',
      'color-mix(in srgb,var(--dsw-alias-brand-primary) 26%,transparent)',
      'color-mix(in srgb,var(--dsw-alias-brand-primary) 46%,transparent)',
      'color-mix(in srgb,var(--dsw-alias-brand-primary) 68%,transparent)',
      'color-mix(in srgb,var(--dsw-alias-brand-primary) 100%,transparent)',
    ]

    function dateKeyLocal(date) {
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
    }

    function dateFromKey(key) {
      const [year, month, day] = key.split('-').map(Number)
      return new Date(year, month - 1, day)
    }

    function shortDayKey(key) {
      const date = dateFromKey(key)
      return `${date.getMonth() + 1}/${date.getDate()}`
    }

    function niceStep(max, ticks) {
      const raw = max / ticks
      const power = Math.pow(10, Math.floor(Math.log10(raw || 1)))
      for (const multiple of [1, 2, 5, 10]) if (multiple * power >= raw) return multiple * power
      return 10 * power
    }

    function modelColorMap(models, metric) {
      const map = new Map()
      let slot = 0
      const sorted = [...models].sort((left, right) => (right[metric] || 0) - (left[metric] || 0))
      for (const row of sorted) {
        const name = typeof row.model === 'string' ? row.model : ''
        if ((row[metric] || 0) > 0 && slot < SERIES_COLORS.length - 1) map.set(name, SERIES_COLORS[slot++])
        else map.set(name, OTHER_COLOR)
      }
      return map
    }

    function displayModelName(colorMap, name, t) {
      if (name === '') return t('stats.unknownModel')
      return colorMap.get(name) === OTHER_COLOR ? t('stats.other') : name
    }

    function seriesColorByName(colorMap, name, t) {
      if (name === t('stats.other')) return OTHER_COLOR
      for (const [model, color] of colorMap) {
        if (displayModelName(colorMap, model, t) === name) return color
      }
      return OTHER_COLOR
    }

    /** Track an element's content width so SVG labels keep their size. */
    function useWidth(ref) {
      const [width, setWidth] = React.useState(0)
      React.useLayoutEffect(() => {
        const element = ref.current
        if (element === null) return undefined
        const measure = () => { setWidth(element.clientWidth) }
        measure()
        if (typeof ResizeObserver !== 'function') return undefined
        const observer = new ResizeObserver(measure)
        observer.observe(element)
        return () => { observer.disconnect() }
      }, [ref])
      return width
    }

    function sourceLabel(source) {
      return SOURCE_LABELS[source] ?? (typeof source === 'string' && source !== '' ? source : 'Unknown')
    }

    function sessionTitle(session, t) {
      const title = typeof session.title === 'string' ? session.title.trim() : ''
      if (title !== '') return title
      const last = typeof session.lastMessage === 'string' ? session.lastMessage.trim() : ''
      return last !== '' ? last : t('untitled')
    }

    function failureOf(response, body) {
      return {
        status: response.status,
        message: typeof body?.error?.message === 'string' ? body.error.message : `HTTP ${response.status}`,
      }
    }

    /** Pretty-print a tool input without failing on non-JSON text. */
    function prettyInput(input) {
      if (typeof input !== 'string') {
        try {
          return JSON.stringify(input, null, 2) ?? ''
        } catch {
          return String(input)
        }
      }
      const trimmed = input.trim()
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        try {
          return JSON.stringify(JSON.parse(trimmed), null, 2)
        } catch {
          /* Recorded as text, not JSON. */
        }
      }
      return input
    }

    /** The one-line hint a collapsed tool row shows beside its name. */
    function toolHint(call) {
      const input = call?.input
      let parsed = input
      if (typeof input === 'string') {
        try {
          parsed = JSON.parse(input)
        } catch {
          parsed = null
        }
      }
      if (parsed !== null && typeof parsed === 'object') {
        for (const key of ['command', 'file_path', 'path', 'pattern', 'query', 'url', 'prompt']) {
          const value = parsed[key]
          if (typeof value === 'string' && value.trim() !== '') return value.trim().replace(/\s+/g, ' ')
        }
        if (Array.isArray(parsed.todos)) return `${parsed.todos.length} items`
      }
      const text = typeof call?.text === 'string' ? call.text : ''
      const name = typeof call?.toolName === 'string' ? call.toolName : ''
      return (name !== '' && text.startsWith(name) ? text.slice(name.length) : text).trim().replace(/\s+/g, ' ')
    }

    /** Escape a RegExp metacharacter sequence for a literal. */
    function markerPattern(marker) {
      return `^ {0,3}${marker === '~' ? '~' : '`'}{${marker === '~' ? 3 : 3},}\\s*$`
    }

    /** Whether a line starts a block that interrupts a paragraph. */
    function isBlockStartLine(line) {
      return /^ {0,3}(`{3,}|~{3,})/.test(line)
        || /^ {0,3}#{1,6}\s+/.test(line)
        || /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)
        || /^ {0,3}>/.test(line)
        || /^(\s*)([-*+]|\d+[.)])\s+/.test(line)
    }

    /** Split one markdown table row into cells. */
    function splitRow(line) {
      let value = line.trim()
      if (value.startsWith('|')) value = value.slice(1)
      if (value.endsWith('|')) value = value.slice(0, -1)
      const cells = []
      let current = ''
      for (let index = 0; index < value.length; index++) {
        const char = value[index]
        if (char === '\\' && value[index + 1] === '|') { current += '|'; index += 1; continue }
        if (char === '|') { cells.push(current.trim()); current = ''; continue }
        current += char
      }
      cells.push(current.trim())
      return cells
    }

    /** Read a table beginning at one line, or null. */
    function tableAt(lines, start) {
      if (start + 1 >= lines.length || !lines[start].includes('|')) return null
      const separator = lines[start + 1]
      if (!/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(separator)) return null
      const header = splitRow(lines[start])
      const alignments = splitRow(separator).map(cell => (cell.startsWith(':') && cell.endsWith(':') ? 'center'
        : cell.endsWith(':') ? 'right' : 'left'))
      const rows = []
      let index = start + 2
      while (index < lines.length && lines[index].trim() !== '' && lines[index].includes('|')
        && !isBlockStartLine(lines[index])) {
        rows.push(splitRow(lines[index]))
        index += 1
      }
      return { block: { kind: 'table', header, alignments, rows }, next: index }
    }

    /** Parse markdown into predictable blocks; inline markup is resolved at render. */
    function parseMarkdown(text) {
      const lines = String(text).replace(/\r\n?/g, '\n').split('\n')
      const blocks = []
      let index = 0
      while (index < lines.length) {
        const line = lines[index]
        if (line.trim() === '') { index += 1; continue }
        const fence = /^ {0,3}(`{3,}|~{3,})\s*(.*)$/.exec(line)
        if (fence) {
          const marker = fence[1]
          const language = fence[2].trim().split(/\s+/)[0] || ''
          const code = []
          index += 1
          const close = new RegExp(`^ {0,3}${marker[0]}{${marker.length},}\\s*$`)
          while (index < lines.length && !close.test(lines[index])) { code.push(lines[index]); index += 1 }
          if (index < lines.length) index += 1
          blocks.push({ kind: 'code', language, code: code.join('\n') })
          continue
        }
        const heading = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line)
        if (heading) {
          blocks.push({ kind: 'heading', level: heading[1].length, text: heading[2] })
          index += 1
          continue
        }
        if (/^ {0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
          blocks.push({ kind: 'hr' })
          index += 1
          continue
        }
        if (/^ {0,3}>/.test(line)) {
          const quote = []
          while (index < lines.length && /^ {0,3}>/.test(lines[index])) {
            quote.push(lines[index].replace(/^ {0,3}>\s?/, ''))
            index += 1
          }
          blocks.push({ kind: 'quote', text: quote.join('\n') })
          continue
        }
        if (/^(\s*)([-*+]|\d+[.)])\s+/.test(line)) {
          const items = []
          while (index < lines.length) {
            const item = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(lines[index])
            if (!item) break
            const indent = item[1].replace(/\t/g, '    ').length
            let body = item[3]
            index += 1
            while (index < lines.length && lines[index].trim() !== ''
              && !/^(\s*)([-*+]|\d+[.)])\s+/.test(lines[index]) && /^\s+/.test(lines[index])) {
              body += `\n${lines[index].trim()}`
              index += 1
            }
            items.push({ indent, ordered: /\d/.test(item[2]), text: body })
          }
          blocks.push({ kind: 'list', items })
          continue
        }
        const table = tableAt(lines, index)
        if (table !== null) { blocks.push(table.block); index = table.next; continue }
        const paragraph = []
        while (index < lines.length && lines[index].trim() !== '' && !isBlockStartLine(lines[index])) {
          paragraph.push(lines[index])
          index += 1
        }
        if (paragraph.length === 0) { paragraph.push(lines[index]); index += 1 }
        blocks.push({ kind: 'paragraph', text: paragraph.join('\n') })
      }
      return blocks
    }

    /** Find a closing emphasis marker from one opening run. */
    function emphasisEnd(text, start, marker) {
      if (text[start] === undefined || /\s/.test(text[start])) return -1
      if (marker === '_' && start > 0 && /[A-Za-z0-9]/.test(text[start - 1])) return -1
      for (let index = start; index < text.length; index++) {
        if (text[index] === '\\') { index += 1; continue }
        if (text[index] !== marker) continue
        if (index === start) continue
        if (/\s/.test(text[index - 1])) continue
        if (marker === '_' && index + 1 < text.length && /[A-Za-z0-9]/.test(text[index + 1])) continue
        if (text[index + 1] === marker) { index += 1; continue }
        return index
      }
      return -1
    }

    /** Read `[label](destination)` at one opening bracket. */
    function parseLink(text, start) {
      let depth = 0
      let index = start
      for (; index < text.length; index++) {
        const char = text[index]
        if (char === '\\') { index += 1; continue }
        if (char === '[') depth += 1
        else if (char === ']') { depth -= 1; if (depth === 0) break }
      }
      if (index >= text.length || text[index + 1] !== '(') return null
      const label = text.slice(start + 1, index)
      let parens = 0
      let end = index + 1
      for (; end < text.length; end++) {
        const char = text[end]
        if (char === '\\') { end += 1; continue }
        if (char === '(') parens += 1
        else if (char === ')') { parens -= 1; if (parens === 0) break }
      }
      if (end >= text.length) return null
      let destination = text.slice(index + 2, end).trim()
      const titled = /^(\S+)\s+["'(].*["')]$/.exec(destination)
      if (titled) destination = titled[1]
      if (destination.startsWith('<') && destination.endsWith('>')) destination = destination.slice(1, -1)
      return { label, url: destination.trim(), end: end + 1 }
    }

    /** Code-like files show the `</>` reference icon. */
    const CODE_FILE_EXT = new Set([
      '.html', '.htm', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.css', '.json',
      '.jsonl', '.xml', '.yml', '.yaml', '.toml', '.rs', '.py', '.c', '.h', '.cpp', '.hpp',
      '.go', '.java', '.sh', '.zsh', '.bash', '.rb', '.php', '.sql', '.vue', '.svelte',
      '.astro', '.lua', '.kt', '.swift',
    ])

    const IMAGE_FILE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg', '.avif'])
    const VIDEO_FILE_EXT = new Set(['.mp4', '.m4v', '.webm', '.mov', '.ogv', '.ogg'])

    /** The lowercase extension of a path or URL. */
    function extensionOf(value) {
      const base = String(value ?? '').split(/[\\/]/).pop() ?? ''
      const dot = base.lastIndexOf('.')
      return dot < 0 ? '' : base.slice(dot).toLowerCase()
    }

    /** The final segment of a path or URL. */
    function fileNameOf(value) {
      const parts = String(value ?? '').split(/[\\/]/)
      return parts[parts.length - 1] || String(value ?? '')
    }

    /** A file target for the side preview. */
    function filePreviewTarget(file) {
      return {
        kind: 'file',
        path: file,
        mode: IMAGE_FILE_EXT.has(extensionOf(file)) ? 'image' : 'text',
        title: fileNameOf(file) || file,
      }
    }

    /** Resolve one markdown link into a file or web preview target. */
    function resolvePreviewTarget(href) {
      const value = String(href ?? '').trim()
      if (value === '' || value.startsWith('#')) return null
      if (/^https?:\/\//i.test(value)) return { kind: 'url', url: value, title: value }
      if (/^(?:mailto|tel):/i.test(value)) return null
      if (value.startsWith('file://')) {
        try {
          const parsed = new URL(value)
          return filePreviewTarget(decodeURIComponent(parsed.pathname))
        } catch {
          return null
        }
      }
      if (value.startsWith('~/') || value.startsWith('/') || /^[A-Za-z]:[\\/]/.test(value)) {
        if (value.startsWith('/') && !/^\/(?:Users|tmp|var|private)\//.test(value)
          && !/\.[A-Za-z0-9]{1,8}$/.test(value)) return null
        return filePreviewTarget(value)
      }
      return null
    }

    /** A local file path from a markdown destination, when it is one. */
    function markdownFilePath(value) {
      const url = String(value ?? '')
      if (url.startsWith('file://')) {
        try { return decodeURIComponent(new URL(url).pathname) } catch { return null }
      }
      if (url.startsWith('/')) {
        try { return decodeURIComponent(url) } catch { return url }
      }
      return null
    }

    /** The kind of inline media a markdown image destination names. */
    function mediaKindOf(value) {
      const clean = String(value ?? '').split(/[?#]/)[0]
      const ext = extensionOf(clean)
      if (VIDEO_FILE_EXT.has(ext)) return 'video'
      if (IMAGE_FILE_EXT.has(ext)) return 'image'
      return null
    }

    /** The browser source for one markdown image or video destination. */
    function mediaSourceOf(value) {
      const url = String(value ?? '')
      if (/^https?:\/\//i.test(url)) return url
      const file = markdownFilePath(url)
      return file === null ? null : `/watchcat/raw?path=${encodeURIComponent(file)}`
    }

    /** Markdown image syntax that names a video renders a native player. */
    function MarkdownMedia({ url, label, t }) {
      const kind = mediaKindOf(url)
      const src = mediaSourceOf(url)
      if (kind === null || src === null) return null
      if (kind === 'video') {
        return h('span', { className: 'wc-md-media' },
          h('video', {
            className: 'wc-md-video', src, controls: true, preload: 'auto', playsInline: true,
            'aria-label': label === '' ? undefined : label,
          }))
      }
      return h('span', { className: 'wc-md-media' },
        h(ZoomableImage, { src, className: 'wc-md-imageMedia', buttonClassName: 'wc-md-imageButton', t }),
        label === '' ? null : h('span', { className: 'wc-md-mediaCaption' }, label),
      )
    }

    /** One inline file/web reference: clicking opens the side preview. */
    function LinkPreview({ link, t }) {
      const openPreview = React.useContext(PreviewContext)
      const href = typeof link.url === 'string' ? link.url : ''
      const label = link.label !== '' ? link.label : href
      const target = resolvePreviewTarget(href)
      if (target === null || openPreview === null) {
        if (/^(https?:\/\/|mailto:)/i.test(href)) {
          return h('a', {
            className: 'wc-md-link', href, target: '_blank', rel: 'noreferrer noopener',
          }, label)
        }
        return h('span', { className: 'wc-md-linkText' }, label)
      }
      const code = target.kind === 'file' && CODE_FILE_EXT.has(extensionOf(target.path))
      return h('button', {
        type: 'button', className: 'wc-refLink',
        title: target.kind === 'file' ? target.path : target.url,
        'aria-label': t('preview.open'),
        onClick: () => { openPreview(target) },
      },
        h('span', { className: 'wc-refIcon', 'aria-hidden': true },
          target.kind === 'url' ? h(GlobeGlyph) : code ? h(CodeGlyph) : h(FileRefGlyph)),
        h('span', { className: 'wc-refLabel' }, label),
      )
    }

    /** Inline links become native file/web references when a preview host is present. */
    function linkNode(link, t, key, annotations) {
      return h(LinkPreview, { key, link, t })
    }

    /** Resolve inline markdown into safe React nodes. */
    function renderInline(text, t, annotations) {
      const nodes = []
      let buffer = ''
      const flush = () => {
        if (buffer !== '') { nodes.push(buffer); buffer = '' }
      }
      let index = 0
      while (index < text.length) {
        const char = text[index]
        if (char === '\\' && index + 1 < text.length && /[\\`*_{}\[\]()#+\-.!>~|]/.test(text[index + 1])) {
          buffer += text[index + 1]
          index += 2
          continue
        }
        if (char === ':' && text.startsWith(':codex-annotation{', index)) {
          const end = text.indexOf('}', index)
          if (end !== -1) {
            const attrs = text.slice(index + ':codex-annotation{'.length, end)
            const idMatch = /id=["']([^"']*)["']/.exec(attrs)
            const indexMatch = /index=["'](\d+)["']/.exec(attrs)
            flush()
            nodes.push(h(AnnotationLink, {
              key: nodes.length,
              id: idMatch === null ? '' : idMatch[1],
              index: indexMatch === null ? 0 : Number(indexMatch[1]),
              annotations,
              t,
            }))
            index = end + 1
            continue
          }
        }
        if (char === '`') {
          const run = /^`+/.exec(text.slice(index))[0]
          const end = text.indexOf(run, index + run.length)
          if (end !== -1) {
            flush()
            nodes.push(h('code', { key: nodes.length, className: 'wc-md-inlineCode' }, text.slice(index + run.length, end)))
            index = end + run.length
            continue
          }
        }
        if (char === '!' && text[index + 1] === '[') {
          const image = parseLink(text, index + 1)
          if (image !== null) {
            flush()
            if (mediaKindOf(image.url) !== null && mediaSourceOf(image.url) !== null) {
              nodes.push(h(MarkdownMedia, { key: nodes.length, url: image.url, label: image.label, t }))
            } else {
              nodes.push(h('span', { key: nodes.length, className: 'wc-md-image' },
                `[${t('markdown.image')}] ${image.label}`))
            }
            index = image.end
            continue
          }
        }
        if (char === '[') {
          const link = parseLink(text, index)
          if (link !== null) {
            flush()
            nodes.push(linkNode(link, t, nodes.length, annotations))
            index = link.end
            continue
          }
        }
        if (char === '<') {
          const auto = /^<(https?:\/\/[^>\s]+)>/.exec(text.slice(index))
          if (auto !== null) {
            flush()
            nodes.push(linkNode({ label: auto[1], url: auto[1] }, t, nodes.length, annotations))
            index += auto[0].length
            continue
          }
        }
        if (char === '~' && text[index + 1] === '~') {
          const end = text.indexOf('~~', index + 2)
          if (end !== -1) {
            flush()
            nodes.push(h('del', { key: nodes.length }, renderInline(text.slice(index + 2, end), t, annotations)))
            index = end + 2
            continue
          }
        }
        if (char === '*' || char === '_') {
          if (text[index + 1] === char) {
            const end = text.indexOf(char + char, index + 2)
            if (end !== -1 && text[index + 2] !== ' ' && text[end - 1] !== ' ') {
              flush()
              nodes.push(h('strong', { key: nodes.length }, renderInline(text.slice(index + 2, end), t, annotations)))
              index = end + 2
              continue
            }
          }
          const end = emphasisEnd(text, index + 1, char)
          if (end !== -1) {
            flush()
            nodes.push(h('em', { key: nodes.length }, renderInline(text.slice(index + 1, end), t, annotations)))
            index = end + 1
            continue
          }
        }
        if (char === '\n') {
          flush()
          nodes.push(h('br', { key: nodes.length }))
          index += 1
          continue
        }
        buffer += char
        index += 1
      }
      flush()
      return nodes
    }

    /** Render one list, attaching deeper indentation to the preceding item. */
    function buildMarkdownList(items, t, annotations) {
      if (items.length === 0) return null
      let index = 0
      const build = indent => {
        const ordered = items[index]?.ordered === true
        const children = []
        while (index < items.length && items[index].indent >= indent) {
          if (items[index].indent > indent) {
            const nested = build(items[index].indent)
            if (children.length > 0) {
              const last = children[children.length - 1]
              children[children.length - 1] = h(last.type, { key: last.key }, last.props.children, nested)
            } else {
              children.push(nested)
            }
            continue
          }
          const item = items[index]
          index += 1
          let nested = null
          if (index < items.length && items[index].indent > indent) nested = build(items[index].indent)
          children.push(h('li', { key: `li-${children.length}` }, renderInline(item.text, t, annotations), nested))
        }
        return h(ordered ? 'ol' : 'ul', { className: 'wc-md-list' }, children)
      }
      return build(items[0].indent)
    }

    function CodeCopy({ text, t }) {
      const [copied, setCopied] = React.useState(false)
      const copy = () => {
        const clipboard = navigator.clipboard
        if (clipboard === undefined) return
        clipboard.writeText(text).then(() => {
          setCopied(true)
          setTimeout(() => { setCopied(false) }, 1200)
        }).catch(() => {})
      }
      return h('button', { type: 'button', className: 'wc-md-copy', onClick: copy },
        copied ? t('markdown.copied') : t('markdown.copy'))
    }

    /** Render one parsed block. */
    function renderBlock(block, key, t, annotations) {
      if (block.kind === 'code') {
        return h('div', { key, className: 'wc-md-code' },
          h('div', { className: 'wc-md-codeHead' },
            h('span', { className: 'wc-md-codeLang' }, block.language === '' ? t('markdown.code') : block.language),
            h(CodeCopy, { text: block.code, t }),
          ),
          h('pre', { className: 'wc-md-codeBody' }, h('code', null, block.code)),
        )
      }
      if (block.kind === 'heading') {
        return h(`h${block.level}`, { key, className: `wc-md-h wc-md-h${block.level}` }, renderInline(block.text, t, annotations))
      }
      if (block.kind === 'hr') return h('hr', { key, className: 'wc-md-hr' })
      if (block.kind === 'quote') {
        return h('blockquote', { key, className: 'wc-md-quote' }, renderInline(block.text, t, annotations))
      }
      if (block.kind === 'list') {
        return h('div', { key, className: 'wc-md-listBlock' }, buildMarkdownList(block.items, t, annotations))
      }
      if (block.kind === 'table') {
        return h('div', { key, className: 'wc-md-tableWrap' },
          h('table', { className: 'wc-md-table' },
            h('thead', null, h('tr', null, block.header.map((cell, cellIndex) => h('th', {
              key: cellIndex, style: { textAlign: block.alignments[cellIndex] ?? 'left' },
            }, renderInline(cell, t, annotations))))),
            h('tbody', null, block.rows.map((row, rowIndex) => h('tr', { key: rowIndex },
              row.map((cell, cellIndex) => h('td', {
                key: cellIndex, style: { textAlign: block.alignments[cellIndex] ?? 'left' },
              }, renderInline(cell, t, annotations)))))))
        )
      }
      return h('p', { key, className: 'wc-md-p' }, renderInline(block.text, t, annotations))
    }

    /** Assistant output rendered as markdown, memoized per text. */
    const Markdown = React.memo(function Markdown({ text, t, annotations }) {
      const blocks = React.useMemo(() => parseMarkdown(text), [text])
      return h('div', { className: 'wc-md' }, blocks.map((block, index) => renderBlock(block, index, t, annotations)))
    })

    /** The DSH-style activity category of one tool call. */
    function classifyTool(call) {
      const name = String(call?.toolName || '').toLowerCase().split(/[.:/]/).pop()
      const has = tokens => tokens.some(token => name === token || name.includes(token))
      if (has(['read_image', 'readimage', 'view_image'])) return 'readImage'
      if (has(['todo_write', 'update_plan', 'plan', 'todo'])) return 'plan'
      if (has(['ask_user', 'question'])) return 'questions'
      if (has(['web_search', 'search_web'])) return 'webSearch'
      if (has(['web_fetch', 'fetch_url', 'browse_url', 'open_url'])) return 'webFetch'
      if (has(['edit', 'patch', 'replace', 'multiedit'])) return 'edit'
      if (has(['write', 'write_file', 'create_file', 'save_file'])) return 'write'
      if (has(['read', 'read_file', 'readfile', 'view', 'cat'])) return 'read'
      if (has(['grep', 'glob', 'search', 'list_files', 'list_dir', 'find'])) return 'search'
      if (has(['run_code', 'execute_code', 'code_interpreter', 'eval'])) return 'code'
      if (has(['bash', 'shell', 'terminal', 'exec_command', 'run_command'])) return 'commands'
      if (has(['subagent', 'spawn_agent', 'agent', 'task'])) return 'subagents'
      return 'tools'
    }

    /** The activity category of one rendered work-step item. */
    function classifyItem(item) {
      if (item.type === 'thinking') return 'thinking'
      if (item.type === 'subagent') return 'subagents'
      if (item.type === 'background_task') return 'commands'
      if (item.type === 'tool') return classifyTool(item.call)
      return 'tools'
    }

    /** Compose the DSH process title from the categories present. */
    function processSummary(items, t) {
      const counts = new Map()
      const order = new Map()
      items.forEach((item, index) => {
        const kind = classifyItem(item)
        counts.set(kind, (counts.get(kind) || 0) + 1)
        if (!order.has(kind)) order.set(kind, index)
      })
      const KIND_ORDER = ['edit', 'write', 'read', 'readImage', 'search', 'commands', 'code',
        'webSearch', 'webFetch', 'subagents', 'plan', 'questions', 'thinking', 'tools']
      const rank = kind => {
        const index = KIND_ORDER.indexOf(kind)
        return index < 0 ? KIND_ORDER.length : index
      }
      let candidates = [...counts.keys()]
      if (candidates.length > 1) candidates = candidates.filter(kind => kind !== 'thinking')
      // Codex titles name at most the two most frequent activities, ordered by
      // the fixed display priority (read before commands, edit first, ...).
      candidates.sort((left, right) => (counts.get(right) - counts.get(left))
        || (order.get(left) - order.get(right)))
      const kinds = candidates.slice(0, 2)
      kinds.sort((left, right) => (rank(left) - rank(right))
        || (order.get(left) - order.get(right)))
      if (kinds.length === 0) return { title: '', activity: 'tools', count: items.length }
      const prefix = t('process.sharedPrefix')
      const strip = label => (prefix !== '' && label.startsWith(prefix) ? label.slice(prefix.length) : label)
      const continuation = label => label.charAt(0).toLowerCase() + label.slice(1)
      const labels = kinds.slice(0, 3).map(kind => t(`process.${kind}`))
      let title = labels[0]
      if (labels.length === 2) {
        title = t('process.joinTwo', { first: labels[0], second: continuation(strip(labels[1])) })
      } else if (labels.length > 2) {
        title = [labels[0], ...labels.slice(1).map(label => continuation(strip(label)))].join(t('process.separator'))
      }
      if (kinds.length > 3) title = t('process.more', { title })
      return { title, activity: kinds[0], count: items.length }
    }

    /** The category glyph shown at rest; the chevron replaces it on hover. */
    function ActivityGlyph({ kind }) {
      if (kind === 'thinking') return h(ThinkGlyph)
      if (kind === 'read') return h(BookGlyph)
      if (kind === 'readImage') return h(ImageGlyph)
      if (kind === 'search') return h(BrowseGlyph)
      if (kind === 'edit' || kind === 'write') return h(EditGlyph)
      if (kind === 'commands' || kind === 'code') return h(CodeGlyph)
      if (kind === 'webSearch' || kind === 'webFetch') return h(GlobeGlyph)
      if (kind === 'subagents') return h(AgentGlyph)
      if (kind === 'plan') return h(PlanGlyph)
      if (kind === 'questions') return h(QuestionGlyph)
      return h(ToolGlyph)
    }

    /** Work steps folded under one DSH-style process row. */
    function ProcessGroup({ items, t, annotations }) {
      const gallery = []
      let imageOnly = items.length > 0
      for (const item of items) {
        if (item.type !== 'tool' || classifyItem(item) !== 'readImage') { imageOnly = false; break }
        for (const url of imagesOf(item)) if (!gallery.includes(url)) gallery.push(url)
      }
      const imageGroup = imageOnly && gallery.length > 0
      const [open, setOpen] = React.useState(imageGroup)
      const bodyId = React.useId()
      const summary = imageGroup
        ? { title: t('tool.imageViewMany', { count: gallery.length }), activity: 'readImage', count: items.length }
        : processSummary(items, t)
      return h('div', { className: 'wc-process wc-workBlock' },
        h('button', {
          type: 'button', className: 'wc-processHead', 'aria-expanded': open,
          'aria-controls': open ? bodyId : undefined,
          title: t('process.count', { count: summary.count }),
          onClick: () => { setOpen(value => !value) },
        },
          h('span', { className: 'wc-processLeading', 'aria-hidden': true },
            h('span', { className: 'wc-processIcon' }, h(ActivityGlyph, { kind: summary.activity }))),
          h('span', { className: 'wc-processLabel' }, summary.title),
          h('span', { className: 'wc-processTrailing' }, h(ChevronDownGlyph)),
        ),
        open
          ? h('div', { id: bodyId, className: 'wc-processBody' },
              imageGroup
                ? h('div', { className: 'wc-imageGallery' },
                    gallery.map((url, index) => h(ZoomableImage, {
                      key: index, src: url, className: 'wc-imageThumb',
                      buttonClassName: 'wc-galleryImageButton', t,
                    })))
                : items.map((item, index) => h(MessageItem, { key: index, item, t, annotations })))
          : null,
      )
    }

    function LongText({ text, mono, max, t }) {
      const [expanded, setExpanded] = React.useState(false)
      const value = typeof text === 'string' ? text : ''
      const limit = typeof max === 'number' && max > 0 ? max : 20_000
      const long = value.length > limit
      const shown = long && !expanded ? value.slice(0, limit) : value
      if (shown === '') return null
      return h(
        'div',
        null,
        mono === true ? h('pre', { className: 'wc-pre' }, shown) : h('div', null, shown),
        long ? h('button', {
          type: 'button', className: 'wc-linkBtn',
          onClick: () => { setExpanded(previous => !previous) },
        }, expanded ? t('text.less') : t('text.more', { count: value.length - limit })) : null,
      )
    }

    /** One collapsible row with a leading glyph, matching the host's disclosure rows. */
    function Disclosure({ glyph, label, hint, error, children, defaultOpen }) {
      return h(
        'details',
        { className: error ? 'wc-disclosure wc-discError' : 'wc-disclosure', open: defaultOpen === true ? true : undefined },
        h('summary', null,
          h('span', { className: 'wc-discGlyph' }, glyph),
          h('span', { className: 'wc-discLabel' }, label),
          hint ? h('span', { className: 'wc-discHint' }, hint) : null,
        ),
        children ? h('div', { className: 'wc-discBody' }, children) : null,
      )
    }

    /** Pair each tool call with its result by call id, and merge prose runs. */
    function buildItems(messages) {
      const resultsByCall = new Map()
      for (const message of messages) {
        if (message.role === 'tool_result' && message.callId) resultsByCall.set(message.callId, message)
      }
      const consumed = new Set()
      const items = []
      let pendingAssistant = null
      for (const message of messages) {
        if (message.role === 'tool_use') {
          const result = message.callId ? resultsByCall.get(message.callId) ?? null : null
          if (result !== null) consumed.add(result)
          pendingAssistant = null
          items.push({ type: 'tool', call: message, result })
          continue
        }
        if (message.role === 'tool_result') {
          pendingAssistant = null
          if (consumed.has(message)) continue
          items.push({ type: 'tool', call: null, result: message })
          continue
        }
        if (message.role === 'assistant' && typeof message.text === 'string' && message.text.trim() !== '') {
          if (pendingAssistant === null) {
            pendingAssistant = { role: 'assistant', text: message.text, ts: message.ts }
            items.push({ type: 'assistant', message: pendingAssistant })
          } else {
            pendingAssistant.text += `\n\n${message.text}`
          }
          continue
        }
        pendingAssistant = null
        items.push({ type: message.role, message })
      }
      // Fold consecutive work steps into the host conversation's process row.
      // Assistant prose, users, and compaction bound a group; an image run forms
      // its own group so it can render as a gallery.
      const grouped = []
      const isImage = item => item.type === 'tool' && classifyItem(item) === 'readImage'
      for (const item of items) {
        if (item.type === 'tool' || item.type === 'thinking'
          || item.type === 'subagent' || item.type === 'background_task') {
          const previous = grouped[grouped.length - 1]
          if (previous !== undefined && previous.type === 'process') {
            const previousImages = previous.items.every(member => isImage(member))
            if (previousImages !== isImage(item)) {
              grouped.push({ type: 'process', items: [item] })
            } else {
              previous.items.push(item)
            }
          } else {
            grouped.push({ type: 'process', items: [item] })
          }
          continue
        }
        grouped.push(item)
      }
      return grouped
    }

    /** Parse one tool call's JSON arguments; null for raw or invalid input. */
    function parseToolInput(call) {
      if (call === null || call === undefined) return null
      const raw = call.input
      if (raw !== null && typeof raw === 'object') return raw
      if (typeof raw !== 'string') return null
      try {
        const parsed = JSON.parse(raw)
        return parsed !== null && typeof parsed === 'object' ? parsed : null
      } catch {
        return null
      }
    }

    /** The first non-empty string among candidate values. */
    function firstString(...values) {
      for (const value of values) {
        if (typeof value === 'string' && value.trim() !== '') return value
      }
      return null
    }

    /** The file a file tool names. */
    function toolFilePath(args) {
      return args === null ? null : firstString(args.file_path, args.path, args.file, args.filename, args.target_file)
    }

    /** The command a shell tool runs. */
    function toolCommand(args) {
      return args === null ? null : firstString(args.command, args.cmd)
    }

    /** The query, pattern, or URL a search or web tool carries. */
    function toolQueryText(args) {
      if (args === null) return null
      const single = firstString(args.query, args.pattern, args.url)
      if (single !== null) return single
      return Array.isArray(args.queries) ? firstString(args.queries.join(', ')) : null
    }

    /** The text one tool result carries. */
    function resultOutput(result) {
      if (result === null || result === undefined) return ''
      const value = result.output === undefined ? result.text : result.output
      if (typeof value === 'string') return value
      if (value === undefined) return ''
      try {
        return JSON.stringify(value, null, 2)
      } catch {
        return String(value)
      }
    }

    /** The first line of a value, clipped for a summary row. */
    function firstLineOf(value, max = 160) {
      const line = String(value ?? '').split('\n')[0].trim()
      return line.length > max ? `${line.slice(0, max)}…` : line
    }

    /** Native tool row title for one activity category. */
    function toolTitleText(kind, rawName, t) {
      if (kind === 'commands') return t('tool.bash')
      if (kind === 'read') return t('tool.read')
      if (kind === 'readImage') return t('tool.readImage')
      if (kind === 'edit') return t('tool.edit')
      if (kind === 'write') return t('tool.write')
      if (kind === 'search') return /glob/i.test(String(rawName || '')) ? t('tool.glob') : t('tool.search')
      if (kind === 'webSearch') return t('tool.webSearch')
      if (kind === 'webFetch') return t('tool.webFetch')
      if (kind === 'plan') return t('tool.todo')
      if (kind === 'questions') return t('tool.question')
      if (kind === 'subagents') return t('tool.subagent')
      if (kind === 'code') return t('tool.code')
      return firstString(rawName) ?? t('tool.generic')
    }

    /** The one-line detail the native row shows beside its title. */
    function toolHintText(kind, args, call, t) {
      if (kind === 'commands') {
        return firstLineOf(toolCommand(args) ?? args?.description ?? (call?.text ?? ''))
      }
      if (kind === 'read' || kind === 'readImage') {
        return firstLineOf(toolFilePath(args) ?? args?.url ?? '')
      }
      if (kind === 'edit' || kind === 'write') {
        return firstLineOf(toolFilePath(args) ?? '')
      }
      if (kind === 'search' || kind === 'webSearch' || kind === 'webFetch') {
        return firstLineOf(toolQueryText(args) ?? '')
      }
      if (kind === 'plan') {
        const entries = todoEntries(args)
        if (entries.length === 0) return ''
        const done = entries.filter(entry => entry.status === 'completed').length
        return t('tool.todoProgress', { done, total: entries.length })
      }
      if (kind === 'questions') {
        return firstLineOf(questionEntries(args)[0]?.question ?? '')
      }
      if (kind === 'subagents') {
        return firstLineOf(args?.description ?? args?.task ?? args?.prompt ?? '')
      }
      return firstLineOf(toolHint(call))
    }

    /** Normalize the to-do list a plan tool carries. */
    function todoEntries(args) {
      if (args === null) return []
      const list = Array.isArray(args.todos) ? args.todos
        : Array.isArray(args.items) ? args.items
          : Array.isArray(args.plan) ? args.plan : null
      if (!Array.isArray(list)) return []
      const normalizeStatus = status => {
        if (status === 'completed' || status === 'done') return 'completed'
        if (status === 'in_progress' || status === 'in-progress' || status === 'active') return 'in_progress'
        return 'pending'
      }
      return list.map(item => {
        if (typeof item === 'string') return { text: item, status: 'pending' }
        if (item === null || typeof item !== 'object') return null
        const text = firstString(item.content, item.text, item.title, item.step)
        if (text === null) return null
        const status = typeof item.status === 'string'
          ? normalizeStatus(item.status)
          : item.completed === true ? 'completed' : 'pending'
        return { text, status }
      }).filter(Boolean)
    }

    /** Normalize the questions an ask tool carries. */
    function questionEntries(args) {
      if (args === null) return []
      const list = Array.isArray(args.questions) ? args.questions : null
      if (list !== null) {
        return list.map(entry => {
          if (entry === null || typeof entry !== 'object') return null
          const question = firstString(entry.question, entry.prompt, entry.header)
          if (question === null) return null
          const options = Array.isArray(entry.options)
            ? entry.options.map(option => (typeof option === 'string' ? option : firstString(option?.label, option?.text)))
              .filter(Boolean) : []
          return { question, options }
        }).filter(Boolean)
      }
      const question = firstString(args.question, args.prompt, args.message)
      return question === null ? [] : [{ question, options: [] }]
    }

    /** Diff between an old and a new snippet: every removed then every added line. */
    function diffFromText(oldText, newText) {
      const lines = []
      let added = 0
      let removed = 0
      for (const line of String(oldText ?? '').split('\n')) {
        if (oldText === '' || oldText === null) break
        lines.push({ kind: 'del', text: line })
        removed += 1
      }
      for (const line of String(newText ?? '').split('\n')) {
        if (newText === '' || newText === null) break
        lines.push({ kind: 'add', text: line })
        added += 1
      }
      return { lines, added, removed }
    }

    /** Parse a unified patch into colored lines. */
    function parsePatchText(text) {
      const lines = []
      let added = 0
      let removed = 0
      for (const line of String(text ?? '').split('\n')) {
        if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('*** ') || line.startsWith('@@')) {
          lines.push({ kind: 'hunk', text: line })
          continue
        }
        if (line.startsWith('+')) {
          lines.push({ kind: 'add', text: line.slice(1) })
          added += 1
          continue
        }
        if (line.startsWith('-')) {
          lines.push({ kind: 'del', text: line.slice(1) })
          removed += 1
          continue
        }
        lines.push({ kind: 'ctx', text: line })
      }
      return added > 0 || removed > 0 ? { lines, added, removed } : null
    }

    /** The first path a raw patch names. */
    function patchPath(text) {
      const match = /^\*\*\* (?:Update|Add|Delete) File: (.+)$/m.exec(String(text ?? ''))
        ?? /^\+\+\+ b\/(.+)$/m.exec(String(text ?? ''))
      return match ? match[1].trim() : null
    }

    /** Build the diff a file-mutation call represents, when the arguments carry one. */
    function buildToolDiff(kind, args, call) {
      const raw = typeof call?.input === 'string' ? call.input : ''
      if (kind === 'write') {
        const content = args === null ? null : firstString(args.content, args.file_text, args.text)
        return content === null ? null : diffFromText('', content)
      }
      if (kind !== 'edit') return null
      if (args !== null && Array.isArray(args.edits)) {
        const lines = []
        let added = 0
        let removed = 0
        for (const edit of args.edits) {
          if (edit === null || typeof edit !== 'object') continue
          const oldText = firstString(edit.oldText, edit.old_string, edit.old_str)
          const newText = firstString(edit.newText, edit.new_string, edit.new_str)
          if (oldText === null || newText === null) continue
          const diff = diffFromText(oldText, newText)
          lines.push(...diff.lines)
          added += diff.added
          removed += diff.removed
        }
        return lines.length === 0 ? null : { lines, added, removed }
      }
      const oldText = args === null ? null : firstString(args.old_string, args.oldText, args.old_str)
      const newText = args === null ? null : firstString(args.new_string, args.newText, args.new_str)
      if (oldText !== null || newText !== null) return diffFromText(oldText ?? '', newText ?? '')
      const patch = args === null ? raw : firstString(args.input, args.patch, args.text, raw) ?? ''
      return patch === '' ? null : parsePatchText(patch)
    }

    /** Native IN/OUT fallback for tools without a specialized card. */
    function GenericToolBody({ call, output, error, t }) {
      const input = call === null || call === undefined
        ? ''
        : prettyInput(call.input === undefined ? call.text : call.input)
      return h('div', { className: 'wc-ioCard' },
        input.trim() === '' ? null : h('div', { className: 'wc-ioSection' },
          h('span', { className: 'wc-ioLabel' }, t('tool.input')),
          h('pre', { className: 'wc-ioText' }, input),
        ),
        h('div', { className: error ? 'wc-ioSection wc-ioError' : 'wc-ioSection' },
          h('span', { className: 'wc-ioLabel' }, t('tool.output')),
          h('pre', { className: 'wc-ioText' }, output.trim() === '' ? t('tool.noResult') : output),
        ),
      )
    }

    function DiffCard({ diff, path, error, t }) {
      const stats = `${diff.added > 0 ? `+${diff.added}` : ''}${diff.added > 0 && diff.removed > 0 ? ' ' : ''}${diff.removed > 0 ? `−${diff.removed}` : ''}`
      return h('div', { className: error ? 'wc-diff wc-termError' : 'wc-diff' },
        path === null ? null : h('div', { className: 'wc-diffHead' },
          h('span', { className: 'wc-diffPath', title: path }, path),
          stats === '' ? null : h('span', { className: 'wc-diffStat' }, stats),
        ),
        h('div', { className: 'wc-diffBody' },
          diff.lines.map((line, index) => h('div', {
            key: index, className: 'wc-diffLine', 'data-kind': line.kind,
          }, line.kind === 'add' ? `+ ${line.text}` : line.kind === 'del' ? `- ${line.text}` : line.text)),
        ),
      )
    }

    function TodoCard({ entries, output, t }) {
      return h('div', { className: 'wc-todo' },
        h('ul', { className: 'wc-todoList' },
          entries.map((entry, index) => h('li', {
            key: index, className: 'wc-todoItem', 'data-status': entry.status,
          },
            h('span', { className: 'wc-todoMark', 'aria-hidden': true },
              entry.status === 'completed' ? '✓' : entry.status === 'in_progress' ? '◐' : '○'),
            h('span', { className: 'wc-todoText' }, entry.text),
          )),
        ),
        output === '' ? null : h('pre', { className: 'wc-resultBody' }, output),
      )
    }

    function QuestionCard({ entries, output, t }) {
      return h('div', { className: 'wc-question' },
        entries.map((entry, index) => h('div', { key: index, className: 'wc-questionItem' },
          h('div', { className: 'wc-questionText' }, entry.question),
          entry.options.length === 0 ? null : h('ul', { className: 'wc-options' },
            entry.options.map((option, optionIndex) => h('li', { key: optionIndex }, option)),
          ),
        )),
        output === '' ? null : h('div', { className: 'wc-answer' },
          h('span', { className: 'wc-answerLabel' }, t('tool.answer')),
          h('span', { className: 'wc-answerText' }, output),
        ),
      )
    }


    /** The last path segment, for a one-line tool row. */
    function baseName(path) {
      const parts = String(path ?? '').split(/[\\/]/)
      return parts[parts.length - 1] || String(path ?? '')
    }

    /** Image data URLs one tool row can show. */
    function imagesOf(item) {
      const list = []
      for (const source of [item?.call?.images, item?.result?.images]) {
        if (!Array.isArray(source)) continue
        for (const url of source) {
          if (typeof url === 'string' && /^data:image\//.test(url) && !list.includes(url)) list.push(url)
        }
      }
      return list
    }

    /** Native one-line text for a tool row, matching the host conversation's tool cards. */
    function toolRowView(kind, rawName, args, call, result, t) {
      if (kind === 'commands') {
        const command = toolCommand(args) ?? firstString(call?.input) ?? ''
        if (result?.isError === true) {
          return { label: `${t('tool.commandFailed')} (${firstLineOf(command, 160)})`, hint: '', mono: true }
        }
        return { label: firstLineOf(command, 200) || t('tool.bash'), hint: '', mono: true }
      }
      if (kind === 'read') {
        const path = toolFilePath(args) ?? (args === null ? null : firstString(args.url))
        return { label: path === null ? t('tool.read') : t('tool.readFile', { name: baseName(path) }), hint: '' }
      }
      if (kind === 'readImage') {
        const path = toolFilePath(args)
        return { label: path === null ? t('tool.readImage') : t('tool.imageView', { name: baseName(path) }), hint: '' }
      }
      if (kind === 'search') {
        const query = toolQueryText(args) ?? ''
        const path = args === null ? null : firstString(args.path, args.file_path, args.file, args.dir)
        if (query !== '') {
          return {
            label: path === null
              ? t('tool.searchQuery', { query: firstLineOf(query, 100) })
              : t('tool.searchIn', { name: baseName(path), query: firstLineOf(query, 100) }),
            hint: '',
          }
        }
        return { label: t('tool.search'), hint: '' }
      }
      return { label: toolTitleText(kind, rawName, t), hint: toolHintText(kind, args, call, t) }
    }

    /** The native card one tool call expands into. */
    function ToolBody({ kind, args, call, result, output, error, t }) {
      if (kind === 'commands') {
        const command = toolCommand(args) ?? (typeof call?.input === 'string' ? call.input : '')
        if (command !== '') {
          return h('div', { className: error ? 'wc-term wc-termError' : 'wc-term' },
            h('div', { className: 'wc-termHead' },
              h('span', { className: 'wc-termPrompt', 'aria-hidden': true }, '$'),
              h('pre', { className: 'wc-termCmd' }, command),
            ),
            h('pre', { className: 'wc-termOut' }, output === '' ? t('tool.noResult') : output),
          )
        }
      }
      if (kind === 'read' || kind === 'readImage') {
        const images = imagesOf({ call, result })
        if (images.length > 0) {
          return h('div', { className: 'wc-imageGallery' },
            images.map((url, index) => h(ZoomableImage, {
              key: index, src: url, className: 'wc-imageThumb',
              buttonClassName: 'wc-galleryImageButton', t,
            })))
        }
        const path = toolFilePath(args) ?? (args === null ? null : firstString(args.url))
        return h('div', { className: 'wc-file' },
          path === null ? null : h('div', { className: 'wc-fileHead', title: path }, path),
          h('pre', { className: 'wc-fileBody' },
            kind === 'readImage' && output === '' ? t('tool.imageOmitted') : output === '' ? t('tool.noResult') : output),
        )
      }
      if (kind === 'edit' || kind === 'write') {
        const diff = buildToolDiff(kind, args, call)
        if (diff !== null) {
          const path = toolFilePath(args) ?? (args === null && typeof call?.input === 'string' ? patchPath(call.input) : null)
          return h(DiffCard, { diff, path, error, t })
        }
      }
      if (kind === 'search' || kind === 'webSearch' || kind === 'webFetch') {
        const header = toolQueryText(args)
        return h('div', { className: 'wc-result' },
          header === null ? null : h('div', { className: 'wc-resultHead', title: header }, header),
          h('pre', { className: 'wc-resultBody' }, output === '' ? t('tool.noResult') : output),
        )
      }
      if (kind === 'plan') {
        const entries = todoEntries(args)
        if (entries.length > 0) return h(TodoCard, { entries, output, t })
      }
      if (kind === 'questions') {
        const entries = questionEntries(args)
        if (entries.length > 0) return h(QuestionCard, { entries, output, t })
      }
      return h(GenericToolBody, { call, output, error, t })
    }

    /** One tool call, titled and expanded in the host conversation's native formats. */
    function ToolItem({ call, result, t }) {
      const rawName = call?.toolName || result?.toolName || ''
      const kind = rawName === '' ? 'tools' : classifyTool(call ?? { toolName: rawName, input: '' })
      const args = parseToolInput(call)
      const output = resultOutput(result)
      const error = result?.isError === true
      const diff = (kind === 'edit' || kind === 'write') ? buildToolDiff(kind, args, call) : null
      const view = toolRowView(kind, rawName, args, call, result, t)
      const stat = diff === null || (diff.added === 0 && diff.removed === 0) ? ''
        : `${diff.added > 0 ? `+${diff.added}` : ''}${diff.added > 0 && diff.removed > 0 ? ' ' : ''}${diff.removed > 0 ? `−${diff.removed}` : ''}`
      const labelClass = view.mono === true
        ? 'wc-discLabel wc-discMono wc-discLabelFill'
        : view.hint === '' ? 'wc-discLabel wc-discLabelFill' : 'wc-discLabel'
      return h('div', { className: 'wc-msg' },
        h('details', { className: error ? 'wc-disclosure wc-discError' : 'wc-disclosure' },
          h('summary', null,
            h('span', { className: 'wc-discGlyphToggle' },
              h('span', { className: 'wc-discIcon' }, h(ActivityGlyph, { kind })),
              h('span', { className: 'wc-discChevron' }, h(ChevronDownGlyph)),
            ),
            h('span', { className: labelClass }, view.label),
            view.hint === '' ? null : h('span', { className: 'wc-discHint' }, view.hint),
            stat === '' ? null : h('span', { className: 'wc-toolStat' }, stat),
          ),
          h('div', { className: 'wc-discBody' },
            h(ToolBody, { kind, args, call, result, output, error, t })),
        ),
      )
    }

    function ThinkingItem({ message, t }) {
      const text = typeof message.text === 'string' ? message.text : ''
      if (text.trim() === '') return null
      const hint = text.trim().split('\n')[0].slice(0, 120)
      return h(
        'div',
        { className: 'wc-msg' },
        h(Disclosure, { glyph: h(ThinkGlyph), label: t('role.thinking'), hint },
          h(LongText, { text, mono: true, max: 12_000, t }),
        ),
      )
    }

    function CompactionItem({ message, t }) {
      const before = Number.isFinite(message.beforeTokens) ? formatTokens(message.beforeTokens) : null
      const after = Number.isFinite(message.afterTokens) ? formatTokens(message.afterTokens) : null
      const hint = before !== null || after !== null
        ? t('compaction.tokens', { before: before ?? '?', after: after ?? '?' })
        : ''
      return h(
        'div',
        { className: 'wc-msg wc-compaction' },
        h(Disclosure, { glyph: h(CompactGlyph), label: t('role.compaction'), hint },
          message.summary ? h(LongText, { text: message.summary, mono: true, max: 12_000, t }) : null,
        ),
      )
    }

    function EventItem({ message, t, label, glyph }) {
      const event = typeof message.event === 'string' ? message.event : ''
      const eventLabel = event === 'started' ? t('event.started')
        : event === 'completed' ? t('event.completed')
          : event === 'failed' ? t('event.failed')
            : event === 'running' ? t('event.running') : event
      const title = typeof message.title === 'string' && message.title !== '' ? message.title : ''
      const body = typeof message.text === 'string' ? message.text : ''
      const detailText = title !== '' ? title : body
      const output = typeof message.output === 'string' ? message.output : ''
      const command = typeof message.command === 'string' ? message.command : ''
      return h(
        'div',
        { className: 'wc-msg' },
        h('div', { className: 'wc-eventRow' },
          h('span', { className: 'wc-discGlyph' }, glyph),
          h('span', { className: 'wc-eventTag' }, label),
          eventLabel ? h('span', { className: 'wc-eventTag' }, eventLabel) : null,
          detailText !== ''
            ? h('details', null,
                h('summary', { className: 'wc-eventBody' }, detailText),
                command !== '' || output !== '' ? h('div', { className: 'wc-discBody' },
                  h('pre', { className: 'wc-pre' }, [command, output].filter(Boolean).join('\n')),
                ) : null,
              )
            : h('span', { className: 'wc-eventBody' }, command || body),
        ),
      )
    }

    /**
     * Recognize the annotation submission Codex records as one user message:
     * an instruction preamble, `<response-annotations>` JSON, and the request.
     * @param text - the user message text.
     * @returns the annotations and request, or null.
     */
    function parseAnnotationMessage(text) {
      if (typeof text !== 'string' || !text.includes('<response-annotations>')) return null
      const openTag = '<response-annotations>'
      const closeTag = '</response-annotations>'
      const open = text.indexOf(openTag)
      const close = text.indexOf(closeTag, open + openTag.length)
      if (open < 0 || close < 0) return null
      let parsed
      try {
        parsed = JSON.parse(text.slice(open + openTag.length, close).trim())
      } catch {
        return null
      }
      if (!Array.isArray(parsed)) return null
      const items = parsed
        .filter(item => item !== null && typeof item === 'object'
          && (typeof item.text === 'string' || typeof item.annotation === 'string'))
        .map(item => ({
          id: typeof item.id === 'string' ? item.id : '',
          text: typeof item.text === 'string' ? item.text : '',
          annotation: typeof item.annotation === 'string' ? item.annotation : '',
        }))
      if (items.length === 0) return null
      const after = text.slice(close + closeTag.length)
      const requestMatch = /##\s*My request:\s*([\s\S]*)$/.exec(after)
      return { items, request: requestMatch ? requestMatch[1].trim() : '' }
    }

    /** Strip the annotation preamble when its JSON could not be read. */
    function annotationRequestText(text) {
      if (typeof text !== 'string') return ''
      const closeTag = '</response-annotations>'
      const close = text.indexOf(closeTag)
      if (close < 0) return text
      const after = text.slice(close + closeTag.length)
      const requestMatch = /##\s*My request:\s*([\s\S]*)$/.exec(after)
      return requestMatch ? requestMatch[1].trim() : after.trim()
    }

    /** All annotations present in the loaded user messages, keyed for inline markers. */
    function collectAnnotations(messages) {
      const list = []
      for (const message of messages) {
        if (message.role !== 'user' || typeof message.text !== 'string') continue
        const parsed = parseAnnotationMessage(message.text)
        if (parsed === null) continue
        parsed.items.forEach((item, index) => {
          list.push({ id: item.id, index: index + 1, text: item.text, annotation: item.annotation })
        })
      }
      return list
    }

    /** Resolve the annotation a `:codex-annotation` marker names. */
    function findAnnotation(annotations, id, index) {
      if (!Array.isArray(annotations) || annotations.length === 0) return null
      if (typeof id === 'string' && id !== '') {
        const byId = annotations.find(entry => entry.id === id)
        if (byId !== undefined) return byId
      }
      if (index > 0 && index <= annotations.length) {
        return annotations.find(entry => entry.index === index) ?? annotations[index - 1]
      }
      return null
    }

    /** Inline "annotation N" link whose hover/focus shows the selected text and comment. */
    function AnnotationLink({ id, index, annotations, t }) {
      const data = findAnnotation(annotations, id, index)
      const [open, setOpen] = React.useState(false)
      const [position, setPosition] = React.useState(null)
      const anchorRef = React.useRef(null)
      const panelRef = React.useRef(null)
      const hideTimer = React.useRef(null)
      const cancelHide = () => {
        if (hideTimer.current !== null) {
          clearTimeout(hideTimer.current)
          hideTimer.current = null
        }
      }
      const show = () => { cancelHide(); setOpen(true) }
      const hideSoon = () => {
        cancelHide()
        hideTimer.current = setTimeout(() => { setOpen(false) }, 120)
      }
      React.useEffect(() => () => { cancelHide() }, [])
      React.useEffect(() => {
        if (!open) {
          setPosition(null)
          return undefined
        }
        const measure = () => {
          const element = anchorRef.current
          if (element === null) return
          const rect = element.getBoundingClientRect()
          const width = Math.min(420, window.innerWidth - 24)
          const left = Math.min(Math.max(12, rect.left), Math.max(12, window.innerWidth - width - 12))
          const flip = rect.bottom + 260 > window.innerHeight && rect.top > 280
          setPosition(flip
            ? { left, bottom: window.innerHeight - rect.top + 6, width }
            : { left, top: rect.bottom + 6, width })
        }
        measure()
        window.addEventListener('resize', measure)
        window.addEventListener('scroll', measure, true)
        return () => {
          window.removeEventListener('resize', measure)
          window.removeEventListener('scroll', measure, true)
        }
      }, [open])
      React.useEffect(() => {
        if (!open) return undefined
        const onKeyDown = event => { if (event.key === 'Escape') setOpen(false) }
        const onPointerDown = event => {
          if (!(event.target instanceof Node)) return
          if (anchorRef.current?.contains(event.target) === true) return
          if (panelRef.current?.contains(event.target) === true) return
          setOpen(false)
        }
        document.addEventListener('keydown', onKeyDown)
        document.addEventListener('pointerdown', onPointerDown, true)
        return () => {
          document.removeEventListener('keydown', onKeyDown)
          document.removeEventListener('pointerdown', onPointerDown, true)
        }
      }, [open])
      const label = t('annotation.link', { index: data?.index ?? index })
      return h('span', { className: 'wc-annotationLinkWrap' },
        h('button', {
          ref: anchorRef, type: 'button', className: 'wc-annotationLink',
          'aria-haspopup': 'dialog', 'aria-expanded': open,
          onMouseEnter: show, onMouseLeave: hideSoon,
          onFocus: show, onBlur: hideSoon,
          onClick: () => { show() },
        }, label),
        open && position !== null && data !== null
          ? createPortal(h('div', {
              ref: panelRef, role: 'dialog', className: 'wc-annotationPopover',
              style: position.top !== undefined
                ? { left: `${position.left}px`, top: `${position.top}px`, width: `${position.width}px` }
                : { left: `${position.left}px`, bottom: `${position.bottom}px`, width: `${position.width}px` },
              onMouseEnter: show, onMouseLeave: hideSoon,
            },
              h('div', { className: 'wc-annotationBlock' },
                h('div', { className: 'wc-annotationLabel' }, t('annotation.selected')),
                h('div', { className: 'wc-annotationQuote' }, data.text),
              ),
              data.annotation === '' ? null : h('div', { className: 'wc-annotationBlock' },
                h('div', { className: 'wc-annotationLabel' }, t('annotation.comment')),
                h('div', { className: 'wc-annotationComment' }, data.annotation),
              ),
            ), document.body)
          : null,
      )
    }

    /** A Codex review submission: selected text, comments, and the count. */
    function AnnotationMessage({ data, t }) {
      const count = data.items.length
      const request = data.request.trim()
      const [open, setOpen] = React.useState(false)
      const [position, setPosition] = React.useState(null)
      const anchorRef = React.useRef(null)
      const panelRef = React.useRef(null)
      const hideTimer = React.useRef(null)
      const cancelHide = () => {
        if (hideTimer.current !== null) {
          clearTimeout(hideTimer.current)
          hideTimer.current = null
        }
      }
      const show = () => { cancelHide(); setOpen(true) }
      const hideSoon = () => {
        cancelHide()
        hideTimer.current = setTimeout(() => { setOpen(false) }, 120)
      }
      React.useEffect(() => () => { cancelHide() }, [])
      React.useEffect(() => {
        if (!open) {
          setPosition(null)
          return undefined
        }
        const measure = () => {
          const element = anchorRef.current
          if (element === null) return
          const rect = element.getBoundingClientRect()
          const width = Math.min(720, window.innerWidth - 32)
          const left = Math.min(Math.max(12, rect.left + rect.width / 2 - width / 2),
            Math.max(12, window.innerWidth - width - 12))
          setPosition({
            left,
            bottom: Math.max(12, window.innerHeight - rect.top + 8),
            width,
            maxHeight: Math.max(120, rect.top - 16),
          })
        }
        measure()
        window.addEventListener('resize', measure)
        window.addEventListener('scroll', measure, true)
        return () => {
          window.removeEventListener('resize', measure)
          window.removeEventListener('scroll', measure, true)
        }
      }, [open])
      React.useEffect(() => {
        if (!open) return undefined
        const onKeyDown = event => { if (event.key === 'Escape') setOpen(false) }
        const onPointerDown = event => {
          if (!(event.target instanceof Node)) return
          if (anchorRef.current?.contains(event.target) === true) return
          if (panelRef.current?.contains(event.target) === true) return
          setOpen(false)
        }
        document.addEventListener('keydown', onKeyDown)
        document.addEventListener('pointerdown', onPointerDown, true)
        return () => {
          document.removeEventListener('keydown', onKeyDown)
          document.removeEventListener('pointerdown', onPointerDown, true)
        }
      }, [open])
      const card = open && position !== null
        ? createPortal(h('div', {
            ref: panelRef, role: 'dialog', className: 'wc-annotationCard wc-annotationCardFloat',
            style: {
              left: `${position.left}px`, bottom: `${position.bottom}px`,
              width: `${position.width}px`, maxHeight: `${position.maxHeight}px`,
            },
            onMouseEnter: show, onMouseLeave: hideSoon,
          },
            data.items.map((item, index) => h('div', { key: index, className: 'wc-annotationItem' },
              h('span', { className: 'wc-annotationIndex', 'aria-hidden': true }, `${index + 1}.`),
              h('div', { className: 'wc-annotationBody' },
                item.text === '' ? null : h('div', { className: 'wc-annotationBlock' },
                  h('div', { className: 'wc-annotationLabel' }, t('annotation.selected')),
                  h('div', { className: 'wc-annotationQuote' }, item.text),
                ),
                item.annotation === '' ? null : h('div', { className: 'wc-annotationBlock' },
                  h('div', { className: 'wc-annotationLabel' }, t('annotation.comment')),
                  h('div', { className: 'wc-annotationComment' }, item.annotation),
                ),
              ),
            )),
          ), document.body)
        : null
      return h(React.Fragment, null,
        h('div', { className: 'wc-msg wc-annotation' },
          h('div', { className: 'wc-annotationActions' },
            h('button', {
              ref: anchorRef, type: 'button', className: 'wc-annotationPill',
              'aria-haspopup': 'dialog', 'aria-expanded': open,
              onMouseEnter: show, onMouseLeave: hideSoon,
              onFocus: show, onBlur: hideSoon,
              onClick: () => { setOpen(value => !value) },
            },
              h(AnnotationGlyph),
              h('span', null, count === 1 ? t('annotation.countOne') : t('annotation.countMany', { count })),
            ),
          ),
        ),
        card,
        request === '' ? null : h('div', { className: 'wc-msg wc-userRow' },
          h('div', { className: 'wc-bubble' }, request)),
      )
    }


    /** One thumbnail that opens the host image viewer on click. */
    function ZoomableImage({ src, className, buttonClassName, t }) {
      const [open, setOpen] = React.useState(false)
      const closeRef = React.useRef(null)
      React.useEffect(() => {
        if (!open) return undefined
        const onKeyDown = event => { if (event.key === 'Escape') setOpen(false) }
        document.addEventListener('keydown', onKeyDown)
        const timer = setTimeout(() => { closeRef.current?.focus() }, 0)
        return () => {
          clearTimeout(timer)
          document.removeEventListener('keydown', onKeyDown)
        }
      }, [open])
      return h(React.Fragment, null,
        h('button', {
          type: 'button', className: buttonClassName,
          'aria-label': t('image.open'), title: t('image.open'),
          onClick: () => setOpen(true),
        }, h('img', { className, src, alt: '', loading: 'lazy' })),
        open
          ? createPortal(h('div', {
              className: 'wc-imageOverlay', role: 'dialog', 'aria-modal': 'true',
              'aria-label': t('image.open'), onClick: () => setOpen(false),
            },
              h('button', {
                ref: closeRef, type: 'button', className: 'wc-imageClose',
                'aria-label': t('image.close'), title: t('image.close'),
                onClick: event => { event.stopPropagation(); setOpen(false) },
              }, h(CloseGlyph)),
              h('img', {
                className: 'wc-imageFull', src, alt: '',
                onClick: event => event.stopPropagation(),
              }),
            ), document.body)
          : null,
      )
    }

    /** User attachments: right-aligned thumbnails above the text. */
    function UserImages({ images, t }) {
      return h('div', { className: 'wc-userImages' },
        images.map((url, index) => h(ZoomableImage, {
          key: index, src: url, className: 'wc-userImage',
          buttonClassName: 'wc-userImageButton', t,
        })))
    }

    function MessageItem({ item, t, annotations }) {
      if (item.type === 'process') return h(ProcessGroup, { items: item.items, t, annotations })
      if (item.type === 'tool') return h(ToolItem, { call: item.call, result: item.result, t })
      const message = item.message
      if (item.type === 'user') {
        const text = typeof message.text === 'string' ? message.text : ''
        const images = Array.isArray(message.images)
          ? message.images.filter(url => typeof url === 'string' && /^data:image\//.test(url))
          : []
        if (text.trim() === '' && images.length === 0) return null
        const annotations = parseAnnotationMessage(text)
        if (annotations !== null) return h(AnnotationMessage, { data: annotations, t })
        if (images.length > 0) {
          return h('div', { className: 'wc-msg wc-userRow' },
            h('div', { className: 'wc-userStack' },
              h(UserImages, { images, t }),
              text.trim() === '' ? null : h('div', { className: 'wc-bubble' }, text),
            ))
        }
        if (text.includes('<response-annotations>')) {
          const request = annotationRequestText(text)
          return request === '' ? null : h('div', { className: 'wc-msg wc-userRow' }, h('div', { className: 'wc-bubble' }, request))
        }
        return h('div', { className: 'wc-msg wc-userRow' }, h('div', { className: 'wc-bubble' }, text))
      }
      if (item.type === 'assistant') {
        const text = typeof message.text === 'string' ? message.text : ''
        if (text.trim() === '') return null
        return h('div', { className: 'wc-msg wc-textBlock' }, h(Markdown, { text, t, annotations }))
      }
      if (item.type === 'thinking') return h(ThinkingItem, { message, t })
      if (item.type === 'compaction') return h(CompactionItem, { message, t })
      if (item.type === 'subagent') {
        return h(EventItem, { message, t, label: t('role.subagent'), glyph: h(AgentGlyph) })
      }
      if (item.type === 'background_task') {
        return h(EventItem, { message, t, label: t('role.background'), glyph: h(ToolGlyph) })
      }
      if (item.type === 'divider') {
        const text = typeof message.text === 'string' ? message.text : ''
        if (text === '') return null
        const clipped = text.length > 200 ? `${text.slice(0, 200)}…` : text
        const label = message.kind === 'summary' ? `${t('divider.summary')} · ${clipped}` : clipped
        return h('div', { className: 'wc-divider' }, label)
      }
      if (item.type === 'btw') {
        const label = message.speaker === 'user' ? t('role.btwUser') : t('role.btwAssistant')
        const text = typeof message.text === 'string' ? message.text : ''
        return text ? h('div', { className: 'wc-eventRow' }, h('span', { className: 'wc-eventTag' }, label), h('span', { className: 'wc-eventBody' }, text)) : null
      }
      const text = typeof message.text === 'string' ? message.text : ''
      if (text.trim() === '') return null
      return h('div', { className: 'wc-msg' }, h('div', { className: 'wc-assistant' }, text))
    }

    function useCatalog(hosts) {
      const [state, setState] = React.useState({ status: 'loading', data: null, error: null, refreshing: false })
      const controller = React.useRef(null)

      const load = React.useCallback(async (options = {}) => {
        controller.current?.abort()
        const next = new AbortController()
        controller.current = next
        setState(previous => ({ ...previous, refreshing: true }))
        try {
          const params = new URLSearchParams()
          if (hosts.length > 0) params.set('hosts', hosts.join(','))
          if (options?.remote === true) params.set('remote', '1')
          const encoded = params.toString()
          const query = encoded === '' ? '' : `?${encoded}`
          const response = await fetch(`${CATALOG_URL}${query}`, {
            signal: next.signal, cache: 'no-store', headers: { accept: 'application/json' },
          })
          const body = await response.json().catch(() => null)
          if (!response.ok) {
            setState(previous => ({
              status: previous.data === null ? 'error' : 'ready',
              data: previous.data,
              error: failureOf(response, body),
              refreshing: false,
            }))
            return
          }
          if (body === null || !Array.isArray(body.projects)) throw new Error('invalid catalog payload')
          setState({ status: 'ready', data: body, error: null, refreshing: false })
        } catch (error) {
          if (error?.name === 'AbortError') return
          setState(previous => ({
            status: previous.data === null ? 'error' : 'ready',
            data: previous.data,
            error: { status: 0, message: error instanceof Error ? error.message : String(error) },
            refreshing: false,
          }))
        }
      }, [hosts])

      React.useEffect(() => {
        void load()
        const timer = setInterval(() => {
          if (document.visibilityState === 'visible') void load()
        }, AUTO_REFRESH_MS)
        return () => {
          clearInterval(timer)
          controller.current?.abort()
        }
      }, [load])

      // Initial loads and the 60s poll above stay cache-only; the visible
      // refresh buttons trigger the timestamp-based SSH incremental sync.
      const reload = React.useCallback(() => load({ remote: true }), [load])

      return { state, reload }
    }

    /**
     * Read one session's transcript from the newest page backwards.
     * @param file - the session id.
     * @param scrollRef - the transcript scroller, for scroll anchoring.
     * @returns the state and page actions.
     */
    function useTranscript(file, scrollRef) {
      const [state, setState] = React.useState({
        status: 'loading', messages: [], total: 0, offset: 0, hasEarlier: false, error: null,
      })
      const [loadingEarlier, setLoadingEarlier] = React.useState(false)
      const [refreshing, setRefreshing] = React.useState(false)
      const pendingPrepend = React.useRef(null)
      const readPage = React.useCallback(async (query) => {
        const response = await fetch(`${SESSION_URL}?${query}`, {
          cache: 'no-store', headers: { accept: 'application/json' },
        })
        const body = await response.json().catch(() => null)
        if (!response.ok) return { error: failureOf(response, body) }
        if (body === null || !Array.isArray(body.messages)) {
          return { error: { status: 0, message: 'invalid transcript payload' } }
        }
        return { body }
      }, [])

      React.useEffect(() => {
        const controller = new AbortController()
        setState({ status: 'loading', messages: [], total: 0, offset: 0, hasEarlier: false, error: null })
        const run = async () => {
          try {
            const response = await fetch(`${SESSION_URL}?file=${encodeURIComponent(file)}&tail=1&limit=${MESSAGE_PAGE}`, {
              signal: controller.signal, cache: 'no-store', headers: { accept: 'application/json' },
            })
            const body = await response.json().catch(() => null)
            if (controller.signal.aborted) return
            if (!response.ok) {
              setState({ status: 'error', messages: [], total: 0, offset: 0, hasEarlier: false, error: failureOf(response, body) })
              return
            }
            if (body === null || !Array.isArray(body.messages)) throw new Error('invalid transcript payload')
            setState({
              status: 'ready', messages: body.messages, total: body.total ?? body.messages.length,
              offset: body.offset ?? 0, hasEarlier: body.hasEarlier === true, error: null,
            })
          } catch (error) {
            if (controller.signal.aborted || error?.name === 'AbortError') return
            setState({
              status: 'error', messages: [], total: 0, offset: 0, hasEarlier: false,
              error: { status: 0, message: error instanceof Error ? error.message : String(error) },
            })
          }
        }
        void run()
        return () => controller.abort()
      }, [file])

      React.useLayoutEffect(() => {
        const element = scrollRef.current
        if (element === null || pendingPrepend.current === null) return
        element.scrollTop += element.scrollHeight - pendingPrepend.current
        pendingPrepend.current = null
      }, [state.messages, scrollRef])

      const loadEarlier = React.useCallback(async () => {
        if (loadingEarlier || state.status !== 'ready' || !state.hasEarlier) return
        const element = scrollRef.current
        pendingPrepend.current = element !== null ? element.scrollHeight : null
        setLoadingEarlier(true)
        try {
          const offset = Math.max(0, state.offset - MESSAGE_PAGE)
          const result = await readPage(`file=${encodeURIComponent(file)}&offset=${offset}&limit=${MESSAGE_PAGE}`)
          if (result.error) {
            pendingPrepend.current = null
            setState(previous => ({ ...previous, error: result.error }))
            return
          }
          const body = result.body
          setState(previous => ({
            ...previous,
            messages: body.messages.concat(previous.messages),
            total: body.total ?? previous.total,
            offset: body.offset ?? offset,
            hasEarlier: body.hasEarlier === true,
            error: null,
          }))
        } catch (error) {
          pendingPrepend.current = null
          setState(previous => ({
            ...previous,
            error: { status: 0, message: error instanceof Error ? error.message : String(error) },
          }))
        } finally {
          setLoadingEarlier(false)
        }
      }, [file, loadingEarlier, state, scrollRef, readPage])

      const reload = React.useCallback(async () => {
        if (refreshing) return
        setRefreshing(true)
        try {
          const result = await readPage(`file=${encodeURIComponent(file)}&tail=1&limit=${MESSAGE_PAGE}`)
          if (result.error) {
            setState(previous => ({ ...previous, error: result.error }))
            return
          }
          const body = result.body
          setState(previous => ({
            ...previous,
            status: 'ready',
            messages: body.messages,
            total: body.total ?? previous.total,
            offset: body.offset ?? 0,
            hasEarlier: body.hasEarlier === true,
            error: null,
          }))
        } catch (error) {
          setState(previous => ({
            ...previous,
            error: { status: 0, message: error instanceof Error ? error.message : String(error) },
          }))
        } finally {
          setRefreshing(false)
        }
      }, [file, refreshing, readPage])

      return { state, loadingEarlier, refreshing, loadEarlier, reload }
    }

    /** Remote SSH host list editor. */
    function RemoteHostsDialog({ hosts, onSave, onClose, t }) {
      const [value, setValue] = React.useState(hosts.join('\n'))
      React.useEffect(() => {
        const onKeyDown = event => { if (event.key === 'Escape') onClose() }
        document.addEventListener('keydown', onKeyDown)
        return () => document.removeEventListener('keydown', onKeyDown)
      }, [onClose])
      const save = () => {
        const next = value.split(/[\n,]+/).map(host => host.trim()).filter(host => host !== '')
        onSave(next)
      }
      return createPortal(h('div', { className: 'wc-dialogOverlay', onClick: onClose },
        h('div', {
          className: 'wc-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('remote.title'),
          onClick: event => event.stopPropagation(),
        },
          h('h3', null, t('remote.title')),
          h('p', null, t('remote.hint')),
          h('textarea', {
            className: 'wc-dialogInput', value, rows: 5, autoFocus: true, spellCheck: false,
            placeholder: t('remote.placeholder'),
            onChange: event => setValue(event.target.value),
          }),
          h('div', { className: 'wc-dialogActions' },
            h('button', { type: 'button', className: 'wc-btn', onClick: onClose }, t('remote.cancel')),
            h('button', { type: 'button', className: 'wc-btn', onClick: save }, t('remote.save')),
          ),
        )), document.body)
    }

    /** Fixed-position tooltip shared by the dashboard charts. */
    function VizTooltip({ tip }) {
      const ref = React.useRef(null)
      React.useLayoutEffect(() => {
        const node = ref.current
        if (node === null) return
        const rect = node.getBoundingClientRect()
        node.style.left = Math.min(tip.x + 14, window.innerWidth - rect.width - 8) + 'px'
        node.style.top = Math.max(8, Math.min(tip.y + 14, window.innerHeight - rect.height - 8)) + 'px'
      }, [tip])
      return createPortal(
        h('div', { className: 'wc-vizTooltip', ref, role: 'status', style: { left: tip.x + 14, top: tip.y + 14 } },
          h('div', { className: 'wc-ttTitle' }, tip.title),
          tip.rows.map((row, index) => h('div', { className: 'wc-ttRow', key: index },
            row.color === null ? null : h('span', { className: 'wc-ttKey', style: { background: row.color } }),
            h('span', { className: 'wc-ttName', title: row.name }, row.name),
            h('span', { className: 'wc-ttVal' }, row.value),
          )),
        ),
        document.body,
      )
    }

    function StatsCard({ title, sub, children }) {
      return h('section', { className: 'wc-chartCard' },
        h('div', { className: 'wc-chartTitle' }, title),
        sub === '' ? null : h('div', { className: 'wc-chartSub' }, sub),
        children,
      )
    }

    /** Daily cost/tokens stacked by model, following WatchCat's stats chart. */
    function DailyChart({ daily, colorMap, metric, formatValue, t, showTip, hideTip }) {
      const ref = React.useRef(null)
      const width = useWidth(ref)
      const byDay = new Map()
      for (const row of daily) {
        const name = displayModelName(colorMap, row.model, t)
        const segments = byDay.get(row.date) ?? new Map()
        segments.set(name, (segments.get(name) || 0) + (row[metric] || 0))
        byDay.set(row.date, segments)
      }
      if (byDay.size === 0) {
        return h('div', { ref, className: 'wc-chartEmpty' }, t(metric === 'usd' ? 'stats.noCostData' : 'stats.noTokenData'))
      }

      const dates = [...byDay.keys()].sort()
      const days = []
      for (let day = dateFromKey(dates[0]), end = new Date(); day <= end; day.setDate(day.getDate() + 1)) {
        days.push(dateKeyLocal(day))
      }
      if (days.length === 0) {
        return h('div', { ref, className: 'wc-chartEmpty' }, t(metric === 'usd' ? 'stats.noCostData' : 'stats.noTokenData'))
      }
      const present = new Set()
      for (const segments of byDay.values()) {
        for (const [name, value] of segments) if (value > 0) present.add(name)
      }
      const seriesNames = []
      for (const model of colorMap.keys()) {
        const name = displayModelName(colorMap, model, t)
        if (present.has(name) && !seriesNames.includes(name)) seriesNames.push(name)
      }

      const chartWidth = Math.max(320, width - 4)
      const margin = { top: 12, right: 8, bottom: 22, left: 46 }
      const plotWidth = chartWidth - margin.left - margin.right
      const plotHeight = 220
      const height = plotHeight + margin.top + margin.bottom
      const maxValue = Math.max(...days.map(day => {
        const segments = byDay.get(day)
        return segments === undefined ? 0 : [...segments.values()].reduce((sum, value) => sum + value, 0)
      }))
      const step = niceStep(maxValue, 4)
      const yMax = Math.max(step, Math.ceil(maxValue / step) * step)
      const y = value => margin.top + plotHeight - (value / yMax) * plotHeight
      const elements = []
      for (let value = 0; value <= yMax + 1e-9; value += step) {
        elements.push(h('line', { key: `g${value}`, className: value === 0 ? 'wc-axis' : 'wc-grid', x1: margin.left, x2: chartWidth - margin.right, y1: y(value), y2: y(value) }))
        elements.push(h('text', { key: `l${value}`, className: 'wc-tick', x: margin.left - 6, y: y(value) + 4, textAnchor: 'end' }, formatValue(value)))
      }

      const band = plotWidth / days.length
      const barWidth = Math.min(24, Math.max(2, band - 2))
      const labelEvery = Math.ceil(days.length / Math.max(3, Math.floor(plotWidth / 60)))
      days.forEach((day, index) => {
        const x = margin.left + index * band + (band - barWidth) / 2
        if (index % labelEvery === 0) {
          elements.push(h('text', { key: `d${day}`, className: 'wc-tick', x: margin.left + index * band + band / 2, y: height - 6, textAnchor: 'middle' }, shortDayKey(day)))
        }
        const segments = byDay.get(day)
        let accumulated = 0
        if (segments !== undefined) {
          for (const name of seriesNames) {
            const value = segments.get(name) || 0
            if (value <= 0) continue
            const yTop = y(accumulated + value)
            const yBottom = y(accumulated)
            const segmentHeight = Math.max(0.5, yBottom - yTop - (accumulated > 0 ? 1 : 0))
            elements.push(h('rect', {
              key: `b${day}${name}`, className: 'wc-barSeg', x, y: yBottom - segmentHeight,
              width: barWidth, height: segmentHeight, fill: seriesColorByName(colorMap, name, t),
            }))
            accumulated += value
          }
        }
        const total = accumulated
        const rows = []
        if (segments !== undefined) {
          for (const name of seriesNames) {
            const value = segments.get(name) || 0
            if (value > 0) rows.push({ color: seriesColorByName(colorMap, name, t), name, value: formatValue(value) })
          }
        }
        if (rows.length === 0) {
          rows.push({ color: null, name: t(metric === 'usd' ? 'stats.noCostData' : 'stats.noTokenData'), value: formatValue(0) })
        } else {
          rows.push({ color: null, name: t('stats.total'), value: formatValue(total) })
        }
        elements.push(h('rect', {
          key: `h${day}`, className: 'wc-barHit', x: margin.left + index * band, y: margin.top,
          width: band, height: plotHeight,
          onPointerMove: event => showTip({ x: event.clientX, y: event.clientY, title: day, rows }),
          onPointerLeave: hideTip,
        }))
      })

      return h('div', { ref },
        h('svg', {
          className: 'wc-chartSvg', viewBox: `0 0 ${chartWidth} ${height}`, height, role: 'img',
          'aria-label': t(metric === 'usd' ? 'stats.dailyCost' : 'stats.dailyTokens'),
        }, elements),
        h('div', { className: 'wc-chartLegend' }, seriesNames.map(name => h('span', { className: 'wc-legendKey', key: name },
          h('span', { className: 'wc-swatch', style: { background: seriesColorByName(colorMap, name, t) } }),
          name,
        ))),
      )
    }

    /** Model share donut with a compact percentage list. */
    function ModelPie({ daily, colorMap, metric, formatValue, t, showTip, hideTip }) {
      const totals = new Map()
      for (const row of daily) {
        const name = displayModelName(colorMap, row.model, t)
        totals.set(name, (totals.get(name) || 0) + (row[metric] || 0))
      }
      const all = [...totals.entries()].filter(([, value]) => value > 0).sort((left, right) => right[1] - left[1])
      if (all.length === 0) {
        return h('div', { className: 'wc-chartEmpty' }, t(metric === 'usd' ? 'stats.noCostData' : 'stats.noTokenData'))
      }
      const other = t('stats.other')
      const named = all.filter(([name]) => name !== other)
      const top = named.slice(0, 5)
      const otherValue = (totals.get(other) || 0) + named.slice(5).reduce((sum, [, value]) => sum + value, 0)
      const slices = otherValue > 0 ? [...top, [other, otherValue]] : top
      const total = slices.reduce((sum, [, value]) => sum + value, 0)
      const size = 220
      const center = size / 2
      const outerRadius = 100
      const innerRadius = 58
      let angle = -Math.PI / 2
      const paths = []
      for (const [name, value] of slices) {
        const start = angle
        const end = angle + (value / total) * Math.PI * 2
        angle = end
        const large = end - start > Math.PI ? 1 : 0
        const point = (radius, current) => `${center + radius * Math.cos(current)} ${center + radius * Math.sin(current)}`
        paths.push(h('path', {
          key: name,
          d: `M ${point(outerRadius, start)} A ${outerRadius} ${outerRadius} 0 ${large} 1 ${point(outerRadius, end)}`
            + ` L ${point(innerRadius, end)} A ${innerRadius} ${innerRadius} 0 ${large} 0 ${point(innerRadius, start)} Z`,
          fill: seriesColorByName(colorMap, name, t),
          stroke: 'var(--dsw-alias-bg-layer-1)', strokeWidth: 2, strokeLinejoin: 'round',
          onPointerMove: event => showTip({
            x: event.clientX, y: event.clientY, title: name,
            rows: [{
              color: seriesColorByName(colorMap, name, t),
              name: (value / total * 100).toFixed(1) + '%',
              value: formatValue(value),
            }],
          }),
          onPointerLeave: hideTip,
        }))
      }
      const rows = slices.map(([name, value]) => h('div', { className: 'wc-pieRow', key: name },
        h('span', { className: 'wc-swatch', style: { background: seriesColorByName(colorMap, name, t) } }),
        h('span', { className: 'wc-pieName', title: name }, name),
        h('span', { className: 'wc-pieVal' }, (value / total * 100).toFixed(1) + '%'),
        h('span', { className: 'wc-pieVal' }, formatValue(value)),
      ))
      return h('div', { className: 'wc-pieWrap' },
        h('svg', {
          className: 'wc-pieSvg', width: size, height: size, viewBox: `0 0 ${size} ${size}`, role: 'img',
          'aria-label': t(metric === 'usd' ? 'stats.modelShare' : 'stats.modelTokenShare'),
        },
          paths,
          h('text', {
            x: center, y: center - 2, textAnchor: 'middle', fill: 'var(--dsw-alias-label-primary)',
            style: { font: '600 20px -apple-system, sans-serif' },
          }, formatValue(total)),
          h('text', {
            x: center, y: center + 18, textAnchor: 'middle', fill: 'var(--dsw-alias-label-tertiary)',
            style: { font: '11px -apple-system, sans-serif' },
          }, metric === 'usd' ? t('stats.totalCost') : t('stats.tokenUsage')),
        ),
        h('div', { className: 'wc-pieList' }, rows),
      )
    }

    /** GitHub-style activity heatmap keyed by daily request counts. */
    function ActivityHeatmap({ activity, cutoffKey, t, showTip, hideTip }) {
      const scrollRef = React.useRef(null)
      const byDay = new Map()
      for (const row of activity) {
        if (cutoffKey !== null && row.date < cutoffKey) continue
        byDay.set(row.date, row)
      }
      React.useEffect(() => {
        const node = scrollRef.current
        if (node !== null) node.scrollLeft = node.scrollWidth
      }, [activity, cutoffKey])

      const today = new Date()
      let start = cutoffKey !== null ? dateFromKey(cutoffKey)
        : (byDay.size > 0 ? dateFromKey([...byDay.keys()].sort()[0]) : new Date(today))
      const maxStart = new Date(today)
      maxStart.setDate(maxStart.getDate() - 52 * 7)
      if (start < maxStart) start = maxStart
      start.setDate(start.getDate() - (start.getDay() + 6) % 7)

      const values = [...byDay.values()].map(row => row.requests).filter(value => value > 0).sort((left, right) => left - right)
      const quantile = percentile => values.length > 0
        ? values[Math.min(values.length - 1, Math.floor(values.length * percentile))]
        : 1
      const thresholds = [quantile(0.25), quantile(0.5), quantile(0.75)]
      const level = value => value <= 0 ? 0
        : value <= thresholds[0] ? 1
          : value <= thresholds[1] ? 2
            : value <= thresholds[2] ? 3 : 4

      const cell = 12
      const gap = 3
      const left = 24
      const top = 16
      const weeks = Math.ceil(((today - start) / 86400000 + 1) / 7)
      const width = left + weeks * (cell + gap)
      const height = top + 7 * (cell + gap) + 4
      const elements = []
      ;[t('stats.mon'), t('stats.wed'), t('stats.fri')].forEach((label, index) => {
        elements.push(h('text', {
          key: label, x: left - 6, y: top + (index * 2) * (cell + gap) + cell - 2, textAnchor: 'end',
        }, label))
      })
      let lastMonth = -1
      for (let week = 0; week < weeks; week++) {
        for (let weekday = 0; weekday < 7; weekday++) {
          const day = new Date(start)
          day.setDate(day.getDate() + week * 7 + weekday)
          if (day > today) break
          const key = dateKeyLocal(day)
          if (weekday === 0 && day.getMonth() !== lastMonth) {
            lastMonth = day.getMonth()
            elements.push(h('text', { key: `m${week}`, x: left + week * (cell + gap), y: 10 }, t('stats.monthLabel', { m: lastMonth + 1 })))
          }
          const row = byDay.get(key)
          const requests = row ? row.requests : 0
          elements.push(h('rect', {
            key: `c${key}`, className: 'wc-heatmapCell',
            x: left + week * (cell + gap), y: top + weekday * (cell + gap),
            width: cell, height: cell, rx: 2, fill: HEAT_COLORS[level(requests)],
            onPointerMove: event => showTip({
              x: event.clientX, y: event.clientY, title: key,
              rows: [
                { color: null, name: t('stats.requestsUnit'), value: String(requests) },
                { color: null, name: t('stats.sessionsUnit'), value: String(row ? row.sessions : 0) },
              ],
            }),
            onPointerLeave: hideTip,
          }))
        }
      }
      return h('div', null,
        h('div', { className: 'wc-heatmapScroll', ref: scrollRef },
          h('svg', {
            className: 'wc-chartSvg', style: { width, maxWidth: 'none', height },
            viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': t('stats.activity'),
          }, elements),
        ),
        h('div', { className: 'wc-heatmapScale' },
          h('span', null, t('stats.less')),
          HEAT_COLORS.map((color, index) => h('span', { key: index, className: 'wc-heatDot', style: { background: color } })),
          h('span', null, t('stats.more')),
        ),
      )
    }

    /** Top workspaces by cost or tokens, as horizontal bars. */
    function TopProjects({ projectDaily, metric, formatValue, t }) {
      const totals = new Map()
      for (const row of projectDaily) {
        const project = typeof row.project === 'string' ? row.project : ''
        const current = totals.get(project) || { name: row.name || '', value: 0 }
        current.value += row[metric] || 0
        if (current.name === '' && row.name) current.name = row.name
        totals.set(project, current)
      }
      const rows = [...totals.entries()]
        .map(([project, row]) => ({ project, name: row.name, value: row.value }))
        .filter(row => row.value > 0)
        .sort((left, right) => right.value - left.value)
      if (rows.length === 0) {
        return h('div', { className: 'wc-chartEmpty' }, t(metric === 'usd' ? 'stats.noCostData' : 'stats.noTokenData'))
      }
      const top = rows.slice(0, 10)
      const max = top[0].value
      const elements = top.map(row => h('div', { className: 'wc-projectRow', key: row.project },
        h('span', { className: 'wc-projectName', title: row.project }, row.name || row.project || t('unknownProject')),
        h('div', { className: 'wc-hbarTrack' },
          h('div', { className: 'wc-hbarFill', style: { width: Math.max(1, row.value / max * 100) + '%' } })),
        h('span', { className: 'wc-hbarVal' }, formatValue(row.value)),
      ))
      if (rows.length > 10) {
        const rest = rows.slice(10).reduce((sum, row) => sum + row.value, 0)
        elements.push(h('div', {
          key: 'more',
          className: 'wc-chartSub',
          style: { marginTop: '8px', marginBottom: 0 },
        }, t(metric === 'usd' ? 'stats.remainingProjects' : 'stats.remainingProjectsTokens',
          { n: rows.length - 10, cost: formatValue(rest), tokens: formatValue(rest) })))
      }
      return h('div', null, elements)
    }

    /** The usage dashboard, modeled on WatchCat's stats page. */
    function Dashboard({ state, onBack, onReload, t }) {
      const stats = state.data !== null && state.data.stats !== null
        && typeof state.data.stats === 'object' ? state.data.stats : null
      const [range, setRange] = React.useState(30)
      const [metricMode, setMetricMode] = React.useState('cost')
      const [tip, setTip] = React.useState(null)
      const showTip = React.useCallback(value => { setTip(value) }, [])
      const hideTip = React.useCallback(() => { setTip(null) }, [])

      const metric = metricMode === 'tokens' ? 'tokenUsage' : 'usd'
      const formatValue = metric === 'usd' ? formatUsdValue : formatTokens
      const cutoffKey = React.useMemo(() => {
        if (range === 0) return null
        const date = new Date()
        date.setDate(date.getDate() - (range - 1))
        return dateKeyLocal(date)
      }, [range])

      const allDaily = stats !== null && Array.isArray(stats.daily) ? stats.daily : []
      const allProjectDaily = stats !== null && Array.isArray(stats.projectDaily) ? stats.projectDaily : []
      const allActivity = stats !== null && Array.isArray(stats.activity) ? stats.activity : []
      const daily = React.useMemo(
        () => allDaily.filter(row => cutoffKey === null || row.date >= cutoffKey),
        [allDaily, cutoffKey],
      )
      const projectDaily = React.useMemo(
        () => allProjectDaily.filter(row => cutoffKey === null || row.date >= cutoffKey),
        [allProjectDaily, cutoffKey],
      )
      const activity = React.useMemo(
        () => allActivity.filter(row => cutoffKey === null || row.date >= cutoffKey),
        [allActivity, cutoffKey],
      )
      const colorMap = modelColorMap(stats !== null && Array.isArray(stats.models) ? stats.models : [], metric)

      const totalValue = daily.reduce((sum, row) => sum + (row[metric] || 0), 0)
      const activeDays = new Set(daily.filter(row => (row[metric] || 0) > 0).map(row => row.date)).size
      const totalRequests = activity.reduce((sum, row) => sum + (row.requests || 0), 0)
      const unknownNote = metric === 'usd' && stats !== null && Array.isArray(stats.unknownModels)
        && stats.unknownModels.length > 0
        ? t('stats.unknownPrices', { names: stats.unknownModels.join(', ') })
        : ''
      const kpis = [
        [t(metric === 'usd' ? 'stats.totalCost' : 'stats.tokenUsage'), formatValue(totalValue)],
        [t(metric === 'usd' ? 'stats.avgDailyCost' : 'stats.avgDailyTokens'),
          activeDays > 0 ? formatValue(totalValue / activeDays) : formatValue(0)],
        [t('stats.activeDays'), String(activeDays)],
        [t('stats.requests'), totalRequests.toLocaleString()],
      ]
      const ranges = [[t('stats.last7'), 7], [t('stats.last30'), 30], [t('stats.last90'), 90], [t('stats.all'), 0]]

      let body
      if (stats === null) {
        const message = state.status === 'loading' ? t('stats.loading')
          : state.error !== null ? t('stats.error') : t('stats.empty')
        body = h('div', { className: 'wc-statsEmpty', role: 'status' }, message)
      } else if (daily.length === 0 && activity.length === 0) {
        body = h('div', { className: 'wc-statsEmpty', role: 'status' }, t('stats.empty'))
      } else {
        body = h(React.Fragment, null,
          h('div', { className: 'wc-kpiRow' }, kpis.map(([label, value]) => h('div', { className: 'wc-kpi', key: label },
            h('div', { className: 'wc-kpiLabel' }, label),
            h('div', { className: 'wc-kpiValue' }, value),
          ))),
          h(StatsCard, {
            title: t(metric === 'usd' ? 'stats.dailyCost' : 'stats.dailyTokens'),
            sub: t(metric === 'usd' ? 'stats.dailyCostSub' : 'stats.dailyTokensSub')
              + (unknownNote === '' ? '' : ' · ' + unknownNote),
          }, h(DailyChart, { daily, colorMap, metric, formatValue, t, showTip, hideTip })),
          h(StatsCard, {
            title: t(metric === 'usd' ? 'stats.modelShare' : 'stats.modelTokenShare'),
            sub: t(metric === 'usd' ? 'stats.modelShareSub' : 'stats.modelTokenShareSub'),
          }, h(ModelPie, { daily, colorMap, metric, formatValue, t, showTip, hideTip })),
          h(StatsCard, { title: t('stats.activity'), sub: t('stats.activitySub') },
            h(ActivityHeatmap, { activity, cutoffKey, t, showTip, hideTip })),
          h(StatsCard, {
            title: t(metric === 'usd' ? 'stats.projectTop' : 'stats.projectTokenTop'),
            sub: t(metric === 'usd' ? 'stats.projectTopSub' : 'stats.projectTokenTopSub'),
          }, h(TopProjects, { projectDaily, metric, formatValue, t })),
        )
      }

      return h('div', { className: 'wc-statsPage' },
        h('header', { className: 'wc-statsHead' },
          h('div', { className: 'wc-statsTitleRow' },
            h('button', {
              type: 'button', className: 'wc-iconBtn wc-back', 'aria-label': t('stats.back'),
              title: t('stats.back'), onClick: onBack,
            }, h(BackIcon)),
            h('h2', null, t('stats.title')),
            h('button', {
              type: 'button', className: 'wc-iconBtn', 'aria-label': t('refresh'), title: t('refresh'),
              disabled: state.status === 'loading' || state.refreshing === true, onClick: onReload,
            }, h('span', { className: state.refreshing === true ? 'wc-spin' : null }, h(RefreshIcon))),
          ),
          h('p', { className: 'wc-statsSub' }, t('stats.subtitle')),
        ),
        h('div', { className: 'wc-statsScroll' },
          h('div', { className: 'wc-statsInner' },
            h('div', { className: 'wc-statsFilter' },
              ranges.map(([label, days]) => h('button', {
                key: days, type: 'button', className: 'wc-rangeBtn',
                'data-active': range === days ? 'true' : 'false',
                onClick: () => { setRange(days) },
              }, label)),
              h('div', { className: 'wc-metricToggle' },
                h('button', {
                  type: 'button', className: 'wc-metricBtn',
                  'data-active': metricMode === 'cost' ? 'true' : 'false',
                  onClick: () => { setMetricMode('cost') },
                }, t('stats.costMode')),
                h('button', {
                  type: 'button', className: 'wc-metricBtn',
                  'data-active': metricMode === 'tokens' ? 'true' : 'false',
                  onClick: () => { setMetricMode('tokens') },
                }, t('stats.tokenMode')),
              ),
            ),
            h('p', { className: 'wc-statsNote' }, t('stats.note')),
            body,
          ),
        ),
        tip === null ? null : h(VizTooltip, { tip }),
      )
    }

    /** Workspace-grouped browser: the primary organization is the working directory. */
    function WorkspaceBrowser({ projects, state, selectedFile, onSelect, onReload, onConfigureRemote, onOpenStats, statsOpen, t }) {
      const [query, setQuery] = React.useState('')
      const [expanded, setExpanded] = React.useState({})
      const [limit, setLimit] = React.useState({})
      const now = Date.now()
      const needle = query.trim().toLowerCase()

      const filtered = React.useMemo(() => {
        const groups = []
        for (const project of projects) {
          const name = typeof project.name === 'string' && project.name !== '' ? project.name
            : String(project.project ?? '') || t('unknownProject')
          const sessions = Array.isArray(project.sessions) ? project.sessions : []
          const matched = needle === ''
            ? sessions
            : sessions.filter(session => [
                sessionTitle(session, t), session.project, name, session.model, session.lastMessage,
                session.source, sourceLabel(session.source), session.host,
              ].join('\n').toLowerCase().includes(needle))
          if (matched.length === 0 && !(needle !== '' && name.toLowerCase().includes(needle))) continue
          groups.push({ project, name, sessions: matched.length > 0 ? matched : sessions, matches: matched.length })
        }
        return groups
      }, [projects, needle, t])

      const total = projects.reduce((sum, project) => sum + (Array.isArray(project.sessions) ? project.sessions.length : 0), 0)

      return h(
        'div',
        { className: 'wc-listPane' },
        h('header', { className: 'wc-head' },
          h('div', { className: 'wc-headRow' },
            h('h1', null, t('title')),
            h('button', {
              type: 'button', className: 'wc-iconBtn', 'data-active': statsOpen ? 'true' : 'false',
              'aria-label': t('stats.open'), 'aria-pressed': statsOpen ? 'true' : 'false',
              title: t('stats.open'), onClick: onOpenStats,
            }, h(StatsIcon)),
            h('button', {
              type: 'button', className: 'wc-iconBtn', 'aria-label': t('remote.configure'), title: t('remote.configure'),
              onClick: onConfigureRemote,
            }, h(GlobeGlyph)),
            h('button', {
              type: 'button', className: 'wc-iconBtn', 'aria-label': t('refresh'), title: t('refresh'),
              disabled: state.status === 'loading' || state.refreshing === true,
              onClick: onReload,
            }, h('span', { className: state.refreshing === true ? 'wc-spin' : null }, h(RefreshIcon))),
          ),
          h('p', { className: 'wc-sub' },
            state.data === null ? t('subtitle') : t('list.summary', { count: total, projects: projects.length })),
        ),
        (state.data?.remoteErrors ?? []).length === 0
          ? null
          : h('div', { className: 'wc-notice wc-remoteErrors' },
              state.data.remoteErrors.map((entry, index) => h('div', { key: index },
                t('remote.error', { host: entry.host, message: entry.message })))),
        h('div', { className: 'wc-toolbar' },
          h('div', { className: 'wc-search' },
            h('span', { className: 'wc-searchIcon' }, h(SearchIcon)),
            h('input', {
              type: 'text', value: query, placeholder: t('search.placeholder'), 'aria-label': t('search.aria'),
              autoComplete: 'off', spellCheck: false,
              onChange: event => { setQuery(event.target.value) },
            }),
            query === '' ? null : h('button', {
              type: 'button', className: 'wc-searchClear', 'aria-label': t('search.clear'),
              onClick: () => { setQuery('') },
            }, h(CloseIcon)),
          ),
        ),
        h('div', { className: 'wc-listScroll' },
          state.status === 'loading' && state.data === null
            ? h('div', { className: 'wc-empty' }, h('p', { role: 'status' }, t('state.loading')))
            : null,
          state.data === null && state.error !== null
            ? h('div', { className: 'wc-empty', role: 'status' },
                h('h3', null, t('state.error')),
                h('p', null, state.error.message),
                h('button', { type: 'button', className: 'wc-btn', onClick: onReload }, t('state.retry')),
              )
            : null,
          state.error !== null && state.data !== null
            ? h('div', { className: 'wc-notice', role: 'status' },
                h('span', null, t('state.error')),
                h('span', null, state.error.message),
              )
            : null,
          state.data !== null && filtered.length === 0
            ? h('div', { className: 'wc-empty', role: 'status' },
                h('h3', null, needle === '' ? t('list.empty') : t('list.noMatch')),
                needle === '' ? h('p', null, t('list.emptyHint')) : null,
                needle === '' ? null : h('button', { type: 'button', className: 'wc-btn', onClick: () => { setQuery('') } }, t('list.clear')),
              )
            : null,
          h('div', null,
            filtered.map((group, index) => {
              const key = String(group.project.project ?? group.name)
              const isOpen = needle !== '' || (expanded[key] ?? (index < 3 || group.project.running > 0))
              const shown = group.sessions.slice(0, limit[key] ?? WORKSPACE_PAGE)
              const rest = group.sessions.length - shown.length
              return h('section', { key, className: 'wc-workspace', 'data-open': isOpen ? 'true' : 'false' },
                h('button', {
                  type: 'button', className: 'wc-workspaceHead',
                  'aria-expanded': isOpen,
                  'aria-label': t('workspace.aria', { name: group.name, count: group.sessions.length }),
                  title: group.project.project,
                  onClick: () => { setExpanded(previous => ({ ...previous, [key]: !isOpen })) },
                },
                  h('span', { className: 'wc-chevron' }, h(ChevronIcon)),
                  h('span', { className: 'wc-workspaceName' }, group.name),
                  group.project.running > 0 ? h('span', { className: 'wc-liveDot', 'aria-hidden': true }) : null,
                  h('span', { className: 'wc-workspaceCount' }, String(group.sessions.length)),
                ),
                !isOpen ? null : h('ul', { className: 'wc-sessions' },
                  shown.map(session => h(SessionRow, {
                    key: session.file, session, selected: session.file === selectedFile, onSelect, t, now,
                  })),
                ),
                !isOpen || rest <= 0 ? null : h('div', { className: 'wc-moreRow' },
                  h('button', {
                    type: 'button', className: 'wc-linkBtn',
                    onClick: () => { setLimit(previous => ({ ...previous, [key]: (previous[key] ?? WORKSPACE_PAGE) + WORKSPACE_PAGE })) },
                  }, t('list.more', { count: rest })),
                ),
              )
            }),
          ),
        ),
      )
    }

    function SessionRow({ session, selected, onSelect, t, now }) {
      const title = sessionTitle(session, t)
      const running = session.status === 'running'
      return h(
        'li',
        null,
        h('button', {
          type: 'button', className: 'wc-session', 'data-selected': selected ? 'true' : 'false',
          title, 'aria-current': selected ? 'true' : undefined,
          'aria-label': `${title} — ${sourceLabel(session.source)}`
            + (typeof session.host === 'string' ? ` @${session.host}` : '')
            + (Number.isFinite(session.turns) && session.turns > 0 ? ` — ${t('stat.turns', { n: session.turns })}` : '')
            + ` — ${t(running ? 'status.running' : 'status.idle')}`,
          onClick: () => { onSelect(session) },
        },
          h('span', { className: 'wc-dot', 'data-running': running ? 'true' : 'false', 'aria-hidden': true }),
          h('span', { className: 'wc-sessionBody' },
            h('span', { className: 'wc-sessionTitle' }, title),
            h('span', { className: 'wc-sessionMeta' },
              h('span', { className: 'wc-src' }, sourceLabel(session.source)),
              typeof session.host === 'string' ? h('span', { className: 'wc-src wc-srcHost' }, `@${session.host}`) : null,
              h('span', { className: 'wc-sep', 'aria-hidden': true }, '·'),
              h('span', { className: 'wc-time' }, relativeTime(session.lastTs, now, t)),
            ),
          ),
        ),
      )
    }

    function EmptyDetail({ t }) {
      return h('div', { className: 'wc-empty' },
        h('div', { className: 'wc-emptyGlyph' }, h(CatGlyph)),
        h('h3', null, t('detail.empty')),
        h('p', null, t('detail.emptyHint')),
      )
    }

    /** One localized thinking-effort label. */
    function effortLabel(value, t) {
      const effort = String(value ?? '').trim().toLowerCase()
      if (effort === '') return null
      const normalized = effort === 'extra-high' || effort === 'extra high' ? 'xhigh' : effort
      if (/^(minimal|low|medium|high|xhigh|max|none)$/.test(normalized)) return t(`effort.${normalized}`)
      return String(value).trim()
    }

    function SessionHeader({ session, detail, onReload, onBack, t }) {
      const title = sessionTitle(session, t)
      const model = typeof session.model === 'string' && session.model !== ''
        ? session.model
        : Array.isArray(session.models) && session.models.length > 0 ? session.models.join(', ') : null
      const cost = formatCost(session.cost)
      const effort = effortLabel(session.thinkingEffort, t)
      const meta = [
        sourceLabel(session.source),
        typeof session.host === 'string' ? `@${session.host}` : null,
        typeof session.project === 'string' ? session.project : null,
        model,
        effort === null ? null : t('stat.effort', { effort }),
        Number.isFinite(session.turns) && session.turns > 0 ? t('stat.turns', { n: session.turns }) : null,
        Number.isFinite(session.contextTokens) && session.contextTokens > 0 ? t('stat.tokens', { n: formatTokens(session.contextTokens) }) : null,
        cost ?? (session.usage !== null && typeof session.usage === 'object' ? t('stat.costUnknown') : null),
        detail.state.status === 'ready' ? t('detail.messages', { count: detail.state.total }) : null,
      ].filter(Boolean)
      return h('header', { className: 'wc-detailHead' },
        h('div', { className: 'wc-detailTitleRow' },
          h('button', { type: 'button', className: 'wc-iconBtn wc-back', 'aria-label': t('detail.back'), title: t('detail.back'), onClick: onBack }, h(BackIcon)),
          h('h2', { title }, title),
          h('button', {
            type: 'button', className: 'wc-iconBtn', 'aria-label': t('detail.refresh'), title: t('detail.refresh'),
            disabled: detail.state.status === 'loading' || detail.refreshing === true, onClick: onReload,
          }, h('span', { className: detail.state.status === 'loading' || detail.refreshing === true ? 'wc-spin' : null }, h(RefreshIcon))),
        ),
        h('p', { className: 'wc-detailMeta', title: t('stat.costNote') }, meta.map((part, index) => h('span', { key: index, className: 'wc-metaItem' }, part))),
      )
    }


    /** Build the native file-resource address DSH's Document Preview opens. */
    function sessionFileAddress(sessionId, file) {
      const encode = segment => encodeURIComponent(segment).replace(/%3A/gi, ':')
      const normalized = String(file).replace(/\\/g, '/').replace(/^(?:\.\/)+/, '')
      return `dsh-resource://file/session/${encode(sessionId)}/${normalized.split('/').map(encode).join('/')}`
    }

    /** Try DSH's own right Sidebar; false means the plugin should fall back locally. */
    function tryNativeOpen(target) {
      if (clientContext === null) return false
      const sidebarRight = clientContext.get('sidebarRight')
      if (sidebarRight === undefined || sidebarRight === null) return false
      try {
        if (target.kind === 'url') {
          const tabs = clientContext.get('sidebarRightTabs')
          if (tabs?.get?.('browser') === undefined) return false
          sidebarRight.openTab('browser', { params: { url: target.url } })
          return true
        }
        const sessionId = sidebarRight.mounted?.getSnapshot?.()
        if (typeof sessionId !== 'string' || sessionId === '') return false
        sidebarRight.openResource(sessionFileAddress(sessionId, target.path))
        return true
      } catch {
        return false
      }
    }

    /** Right-hand file or web preview, opened by inline references. */
    function PreviewPanel({ preview, onClose, t }) {
      const [state, setState] = React.useState({ status: 'idle' })
      React.useEffect(() => {
        const onKeyDown = event => { if (event.key === 'Escape') onClose() }
        document.addEventListener('keydown', onKeyDown)
        return () => document.removeEventListener('keydown', onKeyDown)
      }, [onClose])
      React.useEffect(() => {
        if (preview.kind !== 'file' || preview.mode !== 'text') {
          setState({ status: 'idle' })
          return undefined
        }
        const controller = new AbortController()
        setState({ status: 'loading' })
        fetch(`/watchcat/file?path=${encodeURIComponent(preview.path)}`, {
          credentials: 'same-origin', signal: controller.signal,
        })
          .then(async response => {
            const payload = await response.json().catch(() => null)
            if (!response.ok) throw new Error(payload?.error?.message ?? `HTTP ${response.status}`)
            return payload
          })
          .then(payload => {
            if (payload?.kind === 'text') setState({ status: 'ready', text: payload.text ?? '' })
            else if (payload?.kind === 'too-large') setState({ status: 'error', message: t('preview.tooLarge') })
            else setState({ status: 'error', message: t('preview.binary') })
          })
          .catch(error => {
            if (error?.name !== 'AbortError') {
              setState({ status: 'error', message: String(error?.message ?? error) })
            }
          })
        return () => controller.abort()
      }, [preview, t])
      const external = preview.kind === 'url'
        ? preview.url
        : `/watchcat/raw?path=${encodeURIComponent(preview.path)}`
      let body
      if (preview.kind === 'url') {
        body = h('iframe', { className: 'wc-previewFrame', src: preview.url, title: preview.title })
      } else if (preview.mode === 'image') {
        body = h('div', { className: 'wc-previewImageWrap' },
          h('img', { className: 'wc-previewImage', src: external, alt: preview.title }))
      } else if (state.status === 'loading' || state.status === 'idle') {
        body = h('div', { className: 'wc-previewState', role: 'status' }, t('preview.loading'))
      } else if (state.status === 'error') {
        body = h('div', { className: 'wc-previewState', role: 'status' }, state.message || t('preview.error'))
      } else {
        body = h('pre', { className: 'wc-previewText' }, state.text)
      }
      return h('aside', { className: 'wc-previewPanel', 'aria-label': preview.title },
        h('header', { className: 'wc-previewHead' },
          h('span', { className: 'wc-previewGlyph' },
            preview.kind === 'url'
              ? h(GlobeGlyph)
              : CODE_FILE_EXT.has(extensionOf(preview.path)) ? h(CodeGlyph) : h(FileRefGlyph)),
          h('div', { className: 'wc-previewTitles' },
            h('strong', { className: 'wc-previewTitle', title: preview.title }, preview.title),
            h('span', { className: 'wc-previewPath', title: preview.path ?? preview.url }, preview.path ?? preview.url),
          ),
          h('a', {
            className: 'wc-iconBtn', href: external, target: '_blank', rel: 'noreferrer noopener',
            title: t('preview.external'), 'aria-label': t('preview.external'),
          }, h(ExternalGlyph)),
          h('button', {
            type: 'button', className: 'wc-iconBtn', title: t('preview.close'),
            'aria-label': t('preview.close'), onClick: onClose,
          }, h(CloseGlyph)),
        ),
        h('div', { className: 'wc-previewBody' }, body),
      )
    }

    function Transcript({ session, onBack, t }) {
      const scrollRef = React.useRef(null)
      const detail = useTranscript(session.file, scrollRef)
      const didScroll = React.useRef(false)
      const file = session.file
      const messages = detail.state.messages
      const items = React.useMemo(() => buildItems(messages), [messages])
      const annotations = React.useMemo(() => collectAnnotations(messages), [messages])
      const earlier = detail.state.offset
      const [preview, setPreview] = React.useState(null)
      const openPreview = React.useCallback(target => {
        if (tryNativeOpen(target)) return
        setPreview(target)
      }, [])

      React.useLayoutEffect(() => {
        if (didScroll.current || detail.state.status !== 'ready') return
        const element = scrollRef.current
        if (element === null) return
        element.scrollTop = element.scrollHeight
        didScroll.current = true
      }, [detail.state.status])

      return h(PreviewContext.Provider, { value: openPreview },
        h('div', { className: 'wc-detailPane' },
        h(SessionHeader, { session, detail, onReload: detail.reload, onBack, t }),
        h('div', { className: 'wc-detailBody' },
        h('div', {
          className: 'wc-logScroll',
          ref: scrollRef,
          onScroll: (event) => {
            const element = event.currentTarget
            if (element.scrollTop < 48 && detail.state.hasEarlier && !detail.loadingEarlier) {
              void detail.loadEarlier()
            }
          },
        },
          detail.state.status === 'loading'
            ? h('div', { className: 'wc-empty' }, h('p', { role: 'status' }, t('detail.loading')))
            : null,
          detail.state.status === 'error'
            ? h('div', { className: 'wc-empty', role: 'status' },
                h('h3', null, t('detail.error')),
                h('p', null, detail.state.error?.message ?? ''),
                h('button', { type: 'button', className: 'wc-btn', onClick: () => { void detail.reload() } }, t('state.retry')),
              )
            : null,
          detail.state.status === 'ready'
            ? h('div', { className: 'wc-column' },
                detail.state.hasEarlier
                  ? h('div', { className: 'wc-earlierRow' },
                      h('button', {
                        type: 'button', className: 'wc-btn', disabled: detail.loadingEarlier,
                        onClick: () => { void detail.loadEarlier() },
                      }, detail.loadingEarlier
                        ? t('detail.loadingEarlier')
                        : t('detail.loadEarlier', { count: earlier })),
                    )
                  : null,
                items.length === 0
                  ? h('p', { className: 'wc-hint' }, t('detail.noMessages'))
                  : h('div', { className: 'wc-flow', 'aria-busy': detail.loadingEarlier || detail.refreshing },
                      items.map((item, index) => h(MessageItem, { key: `${file}:${index}`, item, t, annotations })),
                    ),
                detail.state.error !== null
                  ? h('p', { className: 'wc-hint' }, detail.state.error.message)
                  : null,
              )
            : null,
        ),
        preview === null ? null : h(PreviewPanel, { preview, onClose: () => { setPreview(null) }, t }),
        ),
        ),
      )
    }

    function WatchCatPage(props) {
      const t = props.t
      const [sshHosts, setSshHosts] = React.useState(readSshHosts)
      const [remoteOpen, setRemoteOpen] = React.useState(false)
      const [statsOpen, setStatsOpen] = React.useState(false)
      const { state, reload } = useCatalog(sshHosts)
      const [selectedFile, setSelectedFile] = React.useState(null)
      const projects = state.data !== null && Array.isArray(state.data.projects) ? state.data.projects : []
      const sessions = React.useMemo(() => projects.flatMap(project =>
        (Array.isArray(project.sessions) ? project.sessions : []).map(session => ({ ...session, project: project.project }))), [projects])
      const selected = selectedFile === null ? null : sessions.find(session => session.file === selectedFile) ?? null

      React.useEffect(() => {
        if (selectedFile !== null && state.status === 'ready' && selected === null) setSelectedFile(null)
      }, [selectedFile, selected, state.status])

      let detail
      if (statsOpen) {
        detail = h(Dashboard, { state, onBack: () => { setStatsOpen(false) }, onReload: reload, t })
      } else if (selected === null) {
        detail = h('div', { className: 'wc-detailPane' }, h(EmptyDetail, { t }))
      } else {
        detail = h(Transcript, {
          key: selected.file, session: selected,
          onBack: () => { setSelectedFile(null) }, t,
        })
      }

      return h(
        'div',
        { className: 'wc-page', 'data-open': selected === null && !statsOpen ? 'false' : 'true' },
        h('style', null, CSS),
        h(WorkspaceBrowser, {
          projects, state, selectedFile,
          onSelect: session => {
            setStatsOpen(false)
            setSelectedFile(session.file)
          },
          onReload: reload,
          onConfigureRemote: () => { setRemoteOpen(true) },
          onOpenStats: () => { setStatsOpen(open => !open) },
          statsOpen,
          t,
        }),
        detail,
        remoteOpen
          ? h(RemoteHostsDialog, {
              hosts: sshHosts,
              onClose: () => { setRemoteOpen(false) },
              onSave: next => {
                writeSshHosts(next)
                setSshHosts(next)
                setRemoteOpen(false)
              },
              t,
            })
          : null,
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        clientContext = ctx
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'watchcat: dictionaries')
        const t = ctx.locale.bind(NS)
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist', id: 'watchcat', order: 20, locale: NS,
          label: () => t('panel'),
        }, PanelIcon))
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main', key: 'watchcat', locale: NS,
        }, WatchCatPage))
      },
    }
  },
})
