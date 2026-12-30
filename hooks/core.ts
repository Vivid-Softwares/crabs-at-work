// The timeline's facts and arithmetic: no `$`, no drawing, so tests can hold it.
import type { Agent, Beat, Board, Main, OpenTool, OtherChat, Run, Snapshot, Status, Task } from '../types'

export const MINUTE = 60_000
/** Silent this long while thinking: shown as quiet, then as stuck. */
export const QUIET_MS = 3 * MINUTE
export const STUCK_MS = 8 * MINUTE
/** A command is cut off after 10 minutes at most, so one open longer than this is not normal. */
export const TOOL_STUCK_MS = 12 * MINUTE
/** One long think can write nothing for 5 minutes and be fine, so a reply under way gets longer. */
export const THINK_QUIET_MS = 6 * MINUTE
export const THINK_STUCK_MS = 12 * MINUTE
/** Stands among an agent's open calls while the model is writing its reply. */
export const THINKING = 'Thinking'
/** Two signs of life closer than this are one stretch of work. */
const JOIN_MS = 90_000
const MAX_BEATS = 80
/** A run found on disk counts as going only if one of its agents wrote this recently. */
export const ADOPT_MS = 15 * MINUTE

/** Tools that wait on something else by design: an agent in one is waiting, never stuck. */
const WAITING_TOOLS = new Set([
  'Agent', 'Task', 'Workflow', 'Monitor', 'TaskOutput', 'GetTask', 'AskUserQuestion', 'ExitPlanMode', 'SendMessage',
])

export const EMPTY_MAIN: Main = { isWorking: false, startedAt: 0, lastAt: 0, waitingFor: '', open: [] }
export const EMPTY: Board = { main: EMPTY_MAIN, runs: [], agents: [], tasks: [] }

export const str = (x: unknown): string => (typeof x === 'string' ? x : '')
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null)
const obj = (x: unknown): Record<string, unknown> =>
  x !== null && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {}
const json = (text: string): Record<string, unknown> => {
  try {
    return obj(JSON.parse(text))
  } catch {
    return {}
  }
}

/**
 * Words from outside on one plain line: a colour code or another control character in a drawn
 * text makes the app refuse the whole pane.
 */
export const plain = (text: string): string =>
  text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/[\x00-\x08\x0e-\x1f\x7f-\x9f]/g, '').replace(/\s+/g, ' ').trim()
/** Cut to `max`, never through the middle of one character. */
const upTo = (text: string, max: number): string => text.slice(0, max).replace(/[\ud800-\udbff]$/, '')

// ---- Signs of life

export const addBeat = (beats: Beat[], from: number, to: number): Beat[] => {
  const last = beats[beats.length - 1]
  if (last && from - last[1] <= JOIN_MS) {
    return to <= last[1] ? beats : [...beats.slice(0, -1), [last[0], to]]
  }
  const next: Beat[] = [...beats, [from, to]]
  if (next.length <= MAX_BEATS) return next
  // Over the cap the oldest two become one.
  return [[next[0]![0], next[1]![1]], ...next.slice(2)]
}

const mapAgent = (b: Board, id: string, fn: (a: Agent) => Agent): Board =>
  b.agents.some(a => a.id === id) ? { ...b, agents: b.agents.map(a => (a.id === id ? fn(a) : a)) } : b

const mapMain = (b: Board, fn: (m: Main) => Main): Board => ({ ...b, main: fn(b.main) })

/** `tokens` only where they were counted along with the price. */
export const setCost = (b: Board, id: string, usd: number, hasUnknownPrice: boolean, tokens?: number): Board =>
  mapAgent(b, id, a =>
    a.usd === usd && (a.hasUnknownPrice ?? false) === hasUnknownPrice && (tokens === undefined || a.tokens === tokens)
      ? a
      : { ...a, usd, hasUnknownPrice, ...(tokens === undefined ? {} : { tokens }) },
  )

export const heard = (b: Board, id: string | undefined, now: number, isStep = false): Board =>
  id === undefined
    ? mapMain(b, m => ({ ...m, lastAt: now }))
    : mapAgent(b, id, a => {
        // A new request from an agent that had ended means it was woken again.
        if (a.status !== 'running' && !isStep) return a
        return { ...a, ...(a.status === 'running' ? {} : { why: '' }), status: 'running', endedAt: null, isHeard: true, lastAt: now, beats: addBeat(a.beats, now, now) }
      })

export const toolStarted = (b: Board, id: string | undefined, tool: OpenTool): Board => {
  if (id === undefined) return mapMain(b, m => ({ ...m, lastAt: tool.at, open: [...m.open, tool].slice(-20) }))
  return mapAgent(heard(b, id, tool.at), id, a => ({ ...a, calls: a.calls + 1, open: [...a.open, tool].slice(-20) }))
}

export const toolEnded = (b: Board, id: string | undefined, toolId: string, now: number): Board => {
  if (id === undefined) return mapMain(b, m => ({ ...m, lastAt: now, open: m.open.filter(t => t.id !== toolId) }))
  return mapAgent(b, id, a => {
    const tool = a.open.find(t => t.id === toolId)
    const open = a.open.filter(t => t.id !== toolId)
    if (a.status !== 'running') return { ...a, open }
    // The time a command ran is work, however silent it was. One the person said no to never ran.
    const ranFrom = tool?.asksAt === undefined ? (tool?.at ?? now) : now
    return { ...a, open, lastAt: now, beats: addBeat(tool ? addBeat(a.beats, tool.at, tool.at) : a.beats, ranFrom, now) }
  })
}

const mapOpen = (b: Board, id: string | undefined, fn: (open: OpenTool[]) => OpenTool[]): Board =>
  id === undefined ? mapMain(b, m => ({ ...m, open: fn(m.open) })) : mapAgent(b, id, a => ({ ...a, open: fn(a.open) }))

/** The engine asks the person about a call. It names the tool and what is asked, not the call: it is the
 *  newest with the same input (`isSame`), else with the same note, which leaves much of the input out. */
export const toolAsks = (b: Board, id: string | undefined, tool: string, note: string, now: number, isSame: (toolId: string) => boolean = () => false): Board =>
  mapOpen(b, id, open => {
    const fits = open.filter(t => t.tool === tool && t.asksAt === undefined)
    const one = fits.filter(t => isSame(t.id)).pop() ?? fits.filter(t => t.note === note).pop() ?? fits.pop()
    return one ? open.map(t => (t === one ? { ...t, asksAt: now } : t)) : open
  })

/** Allowed, or settled without the person: it runs from now on, so the wait is not counted as its work. */
export const toolAllowed = (b: Board, id: string | undefined, toolId: string, now: number): Board => {
  const open = id === undefined ? b.main.open : b.agents.find(a => a.id === id)?.open ?? []
  if (!open.some(t => t.id === toolId && t.asksAt !== undefined)) return b
  return mapOpen(heard(b, id, now), id, list => list.map(({ asksAt, ...t }) => (t.id === toolId ? { ...t, at: now } : asksAt === undefined ? t : { ...t, asksAt })))
}

/** The model was asked for its next reply: until it ends, silence is thinking. */
export const stepStarted = (b: Board, id: string | undefined, now: number): Board => {
  const next = heard(b, id, now, true)
  if (id === undefined) return next
  return mapAgent(next, id, a => ({ ...a, open: [...a.open.filter(t => t.tool !== THINKING), { id: THINKING, tool: THINKING, note: '', at: now }] }))
}

/** `usd` is what the reply would cost; undefined for a model with no known price. */
export const stepEnded = (b: Board, id: string | undefined, now: number, tokens = 0, usd: number | undefined = 0): Board => {
  const next = heard(b, id, now)
  return id === undefined ? next : mapAgent(next, id, a => ({
    ...a, open: a.open.filter(t => t.tool !== THINKING), ...(tokens > 0 ? { tokens: (a.tokens ?? 0) + tokens } : {}),
    ...(usd === undefined ? { hasUnknownPrice: true } : usd > 0 ? { usd: (a.usd ?? 0) + usd } : {}),
  }))
}

// ---- Runs, agents and tasks

const because = (why: string) => (why ? { why } : {})
/** Said of a run that is over by all signs, though nothing announced it: a guess, until it is announced. */
export const UNSAID = 'It ended without saying how.'
export const isGuessed = (r: Run): boolean => r.status === 'stopped' && r.why === UNSAID

export const startAgent = (
  b: Board,
  x: { id: string; name: string; runId: string; phase?: string; at: number; lastAt?: number; isHeard: boolean; isInline?: boolean },
): Board => {
  const name = plain(x.name)
  if (b.agents.some(a => a.id === x.id)) {
    // Woken again, it may now run behind a chat that waited for it before.
    return mapAgent(b, x.id, a => ({ ...a, status: 'running', endedAt: null, why: '', isInline: x.isInline ?? false, name: name || a.name, lastAt: x.at, beats: addBeat(a.beats, x.at, x.at) }))
  }
  const agent: Agent = {
    id: x.id, name: name || 'agent', runId: x.runId, phase: plain(x.phase ?? ''), status: 'running',
    startedAt: x.at, endedAt: null, lastAt: x.lastAt ?? x.at, isHeard: x.isHeard, open: [],
    beats: [[x.at, x.lastAt ?? x.at]], calls: 0, ...(x.isInline ? { isInline: true } : {}), ...(x.isHeard ? {} : { isFound: true }),
  }
  const withRun = x.runId && !b.runs.some(r => r.id === x.runId) ? upsertRun(b, { id: x.runId, startedAt: x.at }) : b
  return prune({ ...withRun, agents: [...withRun.agents, agent] })
}

export const endAgent = (b: Board, id: string, status: Status, at: number, why = ''): Board =>
  mapAgent(b, id, a => (a.status === 'running' ? { ...a, status, endedAt: Math.max(at, a.startedAt), open: [], ...because(why) } : why && !a.why ? { ...a, why } : a))

/** The chat no longer waits for this agent. */
export const sentBehind = (b: Board, id: string): Board => mapAgent(b, id, a => (a.isInline ? { ...a, isInline: false } : a))

export const upsertRun = (b: Board, given: Partial<Run> & { id: string }): Board => {
  const x = {
    ...given, ...(given.name === undefined ? {} : { name: plain(given.name) }), ...(given.summary === undefined ? {} : { summary: plain(given.summary) }),
    ...(given.phases === undefined ? {} : { phases: given.phases.map(plain).filter(Boolean) }),
  }
  const old = b.runs.find(r => r.id === x.id)
  if (old) return { ...b, runs: b.runs.map(r => (r === old ? { ...r, ...x } : r)) }
  const run: Run = {
    taskId: '', name: 'Workflow', summary: '', phases: [], dir: '', status: 'running', startedAt: 0, endedAt: null, ...x,
  }
  return prune({ ...b, runs: [...b.runs, run] })
}

/** Ends whatever goes by this id: a run (by its own or its task's id), a background task, or an agent. */
export const endById = (b: Board, id: string, status: Status, at: number, why = ''): Board => {
  const run = b.runs.find(r => r.id === id || (r.taskId !== '' && r.taskId === id))
  if (run) {
    const isGuess = isGuessed(run) && status !== 'stopped'
    if (run.status !== 'running' && !isGuess) return b
    const runs = b.runs.map(r => (r === run ? { ...r, status, endedAt: r.endedAt ?? at, why } : r))
    const agents = b.agents.map(a =>
      a.runId === run.id && (a.status === 'running' || (isGuess && a.status === 'stopped' && a.endedAt === run.endedAt))
        ? { ...a, status: status === 'done' ? ('done' as const) : ('stopped' as const), endedAt: a.endedAt ?? at, open: [] }
        : a,
    )
    return { ...b, runs, agents }
  }
  // A task's own announcement outranks an earlier guess that it was over.
  if (b.tasks.some(t => t.id === id)) {
    return { ...b, tasks: b.tasks.map(t => (t.id === id ? { ...t, status, endedAt: t.endedAt ?? at, ...because(why) } : t)) }
  }
  return endAgent(b, id, status, at, why)
}

export const startTask = (b: Board, id: string, name: string, at: number): Board => {
  const task: Task = { id, name: plain(name) || 'command', status: 'running', startedAt: at, endedAt: null }
  return prune({ ...b, tasks: [...b.tasks.filter(t => t.id !== id), task] })
}

const newestEnded = <T extends { status: Status; endedAt: number | null }>(list: T[], keep: number): Set<T> =>
  new Set(list.filter(x => x.status !== 'running').sort((x, y) => (y.endedAt ?? 0) - (x.endedAt ?? 0)).slice(0, keep))

/** Everything running stays; of what ended, the newest few. */
export const prune = (b: Board): Board => {
  const keepRuns = newestEnded(b.runs, 5)
  const runs = b.runs.filter(r => r.status === 'running' || keepRuns.has(r))
  const ids = new Set(runs.map(r => r.id))
  const alone = newestEnded(b.agents.filter(a => a.runId === ''), 12)
  const keepTasks = newestEnded(b.tasks, 6)
  return {
    ...b,
    runs,
    agents: b.agents.filter(a => (a.runId === '' ? a.status === 'running' || alone.has(a) : ids.has(a.runId))),
    tasks: b.tasks.filter(t => t.status === 'running' || keepTasks.has(t)),
  }
}

// ---- What the engine leaves on disk

export type FileEntry = { name: string; mtimeMs: number }
type JournalAgent = { id: string; key: string; name: string; phase: string; isDone: boolean }

export const parseJournal = (text: string): JournalAgent[] => {
  const out = new Map<string, JournalAgent>()
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue
    const row = json(line)
    const id = str(row.agentId)
    if (!id) continue
    if (row.type === 'started') out.set(id, { id, key: str(row.key), name: str(row.label), phase: str(row.phase), isDone: false })
    if (row.type === 'result') {
      const known = out.get(id)
      if (known) known.isDone = true
    }
  }
  return [...out.values()]
}

/** How long each agent of a finished run took, by its first and last file. */
export const paceOf = (files: FileEntry[]): number[] => {
  const at = new Map(files.map(f => [f.name, f.mtimeMs]))
  return files.flatMap(f => {
    const id = /^agent-(.+)\.meta\.json$/.exec(f.name)?.[1]
    const took = id ? (at.get(`agent-${id}.jsonl`) ?? 0) - f.mtimeMs : 0
    return took >= 5000 ? [took] : []
  })
}

/**
 * Joins a run's folder to the board: names and phases from its journal, each
 * agent's start (its .meta.json), last write (its .jsonl) and end.
 */
export const foldFiles = (b: Board, runId: string, files: FileEntry[], journal: JournalAgent[], now: number): Board => {
  const at = new Map(files.map(f => [f.name, Math.min(f.mtimeMs, now)]))
  const runAt = b.runs.find(r => r.id === runId)?.startedAt ?? 0
  let next = b
  journal.forEach((j, i) => {
    const startAt = at.get(`agent-${j.id}.meta.json`) ?? now
    const wroteAt = Math.max(at.get(`agent-${j.id}.jsonl`) ?? startAt, startAt)
    if (!next.agents.some(a => a.id === j.id)) {
      next = startAgent(next, { id: j.id, name: j.name, runId, phase: j.phase, at: startAt, lastAt: wroteAt, isHeard: false })
    }
    next = mapAgent(next, j.id, a => {
      const named = { ...a, runId, name: plain(j.name) || a.name, phase: plain(j.phase) || a.phase }
      return wroteAt > a.lastAt && a.status === 'running'
        ? { ...named, lastAt: wroteAt, beats: addBeat(a.beats, wroteAt, wroteAt) }
        : named
    })
    if (j.isDone) next = endAgent(next, j.id, 'done', at.get(`agent-${j.id}.prefix.json`) ?? wroteAt)
    // The same call started again under another id: this try was given up.
    else if (j.key && journal.slice(i + 1).some(x => x.key === j.key)) next = endAgent(next, j.id, 'stopped', wroteAt)
    // Cut off in an earlier go of a workflow that was taken up again.
    else if (wroteAt < runAt - 5000 && !next.agents.some(a => a.id === j.id && a.isHeard)) next = endAgent(next, j.id, 'stopped', wroteAt)
  })
  return next
}

/** A reason on one line. */
export const brief = (text: string): string => upTo(plain(text.replace(/<\/?tool_use_error>/g, '')), 200)

/** The record the engine writes as a run ends, or null when it is not one. */
export const parseRunRecord = (text: string): { status: Status; startedAt: number | null; endedAt: number | null; name: string; phases: string[]; why: string; whys: Record<string, string> } | null => {
  const raw = json(text)
  const status = str(raw.status)
  if (status === '' || status === 'running') return null
  const startedAt = num(raw.startTime)
  const took = num(raw.durationMs)
  return {
    status: statusOf(status),
    startedAt,
    endedAt: startedAt !== null && took !== null ? startedAt + took : null,
    name: str(raw.workflowName),
    phases: Array.isArray(raw.phases) ? raw.phases.map(p => str(obj(p).title)).filter(Boolean) : [],
    why: brief(str(raw.error)),
    whys: Object.fromEntries(
      (Array.isArray(raw.workflowProgress) ? raw.workflowProgress.map(obj) : []).filter(p => str(p.agentId) && str(p.error)).map(p => [str(p.agentId), brief(str(p.error))]),
    ),
  }
}

export const statusOf = (word: string): Status =>
  word === 'completed' || word === 'done' ? 'done' : word === 'failed' || word === 'error' ? 'failed' : 'stopped'

/** `name`, `description` and phase titles out of a workflow script's `meta`, read as text and never run. */
export const parseScript = (text: string): { name: string; summary: string; phases: string[] } => {
  const start = text.indexOf('{', Math.max(0, text.search(/export\s+const\s+meta\b/)))
  const meta = start < 0 ? '' : balanced(text, start)
  const at = meta.search(/\bphases\s*:\s*\[/)
  const list = at < 0 ? '' : balanced(meta, meta.indexOf('[', at))
  const head = list ? meta.replace(list, '') : meta
  const one = (key: string) => quoted(new RegExp(`\\b${key}\\s*:\\s*`).exec(head), head)
  const phases: string[] = []
  for (const m of list.matchAll(/\btitle\s*:\s*/g)) {
    const title = quoted(m, list)
    if (title) phases.push(title)
  }
  return { name: one('name'), summary: one('description'), phases }
}

const quoted = (m: RegExpExecArray | RegExpMatchArray | null, text: string): string => {
  if (!m) return ''
  const rest = text.slice((m.index ?? 0) + m[0].length)
  const hit = /^(['"`])((?:\\.|(?!\1)[^\\])*)\1/.exec(rest)
  return hit ? hit[2]!.replace(/\\(.)/g, '$1') : ''
}

/** The bracketed piece opening at `start`, minding strings; '' when it never closes. */
const balanced = (text: string, start: number): string => {
  let depth = 0
  let quote = ''
  for (let i = start; i < text.length; i++) {
    const c = text[i]!
    if (quote) {
      if (c === '\\') i++
      else if (c === quote) quote = ''
    } else if (c === '"' || c === "'" || c === '`') quote = c
    else if (c === '{' || c === '[') depth++
    else if ((c === '}' || c === ']') && --depth === 0) return text.slice(start, i + 1)
  }
  return ''
}

/** Every ending a row of the conversation announces. */
export const endingsOf = (text: string): { id: string; status: Status; why?: string }[] =>
  [...text.matchAll(/<task-notification>([\s\S]*?)<\/task-notification>/g)].flatMap(([, all]) => {
    // An agent's own answer is in there too, and may talk of anything.
    const body = all!.replace(/<result>[\s\S]*<\/result>/, '')
    const word = /<status>([^<]*)<\/status>/.exec(body)?.[1]?.trim() ?? ''
    if (!['completed', 'failed', 'killed', 'stopped'].includes(word)) return []
    const summary = /<summary>([\s\S]*?)<\/summary>/.exec(body)?.[1] ?? ''
    const code = /exit code (\d+)\W*$/.exec(summary)?.[1]
    const status = word === 'completed' && code !== undefined && code !== '0' ? 'failed' : statusOf(word)
    const why = status === 'failed' ? brief(summary) : ''
    return [...body.matchAll(/<task-id>([^<]+)<\/task-id>/g)].map(m => ({ id: m[1]!, status, ...because(why) }))
  })

export const textOf = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.map(block => str(obj(block).text)).join(' ')
      : ''

/** What a call is doing, in a few words: its own description, else its file or command. */
export const noteOf = (input: unknown): string => {
  const o = obj(input)
  const file = str(o.file_path) || str(o.notebook_path)
  const text = str(o.description) || (file ? file.split(/[\\/]/).pop()! : '') || str(o.command) || str(o.pattern) || str(o.query) || str(o.url)
  // A command's opening `cd` and long folders say little of what it does.
  return upTo(plain(text)
    .replace(/^cd\s+("[^"]*"|'[^']*'|[^\s;&]+)\s*(;|&&)\s*/, '')
    .replace(/(?:[A-Za-z]:)?(?:[\\/][\w.@~-]+){3,}/g, path => path.split(/[\\/]/).pop()!), 90)
}

/** `mcp__server__tool` as `tool`. */
export const toolName = (tool: string): string => (tool.startsWith('mcp__') ? tool.split('__').pop() || tool : tool)

const VERBS: Record<string, string> = {
  Bash: 'command', PowerShell: 'command', Edit: 'editing', MultiEdit: 'editing', Write: 'writing', NotebookEdit: 'editing',
  Read: 'reading', Grep: 'searching', Glob: 'searching', WebFetch: 'browsing', WebSearch: 'browsing',
}
/** A tool as a person would say it. */
export const verbOf = (tool: string): string => VERBS[tool] ?? toolName(tool)

/** The call an agent is in, leaving out the thinking between calls. */
export const callOf = (a: Pick<Agent, 'open'>): OpenTool | undefined => a.open.find(t => t.asksAt !== undefined) ?? a.open.filter(t => t.tool !== THINKING).pop()
/** Those of its calls that have begun: one the person has yet to allow has not. */
const begunOf = (a: Pick<Agent, 'open'>): OpenTool[] => a.open.filter(t => t.tool !== THINKING && t.asksAt === undefined)
/** The agents that cannot go on before the person allows something, the longest waiting first. */
export const askersOf = (b: Board): Agent[] =>
  b.agents.filter(a => a.status === 'running' && callOf(a)?.asksAt !== undefined).sort((x, y) => callOf(x)!.asksAt! - callOf(y)!.asksAt!)

// ---- What runs in the background, as the engine lists it

type Backed = { id: string; type: string; status: string; description: string; command?: string; name?: string }

/** Commands on the engine's list that the board does not have: they began before the mod did. */
export const unknownTasks = (b: Board, list: readonly Backed[]): string[] =>
  list.filter(t => (t.type === 'shell' || t.type === 'monitor') && !b.tasks.some(x => x.id === t.id)).map(t => t.id)

/**
 * Sets the board right by the engine's list, taken at `asOf`: commands it did
 * not know are added, commands and runs no longer listed are over, and a run
 * whose task id is unknown gets it where only one goes by that name.
 */
export const foldBacked = (b: Board, list: readonly Backed[], starts: ReadonlyMap<string, Launch>, asOf: number): Board => {
  let next = b
  for (const id of unknownTasks(b, list)) {
    const t = list.find(x => x.id === id)!
    next = startTask(next, id, noteOf({ description: t.description, command: t.command }), Math.min(starts.get(id)?.at || asOf, asOf))
  }
  // One just started may be younger than the list, and is given the benefit of the doubt.
  const isListed = (t: Task) => list.some(x => x.id === t.id)
  for (const t of b.tasks) if (t.status === 'running' && t.startedAt < asOf - 5000 && !isListed(t)) next = endById(next, t.id, 'done', asOf)
  if (b.tasks.some(t => t.status !== 'running' && isListed(t))) {
    next = { ...next, tasks: next.tasks.map(t => (t.status !== 'running' && isListed(t) ? { id: t.id, name: t.name, status: 'running', startedAt: t.startedAt, endedAt: null } : t)) }
  }
  // An agent sent to the background no longer holds the chat up, so it can be stopped by itself.
  const behind = new Set(list.filter(x => x.type === 'subagent').map(x => x.id))
  if (next.agents.some(a => a.isInline && behind.has(a.id))) next = { ...next, agents: next.agents.map(a => (behind.has(a.id) ? { ...a, isInline: false } : a)) }
  for (const t of list.filter(x => x.type === 'workflow')) {
    const same = next.runs.filter(r => r.status === 'running' && r.taskId === '' && r.name === t.name)
    if (same.length === 1 && !next.runs.some(r => r.taskId === t.id)) next = upsertRun(next, { id: same[0]!.id, taskId: t.id })
    // Listed, so not over after all.
    next = { ...next, runs: next.runs.map(r => (r.taskId === t.id && r.status === 'stopped' ? { ...r, status: 'running', endedAt: null, why: '' } : r)) }
  }
  for (const id of unlistedRuns(next, list, asOf)) next = endById(next, id, 'stopped', asOf, UNSAID)
  return next
}

/** Runs the board has going and the engine does not list: they went with the app, or ended unheard. */
export const unlistedRuns = (b: Board, list: readonly Backed[], asOf: number): string[] => {
  const listed = list.filter(t => t.type === 'workflow').map(t => t.id)
  // One that cannot be told from a listed one is left alone.
  const isUnsure = listed.some(id => !b.runs.some(r => r.taskId === id))
  return b.runs
    .filter(r => r.status === 'running' && r.startedAt < asOf - 5000 && (r.taskId === '' ? !isUnsure : !listed.includes(r.taskId)))
    .map(r => r.id)
}

export type Launch = { taskId: string; at: number }

/** Where the chat's own file says a run or a background command was started: by run id, or the command's task id. */
export const launchesIn = (text: string, wanted: ReadonlySet<string>): Map<string, Launch> => {
  const out = new Map<string, Launch>()
  for (const line of text.split('\n')) {
    if (!line.includes('"toolUseResult":{') || ![...wanted].some(id => line.includes(id))) continue
    const row = json(line)
    const result = obj(row.toolUseResult)
    const at = Date.parse(str(row.timestamp)) || 0
    const id = str(result.runId) || str(result.backgroundTaskId) || str(result.taskId)
    // The last one counts: a run taken up again keeps its id and gets a new task.
    if (wanted.has(id)) out.set(id, { taskId: str(result.taskId) || id, at })
  }
  return out
}

// ---- Judging

export type Health = 'working' | 'asking' | 'waiting' | 'quiet' | 'stuck' | Status

export const healthOf = (a: Pick<Agent, 'status' | 'open' | 'lastAt' | 'isHeard'>, now: number): Health => {
  if (a.status !== 'running') return a.status
  if (a.open.some(t => t.asksAt !== undefined)) return 'asking'
  if (a.open.some(t => WAITING_TOOLS.has(t.tool))) return 'waiting'
  const calls = a.open.filter(t => t.tool !== THINKING)
  if (calls.length > 0) {
    const openFor = now - Math.max(a.lastAt, ...calls.map(t => t.at))
    return openFor > TOOL_STUCK_MS ? 'stuck' : 'working'
  }
  const silent = now - a.lastAt
  // A reply is under way, or it is known by its transcript alone and may be in a long command: allow for one.
  const isPatient = !a.isHeard || a.open.length > 0
  if (silent > (isPatient ? THINK_STUCK_MS : STUCK_MS)) return 'stuck'
  return silent > (isPatient ? THINK_QUIET_MS : QUIET_MS) ? 'quiet' : 'working'
}

export const span = (ms: number): string => {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m`
  return m % 60 === 0 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 60)}h ${m % 60}m`
}

/** 42 as `0:42`, and `1:02:03` past the hour. */
export const clock = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000))
  const two = (x: number) => String(x).padStart(2, '0')
  const h = Math.floor(s / 3600)
  return h > 0 ? `${h}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`
}

export const tokensOf = (n: number): string =>
  n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n)

export type Kind = 'command' | 'reading' | 'editing' | 'browsing' | 'thinking' | 'waiting' | 'other' | 'done'
const KINDS: Record<string, Kind> = {
  command: 'command', editing: 'editing', writing: 'editing', reading: 'reading', searching: 'reading', browsing: 'browsing',
}

/** What an agent is at right now: the kind of work, that in a word, and for how long. */
export const doingOf = (a: Agent, now: number): { kind: Kind; word: string; since: number } => {
  if (a.status !== 'running') return { kind: a.status === 'done' ? 'done' : 'other', word: a.status, since: a.endedAt ?? now }
  const call = callOf(a)
  // Known from its files alone: that it is at work shows, what it is at does not.
  if (!call && !a.isHeard) return { kind: 'other', word: 'working', since: now }
  if (!call) return { kind: 'thinking', word: 'thinking', since: a.lastAt }
  if (call.asksAt !== undefined) return { kind: 'waiting', word: 'needs your OK', since: call.asksAt }
  if (WAITING_TOOLS.has(call.tool)) return { kind: 'waiting', word: 'waiting', since: call.at }
  const word = verbOf(call.tool)
  return { kind: KINDS[word] ?? 'other', word: word === 'command' ? 'running a command' : word, since: call.at }
}

/** The agent's state in words. */
export const wordsOf = (a: Agent, now: number): string => {
  const health = healthOf(a, now)
  const open = callOf(a)
  const took = span((a.endedAt ?? now) - a.startedAt)
  if (health === 'done') return `done in ${took}`
  if (health === 'failed') return `failed after ${took}`
  if (health === 'stopped') return `stopped after ${took}`
  if (health === 'stuck') return open ? `stuck? ${verbOf(open.tool)} ${span(now - open.at)}` : `stuck? silent ${span(now - a.lastAt)}`
  if (health === 'quiet') return `quiet for ${span(now - a.lastAt)}`
  if (health === 'asking') return `needs your OK, ${span(now - open!.asksAt!)}`
  if (health === 'waiting') return `waiting, ${took}`
  if (open) return `${verbOf(open.tool)} ${span(now - open.at)}`
  return now - a.lastAt > MINUTE ? `thinking ${span(now - a.lastAt)}` : 'working'
}

export type Phase = { title: string; done: number; total: number; state: 'done' | 'now' | 'next' }

export const phasesOf = (run: Run, agents: Agent[]): Phase[] => {
  const mine = agents.filter(a => a.runId === run.id)
  const titles = [...new Set([...run.phases, ...mine.map(a => a.phase).filter(Boolean)])]
  return titles.map(title => {
    const all = mine.filter(a => a.phase === title)
    // Agents cut short by a workflow's failure did not finish their phase.
    const isCut = run.status === 'failed' || run.status === 'stopped'
    const done = all.filter(a => (isCut ? a.status === 'done' : a.status !== 'running')).length
    const state = run.status === 'done' || (all.length > 0 && done === all.length) ? 'done' : all.length > 0 ? 'now' : 'next'
    return { title, done, total: all.length, state }
  })
}

/**
 * How far a run is, 0 to 1: each phase counts the same, by the agents it has
 * finished. How many a phase will still start is not known, so a run under way
 * never reads as full.
 */
export const progressOf = (run: Run, agents: Agent[]): number => {
  if (run.status === 'done') return 1
  const mine = agents.filter(a => a.runId === run.id)
  const phases = phasesOf(run, agents)
  const share = (done: number, total: number) => (total === 0 ? 0 : done / total)
  const value = phases.length > 0
    ? phases.reduce((sum, p) => sum + share(p.done, p.total), 0) / phases.length
    : share(mine.filter(a => a.status !== 'running').length, mine.length)
  return Math.min(value, 0.95)
}

export const phaseNow = (run: Run, agents: Agent[]): string =>
  phasesOf(run, agents).filter(p => p.state === 'now').map(p => p.title).join(' + ')

// ---- The drawn track

export type Spans = { from: number; to: number; work: Beat[]; tail: Beat | null }

/** An agent's life in true times: what it did, and the trouble it ends in; the rest of it was thinking. */
export const spansOf = (a: Agent, now: number): Spans => {
  const to = Math.max(a.endedAt ?? now, a.startedAt)
  const health = healthOf(a, now)
  const hasTail = health === 'quiet' || health === 'stuck'
  const calls = a.status === 'running' ? begunOf(a) : []
  const work = a.beats.map(([x, y]): Beat => [Math.max(x, a.startedAt), Math.min(y, to)]).filter(([x, y]) => y >= x)
  if (calls.length > 0) {
    const since = Math.min(...calls.map(t => t.at))
    if (hasTail) return { from: a.startedAt, to, work: work.filter(([x]) => x < since), tail: [since, to] }
    return { from: a.startedAt, to, work: addBeat(work, since, now), tail: null }
  }
  return { from: a.startedAt, to, work, tail: hasTail ? [Math.min(a.lastAt, to), to] : null }
}

export type SlotKind = 'none' | 'work' | 'silent' | 'tail'
export type Segment = { kind: SlotKind; slots: number }
export const SLOTS = 50

/** The agent's life over the window [from, to], cut into SLOTS and joined where alike. */
export const segmentsOf = (a: Agent, from: number, to: number, now: number): Segment[] => {
  const size = Math.max(1, to - from) / SLOTS
  const end = a.endedAt ?? now
  const calls = begunOf(a)
  const isInTool = a.status === 'running' && calls.length > 0
  const beats: Beat[] = isInTool ? addBeat(a.beats, Math.min(...calls.map(t => t.at)), now) : a.beats
  const lastWork = beats.length ? beats[beats.length - 1]![1] : a.startedAt
  const health = healthOf(a, now)
  const hasTail = health === 'quiet' || health === 'stuck'
  const out: Segment[] = []
  for (let i = 0; i < SLOTS; i++) {
    const s = from + i * size
    const e = s + size
    let kind: SlotKind
    if (e <= a.startedAt || s >= end) kind = 'none'
    else if (hasTail && health === 'stuck' && isInTool && e > (calls[calls.length - 1]?.at ?? now)) kind = 'tail'
    else if (beats.some(([x, y]) => x <= e && y >= s)) kind = 'work'
    else if (s >= lastWork) kind = hasTail ? 'tail' : 'work'
    else kind = 'silent'
    const last = out[out.length - 1]
    if (last && last.kind === kind) last.slots++
    else out.push({ kind, slots: 1 })
  }
  // Something just started still shows as a mark.
  if (out.every(x => x.kind === 'none')) return [{ kind: 'none', slots: SLOTS - 1 }, { kind: 'work', slots: 1 }]
  return out
}

/** Who waits for the person first, then trouble, then running by start, then the newest ended. */
export const byUrgency = (agents: Agent[], now: number): Agent[] => {
  const rank = (a: Agent) => ({ asking: -1, stuck: 0, quiet: 1, failed: 3 } as Record<string, number>)[healthOf(a, now)] ?? (a.status === 'running' ? 2 : 4)
  return [...agents].sort((x, y) => rank(x) - rank(y) || x.startedAt - y.startedAt)
}

// ---- Other chats

const ASKING_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode'])

/** Whether a call is itself a question that waits for its answer. */
export const isQuestion = (tool: string): boolean => ASKING_TOOLS.has(tool)

/** What closing a reply says of a question to the person: one is left open, none is, or null for any other call. */
export const leavesQuestion = (tool: string, input: unknown): boolean | null => (/__wrap_up$/.test(tool) ? str(obj(input).ask).trim() !== '' : null)

/** Whether a reply ends by asking something. */
export const endsAsking = (text: unknown): boolean => /[?？][\s*_)"'”’`]*$/.test(str(text))

/** Whether words come from the person, and not from a finished task, another chat, a command or the engine: only those answer a question. */
export const isTyped = (text: unknown): boolean => {
  const all = str(text).trim()
  // Typed while Claude was at work: the engine hands it over inside a note of its own.
  const late = /^<system-reminder>\s*The user sent a new message[^\n]*\n([\s\S]*)<\/system-reminder>$/.exec(all)?.[1]?.split('\n\nThis is how Claude Code')[0]
  // The app may put a note before the person's own words.
  const own = (late ?? all).replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim()
  return own !== '' && !/^(<(task-notification|agent-message|teammate-message|cross-session-message|side-sessions-event|ci-monitor-event|system-reminder|local-command|command-name)|\[(SYSTEM NOTIFICATION|MESSAGE FROM NON-USER|Subagent hand-back|Request interrupted)|Another Claude session sent|\/reload-plugins\b)/.test(own)
}

/** Those a person's own message can come under. A schedule, a finished task and another chat each have a kind of their own. */
const PERSON = new Set(['composer', 'bridge', 'sdk', 'unclassified'])

/** Whether a row just added to the chat is the person answering: words, or a picture alone. */
export const isAnswer = (e: { door: string; origin: { kind: string }; agentId?: string; message: { isMeta?: boolean; content: unknown } }): boolean => {
  const { content, isMeta } = e.message
  if (e.agentId !== undefined || isMeta || !PERSON.has(e.origin.kind) || (e.door !== 'prompt' && e.door !== 'delivery')) return false
  const isPicture = e.door === 'prompt' && textOf(content).trim() === '' && Array.isArray(content) && content.some(b => /^(image|document)$/.test(str(obj(b).type)))
  return isPicture || isTyped(textOf(content))
}

type SaidTool = { tool: string; input?: unknown; result?: unknown; text?: string; isError?: boolean }

/** Whether a question from before this mod was loaded still stands: read from the chat's own words, the newest first. */
export const askedIn = (messages: readonly { role: string; text: string; toolUses?: readonly SaidTool[] }[]): boolean => {
  // Only the last words of a reply can leave a question.
  let isLast = true
  for (const m of [...messages].reverse()) {
    if (m.role === 'user') {
      if (isTyped(m.text)) return false
      if (m.text.trim() !== '') isLast = true
      continue
    }
    if (isLast && m.text.trim() !== '') {
      if (endsAsking(m.text)) return true
      isLast = false
    }
    for (const use of [...(m.toolUses ?? [])].reverse()) {
      // Choices that were picked from answered whatever was open before them.
      if (isQuestion(use.tool)) return use.result === undefined && use.text === undefined && !use.isError
      const left = leavesQuestion(use.tool, use.input)
      if (left !== null) return left
    }
  }
  return false
}

/** Whether this chat waits for the person: for an approval, or for the answer to a question, also while a task that ended has Claude at work again. */
export const isAsking = (b: Board): boolean => b.main.waitingFor !== '' || b.main.open.some(t => isQuestion(t.tool)) || b.main.asks === true

export const snapshotOf = (b: Board, appId: string, now: number): Snapshot => ({
  v: 1,
  at: now,
  appId,
  runs: b.runs.filter(r => r.status === 'running').map(r => {
    const mine = b.agents.filter(a => a.runId === r.id)
    return {
      name: r.name, phase: phaseNow(r, b.agents), startedAt: r.startedAt, progress: progressOf(r, b.agents),
      done: mine.filter(a => a.status !== 'running').length, total: mine.length,
    }
  }),
  agents: b.agents.filter(a => a.status === 'running' && a.runId === '').length,
  stuck: b.agents.filter(a => healthOf(a, now) === 'stuck').length,
  asks: isAsking(b),
  left: b.main.asks === true,
})

export const isSnapshot = (x: unknown): x is Snapshot => {
  const o = obj(x)
  return o.v === 1 && num(o.at) !== null && typeof o.appId === 'string' && Array.isArray(o.runs)
}

export type AppRow = { id: string; title: string; state: string; link: string; isRunning?: boolean }

/** The desktop app's answer to list_sessions or get_session, as rows; null when it is neither. */
export const parseApp = (result: unknown): AppRow[] | null => {
  const r = obj(result)
  if (r.isError === true || !Array.isArray(r.content)) return null
  const text = r.content.map(block => str(obj(block).text)).find(t => t.trim() !== '') ?? ''
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  return (Array.isArray(raw) ? raw : [raw]).flatMap(one => {
    const o = obj(one)
    const id = str(o.sessionId)
    if (!id || o.isArchived === true) return []
    const link = str(o.link)
    // Handed to the system to open, so only the app's own plain links pass.
    return [{ id, title: plain(str(o.title)) || 'Untitled chat', state: str(o.state), ...(typeof o.isRunning === 'boolean' ? { isRunning: o.isRunning } : {}), link: /^claude:\/\/[\w./?=&%~-]+$/.test(link) ? link : '' }]
  })
}

const STATE_RANK: Record<string, number> = { needs_input: 0, failed: 1, working: 2, background: 2, unread: 3 }

/**
 * The app says working of a chat for as long as anything runs in its background, also when Claude is done
 * there and has asked something. What the chat says of itself comes first.
 */
const stateOf = (r: AppRow, work: Snapshot | null): string => {
  const isBusy = work !== null && (work.runs.length > 0 || work.agents > 0)
  // A question that was seen and left, with nothing running, is no news: the app calls that chat idle.
  if (work?.asks && r.state !== 'failed' && (r.state !== 'idle' || isBusy)) return 'needs_input'
  if (r.state !== 'working' || r.isRunning !== false) return r.state
  return isBusy ? 'working' : 'background'
}

/**
 * What a chat last said of itself. The app puts a chat that has been quiet for a while to sleep, and then it says
 * no more: a question it left open still stands, but nothing runs there now.
 */
const wordOfChat = (r: AppRow, shots: Snapshot[], now: number): Snapshot | null => {
  const last = shots.filter(s => s.appId === r.id).sort((x, y) => y.at - x.at)[0]
  if (!last || now - last.at < 2 * MINUTE) return last ?? null
  return (last.left ?? last.asks) && r.state === 'unread' && r.isRunning !== true ? { ...last, runs: [], agents: 0, stuck: 0, asks: true } : null
}

/** The other chats worth a line, those waiting on the person first. */
export const joinOthers = (rows: AppRow[], shots: Snapshot[], selfId: string, now: number): OtherChat[] =>
  rows
    .filter(r => r.id !== selfId)
    .map(r => ({ ...r, work: wordOfChat(r, shots, now) }))
    .map(r => ({ ...r, state: stateOf(r, r.work) }))
    .filter(r => r.state in STATE_RANK || (r.work !== null && (r.work.runs.length > 0 || r.work.agents > 0)))
    .sort((x, y) => (STATE_RANK[x.state] ?? 2) - (STATE_RANK[y.state] ?? 2))
    .slice(0, 12)
