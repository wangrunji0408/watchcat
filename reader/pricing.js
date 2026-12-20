/**
 * Estimated session cost from public list prices.
 *
 * Prices are USD per 1M tokens, matching public price tables for the same
 * session logs (Anthropic, OpenAI, DeepSeek, Kimi, Moonshot, Z.ai, Google).
 * Alibaba Qwen, xAI, MiniMax and Mistral rows were added on 2026-12-20.
 * Qwen rows use Model Studio International list prices; all rows use
 * standard API rates (no Batch/Priority/Flex or regional uplifts).
 * The figures are estimates: the logs cannot prove discounts, routing, or the
 * exact moment a request ran, and unknown models are reported as such instead
 * of being priced by guesswork.
 */

const MODEL_PRICES = [
  { test: /^codex-auto-review$/, name: 'Codex auto-review', input: 0.15, cached: 0.003, output: 0.6 },
  { test: /gpt[-.]6[-.]3[-.]astra(?:\b|$)/, name: 'GPT-6.3 Astra', input: 8, cached: 0.4, cacheWrite5m: 10, cacheWrite1h: 10, output: 40, long: [16, 0.8, 60], longCacheWrite5m: 20, longCacheWrite1h: 20 },
  { test: /gpt[-.]6[-.]2[-.]astra(?:\b|$)/, name: 'GPT-6.2 Astra', input: 8, cached: 0.4, cacheWrite5m: 10, cacheWrite1h: 10, output: 40, long: [16, 0.8, 60], longCacheWrite5m: 20, longCacheWrite1h: 20 },
  { test: /gpt[-.]6[-.]2[-.]sol(?:\b|$)/, name: 'GPT-6.2 Sol', input: 2, cached: 0.1, cacheWrite5m: 2.5, cacheWrite1h: 2.5, output: 10, long: [4, 0.2, 15], longCacheWrite5m: 5, longCacheWrite1h: 5 },
  { test: /gpt[-.]6[-.]1[-.]terra(?:\b|$)/, name: 'GPT-6.1 Terra', input: 1, cached: 0.05, cacheWrite5m: 1.25, cacheWrite1h: 1.25, output: 5, long: [2, 0.1, 7.5], longCacheWrite5m: 2.5, longCacheWrite1h: 2.5 },
  { test: /gpt[-.]6[-.]1[-.]sol(?:\b|$)/, name: 'GPT-6.1 Sol', input: 2, cached: 0.1, cacheWrite5m: 2.5, cacheWrite1h: 2.5, output: 10, long: [4, 0.2, 15], longCacheWrite5m: 5, longCacheWrite1h: 5 },
  { test: /^gpt[-.]6[-.]sol$/, name: 'GPT-6 Sol', input: 2, cached: 0.2, cacheWrite5m: 2.5, cacheWrite1h: 2.5, output: 10, long: [4, 0.4, 15], longCacheWrite5m: 5, longCacheWrite1h: 5 },
  { test: /^gpt[-.]6[-.]cyber$/, name: 'GPT-6 Cyber', input: 20, cached: 2, output: 100 },
  { test: /gpt[-.]6[-.]luna(?:\b|$)/, name: 'GPT-6 Luna', input: 0.1, cached: 0.01, cacheWrite5m: 0.125, cacheWrite1h: 0.125, output: 0.5, long: [0.2, 0.02, 0.75], longCacheWrite5m: 0.25, longCacheWrite1h: 0.25 },
  { test: /gpt[-.]6[-.]astra(?:\b|$)/, name: 'GPT-6 Astra', input: 10, cached: 1, cacheWrite5m: 12.5, cacheWrite1h: 12.5, output: 50, long: [20, 2, 75], longCacheWrite5m: 25, longCacheWrite1h: 25 },
  { test: /gpt[-.]5[-.]6[-.]sol(?:\b|$)/, name: 'GPT 5.6 Sol', input: 4, cached: 0.4, cacheWrite5m: 5, cacheWrite1h: 5, output: 20, long: [8, 0.8, 30], longCacheWrite5m: 10, longCacheWrite1h: 10 },
  { test: /gpt[-.]5[-.]6[-.]terra(?:\b|$)/, name: 'GPT 5.6 Terra', input: 2, cached: 0.2, cacheWrite5m: 2.5, cacheWrite1h: 2.5, output: 12, long: [4, 0.4, 18], longCacheWrite5m: 5, longCacheWrite1h: 5 },
  { test: /gpt[-.]5[-.]6[-.]luna(?:\b|$)/, name: 'GPT 5.6 Luna', input: 0.2, cached: 0.02, cacheWrite5m: 0.25, cacheWrite1h: 0.25, output: 1.2, long: [0.4, 0.04, 1.8], longCacheWrite5m: 0.5, longCacheWrite1h: 0.5 },
  { test: /gpt[-.]5[-.]5[-.]pro(?:\b|$)/, name: 'GPT 5.5 Pro', input: 30, output: 180, long: [60, null, 270] },
  { test: /gpt[-.]5[-.]5(?:\b|$)/, name: 'GPT 5.5', input: 5, cached: 0.5, output: 30, long: [10, 1, 45] },
  { test: /gpt[-.]5[-.]4[-.]mini(?:\b|$)/, name: 'GPT 5.4 Mini', input: 0.75, cached: 0.075, output: 4.5 },
  { test: /gpt[-.]5[-.]4[-.]nano(?:\b|$)/, name: 'GPT 5.4 Nano', input: 0.2, cached: 0.02, output: 1.25 },
  { test: /gpt[-.]5[-.]4[-.]pro(?:\b|$)/, name: 'GPT 5.4 Pro', input: 30, output: 180, long: [60, null, 270] },
  { test: /gpt[-.]5[-.]4(?:\b|$)/, name: 'GPT 5.4', input: 2.5, cached: 0.25, output: 15, long: [5, 0.5, 22.5] },
  { test: /gpt[-.]5[-.]3[-.]codex(?:\b|$)/, name: 'GPT 5.3 Codex', input: 1.75, cached: 0.175, output: 14 },
  { test: /^gpt[-.]5[-.]2[-.]pro$/, name: 'GPT-5.2 Pro', input: 21, output: 168 },
  { test: /^gpt[-.]5[-.]2[-.]codex$/, name: 'GPT-5.2 Codex', input: 1.75, cached: 0.175, output: 14 },
  { test: /^gpt[-.]5[-.]2$/, name: 'GPT-5.2', input: 1.75, cached: 0.175, output: 14 },
  { test: /^gpt[-.]5[-.]1[-.]codex[-.]max$/, name: 'GPT-5.1 Codex Max', input: 1.25, cached: 0.125, output: 10 },
  { test: /^gpt[-.]5[-.]1[-.]codex$/, name: 'GPT-5.1 Codex', input: 1.25, cached: 0.125, output: 10 },
  { test: /^gpt[-.]5[-.]1$/, name: 'GPT-5.1', input: 1.25, cached: 0.125, output: 10 },
  { test: /(?:fable|mythos)[-.]5[-.]2(?:\b|$)/, name: 'Claude Fable/Mythos 5.2', input: 8, cacheWrite5m: 10, cacheWrite1h: 16, cached: 0.2, output: 40 },
  { test: /(?:fable|mythos)[-.]5[-.]1(?:\b|$)/, name: 'Claude Fable/Mythos 5.1', input: 10, cacheWrite5m: 12.5, cacheWrite1h: 20, cached: 0.25, output: 50 },
  { test: /(?:fable|mythos)[-.]5(?:\b|$)/, name: 'Claude Fable/Mythos 5', input: 10, cacheWrite5m: 12.5, cacheWrite1h: 20, cached: 1, output: 50 },
  { test: /opus[-.]5[-.]5(?:\b|$)/, name: 'Claude Opus 5.5', input: 4, cacheWrite5m: 5, cacheWrite1h: 8, cached: 0.2, output: 20 },
  { test: /opus[-.]5(?:\b|$)/, name: 'Claude Opus 5', input: 5, cacheWrite5m: 6.25, cacheWrite1h: 10, cached: 0.5, output: 25 },
  { test: /opus[-.]4[-.]([5-8])(?:\b|$)/, name: 'Claude Opus 4.5+', input: 5, cacheWrite5m: 6.25, cacheWrite1h: 10, cached: 0.5, output: 25 },
  { test: /opus[-.]4[-.]1(?:\b|$)/, name: 'Claude Opus 4.1', input: 15, cacheWrite5m: 18.75, cacheWrite1h: 30, cached: 1.5, output: 75 },
  { test: /opus[-.]4(?:\b|$)/, name: 'Claude Opus 4', input: 15, cacheWrite5m: 18.75, cacheWrite1h: 30, cached: 1.5, output: 75 },
  { test: /sonnet[-.]5[-.]5(?:\b|$)/, name: 'Claude Sonnet 5.5', input: 2, cacheWrite5m: 2.5, cacheWrite1h: 4, cached: 0.1, output: 10 },
  { test: /sonnet[-.]5$/, name: 'Claude Sonnet 5', input: 2, cacheWrite5m: 2.5, cacheWrite1h: 4, cached: 0.2, output: 10 },
  { test: /haiku[-.]5[-.]5(?:\b|$)/, name: 'Claude Haiku 5.5', input: 0.1, cacheWrite5m: 0.125, cacheWrite1h: 0.2, cached: 0.01, output: 0.5, longThreshold: 100000, long: [0.5, 0.05, 2.5], longCacheWrite5m: 0.625, longCacheWrite1h: 1 },
  { test: /sonnet[-.]4[-.](?:5|6)(?:\b|$)/, name: 'Claude Sonnet 4.5+', input: 3, cacheWrite5m: 3.75, cacheWrite1h: 6, cached: 0.3, output: 15 },
  { test: /sonnet[-.]4(?:\b|$)/, name: 'Claude Sonnet 4', input: 3, cacheWrite5m: 3.75, cacheWrite1h: 6, cached: 0.3, output: 15 },
  { test: /haiku[-.]4[-.]5(?:\b|$)/, name: 'Claude Haiku 4.5', input: 1, cacheWrite5m: 1.25, cacheWrite1h: 2, cached: 0.1, output: 5 },
  { test: /(?:haiku[-.]3[-.]5|3[-.]5[-.]haiku)(?:\b|$)/, name: 'Claude Haiku 3.5', input: 0.8, cacheWrite5m: 1, cacheWrite1h: 1.6, cached: 0.08, output: 4 },
  { test: /^deepseek[-.]flash(?:\b|$)/, name: 'DeepSeek V4.1 Flash', input: 0.15, cached: 0.003, output: 0.6 },
  { test: /deepseek[-.]v4[-.]pro(?:\b|$)/, name: 'DeepSeek V4 Pro', input: 0.435, cached: 0.003625, output: 0.87 },
  { test: /deepseek[-.]v4[-.]flash(?:\b|$)/, name: 'DeepSeek V4 Flash', input: 0.14, cached: 0.0028, output: 0.28 },
  { test: /deepseek[-.](?:chat|reasoner)(?:\b|$)/, name: 'DeepSeek V4 Flash', input: 0.14, cached: 0.0028, output: 0.28 },
  { test: /kimi[-.]k3[-.]1[-.]pro[-.]highspeed(?:\b|$)/, name: 'Kimi K3.1 Pro HighSpeed', input: 4, cached: 0.2, cacheWrite5m: 4, cacheWrite1h: 8, output: 20 },
  { test: /kimi[-.]k3[-.]1[-.]pro(?:\b|$)/, name: 'Kimi K3.1 Pro', input: 2, cached: 0.2, cacheWrite5m: 2, cacheWrite1h: 4, output: 10 },
  { test: /kimi[-.]k3(?:$|-(?![0-9])|\s)/, name: 'Kimi K3', input: 3, cached: 0.3, cacheWrite5m: 3, cacheWrite1h: 6, output: 15 },
  { test: /kimi[-.]k2[-.]7[-.]code[-.]highspeed(?:\b|$)/, name: 'Kimi K2.7 Code HighSpeed', input: 1.9, cached: 0.38, output: 8 },
  { test: /kimi[-.]k2[-.]7[-.]code(?:\b|$)/, name: 'Kimi K2.7 Code', input: 0.95, cached: 0.19, output: 4 },
  { test: /kimi[-.]k2[-.]7(?:\b|$)/, name: 'Kimi K2.7', input: 0.95, cached: 0.19, output: 4 },
  { test: /kimi[-.]k2[-.]6(?:\b|$)/, name: 'Kimi K2.6', input: 0.95, cached: 0.16, output: 4 },
  { test: /kimi[-.]k2[-.]5(?:\b|$)/, name: 'Kimi K2.5', input: 0.6, cached: 0.1, output: 3 },
  { test: /kimi[-.]k2[-.]thinking[-.]turbo(?:\b|$)/, name: 'Kimi K2 Thinking Turbo', input: 1.15, cached: 0.15, output: 8 },
  { test: /kimi[-.]k2[-.]turbo[-.]preview(?:\b|$)/, name: 'Kimi K2 Turbo Preview', input: 1.15, cached: 0.15, output: 8 },
  { test: /kimi[-.]k2[-.]thinking(?:\b|$)/, name: 'Kimi K2 Thinking', input: 0.6, cached: 0.15, output: 2.5 },
  { test: /kimi[-.]k2[-.]\d{4}[-.]preview(?:\b|$)/, name: 'Kimi K2 Preview', input: 0.6, cached: 0.15, output: 2.5 },
  { test: /kimi[-.]k2(?:\b|$)/, name: 'Kimi K2', input: 0.6, cached: 0.15, output: 2.5 },
  { test: /moonshot[-.]v1[-.]128k(?:\b|$)/, name: 'Moonshot V1 128K', input: 2, output: 5 },
  { test: /moonshot[-.]v1[-.]32k(?:\b|$)/, name: 'Moonshot V1 32K', input: 1, output: 3 },
  { test: /moonshot[-.]v1[-.]8k(?:\b|$)/, name: 'Moonshot V1 8K', input: 0.2, output: 2 },
  { test: /moonshot[-.]v1(?:\b|$)/, name: 'Moonshot V1', input: 1, output: 3 },
  { test: /glm[-.]5[-.]4(?:\b|$)/, name: 'GLM 5.4', input: 1.4, cached: 0.26, output: 4.4 },
  { test: /^glm[-.]5[-.]3[-.]flashx$/, name: 'GLM 5.3 FlashX', input: 0.37, cached: 0.075, output: 1.25 },
  { test: /^glm[-.]5[-.]3[-.]flash$/, name: 'GLM 5.3 Flash', input: 0.15, cached: 0.03, output: 0.5 },
  { test: /glm[-.]5[-.]3(?:\b|$)/, name: 'GLM 5.3', input: 1.4, cached: 0.26, output: 4.4 },
  { test: /glm[-.]5[-.]2(?:\b|$)/, name: 'GLM 5.2', input: 1.4, cached: 0.26, output: 4.4 },
  { test: /^glm[-.]5[-.]1$/, name: 'GLM 5.1', input: 1.4, cached: 0.26, output: 4.4 },
  { test: /^glm[-.]5$/, name: 'GLM 5', input: 1, cached: 0.2, output: 3.2 },
  { test: /^glm[-.]4[-.]7[-.]flashx$/, name: 'GLM 4.7 FlashX', input: 0.07, cached: 0.01, output: 0.4 },
  { test: /^glm[-.]4[-.]7[-.]flash$/, name: 'GLM 4.7 Flash', input: 0, cached: 0, output: 0 },
  { test: /^glm[-.]4[-.]7$/, name: 'GLM 4.7', input: 0.6, cached: 0.11, output: 2.2 },
  { test: /^grok[-.]4[-.]7$/, name: 'Grok 4.7', input: 2, cached: 0.5, output: 6, longThreshold: 200000, long: [4, 1, 12] },
  { test: /^grok[-.]4[-.]6$/, name: 'Grok 4.6', input: 2, cached: 0.5, output: 6, longThreshold: 200000, long: [4, 1, 12] },
  { test: /^grok[-.]4[-.]5$/, name: 'Grok 4.5', input: 2, cached: 0.3, output: 6, longThreshold: 200000, long: [4, 0.6, 12] },
  { test: /^grok[-.]4[-.]3$/, name: 'Grok 4.3', input: 1.25, cached: 0.2, output: 2.5, longThreshold: 200000, long: [2.5, 0.4, 5] },
  { test: /^grok[-.]code[-.]fast[-.]1$/, name: 'Grok Code Fast 1', input: 1, cached: 0.2, output: 2 },
  { test: /^qwen4[-.]max(?:[-.].*)?$/, name: 'Qwen4 Max', input: 1.5, cached: 0.075, cacheWrite5m: 1.875, cacheWrite1h: 3, output: 4.5 },
  { test: /^qwen3[-.]8[-.]max(?:[-.].*)?$/, name: 'Qwen3.8 Max', input: 2, cached: 0.25, cacheWrite5m: 2.5, output: 6 },
  { test: /^minimax[-.]m3[-.]1[-.]flash$/, name: 'MiniMax M3.1 Flash', input: 0.15, cached: 0.015, output: 0.6 },
  { test: /^minimax[-.]m3$/, name: 'MiniMax M3', input: 0.3, cached: 0.06, output: 1.2, longThreshold: 512000, long: [0.6, 0.12, 2.4] },
  { test: /^mistral[-.]large[-.]4(?:\b|$)/, name: 'Mistral Large 4', input: 0.7, output: 2.1 },
  { test: /^codestral[-.]25[-.]10(?:\b|$)/, name: 'Codestral 25.10', input: 0.3, output: 0.9 },
  { test: /^gemini[-.]3[-.]5[-.]flash[-.]lite$/, name: 'Gemini 3.5 Flash-Lite', input: 0.3, cached: 0.03, output: 2.5 },
  { test: /^gemini[-.]3[-.]5[-.]flash$/, name: 'Gemini 3.5 Flash', input: 1.5, cached: 0.15, output: 9 },
  { test: /^gemini[-.]3[-.]1[-.]flash[-.]lite$/, name: 'Gemini 3.1 Flash-Lite', input: 0.25, cached: 0.025, output: 1.5 },
  { test: /^gemini[-.]3[-.]1[-.]pro(?:[-.]preview)?$/, name: 'Gemini 3.1 Pro', input: 2, cached: 0.2, output: 12, longThreshold: 200000, long: [4, 0.4, 18] },
]

/**
 * Normalize a model id so the table's patterns match vendor prefixes and dates.
 * @param model - the recorded model id.
 * @returns the normalized id.
 */
export function normalizeModelName(model) {
  return String(model || '').trim().toLowerCase()
    .replace(/^(?:(?:openai|anthropic|moonshot|moonshotai|google|deepseek|qwen|alibaba|x-ai|xai|z-ai|zai|minimax|mistralai|mistral)\/)+/, '')
    .replace(/^azure-/, '')
    .replace(/_/g, '-')
    .replace(/-\d{4}-\d{2}-\d{2}$/, '')
    .replace(/-\d{8}$/, '')
}

/**
 * Current Gemini 4 list prices. The Carbon and Argon rates changed on
 * 2026-12-01; older records keep their original rates.
 * @param normalized - normalized model id.
 * @param now - the request time.
 * @returns the price row, or null when not a Gemini 4 model.
 */
function gemini4Price(normalized, now) {
  const match = /^gemini[-.](?:4[-.])?(neon|carbon|argon|hydrogen|helium|titanium)(?:[-.].*)?$/.exec(normalized)
  if (match === null) return null
  const family = match[1]
  const names = {
    neon: 'Gemini 4 Neon', carbon: 'Gemini 4 Carbon', argon: 'Gemini 4 Argon',
    hydrogen: 'Gemini 4 Hydrogen', helium: 'Gemini Helium', titanium: 'Gemini Titanium',
  }
  const rates = {
    neon: [3, 0.15, 15], carbon: [4, 0.2, 20], argon: [4, 0.2, 20],
    hydrogen: [1.5, 0.075, 7.5], helium: [1.5, 0.075, 7.5], titanium: [6, 0.3, 30],
  }
  if ((family === 'carbon' || family === 'argon') && now < new Date('2026-12-01T00:00:00Z')) {
    return { name: names[family], input: 2, cached: 0.1, output: 10 }
  }
  const [input, cached, output] = rates[family]
  return { name: names[family], input, cached, output }
}

/**
 * Time-dependent Flash prices shared by the Gemini 3.6/3.7/3.8 family.
 * @param normalized - normalized model id.
 * @param now - the request time.
 * @returns the price row, or null when not a supported Flash model.
 */
function geminiFlashPrice(normalized, now) {
  const cyber = /^gemini[-.]3[-.]([678])[-.]flash[-.]cyber(?:\b|$)/.exec(normalized)
  if (cyber !== null) {
    return { name: `Gemini 3.${cyber[1]} Flash Cyber`, input: 1.5, cached: 0.15, output: 7.5 }
  }
  const match = /^gemini[-.]3[-.]([678])[-.]flash(?:\b|$)/.exec(normalized)
  if (match === null) return null
  const name = `Gemini 3.${match[1]} Flash`
  return now < new Date('2027-01-01T00:00:00Z')
    ? { name, input: 0.75, cached: 0.075, output: 3.75 }
    : { name, input: 1.5, cached: 0.15, output: 7.5 }
}

/**
 * Qwen3.7 Flash uses three request-size tiers. The selected tier applies to
 * the whole request, so keep all rates together for summarizeUsage().
 * @param normalized - normalized model id.
 * @returns the price row with tiers, or null.
 */
function qwen37FlashPrice(normalized) {
  if (!/^qwen3[-.]7[-.]flash(?:[-.].*)?$/.test(normalized)) return null
  const tiers = [
    { upTo: 32000, input: 0.03, cached: 0.006, cacheWrite5m: 0.038, output: 0.13 },
    { upTo: 256000, input: 0.1, cached: 0.02, cacheWrite5m: 0.125, output: 0.4 },
    { upTo: 1000000, input: 0.2, cached: 0.04, cacheWrite5m: 0.25, output: 0.8 },
  ]
  return { name: 'Qwen3.7 Flash', ...tiers[0], tiers }
}

/**
 * Qwen3.5 Plus has two request-size tiers on the International endpoint.
 * @param normalized - normalized model id.
 * @returns the price row with tiers, or null.
 */
function qwen35PlusPrice(normalized) {
  if (!/^qwen3[-.]5[-.]plus(?:[-.].*)?$/.test(normalized)) return null
  const tiers = [
    { upTo: 256000, input: 0.4, cached: 0.04, cacheWrite5m: 0.5, output: 2.4 },
    { upTo: 1000000, input: 0.5, cached: 0.05, cacheWrite5m: 0.625, output: 3 },
  ]
  return { name: 'Qwen3.5 Plus', ...tiers[0], tiers }
}

/** Whether a record is OpenClaw's zero-token ACP runtime placeholder. */
function isNonModelPlaceholder(model, usage) {
  return normalizeModelName(model) === 'acp-runtime' && Number(usage?.totalTokens || 0) === 0
}

/**
 * Pick the rates for one usage record. Tiered prices use the average input
 * size per request, matching the existing long-context approximation.
 * @param price - the flat or tiered price row.
 * @param usage - normalized usage totals for the record.
 * @returns rates to apply to that record's token classes.
 */
function ratesForUsage(price, usage) {
  let inputRate = price.input
  let cachedRate = price.cached
  let outputRate = price.output
  let cacheWrite5m = price.cacheWrite5m
  let cacheWrite1h = price.cacheWrite1h
  const averageInput = Number(usage.requestInputTokens || 0) / Math.max(1, Number(usage.requests || 0))
  if (Array.isArray(price.tiers)) {
    const tier = price.tiers.find(entry => averageInput <= entry.upTo) ?? price.tiers.at(-1)
    return {
      inputRate: tier.input, cachedRate: tier.cached, outputRate: tier.output,
      cacheWrite5m: tier.cacheWrite5m, cacheWrite1h: tier.cacheWrite1h,
    }
  }
  if (price.long && averageInput > (price.longThreshold ?? 272000)) {
    [inputRate, cachedRate, outputRate] = price.long
    if (price.longCacheWrite5m != null) cacheWrite5m = price.longCacheWrite5m
    if (price.longCacheWrite1h != null) cacheWrite1h = price.longCacheWrite1h
  }
  return { inputRate, cachedRate, outputRate, cacheWrite5m, cacheWrite1h }
}

/**
 * The list price for one model at one moment.
 * @param model - the recorded model id.
 * @param usage - normalized usage facts (speed, inferenceGeo).
 * @param now - the request time, for time-dependent prices.
 * @returns the price row, or null when the model is not in the table.
 */
export function priceForModel(model, usage = {}, now = new Date()) {
  const normalized = normalizeModelName(model)
  // DeepSeek off-peak pricing: half the peak rate outside weekday windows.
  if (/deepseek[-.](?:flash|v4(?:[.-]1)?[-.](?:flash|pro)|chat|reasoner)(?:\b|$)/.test(normalized)
    && now >= new Date('2026-08-16T16:00:00Z')) {
    const v41 = /^deepseek[-.]flash(?:\b|$)/.test(normalized) || /v4[.-]1(?:\b|$)/.test(normalized)
    const pro = /v4(?:[.-]1)?[.-]pro(?:\b|$)/.test(normalized)
    const hour = now.getUTCHours()
    const weekday = now.getUTCDay() >= 1 && now.getUTCDay() <= 5
    const peak = weekday && ((hour >= 1 && hour < 4) || (hour >= 6 && hour < 10))
    const flash = now >= new Date('2026-09-10T04:00:00Z')
      ? (peak ? [0.006, 0.3, 1.2] : [0.003, 0.15, 0.6])
      : (peak ? [0.014, 0.44, 1.32] : [0.007, 0.22, 0.66])
    const rates = pro ? (peak ? [0.044, 1.32, 3.96] : [0.022, 0.66, 1.98]) : flash
    return {
      name: `DeepSeek V4${v41 ? '.1' : ''} ${pro ? 'Pro' : 'Flash'}`,
      cached: rates[0], input: rates[1], output: rates[2],
    }
  }
  if (/gpt[-.]5[-.]6[-.]sol(?:\b|$)/.test(normalized)) {
    return now >= new Date('2026-08-21T00:00:00Z')
      ? { name: 'GPT 5.6 Sol', input: 4, cached: 0.4, cacheWrite5m: 5, cacheWrite1h: 5, output: 20, long: [8, 0.8, 30], longCacheWrite5m: 10, longCacheWrite1h: 10 }
      : { name: 'GPT 5.6 Sol', input: 5, cached: 0.5, output: 30, long: [10, 1, 45] }
  }
  if (/gpt[-.]5[-.]6[-.]terra(?:\b|$)/.test(normalized)) {
    return now >= new Date('2026-07-30T00:00:00Z')
      ? { name: 'GPT 5.6 Terra', input: 2, cached: 0.2, cacheWrite5m: 2.5, cacheWrite1h: 2.5, output: 12, long: [4, 0.4, 18], longCacheWrite5m: 5, longCacheWrite1h: 5 }
      : { name: 'GPT 5.6 Terra', input: 2.5, cached: 0.25, output: 15, long: [5, 0.5, 22.5] }
  }
  if (/gpt[-.]5[-.]6[-.]luna(?:\b|$)/.test(normalized)) {
    return now >= new Date('2026-07-30T00:00:00Z')
      ? { name: 'GPT 5.6 Luna', input: 0.2, cached: 0.02, cacheWrite5m: 0.25, cacheWrite1h: 0.25, output: 1.2, long: [0.4, 0.04, 1.8], longCacheWrite5m: 0.5, longCacheWrite1h: 0.5 }
      : { name: 'GPT 5.6 Luna', input: 1, cached: 0.1, output: 6, long: [2, 0.2, 9] }
  }
  const gemini4 = gemini4Price(normalized, now)
  if (gemini4 !== null) return gemini4
  const geminiFlash = geminiFlashPrice(normalized, now)
  if (geminiFlash !== null) return geminiFlash
  const qwen37Flash = qwen37FlashPrice(normalized)
  if (qwen37Flash !== null) return qwen37Flash
  const qwen35Plus = qwen35PlusPrice(normalized)
  if (qwen35Plus !== null) return qwen35Plus
  let price = MODEL_PRICES.find(entry => entry.test.test(normalized))
  if (!price) return null
  price = { ...price }
  if (usage.speed === 'fast' && /(?:fable|mythos)[-.]5[-.]2(?:\b|$)/.test(normalized)) {
    Object.assign(price, { input: 16, output: 80, cacheWrite5m: 20, cacheWrite1h: 32, cached: 0.4 })
  } else if (usage.speed === 'fast' && /opus[-.]5[-.]5(?:\b|$)/.test(normalized)) {
    Object.assign(price, { input: 8, output: 40, cacheWrite5m: 10, cacheWrite1h: 16, cached: 0.4 })
  } else if (usage.speed === 'fast' && /opus[-.](?:4[-.]8|5)(?:\b|$)/.test(normalized)) {
    Object.assign(price, { input: 10, output: 50, cacheWrite5m: 12.5, cacheWrite1h: 20, cached: 1 })
  } else if (usage.speed === 'fast' && /opus[-.]4[-.]7(?:\b|$)/.test(normalized)) {
    Object.assign(price, { input: 30, output: 150, cacheWrite5m: 37.5, cacheWrite1h: 60, cached: 3 })
  }
  if (usage.inferenceGeo === 'us'
    && /(?:fable|mythos)[-.]5|opus[-.]4[-.][6-8]|sonnet[-.](?:4[-.]6|5)/.test(normalized)) {
    for (const key of ['input', 'cached', 'cacheWrite5m', 'cacheWrite1h', 'output']) {
      if (price[key] != null) price[key] *= 1.1
    }
  }
  return price
}

/**
 * Normalize one harness usage record into the shared token classes.
 * @param raw - the harness usage object.
 * @param source - the harness id.
 * @returns the normalized usage.
 */
export function normalizedUsage(raw = {}, source) {
  const cached = Number(raw.cached_input_tokens || raw.cache_read_input_tokens || 0)
  const rawInput = Number(raw.input_tokens || 0)
  const cacheCreation = raw.cache_creation || {}
  const cacheWrite1h = Number(cacheCreation.ephemeral_1h_input_tokens || raw.cache_write_1h_tokens || 0)
  let cacheWrite5m = Number(cacheCreation.ephemeral_5m_input_tokens || raw.cache_write_tokens || 0)
  const totalCacheWrite = Number(raw.cache_creation_input_tokens || 0)
  if (!cacheWrite1h && !cacheWrite5m) cacheWrite5m = totalCacheWrite
  else if (totalCacheWrite > cacheWrite1h + cacheWrite5m) cacheWrite5m += totalCacheWrite - cacheWrite1h - cacheWrite5m
  // OpenAI usage includes cached input in input_tokens; other harnesses split it.
  const input = source === 'codex' ? Math.max(0, rawInput - cached) : rawInput
  const output = Number(raw.output_tokens || 0)
  const total = source === 'codex'
    ? Number(raw.total_tokens || rawInput + output)
    : input + cached + cacheWrite5m + cacheWrite1h + output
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
  }
}

/**
 * Aggregate usage records and estimate their cost.
 * @param records - { model, usage, ts } records.
 * @returns { usage, cost } totals; cost.usd is null when no record is priced.
 */
export function summarizeUsage(records) {
  if (records.length === 0) return { usage: null, cost: null }
  const usage = {
    inputTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0, cacheWrite1hTokens: 0,
    outputTokens: 0, reasoningTokens: 0, totalTokens: 0, requests: 0,
  }
  let usd = 0
  let priced = 0
  let unpriced = 0
  const unknownModels = new Set()
  for (const record of records) {
    const recordUsage = record.usage
    if (isNonModelPlaceholder(record.model, recordUsage)) continue
    for (const key of Object.keys(usage)) usage[key] += Number(recordUsage[key] || 0)
    const price = priceForModel(record.model, recordUsage, record.ts ? new Date(record.ts) : new Date())
    if (!price) {
      unpriced += 1
      if (record.model) unknownModels.add(record.model)
      continue
    }
    const rates = ratesForUsage(price, recordUsage)
    usd += (recordUsage.inputTokens * (rates.inputRate || 0)
      + recordUsage.cachedInputTokens * (rates.cachedRate == null ? rates.inputRate : rates.cachedRate)
      + recordUsage.cacheWriteTokens * (rates.cacheWrite5m == null ? rates.inputRate : rates.cacheWrite5m)
      + recordUsage.cacheWrite1hTokens * (rates.cacheWrite1h == null ? rates.inputRate : rates.cacheWrite1h)
      + recordUsage.outputTokens * (rates.outputRate || 0)) / 1e6
    priced += 1
  }
  return {
    usage,
    cost: priced > 0
      ? { usd, currency: 'USD', complete: unpriced === 0, unknownModels: [...unknownModels] }
      : { usd: null, currency: 'USD', complete: false, unknownModels: [...unknownModels] },
  }
}

/**
 * The local calendar date key for one timestamp.
 * @param value - a Date, milliseconds, or date string.
 * @returns YYYY-MM-DD, or null when the value is not a date.
 */
function localDateKey(value) {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

/**
 * Break usage records into per-day, per-priced-model rows for the dashboard.
 *
 * Costs are recomputed per day so the daily figures still use the price that
 * applied when the request ran. Records without a timestamp fall back to the
 * session's last activity, which keeps their usage visible on the chart.
 * @param records - { model, usage, ts } records.
 * @param fallbackTs - timestamp for undated records.
 * @returns daily rows: date, model name, usd, token usage, and requests.
 */
export function dailyUsage(records, fallbackTs = null) {
  const fallbackDate = fallbackTs === null ? null : localDateKey(fallbackTs)
  const groups = new Map()
  for (const record of records) {
    if (isNonModelPlaceholder(record.model, record.usage)) continue
    const date = record.ts == null || record.ts === ''
      ? fallbackDate
      : localDateKey(record.ts)
    if (date === null) continue
    const price = priceForModel(record.model, record.usage, record.ts ? new Date(record.ts) : new Date())
    const model = price ? price.name : (record.model || '')
    const key = `${date}\0${model}`
    const group = groups.get(key)
    if (group) group.push(record)
    else groups.set(key, [record])
  }
  const daily = []
  for (const [key, group] of groups) {
    const [date, model] = key.split('\0')
    const { usage, cost } = summarizeUsage(group)
    daily.push({
      date,
      model,
      usd: cost ? cost.usd : null,
      // The dashboard's token metric matches watchcat: input + output only.
      tokenUsage: usage ? usage.inputTokens + usage.outputTokens : 0,
      totalTokens: usage ? usage.totalTokens : 0,
      requests: usage ? usage.requests : 0,
    })
  }
  return daily.sort((left, right) =>
    left.date.localeCompare(right.date) || left.model.localeCompare(right.model))
}
