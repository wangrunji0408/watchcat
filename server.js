#!/usr/bin/env node
// Watchcat: 局域网可访问的 Claude Code / Codex / OpenClaw 会话日志监控服务
// 安装依赖后可直接 `node server.js` 启动

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const zlib = require('zlib');
const { pipeline } = require('stream/promises');
const { execFile, execFileSync } = require('child_process');

const PORT = parseInt(process.env.PORT || '3789', 10);
const HOME = os.homedir();
const CLAUDE_DIR = path.join(HOME, '.claude', 'projects');
const CODEX_HOME = path.resolve(process.env.CODEX_HOME || path.join(HOME, '.codex'));
const CODEX_DIR = path.join(CODEX_HOME, 'sessions');
const DSH_HOME = path.resolve(process.env.DSH_HOME || path.join(HOME, '.dsh'));
const DSH_DIR = path.join(DSH_HOME, 'sessions');
const DSH_IMAGE_DIR = path.join(DSH_HOME, 'attachments', 'v1', 'objects');
const CETUS_DIR = path.join(HOME, 'Library', 'Application Support', 'dev.cetus.app', 'sessions');
const OPENCLAW_DIR = path.resolve(process.env.OPENCLAW_STATE_DIR || path.join(HOME, '.openclaw'));
const OPENCLAW_AGENTS_DIR = path.join(OPENCLAW_DIR, 'agents');
const HERMES_DB = path.join(HOME, '.hermes', 'state.db');
const HERMES_PID_FILE = path.join(HOME, '.hermes', 'gateway.pid');
const PUBLIC_DIR = path.join(__dirname, 'public');
const MARKED_BROWSER_FILE = require.resolve('marked/marked.min.js');
const REMOTE_CACHE_MS = parseInt(process.env.WATCHCAT_REMOTE_CACHE_MS || '5000', 10);
const REMOTE_MAX_FILES = parseInt(process.env.WATCHCAT_REMOTE_MAX_FILES || '10', 10);
const REMOTE_READ_CONCURRENCY = parseInt(process.env.WATCHCAT_REMOTE_READ_CONCURRENCY || '4', 10);
const REMOTE_MAX_BUFFER = parseInt(process.env.WATCHCAT_REMOTE_MAX_BUFFER || String(128 * 1024 * 1024), 10);
const REMOTE_HISTORY_DIR = path.resolve(process.env.WATCHCAT_REMOTE_HISTORY_DIR || path.join(HOME, '.watchcat', 'remote'));
const SSH_ARGS = [
  '-o', 'BatchMode=yes',
  '-o', 'ConnectTimeout=5',
  '-o', 'ConnectionAttempts=1',
  '-o', 'ClearAllForwardings=yes',
  '-o', 'ControlMaster=auto',
  '-o', 'ControlPersist=30',
  '-o', 'ControlPath=/tmp/watchcat-ssh-%C',
];

// ---------- 工具 ----------

function safeReadDir(dir) {
  try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
}

function listFilesRecursive(dir, ext, out = []) {
  for (const ent of safeReadDir(dir)) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) listFilesRecursive(p, ext, out);
    else if (ent.isFile() && ent.name.endsWith(ext)) out.push(p);
  }
  return out;
}

// Migrations retain older generations beside the current log. Show each
// session once, including uncompressed logs used by newer DSH installations.
function listDshSessionFiles(dir = DSH_DIR) {
  const selected = new Map();
  for (const file of listFilesRecursive(dir, '')) {
    const match = /^session(?:\.v([1-9]\d*))?\.jsonl(\.zstd)?$/.exec(path.basename(file));
    if (!match) continue;
    const version = Number(match[1] || 0);
    if (!Number.isSafeInteger(version)) continue;
    const key = path.dirname(file);
    const previous = selected.get(key);
    if (!previous || version > previous.version ||
        (version === previous.version && !match[2])) {
      selected.set(key, { file, version });
    }
  }
  return [...selected.values()].map(entry => entry.file);
}

function truncate(s, n) {
  if (typeof s !== 'string') return '';
  s = s.replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n) + '…' : s;
}

function truncateBlock(s, n) {
  if (typeof s !== 'string') return '';
  return s.length > n ? s.slice(0, n) + '…' : s;
}

// ---------- 模型价格与成本估算 ----------

// 单价均为 USD / 1M tokens，按 Standard API 价格估算。
// 更新于 2026-10-24：
// OpenAI: https://developers.openai.com/api/docs/pricing
// Anthropic: https://platform.claude.com/docs/en/about-claude/pricing
// Google: https://ai.google.dev/gemini-api/docs/pricing
// Kimi: https://platform.kimi.com/docs/pricing
const MODEL_PRICES = [
  { test: /^codex-auto-review$/, name: 'Codex auto-review', input: .15, cached: .003, output: .6 },
  // GPT-6.2 Standard API prices verified 2026-11-18.
  { test: /gpt[-.]6[-.]2[-.]astra(?:\b|$)/, name: 'GPT-6.2 Astra', input: 8, cached: .4, cacheWrite5m: 10, cacheWrite1h: 10, output: 40, long: [16, .8, 60], longCacheWrite5m: 20, longCacheWrite1h: 20 },
  { test: /gpt[-.]6[-.]2[-.]sol(?:\b|$)/, name: 'GPT-6.2 Sol', input: 2, cached: .1, cacheWrite5m: 2.5, cacheWrite1h: 2.5, output: 10, long: [4, .2, 15], longCacheWrite5m: 5, longCacheWrite1h: 5 },
  { test: /gpt[-.]6[-.]1[-.]terra(?:\b|$)/, name: 'GPT-6.1 Terra', input: 1, cached: .05, cacheWrite5m: 1.25, cacheWrite1h: 1.25, output: 5, long: [2, .1, 7.5], longCacheWrite5m: 2.5, longCacheWrite1h: 2.5 },
  { test: /gpt[-.]6[-.]1[-.]sol(?:\b|$)/, name: 'GPT-6.1 Sol', input: 2, cached: .1, cacheWrite5m: 2.5, cacheWrite1h: 2.5, output: 10 },
  { test: /gpt[-.]6[-.]luna(?:\b|$)/, name: 'GPT-6 Luna', input: .1, cached: .01, cacheWrite5m: .125, cacheWrite1h: .125, output: .5 },
  { test: /gpt[-.]6[-.]astra(?:\b|$)/, name: 'GPT-6 Astra', input: 10, cached: 1, cacheWrite5m: 12.5, cacheWrite1h: 12.5, output: 50, long: [20, 2, 75], longCacheWrite5m: 25, longCacheWrite1h: 25 },
  // GPT 5.6 Sol 官方推广价（2026-08-21 起，至少持续至 2026-11-21）
  { test: /gpt[-.]5[-.]6[-.]sol(?:\b|$)/, name: 'GPT 5.6 Sol', input: 4, cached: .4, cacheWrite5m: 5, cacheWrite1h: 5, output: 20, long: [8, .8, 30], longCacheWrite5m: 10, longCacheWrite1h: 10 },
  // GPT 5.6 Terra/Luna 当前价格（2026-07-30 起）
  { test: /gpt[-.]5[-.]6[-.]terra(?:\b|$)/, name: 'GPT 5.6 Terra', input: 2, cached: .2, cacheWrite5m: 2.5, cacheWrite1h: 2.5, output: 12, long: [4, .4, 18], longCacheWrite5m: 5, longCacheWrite1h: 5 },
  { test: /gpt[-.]5[-.]6[-.]luna(?:\b|$)/, name: 'GPT 5.6 Luna', input: .2, cached: .02, cacheWrite5m: .25, cacheWrite1h: .25, output: 1.2, long: [.4, .04, 1.8], longCacheWrite5m: .5, longCacheWrite1h: .5 },
  { test: /gpt[-.]5[-.]5[-.]pro(?:\b|$)/, name: 'GPT 5.5 Pro', input: 30, output: 180, long: [60, null, 270] },
  { test: /gpt[-.]5[-.]5(?:\b|$)/, name: 'GPT 5.5', input: 5, cached: .5, output: 30, long: [10, 1, 45] },
  { test: /gpt[-.]5[-.]4[-.]mini(?:\b|$)/, name: 'GPT 5.4 Mini', input: .75, cached: .075, output: 4.5 },
  { test: /gpt[-.]5[-.]4[-.]nano(?:\b|$)/, name: 'GPT 5.4 Nano', input: .2, cached: .02, output: 1.25 },
  { test: /gpt[-.]5[-.]4[-.]pro(?:\b|$)/, name: 'GPT 5.4 Pro', input: 30, output: 180, long: [60, null, 270] },
  { test: /gpt[-.]5[-.]4(?:\b|$)/, name: 'GPT 5.4', input: 2.5, cached: .25, output: 15, long: [5, .5, 22.5] },
  { test: /gpt[-.]5[-.]3[-.]codex(?:\b|$)/, name: 'GPT 5.3 Codex', input: 1.75, cached: .175, output: 14 },
  // https://platform.claude.com/docs/en/models/fable-5-2/whats-new-fable-5-2 (verified 2026-11-26)
  { test: /(?:fable|mythos)[-.]5[-.]2(?:\b|$)/, name: 'Claude Fable/Mythos 5.2', input: 8, cacheWrite5m: 10, cacheWrite1h: 16, cached: .2, output: 40 },
  { test: /(?:fable|mythos)[-.]5[-.]1(?:\b|$)/, name: 'Claude Fable/Mythos 5.1', input: 10, cacheWrite5m: 12.5, cacheWrite1h: 20, cached: .25, output: 50 },
  { test: /(?:fable|mythos)[-.]5(?:\b|$)/, name: 'Claude Fable/Mythos 5', input: 10, cacheWrite5m: 12.5, cacheWrite1h: 20, cached: 1, output: 50 },
  { test: /opus[-.]5[-.]5(?:\b|$)/, name: 'Claude Opus 5.5', input: 4, cacheWrite5m: 5, cacheWrite1h: 8, cached: .2, output: 20 },
  { test: /opus[-.]5(?:\b|$)/, name: 'Claude Opus 5', input: 5, cacheWrite5m: 6.25, cacheWrite1h: 10, cached: .5, output: 25 },
  { test: /opus[-.]4[-.]([5-8])(?:\b|$)/, name: 'Claude Opus 4.5+', input: 5, cacheWrite5m: 6.25, cacheWrite1h: 10, cached: .5, output: 25 },
  { test: /opus[-.]4[-.]1(?:\b|$)/, name: 'Claude Opus 4.1', input: 15, cacheWrite5m: 18.75, cacheWrite1h: 30, cached: 1.5, output: 75 },
  { test: /opus[-.]4(?:\b|$)/, name: 'Claude Opus 4', input: 15, cacheWrite5m: 18.75, cacheWrite1h: 30, cached: 1.5, output: 75 },
  { test: /sonnet[-.]5[-.]5(?:\b|$)/, name: 'Claude Sonnet 5.5', input: 2, cacheWrite5m: 2.5, cacheWrite1h: 4, cached: .1, output: 10 },
  { test: /haiku[-.]5[-.]5(?:\b|$)/, name: 'Claude Haiku 5.5', input: .1, cacheWrite5m: .125, cacheWrite1h: .2, cached: .01, output: .5 },
  { test: /sonnet[-.]4[-.](?:5|6)(?:\b|$)/, name: 'Claude Sonnet 4.5+', input: 3, cacheWrite5m: 3.75, cacheWrite1h: 6, cached: .3, output: 15 },
  { test: /sonnet[-.]4(?:\b|$)/, name: 'Claude Sonnet 4', input: 3, cacheWrite5m: 3.75, cacheWrite1h: 6, cached: .3, output: 15 },
  { test: /haiku[-.]4[-.]5(?:\b|$)/, name: 'Claude Haiku 4.5', input: 1, cacheWrite5m: 1.25, cacheWrite1h: 2, cached: .1, output: 5 },
  { test: /(?:haiku[-.]3[-.]5|3[-.]5[-.]haiku)(?:\b|$)/, name: 'Claude Haiku 3.5', input: .8, cacheWrite5m: 1, cacheWrite1h: 1.6, cached: .08, output: 4 },
  // DeepSeek: https://api-docs.deepseek.com/quick_start/pricing/
  { test: /^deepseek[-.]flash(?:\b|$)/, name: 'DeepSeek V4.1 Flash', input: .15, cached: .003, output: .6 },
  { test: /deepseek[-.]v4[-.]pro(?:\b|$)/, name: 'DeepSeek V4 Pro', input: .435, cached: .003625, output: .87 },
  { test: /deepseek[-.]v4[-.]flash(?:\b|$)/, name: 'DeepSeek V4 Flash', input: .14, cached: .0028, output: .28 },
  { test: /deepseek[-.](?:chat|reasoner)(?:\b|$)/, name: 'DeepSeek V4 Flash', input: .14, cached: .0028, output: .28 },
  // Kimi: https://platform.kimi.ai/docs/pricing/chat (verified 2026-10-24, USD / MTok).
  // Match variants before K3; all K3 models use separate 5m / 1h cache write rates.
  { test: /kimi[-.]k3[-.]1[-.]pro[-.]highspeed(?:\b|$)/, name: 'Kimi K3.1 Pro HighSpeed', input: 4, cached: .2, cacheWrite5m: 4, cacheWrite1h: 8, output: 20 },
  { test: /kimi[-.]k3[-.]1[-.]pro(?:\b|$)/, name: 'Kimi K3.1 Pro', input: 2, cached: .2, cacheWrite5m: 2, cacheWrite1h: 4, output: 10 },
  { test: /kimi[-.]k3(?:$|-(?![0-9])|\s)/, name: 'Kimi K3', input: 3, cached: .3, cacheWrite5m: 3, cacheWrite1h: 6, output: 15 },
  { test: /kimi[-.]k2[-.]7[-.]code[-.]highspeed(?:\b|$)/, name: 'Kimi K2.7 Code HighSpeed', input: 1.9, cached: .38, output: 8 },
  { test: /kimi[-.]k2[-.]7[-.]code(?:\b|$)/, name: 'Kimi K2.7 Code', input: .95, cached: .19, output: 4 },
  { test: /kimi[-.]k2[-.]7(?:\b|$)/, name: 'Kimi K2.7', input: .95, cached: .19, output: 4 },
  { test: /kimi[-.]k2[-.]6(?:\b|$)/, name: 'Kimi K2.6', input: .95, cached: .16, output: 4 },
  { test: /kimi[-.]k2[-.]5(?:\b|$)/, name: 'Kimi K2.5', input: .6, cached: .1, output: 3 },
  { test: /kimi[-.]k2[-.]thinking[-.]turbo(?:\b|$)/, name: 'Kimi K2 Thinking Turbo', input: 1.15, cached: .15, output: 8 },
  { test: /kimi[-.]k2[-.]turbo[-.]preview(?:\b|$)/, name: 'Kimi K2 Turbo Preview', input: 1.15, cached: .15, output: 8 },
  { test: /kimi[-.]k2[-.]thinking(?:\b|$)/, name: 'Kimi K2 Thinking', input: .6, cached: .15, output: 2.5 },
  { test: /kimi[-.]k2[-.]\d{4}[-.]preview(?:\b|$)/, name: 'Kimi K2 Preview', input: .6, cached: .15, output: 2.5 },
  { test: /kimi[-.]k2(?:\b|$)/, name: 'Kimi K2', input: .6, cached: .15, output: 2.5 },
  // Moonshot V1（无上下文缓存，预计 2026-08-31 下线）
  { test: /moonshot[-.]v1[-.]128k(?:\b|$)/, name: 'Moonshot V1 128K', input: 2, output: 5 },
  { test: /moonshot[-.]v1[-.]32k(?:\b|$)/, name: 'Moonshot V1 32K', input: 1, output: 3 },
  { test: /moonshot[-.]v1[-.]8k(?:\b|$)/, name: 'Moonshot V1 8K', input: .2, output: 2 },
  { test: /moonshot[-.]v1(?:\b|$)/, name: 'Moonshot V1', input: 1, output: 3 },
  // GLM: https://docs.z.ai/guides/overview/pricing
  { test: /glm[-.]5[-.]3(?:\b|$)/, name: 'GLM 5.3', input: 1.4, cached: .26, output: 4.4 },
  { test: /glm[-.]5[-.]2(?:\b|$)/, name: 'GLM 5.2', input: 1.4, cached: .26, output: 4.4 },
];

function normalizeModelName(model) {
  return String(model || '').trim().toLowerCase()
    .replace(/^(?:openai|anthropic|moonshot)\//, '')
    .replace(/^azure-/, '')
    .replace(/_/g, '-')
    .replace(/-\d{4}-\d{2}-\d{2}$/, '')
    .replace(/-\d{8}$/, '');
}

function priceForModel(model, usage = {}, now = new Date()) {
  const normalized = normalizeModelName(model);
  // DeepSeek 自 2026-08-16 16:00 UTC 起实行峰谷价。峰时段为周一至周五
  // 01:00–04:00、06:00–10:00 UTC，其余时间按半价计费。
  if (/deepseek[-.](?:flash|v4(?:[.-]1)?[-.](?:flash|pro)|chat|reasoner)(?:\b|$)/.test(normalized) &&
      now >= new Date('2026-08-16T16:00:00Z')) {
    // V4.1 Flash 自 2026-09-10 发布，官方模型名为 deepseek-flash；
    // deepseek-v4-flash、deepseek-v4-flash-vision-exp 等旧名仍按 Flash 价计费。
    const v41 = /^deepseek[-.]flash(?:\b|$)/.test(normalized) || /v4[.-]1(?:\b|$)/.test(normalized);
    const pro = /v4(?:[.-]1)?[.-]pro(?:\b|$)/.test(normalized);
    const hour = now.getUTCHours();
    const weekday = now.getUTCDay() >= 1 && now.getUTCDay() <= 5;
    const peak = weekday && ((hour >= 1 && hour < 4) || (hour >= 6 && hour < 10));
    // Flash 系列自 2026-09-10 12:00（北京时间）V4.1 Flash 发布起下调价格，
    // 高峰时段仍为空闲时段的两倍。
    const flash = now >= new Date('2026-09-10T04:00:00Z')
      ? (peak ? [.006, .3, 1.2] : [.003, .15, .6])
      : (peak ? [.014, .44, 1.32] : [.007, .22, .66]);
    const rates = pro
      ? (peak ? [.044, 1.32, 3.96] : [.022, .66, 1.98])
      : flash;
    return { name: `DeepSeek V4${v41 ? '.1' : ''} ${pro ? 'Pro' : 'Flash'}`,
      cached: rates[0], input: rates[1], output: rates[2] };
  }
  // Sonnet 5 的推广价已结束；当前标准价为 $2/$10 每百万输入/输出 tokens。
  if (/sonnet[-.]5(?:\b|$)/.test(normalized)) {
    return { name: 'Claude Sonnet 5', input: 2, cacheWrite5m: 2.5, cacheWrite1h: 4, cached: .2, output: 10 };
  }
  // GPT 5.6 Sol 官方推广价自 2026-08-21 起生效，此前的会话按原价计费。
  if (/gpt[-.]5[-.]6[-.]sol(?:\b|$)/.test(normalized)) {
    const promotional = now >= new Date('2026-08-21T00:00:00Z');
    return promotional
      ? { name: 'GPT 5.6 Sol', input: 4, cached: .4, cacheWrite5m: 5, cacheWrite1h: 5, output: 20, long: [8, .8, 30], longCacheWrite5m: 10, longCacheWrite1h: 10 }
      : { name: 'GPT 5.6 Sol', input: 5, cached: .5, output: 30, long: [10, 1, 45] };
  }
  // GPT 5.6 Terra/Luna 降价自 2026-07-30 起生效，此前的会话按原价计费。
  if (/gpt[-.]5[-.]6[-.]terra(?:\b|$)/.test(normalized)) {
    const reduced = now >= new Date('2026-07-30T00:00:00Z');
    return reduced
      ? { name: 'GPT 5.6 Terra', input: 2, cached: .2, cacheWrite5m: 2.5, cacheWrite1h: 2.5, output: 12, long: [4, .4, 18], longCacheWrite5m: 5, longCacheWrite1h: 5 }
      : { name: 'GPT 5.6 Terra', input: 2.5, cached: .25, output: 15, long: [5, .5, 22.5] };
  }
  if (/gpt[-.]5[-.]6[-.]luna(?:\b|$)/.test(normalized)) {
    const reduced = now >= new Date('2026-07-30T00:00:00Z');
    return reduced
      ? { name: 'GPT 5.6 Luna', input: .2, cached: .02, cacheWrite5m: .25, cacheWrite1h: .25, output: 1.2, long: [.4, .04, 1.8], longCacheWrite5m: .5, longCacheWrite1h: .5 }
      : { name: 'GPT 5.6 Luna', input: 1, cached: .1, output: 6, long: [2, .2, 9] };
  }
  // Gemini: https://ai.google.dev/gemini-api/docs/pricing
  // Gemini 3.6 Flash 是限时价，官方价 2027-01-01 起翻倍。
  if (/gemini[-.]3[-.]6[-.]flash(?:\b|$)/.test(normalized)) {
    const discounted = now < new Date('2027-01-01T00:00:00Z');
    return discounted
      ? { name: 'Gemini 3.6 Flash', input: .75, cached: .075, output: 3.75 }
      : { name: 'Gemini 3.6 Flash', input: 1.5, cached: .15, output: 7.5 };
  }
  let price = MODEL_PRICES.find(p => p.test.test(normalized));
  if (!price) return null;
  price = { ...price };

  // Claude fast mode 和 US-only inference 使用官方对应倍率。
  if (usage.speed === 'fast' && /(?:fable|mythos)[-.]5[-.]2(?:\b|$)/.test(normalized)) {
    Object.assign(price, { input: 16, output: 80, cacheWrite5m: 20, cacheWrite1h: 32, cached: .4 });
  } else if (usage.speed === 'fast' && /opus[-.]5[-.]5(?:\b|$)/.test(normalized)) {
    Object.assign(price, { input: 8, output: 40, cacheWrite5m: 10, cacheWrite1h: 16, cached: .4 });
  } else if (usage.speed === 'fast' && /opus[-.](?:4[-.]8|5)(?:\b|$)/.test(normalized)) {
    Object.assign(price, { input: 10, output: 50, cacheWrite5m: 12.5, cacheWrite1h: 20, cached: 1 });
  } else if (usage.speed === 'fast' && /opus[-.]4[-.]7(?:\b|$)/.test(normalized)) {
    Object.assign(price, { input: 30, output: 150, cacheWrite5m: 37.5, cacheWrite1h: 60, cached: 3 });
  }
  if (usage.inferenceGeo === 'us' && /(?:fable|mythos)[-.]5|opus[-.]4[-.][6-8]|sonnet[-.](?:4[-.]6|5)/.test(normalized)) {
    for (const key of ['input', 'cached', 'cacheWrite5m', 'cacheWrite1h', 'output']) {
      if (price[key] != null) price[key] *= 1.1;
    }
  }
  return price;
}

function normalizedUsage(raw = {}, source) {
  const cached = Number(raw.cached_input_tokens || raw.cache_read_input_tokens || 0);
  const rawInput = Number(raw.input_tokens || 0);
  const cacheCreation = raw.cache_creation || {};
  const cacheWrite1h = Number(cacheCreation.ephemeral_1h_input_tokens || raw.cache_write_1h_tokens || 0);
  let cacheWrite5m = Number(cacheCreation.ephemeral_5m_input_tokens || raw.cache_write_tokens || 0);
  const totalCacheWrite = Number(raw.cache_creation_input_tokens || 0);
  if (!cacheWrite1h && !cacheWrite5m) cacheWrite5m = totalCacheWrite;
  else if (totalCacheWrite > cacheWrite1h + cacheWrite5m) cacheWrite5m += totalCacheWrite - cacheWrite1h - cacheWrite5m;
  // OpenAI usage 的 input_tokens 已包含 cached_input_tokens；Claude/Hermes 的缓存字段独立。
  const input = source === 'codex' ? Math.max(0, rawInput - cached) : rawInput;
  const output = Number(raw.output_tokens || 0);
  const total = source === 'codex'
    ? Number(raw.total_tokens || rawInput + output)
    : input + cached + cacheWrite5m + cacheWrite1h + output;
  return {
    inputTokens: input,
    cachedInputTokens: cached,
    cacheWriteTokens: cacheWrite5m,
    cacheWrite1hTokens: cacheWrite1h,
    outputTokens: output,
    reasoningTokens: Number(raw.reasoning_output_tokens || raw.reasoning_tokens || 0),
    totalTokens: total,
    requestInputTokens: source === 'codex' ? rawInput : input + cached + cacheWrite5m + cacheWrite1h,
    requests: Number(raw.requests || 1),
    speed: raw.speed,
    inferenceGeo: raw.inference_geo,
  };
}

function summarizeUsageRecords(records) {
  if (!records.length) return { usage: null, cost: null };
  const usage = {
    inputTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0, cacheWrite1hTokens: 0,
    outputTokens: 0, reasoningTokens: 0, totalTokens: 0, requests: 0,
  };
  let usd = 0, priced = 0, unpriced = 0;
  const unknownModels = new Set();
  for (const record of records) {
    const u = record.usage;
    for (const key of Object.keys(usage)) usage[key] += Number(u[key] || 0);
    const price = priceForModel(record.model, u, record.ts ? new Date(record.ts) : new Date());
    if (!price) {
      unpriced++;
      if (record.model) unknownModels.add(record.model);
      continue;
    }
    // OpenAI 1.05M context 模型在单次输入超过 272K 时使用长上下文单价。
    let inputRate = price.input, cachedRate = price.cached, outputRate = price.output;
    if (price.long && u.requestInputTokens / Math.max(1, u.requests || 1) > 272000) {
      [inputRate, cachedRate, outputRate] = price.long;
      if (price.longCacheWrite5m != null) price.cacheWrite5m = price.longCacheWrite5m;
      if (price.longCacheWrite1h != null) price.cacheWrite1h = price.longCacheWrite1h;
    }
    usd += (u.inputTokens * (inputRate || 0) +
      u.cachedInputTokens * (cachedRate == null ? inputRate : cachedRate) +
      u.cacheWriteTokens * (price.cacheWrite5m == null ? inputRate : price.cacheWrite5m) +
      u.cacheWrite1hTokens * (price.cacheWrite1h == null ? inputRate : price.cacheWrite1h) +
      u.outputTokens * (outputRate || 0)) / 1e6;
    priced++;
  }
  return {
    usage,
    cost: priced ? { usd, currency: 'USD', complete: unpriced === 0, unknownModels: [...unknownModels] }
      : { usd: null, currency: 'USD', complete: false, unknownModels: [...unknownModels] },
  };
}

function localDateKey(ts) {
  const d = new Date(ts);
  if (isNaN(d)) return null;
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// 把带时间戳的用量记录聚合为「日期 × 模型」的成本明细，供统计页使用。
function summarizeDailyRecords(records) {
  const groups = new Map();
  for (const r of records) {
    const date = r.ts && localDateKey(r.ts);
    if (!date) continue;
    const key = date + '\0' + (r.model || '');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const daily = [];
  for (const [key, recs] of groups) {
    const [date, model] = key.split('\0');
    const { usage, cost } = summarizeUsageRecords(recs);
    daily.push({
      date,
      model: model || null,
      usd: cost ? cost.usd : null,
      // 统计页的 Token 用量口径：仅未缓存输入 + 输出，不包含缓存读写。
      tokenUsage: usage ? usage.inputTokens + usage.outputTokens : 0,
      totalTokens: usage ? usage.totalTokens : 0,
      requests: usage ? usage.requests : 0,
    });
  }
  return daily.sort((a, b) => a.date.localeCompare(b.date));
}

function bumpDate(map, ts) {
  const date = ts && localDateKey(ts);
  if (date) map.set(date, (map.get(date) || 0) + 1);
}

function activityFromMap(map) {
  return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, turns]) => ({ date, turns }));
}

// ---------- 运行状态检测 (lsof) ----------

let openFilesCache = { at: 0, files: new Set() };

function getOpenJsonlFiles() {
  return new Promise((resolve) => {
    if (Date.now() - openFilesCache.at < 3000) return resolve(openFilesCache.files);
    execFile('lsof', ['-F', 'n', '-c', 'claude', '-c', 'codex', '-c', 'dsh', '-c', 'kimi', '-c', 'Cetus', '-c', 'openclaw', '-c', 'node'],
      { timeout: 5000, maxBuffer: 16 * 1024 * 1024 }, (err, stdout) => {
        const files = new Set();
        if (stdout) {
          for (const line of stdout.split('\n')) {
          if (line.startsWith('n') && (line.endsWith('.jsonl') || line.endsWith('.jsonl.zstd'))) files.add(line.slice(1));
          }
        }
        openFilesCache = { at: Date.now(), files };
        resolve(files);
      });
  });
}

// ---------- 会话解析(带缓存) ----------

const summaryCache = new Map(); // path -> { mtimeMs, size, summary }

function parseJsonLines(content) {
  const out = [];
  for (const line of content.split('\n')) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* 忽略截断行 */ }
  }
  return out;
}

function parseLines(file) {
  return parseJsonLines(readSessionContent(file));
}

function readSessionContent(file) {
  if (!file.endsWith('.zstd')) return fs.readFileSync(file, 'utf8');
  try {
    return execFileSync('zstd', ['-dc', '--', file], {
      encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch (e) {
    // DSH 会边运行边追加 zstd frame；写入瞬间末帧可能不完整，但此前 stdout 仍然有效。
    if (e.stdout && e.stdout.length) return Buffer.isBuffer(e.stdout) ? e.stdout.toString('utf8') : e.stdout;
    throw e;
  }
}

function isoTime(value) {
  if (value == null) return null;
  const date = new Date(value);
  return isNaN(date) ? null : date.toISOString();
}

function extractThinkingEffort(value) {
  if (value == null) return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    try { return extractThinkingEffort(JSON.parse(trimmed)); } catch { return trimmed; }
  }
  if (typeof value !== 'object') return null;
  const effort = value.thinkingEffort ?? value.thinking_level ?? value.thinkingLevel ??
    value.reasoningEffort ?? value.reasoning_effort ?? value.effort ?? value.level;
  if (effort != null) return extractThinkingEffort(effort);
  return extractThinkingEffort(value.reasoning_config ?? value.reasoningConfig);
}

function isNoiseUserText(text) {
  return /^\s*(<system-reminder>|<local-command|<command-name|<bash-(input|stdout|stderr)|Caveat:)/.test(text);
}

function extractText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .filter(c => c && ['text', 'input_text', 'output_text'].includes(c.type) && typeof c.text === 'string')
      .map(c => c.text).join('\n');
  }
  return '';
}

function parseClaudeTaskNotification(text) {
  if (typeof text !== 'string' || !text.includes('<task-notification>')) return null;
  const tag = (name) => {
    const match = text.match(new RegExp(`<${name}>([\\s\\S]*?)<\\/${name}>`));
    return match ? match[1].trim() : null;
  };
  const summary = tag('summary');
  if (!summary || !/^Agent\s+/i.test(summary)) return null; // 排除后台 shell command 通知
  const titleMatch = summary.match(/^Agent\s+["“]([\s\S]*?)["”]\s+(?:finished|failed|stopped)/i);
  const status = tag('status') || 'completed';
  return {
    role: 'subagent',
    event: status === 'completed' ? 'completed' : status,
    agentId: tag('task-id'),
    title: titleMatch ? titleMatch[1] : summary.replace(/^Agent\s+/i, '').replace(/\s+finished$/i, ''),
    text: summary,
  };
}

// Claude Code 会话摘要
function summarizeClaude(file, stat, content) {
  const lines = content == null ? parseLines(file) : parseJsonLines(content);
  const isSubagent = path.basename(path.dirname(file)) === 'subagents';
  let cwd = null, firstUserText = null, summaryTitle = null, customTitle = null;
  let gitBranch = null, version = null, model = null;
  let thinkingEffort = null;
  let firstTs = null, lastTs = null, userCount = 0, assistantCount = 0, lastEventText = null;
  let sessionId = path.basename(file, '.jsonl');
  let agentId = isSubagent ? path.basename(file, '.jsonl').replace(/^agent-/, '') : null;
  let parentSessionId = null, subagentType = null;
  let contextTokens = null;
  const contextPeaks = [];
  const models = new Set();
  const usageByMessage = new Map();
  const activityByDay = new Map();

  for (const l of lines) {
    if (l.timestamp) { if (!firstTs) firstTs = l.timestamp; lastTs = l.timestamp; }
    if (l.cwd && !cwd) cwd = l.cwd;
    if (l.gitBranch) gitBranch = l.gitBranch;
    if (l.version) version = l.version;
    if (l.effort) thinkingEffort = l.effort;
    if (isSubagent) {
      agentId = l.agentId || agentId;
      parentSessionId = l.sessionId || parentSessionId;
      subagentType = l.attributionAgent || subagentType;
    } else if (l.sessionId) sessionId = l.sessionId;
    if (l.type === 'summary' && l.summary) summaryTitle = l.summary;
    if (l.type === 'system' && l.subtype === 'compact_boundary') {
      const beforeTokens = Number(l.compactMetadata && l.compactMetadata.preTokens);
      if (Number.isFinite(beforeTokens) && beforeTokens > 0) contextPeaks.push(beforeTokens);
    }
    if (l.type === 'custom-title' && typeof l.customTitle === 'string' && l.customTitle.trim()) {
      customTitle = l.customTitle.trim();
    }
    if (l.type === 'user' && l.message && (!l.isSidechain || isSubagent) && !l.isMeta) {
      const text = extractText(l.message.content);
      if (text && !isNoiseUserText(text) && !parseClaudeTaskNotification(text)) {
        userCount++;
        if (!firstUserText) firstUserText = text;
        bumpDate(activityByDay, l.timestamp);
      }
    }
    if (l.type === 'assistant' && l.message && (!l.isSidechain || isSubagent)) {
      if (l.message.model && l.message.model !== '<synthetic>') {
        model = l.message.model;
        models.add(model);
      }
      const text = extractText(l.message.content);
      if (text) { assistantCount++; lastEventText = text; bumpDate(activityByDay, l.timestamp); }
      const u = l.message.usage;
      if (u && u.input_tokens != null) {
        const messageContextTokens = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) +
          (u.cache_read_input_tokens || 0) + (u.output_tokens || 0);
        if (messageContextTokens > 0) contextTokens = messageContextTokens;
        const messageKey = l.message.id || l.requestId || l.uuid;
        usageByMessage.set(messageKey || `line:${usageByMessage.size}`, {
          model: l.message.model && l.message.model !== '<synthetic>' ? l.message.model : model,
          usage: normalizedUsage(u, 'claude'),
          ts: l.timestamp || null,
        });
      }
    }
  }
  if (!firstUserText && !assistantCount) return null; // 空会话不展示

  const usageRecords = [...usageByMessage.values()];
  const totals = summarizeUsageRecords(usageRecords);

  return {
    source: 'claude',
    daily: summarizeDailyRecords(usageRecords),
    activity: activityFromMap(activityByDay),
    id: isSubagent ? agentId : sessionId,
    file,
    project: cwd || decodeClaudeDirName(path.basename(isSubagent
      ? path.dirname(path.dirname(path.dirname(file)))
      : path.dirname(file))),
    title: truncate(customTitle || summaryTitle || firstUserText || '(无标题)', 80),
    lastMessage: truncate(lastEventText || '', 120),
    firstTs, lastTs,
    turns: userCount + assistantCount,
    gitBranch, version,
    model,
    models: [...models],
    thinkingEffort,
    contextTokens,
    contextPeaks,
    usage: totals.usage,
    cost: totals.cost,
    sizeBytes: stat.size,
    sessionKind: isSubagent ? 'subagent' : 'agent',
    agentId,
    parentSessionId,
    parentFile: isSubagent && parentSessionId
      ? path.join(path.dirname(path.dirname(path.dirname(file))), parentSessionId + '.jsonl')
      : null,
    subagentType,
  };
}

// 目录名如 -Users-wangrunji-Codes-foo,尽力还原(仅作 cwd 缺失时的兜底)
function decodeClaudeDirName(name) {
  return name.replace(/-/g, '/');
}

function listClaudeSessionFiles() {
  const files = [];
  for (const project of safeReadDir(CLAUDE_DIR)) {
    if (!project.isDirectory()) continue;
    const projectDir = path.join(CLAUDE_DIR, project.name);
    for (const entry of safeReadDir(projectDir)) {
      if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        files.push(path.join(projectDir, entry.name));
      } else if (entry.isDirectory()) {
        const subagentsDir = path.join(projectDir, entry.name, 'subagents');
        for (const subagent of safeReadDir(subagentsDir)) {
          if (subagent.isFile() && /^agent-[\w-]+\.jsonl$/.test(subagent.name)) {
            files.push(path.join(subagentsDir, subagent.name));
          }
        }
      }
    }
  }
  return files;
}

const claudeSubagentMetaCache = new Map();

function claudeSubagentMetadata(parentFile, agentId) {
  let stat;
  try { stat = fs.statSync(parentFile); } catch { return null; }
  let cached = claudeSubagentMetaCache.get(parentFile);
  if (!cached || cached.mtimeMs !== stat.mtimeMs || cached.size !== stat.size) {
    const calls = new Map();
    const agents = new Map();
    for (const l of parseLines(parentFile)) {
      const content = l.message && Array.isArray(l.message.content) ? l.message.content : [];
      if (l.type === 'assistant') {
        for (const item of content) {
          if (item.type === 'tool_use' && (item.name === 'Agent' || item.name === 'Task')) {
            calls.set(item.id, item.input || {});
          }
        }
      } else if (l.type === 'user') {
        for (const item of content) {
          if (item.type !== 'tool_result') continue;
          const text = typeof item.content === 'string' ? item.content : extractText(item.content);
          const input = calls.get(item.tool_use_id) || {};
          for (const match of text.matchAll(/\bagentId:\s*([\w-]+)/g)) {
            agents.set(match[1], {
              label: input.description || null,
              prompt: input.prompt || null,
              subagentType: input.subagent_type || null,
            });
          }
        }
      }
    }
    cached = { mtimeMs: stat.mtimeMs, size: stat.size, agents };
    claudeSubagentMetaCache.set(parentFile, cached);
  }
  return cached.agents.get(agentId) || null;
}

function decorateClaudeSubagentSummary(summary) {
  if (summary.sessionKind !== 'subagent') return summary;
  const metadata = summary.parentFile && claudeSubagentMetadata(summary.parentFile, summary.agentId);
  return {
    ...summary,
    title: truncate(metadata && (metadata.label || metadata.prompt) || summary.title, 80),
    subagentType: metadata && metadata.subagentType || summary.subagentType,
  };
}

function codexOwnSessionLines(lines) {
  const firstMetaIndex = lines.findIndex(line => line.type === 'session_meta');
  if (firstMetaIndex < 0) return { lines, subagent: false };
  const metadata = lines[firstMetaIndex].payload || {};
  const spawn = metadata.source && metadata.source.subagent && metadata.source.subagent.thread_spawn;
  const agentPath = spawn && spawn.agent_path;
  if (!metadata.parent_thread_id || !agentPath) return { lines, subagent: false };
  const communication = lines.findIndex((line, index) => index > firstMetaIndex &&
    line.type === 'inter_agent_communication' && line.payload?.recipient === agentPath);
  if (communication < 0) return { lines: [lines[firstMetaIndex]], subagent: true };
  let start = communication;
  while (start > firstMetaIndex + 1 &&
      !(lines[start].type === 'event_msg' && lines[start].payload?.type === 'task_started')) start--;
  return { lines: [lines[firstMetaIndex], ...lines.slice(start)], subagent: true };
}

function codexResponseMessageText(payload) {
  if (payload?.type !== 'message' || !['user', 'assistant'].includes(payload.role)) return '';
  if (payload.role === 'user') {
    const kinds = payload.internal_chat_message_metadata_passthrough?.content_item_kinds;
    // Codex Desktop also serializes injected environment context as a user
    // response item. It is runtime metadata, not a message written by the user.
    if (Array.isArray(kinds) && !kinds.includes('user.text')) return '';
  }
  return extractText(payload.content);
}

function codexReasoningText(payload) {
  const parts = [];
  const append = value => {
    if (typeof value === 'string') {
      const text = value.trim();
      if (text) parts.push(text);
    } else if (value && typeof value === 'object' && typeof value.text === 'string') {
      append(value.text);
    }
  };
  const appendList = value => {
    if (Array.isArray(value)) value.forEach(append);
    else append(value);
  };

  appendList(payload && payload.summary);
  appendList(payload && payload.summary_text);
  appendList(payload && payload.content);
  appendList(payload && payload.raw_content);
  return parts.join('\n\n');
}

const CODEX_COMPACTION_PROMPT = 'Another language model started to solve this problem and produced a summary of its thinking process. You also have access to the state of the tools that were used by that language model. Use this to build on the work that has already been done and avoid duplicating work. Here is the summary produced by the other language model, use the information in this summary to assist with your own analysis:';

function codexCompactionSourceItems(lines) {
  const sources = new Set();
  for (let i = 1; i < lines.length; i++) {
    const compaction = codexCompactionDetails(lines[i]);
    if (!compaction || compaction.eventType === 'context_compacted') continue;
    let previous = null;
    for (let j = i - 1; j >= 0; j--) {
      const candidate = lines[j];
      if (candidate.type === 'token_usage_record' ||
          (candidate.type === 'event_msg' && candidate.payload?.type === 'token_count')) continue;
      previous = candidate;
      break;
    }
    if (!previous) continue;
    if (previous.type !== 'response_item' || previous.payload?.type !== 'message' ||
        previous.payload.role !== 'assistant' || previous.payload.phase !== 'final_answer') continue;
    const text = codexResponseMessageText(previous.payload);
    const normalizedText = text.trimEnd();
    const normalizedSummary = compaction.summary.trimEnd();
    if (!normalizedText || !normalizedSummary.endsWith(normalizedText)) continue;
    const wrapper = normalizedSummary.slice(0, -normalizedText.length).trim();
    if (wrapper === CODEX_COMPACTION_PROMPT) sources.add(previous);
  }
  return sources;
}

function codexResponseModel(responseId) {
  if (typeof responseId !== 'string' || !/^resp_[A-Za-z0-9_-]+={0,2}$/.test(responseId)) return null;
  try {
    const decoded = Buffer.from(responseId.slice(5), 'base64').toString('utf8');
    return decoded.match(/(?:^|;)model_id:([^;]+)/)?.[1] || null;
  } catch {
    return null;
  }
}

// Titles live outside the rollout logs and can change without a log update.
function parseCodexTitles(indexContent, databaseRows = []) {
  const titles = new Map();
  for (const row of parseJsonLines(indexContent)) {
    if (typeof row.id === 'string' && typeof row.thread_name === 'string' && row.thread_name.trim()) {
      titles.set(row.id, row.thread_name.trim());
    }
  }
  for (const row of databaseRows) {
    const title = typeof row.name === 'string' && row.name.trim() ? row.name : row.title;
    if (typeof row.id === 'string' && typeof title === 'string' && title.trim()) {
      titles.set(row.id, title.trim());
    }
  }
  return titles;
}

function readCodexTitles(codexHome = CODEX_HOME) {
  let indexContent = '';
  try { indexContent = fs.readFileSync(path.join(codexHome, 'session_index.jsonl'), 'utf8'); } catch {}
  const databases = safeReadDir(codexHome)
    .filter(item => item.isFile() && /^state_\d+\.sqlite$/.test(item.name))
    .sort((a, b) => Number(b.name.match(/\d+/)[0]) - Number(a.name.match(/\d+/)[0]));
  for (const database of databases) {
    let db;
    try {
      const { DatabaseSync } = require('node:sqlite');
      db = new DatabaseSync(path.join(codexHome, database.name), { readOnly: true });
      const columns = db.prepare('PRAGMA table_info(threads)').all();
      const query = columns.some(column => column.name === 'name')
        ? 'SELECT id, title, name FROM threads' : 'SELECT id, title FROM threads';
      return parseCodexTitles(indexContent, db.prepare(query).all());
    } catch { /* Older runtimes or unavailable databases still have the title index. */ }
    finally { if (db) db.close(); }
  }
  return parseCodexTitles(indexContent);
}

function applyCodexTitle(summary, titles) {
  const title = summary && titles.get(summary.id);
  return title ? { ...summary, title } : summary;
}

// Codex 会话摘要
function summarizeCodex(file, stat, content) {
  const parsedLines = content == null ? parseLines(file) : parseJsonLines(content);
  const { lines } = codexOwnSessionLines(parsedLines);
  const compactionSourceItems = codexCompactionSourceItems(lines);
  const hasTokenUsageRecords = lines.some(line => line.type === 'token_usage_record');
  let cwd = null, sessionId = path.basename(file, '.jsonl'), source = null, model = null;
  let sessionKind = 'agent', parentSessionId = null, subagentType = null;
  let subagentTitle = null;
  let thinkingEffort = null;
  let firstTs = null, lastTs = null, firstUserText = null, lastAgentText = null;
  let userCount = 0, agentCount = 0, contextTokens = null;
  let pendingUsageModel = null;
  let pendingUsageRecord = false;
  const contextPeaks = [];
  const models = new Set();
  const usageRecords = [];
  const activityByDay = new Map();
  const responseMessages = { user: [], assistant: [] };

  for (const l of lines) {
    if (l.timestamp) { if (!firstTs) firstTs = l.timestamp; lastTs = l.timestamp; }
    const p = l.payload || {};
    if (l.type === 'session_meta') {
      cwd = p.cwd || cwd;
      sessionId = p.id || p.session_id || sessionId;
      source = p.originator || p.source || source;
      if (p.thread_source === 'subagent' || p.parent_thread_id) {
        sessionKind = 'subagent';
        parentSessionId = p.parent_thread_id || (p.session_id !== sessionId ? p.session_id : null);
        const subagent = p.source && p.source.subagent;
        const spawn = subagent && typeof subagent === 'object' && subagent.thread_spawn;
        const agentPath = spawn && spawn.agent_path;
        subagentTitle = agentPath ? path.posix.basename(agentPath) : spawn && spawn.agent_nickname || null;
        subagentType = typeof subagent === 'string' ? subagent : spawn
          ? spawn.agent_role || spawn.agent_nickname || 'worker'
          : subagent && (subagent.other || null);
      }
    }
    if (l.type === 'turn_context') {
      if (p.model) { model = p.model; models.add(model); }
      thinkingEffort = p.effort || p.reasoning_effort ||
        p.collaboration_mode && p.collaboration_mode.settings && p.collaboration_mode.settings.reasoning_effort ||
        thinkingEffort;
    }
    if (l.type === 'token_usage_record') {
      pendingUsageModel = codexResponseModel(p.response_id) || pendingUsageModel;
      pendingUsageRecord = true;
    }
    const compaction = codexCompactionDetails(l);
    // context_compacted is the completion notification for the preceding
    // compacted record. Its token count is the post-compaction context, not a
    // second compaction boundary.
    if (compaction && compaction.eventType !== 'context_compacted') {
      const beforeTokens = compaction.beforeTokens ?? contextTokens;
      if (beforeTokens != null) contextPeaks.push(beforeTokens);
      contextTokens = compaction.afterTokens;
    }
    if (l.type === 'event_msg') {
      if (p.type === 'user_message' && p.message) {
        userCount++;
        if (!firstUserText) firstUserText = p.message;
        bumpDate(activityByDay, l.timestamp);
      }
      if (p.type === 'agent_message' && p.message) {
        agentCount++;
        lastAgentText = p.message;
        bumpDate(activityByDay, l.timestamp);
      }
      if (p.type === 'token_count' && p.info && p.info.last_token_usage) {
        const u = p.info.last_token_usage;
        contextTokens = u.total_tokens || contextTokens;
        if (!hasTokenUsageRecords || pendingUsageRecord) {
          usageRecords.push({ model: model === 'codex-auto-review' ? model : pendingUsageModel || model, usage: normalizedUsage(u, 'codex'), ts: l.timestamp || null });
        }
        pendingUsageModel = null;
        pendingUsageRecord = false;
      }
    }
    if (l.type === 'response_item') {
      if (compactionSourceItems.has(l)) continue;
      const text = codexResponseMessageText(p);
      if (text) responseMessages[p.role].push({ text, ts: l.timestamp });
    }
  }
  // Recent Codex Desktop builds no longer emit user_message/agent_message
  // event_msg rows. Prefer those legacy semantic events when present, and
  // otherwise fall back to the corresponding response items.
  if (!userCount) {
    userCount = responseMessages.user.length;
    firstUserText = responseMessages.user[0]?.text || null;
    for (const message of responseMessages.user) bumpDate(activityByDay, message.ts);
  }
  if (!agentCount) {
    agentCount = responseMessages.assistant.length;
    lastAgentText = responseMessages.assistant.at(-1)?.text || null;
    for (const message of responseMessages.assistant) bumpDate(activityByDay, message.ts);
  }
  if (!firstUserText && !agentCount && sessionKind !== 'subagent') return null;
  const totals = summarizeUsageRecords(usageRecords);

  return {
    source: 'codex',
    daily: summarizeDailyRecords(usageRecords),
    activity: activityFromMap(activityByDay),
    id: sessionId,
    file,
    project: cwd || '(未知项目)',
    title: sessionKind === 'subagent' && subagentType === 'guardian'
      ? 'Codex auto-review'
      : truncate(subagentTitle || firstUserText || '(无标题)', 80),
    lastMessage: truncate(lastAgentText || '', 120),
    firstTs, lastTs,
    turns: userCount + agentCount,
    gitBranch: null,
    version: source,
    model,
    models: [...models],
    thinkingEffort,
    contextTokens,
    contextPeaks,
    usage: totals.usage,
    cost: totals.cost,
    sizeBytes: stat.size,
    sessionKind,
    parentSessionId,
    parentFile: null,
    subagentType,
  };
}

// Kimi Code keeps a full event log alongside a compacted context snapshot.
const KIMI_HOME = path.resolve(process.env.KIMI_SHARE_DIR || path.join(HOME, '.kimi'));
const KIMI_DIR = path.join(KIMI_HOME, 'sessions');
const KIMI_CODE_HOME = path.resolve(process.env.KIMI_CODE_HOME || path.join(HOME, '.kimi-code'));
const KIMI_CODE_DIR = path.join(KIMI_CODE_HOME, 'sessions');

function readKimiJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; }
}

function listKimiSessionFiles(dir = KIMI_DIR) {
  const files = [];
  for (const project of safeReadDir(dir)) {
    if (!project.isDirectory()) continue;
    const projectDir = path.join(dir, project.name);
    for (const entry of safeReadDir(projectDir)) {
      const file = path.join(projectDir, entry.name);
      if (entry.isDirectory()) {
        const agentsDir = path.join(file, 'agents');
        for (const agent of safeReadDir(agentsDir)) {
          if (!agent.isDirectory()) continue;
          const agentWire = path.join(agentsDir, agent.name, 'wire.jsonl');
          if (fs.existsSync(agentWire)) files.push(agentWire);
        }
        if (fs.existsSync(path.join(agentsDir, 'main', 'wire.jsonl'))) continue;
        const wire = path.join(file, 'wire.jsonl');
        const context = path.join(file, 'context.jsonl');
        // An empty/header-only wire file does not contain any history yet.
        let hasEvents = false;
        let fd;
        try {
          fd = fs.openSync(wire, 'r');
          const prefix = Buffer.alloc(4096);
          const length = fs.readSync(fd, prefix, 0, prefix.length, 0);
          hasEvents = /"message"\s*:\s*\{/.test(prefix.toString('utf8', 0, length));
        } catch {} finally { if (fd !== undefined) fs.closeSync(fd); }
        if (hasEvents) files.push(wire);
        else if (fs.existsSync(context)) files.push(context);
      } else if (entry.isFile() && entry.name.endsWith('.jsonl') &&
          !fs.existsSync(path.join(projectDir, entry.name.slice(0, -6)))) files.push(file);
    }
  }
  return files;
}

function kimiTimestamp(value) {
  return isoTime(typeof value === 'number' ? value * 1000 : value);
}

function parseKimi(file, content) {
  const lines = content == null ? parseLines(file) : parseJsonLines(content);
  const messages = [], calls = new Map(), usageRecords = [], peaks = [];
  let contextTokens = null, peak = 0, model = null, lastCall = null, mergeText = false;
  let cwd = null, thinkingEffort = null;
  const models = new Set();
  const hasPrompts = lines.some(row => row?.type === 'turn.prompt');
  const pushText = (role, text, ts, merge = false) => {
    if (!text) return;
    const previous = messages.at(-1);
    if (merge && mergeText && previous?.role === role) previous.text += text;
    else messages.push({ role, text, ts });
    mergeText = merge;
  };
  const updateCall = call => {
    call.input = truncate(call.arguments, 400);
    Object.assign(call, toolRenderData(call.toolName, call.arguments));
    call.text = call.toolName + ' ' + call.input;
  };
  const toolCall = (p, ts) => {
    const fn = p.function || p;
    const call = { role: 'tool_use', toolName: fn.name, callId: p.id,
      arguments: fn.arguments || '', ts };
    updateCall(call);
    messages.push(call);
    calls.set(p.id, call);
    lastCall = call;
    mergeText = false;
  };
  const toolResult = (id, output, ts, isError = false) => {
    const call = calls.get(id);
    const text = extractText(output);
    messages.push({ role: 'tool_result', callId: id, toolName: call?.toolName,
      text, output: text, isError, ts, ...(call?.read ? { readContent: text } : {}) });
    mergeText = false;
  };
  for (const row of lines) {
    if (!row || typeof row !== 'object') continue;
    const ts = row.time != null ? isoTime(row.time) : kimiTimestamp(row.timestamp);
    // Node.js Kimi Code 1.5 logs: milliseconds, flat events and camelCase usage.
    if (row.type === 'profile.bind' || row.type === 'llm.request') {
      model = row.model || model;
      cwd = row.environmentDisclosure?.cwd || cwd;
      thinkingEffort = row.thinkingEffort || thinkingEffort;
      if (model) models.add(model);
      continue;
    }
    if (row.type === 'usage.record') {
      const u = row.usage || {};
      model = row.model || model;
      if (model) models.add(model);
      contextTokens = Number(u.inputOther || 0) + Number(u.inputCacheRead || 0) + Number(u.inputCacheCreation || 0);
      peak = Math.max(peak, contextTokens);
      usageRecords.push({ model, ts, usage: normalizedUsage({ input_tokens: u.inputOther,
        output_tokens: u.output, cache_read_input_tokens: u.inputCacheRead,
        cache_creation_input_tokens: u.inputCacheCreation,
        cache_creation: u.cacheCreation, cache_write_1h_tokens: u.inputCacheCreation1h }, 'kimi') });
      continue;
    }
    if (row.type === 'token_counting.measured') {
      contextTokens = Number(row.tokens || 0);
      peak = Math.max(peak, contextTokens);
      continue;
    }
    if (row.type === 'turn.prompt') {
      pushText('user', extractText(row.input), ts);
      continue;
    }
    if (row.type === 'agent.message.appended' && !hasPrompts && row.message?.message?.role === 'user') {
      pushText('user', extractText(row.message.message.content), ts);
      continue;
    }
    if (row.type === 'context.append_loop_event') {
      const e = row.event || {};
      if (e.type === 'content.part') {
        if (e.part?.type === 'text') pushText('assistant', e.part.text, ts, true);
        else if (e.part?.type === 'think') pushText('thinking', e.part.think, ts, true);
      } else if (e.type === 'tool.call') {
        toolCall({ id: e.toolCallId, function: { name: e.name, arguments: JSON.stringify(e.args || {}) } }, ts);
      } else if (e.type === 'tool.result') {
        toolResult(e.toolCallId, e.result?.output || e.result?.note, ts, e.result?.isError);
      } else if (e.type === 'step.begin' || e.type === 'step.end') {
        mergeText = false;
        lastCall = null;
      } else if (e.type === 'compaction.begin') {
        if (peak) peaks.push(peak);
        peak = 0;
        contextTokens = null;
        messages.push({ role: 'compaction', text: '上下文已压缩', ts });
        mergeText = false;
      }
      continue;
    }
    if (row.type === 'subagent.spawned' || row.type === 'subagent.completed') {
      messages.push({ role: 'subagent', event: row.type === 'subagent.spawned' ? 'started' : 'completed',
        agentId: row.subagentId, title: row.description || null,
        text: row.resultSummary || row.description || 'Agent 已创建', ts });
      mergeText = false;
      continue;
    }
    const event = row.message;
    if (event?.type) {
      const p = event.payload || {};
      if (event.type === 'TurnBegin' || event.type === 'SteerInput') {
        pushText('user', extractText(p.user_input), ts);
      } else if (event.type === 'TextPart') pushText('assistant', p.text, ts, true);
      else if (event.type === 'ThinkPart') pushText('thinking', p.think, ts, true);
      else if (event.type === 'ToolCall') toolCall(p, ts);
      else if (event.type === 'ToolCallPart' && lastCall) {
        lastCall.arguments += p.arguments_part || '';
        updateCall(lastCall);
      } else if (event.type === 'ToolResult') {
        const result = p.return_value || {};
        toolResult(p.tool_call_id, result.output || result.message, ts, result.is_error);
      } else if (event.type === 'StatusUpdate') {
        model = p.model || model;
        if (p.context_tokens != null) contextTokens = Number(p.context_tokens);
        const u = p.token_usage;
        if (u) {
          if (p.context_tokens == null) contextTokens = Number(u.input_other || 0) +
            Number(u.input_cache_read || 0) + Number(u.input_cache_creation || 0);
          usageRecords.push({ model, ts, usage: normalizedUsage({ input_tokens: u.input_other,
            output_tokens: u.output, cache_read_input_tokens: u.input_cache_read,
            cache_creation_input_tokens: u.input_cache_creation }, 'kimi') });
        }
        peak = Math.max(peak, contextTokens || 0);
      } else if (event.type === 'CompactionBegin') {
        if (peak) peaks.push(peak);
        peak = 0;
        contextTokens = null;
        messages.push({ role: 'compaction', text: '上下文已压缩', ts });
        mergeText = false;
      } else if (['StepBegin', 'TurnEnd', 'StepInterrupted'].includes(event.type)) {
        mergeText = false;
        lastCall = null;
      }
      continue;
    }
    // Older sessions may only have a context snapshot (no timestamps/usage history).
    if (row.role === '_usage') {
      contextTokens = Number(row.token_count ?? row.tokens ?? 0);
      continue;
    }
    if (row.role === 'tool') toolResult(row.tool_call_id, row.content, ts);
    else if (row.role === 'user' || row.role === 'assistant') {
      if (Array.isArray(row.content)) {
        for (const part of row.content) {
          if (part?.type === 'think') pushText('thinking', part.think, ts);
          else if (part?.type === 'text') pushText(row.role, part.text, ts, true);
        }
      } else pushText(row.role, extractText(row.content), ts);
      for (const call of row.tool_calls || []) toolCall(call, ts);
      mergeText = false;
    }
  }
  return { messages, usageRecords, contextTokens, contextPeaks: peaks, model,
    models: [...new Set([...models, ...usageRecords.map(r => r.model).filter(Boolean)])], cwd, thinkingEffort };
}

function detailKimi(file, content) {
  return parseKimi(file, content).messages;
}

function summarizeKimi(file, stat, content) {
  const parsed = parseKimi(file, content);
  const turns = parsed.messages.filter(m => m.role === 'user' || m.role === 'assistant');
  if (!parsed.messages.length) return null;
  const firstUser = turns.find(m => m.role === 'user');
  const lastAssistant = turns.filter(m => m.role === 'assistant').at(-1);
  const times = parsed.messages.map(m => m.ts).filter(Boolean);
  const activity = new Map();
  for (const m of turns) bumpDate(activity, m.ts);
  const totals = summarizeUsageRecords(parsed.usageRecords);
  return { source: 'kimi', id: path.basename(file) === 'wire.jsonl' || path.basename(file) === 'context.jsonl'
    ? path.basename(path.dirname(file)) : path.basename(file, '.jsonl'), file,
    project: parsed.cwd || '(未知项目)', title: truncate(firstUser?.text || '(无标题)', 80),
    lastMessage: truncate(lastAssistant?.text || '', 120),
    firstTs: times[0] || isoTime(stat.birthtimeMs || stat.mtimeMs),
    lastTs: times.at(-1) || isoTime(stat.mtimeMs), turns: turns.length,
    gitBranch: null, version: 'Kimi Code', model: parsed.model,
    models: parsed.models, thinkingEffort: parsed.thinkingEffort,
    contextTokens: parsed.contextTokens, contextPeaks: parsed.contextPeaks,
    usage: totals.usage, cost: totals.cost, daily: summarizeDailyRecords(parsed.usageRecords),
    activity: activityFromMap(activity), sizeBytes: stat.size, sessionKind: 'agent' };
}

function decorateKimiSummary(summary, projects) {
  if (!summary) return null;
  if (path.basename(path.dirname(path.dirname(summary.file))) === 'agents') {
    const agentDir = path.dirname(summary.file);
    const agentId = path.basename(agentDir);
    const sessionDir = path.dirname(path.dirname(agentDir));
    const state = readKimiJson(path.join(sessionDir, 'state.json'));
    const agent = state.agents?.[agentId] || {};
    const isSubagent = agentId !== 'main';
    return { ...summary, id: isSubagent ? `${state.id || path.basename(sessionDir)}:${agentId}` : state.id || path.basename(sessionDir),
      project: state.cwd || summary.project,
      title: truncate(isSubagent ? agent.description || summary.title : state.title || summary.title, 80),
      sessionKind: isSubagent ? 'subagent' : 'agent',
      ...(isSubagent ? { agentId, subagentType: agent.type || 'kimi',
        parentFile: path.join(sessionDir, 'agents', agent.parentAgentId || 'main', 'wire.jsonl') } : {}) };
  }
  const modern = ['wire.jsonl', 'context.jsonl'].includes(path.basename(summary.file));
  const sessionDir = modern ? path.dirname(summary.file) : null;
  const projectKey = path.basename(modern ? path.dirname(sessionDir) : path.dirname(summary.file));
  const state = sessionDir ? readKimiJson(path.join(sessionDir, 'state.json')) : {};
  const legacy = sessionDir ? readKimiJson(path.join(sessionDir, 'metadata.json')) : {};
  return { ...summary, project: projects.get(projectKey) || summary.project,
    title: truncate(state.custom_title || legacy.title || summary.title, 80) };
}

function kimiProjects(home = KIMI_HOME) {
  const projects = new Map();
  for (const entry of readKimiJson(path.join(home, 'kimi.json')).work_dirs || []) {
    if (typeof entry.path !== 'string') continue;
    const hash = crypto.createHash('md5').update(entry.path).digest('hex');
    projects.set(hash, entry.path);
    if (entry.kaos) projects.set(entry.kaos + '_' + hash, entry.path);
  }
  return projects;
}

// DeepSeek Harness 会话摘要（~/.dsh/sessions/**/session.jsonl.zstd）
function summarizeDsh(file, stat, content) {
  const lines = content == null ? parseLines(file) : parseJsonLines(content);
  let cwd = null, sessionId = path.basename(path.dirname(file)), title = null, model = null;
  let thinkingEffort = null;
  let firstTs = null, lastTs = null, firstUserText = null, lastAgentText = null;
  let userCount = 0, agentCount = 0, contextTokens = null, contextPeak = 0;
  const contextPeaks = [];
  const models = new Set();
  const usageRecords = [];
  const activityByDay = new Map();
  const spawnedAgentIds = new Set();
  let goalObjective = null, hasGoalEvent = false;
  let sessionKind = 'agent', subagentType = null;

  for (const l of lines) {
    const ts = isoTime(l.time ?? l.createdAt);
    if (ts) { if (!firstTs) firstTs = ts; lastTs = ts; }
    const d = l.data || {};
    if (l.type === 'session') {
      cwd = l.cwd || cwd;
      sessionId = l.id || sessionId;
    } else if (l.type === 'subagent/descriptor') {
      sessionKind = 'subagent';
      subagentType = d.label || d.mode || 'dsh';
    } else if (l.type === 'subagent/catalog' && d.childId) {
      spawnedAgentIds.add(d.childId);
    } else if (l.type === 'goal/change') {
      hasGoalEvent = true;
      goalObjective = d.goal?.objective || goalObjective;
    } else if (l.type === 'session/title' && d.title) {
      title = d.title;
    } else if (l.type === 'request/header' || l.type === 'model/selection') {
      const config = l.type === 'model/selection' ? d : d.header?.config || {};
      if (config.model) { model = config.model; models.add(model); }
      thinkingEffort = config.reasoningEffort || config.reasoning_effort || thinkingEffort;
    } else if (l.type === 'compact/start' || l.type === 'compaction/start') {
      if (contextPeak) contextPeaks.push(contextPeak);
      contextPeak = 0;
      contextTokens = null;
    } else if (l.type === 'user/message') {
      const text = extractText(d.content);
      const goalEvent = parseDshGoalEvent(d);
      if (goalEvent) {
        hasGoalEvent = true;
        goalObjective = goalEvent.objective || goalObjective;
      }
      const hasImage = dshImageAttachments(d.content).length > 0;
      if ((text || hasImage) && !parseDshAgentMessage(d) && !parseDshSubagentNotice(d) &&
          !parseDshBackgroundTask(d) && !goalEvent && !parseDshRuntimeContext(d) &&
          d.source?.kind !== 'compact-checkpoint' && !isNoiseUserText(text) && !isDshCompactionMessage(text)) {
        userCount++;
        if (!firstUserText) firstUserText = text || null;
        bumpDate(activityByDay, ts);
      }
    } else if (l.type === 'assistant/message' && d.message) {
      const messageModel = d.message.source && d.message.source.model;
      if (messageModel) { model = messageModel; models.add(model); }
      const text = extractText(d.message.content);
      if (text) { agentCount++; lastAgentText = text; bumpDate(activityByDay, ts); }
      if (d.usage) {
        contextTokens = Number(d.usage.inputTokens || 0) + Number(d.usage.cacheReadTokens || 0);
        contextPeak = Math.max(contextPeak, contextTokens);
        usageRecords.push({
          model,
          usage: normalizedUsage({
            input_tokens: d.usage.inputTokens,
            output_tokens: d.usage.outputTokens,
            cache_read_input_tokens: d.usage.cacheReadTokens,
            reasoning_tokens: d.usage.reasoningTokens,
          }, 'dsh'),
          ts,
        });
      }
    } else if (l.type === 'tool/result') {
      const match = dshToolResultText(d.message).match(/started subagent\s+([\w-]+)/i);
      if (match) spawnedAgentIds.add(match[1]);
    }
  }
  // Goal-driven sessions can spend a long time emitting only reasoning and
  // tool calls. Keep them visible even before the first plain-text response.
  if (!userCount && !agentCount && !hasGoalEvent) return null;
  const totals = summarizeUsageRecords(usageRecords);
  return {
    source: 'dsh',
    daily: summarizeDailyRecords(usageRecords),
    activity: activityFromMap(activityByDay),
    id: sessionId,
    file,
    project: cwd || '(未知项目)',
    title: truncate(title || firstUserText || goalObjective || '(无标题)', 80),
    lastMessage: truncate(lastAgentText || '', 120),
    firstTs, lastTs,
    turns: userCount + agentCount,
    gitBranch: null,
    version: 'DeepSeek Harness',
    model,
    models: [...models],
    thinkingEffort,
    contextTokens,
    contextPeaks,
    usage: totals.usage,
    cost: totals.cost,
    sizeBytes: stat.size,
    sessionKind,
    subagentType,
    spawnedAgentIds: [...spawnedAgentIds],
  };
}

// OpenClaw 会话摘要（~/.openclaw/agents/<agent>/sessions/<uuid>.jsonl）
function summarizeOpenClaw(file, stat, content) {
  const lines = content == null ? parseLines(file) : parseJsonLines(content);
  let cwd = null, sessionId = path.basename(file, '.jsonl'), provider = null, model = null;
  let firstTs = null, lastTs = null, firstUserText = null, lastAgentText = null;
  let userCount = 0, agentCount = 0, contextTokens = null;
  let thinkingEffort = null;
  const models = new Set();
  const usageRecords = [];
  const activityByDay = new Map();

  for (const l of lines) {
    if (l.timestamp) { if (!firstTs) firstTs = l.timestamp; lastTs = l.timestamp; }
    if (l.type === 'session') {
      cwd = l.cwd || cwd;
      sessionId = l.id || sessionId;
      thinkingEffort = extractThinkingEffort(l) || thinkingEffort;
    }
    if (l.type === 'model_change') {
      provider = l.provider || provider;
      if (l.modelId) { model = l.modelId; models.add(model); }
      thinkingEffort = extractThinkingEffort(l) || thinkingEffort;
    }
    if (l.type !== 'message' || !l.message) continue;
    const m = l.message;
    thinkingEffort = extractThinkingEffort(m) || thinkingEffort;
    const ts = l.timestamp || (m.timestamp ? new Date(m.timestamp).toISOString() : null);
    const text = extractText(m.content);
    if (m.role === 'user' && text && !isNoiseUserText(text)) {
      userCount++;
      if (!firstUserText) firstUserText = text;
      bumpDate(activityByDay, ts);
    } else if (m.role === 'assistant') {
      provider = m.provider || provider;
      if (m.model && m.model !== '<synthetic>') {
        model = m.model;
        models.add(model);
      }
      if (text) { agentCount++; lastAgentText = text; bumpDate(activityByDay, ts); }
      else if (Array.isArray(m.content) && m.content.length) agentCount++;
      if (m.usage) {
        contextTokens = Number(m.usage.totalTokens ?? m.usage.total_tokens) || contextTokens;
        usageRecords.push({
          model,
          usage: normalizedUsage({
            input_tokens: m.usage.input ?? m.usage.input_tokens,
            output_tokens: m.usage.output ?? m.usage.output_tokens,
            cache_read_input_tokens: m.usage.cacheRead ?? m.usage.cache_read_input_tokens,
            cache_write_tokens: m.usage.cacheWrite ?? m.usage.cache_write_tokens,
            reasoning_tokens: m.usage.reasoning ?? m.usage.reasoning_tokens,
          }, 'openclaw'),
          ts,
        });
      }
    }
  }
  if (!firstUserText && !agentCount) return null;
  const totals = summarizeUsageRecords(usageRecords);
  const relative = path.relative(OPENCLAW_AGENTS_DIR, file).split(path.sep);
  const agentId = relative.length >= 3 ? relative[0] : null;

  return {
    source: 'openclaw',
    daily: summarizeDailyRecords(usageRecords),
    activity: activityFromMap(activityByDay),
    id: sessionId,
    file,
    project: cwd || (agentId ? `openclaw://${agentId}` : 'openclaw://unknown'),
    title: truncate(firstUserText || '(无标题)', 80),
    lastMessage: truncate(lastAgentText || '', 120),
    firstTs, lastTs,
    turns: userCount + agentCount,
    gitBranch: null,
    version: agentId || provider,
    model,
    models: [...models],
    thinkingEffort,
    contextTokens,
    usage: totals.usage,
    cost: totals.cost,
    sizeBytes: stat.size,
  };
}

// Cetus 使用与 OpenClaw 兼容的 JSONL 会话事件格式。
function summarizeCetus(file, stat, content) {
  const summary = summarizeOpenClaw(file, stat, content);
  return summary && {
    ...summary,
    source: 'cetus',
    project: summary.project.startsWith('openclaw://') ? 'cetus://unknown' : summary.project,
    version: 'Cetus',
  };
}

// ---------- Agent Remote SSH ----------

function execFileText(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { timeout: 10000, maxBuffer: REMOTE_MAX_BUFFER, ...options },
      (err, stdout, stderr) => {
        if (err) {
          err.stderr = stderr;
          reject(err);
        } else resolve(stdout);
      });
  });
}

function shellQuote(s) {
  return "'" + String(s).replace(/'/g, "'\\''") + "'";
}

function sshCommand(host, script, options = {}) {
  return execFileText('ssh', [...SSH_ARGS, host, `sh -c ${shellQuote(script)}`], options);
}

let remoteHostsCache = { at: 0, hosts: [] };

async function discoverRemoteHosts() {
  if (Date.now() - remoteHostsCache.at < 5000) return remoteHostsCache.hosts;
  const hosts = new Set((process.env.WATCHCAT_SSH_HOSTS || '').split(',').map(s => s.trim()).filter(Boolean));
  try {
    const stdout = await execFileText('ps', ['-ww', '-axo', 'command='], { maxBuffer: 8 * 1024 * 1024 });
    for (const line of stdout.split('\n')) {
      if (!/(?:^|\/)ssh\s/.test(line) || !line.includes('codex app-server proxy')) continue;
      const commandStart = line.indexOf(' sh -c ');
      if (commandStart < 0) continue;
      // Codex Desktop 的连接格式为: ssh [options] <host> sh -c ...
      const prefix = line.slice(0, commandStart).trim().split(/\s+/);
      const host = prefix[prefix.length - 1];
      if (/^[\w.@:-]+$/.test(host)) hosts.add(host);
    }
  } catch { /* ps 不可用时仍使用显式配置 */ }
  remoteHostsCache = { at: Date.now(), hosts: [...hosts] };
  return remoteHostsCache.hosts;
}

const REMOTE_SCAN_SCRIPT = `
codex_root="\${CODEX_HOME:-$HOME/.codex}/sessions"
if [ -z "$CODEX_HOME" ] && [ -d /proc ] && command -v pgrep >/dev/null 2>&1; then
  for pid in $(pgrep -x codex 2>/dev/null); do
    active_home=$(tr '\\000' '\\n' < "/proc/$pid/environ" 2>/dev/null | sed -n 's/^CODEX_HOME=//p')
    if [ -n "$active_home" ] && [ -d "$active_home/sessions" ]; then
      codex_root="$active_home/sessions"
      break
    fi
  done
fi
claude_root="\${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects"
if [ -f "\${codex_root%/sessions}/session_index.jsonl" ]; then
  printf 'CODEX_TITLES\\t'
  base64 < "\${codex_root%/sessions}/session_index.jsonl" | tr -d '\\n'
  printf '\\n'
fi
if command -v python3 >/dev/null 2>&1; then
  python3 - "$codex_root/.." <<'PYCODEX'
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
elif command -v sqlite3 >/dev/null 2>&1; then
  ls -t "\${codex_root%/sessions}"/state_*.sqlite 2>/dev/null | while IFS= read -r db; do
    titles=$(sqlite3 -readonly -json "$db" 'SELECT id, title, name FROM threads' 2>/dev/null) || titles=$(sqlite3 -readonly -json "$db" 'SELECT id, title FROM threads' 2>/dev/null) || continue
    printf 'CODEX_DB_TITLES\\t%s\\n' "$(printf '%s' "$titles" | base64 | tr -d '\\n')"
    break
  done
fi
printf 'ROOT\\tcodex\\t%s\\n' "$codex_root"
printf 'ROOT\\tclaude\\t%s\\n' "$claude_root"
if [ -d "$codex_root" ]; then
  if stat -c '%Y' "$codex_root" >/dev/null 2>&1; then
    find "$codex_root" -type f -name '*.jsonl' -exec stat -c 'FILE\tcodex\t%Y\t%s\t%n' {} + 2>/dev/null
  else
    find "$codex_root" -type f -name '*.jsonl' -exec stat -f 'FILE\tcodex\t%m\t%z\t%N' {} + 2>/dev/null
  fi
  find "$codex_root" -type f -name '*.jsonl' -exec sh -c '
    for file do
      printf "CODEX_META\t%s\t" "$file"
      head -n 1 "$file" 2>/dev/null | head -c 2048 | base64 | tr -d "\n"
      printf "\n"
    done
  ' sh {} + 2>/dev/null
fi
if [ -d "$claude_root" ]; then
  if stat -c '%Y' "$claude_root" >/dev/null 2>&1; then
    find "$claude_root" -type f -name '*.jsonl' -exec stat -c 'FILE\tclaude\t%Y\t%s\t%n' {} + 2>/dev/null
  else
    find "$claude_root" -type f -name '*.jsonl' -exec stat -f 'FILE\tclaude\t%m\t%z\t%N' {} + 2>/dev/null
  fi
fi
if command -v lsof >/dev/null 2>&1; then
  lsof -Fn -c codex -c claude 2>/dev/null | sed -n 's/^n\\(.*\\.jsonl\\)$/OPEN\\t\\1/p'
fi
if command -v pgrep >/dev/null 2>&1 && [ -d /proc ]; then
  for pid in $(pgrep -x claude 2>/dev/null); do
    cwd=$(readlink "/proc/$pid/cwd" 2>/dev/null) || continue
    printf 'ALIVE\\tclaude\\t%s\\n' "$cwd"
  done
elif command -v lsof >/dev/null 2>&1; then
  lsof -a -c claude -d cwd -Fn 2>/dev/null | sed -n 's/^n/ALIVE\\tclaude\\t/p'
fi
`;

function remoteClaudeParentPath(file) {
  const subagentsDir = path.posix.dirname(file);
  if (path.posix.basename(subagentsDir) !== 'subagents') return null;
  const sessionDir = path.posix.dirname(subagentsDir);
  return path.posix.join(path.posix.dirname(sessionDir), path.posix.basename(sessionDir) + '.jsonl');
}

function parseRemoteScan(stdout) {
  const result = { roots: {}, files: [], openFiles: new Set(), aliveProjects: {}, codexMeta: new Map(), codexTitles: new Map() };
  let titleIndex = '', titleRows = [];
  for (const line of stdout.split('\n')) {
    const fields = line.split('\t');
    if (fields[0] === 'CODEX_TITLES') {
      titleIndex = Buffer.from(fields[1] || '', 'base64').toString('utf8');
    } else if (fields[0] === 'CODEX_DB_TITLES') {
      try { titleRows = JSON.parse(Buffer.from(fields[1] || '', 'base64').toString('utf8')); } catch {}
    } else if (fields[0] === 'ROOT' && fields.length >= 3) result.roots[fields[1]] = fields.slice(2).join('\t');
    else if (fields[0] === 'FILE' && fields.length >= 5) {
      result.files.push({ kind: fields[1], mtimeMs: Number(fields[2]) * 1000, size: Number(fields[3]), path: fields.slice(4).join('\t') });
    } else if (fields[0] === 'OPEN') result.openFiles.add(fields.slice(1).join('\t'));
    else if (fields[0] === 'CODEX_META' && fields.length >= 3) {
      const file = fields[1];
      try {
        const prefix = Buffer.from(fields.slice(2).join('\t'), 'base64').toString('utf8');
        const id = prefix.match(/"payload"\s*:\s*\{\s*"(?:id|session_id)"\s*:\s*"([^"]+)"/)?.[1];
        const parentId = prefix.match(/"parent_thread_id"\s*:\s*"([^"]+)"/)?.[1] || null;
        if (id) result.codexMeta.set(file, { id, parentId });
      } catch { /* 截断或损坏的元数据按普通会话处理 */ }
    }
    else if (fields[0] === 'ALIVE' && fields.length >= 3) {
      if (!result.aliveProjects[fields[1]]) result.aliveProjects[fields[1]] = new Set();
      result.aliveProjects[fields[1]].add(fields.slice(2).join('\t'));
    }
  }
  result.codexTitles = parseCodexTitles(titleIndex, Array.isArray(titleRows) ? titleRows : []);
  result.files.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const allFiles = result.files;
  result.fileMetadata = new Map(allFiles.map(meta => [meta.kind + '\0' + meta.path, meta]));
  const primary = allFiles.filter(file =>
    (file.kind !== 'claude' || !remoteClaudeParentPath(file.path)) &&
    (file.kind !== 'codex' || !result.codexMeta.get(file.path)?.parentId)).slice(0, REMOTE_MAX_FILES);
  const primaryPaths = new Set(primary.map(file => file.kind + '\0' + file.path));
  const children = allFiles.filter(file => {
    if (file.kind === 'claude') {
      const parent = remoteClaudeParentPath(file.path);
      return parent && primaryPaths.has('claude\0' + parent);
    }
    return false;
  });
  const selectedCodexIds = new Set(primary.filter(file => file.kind === 'codex')
    .map(file => result.codexMeta.get(file.path)?.id).filter(Boolean));
  let added;
  do {
    added = false;
    for (const file of allFiles) {
      if (file.kind !== 'codex' || primaryPaths.has('codex\0' + file.path)) continue;
      const meta = result.codexMeta.get(file.path);
      if (!meta?.parentId || !selectedCodexIds.has(meta.parentId)) continue;
      primaryPaths.add('codex\0' + file.path);
      children.push(file);
      if (meta.id && !selectedCodexIds.has(meta.id)) { selectedCodexIds.add(meta.id); added = true; }
    }
  } while (added);
  result.files = [...primary, ...children].sort((a, b) => b.mtimeMs - a.mtimeMs);
  return result;
}

function remoteFileId(kind, host, file) {
  return 'remote-' + kind + ':' + Buffer.from(host + '\0' + file).toString('base64url');
}

// Remote bodies stay on disk as JSONL or gzip; memory caches only metadata and summaries.
const remoteSummaryCache = new Map(); // host\0path -> { mtimeMs, size, cacheFile, summary }
const remoteFileIndex = new Map(); // opaque id -> metadata entry
const remoteProjectPathCache = new Map(); // host\0cwd -> canonical cwd
let remoteSessionsCache = { at: 0, sessions: [], hosts: [], errors: [] };
let remoteScanPromise = null;

function remoteCacheKey(kind, host, file) {
  return kind + '\0' + host + '\0' + file;
}

function summarizeRemoteCacheEntry(entry) {
  const id = remoteFileId(entry.kind, entry.host, entry.path);
  let summary;
  try {
    const content = readRemoteContent(entry.cacheFile);
    const stat = { mtimeMs: entry.mtimeMs, size: entry.size };
    summary = entry.kind === 'claude'
      ? summarizeClaude(entry.path, stat, content)
      : summarizeCodex(entry.path, stat, content);
  } catch {
    return null;
  }
  if (!summary) return null;
  const parentFile = summary.parentFile
    ? remoteFileId(entry.kind, entry.host, summary.parentFile) : null;
  return { ...summary, file: id, parentFile, sizeBytes: entry.size };
}

function remoteHistoryDigest(entry) {
  return crypto.createHash('sha256')
    .update(remoteCacheKey(entry.kind, entry.host, entry.path)).digest('hex');
}

function remoteHistoryFile(entry) {
  return path.join(REMOTE_HISTORY_DIR, remoteHistoryDigest(entry) + '.json');
}

function remoteContentFile(entry) {
  return path.join(REMOTE_HISTORY_DIR, remoteHistoryDigest(entry) + '.jsonl');
}

function ensureRemoteHistoryDir() {
  fs.mkdirSync(REMOTE_HISTORY_DIR, { recursive: true, mode: 0o700 });
}

function writeRemoteContent(entry, content, append, file = remoteContentFile(entry)) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  if (append) {
    fs.appendFileSync(file, content, { mode: 0o600 });
  } else {
    const temp = file + '.' + process.pid + '.tmp';
    fs.writeFileSync(temp, content, { mode: 0o600 });
    fs.renameSync(temp, file);
  }
  fs.rmSync(file + '.gz', { force: true });
  return file;
}

function readRemoteContent(file) {
  const bytes = fs.readFileSync(file);
  return (file.endsWith('.gz') ? zlib.gunzipSync(bytes) : bytes).toString('utf8');
}

function restoreRemoteContent(entry) {
  if (!entry.cacheFile.endsWith('.gz')) return;
  const content = readRemoteContent(entry.cacheFile);
  if (Buffer.byteLength(content) !== entry.size) throw new Error('remote cache size mismatch');
  entry.cacheFile = writeRemoteContent(entry, content, false, entry.cacheFile.slice(0, -3));
}

async function compressRemoteContent(entry) {
  if (entry.cacheFile.endsWith('.gz')) return false;
  const original = entry.cacheFile;
  const target = original + '.gz';
  const temp = target + '.' + process.pid + '.tmp';
  try {
    const source = fs.createReadStream(original);
    const originalHash = crypto.createHash('sha256');
    source.on('data', chunk => originalHash.update(chunk));
    await pipeline(source, zlib.createGzip(),
      fs.createWriteStream(temp, { mode: 0o600 }));
    const restoredHash = crypto.createHash('sha256');
    await pipeline(fs.createReadStream(temp), zlib.createGunzip(), restoredHash);
    if (originalHash.digest('hex') !== restoredHash.digest('hex')) {
      throw new Error('remote cache compression verification failed');
    }
    // Publish the complete gzip before removing the original. Readers see either
    // the original file or a complete gzip; an interrupted migration keeps both.
    fs.renameSync(temp, target);
    entry.cacheFile = target;
    fs.unlinkSync(original);
    return true;
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

function shouldCompressRemoteContent(entry, meta, openFiles, now = Date.now()) {
  return !!meta && entry.size === meta.size && entry.mtimeMs === meta.mtimeMs &&
    meta.mtimeMs > 0 && now - meta.mtimeMs >= 24 * 60 * 60 * 1000 &&
    !openFiles.has(meta.path);
}

function persistRemoteHistory(entry) {
  try {
    ensureRemoteHistoryDir();
    const file = remoteHistoryFile(entry);
    const temp = file + '.' + process.pid + '.tmp';
    const record = {
      version: 2,
      kind: entry.kind, host: entry.host, path: entry.path, root: entry.root,
      mtimeMs: entry.mtimeMs, size: entry.size, canonicalProject: entry.canonicalProject,
      codexTitle: entry.codexTitle,
    };
    fs.writeFileSync(temp, JSON.stringify(record), { mode: 0o600 });
    fs.renameSync(temp, file);
  } catch (error) {
    console.error('无法保存远端会话缓存:', error.message);
  }
}

// 元数据里的 size 是写入时远端正文的长度,正文缓存文件应当与之完全一致。
// 更长说明有两次扫描并发地把同一段后缀追加了进来,截断回已知的正确长度;
// 更短说明上次写入未完成,返回 false,由调用方丢弃后重新拉取。
function alignRemoteCacheFile(cacheFile, declaredSize) {
  const compressed = cacheFile.endsWith('.gz');
  const content = compressed ? zlib.gunzipSync(fs.readFileSync(cacheFile)) : null;
  const actualSize = compressed ? content.length : fs.statSync(cacheFile).size;
  if (declaredSize > 0 && actualSize !== declaredSize) {
    if (actualSize > declaredSize) {
      if (compressed) {
        const temp = cacheFile + '.' + process.pid + '.tmp';
        fs.writeFileSync(temp, zlib.gzipSync(content.subarray(0, declaredSize)), { mode: 0o600 });
        fs.renameSync(temp, cacheFile);
      } else fs.truncateSync(cacheFile, declaredSize);
      return true;
    }
    return false;
  }
  return true;
}

function loadRemoteHistory() {
  for (const item of safeReadDir(REMOTE_HISTORY_DIR)) {
    if (!item.isFile() || !item.name.endsWith('.json')) continue;
    try {
      const entry = JSON.parse(fs.readFileSync(path.join(REMOTE_HISTORY_DIR, item.name), 'utf8'));
      if (!['claude', 'codex'].includes(entry.kind) || typeof entry.host !== 'string' ||
          typeof entry.path !== 'string') continue;
      const legacyContent = typeof entry.content === 'string' ? entry.content : null;
      entry.size = Number(entry.size) || (legacyContent == null ? 0 : Buffer.byteLength(legacyContent));
      entry.mtimeMs = Number(entry.mtimeMs) || 0;
      entry.cacheFile = remoteContentFile(entry);
      if (!fs.existsSync(entry.cacheFile) && fs.existsSync(entry.cacheFile + '.gz')) entry.cacheFile += '.gz';
      if (!fs.existsSync(entry.cacheFile)) {
        if (legacyContent == null) continue;
        entry.cacheFile = writeRemoteContent(entry, legacyContent, false);
      }
      if (!alignRemoteCacheFile(entry.cacheFile, entry.size)) {
        fs.rmSync(entry.cacheFile, { force: true });
        if (legacyContent == null) continue;
        entry.cacheFile = writeRemoteContent(entry, legacyContent, false);
      }
      if (!entry.cacheFile.endsWith('.gz')) entry.size = fs.statSync(entry.cacheFile).size;
      delete entry.content;
      entry.summary = summarizeRemoteCacheEntry(entry);
      if (entry.kind === 'codex' && entry.codexTitle && entry.summary) {
        entry.summary = { ...entry.summary, title: entry.codexTitle };
      }
      remoteSummaryCache.set(remoteCacheKey(entry.kind, entry.host, entry.path), entry);
      if (entry.canonicalProject && entry.summary?.project) {
        remoteProjectPathCache.set(entry.host + '\0' + entry.summary.project, entry.canonicalProject);
      }
      if (legacyContent != null || entry.version !== 2) persistRemoteHistory(entry);
    } catch { /* 单个损坏的缓存文件不影响其他历史会话 */ }
  }
}

loadRemoteHistory();

async function resolveRemoteProjectPaths(host, projects) {
  const paths = [...new Set(projects.filter(project => project && project.startsWith('/')))];
  const unresolved = paths.filter(project => !remoteProjectPathCache.has(host + '\0' + project));
  if (unresolved.length) {
    const script = `set -- ${unresolved.map(shellQuote).join(' ')}
for project do
  if command -v realpath >/dev/null 2>&1; then
    realpath -- "$project" 2>/dev/null || printf '%s\\n' "$project"
  elif command -v readlink >/dev/null 2>&1; then
    readlink -f -- "$project" 2>/dev/null || printf '%s\\n' "$project"
  else
    (cd "$project" 2>/dev/null && pwd -P) || printf '%s\\n' "$project"
  fi
done`;
    const resolved = (await sshCommand(host, script)).replace(/\n$/, '').split('\n');
    for (let i = 0; i < unresolved.length; i++) {
      remoteProjectPathCache.set(host + '\0' + unresolved[i], resolved[i] || unresolved[i]);
    }
  }
  return new Map(paths.map(project => [project, remoteProjectPathCache.get(host + '\0' + project) || project]));
}

async function readRemoteFile(host, file, offset, length) {
  if (length <= 0) return '';
  const quoted = shellQuote(file);
  const script = offset > 0
    ? `tail -c +${offset + 1} ${quoted} | head -c ${length}`
    : `head -c ${length} ${quoted}`;
  return sshCommand(host, script, { timeout: 30000 });
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index], index);
    }
  }
  const count = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: count }, worker));
  return results;
}

async function scanRemoteHost(host) {
  const scan = parseRemoteScan(await sshCommand(host, REMOTE_SCAN_SCRIPT));
  const entries = await mapLimit(scan.files, REMOTE_READ_CONCURRENCY, async (meta) => {
    const key = remoteCacheKey(meta.kind, host, meta.path);
    const previous = remoteSummaryCache.get(key);
    try {
      let cached = previous;
      let dirty = false;
      if (cached && (cached.mtimeMs !== meta.mtimeMs || cached.size !== meta.size || scan.openFiles.has(meta.path))) {
        restoreRemoteContent(cached);
      }
      if (!cached || cached.mtimeMs !== meta.mtimeMs || cached.size !== meta.size) {
        let cachedFileSize = -1;
        try { cachedFileSize = fs.statSync(cached.cacheFile).size; } catch {}
        const canAppend = cached && meta.size > cached.size && cachedFileSize === cached.size;
        const offset = canAppend ? cached.size : 0;
        const chunk = await readRemoteFile(host, meta.path, offset, meta.size - offset);
        if (Buffer.byteLength(chunk) !== meta.size - offset) {
          throw new Error(`remote session changed while reading: ${meta.path}`);
        }
        cached = {
          kind: meta.kind, host, path: meta.path, root: scan.roots[meta.kind],
          mtimeMs: meta.mtimeMs, size: meta.size,
        };
        cached.cacheFile = writeRemoteContent(cached, chunk, canAppend);
        // 追加写入后正文长度必须与远端一致;否则说明缓存与远端错位,整份重写。
        if (fs.statSync(cached.cacheFile).size !== meta.size) {
          const full = await readRemoteFile(host, meta.path, 0, meta.size);
          if (Buffer.byteLength(full) !== meta.size) {
            throw new Error(`remote session changed while reading: ${meta.path}`);
          }
          cached.cacheFile = writeRemoteContent(cached, full, false);
        }
        cached.summary = summarizeRemoteCacheEntry(cached);
        remoteSummaryCache.set(key, cached);
        dirty = true;
      }
      return { meta, cached, dirty };
    } catch (error) {
      return { meta, cached: previous, error };
    }
  });

  const currentKeys = new Set(scan.files.map(meta => remoteCacheKey(meta.kind, host, meta.path)));
  for (const [key, cached] of remoteSummaryCache) {
    if (cached.host !== host || currentKeys.has(key)) continue;
    entries.push({
      meta: { kind: cached.kind, path: cached.path, mtimeMs: cached.mtimeMs, size: cached.size },
      cached,
      historical: true,
    });
  }

  await mapLimit(entries, 2, async ({ cached, error }) => {
    if (!cached || error) return;
    const meta = scan.fileMetadata.get(cached.kind + '\0' + cached.path);
    try {
      if (meta && (meta.mtimeMs !== cached.mtimeMs || meta.size !== cached.size || scan.openFiles.has(meta.path))) {
        restoreRemoteContent(cached);
      } else if (shouldCompressRemoteContent(cached, meta, scan.openFiles)) {
        await compressRemoteContent(cached);
      }
    } catch (error) {
      console.error('远端缓存压缩/恢复失败:', error.message);
    }
  });

  // Codex 和 Claude 可能分别记录软链接路径与真实路径；统一 cwd，避免同一项目被拆组。
  const projectPaths = await resolveRemoteProjectPaths(host, [
    ...entries.map(entry => entry.cached?.summary?.project),
    ...Object.values(scan.aliveProjects).flatMap(projects => [...projects]),
  ]);
  for (const entry of entries) {
    if (!entry.cached?.summary) continue;
    const title = entry.cached.kind === 'codex' && scan.codexTitles.get(entry.cached.summary.id);
    const titleChanged = title && title !== entry.cached.codexTitle;
    if (title) {
      entry.cached.codexTitle = title;
      entry.cached.summary = { ...entry.cached.summary, title };
    }
    const canonicalProject = projectPaths.get(entry.cached.summary.project) || entry.cached.summary.project;
    const canonicalChanged = entry.cached.canonicalProject !== canonicalProject;
    entry.cached.canonicalProject = canonicalProject;
    if (entry.dirty || canonicalChanged || titleChanged) persistRemoteHistory(entry.cached);
  }

  // Claude 会在每次写入后关闭日志文件；用存活进程的 cwd 关联该项目最新会话。
  const latestAliveClaude = new Map();
  const aliveClaudeProjects = new Set([...(scan.aliveProjects.claude || [])]
    .map(project => projectPaths.get(project) || project));
  for (const { meta, cached, historical } of entries) {
    if (!cached || meta.kind !== 'claude' || !cached.summary) continue;
    const project = projectPaths.get(cached.summary.project) || cached.summary.project;
    if (!aliveClaudeProjects.has(project)) continue;
    const previous = latestAliveClaude.get(project);
    if (!previous || meta.mtimeMs > previous.mtimeMs) latestAliveClaude.set(project, { path: meta.path, mtimeMs: meta.mtimeMs });
  }

  const sessions = [];
  for (const { meta, cached, historical } of entries) {
    if (!cached) continue; // 单个历史日志读取失败不影响同一主机上的其他会话
    if (!cached.summary) continue;
    const s = { ...(meta.kind === 'codex' ? applyCodexTitle(cached.summary, scan.codexTitles) : cached.summary) };
    s.remoteHost = host;
    s.remotePath = meta.path;
    const canonicalProject = cached.canonicalProject || projectPaths.get(s.project) || s.project;
    s.project = host + ':' + canonicalProject;
    s.version = [s.version, 'SSH ' + host].filter(Boolean).join(' · ');
    const now = Date.now();
    const ageMs = s.lastTs ? now - Date.parse(s.lastTs) : Infinity;
    const mtimeAge = now - meta.mtimeMs;
    const aliveClaude = meta.kind === 'claude' && latestAliveClaude.get(canonicalProject)?.path === meta.path;
    if (historical) s.status = 'idle';
    else if (mtimeAge < 60 * 1000) s.status = 'running';
    else if (scan.openFiles.has(meta.path)) s.status = ageMs < 2 * 60 * 1000 ? 'running' : 'open';
    else if (aliveClaude) s.status = 'open';
    else s.status = 'idle';
    sessions.push(s);
    remoteFileIndex.set(s.file, cached);
  }
  return { host, sessions };
}

function cachedRemoteHostSessions(host) {
  const sessions = [];
  for (const cached of remoteSummaryCache.values()) {
    if (cached.host !== host || !cached.summary) continue;
    const s = { ...cached.summary };
    s.remoteHost = host;
    s.remotePath = cached.path;
    s.project = host + ':' + (cached.canonicalProject || s.project);
    s.version = [s.version, 'SSH ' + host, '本地缓存'].filter(Boolean).join(' · ');
    s.status = 'idle';
    sessions.push(s);
    remoteFileIndex.set(s.file, cached);
  }
  return sessions;
}

async function remoteAgentSessions() {
  if (Date.now() - remoteSessionsCache.at < REMOTE_CACHE_MS) return remoteSessionsCache;
  // /api/sessions 与 /api/stats(以及多个浏览器)会同时请求,若不加锁,两次扫描
  // 会各自读到同一份旧缓存,然后把同一段远端增量各追加一次,导致正文、上下文和
  // 计费统计全部翻倍。同一时刻只允许一次扫描,其余请求共享它的结果。
  if (!remoteScanPromise) {
    remoteScanPromise = refreshRemoteSessions().finally(() => { remoteScanPromise = null; });
  }
  return remoteScanPromise;
}

async function refreshRemoteSessions() {
  const activeHosts = await discoverRemoteHosts();
  const cachedHosts = new Set([...remoteSummaryCache.values()].map(entry => entry.host));
  const hosts = [...new Set([...activeHosts, ...cachedHosts])];
  const results = await Promise.allSettled(activeHosts.map(scanRemoteHost));
  const sessions = [], errors = [];
  for (let i = 0; i < activeHosts.length; i++) {
    const result = results[i];
    if (result.status === 'fulfilled') sessions.push(...result.value.sessions);
    else {
      sessions.push(...cachedRemoteHostSessions(activeHosts[i]));
      errors.push({ host: activeHosts[i], error: result.reason && result.reason.message || 'SSH failed' });
    }
  }
  for (const host of cachedHosts) {
    if (!activeHosts.includes(host)) sessions.push(...cachedRemoteHostSessions(host));
  }
  remoteSessionsCache = { at: Date.now(), sessions, hosts, errors };
  return remoteSessionsCache;
}

function listOpenClawSessionEntries() {
  const entriesByFile = new Map();
  const keyToSessionId = new Map();
  const keyToFile = new Map();
  const indexed = [];
  for (const agent of safeReadDir(OPENCLAW_AGENTS_DIR)) {
    if (!agent.isDirectory()) continue;
    const sessionsDir = path.join(OPENCLAW_AGENTS_DIR, agent.name, 'sessions');

    // sessions.json 是当前会话索引；优先采用其中的显式路径。
    try {
      const index = JSON.parse(fs.readFileSync(path.join(sessionsDir, 'sessions.json'), 'utf8'));
      const entries = Array.isArray(index) ? index.map((entry, i) => [String(i), entry]) : Object.entries(index || {});
      for (const [sessionKey, entry] of entries) {
        if (!entry || typeof entry.sessionFile !== 'string') continue;
        const file = path.resolve(sessionsDir, entry.sessionFile);
        if (file.startsWith(OPENCLAW_AGENTS_DIR + path.sep) && file.endsWith('.jsonl') && fs.existsSync(file)) {
          keyToSessionId.set(sessionKey, entry.sessionId || path.basename(file, '.jsonl'));
          keyToFile.set(sessionKey, file);
          indexed.push({ file, metadata: { ...entry, sessionKey, agentId: agent.name } });
        }
      }
    } catch { /* 索引缺失或正在写入时仍扫描标准 UUID 文件 */ }

    // 同时保留已从索引移除但仍存在的历史会话；排除 trajectory/checkpoint/reset 等旁路日志。
    for (const entry of safeReadDir(sessionsDir)) {
      if (entry.isFile() && /^[0-9a-f]{8}-[0-9a-f-]{27,}\.jsonl$/i.test(entry.name)) {
        const file = path.join(sessionsDir, entry.name);
        if (!entriesByFile.has(file)) entriesByFile.set(file, { file, metadata: { agentId: agent.name } });
      }
    }
  }

  let runsByChild = new Map();
  try {
    const data = JSON.parse(fs.readFileSync(path.join(OPENCLAW_DIR, 'subagents', 'runs.json'), 'utf8'));
    runsByChild = new Map(Object.values(data.runs || {}).filter(Boolean).map(run => [run.childSessionKey, run]));
  } catch { /* subagent 运行索引是可选的 */ }

  for (const entry of indexed) {
    const run = runsByChild.get(entry.metadata.sessionKey);
    const metadata = {
      ...entry.metadata,
      task: run && run.task,
      parentSessionKey: entry.metadata.spawnedBy || (run && (run.requesterSessionKey || run.controllerSessionKey)) || null,
    };
    metadata.parentSessionId = keyToSessionId.get(metadata.parentSessionKey) || null;
    metadata.parentFile = keyToFile.get(metadata.parentSessionKey) || null;
    const previous = entriesByFile.get(entry.file);
    // 同一 transcript 存在多个别名时，保留包含 subagent 语义的会话键。
    if (!previous || metadata.sessionKey.includes(':subagent:') || !previous.metadata.sessionKey) {
      entriesByFile.set(entry.file, { file: entry.file, metadata });
    }
  }
  return [...entriesByFile.values()];
}

function decorateOpenClawSummary(summary, metadata = {}) {
  const sessionKey = metadata.sessionKey || '';
  let sessionKind = 'agent';
  if (sessionKey.includes(':subagent:')) sessionKind = 'subagent';
  else if (sessionKey.includes(':acp:')) sessionKind = 'acp';
  else if (sessionKey.includes(':cron:')) sessionKind = 'cron';
  const title = sessionKind === 'subagent'
    ? truncate(metadata.label || metadata.task || summary.title, 80)
    : summary.title;
  return {
    ...summary,
    title,
    model: summary.model || metadata.model || null,
    models: summary.models.length ? summary.models : (metadata.model ? [metadata.model] : []),
    thinkingEffort: extractThinkingEffort(metadata) || summary.thinkingEffort || null,
    version: metadata.agentId || summary.version,
    agentId: metadata.agentId || null,
    sessionKey: metadata.sessionKey || null,
    sessionKind,
    parentSessionKey: metadata.parentSessionKey || null,
    parentSessionId: metadata.parentSessionId || null,
    parentFile: metadata.parentFile || null,
    channel: metadata.channel || metadata.lastChannel || null,
    openClawStatus: metadata.status || null,
    startedTs: metadata.startedAt || metadata.sessionStartedAt
      ? new Date(metadata.startedAt || metadata.sessionStartedAt).toISOString()
      : summary.firstTs,
    endedTs: metadata.endedAt ? new Date(metadata.endedAt).toISOString() : null,
  };
}

function getSummary(file, kind) {
  let stat;
  try { stat = fs.statSync(file); } catch { return null; }
  const cached = summaryCache.get(file);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached.summary;
  let summary = null;
  try {
    if (kind === 'claude') summary = summarizeClaude(file, stat);
    else if (kind === 'kimi') summary = summarizeKimi(file, stat);
    else if (kind === 'dsh') summary = summarizeDsh(file, stat);
    else if (kind === 'openclaw') summary = summarizeOpenClaw(file, stat);
    else if (kind === 'cetus') summary = summarizeCetus(file, stat);
    else summary = summarizeCodex(file, stat);
  } catch (e) {
    summary = null;
  }
  summaryCache.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, summary });
  return summary;
}

// ---------- Hermes (state.db, 需 node:sqlite) ----------

let hermesDb;
function getHermesDb() {
  if (hermesDb !== undefined) return hermesDb;
  try {
    const { DatabaseSync } = require('node:sqlite');
    hermesDb = fs.existsSync(HERMES_DB) ? new DatabaseSync(HERMES_DB, { readOnly: true }) : null;
  } catch {
    hermesDb = null; // node < 22.5 无内置 sqlite,静默跳过 hermes
  }
  return hermesDb;
}

function hermesGatewayAlive() {
  try {
    const { pid } = JSON.parse(fs.readFileSync(HERMES_PID_FILE, 'utf8'));
    process.kill(pid, 0);
    return true;
  } catch { return false; }
}

function decorateHermesSummary(summary, parentSessionId, sessionSource) {
  // Hermes also uses parent_session_id to link continued channel sessions
  // (for example, consecutive weixin sessions). Only actual subagent rows
  // should be nested under another session in Watchcat.
  if (sessionSource !== 'subagent') return summary;
  return {
    ...summary,
    sessionKind: 'subagent',
    parentSessionId: parentSessionId || null,
    parentFile: parentSessionId ? 'hermes:' + parentSessionId : null,
    subagentType: sessionSource === 'subagent' ? 'hermes' : sessionSource || null,
  };
}

let hermesCache = { at: 0, sessions: [] };

function hermesSessions() {
  const db = getHermesDb();
  if (!db) return [];
  if (Date.now() - hermesCache.at < 3000) return hermesCache.sessions;
  const rows = db.prepare(`
    SELECT s.id, s.source, s.parent_session_id, s.title, s.cwd, s.git_branch, s.model_config,
      s.started_at, s.ended_at, s.message_count,
      (SELECT m.content FROM messages m WHERE m.session_id = s.id AND m.role = 'user'
         AND m.content IS NOT NULL AND m.content NOT LIKE '[IMPORTANT:%' ORDER BY m.timestamp LIMIT 1) AS first_user,
      (SELECT m.content FROM messages m WHERE m.session_id = s.id AND m.role = 'assistant'
         AND m.content != '' ORDER BY m.timestamp DESC LIMIT 1) AS last_assistant,
      (SELECT MAX(m.timestamp) FROM messages m WHERE m.session_id = s.id) AS last_msg_ts,
      (SELECT SUM(u.input_tokens + u.cache_read_tokens) FROM session_model_usage u WHERE u.session_id = s.id) AS ctx_in,
      (SELECT SUM(u.api_call_count) FROM session_model_usage u WHERE u.session_id = s.id) AS api_calls
    FROM sessions s WHERE s.archived = 0
  `).all();
  const usageBySession = new Map();
  const usageRows = db.prepare(`
    SELECT session_id, model, api_call_count, input_tokens, output_tokens,
      cache_read_tokens, cache_write_tokens, reasoning_tokens, last_seen
    FROM session_model_usage
  `).all();
  for (const u of usageRows) {
    if (!usageBySession.has(u.session_id)) usageBySession.set(u.session_id, []);
    usageBySession.get(u.session_id).push(u);
  }
  const activityBySession = new Map();
  try {
    const activityRows = db.prepare(`
      SELECT session_id, date(timestamp, 'unixepoch', 'localtime') AS day, COUNT(*) AS turns
      FROM messages WHERE role IN ('user', 'assistant') GROUP BY session_id, day
    `).all();
    for (const row of activityRows) {
      if (!row.day) continue;
      if (!activityBySession.has(row.session_id)) activityBySession.set(row.session_id, []);
      activityBySession.get(row.session_id).push({ date: row.day, turns: Number(row.turns) || 0 });
    }
  } catch { /* 旧库缺 messages 表时跳过活跃度统计 */ }
  const alive = hermesGatewayAlive();
  const now = Date.now();
  const sessions = [];
  for (const r of rows) {
    if (!r.first_user && !r.last_assistant) continue;
    const modelRows = usageBySession.get(r.id) || [];
    modelRows.sort((a, b) => Number(a.last_seen || 0) - Number(b.last_seen || 0));
    const usageRecords = modelRows.map(u => ({
      model: u.model,
      usage: normalizedUsage({
        input_tokens: u.input_tokens,
        output_tokens: u.output_tokens,
        cache_read_input_tokens: u.cache_read_tokens,
        cache_write_tokens: u.cache_write_tokens,
        reasoning_tokens: u.reasoning_tokens,
        requests: u.api_call_count,
      }, 'hermes'),
      // 用量表只有累计值,按最后活跃日归档(hermes 会话通常单日完成)
      ts: u.last_seen ? new Date(Number(u.last_seen) * 1000).toISOString() : null,
    }));
    const totals = summarizeUsageRecords(usageRecords);
    const lastSec = r.last_msg_ts || r.ended_at || r.started_at;
    const lastTs = lastSec ? new Date(lastSec * 1000).toISOString() : null;
    let s = {
      source: 'hermes',
      daily: summarizeDailyRecords(usageRecords),
      activity: activityBySession.get(r.id) || [],
      id: r.id,
      file: 'hermes:' + r.id,
      project: r.cwd || 'hermes://' + (r.source || 'unknown'),
      title: truncate(r.title || r.first_user || '(无标题)', 80),
      lastMessage: truncate(r.last_assistant || '', 120),
      firstTs: r.started_at ? new Date(r.started_at * 1000).toISOString() : null,
      lastTs,
      turns: r.message_count || 0,
      gitBranch: r.git_branch || null,
      version: r.source,
      model: modelRows.length ? modelRows[modelRows.length - 1].model : null,
      models: [...new Set(modelRows.map(u => u.model).filter(Boolean))],
      thinkingEffort: extractThinkingEffort(r.model_config),
      // messages 表无逐条 token,用累计用量 / 调用次数估算单次请求的平均 context
      contextTokens: r.api_calls > 0 ? Math.round(Number(r.ctx_in || 0) / Number(r.api_calls)) : null,
      usage: totals.usage,
      cost: totals.cost,
      sizeBytes: 0,
    };
    s = decorateHermesSummary(s, r.parent_session_id, r.source);
    const ageMs = lastSec ? now - lastSec * 1000 : Infinity;
    if (alive && ageMs < 2 * 60 * 1000) s.status = 'running';
    else if (alive && r.ended_at == null) s.status = 'open';
    else s.status = 'idle';
    sessions.push(s);
  }
  hermesCache = { at: Date.now(), sessions };
  return sessions;
}

function detailHermes(sessionId) {
  const db = getHermesDb();
  if (!db) throw httpError(404, 'hermes db unavailable');
  const rows = db.prepare(`
    SELECT role, content, tool_call_id, tool_name, tool_calls, reasoning, timestamp, active
    FROM messages WHERE session_id = ? AND active = 1 ORDER BY timestamp, id
  `).all(sessionId);
  return detailHermesRows(rows);
}

function hermesToolResultText(name, content) {
  const parsed = parseToolArgs(content);
  if (!parsed) return String(content || '');
  const short = shortToolName(name);
  if (short === 'terminal' && typeof parsed.output === 'string') {
    const parts = [parsed.output];
    if (parsed.error) parts.push(String(parsed.error));
    return parts.filter(Boolean).join('\n');
  }
  if (isReadToolName(name) && typeof parsed.content === 'string') return parsed.content;
  if (typeof parsed.diff === 'string') return parsed.diff;
  return JSON.stringify(parsed, null, 2);
}

function hermesCompactionSummary(content) {
  if (typeof content !== 'string') return null;
  if (content.startsWith('[CONTEXT SUMMARY]:')) {
    return content.slice('[CONTEXT SUMMARY]:'.length).trim();
  }
  if (!content.startsWith('[CONTEXT COMPACTION')) return null;
  const summaryStart = content.indexOf('\n');
  return summaryStart < 0 ? '' : content.slice(summaryStart + 1).trim();
}

function parseHermesDelegationBatch(content) {
  if (typeof content !== 'string') return null;
  const header = content.match(/^\[ASYNC DELEGATION BATCH COMPLETE\s+[—-]\s+([^\]]+)\]/);
  if (!header) return null;
  const count = Number(content.match(/fan-out of (\d+) subagent/i)?.[1]) || null;
  const model = content.match(/^Role:.*?\bModel:\s*(\S+)/m)?.[1] || null;
  const totalDuration = Number(content.match(/^Role:.*?\bTotal duration:\s*([\d.]+)s/m)?.[1]) || null;
  const taskPattern = /^---\s+([^\s]+)\s+TASK\s+(\d+)\/(\d+):\s+(.*?)\s+\(status=([^,\s)]+)(?:,\s*api_calls=(\d+))?(?:,\s*([\d.]+)s)?\)\s+---\s*$/gm;
  const matches = [...content.matchAll(taskPattern)];
  const tasks = matches.map((match, index) => {
    const start = match.index + match[0].length;
    const end = matches[index + 1]?.index ?? content.length;
    const body = content.slice(start, end).trim();
    const transcriptMatch = body.match(/^Full live transcript[^:]*:\s*(.+)$/m);
    const summary = body.replace(/^Full live transcript[^:]*:\s*.+$/m, '').trim();
    return {
      index: Number(match[2]), total: Number(match[3]), symbol: match[1], title: match[4].trim(),
      status: match[5], apiCalls: match[6] == null ? null : Number(match[6]),
      duration: match[7] == null ? null : Number(match[7]), summary,
      transcript: transcriptMatch?.[1]?.trim() || null,
    };
  });
  if (!tasks.length) return null;
  return { role: 'delegation_batch', delegationId: header[1].trim(), count: count || tasks.length,
    model, totalDuration, tasks };
}

function parseHermesBackgroundProcess(content) {
  if (typeof content !== 'string') return null;
  const match = content.match(/^\[IMPORTANT: Background process (\S+) (?:completed normally|completed|exited) \(exit code (-?\d+)(?:,[^)]+)?\)\.\nCommand:\s*([\s\S]*?)\nOutput:\s*\n?([\s\S]*?)\n?\]$/);
  if (!match) return null;
  const exitCode = Number(match[2]);
  return {
    role: 'background_task', event: exitCode === 0 ? 'completed' : 'failed', taskId: match[1],
    toolName: 'terminal', exitCode, command: match[3].trim(), output: match[4].trim(),
  };
}

function detailHermesRows(rows) {
  const msgs = [];
  for (const r of rows) {
    // Hermes keeps pre-compaction rows as inactive archive copies. They may
    // share the same timestamp and content with the new active transcript.
    if (r.active === 0) continue;
    const ts = r.timestamp ? new Date(r.timestamp * 1000).toISOString() : null;
    const compactionSummary = hermesCompactionSummary(r.content);
    const delegationBatch = parseHermesDelegationBatch(r.content);
    const backgroundProcess = parseHermesBackgroundProcess(r.content);
    if (backgroundProcess) {
      msgs.push({ ...backgroundProcess, ts });
    } else if (delegationBatch) {
      for (const task of delegationBatch.tasks) {
        const event = ['done', 'completed', 'success'].includes(task.status) ? 'completed' : task.status;
        msgs.push({
          role: 'subagent', event, agentId: `${delegationBatch.delegationId}:${task.index}`,
          title: task.title, text: task.summary, ts, delegationId: delegationBatch.delegationId,
          model: delegationBatch.model, apiCalls: task.apiCalls, duration: task.duration,
        });
      }
    } else if (compactionSummary != null) {
      msgs.push({ role: 'compaction', summary: compactionSummary, ts });
    } else if (r.role === 'user' && r.content) {
      msgs.push({ role: 'user', text: r.content, ts });
    } else if (r.role === 'assistant') {
      if (r.reasoning) msgs.push({ role: 'thinking', text: truncate(r.reasoning, 600), ts });
      if (r.content) msgs.push({ role: 'assistant', text: r.content, ts });
      if (r.tool_calls) {
        try {
          for (const tc of JSON.parse(r.tool_calls)) {
            const fn = tc.function || tc;
            const input = truncate(String(fn.arguments || ''), 400);
            msgs.push({ role: 'tool_use', ts, toolName: fn.name || '?', callId: tc.id || tc.call_id || null,
              input, ...toolRenderData(fn.name, fn.arguments), text: (fn.name || '?') + ' ' + input });
          }
        } catch {}
      }
    } else if (r.role === 'tool' && r.content) {
      const isRead = isReadToolName(r.tool_name);
      const rawOutput = hermesToolResultText(r.tool_name, r.content);
      const output = isRead ? rawOutput : truncateBlock(rawOutput, 600);
      msgs.push({ role: 'tool_result', ts, toolName: r.tool_name || '?', callId: r.tool_call_id || null,
        output, text: output, ...(isRead ? { readContent: rawOutput } : {}) });
    }
  }
  return msgs;
}

// ---------- 会话详情 ----------

function extractEditCall(name, raw) {
  const tool = shortToolName(name);
  if (!['edit', 'patch', 'str_replace_editor'].includes(tool)) return null;
  const args = parseToolArgs(raw);
  if (!args) return null;
  if (tool === 'str_replace_editor' && args.command !== 'str_replace') return null;
  if (Array.isArray(args.edits)) {
    const edits = args.edits.filter(edit => edit &&
      typeof edit.oldText === 'string' && typeof edit.newText === 'string')
      .map(edit => ({ oldText: edit.oldText, newText: edit.newText }));
    if (!edits.length) return null;
    return {
      path: String(args.file_path ?? args.path ?? ''),
      edits,
      replaceAll: false,
    };
  }
  const oldText = args.old_string ?? args.oldText ?? args.old_str;
  const newText = args.new_string ?? args.newText ?? args.new_str ??
    (tool === 'str_replace_editor' ? '' : undefined);
  if (typeof oldText !== 'string' || typeof newText !== 'string') return null;
  return {
    path: String(args.file_path ?? args.path ?? ''),
    oldText,
    newText,
    replaceAll: Boolean(args.replace_all ?? args.replaceAll),
  };
}

function shortToolName(name) {
  return String(name || '').split(/[.:/]/).pop().toLowerCase();
}

function isReadToolName(name) {
  const short = shortToolName(name).replace(/[-_]/g, '');
  return short === 'read' || short === 'readfile';
}

function parseToolArgs(raw) {
  let args = raw;
  if (typeof args === 'string') {
    try { args = JSON.parse(args); } catch { return null; }
  }
  return args && typeof args === 'object' ? args : null;
}

function extractBashCall(name, raw) {
  if (!['bash', 'shell', 'terminal', 'exec_command'].includes(shortToolName(name))) return null;
  const args = parseToolArgs(raw);
  if (!args) return null;
  const command = args.command ?? args.cmd;
  return typeof command === 'string' ? { command } : null;
}

function extractPatchCall(name, raw) {
  if (!['patch', 'apply_patch'].includes(shortToolName(name))) return null;
  if (typeof raw === 'string' && raw.trim()) return { text: raw.trim() };
  const args = parseToolArgs(raw);
  const text = args && (args.patch ?? args.input ?? args.text);
  return typeof text === 'string' && text.trim() ? { text: text.trim() } : null;
}

function extractWriteCall(name, raw) {
  const tool = shortToolName(name);
  if (!['write', 'write_file', 'writefile', 'str_replace_editor'].includes(tool)) return null;
  const args = parseToolArgs(raw);
  if (!args) return null;
  if (tool === 'str_replace_editor') {
    if (args.command === 'create' && typeof args.file_text === 'string') {
      return { path: String(args.path ?? ''), content: args.file_text };
    }
    if (args.command === 'insert' && typeof args.new_str === 'string') {
      return {
        path: String(args.path ?? ''), content: args.new_str,
        insertLine: Number.isFinite(Number(args.insert_line)) ? Number(args.insert_line) : null,
      };
    }
    return null;
  }
  if (typeof args.content !== 'string') return null;
  return {
    path: String(args.file_path ?? args.path ?? ''),
    content: args.content,
  };
}

function extractReadCall(name, raw) {
  const tool = shortToolName(name);
  if (!isReadToolName(name) && tool !== 'str_replace_editor') return null;
  const args = parseToolArgs(raw);
  if (!args) return null;
  if (tool === 'str_replace_editor') {
    if (args.command !== 'view') return null;
    const range = Array.isArray(args.view_range) ? args.view_range : [];
    return {
      path: String(args.path ?? ''), offset: null, limit: null, pages: null,
      startLine: Number.isFinite(Number(range[0])) ? Number(range[0]) : null,
      endLine: Number.isFinite(Number(range[1])) ? Number(range[1]) : null,
    };
  }
  return {
    path: String(args.file_path ?? args.path ?? args.file ?? ''),
    offset: args.offset == null ? null : Number(args.offset),
    limit: args.limit == null ? null : Number(args.limit),
    pages: args.pages == null ? null : String(args.pages),
  };
}

function toolRenderData(name, raw) {
  return {
    edit: extractEditCall(name, raw),
    bash: extractBashCall(name, raw),
    patch: extractPatchCall(name, raw),
    write: extractWriteCall(name, raw),
    read: extractReadCall(name, raw),
  };
}

function scanJsValue(source, start) {
  while (/\s/.test(source[start] || '')) start++;
  const quote = source[start];
  if (!['"', "'", '`'].includes(quote)) return null;
  let value = '', escaped = false;
  for (let i = start + 1; i < source.length; i++) {
    const char = source[i];
    if (escaped) {
      const escapes = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v' };
      value += escapes[char] ?? char;
      escaped = false;
    } else if (char === '\\') {
      escaped = true;
    } else if (char === quote) {
      return { value, end: i + 1 };
    } else {
      value += char;
    }
  }
  return null;
}

function matchingJsParen(source, open) {
  let depth = 0, quote = null, escaped = false, lineComment = false, blockComment = false;
  for (let i = open; i < source.length; i++) {
    const char = source[i], next = source[i + 1];
    if (lineComment) { if (char === '\n') lineComment = false; continue; }
    if (blockComment) { if (char === '*' && next === '/') { blockComment = false; i++; } continue; }
    if (quote) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '/' && next === '/') { lineComment = true; i++; continue; }
    if (char === '/' && next === '*') { blockComment = true; i++; continue; }
    if (char === '"' || char === "'" || char === '`') { quote = char; continue; }
    if (char === '(') depth++;
    else if (char === ')' && --depth === 0) return i;
  }
  return -1;
}

function resolveJsArgument(source, argument, before) {
  const direct = scanJsValue(argument, 0);
  if (direct && !argument.slice(direct.end).trim()) return direct.value;
  const identifier = argument.trim().match(/^[$A-Z_a-z][$\w]*$/)?.[0];
  if (!identifier) return argument.trim();
  const escaped = identifier.replace(/[$]/g, '\\$&');
  const declaration = new RegExp(`\\b(?:const|let|var)\\s+${escaped}\\s*=\\s*`, 'g');
  let match, last = null;
  while ((match = declaration.exec(source.slice(0, before)))) last = match;
  if (!last) return argument.trim();
  return scanJsValue(source, last.index + last[0].length)?.value ?? argument.trim();
}

function extractJsObjectString(argument, key) {
  const match = new RegExp(`(?:^|[,{\\s])${key}\\s*:\\s*`).exec(argument);
  if (!match) return null;
  return scanJsValue(argument, match.index + match[0].length)?.value ?? null;
}

// Newer Codex releases expose one custom `exec` tool that orchestrates calls
// such as tools.exec_command(...) and tools.apply_patch(...). Decode only the
// static call shape; never evaluate session-provided JavaScript.
function unwrapCodexExec(raw) {
  if (typeof raw !== 'string') return null;
  const calls = [];
  const pattern = /\btools\.([$A-Z_a-z][$\w]*)\s*\(/g;
  let match;
  while ((match = pattern.exec(raw))) {
    const open = pattern.lastIndex - 1;
    const close = matchingJsParen(raw, open);
    if (close < 0) continue;
    const argument = raw.slice(open + 1, close).trim();
    const name = match[1];
    const resolved = resolveJsArgument(raw, argument, match.index);
    const cmd = name === 'exec_command' ? extractJsObjectString(argument, 'cmd') : null;
    calls.push({ name, argument: resolved, cmd });
    pattern.lastIndex = close + 1;
  }
  if (!calls.length) return null;
  const names = [...new Set(calls.map(call => call.name))];
  const toolName = names.length === 1
    ? names[0] + (calls.length > 1 ? ` ×${calls.length}` : '')
    : names.join(' + ');
  const commands = calls.map(call => call.cmd).filter(Boolean);
  const single = calls.length === 1 ? calls[0] : null;
  const renderData = single ? toolRenderData(single.name, single.argument) : {
    edit: null,
    bash: commands.length === calls.length
      ? { command: commands.map((command, index) => calls.length > 1 ? `# ${index + 1}\n${command}` : command).join('\n\n') }
      : null,
    patch: null,
    write: null,
    read: null,
  };
  if (single?.cmd) renderData.bash = { command: single.cmd };
  return {
    toolName,
    input: truncate(single ? single.argument : raw, 400),
    ...renderData,
  };
}

function detailClaude(file, content) {
  const lines = content == null ? parseLines(file) : parseJsonLines(content);
  const isSubagent = path.basename(path.dirname(file)) === 'subagents';
  const msgs = [];
  const readCalls = new Set();
  const agentCalls = new Map();
  let pendingCompaction = null;

  if (!isSubagent) {
    for (const l of lines) {
      const items = l.message && Array.isArray(l.message.content) ? l.message.content : [];
      if (l.type === 'assistant') {
        for (const item of items) {
          if (item.type !== 'tool_use' || (item.name !== 'Agent' && item.name !== 'Task') || !item.id) continue;
          const input = item.input || {};
          agentCalls.set(item.id, {
            agentId: item.id,
            title: input.description || input.subagent_type || 'Subagent',
            subagentType: input.subagent_type || null,
          });
        }
      } else if (l.type === 'user') {
        for (const item of items) {
          const call = item.type === 'tool_result' && agentCalls.get(item.tool_use_id);
          if (!call) continue;
          const result = l.toolUseResult || {};
          if (result.agentId) call.agentId = result.agentId;
          if (result.agentType) call.subagentType = result.agentType;
        }
      }
    }
  }

  for (const l of lines) {
    // Claude Code persists /btw exchanges as sidechain messages in the main
    // transcript. Agent sidechains carry an agentId and are rendered from their
    // own transcript instead, so keep those out of the parent conversation.
    if (l.isSidechain && !isSubagent) {
      if (l.agentId || !l.message) continue;
      const text = extractText(l.message.content).trim();
      if (!text || isNoiseUserText(text)) continue;
      if (l.type === 'user' && !l.isMeta) {
        msgs.push({ role: 'btw', speaker: 'user', text, ts: l.timestamp });
      } else if (l.type === 'assistant') {
        msgs.push({ role: 'btw', speaker: 'assistant', text, ts: l.timestamp });
      }
      continue;
    }
    if (l.type === 'system' && l.subtype === 'compact_boundary') {
      const metadata = l.compactMetadata || {};
      pendingCompaction = {
        role: 'compaction', ts: l.timestamp,
        trigger: metadata.trigger || null,
        beforeTokens: metadata.preTokens ?? null,
        afterTokens: metadata.postTokens ?? null,
        durationMs: metadata.durationMs ?? null,
      };
      if (typeof metadata.summary === 'string' && metadata.summary.trim()) {
        pendingCompaction.summary = metadata.summary.trim();
      }
      msgs.push(pendingCompaction);
      continue;
    }
    if (pendingCompaction && l.type === 'user' && (l.isCompactSummary || l.isMeta) && l.message) {
      const summary = (extractText(l.message.content) || '').trim();
      if (summary) pendingCompaction.summary ||= summary;
      pendingCompaction = null;
      continue;
    }
    if (l.type !== 'system') pendingCompaction = null;
    if (!isSubagent && l.type === 'user' && l.toolUseResult && l.toolUseResult.agentId &&
        (l.toolUseResult.isAsync || l.toolUseResult.status === 'async_launched')) {
      const callId = Array.isArray(l.message && l.message.content)
        ? l.message.content.find(item => item.type === 'tool_result')?.tool_use_id : null;
      if (callId && agentCalls.has(callId)) continue;
      msgs.push({
        role: 'subagent', event: 'started', agentId: l.toolUseResult.agentId,
        title: l.toolUseResult.description || l.toolUseResult.agentId,
        subagentType: l.toolUseResult.agentType || null,
        text: 'Agent 已创建', ts: l.timestamp,
      });
      continue;
    }
    if (l.type === 'summary' && l.summary) {
      msgs.push({ role: 'divider', text: '摘要: ' + l.summary, ts: null });
    } else if (l.type === 'user' && l.message && !l.isMeta) {
      const c = l.message.content;
      if (typeof c === 'string') {
        const notification = !isSubagent && parseClaudeTaskNotification(c);
        if (notification) msgs.push({ ...notification, ts: l.timestamp });
        else if (!isNoiseUserText(c)) msgs.push({ role: 'user', text: c, ts: l.timestamp });
      } else if (Array.isArray(c)) {
        for (const item of c) {
          if (item.type === 'text' && item.text && !isNoiseUserText(item.text)) {
            msgs.push({ role: 'user', text: item.text, ts: l.timestamp });
          } else if (item.type === 'tool_result') {
            const text = extractText(item.content) || (typeof item.content === 'string' ? item.content : '');
            const callId = item.tool_use_id || null;
            const agentCall = !isSubagent && callId && agentCalls.get(callId);
            if (agentCall) {
              const result = l.toolUseResult || {};
              if (!result.isAsync && result.status !== 'async_launched') {
                msgs.push({
                  role: 'subagent', event: item.is_error ? 'failed' : 'completed',
                  agentId: agentCall.agentId, title: agentCall.title,
                  subagentType: agentCall.subagentType,
                  text: item.is_error ? 'Agent 失败' : 'Agent 已完成', ts: l.timestamp,
                });
              }
              continue;
            }
            const isRead = callId && readCalls.has(callId);
            const output = isRead ? text : truncate(text, 600);
            msgs.push({ role: 'tool_result', output, text: output, callId, ts: l.timestamp,
              ...(isRead ? { readContent: text } : {}) });
          }
        }
      }
    } else if (l.type === 'assistant' && l.message && Array.isArray(l.message.content)) {
      for (const item of l.message.content) {
        if (item.type === 'text' && item.text) {
          msgs.push({ role: 'assistant', text: item.text, ts: l.timestamp });
        } else if (item.type === 'thinking' && item.thinking) {
          msgs.push({ role: 'thinking', text: truncate(item.thinking, 600), ts: l.timestamp });
        } else if (item.type === 'tool_use') {
          const agentCall = !isSubagent && agentCalls.get(item.id);
          if (agentCall) {
            msgs.push({
              role: 'subagent', event: 'started', agentId: agentCall.agentId,
              title: agentCall.title, subagentType: agentCall.subagentType,
              text: 'Agent 已创建', ts: l.timestamp,
            });
            continue;
          }
          const input = truncate(JSON.stringify(item.input || {}), 400);
          const renderData = toolRenderData(item.name, item.input);
          if (renderData.read && item.id) readCalls.add(item.id);
          msgs.push({
            role: 'tool_use', ts: l.timestamp, toolName: item.name, callId: item.id || null, input,
            ...renderData,
            text: item.name + ' ' + input,
          });
        }
      }
    }
  }
  return msgs;
}

function codexCompactionDetails(line) {
  const payload = line.payload || {};
  const eventType = line.type === 'event_msg' ? payload.type : line.type;
  if (!['compacted', 'compaction', 'context_compacted'].includes(eventType)) return null;
  const details = payload.info || payload;
  const number = (...values) => {
    const value = values.find(v => v != null && v !== '');
    if (value == null) return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  };
  const summary = [details.summary, details.message, details.compacted_summary]
    .map(value => (extractText(value) || extractText(value?.content) ||
      (typeof value?.text === 'string' ? value.text : '')).trim())
    .find(Boolean) || '';
  const retained = details.retained_context;
  const encrypted = Array.isArray(details.replacement_history) && details.replacement_history.some(item =>
    item?.type === 'compaction' && typeof item.encrypted_content === 'string' && item.encrypted_content.length > 0);
  const checkpoint = {
    encrypted,
    windowNumber: Number.isSafeInteger(details.window_number) ? details.window_number : null,
    userMessages: Array.isArray(retained?.user_messages) ? retained.user_messages.length : null,
    assistantMessages: Array.isArray(retained?.assistant_messages) ? retained.assistant_messages.length : null,
  };
  return {
    eventType,
    trigger: details.trigger || null,
    beforeTokens: number(details.pre_tokens, details.preTokens, details.tokens_before, details.tokensBefore),
    afterTokens: number(details.post_tokens, details.postTokens, details.tokens_after, details.tokensAfter),
    durationMs: number(details.duration_ms, details.durationMs),
    summary,
    checkpoint,
  };
}

function codexToolOutput(output, includeImages) {
  const content = Array.isArray(output) ? output : output?.content;
  if (!Array.isArray(content)) {
    return { text: extractText(output) || extractText(content) || JSON.stringify(output ?? ''), images: [] };
  }
  const imageBlocks = content.filter(block => block?.type === 'input_image');
  // Preview only raster bytes stored in the rollout. ImageView events also
  // record local paths, but those paths can change or point outside the session.
  const images = includeImages ? imageBlocks.map(block => block.image_url).filter(url =>
    typeof url === 'string' && /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/i.test(url)) : [];
  const text = extractText(content);
  return { text: text || (imageBlocks.length ? '' : JSON.stringify(output)), images };
}

function detailCodex(file, content, includeImages = true) {
  const parsedLines = content == null ? parseLines(file) : parseJsonLines(content);
  const { lines, subagent } = codexOwnSessionLines(parsedLines);
  const compactionSourceItems = codexCompactionSourceItems(lines);
  const conversationEventRoles = new Set();
  for (const line of lines) {
    if (line.type !== 'event_msg' || !line.payload?.message) continue;
    if (line.payload.type === 'user_message') conversationEventRoles.add('user');
    if (line.payload.type === 'agent_message') conversationEventRoles.add('assistant');
  }
  const msgs = [];
  const readCalls = new Set();
  const agentCalls = new Map();
  const reasoningTexts = new Set();
  const pushReasoning = (text, ts) => {
    const value = String(text || '').trim();
    if (!value || reasoningTexts.has(value)) return;
    reasoningTexts.add(value);
    msgs.push({ role: 'thinking', text: truncate(value, 600), ts });
  };
  let contextTokens = null;
  let pendingCompaction = null;
  for (const l of lines) {
    const p = l.payload || {};
    const compaction = codexCompactionDetails(l);
    if (compaction) {
      if (compaction.eventType === 'context_compacted') {
        if (pendingCompaction) {
          pendingCompaction.afterTokens = compaction.afterTokens ?? contextTokens;
          pendingCompaction.trigger ||= compaction.trigger;
          pendingCompaction.durationMs ??= compaction.durationMs;
          pendingCompaction.summary ||= compaction.summary;
          pendingCompaction = null;
        }
        continue;
      }
      const message = {
        role: 'compaction', ts: l.timestamp,
        trigger: compaction.trigger,
        beforeTokens: compaction.beforeTokens ?? contextTokens,
        afterTokens: compaction.afterTokens,
        durationMs: compaction.durationMs,
        summary: compaction.summary,
        checkpoint: compaction.checkpoint,
      };
      msgs.push(message);
      pendingCompaction = message;
      contextTokens = compaction.afterTokens;
    } else if (l.type === 'event_msg') {
      if (p.type === 'user_message' && p.message) {
        pendingCompaction = null;
        msgs.push({ role: 'user', text: p.message, ts: l.timestamp });
      } else if (p.type === 'agent_message' && p.message) {
        pendingCompaction = null;
        msgs.push({ role: 'assistant', text: p.message, ts: l.timestamp });
      }
      else if (p.type === 'agent_reasoning' && p.text) pushReasoning(p.text, l.timestamp);
      else if (p.type === 'item_completed' && p.item && p.item.type === 'Reasoning') {
        pushReasoning(codexReasoningText(p.item), l.timestamp);
      }
      else if (p.type === 'token_count' && p.info && p.info.last_token_usage) {
        contextTokens = Number(p.info.last_token_usage.total_tokens) || contextTokens;
      } else if (subagent && (p.type === 'task_started' || p.type === 'task_complete')) {
        msgs.push({
          role: 'background_task', event: p.type === 'task_complete' ? 'completed' : 'running',
          taskId: p.turn_id || 'subagent', toolName: 'subagent',
          output: p.last_agent_message || '', text: p.last_agent_message || '', ts: l.timestamp,
        });
      }
    } else if (l.type === 'response_item') {
      if (compactionSourceItems.has(l)) continue;
      if (p.type === 'message' && !conversationEventRoles.has(p.role)) {
        const text = codexResponseMessageText(p);
        if (text) msgs.push({ role: p.role, text, ts: l.timestamp });
      } else if (p.type === 'reasoning') {
        pushReasoning(codexReasoningText(p), l.timestamp);
      } else if (p.type === 'function_call' || p.type === 'custom_tool_call') {
        const raw = p.arguments ?? p.input ?? '';
        if (/(?:^|__)spawn_agent$/.test(String(p.name || ''))) {
          const args = parseToolArgs(raw) || {};
          const title = String(args.task_name || args.name || args.description || 'Subagent').replace(/^.*\//, '');
          const event = {
            role: 'subagent', event: 'started', agentId: args.task_name || p.call_id || null,
            title, subagentType: args.agent_role || null, text: 'Agent 已创建', ts: l.timestamp,
          };
          msgs.push(event);
          if (p.call_id) agentCalls.set(p.call_id, event);
          continue;
        }
        const unwrapped = p.name === 'exec' ? unwrapCodexExec(raw) : null;
        const input = unwrapped?.input ?? truncate(String(raw), 400);
        const renderData = unwrapped || toolRenderData(p.name, raw);
        if (renderData.read && p.call_id) readCalls.add(p.call_id);
        msgs.push({ role: 'tool_use', ts: l.timestamp, toolName: unwrapped?.toolName || p.name || '?', callId: p.call_id || null,
          input, ...renderData, text: (p.name || '?') + ' ' + input });
      } else if (p.type === 'function_call_output' || p.type === 'custom_tool_call_output') {
        const agentCall = p.call_id && agentCalls.get(p.call_id);
        if (agentCall) {
          const output = typeof p.output === 'string' ? parseToolArgs(p.output) : p.output;
          const agentId = output && (output.agent_id || output.task_name || output.id);
          if (agentId) {
            agentCall.agentId = agentId;
            agentCall.title = String(output.task_name || agentCall.title).replace(/^.*\//, '');
          }
          continue;
        }
        const { text: rawOutput, images } = codexToolOutput(p.output, includeImages);
        const isRead = p.call_id && readCalls.has(p.call_id);
        const output = isRead ? rawOutput : truncateBlock(rawOutput, 600);
        msgs.push({ role: 'tool_result', ts: l.timestamp, callId: p.call_id || null, output, text: output,
          ...(images.length ? { images } : {}),
          ...(isRead ? { readContent: rawOutput } : {}) });
      }
    }
  }
  return msgs;
}

function dshToolResultText(message) {
  const parts = [];
  for (const outer of message && Array.isArray(message.content) ? message.content : []) {
    // v4 tool messages carry result blocks directly; v0-v3 wrap them.
    if (outer.type === 'text' && outer.text) parts.push(outer.text);
    if (outer.type !== 'tool-result') continue;
    for (const inner of Array.isArray(outer.content) ? outer.content : []) {
      if (inner.type === 'text' && inner.text) parts.push(inner.text);
    }
  }
  return parts.join('\n');
}

function dshImageAttachments(content) {
  return Array.isArray(content) ? content.filter(block => block?.type === 'image' && block.attachment)
    .map(block => block.attachment) : [];
}

function dshImageUrls(content, objectsDir) {
  if (!objectsDir) return [];
  const images = [];
  for (const ref of dshImageAttachments(content)) {
    const digest = /^sha256:([a-f0-9]{64})$/.exec(ref.attachmentId)?.[1];
    const type = ref.mediaType;
    if (!digest || !/^image\/(png|jpeg|webp|gif)$/.test(type) ||
        !Number.isSafeInteger(ref.bytes) || ref.bytes <= 0 || ref.bytes > 16 * 1024 * 1024) continue;
    try {
      const root = fs.realpathSync(objectsDir);
      const file = fs.realpathSync(path.join(root, digest.slice(0, 2), digest));
      if (!file.startsWith(root + path.sep)) continue;
      const stat = fs.statSync(file);
      if (!stat.isFile() || stat.size !== ref.bytes) continue;
      const bytes = fs.readFileSync(file);
      if (bytes.length !== ref.bytes || crypto.createHash('sha256').update(bytes).digest('hex') !== digest) continue;
      const matches = type === 'image/png' ? bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
        : type === 'image/jpeg' ? bytes.subarray(0, 3).toString('hex') === 'ffd8ff'
        : type === 'image/webp' ? bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
        : /^GIF8[79]a$/.test(bytes.toString('ascii', 0, 6));
      if (matches) images.push(`data:${type};base64,${bytes.toString('base64')}`);
    } catch { /* Attachments may have been removed while keeping the log. */ }
  }
  return images;
}

function isDshCompactionMessage(text) {
  return typeof text === 'string' &&
    (text.includes('<compacted-summary>') ||
      /automatically generated checkpoint condensing an earlier span/i.test(text));
}

// DSH 的后台任务通知由插件发出：旧版为 tool-tasks 的 "background task"，
// 现为 tool-jobs 的 "background job"。两者正文格式一致：
//   background job <id> (<kind>: <label>) finished [status: <status>, exit code: <n>].
// 超长通知会被截断，此时退化为只保留 id 和状态。
const DSH_BACKGROUND_TASK_PLUGINS = new Set(['tool-tasks', 'tool-jobs']);

function parseDshBackgroundTask(message) {
  const source = message && message.source;
  if (!source || !DSH_BACKGROUND_TASK_PLUGINS.has(source.kind === 'plugin' ? source.plugin : source.kind)) return null;
  const text = extractText(message.content);
  const head = text.match(/^background (?:task|job) (\S+)/i);
  if (!head) return null;
  const rest = text.slice(head[0].length);
  const body = rest.match(/^ \(([^:\s()]+): ([\s\S]*)\)\s+finished \[status:\s*([^,\]]+)(?:,\s*([^\]]*))?\]/i);
  const status = body ? body[3].trim().toLowerCase()
    : ((text.match(/\[status:\s*([^,\]]+)/i) || [])[1] || '').trim().toLowerCase();
  const detail = body && body[4] ? body[4].trim() : null;
  const exitMatch = (detail || text).match(/exit code:?\s*(-?\d+)/i);
  return {
    role: 'background_task',
    event: status || 'completed',
    taskId: head[1],
    toolName: body ? body[1] : null,
    command: body ? body[2].trim() : null,
    detail,
    exitCode: exitMatch ? Number(exitMatch[1]) : null,
    text,
  };
}

function parseDshGoalEvent(message) {
  if (message?.kind === 'goal/change') {
    const event = parseDshGoalEvent({ source: { kind: 'goal', change: message }, content: [] });
    if (event) event.round = message.roundsStarted ?? null;
    return event;
  }
  if (!message || message.source?.kind !== 'goal') return null;
  const source = message.source;
  const text = extractText(message.content);
  const change = source.change;
  if (change?.operation === 'clear') {
    return { role: 'goal', event: 'clear', goalId: change.cleared?.id || null,
      objective: null, phase: null, round: null, maxRounds: null, reason: null, text };
  }
  if (change && change.goal) {
    const goal = change.goal;
    const reason = goal.blockedReason;
    return {
      role: 'goal',
      event: change.operation || goal.phase || 'updated',
      goalId: goal.id || source.goalId || null,
      objective: goal.objective || null,
      phase: goal.phase || null,
      round: source.round ?? null,
      maxRounds: goal.maxGoalRounds ?? null,
      reason: typeof reason === 'string' ? reason : reason?.message || null,
      text,
    };
  }
  const objectiveMatch = text.match(/<goal_round>\s*Objective:\s*"([\s\S]*?)"\s*\nRound:/i);
  const roundMatch = text.match(/\nRound:\s*(\d+)\s*\/\s*(\d+)/i);
  let objective = objectiveMatch ? objectiveMatch[1] : null;
  if (objective) {
    try { objective = JSON.parse(`"${objective}"`); } catch { /* 保留原始文本 */ }
  }
  return {
    role: 'goal', event: 'round', goalId: source.goalId || null, objective,
    phase: null,
    round: source.round ?? (roundMatch ? Number(roundMatch[1]) : null),
    maxRounds: roundMatch ? Number(roundMatch[2]) : null,
    reason: null,
    text,
  };
}

function parseDshRuntimeContext(message) {
  const source = message?.source;
  const kind = source?.kind === 'plugin' ? source.plugin : source?.kind;
  if (!['@deepseek-ai/dsh-system-prompt', 'user-approval', 'runtime-context', 'time-context',
    'skill-catalog', 'agent-instructions', 'tool-goal'].includes(kind)) return null;
  const text = extractText(message.content);
  return text ? { role: 'runtime_context', text } : null;
}

function parseDshSubagentNotice(message) {
  const source = message && message.source;
  if (!source || !['subagent-report', 'subagent-settled'].includes(source.kind)) return null;
  const fullText = extractText(message.content);
  const text = truncate(fullText
    .replace(/^Background subagent\s+\S+\s+(?:reported:|finished[^.]*\.)\s*/i, '')
    .replace(/^Its closing message:\s*/i, '')
    .replace(/\s+/g, ' '), 180);
  return {
    role: 'subagent', event: 'completed', agentId: source.senderSessionId || null,
    title: 'Subagent', text,
  };
}

// 子 agent 通过 inbox relay 发来的消息（source.kind === 'agent-message'）。
function parseDshAgentMessage(message) {
  const source = message && message.source;
  if (!source || source.kind !== 'agent-message') return null;
  const text = extractText(message.content)
    .replace(/^Agent\s+\S+\s+sent a message:\s*/i, '').trim();
  if (!text) return null;
  return {
    role: 'agent_message',
    event: source.form || 'relay',
    messageId: message.id || null,
    agentId: source.senderSessionId || null,
    text,
  };
}

function parseDshTodoWrite(raw) {
  const input = parseToolArgs(raw);
  if (!input || !Array.isArray(input.todos)) return null;
  return {
    role: 'todo',
    todos: input.todos.map(todo => ({
      content: String(todo.content || ''), status: String(todo.status || 'pending'),
    })).filter(todo => todo.content),
  };
}

function detailDsh(file, content, objectsDir = DSH_IMAGE_DIR) {
  const lines = content == null ? parseLines(file) : parseJsonLines(content);
  const msgs = [];
  const readCalls = new Set();
  const toolNamesByCall = new Map();
  const completedCalls = new Set();
  const semanticCalls = new Set();
  let contextPeak = 0;
  let pendingCompaction = null;
  const seenAgentMessages = new Set();
  const seenBackgroundTasks = new Set();
  const pushBackgroundTask = (task, ts) => {
    if (seenBackgroundTasks.has(task.taskId)) return;
    seenBackgroundTasks.add(task.taskId);
    msgs.push({ ...task, ts });
  };
  // 同一条 relay 既会出现在 agent/inbox/spliced，也会作为 user/message 投递，
  // 用消息 id 去重，只渲染一次。
  const pushAgentMessage = (relay, ts) => {
    const key = relay.messageId || `${relay.agentId || ''}\0${relay.text}`;
    if (seenAgentMessages.has(key)) return;
    seenAgentMessages.add(key);
    msgs.push({ ...relay, ts });
  };
  const flushCompaction = (endTs) => {
    if (!pendingCompaction) return;
    const endMs = endTs ? Date.parse(endTs) : NaN;
    const startMs = pendingCompaction.ts ? Date.parse(pendingCompaction.ts) : NaN;
    msgs.push({
      role: 'compaction',
      ...pendingCompaction,
      durationMs: Number.isFinite(endMs) && Number.isFinite(startMs) ? endMs - startMs : null,
    });
    pendingCompaction = null;
  };
  for (const l of lines) {
    const d = l.data || {};
    const ts = isoTime(l.time ?? l.createdAt);
    if (l.type === 'compact/start' || l.type === 'compaction/start') {
      flushCompaction(ts);
      pendingCompaction = {
        ts,
        trigger: d.sourceCommandId ? 'manual' : 'auto',
        beforeTokens: contextPeak || null,
        turn: d.turn ?? null,
        summary: '',
        shadowedTokens: null,
        shadowedRange: null,
        model: null,
      };
      contextPeak = 0;
    } else if (l.type === 'compact/summary' || l.type === 'compaction/summary') {
      if (!pendingCompaction) pendingCompaction = { ts, trigger: 'auto', beforeTokens: null, turn: null };
      pendingCompaction.summary = extractText(d.summary) || extractText(d.rawOutput);
      pendingCompaction.shadowedTokens = d.shadowedTokenCount ?? null;
      pendingCompaction.shadowedRange = d.shadowedRange || null;
      pendingCompaction.model = d.model || null;
    } else if (l.type === 'compact/end' || l.type === 'compaction/end') {
      flushCompaction(ts);
    } else if (l.type === 'goal/change') {
      const goalEvent = parseDshGoalEvent(d);
      if (goalEvent) msgs.push({ ...goalEvent, ts });
    } else if (l.type === 'system/message' && d.message) {
      const text = extractText(d.message.content);
      if (text) msgs.push({ role: 'runtime_context', text, ts });
    } else if (l.type === 'user/message') {
      const value = extractText(d.content);
      const backgroundTask = parseDshBackgroundTask(d);
      const goalEvent = parseDshGoalEvent(d);
      const runtimeContext = parseDshRuntimeContext(d);
      const subagentNotice = parseDshSubagentNotice(d);
      const agentMessage = parseDshAgentMessage(d);
      if (agentMessage) {
        pushAgentMessage(agentMessage, ts);
      } else if (subagentNotice) {
        if (!msgs.some(item => item.role === 'subagent' && item.event === 'completed' &&
            item.agentId === subagentNotice.agentId)) msgs.push({ ...subagentNotice, ts });
      } else if (runtimeContext) {
        msgs.push({ ...runtimeContext, ts });
      } else if (goalEvent) {
        msgs.push({ ...goalEvent, ts });
      } else if (backgroundTask) {
        pushBackgroundTask(backgroundTask, ts);
      } else if (d.source?.kind !== 'compact-checkpoint' && !isNoiseUserText(value) && !isDshCompactionMessage(value)) {
        const images = dshImageUrls(d.content, objectsDir);
        if (value || dshImageAttachments(d.content).length) {
          msgs.push({ role: 'user', text: value, ts, ...(images.length ? { images } : {}) });
        }
      }
    } else if (l.type === 'agent/inbox/spliced') {
      for (const message of Array.isArray(d.inserted) ? d.inserted : []) {
        const relay = parseDshAgentMessage(message);
        if (relay) { pushAgentMessage(relay, ts); continue; }
        const task = parseDshBackgroundTask(message);
        if (task) { pushBackgroundTask(task, ts); continue; }
        const notice = parseDshSubagentNotice(message);
        if (notice && notice.event === 'completed' &&
            !msgs.some(item => item.role === 'subagent' && item.event === 'completed' && item.agentId === notice.agentId)) {
          msgs.push({ ...notice, ts });
        }
      }
    } else if (l.type === 'assistant/message' && d.message) {
      if (d.usage) {
        const context = Number(d.usage.inputTokens || 0) + Number(d.usage.cacheReadTokens || 0);
        contextPeak = Math.max(contextPeak, context);
      }
      for (const item of Array.isArray(d.message.content) ? d.message.content : []) {
        if (item.type === 'text' && item.text) {
          msgs.push({ role: 'assistant', text: item.text, ts });
        } else if (item.type === 'reasoning' && item.text) {
          msgs.push({ role: 'thinking', text: truncate(item.text, 600), ts });
        }
      }
    } else if (l.type === 'tool/call') {
      if (d.name === 'subagent') {
        const input = parseToolArgs(d.arguments) || {};
        msgs.push({ role: 'subagent', event: 'started', agentId: d.callId || null,
          title: input.description || 'Subagent', ts });
        if (d.callId) semanticCalls.add(d.callId);
        continue;
      }
      if (d.name === 'todo_write') {
        const todo = parseDshTodoWrite(d.arguments);
        if (todo) msgs.push({ ...todo, ts });
        if (d.callId) semanticCalls.add(d.callId);
        continue;
      }
      const raw = d.arguments ?? '';
      const input = truncate(typeof raw === 'string' ? raw : JSON.stringify(raw), 400);
      const renderData = toolRenderData(d.name, raw);
      if (renderData.read && d.callId) readCalls.add(d.callId);
      if (d.callId) toolNamesByCall.set(d.callId, d.name || '?');
      msgs.push({ role: 'tool_use', ts, toolName: d.name || '?', callId: d.callId || null,
        input, ...renderData, text: (d.name || '?') + ' ' + input });
    } else if (l.type === 'tool/result') {
      const rawOutput = dshToolResultText(d.message);
      const callId = d.callId || d.message?.toolCallId || d.message?.source?.callId || null;
      if (callId && semanticCalls.has(callId)) continue;
      if (callId && completedCalls.has(callId)) continue;
      if (callId) completedCalls.add(callId);
      const isRead = callId && readCalls.has(callId);
      const output = isRead ? rawOutput : truncate(rawOutput, 600);
      const images = dshImageUrls(d.message?.content, objectsDir);
      msgs.push({ role: 'tool_result', ts, toolName: toolNamesByCall.get(callId) || '?', callId, output, text: output,
        ...(images.length ? { images } : {}),
        ...(isRead ? { readContent: rawOutput } : {}) });
    }
  }
  flushCompaction(null);
  return msgs;
}

function detailOpenClaw(file, content) {
  const lines = content == null ? parseLines(file) : parseJsonLines(content);
  const msgs = [];
  const readCalls = new Set();
  for (const l of lines) {
    if (l.type === 'compaction') {
      msgs.push({
        role: 'compaction', ts: l.timestamp,
        trigger: l.fromHook ? 'auto' : null,
        beforeTokens: l.tokensBefore ?? null,
        afterTokens: l.tokensAfter ?? null,
        durationMs: l.durationMs ?? null,
      });
      continue;
    }
    if (l.type !== 'message' || !l.message) continue;
    const m = l.message;
    const ts = l.timestamp || (m.timestamp ? new Date(m.timestamp).toISOString() : null);
    if (m.role === 'user') {
      const text = extractText(m.content);
      if (text && !isNoiseUserText(text)) msgs.push({ role: 'user', text, ts });
    } else if (m.role === 'assistant') {
      if (typeof m.content === 'string' && m.content) {
        msgs.push({ role: 'assistant', text: m.content, ts });
        continue;
      }
      for (const item of Array.isArray(m.content) ? m.content : []) {
        if (item.type === 'text' && item.text) {
          msgs.push({ role: 'assistant', text: item.text, ts });
        } else if (item.type === 'thinking' && item.thinking) {
          msgs.push({ role: 'thinking', text: truncate(item.thinking, 600), ts });
        } else if (item.type === 'toolCall') {
          const raw = item.arguments ?? item.input ?? {};
          const input = truncate(typeof raw === 'string' ? raw : JSON.stringify(raw), 400);
          const renderData = toolRenderData(item.name, raw);
          if (renderData.read && item.id) readCalls.add(item.id);
          msgs.push({ role: 'tool_use', ts, toolName: item.name || '?', callId: item.id || null,
            input, ...renderData, text: (item.name || '?') + ' ' + input });
        }
      }
    } else if (m.role === 'toolResult') {
      const rawOutput = extractText(m.content);
      const isRead = isReadToolName(m.toolName) || readCalls.has(m.toolCallId);
      const output = isRead ? rawOutput : truncate(rawOutput, 600);
      msgs.push({ role: 'tool_result', ts, toolName: m.toolName || '?', callId: m.toolCallId || null,
        output, text: output, ...(isRead ? { readContent: rawOutput } : {}) });
    }
  }
  return msgs;
}

const detailCetus = detailOpenClaw;

let subagentSessionsByParentFile = new Map();

const SUMMARY_USAGE_KEYS = [
  'inputTokens', 'cachedInputTokens', 'cacheWriteTokens', 'cacheWrite1hTokens',
  'outputTokens', 'reasoningTokens', 'totalTokens', 'requests',
];

function mergeSummaryUsage(...items) {
  const present = items.filter(Boolean);
  if (!present.length) return null;
  return Object.fromEntries(SUMMARY_USAGE_KEYS.map(key => [key,
    present.reduce((total, usage) => total + Number(usage[key] || 0), 0)]));
}

function mergeSummaryCosts(...items) {
  const present = items.filter(Boolean);
  if (!present.length) return null;
  let usd = 0, hasPricedCost = false;
  const unknownModels = new Set();
  for (const cost of present) {
    if (cost.usd != null) {
      usd += Number(cost.usd) || 0;
      hasPricedCost = true;
    }
    for (const model of cost.unknownModels || []) unknownModels.add(model);
  }
  return {
    usd: hasPricedCost ? usd : null,
    currency: 'USD',
    complete: present.every(cost => cost.complete),
    unknownModels: [...unknownModels],
  };
}

// Session 列表隐藏 subagent，因此将所有后代的用量和成本递归汇总到可见的父会话。
// 返回新对象，避免 apiStats 再读取缓存摘要时发生重复累计。
function includeSubagentCosts(sessions) {
  const childrenByParent = new Map();
  for (const session of sessions) {
    if (session.sessionKind !== 'subagent' || !session.parentFile) continue;
    if (!childrenByParent.has(session.parentFile)) childrenByParent.set(session.parentFile, []);
    childrenByParent.get(session.parentFile).push(session);
  }

  const memo = new Map();
  function aggregate(session, ancestors = new Set()) {
    if (memo.has(session)) return memo.get(session);
    if (ancestors.has(session.file)) return { ...session };
    const nextAncestors = new Set(ancestors).add(session.file);
    const children = (childrenByParent.get(session.file) || []).map(child => aggregate(child, nextAncestors));
    if (!children.length) {
      const copy = { ...session };
      memo.set(session, copy);
      return copy;
    }

    const subagentUsage = mergeSummaryUsage(...children.map(child => child.usage));
    const subagentCost = mergeSummaryCosts(...children.map(child => child.cost));
    const models = new Set([...(session.models || []), ...children.flatMap(child => child.models || [])]);
    const copy = {
      ...session,
      models: [...models],
      ownUsage: session.usage,
      ownCost: session.cost,
      usage: mergeSummaryUsage(session.usage, subagentUsage),
      cost: mergeSummaryCosts(session.cost, subagentCost),
      subagentUsage,
      subagentCost,
      subagentCount: children.reduce((total, child) => total + 1 + Number(child.subagentCount || 0), 0),
    };
    memo.set(session, copy);
    return copy;
  }

  return sessions.map(session => aggregate(session));
}

function subagentLink(summary) {
  return {
    source: summary.source,
    id: summary.id,
    file: summary.file,
    project: summary.project,
    title: summary.title,
    firstTs: summary.firstTs,
    lastTs: summary.lastTs,
    turns: summary.turns,
    model: summary.model,
    models: summary.models,
    thinkingEffort: summary.thinkingEffort || null,
    contextTokens: summary.contextTokens,
    contextPeaks: summary.contextPeaks || [],
    usage: summary.usage,
    cost: summary.cost,
    status: summary.status,
    sessionKind: 'subagent',
    subagentType: summary.subagentType || null,
  };
}

function subagentEventId(summary) {
  if (summary.source === 'openclaw') return summary.sessionKey && summary.sessionKey.split(':').pop() || summary.id;
  return summary.agentId || summary.id;
}

function attachSubagentEvents(messages, parentFile, childSessions = null) {
  const children = childSessions || subagentSessionsByParentFile.get(parentFile) || [];
  if (!children.length) return messages;
  const byId = new Map();
  const byTitle = new Map();
  for (const child of children) {
    for (const id of [subagentEventId(child), child.id]) {
      if (id) byId.set(id, child);
    }
    if (child.title) byTitle.set(child.title, child);
    if (child.subagentType) byTitle.set(child.subagentType, child);
  }

  const events = messages.map(message => {
    if (message.role === 'delegation_batch') {
      return { ...message, tasks: message.tasks.map(task => {
        const child = byTitle.get(task.title) || children.find(candidate => {
          const titlePrefix = String(candidate.title || '').replace(/…$/, '');
          return titlePrefix && task.title.startsWith(titlePrefix);
        });
        return child ? { ...task, subagent: subagentLink(child) } : task;
      }) };
    }
    if (message.role === 'agent_message') {
      const agentId = String(message.agentId || '');
      const child = byId.get(agentId) || byId.get(agentId.replace(/^session-/, ''));
      return child ? { ...message, subagent: subagentLink(child) } : message;
    }
    if (message.role !== 'subagent') return message;
    const child = byId.get(message.agentId) || byTitle.get(message.title) || children.find(candidate => {
      const titlePrefix = String(candidate.title || '').replace(/…$/, '');
      return titlePrefix && String(message.title || '').startsWith(titlePrefix);
    });
    return child ? { ...message, title: message.title || child.title, subagent: subagentLink(child) } : message;
  });
  const seen = new Set(events.filter(m => m.role === 'subagent').map(m => `${m.agentId}:${m.event}`));
  const linkedEvents = new Set(events.filter(m => m.role === 'subagent' && m.subagent?.file)
    .map(m => `${m.subagent.file}:${m.event}`));

  for (const child of children) {
    const agentId = subagentEventId(child);
    if (!seen.has(`${agentId}:started`) && !linkedEvents.has(`${child.file}:started`)) {
      events.push({
        role: 'subagent', event: 'started', agentId, title: child.title,
        text: 'Agent 已创建', ts: child.startedTs || child.firstTs,
        subagent: subagentLink(child),
      });
    }
    const finished = ['done', 'failed', 'timeout', 'cancelled', 'aborted'].includes(child.openClawStatus);
    if (child.source === 'openclaw' && finished && !seen.has(`${agentId}:completed`)) {
      events.push({
        role: 'subagent', event: child.openClawStatus === 'done' ? 'completed' : child.openClawStatus,
        agentId, title: child.title, text: 'Agent 已完成', ts: child.endedTs || child.lastTs,
        subagent: subagentLink(child),
      });
    }
  }

  return events.map((message, index) => ({ message, index })).sort((a, b) => {
    if (!a.message.ts || !b.message.ts) return a.index - b.index;
    return Date.parse(a.message.ts) - Date.parse(b.message.ts) || a.index - b.index;
  }).map(item => item.message);
}

function linkCodexSubagents(sessions) {
  const byId = new Map();
  const hostKey = session => session.remoteHost || 'local';
  for (const session of sessions) {
    if (session.source === 'codex' && session.id) {
      byId.set(hostKey(session) + '\0' + session.id, session);
    }
  }
  for (const session of sessions) {
    if (session.source !== 'codex' || session.sessionKind !== 'subagent' || !session.parentSessionId) continue;
    const parent = byId.get(hostKey(session) + '\0' + session.parentSessionId);
    if (parent && parent !== session) session.parentFile = parent.file;
  }
  return sessions;
}

function linkDshSubagents(sessions) {
  const children = new Map(sessions.filter(session => session.source === 'dsh' &&
    session.sessionKind === 'subagent').map(session => [session.id, session]));
  for (const parent of sessions) {
    if (parent.source !== 'dsh') continue;
    for (const id of parent.spawnedAgentIds || []) {
      const child = children.get(id);
      if (child && child !== parent) {
        child.parentFile = parent.file;
        child.agentId = id;
      }
    }
  }
  return sessions;
}

// ---------- API ----------

async function collectSessions() {
  const claudeFiles = listClaudeSessionFiles();
  const codexFiles = listFilesRecursive(CODEX_DIR, '.jsonl');
  const codexTitles = readCodexTitles();
  const kimiFiles = [...listKimiSessionFiles(), ...listKimiSessionFiles(KIMI_CODE_DIR)];
  const projects = kimiProjects();
  const dshFiles = listDshSessionFiles();
  const cetusFiles = listFilesRecursive(CETUS_DIR, '.jsonl');
  const openClawEntries = listOpenClawSessionEntries();
  const openFiles = await getOpenJsonlFiles();
  const now = Date.now();

  const sessions = [];
  for (const f of claudeFiles) {
    const s = getSummary(f, 'claude');
    if (s) sessions.push(decorateClaudeSubagentSummary(s));
  }
  for (const f of codexFiles) {
    const s = applyCodexTitle(getSummary(f, 'codex'), codexTitles);
    if (s) sessions.push(s);
  }
  for (const f of kimiFiles) {
    const s = decorateKimiSummary(getSummary(f, 'kimi'), projects);
    if (s) sessions.push(s);
  }
  for (const f of dshFiles) {
    const s = getSummary(f, 'dsh');
    if (s) sessions.push(s);
  }
  for (const f of cetusFiles) {
    const s = getSummary(f, 'cetus');
    if (s) sessions.push(s);
  }
  for (const { file, metadata } of openClawEntries) {
    const s = getSummary(file, 'openclaw');
    if (s) sessions.push(decorateOpenClawSummary(s, metadata));
  }

  const remote = await remoteAgentSessions();
  sessions.push(...remote.sessions);

  for (const s of sessions) {
    if (s.remoteHost) continue; // 远端状态已在对应主机上判定
    const ageMs = s.lastTs ? now - Date.parse(s.lastTs) : Infinity;
    let mtimeAge = Infinity;
    try { mtimeAge = now - fs.statSync(s.file).mtimeMs; } catch {}
    // Claude Code 写完即关句柄,lsof 抓不到,用 mtime 新鲜度兜底
    if (mtimeAge < 60 * 1000) s.status = 'running';
    else if (openFiles.has(s.file)) s.status = ageMs < 2 * 60 * 1000 ? 'running' : 'open';
    else s.status = 'idle';
  }

  sessions.push(...hermesSessions()); // hermes 的状态在读取时已确定
  return { sessions: linkDshSubagents(linkCodexSubagents(sessions)), remote };
}

async function apiSessions() {
  const { sessions, remote } = await collectSessions();
  const aggregatedSessions = includeSubagentCosts(sessions);

  const nextSubagentIndex = new Map();
  for (const s of aggregatedSessions) {
    if (s.sessionKind !== 'subagent' || !s.parentFile) continue;
    if (!nextSubagentIndex.has(s.parentFile)) nextSubagentIndex.set(s.parentFile, []);
    nextSubagentIndex.get(s.parentFile).push(s);
  }
  subagentSessionsByParentFile = nextSubagentIndex;
  const listedSessions = aggregatedSessions.filter(s => s.sessionKind !== 'subagent');

  // 按项目 (cwd) 分组
  const groups = new Map();
  for (const s of listedSessions) {
    if (!groups.has(s.project)) groups.set(s.project, []);
    groups.get(s.project).push(s);
  }
  const projects = [...groups.entries()].map(([project, list]) => {
    list.sort((a, b) => (b.lastTs || '').localeCompare(a.lastTs || ''));
    let totalUsd = 0, incompleteCosts = 0;
    for (const s of list) {
      if (s.cost && s.cost.usd != null) {
        totalUsd += s.cost.usd;
        if (!s.cost.complete) incompleteCosts++;
      } else if (s.usage) incompleteCosts++;
    }
    return {
      project,
      name: project.startsWith(HOME) ? '~' + project.slice(HOME.length) : project,
      lastTs: list[0].lastTs,
      running: list.filter(s => s.status === 'running').length,
      open: list.filter(s => s.status === 'open').length,
      totalCost: totalUsd > 0 || incompleteCosts > 0 ? { usd: totalUsd, complete: incompleteCosts === 0 } : null,
      sessions: list,
    };
  });
  // 有运行中的排最前,其余按最近活动排序
  projects.sort((a, b) => (b.running - a.running) || (b.lastTs || '').localeCompare(a.lastTs || ''));
  return {
    projects,
    generatedAt: new Date().toISOString(),
    remoteHosts: remote.hosts,
    remoteErrors: remote.errors,
  };
}

// 统计页聚合:按天 × 模型成本/Token、模型总量、每日活跃度、按天 × 项目成本/Token。
// 全部维度都按天输出,前端的时间范围筛选对四张图同时生效且数字一致。
async function apiStats() {
  const { sessions } = await collectSessions();

  const dailyByModel = new Map(); // date\0modelName -> { usd, tokenUsage, totalTokens, requests }
  const byModel = new Map(); // modelName -> { usd, tokenUsage, totalTokens, requests }
  const activityByDay = new Map(); // date -> { turns, sessions }
  const projectByDay = new Map(); // date\0project -> { usd, tokenUsage }
  const unknownModels = new Set();

  for (const s of sessions) {
    const project = s.project || '(未知项目)';
    for (const d of s.daily || []) {
      const price = d.model && priceForModel(d.model);
      const name = price ? price.name : (d.model || '未知模型');
      if (!price && d.model) unknownModels.add(d.model);
      const usd = d.usd || 0;
      const key = d.date + '\0' + name;
      const tokenUsage = d.tokenUsage || 0;
      const day = dailyByModel.get(key) || { date: d.date, model: name, usd: 0, tokenUsage: 0, totalTokens: 0, requests: 0 };
      day.usd += usd;
      day.tokenUsage += tokenUsage;
      day.totalTokens += d.totalTokens || 0;
      day.requests += d.requests || 0;
      dailyByModel.set(key, day);
      const m = byModel.get(name) || { model: name, usd: 0, tokenUsage: 0, totalTokens: 0, requests: 0, priced: !!price };
      m.usd += usd;
      m.tokenUsage += tokenUsage;
      m.totalTokens += d.totalTokens || 0;
      m.requests += d.requests || 0;
      byModel.set(name, m);
      const pk = d.date + '\0' + project;
      const projectDay = projectByDay.get(pk) || { usd: 0, tokenUsage: 0 };
      projectDay.usd += usd;
      projectDay.tokenUsage += tokenUsage;
      projectByDay.set(pk, projectDay);
    }
    for (const a of s.activity || []) {
      const day = activityByDay.get(a.date) || { date: a.date, turns: 0, sessions: 0 };
      day.turns += a.turns || 0;
      day.sessions += 1;
      activityByDay.set(a.date, day);
    }
  }

  const daily = [...dailyByModel.values()].sort((a, b) =>
    a.date.localeCompare(b.date) || b.usd - a.usd);
  const models = [...byModel.values()].sort((a, b) => b.usd - a.usd);
  const activity = [...activityByDay.values()].sort((a, b) => a.date.localeCompare(b.date));
  const projectDaily = [...projectByDay.entries()].map(([key, value]) => {
    const [date, project] = key.split('\0');
    return {
      date, project, ...value,
      name: project.startsWith(HOME) ? '~' + project.slice(HOME.length) : project,
    };
  }).sort((a, b) => a.date.localeCompare(b.date));

  return {
    daily,
    models,
    activity,
    projectDaily,
    unknownModels: [...unknownModels],
    generatedAt: new Date().toISOString(),
  };
}

function apiSessionDetail(query, includeImages = false) {
  const file = query.get('file');
  if (!file) throw httpError(400, 'missing file');
  if (file.startsWith('hermes:')) {
    const id = file.slice('hermes:'.length);
    if (!/^[\w.-]+$/.test(id)) throw httpError(400, 'bad hermes session id');
    const messages = attachSubagentEvents(detailHermes(id), file);
    return { file, source: 'hermes', messages };
  }
  if (file.startsWith('remote-codex:') || file.startsWith('remote-claude:')) {
    const remote = remoteFileIndex.get(file);
    if (!remote) throw httpError(404, 'remote session not found; refresh sessions first');
    if (!fs.existsSync(remote.cacheFile)) throw httpError(404, 'remote session cache not found');
    let messages = remote.kind === 'claude'
      ? detailClaude(remote.path, readRemoteContent(remote.cacheFile))
      : detailCodex(remote.path, readRemoteContent(remote.cacheFile), includeImages);
    messages = attachSubagentEvents(messages, file);
    return { file, source: remote.kind, remoteHost: remote.host, messages };
  }
  const resolved = path.resolve(file);
  const inClaude = resolved.startsWith(CLAUDE_DIR + path.sep);
  const inCodex = resolved.startsWith(CODEX_DIR + path.sep);
  const inKimi = resolved.startsWith(KIMI_DIR + path.sep) || resolved.startsWith(KIMI_CODE_DIR + path.sep);
  const inDsh = resolved.startsWith(DSH_DIR + path.sep);
  const inCetus = resolved.startsWith(CETUS_DIR + path.sep);
  const inOpenClaw = resolved.startsWith(OPENCLAW_AGENTS_DIR + path.sep);
  if ((!inClaude && !inCodex && !inDsh && !inCetus && !inOpenClaw && !inKimi) ||
      (!resolved.endsWith('.jsonl') && !resolved.endsWith('.jsonl.zstd'))) throw httpError(403, 'forbidden path');
  if (!fs.existsSync(resolved)) throw httpError(404, 'not found');
  const source = inClaude ? 'claude' : inCodex ? 'codex' : inKimi ? 'kimi' : inDsh ? 'dsh' : inCetus ? 'cetus' : 'openclaw';
  let messages = inClaude ? detailClaude(resolved) : inCodex ? detailCodex(resolved, undefined, includeImages) :
    inKimi ? detailKimi(resolved) : inDsh ? detailDsh(resolved, undefined, includeImages ? DSH_IMAGE_DIR : null) :
    inCetus ? detailCetus(resolved) : detailOpenClaw(resolved);
  messages = attachSubagentEvents(messages, resolved);
  return { file: resolved, source, messages };
}

function httpError(code, msg) { const e = new Error(msg); e.statusCode = code; return e; }

// ---------- HTTP server ----------

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };

function requestAllowsSessionImages(req) {
  // Session text is served on the LAN, but extracting image bytes is local only.
  // Check both the socket and Host so a DNS rebind to loopback cannot read them.
  return /^(?:127\.0\.0\.1|::ffff:127\.0\.0\.1|::1)$/.test(req.socket.remoteAddress || '') &&
    /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(req.headers.host || '');
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/api/sessions') {
      const data = await apiSessions();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data));
      return;
    }
    if (url.pathname === '/api/stats') {
      const data = await apiStats();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data));
      return;
    }
    if (url.pathname === '/api/session') {
      const data = apiSessionDetail(url.searchParams, requestAllowsSessionImages(req));
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(data));
      return;
    }
    if (url.pathname === '/vendor/marked.min.js') {
      res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'public, max-age=86400' });
      res.end(fs.readFileSync(MARKED_BROWSER_FILE));
      return;
    }
    // 静态文件
    let rel = url.pathname === '/' ? '/index.html' : url.pathname;
    const filePath = path.join(PUBLIC_DIR, path.normalize(rel));
    if (!filePath.startsWith(PUBLIC_DIR) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      res.writeHead(404); res.end('not found'); return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    res.end(fs.readFileSync(filePath));
  } catch (e) {
    res.writeHead(e.statusCode || 500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: e.message }));
  }
});

if (require.main === module) {
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Watchcat 已启动:`);
    console.log(`  本机:   http://localhost:${PORT}`);
    for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
      for (const a of addrs || []) {
        if (a.family === 'IPv4' && !a.internal) {
          console.log(`  局域网: http://${a.address}:${PORT}  (${name})`);
        }
      }
    }
  });
}

module.exports = {
  listKimiSessionFiles,
  summarizeKimi,
  detailKimi,
  decorateKimiSummary,
  kimiProjects,
  REMOTE_SCAN_SCRIPT,
  alignRemoteCacheFile,
  compressRemoteContent,
  readRemoteContent,
  restoreRemoteContent,
  shouldCompressRemoteContent,
  summarizeRemoteCacheEntry,
  applyCodexTitle,
  parseCodexTitles,
  readCodexTitles,
  apiSessions,
  apiSessionDetail,
  requestAllowsSessionImages,
  apiStats,
  attachSubagentEvents,
  summarizeDailyRecords,
  detailClaude,
  detailCodex,
  detailCetus,
  detailDsh,
  detailHermesRows,
  detailOpenClaw,
  discoverRemoteHosts,
  extractThinkingEffort,
  normalizeModelName,
  normalizedUsage,
  includeSubagentCosts,
  linkCodexSubagents,
  linkDshSubagents,
  listDshSessionFiles,
  parseRemoteScan,
  priceForModel,
  remoteAgentSessions,
  summarizeClaude,
  summarizeCodex,
  summarizeCetus,
  summarizeDsh,
  summarizeOpenClaw,
  decorateOpenClawSummary,
  decorateHermesSummary,
  parseHermesDelegationBatch,
  parseHermesBackgroundProcess,
  summarizeUsageRecords,
};
