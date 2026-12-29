// The rows under the line, pulled open and shut. Only this small spacer is drawn at every step: the
// rows themselves, with their buttons and moving pictures, are drawn once and uncovered by it.
//
// They hang in a box that shows no more than its own height, and take up none of it themselves (a
// margin as large as they are, the other way). So that box is as tall as this spacer makes it.
import type { ClientModule } from 'claude-code'

/** `to`: 1 opens, 0 shuts. `lines`: how tall the rows are. */
export type SlideProps = { to: 0 | 1; lines: number }
type State = { from: number; to: 0 | 1; step: number; isTold: boolean }

const STEP_MS = 16
const STEPS = 14
/** Quick at first, then it settles. */
const eased = (x: number) => 1 - (1 - x) ** 3
const openAt = (s: State) => s.from + (s.to - s.from) * eased(s.step / STEPS)

const Slide: ClientModule<SlideProps, State> = (props, surface) => {
  const { Box } = surface.elements
  let state = surface.state
  if (state === undefined) {
    state = { from: 1 - props.to, to: props.to, step: 0, isTold: false }
    surface.setState(state)
    surface.every(STEP_MS, () => {
      const at = surface.state
      if (at === undefined || at.isTold) return
      if (at.step < STEPS && !surface.isMotionReduced) return surface.setState({ ...at, step: at.step + 1 })
      surface.post({ slid: at.to })
      surface.setState({ ...at, step: STEPS, isTold: true })
    })
  } else if (state.to !== props.to) {
    // Pressed again on the way: it turns round where it is.
    state = { from: openAt(state), to: props.to, step: 0, isTold: false }
    surface.setState(state)
  }
  const open = surface.isMotionReduced ? props.to : openAt(state)
  // The app gives a part like this one line at the least, so it counts from there.
  return <Box height={1 + props.lines * open} flexShrink={0} />
}

export default Slide
