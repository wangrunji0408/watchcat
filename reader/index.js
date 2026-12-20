/**
 * Local, read-only session catalog for the other agent harnesses on this
 * machine: Claude Code, Codex, Kimi Code, Cetus, OpenClaw, and Hermes.
 *
 * This module owns discovery, the per-file summary cache, workspace grouping,
 * and the source dispatch for one session's transcript. It reads files and the
 * Hermes SQLite database only; it never writes, starts a process, or reaches
 * the network.
 */

import fs from 'node:fs'
import path from 'node:path'
import * as claude from './claude.js'
import * as codex from './codex.js'
import * as dsh from './dsh.js'
import * as hermes from './hermes.js'
import * as kimi from './kimi.js'
import * as openclaw from './openclaw.js'
import * as remote from './remote.js'
import { statsFromSessions } from './stats.js'
import {
  CETUS_DIR, CLAUDE_DIR, CODEX_DIR, HERMES_DB, HOME, KIMI_CODE_DIR, KIMI_DIR,
  OPENCLAW_AGENTS_DIR, projectLabel, safeReadDir,
} from './shared.js'

/** Summary cache: file path to the stat key and summary it produced. */
const summaries = new Map()

/** A session list call within this window reuses the Hermes database read. */
const HERMES_CACHE_MS = 3000
let hermesCache = { at: 0, sessions: [] }

/**
 * The current stat of one file.
 * @param file - the absolute path.
 * @returns its stat, or null when it vanished.
 */
function statOf(file) {
  try {
    return fs.statSync(file)
  } catch {
    return null
  }
}

/**
 * Summarize one file through the cache, keyed by modification time and size.
 * @param file - the absolute path.
 * @param source - the reader id.
 * @param stat - its current stat.
 * @returns the summary row, or null.
 */
function cachedSummary(file, source, stat) {
  const cached = summaries.get(file)
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached.summary
  let summary = null
  try {
    if (source === 'claude') summary = claude.summarize(file, stat)
    else if (source === 'codex') summary = codex.summarize(file, stat)
    else if (source === 'kimi') summary = kimi.summarize(file, stat, kimiProjects())
    else if (source === 'openclaw') summary = openclaw.summarize(file, stat, 'openclaw')
    else if (source === 'cetus') summary = openclaw.summarize(file, stat, 'cetus')
  } catch {
    summary = null
  }
  summaries.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, summary })
  return summary
}

/** Cached Kimi project map, re-read only when a session is summarized. */
let kimiProjectCache
/**
 * The Kimi project directory map.
 * @returns hashed directory to project path.
 */
function kimiProjects() {
  if (kimiProjectCache === undefined) kimiProjectCache = kimi.projects()
  return kimiProjectCache
}

/**
 * Codex thread titles from its index and state database.
 * @returns thread id to title.
 */
let codexTitleCache = { at: 0, titles: new Map() }

function codexTitles() {
  if (Date.now() - codexTitleCache.at < 60_000) return codexTitleCache.titles
  const titles = new Map()
  const codexHome = path.resolve(process.env.CODEX_HOME || path.join(HOME, '.codex'))
  try {
    const content = fs.readFileSync(path.join(codexHome, 'session_index.jsonl'), 'utf8')
    for (const line of content.split('\n')) {
      const trimmed = line.trim()
      if (trimmed === '') continue
      try {
        const row = JSON.parse(trimmed)
        if (typeof row.id === 'string' && typeof row.thread_name === 'string' && row.thread_name.trim()) {
          titles.set(row.id, row.thread_name.trim())
        }
      } catch {
        /* A partially written index row is expected. */
      }
    }
  } catch {
    /* The index is optional. */
  }
  const databases = safeReadDir(codexHome)
    .filter(entry => entry.isFile() && /^state_\d+\.sqlite$/.test(entry.name))
    .sort((left, right) => Number(right.name.match(/\d+/)[0]) - Number(left.name.match(/\d+/)[0]))
  for (const database of databases) {
    let handle
    try {
      const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
      handle = new DatabaseSync(path.join(codexHome, database.name), { readOnly: true })
      const columns = handle.prepare('PRAGMA table_info(threads)').all()
      const query = columns.some(column => column.name === 'name')
        ? 'SELECT id, title, name FROM threads'
        : 'SELECT id, title FROM threads'
      for (const row of handle.prepare(query).all()) {
        const title = typeof row.name === 'string' && row.name.trim() ? row.name : row.title
        if (typeof row.id === 'string' && typeof title === 'string' && title.trim()) {
          titles.set(row.id, title.trim())
        }
      }
      codexTitleCache = { at: Date.now(), titles }
      return titles
    } catch {
      /* Older runtimes or mid-write databases keep the title index only. */
    } finally {
      if (handle) {
        try {
          handle.close()
        } catch {
          /* Already closed by a failed open. */
        }
      }
    }
  }
  codexTitleCache = { at: Date.now(), titles }
  return titles
}

/**
 * Attach the current status to one summary from its file freshness.
 * @param summary - the summary row.
 * @returns the summary.
 */
function withStatus(summary) {
  if (typeof summary.status === 'string') return summary
  const stat = statOf(summary.file)
  const age = stat ? Date.now() - stat.mtimeMs : Infinity
  return { ...summary, status: age < 60_000 ? 'running' : 'idle' }
}

/**
 * The whole local catalog, grouped by workspace.
 *
 * Only parent sessions are listed; a spawned subagent's transcript is reached
 * from its parent's events rather than as a session of its own.
 * @returns the grouped payload.
 */
export async function catalog(options = {}) {
  const sessions = []
  let scanned = 0
  const yieldToHost = () => new Promise(resolve => setImmediate(resolve))
  const pace = async () => {
    scanned += 1
    if (scanned % 12 === 0) await yieldToHost()
  }

  for (const file of claude.listFiles()) {
    const stat = statOf(file)
    if (!stat) continue
    const summary = cachedSummary(file, 'claude', stat)
    if (summary) sessions.push(summary)
    await pace()
  }

  const titles = codexTitles()
  for (const file of codex.listFiles()) {
    const stat = statOf(file)
    if (!stat) continue
    const summary = cachedSummary(file, 'codex', stat)
    if (!summary) continue
    const title = titles.get(summary.id)
    sessions.push(title ? { ...summary, title } : summary)
    await pace()
  }

  const kimiRoots = [KIMI_DIR, KIMI_CODE_DIR]
  for (const root of kimiRoots) {
    for (const file of kimi.listFiles(root)) {
      const stat = statOf(file)
      if (!stat) continue
      const summary = cachedSummary(file, 'kimi', stat)
      if (summary) sessions.push(summary)
      await pace()
    }
  }

  for (const file of openclaw.listCetusFiles()) {
    const stat = statOf(file)
    if (!stat) continue
    const summary = cachedSummary(file, 'cetus', stat)
    if (summary) sessions.push(summary)
    await pace()
  }

  for (const entry of openclaw.listOpenClawEntries()) {
    const stat = statOf(entry.file)
    if (!stat) continue
    const summary = cachedSummary(entry.file, 'openclaw', stat)
    if (summary) sessions.push(openclaw.decorate(summary, entry.metadata))
    await pace()
  }

  if (Date.now() - hermesCache.at > HERMES_CACHE_MS) {
    hermesCache = { at: Date.now(), sessions: hermes.listSessions() }
  }
  sessions.push(...hermesCache.sessions)

  const remoteResult = await remote.catalog(options.hosts ?? [], { live: options.live !== false })
  sessions.push(...remoteResult.sessions)

  const collected = dedupeCodex(sessions).map(withStatus)
  const listed = collected.filter(session => session.sessionKind !== 'subagent')

  // The dashboard counts every collected session, including subagents, like
  // WatchCat's stats page; the session list still shows parents only.
  const stats = statsFromSessions(collected)

  const groups = new Map()
  for (const session of listed) {
    const { daily, ...row } = session
    const project = typeof row.project === 'string' ? row.project : ''
    if (!groups.has(project)) groups.set(project, [])
    groups.get(project).push(row)
  }
  const projects = [...groups.entries()].map(([project, rows]) => {
    rows.sort((left, right) => String(right.lastTs ?? '').localeCompare(String(left.lastTs ?? '')))
    return {
      project,
      name: projectLabel(project),
      lastTs: rows[0]?.lastTs ?? null,
      running: rows.filter(session => session.status === 'running').length,
      sessions: rows,
    }
  })
  projects.sort((left, right) => (right.running - left.running)
    || String(right.lastTs ?? '').localeCompare(String(left.lastTs ?? '')))

  return {
    projects,
    stats,
    generatedAt: new Date().toISOString(),
    total: listed.length,
    remoteErrors: remoteResult.errors,
  }
}

/**
 * Keep one rollout per Codex thread id: Desktop can resume a thread into a
 * second rollout, and the newest one is the live conversation.
 * @param sessions - the collected summaries.
 * @returns the deduplicated list.
 */
function dedupeCodex(sessions) {
  const chosen = new Map()
  for (const session of sessions) {
    if (session.source !== 'codex') continue
    const previous = chosen.get(session.id)
    if (!previous || String(session.lastTs ?? '').localeCompare(String(previous.lastTs ?? '')) > 0
      || (session.lastTs === previous.lastTs && session.sizeBytes > previous.sizeBytes)) {
      chosen.set(session.id, session)
    }
  }
  return sessions.filter(session => session.source !== 'codex' || chosen.get(session.id) === session)
}

/** Parsed transcripts, keyed by source, real path (or id), mtime, and size. */
const transcripts = new Map()
const TRANSCRIPT_CACHE_ENTRIES = 1
/** Logs above this size are parsed per page rather than retained in memory. */
const TRANSCRIPT_CACHE_MAX_BYTES = 30_000_000

/** Real paths of the harness roots, resolved once. */
let realRoots
/**
 * The harness roots with symlinks resolved.
 * @returns the resolved root paths.
 */
function roots() {
  if (realRoots === undefined) {
    const real = dir => {
      try {
        return fs.realpathSync(dir)
      } catch {
        return dir
      }
    }
    realRoots = {
      claude: real(CLAUDE_DIR),
      codex: real(CODEX_DIR),
      kimi: [real(KIMI_DIR), real(KIMI_CODE_DIR)],
      cetus: real(CETUS_DIR),
      openclaw: real(OPENCLAW_AGENTS_DIR),
    }
  }
  return realRoots
}

/**
 * Which reader owns one session file, after resolving symlinks.
 * @param file - the session id from the catalog.
 * @returns the source id and the concrete id, or null.
 */
function sourceOf(file) {
  if (typeof file !== 'string' || file === '') return null
  if (file.startsWith('remote:')) {
    const parsed = remote.parseRemoteId(file)
    if (parsed === null) return null
    const cache = remote.cacheFileFor(parsed.kind, parsed.host, parsed.path)
    if (cache === null) return null
    return { source: parsed.kind, id: cache }
  }
  if (file.startsWith('hermes:')) {
    const id = file.slice('hermes:'.length)
    return /^[\w.-]+$/.test(id) ? { source: 'hermes', id } : null
  }
  let real
  try {
    real = fs.realpathSync(path.resolve(file))
    if (!fs.statSync(real).isFile()) return null
  } catch {
    return null
  }
  if (!real.endsWith('.jsonl')) return null
  const root = roots()
  const under = (dir) => real.startsWith(dir + path.sep)
  if (under(root.claude)) return { source: 'claude', id: real }
  if (under(root.codex)) return { source: 'codex', id: real }
  if (root.kimi.some(under)) return { source: 'kimi', id: real }
  if (under(root.cetus)) return { source: 'cetus', id: real }
  if (under(root.openclaw)) return { source: 'openclaw', id: real }
  return null
}

/**
 * Parse one session's messages, reusing the last parse for unchanged bytes.
 *
 * The cache is bounded: very large logs are parsed per request instead of being
 * kept in memory.
 * @param target - the source and concrete id.
 * @returns the message array, or null when the log cannot be read.
 */
function messagesOf(target) {
  const stat = target.source === 'hermes' ? statOf(HERMES_DB) : statOf(target.id)
  const key = `${target.source}\0${target.id}\0${stat?.mtimeMs ?? 0}\0${stat?.size ?? 0}`
  const cached = transcripts.get(key)
  if (cached !== undefined) {
    transcripts.delete(key)
    transcripts.set(key, cached)
    return cached
  }
  let messages
  try {
    if (target.source === 'claude') messages = claude.detail(target.id)
    else if (target.source === 'codex') messages = codex.detail(target.id)
    else if (target.source === 'dsh') messages = dsh.detail(target.id)
    else if (target.source === 'kimi') messages = kimi.detail(target.id)
    else if (target.source === 'cetus') messages = openclaw.detail(target.id)
    else if (target.source === 'openclaw') messages = openclaw.detail(target.id)
    else messages = hermes.detail(target.id)
  } catch {
    return null
  }
  if ((stat?.size ?? 0) <= TRANSCRIPT_CACHE_MAX_BYTES) {
    transcripts.set(key, messages)
    if (transcripts.size > TRANSCRIPT_CACHE_ENTRIES) {
      transcripts.delete(transcripts.keys().next().value)
    }
  }
  return messages
}

/**
 * Ensure a remote session's cached copy exists before detail rendering.
 * @param file - a remote session id.
 * @returns the cache path, or null.
 */
export function ensureRemote(file) {
  return remote.ensure(file)
}

/**
 * One session's transcript, one page at a time.
 *
 * Large logs are common, so the page size bounds both the payload and the
 * client's first render. The client opens the tail (the newest page) and asks
 * for earlier pages on demand, like a conversation view.
 * @param file - the session id from the catalog.
 * @param options - { offset, limit, tail } for the page.
 * @returns { source, messages, total, offset, hasEarlier, hasMore } or null.
 */
export function transcript(file, options = {}) {
  const target = sourceOf(file)
  if (!target) return null
  const messages = messagesOf(target)
  if (messages === null) return null
  const total = messages.length
  const limit = Number.isFinite(options.limit) && options.limit > 0
    ? Math.min(Math.floor(options.limit), 500)
    : 200
  const requested = Number.isFinite(options.offset) && options.offset > 0 ? Math.floor(options.offset) : 0
  const offset = options.tail === true ? Math.max(0, total - limit) : Math.min(requested, total)
  return {
    source: target.source,
    messages: messages.slice(offset, offset + limit),
    total,
    offset,
    hasEarlier: offset > 0,
    hasMore: offset + limit < total,
  }
}
