/**
 * OpenClaw and Cetus transcripts.
 *
 * OpenClaw keeps one transcript per agent session under
 * `~/.openclaw/agents/<agent>/sessions/<uuid>.jsonl` and an index in
 * `sessions.json`; Cetus writes the same event shape into its application
 * support directory without an index.
 */

import fs from 'node:fs'
import path from 'node:path'
import { dailyUsage, normalizedUsage, summarizeUsage } from './pricing.js'
import {
  CETUS_DIR, extractText, extractThinkingEffort, isNoiseUserText, isoTime, listFilesRecursive,
  OPENCLAW_AGENTS_DIR, OPENCLAW_DIR, parseLines, readJson, safeReadDir, truncate, truncateBlock,
} from './shared.js'

/** Maximum characters kept from one tool result. */
const TOOL_TEXT_LIMIT = 8000

/** Maximum characters kept from one prose message. */
const TEXT_LIMIT = 20_000

/**
 * OpenClaw session files with the index metadata that names them.
 * @returns entries of { file, metadata }.
 */
export function listOpenClawEntries() {
  const byFile = new Map()
  const keyToSessionId = new Map()
  const keyToFile = new Map()
  const indexed = []

  for (const agent of safeReadDir(OPENCLAW_AGENTS_DIR)) {
    if (!agent.isDirectory()) continue
    const sessionsDir = path.join(OPENCLAW_AGENTS_DIR, agent.name, 'sessions')
    try {
      const index = JSON.parse(fs.readFileSync(path.join(sessionsDir, 'sessions.json'), 'utf8'))
      const entries = Array.isArray(index) ? index.map((entry, i) => [String(i), entry]) : Object.entries(index || {})
      for (const [sessionKey, entry] of entries) {
        if (!entry || typeof entry.sessionFile !== 'string') continue
        const file = path.resolve(sessionsDir, entry.sessionFile)
        if (!file.startsWith(OPENCLAW_AGENTS_DIR + path.sep) || !file.endsWith('.jsonl')) continue
        keyToSessionId.set(sessionKey, entry.sessionId || path.basename(file, '.jsonl'))
        keyToFile.set(sessionKey, file)
        indexed.push({ file, metadata: { ...entry, sessionKey, agentId: agent.name } })
      }
    } catch {
      /* The index can be missing or mid-write; UUID files are still scanned. */
    }
    for (const entry of safeReadDir(sessionsDir)) {
      if (entry.isFile() && /^[0-9a-f]{8}-[0-9a-f-]{27,}\.jsonl$/i.test(entry.name)) {
        const file = path.join(sessionsDir, entry.name)
        if (!byFile.has(file)) byFile.set(file, { file, metadata: { agentId: agent.name } })
      }
    }
  }

  const runsByChild = new Map()
  try {
    const runs = readJson(path.join(OPENCLAW_DIR, 'subagents', 'runs.json')).runs || {}
    for (const run of Object.values(runs)) {
      if (run) runsByChild.set(run.childSessionKey, run)
    }
  } catch {
    /* The subagent run index is optional. */
  }

  for (const entry of indexed) {
    const run = runsByChild.get(entry.metadata.sessionKey)
    const metadata = {
      ...entry.metadata,
      task: run?.task,
      parentSessionKey: entry.metadata.spawnedBy || run?.requesterSessionKey || run?.controllerSessionKey || null,
    }
    metadata.parentSessionId = keyToSessionId.get(metadata.parentSessionKey) || null
    metadata.parentFile = keyToFile.get(metadata.parentSessionKey) || null
    const previous = byFile.get(entry.file)
    // One transcript can have several aliases; keep the subagent-aware key.
    if (!previous || metadata.sessionKey.includes(':subagent:') || !previous.metadata.sessionKey) {
      byFile.set(entry.file, { file: entry.file, metadata })
    }
  }
  return [...byFile.values()]
}

/**
 * Cetus session files.
 * @returns absolute paths.
 */
export function listCetusFiles() {
  return listFilesRecursive(CETUS_DIR, '.jsonl')
}

/**
 * Session kind implied by an OpenClaw session key.
 * @param sessionKey - the index key.
 * @returns the kind.
 */
function sessionKindOf(sessionKey) {
  if (!sessionKey) return 'agent'
  if (sessionKey.includes(':subagent:')) return 'subagent'
  if (sessionKey.includes(':acp:')) return 'acp'
  if (sessionKey.includes(':cron:')) return 'cron'
  return 'agent'
}

/**
 * Apply index metadata to a summary row.
 * @param summary - the parsed summary.
 * @param metadata - the index entry.
 * @returns the decorated summary.
 */
export function decorate(summary, metadata = {}) {
  const sessionKind = sessionKindOf(metadata.sessionKey || '')
  return {
    ...summary,
    title: sessionKind === 'subagent'
      ? truncate(metadata.label || metadata.task || summary.title, 90)
      : summary.title,
    model: summary.model || metadata.model || null,
    models: summary.models.length ? summary.models : (metadata.model ? [metadata.model] : []),
    thinkingEffort: extractThinkingEffort(metadata) || summary.thinkingEffort || null,
    version: metadata.agentId || summary.version,
    agentId: metadata.agentId || null,
    sessionKey: metadata.sessionKey || null,
    sessionKind,
    parentFile: metadata.parentFile || null,
    channel: metadata.channel || metadata.lastChannel || null,
    openClawStatus: metadata.status || null,
    startedTs: metadata.startedAt || metadata.sessionStartedAt
      ? new Date(metadata.startedAt || metadata.sessionStartedAt).toISOString()
      : summary.firstTs,
    endedTs: metadata.endedAt ? new Date(metadata.endedAt).toISOString() : null,
  }
}

/**
 * Summarize one transcript for the list.
 * @param file - the transcript path.
 * @param stat - its current stat.
 * @param source - 'openclaw' or 'cetus'.
 * @returns the summary row, or null for an empty transcript.
 */
export function summarize(file, stat, source = 'openclaw') {
  const lines = parseLines(file)
  let cwd = null
  let sessionId = path.basename(file, '.jsonl')
  let provider = null
  let model = null
  let firstTs = null
  let lastTs = null
  let firstUserText = null
  let lastAgentText = null
  let userCount = 0
  let agentCount = 0
  let thinkingEffort = null
  const models = new Set()
  const usageRecords = []

  for (const line of lines) {
    if (line.timestamp) {
      if (!firstTs) firstTs = line.timestamp
      lastTs = line.timestamp
    }
    if (line.type === 'session') {
      cwd = line.cwd || cwd
      sessionId = line.id || sessionId
      thinkingEffort = extractThinkingEffort(line) || thinkingEffort
    }
    if (line.type === 'model_change') {
      provider = line.provider || provider
      if (line.modelId) {
        model = line.modelId
        models.add(model)
      }
      thinkingEffort = extractThinkingEffort(line) || thinkingEffort
    }
    if (line.type !== 'message' || !line.message) continue
    const message = line.message
    thinkingEffort = extractThinkingEffort(message) || thinkingEffort
    const ts = line.timestamp || (message.timestamp ? isoTime(message.timestamp) : null)
    const text = extractText(message.content)
    if (message.role === 'user' && text && !isNoiseUserText(text)) {
      userCount += 1
      if (!firstUserText) firstUserText = text
    } else if (message.role === 'assistant') {
      provider = message.provider || provider
      if (message.model && message.model !== '<synthetic>') {
        model = message.model
        models.add(model)
      }
      if (text) {
        agentCount += 1
        lastAgentText = text
      } else if (Array.isArray(message.content) && message.content.length) {
        agentCount += 1
      }
      if (message.usage) {
        const usage = message.usage
        usageRecords.push({
          model,
          ts,
          usage: normalizedUsage({
            input_tokens: usage.input ?? usage.input_tokens,
            output_tokens: usage.output ?? usage.output_tokens,
            cache_read_input_tokens: usage.cacheRead ?? usage.cache_read_input_tokens,
            cache_write_tokens: usage.cacheWrite ?? usage.cache_write_tokens,
            reasoning_tokens: usage.reasoning ?? usage.reasoning_tokens,
          }, 'openclaw'),
        })
      }
    }
  }

  if (!firstUserText && agentCount === 0) return null
  const { usage, cost } = summarizeUsage(usageRecords)
  const relative = path.relative(OPENCLAW_AGENTS_DIR, file).split(path.sep)
  const agentId = relative.length >= 3 ? relative[0] : null
  const fallback = source === 'cetus' ? 'cetus://unknown' : `openclaw://${agentId || 'unknown'}`
  return {
    daily: dailyUsage(usageRecords, lastTs),
    source,
    id: sessionId,
    file,
    project: cwd || fallback,
    title: truncate(firstUserText || '', 90),
    lastMessage: truncate(lastAgentText || '', 140),
    firstTs: firstTs || isoTime(stat.birthtimeMs || stat.mtimeMs),
    lastTs: lastTs || isoTime(stat.mtimeMs),
    turns: userCount + agentCount,
    model,
    models: [...models],
    thinkingEffort,
    usage,
    cost,
    sizeBytes: stat.size,
    sessionKind: 'agent',
    version: agentId || provider,
  }
}

/**
 * Render one transcript as normalized messages.
 * @param file - the transcript path.
 * @returns the message rows.
 */
export function detail(file) {
  const lines = parseLines(file)
  const messages = []
  for (const line of lines) {
    if (line.type === 'compaction') {
      messages.push({
        role: 'compaction',
        ts: line.timestamp,
        trigger: line.fromHook ? 'auto' : null,
        beforeTokens: line.tokensBefore ?? null,
        afterTokens: line.tokensAfter ?? null,
        durationMs: line.durationMs ?? null,
      })
      continue
    }
    if (line.type !== 'message' || !line.message) continue
    const message = line.message
    const ts = line.timestamp || (message.timestamp ? isoTime(message.timestamp) : null)
    if (message.role === 'user') {
      const text = extractText(message.content)
      if (text && !isNoiseUserText(text)) messages.push({ role: 'user', text: truncateBlock(text, TEXT_LIMIT), ts })
      continue
    }
    if (message.role === 'assistant') {
      if (typeof message.content === 'string' && message.content) {
        messages.push({ role: 'assistant', text: truncateBlock(message.content, TEXT_LIMIT), ts })
        continue
      }
      for (const item of Array.isArray(message.content) ? message.content : []) {
        if (item.type === 'text' && item.text) {
          messages.push({ role: 'assistant', text: truncateBlock(item.text, TEXT_LIMIT), ts })
        } else if (item.type === 'thinking' && item.thinking) {
          messages.push({ role: 'thinking', text: truncateBlock(item.thinking, 8000), ts })
        } else if (item.type === 'toolCall') {
          const raw = item.arguments ?? item.input ?? {}
          const input = truncateBlock(typeof raw === 'string' ? raw : JSON.stringify(raw), TOOL_TEXT_LIMIT)
          messages.push({
            role: 'tool_use',
            ts,
            toolName: item.name || '?',
            callId: item.id || null,
            input,
            text: `${item.name || '?'} ${input.slice(0, 200)}`,
          })
        }
      }
      continue
    }
    if (message.role === 'toolResult') {
      const output = truncateBlock(extractText(message.content), TOOL_TEXT_LIMIT)
      messages.push({
        role: 'tool_result',
        ts,
        toolName: message.toolName || '?',
        callId: message.toolCallId || null,
        output,
        text: output,
      })
    }
  }
  return messages
}
