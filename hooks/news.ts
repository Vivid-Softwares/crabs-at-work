// What is worth telling the person, and how long a run has left. No `$` here, so tests can hold it.
import type { Agent, Board, OtherChat, Run, Status } from '../types'
import { MINUTE, askersOf, clock, healthOf, isGuessed, isQuestion, phasesOf, span } from './core'

/** A later one takes the place of an earlier one with the same `key`, or else the same `kind`. */
export type News = { kind: 'stuck' | 'done' | 'failed' | 'limit'; key?: string; title: string; text: string }

/** What was so at the last look, so that only what changed since is told. */
export type Seen = {
  at: number
  /** The computer slept, or the app did: silence until this time proves nothing. */
  holdUntil: number
  agents: Record<string, Status>
  runs: Record<string, Status>
  stuck: string[]
}

export const NEEDS_YOU = 'needs you'

/** How many past agents the usual time is taken from. */
export const PACE_KEPT = 60
const PACE_LEAST = 5
/** An agent shorter than this did no work to speak of. */
const PACE_MIN_MS = 5000

const listOf = (names: string[]) => (names.length > 2 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.join(' and '))
const statuses = (list: { id: string; status: Status }[]) => Object.fromEntries(list.map(x => [x.id, x.status]))

/** The news since the last look, and how long each agent took that ended well meanwhile. A first look has none. */
export const newsOf = (seen: Seen | null, b: Board, now: number): { seen: Seen; news: News[]; took: number[] } => {
  const slept = seen !== null && now - seen.at > MINUTE
  const holdUntil = slept ? now + 2 * MINUTE : (seen?.holdUntil ?? 0)
  const stuckNow = b.agents.filter(a => healthOf(a, now) === 'stuck')
  const isHeld = now < holdUntil
  const known = new Set(seen?.stuck ?? stuckNow.map(a => a.id))
  const fresh = isHeld ? [] : stuckNow.filter(a => !known.has(a.id))
  const news: News[] = []
  if (fresh.length > 0) {
    const run = b.runs.find(r => r.id === fresh[0]!.runId)
    news.push({
      kind: 'stuck',
      title: fresh.length === 1 ? `${fresh[0]!.name} may be stuck` : `${fresh.length} agents may be stuck`,
      text: `${fresh.length === 1 ? `No sign of life for ${span(now - fresh[0]!.lastAt)}` : listOf(fresh.map(a => a.name))}${run ? `, in ${run.name}` : ''}.`,
    })
  }
  for (const run of b.runs) {
    if (seen?.runs[run.id] !== 'running' || (run.status !== 'done' && run.status !== 'failed')) continue
    const mine = b.agents.filter(a => a.runId === run.id)
    const took = clock((run.endedAt ?? now) - (run.startedAt || Math.min(now, ...mine.map(a => a.startedAt))))
    news.push({
      kind: run.status,
      title: `${run.name} ${run.status === 'done' ? 'finished' : 'failed'}`,
      text: `${mine.length} agent${mine.length === 1 ? '' : 's'}, ${took}.`,
    })
  }
  return {
    seen: {
      at: now, holdUntil, agents: statuses(b.agents), 
      // One only guessed to be over still has its ending to tell.
      runs: statuses(b.runs.map(r => (isGuessed(r) ? { ...r, status: 'running' as const } : r))),
      stuck: stuckNow.map(a => a.id).filter(id => known.has(id) || !isHeld),
    },
    news,
    took: b.agents
      .filter(a => seen?.agents[a.id] === 'running' && a.status === 'done' && a.runId !== '' && a.endedAt !== null)
      .map(a => a.endedAt! - a.startedAt)
      .filter(ms => ms >= PACE_MIN_MS),
  }
}

/**
 * Another chat that has just come to need the person, in a line each. `told` keeps the questions already
 * told of: the app forgets one that was looked at and left, and thinks of it again when the chat stirs.
 */
export const chatNewsOf = (old: OtherChat[] | null, next: OtherChat[], told: Set<string> = new Set()): string[] => {
  const isFresh = (c: OtherChat) => {
    if (!c.work?.since) return true
    const key = `${c.id} ${c.work.since}`
    return !told.has(key) && !!told.add(key)
  }
  const waits = new Set(next.filter(c => c.state === 'needs_input' && isFresh(c)).map(c => c.id))
  if (old === null) return []
  return next.flatMap(c => {
    const was = old.find(o => o.id === c.id)
    // Answered and asking again between two looks, it seems never to have stopped waiting; only the time tells.
    const isNext = !!was?.work?.since && !!c.work?.since && was.work.since !== c.work.since
    if (waits.has(c.id) && (was?.state !== 'needs_input' || isNext)) return [`${c.title} ${NEEDS_YOU}`]
    if (c.state === 'failed' && was?.state !== 'failed') return [`${c.title} failed`]
    const stuck = c.work?.stuck ?? 0
    // Its numbers come and go with its reports, so only a rise within one counts.
    return was?.work && stuck > was.work.stuck ? [`${c.title}: ${stuck} agent${stuck === 1 ? '' : 's'} may be stuck`] : []
  })
}

/** What this chat waits for the person with, and since when it is so; 0 once the sound for it was made. */
export type Rung = Record<string, number>
/** An answer given at once needs no sound. */
export const RING_AFTER_MS = 1500
/** Agents that ask at about the same time interrupt the person once, not each. */
export const RING_GAP_MS = 10_000
/** A question its last reply ended with. */
const LEFT = 'left'

/**
 * Whether it is time for a sound: this chat has just come to need the person, and still does. Each thing it
 * waits with has one sound, however long it waits; what was there at the first look has none. Soon after a
 * sound (`rangAt`) there is no other: what is asked beside a thing already told of goes with that, and what
 * is asked after an answer has its sound a little later.
 */
export const ringOf = (old: Rung | null, b: Board, now: number, rangAt = 0): { rung: Rung; isDue: boolean } => {
  const { main } = b
  // A menu the person opened is no question to them.
  const isHeld = main.waitingFor !== '' && main.waitingFor !== 'dialog open'
  const calls = [...main.open, ...askersOf(b).flatMap(a => a.open)].filter(t => t.asksAt !== undefined || isQuestion(t.tool))
  const waits = [...(isHeld && calls.length > 0 ? calls.map(t => t.id) : isHeld ? ['chat'] : []), ...(main.asks ? [LEFT] : [])]
  const rung: Rung = {}
  const isSoon = rangAt > 0 && now - rangAt < RING_GAP_MS
  const hasTold = waits.some(id => old?.[id] === 0)
  let isDue = false
  for (const id of waits) {
    const since = old === null ? 0 : (old[id] ?? now)
    // Claude may still be writing the words that go with its question.
    const isReady = since > 0 && now - since >= RING_AFTER_MS && (id !== LEFT || !main.isWorking) && (!isSoon || hasTold)
    isDue ||= isReady && !isSoon
    rung[id] = isReady ? 0 : since
  }
  return { rung, isDue }
}

const middle = (list: number[]): number => {
  const s = [...list].sort((x, y) => x - y)
  const half = s.length >> 1
  return s.length % 2 ? s[half]! : (s[half - 1]! + s[half]!) / 2
}

/**
 * About how long a run still needs, or null when nothing supports a guess. Each
 * phase takes as long as its agents usually do: by those done in the phase, else
 * in the run, else in earlier runs (`pace`). Agents of a phase are taken to run
 * side by side, and one past its usual time to need some 40% more.
 */
export const leftOf = (run: Run, agents: Agent[], pace: number[], now: number): number | null => {
  if (run.status !== 'running') return null
  const mine = agents.filter(a => a.runId === run.id)
  if (mine.length === 0 || mine.some(a => healthOf(a, now) === 'stuck')) return null
  const tookOf = (list: Agent[]) => list.filter(a => a.status === 'done' && a.endedAt !== null).map(a => a.endedAt! - a.startedAt)
  const inRun = tookOf(mine)
  const usual = (list: Agent[]): number | null => {
    const own = tookOf(list)
    return own.length > 0 ? middle(own) : inRun.length > 0 ? middle(inRun) : pace.length >= PACE_LEAST ? middle(pace) : null
  }
  const phases = phasesOf(run, agents)
  const loose = mine.filter(a => !phases.some(p => p.title === a.phase))
  const groups = [...phases.map(p => mine.filter(a => a.phase === p.title)), ...(loose.length > 0 ? [loose] : [])]
  let left = 0
  for (const group of groups) {
    const each = usual(group)
    if (each === null) return null
    const live = group.filter(a => a.status === 'running')
    if (live.length > 0) left += Math.max(...live.map(a => Math.max(each - (now - a.startedAt), 0.4 * Math.max(each, now - a.startedAt))))
    else if (group.length === 0) left += each
  }
  return left > 0 ? left : null
}

/** A guess said as roughly as it is known. */
export const aboutOf = (ms: number): string => {
  const m = ms / MINUTE
  if (m < 1) return 'under 1m'
  const step = m < 10 ? 1 : m < 60 ? 5 : 15
  return `about ${span(Math.round(m / step) * step * MINUTE)}`
}
