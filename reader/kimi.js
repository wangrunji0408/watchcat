/**
 * Kimi Code sessions, both the Node CLI (`~/.kimi-code/sessions`) and the
 * legacy Python CLI (`~/.kimi/sessions`).
 *
 * A session directory holds `wire.jsonl` (flat events in newer builds,
 * `message` envelopes in older ones) or a compacted `context.jsonl`. Mixed
 * subagent transcripts live under `agents/<agentId>/wire.jsonl`.
 */

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { dailyUsage, normalizedUsage, summarizeUsage } from './pricing.js'
import {
  extractText, isoTime, KIMI_DIR, KIMI_HOME, readJson, safeReadDir, truncate, truncateBlock,
} from './shared.js'

/** Maximum characters kept from one tool result. */
const TOOL_TEXT_LIMIT = 8000

/** Maximum characters kept from one prose message. */
const TEXT_LIMIT = 20_000

/**
 * Session logs under one Kimi sessions root.
 * @param dir - the sessions root.
 * @returns absolute file paths.
 */
export function listFiles(dir = KIMI_DIR) {
  const files = []
  for (const project of safeReadDir(dir)) {
    if (!project.isDirectory()) continue
    const projectDir = path.join(dir, project.name)
    for (const entry of safeReadDir(projectDir)) {
      const file = path.join(projectDir, entry.name)
      if (entry.isDirectory()) {
        const agentsDir = path.join(file, 'agents')
        for (const agent of safeReadDir(agentsDir)) {
          if (!agent.isDirectory()) continue
          const wire = path.join(agentsDir, agent.name, 'wire.jsonl')
          if (fs.existsSync(wire)) files.push(wire)
        }
        if (fs.existsSync(path.join(agentsDir, 'main', 'wire.jsonl'))) continue
        const wire = path.join(file, 'wire.jsonl')
        const context = path.join(file, 'context.jsonl')
        if (hasEvents(wire)) files.push(wire)
        else if (fs.existsSync(context)) files.push(context)
      } else if (entry.isFile() && entry.name.endsWith('.jsonl')
        && !fs.existsSync(path.join(projectDir, entry.name.slice(0, -6)))) {
        files.push(file)
      }
    }
  }
  return files
}

/**
 * Whether a wire file holds any message envelope yet.
 * @param file - the wire path.
 * @returns true once at least one message row exists.
 */
function hasEvents(file) {
  let descriptor
  try {
    descriptor = fs.openSync(file, 'r')
    const prefix = Buffer.alloc(4096)
    const length = fs.readSync(descriptor, prefix, 0, prefix.length, 0)
    return /"message"\s*:\s*\{/.test(prefix.toString('utf8', 0, length))
  } catch {
    return false
  } finally {
    if (descriptor !== undefined) fs.closeSync(descriptor)
  }
}

/**
 * Locate the session directory and metadata for one Kimi log.
 *
 * Layouts:
 *   <hash>/<session>/wire.jsonl            -> a session
 *   <hash>/<session>/context.jsonl         -> a compacted legacy session
 *   <hash>/<session>/agents/<id>/wire.jsonl-> main or mixed-subagent transcript
 *   <hash>/<session>.jsonl                 -> a legacy flat session
 * @param file - a wire or context path.
 * @returns the layout facts and metadata documents.
 */
function sessionInfo(file) {
  const base = path.basename(file)
  const modern = base === 'wire.jsonl' || base === 'context.jsonl'
  if (!modern) return { modern, subagent: false, sessionDir: null, state: {}, legacy: {} }
  let sessionDir = path.dirname(file)
  let subagent = false
  if (path.basename(path.dirname(sessionDir)) === 'agents') {
    const agentId = path.basename(sessionDir)
    sessionDir = path.dirname(path.dirname(sessionDir))
    subagent = agentId !== 'main'
  }
  return {
    modern,
    subagent,
    sessionDir,
    state: readJson(path.join(sessionDir, 'state.json')),
    legacy: readJson(path.join(sessionDir, 'metadata.json')),
  }
}

/**
 * Project paths recorded by the Kimi CLI, keyed by the hashed directory name.
 * @param home - the Kimi home.
 * @returns hashed name to absolute path.
 */
export function projects(home = KIMI_HOME) {
  const projects = new Map()
  for (const entry of readJson(path.join(home, 'kimi.json')).work_dirs || []) {
    if (typeof entry.path !== 'string') continue
    // The legacy CLI names session directories after an MD5 of the cwd.
    const hash = md5(entry.path)
    projects.set(hash, entry.path)
    if (entry.kaos) projects.set(`${entry.kaos}_${hash}`, entry.path)
  }
  return projects
}

/**
 * MD5 of a path, for matching legacy session directory names.
 * @param value - the path.
 * @returns the lowercase hex digest.
 */
function md5(value) {
  return createHash('md5').update(value).digest('hex')
}

/**
 * Parse one Kimi session log into normalized messages and metadata.
 * @param file - the session log path.
 * @returns the messages and summary facts.
 */
export function parse(file) {
  const lines = parseRows(file)
  const messages = []
  const calls = new Map()
  const usageRecords = []
  let model = null
  let cwd = null
  let thinkingEffort = null
  let lastCall = null
  let mergeText = false
  const models = new Set()
  const hasPrompts = lines.some(row => row?.type === 'turn.prompt')

  const pushText = (role, text, ts, merge = false) => {
    if (!text) return
    text = truncateBlock(String(text), TEXT_LIMIT)
    const previous = messages.at(-1)
    if (merge && mergeText && previous?.role === role) previous.text += text
    else messages.push({ role, text, ts })
    mergeText = merge
  }
  const updateCall = call => {
    call.input = truncateBlock(call.arguments, TOOL_TEXT_LIMIT)
    call.text = `${call.toolName} ${call.input.slice(0, 200)}`
  }
  const toolCall = (payload, ts) => {
    const fn = payload.function || payload
    const call = {
      role: 'tool_use',
      toolName: fn.name || '?',
      callId: payload.id || null,
      arguments: typeof fn.arguments === 'string' ? fn.arguments : JSON.stringify(fn.arguments ?? ''),
      ts,
    }
    updateCall(call)
    messages.push(call)
    if (call.callId) calls.set(call.callId, call)
    lastCall = call
    mergeText = false
  }
  const toolResult = (id, output, ts, isError = false) => {
    let raw = extractText(output)
    if (raw === '' && output != null && typeof output !== 'string') {
      try {
        raw = JSON.stringify(output)
      } catch {
        raw = String(output)
      }
    }
    const text = truncateBlock(raw, TOOL_TEXT_LIMIT)
    const call = calls.get(id)
    messages.push({
      role: 'tool_result',
      callId: id,
      toolName: call?.toolName,
      text,
      output: text,
      isError: isError === true,
      ts,
    })
    mergeText = false
  }

  for (const row of lines) {
    if (!row || typeof row !== 'object') continue
    const ts = row.time != null ? isoTime(row.time) : kimiTimestamp(row.timestamp)

    if (row.type === 'profile.bind' || row.type === 'llm.request') {
      model = row.model || model
      cwd = row.environmentDisclosure?.cwd || cwd
      thinkingEffort = row.thinkingEffort || thinkingEffort
      if (model) models.add(model)
      continue
    }
    if (row.type === 'usage.record') {
      const usage = row.usage || {}
      model = row.model || model
      if (model) models.add(model)
      usageRecords.push({
        model,
        ts,
        usage: normalizedUsage({
          input_tokens: usage.inputOther,
          output_tokens: usage.output,
          cache_read_input_tokens: usage.inputCacheRead,
          cache_creation_input_tokens: usage.inputCacheCreation,
          cache_write_1h_tokens: usage.inputCacheCreation1h,
        }, 'kimi'),
      })
      continue
    }
    if (row.type === 'token_counting.measured') continue
    if (row.type === 'turn.prompt') {
      pushText('user', extractText(row.input), ts)
      continue
    }
    if (row.type === 'agent.message.appended' && !hasPrompts && row.message?.message?.role === 'user') {
      pushText('user', extractText(row.message.message.content), ts)
      continue
    }
    if (row.type === 'context.append_loop_event') {
      const event = row.event || {}
      if (event.type === 'content.part') {
        if (event.part?.type === 'text') pushText('assistant', event.part.text, ts, true)
        else if (event.part?.type === 'think') pushText('thinking', event.part.think, ts, true)
      } else if (event.type === 'tool.call') {
        toolCall({
          id: event.toolCallId,
          function: { name: event.name, arguments: JSON.stringify(event.args || {}) },
        }, ts)
      } else if (event.type === 'tool.result') {
        toolResult(event.toolCallId, event.result?.output || event.result?.note, ts, event.result?.isError)
      } else if (event.type === 'step.begin' || event.type === 'step.end') {
        mergeText = false
        lastCall = null
      } else if (event.type === 'compaction.begin') {
        messages.push({ role: 'compaction', ts })
        mergeText = false
      }
      continue
    }
    if (row.type === 'subagent.spawned' || row.type === 'subagent.completed') {
      messages.push({
        role: 'subagent',
        event: row.type === 'subagent.spawned' ? 'started' : 'completed',
        agentId: row.subagentId,
        title: row.description || null,
        text: truncateBlock(row.resultSummary || '', TEXT_LIMIT),
        ts,
      })
      mergeText = false
      continue
    }

    const event = row.message
    if (event?.type) {
      const payload = event.payload || {}
      if (event.type === 'TurnBegin' || event.type === 'SteerInput') {
        pushText('user', extractText(payload.user_input), ts)
      } else if (event.type === 'TextPart') {
        pushText('assistant', payload.text, ts, true)
      } else if (event.type === 'ThinkPart') {
        pushText('thinking', payload.think, ts, true)
      } else if (event.type === 'ToolCall') {
        toolCall(payload, ts)
      } else if (event.type === 'ToolCallPart' && lastCall) {
        lastCall.arguments = (lastCall.arguments || '') + (payload.arguments_part || '')
        updateCall(lastCall)
      } else if (event.type === 'ToolResult') {
        const result = payload.return_value || {}
        toolResult(payload.tool_call_id, result.output || result.message, ts, result.is_error)
      } else if (event.type === 'StatusUpdate') {
        model = payload.model || model
        if (model) models.add(model)
        const usage = payload.token_usage
        if (usage) {
          usageRecords.push({
            model,
            ts,
            usage: normalizedUsage({
              input_tokens: usage.input_other,
              output_tokens: usage.output,
              cache_read_input_tokens: usage.input_cache_read,
              cache_creation_input_tokens: usage.input_cache_creation,
            }, 'kimi'),
          })
        }
      } else if (event.type === 'CompactionBegin') {
        messages.push({ role: 'compaction', ts })
        mergeText = false
      } else if (['StepBegin', 'TurnEnd', 'StepInterrupted'].includes(event.type)) {
        mergeText = false
        lastCall = null
      }
      continue
    }

    if (row.role === 'tool') {
      toolResult(row.tool_call_id, row.content, ts)
    } else if (row.role === 'user' || row.role === 'assistant') {
      if (Array.isArray(row.content)) {
        for (const part of row.content) {
          if (part?.type === 'think') pushText('thinking', part.think, ts)
          else if (part?.type === 'text') pushText(row.role, part.text, ts, true)
        }
      } else {
        pushText(row.role, extractText(row.content), ts)
      }
      for (const call of row.tool_calls || []) toolCall(call, ts)
      mergeText = false
    }
  }

  return {
    messages,
    usageRecords,
    model,
    models: [...models],
    cwd,
    thinkingEffort,
  }
}

/**
 * Parse JSON Lines without importing the shared parser twice.
 * @param file - the session file.
 * @returns parsed rows.
 */
function parseRows(file) {
  const content = fs.readFileSync(file, 'utf8')
  const rows = []
  for (const line of content.split('\n')) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    try {
      rows.push(JSON.parse(trimmed))
    } catch {
      /* Appended tail rows can be incomplete while the CLI writes. */
    }
  }
  return rows
}

/**
 * Convert a Kimi timestamp value.
 * @param value - seconds or a date string.
 * @returns the ISO timestamp.
 */
function kimiTimestamp(value) {
  return isoTime(typeof value === 'number' ? value * 1000 : value)
}

/**
 * Summarize one Kimi session for the list.
 * @param file - the session log.
 * @param stat - its current stat.
 * @param knownProjects - hashed directory to project path.
 * @returns the summary row.
 */
export function summarize(file, stat, knownProjects = projects()) {
  const parsed = parse(file)
  const turns = parsed.messages.filter(message => message.role === 'user' || message.role === 'assistant')
  if (parsed.messages.length === 0) return null
  const firstUser = turns.find(message => message.role === 'user')
  const lastAssistant = turns.filter(message => message.role === 'assistant').at(-1)
  const times = parsed.messages.map(message => message.ts).filter(Boolean)
  const { usage, cost } = summarizeUsage(parsed.usageRecords)
  const info = sessionInfo(file)
  const projectKey = path.basename(path.dirname(info.sessionDir ?? path.dirname(file)))
  const fallbackId = info.modern ? path.basename(info.sessionDir) : path.basename(file, '.jsonl')
  return {
    daily: dailyUsage(parsed.usageRecords, times.at(-1) ?? isoTime(stat.mtimeMs)),
    source: 'kimi',
    id: info.state.id || fallbackId,
    file,
    project: info.state.cwd || knownProjects.get(projectKey) || parsed.cwd || '',
    title: truncate(info.state.custom_title || info.legacy.title || firstUser?.text || '', 90),
    lastMessage: truncate(lastAssistant?.text || '', 140),
    firstTs: times[0] || isoTime(stat.birthtimeMs || stat.mtimeMs),
    lastTs: times.at(-1) || isoTime(stat.mtimeMs),
    turns: turns.length,
    model: parsed.model,
    models: parsed.models,
    thinkingEffort: parsed.thinkingEffort,
    usage,
    cost,
    sizeBytes: stat.size,
    sessionKind: info.subagent ? 'subagent' : 'agent',
    version: 'Kimi Code',
  }
}

/**
 * Render one Kimi session as normalized messages.
 * @param file - the session log.
 * @returns the message rows.
 */
export function detail(file) {
  return parse(file).messages
}

