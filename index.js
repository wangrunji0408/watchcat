/**
 * Host half of the independent WatchCat bundle.
 *
 * The plugin reads the other agent harnesses' logs itself: locally by default,
 * or over explicitly configured SSH hosts. Remote files are copied into a local
 * cache and never written on the remote side. It registers one owner-only bridge:
 *
 *   GET /watchcat/sessions       -> workspace-grouped session summaries
 *   GET /watchcat/session?file=  -> one page of a session's normalized messages
 *   GET /watchcat/file?path=     -> one allowed text file for the side preview
 *   GET /watchcat/raw?path=      -> one allowed image/video file, raw bytes
 *
 * The reader modules open only known harness directories (Claude Code, Codex,
 * Kimi Code, Cetus, OpenClaw, Hermes) and only ever read.
 */

import { createReadStream, readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { catalog, ensureRemote, transcript } from './reader/index.js'

/** Cordis function-plugin name. */
export const name = 'watchcat'

/** The route carrier; without it the plugin stays inactive. */
export const inject = ['webServer']


/** Directories the read-only preview bridge may open files from. */
const FILE_ROOTS = [...new Set([homedir(), '/tmp', '/private/tmp', '/var/folders', '/private/var/folders'])]
  .map(root => {
    try { return realpathSync(root) } catch { return null }
  })
  .filter(root => root !== null)

/** Text files the preview bridge returns inline. */
const TEXT_EXT = new Set([
  '.md', '.markdown', '.txt', '.log', '.json', '.jsonl', '.js', '.mjs', '.cjs',
  '.ts', '.tsx', '.jsx', '.css', '.html', '.htm', '.xml', '.svg', '.yml', '.yaml',
  '.toml', '.rs', '.py', '.c', '.h', '.cpp', '.hpp', '.go', '.java', '.sh', '.zsh',
  '.bash', '.rb', '.php', '.sql', '.csv', '.tsv', '.ini', '.conf',
])

/** Image files the preview bridge serves raw. */
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg', '.avif'])

/** Content types for raw preview responses. */
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp', '.avif': 'image/avif',
  '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.rs': 'text/plain; charset=utf-8', '.py': 'text/plain; charset=utf-8',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm',
  '.mov': 'video/quicktime', '.ogv': 'video/ogg', '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav', '.m4a': 'audio/mp4',
}

/** Whether a path lies at or inside a directory. */
function isUnder(file, root) {
  return file === root || file.startsWith(root + path.sep)
}

/** Resolve one preview path inside the allowed read-only roots. */
function resolvePreviewFile(input) {
  if (typeof input !== 'string' || input === '') return null
  let value = input
  if (value === '~') value = homedir()
  else if (value.startsWith('~/')) value = path.join(homedir(), value.slice(2))
  if (!path.isAbsolute(value)) return null
  try {
    const file = realpathSync(value)
    if (!FILE_ROOTS.some(root => isUnder(file, root))) return null
    const stat = statSync(file)
    if (!stat.isFile()) return null
    return { file, stat }
  } catch {
    return null
  }
}

/** The MIME type for a preview file. */
function mimeType(file) {
  return MIME_TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream'
}

/** Prefix of every route this plugin owns. */
const ROUTE_PREFIX = '/watchcat'

/** Reuse one catalog read for this long when several readers ask at once. */
const CATALOG_CACHE_MS = 5000

let catalogCache = { key: '', at: 0, payload: null }
const catalogInFlight = new Map()

/**
 * Read the session catalog, sharing one scan between concurrent callers.
 * @param hosts - explicit SSH hosts for remote logs.
 * @returns the grouped catalog payload.
 */
function readCatalog(hosts = [], live = false) {
  const key = `${live ? 'live' : 'cache'}:${hosts.join(',')}`
  if (catalogCache.payload !== null && catalogCache.key === key
    && Date.now() - catalogCache.at < CATALOG_CACHE_MS) {
    return Promise.resolve(catalogCache.payload)
  }
  const pending = catalogInFlight.get(key)
  if (pending !== undefined) return pending
  const request = catalog({ hosts, live })
    .then(payload => {
      catalogCache = { key, at: Date.now(), payload }
      return payload
    })
    .finally(() => {
      catalogInFlight.delete(key)
    })
  catalogInFlight.set(key, request)
  return request
}

/**
 * Send one JSON response.
 * @param res - the server response.
 * @param status - the HTTP status.
 * @param value - the JSON-serializable body.
 */
function sendJson(res, status, value) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(value))
}

/**
 * Register the read-only catalog bridge.
 * @param ctx - the plugin context.
 */
export function apply(ctx) {
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_PREFIX,
    auth: 'required',
    handler: async (req, res, peer) => {
      if (peer?.principal.kind !== 'owner') {
        sendJson(res, 403, { error: { code: 'forbidden', message: 'owner access required' } })
        return
      }
      if (req.method !== 'GET') {
        res.statusCode = 405
        res.setHeader('allow', 'GET')
        res.end()
        return
      }
      const url = new URL(req.url ?? '/', 'http://localhost')
      const route = url.pathname.slice(ROUTE_PREFIX.length)
      try {
        if (route === '/sessions') {
          const hosts = (url.searchParams.get('hosts') ?? '')
            .split(',').map(host => host.trim()).filter(host => host !== '')
          const live = url.searchParams.get('remote') === '1'
          sendJson(res, 200, await readCatalog(hosts, live))
          return
        }
        if (route === '/session') {
          const file = url.searchParams.get('file')
          if (file === null || file === '') {
            sendJson(res, 400, { error: { code: 'missing-file', message: 'file is required' } })
            return
          }
          if (file.startsWith('remote:')) {
            let ready = null
            try { ready = await ensureRemote(file) } catch { ready = null }
            if (ready === null) {
              sendJson(res, 404, { error: { code: 'session-unavailable', message: 'session unavailable' } })
              return
            }
          }
          const offset = Number(url.searchParams.get('offset') ?? '0')
          const limit = Number(url.searchParams.get('limit') ?? '200')
          const tail = url.searchParams.get('tail') === '1'
          const payload = transcript(file, { offset, limit, tail })
          if (payload === null) {
            sendJson(res, 404, { error: { code: 'session-unavailable', message: 'session unavailable' } })
            return
          }
          sendJson(res, 200, payload)
          return
        }
        if (route === '/file') {
          const target = resolvePreviewFile(url.searchParams.get('path'))
          if (target === null) {
            sendJson(res, 404, { error: { code: 'file-unavailable', message: 'file unavailable' } })
            return
          }
          const ext = path.extname(target.file).toLowerCase()
          const name = path.basename(target.file)
          if (target.stat.size > 2 * 1024 * 1024) {
            sendJson(res, 200, { path: target.file, name, kind: 'too-large', size: target.stat.size })
            return
          }
          if (IMAGE_EXT.has(ext)) {
            sendJson(res, 200, { path: target.file, name, kind: 'image', mime: mimeType(target.file) })
            return
          }
          if (TEXT_EXT.has(ext) || ext === '') {
            sendJson(res, 200, {
              path: target.file,
              name,
              kind: 'text',
              text: readFileSync(target.file, 'utf8'),
            })
            return
          }
          sendJson(res, 200, { path: target.file, name, kind: 'binary', mime: mimeType(target.file) })
          return
        }
        if (route === '/raw') {
          const target = resolvePreviewFile(url.searchParams.get('path'))
          if (target === null) {
            sendJson(res, 404, { error: { code: 'file-unavailable', message: 'file unavailable' } })
            return
          }
          const size = target.stat.size
          res.setHeader('content-type', mimeType(target.file))
          res.setHeader('cache-control', 'no-store')
          res.setHeader('accept-ranges', 'bytes')
          res.setHeader('x-content-type-options', 'nosniff')
          const range = typeof req.headers.range === 'string' ? req.headers.range.trim() : ''
          const match = /^bytes=(\d*)-(\d*)$/.exec(range)
          if (match !== null) {
            let start = match[1] === '' ? null : Number(match[1])
            let end = match[2] === '' ? null : Number(match[2])
            if (start === null && end !== null) {
              start = Math.max(0, size - end)
              end = size - 1
            } else {
              start = start ?? 0
              end = end ?? size - 1
            }
            if (start > end || start >= size) {
              res.statusCode = 416
              res.setHeader('content-range', `bytes */${size}`)
              res.end()
              return
            }
            end = Math.min(end, size - 1)
            res.statusCode = 206
            res.setHeader('content-range', `bytes ${start}-${end}/${size}`)
            res.setHeader('content-length', String(end - start + 1))
            createReadStream(target.file, { start, end })
              .on('error', () => { res.destroy() })
              .pipe(res)
            return
          }
          res.statusCode = 200
          res.setHeader('content-length', String(size))
          createReadStream(target.file)
            .on('error', () => { res.destroy() })
            .pipe(res)
          return
        }
        sendJson(res, 404, { error: { code: 'not-found', message: `unknown route ${route}` } })
      } catch (error) {
        sendJson(res, 500, {
          error: {
            code: 'read-failed',
            message: error instanceof Error ? error.message : String(error),
          },
        })
      }
    },
  }), `watchcat: GET ${ROUTE_PREFIX}`)
}
