/**
 * Hermes sessions, read from the SQLite state database at
 * `~/.hermes/state.db` through Node's built-in `node:sqlite`.
 *
 * The database is opened read-only. When the runtime has no SQLite module (or
 * the database is absent) this reader answers an empty list rather than
 * failing the whole panel.
 */

import fs from 'node:fs'
import { dailyUsage, normalizedUsage, summarizeUsage } from './pricing.js'
import { HERMES_DB, HERMES_PID_FILE, extractThinkingEffort, isoTime, truncate, truncateBlock } from './shared.js'

/** Maximum characters kept from one message body. */
const TEXT_LIMIT = 20_000

/** Maximum characters kept from one tool output. */
const TOOL_LIMIT = 8000

/** Cached read-only database handle; undefined until first use. */
let database

/**
 * The read-only state database.
 * @returns the database, or null when unavailable.
 */
function db() {
  if (database !== undefined) return database
  try {
    const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
    database = fs.existsSync(HERMES_DB) ? new DatabaseSync(HERMES_DB, { readOnly: true }) : null
  } catch {
    database = null
  }
  return database
}

/**
 * Whether the Hermes gateway process is running.
 * @returns true when its pid file names a live process.
 */
function gatewayAlive() {
  try {
    const { pid } = JSON.parse(fs.readFileSync(HERMES_PID_FILE, 'utf8'))
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/**
 * Every active Hermes session with list metadata.
 * @returns summary rows.
 */
export function listSessions() {
  const handle = db()
  if (!handle) return []
  const alive = gatewayAlive()
  const now = Date.now()
  let rows
  try {
    rows = handle.prepare(`
      SELECT s.id, s.source, s.parent_session_id, s.title, s.cwd, s.model_config,
        s.started_at, s.ended_at, s.message_count,
        (SELECT m.content FROM messages m WHERE m.session_id = s.id AND m.role = 'user'
           AND m.content IS NOT NULL AND m.content NOT LIKE '[IMPORTANT:%' ORDER BY m.timestamp LIMIT 1) AS first_user,
        (SELECT m.content FROM messages m WHERE m.session_id = s.id AND m.role = 'assistant'
           AND m.content != '' ORDER BY m.timestamp DESC LIMIT 1) AS last_assistant,
        (SELECT MAX(m.timestamp) FROM messages m WHERE m.session_id = s.id) AS last_msg_ts
      FROM sessions s WHERE s.archived = 0
    `).all()
  } catch {
    return []
  }

  const modelsBySession = new Map()
  try {
    const modelRows = handle.prepare(`
      SELECT session_id, model, last_seen, input_tokens, output_tokens,
        cache_read_tokens, cache_write_tokens, reasoning_tokens, api_call_count
      FROM session_model_usage
    `).all()
    for (const row of modelRows) {
      if (!modelsBySession.has(row.session_id)) modelsBySession.set(row.session_id, [])
      modelsBySession.get(row.session_id).push(row)
    }
  } catch {
    /* Older databases may lack the usage table. */
  }

  const sessions = []
  for (const row of rows) {
    if (!row.first_user && !row.last_assistant) continue
    const modelRows = (modelsBySession.get(row.id) || [])
      .slice()
      .sort((left, right) => Number(left.last_seen || 0) - Number(right.last_seen || 0))
    const usageRecords = modelRows.map(modelRow => ({
      model: modelRow.model,
      ts: modelRow.last_seen ? new Date(Number(modelRow.last_seen) * 1000).toISOString() : null,
      usage: normalizedUsage({
        input_tokens: modelRow.input_tokens,
        output_tokens: modelRow.output_tokens,
        cache_read_input_tokens: modelRow.cache_read_tokens,
        cache_write_tokens: modelRow.cache_write_tokens,
        reasoning_tokens: modelRow.reasoning_tokens,
        requests: modelRow.api_call_count,
      }, 'hermes'),
    }))
    const { usage, cost } = summarizeUsage(usageRecords)
    const lastSeconds = row.last_msg_ts || row.ended_at || row.started_at
    const ageMs = lastSeconds ? now - lastSeconds * 1000 : Infinity
    const summary = {
      daily: dailyUsage(usageRecords, lastSeconds ? new Date(lastSeconds * 1000).toISOString() : null),
      source: 'hermes',
      id: row.id,
      file: `hermes:${row.id}`,
      project: row.cwd || `hermes://${row.source || 'unknown'}`,
      title: truncate(row.title || row.first_user || '', 90),
      lastMessage: truncate(row.last_assistant || '', 140),
      firstTs: row.started_at ? new Date(row.started_at * 1000).toISOString() : null,
      lastTs: lastSeconds ? new Date(lastSeconds * 1000).toISOString() : null,
      turns: row.message_count || 0,
      model: modelRows.length ? modelRows[modelRows.length - 1].model : null,
      models: [...new Set(modelRows.map(model => model.model).filter(Boolean))],
      thinkingEffort: extractThinkingEffort(row.model_config),
      usage,
      cost,
      sizeBytes: 0,
      sessionKind: row.source === 'subagent' ? 'subagent' : 'agent',
      version: row.source || 'Hermes',
      status: alive && ageMs < 2 * 60 * 1000 ? 'running' : alive && row.ended_at == null ? 'open' : 'idle',
    }
    sessions.push(summary)
  }
  return sessions
}

/**
 * One Hermes session's messages.
 * @param sessionId - the session id.
 * @returns normalized message rows.
 */
export function detail(sessionId) {
  const handle = db()
  if (!handle) return []
  let rows
  try {
    rows = handle.prepare(`
      SELECT role, content, tool_call_id, tool_name, tool_calls, reasoning, timestamp, active
      FROM messages WHERE session_id = ? AND active = 1 ORDER BY timestamp, id
    `).all(sessionId)
  } catch {
    return []
  }

  const messages = []
  for (const row of rows) {
    if (row.active === 0) continue
    const ts = row.timestamp ? new Date(row.timestamp * 1000).toISOString() : null
    const background = parseBackgroundProcess(row.content)
    if (background) {
      messages.push({ ...background, ts })
      continue
    }
    const compaction = compactionSummary(row.content)
    if (compaction != null) {
      messages.push({ role: 'compaction', summary: compaction, text: compaction, ts })
      continue
    }
    if (row.role === 'user' && row.content) {
      messages.push({ role: 'user', text: truncateBlock(String(row.content), TEXT_LIMIT), ts })
    } else if (row.role === 'assistant') {
      if (row.reasoning) {
        messages.push({ role: 'thinking', text: truncateBlock(String(row.reasoning), 8000), ts })
      }
      if (row.content) {
        messages.push({ role: 'assistant', text: truncateBlock(String(row.content), TEXT_LIMIT), ts })
      }
      if (row.tool_calls) {
        try {
          for (const call of JSON.parse(row.tool_calls)) {
            const fn = call.function || call
            const input = truncateBlock(typeof fn.arguments === 'string' ? fn.arguments : JSON.stringify(fn.arguments ?? ''), TOOL_LIMIT)
            messages.push({
              role: 'tool_use',
              ts,
              toolName: fn.name || '?',
              callId: call.id || call.call_id || null,
              input,
              text: `${fn.name || '?'} ${input.slice(0, 200)}`,
            })
          }
        } catch {
          /* A malformed tool_calls column belongs to another harness's writer. */
        }
      }
    } else if (row.role === 'tool' && row.content) {
      const output = toolResultText(row.tool_name, row.content)
      messages.push({
        role: 'tool_result',
        ts,
        toolName: row.tool_name || '?',
        callId: row.tool_call_id || null,
        output,
        text: output,
      })
    }
  }
  return messages
}

/**
 * A completed background process recorded as a synthetic user row.
 * @param content - the message body.
 * @returns the background-task event, or null.
 */
function parseBackgroundProcess(content) {
  if (typeof content !== 'string') return null
  const match = content.match(/^\[IMPORTANT: Background process (\S+) (?:completed normally|completed|exited) \(exit code (-?\d+)(?:,[^)]+)?\)\.\nCommand:\s*([\s\S]*?)\nOutput:\s*\n?([\s\S]*?)\n?\]$/)
  if (!match) return null
  const exitCode = Number(match[2])
  return {
    role: 'background_task',
    event: exitCode === 0 ? 'completed' : 'failed',
    taskId: match[1],
    toolName: 'terminal',
    exitCode,
    command: match[3].trim(),
    output: truncateBlock(match[4].trim(), TOOL_LIMIT),
    text: truncateBlock(match[4].trim(), TOOL_LIMIT),
  }
}

/**
 * A context-compaction marker in a message body.
 * @param content - the message body.
 * @returns the summary text, or null.
 */
function compactionSummary(content) {
  if (typeof content !== 'string') return null
  if (content.startsWith('[CONTEXT SUMMARY]:')) {
    return content.slice('[CONTEXT SUMMARY]:'.length).trim()
  }
  if (!content.startsWith('[CONTEXT COMPACTION')) return null
  const start = content.indexOf('\n')
  return start < 0 ? '' : content.slice(start + 1).trim()
}

/**
 * The text one Hermes tool row carries.
 * @param name - the recorded tool name.
 * @param content - the stored content.
 * @returns the display text.
 */
function toolResultText(name, content) {
  let parsed = content
  if (typeof content === 'string') {
    try {
      parsed = JSON.parse(content)
    } catch {
      return truncateBlock(String(content), TEXT_LIMIT)
    }
  }
  if (parsed && typeof parsed === 'object') {
    if (typeof parsed.output === 'string') {
      return truncateBlock([parsed.output, parsed.error].filter(Boolean).join('\n'), TOOL_LIMIT)
    }
    if (typeof parsed.content === 'string') return truncateBlock(parsed.content, TOOL_LIMIT)
    if (typeof parsed.diff === 'string') return truncateBlock(parsed.diff, TOOL_LIMIT)
    try {
      return truncateBlock(JSON.stringify(parsed, null, 2), TOOL_LIMIT)
    } catch {
      /* Fall through to the raw string. */
    }
  }
  const label = name ? `${name}` : ''
  return truncateBlock(String(content ?? label), TOOL_LIMIT)
}

export { isoTime }
