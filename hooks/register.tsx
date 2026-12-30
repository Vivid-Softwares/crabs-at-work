// Crabs at Work: what every workflow, agent, background task and other chat is
// doing, on a band that is always there and in a pane with the full timeline.
//
// Ideas borrowed, with thanks, from savvy-progress (JohnnyVizz), Flightdeck,
// GlitchDeck, Lot Map and Session Board (TsungYing), all MIT. See README.md.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Agent, Board, Detail, Motion, OtherChat, Snapshot, View } from '../types'
import {
  ADOPT_MS, type AppRow, askedIn, isAnswer, brief, endsAsking, isAsking, isQuestion, leavesQuestion, EMPTY, EMPTY_MAIN, type Launch, MINUTE, endAgent, endById, endingsOf, foldBacked, foldFiles, heard, isSnapshot, joinOthers, launchesIn, noteOf,
  parseApp, paceOf, parseJournal, parseRunRecord, parseScript, plain, UNSAID, sentBehind, setCost, snapshotOf, startAgent, startTask, statusOf, stepEnded, stepStarted, str, textOf,
  toolAllowed, toolAsks, toolEnded, toolStarted, unknownTasks, unlistedRuns, upsertRun,
} from './core'
import { type Tally, costOf, dollarsOf, priceOfTally, tally } from './cost'
import { IN_LINE, Band, Pane, type Actions, type Scene, type Target, type Ui } from './draw'
import { type Told, fillFrom, isKept, isTold, joinLimits, limitNewsOf, limitsFrom, stillTold } from './limits'
import { NEEDS_YOU, PACE_KEPT, type News, type Rung, type Seen, chatNewsOf, newsOf, ringOf } from './news'
import { STEPS_KEPT, parseSteps } from './steps'
import { isLiveBoard } from './svg'

const PANE = 'crabs-at-work'
const SOUND = 'sounds/needs-you.wav'
const TITLE = 'Timeline'
const POLL_MS = 10_000
/** How often the app is asked which chats there are; what the chats say of themselves is looked at in between. */
const APP_MS = 10_000
const CHATS_MS = 5_000
/** After a longer gap the computer was asleep: the chats get this long to say how they stand before anything is called news. */
const GAP_MS = 60_000
const HOLD_MS = 90_000
/** Without an answer from the app for this long, what it said last is no longer shown. */
const APP_LOST_MS = 60_000
const SLIDE_LOST_MS = 1500
/** How often the words are drawn afresh while something runs; the clocks tick by themselves. */
const TICK_MS = 30_000
/** The most one read may ask for. */
const PART = 4 * 1024 * 1024
const APP_SERVER = 'ccd_session_mgmt'

const START_VIEW: View = { hasOthers: true, isDoneFolded: false, openRuns: [], openAgents: [], hasAlerts: true, hasSound: true, askStop: '', isTall: false }
/** What of the view is kept, and shared by every chat. */
const KEPT = ['hasOthers', 'hasAlerts', 'hasSound', 'isTall'] as const

const board = atom({ plugin: 'crabs-at-work', key: 'board' } as const, EMPTY, { shape: 'board-1' })
const others = atom({ plugin: 'crabs-at-work', key: 'others' } as const, [], { shape: 'others-1' })
const view = atom({ plugin: 'crabs-at-work', key: 'view' } as const, START_VIEW, { shape: 'view-6' })
const details = atom({ plugin: 'crabs-at-work', key: 'details' } as const, [], { shape: 'details-1' })
const chatUsd = atom({ plugin: 'crabs-at-work', key: 'chatUsd' } as const, 0)
const isUsdPart = atom({ plugin: 'crabs-at-work', key: 'isUsdPart' } as const, false)
const fill = atom({ plugin: 'crabs-at-work', key: 'fill' } as const, null, { shape: 'fill-1' })
const limits = atom({ plugin: 'crabs-at-work', key: 'limits' } as const, [], { shape: 'limits-1' })
const hasApp = atom({ plugin: 'crabs-at-work', key: 'hasApp' } as const, false)
const tick = atom({ plugin: 'crabs-at-work', key: 'tick' } as const, 0)
const pace = atom({ plugin: 'crabs-at-work', key: 'pace' } as const, [])

type $ = EngineInterface

const isLoud = (v: View): boolean => v.hasAlerts && v.hasSound !== false

/** Watching must never break what it watches: a failure here is dropped. */
const quietly = async (work: () => Promise<unknown>): Promise<void> => {
  try {
    await work()
  } catch {
    // The next event or poll sets the picture right.
  }
}
const change = ($: $, fn: (b: Board, now: number) => Board): Promise<void> =>
  quietly(async () => {
    const now = await $.clock.now()
    await update($, board, b => fn(b, now))
  })

/** The folder the engine keeps this chat's workflow files in, with `/` throughout. */
const homeOf = async ($: $): Promise<string> => {
  const { transcriptPath } = await $.session.info()
  return transcriptPath ? transcriptPath.replace(/\\/g, '/').replace(/\.jsonl$/, '') : ''
}
const readText = async ($: $, path: string): Promise<string> => {
  try {
    return await $.fs.read(path)
  } catch {
    return ''
  }
}
const listDir = async ($: $, path: string) => {
  try {
    return await $.fs.list(path)
  } catch {
    return []
  }
}

/** Brings one run's picture up to date from its folder, and ends it once its record is written. */
const refreshRun = async ($: $, home: string, id: string): Promise<void> => {
  const dir = `${home}/subagents/workflows/${id}`
  const [files, journal, record] = await Promise.all([
    listDir($, dir), readText($, `${dir}/journal.jsonl`), readText($, `${home}/workflows/${id}.json`),
  ])
  const agents = parseJournal(journal)
  const ended = parseRunRecord(record)
  await change($, (b, now) => {
    const run = b.runs.find(r => r.id === id)
    // A record older than the run's start is that of an earlier go of the same run.
    const isOver = ended !== null && (run === undefined || ended.endedAt === null || ended.endedAt >= run.startedAt)
    let next = foldFiles(b, id, files, agents, now)
    if (isOver) {
      if (run && run.phases.length === 0 && ended.phases.length) next = upsertRun(next, { id, phases: ended.phases })
      const at = Math.min(ended.endedAt ?? now, now)
      // First the agents that failed: ending the run calls the rest done.
      for (const [agent, why] of Object.entries(ended.whys)) next = endAgent(next, agent, 'failed', at, why)
      next = endById(next, id, ended.status, at, ended.status === 'failed' ? ended.why : '')
    }
    return next
  })
}

/** Where the chat's own file says these runs and commands were started, read from its end backwards. */
const findLaunches = async ($: $, ids: string[]): Promise<Map<string, Launch>> => {
  const found = new Map<string, Launch>()
  if (ids.length === 0) return found
  const { transcriptPath } = await $.session.info()
  if (!transcriptPath) return found
  const { size } = await $.fs.stat(transcriptPath)
  const left = new Set(ids)
  // Parts overlap by more than such a row is long, so none is lost at a cut.
  for (let end = size, n = 0; end > 0 && left.size > 0 && n < 40; end -= PART - 65_536, n++) {
    const offset = Math.max(0, end - PART)
    for (const [id, launch] of launchesIn(await $.fs.read(transcriptPath, { offset, length: end - offset }), left)) {
      found.set(id, launch)
      left.delete(id)
    }
    if (offset === 0) break
  }
  return found
}

/** Gives every run without a task id its own, so that it can be stopped, and the time this go of it began. */
const findTaskIds = async ($: $): Promise<void> => {
  const lacking = (await read($, board)).runs.filter(r => r.status === 'running' && r.taskId === '').map(r => r.id)
  const found = await findLaunches($, lacking)
  if (found.size > 0) await change($, b => ({ ...b, runs: b.runs.map(r => (r.taskId === '' && found.has(r.id) ? { ...r, taskId: found.get(r.id)!.taskId, startedAt: found.get(r.id)!.at || r.startedAt } : r)) }))
}

const fileOf = (home: string, a: Agent) => `${home}/subagents/${a.runId ? `workflows/${a.runId}/` : ''}agent-${a.id}`

/** Prices the agents that were at work before the mod was: once when found, and once more when they end. */
const priceFound = async ($: $, home: string): Promise<void> => {
  if (isPricing) return
  isPricing = true
  try {
    for (const a of (await read($, board)).agents.filter(x => x.isFound)) {
      const stage = a.status === 'running' ? 'live' : 'over'
      if (priced.get(a.id) === stage || priced.get(a.id) === 'over') continue
      priced.set(a.id, stage)
      await quietly(async () => {
        const path = `${fileOf(home, a)}.jsonl`
        const { size } = await $.fs.stat(path)
        const replies: Tally = new Map()
        let rest = ''
        for (let offset = 0; offset < size; offset += PART) {
          const text = rest + (await $.fs.read(path, { offset, length: PART }))
          const cut = text.lastIndexOf('\n') + 1
          tally(replies, text.slice(0, cut))
          rest = text.slice(cut)
        }
        const { usd, hasUnknown, tokens } = priceOfTally(replies)
        await change($, b => setCost(b, a.id, usd, hasUnknown, tokens))
      })
    }
  } finally {
    isPricing = false
  }
}

/** How long a press on an agent waits for its steps: with them there from the start, they slide open whole. */
const STEPS_WAIT_MS = 150

/** The most agents open at once: the steps of each are read again and again while it works. */
const MOST_OPEN = 8

const isSame = (x: Detail | undefined, y: Detail): boolean => x !== undefined && JSON.stringify({ ...x, readAt: 0 }) === JSON.stringify({ ...y, readAt: 0 })
const noteDetail = async ($: $, a: Agent, next: Detail): Promise<void> => {
  const old = (await read($, details)).find(d => d.agentId === a.id)
  // Nothing new is not drawn again, but for the last reading of one that is over: it is then left alone.
  if (isSame(old, next) && !isLast(a, next)) return
  await update($, details, all => [...all.filter(d => d.agentId !== a.id), next])
}
/** Nothing more is written once it is over and was read since. */
const isLast = (a: Agent, d: Detail): boolean => a.endedAt !== null && d.readAt > a.endedAt + POLL_MS

/** Forgets the steps that are no longer to be seen. */
const dropDetails = async ($: $): Promise<void> => {
  const { openAgents, moving } = await read($, view)
  const isSeen = (d: Detail) => openAgents.includes(d.agentId) || awaited.has(d.agentId) || moving?.[`steps:${d.agentId}`] !== undefined
  if (!(await read($, details)).every(isSeen)) await update($, details, all => all.filter(isSeen))
}

/** Agents pressed open whose steps are being read. */
const awaited = new Set<string>()

/** Opens an agent, or shuts it. */
const turnAgent = async ($: $, id: string): Promise<void> => {
  if ((await read($, view)).openAgents.includes(id)) {
    await turnFold($, 'steps', id, 'closing')
    return dropDetails($)
  }
  const b = await read($, board)
  const a = b.agents.find(x => x.id === id)
  if (!a) return
  awaited.add(id)
  try {
    const reading = quietly(async () => noteDetail($, a, await detailOf($, b, a)))
    await Promise.race([reading, new Promise<void>(done => $.clock.after(STEPS_WAIT_MS, () => done()))])
    await turnFold($, 'steps', id, 'opening')
    await reading
  } finally {
    awaited.delete(id)
  }
}

/** Reads what the opened agents did last out of their own files. */
const readDetails = async ($: $): Promise<void> => {
  const { openAgents } = await read($, view)
  const b = await read($, board)
  for (const a of b.agents.filter(x => openAgents.includes(x.id))) {
    const old = (await read($, details)).find(d => d.agentId === a.id)
    if (!old || !isLast(a, old)) await quietly(async () => noteDetail($, a, await detailOf($, b, a)))
  }
  await dropDetails($)
}

const detailOf = async ($: $, b: Board, a: Agent): Promise<Detail> => {
  const home = await homeOf($)
  let read_ = parseSteps('')
  try {
    const path = `${fileOf(home, a)}.jsonl`
    const { size } = await $.fs.stat(path)
    for (const want of [512 * 1024, PART]) {
      const offset = Math.max(0, size - want)
      read_ = parseSteps(await $.fs.read(path, { offset, length: want }))
      if (offset === 0 || read_.steps.length >= STEPS_KEPT) break
    }
  } catch {
    // No file yet, or none for this kind of agent: the row still says what is known.
  }
  const { steps, end } = read_
  let why = ''
  if (a.status === 'failed' || a.status === 'stopped') {
    const isByUser = a.status === 'stopped' && /"stoppedByUser"\s*:\s*true/.test(await readText($, `${fileOf(home, a)}.meta.json`))
    const run = b.runs.find(r => r.id === a.runId)
    why = isByUser ? 'You stopped it.'
      : end.state === 'failed' ? end.why
      : a.why ? a.why
      : end.state === 'stopped' ? end.why
      : a.status === 'stopped' && run?.status === 'stopped' ? 'Its workflow was stopped.'
      : a.status === 'failed' ? 'It ended without saying why.' : ''
  }
  return { agentId: a.id, steps, why, readAt: await $.clock.now() }
}

/** Sets the board right by the engine's own list of what runs in the background. */
const noteBacked = async ($: $, list: Parameters<typeof foldBacked>[1] | undefined): Promise<void> => {
  if (!Array.isArray(list)) return
  const asOf = await $.clock.now()
  let starts = new Map<string, Launch>()
  await quietly(async () => {
    starts = await findLaunches($, unknownTasks(await read($, board), list))
  })
  await quietly(async () => {
    // One no longer listed may just have ended: its own record says how.
    const gone = unlistedRuns(await read($, board), list, asOf)
    const home = gone.length > 0 ? await homeOf($) : ''
    if (home) for (const id of gone) await refreshRun($, home, id)
  })
  await change($, b => foldBacked(b, list, starts, asOf))
}

/** Adds what agents took to what every chat knows. */
const learn = async ($: $, took: number[]): Promise<void> => {
  await $.store.set('pace', [...(await keptPace($)), ...took].slice(-PACE_KEPT))
  await recallPace($)
}
const keptPace = async ($: $): Promise<number[]> => {
  const kept = await $.store.get('pace')
  return Array.isArray(kept) ? kept.filter((x): x is number => typeof x === 'number' && x > 0) : []
}
const recallPace = async ($: $): Promise<void> => {
  const kept = await keptPace($)
  await update($, pace, old => (JSON.stringify(old) === JSON.stringify(kept) ? old : kept))
}

/** Runs already going when the mod loads: their folders are fresh and hold no final record. */
const adoptRuns = async ($: $, home: string): Promise<void> => {
  const root = `${home}/subagents/workflows`
  const [dirs, records, scripts, now] = await Promise.all([
    listDir($, root), listDir($, `${home}/workflows`), listDir($, `${home}/workflows/scripts`), $.clock.now(),
  ])
  // With nothing learnt yet, this chat's earlier runs show how long an agent usually takes.
  const isNew = !Array.isArray(await $.store.get('pace'))
  const past: number[] = []
  for (const { name: id } of dirs.filter(d => d.name.startsWith('wf_'))) {
    const endedAt = records.find(r => r.name === `${id}.json`)?.mtimeMs ?? 0
    const files = await listDir($, `${root}/${id}`)
    const wroteAt = Math.max(0, ...files.map(f => f.mtimeMs))
    // Work done after the record was written is that of a later go.
    if (endedAt && wroteAt < endedAt + 5000) {
      if (isNew && past.length < PACE_KEPT) past.push(...paceOf(files))
      continue
    }
    if (now - wroteAt > ADOPT_MS) continue
    const script = scripts.find(s => s.name.includes(id))
    const meta = parseScript(script ? await readText($, `${home}/workflows/scripts/${script.name}`) : '')
    const starts = files.filter(f => f.name.endsWith('.meta.json') && f.mtimeMs > endedAt).map(f => f.mtimeMs)
    await change($, b =>
      b.runs.some(r => r.id === id)
        ? b
        : upsertRun(b, {
            id, name: meta.name || 'Workflow', summary: meta.summary, phases: meta.phases, dir: `${root}/${id}`,
            startedAt: starts.length > 0 || endedAt === 0 ? Math.min(now, ...starts) : endedAt + 1,
          }),
    )
    await refreshRun($, home, id)
  }
  if (past.length > 0) await learn($, past)
  await quietly(() => findTaskIds($))
}

/** Sets agents right by the engine's own list: ones that ended unheard, ones that were there before the mod. */
const refreshAgents = async ($: $): Promise<void> => {
  const list = await $.agent.list()
  await change($, (b, now) => {
    let next = b
    for (const a of list) {
      const isOver = a.status === 'completed' || a.status === 'failed' || a.status === 'killed'
      const known = next.agents.find(x => x.id === a.id)
      if (isOver) next = endAgent(next, a.id, statusOf(a.status), now)
      else if (!known && a.status === 'running') next = startAgent(next, { id: a.id, name: a.description || a.type, runId: '', at: Math.min(a.startTime || now, now), lastAt: now, isHeard: false })
      if (a.cost) next = setCost(next, a.id, a.cost.usd, a.cost.hasUnknownPrice ?? false)
    }
    return next
  })
}

let timers: { cancel: () => void }[] = []
let appId = ''
let toldAt = 0
let askedAt = 0
let appRows: AppRow[] | null = null
let joinedAt = 0
let chatHold = 0
/** The questions of other chats already told of. */
const toldChats = new Set<string>()
/** Since when this chat waits for the person; 0 when it does not. */
let asksSince = 0
let isReading = false
let slides = 0
/** After this many the rows are there or gone at once. */
const MOST_SLIDE_FAULTS = 3
let slideFaults = 0
const folds = new Map<string, number>()
let publishedAt = 0
let publishedText = ''
let isPolling = false
/** Until Claude has answered here, this chat is taken to have the limits the others were told. */
let hasLimits = true
let seen: Seen | null = null
let seenChats: OtherChat[] | null = null
let rung: Rung | null = null
let rangAt = 0
/** The input of each call that is open, by the call's id: tells apart two that look the same. */
const inputs = new Map<string, Record<string, unknown>>()
/** What a call carries beside its input. */
const NOT_INPUT = new Set(['tool', 'tool_use_id', 'agentId', 'consent', 'requestMeta'])
const isSameInput = (toolId: string, asked: unknown): boolean => {
  const given = inputs.get(toolId)
  if (given === undefined || typeof asked !== 'object' || asked === null) return false
  const wants = asked as Record<string, unknown>
  const keys = new Set([...Object.keys(wants), ...Object.keys(given).filter(k => !NOT_INPUT.has(k))])
  return [...keys].every(k => JSON.stringify(given[k]) === JSON.stringify(wants[k]))
}
let isLooking = false
let isPricing = false
let priced = new Map<string, 'live' | 'over'>()
/** What is being stopped right now, so that a second press does nothing. */
const stopping = new Set<string>()
/** The chat's own turn under way: what an agent it waits for is stopped with. */
let turnId = ''
/** The parts that run by themselves and failed: still ones are drawn in their place. */
const failed = new Set<string>()

/** Told by the system, so it reaches someone in another window, and on this chat for someone here. */
const tell = async ($: $, news: News): Promise<void> => {
  $.ui.toast(`${news.title}. ${news.text}`, { timeoutMs: 8000 })
  await $.ui.notify(news.text, { title: news.title, key: news.key ?? news.kind })
}

/** Heard only from the chat that is on the screen, so that one makes the sound for the others too. */
const ring = ($: $): void => void quietly(() => $.audio.play({ asset: SOUND }))

/** Looks for what changed in the last second. */
const look = async ($: $): Promise<void> => {
  if (isLooking) return
  isLooking = true
  try {
    const now = await $.clock.now()
    const found = newsOf(seen, await read($, board), now)
    seen = found.seen
    const asked = await read($, board)
    const bell = ringOf(rung, asked, now, rangAt)
    rung = bell.rung
    if (bell.isDue) rangAt = now
    if (bell.isDue && isLoud(await read($, view))) ring($)
    if (found.took.length > 0) await quietly(() => learn($, found.took))
    if (found.news.length > 0 && (await read($, view)).hasAlerts) for (const news of found.news) await quietly(() => tell($, news))
  } finally {
    isLooking = false
  }
}

const askApp = async ($: $, tool: string, args: Record<string, unknown>) => {
  try {
    return parseApp(await $.mcp.call(APP_SERVER, tool, args))
  } catch {
    return null
  }
}

// Each chat writes its own short summary to the mod's store; the desktop app
// says which chats there are and how they stand. The two are joined by id.
const findSelf = async ($: $): Promise<string> => (appId ||= (await askApp($, 'get_session', { session_id: 'self' }))?.[0]?.id ?? '')

const share = async ($: $): Promise<void> => {
  const now = await $.clock.now()
  if (await findSelf($)) {
    const plainShot = snapshotOf(await read($, board), appId, now)
    if (!plainShot.asks) asksSince = 0
    else if (asksSince === 0) {
      // Loaded again, it is still the same question.
      const before = publishedText === '' ? await $.store.get(`chat:${appId}`) : null
      asksSince = isSnapshot(before) && before.asks && before.since ? before.since : now
    }
    const shot = asksSince > 0 ? { ...plainShot, since: asksSince } : plainShot
    const text = JSON.stringify({ ...shot, at: 0 })
    // Said again while it still holds: the others take no word of a chat that has gone silent.
    const isBusy = shot.runs.length > 0 || shot.agents > 0 || shot.asks === true || (await read($, board)).tasks.some(t => t.status === 'running')
    if (text !== publishedText || (isBusy && now - publishedAt > MINUTE)) {
      await $.store.set(`chat:${appId}`, shot)
      publishedText = text
      publishedAt = now
    }
  }
}

/** What this chat asked before the mod was loaded, or loaded again, still waits. */
const recallAsk = async ($: $): Promise<void> => {
  const { state } = await $.session.info()
  // What this chat last said of itself comes first: its messages leave out an answer typed while Claude was at work.
  const before = (await findSelf($)) ? await $.store.get(`chat:${appId}`) : null
  const said = isSnapshot(before) && before.left !== undefined ? before.left : await $.session.messages({ last: 300 })
  const asks = typeof said === 'boolean' ? said : Array.isArray(said) && askedIn(said)
  await change($, b => ({ ...b, main: { ...b.main, asks, waitingFor: state?.status === 'waiting' ? (state.waitingFor ?? 'input needed') : '' } }))
}

const readChats = async ($: $, isNow = false): Promise<void> => {
  // Hidden, they are not asked after; once is needed to know that there is an app to ask.
  if (isReading || (!(await read($, view)).hasOthers && (await read($, hasApp)))) return
  isReading = true
  try {
    const now = await $.clock.now()
    if (isNow || appRows === null || now - askedAt >= APP_MS) {
      askedAt = now
      const told = await askApp($, 'list_sessions', { limit: 40 })
      if (told !== null) {
        appRows = told
        toldAt = now
        if (!(await read($, hasApp))) await update($, hasApp, () => true)
      } else if (now - toldAt > APP_LOST_MS) {
        if ((await read($, others)).length > 0) await update($, others, () => [])
        appRows = null
      }
    }
    if (appRows !== null) await joinRows($, appRows)
  } finally {
    isReading = false
  }
}

const joinRows = async ($: $, rows: AppRow[]): Promise<void> => {
  const now = await $.clock.now()
  const shots: Snapshot[] = []
  for (const key of (await $.store.keys()).filter(k => k.startsWith('chat:'))) {
    const shot = await $.store.get(key)
    if (!isSnapshot(shot) || now - shot.at > 24 * 60 * MINUTE) await $.store.delete(key)
    else shots.push(shot)
  }
  const next = joinOthers(rows, shots, appId, now)
  const { hasAlerts, hasOthers } = await read($, view)
  if (joinedAt > 0 && now - joinedAt > GAP_MS) chatHold = now + HOLD_MS
  joinedAt = now
  if (now >= chatHold) {
    const news = chatNewsOf(seenChats, next, toldChats)
    if (hasAlerts && hasOthers) for (const line of news) $.ui.toast(line, { timeoutMs: 8000 })
    if (hasOthers && isLoud(await read($, view)) && news.some(line => line.endsWith(NEEDS_YOU))) ring($)
    seenChats = next
  }
  const old = await read($, others)
  if (JSON.stringify(old) !== JSON.stringify(next)) await update($, others, () => next)
}

/**
 * How full the chat is, and the limits: the newest figures any chat was given. `isHeard`: Claude has just
 * answered here, so these are new; an account that then has no limits has none to show.
 */
const noteUsage = async ($: $, told: { context?: unknown; rateLimits?: unknown; changed?: readonly string[] }, isHeard: boolean): Promise<void> => {
  const now = await $.clock.now()
  const full = fillFrom(told.context)
  if (JSON.stringify(full) !== JSON.stringify(await read($, fill))) await update($, fill, () => full)
  const own = limitsFrom(told.rateLimits)
  // Before the first reply nothing is known; after it, an account that has limits was told them.
  if (own.length > 0) hasLimits = true
  else if (full) hasLimits = false
  const kept = await $.store.get('limits')
  const old = isKept(kept) ? stillTold(kept, now) : []
  const all = isHeard ? joinLimits(old, own, now, told.changed?.includes('rateLimits') ?? false) : old
  if (isHeard && hasLimits && JSON.stringify(all) !== JSON.stringify(old)) await $.store.set('limits', { v: 1, at: now, limits: all })
  // One that this account does not have is another account's.
  const next = !hasLimits ? [] : own.length === 0 ? all : own.map(l => all.find(x => x.kind === l.kind) ?? l)
  if (JSON.stringify(next) !== JSON.stringify(await read($, limits))) await update($, limits, () => next)
  if (!isHeard || !hasLimits || !(await read($, view)).hasAlerts) return
  for (let tries = 0; tries < 4; tries++) {
    const before = await $.store.get('limitsTold', { isVersioned: true })
    const known: Told = isTold(before.value) ? before.value : {}
    const found = limitNewsOf(known, next, now)
    if (JSON.stringify(found.told) === JSON.stringify(known)) return
    // Told only by the chat that wrote it down first: two may hear of it in the same moment.
    if (!(await $.store.set('limitsTold', found.told, { ifVersion: before.version })).isSet) continue
    for (const news of found.news) await quietly(() => tell($, news))
    return
  }
}

const poll = async ($: $): Promise<void> => {
  if (isPolling) return
  isPolling = true
  try {
    const home = await homeOf($)
    const running = (await read($, board)).runs.filter(r => r.status === 'running')
    if (home) for (const run of running) await quietly(() => refreshRun($, home, run.id))
    await quietly(() => refreshAgents($))
    await quietly(() => recallView($))
    await quietly(() => recallPace($))
    await quietly(() => share($))
    await quietly(() => readDetails($))
    await quietly(async () => {
      const usage = await $.session.usage()
      await quietly(() => noteUsage($, usage, false))
      const { usd = 0, hasUnknownPrice = false } = usage.cost ?? {}
      // Drawn again only when what is said changes.
      if (dollarsOf(usd) !== dollarsOf(await read($, chatUsd))) await update($, chatUsd, () => usd)
      if (hasUnknownPrice !== (await read($, isUsdPart))) await update($, isUsdPart, () => hasUnknownPrice)
    })
    if (home) void quietly(() => priceFound($, home))
  } finally {
    isPolling = false
  }
}

/** What a finished call started or stopped in the background. */
const noteResult = async ($: $, tool: string, input: unknown, raw: unknown): Promise<void> => {
  const result = (raw ?? {}) as Record<string, unknown>
  const given = input as Record<string, unknown>
  if (tool === 'Workflow' && str(result.runId)) {
    const id = str(result.runId)
    const script = str(given.script) || (str(result.scriptPath) ? await readText($, str(result.scriptPath)) : '')
    const meta = parseScript(script)
    await change($, (b, now) => {
      const known = b.runs.find(r => r.id === id)
      return upsertRun(b, {
        id, taskId: str(result.taskId), name: str(result.workflowName) || meta.name || 'Workflow', summary: meta.summary || str(result.summary),
        phases: meta.phases, dir: str(result.transcriptDir), status: 'running', endedAt: null, why: '',
        startedAt: known?.status === 'running' && known.startedAt ? known.startedAt : now,
      })
    })
  } else if ((tool === 'Bash' || tool === 'PowerShell') && str(result.backgroundTaskId)) {
    await change($, (b, now) => startTask(b, str(result.backgroundTaskId), noteOf(input), now))
  } else if (tool === 'Monitor' && str(result.taskId)) {
    await change($, (b, now) => startTask(b, str(result.taskId), noteOf(input), now))
  } else if ((tool === 'Agent' || tool === 'Task') && result.status === 'async_launched' && str(result.agentId)) {
    await change($, b => sentBehind(b, str(result.agentId)))
  } else if (tool === 'TaskStop') {
    const id = str(given.task_id) || str(given.shell_id)
    if (id && raw !== undefined) await change($, (b, now) => endById(b, id, 'stopped', now))
  }
}

/** The rows have arrived, or never will: from here on they are drawn as they stand. */
const endSlide = async ($: $, way: View['slide']): Promise<void> => {
  if ((await read($, view)).slide === way) await update($, view, v => (v.slide === way ? { ...v, slide: '' as const } : v))
}

/** The same for a fold of the panel. */
const endFold = async ($: $, name: string, way: 'opening' | 'closing'): Promise<void> => {
  if ((await read($, view)).moving?.[name] !== way) return
  await update($, view, v => {
    // Turned round since: it goes on.
    if (v.moving?.[name] !== way) return v
    const { [name]: _, ...moving } = v.moving
    return { ...v, moving }
  })
  if (way === 'closing') await dropDetails($)
}

type Ways = NonNullable<View['moving']>
/** A slide says when it is done. Should it not, its rows must not stay cut off. */
const endLost = ($: $, ways: Ways): void => {
  for (const [name, way] of Object.entries(ways)) {
    const mine = (folds.get(name) ?? 0) + 1
    folds.set(name, mine)
    $.clock.after(SLIDE_LOST_MS, () => quietly(async () => { if (mine === folds.get(name)) await endFold($, name, way) }))
  }
}
const standsStill = async ($: $): Promise<boolean> => failed.has('slide') || ((await read($, view)).motion ?? 'full') !== 'full'

/** Opens or shuts one of those that can be open side by side; without a `to` it is turned round. Made from what is open at that moment, so that two quick presses both count. */
const turnFold = async ($: $, kind: 'steps' | 'run', id: string, to?: 'opening' | 'closing'): Promise<void> => {
  const isStill = await standsStill($)
  const key = kind === 'run' ? 'openRuns' : 'openAgents'
  let ways: Ways = {}
  await update($, view, v => {
    ways = {}
    const isOpen = v[key].includes(id)
    const isOpening = to === undefined ? !isOpen : to === 'opening'
    if (isOpen === isOpening) return v
    const rest = v[key].filter(x => x !== id)
    const over = isOpening && kind === 'steps' ? rest.slice(0, Math.max(0, rest.length + 1 - MOST_OPEN)) : []
    ways = { [`${kind}:${id}`]: isOpening ? 'opening' : 'closing', ...Object.fromEntries(over.map(x => [`${kind}:${x}`, 'closing' as const])) }
    return { ...v, [key]: isOpening ? [...rest.slice(over.length), id] : rest, ...(isStill ? {} : { moving: { ...v.moving, ...ways } }) }
  })
  if (!isStill) endLost($, ways)
}

const setView = async ($: $, asked: Partial<View>): Promise<void> => {
  const isStill = await standsStill($)
  const part = isStill ? { ...asked, ...(asked.slide ? { slide: '' as const } : {}), ...(asked.moving ? { moving: {} } : {}) } : asked
  // Kept first: the next poll reads it back and must not undo this.
  for (const key of KEPT) if (part[key] !== undefined) await $.store.set(key, part[key])
  if (part.motion !== undefined) await $.store.set('motion', part.motion)
  await update($, view, v => ({ ...v, ...part, ...(part.moving ? { moving: { ...v.moving, ...part.moving } } : {}) }))
  if (part.hasOthers) {
    // What changed while they were hidden is on the list by now, so it is no news.
    seenChats = null
    joinedAt = 0
    chatHold = 0
    void quietly(() => readChats($, true))
  }
  if (part.slide) {
    // The slide says when it is done. Should it not, the rows must not stay cut off.
    const mine = ++slides
    $.clock.after(SLIDE_LOST_MS, () => quietly(async () => { if (mine === slides) await endSlide($, part.slide) }))
  }
  endLost($, part.moving ?? {})
}

/** Turned on, alerts show themselves once, so the person sees whether they arrive. */
const setAlerts = async ($: $, isOn: boolean, hasSound: boolean): Promise<void> => {
  const wasOn = (await read($, view)).hasAlerts
  await setView($, { hasAlerts: isOn, hasSound })
  if (!isOn || wasOn) return
  if (hasSound) ring($)
  const sent = await $.ui.notify('You will be told when an agent may be stuck, when a workflow ends, when a chat needs you and when a usage limit is nearly used up.', { title: 'Alerts are on', key: 'alerts' })
  $.ui.toast(sent.isSent ? 'Alerts are on.' : `Alerts are on, inside this chat only: no system notifications here (${sent.reason}).`)
}

/** Stops it as the model's own TaskStop would. Only ever run by the person's press on "Yes, stop it". */
const stop = async ($: $, asked: Target): Promise<void> => {
  if (stopping.has(asked.id)) return
  stopping.add(asked.id)
  try {
    await update($, view, v => ({ ...v, askStop: '' }))
    await stopNow($, asked)
  } finally {
    stopping.delete(asked.id)
  }
}
const isRunning = (b: Board, id: string): boolean => [...b.runs, ...b.agents, ...b.tasks].some(x => x.id === id && x.status === 'running')
const stopNow = async ($: $, asked: Target): Promise<void> => {
  const known = await read($, board)
  // Over since the question was asked: its row says how it ended.
  if (asked.kind !== 'chat' && !isRunning(known, asked.id)) return
  // Sent to the background since: the chat's reply no longer has to end with it.
  const isBehind = asked.kind === 'turn' && !known.agents.some(a => a.id === asked.id && a.isInline)
  const target: Target = isBehind ? { ...asked, kind: 'agent' } : asked
  let why = ''
  let isOver = false
  try {
    // Read as the person's own words, so it holds no text a model wrote: the kind and the id alone.
    const consent = `The user pressed "Yes, stop it" for ${target.kind} ${target.taskId} in the Timeline panel`
    if (target.kind === 'turn') {
      if (!turnId) why = 'Claude is not in the middle of a reply'
      else await $.turn.abort({ turnId })
    } else if (target.kind === 'chat') {
      const ran = (await $.mcp.call(APP_SERVER, 'stop_session', { session_id: target.taskId, session: target.name })) as { isError?: boolean; content?: unknown }
      const said = plain(textOf(ran.content))
      // The app says in plain words, not as an error, that it stopped nothing.
      if (ran.isError || !/^(?:Stopped|Asked) session/i.test(said)) why = said || 'the app did not say that it did'
      else $.ui.toast(said.startsWith('Asked') ? `Asked Claude to stop in ${target.name}.` : `Stopped Claude’s reply in ${target.name}.`)
      void quietly(() => readChats($))
      void quietly(() => poll($))
    } else {
      const ran = await $.tool.call({ tool: 'TaskStop', task_id: target.taskId, consent })
      why = ran.deny !== undefined ? ran.deny || 'it was refused' : ran.isError ? ran.text || 'the app could not stop it' : ''
      isOver = /No task found|not running|already (?:ended|finished|completed)/i.test(why)
    }
  } catch (err) {
    why = (err instanceof Error && err.message) || 'the call failed'
  }
  if (isOver) {
    if (target.kind === 'workflow') {
      // Its own record says how it ended, where there is one.
      const home = await homeOf($)
      if (home) await refreshRun($, home, target.id)
    }
    if (!isRunning(await read($, board), target.id)) return
    $.ui.toast(`${target.name} had already ended.`)
    await change($, (b, now) => (target.kind === 'workflow' ? endById(b, target.id, 'stopped', now, UNSAID) : endById(b, target.id, 'done', now)))
  } else if (why) $.ui.toast(`Could not stop ${target.name}: ${brief(why)}`, { timeoutMs: 8000 })
  else if (target.kind !== 'chat') await change($, (b, now) => endById(b, target.id, 'stopped', now, target.kind === 'agent' ? 'You stopped it.' : ''))
}

const actionsOf = ($: $): Actions => ({
  openPane: () => quietly(() => $.ui.open({ id: PANE, title: TITLE })),
  set: (part: Partial<View>) => quietly(() => setView($, part)),
  setAlerts: (isOn: boolean, hasSound: boolean) => quietly(() => setAlerts($, isOn, hasSound)),
  stop: (target: Target) => quietly(() => stop($, target)),
  turnAgent: (id: string) => quietly(() => turnAgent($, id)),
  turnRun: (id: string) => quietly(() => turnFold($, 'run', id)),
  goTo: (chat: OtherChat) =>
    quietly(async () => {
      const { platform } = await $.session.info()
      // Windows' own way to open a link, in half the time explorer.exe takes for it.
      const openers = platform === 'windows' || platform === 'wsl' ? [['rundll32.exe', 'url.dll,FileProtocolHandler'], ['explorer.exe']] : [[platform === 'macos' ? 'open' : 'xdg-open']]
      let isOpened = false
      for (const opener of openers) {
        try {
          const { exitCode } = await $.process.run([...opener, chat.link], { timeoutMs: 10_000 })
          // explorer.exe answers 1 even when it opened the link.
          isOpened = exitCode === 0 || opener[0] === 'explorer.exe'
        } catch {
          // No such program here.
        }
        if (isOpened) break
      }
      if (!isOpened) $.ui.toast('Could not open that chat from here.')
    }),
})

/** A question about something that has ended is withdrawn, so it does not come back should that run again. */
const forgetStop = async ($: $): Promise<void> => {
  const { askStop } = await read($, view)
  const id = askStop.replace(IN_LINE, '')
  if (id === '' || isRunning(await read($, board), id)) return
  if ((await read($, others)).some(c => `chat:${c.id}` === id && c.state === 'working' && c.isRunning !== false)) return
  await update($, view, v => (v.askStop === askStop ? { ...v, askStop: '' } : v))
}

/** The view as last set, in this chat or another. */
const recallView = async ($: $): Promise<void> => {
  const wasTall = (await read($, view)).isTall
  for (const key of KEPT) {
    const kept = await $.store.get(key)
    if (typeof kept === 'boolean') await update($, view, v => (v[key] === kept ? v : { ...v, [key]: kept }))
  }
  const kept = await $.store.get('motion')
  const motion = (['full', 'still', 'light'] as const).find(m => m === kept)
  if (motion) await update($, view, v => ((v.motion ?? 'full') === motion ? v : { ...v, motion }))
  // The rows put away in another chat take a question asked on them along; one asked on the line alone stays.
  await update($, view, v => (wasTall && !v.isTall && v.askStop.startsWith(IN_LINE) ? { ...v, askStop: '' } : v))
}

const sceneOf = async ($: $, columns: number, surface: string): Promise<Scene> => {
  const [b, chats, v, d, usual, usd, isPart, full, used, hasAnswer, now] = await Promise.all([
    read($, board), read($, others), read($, view), read($, details), read($, pace), read($, chatUsd), read($, isUsdPart), read($, fill), read($, limits), read($, hasApp), $.clock.now(), read($, tick),
  ])
  return { board: b, others: v.hasOthers ? chats : [], hidden: v.hasOthers ? [] : chats, view: v, details: d, pace: usual, chatUsd: usd, isUsdPart: isPart, fill: full, limits: used, hasApp: hasAnswer, now, columns, surface, isTerminal: surface === 'terminal' }
}
/** A terminal has a name for `Svg` too, but draws nothing for it. */
const uiOf = (els: Ui, surface: string, motion: Motion): Ui => surface === 'terminal' ? {
  // A terminal has no pictures and nothing that slides: only its clocks move, in every setting.
  Box: els.Box, Text: els.Text, Button: els.Button, Svg: undefined, Client: failed.has('clock') ? undefined : els.Client, canMove: !failed.has('frames'),
} : ({
  Box: els.Box, Text: els.Text, Button: els.Button, Svg: motion === 'light' ? undefined : els.Svg,
  // The other surfaces have the name too, but draw nothing for it.
  Client: motion === 'light' || failed.has('clock') || surface !== 'desktop' ? undefined : els.Client,
  canMove: motion === 'full' && !failed.has('frames'),
  canSlide: !failed.has('slide'),
  slideRound: slideFaults,
})

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await quietly(async () => {
      await $.command.register({ name: 'timeline', description: 'Show the timeline of workflows, agents, tasks and other chats' })
    })
    await quietly(() => recallView($))
    await quietly(() => recallPace($))
    await quietly(async () => {
      const home = await homeOf($)
      if (home) await adoptRuns($, home)
    })
    seen = null
    seenChats = null
    rung = null
    rangAt = 0
    appRows = null
    joinedAt = 0
    priced = new Map()
    for (const timer of timers) timer.cancel()
    timers = [
      $.clock.every(POLL_MS, () => quietly(() => poll($))),
      $.clock.every(CHATS_MS, () => quietly(() => readChats($))),
      $.clock.every(1000, () =>
        quietly(async () => {
          await quietly(() => look($))
          await quietly(() => forgetStop($))
          const now = await $.clock.now()
          const due = isLiveBoard(await read($, board)) ? TICK_MS : 2 * TICK_MS
          if (now - (await read($, tick)) >= due) await update($, tick, () => now)
        }),
      ),
    ]
    toldAt = await $.clock.now()
    await quietly(() => recallAsk($))
    // What is recalled was asked before: looks made while the app took its time knew nothing of it.
    rung = null
    void quietly(() => poll($))
    void quietly(() => readChats($))
    return started
  }).catch(($, e, next) => next(e))

  on('session.end', async ($, e, next) => {
    // The conversation is gone, and its question with it; the chat itself goes on.
    if (e.reason === 'clear' || e.reason === 'resume') {
      await change($, b => ({ ...b, main: EMPTY_MAIN }))
      void quietly(() => share($))
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  on('command.run', { command: 'timeline' }, async $ => {
    await $.ui.open({ id: PANE, title: TITLE })
    return { text: 'Timeline opened.' }
  })

  // ---- What is heard live

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) turnId = e.turnId
    await change($, (b, now) =>
      // What starts a turn need not be an answer: a task that ended, or a schedule, does too. `session.append` knows whose words they are.
      e.agentId === undefined ? { ...b, main: { ...EMPTY_MAIN, isWorking: true, startedAt: now, lastAt: now, waitingFor: b.main.waitingFor, asks: b.main.asks === true } } : heard(b, e.agentId, now, true),
    )
    if (e.agentId === undefined) void quietly(() => share($))
    return next(e)
  }).catch(($, e, next) => next(e))

  on('turn.step', async function* ($, e, next) {
    await change($, (b, now) => stepStarted(b, e.agentId, now))
    const stream = next(e)
    let count = 0
    let toldAt = await $.clock.now()
    let tokens = 0
    let usd: number | undefined = 0
    try {
      for await (const chunk of stream) {
        // Words still arriving are a sign of life; noted now and then, not for each piece.
        if (++count % 25 === 0) {
          const now = await $.clock.now()
          if (now - toldAt > 15_000) {
            toldAt = now
            await change($, (b, at) => heard(b, e.agentId, at))
          }
        }
        yield chunk
      }
      const result = await stream.result
      const u = result.usage
      if (u) {
        tokens = (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0)
        usd = costOf(u, u.model)
      }
      return result
    } finally {
      await change($, (b, now) => stepEnded(b, e.agentId, now, tokens, usd))
    }
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) turnId = ''
    await change($, (b, now) =>
      e.agentId === undefined
        ? { ...b, main: { ...EMPTY_MAIN, waitingFor: b.main.waitingFor, asks: b.main.asks === true || (e.reason === 'answer' && endsAsking(e.answer)) } }
        : endAgent(b, e.agentId, e.reason === 'answer' ? 'done' : e.reason === 'aborted' ? 'stopped' : 'failed', now, e.reason === 'refusal' ? (e.refusal.explanation ?? '') : ''),
    )
    if (e.agentId === undefined) void quietly(() => share($))
    return next(e)
  }).catch(($, e, next) => next(e))

  on('session.state', async ($, e, next) => {
    await change($, b => ({ ...b, main: { ...b.main, waitingFor: e.status === 'waiting' ? (e.waitingFor ?? 'input needed') : '' } }))
    void quietly(() => share($))
    return next(e)
  }).catch(($, e, next) => next(e))

  on('agent.spawn', async ($, e, next) => {
    const started = await next(e)
    const id = started.agentId
    if (id) {
      await change($, (b, now) =>
        startAgent(b, { id, name: e.description || e.name || e.subagentType, runId: e.workflow?.runId ?? '', at: now, isHeard: true, isInline: !e.background && !e.parentAgentId && !e.workflow }),
      )
    }
    return started
  }).catch(($, e, next) => next(e))

  on('tool.call', async ($, e, next) => {
    const id = e.tool_use_id
    const tool = String(e.tool)
    inputs.set(id, e as unknown as Record<string, unknown>)
    await change($, (b, now) => toolStarted(b, e.agentId, { id, tool, note: noteOf(e), at: now }))
    const left = e.agentId === undefined ? leavesQuestion(tool, e) : null
    if (left !== null) await change($, b => ({ ...b, main: { ...b.main, asks: left } }))
    // Told at once, not at the next look: the person may be in another chat.
    if (left !== null || (e.agentId === undefined && isAsking(await read($, board)))) void quietly(() => share($))
    let result: unknown
    let isBack = false
    try {
      const ran = await next(e)
      isBack = true
      // A call that failed has a result too: what went wrong.
      result = 'result' in ran && !ran.isError ? ran.result : undefined
      return ran
    } finally {
      inputs.delete(id)
      await change($, (b, now) => toolEnded(b, e.agentId, id, now))
      if (e.agentId === undefined && isQuestion(tool)) {
        // Picking from the choices answers whatever was open before them too.
        if (isBack) await change($, b => ({ ...b, main: { ...b.main, asks: false } }))
        void quietly(() => share($))
      }
      await quietly(() => noteResult($, tool, e, result))
    }
  }).catch(($, e, next) => next(e))

  // The person is asked, by the engine's own dialog: who asks is told here, and when it may go on by its call running or ending.
  on('classic.PermissionRequest', async ($, e, next) => {
    await change($, (b, now) => toolAsks(b, e.agent_id, e.tool_name, noteOf(e.tool_input), now, toolId => isSameInput(toolId, e.tool_input)))
    return next(e)
  }).catch(($, e, next) => next(e))

  on('tool.run', async ($, e, next) => {
    await change($, (b, now) => toolAllowed(b, e.agentId, e.tool_use_id, now))
    return next(e)
  }).catch(($, e, next) => next(e))

  on('session.append', async ($, e, next) => {
    // Only the engine's own deliveries announce an ending, not a person quoting one.
    if (e.door === 'prompt' || e.door === 'attachment' || e.door === 'delivery') {
      const kind = e.origin.kind
      if (isAnswer(e) && (await read($, board)).main.asks) {
        await change($, b => ({ ...b, main: { ...b.main, asks: false } }))
        void quietly(() => share($))
      }
      const endings = kind === 'composer' || kind === 'bridge' ? [] : endingsOf(textOf(e.message.content))
      if (endings.length) await change($, (b, now) => endings.reduce((x, end) => endById(x, end.id, end.status, now, end.why), b))
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  on('session.measure', async ($, e, next) => {
    await quietly(() => noteUsage($, e, true))
    return next(e)
  }).catch(($, e, next) => next(e))

  // Both carry the engine's own list of what runs in the background.
  on('classic.Stop', async ($, e, next) => {
    await quietly(() => noteBacked($, e.background_tasks))
    return next(e)
  }).catch(($, e, next) => next(e))
  on('classic.SubagentStop', async ($, e, next) => {
    await quietly(() => noteBacked($, e.background_tasks))
    return next(e)
  }).catch(($, e, next) => next(e))

  // ---- Drawing

  on('ui.fault', async ($, e, next) => {
    const part = ['frames', 'slide'].find(x => e.module.includes(x)) ?? 'clock'
    // Several may give up at the same moment: that is one time, and those of an earlier one are gone already.
    if (part === 'slide' && Number(/~(\d+)$/.exec(e.element)?.[1] ?? 0) !== slideFaults) return next(e)
    // On a busy computer it may happen; the next time they slide again.
    if (part !== 'slide' || ++slideFaults >= MOST_SLIDE_FAULTS) failed.add(part)
    if (part === 'slide') await quietly(() => update($, view, v => ({ ...v, slide: '' as const, moving: {} })))
    return next(e)
  })

  on('ui.message', async ($, e, next) => {
    const { slid, name } = (e.module.includes('slide') ? e.data ?? {} : {}) as { slid?: unknown; name?: unknown }
    if (slid === 1 || slid === 0) {
      const way = slid === 1 ? 'opening' : 'closing'
      // The folds of the finished open and shut together, each with a part of its own.
      await quietly(() => (name === 'line' ? endSlide($, way) : endFold($, str(name).startsWith('done:') ? 'done' : str(name), way)))
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const scene = await sceneOf($, e.props.bodyColumns, e.surface)
    return Band(uiOf($.ui.resolve(e), e.surface, scene.view.motion ?? 'full'), scene, actionsOf($), e.props.maxRows)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const scene = await sceneOf($, e.props.bodyColumns, e.surface)
    const ui = uiOf($.ui.resolve(e), e.surface, scene.view.motion ?? 'full')
    // Clicks may not reach the small form, so it is the band without buttons.
    return e.surface !== 'terminal' && e.props.placement === 'widget' ? Band(ui, scene, null) : Pane(ui, scene, actionsOf($))
  })
}
