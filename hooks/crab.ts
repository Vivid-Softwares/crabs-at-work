// The pixel crabs of savvy-progress 1.2.1 (https://github.com/johnnyvizz/claude-kit),
// Copyright (c) 2026 johnnyvizz, MIT: see THIRD-PARTY.md. Changed here: which costume means what, and
// the motion is a round of still frames (see frames.tsx).
// Pixel Clawd from DockCrab (Clawdy): a 24×18 crab on a 30×28 grid, here one
// costume per kind of work. The body keeps the clay; the kind's color lives in the costume's accent.
const CLAY = '#D97757'
const INK = '#1F1E1D'

// `cls` puts a pixel in a named group: `bd` (the default) is the body and its
// costume, `la`/`lb` the leg pairs, anything else a prop with its own motion.
type Fill = (x: number, y: number, w: number, h: number, c: string, cls?: string) => void

/** Colour by colour, and pixels in a row as one piece: that keeps the picture small. */
const stamp = (f: Fill, x: number, y: number, rows: string[], map: Record<string, string>, cls?: string): void => {
  for (const [ch, colour] of Object.entries(map)) rows.forEach((row, dy) => {
    for (let from = row.indexOf(ch); from >= 0;) {
      let to = from
      while (row[to] === ch) to++
      f(x + from, y + dy, to - from, 1, colour, cls)
      from = row.indexOf(ch, to)
    }
  })
}

// `armCls` lets a raised claw travel with the prop it holds.
const crabBody = (f: Fill, armFront = 0, armCls?: string): void => {
  f(7, 10, 16, 12, CLAY)
  f(3, 14, 4, 4, CLAY)
  f(23, 14 + armFront, 4, 4, CLAY, armCls)
  f(9, 12, 2, 2, INK)
  f(19, 12, 2, 2, INK)
  f(7, 22, 2, 4, CLAY, 'la')
  f(17, 22, 2, 4, CLAY, 'la')
  f(11, 22, 2, 4, CLAY, 'lb')
  f(21, 22, 2, 4, CLAY, 'lb')
}

const COSTUMES: Record<string, (f: Fill, t: string) => void> = {
  // Fable: astronaut in a glass dome; floats instead of walking, the antenna and the star blink.
  fable: (f, t) => {
    crabBody(f)
    f(6, 7, 18, 1, '#E6E8EE'); f(5, 8, 1, 14, '#E6E8EE'); f(24, 8, 1, 14, '#E6E8EE'); f(6, 22, 18, 1, '#C9CCD2')
    f(6, 8, 18, 14, 'rgba(169,214,245,.32)'); f(8, 9, 2, 1, '#fff'); f(8, 10, 1, 2, '#fff')
    f(14, 4, 2, 3, '#C9CCD2'); f(14, 2, 2, 2, t, 'ant'); f(13, 18, 4, 2, t)
    f(27, 3, 1, 3, '#F5C542', 'star'); f(26, 4, 3, 1, '#F5C542', 'star')
  },
  // Heavy: detective with a deerstalker; the magnifier sweeps and glints.
  heavy: (f, t) => {
    crabBody(f, -4, 'it')
    stamp(f, 6, 3, ['......bbbbbb......', '....bbcbbcbbbb....', '...bbbbbbbbbbbb...', '..bcbbcbbcbbcbbb..', '.bbbbbbbbbbbbbbbb.', 'dddddddddddddddddd'], { b: '#7A4A26', c: '#A0703F', d: '#5A3519' })
    f(6, 9, 18, 1, t)
    stamp(f, 23, 1, ['.kkk.', 'k...k', 'k...k', 'k...k', '.kkk.'], { k: '#3A3A3C' }, 'it')
    f(24, 2, 3, 3, 'rgba(169,214,245,.7)', 'it'); f(25, 6, 1, 4, '#7A4A26', 'it'); f(24, 2, 1, 1, '#fff', 'gl')
  },
  // Careful: engineer in a hard hat; the wrench turns a bolt.
  careful: (f, t) => {
    crabBody(f)
    stamp(f, 6, 4, ['.....yyyyyyyy.....', '...yyyyyhhyyyyy...', '..yyyyyyhhyyyyyy..', '..yyyyyyhhyyyyyy..', '.yyyyyyyhhyyyyyyy.', 'dddddddddddddddddd'], { y: '#F5C542', h: '#FBE08A', d: '#C99A1E' })
    f(13, 5, 4, 2, t)
    stamp(f, 0, 10, ['.s.s', 'sss.', '.s..', '.s..'], { s: '#8E929A' }, 'it')
  },
  // Medium: chef, the toque traced from DockCrab's Sprites.chefHat; tosses the omelette.
  medium: (f, t) => {
    crabBody(f, -4, 'pan')
    stamp(f, 6, 0, ['........lll.......', '.......lllll......', '.wwwwgwwwwwwgwwwww', 'wwwwwwwwwwwwwwwwww', 'wwwwwwwwwwwwwwwwww', 'wwwwwgwwwwwggwwwww', '.wwwwgwwwwwggwwwww', '.dddbbbbbbbbbbbbb.', '.dddbbbbbbbbbbbbb.', '.dddbbbbbbbbbbbbb.'], { w: '#DAD6CA', l: '#E0DCD1', g: '#B7B2A4', b: t, d: '#B45F43' })
    f(22, 8, 7, 2, '#4A4A48', 'pan'); f(26, 10, 1, 1, '#4A4A48', 'pan'); f(24, 7, 3, 1, '#F5B731', 'egg')
  },
  // Light: racer in a helmet; runs at double pace, the checkered flag flutters.
  light: (f, t) => {
    crabBody(f, -4)
    stamp(f, 6, 5, ['....rrrrrrrrrr....', '..rrrrrrwwrrrrrr..', '.rrrrrrrwwrrrrrrr.', '.rrrrrrrwwrrrrrrr.', '.rrrrrrrwwrrrrrrr.', '.kkkkkkkkkkkkkkkkr'], { r: t, w: '#F8F6F1', k: INK })
    f(25, 1, 1, 9, '#8E929A')
    stamp(f, 26, 1, ['wkwk', 'kwkw', 'wkwk'], { w: '#F8F6F1', k: INK }, 'flag')
  },
  // Explore: pirate scouting the code; the cutlass fences.
  explore: f => {
    crabBody(f)
    stamp(f, 5, 3, ['.kk..............kk.', '.kkk....kkkk....kkk.', '..kkkkkkkwwkkkkkkk..', '..kkkkkkkkkkkkkkkk..', '.gggggggggggggggggg.'], { k: '#55514C', w: '#F8F6F1', g: '#F5C542' })
    f(7, 11, 11, 1, INK); f(18, 11, 4, 3, INK)
    f(27, 6, 1, 9, '#C9CCD2', 'it'); f(26, 15, 3, 1, '#7A4A26', 'it')
  },
  other: f => crabBody(f),
}

const ACCENT: Record<string, string> = { fable: '#7F77DD', heavy: '#D85A30', careful: '#BA7517', medium: '#378ADD', light: '#1D9E75' }

/** The crab's drawing grid is this many units wide, props included. */
export const CRAB_BOX = 30

/** Frames in one round of a crab's motion. */
export const CRAB_FRAMES = 4

const at = (frame: number, ...values: number[]): number => values[frame % CRAB_FRAMES] ?? 0

/** Where a part of the crab stands in one frame: the walk, and what each costume does with its prop. */
const poseOf = (part: string, costume: string, frame: number): string => {
  const move = (x: number, y: number) => ` transform="translate(${x},${y})"`
  const turn = (deg: number, x: number, y: number) => ` transform="rotate(${deg} ${x} ${y})"`
  const blink = (isOff: boolean) => (isOff ? ' opacity=".15"' : '')
  switch (part) {
    case 'la': return costume === 'fable' ? '' : move(0, at(frame, -1, 0, -1, 0))
    case 'lb': return costume === 'fable' ? '' : move(0, at(frame, 0, -1, 0, -1))
    case 'bd': return costume === 'fable' ? '' : move(0, at(frame, 0, 1, 0, 1))
    case 'ant': return blink(frame >= 2)
    case 'star': return blink(frame % 2 === 1)
    case 'gl': return blink(frame < 2)
    case 'pan': return turn(at(frame, 0, -12, -12, 0), 22, 9.5)
    case 'egg': return at(frame, 0, 1, 1, 0) ? ` transform="translate(0,${at(frame, 0, -5, -3, 0)})"` : ''
    case 'flag': return frame % 2 ? ' transform="translate(26,2.5) skewY(-12) scale(.85,1) translate(-26,-2.5)"' : ''
    case 'it':
      return costume === 'heavy' ? move(at(frame, 0, -1, -2, -1), at(frame, 0, 1, 2, 1))
        : costume === 'careful' ? turn(at(frame, 0, -18, -35, -18), 4, 14)
        : turn(at(frame, 0, 12, 25, 12), 27.5, 16)
    default: return ''
  }
}

/** One frame of a crab; with no `frame` it stands still. */
export const crab = (x: number, y: number, costume: string, dim = false, scale = 1, frame: number | null = null): string => {
  const groups = new Map<string, { c: string; d: string }[]>([['bd', []]])
  const f: Fill = (cx, cy, w, h, c, cls = 'bd') => {
    if (!groups.has(cls)) groups.set(cls, [])
    const list = groups.get(cls)!
    const last = list[list.length - 1]
    const d = `M${cx} ${cy}h${w}v${h}h-${w}z`
    if (last?.c === c) last.d += d
    else list.push({ c, d })
  }
  const draw = COSTUMES[costume] ?? ((g: Fill) => crabBody(g))
  draw(f, ACCENT[costume] ?? '#888780')
  const pose = (part: string) => (frame === null ? '' : poseOf(part, costume, frame))
  const inked = (k: string) => (groups.get(k) ?? []).map(x => `<path fill="${x.c}" d="${x.d}"/>`).join('')
  const part = (k: string) => (pose(k) ? `<g${pose(k)}>${inked(k)}</g>` : inked(k))
  // What it wears and holds bobs with its body; the legs, drawn last, do not.
  const props = [...groups.keys()].filter(k => k !== 'bd' && k !== 'la' && k !== 'lb').map(part).join('')
  const lift = frame !== null && costume === 'fable' ? at(frame, 0, -1, -2, -1) : 0
  return `<g transform="translate(${x},${y + lift * scale}) scale(${scale})" opacity="${dim ? 0.45 : 1}" shape-rendering="crispEdges"><g${pose('bd')}>${inked('bd')}${props}</g>${part('la')}${part('lb')}</g>`
}
