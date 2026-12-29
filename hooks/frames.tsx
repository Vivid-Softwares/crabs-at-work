// Pixel motion the cheap way: every frame is a still picture that is loaded once, and a timer
// only changes which of them shows. Motion inside a picture makes the app repaint it for every
// screen refresh, and that is what made scrolling stutter.
//
// It is handed the few facts a picture is made of, not the pictures: the app draws no more than
// 100,000 characters of one pane, and a dozen agents' frames would be more than that.
import type { ClientModule, ElementConstructor, SvgProps } from 'claude-code'

import { type Drawing, drawn } from './svg'

export type FramesProps = { drawing: Drawing; frames: number; every: number; width: number; height: number; alt: string; isCentred: boolean }
type State = { at: number }

const Frames: ClientModule<FramesProps, State> = (props, surface) => {
  const { Box } = surface.elements
  // Listed only for the terminal's elements in the types, though the desktop app draws it here too.
  const Svg = 'Svg' as unknown as ElementConstructor<SvgProps>
  const state = surface.state ?? { at: 0 }
  if (surface.state === undefined) {
    surface.setState(state)
    surface.every(props.every, () => {
      if (!surface.isMotionReduced) surface.setState({ at: (surface.state?.at ?? 0) + 1 })
    })
  }
  const shown = surface.isMotionReduced ? 0 : state.at % props.frames
  return (
    <Box flexDirection="column" {...(props.isCentred ? { flexGrow: 1, justifyContent: 'center' as const } : {})}>
      {Array.from({ length: props.frames }, (_, n) => (
        <Box display={n === shown ? 'flex' : 'none'}>
          <Svg source={drawn(props.drawing, n)} alt={props.alt} width={props.width} height={props.height} />
        </Box>
      ))}
    </Box>
  )
}

export default Frames
