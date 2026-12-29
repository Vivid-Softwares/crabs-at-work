// US dollars per million tokens, from https://platform.claude.com/docs/en/about-claude/pricing (read 2026-12-28).
// [uncached input, output, cache write 5m, cache write 1h, cache read]
export type Rate = readonly [number, number, number, number, number]
export type Price = { rate: Rate; fast?: number; over?: number; long?: Rate }

const FABLE_5_2: Price = { rate: [8, 40, 10, 16, 0.2], fast: 2 }
const FABLE_5_1: Price = { rate: [10, 50, 12.5, 20, 0.25] }
const FABLE_5: Price = { rate: [10, 50, 12.5, 20, 1] }
const OPUS_5_5: Price = { rate: [4, 20, 5, 8, 0.2], fast: 2 }
const OPUS_4_5: Price = { rate: [5, 25, 6.25, 10, 0.5] }
const OPUS_4: Price = { rate: [15, 75, 18.75, 30, 1.5] }
const SONNET_5_5: Price = { rate: [2, 10, 2.5, 4, 0.1] }
const SONNET_4: Price = { rate: [3, 15, 3.75, 6, 0.3] }

export const PRICES: Readonly<Record<string, Price>> = {
  'claude-fable-5-2': FABLE_5_2, 'claude-mythos-5-2': FABLE_5_2,
  'claude-fable-5-1': FABLE_5_1, 'claude-mythos-5-1': FABLE_5_1,
  'claude-fable-5': FABLE_5, 'claude-mythos-5': FABLE_5,
  'claude-opus-5-6': OPUS_5_5, 'claude-opus-5-5': OPUS_5_5,
  'claude-opus-5': { rate: [5, 25, 6.25, 10, 0.5], fast: 2 },
  'claude-opus-4-8': OPUS_4_5, 'claude-opus-4-7': OPUS_4_5, 'claude-opus-4-6': OPUS_4_5, 'claude-opus-4-5': OPUS_4_5,
  'claude-opus-4-1': OPUS_4, 'claude-opus-4': OPUS_4,
  'claude-sonnet-5-6': SONNET_5_5, 'claude-sonnet-5-5': SONNET_5_5,
  'claude-sonnet-5': { rate: [2, 10, 2.5, 4, 0.2] },
  'claude-sonnet-4-6': SONNET_4, 'claude-sonnet-4-5': SONNET_4, 'claude-sonnet-4': SONNET_4,
  // The whole request goes at the long rate once its prompt (cache reads and writes included) is over the line.
  'claude-haiku-5-5': { rate: [0.1, 0.5, 0.125, 0.2, 0.01], over: 100_000, long: [0.5, 2.5, 0.625, 1, 0.05] },
  'claude-haiku-4-5': { rate: [1, 5, 1.25, 2, 0.1] },
}

/** What may follow a known id: `-0`, a date, a Bedrock version, `[1m]`. Never another version number. */
const TAIL = /^(-0)?([-@]\d{8})?(-v\d+(:\d+)?)?(\[[^\]]*\])?$/
const KEYS = Object.keys(PRICES).sort((a, b) => b.length - a.length)

/** The price of a model id, or undefined for one not in the table: never a guess from a neighbour. */
export const priceOf = (model: string): Price | undefined => {
  const at = model.indexOf('claude-')
  if (at < 0) return undefined
  const id = model.slice(at)
  const key = KEYS.find(k => id.startsWith(k) && TAIL.test(id.slice(k.length)))
  return key === undefined ? undefined : PRICES[key]
}

/** One API response's usage, as `turn.step` gives it (flat lifetimes) or as a transcript line holds it (nested). */
export type Usage = {
  input_tokens?: number | null
  output_tokens?: number | null
  cache_read_input_tokens?: number | null
  cache_creation_input_tokens?: number | null
  ephemeral_1h_input_tokens?: number | null
  cache_creation?: { ephemeral_1h_input_tokens?: number | null } | null
  server_tool_use?: { web_search_requests?: number | null } | null
  speed?: string | null
  inference_geo?: string | null
}

const count = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : 0)

/** US dollars one response would cost at API list price; undefined for a model with no known price. Call it per response, not on a sum. */
export const costOf = (usage: Usage, model: string): number | undefined => {
  const price = priceOf(model)
  if (!price) return undefined
  const input = count(usage.input_tokens)
  const read = count(usage.cache_read_input_tokens)
  const wrote = count(usage.cache_creation_input_tokens)
  // Writes that do not say how long they live go at the five-minute rate, as the engine has it.
  const hour = Math.min(wrote, count(usage.ephemeral_1h_input_tokens ?? usage.cache_creation?.ephemeral_1h_input_tokens))
  const isLong = price.over !== undefined && input + read + wrote > price.over
  const [i, o, w5, w1, r] = isLong && price.long ? price.long : price.rate
  const tokens = (input * i + count(usage.output_tokens) * o + (wrote - hour) * w5 + hour * w1 + read * r) / 1e6
  const times = (usage.speed === 'fast' ? (price.fast ?? 1) : 1) * (usage.inference_geo === 'us' ? 1.1 : 1)
  return tokens * times + count(usage.server_tool_use?.web_search_requests) * 0.01
}

/** A transcript's replies, one a message id: the last line of it, as one message is written over several. */
export type Tally = Map<string, { usage: Usage; model: string }>

export const tally = (last: Tally, text: string): void => {
  for (const line of text.split('\n')) {
    if (!line.includes('"usage"')) continue
    try {
      const { type, message } = JSON.parse(line)
      if (type === 'assistant' && message?.usage && message.model !== '<synthetic>') last.set(message.id, { usage: message.usage, model: message.model })
    } catch {
      // A line still being written.
    }
  }
}

export const priceOfTally = (last: Tally): { usd: number; hasUnknown: boolean; tokens: number } => {
  let usd = 0
  let tokens = 0
  let hasUnknown = false
  for (const { usage, model } of last.values()) {
    const cost = costOf(usage, model)
    tokens += count(usage.input_tokens) + count(usage.output_tokens) + count(usage.cache_read_input_tokens) + count(usage.cache_creation_input_tokens)
    if (cost === undefined) hasUnknown = true
    else usd += cost
  }
  return { usd, hasUnknown, tokens }
}

/** Rough on purpose: it is an estimate. */
export const dollarsOf = (usd: number): string =>
  usd <= 0 ? '' : usd < 0.01 ? '<$0.01' : usd < 10 ? `~$${usd.toFixed(2)}` : `~$${Math.round(usd)}`
