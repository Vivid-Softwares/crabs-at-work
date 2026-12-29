// What the band and the pane show. Everything is the app's own text and buttons, so rows bend to
// the room there is; only the crabs and the pixel tracks are pictures (see svg.ts for why).
import type { ClientProps, Color, ElementConstructor, Elements, RenderElement, SvgProps } from 'claude-code'

import type { Agent, Board, Detail, OtherChat, Run, Status, Step, Task, View } from '../types'
import {
  type Health, type Kind, type Segment, SLOTS, byUrgency, callOf, clock, doingOf, healthOf, phaseNow, phasesOf, progressOf, segmentsOf, span,
  tokensOf, verbOf,
} from './core'
import { dollarsOf } from './cost'
import { aboutOf, leftOf } from './news'
import { CRAB_FRAMES } from './crab'
import type { FramesProps } from './frames'
import { BAR_H, CRAB_H, CRAB_W, type Drawing, LOOKS, type Look, TRACK_H, TWINKLE, drawn, swatchSvg, trackOf, widthOf, windowOf } from './svg'

/** `Svg` is missing in a terminal, `Client` in an editor and on a phone. */
export type Ui = Pick<Elements['desktop'], 'Box' | 'Text' | 'Button'> & {
  Svg?: ElementConstructor<SvgProps> | undefined
  Client?: ElementConstructor<ClientProps> | undefined
  /** False where moving pictures failed: they stand still then. */
  canMove?: boolean
}
export type Actions = {
  openPane: () => unknown
  set: (change: Partial<View>) => unknown
  goTo: (chat: OtherChat) => unknown
  setAlerts: (isOn: boolean) => unknown
  showAgent: (id: string) => unknown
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

const TONE: Record<Look, Color> = { live: 'suggestion', ok: 'success', warn: 'warning', bad: 'error', off: 'inactive' }
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

export type Scene = {
  board: Board
  others: OtherChat[]
  view: View
  detail: Detail | null
  pace: number[]
  chatUsd: number
  /** Part of the chat ran on a model whose price is not known. */
  isUsdPart: boolean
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

/** The app counts about 8 CSS pixels to a column. */
const PX = 8
const widthIn = (s: Scene) => Math.max(200, Math.min(1600, s.columns * PX - 8))

// ---- Small parts

/** How long since `from`: running where the surface can, else said roughly. */
const Clock = (ui: Ui, s: Scene, key: string, from: number, to: number | null, x: { tone?: Color; isBold?: boolean } = {}): RenderElement => {
  const { Text, Client } = ui
  if (to === null && Client) return <Client key={`clock-${key}`} module="./clock.tsx" props={{ elapsed: Math.max(0, s.now - from), color: x.tone ?? 'text', isBold: x.isBold ?? false }} />
  return <Text tabular color={x.tone ?? 'text'} weight={x.isBold ? 'semibold' : 'regular'}>{to === null ? span(s.now - from) : clock(to - from)}</Text>
}

/** A picture; with a `key` it moves, by a round of still frames, where the surface can. Null where it has no pictures. */
const Picture = (ui: Ui, key: string, x: { frames: number; every: number; width: number; height: number; alt?: string; isWide?: boolean }, drawing: Drawing): RenderElement | null => {
  const { Svg, Client } = ui
  if (!Svg) return null
  if (key === '' || !Client || ui.canMove === false) return <Svg source={drawn(drawing, null)} alt={x.alt ?? ''} width={x.width} height={x.height} />
  const props: FramesProps = { drawing, frames: x.frames, every: x.every, width: x.width, height: x.height, alt: x.alt ?? '', isCentred: !x.isWide }
  // A Client is a line tall if nothing is said: a track is told to be less, the rest sit in its middle.
  return x.isWide
    ? <Client key={`moves-${key}`} module="./frames.tsx" props={props} width="100%" height={0.65} />
    : <Client key={`moves-${key}`} module="./frames.tsx" props={props} />
}
const TWINKLES = { frames: TWINKLE, every: 500 }

const Crab = (ui: Ui, kind: Kind, isAsleep = false, key = ''): RenderElement | null => {
  const { Box, Svg } = ui
  if (!Svg) return null
  return <Box flexShrink={0}>{Picture(ui, isAsleep ? '' : key, { frames: CRAB_FRAMES, every: 250, width: CRAB_W, height: CRAB_H }, { draw: 'crab', facts: [kind, isAsleep] })}</Box>
}

const segmentTone = (kind: Segment['kind'], health: Health): Color | undefined =>
  kind === 'none' ? undefined : kind === 'silent' ? 'promptBorder' : kind === 'tail' || (health !== 'quiet' && health !== 'stuck') ? TONE[LOOKS[health]] : 'suggestion'

const Track = (ui: Ui, s: Scene, a: Agent, from: number, to: number, isMoving: boolean): RenderElement | null => {
  const { Box } = ui
  const width = widthIn(s)
  if (!s.isTerminal) return Picture(ui, isMoving ? `track-${a.id}` : '', { ...TWINKLES, width, height: TRACK_H, isWide: true }, { draw: 'track', facts: trackOf(width, a, from, to, s.now) })
  const health = healthOf(a, s.now)
  return (
    <Box flexDirection="row" height={1} overflow="hidden">
      {segmentsOf(a, from, to, s.now).map(x => {
        const tone = segmentTone(x.kind, health)
        return <Box width={`${(x.slots * 100) / SLOTS}%`} height={1} {...(tone ? { backgroundColor: tone } : {})} />
      })}
    </Box>
  )
}

const MARKS: Record<Exclude<Status, 'running'>, string> = { done: '✓', failed: '✕', stopped: '■' }

/** The end of every row: Stop while it runs, how it ended after. */
const Ending = (ui: Ui, s: Scene, status: Status, target: Target | null, act: Actions): RenderElement => {
  const { Box, Text, Button } = ui
  return (
    <Box width={s.isTerminal ? 8 : 7} flexShrink={0} justifyContent="flex-end">
      {status !== 'running' && <Text color={TONE[LOOKS[status]]}>{MARKS[status]}</Text>}
      {target && <Button key={`stop-${target.id}`} plain dimColor label="Stop" onPress={() => act.set({ askStop: s.view.askStop === target.id ? '' : target.id })} />}
    </Box>
  )
}

/** The question before anything is stopped, right under what it is about. */
const StopQuestion = (ui: Ui, s: Scene, target: Target | null, act: Actions): RenderElement | null => {
  const { Box, Text, Button } = ui
  if (!target || s.view.askStop !== target.id) return null
  const isKnown = target.taskId !== ''
  return (
    <Box flexDirection="row" flexWrap="wrap" alignItems="center" justifyContent="flex-end" columnGap={1}>
      <Text color="warning">{isKnown ? target.ask : 'This began before Timeline was loaded, so it cannot be stopped from here. Ask Claude to stop it.'}</Text>
      <Box flexDirection="row" flexShrink={0} columnGap={1}>
        {isKnown && <Button key={`yes-${target.id}`} variant="primary" label="Yes, stop it" onPress={() => act.stop(target)} />}
        <Button key={`no-${target.id}`} label={isKnown ? 'Keep going' : 'OK'} onPress={() => act.set({ askStop: '' })} />
      </Box>
    </Box>
  )
}

const Heading = (ui: Ui, text: string, end: RenderElement | null = null): RenderElement => {
  const { Box, Text } = ui
  return (
    <Box flexDirection="row" alignItems="center" justifyContent="space-between" columnGap={1} marginTop={1}>
      <Text weight="semibold">{text}</Text>
      {end}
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

/** What an agent did last, under its row. */
const Steps = (ui: Ui, s: Scene, a: Agent): RenderElement => {
  const { Box, Text } = ui
  const d = s.detail?.agentId === a.id ? s.detail : null
  const cost = costOfAll([a])
  const facts = [a.tokens ? `${tokensOf(a.tokens)} tokens` : '', a.usd ? `${cost} at API prices` : cost].filter(Boolean).join(' · ')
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
  const isOpen = s.view.openAgent === a.id
  const word = wordOf(a, now)
  // Every letter counts towards what the app draws, so none is sent that the row has no room for.
  const room = Math.min(90, s.columns)
  const name = cutTo(a.name, Math.max(70, room))
  const note = isOver ? '' : cutTo(callOf(a)?.note ?? '', Math.max(60, room))
  const facts = [a.calls > 0 ? plural(a.calls, 'step') : '', costOfAll([a])].filter(Boolean).join(' · ')
  const target = targetOfAgent(a)
  return (
    <Box flexDirection="column" rowGap={s.isTerminal ? 0 : 0.2} paddingY={s.isTerminal ? 0 : 0.25}>
      <Box flexDirection="row" alignItems="center" columnGap={1}>
        {Crab(ui, doingOf(a, now).kind, isOver, isMoving ? a.id : '')}
        <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
          <Button key={`agent-${a.id}`} plain onPress={() => act.showAgent(isOpen ? '' : a.id)}>
            <Box flexDirection="column">
              <Text weight="medium" wrap="truncate-end" maxLines={1} dimColor={isOver}>{`${isOpen ? '▾' : '▸'} ${name}`}</Text>
              <Text size="footnote" wrap="truncate-end" maxLines={1}><Text {...(word.tone ? { color: word.tone } : {})}>{word.text}</Text>{note && <Text dimColor>{`  ${note}`}</Text>}</Text>
            </Box>
          </Button>
        </Box>
        <Box flexDirection="column" flexShrink={0} alignItems="flex-end">
          {Clock(ui, s, a.id, a.startedAt, a.endedAt, { isBold: !isOver })}
          {facts !== '' && <Text size="footnote" dimColor tabular>{facts}</Text>}
        </Box>
        {Ending(ui, s, a.status, target, act)}
      </Box>
      {Track(ui, s, a, win.from, win.to, isMoving)}
      {StopQuestion(ui, s, target, act)}
      {isOpen && Steps(ui, s, a)}
    </Box>
  )
}

/** How to read a track, and the times at its two ends. */
const Key = (ui: Ui, s: Scene, from: number, to: number, isLive: boolean, troubles: Health[]): RenderElement => {
  const { Box, Text, Svg } = ui
  const items: [string, number, Look, Color][] = [['working', 0.92, 'live', 'suggestion'], ['thinking', 0.24, 'live', 'promptBorder'], ['too quiet', 1, 'warn', 'warning'], ['may be stuck', 1, 'bad', 'error']]
  const shown = items.filter((_, i) => i < 2 || troubles.includes(i === 2 ? 'quiet' : 'stuck'))
  const Dim = (text: string) => <Text size="caption" dimColor wrap="truncate-end" maxLines={1}>{text}</Text>
  return (
    <Box flexDirection="row" alignItems="center" justifyContent="space-between" columnGap={1}>
      <Box flexShrink={0}>{Dim(isLive ? `${span(s.now - from)} ago` : 'start')}</Box>
      <Box flexDirection="row" flexWrap="wrap" justifyContent="center" columnGap={2}>
        {shown.map(([label, density, look, tone]) => (
          <Box flexDirection="row" alignItems="center" columnGap={0.7}>
            {Svg ? <Svg source={swatchSvg(density, look)} alt="" width={18} height={TRACK_H} /> : <Text color={tone}>■</Text>}
            {Dim(label)}
          </Box>
        ))}
      </Box>
      <Box flexShrink={0}>{Dim(isLive ? 'now' : span(to - from))}</Box>
    </Box>
  )
}

/** Agents over one stretch of time: those at work, then a fold of the finished. */
const Crew = (ui: Ui, s: Scene, purse: Purse, id: string, agents: Agent[], since: number, until: number | null, act: Actions): (RenderElement | null)[] => {
  const { Text, Button } = ui
  if (agents.length === 0) return []
  const { now, view } = s
  const live = byUrgency(agents.filter(a => a.status === 'running'), now)
  const over = agents.filter(a => a.status !== 'running').sort((x, y) => (y.endedAt ?? 0) - (x.endedAt ?? 0))
  // A workflow taken up again has agents from its earlier go: the time shown is that of this one.
  const starts = agents.map(a => Math.max(a.startedAt, since))
  const win = until === null ? windowOf(starts, now) : { from: Math.min(...starts), to: until }
  const shownLive = live.slice(0, purse.live)
  const shownOver = view.isDoneFolded ? [] : over.slice(0, Math.max(LEAST_OVER, purse.over))
  purse.live -= shownLive.length
  purse.over = Math.max(0, purse.over - shownOver.length)
  const rest = live.length - shownLive.length + (view.isDoneFolded ? 0 : over.length - shownOver.length)
  return [
    Key(ui, s, win.from, win.to, until === null, live.map(a => healthOf(a, now))),
    ...shownLive.map(a => AgentRow(ui, s, purse, a, win, act)),
    over.length > 0 ? <Button key={`done-${id}`} plain dimColor label={`${view.isDoneFolded ? '▸' : '▾'} Finished · ${over.length}`} onPress={() => act.set({ isDoneFolded: !view.isDoneFolded })} /> : null,
    ...shownOver.map(a => AgentRow(ui, s, purse, a, win, act)),
    rest > 0 ? <Text size="footnote" dimColor>{`and ${rest} more`}</Text> : null,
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
  const width = Math.floor((widthIn(s) - (across - 1) * gap * PX) / across)
  return (
    <Box flexDirection="row" flexWrap="wrap" columnGap={gap} rowGap={s.isTerminal ? 0 : 0.4}>
      {phases.map((p, n) => {
        const isBad = run.status !== 'running' && run.status !== 'done' && p.state === 'now'
        const look: Look = isBad ? (run.status === 'stopped' ? 'off' : 'bad') : p.state === 'done' ? 'ok' : 'live'
        const share = p.total === 0 ? 0 : p.done / p.total
        return (
          <Box flexDirection="column" width={Svg ? width / PX : Math.floor(s.columns / across) - gap} rowGap={s.isTerminal ? 0 : 0.15}>
            <Box flexDirection="row" justifyContent="space-between" columnGap={1}>
              <Text size="footnote" wrap="truncate-end" maxLines={1} weight={p.state === 'now' ? 'semibold' : 'regular'} dimColor={p.state === 'next'}>{p.title}</Text>
              <Box flexShrink={0}><Text size="footnote" tabular dimColor={p.state !== 'now'}>{p.total === 0 ? (run.status === 'running' ? 'to come' : 'not used') : `${p.done}/${p.total}`}</Text></Box>
            </Box>
            {Svg
              ? Picture(ui, p.state === 'now' && !isBad ? `phase-${run.id}-${n}` : '', { ...TWINKLES, width, height: TRACK_H, isWide: true }, { draw: 'phase', facts: [width, share, look, p.state === 'next' || p.total === 0] })
              : <Box height={1} backgroundColor="promptBorder" overflow="hidden"><Box height={1} width={`${Math.round(share * 100)}%`} backgroundColor={TONE[look]} /></Box>}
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
  const isLive = run.status === 'running'
  const left = leftOf(run, b.agents, s.pace, now)
  const tokens = mine.reduce((sum, a) => sum + (a.tokens ?? 0), 0)
  const cost = costOfAll(mine)
  const many = (status: Status, word: string) => {
    const n = mine.filter(a => a.status === status).length
    return n > 0 ? `${n} ${word}` : ''
  }
  const counts = [many('running', 'working'), many('done', 'done'), many('failed', 'failed'), many('stopped', 'stopped')].filter(Boolean).join(', ') || 'none yet'
  const target = targetOfRun(run, b.agents)
  return (
    <Box flexDirection="column" rowGap={s.isTerminal ? 0 : 0.4} marginTop={isLive ? 1 : 0}>
      {isLive && (
        <Box flexDirection="row" alignItems="center" columnGap={1}>
          <Box flexGrow={1} flexShrink={1} minWidth={0}><Text size="heading" weight="semibold" wrap="truncate-end" maxLines={1}>{run.name}</Text></Box>
          {Ending(ui, s, run.status, target, act)}
        </Box>
      )}
      {StopQuestion(ui, s, target, act)}
      {run.summary !== '' && <Text size="footnote" dimColor maxLines={2}>{run.summary}</Text>}
      {Why(ui, run.why)}
      <Box flexDirection="row" flexWrap="wrap" columnGap={4} rowGap={s.isTerminal ? 0 : 0.4}>
        {stuck > 0
          ? Fact(ui, 'May be stuck', plural(stuck, 'agent'), 'error')
          : Fact(ui, 'Agents', counts)}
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

/** A line that opens onto the workflow it stands for. */
const PastRun = (ui: Ui, s: Scene, purse: Purse, run: Run, act: Actions): RenderElement => {
  const { Box, Text, Button } = ui
  const mine = s.board.agents.filter(a => a.runId === run.id)
  const isOpen = s.view.openRun === run.id
  const status = run.status === 'running' ? 'done' : run.status
  const facts = [plural(mine.length, 'agent'), costOfAll(mine)].filter(Boolean).join(' · ')
  return (
    <Box flexDirection="column">
      <Box flexDirection="row" alignItems="center" columnGap={1}>
        <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
          <Button key={`open-${run.id}`} plain onPress={() => act.set({ openRun: isOpen ? '' : run.id })}>
            <Box flexDirection="row" columnGap={1}>
              <Box flexGrow={1} flexShrink={1} minWidth={0}><Text wrap="truncate-end" maxLines={1}>{`${isOpen ? '▾' : '▸'} ${run.name}`}</Text></Box>
              <Box flexShrink={0}><Text dimColor tabular>{facts}</Text></Box>
            </Box>
          </Button>
        </Box>
        {Clock(ui, s, run.id, startOf(run, mine, s.now), run.endedAt ?? s.now)}
        <Box width={7} flexShrink={0} justifyContent="flex-end"><Text color={TONE[LOOKS[status]]}>{MARKS[status]}</Text></Box>
      </Box>
      {/* Opened by hand, so it has rows of its own. */}
      {isOpen && RunSection(ui, s, { ...purse, over: MOST_OVER }, run, act)}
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
  unread: { word: 'finished', tone: 'success' },
}
const chatState = (c: OtherChat) => STATE_WORDS[c.state] ?? { word: 'working', tone: 'suggestion' as Color }

const chatWork = (c: OtherChat): string => {
  const run = c.work?.runs[0]
  const stuck = c.work?.stuck ? `, ${c.work.stuck} may be stuck` : ''
  if (run) return `${run.name}: ${run.done} of ${run.total} agents done${run.phase ? `, ${run.phase}` : ''}${stuck}`
  return c.work && c.work.agents > 0 ? `${plural(c.work.agents, 'agent')} working${stuck}` : ''
}

const cutTo = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).replace(/[\ud800-\udbff]$/, '').trimEnd()}…` : text)

const ChatRow = (ui: Ui, s: Scene, c: OtherChat, act: Actions): RenderElement => {
  const { Box, Text, Button } = ui
  const work = chatWork(c)
  const name = cutTo(c.title, Math.max(16, s.columns - 26))
  const target = targetOfChat(c)
  return (
    <Box flexDirection="column">
      <Box flexDirection="row" alignItems="center" columnGap={1}>
        <Text color={chatState(c).tone}>●</Text>
        <Box flexGrow={1} flexShrink={1} minWidth={0}>
          {c.link === '' ? <Text wrap="truncate-end" maxLines={1}>{name}</Text> : <Button key={`chat-${c.id}`} plain label={`${name} ↗`} onPress={() => act.goTo(c)} />}
        </Box>
        <Box flexShrink={0}><Text dimColor>{chatState(c).word}</Text></Box>
        {Ending(ui, s, 'running', target, act)}
      </Box>
      {work !== '' && <Box paddingLeft={2}><Text size="footnote" dimColor wrap="truncate-end" maxLines={1}>{work}</Text></Box>}
      {StopQuestion(ui, s, target, act)}
    </Box>
  )
}

// ---- The whole

/** How things stand in one line. */
export const headlineOf = (b: Board, now: number): { text: string; more: string; tone: Color } => {
  const running = b.agents.filter(a => a.status === 'running')
  const stuck = running.filter(a => healthOf(a, now) === 'stuck')
  const runs = b.runs.filter(r => r.status === 'running')
  const tasks = b.tasks.filter(t => t.status === 'running')
  const parts = [
    runs.length ? `${plural(runs.length, 'workflow')} running` : '',
    running.length ? `${plural(running.length, 'agent')} working` : '',
    tasks.length ? `${tasks.length} in the background` : '',
  ].filter(Boolean).join(', ')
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
  bar: { value: number; ahead: number; pill: string; look: Look } | null
  more: string
  /** Runs a clock from here, unless `end` says something better. */
  since: number | null
  end: string
}

/** The one thing the band is about: trouble first, then a workflow, agents, Claude, commands. */
const leadOf = (s: Scene): Lead => {
  const { board: b, now } = s
  const live = byUrgency(b.agents.filter(a => a.status === 'running'), now)
  const stuckIn = (r: Run) => live.filter(a => a.runId === r.id && healthOf(a, now) === 'stuck').length
  const runs = b.runs.filter(r => r.status === 'running').sort((x, y) => stuckIn(y) - stuckIn(x) || y.startedAt - x.startedAt)
  const tasks = b.tasks.filter(t => t.status === 'running')
  const head = headlineOf(b, now)
  const base: Lead = { kind: 'other', title: head.text, tone: head.tone, bar: null, more: head.more, since: null, end: '' }
  const run = runs[0]
  if (run) {
    const mine = b.agents.filter(a => a.runId === run.id)
    const done = mine.filter(a => a.status !== 'running').length
    const stuck = stuckIn(run)
    const left = leftOf(run, b.agents, s.pace, now)
    const all = phasesOf(run, b.agents)
    const phases = Math.max(1, all.length)
    const at = all.filter(p => p.state === 'now')
    const sum = (of: 'done' | 'total') => at.reduce((n, p) => n + p[of], 0)
    const isWaiting = b.main.waitingFor !== ''
    return {
      ...base, title: run.name, tone: isWaiting ? 'warning' : stuck > 0 ? 'error' : 'suggestion',
      more: runs.length > 1 ? `+${runs.length - 1} more` : '', since: startOf(run, mine, now), end: left === null ? '' : `${aboutOf(left)} left`,
      bar: {
        value: progressOf(run, b.agents), ahead: mine.length === 0 ? 0 : (mine.length - done) / mine.length / phases,
        pill: isWaiting ? 'waiting for you' : stuck > 0 ? `${stuck} may be stuck` : at.length > 0 ? `${phaseNow(run, b.agents)} ${sum('done')}/${sum('total')}` : `Agents ${done}/${mine.length}`,
        look: isWaiting ? 'warn' : stuck > 0 ? 'bad' : 'live',
      },
    }
  }
  if (b.main.waitingFor) return base
  const first = live[0]
  if (first) {
    const doing = doingOf(first, now)
    const note = [doing.word, callOf(first)?.note].filter(Boolean).join('  ')
    const isStuck = healthOf(first, now) === 'stuck'
    return { ...base, kind: doing.kind, title: isStuck ? head.text : live.length === 1 ? first.name : `${live.length} agents working`, more: live.length === 1 && !isStuck ? note : '', since: Math.min(...live.map(a => a.startedAt)) }
  }
  if (b.main.isWorking) {
    const open = b.main.open[b.main.open.length - 1]
    const doing = open ? verbOf(open.tool) : 'thinking'
    return { ...base, kind: doingOf({ status: 'running', open: b.main.open, isHeard: true, lastAt: now } as Agent, now).kind, title: 'Claude is working', more: doing === 'command' ? 'running a command' : doing, since: b.main.startedAt }
  }
  if (tasks.length > 0) return { ...base, kind: 'command', title: plural(tasks.length, 'background task'), more: tasks.map(t => t.name).join(', '), since: null }
  return { ...base, kind: 'done' }
}

/** One line, always the same height, so the prompt under it never moves. All the rest is in the pane. */
export const Band = (ui: Ui, s: Scene, act: Actions | null): RenderElement => {
  const { Box, Text, Button, Svg } = ui
  const lead = leadOf(s)
  const purse = newPurse()
  const asking = s.others.filter(c => c.state === 'needs_input')
  const asked = s.columns >= 60 ? asking[0] : undefined
  const askLabel = asking.length === 1 ? '1 chat needs you' : `${asking.length} chats need you`
  const full = widthIn(s)
  // A workflow's name leaves room for its bar.
  const title = lead.bar ? cutTo(lead.title, Math.max(12, Math.floor(s.columns * 0.3))) : lead.title
  const used = CRAB_W + widthOf(title, 14) + widthOf(lead.end || '0:00:00', 14) + widthOf(lead.more, 14) + (act ? 72 : 0) + (act && asked ? widthOf(askLabel, 14) + 24 : 0) + 4 * PX
  const barW = Math.floor((full - used) / 8) * 8
  // The desktop app takes a plain row of words and buttons apart, sets the words on their baseline and
  // lets it all wrap. It leaves a row alone that says how wide it is.
  return (
    <Box flexDirection="row" alignItems="center" columnGap={1} width="100%">
      {Svg ? Crab(ui, lead.kind, lead.kind === 'done', 'band') : <Text color={lead.tone}>●</Text>}
      <Box flexShrink={lead.bar ? 0 : 1} minWidth={0}>
        <Text weight="semibold" wrap="truncate-end" maxLines={1} {...(lead.tone === 'error' || lead.tone === 'warning' ? { color: lead.tone } : {})}>{title}</Text>
      </Box>
      <Box flexGrow={1} flexShrink={1} minWidth={0} overflow="hidden">
        {lead.bar !== null && Svg && barW >= widthOf(lead.bar.pill, 11.5) + 32
          ? Picture(ui, lead.bar.look === 'live' ? 'bar' : '', { ...TWINKLES, width: barW, height: BAR_H, alt: lead.bar.pill }, { draw: 'bar', facts: [barW, lead.bar.value, lead.bar.ahead, lead.bar.pill, lead.bar.look] })
          : <Text wrap="truncate-end" maxLines={1} dimColor>{lead.bar ? lead.bar.pill : lead.more}</Text>}
      </Box>
      {lead.bar && lead.more !== '' && <Box flexShrink={0}><Text dimColor>{lead.more}</Text></Box>}
      {(lead.end !== '' || lead.since !== null) && (
        <Box flexShrink={0}>{lead.end !== '' ? <Text dimColor tabular>{lead.end}</Text> : Clock(ui, s, 'band', lead.since!, null)}</Box>
      )}
      {act && asked && <Button key="asking" plain label={askLabel} onPress={() => (asking.length === 1 && asked.link ? act.goTo(asked) : act.openPane())} />}
      {act && <Button key="open" plain label="Timeline" onPress={act.openPane} />}
    </Box>
  )
}

export const Pane = (ui: Ui, s: Scene, act: Actions): RenderElement => {
  const { Box, Text, Button } = ui
  const { board: b, now, view } = s
  const head = headlineOf(b, now)
  const live = b.runs.filter(r => r.status === 'running').sort((x, y) => y.startedAt - x.startedAt)
  const past = b.runs.filter(r => r.status !== 'running').sort((x, y) => (y.endedAt ?? 0) - (x.endedAt ?? 0))
  const alone = b.agents.filter(a => a.runId === '')
  const tasks = [...b.tasks].sort((x, y) => Number(y.status === 'running') - Number(x.status === 'running') || y.startedAt - x.startedAt)
  const purse = newPurse()
  const isEmpty = b.runs.length + alone.length + tasks.length === 0
  return (
    <Box flexDirection="column" rowGap={s.isTerminal ? 0 : 0.4}>
      <Box flexDirection="row" alignItems="center" columnGap={1}>
        <Text color={head.tone}>●</Text>
        <Box flexGrow={1} flexShrink={1} minWidth={0}><Text weight="semibold" maxLines={2}>{head.text}</Text></Box>
        <Button key="alerts" plain dimColor label={view.hasAlerts ? 'Alerts on' : 'Alerts off'} onPress={() => act.setAlerts(!view.hasAlerts)} />
      </Box>
      {head.more !== '' && <Text size="footnote" dimColor>{head.more}</Text>}
      {s.chatUsd > 0 && <Text size="footnote" dimColor>{`This chat so far: ${dollarsOf(s.chatUsd)}${s.isUsdPart ? '+' : ''} at API prices. An estimate, not a bill.${s.isUsdPart ? ' Some of it ran on a model whose price is not known.' : ''}`}</Text>}
      {isEmpty && <Text dimColor>Workflows, agents and background tasks from this chat appear here as they start.</Text>}
      {live.map(run => RunSection(ui, s, purse, run, act))}
      {alone.length > 0 && Heading(ui, 'Agents')}
      {Crew(ui, s, purse, 'alone', alone, 0, alone.some(a => a.status === 'running') ? null : Math.max(0, ...alone.map(a => a.endedAt ?? 0)), act)}
      {tasks.length > 0 && Heading(ui, 'Background tasks')}
      {tasks.map(t => TaskRow(ui, s, purse, t, act))}
      {past.length > 0 && Heading(ui, 'Finished workflows')}
      {past.map(run => PastRun(ui, s, purse, run, act))}
      {Heading(ui, view.hasOthers ? 'Other chats' : 'Showing this chat only',
        <Button key="others" plain dimColor label={view.hasOthers ? 'Hide' : 'Show other chats'} onPress={() => act.set({ hasOthers: !view.hasOthers })} />)}
      {view.hasOthers && s.others.length === 0 && <Text dimColor>{s.hasApp ? 'No other chat is working or waiting for you.' : s.surface === 'desktop' ? 'Looking for your other chats…' : 'Other chats show only in the Claude desktop app.'}</Text>}
      {s.others.map(c => ChatRow(ui, s, c, act))}
    </Box>
  )
}
