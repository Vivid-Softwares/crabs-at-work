// How full this chat is and how much of the account's limits is used. No `$` here, so tests can hold it.
import type { Fill, Limit } from '../types'
import { MINUTE, span, tokensOf } from './core'
import type { News } from './news'

const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
/** From here on a meter is amber, and then red. */
const HIGH = 75
const FULL = 90
/** A chat that fills up is made shorter by itself, so that is never red. */
const CONTEXT_HIGH = 80
/** Each limit is told of at these, once. */
const TOLD_AT = [80, 95]
/** The same window, though its end is given a little differently each time. */
const SAME_MS = 10 * MINUTE

const NAMES: Record<string, string> = { five_hour: '5-hour limit', seven_day: 'Weekly limit', spend_limit: 'Spend limit' }
const ORDER = Object.keys(NAMES)
const placeOf = (kind: string) => (ORDER.includes(kind) ? ORDER.indexOf(kind) : ORDER.length)
export const nameOfLimit = (kind: string): string => {
  const words = kind.replace(/_/g, ' ').trim()
  return NAMES[kind] ?? `${words.charAt(0).toUpperCase()}${words.slice(1)}`
}

/** The engine's own figures, to the whole percent and minute: a change too small to be read draws nothing afresh. */
export const limitsFrom = (raw: unknown): Limit[] =>
  (Array.isArray(raw) ? raw : [])
    .flatMap((x: { kind?: unknown; percentUsed?: unknown; resetsAt?: unknown } | null): Limit[] => {
      if (typeof x?.kind !== 'string' || x.kind === '' || typeof x.percentUsed !== 'number' || !Number.isFinite(x.percentUsed)) return []
      const at = typeof x.resetsAt === 'string' ? Date.parse(x.resetsAt) : NaN
      return [{ kind: x.kind, percent: Math.max(0, Math.floor(x.percentUsed)), resetsAt: Number.isFinite(at) ? Math.round(at / MINUTE) * MINUTE : 0 }]
    })
    .sort((x, y) => placeOf(x.kind) - placeOf(y.kind))

export const fillFrom = (raw: unknown): Fill | null => {
  const { tokens, window, percent } = (raw ?? {}) as { tokens?: unknown; window?: unknown; percent?: unknown }
  return typeof tokens === 'number' && typeof window === 'number' && typeof percent === 'number' && window > 0 ? { tokens, window, percent: Math.round(percent) } : null
}

/** What one chat keeps for the others: each hears of the limits only when Claude answers in it. */
export type Kept = { v: 1; at: number; limits: Limit[] }
export const isKept = (x: unknown): x is Kept => {
  const k = x as Kept | null
  return typeof k === 'object' && k !== null && k.v === 1 && typeof k.at === 'number' && Array.isArray(k.limits)
    && k.limits.every(l => typeof l?.kind === 'string' && typeof l.percent === 'number' && typeof l.resetsAt === 'number')
}
/**
 * What was kept, brought up to date with what this chat was told. That comes with a reply, but may be passed
 * on long after it, so of one window the higher figure is the newer, and a window that is over tells nothing.
 * `isNew`: it has just changed, which is all there is to go by without an end.
 */
export const joinLimits = (kept: Limit[], own: Limit[], now: number, isNew: boolean): Limit[] => {
  const next = new Map(kept.map(l => [l.kind, l]))
  for (const l of own) {
    const old = next.get(l.kind)
    if (old === undefined) next.set(l.kind, l)
    else if (l.resetsAt === 0) isNew && next.set(l.kind, l)
    else if (Math.abs(l.resetsAt - old.resetsAt) <= SAME_MS) next.set(l.kind, l.percent > old.percent ? l : old)
    // Of two that both still run, the other is some other account's.
    else if (l.resetsAt > old.resetsAt || !isOver(l, now)) next.set(l.kind, l)
  }
  return [...next.values()].sort((x, y) => placeOf(x.kind) - placeOf(y.kind))
}
const isOver = (l: Limit, now: number) => l.resetsAt > 0 && l.resetsAt <= now
/** A figure from so long ago says nothing any more. */
export const stillTold = (k: Kept, now: number): Limit[] => k.limits.filter(l => (l.resetsAt > 0 ? l.resetsAt : k.at) > now - DAY)

/** `in 2h 10m`, `in 3d 4h`. */
export const untilOf = (exact: number): string => {
  const ms = Math.round(exact / MINUTE) * MINUTE
  if (ms < MINUTE) return 'in under 1m'
  if (ms < DAY) return `in ${span(ms)}`
  const hours = Math.floor((ms % DAY) / HOUR)
  return `in ${Math.floor(ms / DAY)}d${hours > 0 ? ` ${hours}h` : ''}`
}

export type Meter = { key: string; label: string; percent: number; note: string; tone: 'suggestion' | 'warning' | 'error' }
/** `5-hour`, `Weekly`. */
export const shortOf = (m: Meter): string => m.label.replace(/ limit$/, '')
/** One for each thing that fills up; what is not known has none. */
export const metersOf = (fill: Fill | null, limits: Limit[], now: number): Meter[] => [
  ...(fill ? [{ key: 'context', label: 'Context', percent: fill.percent, note: `${tokensOf(fill.tokens)} of ${tokensOf(fill.window).replace('.0M', 'M')}`, tone: fill.percent >= CONTEXT_HIGH ? 'warning' as const : 'suggestion' as const }] : []),
  ...limits.map((l): Meter => {
    // Nobody has said yet how the new one stands; it began at nothing.
    const percent = isOver(l, now) ? 0 : l.percent
    return {
      key: l.kind, label: nameOfLimit(l.kind), percent, tone: percent >= FULL ? 'error' : percent >= HIGH ? 'warning' : 'suggestion',
      note: isOver(l, now) ? 'has reset' : l.resetsAt > 0 ? `resets ${untilOf(l.resetsAt - now)}` : '',
    }
  }),
]

/** The limit nearest its end, once it is nearly used up, in words for less and less room; none before that. */
export const nearlyOut = (limits: Limit[], now: number): string[] => {
  const top = metersOf(null, limits, now).filter(m => m.percent >= FULL).sort((x, y) => y.percent - x.percent)[0]
  return top ? [`${top.label} ${top.percent}% used${top.note ? `, ${top.note}` : ''}`, `${top.label} ${top.percent}%`, `${shortOf(top)} ${top.percent}%`] : []
}

/** Which of `TOLD_AT` was told of each limit, and of which window. */
export type Told = Record<string, { at: number; resetsAt: number }>
export const isTold = (x: unknown): x is Told =>
  typeof x === 'object' && x !== null && !Array.isArray(x) && Object.values(x).every(t => typeof t?.at === 'number' && typeof t.resetsAt === 'number')

/** What is new about the limits. Told once for each step of each window, whichever chat hears of it first. */
export const limitNewsOf = (told: Told, limits: Limit[], now: number): { told: Told; news: News[] } => {
  const next: Told = { ...told }
  const news: News[] = []
  for (const l of limits) {
    // An old window says nothing of what was told of the present one.
    if (isOver(l, now)) continue
    const old = told[l.kind]
    // One without an end to go by is a new one once it has fallen well below the first step.
    const isSame = old !== undefined && Math.abs(old.resetsAt - l.resetsAt) <= SAME_MS && (l.resetsAt > 0 || l.percent >= TOLD_AT[0]! - 20)
    if (!isSame) delete next[l.kind]
    const step = TOLD_AT.filter(p => l.percent >= p).pop()
    if (step === undefined || (isSame && old.at >= step)) continue
    next[l.kind] = { at: step, resetsAt: l.resetsAt }
    news.push({ kind: 'limit', key: `limit-${l.kind}`, title: `${nameOfLimit(l.kind)} ${l.percent}% used`, text: l.resetsAt > 0 ? `It resets ${untilOf(l.resetsAt - now)}.` : 'Claude stops answering once it is used up.' })
  }
  return { told: next, news }
}
