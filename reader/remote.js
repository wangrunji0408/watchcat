/**
 * Remote, read-only Claude Code and Codex logs over SSH.
 *
 * The Host half runs a fixed, read-only scan command on an explicitly configured
 * SSH host. It incrementally copies JSONL files changed since that host's last
 * sync timestamp into a local cache and lets the existing local readers
 * summarize and render them. Nothing is written on the remote host.
 */

import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import { gunzipSync, zstdDecompressSync } from 'node:zlib'
import path from 'node:path'
import * as claude from './claude.js'
import * as codex from './codex.js'
import * as dsh from './dsh.js'
import { priceForModel } from './pricing.js'
import { isoTime } from './shared.js'

const SSH_TIMEOUT_MS = 30_000
const HISTORY_SESSIONS = (() => {
  const raw = process.env.WATCHCAT_REMOTE_HISTORY_SESSIONS
  if (raw === undefined || raw === '') return Number.POSITIVE_INFINITY
  const value = Number(raw)
  return Number.isFinite(value) ? Math.max(0, value) : Number.POSITIVE_INFINITY
})()
const MAX_BYTES = Math.min(256 * 1024 * 1024, Math.max(1, Number(process.env.WATCHCAT_REMOTE_MAX_BYTES || 64 * 1024 * 1024)))
const CACHE_DIR = path.resolve(process.env.WATCHCAT_REMOTE_CACHE_DIR
  || path.join(os.homedir(), '.dsh', 'cache', 'watchcat', 'remote'))

const SUMMARY_INDEX_FILE = path.join(CACHE_DIR, '.summaries.json')
const SYNC_STATE_FILE = path.join(CACHE_DIR, '.sync-state.json')
let summaryIndex = null
let summaryIndexDirty = false
let summaryIndexTimer = null

/** The key that identifies one cached log version in the summary index. */
function summaryIndexKey(kind, host, file, mtimeMs, size) {
  return `${kind}\0${host}\0${file}\0${mtimeMs}\0${size}`
}

/**
 * Whether a cached summary still matches the current price table and remote
 * subagent classification. A newly added model price can therefore refresh old
 * summaries that were stored as "cost unknown" instead of keeping them stale
 * forever.
 */
function summaryIsCurrent(summary) {
  const sourcePath = summary?.remotePath
  if (summary?.source === 'claude' && typeof sourcePath === 'string'
    && sourcePath.split(/[\\/]/).includes('subagents') && summary.sessionKind !== 'subagent') return false
  const unknown = summary?.cost?.unknownModels
  return !Array.isArray(unknown) || !unknown.some(model => priceForModel(model) !== null)
}

/** Load the persistent summary index once. */
function loadSummaryIndex() {
  if (summaryIndex !== null) return summaryIndex
  summaryIndex = new Map()
  try {
    const raw = JSON.parse(fs.readFileSync(SUMMARY_INDEX_FILE, 'utf8'))
    if (raw !== null && typeof raw === 'object') {
      for (const [key, value] of Object.entries(raw)) {
        if (value !== null && typeof value === 'object' && typeof value.file === 'string'
          && summaryIsCurrent(value)) {
          summaryIndex.set(key, value)
        }
      }
    }
  } catch { /* Missing or damaged indexes start empty. */ }
  return summaryIndex
}

/** Schedule one debounced index write. */
function scheduleSummaryIndexWrite() {
  summaryIndexDirty = true
  if (summaryIndexTimer !== null) return
  summaryIndexTimer = setTimeout(() => {
    summaryIndexTimer = null
    if (!summaryIndexDirty || summaryIndex === null) return
    summaryIndexDirty = false
    try {
      fs.mkdirSync(CACHE_DIR, { recursive: true, mode: 0o700 })
      const temporary = `${SUMMARY_INDEX_FILE}.${process.pid}.tmp`
      fs.writeFileSync(temporary, JSON.stringify(Object.fromEntries(summaryIndex)), { mode: 0o600 })
      fs.renameSync(temporary, SUMMARY_INDEX_FILE)
    } catch { /* The in-memory index remains usable. */ }
  }, 500)
  summaryIndexTimer.unref?.()
}

/** Remember one complete summary. */
function indexSummary(key, summary) {
  const map = loadSummaryIndex()
  map.set(key, summary)
  scheduleSummaryIndexWrite()
}

let syncState = null

/** Load the per-host incremental sync timestamps once. */
function loadSyncState() {
  if (syncState !== null) return syncState
  const state = { version: 1, hosts: {} }
  try {
    const raw = JSON.parse(fs.readFileSync(SYNC_STATE_FILE, 'utf8'))
    if (raw?.hosts !== null && typeof raw?.hosts === 'object') {
      for (const [host, value] of Object.entries(raw.hosts)) {
        const lastSyncAt = Number(value?.lastSyncAt)
        if (Number.isFinite(lastSyncAt) && lastSyncAt >= 0) state.hosts[host] = { lastSyncAt }
      }
    }
  } catch { /* A missing or damaged state file starts the host from the beginning. */ }
  syncState = state
  return state
}

/** The time of the last successful sync for one host, or zero before the first. */
function lastSyncAtFor(host) {
  const value = loadSyncState().hosts[host]?.lastSyncAt
  return Number.isFinite(value) ? value : 0
}

/** Persist the time of a successful sync for one host. */
function saveSyncState(host, lastSyncAt) {
  const state = loadSyncState()
  state.hosts[host] = { lastSyncAt }
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true, mode: 0o700 })
    const temporary = `${SYNC_STATE_FILE}.${process.pid}.tmp`
    fs.writeFileSync(temporary, JSON.stringify(state), { mode: 0o600 })
    fs.renameSync(temporary, SYNC_STATE_FILE)
  } catch { /* The in-memory timestamp still advances within this process. */ }
}

const SSH_ARGS = [
  '-o', 'BatchMode=yes',
  '-o', 'ConnectTimeout=5',
  '-o', 'ConnectionAttempts=1',
  '-o', 'ClearAllForwardings=yes',
  '-o', 'ControlMaster=auto',
  '-o', 'ControlPersist=30',
  '-o', 'ControlPath=/tmp/watchcat-ssh-%C',
]

/** Summaries keyed by host, kind, path, mtime, and size. */
const summaries = new Map()

/** Quote one argument for a POSIX shell. */
function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`
}

/** One safe SSH host token. */
function normalizeHost(value) {
  const host = String(value || '').trim()
  if (host === '' || host.startsWith('-')) return null
  return /^[A-Za-z0-9_.:@\[\]-]+$/.test(host) ? host : null
}

/** Normalize and deduplicate SSH hosts. */
function normalizeHosts(hosts) {
  const result = []
  for (const raw of hosts) {
    const host = normalizeHost(raw)
    if (host !== null && !result.includes(host)) result.push(host)
    if (result.length >= 10) break
  }
  return result
}

/** The configured hosts, explicit first and environment fallback second. */
export function configuredHosts(explicit = []) {
  const env = String(process.env.WATCHCAT_SSH_HOSTS || '').split(',')
  return normalizeHosts([...explicit, ...env])
}

/** Run one read-only command on a remote host, returning raw bytes. */
function runSsh(host, script, maxBytes = MAX_BYTES + 1024 * 1024) {
  return new Promise((resolve, reject) => {
    execFile('ssh', [...SSH_ARGS, host, `sh -c ${shellQuote(script)}`], {
      timeout: SSH_TIMEOUT_MS,
      maxBuffer: Math.max(8 * 1024 * 1024, Math.min(MAX_BYTES + 1024 * 1024, maxBytes)),
      encoding: 'buffer',
    }, (error, stdout, stderr) => {
      if (error) {
        const detail = Buffer.isBuffer(stderr) ? stderr.toString('utf8').trim() : String(stderr || '').trim()
        error.message = detail === '' ? error.message : `${error.message}: ${detail.slice(0, 300)}`
        reject(error)
        return
      }
      resolve(Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout))
    })
  })
}

/** A portable scan of Claude Code and Codex JSONL files. */
const SCAN_SCRIPT = `
codex_home="\${CODEX_HOME:-$HOME/.codex}"
codex_root="$codex_home/sessions"
claude_root="\${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects"
dsh_root="\${DSH_HOME:-$HOME/.dsh}/sessions"
if [ -f "$codex_home/session_index.jsonl" ]; then
  printf 'CODEX_TITLES\t'
  base64 < "$codex_home/session_index.jsonl" | tr -d '\n'
  printf '\n'
fi
if command -v python3 >/dev/null 2>&1; then
  python3 - "$codex_home" <<'PYCODEX'
import base64, json, pathlib, sqlite3, sys
root = pathlib.Path(sys.argv[1]).resolve()
databases = sorted(root.glob('state_*.sqlite'), key=lambda p: int(p.stem.split('_')[-1]) if p.stem.split('_')[-1].isdigit() else -1, reverse=True)
for database in databases:
    try:
        db = sqlite3.connect(database.as_uri() + '?mode=ro', uri=True)
        try:
            columns = {row[1] for row in db.execute('PRAGMA table_info(threads)')}
            query = 'SELECT id, title, name FROM threads' if 'name' in columns else 'SELECT id, title, NULL FROM threads'
            rows = [dict(id=id, title=title, name=name) for id, title, name in db.execute(query)]
        finally:
            db.close()
        print('CODEX_DB_TITLES' + chr(9) + base64.b64encode(json.dumps(rows).encode()).decode())
        break
    except sqlite3.Error:
        continue
PYCODEX
fi
scan_root() {
  root="$1"; kind="$2"; pattern="$3"
  [ -d "$root" ] || return 0
  if stat -c '%Y' "$root" >/dev/null 2>&1; then
    find "$root" -type f -name "$pattern" -exec stat -c 'FILE\t'"$kind"'\t%Y\t%s\t%n' {} + 2>/dev/null
  else
    find "$root" -type f -name "$pattern" -exec stat -f 'FILE\t'"$kind"'\t%m\t%z\t%N' {} + 2>/dev/null
  fi
}
scan_root "$codex_root" codex '*.jsonl'
scan_root "$codex_root" codex '*.jsonl.zst'
if [ -d "$codex_root" ]; then
  # Read the first metadata line of every plain rollout so child rollouts of a
  # selected parent can be cached too, like WatchCat's remote scan.
  find "$codex_root" -type f -name '*.jsonl' -exec sh -c '
    for file do
      printf "CODEX_META\\t%s\\t" "$file"
      head -n 1 "$file" 2>/dev/null | head -c 2048 | base64 | tr -d "\\n"
      printf "\\n"
    done
  ' sh {} + 2>/dev/null
fi
scan_root "$claude_root" claude '*.jsonl'
scan_root "$dsh_root" dsh 'session.v4.jsonl.zstd'
`

/** Parse the scan output into recent file entries and Codex titles. */
function parseScan(buffer) {
  const entries = []
  const titles = new Map()
  const codexMeta = new Map()
  for (const line of buffer.toString('utf8').split('\n')) {
    if (line === '') continue
    const separator = line.indexOf('\t')
    const tag = separator < 0 ? line : line.slice(0, separator)
    const payload = separator < 0 ? '' : line.slice(separator + 1)
    if (tag === 'CODEX_TITLES') {
      try {
        for (const row of Buffer.from(payload, 'base64').toString('utf8').split('\n')) {
          if (row.trim() === '') continue
          const entry = JSON.parse(row)
          if (typeof entry.id === 'string' && typeof entry.thread_name === 'string' && entry.thread_name.trim() !== '') {
            titles.set(entry.id, entry.thread_name.trim())
          }
        }
      } catch { /* A partially written index is ignored. */ }
      continue
    }
    if (tag === 'CODEX_DB_TITLES') {
      try {
        for (const row of JSON.parse(Buffer.from(payload, 'base64').toString('utf8'))) {
          if (typeof row.id !== 'string') continue
          const title = typeof row.name === 'string' && row.name.trim() !== '' ? row.name : row.title
          if (typeof title === 'string' && title.trim() !== '') titles.set(row.id, title.trim())
        }
      } catch { /* An unreadable state database is ignored. */ }
      continue
    }
    if (tag === 'CODEX_META') {
      const parts = line.split('\t')
      if (parts.length < 3) continue
      const file = parts[1]
      try {
        const prefix = Buffer.from(parts.slice(2).join('\t'), 'base64').toString('utf8')
        let meta = null
        try {
          const payload = JSON.parse(prefix)?.payload || {}
          meta = { id: payload.id || payload.session_id || null, parentId: payload.parent_thread_id || null }
        } catch {
          // The 2 KiB prefix is normally complete; if not, match the ids directly.
          const id = prefix.match(/"id"\s*:\s*"([^"]+)"/)?.[1]
            || prefix.match(/"session_id"\s*:\s*"([^"]+)"/)?.[1]
          const parentId = prefix.match(/"parent_thread_id"\s*:\s*"([^"]+)"/)?.[1] || null
          meta = { id, parentId }
        }
        if (meta.id) codexMeta.set(file, meta)
      } catch { /* A truncated metadata prefix is skipped. */ }
      continue
    }
    if (tag !== 'FILE') continue
    const parts = line.split('\t')
    if (parts.length < 5) continue
    const kind = parts[1]
    if (kind !== 'codex' && kind !== 'claude' && kind !== 'dsh') continue
    const mtimeMs = Number(parts[2]) * 1000
    const size = Number(parts[3])
    const file = parts.slice(4).join('\t')
    if (!Number.isFinite(mtimeMs) || !Number.isFinite(size) || file === '') continue
    if (size > MAX_BYTES) continue
    entries.push({ kind, mtimeMs, size, path: file })
  }
  entries.sort((left, right) => right.mtimeMs - left.mtimeMs)
  return { entries, titles, codexMeta }
}

/** The digest WatchCat and this plugin share for one remote file. */
function cacheDigest(kind, host, file) {
  return createHash('sha256').update(`${kind}\0${host}\0${file}`).digest('hex')
}

/** The cache base path (without `.jsonl`/`.json`) for one remote file. */
function cacheBaseFor(kind, host, file) {
  return path.join(CACHE_DIR, cacheDigest(kind, host, file))
}

/** The plain or gzip cache content path, or null when absent. */
function cacheContentFor(kind, host, file) {
  const base = cacheBaseFor(kind, host, file)
  if (fs.existsSync(`${base}.jsonl`)) return `${base}.jsonl`
  if (fs.existsSync(`${base}.jsonl.gz`)) return `${base}.jsonl.gz`
  if (fs.existsSync(`${base}.jsonl.zst`)) return `${base}.jsonl.zst`
  return null
}

/** The cached content path for one remote file, or null. */
export function cacheFileFor(kind, host, file) {
  return cacheContentFor(kind, host, file)
}

/** The cache metadata path for one remote file. */
function cacheMetaFor(kind, host, file) {
  return `${cacheBaseFor(kind, host, file)}.json`
}

/** Write one cache file atomically. */
function writeCache(file, content) {
  fs.mkdirSync(CACHE_DIR, { recursive: true, mode: 0o700 })
  const temporary = `${file}.${process.pid}.tmp`
  fs.writeFileSync(temporary, content, { mode: 0o600 })
  fs.renameSync(temporary, file)
}

/** Persist the WatchCat-compatible version 2 metadata record. */
function writeMeta(kind, host, file, entry, size, remoteSize = null) {
  fs.mkdirSync(CACHE_DIR, { recursive: true, mode: 0o700 })
  const target = cacheMetaFor(kind, host, file)
  const temporary = `${target}.${process.pid}.tmp`
  fs.writeFileSync(temporary, JSON.stringify({
    version: 2, kind, host, path: file, root: null,
    mtimeMs: entry.mtimeMs, size,
    ...(remoteSize === null ? {} : { remoteSize }),
  }), { mode: 0o600 })
  fs.renameSync(temporary, target)
}

/** Whether one cached copy still matches the remote scan entry. */
function cacheMatches(host, entry) {
  try {
    const meta = JSON.parse(fs.readFileSync(cacheMetaFor(entry.kind, host, entry.path), 'utf8'))
    const remoteSize = isCompressedEntry(entry) ? Number(meta.remoteSize) : meta.size
    if (meta.version !== 2 || remoteSize !== entry.size || meta.mtimeMs !== entry.mtimeMs) return false
    const content = cacheContentFor(entry.kind, host, entry.path)
    if (content === null) return false
    if (content.endsWith('.jsonl') || content.endsWith('.jsonl.zst')) return fs.statSync(content).size === meta.size
    return true
  } catch {
    return false
  }
}

/** Read an optional JSON alias map from the environment. */
function projectAliases(host) {
  const raw = process.env.WATCHCAT_REMOTE_PROJECT_ALIASES
  if (raw !== undefined && raw !== '') {
    try {
      const parsed = JSON.parse(raw)
      const hostMap = parsed?.[host]
      if (hostMap !== null && typeof hostMap === 'object' && !Array.isArray(hostMap)) {
        return Object.entries(hostMap).filter(([from, to]) => typeof to === 'string' && from !== '')
      }
    } catch { /* Invalid env is ignored. */ }
  }
  return []
}

/** Canonicalize one remote workspace path for grouping. */
function canonicalProject(host, project) {
  let value = String(project ?? '')
  for (const [from, to] of projectAliases(host)) value = value.split(from).join(to)
  return value
}

/** Whether a remote entry is already zstd-compressed on disk. */
function isCompressedEntry(entry) {
  return entry.kind === 'dsh' || entry.path.endsWith('.zst')
}

/** Download one remote file; plain JSONL is gzipped for the transfer, already-compressed files are copied as-is. */
async function fetchRemote(host, file, expectedSize, alreadyCompressed = false) {
  const limit = Math.max(8 * 1024 * 1024, expectedSize + 1024 * 1024)
  if (alreadyCompressed) return runSsh(host, `cat -- ${shellQuote(file)}`, limit)
  try {
    const compressed = await runSsh(host, `gzip -c -- ${shellQuote(file)}`, limit)
    return gunzipSync(compressed)
  } catch {
    return runSsh(host, `cat -- ${shellQuote(file)}`, limit)
  }
}

/** Copy one remote file to the local cache, reusing an unchanged copy. */
async function ensureEntry(host, entry) {
  if (!cacheMatches(host, entry)) {
    const base = cacheBaseFor(entry.kind, host, entry.path)
    const compressed = isCompressedEntry(entry)
    const raw = await fetchRemote(host, entry.path, entry.size, compressed)
    // An active session can grow between stat and download; keep what was read
    // and reconcile with the next scan instead of discarding the whole host.
    entry.size = raw.length
    entry.readSize = raw.length
    if (compressed) {
      writeCache(`${base}.jsonl.zst`, raw)
      fs.rmSync(`${base}.jsonl`, { force: true })
      fs.rmSync(`${base}.jsonl.gz`, { force: true })
      writeMeta(entry.kind, host, entry.path, entry, raw.length, raw.length)
    } else {
      writeCache(`${base}.jsonl`, raw)
      fs.rmSync(`${base}.jsonl.gz`, { force: true })
      fs.rmSync(`${base}.jsonl.zst`, { force: true })
      writeMeta(entry.kind, host, entry.path, entry, raw.length)
    }
  }
  return cacheContentFor(entry.kind, host, entry.path)
}

/** The native id the client and transcript route use for one remote file. */
export function remoteId(kind, host, file) {
  return `remote:${kind}:${Buffer.from(`${host}\0${file}`).toString('base64url')}`
}

/** Read a remote id back into its parts. */
export function parseRemoteId(id) {
  if (typeof id !== 'string' || !id.startsWith('remote:')) return null
  const rest = id.slice('remote:'.length)
  const separator = rest.indexOf(':')
  if (separator < 0) return null
  const kind = rest.slice(0, separator)
  if (kind !== 'claude' && kind !== 'codex' && kind !== 'dsh') return null
  let decoded
  try {
    decoded = Buffer.from(rest.slice(separator + 1), 'base64url').toString('utf8')
  } catch {
    return null
  }
  const split = decoded.indexOf('\0')
  if (split < 0) return null
  const host = decoded.slice(0, split)
  const file = decoded.slice(split + 1)
  return host === '' || file === '' ? null : { kind, host, path: file }
}

/** Summarize one cached remote file through its local reader. */
function summarizeEntry(host, entry, file, titles) {
  const key = summaryIndexKey(entry.kind, host, entry.path, entry.mtimeMs, entry.size)
  const cached = summaries.get(key)
  if (cached !== undefined && summaryIsCurrent(cached)) {
    const freshTitle = entry.kind === 'codex' ? titles.get(cached.sourceId) : null
    return freshTitle === undefined || freshTitle === null ? cached : { ...cached, title: freshTitle }
  }
  const indexed = loadSummaryIndex().get(key)
  if (indexed !== undefined) {
    const freshTitle = entry.kind === 'codex' ? titles.get(indexed.sourceId) : null
    const result = freshTitle === undefined || freshTitle === null ? indexed : { ...indexed, title: freshTitle }
    summaries.set(key, result)
    return result
  }
  const stat = { mtimeMs: entry.mtimeMs, size: entry.readSize ?? entry.size, birthtimeMs: entry.mtimeMs }
  const summary = entry.kind === 'claude' ? claude.summarize(file, stat, entry.path)
    : entry.kind === 'dsh' ? dsh.summarize(file, stat)
      : codex.summarize(file, stat)
  if (summary === null) return null
  const project = typeof summary.project === 'string' && summary.project.startsWith('/')
    ? summary.project
    : path.posix.dirname(entry.path)
  const remoteTitle = entry.kind === 'codex' ? titles.get(summary.id) : null
  const result = {
    ...summary,
    ...(remoteTitle === null ? {} : { title: remoteTitle }),
    sourceId: summary.id,
    file: remoteId(entry.kind, host, entry.path),
    id: `${host}:${summary.id}`,
    host,
    remote: true,
    remotePath: entry.path,
    source: entry.kind,
    project: canonicalProject(host, `${host}: ${project}`),
    sizeBytes: entry.size,
    status: Date.now() - entry.mtimeMs < 60_000 ? 'running' : 'idle',
  }
  summaries.set(key, result)
  indexSummary(summaryIndexKey(entry.kind, host, entry.path, entry.mtimeMs, entry.size), result)
  return result
}

/** Run one async mapper with bounded concurrency. */
async function mapLimit(items, limit, fn) {
  const results = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const index = next
      next += 1
      results[index] = await fn(items[index], index)
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker))
  return results
}

/**
 * Scan one host and incrementally sync every session changed since the last sync.
 * The recorded time is the start of the scan, rounded down to the remote stat's
 * whole-second precision, so a write arriving during this scan is picked up by
 * the next one. The timestamp only advances after the whole host succeeds; a
 * failed file is retried on the next refresh.
 */
async function hostSessions(host) {
  const syncStartedAt = Math.floor(Date.now() / 1000) * 1000
  const since = lastSyncAtFor(host)
  const scan = parseScan(await runSsh(host, SCAN_SCRIPT, 8 * 1024 * 1024))
  const entries = since === 0 ? scan.entries : scan.entries.filter(entry => entry.mtimeMs >= since)
  const sessions = []
  const errors = []
  await mapLimit(entries, 2, async entry => {
    try {
      const file = await ensureEntry(host, entry)
      const summary = summarizeEntry(host, entry, file, scan.titles)
      if (summary !== null) sessions.push(summary)
    } catch (error) {
      errors.push({ host, message: error instanceof Error ? error.message : String(error) })
    }
  })
  if (errors.length === 0) saveSyncState(host, syncStartedAt)
  return { sessions, errors, titles: scan.titles }
}

const cachedEntriesCache = new Map()

/** Read metadata records for one host's cached history, newest first. */
function cachedEntries(host) {
  if (HISTORY_SESSIONS === 0) return []
  let directoryMtime = 0
  try { directoryMtime = fs.statSync(CACHE_DIR).mtimeMs } catch { directoryMtime = 0 }
  const cached = cachedEntriesCache.get(host)
  if (cached !== undefined && cached.directoryMtime === directoryMtime
    && Date.now() - cached.at < 10_000) return cached.entries
  let names
  try {
    names = fs.readdirSync(CACHE_DIR)
  } catch {
    return []
  }
  const entries = []
  for (const name of names) {
    if (name.startsWith('.') || !name.endsWith('.json') || name.endsWith('.jsonl.json')) continue
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(CACHE_DIR, name), 'utf8'))
      if (meta.host !== host || (meta.kind !== 'codex' && meta.kind !== 'claude' && meta.kind !== 'dsh')) continue
      if (typeof meta.path !== 'string' || meta.path === '') continue
      const mtimeMs = Number(meta.mtimeMs)
      const size = Number(meta.size)
      if (!Number.isFinite(mtimeMs) || !Number.isFinite(size)) continue
      if (cacheContentFor(meta.kind, host, meta.path) === null) continue
      entries.push({
        kind: meta.kind, mtimeMs, size, path: meta.path,
        codexTitle: typeof meta.codexTitle === 'string' && meta.codexTitle.trim() !== ''
          ? meta.codexTitle.trim() : null,
        canonicalProject: typeof meta.canonicalProject === 'string' ? meta.canonicalProject : null,
      })
    } catch { /* One damaged metadata file does not hide the rest. */ }
  }
  entries.sort((left, right) => right.mtimeMs - left.mtimeMs)
  const result = Number.isFinite(HISTORY_SESSIONS) ? entries.slice(0, HISTORY_SESSIONS) : entries
  cachedEntriesCache.set(host, { directoryMtime, at: Date.now(), entries: result })
  return result
}

/** A lightweight row for cached history that has not been summarized yet. */
function stubSummary(host, entry) {
  const base = path.posix.basename(entry.path).replace(/\.jsonl(?:\.(?:gz|zst))?$/u, '')
  const project = entry.canonicalProject || path.posix.dirname(entry.path)
  return {
    source: entry.kind,
    id: `${host}:${base}`,
    file: remoteId(entry.kind, host, entry.path),
    project: canonicalProject(host, `${host}: ${project}`),
    title: entry.codexTitle || base,
    lastMessage: '',
    firstTs: isoTime(entry.mtimeMs),
    lastTs: isoTime(entry.mtimeMs),
    turns: 0,
    model: null,
    models: [],
    thinkingEffort: null,
    contextTokens: null,
    usage: null,
    cost: null,
    sizeBytes: entry.size,
    status: Date.now() - entry.mtimeMs < 60_000 ? 'running' : 'idle',
    sessionKind: entry.kind === 'claude' && entry.path.split(/[\\/]/).includes('subagents')
      ? 'subagent' : 'agent',
    host,
    remote: true,
    remotePath: entry.path,
    stub: true,
  }
}

const backgroundQueue = []
const backgroundKeys = new Set()
let backgroundTimer = null

/** Fill in one cached-history summary in the background and persist it. */
function pumpBackgroundSummaries() {
  if (backgroundTimer !== null) return
  backgroundTimer = setTimeout(() => {
    backgroundTimer = null
    const job = backgroundQueue.shift()
    if (job === undefined) return
    backgroundKeys.delete(job.key)
    try {
      const summary = summarizeEntry(job.host, job.entry, job.file, job.titles)
      if (summary !== null) indexSummary(job.key, summary)
    } catch { /* Keep the stub row; the next catalog retries. */ }
    if (backgroundQueue.length > 0) pumpBackgroundSummaries()
  }, 30)
  backgroundTimer.unref?.()
}

/** Queue one missing cache summary without blocking the catalog response. */
function queueBackgroundSummary(host, entry, titles) {
  const key = summaryIndexKey(entry.kind, host, entry.path, entry.mtimeMs, entry.size)
  if (backgroundKeys.has(key) || loadSummaryIndex().has(key)) return
  const file = cacheContentFor(entry.kind, host, entry.path)
  if (file === null) return
  backgroundKeys.add(key)
  backgroundQueue.push({ host, entry, file, titles, key })
  pumpBackgroundSummaries()
}

/** Summarize this host's cached history, skipping ids already shown live. */
async function cachedHostSessions(host, seen, titles) {
  const sessions = []
  const index = loadSummaryIndex()
  for (const entry of cachedEntries(host)) {
    const id = remoteId(entry.kind, host, entry.path)
    if (seen.has(id)) continue
    const key = summaryIndexKey(entry.kind, host, entry.path, entry.mtimeMs, entry.size)
    const indexed = index.get(key)
    if (indexed !== undefined) {
      const normalized = { ...indexed, project: canonicalProject(host, indexed.project) }
      const titled = entry.kind === 'codex' && entry.codexTitle !== null
        ? { ...normalized, title: entry.codexTitle } : normalized
      sessions.push(titled)
      seen.add(id)
      continue
    }
    // Show the cached session immediately and fill its counts in the background.
    sessions.push(stubSummary(host, entry))
    seen.add(id)
    queueBackgroundSummary(host, entry, titles)
  }
  return { sessions, errors: [] }
}

/** A lighter scan that lists every Codex `.jsonl.zst` file on one host. */
const ALL_ZST_SCRIPT = `
codex_home="\${CODEX_HOME:-$HOME/.codex}"
root="$codex_home/sessions"
[ -d "$root" ] || exit 0
if stat -c '%Y' "$root" >/dev/null 2>&1; then
  find "$root" -type f -name '*.jsonl.zst' -exec stat -c 'FILE\tcodex\t%Y\t%s\t%n' {} + 2>/dev/null
else
  find "$root" -type f -name '*.jsonl.zst' -exec stat -f 'FILE\tcodex\t%m\t%z\t%N' {} + 2>/dev/null
fi
`

/** Parse an all-zst scan into entries. */
function parseAllZst(buffer) {
  const entries = []
  const seen = new Set()
  for (const line of buffer.toString('utf8').split('\n')) {
    if (!line.startsWith('FILE\t')) continue
    const parts = line.split('\t')
    if (parts.length < 5) continue
    const mtimeMs = Number(parts[2]) * 1000
    const size = Number(parts[3])
    const file = parts.slice(4).join('\t')
    if (!Number.isFinite(mtimeMs) || !Number.isFinite(size) || seen.has(file)) continue
    seen.add(file)
    entries.push({ kind: 'codex', mtimeMs, size, path: file })
  }
  entries.sort((left, right) => right.mtimeMs - left.mtimeMs)
  return entries
}

/** Cache every remote Codex zstd rollout for the configured hosts. */
export async function cacheAll(hosts = []) {
  const list = configuredHosts(hosts)
  const result = { hosts: list, cached: 0, skipped: 0, errors: [] }
  await mapLimit(list, 1, async host => {
    let entries
    try {
      entries = parseAllZst(await runSsh(host, ALL_ZST_SCRIPT, 32 * 1024 * 1024))
    } catch (error) {
      result.errors.push({ host, message: error instanceof Error ? error.message : String(error) })
      return
    }
    await mapLimit(entries, 2, async entry => {
      if (entry.size > MAX_BYTES) {
        result.skipped += 1
        return
      }
      try {
        await ensureEntry(host, entry)
        result.cached += 1
      } catch (error) {
        result.errors.push({ host, path: entry.path, message: error instanceof Error ? error.message : String(error) })
      }
    })
  })
  return result
}

/** Build the persistent summary index for all cached sessions. */
export async function buildSummaryIndex(hosts = []) {
  const list = configuredHosts(hosts)
  const result = { hosts: list, indexed: 0, errors: [] }
  for (const host of list) {
    let titles = new Map()
    try {
      titles = parseScan(await runSsh(host, SCAN_SCRIPT, 8 * 1024 * 1024)).titles
    } catch { /* Stored codex titles still work without the live DB. */ }
    for (const entry of cachedEntries(host)) {
      const key = summaryIndexKey(entry.kind, host, entry.path, entry.mtimeMs, entry.size)
      if (loadSummaryIndex().has(key)) continue
      const file = cacheContentFor(entry.kind, host, entry.path)
      if (file === null) continue
      try {
        const summary = summarizeEntry(host, entry, file, titles)
        if (summary !== null) result.indexed += 1
      } catch (error) {
        result.errors.push({ host, path: entry.path, message: error instanceof Error ? error.message : String(error) })
      }
    }
  }
  await new Promise(resolve => setTimeout(resolve, 700))
  return result
}

/**
 * Read remote session summaries for the configured hosts.
 * @param hosts - explicit hosts from the caller.
 * @returns summaries and per-host failures.
 */
export async function catalog(hosts = [], options = {}) {
  const list = configuredHosts(hosts)
  if (list.length === 0) return { sessions: [], errors: [] }
  const live = options.live !== false
  const sessions = []
  const errors = []
  await mapLimit(list, 2, async host => {
    const seen = new Set()
    let titles = new Map()
    if (live) {
      try {
        const result = await hostSessions(host)
        sessions.push(...result.sessions)
        for (const session of result.sessions) seen.add(session.file)
        errors.push(...result.errors)
        titles = result.titles ?? titles
      } catch (error) {
        errors.push({ host, message: error instanceof Error ? error.message : String(error) })
      }
    }
    try {
      const history = await cachedHostSessions(host, seen, titles)
      sessions.push(...history.sessions)
      errors.push(...history.errors)
    } catch (error) {
      errors.push({ host, message: error instanceof Error ? error.message : String(error) })
    }
  })
  return { sessions, errors }
}

/** Ensure one remote session's cached file exists for detail rendering. */
export async function ensure(id) {
  const parsed = parseRemoteId(id)
  if (parsed === null) return null
  const existing = cacheContentFor(parsed.kind, parsed.host, parsed.path)
  if (existing !== null) return existing
  const base = cacheBaseFor(parsed.kind, parsed.host, parsed.path)
  const compressed = parsed.kind === 'dsh' || parsed.path.endsWith('.zst')
  const raw = await fetchRemote(parsed.host, parsed.path, MAX_BYTES, compressed)
  if (compressed) {
    writeCache(`${base}.jsonl.zst`, raw)
    fs.rmSync(`${base}.jsonl`, { force: true })
    fs.rmSync(`${base}.jsonl.gz`, { force: true })
    writeMeta(parsed.kind, parsed.host, parsed.path, {
      mtimeMs: Math.floor(Date.now() / 1000) * 1000,
    }, raw.length, raw.length)
    return `${base}.jsonl.zst`
  }
  writeCache(`${base}.jsonl`, raw)
  fs.rmSync(`${base}.jsonl.gz`, { force: true })
  fs.rmSync(`${base}.jsonl.zst`, { force: true })
  writeMeta(parsed.kind, parsed.host, parsed.path, {
    mtimeMs: Math.floor(Date.now() / 1000) * 1000,
  }, raw.length)
  return `${base}.jsonl`
}
