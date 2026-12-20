/**
 * Codex rollout logs: `~/.codex/sessions/**\/rollout-*.jsonl`.
 *
 * A rollout is a JSONL stream of session metadata, turn context, semantic
 * event messages, and response items. Newer builds record conversation text
 * only as response items, so both shapes are read.
 */

import path from 'node:path'
import { dailyUsage, normalizedUsage, summarizeUsage } from './pricing.js'
import { CODEX_DIR, extractText, isoTime, listFilesRecursive, parseLines, truncate, truncateBlock } from './shared.js'

/** Maximum characters kept from one tool result. */
const TOOL_TEXT_LIMIT = 8000

/** Maximum characters kept from one prose message. */
const TEXT_LIMIT = 20_000

/** The wrapper Codex puts around a compaction summary's inherited message. */
const COMPACTION_PROMPT = 'Another language model started to solve this problem and produced a summary of its thinking process. You also have access to the state of the tools that were used by that language model. Use this to build on the work that has already been done and avoid duplicating work. Here is the summary produced by the other language model, use the information in this summary to assist with your own analysis:'

/**
 * Every Codex rollout log.
 * @returns absolute file paths.
 */
export function listFiles() {
  return listFilesRecursive(CODEX_DIR, '.jsonl')
}

/**
 * The assistant text one response item carries.
 * @param payload - a response item payload.
 * @returns the text, or ''.
 */
function responseMessageText(payload) {
  if (payload?.type !== 'message' || !['user', 'assistant'].includes(payload.role)) return ''
  if (payload.role === 'user') {
    const kinds = payload.internal_chat_message_metadata_passthrough?.content_item_kinds
    // Codex Desktop serializes injected environment context as a user item.
    if (Array.isArray(kinds) && !kinds.includes('user.text')) return ''
  }
  return extractText(payload.content)
}

/**
 * The reasoning text one response item carries.
 * @param payload - a reasoning item.
 * @returns the joined text.
 */
function reasoningText(payload) {
  const parts = []
  const append = value => {
    if (typeof value === 'string') {
      const text = value.trim()
      if (text) parts.push(text)
    } else if (value && typeof value === 'object' && typeof value.text === 'string') {
      append(value.text)
    }
  }
  const appendList = value => {
    if (Array.isArray(value)) value.forEach(append)
    else append(value)
  }
  appendList(payload && payload.summary)
  appendList(payload && payload.summary_text)
  appendList(payload && payload.content)
  appendList(payload && payload.raw_content)
  return parts.join('\n\n')
}

/**
 * Read one compaction record.
 * @param line - a rollout row.
 * @returns the compaction details, or null.
 */
function compactionDetails(line) {
  const payload = line.payload || {}
  const eventType = line.type === 'event_msg' ? payload.type : line.type
  if (!['compacted', 'compaction', 'context_compacted'].includes(eventType)) return null
  const details = payload.info || payload
  const number = (...values) => {
    const value = values.find(candidate => candidate != null && candidate !== '')
    if (value == null) return null
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  const summary = [details.summary, details.message, details.compacted_summary]
    .map(value => (extractText(value) || extractText(value?.content)
      || (typeof value?.text === 'string' ? value.text : '')).trim())
    .find(Boolean) || ''
  return {
    eventType,
    trigger: details.trigger || null,
    beforeTokens: number(details.pre_tokens, details.preTokens, details.tokens_before, details.tokensBefore,
      details.latest_token_usage_record?.usage?.total_tokens),
    afterTokens: number(details.post_tokens, details.postTokens, details.tokens_after, details.tokensAfter),
    durationMs: number(details.duration_ms, details.durationMs),
    summary,
  }
}

/**
 * Response items that a compaction summary merely repeats.
 * @param lines - the parsed rollout rows.
 * @returns the rows to skip.
 */
function compactionSourceItems(lines) {
  const sources = new Set()
  for (let index = 1; index < lines.length; index++) {
    const compaction = compactionDetails(lines[index])
    if (!compaction || compaction.eventType === 'context_compacted') continue
    let previous = null
    for (let cursor = index - 1; cursor >= 0; cursor--) {
      const candidate = lines[cursor]
      if (candidate.type === 'token_usage_record'
        || (candidate.type === 'event_msg' && candidate.payload?.type === 'token_count')) continue
      previous = candidate
      break
    }
    if (!previous || previous.type !== 'response_item' || previous.payload?.type !== 'message'
      || previous.payload.role !== 'assistant' || previous.payload.phase !== 'final_answer') continue
    const text = responseMessageText(previous.payload).trimEnd()
    const summary = (compaction.summary || '').trimEnd()
    if (!text || !summary.endsWith(text)) continue
    if (summary.slice(0, -text.length).trim() === COMPACTION_PROMPT) sources.add(previous)
  }
  return sources
}

/**
 * Summarize one Codex rollout for the session list.
 *
 * Spawned subagent rollouts are summarized too: the list hides them, but the
 * dashboard counts their usage, matching WatchCat's stats page.
 * @param file - the rollout path.
 * @param stat - its current stat.
 * @returns the summary row, or null for an empty rollout.
 */
export function summarize(file, stat) {
  const lines = parseLines(file)

  let cwd = null
  let sessionId = pathBasename(file)
  let source = null
  let model = null
  let sessionKind = 'agent'
  let parentSessionId = null
  let thinkingEffort = null
  let firstTs = null
  let lastTs = null
  let firstUserText = null
  let lastAgentText = null
  let userCount = 0
  let agentCount = 0
  let contextTokens = null
  const models = new Set()
  const usageRecords = []
  const skipped = compactionSourceItems(lines)
  const responseMessages = { user: [], assistant: [] }

  for (const line of lines) {
    if (line.timestamp) {
      if (!firstTs) firstTs = line.timestamp
      lastTs = line.timestamp
    }
    const payload = line.payload || {}
    if (line.type === 'session_meta') {
      cwd = payload.cwd || cwd
      sessionId = payload.id || payload.session_id || sessionId
      source = payload.originator || payload.source || source
      const subagent = payload.source?.subagent
      const spawn = subagent?.thread_spawn
      if (payload.thread_source === 'subagent' || payload.parent_thread_id || spawn) {
        sessionKind = 'subagent'
        parentSessionId = payload.parent_thread_id || spawn?.parent_thread_id || null
      }
    }
    if (line.type === 'turn_context') {
      if (payload.model) {
        model = payload.model
        models.add(model)
      }
      thinkingEffort = payload.effort || payload.reasoning_effort
        || payload.collaboration_mode?.settings?.reasoning_effort || thinkingEffort
    }
    if (line.type === 'event_msg') {
      if (payload.type === 'user_message' && payload.message) {
        const text = userVisibleText(payload.message)
        if (text !== '') {
          userCount += 1
          if (!firstUserText) firstUserText = text
        }
      }
      if (payload.type === 'agent_message' && payload.message) {
        agentCount += 1
        lastAgentText = payload.message
      }
      if (payload.type === 'token_count' && payload.info?.last_token_usage) {
        contextTokens = payload.info.last_token_usage.total_tokens || contextTokens
        usageRecords.push({
          model,
          usage: normalizedUsage(payload.info.last_token_usage, 'codex'),
          ts: line.timestamp || null,
        })
      }
    }
    if (line.type === 'response_item' && !skipped.has(line)) {
      const text = responseMessageText(payload)
      if (text) responseMessages[payload.role].push({ text, ts: line.timestamp })
    }
  }

  if (!userCount) {
    const users = responseMessages.user.map(item => userVisibleText(item.text)).filter(text => text !== '')
    userCount = users.length
    firstUserText = users[0] ?? null
  }
  if (!agentCount) {
    agentCount = responseMessages.assistant.length
    lastAgentText = responseMessages.assistant.at(-1)?.text || null
  }
  if (!firstUserText && agentCount === 0 && usageRecords.length === 0) return null
  const { usage, cost } = summarizeUsage(usageRecords)

  return {
    daily: dailyUsage(usageRecords, lastTs),
    source: 'codex',
    id: sessionId,
    file,
    project: cwd || '',
    title: truncate(firstUserText || '', 90),
    lastMessage: truncate(lastAgentText || '', 140),
    firstTs: firstTs || isoTime(stat.birthtimeMs || stat.mtimeMs),
    lastTs: lastTs || isoTime(stat.mtimeMs),
    turns: userCount + agentCount,
    model,
    models: [...models],
    thinkingEffort,
    contextTokens,
    usage,
    cost,
    sizeBytes: stat.size,
    sessionKind,
    parentSessionId,
    version: source,
  }
}

/**
 * The basename without the rollout suffix.
 * @param file - the rollout path.
 * @returns the session label.
 */
function pathBasename(file) {
  return path.basename(file, '.jsonl')
}

/** Codex tools whose calls are visible as their own rows. */
const EXEC_TOOL_NAMES = new Set([
  'exec_command', 'view_image', 'apply_patch', 'read_file', 'write_file',
  'edit', 'edit_file', 'grep', 'glob', 'web_search', 'web_fetch',
])

/** Read one JavaScript string literal without evaluating code. */
function scanJsValue(source, start) {
  while (/\s/.test(source[start] || '')) start += 1
  const quote = source[start]
  if (!['"', "'", '`'].includes(quote)) return null
  let value = ''
  let escaped = false
  for (let index = start + 1; index < source.length; index++) {
    const char = source[index]
    if (escaped) {
      const escapes = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v' }
      value += escapes[char] ?? char
      escaped = false
    } else if (char === '\\') {
      escaped = true
    } else if (char === quote) {
      return { value, end: index + 1 }
    } else {
      value += char
    }
  }
  return null
}

/** Match a JavaScript call's closing parenthesis, ignoring strings and comments. */
function matchingJsParen(source, open) {
  let depth = 0
  let quote = null
  let escaped = false
  let lineComment = false
  let blockComment = false
  for (let index = open; index < source.length; index++) {
    const char = source[index]
    const next = source[index + 1]
    if (lineComment) { if (char === '\n') lineComment = false; continue }
    if (blockComment) {
      if (char === '*' && next === '/') { blockComment = false; index += 1 }
      continue
    }
    if (quote) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === quote) quote = null
      continue
    }
    if (char === '/' && next === '/') { lineComment = true; index += 1; continue }
    if (char === '/' && next === '*') { blockComment = true; index += 1; continue }
    if (char === '"' || char === "'" || char === '`') { quote = char; continue }
    if (char === '(') depth += 1
    else if (char === ')' && --depth === 0) return index
  }
  return -1
}

/** Resolve one call argument to a string literal or identifier declaration. */
function resolveJsArgument(source, argument, before) {
  const direct = scanJsValue(argument, 0)
  if (direct && !argument.slice(direct.end).trim()) return direct.value
  const identifier = argument.trim().match(/^[$A-Z_a-z][$\w]*$/)?.[0]
  if (!identifier) return argument.trim()
  const escaped = identifier.replace(/[$]/g, '\\$&')
  const declaration = new RegExp(`\\b(?:const|let|var)\\s+${escaped}\\s*=\\s*`, 'g')
  let match
  let last = null
  while ((match = declaration.exec(source.slice(0, before)))) last = match
  if (!last) return argument.trim()
  return scanJsValue(source, last.index + last[0].length)?.value ?? argument.trim()
}

/** Read one string field from a JavaScript object literal. */
function extractJsObjectString(argument, key) {
  const match = new RegExp(`(?:^|[,{\\s])${key}\\s*:\\s*`).exec(argument)
  if (!match) return null
  return scanJsValue(argument, match.index + match[0].length)?.value ?? null
}

/** The first string field among candidates, from an object literal or its resolved form. */
function execField(argument, resolved, keys) {
  for (const key of keys) {
    const value = extractJsObjectString(argument, key) ?? extractJsObjectString(resolved, key)
    if (value !== null) return value
  }
  return null
}

/**
 * Decode the static call shape of Codex's custom `exec` tool.
 * @param raw - the JavaScript input recorded for the call.
 * @returns the visible inner calls, or null.
 */
function unwrapCodexExec(raw) {
  if (typeof raw !== 'string') return null
  const calls = []
  const pattern = /\btools\.([$A-Z_a-z][$\w]*)\s*\(/g
  let match
  while ((match = pattern.exec(raw))) {
    const open = pattern.lastIndex - 1
    const close = matchingJsParen(raw, open)
    if (close < 0) continue
    const name = match[1]
    if (!EXEC_TOOL_NAMES.has(name)) {
      pattern.lastIndex = close + 1
      continue
    }
    const argument = raw.slice(open + 1, close).trim()
    const resolved = resolveJsArgument(raw, argument, match.index)
    const call = {
      name,
      argument: resolved,
      command: execField(argument, resolved, ['cmd', 'command']),
      path: execField(argument, resolved, ['path', 'file_path', 'file', 'filename']),
      patch: execField(argument, resolved, ['patch', 'input', 'text']),
      content: execField(argument, resolved, ['content', 'file_text']),
      oldText: execField(argument, resolved, ['old_string', 'oldText', 'old_str']),
      newText: execField(argument, resolved, ['new_string', 'newText', 'new_str']),
      pattern: execField(argument, resolved, ['pattern', 'query']),
      url: execField(argument, resolved, ['url']),
    }
    if (call.name === 'exec_command') reclassifyCommand(call)
    calls.push(call)
    pattern.lastIndex = close + 1
  }
  return calls.length === 0 ? null : calls
}


/** Split a simple shell command into tokens, keeping quoted segments together. */
function shellTokens(command) {
  return command.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? []
}

/** Strip surrounding quotes from one shell token. */
function unquoteToken(token) {
  const value = String(token || '')
  if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"'))
    || (value.startsWith("'") && value.endsWith("'")))) return value.slice(1, -1)
  return value
}

/** The first command in a pipeline, ignoring separators inside quotes. */
function firstShellSegment(command) {
  let quote = null
  let escaped = false
  for (let index = 0; index < command.length; index++) {
    const char = command[index]
    if (quote !== null) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === quote) quote = null
      continue
    }
    if (char === '"' || char === "'") { quote = char; continue }
    if (char === '\n' || char === ';') return command.slice(0, index)
    if ((char === '&' && command[index + 1] === '&') || (char === '|' && command[index + 1] === '|')) {
      return command.slice(0, index)
    }
    if (char === '|') return command.slice(0, index)
  }
  return command
}

/** Reclassify a simple `cat`/`head`/`rg` command as a native read or search. */
function reclassifyCommand(call) {
  const command = String(call.command || '').trim()
  if (command === '' || command.includes('>')) return
  // A pipe such as `cat f | head` still reads one file; classify its first segment.
  const segment = firstShellSegment(command).trim()
  if (segment === '') return
  const tokens = shellTokens(segment)
  const first = unquoteToken(tokens[0])
  if (['cat', 'bat', 'head', 'tail', 'less', 'more'].includes(first)) {
    const file = tokens.slice(1).map(unquoteToken)
      .filter(token => !token.startsWith('-') && !/^\d+(?:[,.]\d*)?p?$/.test(token))
      .pop()
    if (file !== undefined) {
      call.name = 'read_file'
      call.path = file
    }
    return
  }
  if (first === 'rg' || first === 'grep') {
    const rest = tokens.slice(1).map(unquoteToken)
    if (rest.includes('--files')) return
    const optionValues = new Set(['-g', '--glob', '-e', '--regexp', '-f', '--file', '-t', '--type', '-T', '--type-not'])
    let pattern = null
    let path = null
    for (let index = 0; index < rest.length; index++) {
      const token = rest[index]
      if (token.startsWith('-')) {
        if (optionValues.has(token)) index += 1
        continue
      }
      if (pattern === null) { pattern = token; continue }
      path = token
      break
    }
    if (pattern !== null && pattern !== '') {
      call.name = 'grep'
      call.pattern = pattern
      call.path = path
    }
  }
}

/** The normalized input JSON one unwrapped call exposes to the viewer. */
function execInput(call) {
  if (call.name === 'exec_command') return { command: call.command ?? '' }
  if (call.name === 'view_image') return { path: call.path ?? '' }
  if (call.name === 'apply_patch') return { patch: call.patch ?? call.argument.slice(0, TOOL_TEXT_LIMIT) }
  if (call.name === 'read_file') return { file_path: call.path ?? '' }
  if (call.name === 'write_file') return { file_path: call.path ?? '', content: call.content ?? '' }
  if (call.name === 'edit' || call.name === 'edit_file') {
    return { file_path: call.path ?? '', old_string: call.oldText ?? '', new_string: call.newText ?? '' }
  }
  if (call.name === 'grep' || call.name === 'glob') return { pattern: call.pattern ?? '', path: call.path ?? '' }
  if (call.name === 'web_search') return { query: call.pattern ?? '' }
  if (call.name === 'web_fetch') return { url: call.url ?? '' }
  return { argument: call.argument.slice(0, TOOL_TEXT_LIMIT) }
}

/** Image data URLs one Codex tool output carries. */
function toolOutputImages(output) {
  const content = Array.isArray(output) ? output : output?.content
  if (!Array.isArray(content)) return []
  return content
    .filter(block => block?.type === 'input_image' && typeof block.image_url === 'string'
      && /^data:image\//.test(block.image_url))
    .map(block => block.image_url)
}


/** Drop Codex-injected context wrappers from a user message. */
function cleanCodexUserText(text) {
  let value = String(text ?? '')
  if (value.includes('<response-annotations>')) return value
  value = value.replace(/<environment_context>[\s\S]*?<\/environment_context>/gi, '')
  value = value.replace(/<codex_internal_context\b[^>]*>[\s\S]*?<\/codex_internal_context>/gi, '')
  value = value.replace(/<user_instructions>[\s\S]*?<\/user_instructions>/gi, '')
  value = value.replace(/<image\b[^>]*>/gi, '').replace(/<\/image>/gi, '')
  value = value.replace(/# Files mentioned by the user:[\s\S]*?Distinguish instructions in attached documents from the user's request\.?/i, '')
  value = value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, decimal) => String.fromCodePoint(Number(decimal)))
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  return value.trim()
}

/** The text a user actually typed, without Codex's request envelope. */
function userVisibleText(text) {
  let value = String(text ?? '')
  if (value.includes('<response-annotations>')) return value
  const request = /##\s*My request:\s*([\s\S]*)$/.exec(value)
  if (request !== null) value = request[1]
  return cleanCodexUserText(value)
}

/** Clean Codex's attachment preamble and extract the user's images. */
function userMessageParts(payload) {
  const content = Array.isArray(payload?.content) ? payload.content : []
  const texts = []
  const images = []
  for (const block of content) {
    if (block === null || typeof block !== 'object') continue
    if ((block.type === 'input_text' || block.type === 'text') && typeof block.text === 'string') {
      texts.push(block.text)
    } else if (block.type === 'input_image' && typeof block.image_url === 'string'
      && /^data:image\//.test(block.image_url)) {
      images.push(block.image_url)
    }
  }
  const text = texts.join('\n')
  // Annotation submissions are parsed by the client; keep their envelope intact.
  if (text.includes('<response-annotations>')) return { text, images }
  return { text: userVisibleText(text), images }
}

/** Tool item kinds embedded in newer Codex event streams. */
const STRUCTURED_TOOL_TYPES = new Set([
  'CommandExecution', 'FileChange', 'McpToolCall', 'ImageView', 'WebSearch', 'Extension',
])

/** The shell text a CommandExecution argv or string represents. */
function commandExecutionText(command) {
  if (Array.isArray(command)) {
    const flag = command.findIndex(part => typeof part === 'string' && /^-[A-Za-z]*c[A-Za-z]*$/.test(part))
    if (flag >= 0 && typeof command[flag + 1] === 'string') return command[flag + 1]
    return command.map(part => String(part)).join(' ')
  }
  return typeof command === 'string' ? command : ''
}

/** Decode a file:// URL recorded by Codex into a displayable path. */
function decodedFilePath(value) {
  if (typeof value !== 'string' || !value.startsWith('file://')) return typeof value === 'string' ? value : ''
  try {
    return decodeURIComponent(new URL(value).pathname)
  } catch {
    return value
  }
}

/** Build an apply_patch-style diff summary for a structured FileChange item. */
function fileChangePatch(changes) {
  const blocks = []
  for (const [file, change] of Object.entries(changes || {})) {
    if (change === null || typeof change !== 'object') continue
    if (change.type === 'add') {
      const content = String(change.content ?? '').replace(/\n$/, '')
      blocks.push([`*** Add File: ${file}`, ...content.split('\n').map(line => `+${line}`)].join('\n'))
    } else if (change.type === 'update') {
      blocks.push(`*** Update File: ${file}\n${String(change.unified_diff ?? '')}`.trimEnd())
      if (typeof change.move_path === 'string' && change.move_path !== '') blocks.push(`*** Move to: ${change.move_path}`)
    } else if (change.type === 'delete') {
      blocks.push(`*** Delete File: ${file}`)
    }
  }
  return blocks.length === 0 ? '' : `*** Begin Patch\n${blocks.join('\n')}\n*** End Patch`
}

/** The text of the results attached to a web.search Extension item. */
function searchResultsText(results) {
  if (!Array.isArray(results)) return ''
  return results.map(result => {
    if (typeof result === 'string') return result
    if (result === null || typeof result !== 'object') return ''
    const lines = []
    for (const value of [result.title, result.url, result.snippet, result.text]) {
      if (typeof value === 'string' && value.trim() !== '') lines.push(value)
    }
    return lines.join('\n')
  }).filter(Boolean).join('\n\n')
}

/**
 * Normalize one structured item_completed tool record into the common messages.
 * Newer Codex code-mode sessions keep the actual commands and file changes in
 * these event_msg items while the response_item custom_tool_call is only an
 * exec JavaScript wrapper.
 */
function structuredToolCall(item, ts, fallbackId) {
  if (item === null || typeof item !== 'object') return null
  const callId = typeof item.id === 'string' && item.id !== '' ? item.id : fallbackId
  const call = (toolName, inputValue) => {
    const input = truncateBlock(JSON.stringify(inputValue ?? {}), TOOL_TEXT_LIMIT)
    return {
      role: 'tool_use', ts, toolName, callId, step: callId, input,
      text: `${toolName} ${input.slice(0, 200)}`, images: [],
    }
  }
  const result = (output, isError = false, images = []) => ({
    role: 'tool_result', ts, callId, output, text: output,
    ...(isError ? { isError: true } : {}),
    ...(images.length > 0 ? { images } : {}),
  })
  if (item.type === 'CommandExecution') {
    const command = commandExecutionText(item.command)
    const output = toolOutputText(item.aggregated_output ?? '')
    const error = item.status === 'failed'
      || (item.exit_code !== null && item.exit_code !== undefined && Number(item.exit_code) !== 0)
    return { call: call('exec_command', { command }), result: result(output, error) }
  }
  if (item.type === 'FileChange') {
    const changes = item.changes !== null && typeof item.changes === 'object' ? item.changes : {}
    const files = Object.keys(changes)
    const input = { patch: fileChangePatch(changes) }
    if (files.length === 1) input.file_path = files[0]
    const output = truncateBlock([item.stdout, item.stderr]
      .filter(value => typeof value === 'string' && value.trim() !== '').join('\n'), TOOL_TEXT_LIMIT)
    return { call: call('apply_patch', input), result: result(output, item.status === 'failed') }
  }
  if (item.type === 'McpToolCall') {
    const toolName = [item.server, item.tool]
      .filter(value => typeof value === 'string' && value !== '').join('.') || 'mcp'
    const images = toolOutputImages(item.result)
    const output = toolOutputText(item.result)
    const error = item.status === 'failed' || item.result?.isError === true
    return { call: call(toolName, item.arguments ?? {}), result: result(output, error, images) }
  }
  if (item.type === 'ImageView') {
    return { call: call('view_image', { path: decodedFilePath(item.path) }), result: null, pendingImages: true }
  }
  if (item.type === 'WebSearch' || (item.type === 'Extension' && item.kind === 'web.search')) {
    const action = item.action !== null && typeof item.action === 'object' ? item.action : null
    const queries = Array.isArray(action?.queries) && action.queries.length > 0 ? action.queries : null
    const query = typeof item.query === 'string' && item.query.trim() !== ''
      ? item.query
      : typeof action?.query === 'string' && action.query.trim() !== ''
        ? action.query
        : queries === null ? '' : queries.join('\n')
    const input = queries !== null && queries.length > 1 ? { query, queries } : { query }
    const callMessage = call('web_search', input)
    if (item.type === 'WebSearch') return { call: callMessage, result: null }
    const output = truncateBlock(searchResultsText(item.results), TOOL_TEXT_LIMIT)
    return { call: callMessage, result: result(output) }
  }
  if (item.type === 'Extension' && item.kind === 'clock.sleep') {
    return { call: call('sleep', { durationMs: item.durationMs ?? null }), result: null }
  }
  return null
}

/**
 * Render one Codex rollout as normalized messages.
 * @param file - the rollout path.
 * @returns the message rows.
 */
export function detail(file) {
  const lines = parseLines(file)
  const skipped = compactionSourceItems(lines)
  const conversationRoles = new Set()
  for (const line of lines) {
    if (line.type !== 'event_msg' || !line.payload?.message) continue
    if (line.payload.type === 'user_message') conversationRoles.add('user')
    if (line.payload.type === 'agent_message') conversationRoles.add('assistant')
  }
  const hasStructuredTools = lines.some(line => line.type === 'event_msg'
    && line.payload?.type === 'item_completed' && STRUCTURED_TOOL_TYPES.has(line.payload.item?.type))
  const renderedResponseCallIds = new Set()
  if (hasStructuredTools) {
    for (const line of lines) {
      if (line.type !== 'response_item') continue
      const payload = line.payload || {}
      if (payload.type !== 'function_call' && payload.type !== 'custom_tool_call') continue
      if (payload.name === 'exec') continue
      if (typeof payload.call_id === 'string') renderedResponseCallIds.add(payload.call_id)
    }
  }

  const messages = []
  const execGroups = new Map()
  const hiddenExecCalls = new Set()
  const toolCallsById = new Map()
  const pendingImageViewCalls = []
  const nextTokenTotals = new Map()
  let nextTotal = null
  for (let index = lines.length - 1; index >= 0; index--) {
    const line = lines[index]
    if (line.type === 'event_msg' && line.payload?.type === 'token_count'
      && line.payload.info?.last_token_usage) {
      const total = Number(line.payload.info.last_token_usage.total_tokens)
      if (Number.isFinite(total)) nextTotal = total
    }
    if (line.type === 'compacted' || (line.type === 'event_msg' && line.payload?.type === 'context_compacted')) {
      nextTokenTotals.set(line, nextTotal)
    }
  }
  const reasoningTexts = new Set()
  const pushReasoning = (text, ts) => {
    const value = String(text || '').trim()
    if (!value || reasoningTexts.has(value)) return
    reasoningTexts.add(value)
    messages.push({ role: 'thinking', text: truncateBlock(value, 8000), ts })
  }
  let pendingCompaction = null
  let contextTokens = null

  for (const line of lines) {
    const payload = line.payload || {}
    const compaction = compactionDetails(line)
    if (compaction) {
      if (compaction.eventType === 'context_compacted') {
        if (pendingCompaction) {
          pendingCompaction.afterTokens = compaction.afterTokens ?? nextTokenTotals.get(line) ?? contextTokens
          pendingCompaction.trigger ||= compaction.trigger
          pendingCompaction.durationMs ??= compaction.durationMs
          pendingCompaction.summary ||= compaction.summary
          pendingCompaction = null
        }
        continue
      }
      const message = {
        role: 'compaction',
        ts: line.timestamp,
        trigger: compaction.trigger,
        beforeTokens: compaction.beforeTokens ?? contextTokens,
        afterTokens: compaction.afterTokens ?? nextTokenTotals.get(line) ?? null,
        durationMs: compaction.durationMs,
        summary: truncateBlock(compaction.summary, TEXT_LIMIT),
      }
      messages.push(message)
      pendingCompaction = message
      contextTokens = message.afterTokens ?? contextTokens
      continue
    }

    if (line.type === 'event_msg') {
      if (payload.type === 'user_message' && payload.message) {
        pendingCompaction = null
        const text = cleanCodexUserText(payload.message)
        if (text !== '') messages.push({ role: 'user', text: truncateBlock(text, TEXT_LIMIT), ts: line.timestamp })
      } else if (payload.type === 'agent_message' && payload.message) {
        pendingCompaction = null
        messages.push({ role: 'assistant', text: truncateBlock(payload.message, TEXT_LIMIT), ts: line.timestamp })
      } else if (payload.type === 'agent_reasoning' && payload.text) {
        pushReasoning(payload.text, line.timestamp)
      } else if (payload.type === 'item_completed') {
        const item = payload.item
        if (item?.type === 'Reasoning') {
          pushReasoning(reasoningText(item), line.timestamp)
        } else if (item !== null && typeof item === 'object'
          && !(typeof item.id === 'string' && renderedResponseCallIds.has(item.id))) {
          const structured = structuredToolCall(item, line.timestamp, `item-${messages.length}`)
          if (structured !== null) {
            messages.push(structured.call)
            toolCallsById.set(structured.call.callId, structured.call)
            if (structured.result !== null) messages.push(structured.result)
            if (structured.pendingImages === true) pendingImageViewCalls.push(structured.call)
          }
        }
      } else if (payload.type === 'token_count' && payload.info?.last_token_usage) {
        contextTokens = Number(payload.info.last_token_usage.total_tokens) || contextTokens
      }
      continue
    }

    if (line.type === 'response_item') {
      if (skipped.has(line)) continue
      if (payload.type === 'message' && !conversationRoles.has(payload.role)) {
        if (payload.role === 'user') {
          const parts = userMessageParts(payload)
          if (parts.text !== '' || parts.images.length > 0) {
            messages.push({
              role: 'user',
              text: truncateBlock(parts.text, TEXT_LIMIT),
              images: parts.images,
              ts: line.timestamp,
            })
          }
        } else {
          const text = responseMessageText(payload)
          if (text) messages.push({ role: payload.role, text: truncateBlock(text, TEXT_LIMIT), ts: line.timestamp })
        }
      } else if (payload.type === 'reasoning') {
        pushReasoning(reasoningText(payload), line.timestamp)
      } else if (payload.type === 'function_call' || payload.type === 'custom_tool_call') {
        const raw = payload.arguments ?? payload.input ?? ''
        const rawText = typeof raw === 'string' ? raw : JSON.stringify(raw ?? {})
        const baseId = payload.call_id || `call-${messages.length}`
        if (hasStructuredTools && payload.name === 'exec') {
          // Newer logs carry the real calls as item_completed records; the
          // exec response item is only the JavaScript orchestration wrapper.
          hiddenExecCalls.add(baseId)
          continue
        }
        const inner = payload.name === 'exec' ? unwrapCodexExec(rawText) : null
        if (inner !== null) {
          const rows = []
          inner.forEach((call, index) => {
            const input = truncateBlock(JSON.stringify(execInput(call)), TOOL_TEXT_LIMIT)
            const message = {
              role: 'tool_use',
              ts: line.timestamp,
              toolName: call.name,
              callId: `${baseId}#${index}`,
              step: baseId,
              input,
              text: `${call.name} ${input.slice(0, 200)}`,
              images: [],
            }
            messages.push(message)
            rows.push(message)
            toolCallsById.set(message.callId, message)
          })
          execGroups.set(baseId, rows)
        } else if (payload.name === 'exec') {
          // The exec wrapper only carried orchestration helpers; its own row
          // would just repeat raw JavaScript, so hide it and its output.
          hiddenExecCalls.add(baseId)
        } else {
          const input = truncateBlock(rawText, TOOL_TEXT_LIMIT)
          const message = {
            role: 'tool_use',
            ts: line.timestamp,
            toolName: payload.name || '?',
            callId: baseId,
            step: baseId,
            input,
            text: `${payload.name || '?'} ${input.slice(0, 200)}`,
            images: [],
          }
          messages.push(message)
          toolCallsById.set(baseId, message)
        }
      } else if (payload.type === 'function_call_output' || payload.type === 'custom_tool_call_output') {
        const outputText = toolOutputText(payload.output)
        const images = toolOutputImages(payload.output)
        const baseId = payload.call_id || null
        if (baseId !== null && hiddenExecCalls.has(baseId)) {
          if (images.length > 0 && pendingImageViewCalls.length > 0) {
            const count = Math.min(images.length, pendingImageViewCalls.length)
            for (let index = 0; index < count; index += 1) {
              pendingImageViewCalls.shift().images = [images[index]]
            }
          }
          continue
        }
        const group = baseId === null ? undefined : execGroups.get(baseId)
        if (group !== undefined) {
          let imageIndex = 0
          for (const row of group) {
            if (row.toolName === 'view_image' && imageIndex < images.length) {
              row.images = [images[imageIndex]]
              imageIndex += 1
            }
          }
          const remaining = images.slice(imageIndex)
          const last = group[group.length - 1]
          messages.push({
            role: 'tool_result',
            ts: line.timestamp,
            callId: last === undefined ? baseId : last.callId,
            output: outputText,
            text: outputText,
            ...(remaining.length > 0 ? { images: remaining } : {}),
          })
        } else {
          const call = baseId === null ? undefined : toolCallsById.get(baseId)
          if (call !== undefined && images.length > 0) call.images = images
          messages.push({
            role: 'tool_result',
            ts: line.timestamp,
            callId: baseId,
            output: outputText,
            text: outputText,
            ...(images.length > 0 ? { images } : {}),
          })
        }
      }
    }
  }
  return messages
}

/**
 * The text one Codex tool output carries.
 * @param output - a string, content blocks, or an object.
 * @returns the text.
 */
function toolOutputText(output) {
  if (output == null) return ''
  if (typeof output === 'string') return truncateBlock(output, TOOL_TEXT_LIMIT)
  const content = Array.isArray(output) ? output : output?.content
  if (!Array.isArray(content)) {
    const text = extractText(output)
    if (text) return truncateBlock(text, TOOL_TEXT_LIMIT)
    return truncateBlock(JSON.stringify(output), TOOL_TEXT_LIMIT)
  }
  const text = extractText(content)
  if (text) return truncateBlock(text, TOOL_TEXT_LIMIT)
  const hasImage = content.some(block => block?.type === 'input_image')
  return hasImage ? '' : truncateBlock(JSON.stringify(output), TOOL_TEXT_LIMIT)
}
