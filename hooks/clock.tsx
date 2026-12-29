// A running clock, ticked where it is drawn: the band and the pane need not be drawn again for it.
// The way it stays right through a redraw follows flightdeck and GlitchDeck (MIT).
import type { ClientModule } from 'claude-code'

import { clock } from './core'

type Props = { elapsed: number; color: string; isBold: boolean }
type State = { base: number; ticks: number; given: number }

const Clock: ClientModule<Props, State> = (props, surface) => {
  const { Text } = surface.elements
  const state = surface.state ?? { base: props.elapsed, ticks: 0, given: props.elapsed }
  if (state.given !== props.elapsed) {
    state.given = props.elapsed
    state.base = props.elapsed
    state.ticks = 0
  }
  if (surface.state === undefined) {
    surface.setState(state)
    surface.every(1000, () => {
      state.ticks += 1
      surface.setState(state)
    })
  }
  return <Text tabular color={props.color} weight={props.isBold ? 'semibold' : 'regular'}>{clock(state.base + state.ticks * 1000)}</Text>
}

export default Clock
