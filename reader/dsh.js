/**
 * DSH's own event-sourced session logs (`session.v4.jsonl.zstd`).
 *
 * The remote cache stores the decompressed JSONL; this module only reads that
 * plain log. It normalizes the durable surface events into the viewer's message
 * shape: user and assistant text, reasoning, tool calls/results, and compaction.
 */

import { parseLines, extractText, isoTime, truncate, truncateBlock } from './shared.js'
import { dailyUsage, normalizedUsage, summarizeUsage } from './pricing.js'

const TEXT_LIMIT = 20_000
const TOOL_TEXT_LIMIT = 8_000

/** Text carried by one content block array. */
function contentText(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .filter(block => block?.type === 'text' && typeof block.text === 'string')
    .map(block => block.text)
    .join('')
}

/** Whether a surface event is an append-origin message. */
function isAppend(event) {
  return event.surfaceOp === undefined || event.surfaceOp === 'append'
}

/** The model named by one assistant message, request header, or selection. */
function modelOf(event) {
  return event?.data?.message?.source?.model
    || event?.data?.header?.config?.model
    || event?.data?.model
    || null
}

/**
 * Summarize one DSH session for the catalog.
 * @param file - decompressed JSONL cache path.
 * @param stat - remote mtime/size metadata.
 * @returns the summary row, or null.
 */
export function summarize(file, stat) {
  const events = parseLines(file)
  if (events.length === 0) return null
  let header = null
  let title = ''
  let providerTitle = ''
  let firstUserText = null
  let lastAssistantText = ''
  let firstTs = null
  let lastTs = null
  let userCount = 0
  let assistantCount = 0
  let turnCount = 0
  let model = null
  let thinkingEffort = null
  let contextTokens = null
  const models = new Set()
  const usageRecords = []

  for (const event of events) {
    if (event.type === 'session') header = event
    if (event.time != null) {
      if (firstTs === null) firstTs = isoTime(event.time)
      lastTs = isoTime(event.time)
    }
    if (event.type === 'session/title' && typeof event.data?.title === 'string' && event.data.title.trim() !== '') {
      title = event.data.title.trim()
      if (event.data.source?.kind === 'provider') providerTitle = title
    } else if (event.type === 'request/header') {
      const nextModel = event.data?.header?.config?.model
      if (typeof nextModel === 'string' && nextModel !== '') {
        model = nextModel
        models.add(nextModel)
      }
      const effort = event.data?.header?.config?.reasoningEffort
      if (typeof effort === 'string' && effort !== '') thinkingEffort = effort
    } else if (event.type === 'turn/start') {
      turnCount += 1
    } else if (event.type === 'user/message' && isAppend(event)) {
      if (event.data?.source?.kind !== 'user') continue
      const text = contentText(event.data?.content)
      if (text.trim() === '') continue
      userCount += 1
      if (firstUserText === null) firstUserText = text
    } else if (event.type === 'assistant/message' && isAppend(event)) {
      assistantCount += 1
      const message = event.data?.message
      const text = contentText(message?.content)
      if (text !== '') lastAssistantText = text
      const nextModel = message?.source?.model
      if (typeof nextModel === 'string' && nextModel !== '') {
        model = nextModel
        models.add(nextModel)
      }
      const usage = event.data?.usage
      if (usage !== null && typeof usage === 'object') {
        const total = Number(usage.totalTokens || 0)
        if (total > 0) contextTokens = total
        const raw = {
          input_tokens: Number(usage.inputTokens || 0),
          output_tokens: Number(usage.outputTokens || 0),
          cache_read_input_tokens: Number(usage.cacheReadTokens || 0),
          cache_creation_input_tokens: Number(usage.cacheWriteTokens || 0),
          total_tokens: total,
        }
        usageRecords.push({
          model: nextModel || model,
          usage: normalizedUsage(raw, 'dsh'),
          ts: event.time == null ? null : new Date(event.time).toISOString(),
        })
      }
    }
  }

  if (userCount === 0 && assistantCount === 0) return null
  const { usage, cost } = summarizeUsage(usageRecords)
  const turns = turnCount || userCount
  return {
    daily: dailyUsage(usageRecords, lastTs),
    source: 'dsh',
    id: typeof header?.id === 'string' ? header.id : file,
    file,
    project: typeof header?.cwd === 'string' ? header.cwd : '',
    title: truncate(providerTitle || title || firstUserText || '', 90),
    lastMessage: truncate(lastAssistantText, 140),
    firstTs: firstTs || isoTime(header?.createdAt) || isoTime(stat.mtimeMs),
    lastTs: lastTs || isoTime(stat.mtimeMs),
    turns,
    model,
    models: [...models],
    thinkingEffort,
    contextTokens,
    usage,
    cost,
    sizeBytes: stat.size,
    sessionKind: 'agent',
  }
}

/**
 * Render one DSH session's durable surface as normalized messages.
 * @param file - decompressed JSONL cache path.
 * @returns the message rows.
 */
export function detail(file) {
  const events = parseLines(file)
  const messages = []
  const seenCalls = new Set()

  const pushToolCall = (callId, name, argumentsText, ts) => {
    if (typeof callId !== 'string' || callId === '' || seenCalls.has(callId)) return
    seenCalls.add(callId)
    const input = truncateBlock(typeof argumentsText === 'string' ? argumentsText : JSON.stringify(argumentsText ?? {}), TOOL_TEXT_LIMIT)
    messages.push({
      role: 'tool_use',
      ts,
      toolName: typeof name === 'string' && name !== '' ? name : '?',
      callId,
      input,
      text: `${name || '?'} ${input.slice(0, 200)}`,
      images: [],
    })
  }

  for (const event of events) {
    const ts = event.time == null ? null : new Date(event.time).toISOString()
    if (event.type === 'user/message' && isAppend(event)) {
      if (event.data?.source?.kind !== 'user') continue
      const text = contentText(event.data?.content)
      if (text.trim() !== '') messages.push({ role: 'user', text: truncateBlock(text, TEXT_LIMIT), ts })
      continue
    }
    if (event.type === 'assistant/message' && isAppend(event)) {
      const content = event.data?.message?.content
      if (!Array.isArray(content)) continue
      for (const block of content) {
        if (block?.type === 'reasoning' && typeof block.text === 'string' && block.text.trim() !== '') {
          messages.push({ role: 'thinking', text: truncateBlock(block.text, 12_000), ts })
        } else if (block?.type === 'text' && typeof block.text === 'string' && block.text.trim() !== '') {
          messages.push({ role: 'assistant', text: truncateBlock(block.text, TEXT_LIMIT), ts })
        } else if (block?.type === 'tool-call') {
          pushToolCall(block.id, block.name, block.arguments, ts)
        }
      }
      continue
    }
    if (event.type === 'tool/call') {
      pushToolCall(event.data?.callId, event.data?.name, event.data?.arguments, ts)
      continue
    }
    if (event.type === 'tool/result' && isAppend(event)) {
      const message = event.data?.message
      const output = truncateBlock(extractText(message?.content ?? event.data?.content), TOOL_TEXT_LIMIT)
      messages.push({
        role: 'tool_result',
        ts,
        callId: typeof event.data?.toolCallId === 'string' ? event.data.toolCallId : message?.toolCallId ?? null,
        output,
        text: output,
        isError: message?.isError === true,
      })
      continue
    }
    if (event.type === 'compaction/summary') {
      const summary = truncateBlock(contentText(event.data?.summary), TEXT_LIMIT)
      messages.push({
        role: 'compaction',
        ts,
        trigger: 'auto',
        beforeTokens: Number.isFinite(event.data?.shadowedTokenCount) ? event.data.shadowedTokenCount : null,
        afterTokens: null,
        summary,
      })
    }
  }
  return messages
}
