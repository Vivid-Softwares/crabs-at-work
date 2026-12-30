// A picture that moves by itself (turns.ts), so that nothing has to be drawn for each of its steps.
//
// The browser under the app holds such a picture while it is out of sight: another chat in front, the
// window behind another, the rows still sliding open. That costs nothing, but it does not always let
// go of it again. So it is drawn still at first, and from then on handed over anew every few seconds
// and whenever the window comes to the front, in the very step it is at (`onBeat`): nothing shows of
// that, and one that was held moves on.
//
// It is a part of its own as only here it is known whether the person asked for less motion. And it is
// handed the few facts the picture is made of, not the picture: the app draws no more than 100,000
// characters of one pane.
import type { ClientModule, ElementConstructor, SvgProps } from 'claude-code'

import { type Drawing, drawn } from './svg'
import { onBeat } from './turns'

export type FramesProps = { drawing: Drawing; width: number; height: number; alt: string; isCentred: boolean }

/** Longer than the rows take to slide open: until then some are out of sight. */
const SETTLED_MS = 400
const ANEW_MS = 4000

/** `at`: when it was last handed over, 0 while it is still. `source`: the picture that was. */
type Given = { at: number; source: string; isFocused: boolean }
/** Not the part's own state: to set that while drawing would draw it twice. */
const given = new WeakMap<object, Given>()

const Frames: ClientModule<FramesProps, number> = (props, surface) => {
  const { Box } = surface.elements
  const isFocused = surface.isWindowFocused
  let last = given.get(surface)
  if (last === undefined) {
    last = { at: 0, source: '', isFocused }
    given.set(surface, last)
    const mine = last
    const anew = () => {
      if (surface.isMotionReduced) return
      mine.at = Date.now()
      surface.setState((surface.state ?? 0) + 1)
    }
    const settled = surface.every(SETTLED_MS, () => {
      settled()
      anew()
      surface.every(ANEW_MS, anew)
    })
  }
  const moves = last.at > 0 && !surface.isMotionReduced
  const source = drawn(props.drawing, moves)
  // Another picture, or the window is back: from the step all others are at now.
  if (moves && (last.source !== source || (isFocused && !last.isFocused))) last.at = Date.now()
  last.source = source
  last.isFocused = isFocused
  // Listed only for the terminal's elements in the types, though the desktop app draws it here too.
  const Svg = 'Svg' as unknown as ElementConstructor<SvgProps>
  return (
    <Box flexDirection="column" {...(props.isCentred ? { flexGrow: 1, justifyContent: 'center' as const } : {})}>
      <Svg source={moves ? onBeat(source, last.at) : source} alt={props.alt} width={props.width} height={props.height} />
    </Box>
  )
}

export default Frames
