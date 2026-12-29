// The timeline's pictures, as SVG text: no `$`, so tests and previews can draw them.
// The pixel bar, its pill and the crabs follow savvy-progress (MIT, see THIRD-PARTY.md).
//
// The desktop app builds a new picture whenever one character of its source or alt differs,
// and repaints one that moves by itself without end: both made scrolling stutter. So a picture
// here is small, never carries the time, and only shows what changes now and then. What moves is
// a round of still frames (frames.tsx); words and clocks are the app's own text (clock.tsx).
import type { Agent, Board } from '../types'
import { type Health, type Kind, MINUTE, spansOf, healthOf } from './core'
import { CRAB_BOX, crab } from './crab'

const FONT = `font-family="'Segoe UI',system-ui,-apple-system,sans-serif"`
const CELL = 3

export type Look = 'live' | 'ok' | 'warn' | 'bad' | 'off'
export const LOOKS: Record<Health, Look> = {
  working: 'live', waiting: 'live', running: 'live', quiet: 'warn', stuck: 'bad', failed: 'bad', done: 'ok', stopped: 'off',
}

// A picture cannot see the app's theme, so it carries its own light and dark inks.
const INKS = {
  light: { live: '#6a64d8', ok: '#2c8557', warn: '#97640c', bad: '#c73a4a', off: '#8a8a85', k: '#e6e5e1', pt: '#fff' },
  dark: { live: '#8f8cf4', ok: '#5fbf8f', warn: '#e6b04e', bad: '#f26d7a', off: '#7d7d79', k: '#30302f', pt: '#17161f' },
}
const style = (used: (keyof typeof INKS.light)[]): string => {
  const rules = (inks: typeof INKS.light) => used.map(k => `.${k}{fill:${inks[k]}${k === 'k' || k === 'pt' ? '' : `;stroke:${inks[k]};stroke-width:0`}}`).join('')
  return `<style>${rules(INKS.light)}@media (prefers-color-scheme:dark){${rules(INKS.dark)}}.d{fill:none;stroke-width:2}</style>`
}

const xml = (s: string): string => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const n = (x: number): string => String(Math.round(x * 10) / 10)

// Close enough to the interface font's widths to know where words must be cut.
const wide = (c: string): number => (c.charCodeAt(0) > 0x2e80 ? 1 : /[\s.,:;'|!il1jtfr()[\]/-]/.test(c) ? 0.34 : /[A-Zmw@%]/.test(c) ? 0.72 : 0.56)
export const widthOf = (s: string, size: number): number => [...s].reduce((sum, c) => sum + wide(c) * size, 0)
const cut = (s: string, size: number, room: number): string => {
  if (widthOf(s, size) <= room) return s
  let out = ''
  for (const c of s) {
    if (widthOf(`${out}${c}…`, size) > room) break
    out += c
  }
  return `${out.trimEnd()}…`
}

/** Where its place turns out narrower than thought, a picture is squeezed sideways, never shrunk. */
const page = (w: number, h: number, body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">${body}</svg>`

/** Remembers what it drew for the last few hundred different askings: most of a redraw is what was there before. */
const remembered = <A extends (string | number | boolean | null)[]>(draw: (...args: A) => string, most = 400): ((...args: A) => string) => {
  const drawn = new Map<string, string>()
  return (...args) => {
    const key = args.join('|')
    let out = drawn.get(key)
    if (out === undefined) {
      out = draw(...args)
      if (drawn.size >= most) drawn.delete(drawn.keys().next().value!)
      drawn.set(key, out)
    }
    return out
  }
}

/** The same noise every time, so the pixels stay put. */
const noise = (x: number, y: number): number => {
  const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453
  return s - Math.floor(s)
}
/** Frames in one round of the twinkle, and how bright a pixel is in each. */
export const TWINKLE = 4
const GLOW = [1, 0.68, 0.35, 0.68]
/** The dots in one colour; with a `frame` they glow by turns. */
const field = (look: Look, move: string, cols: number, rows: number, densityAt: (col: number) => number, frame: number | null): string =>
  frame === null
    ? `<path class="d ${look}" transform="${move}" d="${dots(cols, rows, densityAt)}"/>`
    : GLOW.map((_, group) => {
      const d = dots(cols, rows, densityAt, group)
      const glow = GLOW[(group + frame) % TWINKLE]!
      return d ? `<path class="d ${look}" transform="${move}"${glow < 1 ? ` opacity="${glow}"` : ''} d="${d}"/>` : ''
    }).join('')
/** Each row is one dashed line, two pixels thick: far less text than a square for every dot. */
const dots = (cols: number, rows: number, densityAt: (col: number) => number, group = -1): string => {
  let d = ''
  for (let r = 0; r < rows; r++) {
    let end = -1
    for (let c = 0; c < cols; c++) {
      if (noise(c, r) >= densityAt(c) || (group >= 0 && Math.floor(noise(c + 91, r) * TWINKLE) !== group)) continue
      d += end < 0 ? `M${c * CELL} ${r * CELL + 1}h2` : `m${c * CELL - end} 0h2`
      end = c * CELL + 2
    }
  }
  return d
}

// ---- The bar: how far a workflow is

export const BAR_H = 17

/** `value` is the share done and `ahead` the share handed out; the pill rides at the head of what is done. */
export const barSvg = remembered((W: number, value: number, ahead: number, pill: string, look: Look, frame: number | null): string => {
  const cols = Math.floor((W - 2) / CELL)
  const pillW = Math.min(W, 20 + widthOf(pill, 11.5))
  const filled = Math.floor(value * cols)
  const handed = Math.floor(Math.min(1, value + ahead) * cols)
  const pillX = Math.max(0, Math.min(W - pillW, value * W - pillW))
  const density = (c: number) => (c < filled ? 0.4 + 0.58 * (c / Math.max(1, filled)) ** 1.2 : c < handed ? 0.16 : 0)
  return page(W, BAR_H,
    `${style([...new Set(['k', 'pt', look] as const)])}<clipPath id="c"><rect width="${W}" height="${BAR_H}" rx="8.5"/></clipPath><rect class="k" width="${W}" height="${BAR_H}" rx="8.5"/>` +
    `<g clip-path="url(#c)">${field(look, 'translate(1.5,1.5)', cols, 5, density, frame)}</g><rect x="${n(pillX)}" width="${n(pillW)}" height="${BAR_H}" rx="8.5" class="${look}"/>` +
    `<text x="${n(pillX + pillW / 2)}" y="12.6" class="pt" font-size="11.5" font-weight="600" text-anchor="middle" ${FONT}>${xml(cut(pill, 11.5, pillW - 14))}</text>`)
}, 40)

export const TRACK_H = 11

/** One phase: filled by the share of its agents that are done, faint where they are still at it. */
export const phaseSvg = remembered((W: number, share: number, look: Look, isEmpty: boolean, frame: number | null): string => {
  const cols = Math.floor((W - 1) / CELL)
  const full = Math.round(cols * share)
  return page(W, TRACK_H, `${style(['k', look])}<rect class="k" width="${W}" height="${TRACK_H}" rx="3"/>${isEmpty ? '' : field(look, 'translate(1,1.5)', cols, 3, c => (c < full ? 0.9 : 0.16), frame)}`)
})

// ---- A life in pixels: thick where it worked, thin where it thought, all colour where it went silent

const WINDOW_STEPS = [0.5, 1, 2, 5, 10, 20, 30, 60, 120, 240].map(m => m * MINUTE)

/** A window over these lives whose end moves on in strides, so what is over keeps its picture meanwhile. */
export const windowOf = (starts: number[], now: number): { from: number; to: number } => {
  const from = Math.min(now, ...starts)
  const span = Math.max(MINUTE, now - from)
  const stride = WINDOW_STEPS.find(s => s >= span / 40) ?? 480 * MINUTE
  return { from, to: from + Math.ceil(span / stride) * stride }
}

const TILE = 32
const tile = remembered((id: string, density: number, look: Look, frame: number | null): string =>
  `<pattern id="${id}" width="${TILE * CELL}" height="${TRACK_H}" patternUnits="userSpaceOnUse">${field(look, 'translate(1,1.5)', TILE, 3, () => density, frame)}</pattern>`)

/** All a track's picture is made of: its colours, where it starts, and its stretches as `w12 i3 t5`, in dots. */
export type Track = [width: number, look: Look, tail: Look | '', isOver: boolean, first: number, stretches: string]

export const trackOf = (W: number, a: Agent, from: number, to: number, now: number): Track => {
  // It grows a few pixels at a time, so that most of the time it is the same picture.
  const step = Math.max(20_000, (to - from) / 60)
  const at = Math.floor(now / step) * step
  const health = healthOf(a, now)
  const isTrouble = health === 'quiet' || health === 'stuck'
  const look = isTrouble ? 'live' : LOOKS[health]
  // Not where it was last heard: every call it makes would then be a new picture.
  const life = spansOf(a, isTrouble ? now : Math.max(at, a.startedAt))
  const tail = isTrouble ? life.tail : null
  const cols = Math.floor((W - 1) / CELL)
  const size = Math.max(1, to - from) / cols
  // However short, a life shows as a few pixels.
  const first = Math.max(0, Math.min(cols - 2, Math.floor((life.from - from) / size)))
  const last = Math.min(cols - 1, Math.max(first + 1, Math.ceil((life.to - from) / size) - 1))
  // Work that went on until a moment ago reaches the end: else the next call would redraw it.
  const edge = life.work[life.work.length - 1]
  if (a.status === 'running' && !tail && edge && edge[1] >= life.to - step) life.work[life.work.length - 1] = [edge[0], life.to]
  const kindAt = (c: number): string => {
    const start = from + c * size
    if (tail && start + size > tail[0]) return 't'
    return life.work.some(([x, y]) => x <= start + size && y >= start) ? 'w' : 'i'
  }
  const stretches: string[] = []
  for (let c = first; c <= last;) {
    const kind = kindAt(c)
    let end = c + 1
    while (end <= last && kindAt(end) === kind) end++
    stretches.push(`${kind}${end - c}`)
    c = end
  }
  return [W, look, tail ? LOOKS[health] : '', a.status !== 'running', first, stretches.join(' ')]
}

export const trackSvg = remembered((W: number, look: Look, tail: Look | '', isOver: boolean, first: number, stretches: string, frame: number | null): string => {
  let c = first
  const body = stretches.split(' ').map(x => {
    const cols = Number(x.slice(1))
    const rect = `<rect x="${c * CELL + 1}" width="${cols * CELL}" height="${TRACK_H}" fill="url(#${x[0]})"/>`
    c += cols
    return rect
  }).join('')
  return page(W, TRACK_H,
    `${style([...new Set(['k', look, ...(tail ? [tail] : [])] as const)])}${tile('w', 0.92, look, frame)}${tile('i', 0.24, look, frame)}${tail ? tile('t', 1, tail, frame) : ''}` +
    `<rect class="k" width="${W}" height="${TRACK_H}" rx="3"/><g${isOver ? ' opacity=".75"' : ''}>${body}</g>`)
})

/** A few pixels for the key. */
export const swatchSvg = (density: number, look: Look): string => page(18, TRACK_H, `${style([look])}<path class="d ${look}" transform="translate(0,1.5)" d="${dots(6, 3, () => density)}"/>`)

// ---- The crabs

const COSTUME: Record<Kind, string> = {
  thinking: 'fable', reading: 'heavy', command: 'careful', editing: 'medium', browsing: 'explore', done: 'light', waiting: 'other', other: 'other',
}
export const CRAB_W = 26
export const CRAB_H = 24
export const crabSvg = remembered((kind: Kind, isAsleep: boolean, frame: number | null): string => page(CRAB_W, CRAB_H, crab(0, 0, COSTUME[kind], isAsleep, CRAB_W / CRAB_BOX, frame)))

// ---- Any of them by name: a moving one is drawn where it moves (frames.tsx), from these few facts

export type Drawing =
  | { draw: 'bar'; facts: [width: number, value: number, ahead: number, pill: string, look: Look] }
  | { draw: 'phase'; facts: [width: number, share: number, look: Look, isEmpty: boolean] }
  | { draw: 'track'; facts: Track }
  | { draw: 'crab'; facts: [kind: Kind, isAsleep: boolean] }

/** One frame of it, or with null the picture standing still. */
export const drawn = (x: Drawing, frame: number | null): string =>
  x.draw === 'bar' ? barSvg(...x.facts, frame) : x.draw === 'phase' ? phaseSvg(...x.facts, frame) : x.draw === 'track' ? trackSvg(...x.facts, frame) : crabSvg(...x.facts, frame)

export const isLiveBoard = (b: Board): boolean =>
  b.main.isWorking || [...b.runs, ...b.agents, ...b.tasks].some(x => x.status === 'running')
