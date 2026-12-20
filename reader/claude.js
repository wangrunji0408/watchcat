/**
 * Claude Code transcripts: `~/.claude/projects/<project>/<session>.jsonl`.
 *
 * A project transcript records the parent session; subagent sidechains live
 * under `<session>/subagents/agent-*.jsonl` and are not listed as sessions of
 * their own. Sidechain `/btw` turns are kept in the parent transcript.
 */

import fs from 'node:fs'
import path from 'node:path'
import { dailyUsage, normalizedUsage, summarizeUsage } from './pricing.js'
import {
  CLAUDE_DIR, extractText, isNoiseUserText, isoTime, parseLines, safeReadDir,
  truncate, truncateBlock,
} from './shared.js'

/** Maximum characters kept from one tool result before the client expands it. */
const TOOL_TEXT_LIMIT = 8000

/** Maximum characters kept from one prose message. */
const TEXT_LIMIT = 20_000

/**
 * Every parent Claude transcript and every spawned subagent transcript.
 * @returns absolute file paths.
 */
export function listFiles() {
  const files = []
  for (const project of safeReadDir(CLAUDE_DIR)) {
    if (!project.isDirectory()) continue
    const projectDir = path.join(CLAUDE_DIR, project.name)
    for (const entry of safeReadDir(projectDir)) {
      if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        files.push(path.join(projectDir, entry.name))
      } else if (entry.isDirectory()) {
        const subagentsDir = path.join(projectDir, entry.name, 'subagents')
        for (const subagent of safeReadDir(subagentsDir)) {
          if (subagent.isFile() && /^agent-[\w-]+\.jsonl$/.test(subagent.name)) {
            files.push(path.join(subagentsDir, subagent.name))
          }
        }
      }
    }
  }
  return files
}

/**
 * Recognize an async Agent task notification recorded as a user turn.
 * @param text - the user message text.
 * @returns the subagent event row, or null.
 */
function parseTaskNotification(text) {
  if (typeof text !== 'string' || !text.includes('<task-notification>')) return null
  const tag = name => {
    const match = text.match(new RegExp(`<${name}>([\\s\\S]*?)<\\/${name}>`))
    return match ? match[1].trim() : null
  }
  const summary = tag('summary')
  if (!summary || !/^Agent\s+/i.test(summary)) return null
  const titleMatch = summary.match(/^Agent\s+["“]([\s\S]*?)["”]\s+(?:finished|failed|stopped)/i)
  return {
    role: 'subagent',
    event: (tag('status') || 'completed') === 'completed' ? 'completed' : tag('status'),
    agentId: tag('task-id'),
    title: titleMatch ? titleMatch[1] : summary.replace(/^Agent\s+/i, '').replace(/\s+finished$/i, ''),
    text: summary,
  }
}

/**
 * The working directory encoded in a project directory name.
 * @param name - the encoded directory name.
 * @returns a best-effort absolute path.
 */
function decodeProjectDir(name) {
  return name.replace(/-/g, '/')
}

/**
 * Summarize one Claude transcript for the session list.
 * @param file - the transcript path.
 * @param stat - its current stat.
 * @returns the summary row, or null for an empty transcript.
 */
export function summarize(file, stat, sourcePath = file) {
  const lines = parseLines(file)
  const isSubagent = sourcePath.split(/[\\/]/).includes('subagents')
  let cwd = null
  let summaryTitle = null
  let customTitle = null
  let model = null
  let thinkingEffort = null
  let firstTs = null
  let lastTs = null
  let userCount = 0
  let assistantCount = 0
  let lastAssistantText = null
  let contextTokens = null
  let sessionId = path.basename(sourcePath, '.jsonl')
  const models = new Set()
  const usageRecords = []
  const usageByMessage = new Map()

  for (const line of lines) {
    if (line.timestamp) {
      if (!firstTs) firstTs = line.timestamp
      lastTs = line.timestamp
    }
    if (line.cwd && !cwd) cwd = line.cwd
    if (line.effort) thinkingEffort = line.effort
    if (line.sessionId && !isSubagent) sessionId = line.sessionId
    if (line.type === 'summary' && line.summary) summaryTitle = line.summary
    if (line.type === 'custom-title' && typeof line.customTitle === 'string' && line.customTitle.trim()) {
      customTitle = line.customTitle.trim()
    }
    if (line.type === 'user' && line.message && (!line.isSidechain || isSubagent) && !line.isMeta) {
      const text = extractText(line.message.content)
      if (text && !isNoiseUserText(text) && !parseTaskNotification(text)) userCount += 1
    }
    if (line.type === 'assistant' && line.message && (!line.isSidechain || isSubagent)) {
      if (line.message.model && line.message.model !== '<synthetic>') {
        model = line.message.model
        models.add(model)
      }
      const text = extractText(line.message.content)
      if (text) {
        assistantCount += 1
        lastAssistantText = text
      }
      const usage = line.message.usage
      if (usage && usage.input_tokens != null) {
        const total = (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0)
          + (usage.cache_read_input_tokens || 0) + (usage.output_tokens || 0)
        if (total > 0) contextTokens = total
        const key = line.message.id || line.requestId || line.uuid || `line:${usageByMessage.size}`
        usageByMessage.set(key, {
          model: line.message.model && line.message.model !== '<synthetic>' ? line.message.model : model,
          usage: normalizedUsage(usage, 'claude'),
          ts: line.timestamp || null,
        })
      }
    }
  }

  const firstUser = firstUserText(lines)
  if (!firstUser && assistantCount === 0) return null
  const { usage, cost } = summarizeUsage([...usageByMessage.values()])

  return {
    daily: dailyUsage([...usageByMessage.values()], lastTs),
    source: 'claude',
    id: sessionId,
    file,
    project: cwd || (isSubagent
      ? decodeProjectDir(path.basename(path.dirname(path.dirname(path.dirname(sourcePath)))))
      : decodeProjectDir(path.basename(path.dirname(sourcePath)))),
    title: truncate(customTitle || summaryTitle || firstUser || '', 90),
    lastMessage: truncate(lastAssistantText || '', 140),
    firstTs: firstTs || isoTime(stat.birthtimeMs || stat.mtimeMs),
    lastTs: lastTs || isoTime(stat.mtimeMs),
    turns: userCount + assistantCount,
    model,
    models: [...models],
    thinkingEffort,
    contextTokens,
    usage,
    cost,
    sizeBytes: stat.size,
    sessionKind: isSubagent ? 'subagent' : 'agent',
  }
}

/**
 * The first user-authored text in a transcript.
 * @param lines - the parsed transcript rows.
 * @returns the text, or null.
 */
function firstUserText(lines) {
  for (const line of lines) {
    if (line.type !== 'user' || !line.message || line.isMeta) continue
    const text = extractText(line.message.content)
    if (text && !isNoiseUserText(text) && !parseTaskNotification(text)) return text
  }
  return null
}

/**
 * Render one Claude transcript as normalized messages.
 * @param file - the transcript path.
 * @returns the message rows.
 */
export function detail(file) {
  const lines = parseLines(file)
  const messages = []
  let pendingCompaction = null

  for (const line of lines) {
    // `/btw` exchanges are sidechain user rows in the parent transcript.
    if (line.isSidechain) {
      if (line.agentId || !line.message) continue
      const text = extractText(line.message.content).trim()
      if (!text || isNoiseUserText(text)) continue
      if (line.type === 'user' && !line.isMeta) {
        messages.push({ role: 'btw', speaker: 'user', text: truncateBlock(text, TEXT_LIMIT), ts: line.timestamp })
      } else if (line.type === 'assistant') {
        messages.push({ role: 'btw', speaker: 'assistant', text: truncateBlock(text, TEXT_LIMIT), ts: line.timestamp })
      }
      continue
    }

    if (line.type === 'system' && line.subtype === 'compact_boundary') {
      const metadata = line.compactMetadata || {}
      pendingCompaction = {
        role: 'compaction',
        ts: line.timestamp,
        trigger: metadata.trigger || null,
        beforeTokens: metadata.preTokens ?? null,
        afterTokens: metadata.postTokens ?? null,
        durationMs: metadata.durationMs ?? null,
      }
      if (typeof metadata.summary === 'string' && metadata.summary.trim()) {
        pendingCompaction.summary = metadata.summary.trim()
      }
      messages.push(pendingCompaction)
      continue
    }
    if (pendingCompaction && line.type === 'user' && (line.isCompactSummary || line.isMeta) && line.message) {
      const summary = (extractText(line.message.content) || '').trim()
      if (summary) pendingCompaction.summary ||= summary
      pendingCompaction = null
      continue
    }
    if (line.type !== 'system') pendingCompaction = null

    if (line.type === 'summary' && line.summary) {
      messages.push({ role: 'divider', kind: 'summary', text: truncateBlock(line.summary, TEXT_LIMIT), ts: null })
      continue
    }

    if (line.type === 'user' && line.message && !line.isMeta) {
      const content = line.message.content
      if (typeof content === 'string') {
        const notification = parseTaskNotification(content)
        if (notification) messages.push({ ...notification, ts: line.timestamp })
        else if (!isNoiseUserText(content)) messages.push({ role: 'user', text: truncateBlock(content, TEXT_LIMIT), ts: line.timestamp })
      } else if (Array.isArray(content)) {
        for (const item of content) {
          if (item.type === 'text' && item.text && !isNoiseUserText(item.text)) {
            messages.push({ role: 'user', text: truncateBlock(item.text, TEXT_LIMIT), ts: line.timestamp })
          } else if (item.type === 'tool_result') {
            const text = extractText(item.content) || (typeof item.content === 'string' ? item.content : '')
            const output = truncateBlock(text, TOOL_TEXT_LIMIT)
            messages.push({
              role: 'tool_result',
              output,
              text: output,
              callId: item.tool_use_id || null,
              isError: item.is_error === true,
              ts: line.timestamp,
            })
          }
        }
      }
      continue
    }

    if (line.type === 'assistant' && line.message && Array.isArray(line.message.content)) {
      for (const item of line.message.content) {
        if (item.type === 'text' && item.text) {
          messages.push({ role: 'assistant', text: truncateBlock(item.text, TEXT_LIMIT), ts: line.timestamp })
        } else if (item.type === 'thinking' && item.thinking) {
          messages.push({ role: 'thinking', text: truncateBlock(item.thinking, 8000), ts: line.timestamp })
        } else if (item.type === 'tool_use') {
          const input = truncateBlock(JSON.stringify(item.input ?? {}), TOOL_TEXT_LIMIT)
          messages.push({
            role: 'tool_use',
            ts: line.timestamp,
            toolName: item.name || '?',
            callId: item.id || null,
            input,
            text: `${item.name || '?'} ${input.slice(0, 200)}`,
          })
        }
      }
    }
  }
  return messages
}

/**
 * The file's current stat, or null when it disappeared.
 * @param file - the path.
 * @returns the stat.
 */
export function statOf(file) {
  try {
    return fs.statSync(file)
  } catch {
    return null
  }
}
