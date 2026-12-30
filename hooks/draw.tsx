// What the band and the pane show. Everything is the app's own text and buttons, so rows bend to
// the room there is; only the crabs and the pixel tracks are pictures (see svg.ts for why).
import type { ClientProps, Color, ElementConstructor, Elements, RenderElement, SvgProps } from 'claude-code'

import type { Agent, Board, Detail, Fill, Limit, Motion, OpenTool, OtherChat, Run, Status, Step, Task, View } from '../types'
import {
  type Health, type Kind, type Segment, SLOTS, askersOf, byUrgency, callOf, clock, doingOf, healthOf, isQuestion, phaseNow, phasesOf, progressOf, segmentsOf, span,
  tokensOf, toolName, verbOf,
} from './core'
import { dollarsOf } from './cost'
import { type Meter, metersOf, nearlyOut, shortOf } from './limits'
import { aboutOf, leftOf } from './news'
import type { FramesProps } from './frames'
import type { SlideProps } from './slide'
import { BAR_H, CRAB_H, CRAB_W, type Drawing, chatSvg, cut, LOOKS, type Look, TRACK_H, drawn, swatchSvg, trackOf, widthOf, windowOf } from './svg'

/** `Svg` is missing in a terminal, `Client` in an editor and on a phone. */
export type Ui = Pick<Elements['desktop'], 'Box' | 'Text' | 'Button'> & {
  Svg?: ElementConstructor<SvgProps> | undefined
  Client?: ElementConstructor<ClientProps> | undefined
  /** False where moving pictures failed: they stand still then. */
  canMove?: boolean
  /** False where the sliding part failed: the rows are there or gone at once then. */
  canSlide?: boolean
  /** How often the app gave up on a sliding part: what comes after is a new one. */
  slideRound?: number
}
export type Actions = {
  openPane: () => unknown
  set: (change: Partial<View>) => unknown
  goTo: (chat: OtherChat) => unknown
  setAlerts: (isOn: boolean, hasSound: boolean) => unknown
  /** Opens what an agent did last, or shuts it. */
  turnAgent: (id: string) => unknown
  turnRun: (id: string) => unknown
  stop: (target: Target) => unknown
}

/**
 * Something that can be stopped: `id` on the board, `taskId` for the engine ('' while it is not known).
 * `turn` is an agent the chat itself waits for: only the chat's own reply can be stopped.
 */
export type Target = { id: string; taskId: string; kind: 'workflow' | 'agent' | 'turn' | 'task' | 'chat'; name: string; ask: string }

export const targetOfRun = (run: Run, agents: Agent[]): Target | null => {
  if (run.status !== 'running') return null
  const live = agents.filter(a => a.runId === run.id && a.status === 'running').length
  return { id: run.id, taskId: run.taskId, kind: 'workflow', name: run.name, ask: `Stop the whole workflow? ${live > 0 ? `${plural(live, 'agent')} will end now.` : 'It will end now.'}` }
}
export const targetOfAgent = (a: Agent): Target | null =>
  a.status !== 'running' ? null
  : a.isInline ? { id: a.id, taskId: a.id, kind: 'turn', name: a.name, ask: 'Claude is waiting for this agent, so this stops Claude’s reply too. Stop both?' }
  : { id: a.id, taskId: a.id, kind: 'agent', name: a.name, ask: a.runId ? 'Stop this agent? The workflow carries on without its answer.' : 'Stop this agent? It will end now.' }
export const targetOfTask = (t: Task): Target | null =>
  t.status === 'running' ? { id: t.id, taskId: t.id, kind: 'task', name: t.name, ask: 'Stop this program? It will end now.' } : null
export const targetOfChat = (c: OtherChat): Target | null =>
  c.state === 'working' && c.isRunning !== false ? { id: `chat:${c.id}`, taskId: c.id, kind: 'chat', name: c.title, ask: 'Stop what Claude is doing in that chat? Work in its background may carry on.' } : null

/** Marks a question asked above the prompt, so the pane does not ask it too. */
export const IN_LINE = 'line:'

const TONE: Record<Look, Color> = { live: 'suggestion', ok: 'success', warn: 'warning', bad: 'error', off: 'inactive' }
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

export type Scene = {
  board: Board
  others: OtherChat[]
  /** The same chats once they are hidden: only the panel's fold still shows them, on its way shut. */
  hidden?: OtherChat[]
  view: View
  details: Detail[]
  pace: number[]
  chatUsd: number
  /** Part of the chat ran on a model whose price is not known. */
  isUsdPart: boolean
  fill: Fill | null
  limits: Limit[]
  /** The desktop app has said which chats there are. */
  hasApp: boolean
  now: number
  columns: number
  surface: string
  isTerminal: boolean
}

/**
 * What one drawing may still spend, over all its workflows. Nobody watches forty moving crabs; and the
 * app leaves out what comes after the first 100,000 characters of words, so rows are counted before
 * they push a Stop button or the other chats out.
 */
type Purse = { moving: number; live: number; over: number }
const MOST_OVER = 40
/** Every group shows this many of its finished, whatever the ones above it took. */
const LEAST_OVER = 12
const newPurse = (): Purse => ({ moving: 12, live: 150, over: MOST_OVER })

/** A column in the app: the width of a 0 in its 14px font. */
const PX = 7.55
/** What the desktop app puts on either side of a button's words: above the prompt, and in the pane. */
const BUTTON_PAD = 10 / PX
const PANE_BUTTON_PAD = 6 / PX
const widthIn = (s: Scene) => Math.max(200, Math.min(1600, s.columns * PX - 2))
/** A little more than there is: such a picture is as wide as its place, and only ever shrinks to it. */
const wideIn = (s: Scene) => Math.max(200, Math.min(1600, s.columns * 8 - 8))

// ---- What opens and shuts

/** In the desktop app one line inside a `Client` is as tall as this many outside it. */
const CLIENT_LINE = 2
const canSlideIn = (ui: Ui, s: Scene): boolean => ui.Client !== undefined && ui.canSlide !== false && (s.view.motion ?? 'full') === 'full' && s.surface === 'desktop'

/**
 * `under`, uncovered or covered by the part that slides (slide.tsx). `lines` says how tall it is, and
 * better too much than too little: too little, and a strip of it is left at the end.
 */
const Sliding = (ui: Ui, x: SlideProps & { up?: number }, under: (hung: { marginBottom?: number; flexShrink?: number }) => RenderElement): RenderElement => {
  const { Box } = ui
  const Client = ui.Client!
  const { name, to, lines, isMoving } = x
  return (
    <Box flexDirection="column" width="100%" {...(x.up ? { marginTop: -x.up } : {})} {...(isMoving ? { overflow: 'hidden' as const } : {})}>
      {under(isMoving ? { marginBottom: -lines * CLIENT_LINE, flexShrink: 0 } : {})}
      {/* While it stands open the part waits in a box of no height: shutting then only turns it round. */}
      <Box flexShrink={0} {...(isMoving ? { marginTop: -CLIENT_LINE } : { height: 0, overflow: 'hidden' as const })}><Client key={`slide${name === 'line' ? '' : `-${name}`}${ui.slideRound ? `~${ui.slideRound}` : ''}`} module="./slide.tsx" props={{ name, to, lines, isMoving }} /></Box>
    </Box>
  )
}

/** Whether what is under a fold is drawn: it is open, or still on its way shut. */
const isShown = (ui: Ui, s: Scene, name: string, isOpen: boolean): boolean => isOpen || (canSlideIn(ui, s) && s.view.moving?.[name] === 'closing')

/** What is under a fold of the panel. `gap` is the room between the rows it stands among, and is part of what slides. `at` tells apart folds that open together. */
const Fold = (ui: Ui, s: Scene, x: { name: string; at?: string; isOpen: boolean; lines: number; gap: number }, rows: (RenderElement | null)[]): RenderElement | null => {
  const { Box } = ui
  if (!isShown(ui, s, x.name, x.isOpen)) return null
  if (!canSlideIn(ui, s)) return <Box flexDirection="column" width="100%" rowGap={x.gap}>{rows}</Box>
  const isMoving = s.view.moving?.[x.name] === (x.isOpen ? 'opening' : 'closing')
  return Sliding(ui, { name: x.at === undefined ? x.name : `${x.name}:${x.at}`, to: x.isOpen ? 1 : 0, lines: x.lines, isMoving, up: x.gap }, hung =>
    <Box flexDirection="column" width="100%" rowGap={x.gap} paddingTop={x.gap} {...hung}>{rows}</Box>)
}
/** How tall a line of small words is, against one of the usual size. */
const SMALL = 0.85
/** How many lines words take at the most, where they have `beside` columns less than the whole width. */
const linesOf = (s: Scene, text: string, size: number, most: number, beside = 0): number => (text === '' ? 0 : Math.min(most, Math.ceil((widthOf(text, size) * 1.1) / Math.max(60, widthIn(s) - beside * PX))))

// ---- Small parts

/** How long since `from`: running where the surface can, else said roughly. */
const Clock = (ui: Ui, s: Scene, key: string, from: number, to: number | null, x: { tone?: Color; isBold?: boolean } = {}): RenderElement => {
  const { Text, Client } = ui
  if (to === null && Client) return <Client key={`clock-${key}`} module="./clock.tsx" props={{ elapsed: Math.max(0, s.now - from), color: x.tone ?? 'text', isBold: x.isBold ?? false }} />
  return <Text tabular color={x.tone ?? 'text'} weight={x.isBold ? 'semibold' : 'regular'}>{to === null ? span(s.now - from) : clock(to - from)}</Text>
}

/** A picture; with a `key` it moves where the surface can. Null where it has no pictures. */
const Picture = (ui: Ui, key: string, x: { width: number; height: number; alt?: string; isWide?: boolean }, drawing: Drawing): RenderElement | null => {
  const { Svg, Client } = ui
  if (!Svg) return null
  if (key === '' || !Client || ui.canMove === false) return <Svg source={drawn(drawing, false)} alt={x.alt ?? ''} width={x.width} height={x.height} />
  const props: FramesProps = { drawing, width: x.width, height: x.height, alt: x.alt ?? '', isCentred: !x.isWide }
  // A Client is a line tall if nothing is said: a track is told to be less, the rest sit in its middle.
  return x.isWide
    ? <Client key={`moves-${key}`} module="./frames.tsx" props={props} width="100%" height={0.65} />
    : <Client key={`moves-${key}`} module="./frames.tsx" props={props} />
}

/** The line's own crab is half as big again, so each of its pixels stays a whole one. */
const BIG = 1.5
/** Under the line's big crab the small ones and the bubbles stand in its middle, so that all names begin where its title does. */
const MARK = (CRAB_W * BIG) / PX

const Crab = (ui: Ui, kind: Kind, isAsleep = false, key = '', size = 1): RenderElement | null => {
  const { Box, Svg } = ui
  if (!Svg) return null
  // The room for a hat is let out of the line's height, which only the crab would need.
  return <Box flexShrink={0} {...(size > 1 ? { marginY: -0.42 } : {})}>{Picture(ui, isAsleep ? '' : key, { width: CRAB_W * size, height: CRAB_H * size }, { draw: 'crab', facts: [kind, isAsleep] })}</Box>
}

const segmentTone = (kind: Segment['kind'], health: Health): Color | undefined =>
  kind === 'none' ? undefined : kind === 'silent' ? 'promptBorder' : kind === 'tail' || (health !== 'quiet' && health !== 'stuck') ? TONE[LOOKS[health]] : 'suggestion'

const Track = (ui: Ui, s: Scene, a: Agent, from: number, to: number, isMoving: boolean, given?: number): RenderElement | null => {
  const { Box, Text } = ui
  const width = given ?? wideIn(s)
  if (!s.isTerminal) return Picture(ui, isMoving ? `track-${a.id}` : '', { width, height: TRACK_H, isWide: given === undefined }, { draw: 'track', facts: trackOf(width, a, from, to, s.now) })
  const health = healthOf(a, s.now)
  if (given !== undefined) {
    // Half a line high: on rows right under each other, whole ones would run into one block.
    const cells = Math.floor(given / PX) / SLOTS
    let at = 0
    return (
      <Text wrap="truncate-end">
        {segmentsOf(a, from, to, s.now).map(x => {
          const tone = segmentTone(x.kind, health)
          const start = Math.round(at * cells)
          const long = Math.round((at += x.slots) * cells) - start
          return <Text {...(tone ? { color: tone } : {})}>{(tone ? '▄' : ' ').repeat(Math.max(0, long))}</Text>
        })}
      </Text>
    )
  }
  return (
    <Box flexDirection="row" height={1} overflow="hidden">
      {segmentsOf(a, from, to, s.now).map(x => {
        const tone = segmentTone(x.kind, health)
        return <Box width={`${(x.slots * 100) / SLOTS}%`} height={1} {...(tone ? { backgroundColor: tone } : {})} />
      })}
    </Box>
  )
}

const ENDS: Record<Exclude<Status, 'running'>, string> = { done: '✓ done', failed: '✕ failed', stopped: 'stopped' }

/** Stop under the pointer. A terminal swaps the two colours there by itself. */
const HOT = { color: 'error', backgroundColor: 'rgba(229, 72, 77, 0.18)', dimColor: false }

/** Grey until it is pointed at, then red: a hover needs a keyed Box around it. */
const StopButton = (ui: Ui, s: Scene, target: Target, act: Actions, place = ''): RenderElement => {
  const { Box, Button } = ui
  const asked = place + target.id
  return (
    <Box key={`hot-${asked}`} flexShrink={0}>
      <Button key={`stop-${target.id}`} plain dimColor label="Stop" hover={s.isTerminal ? { color: 'error' } : HOT} onPress={() => act.set({ askStop: s.view.askStop === asked ? '' : asked })} />
    </Box>
  )
}

/** The end of every row: Stop while it runs, how it ended after. */
const Ending = (ui: Ui, s: Scene, status: Status, target: Target | null, act: Actions, place = ''): RenderElement => {
  const { Box, Text } = ui
  return (
    <Box width={s.isTerminal ? 8 : 7} flexShrink={0} justifyContent="flex-end">
      {status !== 'running' && <Text size="footnote" color={TONE[LOOKS[status]]}>{ENDS[status]}</Text>}
      {target && StopButton(ui, s, target, act, place)}
    </Box>
  )
}

/** The question before anything is stopped, right under what it is about. */
const StopQuestion = (ui: Ui, s: Scene, target: Target | null, act: Actions, place = ''): RenderElement | null => {
  const { Box, Text, Button } = ui
  if (!target || s.view.askStop !== place + target.id) return null
  const isKnown = target.taskId !== ''
  const words = isKnown ? target.ask : 'This began before Timeline was loaded, so it cannot be stopped from here. Ask Claude to stop it.'
  // Where both do not fit in a row, the words stand under the name and the buttons under them.
  const isStacked = !s.isTerminal && widthOf(words, 14) + (isKnown ? 210 : 60) > widthIn(s)
  return (
    <Box {...(isStacked ? { flexDirection: 'column' as const, width: '100%' as const, paddingLeft: (place === IN_LINE ? MARK : CRAB_W / PX) + 1 } : { flexDirection: 'row' as const, flexWrap: 'wrap' as const, alignItems: 'center' as const, justifyContent: 'flex-end' as const, columnGap: 1 })} {...(s.isTerminal ? {} : { paddingTop: isStacked ? 0 : 0.2, paddingBottom: 0.6 })}>
      <Text color="warning">{words}</Text>
      <Box flexDirection="row" flexShrink={0} columnGap={1} {...(isStacked ? { justifyContent: 'flex-end' as const, paddingTop: 0.5 } : {})}>
        {isKnown && <Button key={`yes-${target.id}`} variant="primary" label="Yes, stop it" onPress={() => act.stop(target)} />}
        <Button key={`no-${target.id}`} label={isKnown ? 'Keep going' : 'OK'} onPress={() => act.set({ askStop: '' })} />
      </Box>
    </Box>
  )
}

// Five steps, each for one thing only: `title` how all stands, `heading` a part of the pane, body the
// name of a thing, `footnote` what is said of it, `caption` the label of a figure.

/** Starts a part of the pane: a hairline, room, and its name. */
const Heading = (ui: Ui, s: Scene, text: string, end: RenderElement | null = null): RenderElement => {
  const { Box, Text } = ui
  return (
    <Box flexDirection="column" marginTop={s.isTerminal ? 1 : 0.8} rowGap={s.isTerminal ? 0 : 0.7}>
      {!s.isTerminal && <Box width="100%" height={0.05} backgroundColor="promptBorder" />}
      <Box flexDirection="row" alignItems="center" columnGap={1}>
        <Box flexGrow={1} flexShrink={1} minWidth={0}><Text size="heading" weight="semibold" wrap="truncate-end" maxLines={1}>{text}</Text></Box>
        {end}
      </Box>
    </Box>
  )
}

const Why = (ui: Ui, why: string | undefined): RenderElement | null => {
  const { Text } = ui
  return why ? <Text size="footnote" color="error" maxLines={3}>{why}</Text> : null
}

// ---- One agent

/** What it is at in a few words, loud only when there is trouble. */
const wordOf = (a: Agent, now: number): { text: string; tone?: Color } => {
  const health = healthOf(a, now)
  const doing = doingOf(a, now)
  const longFor = span(now - Math.min(doing.since, now))
  if (health === 'asking') return { text: now - doing.since > 60_000 ? `${doing.word} for ${longFor}` : doing.word, tone: 'warning' }
  if (health === 'stuck') return { text: callOf(a) ? `may be stuck: ${doing.word} for ${longFor}` : `may be stuck: silent for ${span(now - a.lastAt)}`, tone: 'error' }
  if (health === 'quiet') return { text: `quiet for ${span(now - a.lastAt)}`, tone: 'warning' }
  if (a.status === 'failed') return { text: 'failed', tone: 'error' }
  return { text: a.status === 'running' && now - doing.since > 60_000 ? `${doing.word} for ${longFor}` : doing.word }
}

const costOfAll = (agents: Agent[]): string => {
  const usd = dollarsOf(agents.reduce((sum, a) => sum + (a.usd ?? 0), 0))
  if (!agents.some(a => a.hasUnknownPrice)) return usd
  return usd ? `${usd}+` : 'price not known'
}

const StepLine = (ui: Ui, step: Step): RenderElement => {
  const { Box, Text } = ui
  const isOpen = step.isOk === null
  return (
    <Box flexDirection="column">
      <Box flexDirection="row" columnGap={1}>
        <Box width={2} flexShrink={0}><Text size="footnote" color={isOpen ? 'suggestion' : step.isOk ? 'success' : 'error'}>{isOpen ? '▸' : step.isOk ? '✓' : '✕'}</Text></Box>
        <Box flexGrow={1} flexShrink={1}><Text size="footnote" wrap="truncate-end" maxLines={1}>{verbOf(step.tool)}{step.note && <Text dimColor>{`  ${step.note}`}</Text>}</Text></Box>
        <Box flexShrink={0}><Text size="footnote" dimColor tabular>{step.ms === null ? 'now' : span(step.ms)}</Text></Box>
      </Box>
      {step.why !== '' && <Box paddingLeft={3}><Text size="footnote" color="error" maxLines={2}>{step.why}</Text></Box>}
    </Box>
  )
}

const detailOf = (s: Scene, a: Agent): Detail | null => s.details.find(d => d.agentId === a.id) ?? null

/** How tall its steps are. */
const stepsLines = (s: Scene, a: Agent): number => {
  const d = detailOf(s, a)
  const why = a.status === 'running' ? '' : d?.why || a.why || ''
  const said = linesOf(s, why === '' ? '' : `Why it failed: ${why}`, 13, 4, 4) + 1 + linesOf(s, factsOf(a), 13, 3, 4)
  return 0.95 + said * SMALL + (d?.steps ?? []).reduce((sum, x) => sum + 0.03 + (1 + linesOf(s, x.why, 13, 2, 7)) * SMALL, 0)
}
const factsOf = (a: Agent): string => {
  const cost = costOfAll([a])
  return [a.tokens ? `${tokensOf(a.tokens)} tokens` : '', a.usd ? `${cost} at API prices` : cost].filter(Boolean).join(' · ')
}

/** What an agent did last, under its row. */
const Steps = (ui: Ui, s: Scene, a: Agent): RenderElement => {
  const { Box, Text } = ui
  const d = detailOf(s, a)
  const facts = factsOf(a)
  const why = a.status === 'running' ? '' : d?.why || a.why || ''
  return (
    <Box flexDirection="column" paddingLeft={s.isTerminal ? 2 : 4} paddingY={0.3} rowGap={s.isTerminal ? 0 : 0.15}>
      {why !== '' && <Text size="footnote" color={a.status === 'failed' ? 'error' : 'text'} maxLines={4}>{a.status === 'failed' ? `Why it failed: ${why}` : why}</Text>}
      <Text size="footnote" dimColor>{d === null ? 'Reading its steps…' : d.steps.length === 0 ? 'No steps written down yet.' : 'Last steps, newest at the bottom'}</Text>
      {d?.steps.map(step => StepLine(ui, step))}
      {facts !== '' && <Text size="footnote" dimColor>{facts}</Text>}
    </Box>
  )
}

const AgentRow = (ui: Ui, s: Scene, purse: Purse, a: Agent, win: { from: number; to: number }, act: Actions): RenderElement => {
  const { Box, Text, Button } = ui
  const { now } = s
  const isOver = a.status !== 'running'
  const isMoving = !isOver && purse.moving-- > 0
  const isOpen = s.view.openAgents.includes(a.id)
  const word = wordOf(a, now)
  // Every letter counts towards what the app draws, so none is sent that the row has no room for.
  const room = Math.min(90, s.columns)
  const name = cutTo(a.name, Math.max(70, room))
  const note = isOver ? '' : cutTo(callOf(a)?.note ?? '', Math.max(60, room))
  // In a narrow panel what it is at needs the room, and trouble all of it; the steps are one press away.
  const facts = word.tone && s.columns < 50 ? '' : [a.calls > 0 && s.columns >= 50 ? plural(a.calls, 'step') : '', costOfAll([a])].filter(Boolean).join(' · ')
  const target = targetOfAgent(a)
  return (
    <Box flexDirection="column" rowGap={s.isTerminal ? 0 : 0.3} paddingY={s.isTerminal ? 0 : 0.25}>
      <Box flexDirection="row" alignItems="center" columnGap={1}>
        {Crab(ui, doingOf(a, now).kind, isOver, isMoving ? a.id : '')}
        <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
          <Button key={`agent-${a.id}`} plain onPress={() => act.turnAgent(a.id)}>
            <Box flexDirection="column">
              <Text wrap="truncate-end" maxLines={1} dimColor={isOver}>{`${isOpen ? '▾' : '▸'} ${name}`}</Text>
              <Text size="footnote" wrap="truncate-end" maxLines={1}><Text {...(word.tone ? { color: word.tone } : {})}>{word.text}</Text>{note && <Text dimColor>{`  ${note}`}</Text>}</Text>
            </Box>
          </Button>
        </Box>
        <Box flexDirection="column" flexShrink={0} alignItems="flex-end">
          {Clock(ui, s, a.id, a.startedAt, a.endedAt)}
          {facts !== '' && <Text size="footnote" dimColor tabular>{facts}</Text>}
        </Box>
        {Ending(ui, s, a.status, target, act)}
      </Box>
      {Track(ui, s, a, win.from, win.to, isMoving)}
      {StopQuestion(ui, s, target, act)}
      {Fold(ui, s, { name: `steps:${a.id}`, isOpen, lines: stepsLines(s, a), gap: s.isTerminal ? 0 : 0.3 }, [Steps(ui, s, a)])}
    </Box>
  )
}

/** How to read a track, and the times at its two ends. */
const Key = (ui: Ui, s: Scene, from: number, to: number, isLive: boolean, troubles: Health[]): RenderElement => {
  const { Box, Text, Svg } = ui
  const items: [string, number, Look, Color][] = [['working', 0.92, 'live', 'suggestion'], ['thinking', 0.24, 'live', 'promptBorder'], ['not running', 0, 'off', 'inactive'], ['too quiet', 1, 'warn', 'warning'], ['may be stuck', 1, 'bad', 'error']]
  const shown = items.filter((_, i) => i < 3 || troubles.includes(i === 3 ? 'quiet' : 'stuck'))
  const Dim = (text: string) => <Text size="caption" dimColor wrap="truncate-end" maxLines={1}>{text}</Text>
  return (
    <Box flexDirection="row" alignItems="center" justifyContent="space-between" columnGap={1}>
      <Box flexShrink={0}>{Dim(isLive ? `${span(s.now - from)} ago` : 'start')}</Box>
      <Box flexDirection="row" flexWrap="wrap" justifyContent="center" columnGap={2}>
        {shown.map(([label, density, look, tone]) => (
          <Box flexDirection="row" alignItems="center" columnGap={0.7}>
            {Svg ? <Svg source={swatchSvg(density, look)} alt="" width={18} height={TRACK_H} /> : <Text color={tone}>{density === 0 ? '□' : '■'}</Text>}
            {Dim(label)}
          </Box>
        ))}
      </Box>
      <Box flexShrink={0}>{Dim(isLive ? 'now' : span(to - from))}</Box>
    </Box>
  )
}

/** The finished, the last to end first. */
const overOf = (agents: Agent[]): Agent[] => agents.filter(a => a.status !== 'running').sort((x, y) => (y.endedAt ?? 0) - (x.endedAt ?? 0))

/** How tall the row of an agent is, with the room to the next. */
const AGENT_LINES = 3.05
const openSteps = (s: Scene, agents: Agent[]): number => agents.reduce((sum, a) => sum + (s.view.openAgents.includes(a.id) ? stepsLines(s, a) : 0), 0)

const overLines = (s: Scene, shown: Agent[], rest: number): number => shown.length * AGENT_LINES + openSteps(s, shown) + (rest > 0 ? SMALL + 0.2 : 0)

/** Agents over one stretch of time: those at work, then a fold of the finished. */
const Crew = (ui: Ui, s: Scene, purse: Purse, id: string, agents: Agent[], since: number, until: number | null, act: Actions): (RenderElement | null)[] => {
  const { Box, Text, Button } = ui
  if (agents.length === 0) return []
  const { now, view } = s
  const live = byUrgency(agents.filter(a => a.status === 'running'), now)
  const over = overOf(agents)
  const lost = over.filter(a => a.status === 'failed').length
  // A workflow taken up again has agents from its earlier go: the time shown is that of this one.
  const starts = agents.map(a => Math.max(a.startedAt, since))
  const win = until === null ? windowOf(starts, now) : { from: Math.min(...starts), to: until }
  const shownLive = live.slice(0, purse.live)
  const hasOver = isShown(ui, s, 'done', !view.isDoneFolded)
  const shownOver = !hasOver ? [] : over.slice(0, Math.max(LEAST_OVER, purse.over))
  purse.live -= shownLive.length
  purse.over = Math.max(0, purse.over - shownOver.length)
  const rest = live.length - shownLive.length
  const restOver = over.length - shownOver.length
  const Rest = (n: number) => (n > 0 ? <Text size="footnote" dimColor>{`and ${n} more`}</Text> : null)
  return [
    // Words alone have no track to read.
    ui.Svg || s.isTerminal ? Key(ui, s, win.from, win.to, until === null, live.map(a => healthOf(a, now))) : null,
    ...shownLive.map(a => AgentRow(ui, s, purse, a, win, act)),
    over.length > 0 ? <Box {...(s.isTerminal ? {} : { marginLeft: -PANE_BUTTON_PAD })}><Button key={`done-${id}`} plain dimColor label={`${view.isDoneFolded ? '▸' : '▾'} Finished · ${over.length}${view.isDoneFolded && lost > 0 ? `, ${lost} failed` : ''}`} onPress={() => act.set({ isDoneFolded: !view.isDoneFolded, moving: { done: view.isDoneFolded ? 'opening' : 'closing' } })} /></Box> : null,
    shownOver.length > 0 ? Fold(ui, s, { name: 'done', at: id, isOpen: !view.isDoneFolded, lines: overLines(s, shownOver, restOver), gap: s.isTerminal ? 0 : 0.4 }, [...shownOver.map(a => AgentRow(ui, s, purse, a, win, act)), Rest(restOver)]) : null,
    Rest(rest),
  ]
}

// ---- One workflow

const Fact = (ui: Ui, label: string, value: string | RenderElement, tone?: Color): RenderElement => {
  const { Box, Text } = ui
  return (
    <Box flexDirection="column" flexShrink={0}>
      <Text size="caption" dimColor>{label}</Text>
      {typeof value === 'string' ? <Text weight="semibold" tabular {...(tone ? { color: tone } : {})}>{value}</Text> : value}
    </Box>
  )
}

const Phases = (ui: Ui, s: Scene, run: Run): RenderElement | null => {
  const { Box, Text, Svg } = ui
  const phases = phasesOf(run, s.board.agents)
  if (phases.length === 0) return null
  // As many side by side as have room for a name; the rest go under them.
  const across = Math.max(1, Math.min(phases.length, Math.floor(s.columns / 15)))
  const gap = 2
  const width = Math.floor(((across < phases.length ? widthIn(s) : wideIn(s)) - (across - 1) * gap * PX) / across)
  return (
    <Box flexDirection="row" {...(across < phases.length ? { flexWrap: 'wrap' as const } : {})} columnGap={gap} rowGap={s.isTerminal ? 0 : 0.4}>
      {phases.map((p, n) => {
        const isBad = run.status !== 'running' && run.status !== 'done' && p.state === 'now'
        const look: Look = isBad ? (run.status === 'stopped' ? 'off' : 'bad') : p.state === 'done' ? 'ok' : 'live'
        const share = p.total === 0 ? 0 : p.done / p.total
        return (
          <Box flexDirection="column" {...(across < phases.length ? { width: Svg ? width / PX : Math.floor(s.columns / across) - gap } : { width: `${Math.floor(100 / across)}%` as const, flexGrow: 1, flexShrink: 1, minWidth: 0 })} rowGap={s.isTerminal ? 0 : 0.15}>
            <Box flexDirection="row" justifyContent={hasBars(ui, s) ? 'space-between' : 'flex-start'} columnGap={1}>
              <Text size="footnote" wrap="truncate-end" maxLines={1} weight={p.state === 'now' ? 'semibold' : 'regular'} dimColor={p.state === 'next'}>{p.title}</Text>
              <Box flexShrink={0}><Text size="footnote" tabular dimColor={p.state !== 'now'}>{p.total === 0 ? (run.status === 'running' ? 'to come' : 'not used') : `${p.done}/${p.total}`}</Text></Box>
            </Box>
            {Svg
              ? Picture(ui, p.state === 'now' && !isBad ? `phase-${run.id}-${n}` : '', { width, height: TRACK_H, isWide: true }, { draw: 'phase', facts: [width, share, look, p.state === 'next' || p.total === 0] })
              : s.isTerminal ? <Box height={1} backgroundColor="promptBorder" overflow="hidden"><Box height={1} width={`${Math.round(share * 100)}%`} backgroundColor={TONE[look]} /></Box> : null}
          </Box>
        )
      })}
    </Box>
  )
}

/** Its own start counts, as a workflow taken up again keeps agents of its earlier go; one without a start has its agents'. */
const startOf = (run: Run, mine: Agent[], now: number) => run.startedAt || Math.min(run.endedAt ?? now, ...mine.map(a => a.startedAt))

const RunSection = (ui: Ui, s: Scene, purse: Purse, run: Run, act: Actions): RenderElement => {
  const { Box, Text } = ui
  const { board: b, now } = s
  const mine = b.agents.filter(a => a.runId === run.id)
  const live = mine.filter(a => a.status === 'running')
  const stuck = live.filter(a => healthOf(a, now) === 'stuck').length
  const asks = askersOf(b).filter(a => a.runId === run.id).length
  const isLive = run.status === 'running'
  const left = leftOf(run, b.agents, s.pace, now)
  const tokens = mine.reduce((sum, a) => sum + (a.tokens ?? 0), 0)
  const cost = costOfAll(mine)
  const counts = countsOf(mine)
  const target = targetOfRun(run, b.agents)
  return (
    <Box flexDirection="column" rowGap={s.isTerminal ? 0 : 0.4}>
      {isLive && Heading(ui, s, run.name, Ending(ui, s, run.status, target, act))}
      {StopQuestion(ui, s, target, act)}
      {run.summary !== '' && <Text size="footnote" dimColor maxLines={2}>{run.summary}</Text>}
      {Why(ui, run.why)}
      <Box flexDirection="row" flexWrap="wrap" columnGap={s.columns < 80 ? 3 : 4} rowGap={s.isTerminal ? 0 : 0.4}>
        {stuck > 0
          ? Fact(ui, 'May be stuck', plural(stuck, 'agent'), 'error')
          : Fact(ui, 'Agents', counts)}
        {asks > 0 && Fact(ui, 'Needs your OK', plural(asks, 'agent'), 'warning')}
        {Fact(ui, 'Time', Clock(ui, s, run.id, startOf(run, mine, now), run.endedAt, { isBold: true }))}
        {left !== null && Fact(ui, 'Time left', aboutOf(left))}
        {tokens > 0 && Fact(ui, 'Tokens', tokensOf(tokens))}
        {cost !== '' && Fact(ui, 'At API prices', cost)}
      </Box>
      {Phases(ui, s, run)}
      {Crew(ui, s, purse, run.id, mine, run.startedAt, run.endedAt, act)}
    </Box>
  )
}

/** How many agents stand how. */
const countsOf = (mine: Agent[]): string => {
  const many = (status: Status, word: string) => {
    const n = mine.filter(a => a.status === status).length
    return n > 0 ? `${n} ${word}` : ''
  }
  return [many('running', 'working'), many('done', 'done'), many('failed', 'failed'), many('stopped', 'stopped')].filter(Boolean).join(', ') || 'none yet'
}

/** How tall a finished workflow is. */
const pastLines = (ui: Ui, s: Scene, run: Run, mine: Agent[]): number => {
  const phases = phasesOf(run, s.board.agents).length
  const all = overOf(mine)
  const over = all.slice(0, MOST_OVER)
  // The figures go on under each other where they have no room side by side.
  const figures = widthOf([countsOf(mine), '0:00:00', '000k', costOfAll(mine)].join(''), 15) + 3 * 3 * PX + 15
  // Each with the room under it: the words, up to four figures, the phases, the key and the fold of the finished.
  const words = [linesOf(s, run.summary, 13, 2), linesOf(s, run.why ?? '', 13, 3)].reduce((sum, n) => sum + (n > 0 ? n * SMALL + 0.2 : 0), 0)
  const across = Math.max(1, Math.min(phases, Math.floor(s.columns / 15)))
  return 0.2 + words + Math.ceil(figures / widthIn(s)) * 2.05 + Math.ceil(phases / across) * (ui.Svg ? 1.7 : 1.05)
    + (mine.length === 0 ? 0 : 1 + (ui.Svg ? 1.05 : 0)) + (s.view.isDoneFolded ? 0 : overLines(s, over, all.length - over.length))
}

/** A line that opens onto the workflow it stands for. */
const PastRun = (ui: Ui, s: Scene, purse: Purse, run: Run, act: Actions): RenderElement => {
  const { Box, Text, Button } = ui
  const mine = s.board.agents.filter(a => a.runId === run.id)
  const isOpen = s.view.openRuns.includes(run.id)
  const status = run.status === 'running' ? 'done' : run.status
  const facts = [plural(mine.length, 'agent'), costOfAll(mine)].filter(Boolean).join(' · ')
  return (
    <Box flexDirection="column">
      <Box flexDirection="row" alignItems="center" columnGap={1}>
        <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
          <Button key={`open-${run.id}`} plain onPress={() => act.turnRun(run.id)}>
            <Box flexDirection="row" columnGap={1}>
              <Box flexGrow={1} flexShrink={1} minWidth={0}><Text wrap="truncate-end" maxLines={1}>{`${isOpen ? '▾' : '▸'} ${run.name}`}</Text></Box>
              <Box flexShrink={0}><Text size="footnote" dimColor tabular>{facts}</Text></Box>
            </Box>
          </Button>
        </Box>
        {Clock(ui, s, run.id, startOf(run, mine, s.now), run.endedAt ?? s.now)}
        {Ending(ui, s, status, null, act)}
      </Box>
      {/* Opened by hand, so it has rows of its own. */}
      {isShown(ui, s, `run:${run.id}`, isOpen) && Fold(ui, s, { name: `run:${run.id}`, isOpen, lines: pastLines(ui, s, run, mine), gap: 0 }, [RunSection(ui, s, { ...purse, over: MOST_OVER }, run, act)])}
    </Box>
  )
}

// ---- Background commands and other chats

const TaskRow = (ui: Ui, s: Scene, purse: Purse, t: Task, act: Actions): RenderElement => {
  const { Box, Text } = ui
  const isOver = t.status !== 'running'
  const isMoving = !isOver && purse.moving-- > 0
  const target = targetOfTask(t)
  return (
    <Box flexDirection="column">
      <Box flexDirection="row" alignItems="center" columnGap={1}>
        {Crab(ui, 'command', isOver, isMoving ? t.id : '')}
        <Box flexGrow={1} flexShrink={1} minWidth={0}><Text wrap="truncate-end" maxLines={1} dimColor={isOver}>{t.name}</Text></Box>
        <Box flexShrink={0}>{Clock(ui, s, t.id, t.startedAt, t.endedAt)}</Box>
        {Ending(ui, s, t.status, target, act)}
      </Box>
      {Why(ui, t.why)}
      {StopQuestion(ui, s, target, act)}
    </Box>
  )
}

const STATE_WORDS: Record<string, { word: string; tone: Color }> = {
  needs_input: { word: 'needs you', tone: 'warning' },
  failed: { word: 'failed', tone: 'error' },
  working: { word: 'working', tone: 'suggestion' },
  background: { word: 'in background', tone: 'suggestion' },
  unread: { word: 'finished', tone: 'success' },
}
const chatState = (c: OtherChat) => STATE_WORDS[c.state] ?? STATE_WORDS.working!

/** What stands for another chat where a crab stands for work. */
const Bubble = (ui: Ui, c: OtherChat): RenderElement => {
  const { Box, Text, Svg } = ui
  return Svg ? <Box flexShrink={0}><Svg source={chatSvg()} alt="Another chat" width={CRAB_W} height={CRAB_H} /></Box> : <Box flexShrink={0}><Text color={chatState(c).tone}>●</Text></Box>
}

/** Working is the usual state; the others stand out. */
const ChatWord = (ui: Ui, c: OtherChat): RenderElement => {
  const { Text } = ui
  return <Text {...(chatState(c).tone === 'suggestion' ? { dimColor: true } : { color: chatState(c).tone })}>{chatState(c).word}</Text>
}

const chatWork = (c: OtherChat): string => {
  const run = c.work?.runs[0]
  const stuck = c.work?.stuck ? `, ${c.work.stuck} may be stuck` : ''
  if (run) return `${run.name}: ${run.done} of ${run.total} agents done${run.phase ? `, ${run.phase}` : ''}${stuck}`
  return c.work && c.work.agents > 0 ? `${plural(c.work.agents, 'agent')} working${stuck}` : ''
}

const cutTo = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).replace(/[\ud800-\udbff]$/, '').trimEnd()}…` : text)

const ChatRow = (ui: Ui, s: Scene, c: OtherChat, act: Actions): RenderElement => {
  const { Box, Text, Button, Svg } = ui
  const work = chatWork(c)
  // A button's words are never cut by the app, so a name is cut here to the room beside the bubble, the word and Stop.
  const name = Svg ? cut(c.title, 14, widthIn(s) - (CRAB_W + 10 * PX) - widthOf(chatState(c).word, 14) - 24) : cutTo(c.title, Math.max(16, s.columns - 26))
  const target = targetOfChat(c)
  return (
    <Box flexDirection="column">
      <Box flexDirection="row" alignItems="center" columnGap={1}>
        {Bubble(ui, c)}
        <Box flexGrow={1} flexShrink={1} minWidth={0} {...(s.isTerminal || c.link === '' ? {} : { marginLeft: -PANE_BUTTON_PAD })}>
          {c.link === '' ? <Text wrap="truncate-end" maxLines={1}>{name}</Text> : <Button key={`chat-${c.id}`} plain label={`${name} ↗`} onPress={() => act.goTo(c)} />}
        </Box>
        <Box flexShrink={0}>{ChatWord(ui, c)}</Box>
        {Ending(ui, s, 'running', target, act)}
      </Box>
      {work !== '' && <Box paddingLeft={2}><Text size="footnote" dimColor wrap="truncate-end" maxLines={1}>{work}</Text></Box>}
      {StopQuestion(ui, s, target, act)}
    </Box>
  )
}

// ---- The whole

/** What a call would do, in a few words. */
const whatOf = (t: OpenTool): string => {
  const verb = verbOf(t.tool)
  const what = ASKS[verb] ?? `to use ${toolName(t.tool)}`
  return cutTo(t.note ? `${what}: ${t.note}` : what, 120)
}
const ASKS: Record<string, string> = {
  command: 'to run a command', editing: 'to change a file', writing: 'to write a file', reading: 'to read', searching: 'to search', browsing: 'to open a page',
}

const NEEDS_OK = ' needs your OK'

/** How things stand in one line. */
export const headlineOf = (b: Board, now: number): { text: string; more: string; tone: Color; isAsk?: boolean } => {
  const running = b.agents.filter(a => a.status === 'running')
  const stuck = running.filter(a => healthOf(a, now) === 'stuck')
  const runs = b.runs.filter(r => r.status === 'running')
  const tasks = b.tasks.filter(t => t.status === 'running')
  const parts = [
    runs.length ? `${plural(runs.length, 'workflow')} running` : '',
    running.length ? `${plural(running.length, 'agent')} working` : '',
    tasks.length ? `${tasks.length} in the background` : '',
  ].filter(Boolean).join(', ')
  const askers = askersOf(b)
  const own = b.main.open.find(t => t.asksAt !== undefined && !isQuestion(t.tool))
  // Exactly who waits, and for what, where the engine has said so.
  if (askers.length > 1) return { text: `${askers.length} agents need your OK`, more: askers.map(a => cutTo(a.name, 60)).join(', '), tone: 'warning', isAsk: true }
  if (askers.length === 1) return { text: cutTo(askers[0]!.name, 40) + NEEDS_OK, more: whatOf(callOf(askers[0]!)!), tone: 'warning', isAsk: true }
  if (own) return { text: 'Claude' + NEEDS_OK, more: whatOf(own), tone: 'warning', isAsk: true }
  if (b.main.waitingFor) return { text: 'Claude is waiting for you', more: parts, tone: 'warning' }
  if (stuck.length) return { text: `${plural(stuck.length, 'agent')} may be stuck: ${stuck.slice(0, 2).map(a => cutTo(a.name, 60)).join(', ')}`, more: parts, tone: 'error' }
  if (parts) return { text: parts, more: '', tone: 'suggestion' }
  if (b.main.isWorking) return { text: 'Claude is working', more: '', tone: 'suggestion' }
  const last = [...b.runs, ...b.agents].filter(x => x.endedAt !== null).sort((x, y) => y.endedAt! - x.endedAt!)[0]
  return { text: 'Nothing running', more: last ? `last: ${last.name}, ${last.status} ${span(now - last.endedAt!)} ago` : '', tone: last?.status === 'failed' ? 'error' : 'success' }
}

type Lead = {
  kind: Kind
  title: string
  tone: Color
  /** A workflow's bar; the other states have words instead. */
  bar: { value: number; ahead: number; pill: string; brief: string; look: Look } | null
  more: string
  /** At work with nothing to measure: the word on its moving bar. */
  busy: { pill: string; look: Look } | null
  /** Runs a clock from here, unless `end` says something better. */
  since: number | null
  end: string
  /** The one thing it is all about, which then needs no row of its own. */
  about: string
  /** `more` tells of a limit that is nearly used up: the same in fewer words. */
  less?: string[]
}

/** The one thing the band is about: trouble first, then a workflow, agents, Claude, commands. */
const leadOf = (s: Scene): Lead => {
  const { board: b, now } = s
  const live = byUrgency(b.agents.filter(a => a.status === 'running'), now)
  const stuckIn = (r: Run) => live.filter(a => a.runId === r.id && healthOf(a, now) === 'stuck').length
  const runs = b.runs.filter(r => r.status === 'running').sort((x, y) => stuckIn(y) - stuckIn(x) || y.startedAt - x.startedAt)
  const tasks = b.tasks.filter(t => t.status === 'running')
  const head = headlineOf(b, now)
  const base: Lead = { kind: 'other', title: head.text, tone: head.tone, bar: null, busy: null, more: head.more, since: null, end: '', about: '' }
  const run = runs[0]
  if (run) {
    const mine = b.agents.filter(a => a.runId === run.id)
    const done = mine.filter(a => a.status !== 'running').length
    const stuck = stuckIn(run)
    const quiet = live.filter(a => healthOf(a, now) === 'quiet').length
    const elsewhere = live.filter(a => healthOf(a, now) === 'stuck').length - stuck
    const left = leftOf(run, b.agents, s.pace, now)
    const all = phasesOf(run, b.agents)
    const phases = Math.max(1, all.length)
    const at = all.filter(p => p.state === 'now')
    const sum = (of: 'done' | 'total') => at.reduce((n, p) => n + p[of], 0)
    const askers = askersOf(b)
    const isWaiting = b.main.waitingFor !== '' || askers.length > 0
    // By name where there is room for one.
    const waits = askers.length === 1 ? (s.columns >= 90 ? `${cutTo(askers[0]!.name, 28)} needs your OK` : '1 needs your OK') : askers.length > 1 ? `${askers.length} need your OK` : 'waiting for you'
    return {
      ...base, about: live.length > 0 ? run.id : '', title: run.name, tone: isWaiting ? 'warning' : stuck > 0 ? 'error' : elsewhere === 0 && quiet > 0 ? 'warning' : 'suggestion',
      more: runs.length > 1 ? `+${runs.length - 1} more` : '', since: startOf(run, mine, now), end: left === null ? '' : `${aboutOf(left)} left`,
      bar: {
        value: progressOf(run, b.agents), ahead: mine.length === 0 ? 0 : (mine.length - done) / mine.length / phases,
        pill: isWaiting ? waits : stuck > 0 ? `${stuck} may be stuck` : elsewhere > 0 ? `${plural(elsewhere, 'other agent')} may be stuck` : quiet > 0 ? `${quiet} gone quiet` : at.length > 0 ? `${phaseNow(run, b.agents)} ${sum('done')}/${sum('total')}` : `Agents ${done}/${mine.length}`,
        brief: isWaiting ? 'needs you' : stuck + elsewhere > 0 ? `${stuck || elsewhere} stuck?` : quiet > 0 ? `${quiet} quiet` : at.length > 0 ? `${sum('done')}/${sum('total')}` : `${done}/${mine.length}`,
        look: isWaiting ? 'warn' : stuck + elsewhere > 0 ? 'bad' : quiet > 0 ? 'warn' : 'live',
      },
    }
  }
  if (b.main.waitingFor || askersOf(b).length > 0) return base
  const first = live[0]
  if (first) {
    const doing = doingOf(first, now)
    const note = [doing.word, callOf(first)?.note].filter(Boolean).join('  ')
    const isStuck = healthOf(first, now) === 'stuck'
    const quiet = live.filter(a => healthOf(a, now) === 'quiet').length
    const isQuiet = live.length === 1 && quiet === 1
    // One of several: the rest still move, and it is told among them.
    const some = !isStuck && live.length > 1 && quiet > 0 ? `${quiet} gone quiet` : ''
    return { ...base, about: live.length === 1 && !isStuck ? first.id : '', kind: doing.kind, title: isStuck ? head.text : live.length === 1 ? first.name : `${live.length} agents working`, more: isQuiet ? wordOf(first, now).text : live.length === 1 && !isStuck ? note : some, ...(isQuiet || some !== '' ? { tone: 'warning' as const } : {}), busy: isStuck || isQuiet ? null : live.length === 1 ? { pill: doing.word, look: 'live' as const } : { pill: some, look: some === '' ? 'live' as const : 'warn' as const }, since: Math.min(...live.map(a => a.startedAt)) }
  }
  if (b.main.isWorking) {
    const open = b.main.open[b.main.open.length - 1]
    const doing = open ? verbOf(open.tool) : 'thinking'
    const word = doing === 'command' ? 'running a command' : doing
    return { ...base, kind: doingOf({ status: 'running', open: b.main.open, isHeard: true, lastAt: now } as Agent, now).kind, title: 'Claude is working', more: word, busy: { pill: word, look: 'live' }, since: b.main.startedAt }
  }
  if (tasks.length === 1) return { ...base, about: tasks[0]!.id, kind: 'command', title: tasks[0]!.name, more: 'in the background', since: tasks[0]!.startedAt }
  if (tasks.length > 1) return { ...base, kind: 'command', title: plural(tasks.length, 'background task'), more: tasks.map(t => t.name).join(', '), since: null }
  // With nothing else to tell, a limit that is nearly used up is.
  // Not in place of why the last thing failed.
  const [limit, ...less] = head.tone === 'error' ? [] : nearlyOut(s.limits, now)
  return { ...base, kind: 'done', ...(limit !== undefined ? { more: limit, less } : {}) }
}

type Row = {
  key: string
  kind: Kind | null
  name: string
  tone?: Color
  /** What it is at; louder than its note. */
  word: string
  /** The same where there is no room for words; only said of what needs a person. */
  short: string
  note: string
  track: ((width: number, isMoving: boolean) => RenderElement | null) | null
  since: number | null
  target: Target | null
  chat: OtherChat | null
}

/** Everything at work, one row each: the other workflows, agents with trouble first, programs, chats. */
/** Bars are drawn as pictures, or in a terminal as blocks; with words alone there are none. */
const hasBars = (ui: Ui, s: Scene): boolean => ui.Svg !== undefined || s.isTerminal

const rowsOf = (ui: Ui, s: Scene): Row[] => {
  const { board: b, now } = s
  const live = byUrgency(b.agents.filter(a => a.status === 'running'), now)
  const runs = b.runs.filter(r => r.status === 'running')
  const goOf = new Map(runs.map(r => [r.id, r.startedAt]))
  const base = { word: '', short: '', note: '', track: null, chat: null }
  // The ended count too, so the tracks do not all shift as each agent ends.
  // Of a workflow taken up again only this go: its earlier agents would squeeze all tracks to a dot.
  const win = windowOf(b.agents.filter(a => a.status === 'running' || goOf.has(a.runId)).map(a => Math.max(a.startedAt, goOf.get(a.runId) ?? 0)), now)
  return [
    ...runs.map((r): Row => {
      const mine = b.agents.filter(a => a.runId === r.id)
      const { Box } = ui
      const share = progressOf(r, b.agents)
      const failed = mine.filter(a => a.status === 'failed').length
      return {
        ...base, key: r.id, kind: 'other', name: r.name, target: targetOfRun(r, b.agents),
        word: mine.length === 0 ? 'starting' : [phaseNow(r, b.agents), `${mine.filter(a => a.status === 'done').length} of ${plural(mine.length, 'agent')} done`, failed > 0 ? `${failed} failed` : ''].filter(Boolean).join(', '),
        since: startOf(r, mine, now),
        track: hasBars(ui, s) ? (width, isMoving) => ui.Svg
          ? Picture(ui, isMoving ? `share-${r.id}` : '', { width, height: TRACK_H }, { draw: 'phase', facts: [width, share, 'live', false] })
          : <Box height={1} backgroundColor="promptBorder" overflow="hidden"><Box height={1} width={`${Math.round(share * 100)}%`} backgroundColor="suggestion" /></Box> : null,
      }
    }),
    ...live.map((a): Row => {
      const word = wordOf(a, now)
      return {
        ...base, key: a.id, kind: doingOf(a, now).kind, name: a.name, word: word.text, ...(word.tone ? { tone: word.tone } : {}), short: callOf(a)?.asksAt !== undefined ? 'needs you' : word.tone === 'error' ? 'stuck?' : word.tone ? 'quiet' : '', note: callOf(a)?.note ?? '',
        since: a.startedAt, target: targetOfAgent(a), track: hasBars(ui, s) ? (width, isMoving) => Track(ui, s, a, win.from, win.to, isMoving, width) : null,
      }
    }),
    ...b.tasks.filter(t => t.status === 'running').map((t): Row => ({ ...base, key: t.id, kind: 'command', name: t.name, word: 'in the background', since: t.startedAt, target: targetOfTask(t) })),
    // A way to the chat and how it stands, no more: it is stopped in the pane, or over there. The finished come last.
    ...[...s.others].sort((x, y) => Number(x.state === 'unread') - Number(y.state === 'unread')).map((c): Row =>
      ({ ...base, key: `chat-${c.id}`, kind: null, name: c.title, tone: chatState(c).tone, word: chatState(c).word, since: null, target: null, chat: c })),
  ]
}

const isPressing = (r: Row) => r.tone === 'error' || r.tone === 'warning'

/** The rows there is room for, in their order: one being asked about and those that need a person before any other. */
const pickRows = (rows: Row[], askStop: string, most: number): Row[] => {
  const isAsked = (r: Row) => r.target !== null && IN_LINE + r.target.id === askStop
  // This chat's own things do not push every other chat out.
  const chats = rows.filter(r => r.chat && r.chat.state !== 'unread').slice(0, 2)
  const own = rows.filter(r => !r.chat).slice(0, Math.max(1, most - chats.length))
  const kept = new Set([...new Set([...rows.filter(isAsked), ...rows.filter(isPressing), ...own, ...chats, ...rows])].slice(0, most))
  // Saying that one is left out takes as much room as that one.
  for (const of of [rows.filter(r => r.chat), rows.filter(r => !r.chat)]) {
    const left = of.filter(r => !kept.has(r))
    if (left.length === 1) kept.add(left[0]!)
  }
  return rows.filter(r => kept.has(r))
}

/** How wide the small track of a row is, in columns; none where why something is in trouble needs the room. */
const trackIn = (s: Scene) => (s.columns < (s.isTerminal ? 92 : 84) ? 0 : Math.min(28, Math.floor(s.columns * 0.2)))
/** What is left in a row for its name and what it is at, in columns: beside its mark, track, time and Stop, and the room between them. */
const rowRoom = (s: Scene) => s.columns - (s.isTerminal ? 1 + 9 + 8 + 4 : MARK + 7 + 7 + 4) - (trackIn(s) > 0 ? trackIn(s) + 1 : 0)
const columnsOf = (s: Scene, text: string, size: number) => (s.isTerminal ? text.length : widthOf(text, size) / PX)
/** Kept for what it is at, whatever that is just now: names that moved with every step could not be read. */
const WORDS = 17

/** The same on every row, so names, tracks and times stand under each other: as wide as the longest name asks for, and wider where no tracks or notes need the room. */
const nameWidth = (s: Scene, rows: Row[]) => {
  const own = rows.filter(r => !r.chat)
  const isCrowded = own.some(r => r.note !== '' || (r.track !== null && s.columns >= 84) || r.word.length > 24)
  const longest = Math.max(12, ...own.map(r => Math.ceil(columnsOf(s, r.name, 14)) + 1))
  const share = Math.floor(s.columns * (isCrowded ? 0.26 : s.columns < 70 ? 0.34 : 0.42))
  return Math.max(14, Math.min(longest, isCrowded ? 32 : 44, Math.max(share, Math.floor(rowRoom(s) - WORDS))))
}

/** Another chat: its name, which leads there, and how it stands. */
const LineChat = (ui: Ui, s: Scene, c: OtherChat, act: Actions): RenderElement => {
  const { Box, Text, Button, Svg } = ui
  const room = s.columns - (Svg ? 7 : 2) - 12
  const name = Svg ? cut(c.title, 14, room * PX - 24) : cutTo(c.title, Math.max(8, room - 2))
  return (
    <Box flexDirection="row" alignItems="center" columnGap={1} width="100%">
      {Svg ? <Box width={MARK} flexShrink={0} justifyContent="center">{Bubble(ui, c)}</Box> : Bubble(ui, c)}
      <Box flexGrow={1} flexShrink={1} minWidth={0} {...(s.isTerminal || c.link === '' ? {} : { marginLeft: -BUTTON_PAD })}>
        {c.link === '' ? <Text wrap="truncate-end" maxLines={1}>{name}</Text> : <Button key={`line-chat-${c.id}`} plain label={`${name} ↗`} onPress={() => act.goTo(c)} />}
      </Box>
      <Box flexShrink={0} {...(s.isTerminal ? {} : { paddingRight: BUTTON_PAD })}>{ChatWord(ui, c)}</Box>
    </Box>
  )
}

/** Between this chat's own things and the other chats: their name, and a line. */
const Divider = (ui: Ui, s: Scene, label: string): RenderElement => {
  const { Box, Text } = ui
  if (s.isTerminal) return <Text wrap="truncate-end" maxLines={1} dimColor>{`${label} ${'─'.repeat(Math.max(1, s.columns - label.length - 1))}`}</Text>
  return (
    <Box flexDirection="row" alignItems="center" columnGap={1} width="100%" paddingTop={0.35} paddingLeft={0.6}>
      <Box flexShrink={0}><Text size="caption" dimColor>{label}</Text></Box>
      <Box flexGrow={1} height={0.05} backgroundColor="promptBorder" />
    </Box>
  )
}

const LineRow = (ui: Ui, s: Scene, r: Row, isMoving: boolean, nameW: number, act: Actions): RenderElement => {
  const { Box, Text, Svg } = ui
  const trackW = trackIn(s)
  const hasWords = s.columns >= 50
  const isLoud = isPressing(r)
  const name = cutTo(r.name, 60)
  // A word cut in its middle, or a note of two letters, says nothing: shorter words then, and no note.
  const room = rowRoom(s) - nameW
  const word = columnsOf(s, r.word, 13) > room + 1 ? r.word.replace('running a command', 'command') : r.word
  const note = r.note !== '' && columnsOf(s, word, 13) + 1 + Math.min(7, columnsOf(s, r.note, 13)) <= room ? `  ${cutTo(r.note, 60)}` : ''
  return (
    <Box flexDirection="column" width="100%">
      <Box flexDirection="row" alignItems="center" columnGap={1} width="100%">
        {r.kind && Svg ? <Box width={MARK} flexShrink={0} justifyContent="center">{Crab(ui, r.kind, false, isMoving ? `line-${r.key}` : '')}</Box> : <Box flexShrink={0}><Text color={r.tone ?? 'suggestion'}>●</Text></Box>}
        <Box {...(hasWords ? { width: nameW, flexShrink: 0 } : { flexGrow: 1, flexShrink: 1 })} minWidth={0} overflow="hidden">
          <Text wrap="truncate-end" maxLines={1} {...(isLoud && !hasWords ? { color: r.tone! } : {})}>{name}</Text>
        </Box>
        {hasWords && (
          <Box flexGrow={1} flexShrink={1} minWidth={0} overflow="hidden" {...(s.isTerminal ? {} : { paddingBottom: 0.1 })}>
            <Text size="footnote" wrap="truncate-end" maxLines={1}><Text {...(isLoud ? { color: r.tone! } : {})}>{word}</Text>{note !== '' && <Text dimColor>{note}</Text>}</Text>
          </Box>
        )}
        {trackW > 0 && r.track && <Box width={trackW} flexShrink={0} flexDirection="column">{r.track(trackW * PX, isMoving)}</Box>}
        {!hasWords && r.short && <Box flexShrink={0}><Text size="footnote" {...(isLoud ? { color: r.tone! } : { dimColor: true })}>{r.short}</Text></Box>}
        <Box {...(r.since === null && !hasWords ? {} : { width: s.isTerminal ? 9 : 7 })} flexShrink={0} justifyContent="flex-end">{r.since !== null && Clock(ui, s, `line-${r.key}`, r.since, null)}</Box>
        {Ending(ui, s, 'running', r.target, act, IN_LINE)}
      </Box>
      {StopQuestion(ui, s, r.target, act, IN_LINE)}
    </Box>
  )
}

/** The most rows under the line: what is above the prompt pushes the chat up. */
const MOST_ROWS = 6
/** How tall the rows under the line are, for the slide. */
const openLines = (rows: number, counts: number, hasDivider: boolean): number => 0.65 + rows * 1.3 + counts * 1.5 + (hasDivider ? 1.2 : 0)

/** One line, always the same height, so the prompt under it never moves; More puts a row for each thing under it. */
export const Band = (ui: Ui, s: Scene, act: Actions | null, maxRows = 20): RenderElement => {
  const { Box, Text, Button, Svg } = ui
  const lead = leadOf(s)
  const purse = newPurse()
  const asking = s.others.filter(c => c.state === 'needs_input')
  const isNarrow = s.columns < 60
  const askLabel = isNarrow ? `${asking.length} waiting` : asking.length === 1 ? '1 chat needs you' : `${asking.length} chats need you`
  const all = act ? rowsOf(ui, s) : []
  // A narrow line has no room for the Stop of what it is about, so that keeps its row.
  const rows = all.filter(r => r.key !== lead.about || (isNarrow && (s.view.isTall || s.view.slide === 'closing') && all.length > 1))
  // With room for less than a row and the count of the rest, the line stays alone.
  const canOpen = rows.length > 0 && maxRows >= (rows.some(r => r.chat) ? 5 : 3)
  const isTall = s.view.isTall && canOpen
  // On their way shut the rows are still there, under a line that is folded already.
  const canSlide = canSlideIn(ui, s) && canOpen
  const slide = canSlide && s.view.slide === (s.view.isTall ? 'opening' : 'closing') ? s.view.slide : ''
  // The line, the divider, the count of the rest and a question need room too.
  const shown = isTall || slide !== '' ? pickRows(rows, s.view.askStop, Math.max(1, Math.min(MOST_ROWS, maxRows - 4))) : []
  // What the line is about is stopped from the line: once it is open, or where there is nothing to open.
  const own = (isTall && !isNarrow) || !canOpen ? all.find(r => r.key === lead.about)?.target ?? null : null
  // A workflow's name leaves room for its bar.
  const title = lead.bar ? cutTo(lead.title, Math.max(12, Math.floor(s.columns * 0.3))) : lead.busy && Svg ? cutTo(lead.title, Math.max(20, Math.floor(s.columns * 0.36))) : lead.title
  // Once open, the chat's own row says it.
  const waiting = act && (isTall ? shown.filter(r => r.chat?.state === 'needs_input').length : 0) < asking.length ? asking[0] : undefined
  const least = lead.bar ? widthOf(lead.bar.pill, 14) : 0
  const askPx = widthOf(askLabel, 14) + 24
  const titlePx = Math.min(widthOf(title, 15), lead.bar ? Infinity : 160)
  // On the narrowest line a chat that waits takes the place of More: the panel has the rows too.
  const isSwap = isNarrow && !isTall && widthIn(s) - CRAB_W * BIG - 4 * PX - 72 - 48 - askPx < 60
  const bare = CRAB_W * BIG + titlePx + (act ? 72 : 0) + (own ? 48 + PX : 0) + 4 * PX
  // Trouble here is told before a chat that waits, and shorter where there is no room.
  const isTrouble = lead.bar !== null && lead.bar.look !== 'live'
  const besideAsk = widthIn(s) - bare - (canOpen && !isSwap ? 48 : 0) - askPx
  // That this chat itself waits comes before that, uncut.
  const needsYou = lead.bar === null && lead.kind === 'other' && lead.tone === 'warning' && (s.board.main.waitingFor !== '' || askersOf(s.board).length > 0)
  const leastTitle = needsYou ? widthOf('Needs you', 15) + 6 : 60
  const asked = isTrouble && besideAsk < widthOf(lead.bar!.brief, 14) || besideAsk + titlePx < leastTitle ? undefined : waiting
  const hasTall = canOpen && !(isSwap && asked)
  const fixed = bare + (hasTall ? 48 : 0) + (asked ? askPx : 0)
  // Room for a clock that still grows, so that the bar does not change with it.
  const ticks = lead.since !== null && s.now - lead.since < 3_600_000 ? '00:00' : '00:00:00'
  const spareWith = (end: string) => widthIn(s) - fixed - (end !== '' || lead.since !== null ? widthOf(end || ticks, 14) + PX : 0)
  // A bar needs room for its words and for some dots that move beside them. It goes before the time does.
  const barPx = lead.bar && Svg ? Math.ceil((widthOf(lead.bar.pill, 13) + 66) / 4) * 4 : 0
  const need = barPx > 0 && widthIn(s) - fixed >= barPx ? barPx : least
  const busyPx = lead.busy && Svg ? Math.max(64, lead.busy.pill === '' ? 0 : Math.ceil((widthOf(lead.busy.pill, 13) + 48) / 4) * 4) : 0
  // What a long name takes over the room counted for it.
  const overPx = widthOf(title, 15) - Math.min(widthOf(title, 15), 160)
  // Short of room, the time left is said shorter and the other workflows go; a chat that waits is always told.
  const short = lead.end.replace('about ', '~')
  const end = isNarrow || spareWith(lead.end) < need ? short : lead.end
  // A terminal's line is not measured this closely.
  const isTold = s.isTerminal
  // Shorter still, the time goes and then the bar's words: a workflow is always called by its name.
  const hasTime = (end !== '' || lead.since !== null) && (lead.bar === null ? isTold || !(busyPx > 0 && spareWith(end) - overPx < busyPx && widthIn(s) - fixed - overPx >= busyPx) && spareWith(end) + Math.min(widthOf(title, 15), 160) >= Math.min(widthOf(title, 15), 118) : spareWith(end) >= need)
  const spare = hasTime ? spareWith(end) : widthIn(s) - fixed
  const pill = !lead.bar ? '' : spare >= least ? lead.bar.pill : isTrouble || spare >= widthOf(lead.bar.brief, 14) ? lead.bar.brief : ''
  const morePx = widthOf(lead.more, 14) + 2 * PX
  // Once open, the other workflows have rows.
  const hasMore = !isTall && lead.bar !== null && lead.more !== '' && spare - morePx >= (Svg ? barPx : least)
  const barW = Math.floor((spare - (hasMore ? morePx : 0)) / 4) * 4
  // Work without a measure has a bar that only moves; where that has no room, the words alone.
  // It says no file or command: with those beside it, the bar would change its size at every step.
  const busyW = busyPx === 0 || spare - overPx < busyPx ? 0 : Math.floor((spare - overPx) / 4) * 4
  // Words that would be cut to a stump go, but not one that warns; the name before them stays whole.
  const wordRoom = spare + Math.min(widthOf(title, 15), 160) - widthOf(lead.title, 15)
  const isQuiet = lead.bar === null && lead.tone === 'warning' && /quiet/.test(lead.more)
  const isFitting = wordRoom >= (lead.less ? widthOf(lead.more, 14) : Math.min(90, widthOf(lead.more, 14)))
  const words = lead.bar ? pill : s.isTerminal || isFitting ? lead.more : isQuiet ? 'quiet' : lead.less?.find(x => widthOf(x, 14) <= wordRoom) ?? ''
  // Only a bar needs a long name cut to size; elsewhere it takes what room there is.
  // Red with no reason beside it would only alarm.
  const isCut = !s.isTerminal && !isFitting && !lead.bar
  const name = lead.bar && pill !== '' || busyW > 0 ? title : isCut && lead.tone === 'error' && lead.kind === 'done' ? 'Last one failed' : isCut && wordRoom < 0 && needsYou ? 'Needs you' : lead.title
  // In a terminal a long name is cut, not what is said of it.
  const hasTail = s.isTerminal && needsYou && name.endsWith(NEEDS_OK)
  // The desktop app takes a plain row of words and buttons apart, sets the words on their baseline and
  // lets it all wrap. It leaves a row alone that says how wide it is.
  const line = (
    <Box flexDirection="row" alignItems="center" columnGap={1} width="100%">
      {Svg ? Crab(ui, lead.kind, lead.kind === 'done', 'band', BIG) : <Box flexShrink={0}><Text color={lead.tone}>●</Text></Box>}
      <Box flexShrink={busyW > 0 || !lead.bar && wordRoom >= 0 && !isQuiet || lead.bar && pill !== '' && spare >= (isTrouble ? widthOf(lead.bar.brief, 14) : 0) ? 0 : 1} minWidth={0}>
        <Text size="heading" weight="semibold" wrap="truncate-end" maxLines={1} {...(lead.tone === 'error' || lead.tone === 'warning' ? { color: lead.tone } : {})}>{hasTail ? name.slice(0, -NEEDS_OK.length) : name}</Text>
      </Box>
      {hasTail && <Box flexShrink={0} marginLeft={-1}><Text color="warning">{NEEDS_OK}</Text></Box>}
      <Box flexGrow={1} flexShrink={words === 'quiet' || isTrouble && pill === lead.bar?.brief ? 0 : 1} minWidth={0} overflow="hidden">
        {lead.bar !== null && Svg && barW >= barPx
          ? Picture(ui, lead.bar.look !== 'bad' && s.board.main.waitingFor === '' && askersOf(s.board).length === 0 ? 'bar' : '', { width: barW, height: BAR_H, alt: lead.bar.pill }, { draw: 'bar', facts: [barW, lead.bar.value, lead.bar.ahead, lead.bar.pill, lead.bar.look] })
          : busyW > 0
          ? Picture(ui, 'busy', { width: busyW, height: BAR_H, alt: lead.busy!.pill || 'working' }, { draw: 'busy', facts: [busyW, lead.busy!.pill, lead.busy!.look] })
          : <Text wrap="truncate-end" maxLines={1} {...(lead.bar?.look === 'bad' ? { color: 'error' as const } : lead.bar?.look === 'warn' || isQuiet || lead.less ? { color: 'warning' as const } : { dimColor: true })}>{words}</Text>}
      </Box>
      {hasMore && <Box flexShrink={0} paddingRight={1}><Text dimColor>{lead.more}</Text></Box>}
      {hasTime && (
        <Box flexShrink={0}>{end !== '' ? <Text dimColor tabular>{end}</Text> : Clock(ui, s, 'band', lead.since!, null)}</Box>
      )}
      {act && asked && <Box flexShrink={0}><Button key="asking" plain label={askLabel} onPress={() => (asking.length === 1 && asked.link ? act.goTo(asked) : act.openPane())}><Box {...(s.isTerminal ? {} : { paddingX: BUTTON_PAD })}><Text color="warning">{askLabel}</Text></Box></Button></Box>}
      {act && own && StopButton(ui, s, own, act, IN_LINE)}
      {act && hasTall && <Button key="tall" plain dimColor label={s.view.isTall ? 'Less' : 'More'} onPress={() => act.set({ isTall: !s.view.isTall, askStop: '', slide: s.surface !== 'desktop' ? '' : s.view.isTall ? 'closing' : 'opening' })} />}
      {act && <Button key="open" plain label="Timeline" onPress={act.openPane} />}
    </Box>
  )
  // A question stays until it is answered, also when the line has turned to something else.
  // While the rows slide shut, the row still has it.
  const pending = act && !isTall && slide === '' ? all.find(r => r.target !== null && IN_LINE + r.target.id === s.view.askStop)?.target ?? null : own
  const question = act ? StopQuestion(ui, s, pending, act, IN_LINE) : null
  if (!act || !isTall && slide === '') return question ? <Box flexDirection="column" width="100%">{line}{question}</Box> : line
  const chats = shown.filter(r => r.chat)
  const mine = shown.filter(r => !r.chat)
  const mineCut = rows.filter(r => !r.chat).length - mine.length
  const chatCut = rows.length - shown.length - mineCut
  const nameW = nameWidth(s, shown)
  const meters = metersOf(s.fill, s.limits, s.now)
  // Where the room is short the rows matter more.
  const hasMeters = meters.length > 0 && maxRows >= shown.length + 7
  const Rest = (words: string) => <Box {...(Svg ? { paddingLeft: MARK + 1 } : {})}><Text size="footnote" dimColor>{words}</Text></Box>
  const hasChats = chats.length + chatCut > 0
  const lines = openLines(mine.length + chats.length, (mineCut > 0 ? 1 : 0) + (chatCut > 0 ? 1 : 0) + (hasMeters ? 1 : 0), hasChats)
  const under = (hung: { marginBottom?: number; flexShrink?: number }) => (
    <Box flexDirection="column" width="100%" {...(s.isTerminal ? {} : { rowGap: 0.3, paddingTop: 0.65 })} {...hung}>
      {mine.map(r => LineRow(ui, s, r, true, nameW, act))}
      {mineCut > 0 && Rest(`and ${mineCut} more in Timeline`)}
      {hasMeters && MeterLine(ui, s, meters)}
      {hasChats && Divider(ui, s, chats.length + chatCut > 1 ? 'Other chats' : 'Other chat')}
      {chats.map(r => LineChat(ui, s, r.chat!, act))}
      {chatCut > 0 && Rest(chats.length > 0 ? `and ${plural(chatCut, 'more chat')} in Timeline` : `${plural(chatCut, 'other chat')} in Timeline`)}
    </Box>
  )
  return (
    <Box flexDirection="column" width="100%">
      {line}
      {question && (s.isTerminal ? question : <Box flexDirection="column" width="100%" paddingTop={0.65}>{question}</Box>)}
      {canSlide ? Sliding(ui, { name: 'line', to: isTall ? 1 : 0, lines, isMoving: slide !== '' }, under) : under({})}
    </Box>
  )
}

/** How things stand, in words: trouble first. */
const standingOf = (b: Board, now: number): { text: string; note: string; tone: Color } => {
  const head = headlineOf(b, now)
  const running = b.agents.filter(a => a.status === 'running')
  const quiet = running.filter(a => healthOf(a, now) === 'quiet').length
  if (head.tone === 'warning' || head.tone === 'error' && running.length > 0) return { text: head.text, note: head.isAsk ? head.more : '', tone: head.tone }
  if (quiet > 0) return { text: `${plural(quiet, 'agent')} ${quiet === 1 ? 'has' : 'have'} gone quiet`, note: '', tone: 'warning' }
  const lost = b.agents.filter(a => a.status === 'failed' && b.runs.some(r => r.id === a.runId && r.status === 'running'))
  const failed = lost.length
  if (failed === 1) return { text: `1 agent failed: ${cutTo(lost[0]!.name, 60)}`, note: '', tone: 'warning' }
  if (failed > 0) return { text: `${plural(failed, 'agent')} failed, ${running.length > 0 ? `${running.length} still working` : 'the workflow goes on'}`, note: '', tone: 'warning' }
  if (running.length > 0 || b.runs.some(r => r.status === 'running')) return { text: 'Working normally', note: '', tone: 'text' }
  if (b.main.isWorking) return { text: 'Claude is working', note: '', tone: 'text' }
  if (b.tasks.some(t => t.status === 'running')) return { text: 'Running in the background', note: '', tone: 'text' }
  return { text: head.text, note: head.more, tone: head.tone === 'error' ? 'error' : 'text' }
}

/** Lit while alerts are on, grey with a struck bell while they are off; between the two they come without a sound. Each press goes on to the next. */
const AlertsSwitch = (ui: Ui, s: Scene, act: Actions): RenderElement => {
  const { Box, Text, Button } = ui
  const isOn = s.view.hasAlerts
  const hasSound = s.view.hasSound !== false
  const label = !isOn ? 'Alerts off' : hasSound ? 'Alerts on' : 'Alerts silent'
  const press = () => act.setAlerts(!isOn || hasSound, !isOn)
  if (s.isTerminal) return <Button key="alerts" plain onPress={press}><Text {...(isOn ? { color: 'success' as const } : { dimColor: true })}>{label}</Text></Button>
  // The last character asks for the plain bell of the font, not the emoji.
  return (
    <Box flexShrink={0}>
      <Button key="alerts" plain label={label} onPress={press}>
        <Box paddingX={1.2} paddingY={0.2} borderStyle="round" borderColor={isOn ? 'rgba(74, 179, 122, 0.45)' : 'rgba(127, 127, 127, 0.3)'} backgroundColor={isOn ? 'rgba(74, 179, 122, 0.16)' : 'rgba(127, 127, 127, 0.1)'}>
          <Text size="footnote" weight="medium" {...(isOn ? { color: 'success' as const } : { dimColor: true })}>{`${isOn ? '\u{1F514}' : '\u{1F515}'}\uFE0E  ${label}`}</Text>
        </Box>
      </Button>
    </Box>
  )
}

const MOTIONS: Record<Motion, { label: string; next: Motion }> = {
  full: { label: 'Animated', next: 'still' },
  still: { label: 'Still', next: 'light' },
  light: { label: 'Text only', next: 'full' },
}
/** How much moves: each press goes on to the next. */
const MotionSwitch = (ui: Ui, s: Scene, act: Actions): RenderElement => {
  const { Box, Text, Button } = ui
  const { label, next } = MOTIONS[s.view.motion ?? 'full']
  const press = () => act.set({ motion: next })
  return (
    <Box flexShrink={0}>
      <Button key="motion" plain label={label} onPress={press}>
        <Box paddingX={1.2} paddingY={0.2} borderStyle="round" borderColor="rgba(127, 127, 127, 0.3)" backgroundColor="rgba(127, 127, 127, 0.1)">
          <Text size="footnote" weight="medium" dimColor>{label}</Text>
        </Box>
      </Button>
    </Box>
  )
}

/** The purple of the pictures, between that of light and of dark: a box cannot tell them apart. */
const METER = '#7d79e8'
/** How full the chat is and what is used of the limits, side by side or, in a narrow panel, one under the other. */
const Meters = (ui: Ui, s: Scene): RenderElement | null => {
  const { Box, Text, Svg } = ui
  const meters = metersOf(s.fill, s.limits, s.now)
  if (meters.length === 0) return null
  // A terminal gives the panel a few lines only, and those are for the work.
  if (s.isTerminal) return MeterLine(ui, s, meters, true)
  const Bar = (m: Meter) => <Box width={`${Math.min(100, m.percent)}%`} height={0.3} backgroundColor={m.tone === 'suggestion' ? METER : m.tone} />
  const Value = (m: Meter) => <Text size="footnote" weight="semibold" tabular {...(m.tone === 'suggestion' ? {} : { color: m.tone })}>{`${m.percent}%`}</Text>
  const isBeside = s.columns >= 20 * meters.length
  const Note = (m: Meter) => <Text size="footnote" dimColor wrap="truncate-end" maxLines={1}>{m.note}</Text>
  return (
    <Box flexDirection={isBeside ? 'row' : 'column'} columnGap={2} rowGap={0.35} width="100%" paddingY={0.2}>
      {meters.map(m => (
        <Box flexDirection="column" flexGrow={1} flexShrink={1} width={isBeside ? `${Math.floor(100 / meters.length)}%` : '100%'} minWidth={0} rowGap={0.15}>
          <Box flexDirection="row" alignItems="center" justifyContent="space-between" columnGap={1} width="100%">
            <Box flexShrink={1} minWidth={0}><Text size="footnote" dimColor wrap="truncate-end" maxLines={1}>{m.label}</Text></Box>
            <Box flexDirection="row" columnGap={1} flexShrink={0}>{!isBeside && m.note !== '' && Note(m)}{Value(m)}</Box>
          </Box>
          {/* With words alone there are no bars. */}
          {Svg && <Box width="100%" height={0.3} backgroundColor="rgba(127, 127, 127, 0.25)" overflow="hidden">{Bar(m)}</Box>}
          {isBeside && m.note !== '' && Note(m)}
        </Box>
      ))}
    </Box>
  )
}

/** The same in one line of small words, for under the rows above the prompt; where it `wraps` it is told in full, over more lines if need be. The limits come first: they matter to every chat. */
const MeterLine = (ui: Ui, s: Scene, meters: Meter[], wraps = false): RenderElement => {
  const { Box, Text, Svg } = ui
  const all = [...meters.filter(m => m.key !== 'context'), ...meters.filter(m => m.key === 'context')]
  // In full, without the time, and by its short name: the longest that has room for all of them.
  const ways: ((m: Meter) => string)[] = [
    m => `${m.label} ${m.percent}%${m.note && m.key !== 'context' ? `, ${m.note}` : ''}`,
    m => `${m.label} ${m.percent}%`,
    m => `${cutTo(shortOf(m), 12)} ${m.percent}%`,
  ]
  const room = (s.isTerminal ? s.columns : widthIn(s) / PX) - (Svg ? MARK + 1 : 0)
  const wide = (says: (m: Meter) => string, of: Meter[]) => of.reduce((sum, m) => sum + columnsOf(s, says(m), 13) + 2, -2)
  const says = wraps ? ways[0]! : ways.find(way => wide(way, all) <= room) ?? ways[2]!
  // Still too long, those that are far from full go first.
  const shown = [...all]
  while (!wraps && shown.length > 1 && wide(says, shown) > room) shown.splice(shown.indexOf(shown.reduce((x, y) => (y.percent <= x.percent ? y : x))), 1)
  return (
    <Box flexDirection="row" columnGap={2} width="100%" {...(wraps ? { flexWrap: 'wrap' as const } : { overflow: 'hidden' as const })} {...(Svg ? { paddingLeft: MARK + 1 } : {})}>
      {shown.map(m => <Box flexShrink={wraps ? 1 : 0} minWidth={0}><Text size="footnote" wrap="truncate-end" maxLines={1} {...(m.tone === 'suggestion' ? { dimColor: true } : { color: m.tone })}>{says(m)}</Text></Box>)}
    </Box>
  )
}

/** The top of the pane: how things stand, then how much of what is running. */
const Summary = (ui: Ui, s: Scene, act: Actions): RenderElement => {
  const { Box, Text, Button, Svg } = ui
  const { board: b, now } = s
  const at = standingOf(b, now)
  const lead = leadOf(s)
  const running = b.agents.filter(a => a.status === 'running')
  const counts = [b.runs.filter(r => r.status === 'running').length, running.length, b.tasks.filter(t => t.status === 'running').length] as const
  const isBusy = counts.some(n => n > 0)
  const isTight = s.columns < 56
  const usd = s.chatUsd > 0 ? `${dollarsOf(s.chatUsd)}${s.isUsdPart ? '+' : ''}` : ''
  const tiles: { value: string; label: string; isOff?: boolean }[] = [
    { value: String(counts[0]), label: counts[0] === 1 ? 'workflow' : 'workflows', isOff: counts[0] === 0 },
    { value: String(counts[1]), label: counts[1] === 1 ? 'agent' : 'agents', isOff: counts[1] === 0 },
    { value: String(counts[2]), label: s.columns >= 60 || s.isTerminal ? 'in the background' : counts[2] === 1 ? 'task' : 'tasks', isOff: counts[2] === 0 },
    ...(usd && !s.isTerminal ? [{ value: usd, label: s.columns >= 60 ? 'cost of this chat' : 'this chat' }] : []),
  ]
  const note = usd === '' ? '' : `${isBusy && !s.isTerminal ? 'The cost is for this whole chat, agents included,' : `This chat so far: ${usd}`} at API prices. An estimate, not a bill.${s.isUsdPart ? ' Some of it ran on a model whose price is not known.' : ''}`
  return (
    <Box flexDirection="column" rowGap={s.isTerminal ? 0 : 0.4}>
      <Box flexDirection="row" alignItems="center" columnGap={1} width="100%">
        {Svg ? Crab(ui, lead.kind, lead.kind === 'done', 'top', BIG) : <Box flexShrink={0}><Text color={at.tone === 'text' ? (isBusy ? 'suggestion' : 'success') : at.tone}>●</Text></Box>}
        <Box flexGrow={1} flexShrink={1} minWidth={0}><Text size="title" weight="semibold" maxLines={3} {...(at.tone === 'text' ? {} : { color: at.tone })}>{at.text}</Text></Box>
        {!isTight && !s.isTerminal && MotionSwitch(ui, s, act)}
        {!isTight && AlertsSwitch(ui, s, act)}
      </Box>
      {isTight && <Box flexDirection="row" columnGap={1}>{!s.isTerminal && MotionSwitch(ui, s, act)}{AlertsSwitch(ui, s, act)}</Box>}
      {at.note !== '' && <Text size="footnote" dimColor>{at.note}</Text>}
      {isBusy && (s.isTerminal
        ? <Text wrap="truncate-end" maxLines={1}>{tiles.filter(t => !t.isOff).map(t => `${t.value} ${t.label}`).join('  ·  ')}</Text>
        : (
          <Box flexDirection="row" columnGap={1} width="100%" paddingTop={0.25}>
            {tiles.map(t => (
              <Box flexDirection="column" flexGrow={1} flexShrink={1} width={`${Math.floor(100 / tiles.length)}%`} minWidth={0} paddingX={s.columns < 50 ? 0.8 : 1.2} paddingY={0.4} borderStyle="round" borderColor="rgba(127, 127, 127, 0.18)" backgroundColor="rgba(127, 127, 127, 0.1)">
                <Text size="heading" weight="semibold" tabular wrap="truncate-end" maxLines={1} dimColor={t.isOff ?? false}>{t.value}</Text>
                <Text size="caption" dimColor wrap="truncate-end" maxLines={1}>{t.label}</Text>
              </Box>
            ))}
          </Box>
        ))}
      {Meters(ui, s)}
      {note !== '' && <Text size="footnote" dimColor>{note}</Text>}
    </Box>
  )
}

export const Pane = (ui: Ui, s: Scene, act: Actions): RenderElement => {
  const { Box, Text, Button } = ui
  const { board: b, view } = s
  const live = b.runs.filter(r => r.status === 'running').sort((x, y) => y.startedAt - x.startedAt)
  const past = b.runs.filter(r => r.status !== 'running').sort((x, y) => (y.endedAt ?? 0) - (x.endedAt ?? 0))
  const alone = b.agents.filter(a => a.runId === '')
  const tasks = [...b.tasks].sort((x, y) => Number(y.status === 'running') - Number(x.status === 'running') || y.startedAt - x.startedAt)
  const purse = newPurse()
  const chats = view.hasOthers ? s.others : s.hidden ?? []
  const isEmpty = b.runs.length + alone.length + tasks.length === 0
  return (
    <Box flexDirection="column" rowGap={s.isTerminal ? 0 : 0.4}>
      {Summary(ui, s, act)}
      {isEmpty && <Text dimColor>Workflows, agents and background tasks from this chat appear here as they start.</Text>}
      {live.map(run => RunSection(ui, s, purse, run, act))}
      {alone.length > 0 && Heading(ui, s, 'Agents')}
      {Crew(ui, s, purse, 'alone', alone, 0, alone.some(a => a.status === 'running') ? null : Math.max(0, ...alone.map(a => a.endedAt ?? 0)), act)}
      {tasks.length > 0 && Heading(ui, s, 'Background tasks')}
      {tasks.map(t => TaskRow(ui, s, purse, t, act))}
      {past.length > 0 && Heading(ui, s, 'Finished workflows')}
      {past.map(run => PastRun(ui, s, purse, run, act))}
      {Heading(ui, s, view.hasOthers ? 'Other chats' : 'Showing this chat only',
        <Button key="others" plain dimColor label={view.hasOthers ? 'Hide' : 'Show other chats'} onPress={() => act.set({ hasOthers: !view.hasOthers, moving: { others: view.hasOthers ? 'closing' : 'opening' } })} />)}
      {Fold(ui, s, { name: 'others', isOpen: view.hasOthers, lines: chats.length === 0 ? 1.25 : chats.reduce((sum, c) => sum + 1.42 + (chatWork(c) === '' ? 0 : SMALL) + (targetOfChat(c)?.id === view.askStop ? (s.columns < 100 ? 5.4 : 2.7) : 0), 0), gap: s.isTerminal ? 0 : 0.4 }, chats.length === 0
        ? [<Text dimColor>{s.hasApp ? 'No other chat is working or waiting for you.' : s.surface === 'desktop' ? 'Looking for your other chats…' : 'Other chats show only in the Claude desktop app.'}</Text>]
        : chats.map(c => ChatRow(ui, s, c, act)))}
    </Box>
  )
}
