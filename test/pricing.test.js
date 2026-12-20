import test from 'node:test'
import assert from 'node:assert/strict'
import { dailyUsage, normalizeModelName, priceForModel, summarizeUsage } from '../reader/pricing.js'

const TS = '2026-12-20T00:00:00Z'

/**
 * Make a normalized usage record without relying on any captured session log.
 * @param overrides - token values for the test case.
 * @returns a normalized usage object.
 */
function usage(overrides = {}) {
  const value = {
    inputTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0, cacheWrite1hTokens: 0,
    outputTokens: 0, reasoningTokens: 0, requestInputTokens: 0, requests: 1, totalTokens: 0,
    ...overrides,
  }
  if (!('totalTokens' in overrides)) {
    value.totalTokens = value.inputTokens + value.cachedInputTokens + value.cacheWriteTokens
      + value.cacheWrite1hTokens + value.outputTokens
  }
  return value
}

/**
 * Price one synthetic record with one million tokens of each requested class.
 * @param model - model id.
 * @param requestInputTokens - average prompt size that selects a long tier.
 * @returns the estimated USD cost.
 */
function costAtContext(model, requestInputTokens) {
  const result = summarizeUsage([{
    model,
    usage: usage({
      inputTokens: 1_000_000, outputTokens: 1_000_000,
      requestInputTokens, totalTokens: 2_000_000,
    }),
    ts: TS,
  }])
  return result.cost.usd
}

test('normalizes vendor prefixes for the newly covered providers', () => {
  assert.equal(normalizeModelName('google/gemini-4-carbon'), 'gemini-4-carbon')
  assert.equal(normalizeModelName('x-ai/grok-4.7'), 'grok-4.7')
  assert.equal(normalizeModelName('qwen/qwen4-max'), 'qwen4-max')
  assert.equal(normalizeModelName('minimax/minimax-m3'), 'minimax-m3')
  assert.equal(normalizeModelName('mistralai/mistral-large-4'), 'mistral-large-4')
})

test('GLM Flash variants no longer inherit the flagship rate', () => {
  assert.equal(priceForModel('glm-5.3').input, 1.4)
  assert.equal(priceForModel('glm-5.3-flash').name, 'GLM 5.3 Flash')
  assert.equal(priceForModel('glm-5.3-flash').input, 0.15)
  assert.equal(priceForModel('glm-5.3-flash').output, 0.5)
  assert.equal(priceForModel('glm-5.3-flashx').input, 0.37)
  assert.equal(priceForModel('glm-5.3-flashx').output, 1.25)
  assert.equal(priceForModel('glm-4.7-flash').output, 0)
})

test('Sonnet 5.5 keeps its own name and cache-read price', () => {
  const price = priceForModel('claude-sonnet-5-5')
  assert.equal(price.name, 'Claude Sonnet 5.5')
  assert.equal(price.cached, 0.1)
  assert.equal(priceForModel('claude-sonnet-5').cached, 0.2)
})

test('Haiku 5.5 switches to its higher tier above 100K input tokens', () => {
  assert.equal(costAtContext('claude-haiku-5-5', 100000), 0.6)
  assert.equal(costAtContext('claude-haiku-5-5', 100001), 3)
})

test('Gemini pricing covers the current families and dated changes', () => {
  assert.equal(priceForModel('gemini-4-carbon', {}, new Date('2026-11-30T23:59:59Z')).input, 2)
  assert.equal(priceForModel('gemini-4-carbon', {}, new Date('2026-12-01T00:00:00Z')).input, 4)
  const neon = priceForModel('google/gemini-4-neon')
  assert.equal(neon.name, 'Gemini 4 Neon')
  assert.equal(neon.input, 3)
  assert.equal(neon.output, 15)
  assert.equal(priceForModel('gemini-3.8-flash', {}, new Date('2026-12-31T23:59:59Z')).input, 0.75)
  assert.equal(priceForModel('gemini-3.8-flash', {}, new Date('2027-01-01T00:00:00Z')).input, 1.5)
  assert.equal(priceForModel('gemini-3.7-flash').name, 'Gemini 3.7 Flash')
  assert.equal(priceForModel('gemini-3.5-flash-lite').output, 2.5)
  assert.equal(priceForModel('gemini-3.1-pro-preview').longThreshold, 200000)
})

test('xAI Grok models use their standard and long-context rates', () => {
  const price = priceForModel('x-ai/grok-4.7')
  assert.equal(price.name, 'Grok 4.7')
  assert.equal(price.input, 2)
  assert.equal(price.cached, 0.5)
  assert.equal(price.output, 6)
  assert.equal(costAtContext('grok-4.7', 200000), 8)
  assert.equal(costAtContext('grok-4.7', 200001), 16)
  assert.equal(priceForModel('grok-code-fast-1').name, 'Grok Code Fast 1')
})

test('Qwen request-size tiers select the right rates', () => {
  assert.equal(priceForModel('qwen/qwen4-max').output, 4.5)
  assert.equal(priceForModel('qwen3.8-max-0902').output, 6)
  assert.equal(costAtContext('qwen3.7-flash', 32000), 0.16)
  assert.equal(costAtContext('qwen3.7-flash', 32001), 0.5)
  assert.equal(costAtContext('qwen3.7-flash', 256001), 1)
  assert.equal(costAtContext('qwen3.5-plus', 256000), 2.8)
  assert.equal(costAtContext('qwen3.5-plus', 256001), 3.5)
})

test('MiniMax and Mistral models are priced', () => {
  assert.equal(priceForModel('minimax/minimax-m3').input, 0.3)
  assert.equal(costAtContext('minimax-m3', 512000), 1.5)
  assert.equal(costAtContext('minimax-m3', 512001), 3)
  assert.equal(priceForModel('minimax-m3.1-flash').name, 'MiniMax M3.1 Flash')
  assert.equal(priceForModel('mistral-large-4').output, 2.1)
  assert.equal(priceForModel('codestral-25.10').output, 0.9)
})

test('legacy and current OpenAI coding models are covered', () => {
  assert.equal(priceForModel('gpt-6-sol').output, 10)
  assert.equal(priceForModel('gpt-5.2-codex').input, 1.75)
  assert.equal(priceForModel('gpt-5.1-codex-max').output, 10)
  assert.equal(priceForModel('gpt-6.1-sol').long[0], 4)
  assert.equal(priceForModel('gpt-6-luna').long[2], 0.75)
  assert.equal(costAtContext('gpt-6-sol', 272001), 19)
})

test('OpenClaw ACP runtime placeholder is not reported as an unknown model', () => {
  const placeholder = usage({ requests: 1 })
  const result = summarizeUsage([{ model: 'acp-runtime', usage: placeholder, ts: TS }])
  assert.equal(result.cost.usd, null)
  assert.deepEqual(result.cost.unknownModels, [])
  assert.deepEqual(dailyUsage([{ model: 'acp-runtime', usage: placeholder, ts: TS }]), [])
})
