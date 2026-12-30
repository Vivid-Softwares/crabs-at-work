import { describe, expect, test } from 'claude-code/testing'

import {
  addBeat, askersOf, brief, byUrgency, doingOf, EMPTY, endById, endingsOf, foldBacked, foldFiles, healthOf, heard, askedIn, isAnswer, joinOthers, launchesIn, MINUTE, noteOf, parseApp, parseJournal, parseRunRecord, parseScript, phasesOf, progressOf, segmentsOf, setCost, SLOTS, snapshotOf, span, spansOf, startAgent, startTask, stepEnded, stepStarted, toolAllowed, toolAsks, toolEnded, toolStarted, unlistedRuns, upsertRun,
} from './core'
import type { Snapshot } from '../types'
import type { AppRow } from './core'
import { TRACK_H, drawn, trackOf, trackSvg, windowOf } from './svg'
import { ROUND_MS, onBeat } from './turns'
import { costOf, dollarsOf, priceOfTally, tally } from './cost'
import { parseSteps } from './steps'

const T = 1_798_490_000_000
const SCRIPT = `export const meta = {
  name: 'check-starts',
  description: 'Find problems, then "verify" them [twice]',
  phases: [{ title: 'Find', detail: 'four {readers}' }, { title: "Verify" }],
}
const x = { name: 'not this', phases: [{ title: 'Wrong' }] }`
const line = (x: object) => JSON.stringify(x)
// Shaped as the engine writes a run's journal.
const JOURNAL = [
  line({ type: 'launched', inputSha256: '8a' }),
  line({ type: 'started', key: 'k1', agentId: 'a1', label: 'find:isolation', phase: 'Find' }),
  line({ type: 'started', key: 'k2', agentId: 'a2', label: 'find:engine', phase: 'Find' }),
  line({ type: 'result', key: 'k1', agentId: 'a1', result: { findings: [] } }),
  line({ type: 'started', key: 'k3', agentId: 'a3', label: 'verify:isolation', phase: 'Verify' }),
  '{"type":"result","agentId":"a3","res',
].join('\n')
const FILES = [
  { name: 'agent-a1.meta.json', mtimeMs: T }, { name: 'agent-a1.jsonl', mtimeMs: T + 4 * MINUTE }, { name: 'agent-a1.prefix.json', mtimeMs: T + 4 * MINUTE },
  { name: 'agent-a2.meta.json', mtimeMs: T }, { name: 'agent-a2.jsonl', mtimeMs: T + 6 * MINUTE },
  { name: 'agent-a3.meta.json', mtimeMs: T + 4 * MINUTE }, { name: 'agent-a3.jsonl', mtimeMs: T + 19 * MINUTE },
]
const NOW = T + 20 * MINUTE
const live = () => foldFiles(upsertRun(EMPTY, { id: 'wf_1', phases: ['Find', 'Verify'], startedAt: T }), 'wf_1', FILES, parseJournal(JOURNAL), NOW)

describe('a workflow read from its files', () => {
  test('names, phases, starts and ends come out right', () => {
    const b = live()
    expect(b.agents.map(a => [a.name, a.phase, a.status])).toEqual([
      ['find:isolation', 'Find', 'done'], ['find:engine', 'Find', 'running'], ['verify:isolation', 'Verify', 'running'],
    ])
    expect(b.agents[0]!.endedAt).toBe(T + 4 * MINUTE)
    expect(phasesOf(b.runs[0]!, b.agents).map(p => [p.title, p.done, p.total, p.state])).toEqual([['Find', 1, 2, 'now'], ['Verify', 0, 1, 'now']])
    expect(progressOf(b.runs[0]!, b.agents)).toBe(0.25)
  })
  test('one silent for 14 minutes is stuck and one heard a minute ago is not', () => {
    const b = live()
    expect(healthOf(b.agents[1]!, NOW)).toBe('stuck')
    expect(healthOf(b.agents[2]!, NOW)).toBe('working')
  })
  test('reading the same files again changes nothing', () => {
    expect(foldFiles(live(), 'wf_1', FILES, parseJournal(JOURNAL), NOW)).toEqual(live())
  })
  test('a try given up for another of the same call is stopped', () => {
    const journal = parseJournal([line({ type: 'started', key: 'k', agentId: 'x1' }), line({ type: 'started', key: 'k', agentId: 'x2' })].join('\n'))
    expect(foldFiles(EMPTY, 'wf_2', [], journal, NOW).agents.map(a => a.status)).toEqual(['stopped', 'running'])
  })
  test('the end of a run ends its agents and fills the bar', () => {
    const b = endById(upsertRun(live(), { id: 'wf_1', taskId: 'w9' }), 'w9', 'done', NOW)
    expect(b.agents.every(a => a.status === 'done')).toBe(true)
    expect(progressOf(b.runs[0]!, b.agents)).toBe(1)
  })
  test('the script is read as text, strings and brackets in it included', () => {
    expect(parseScript(SCRIPT)).toEqual({ name: 'check-starts', summary: 'Find problems, then "verify" them [twice]', phases: ['Find', 'Verify'] })
    expect(parseScript('no meta here')).toEqual({ name: '', summary: '', phases: [] })
  })
  test('the final record gives the end and the outcome', () => {
    expect(parseRunRecord(line({ status: 'completed', startTime: T, durationMs: 5000, workflowName: 'x', phases: [{ title: 'Base' }], error: 'it\nbroke', workflowProgress: [{ agentId: 'a1', error: 'Overloaded' }, { agentId: 'a2' }] })))
      .toEqual({ status: 'done', startedAt: T, endedAt: T + 5000, name: 'x', phases: ['Base'], why: 'it broke', whys: { a1: 'Overloaded' } })
    expect(parseRunRecord('')).toBe(null)
  })
})

describe('stuck or not', () => {
  const one = () => startAgent(EMPTY, { id: 'a', name: 'scout', runId: '', at: T, isHeard: true })
  test('silence turns quiet, then stuck', () => {
    const a = one().agents[0]!
    expect([1, 4, 9].map(m => healthOf(a, T + m * MINUTE))).toEqual(['working', 'quiet', 'stuck'])
  })
  test('a five minute think is thinking, not trouble, and its tokens are counted', () => {
    let b = stepStarted(one(), 'a', T)
    expect([5, 7, 13].map(m => healthOf(b.agents[0]!, T + m * MINUTE))).toEqual(['working', 'quiet', 'stuck'])
    expect(doingOf(b.agents[0]!, T + 5 * MINUTE).word).toBe('thinking')
    b = stepEnded(b, 'a', T + 5 * MINUTE, 1200)
    b = stepEnded(stepStarted(b, 'a', T + 5 * MINUTE), 'a', T + 5 * MINUTE, 800)
    expect(b.agents[0]!.open).toEqual([])
    expect(b.agents[0]!.tokens).toBe(2000)
    // Drawn as a gap between two signs of life: thin pixels, no alarm.
    expect(spansOf(b.agents[0]!, T + 5 * MINUTE).tail).toBe(null)
  })
  test('one known only from its files is working, not said to think', () => {
    const b = startAgent(EMPTY, { id: 'a', name: 'a', runId: 'r', at: T, isHeard: false })
    expect(doingOf(b.agents[0]!, T + 2 * MINUTE).word).toBe('working')
  })
  test('trouble is drawn from where the silence began', () => {
    expect(spansOf(one().agents[0]!, T + 9 * MINUTE).tail).toEqual([T, T + 9 * MINUTE])
  })
  test('agents cut short by a failed workflow are not counted as done', () => {
    let b = upsertRun(EMPTY, { id: 'r', name: 'r', phases: ['Build'], startedAt: T })
    b = startAgent(b, { id: 'a', name: 'a', runId: 'r', phase: 'Build', at: T, isHeard: true })
    b = endById(b, 'r', 'failed', T + MINUTE)
    expect(phasesOf(b.runs[0]!, b.agents)[0]!.done).toBe(0)
  })
  test('a long command is work until no command may still run', () => {
    const a = toolStarted(one(), 'a', { id: 't', tool: 'Bash', note: 'tests', at: T }).agents[0]!
    expect([9, 13].map(m => healthOf(a, T + m * MINUTE))).toEqual(['working', 'stuck'])
  })
  test('one waiting on its own agent is never stuck', () => {
    const a = toolStarted(one(), 'a', { id: 't', tool: 'Agent', note: '', at: T }).agents[0]!
    expect(healthOf(a, T + 60 * MINUTE)).toBe('waiting')
  })
  test('a command that ran in silence is drawn as work, a silence as a gap', () => {
    let b = toolStarted(one(), 'a', { id: 't', tool: 'Bash', note: '', at: T })
    b = toolEnded(b, 'a', 't', T + 9 * MINUTE)
    expect(b.agents[0]!.beats).toEqual([[T, T + 9 * MINUTE]])
    b = heard(b, 'a', T + 20 * MINUTE)
    const kinds = segmentsOf(b.agents[0]!, T, T + 20 * MINUTE, T + 20 * MINUTE)
    expect(kinds.map(s => s.kind)).toEqual(['work', 'silent', 'work'])
    expect(kinds.reduce((n, s) => n + s.slots, 0)).toBe(SLOTS)
  })
  test('a woken agent runs again', () => {
    const b = heard(endById(one(), 'a', 'done', T), 'a', T + MINUTE, true)
    expect(b.agents[0]!.status).toBe('running')
  })
  test('signs of life stay bounded', () => {
    let beats: [number, number][] = []
    for (let i = 0; i < 500; i++) beats = addBeat(beats, i * 5 * MINUTE, i * 5 * MINUTE)
    expect(beats.length).toBe(80)
    expect(beats[0]![0]).toBe(0)
  })
})

describe('the rest', () => {
  test('endings: many ids in one, a bad exit code, and words that are none', () => {
    expect(endingsOf('<task-notification>\n<task-id>b1</task-id>\n<task-id>b2</task-id>\n<status>stopped</status></task-notification>')).toEqual([{ id: 'b1', status: 'stopped' }, { id: 'b2', status: 'stopped' }])
    expect(endingsOf('<task-notification><task-id>b</task-id><status>completed</status><summary>x completed (exit code 2)</summary></task-notification>')[0]!.status).toBe('failed')
    expect(endingsOf('talk of a <task-notification>')).toEqual([])
  })
  test('other chats: this one left out, waiting first, only app links kept', () => {
    const answer = { content: [{ type: 'text', text: JSON.stringify([
      { sessionId: 'me', title: 'Me', state: 'working' }, { sessionId: 'idle', title: 'I', state: 'idle' },
      { sessionId: 'w', title: 'W', state: 'working', link: 'https://evil.example' }, { sessionId: 'n', title: 'N', state: 'needs_input', link: 'claude://claude.ai/epitaxy/n' },
    ]) }] }
    const got = joinOthers(parseApp(answer)!, [snapshotOf(live(), 'w', NOW)], 'me', NOW)
    expect(got.map(c => [c.id, c.link])).toEqual([['n', 'claude://claude.ai/epitaxy/n'], ['w', '']])
    expect(got[1]!.work!.runs[0]!.total).toBe(3)
    expect(got[1]!.work!.stuck).toBe(1)
  })
  test('other chats: what a chat says of itself comes before the app’s working', () => {
    const shot = (x: object) => [{ ...snapshotOf(EMPTY, 'w', NOW), ...x }]
    const of = (state: string, isRunning: boolean, x: object | null) => joinOthers([{ id: 'w', title: 'W', state, link: '', isRunning }], x === null ? [] : shot(x), 'me', NOW)[0]?.state
    expect(of('working', true, { asks: true })).toBe('needs_input')
    expect(of('working', true, {})).toBe('working')
    expect(of('working', false, null)).toBe('background')
    expect(of('working', false, { agents: 2 })).toBe('working')
    expect(of('idle', false, { agents: 2, asks: true })).toBe('needs_input')
    // Seen and left, with nothing running.
    expect(of('idle', false, { asks: true })).toBe(undefined)
    expect(of('unread', false, { asks: true })).toBe('needs_input')
    expect(of('failed', false, { asks: true })).toBe('failed')
  })
  test('a question from before is read from the chat’s own words', () => {
    const user = (text: string) => ({ role: 'user', text })
    const claude = (text: string, ask?: string) => ({ role: 'assistant', text, toolUses: ask === undefined ? [] : [{ tool: 'mcp__ccd_turn__wrap_up', input: { ask } }] })
    const note = user('<task-notification>\n<task-id>b</task-id>')
    expect(askedIn([user('go'), claude('', 'Which?'), user(''), claude('Three ways.')])).toBe(true)
    expect(askedIn([user('go'), claude('Shall I?'), note, claude('The build passed.')])).toBe(true)
    expect(askedIn([user('go'), claude('', 'Which?'), note, claude('', ''), claude('Done.')])).toBe(false)
    expect(askedIn([user('go'), claude('', 'Which?'), claude('Pick.'), user('the first')])).toBe(false)
    // A question in the middle of a reply was only said to itself.
    expect(askedIn([user('go'), claude('Why is it red?'), user(''), claude('Fixed.')])).toBe(false)
    expect(askedIn([user('go'), claude('Shall I?'), user('<command-name>/reload-plugins</command-name>')])).toBe(true)
    expect(askedIn([user('go'), claude('Shall I?'), user('<command-name>/model</command-name>'), user('<local-command-stdout>Set</local-command-stdout>')])).toBe(true)
    // Choices: picked from, they close what was open before them; not yet, they are a question.
    const choices = (x: object) => ({ role: 'assistant', text: '', toolUses: [{ tool: 'AskUserQuestion', input: {}, ...x }] })
    expect(askedIn([user('go'), claude('Shall I?'), note, choices({ text: 'the first' }), claude('Doing it.')])).toBe(false)
    expect(askedIn([user('go'), choices({})])).toBe(true)
    expect(askedIn([user('go'), claude('Shall I?'), user('<agent-message from="a"> [Subagent hand-back] The report'), claude('Noted.')])).toBe(true)
    expect(askedIn([])).toBe(false)
  })
  test('a chat the app has put to sleep still waits for its answer', () => {
    const row = (state: string, isRunning = false): AppRow => ({ id: 'x', title: 'Billing', state, isRunning, link: '' })
    const said: Snapshot = { v: 1, at: NOW - 30 * MINUTE, appId: 'x', runs: [], agents: 2, stuck: 1, asks: true, left: true, since: 5 }
    const got = (r: AppRow, x: Partial<Snapshot> = {}) => joinOthers([r], [{ ...said, ...x }], 'me', NOW)[0]
    expect(got(row('unread'))).toMatchObject({ state: 'needs_input', work: { agents: 0, stuck: 0, since: 5 } })
    // Seen and left, answered, or at work again: its old word no longer holds.
    expect(got(row('idle'))).toBe(undefined)
    expect(got(row('unread'), { asks: false, left: false })?.state).toBe('unread')
    expect(got(row('working', true))?.state).toBe('working')
    // An approval goes with the chat that asked for it.
    expect(got(row('unread'), { left: false })?.state).toBe('unread')
  })
  test('only the person’s own words or picture answer a question', () => {
    // As the engine hands them over: seen in a log of each kind.
    const row = (kind: string, text: string, x: object = {}) => ({ door: 'prompt', origin: { kind }, message: { content: [{ type: 'text', text }] }, ...x })
    const late = '<system-reminder>\nThe user sent a new message while you were working:\nthe first\n\nThis is how Claude Code surfaces messages the user sends mid-turn. Address it.\n</system-reminder>'
    const noted = '<system-reminder>\nA note\n</system-reminder>'
    expect(isAnswer(row('composer', 'the first'))).toBe(true)
    expect(isAnswer(row('unclassified', 'the first'))).toBe(true)
    expect(isAnswer(row('composer', '<system-reminder>\nA note\n</system-reminder>\nthe first'))).toBe(true)
    expect(isAnswer(row('composer', late, { door: 'delivery' }))).toBe(true)
    expect(isAnswer(row('composer', late.replace('the first', `${noted}\nthe first`), { door: 'delivery' }))).toBe(true)
    expect(isAnswer(row('composer', late.replace('the first', noted), { door: 'delivery' }))).toBe(false)
    expect(isAnswer({ door: 'prompt', origin: { kind: 'composer' }, message: { content: [{ type: 'image' }] } })).toBe(true)
    for (const kind of ['scheduled-trigger', 'peer', 'peer-send-message', 'task-notification', 'auto-continuation']) expect(isAnswer(row(kind, 'check the deploy'))).toBe(false)
    expect(isAnswer(row('composer', '<system-reminder>\nA note\n</system-reminder>'))).toBe(false)
    expect(isAnswer(row('composer', '<side-sessions-event>x</side-sessions-event>'))).toBe(false)
    expect(isAnswer(row('unclassified', late.replace('the first', '<side-sessions-event>x'), { door: 'delivery' }))).toBe(false)
    expect(isAnswer(row('unclassified', 'one', { message: { isMeta: true, content: 'one' } }))).toBe(false)
    expect(isAnswer(row('composer', 'to an agent', { agentId: 'a' }))).toBe(false)
    expect(isAnswer(row('engine', 'the first', { door: 'queue' }))).toBe(false)
  })
  test('a note leaves out the opening cd and long folders', () => {
    expect(noteOf({ command: 'cd C:/Users/me/Documents/app/tree; npm test' })).toBe('npm test')
    expect(noteOf({ command: 'cat /home/me/work/app/notes.md' })).toBe('cat notes.md')
  })
  test('pictures stay within what the app takes, however long the work and strange the name', () => {
    let b = startAgent(EMPTY, { id: 'a', name: '<b>&"é', runId: '', at: T, isHeard: true })
    for (let i = 1; i < 400; i++) b = heard(b, 'a', T + i * 2 * MINUTE)
    const now = T + 800 * MINUTE
    const win = windowOf([T], now)
    const source = trackSvg(...trackOf(1592, b.agents[0]!, win.from, win.to, now), false)
    expect(source.length).toBeLessThan(65_536)
    expect(source).toContain(`height="${TRACK_H}"`)
    expect(source).not.toMatch(/<b>|NaN|undefined|animation|@keyframes/)
  })
  test('spans', () => expect([5000, 12 * MINUTE, 112 * MINUTE, 120 * MINUTE].map(span)).toEqual(['5s', '12m', '1h 52m', '2h']))
})

describe('a window', () => {
  test('holds everything up to now, and ends close after it', () => {
    for (const minutes of [0, 0.2, 1, 7, 42, 100, 800, 4000]) {
      const now = T + minutes * MINUTE
      const win = windowOf([T, T + 1000], now)
      expect(win.from).toBe(T)
      expect(win.to).toBeGreaterThanOrEqual(now)
      expect(win.to - now).toBeLessThanOrEqual(Math.max(MINUTE, (now - T) * 0.15))
    }
  })
})

describe('what an agent did last', () => {
  const at = (s: number) => new Date(T + s * 1000).toISOString()
  const call = (id: string, name: string, input: object, s: number) => line({ type: 'assistant', timestamp: at(s), message: { role: 'assistant', stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name, input }] } })
  const answer = (id: string, s: number, error = '') => line({ type: 'user', timestamp: at(s), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: error || 'ok', ...(error ? { is_error: true } : {}) }] } })
  test('its calls, how long each took, and what went wrong', () => {
    const { steps, end } = parseSteps(['half a line"}', call('1', 'Read', { file_path: 'C:/x/a.ts' }, 0), answer('1', 2), call('2', 'Bash', { command: 'npm test', description: 'Run the tests' }, 3), answer('2', 63, 'Exit code 1\n2 failed'), call('3', 'Edit', { file_path: 'b.ts' }, 64)].join('\n'))
    expect(steps.map(s => [s.tool, s.ms, s.isOk, s.why])).toEqual([['Read', 2000, true, ''], ['Bash', 60_000, false, 'Exit code 1 2 failed'], ['Edit', null, null, '']])
    expect(steps[1]!.note).toBe('Run the tests')
    expect(end.state).toBe('running')
  })
  test('an API error is why it failed, an interruption that it was stopped', () => {
    expect(parseSteps(line({ type: 'assistant', isApiErrorMessage: true, message: { content: [{ type: 'text', text: 'API Error: 529 Overloaded' }] } })).end).toEqual({ state: 'failed', why: 'API Error: 529 Overloaded' })
    expect(parseSteps(line({ type: 'user', message: { content: [{ type: 'text', text: '[Request interrupted by user]' }] } })).end.state).toBe('stopped')
  })
  test('only the last ones are kept', () => expect(parseSteps(Array.from({ length: 300 }, (_, i) => call(`c${i}`, 'Read', {}, i)).join('\n')).steps.map(s => s.id)).toEqual(Array.from({ length: 12 }, (_, i) => `c${288 + i}`)))
})

describe('cost', () => {
  const usage = { input_tokens: 1000, output_tokens: 1000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
  test('a model with no known price has none, not zero', () => {
    expect(costOf(usage, 'some-other-model')).toBe(undefined)
    expect(costOf(usage, 'claude-opus-5-6')).toBeGreaterThan(0)
  })
  test('a message written over several lines counts once', () => {
    const row = (id: string) => line({ type: 'assistant', message: { id, model: 'claude-opus-5-6', usage } })
    const replies = new Map()
    tally(replies, [row('m1'), row('m1'), 'broken "usage"'].join('\n'))
    tally(replies, row('m2'))
    expect(Math.abs(priceOfTally(replies).usd - 2 * costOf(usage, 'claude-opus-5-6')!)).toBeLessThan(1e-6)
  })
  test('said roughly', () => expect([0, 0.001, 4.2, 26.35].map(dollarsOf)).toEqual(['', '<$0.01', '~$4.20', '~$26']))
})

describe('the engine\'s list of background work', () => {
  test('adds commands not known, ends ones no longer listed, and gives a run its task id', () => {
    let b = upsertRun(EMPTY, { id: 'wf_1', name: 'check', startedAt: T })
    b = { ...b, tasks: [{ id: 'b0', name: 'old', status: 'running', startedAt: T, endedAt: null }, { id: 'b2', name: 'new', status: 'running', startedAt: T + MINUTE, endedAt: null }] }
    b = startAgent(b, { id: 'a1', name: 'helper', runId: '', at: T, isHeard: true, isInline: true })
    const list = [{ id: 'b1', type: 'shell', status: 'running', description: 'Dev server' }, { id: 'w1', type: 'workflow', status: 'running', description: '', name: 'check' }, { id: 'a1', type: 'subagent', status: 'running', description: '' }]
    b = foldBacked(b, list, new Map([['b1', { taskId: 'b1', at: T - MINUTE }]]), T + MINUTE + 1000)
    expect(b.tasks.map(t => [t.id, t.status, t.startedAt]).sort()).toEqual([['b0', 'done', T], ['b1', 'running', T - MINUTE], ['b2', 'running', T + MINUTE]])
    expect(b.runs[0]!.taskId).toBe('w1')
    expect(b.agents[0]!.isInline).toBe(false)
  })
  test('a launch is found in the chat\'s own file, the last one counting', () => {
    const row = (taskId: string) => line({ type: 'user', timestamp: new Date(T).toISOString(), toolUseResult: { status: 'async_launched', taskId, runId: 'wf_1', workflowName: 'check' } })
    expect(launchesIn([row('w1'), row('w2'), 'x'].join('\n'), new Set(['wf_1'])).get('wf_1')).toEqual({ taskId: 'w2', at: T })
    expect(launchesIn(row('w1'), new Set(['wf_2'])).size).toBe(0)
  })
})

describe('what a review found', () => {
  const run = upsertRun(EMPTY, { id: 'r', taskId: 'w1', name: 'check', startedAt: T })

  test('an answer that talks of an exit code fails nothing', () => {
    const text = (summary: string, result: string) => `<task-notification><task-id>w1</task-id><status>completed</status><summary>${summary}</summary><result>${result}</result></task-notification>`
    expect(endingsOf(text('Dynamic workflow "check" completed', 'tests now stop with exit code 1'))).toEqual([{ id: 'w1', status: 'done' }])
    expect(endingsOf(text('Background command "exit code 3 check" completed (exit code 0)', ''))[0]!.status).toBe('done')
    expect(endingsOf(text('Background command "x" failed with exit code 1', ''))[0]!.status).toBe('failed')
  })

  test('colour codes and other control characters never reach the screen', () => {
    const odd = '\x1b[31mFAIL\x1b[0m \x07two\nlines'
    expect(brief(odd)).toBe('FAIL two lines')
    expect(noteOf({ command: odd })).toBe('FAIL two lines')
    const b = startTask(startAgent(upsertRun(EMPTY, { id: 'r', name: odd, phases: [odd] }), { id: 'a', name: odd, runId: 'r', phase: odd, at: T, isHeard: true }), 't', odd, T)
    expect(JSON.stringify(b)).not.toMatch(/u001b|u0007|\\n/)
    expect(b.agents[0]!.phase).toBe(b.runs[0]!.phases[0]!)
  })

  test('an agent cut off in an earlier go of a workflow is not taken for a stuck one', () => {
    const files = [{ name: 'agent-a.meta.json', mtimeMs: T - 400 * MINUTE }, { name: 'agent-a.jsonl', mtimeMs: T - 390 * MINUTE }]
    const b = foldFiles(run, 'r', files, parseJournal(JSON.stringify({ type: 'started', key: 'k', agentId: 'a' })), T + MINUTE)
    expect(b.agents[0]!.status).toBe('stopped')
  })

  test('a workflow the engine no longer lists is over, and one it lists is not', () => {
    const listed = { id: 'w1', type: 'workflow', status: 'running', description: 'check', name: 'check' }
    expect(unlistedRuns(run, [listed], T + MINUTE)).toEqual([])
    expect(unlistedRuns(run, [], T + 1000)).toEqual([])
    const over = foldBacked(run, [], new Map(), T + MINUTE)
    expect(over.runs[0]!.status).toBe('stopped')
    expect(foldBacked(over, [listed], new Map(), T + 2 * MINUTE).runs[0]!.status).toBe('running')
    // Announced later: its agents ended when it did, not when that was heard.
    const guessed = foldBacked(startAgent(run, { id: 'a', name: 'a', runId: 'r', at: T, isHeard: true }), [], new Map(), T + MINUTE)
    const told = endById(guessed, 'w1', 'done', T + 20 * MINUTE)
    expect([told.runs[0]!.status, told.runs[0]!.endedAt, told.agents[0]!.status, told.agents[0]!.endedAt]).toEqual(['done', T + MINUTE, 'done', T + MINUTE])
    // One without a task id could be the unknown one on the list.
    const nameless = upsertRun(EMPTY, { id: 'r', name: 'Workflow', startedAt: T })
    expect(unlistedRuns(nameless, [listed], T + MINUTE)).toEqual([])
  })

  test('tokens from before the mod are counted along with their price', () => {
    const replies = new Map([['m', { usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 20 }, model: 'claude-opus-5-6' }]])
    const { usd, hasUnknown, tokens } = priceOfTally(replies)
    expect(tokens).toBe(135)
    const b = startAgent(EMPTY, { id: 'a', name: 'a', runId: '', at: T, isHeard: false })
    expect(setCost(b, 'a', usd, hasUnknown, tokens).agents[0]!.tokens).toBe(135)
  })

  test('a busy agent keeps its picture between calls, and trouble shows as soon as it is said', () => {
    const base = startAgent(EMPTY, { id: 'a', name: 'a', runId: '', at: T, isHeard: true }).agents[0]!
    const seen = new Set<string>()
    for (let s = 0; s < 60; s++) {
      const now = T + 5 * MINUTE + s * 1000
      const last = now - (s % 5) * 1000
      const win = windowOf([T], now)
      seen.add(JSON.stringify(trackOf(592, { ...base, lastAt: last, beats: [[T, last]] }, win.from, win.to, now)))
    }
    expect(seen.size).toBeLessThanOrEqual(5)
    for (let s = 0; s < 60; s++) {
      const now = T + 60 * MINUTE + s * 1000
      expect(trackOf(592, { ...base, lastAt: now - 9 * MINUTE, beats: [[T, now - 9 * MINUTE]] }, T, T + 61 * MINUTE, now)[2]).toBe('bad')
    }
  })

  test('the widest picture that moves fits in what one part may draw', () => {
    const all = (x: Parameters<typeof drawn>[0]) => drawn(x, true).length
    expect(all({ draw: 'bar', facts: [1600, 0.95, 0.05, 'Build 1/4', 'live'] })).toBeLessThan(90_000)
    expect(all({ draw: 'phase', facts: [1600, 1, 'live', false] })).toBeLessThan(90_000)
    expect(all({ draw: 'track', facts: [1600, 'live', 'bad', false, 0, Array(80).fill('w3 i3').join(' ')] })).toBeLessThan(90_000)
  })
})

test('an agent that waits for the person is asking, however long, and its wait is not its work', () => {
  const min = 60_000
  let b = startAgent(EMPTY, { id: 'a', name: 'reader', runId: '', at: T, isHeard: true })
  b = startAgent(b, { id: 'b', name: 'other', runId: '', at: T, isHeard: true })
  b = toolStarted(b, 'a', { id: 't1', tool: 'Bash', note: 'one', at: T })
  b = toolStarted(b, 'a', { id: 't2', tool: 'Bash', note: 'two', at: T })
  b = toolAsks(b, 'a', 'Bash', 'one', T + 1000)
  expect(b.agents[0]!.open.map(t => [t.id, t.asksAt])).toEqual([['t1', T + 1000], ['t2', undefined]])
  expect(askersOf(b).map(a => a.name)).toEqual(['reader'])
  expect(healthOf(b.agents[0]!, T + 60 * min)).toBe('asking')
  expect(byUrgency(b.agents, T + 60 * min)[0]!.name).toBe('reader')
  b = toolEnded(b, 'a', 't2', T + 2000)
  expect(spansOf(b.agents[0]!, T + 20 * min).work.every(([, to]) => to <= T + 2000)).toBe(true)
  // Allowed: the clock of the command starts now.
  b = toolAllowed(b, 'a', 't1', T + 20 * min)
  expect(b.agents[0]!.open).toEqual([{ id: 't1', tool: 'Bash', note: 'one', at: T + 20 * min }])
  expect(healthOf(b.agents[0]!, T + 21 * min)).toBe('working')
  // Of two with the same note the one with the same input asks; a no leaves the wait out of its work.
  const two = ['u1', 'u2'].reduce((x, id) => toolStarted(x, 'b', { id, tool: 'Grep', note: 'price', at: T }), b)
  const asks = toolAsks(two, 'b', 'Grep', 'price', T + 1000, id => id === 'u1')
  expect(asks.agents[1]!.open.map(t => t.asksAt !== undefined)).toEqual([true, false])
  const refused = toolEnded(toolEnded(asks, 'b', 'u2', T + 2000), 'b', 'u1', T + 20 * min)
  expect(spansOf(refused.agents[1]!, T + 20 * min).work.some(([from, to]) => from < T + 10 * min && to > T + 10 * min)).toBe(false)
  // One that never had to ask changes nothing.
  expect(toolAllowed(b, 'a', 't1', T + 22 * min)).toBe(b)
})

test('pictures step on one beat, whenever each was handed over', () => {
  const crab = drawn({ draw: 'crab', facts: ['reading', false] }, true)
  expect(ROUND_MS % 1000).toBe(0)
  const [early, late] = [onBeat(crab, 10_300), onBeat(crab, 13_700)]
  expect(early).toMatch(/^<svg id="m10300" [^]*begin="-0\.3s"/)
  expect(late).toMatch(/^<svg id="m13700" [^]*begin="-1\.7s"/)
  expect(early).not.toMatch(/begin="0s"/)
  for (const x of drawn({ draw: 'bar', facts: [252, 0.4, 0.2, 'Build 1/4', 'live'] }, true).match(/ dur="[^"]*"/g)!) expect(ROUND_MS % (parseFloat(x.slice(6)) * 1000)).toBe(0)
})

test('the busy wave runs to the right, its fading tail behind it', () => {
  // From left to right, how bright the strips are at one moment.
  const strips = [...drawn({ draw: 'busy', facts: [240, '', 'live'] }, false).matchAll(/ opacity="([^"]*)"/g)].map(x => Number(x[1]))
  expect(strips).toEqual([1, 0.65, 0.35, 0.2, 0.2, 0.35, 0.55, 0.8])
  // A step later each is as bright as the one on its left was.
  const later = [...drawn({ draw: 'busy', facts: [240, '', 'live'] }, true).matchAll(/values="[^;]*;([^;]*);/g)].map(x => Number(x[1]))
  expect(later).toEqual([0.8, 1, 0.65, 0.35, 0.2, 0.2, 0.35, 0.55])
})
