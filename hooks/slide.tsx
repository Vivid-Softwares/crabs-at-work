// What opens and shuts: the rows under the line, and the folds of the panel. Only this small spacer
// is drawn at every step: the rows themselves, with their buttons and moving pictures, are drawn once
// and uncovered by it.
//
// They hang in a box that shows no more than its own height, and take up none of it themselves (a
// margin as large as they are, the other way). So that box is as tall as this spacer makes it.
//
// The app gives a part it has just added one line and nothing in it until it has drawn. Added only
// when Less is pressed, it would snap the rows shut for that moment. So it waits, open and out of
// sight, for as long as the rows are open, and Less only turns it round.
import type { ClientModule, ClientSurface } from 'claude-code'

/** `name`: which of them. `to`: 1 opens, 0 shuts. `lines`: how tall the rows are. `isMoving`: false where the rows already stand as `to` says. */
export type SlideProps = { name: string; to: 0 | 1; lines: number; isMoving: boolean }
/** One way of it, open or shut: from how far open it set out, and how many steps ago. */
type Way = { from: number; to: 0 | 1; step: number; steps: number; isOver: boolean; lines: number } & Shown
/**
 * Whether the last step is on screen yet. The app draws a part once for a step, and once more where
 * that made it a line taller or less: `needs`. On a computer that lags the next step waits for it,
 * `ticks` long, and then makes up for them; two at once, and the app takes the part for one that
 * never settles.
 */
type Shown = { draws: number; needs: number; ticks: number }
const MOST_TICKS = 4

// Kept here and not as the part's state: setting that while drawing asks for one more drawing, and
// the app gives up on a part that draws itself again a few times with nothing else happening.
const ways = new WeakMap<object, Way>()

const STEP_MS = 16
/** What comes is there to be looked at, what goes is only in the way: so it shuts a third faster. */
const OPEN_STEPS = 15
const SHUT_STEPS = 10
const stepsOf = (from: number, to: 0 | 1) => Math.max(3, Math.round((to === 1 ? OPEN_STEPS : SHUT_STEPS) * Math.abs(to - from)))

/** Quick at once, then it settles: the curve cubic-bezier(0.23, 1, 0.32, 1), found by halving. */
const eased = (x: number): number => {
  if (x <= 0 || x >= 1) return Math.min(1, Math.max(0, x))
  const along = (t: number, a: number, b: number) => 3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t ** 2 * b + t ** 3
  let from = 0
  let to = 1
  for (let i = 0; i < 20; i++) {
    const mid = (from + to) / 2
    if (along(mid, 0.23, 0.32) < x) from = mid
    else to = mid
  }
  return along(from, 1, 1)
}
const openAt = (s: Way) => (s.isOver ? s.to : s.from + (s.to - s.from) * eased(s.step / s.steps))

const heightOf = (lines: number, open: number) => 1 + lines * open

/** Steps until it is there, says so once, and then rests: no timer runs while nothing moves. */
const run = (surface: ClientSurface<number>, name: string): void => {
  const rest = surface.every(STEP_MS, () => {
    const at = ways.get(surface)
    if (at === undefined || at.isOver) return rest()
    if (++at.ticks < MOST_TICKS && at.draws < at.needs) return
    if (at.step < at.steps && !surface.isMotionReduced) {
      const before = heightOf(at.lines, openAt(at))
      at.step = Math.min(at.steps, at.step + at.ticks)
      Object.assign(at, { draws: 0, ticks: 0, needs: Math.floor(heightOf(at.lines, openAt(at))) === Math.floor(before) ? 1 : 2 } satisfies Shown)
      return surface.setState((surface.state ?? 0) + 1)
    }
    rest()
    at.isOver = true
    surface.post({ slid: at.to, name })
  })
}

const Slide: ClientModule<SlideProps, number> = (props, surface) => {
  const { Box } = surface.elements
  let way = ways.get(surface)
  if (way === undefined || way.to !== props.to) {
    // Turned round: from where it stands, or on its way, and then in the time that is left of the way.
    const from = way ? openAt(way) : props.isMoving ? 1 - props.to : props.to
    const isResting = way === undefined || way.isOver
    way = { from, to: props.to, step: 0, steps: stepsOf(from, props.to), isOver: way === undefined && !props.isMoving, lines: props.lines, draws: 0, needs: 1, ticks: 0 }
    ways.set(surface, way)
    if (isResting && !way.isOver) run(surface, props.name)
  } else if (way.lines !== props.lines) {
    // What it uncovers has grown or shrunk on the way.
    Object.assign(way, { lines: props.lines, draws: 0, needs: 2 })
  }
  way.draws++
  const open = surface.isMotionReduced ? props.to : openAt(way)
  // The app gives a part like this one line at the least, so it counts from there.
  return <Box height={heightOf(props.lines, open)} flexShrink={0} />
}

export default Slide
