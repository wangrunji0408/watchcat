/**
 * Shared filesystem and text helpers for the independent harness readers.
 *
 * These readers are self-contained: they open only the local session logs of
 * other agent harnesses and never start a process, call a network service, or
 * write to a log.
 */

import fs from 'node:fs'
import { gunzipSync, zstdDecompressSync } from 'node:zlib'
import os from 'node:os'
import path from 'node:path'

/** This machine's home directory. */
export const HOME = os.homedir()

/** Claude Code's project transcripts. */
export const CLAUDE_DIR = path.join(HOME, '.claude', 'projects')

/** Codex's rollout logs. */
export const CODEX_HOME = path.resolve(process.env.CODEX_HOME || path.join(HOME, '.codex'))
export const CODEX_DIR = path.join(CODEX_HOME, 'sessions')

/** Kimi Code, new CLI and legacy Python CLI. */
export const KIMI_HOME = path.resolve(process.env.KIMI_SHARE_DIR || path.join(HOME, '.kimi'))
export const KIMI_DIR = path.join(KIMI_HOME, 'sessions')
export const KIMI_CODE_HOME = path.resolve(process.env.KIMI_CODE_HOME || path.join(HOME, '.kimi-code'))
export const KIMI_CODE_DIR = path.join(KIMI_CODE_HOME, 'sessions')

/** Cetus app sessions (OpenClaw-compatible event stream). */
export const CETUS_DIR = path.join(HOME, 'Library', 'Application Support', 'dev.cetus.app', 'sessions')

/** OpenClaw state, including its per-agent session transcripts. */
export const OPENCLAW_DIR = path.resolve(process.env.OPENCLAW_STATE_DIR || path.join(HOME, '.openclaw'))
export const OPENCLAW_AGENTS_DIR = path.join(OPENCLAW_DIR, 'agents')

/** Hermes' SQLite state and gateway pid file. */
export const HERMES_HOME = path.resolve(process.env.HERMES_HOME || path.join(HOME, '.hermes'))
export const HERMES_DB = path.join(HERMES_HOME, 'state.db')
export const HERMES_PID_FILE = path.join(HERMES_HOME, 'gateway.pid')

/**
 * Read a directory and answer an empty list when it is missing or unreadable.
 * @param dir - the directory path.
 * @returns its entries.
 */
export function safeReadDir(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
}

/**
 * Collect files with one suffix under a directory tree.
 * @param dir - the root directory.
 * @param ext - the required suffix ('' accepts every file).
 * @param out - the accumulator.
 * @returns the matching file paths.
 */
export function listFilesRecursive(dir, ext, out = []) {
  for (const entry of safeReadDir(dir)) {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) listFilesRecursive(file, ext, out)
    else if (entry.isFile() && entry.name.endsWith(ext)) out.push(file)
  }
  return out
}

/**
 * Read a whole file as UTF-8.
 * @param file - the file path.
 * @returns the contents, or null when the file cannot be read.
 */
export function readText(file) {
  try {
    const bytes = fs.readFileSync(file)
    const content = file.endsWith('.gz') ? gunzipSync(bytes)
      : file.endsWith('.zst') ? zstdDecompressSync(bytes)
        : bytes
    return content.toString('utf8')
  } catch {
    return null
  }
}

/**
 * Parse JSON Lines, silently dropping malformed rows (a log can be appended
 * while it is read).
 * @param content - the file contents.
 * @returns the parsed rows.
 */
export function parseJsonLines(content) {
  const rows = []
  for (const line of String(content ?? '').split('\n')) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    try {
      rows.push(JSON.parse(trimmed))
    } catch {
      /* A partially written trailing row is expected. */
    }
  }
  return rows
}

/**
 * Read and parse one JSON Lines file.
 * @param file - the file path.
 * @returns the parsed rows (empty when unreadable).
 */
export function parseLines(file) {
  return parseJsonLines(readText(file) ?? '')
}

/**
 * Read a JSON document without throwing.
 * @param file - the file path.
 * @returns the parsed value, or {} when unavailable.
 */
export function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return {}
  }
}

/**
 * Flatten the text carried by a message content value.
 * @param content - a string, or content blocks.
 * @returns the joined text.
 */
export function extractText(content) {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .filter(block => block && ['text', 'input_text', 'output_text'].includes(block.type)
        && typeof block.text === 'string')
      .map(block => block.text)
      .join('\n')
  }
  return ''
}

/**
 * Convert a timestamp-like value to ISO text.
 * @param value - milliseconds, a date string, or a Date.
 * @returns the ISO timestamp, or null.
 */
export function isoTime(value) {
  if (value == null) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

/**
 * Collapse whitespace and clip to one line.
 * @param value - the source text.
 * @param max - the maximum result length.
 * @returns the clipped text.
 */
export function truncate(value, max) {
  if (typeof value !== 'string') return ''
  const text = value.replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max)}…` : text
}

/**
 * Clip text without flattening its newlines.
 * @param value - the source text.
 * @param max - the maximum result length.
 * @returns the clipped text.
 */
export function truncateBlock(value, max) {
  if (typeof value !== 'string') return ''
  return value.length > max ? `${value.slice(0, max)}…` : value
}

/**
 * Whether a user line is harness metadata rather than something the user typed.
 * @param text - the message text.
 * @returns true for injected reminders and command echoes.
 */
export function isNoiseUserText(text) {
  return /^\s*(<system-reminder>|<local-command|<command-name|<bash-(input|stdout|stderr)|Caveat:)/.test(text)
}

/**
 * Read a thinking-effort hint from a model config object.
 * @param value - a config object, JSON string, or effort string.
 * @returns the effort label, or null.
 */
export function extractThinkingEffort(value) {
  if (value == null) return null
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed === '') return null
    try {
      return extractThinkingEffort(JSON.parse(trimmed))
    } catch {
      return trimmed
    }
  }
  if (typeof value !== 'object') return null
  const effort = value.thinkingEffort ?? value.thinking_level ?? value.thinkingLevel
    ?? value.reasoningEffort ?? value.reasoning_effort ?? value.effort ?? value.level
  if (effort != null) return extractThinkingEffort(effort)
  return extractThinkingEffort(value.reasoning_config ?? value.reasoningConfig)
}

/**
 * Parse tool-call arguments without throwing.
 * @param raw - a JSON string or an object.
 * @returns the object, or null.
 */
export function parseToolArgs(raw) {
  let args = raw
  if (typeof args === 'string') {
    try {
      args = JSON.parse(args)
    } catch {
      return null
    }
  }
  return args && typeof args === 'object' ? args : null
}

/**
 * The short, lower-case tool name one harness records.
 * @param name - the recorded tool name.
 * @returns its last segment.
 */
export function shortToolName(name) {
  return String(name || '').split(/[.:/]/).pop().toLowerCase()
}

/**
 * Whether a tool name reads a file.
 * @param name - the recorded tool name.
 * @returns true for read/read_file shapes.
 */
export function isReadToolName(name) {
  const short = shortToolName(name).replace(/[-_]/g, '')
  return short === 'read' || short === 'readfile'
}

/**
 * The display name for a project directory.
 * @param project - the absolute working directory.
 * @returns the home-relative path.
 */
export function projectLabel(project) {
  if (typeof project !== 'string' || project === '') return ''
  return project.startsWith(HOME) ? `~${project.slice(HOME.length)}` : project
}
