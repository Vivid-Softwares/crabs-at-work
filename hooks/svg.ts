// The timeline's pictures, as SVG text: no `$`, so tests and previews can draw them.
// The pixel bar, its pill and the crabs follow savvy-progress (MIT, see THIRD-PARTY.md).
//
// The desktop app builds a new picture whenever one character of its source or alt differs,
// and repaints one that moves by itself without end: both made scrolling stutter. So a picture
// here is small, never carries the time, and only shows what changes now and then. One that moves
// does it by itself, in whole steps (turns.ts): nothing runs for it in between. Words and clocks
// are the app's own text (clock.tsx).
import type { Agent, Board } from '../types'
import { type Health, type Kind, MINUTE, spansOf, healthOf } from './core'
import { CRAB_BOX, crab } from './crab'
import { turns } from './turns'

const FONT = `font-family="'Segoe UI',system-ui,-apple-system,sans-serif"`
const CELL = 3

export type Look = 'live' | 'ok' | 'warn' | 'bad' | 'off'
export const LOOKS: Record<Health, Look> = {
  working: 'live', asking: 'live', waiting: 'live', running: 'live', quiet: 'warn', stuck: 'bad', failed: 'bad', done: 'ok', stopped: 'off',
}

// A picture cannot see the app's theme, so it carries its own light and dark inks.
const INKS = {
  light: { chat: '#3f7fb8', live: '#6a64d8', ok: '#2c8557', warn: '#97640c', bad: '#c73a4a', off: '#8a8a85', k: '#e6e5e1', pt: '#fff' },
  dark: { chat: '#7db7e8', live: '#8f8cf4', ok: '#5fbf8f', warn: '#e6b04e', bad: '#f26d7a', off: '#7d7d79', k: '#30302f', pt: '#17161f' },
}
const style = (used: (keyof typeof INKS.light)[]): string => {
  const rules = (inks: typeof INKS.light) => used.map(k => `.${k}{fill:${inks[k]}${k === 'k' || k === 'pt' ? '' : `;stroke:${inks[k]};stroke-width:0`}}`).join('')
  return `<style>${rules(INKS.light)}@media (prefers-color-scheme:dark){${rules(INKS.dark)}}.d{fill:none;stroke-width:2}</style>`
}

const xml = (s: string): string => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const n = (x: number): string => String(Math.round(x * 10) / 10)

/** Where its place turns out narrower than thought, a picture is squeezed sideways, never shrunk. */
const page = (w: number, h: number, body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">${body}</svg>`

/** Remembers what it drew for the last few hundred different askings: most of a redraw is what was there before. */
const remembered = <A extends (string | number | boolean | null)[], T extends string | number = string>(draw: (...args: A) => T, most = 400): ((...args: A) => T) => {
  const drawn = new Map<string, T>()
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

// The interface font's widths, semibold and rounded up a little: words are cut only where they must be.
const WIDTHS: [RegExp, number][] = [
  [/[ijlI.,:;'|! ·]/, 0.28], [/[ftr()[\]]/, 0.36], [/[/"-]/, 0.42], [/[sczvxykJ?]/, 0.5], [/[ae$0-9–]/, 0.555],
  [/[a-ln-vx-zEFLSTPBKXYZR]/, 0.61], [/[ACDGHNUVOQ&~+w]/, 0.75], [/…/, 0.76], [/[mMW@%]/, 0.92],
]
const wide = remembered((c: string): number => (c.charCodeAt(0) > 0x2e80 ? 1 : WIDTHS.find(([of]) => of.test(c))?.[1] ?? 0.65), 1000)
export const widthOf = (s: string, size: number): number => [...s].reduce((sum, c) => sum + wide(c) * size, 0)
export const cut = (s: string, size: number, room: number): string => {
  if (widthOf(s, size) <= room) return s
  let out = ''
  for (const c of s) {
    if (widthOf(`${out}${c}…`, size) > room) break
    out += c
  }
  return `${out.trimEnd()}…`
}

/** The same noise every time, so the pixels stay put. */
const noise = (x: number, y: number): number => {
  const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453
  return s - Math.floor(s)
}
/** How bright a pixel is in each step of the twinkle. */
const GLOW = [1, 0.68, 0.35, 0.68]
const TWINKLE = GLOW.length
const TWINKLE_MS = 500
/** `values`, begun at the one with this number. */
const from = <T>(values: readonly T[], at: number): T[] => values.map((_, i) => values[(at + i) % values.length]!)
/** The dots in one colour; where it moves they glow by turns. */
const field = (look: Look, move: string, cols: number, rows: number, densityAt: (col: number) => number, moves: boolean): string =>
  !moves
    ? `<path class="d ${look}" transform="${move}" d="${dots(cols, rows, densityAt)}"/>`
    : GLOW.map((_, group) => {
      const d = dots(cols, rows, densityAt, group)
      return d ? `<path class="d ${look}" transform="${move}" d="${d}">${turns('opacity', from(GLOW, group), TWINKLE_MS)}</path>` : ''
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

export const BAR_H = 22

/** `value` is the share done and `ahead` the share handed out; the pill rides at the head of what is done. */
export const barSvg = remembered((W: number, value: number, ahead: number, pill: string, look: Look, moves: boolean): string => {
  const cols = Math.floor((W - 2) / CELL)
  const pillW = Math.min(W, 24 + widthOf(pill, 13))
  const filled = Math.floor(value * cols)
  const pillX = Math.max(0, Math.min(W - pillW, value * W - pillW))
  // On a short bar the pill would cover all that is at work: some of it always shows, and moves.
  const handed = Math.max(Math.floor(Math.min(1, value + ahead) * cols), ahead > 0 ? Math.ceil((pillX + pillW) / CELL) + 14 : 0)
  // No dots right behind the pill: they would peep out at its round ends.
  const isBehind = (c: number) => (c + 1) * CELL > pillX - 2 && c * CELL < pillX + pillW + 2
  const density = (c: number) => (isBehind(c) ? 0 : c < filled ? 0.4 + 0.58 * (c / Math.max(1, filled)) ** 1.2 : c < handed ? 0.16 : 0)
  return page(W, BAR_H,
    `${style([...new Set(['k', 'pt', look] as const)])}<clipPath id="c"><rect width="${W}" height="${BAR_H}" rx="11"/></clipPath><rect class="k" width="${W}" height="${BAR_H}" rx="11"/>` +
    `<g clip-path="url(#c)">${field(look, 'translate(1.5,1.5)', cols, Math.floor((BAR_H - 1) / CELL), density, moves)}</g><rect x="${n(pillX)}" width="${n(pillW)}" height="${BAR_H}" rx="11" class="${look}"/>` +
    `<text x="${n(pillX + pillW / 2)}" y="15.6" class="pt" font-size="13" font-weight="600" text-anchor="middle" ${FONT}>${xml(cut(pill, 13, pillW - 16))}</text>`)
}, 40)

/** Steps in one round of the busy bar. */
/** How bright a dot of the wave is in each step: it comes up at once and fades slowly, as a tail behind it. */
const WAVE = [1, 0.8, 0.55, 0.35, 0.2, 0.2, 0.35, 0.65]
const BUSY = WAVE.length
const WAVE_MS = 250
/** Work that cannot be measured: what it is at, and a wave of dots that runs on without end. It never stands for a share done. */
export const busySvg = remembered((W: number, pill: string, look: Look, moves: boolean): string => {
  const cols = Math.floor((W - 2) / CELL)
  const rows = Math.floor((BAR_H - 1) / CELL)
  const pillW = pill === '' ? 0 : Math.min(W, 24 + widthOf(pill, 13))
  const first = pillW === 0 ? 0 : Math.ceil((pillW + 2) / CELL)
  // Each step of the wave is two dots wide, and one step on in every frame.
  const waves = Array.from({ length: BUSY }, (_, step) => {
    const d = dots(cols, rows, c => (c < first || Math.floor(c / 2) % BUSY !== step ? 0 : 0.5))
    const glow = from(WAVE, (BUSY - step) % BUSY)
    return d ? `<path class="d ${look}" transform="translate(1.5,1.5)" opacity="${glow[0]}" d="${d}">${moves ? turns('opacity', glow, WAVE_MS) : ''}</path>` : ''
  }).join('')
  return page(W, BAR_H,
    `${style(['k', 'pt', look])}<clipPath id="c"><rect width="${W}" height="${BAR_H}" rx="11"/></clipPath><rect class="k" width="${W}" height="${BAR_H}" rx="11"/><g clip-path="url(#c)">${waves}</g>` +
    (pillW === 0 ? '' : `<rect width="${n(pillW)}" height="${BAR_H}" rx="11" class="${look}"/><text x="${n(pillW / 2)}" y="15.6" class="pt" font-size="13" font-weight="600" text-anchor="middle" ${FONT}>${xml(cut(pill, 13, pillW - 16))}</text>`))
}, 120)

export const TRACK_H = 11

/** One phase: filled by the share of its agents that are done, faint where they are still at it. */
export const phaseSvg = remembered((W: number, share: number, look: Look, isEmpty: boolean, moves: boolean): string => {
  const cols = Math.floor((W - 1) / CELL)
  const full = Math.round(cols * share)
  return page(W, TRACK_H, `${style(['k', look])}<rect class="k" width="${W}" height="${TRACK_H}" rx="3"/>${isEmpty ? '' : field(look, 'translate(1,1.5)', cols, 3, c => (c < full ? 0.9 : 0.16), moves)}`)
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
const tile = remembered((id: string, density: number, look: Look, moves: boolean): string =>
  `<pattern id="${id}" width="${TILE * CELL}" height="${TRACK_H}" patternUnits="userSpaceOnUse">${field(look, 'translate(1,1.5)', TILE, 3, () => density, moves)}</pattern>`)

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
  // The window is rounded up, and its end is called now: who still runs is drawn right up to it.
  const last = a.status === 'running' ? cols - 1 : Math.min(cols - 1, Math.max(first + 1, Math.ceil((life.to - from) / size) - 1))
  // Work that went on until a moment ago reaches the end: else the next call would redraw it.
  const edge = life.work[life.work.length - 1]
  if (a.status === 'running' && !tail && edge && edge[1] >= life.to - step) life.work[life.work.length - 1] = [edge[0], to]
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

export const trackSvg = remembered((W: number, look: Look, tail: Look | '', isOver: boolean, first: number, stretches: string, moves: boolean): string => {
  let c = first
  const body = stretches.split(' ').map(x => {
    const cols = Number(x.slice(1))
    const rect = `<rect x="${c * CELL + 1}" width="${cols * CELL}" height="${TRACK_H}" fill="url(#${x[0]})"/>`
    c += cols
    return rect
  }).join('')
  return page(W, TRACK_H,
    `${style([...new Set(['k', look, ...(tail ? [tail] : [])] as const)])}${tile('w', 0.92, look, moves)}${tile('i', 0.24, look, moves)}${tail ? tile('t', 1, tail, moves) : ''}` +
    `<rect class="k" width="${W}" height="${TRACK_H}" rx="3"/><g${isOver ? ' opacity=".75"' : ''}>${body}</g>`)
})

/** A few pixels for the key. */
/** Without density it is a stretch of the empty track. */
export const swatchSvg = (density: number, look: Look): string => density === 0 ? page(18, TRACK_H, `${style(['k'])}<rect class="k" width="18" height="${TRACK_H}" rx="3"/>`) : page(18, TRACK_H, `${style([look])}<path class="d ${look}" transform="translate(0,1.5)" d="${density < 0.5 ? 'M0 1h2M9 1h2M4 4h2M15 4h2M9 7h2M15 7h2' : dots(6, 3, () => density)}"/>`)

// ---- The crabs

const COSTUME: Record<Kind, string> = {
  thinking: 'fable', reading: 'heavy', command: 'careful', editing: 'medium', browsing: 'explore', done: 'light', waiting: 'other', other: 'other',
}
export const CRAB_W = 26
export const CRAB_H = 24
/** How far each is lifted, on the crab's own grid, so that hat and body together sit level with the words beside them. */
const LIFT: Record<string, number> = { other: 4, careful: 2, explore: 1 }
export const crabSvg = remembered((kind: Kind, isAsleep: boolean, moves: boolean): string => {
  const scale = CRAB_W / CRAB_BOX
  return page(CRAB_W, CRAB_H, crab(0, -(LIFT[COSTUME[kind]] ?? 0) * scale, COSTUME[kind], isAsleep, scale, moves))
})

/** A speech bubble the size of a crab: another chat. Its own colour, as none of the crabs and bars have; how it stands is said in words. */
export const chatSvg = remembered((): string => page(CRAB_W, CRAB_H,
  `${style(['chat', 'pt'])}<g shape-rendering="crispEdges"><path class="chat" d="M6 5h14v2h2v8h-2v2h-8v2h-2v2h-2v-4h-2v-2h-2v-8h2z"/><path class="pt" d="M8 10h2v2h-2zM12 10h2v2h-2zM16 10h2v2h-2z"/></g>`))

// ---- Any of them by name: a moving one is drawn where it moves (frames.tsx), from these few facts

export type Drawing =
  | { draw: 'bar'; facts: [width: number, value: number, ahead: number, pill: string, look: Look] }
  | { draw: 'busy'; facts: [width: number, pill: string, look: Look] }
  | { draw: 'phase'; facts: [width: number, share: number, look: Look, isEmpty: boolean] }
  | { draw: 'track'; facts: Track }
  | { draw: 'crab'; facts: [kind: Kind, isAsleep: boolean] }

/** The picture itself, moving or standing still. */
export const drawn = (x: Drawing, moves: boolean): string =>
  x.draw === 'bar' ? barSvg(...x.facts, moves) : x.draw === 'busy' ? busySvg(...x.facts, moves) : x.draw === 'phase' ? phaseSvg(...x.facts, moves) : x.draw === 'track' ? trackSvg(...x.facts, moves) : crabSvg(...x.facts, moves)

export const isLiveBoard = (b: Board): boolean =>
  b.main.isWorking || [...b.runs, ...b.agents, ...b.tasks].some(x => x.status === 'running')
