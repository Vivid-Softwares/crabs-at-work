import { expect, mock, test } from 'claude-code/testing'

const T = 1_798_490_000_000
const MIN = 60_000
const scroll = { offset: 0, bodyRows: 40 }
const BAND = { plugin: 'crabs-at-work', component: 'AbovePrompt', props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 20, bodyColumns: 100, scroll, view: {} } } as const
const PANE = { plugin: 'crabs-at-work', component: 'Pane', requestId: 'crabs-at-work', props: { title: 'Timeline', isFocused: false, bodyColumns: 60, placement: 'dock', scroll, view: {} } } as const
const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const
const HOME = 'C:/u/.claude/projects/p/s1'
const RUN = `${HOME}/subagents/workflows/wf_1`

/** The engine hands a Windows path on with its own separators. */
const slashed = (path: string) => path.replace(/\\/g, '/')

/** Stands for the engine and the disk beneath the mod. */
const engine = (on: any, files: Record<string, { text?: string; at: number }> = {}, opened: string[] = [], kept: Record<string, unknown> = {}, app: Record<string, (e: any) => string | Promise<string>> = {}) => {
  const clock = mock.clock(on, { now: T })
  // The mod's own store, in the open: what one chat keeps, every other reads.
  const versions: Record<string, number> = {}
  on('store.get', (_: any, e: any) => ({ value: kept[e.key], ...(e.isVersioned ? { version: versions[e.key] ?? (kept[e.key] === undefined ? 0 : 1) } : {}) }))
  on('store.keys', () => ({ value: Object.keys(kept) }))
  on('store.set', (_: any, e: any) => {
    const version = versions[e.key] ?? (kept[e.key] === undefined ? 0 : 1)
    // Another chat was first with it.
    const race = (kept.races as Record<string, unknown[]> | undefined)?.[e.key]?.shift()
    if (race !== undefined) { kept[e.key] = race; versions[e.key] = version + 1 }
    if (e.ifVersion !== undefined && e.ifVersion !== (versions[e.key] ?? version)) return { value: { isSet: false, version: versions[e.key]! } }
    kept[e.key] = e.value
    versions[e.key] = version + 1
    return { value: e.ifVersion === undefined ? undefined : { isSet: true, version: version + 1 } }
  })
  on('command.register', () => ({ value: { command: 'timeline' } }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.info', () => ({ value: { transcriptPath: 'C:\\u\\.claude\\projects\\p\\s1.jsonl', platform: kept.platform ?? 'windows' } }))
  on('agent.list', () => ({ value: kept.agents ?? [] }))
  on('session.usage', () => ({ value: { cost: { usd: 12.4 }, ...(kept.usage as object | undefined) } }))
  on('session.measure', (_: any, e: any) => ({ changed: e.changed }))
  on('fs.stat', (_: any, e: any) => { const f = files[slashed(e.path)]; if (f?.text === undefined) throw new Error('ENOENT'); return { value: { kind: 'file', size: f.text.length, mtimeMs: f.at, isLink: false } } })
  on('fs.read', (_: any, e: any) => { const f = files[slashed(e.path)]; if (f?.text === undefined) throw new Error('ENOENT'); return { value: f.text } })
  on('fs.list', (_: any, e: any) => {
    const names = new Map<string, any>()
    const dir = slashed(e.path)
    for (const [path, f] of Object.entries(files)) {
      if (!path.startsWith(`${dir}/`)) continue
      const [name, ...rest] = path.slice(dir.length + 1).split('/')
      names.set(name!, { name, kind: rest.length ? 'directory' : 'file', size: 1, mtimeMs: rest.length ? 0 : f.at, isLink: false })
    }
    return { value: [...names.values()] }
  })
  on('mcp.call', async (_: any, e: any) => ({ value: { content: [{ type: 'text', text: app[e.tool] ? await app[e.tool]!(e) : JSON.stringify(
    e.tool === 'get_session' ? { sessionId: 'local_me', title: 'Me' } : [{ sessionId: 'local_b', title: 'Billing chat', state: 'needs_input', link: 'claude://claude.ai/epitaxy/local_b' }]) }] } }))
  on('ui.open', (_: any, e: any) => { opened.push(e.id); return { value: { isPlaced: true } } })
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
  return clock
}
/** Everything a surface says: its words, its buttons, and what each picture is described as. */
const said = async (ui: any): Promise<string> => {
  const [words, buttons, pictures, moving] = await Promise.all(['Text', 'Button', 'Svg', 'Client'].map(type => ui.findAll({ type })))
  return [...words, ...buttons].map((x: any) => x.text).concat(pictures.map((x: any) => x.props.alt), moving.map((x: any) => x.props.props.alt ?? '')).join('\n')
}
/** A message put into the chat, as the engine tells of it: before the turn it starts, or in the middle of one. */
const types = ($: any, text: string, kind = 'composer', door = 'prompt') =>
  $.session.append({ door, origin: { kind }, uuid: 'u', message: { type: 'user', role: 'user', content: [{ type: 'text', text }] } })
const names = async (ui: any) => (await ui.findAll({ type: 'Button' })).map((x: any) => x.key ?? x.props.key).filter((k: string) => k?.startsWith('stop-'))
const start = ($: any) => $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

test('with nothing running the band is still there, on every surface', async ($, on) => {
  engine(on)
  await start($)
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect((await ui.find({ type: 'Text', text: /Nothing running/ }))?.text).toBe('Nothing running')
    await ui.unmount()
  }
})

// The desktop app rebuilds a row that says nothing but its direction, alignment and gaps: its words
// then sit lower than its buttons, and it wraps in a narrow window.
test('the band says how wide it is, so the desktop app leaves its row alone', async ($, on) => {
  engine(on)
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Box' }))?.props).toMatchObject({ flexDirection: 'row', alignItems: 'center', width: '100%' })
  await ui.unmount()
})

test('a workflow already going when the mod loads is found and drawn', async ($, on) => {
  const row = (x: object) => JSON.stringify(x)
  const clock = engine(on, {
    [`${HOME}/workflows/scripts/check-wf_1.js`]: { at: T, text: `export const meta = { name: 'check-starts', description: 'd', phases: [{ title: 'Find' }, { title: 'Verify' }] }` },
    [`${RUN}/journal.jsonl`]: { at: T - MIN, text: [row({ type: 'started', key: 'a', agentId: 'a1', label: 'find:web', phase: 'Find' }), row({ type: 'result', key: 'a', agentId: 'a1' }), row({ type: 'started', key: 'b', agentId: 'a2', label: 'verify:web', phase: 'Verify' })].join('\n') },
    [`${RUN}/agent-a1.meta.json`]: { at: T - 30 * MIN }, [`${RUN}/agent-a1.jsonl`]: { at: T - 20 * MIN },
    [`${RUN}/agent-a2.meta.json`]: { at: T - 20 * MIN }, [`${RUN}/agent-a2.jsonl`]: { at: T - 14 * MIN },
    [`${RUN}/agent-a2.prefix.json`]: { at: T - 14 * MIN },
  })
  await start($)
  await clock.advance(11_000)
  for (const surface of SURFACES) {
    const band = await $.ui.mount({ ...BAND, surface })
    for (const text of [/check-starts/, /1 may be stuck/, /1 chat needs you/, /Timeline/]) expect(await said(band)).toMatch(text)
    await band.unmount()
    const pane = await $.ui.mount({ ...PANE, surface })
    for (const text of [/check-starts/, /May be stuck\n1 agent/, /Find\n1\/1/, /Verify\n0\/1/, /find:web/, /10:00/, /may be stuck: silent for 14m/, /Finished · 1/, /Billing chat/, /~\$12/, /at API prices. An estimate/i]) expect(await said(pane)).toMatch(text)
    await pane.unmount()
  }
})

test('other chats can be hidden, and stay hidden in every chat', async ($, on) => {
  const kept: Record<string, unknown> = {}
  const clock = engine(on, {}, [], kept)
  await start($)
  await clock.advance(11_000)
  for (const surface of ['terminal', 'desktop'] as const) {
    const band = await $.ui.mount({ ...BAND, surface })
    const pane = await $.ui.mount({ ...PANE, surface })
    expect(await said(band)).toMatch(/1 chat needs you/)
    expect(await said(pane)).toMatch(/Billing chat/)
    await pane.press({ key: 'others' })
    expect(kept.hasOthers).toBe(false)
    expect(await said(band)).not.toMatch(/needs you/)
    // In the panel they slide away where they can.
    if (surface === 'desktop') await (pane as any).advance(400)
    expect(await said(pane)).not.toMatch(/Billing chat/)
    // The next poll must not bring them back.
    await clock.advance(31_000)
    expect(await said(band)).not.toMatch(/needs you/)
    await pane.press({ key: 'others' })
    expect(await said(band)).toMatch(/1 chat needs you/)
    await band.unmount()
    await pane.unmount()
  }
  // Hidden from another chat: this one follows at its next poll.
  kept.hasOthers = false
  await clock.advance(11_000)
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await said(band)).not.toMatch(/needs you/)
  await band.unmount()
})

test('a run heard live: launched, its agent seen, then ended by the notification', async ($, on) => {
  engine(on)
  on('tool.call', () => ({ result: { status: 'async_launched', taskId: 'w1', runId: 'wf_9', workflowName: 'build-it' } }))
  on('agent.spawn', () => ({ model: 'm', agentId: 'a9' }))
  mock.session(on)
  await start($)
  await $.tool.call({ tool: 'Workflow', script: `export const meta = { name: 'build-it', description: '', phases: [{ title: 'Build' }] }` } as any)
  await $.agent.spawn({ prompt: 'p', description: 'engine', subagentType: 'workflow-subagent', workflow: { runId: 'wf_9', agentIndex: 1 } } as any)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await said(ui)).toMatch(/build-it/)
  expect(await said(ui)).toMatch(/Agents 0\/1/)
  await $.session.append({ door: 'delivery', origin: { kind: 'task-notification' }, uuid: 'u', message: { type: 'user', role: 'user', content: '<task-notification><task-id>w1</task-id><status>completed</status></task-notification>' } } as any)
  expect(await ui.find({ type: 'Text', text: /Nothing running/ })).toBeDefined()
  await ui.unmount()
})

test('Timeline opens the pane', async ($, on) => {
  const opened: string[] = []
  const clock = engine(on, {}, opened)
  await start($)
  await clock.advance(11_000)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'open' })
  expect(opened).toEqual(['crabs-at-work'])
  await ui.unmount()
})

test('pressing another chat opens it, from the band and from the pane', async ($, on) => {
  const ran: string[][] = []
  const clock = engine(on)
  on('process.run', (_: any, e: any) => { ran.push([...e.argv]); return { value: { exitCode: 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } } })
  await start($)
  await clock.advance(11_000)
  for (const surface of ['terminal', 'desktop'] as const)
    for (const [site, key] of [[BAND, 'asking'], [PANE, 'chat-local_b']] as const) {
      const ui = await $.ui.mount({ ...site, surface })
      await ui.press({ key })
      await ui.unmount()
    }
  // The quick way first; where that fails, the slow one.
  const quick = ['rundll32.exe', 'url.dll,FileProtocolHandler', 'claude://claude.ai/epitaxy/local_b']
  expect(ran).toEqual(Array(4).fill([quick, ['explorer.exe', 'claude://claude.ai/epitaxy/local_b']]).flat())
})

test('on Linux a chat opens with the system’s own opener, and a failure is said', async ($, on) => {
  const ran: string[][] = []
  const toasts: string[] = []
  const clock = engine(on, {}, [], { platform: 'linux' })
  on('process.run', (_: any, e: any) => { ran.push([...e.argv]); return { value: { exitCode: 3, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } } })
  on('ui.toast', (_: any, e: any) => { toasts.push(e.text); return { value: undefined } })
  await start($)
  await clock.advance(11_000)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await pane.press({ key: 'chat-local_b' })
  expect(ran).toEqual([['xdg-open', 'claude://claude.ai/epitaxy/local_b']])
  expect(toasts).toEqual(['Could not open that chat from here.'])
  await pane.unmount()
})

/** A workflow under way in a chat with alerts heard and stops counted. */
const working = async ($: any, on: any, x: { stopped?: any; kept?: Record<string, unknown>; chatSaid?: string; chats?: object[]; usage?: any; held?: Promise<unknown>; gate?: { isOpen: boolean } } = {}) => {
  const sounds: string[] = []
  const told: string[] = []
  const toasts: string[] = []
  const stops: any[] = []
  const aborted: string[] = []
  const asked: any[] = []
  const clock = engine(on, {}, [], x.kept ?? {}, {
    stop_session: e => { asked.push(e.args); return x.chatSaid ?? '' },
    ...(x.chats ? { list_sessions: () => JSON.stringify(x.chats) } : {}),
  })
  on('ui.notify', (_: any, e: any) => { told.push(`${e.title} | ${e.text}`); return { value: { isSent: true, channel: 'client' } } })
  on('ui.toast', (_: any, e: any) => { toasts.push(e.text); return { value: undefined } })
  on('audio.play', (_: any, e: any) => { sounds.push(e.clip?.asset ?? JSON.stringify(e)); return { value: undefined } })
  on('session.state', (_: any, e: any) => ({ status: e.status }))
  on('classic.PermissionRequest', () => ({}))
  if (x.gate) on('tool.run', (_: any, e: any, next: any) => (x.gate!.isOpen ? { result: { stdout: '' } } : next(e)))
  on('tool.call', async (_: any, e: any) => {
    // Held until the test says so, as the engine holds it for the person.
    if (e.command === 'ask first' || e.pattern === 'ask first') return x.held
    if (e.tool === 'Bash') return { result: { stdout: '', backgroundTaskId: 'b1' } }
    if (e.tool === 'Agent') return { result: { status: 'async_launched', agentId: `id-${e.description}` } }
    if (e.tool !== 'TaskStop') return { result: { status: 'async_launched', taskId: 'w1', runId: 'wf_9', workflowName: 'build-it' } }
    stops.push(e)
    if (typeof x.stopped === 'function') return x.stopped(e)
    return x.stopped ?? { result: { message: 'ok', task_id: e.task_id, task_type: 'workflow' } }
  })
  on('agent.spawn', (_: any, e: any) => ({ model: 'm', agentId: `id-${e.description}` }))
  on('turn.abort', (_: any, e: any) => { aborted.push(e.turnId); return { value: undefined } })
  mock.session(on)
  await start($)
  await $.tool.call({ tool: 'Workflow', script: `export const meta = { name: 'build-it', description: '', phases: [{ title: 'Build' }] }` } as any)
  await $.agent.spawn({ prompt: 'p', description: 'engine', subagentType: 'workflow-subagent', workflow: { runId: 'wf_9', agentIndex: 1 } } as any)
  await clock.advance(2000)
  return { clock, told, toasts, stops, aborted, asked, sounds }
}
const ending = { door: 'delivery', origin: { kind: 'task-notification' }, uuid: 'u', message: { type: 'user', role: 'user', content: '<task-notification><task-id>w1</task-id><status>completed</status></task-notification>' } }

test('a silent agent and a finished workflow are told, once each', { timeoutMs: 30_000 }, async ($, on) => {
  const { clock, told, toasts } = await working($, on)
  expect(told).toEqual([])
  for (let i = 0; i < 20; i++) await clock.advance(30_000)
  expect(told).toEqual([expect.stringMatching(/^engine may be stuck \| No sign of life for 8m, in build-it\.$/)])
  await $.session.append(ending as any)
  await clock.advance(2000)
  expect(told.length).toBe(2)
  expect(told[1]).toMatch(/^build-it finished \| 1 agent, 10:0\d\.$/)
  expect(toasts.length).toBe(2)
})

test('alerts turned off stay silent, and turned on show themselves', async ($, on) => {
  const { clock, told } = await working($, on, { kept: { hasAlerts: false } })
  await $.session.append(ending as any)
  await clock.advance(2000)
  expect(told).toEqual([])
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await pane.find({ key: 'alerts' }))?.text).toMatch(/Alerts off/)
  await pane.press({ key: 'alerts' })
  expect((await pane.find({ key: 'alerts' }))?.text).toMatch(/Alerts on/)
  expect(told).toEqual([expect.stringMatching(/^Alerts are on \|/)])
  await pane.unmount()
})

for (const surface of ['terminal', 'desktop'] as const)
  test(`stopping a workflow asks first, on ${surface}`, async ($, on) => {
    const { stops, told, clock } = await working($, on)
    const pane = await $.ui.mount({ ...PANE, surface })
    await pane.press({ key: 'stop-wf_9' })
    expect(stops).toEqual([])
    expect(await said(pane)).toMatch(/Stop the whole workflow\? 1 agent will end now\./)
    await pane.press({ key: 'no-wf_9' })
    expect(stops).toEqual([])
    expect(await said(pane)).not.toMatch(/Stop the whole workflow/)
    await pane.press({ key: 'stop-wf_9' })
    await pane.press({ key: 'yes-wf_9' })
    expect(stops.map(e => e.task_id)).toEqual(['w1'])
    expect(await pane.find({ key: 'stop-wf_9' })).toBe(undefined)
    expect(await said(pane)).toMatch(/stopped/)
    await clock.advance(2000)
    // The person did it, so there is nothing to tell them.
    expect(told).toEqual([])
    await pane.unmount()
  })

test('a stop that is refused says why and changes nothing', async ($, on) => {
  const { toasts } = await working($, on, { stopped: { deny: 'not allowed here' } })
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await pane.press({ key: 'stop-wf_9' })
  await pane.press({ key: 'yes-wf_9' })
  expect(toasts).toEqual(['Could not stop build-it: not allowed here'])
  expect(await pane.find({ key: 'stop-wf_9' })).toBeDefined()
  await pane.unmount()
})

test('everything that runs has its own Stop, and each is stopped in its own way', async ($, on) => {
  const { stops, aborted, asked, clock } = await working($, on)
  await $.turn.start({ turnId: 't1', text: '' } as any)
  await $.agent.spawn({ prompt: 'p', description: 'behind', subagentType: 'x', background: true } as any)
  await $.agent.spawn({ prompt: 'p', description: 'inline', subagentType: 'x', background: false } as any)
  await $.tool.call({ tool: 'Bash', command: 'npm run dev', description: 'Dev server', run_in_background: true } as any)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  for (const id of ['wf_9', 'id-engine', 'id-behind', 'id-inline', 'b1']) expect(await pane.find({ key: `stop-${id}` })).toBeDefined()
  for (const id of ['id-behind', 'b1', 'id-engine']) {
    await pane.press({ key: `stop-${id}` })
    await pane.press({ key: `yes-${id}` })
    expect(stops[stops.length - 1].task_id).toBe(id)
    expect(await pane.find({ key: `stop-${id}` })).toBe(undefined)
  }
  // One the chat waits for ends with the chat's own reply.
  await pane.press({ key: 'stop-id-inline' })
  expect(await said(pane)).toMatch(/stops Claude’s reply too/)
  await pane.press({ key: 'yes-id-inline' })
  expect(aborted).toEqual(['t1'])
  expect(stops.length).toBe(3)
  expect(asked).toEqual([])
  await clock.advance(1000)
  await pane.unmount()
})

test('a run found on disk gets the task id it can be stopped by from the chat file', async ($, on) => {
  const row = JSON.stringify({ type: 'user', timestamp: new Date(T - 20 * MIN).toISOString(), toolUseResult: { status: 'async_launched', taskId: 'w7', runId: 'wf_1', workflowName: 'check' } })
  const stops: any[] = []
  const clock = engine(on, {
    'C:/u/.claude/projects/p/s1.jsonl': { at: T, text: row },
    [`${RUN}/journal.jsonl`]: { at: T, text: JSON.stringify({ type: 'started', key: 'a', agentId: 'a1', label: 'find', phase: 'Find' }) },
    [`${RUN}/agent-a1.meta.json`]: { at: T - 5 * MIN }, [`${RUN}/agent-a1.jsonl`]: { at: T, text: '' },
  })
  on('tool.call', (_: any, e: any) => { stops.push(e); return { result: { message: 'ok' } } })
  await start($)
  await clock.advance(11_000)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await pane.press({ key: 'stop-wf_1' })
  await pane.press({ key: 'yes-wf_1' })
  expect(stops.map(e => e.task_id)).toEqual(['w7'])
  await pane.unmount()
})

test('pressing an agent shows its last steps, pressing again puts them away', async ($, on) => {
  const at = (s: number) => new Date(T - 60_000 + s * 1000).toISOString()
  const text = [
    { type: 'assistant', timestamp: at(0), message: { id: 'm', model: 'claude-opus-5-6', usage: { input_tokens: 100_000, output_tokens: 20_000 }, stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'c1', name: 'Bash', input: { command: 'npm test', description: 'Run the tests' } }] } },
    { type: 'user', timestamp: at(12), message: { content: [{ type: 'tool_result', tool_use_id: 'c1', is_error: true, content: '2 failed' }] } },
  ].map(x => JSON.stringify(x)).join('\n') + '\n'
  const clock = engine(on, {
    [`${RUN}/journal.jsonl`]: { at: T, text: JSON.stringify({ type: 'started', key: 'a', agentId: 'a1', label: 'find', phase: 'Find' }) },
    [`${RUN}/agent-a1.meta.json`]: { at: T - 5 * MIN, text: '{}' }, [`${RUN}/agent-a1.jsonl`]: { at: T, text },
  })
  await start($)
  await clock.advance(11_000)
  for (const surface of SURFACES) {
    const pane = await $.ui.mount({ ...PANE, surface })
    await pane.press({ key: 'agent-a1' })
    for (const words of [/Run the tests/, /2 failed/, /12s/, /~\$\d/]) expect(await said(pane)).toMatch(words)
    await pane.press({ key: 'agent-a1' })
  if (surface === 'desktop') await (pane as any).advance(400)
    expect(await said(pane)).not.toMatch(/Run the tests/)
    await pane.unmount()
  }
})

test('nothing drawn changes from one second to the next, so scrolling stays smooth', { timeoutMs: 30_000 }, async ($, on) => {
  const { clock } = await working($, on)
  await $.tool.call({ tool: 'Bash', command: 'npm run dev', description: 'Dev server', run_in_background: true } as any)
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const pictures = async () => {
    const still = (await Promise.all([band, pane].map(x => x.findAll({ type: 'Svg' })))).flat().map((x: any) => [x.props.source, x.props.alt])
    const moving = (await Promise.all([band, pane].map(x => x.findAll({ type: 'Client' })))).flat().map((x: any) => x.props.props).filter((p: any) => p.drawing)
    return still.concat(moving.map((p: any) => [JSON.stringify(p.drawing), p.alt]))
  }
  let changes = 0
  let before = await pictures()
  expect(before.length).toBeGreaterThan(3)
  for (const [source, alt] of before) expect(`${source}${alt}`).not.toMatch(/animation|@keyframes|<animate|\d:\d\d/)
  for (let s = 0; s < 60; s++) {
    await clock.advance(1000)
    // Hard at work all the while.
    if (s % 5 === 0) await $.tool.call({ tool: 'Read', file_path: '/a.ts', tool_use_id: `r${s}`, agentId: 'id-engine' } as any)
    const now = await pictures()
    if (JSON.stringify(now) !== JSON.stringify(before)) changes++
    before = now
  }
  // A few times a minute, where it used to be sixty.
  expect(changes).toBeLessThanOrEqual(4)
  await band.unmount()
  await pane.unmount()
})

test('what is at work moves by itself, in whole steps, and rests when less motion is asked for', async ($, on) => {
  await working($, on)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const source = async (key: string) => (await pane.findAll({ type: 'Svg', in: key } as any)).map((x: any) => x.props.source as string).join()
  const KEYS = ['moves-id-engine', 'moves-track-id-engine']
  // Still until it is on screen: the browser would hold it, and might never let go.
  for (const key of KEYS) expect(await source(key)).not.toMatch(/<animate/)
  await pane.advance(400)
  const first = await Promise.all(KEYS.map(source))
  for (const x of first) {
    const steps = x.match(/<animate[^>]*>/g) ?? []
    expect(steps.length).toBeGreaterThan(0)
    // Gliding would be repainted at every refresh of the screen.
    for (const step of steps) expect(step).toMatch(/calcMode="discrete" begin="-[\d.]+s" dur="[12]s" repeatCount="indefinite"/)
  }
  // Nothing is drawn for its steps; after a few seconds it is handed over anew, the same but for the beat.
  await pane.advance(3500)
  expect(await Promise.all(KEYS.map(source))).toEqual(first)
  await pane.advance(1000)
  const second = await Promise.all(KEYS.map(source))
  const bare = (x: string) => x.replace(/ id="m\d+"| begin="[^"]*"/g, '')
  second.forEach((x, i) => {
    expect(bare(x)).toBe(bare(first[i]!))
    expect(x).toMatch(/<svg id="m\d+"/)
  })
  await pane.setMotionReduced(true)
  for (const key of KEYS) expect(await source(key)).not.toMatch(/<animate/)
  // Moving again, or another picture in its place: on the beat of that moment, not of the last handing over.
  const made = async () => Number((await source(KEYS[0]!)).match(/id="m(\d+)"/)?.[1])
  await pane.advance(700)
  const before = Date.now()
  await pane.setMotionReduced(false)
  expect(await made()).toBeGreaterThanOrEqual(before)
  const kind = await source(KEYS[0]!)
  const then = Date.now()
  await $.tool.call({ tool: 'Edit', file_path: '/a.ts', old_string: 'a', new_string: 'b', tool_use_id: 'e1', agentId: 'id-engine' } as any)
  await pane.advance(50)
  if (bare(await source(KEYS[0]!)) !== bare(kind)) expect(await made()).toBeGreaterThanOrEqual(then)
  await pane.unmount()
})

const spawn = ($: any, name: string, x: object = {}) => $.agent.spawn({ prompt: 'p', description: name, subagentType: 'x', background: false, ...x } as any)

test('an agent sent to the background is stopped by itself, and Claude’s reply goes on', async ($, on) => {
  const { stops, aborted } = await working($, on)
  await $.turn.start({ turnId: 't1', text: '' } as any)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  // Moved there while it worked.
  await spawn($, 'moved')
  await $.tool.call({ tool: 'Agent', prompt: 'p', description: 'moved' } as any)
  // Woken there after it had ended.
  await spawn($, 'woken')
  await $.turn.complete({ turnId: 'x', agentId: 'id-woken', reason: 'answer', answer: '' } as any)
  await spawn($, 'woken', { background: true })
  for (const id of ['id-moved', 'id-woken']) {
    await pane.press({ key: `stop-${id}` })
    expect(await said(pane)).not.toMatch(/Claude’s reply too/)
    await pane.press({ key: `yes-${id}` })
  }
  expect(stops.map(e => e.task_id)).toEqual(['id-moved', 'id-woken'])
  expect(aborted).toEqual([])
  await pane.unmount()
})

test('a stop by Claude that failed changes nothing', async ($, on) => {
  await working($, on, { stopped: { result: 'Error: no', text: 'no', isError: true } })
  await $.tool.call({ tool: 'TaskStop', task_id: 'w1' } as any)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await pane.find({ key: 'stop-wf_9' })).toBeDefined()
  await pane.unmount()
})

test('pressing yes twice stops once, and says nothing wrong of it', async ($, on) => {
  let go = () => {}
  const held = new Promise<void>(r => { go = r })
  let n = 0
  const { stops, toasts } = await working($, on, { stopped: async () => { if (n++ === 0) await held; return { result: { message: 'ok' } } } })
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await pane.press({ key: 'stop-wf_9' })
  const first = pane.press({ key: 'yes-wf_9' })
  await Promise.resolve()
  await pane.press({ key: 'yes-wf_9' }).catch(() => {})
  go()
  await first
  expect(stops.length).toBe(1)
  expect(toasts).toEqual([])
  expect(await said(pane)).toMatch(/stopped/)
  await pane.unmount()
})

const CHAT = { sessionId: 'local_c', title: 'Busy chat', state: 'working', isRunning: true, link: 'claude://claude.ai/epitaxy/local_c' }

// The app says working of a chat for as long as anything runs in its background.
test('a chat whose reply is over and that asked something needs you, whatever still runs there', async ($, on) => {
  const kept: Record<string, unknown> = {}
  const chat = { ...CHAT, isRunning: false }
  const { clock, toasts } = await working($, on, { kept, chats: [chat] })
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const shot = { v: 1, appId: 'local_c', runs: [], agents: 0, stuck: 0 }
  let now = T + 2000
  const says = async (more: object) => { kept['chat:local_c'] = { ...shot, at: now, ...more }; await clock.advance(6000); now += 6000; return said(band) }
  await band.press({ key: 'tall' })
  await band.advance(400)
  expect(await says({})).toMatch(/\nin background\n/)
  expect(await says({ agents: 1 })).toMatch(/\nworking\n/)
  expect(toasts).toEqual([])
  expect(await says({ agents: 1, asks: true })).toMatch(/\nneeds you\n/)
  expect(toasts).toEqual(['Busy chat needs you'])
  // Answered: the chat takes its word back.
  expect(await says({ agents: 1 })).not.toMatch(/needs you/)
  await band.unmount()
})

test('a chat tells the others at once when it asks, by a question, by choices or by its last words', async ($, on) => {
  const kept: Record<string, any> = {}
  let answer = () => {}
  on('tool.call', { tool: 'AskUserQuestion' }, async () => { await new Promise<void>(done => { answer = done }); return { result: {} } as any })
  const { clock } = await working($, on, { kept })
  const asks = async () => { await clock.advance(1); return kept['chat:local_me']?.asks }
  const turn = async (text: string, reason = 'answer') => { await $.turn.complete({ answer: text, durationMs: 1, isAborted: false, turnId: 't', reason } as any); return asks() }
  await $.turn.start({ text: 'go', turnId: 't' } as any)
  expect(await asks()).toBe(false)
  const open = $.tool.call({ tool: 'AskUserQuestion', questions: [] } as any)
  expect(await asks()).toBe(true)
  answer()
  await open
  expect(await turn('All done.')).toBe(false)
  expect(await turn('Shall I publish **this one?**')).toBe(true)
  // A new message is an answer.
  await types($, 'yes')
  await $.turn.start({ text: 'yes', turnId: 't' } as any)
  expect(await asks()).toBe(false)
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'Done.', ask: 'Which one?', actions: [] } as any)
  expect(await turn('Here are three ways.')).toBe(true)
  await types($, 'the first')
  await $.turn.start({ text: 'the first', turnId: 't' } as any)
  expect(await turn('Stopped?', 'aborted')).toBe(false)
})

test('a question stands until the person answers it, not until a task ends', async ($, on) => {
  const kept: Record<string, any> = {}
  on('session.end', (_: any, e: any) => ({ sessionId: e.sessionId }))
  const { clock } = await working($, on, { kept })
  const asks = async () => { await clock.advance(1); return kept['chat:local_me']?.asks }
  const end = (answer: string) => $.turn.complete({ answer, durationMs: 1, isAborted: false, turnId: 't', reason: 'answer' } as any)
  await $.turn.start({ text: 'go', turnId: 't' } as any)
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'Done.', ask: 'Which one?', actions: [] } as any)
  await end('Three ways.')
  expect(await asks()).toBe(true)
  // A build that ended wakes Claude: at work again, and the question is still open.
  for (const [kind, text] of [['task-notification', ''], ['task-notification', '<task-notification>\n<task-id>b1</task-id>'], ['scheduled-trigger', 'check the deploy'], ['peer', 'look at this']] as const) {
    await types($, text, kind)
    await $.turn.start({ text, turnId: 't2' } as any)
    expect(await asks()).toBe(true)
    await end('The build passed.')
    expect(await asks()).toBe(true)
  }
  // Closed by Claude itself, with nothing left to ask.
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'All done.' } as any)
  expect(await asks()).toBe(false)
  await end('Shall I?')
  expect(await asks()).toBe(true)
  const since = kept['chat:local_me'].since
  expect(since).toBeGreaterThan(0)
  // Typed while Claude is at work again: no turn starts for it.
  await $.turn.start({ text: '', turnId: 't3' } as any)
  await types($, '<system-reminder>\nThe user sent a new message while you were working:\nyes\n</system-reminder>', 'composer', 'delivery')
  expect(await asks()).toBe(false)
  expect(kept['chat:local_me'].since).toBe(undefined)
  await end('Shall I?')
  // Choices picked from answer what was open before them.
  await $.turn.start({ text: '', turnId: 't4' } as any)
  expect(await asks()).toBe(true)
  await $.tool.call({ tool: 'AskUserQuestion', questions: [] } as any)
  expect(await asks()).toBe(false)
  await end('Shall I?')
  expect(await asks()).toBe(true)
  await $.session.end({ reason: 'clear', sessionId: 's1' } as any)
  expect(await asks()).toBe(false)
})

test('a question asked before the mod was loaded again is still known', async ($, on) => {
  const kept: Record<string, any> = {}
  on('session.messages', () => ({ value: [
    { role: 'user', text: 'go', toolUses: [] },
    { role: 'assistant', text: '', toolUses: [{ tool_use_id: 'x', tool: 'mcp__ccd_turn__wrap_up', input: { recap: 'r', ask: 'Which?' } }] },
    { role: 'user', text: '', toolUses: [] }, { role: 'assistant', text: 'Three ways.', toolUses: [] },
  ] }) as any)
  const clock = engine(on, {}, [], kept)
  await start($)
  await clock.advance(11_000)
  expect(kept['chat:local_me']?.asks).toBe(true)
})

test('loaded again, a chat goes by what it last said of itself: messages leave out an answer typed mid-reply', async ($, on) => {
  const kept: Record<string, any> = { 'chat:local_me': { v: 1, at: T, appId: 'local_me', runs: [], agents: 0, stuck: 0, asks: false, left: false } }
  on('session.messages', () => ({ value: [
    { role: 'user', text: 'go', toolUses: [] },
    { role: 'assistant', text: '', toolUses: [{ tool_use_id: 'x', tool: 'mcp__ccd_turn__wrap_up', input: { recap: 'r', ask: 'Which?' } }] },
    { role: 'assistant', text: 'Doing the first.', toolUses: [] },
  ] }) as any)
  const clock = engine(on, {}, [], kept)
  await start($)
  await clock.advance(11_000)
  expect(kept['chat:local_me'].asks).toBe(false)
})

test('loaded again, an open question keeps its age, so nobody is told of it twice', async ($, on) => {
  const kept: Record<string, any> = { 'chat:local_me': { v: 1, at: T, appId: 'local_me', runs: [], agents: 0, stuck: 0, asks: true, left: true, since: 7 } }
  const clock = engine(on, {}, [], kept)
  await start($)
  await clock.advance(11_000)
  expect([kept['chat:local_me'].asks, kept['chat:local_me'].since]).toEqual([true, 7])
})

test('other chats shown again, or a computer that slept, bring no old news', async ($, on) => {
  const kept: Record<string, unknown> = {}
  const chat = { ...CHAT }
  const { clock, toasts } = await working($, on, { kept, chats: [chat] })
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await clock.advance(11_000)
  await pane.press({ key: 'others' })
  chat.state = 'needs_input'
  await clock.advance(200_000)
  await pane.press({ key: 'others' })
  await clock.advance(20_000)
  expect(await said(pane)).toMatch(/needs you/)
  expect(toasts.filter(t => /Busy/.test(t))).toEqual([])
  await pane.unmount()
})

test('each press on the motion button goes on to the next, and every chat keeps to it', async ($, on) => {
  const kept: Record<string, unknown> = {}
  await working($, on, { kept })
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const count = async (type: string) => (await band.findAll({ type })).length + (await pane.findAll({ type })).length
  const moving = async () => [...await band.findAll({ type: 'Client' }), ...await pane.findAll({ type: 'Client' })].filter((x: any) => /frames/.test(x.props.module)).length
  expect(await moving()).toBeGreaterThan(0)
  await pane.press({ key: 'motion' })
  expect(kept.motion).toBe('still')
  expect([await moving(), await count('Svg') > 0]).toEqual([0, true])
  // The rows are there at once.
  await band.press({ key: 'tall' })
  expect(await band.find({ key: 'slide' })).toBe(undefined)
  expect(await band.find({ key: 'stop-id-engine' })).toBeDefined()
  await pane.press({ key: 'motion' })
  expect([kept.motion, await count('Client'), await count('Svg')]).toEqual(['light', 0, 0])
  // No blocks in place of the bars either: those are a terminal's.
  const filled = async (ui: any) => (await ui.findAll({ type: 'Box' })).filter((x: any) => x.props.backgroundColor === 'suggestion' || x.props.backgroundColor === 'success').length
  expect([await filled(band), await filled(pane)]).toEqual([0, 0])
  // A terminal is as it was, and has no such button.
  const shell = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await shell.find({ key: 'motion' })).toBe(undefined)
  expect(await shell.find({ key: 'alerts' })).toBeDefined()
  expect((await shell.findAll({ type: 'Client' })).length).toBeGreaterThan(0)
  await shell.unmount()
  expect(await said(band)).toMatch(/build-it/)
  await pane.press({ key: 'motion' })
  expect(kept.motion).toBe('full')
  expect(await moving()).toBeGreaterThan(0)
  await band.unmount()
  await pane.unmount()
})

test('More and Less slide the rows, turn round when pressed on the way, and are plain when less motion is asked for', async ($, on) => {
  const { clock } = await working($, on, { chats: [CHAT] })
  await clock.advance(6000)
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const tall = async () => (await band.find({ key: 'slide' })) === undefined ? undefined : (await band.findAll({ type: 'Box', in: 'slide' } as any)).map((x: any) => x.props.height).filter((x: any) => x !== undefined)[0]
  await band.press({ key: 'tall' })
  expect(await tall()).toBe(1)
  await band.advance(80)
  const half = await tall()
  expect(half).toBeGreaterThan(1.5)
  // Its buttons are the same ones all the way.
  expect(await band.find({ key: 'line-chat-local_c' })).toBeDefined()
  await band.press({ key: 'tall' })
  expect(Math.abs((await tall()) - half)).toBeLessThan(1)
  await band.advance(400)
  expect(await tall()).toBe(undefined)
  expect(await said(band)).not.toMatch(/Busy chat/)
  await band.press({ key: 'tall' })
  await band.advance(400)
  // Open, it waits: added only now, it would snap the rows shut for a moment.
  const full = await tall()
  expect(full).toBeGreaterThan(half)
  await band.advance(2000)
  expect(await tall()).toBe(full)
  expect(await said(band)).toMatch(/Busy chat/)
  // Less begins at the full height, and from there only goes down.
  await band.press({ key: 'tall' })
  const down = [await tall()]
  while (down.at(-1) !== undefined && down.length < 40) {
    await band.advance(16)
    down.push(await tall())
  }
  expect(down[0]).toBe(full)
  expect(down.slice(0, -1).every((x, i) => i === 0 || x <= down[i - 1])).toBe(true)
  // It takes longer to open: what comes is looked at.
  await band.press({ key: 'tall' })
  const up = [await tall()]
  while (up.at(-1) !== full && up.length < 40) {
    await band.advance(16)
    up.push(await tall())
  }
  expect(up.length).toBeGreaterThan(down.length)
  expect(up.length).toBeLessThan(25)
  await band.advance(200)
  // Asked on the way shut: once, by its row, and then by the line.
  await band.press({ key: 'tall' })
  await band.advance(50)
  await band.press({ key: 'stop-id-engine' })
  const yes = async () => (await band.findAll({ type: 'Button' })).filter((x: any) => (x.key ?? x.props.key) === 'yes-id-engine').length
  expect(await yes()).toBe(1)
  await band.advance(400)
  expect(await yes()).toBe(1)
  await band.press({ key: 'no-id-engine' })
  await band.press({ key: 'tall' })
  await band.advance(400)
  await band.setMotionReduced(true)
  await band.press({ key: 'tall' })
  await band.advance(40)
  expect(await said(band)).not.toMatch(/Busy chat/)
  await band.unmount()
  const narrow = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns: 52 }, surface: 'desktop' })
  await narrow.press({ key: 'tall' })
  await narrow.advance(400)
  expect(await narrow.find({ key: 'stop-wf_9' })).toBeDefined()
  await narrow.press({ key: 'tall' })
  expect(await narrow.find({ key: 'stop-wf_9' })).toBeDefined()
  await narrow.advance(400)
  expect(await narrow.find({ key: 'stop-id-engine' })).toBe(undefined)
  await narrow.unmount()
})

test('the folds of the panel slide the same way, and any number of them can be open', async ($, on) => {
  const { clock } = await working($, on, { chats: [CHAT] })
  await spawn($, 'solo', { background: true })
  await clock.advance(6000)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const tall = async (name: string): Promise<number | undefined> => (await pane.find({ key: `slide-${name}` })) === undefined ? undefined : (await pane.findAll({ type: 'Box', in: `slide-${name}` } as any)).map((x: any) => x.props.height).filter((x: any) => x !== undefined)[0]
  const opened = async () => (await said(pane)).split(/Reading its steps|No steps written down|newest at the bottom/).length - 1
  // Opened: from nothing, with its steps there from the start, to all of it.
  await pane.press({ key: 'agent-id-engine' })
  expect([await tall('steps:id-engine'), await opened()]).toEqual([1, 1])
  await pane.advance(80)
  const half = (await tall('steps:id-engine'))!
  expect(half).toBeGreaterThan(1.5)
  await pane.advance(400)
  const full = (await tall('steps:id-engine'))!
  expect(full).toBeGreaterThan(half)
  // Another opened leaves the first as it is.
  await pane.press({ key: 'agent-id-solo' })
  await pane.advance(400)
  expect([await tall('steps:id-engine'), await opened()]).toEqual([full, 2])
  // Shut: from full, only downwards, its steps to be seen all the way.
  await pane.press({ key: 'agent-id-engine' })
  expect([await tall('steps:id-engine'), await opened()]).toEqual([full, 2])
  await pane.advance(64)
  expect(await tall('steps:id-engine')).toBeLessThan(full)
  await pane.advance(300)
  expect([await tall('steps:id-engine'), await opened()]).toEqual([undefined, 1])
  // The other chats too; and pressed again on the way it turns round.
  const chats = (await tall('others'))!
  await pane.press({ key: 'others' })
  expect([await tall('others'), /Busy chat/.test(await said(pane))]).toEqual([chats, true])
  await pane.advance(48)
  const way = (await tall('others'))!
  await pane.press({ key: 'others' })
  expect(Math.abs((await tall('others'))! - way)).toBeLessThan(1)
  await pane.advance(400)
  expect(await tall('others')).toBe(chats)
  await pane.press({ key: 'others' })
  await pane.advance(400)
  expect([await tall('others'), /Busy chat/.test(await said(pane))]).toEqual([undefined, false])
  // Pressed one right after the other, both count.
  const both = await Promise.all([pane.press({ key: 'agent-id-engine' }), pane.press({ key: 'agent-id-solo' })])
  expect(both.length).toBe(2)
  await pane.advance(400)
  expect([await tall('steps:id-engine') !== undefined, await opened()]).toEqual([true, 1])
  await pane.press({ key: 'agent-id-engine' })
  await pane.press({ key: 'agent-id-solo' })
  await pane.advance(400)
  // Without movement all is there or gone at once.
  await pane.press({ key: 'motion' })
  await pane.press({ key: 'agent-id-engine' })
  expect([await tall('steps:id-engine'), await opened()]).toEqual([undefined, 2])
  await pane.press({ key: 'agent-id-engine' })
  expect(await opened()).toBe(1)
  await pane.unmount()
})

const usageAt = (five: number, week: number, tokens = 620_000) => ({
  context: { tokens, window: 1_000_000, percent: Math.round(tokens / 10_000) },
  rateLimits: [{ kind: 'seven_day', percentUsed: week, resetsAt: new Date(T + 76 * 60 * MIN).toISOString() }, { kind: 'five_hour', percentUsed: five, resetsAt: new Date(T + 130 * MIN).toISOString() }],
})
const measure = ($: any, usage: object) => $.session.measure({ ...usage, changed: ['context', 'rateLimits'] })

test('the panel says how full the chat is and what is used of the limits, on every surface', async ($, on) => {
  const kept: Record<string, unknown> = {}
  engine(on, {}, [], kept)
  await start($)
  const before = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await said(before)).not.toMatch(/Context|limit/)
  await before.unmount()
  await measure($, usageAt(41.7, 23))
  for (const surface of SURFACES) {
    const pane = await $.ui.mount({ ...PANE, surface })
    if (surface !== 'terminal') expect(await said(pane)).toMatch(/620k of 1M/)
    for (const words of [/Context/, /62%/, /5-hour limit/, /41%/, /resets in 2h 10m/, /Weekly limit/, /23%/, /resets in 3d 4h/]) expect(await said(pane)).toMatch(words)
    // The bars are as long as they say.
    const widths = (await pane.findAll({ type: 'Box' })).map((x: any) => x.props.width)
    if (surface !== 'terminal') for (const width of ['62%', '41%', '23%']) expect(widths).toContain(width)
    await pane.unmount()
    // The line itself stays as it was.
    const band = await $.ui.mount({ ...BAND, surface })
    expect(await said(band)).not.toMatch(/limit|Context/)
    await band.unmount()
  }
})

test('with nothing running a limit nearly used up is told in the line', async ($, on) => {
  const kept: Record<string, unknown> = {}
  engine(on, {}, [], kept)
  await start($)
  await measure($, usageAt(92, 23))
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await said(band)).toMatch(/5-hour limit 92% used, resets in 2h 10m/)
  // Where there is less room it is said shorter, but never without its figure.
  await $.ui.mount({ ...PANE, surface: 'desktop' }).then(async (pane: any) => { await pane.press({ key: 'others' }); await pane.unmount() })
  for (const [columns, words] of [[60, /5-hour limit 92%/], [46, /5-hour (?:limit )?92%/]] as const) {
    const narrow = await $.ui.mount({ ...BAND, surface: 'desktop', props: { ...BAND.props, bodyColumns: columns } } as any)
    expect(await said(narrow)).toMatch(words)
    await narrow.unmount()
  }
  await band.unmount()
})

test('a limit is told of once at 80 and once at 95 percent, whichever chat hears of it, and not with alerts off', async ($, on) => {
  const kept: Record<string, unknown> = {}
  engine(on, {}, [], kept)
  const told: string[] = []
  on('ui.notify', (_: any, e: any) => { told.push(`${e.title}: ${e.text}`); return { value: { isSent: true, channel: 'client' } } })
  on('ui.toast', () => ({ value: undefined }))
  await start($)
  await measure($, usageAt(79.9, 23))
  expect(told).toEqual([])
  await measure($, usageAt(81, 23))
  await measure($, usageAt(84, 23))
  expect(told).toEqual(['5-hour limit 81% used: It resets in 2h 10m.'])
  await measure($, usageAt(97, 23))
  await measure($, usageAt(99, 23))
  expect(told.length).toBe(2)
  // Two chats hear of it in the same moment: the one that comes second says nothing.
  kept.races = { limitsTold: [{ five_hour: { at: 95, resetsAt: T + 130 * MIN }, seven_day: { at: 80, resetsAt: T + 76 * 60 * MIN } }] }
  await measure($, usageAt(99, 81))
  expect(told.length).toBe(2)
  // Told by another chat already.
  await measure($, usageAt(10, 85))
  expect(told.length).toBe(2)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await pane.press({ key: 'alerts' })
  await pane.press({ key: 'alerts' })
  const before = told.length
  await measure($, usageAt(10, 96))
  expect(told.length).toBe(before)
  await pane.unmount()
})

test('a chat shows the newest figures any chat was given; one whose account has no limits shows none', async ($, on) => {
  const kept: Record<string, unknown> = { usage: usageAt(12, 20) }
  const clock = engine(on, {}, [], kept)
  await start($)
  await measure($, usageAt(12, 20))
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await said(pane)).toMatch(/12%/)
  // Claude answers in another chat; here nothing happens but the look every ten seconds.
  kept.limits = { v: 1, at: T, limits: [{ kind: 'five_hour', percent: 55, resetsAt: T + 130 * MIN }] }
  await clock.advance(11_000)
  expect(await said(pane)).toMatch(/55%/)
  expect(await said(pane)).not.toMatch(/12%/)
  // Something else in the store is not taken for figures.
  kept.limits = { v: 1, limits: 'x' }
  await clock.advance(11_000)
  expect(await said(pane)).toMatch(/12%/)
  // Stopped before its first reply, a chat says nothing about what the account has.
  kept.limits = { v: 1, at: T, limits: [{ kind: 'five_hour', percent: 55, resetsAt: T + 130 * MIN }] }
  kept.usage = { context: { window: 1_000_000 }, rateLimits: [] }
  await measure($, kept.usage as object)
  expect(await said(pane)).toMatch(/55%/)
  expect(await said(pane)).not.toMatch(/Context/)
  // An answer without any limits does, and a look later still.
  kept.usage = { context: usageAt(0, 0).context, rateLimits: [] }
  await clock.advance(11_000)
  expect(await said(pane)).toMatch(/Context/)
  expect(await said(pane)).not.toMatch(/limit/)
  await pane.unmount()
})

for (const [chatSaid, told] of [['Stopped session "Busy chat".', /^Stopped Claude’s reply in Busy chat\.$/], ['Session "Busy chat" is idle; nothing to stop.', /^Could not stop Busy chat: Session "Busy chat" is idle; nothing to stop\.$/]] as const)
  test(`stopping another chat says how it went: ${chatSaid}`, async ($, on) => {
    const { clock, toasts, asked } = await working($, on, { chatSaid, chats: [CHAT, { ...CHAT, sessionId: 'local_d', title: 'Only a server left', isRunning: false }] })
    await clock.advance(11_000)
    const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
    expect(await pane.find({ key: 'stop-chat:local_d' })).toBe(undefined)
    await pane.press({ key: 'stop-chat:local_c' })
    await pane.press({ key: 'yes-chat:local_c' })
    expect(asked.length).toBe(1)
    expect(toasts).toEqual([expect.stringMatching(told)])
    await pane.unmount()
  })

for (const surface of SURFACES)
  test(`More puts a row for each thing under the line, with its Stop, and is remembered: ${surface}`, async ($, on) => {
    const kept: Record<string, unknown> = {}
    const { clock, stops } = await working($, on, { kept, chats: [CHAT] })
    await $.tool.call({ tool: 'Bash', command: 'npm run dev', description: 'Dev server', run_in_background: true } as any)
    await clock.advance(11_000)
    const band = await $.ui.mount({ ...BAND, surface })
    const pane = await $.ui.mount({ ...PANE, surface })
    expect((await band.find({ key: 'tall' }))?.text).toBe('More')
    expect(await said(band)).not.toMatch(/Dev server|Busy chat|Stop/)
    await band.press({ key: 'tall' })
    expect((await band.find({ key: 'tall' }))?.text).toBe('Less')
    for (const text of [/build-it/, /engine/, /Dev server/, /in the background/, /Other chat\b/, /Busy chat ↗/, /\nworking\n/]) expect(await said(band)).toMatch(text)
    for (const id of ['id-engine', 'b1', 'wf_9']) expect(await band.find({ key: `stop-${id}` })).toBeDefined()
    // Another chat is a way there and how it stands; the pane is where it can be stopped.
    expect(await band.find({ key: 'line-chat-local_c' })).toBeDefined()
    expect(await band.find({ key: 'stop-chat:local_c' })).toBe(undefined)
    expect(await pane.find({ key: 'stop-chat:local_c' })).toBeDefined()
    // The line stays on top, and other chats come last.
    const keys = (await band.findAll({ type: 'Button' })).map((x: any) => x.key ?? x.props.key)
    expect(keys.slice(0, 3)).toEqual(['stop-wf_9', 'tall', 'open'])
    expect(keys[keys.length - 1]).toBe('line-chat-local_c')
    expect(kept.isTall).toBe(true)
    // Grey, and red under the pointer.
    expect(JSON.stringify(await band.drawn())).toMatch(/"hover":\{"color":"error"/)
    // It asks where it was pressed, and only there.
    await band.press({ key: 'stop-id-engine' })
    expect(stops).toEqual([])
    expect(await said(band)).toMatch(/Stop this agent\?/)
    expect(await said(pane)).not.toMatch(/Stop this agent\?/)
    // The question outlives the checks that withdraw one about something that has ended.
    await clock.advance(3000)
    expect(await said(band)).toMatch(/Stop this agent\?/)
    await band.press({ key: 'no-id-engine' })
    expect(await said(band)).not.toMatch(/Stop this agent\?/)
    await band.press({ key: 'stop-id-engine' })
    await band.press({ key: 'yes-id-engine' })
    expect(stops.map(e => e.task_id)).toEqual(['id-engine'])
    expect(await said(band)).not.toMatch(/Stop this agent\?/)
    await band.press({ key: 'tall' })
    // On the desktop they slide shut first.
    if (surface === 'desktop') await (band as any).advance(400)
    expect(await said(band)).not.toMatch(/Dev server/)
    // Opened in another chat: this one follows at its next poll.
    kept.isTall = true
    await clock.advance(11_000)
    expect(await said(band)).toMatch(/Dev server/)
    // Closed there, a question asked here goes with the rows and stays gone.
    await band.press({ key: 'stop-b1' })
    expect(await said(band)).toMatch(/Yes, stop it/)
    kept.isTall = false
    await clock.advance(11_000)
    kept.isTall = true
    await clock.advance(11_000)
    expect(await said(band)).toMatch(/Dev server/)
    expect(await said(band)).not.toMatch(/Yes, stop it/)
    await band.unmount()
    await pane.unmount()
  })

test('the rows under the line are few, trouble first, and the rest are counted', { timeoutMs: 30_000 }, async ($, on) => {
  const { clock } = await working($, on, { kept: { isTall: true } })
  await clock.advance(9 * MIN)
  for (let i = 0; i < 9; i++) await spawn($, `page ${i}`, { workflow: { runId: 'wf_9', agentIndex: 10 + i } })
  await clock.advance(2000)
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
  // Six rows, one of them the chat that waits, and the workflow on the line itself.
  expect((await names(band)).length).toBe(6)
  expect(await said(band)).toMatch(/Billing chat/)
  expect((await names(band)).slice(0, 2)).toEqual(['stop-wf_9', 'stop-id-engine'])
  expect(await said(band)).toMatch(/may be stuck/)
  expect(await said(band)).toMatch(/and 5 more in Timeline/)
  await band.unmount()
  const low = await $.ui.mount({ ...BAND, surface: 'terminal', props: { ...BAND.props, maxRows: 6 } })
  expect(await names(low)).toEqual(['stop-wf_9', 'stop-id-engine'])
  expect(await said(low)).toMatch(/Billing chat/)
  await low.unmount()
})

test('a chat that waits, and a row being asked about, keep their place among the few', async ($, on) => {
  const { clock } = await working($, on, { kept: { isTall: true }, chats: [CHAT, { ...CHAT, sessionId: 'local_w', title: 'Waiting chat', state: 'needs_input' }] })
  await $.tool.call({ tool: 'Bash', command: 'npm run dev', description: 'Dev server', run_in_background: true } as any)
  await clock.advance(11_000)
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await band.press({ key: 'stop-b1' })
  expect(await said(band)).toMatch(/Stop this program\?/)
  for (let i = 0; i < 9; i++) await spawn($, `page ${i}`, { workflow: { runId: 'wf_9', agentIndex: 10 + i } })
  await clock.advance(2000)
  for (const text of [/Stop this program\?/, /Waiting chat/, /needs you/, /and 6 more in Timeline/, /Busy chat/]) expect(await said(band)).toMatch(text)
  // Said once: by its row, or by the line when the rows are away.
  expect(await band.find({ key: 'asking' })).toBe(undefined)
  await band.press({ key: 'tall' })
  await band.unmount()
  // Always told on the line itself, shorter where it is narrow.
  for (const bodyColumns of [45, 60, 70, 80]) {
    const line = await $.ui.mount({ ...BAND, surface: 'desktop', props: { ...BAND.props, bodyColumns } })
    expect(await line.find({ key: 'asking' })).toBeDefined()
    await line.unmount()
  }
})

test('one thing alone is stopped from the line, and the question stays when the line turns to something else', async ($, on) => {
  const clock = engine(on, {}, [], { hasOthers: false })
  on('tool.call', () => ({ result: { stdout: '', backgroundTaskId: 'b1' } }))
  await start($)
  await $.tool.call({ tool: 'Bash', command: 'npm run dev', description: 'Dev server', run_in_background: true } as any)
  for (const surface of SURFACES) {
    const band = await $.ui.mount({ ...BAND, surface })
    expect(await said(band)).toMatch(/Dev server\nin the background/)
    expect(await band.find({ key: 'tall' })).toBe(undefined)
    await band.press({ key: 'stop-b1' })
    // The mod looks around every ten seconds; the question outlives that.
    await clock.advance(11_000)
    expect(await said(band)).toMatch(/Stop this program\?/)
    await band.press({ key: 'no-b1' })
    await band.unmount()
  }
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await band.press({ key: 'stop-b1' })
  await $.turn.start({ turnId: 't1', text: '' } as any)
  expect(await said(band)).toMatch(/Claude is working/)
  expect(await said(band)).toMatch(/Stop this program\?/)
  await band.unmount()
})

test('chats that finished are listed last, and one with no way there is only named', async ($, on) => {
  const chats = [{ ...CHAT, sessionId: 'local_u', title: 'Done chat', state: 'unread' }, CHAT, { ...CHAT, sessionId: 'local_n', title: 'Far chat', link: '' }]
  const { clock } = await working($, on, { kept: { isTall: true }, chats })
  await clock.advance(11_000)
  const band = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const text = await said(band)
  expect(text).toMatch(/Other chats/)
  expect(text).toMatch(/finished/)
  expect(await band.find({ key: 'line-chat-local_n' })).toBe(undefined)
  const links = (await band.findAll({ type: 'Button' })).map((x: any) => x.key ?? x.props.key).filter((k: string) => k?.startsWith('line-chat-'))
  expect(links).toEqual(['line-chat-local_c', 'line-chat-local_u'])
  await band.unmount()
})

test('other chats come last, behind a divider, and are not pushed out by what runs here', async ($, on) => {
  const { clock } = await working($, on, { kept: { isTall: true }, chats: [CHAT, { ...CHAT, sessionId: 'local_x', title: 'Third chat' }] })
  for (let i = 0; i < 12; i++) await spawn($, `page ${i}`, { workflow: { runId: 'wf_9', agentIndex: 10 + i } })
  await clock.advance(11_000)
  for (const surface of SURFACES) {
    const band = await $.ui.mount({ ...BAND, surface })
    const text = await said(band)
    expect(text).toMatch(/Busy chat/)
    expect(text).toMatch(/Third chat/)
    expect(text).toMatch(/and 9 more in Timeline/)
    const drawn = JSON.stringify(await band.drawn())
    const at = [/build-it/, /engine/, /more in Timeline/, /Other chats/, surface === 'terminal' ? /──/ : /"height":0\.05/, /Busy chat/].map(x => drawn.search(x))
    expect(at.every((x, i) => x > (at[i - 1] ?? -1))).toBe(true)
    await band.unmount()
  }
})

test('the line has a moving bar whenever Claude or an agent is at work, and none that claims a share it cannot know', async ($, on) => {
  const clock = engine(on, {}, [], { hasOthers: false })
  on('agent.spawn', (_: any, e: any) => ({ model: 'm', agentId: `id-${e.description}` }))
  await start($)
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const steps = async () => (await band.findAll({ type: 'Svg', in: 'moves-busy' } as any)).flatMap((x: any) => x.props.source.match(/<animate /g) ?? []).length
  // With nothing at work there is no such bar at all.
  expect(JSON.stringify(await band.drawn())).not.toMatch(/moves-busy/)
  await $.turn.start({ turnId: 't1', text: '' } as any)
  await clock.advance(1000)
  await band.advance(400)
  expect(await steps()).toBe(8)
  expect(JSON.stringify(await band.drawn())).toMatch(/thinking/)
  await spawn($, 'engine')
  await clock.advance(1000)
  expect(await steps()).toBe(8)
  expect(await said(band)).toMatch(/engine/)
  await band.unmount()
})

test('one agent of several that goes quiet is told on the line, and a chat that waits on the narrowest one', { timeoutMs: 30_000 }, async ($, on) => {
  const clock = engine(on, {}, [], {}, { list_sessions: () => JSON.stringify([{ ...CHAT, state: 'needs_input' }]) })
  on('agent.spawn', (_: any, e: any) => ({ model: 'm', agentId: `id-${e.description}` }))
  await start($)
  await spawn($, 'first')
  await clock.advance(5 * MIN)
  await spawn($, 'second')
  await clock.advance(11_000)
  for (const surface of SURFACES) {
    const band = await $.ui.mount({ ...BAND, surface })
    const text = await said(band) + JSON.stringify(await band.drawn())
    expect(text).toMatch(/2 agents working/)
    expect(text).toMatch(/1 gone quiet/)
    await band.unmount()
  }
  const thin = await $.ui.mount({ ...BAND, surface: 'desktop', props: { ...BAND.props, bodyColumns: 40 } })
  expect(await thin.find({ key: 'asking' })).toBeDefined()
  expect(await said(thin)).toMatch(/1 waiting/)
  await thin.unmount()
})

test('the top of the pane says how things stand, trouble first, and counts what runs', { timeoutMs: 30_000 }, async ($, on) => {
  const { clock } = await working($, on, { kept: { hasOthers: false } })
  await clock.advance(2000)
  for (const surface of SURFACES) {
    const pane = await $.ui.mount({ ...PANE, surface })
    expect(await said(pane)).toMatch(surface === 'terminal' ? /Working normally[^]*1 workflow  ·  1 agent/ : /Working normally[^]*1\nworkflow\n1\nagent/)
    await pane.unmount()
  }
  await clock.advance(4 * MIN)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await said(pane)).toMatch(/1 agent has gone quiet/)
  await clock.advance(20 * MIN)
  expect(await said(pane)).toMatch(/1 agent may be stuck: engine/)
  expect(await said(pane)).not.toMatch(/Working normally/)
  await pane.unmount()
})

test('trouble is never hidden by what goes well', { timeoutMs: 30_000 }, async ($, on) => {
  const { clock } = await working($, on, { kept: { hasOthers: false, isTall: true } })
  await spawn($, 'lone wolf')
  await clock.advance(16 * MIN)
  // The workflow's agent works on; the one beside it is silent.
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await said(band)).toMatch(/may be stuck/)
  expect(await names(band)).toContain('stop-wf_9')
  await band.unmount()
  // A narrow line has no room for a Stop, so the workflow's is in its row; with room for one line, there is only the line.
  const thin = await $.ui.mount({ ...BAND, surface: 'desktop', props: { ...BAND.props, bodyColumns: 50 } })
  expect(await names(thin)).toContain('stop-wf_9')
  await thin.unmount()
  const low = await $.ui.mount({ ...BAND, surface: 'terminal', props: { ...BAND.props, maxRows: 2 } })
  expect(await names(low)).toEqual(['stop-wf_9'])
  expect(await low.find({ key: 'tall' })).toBe(undefined)
  await low.unmount()
})

test('the alerts switch says and shows whether they are on', async ($, on) => {
  engine(on)
  await start($)
  for (const surface of SURFACES) {
    const pane = await $.ui.mount({ ...PANE, surface })
    expect((await pane.find({ key: 'alerts' }))?.text).toMatch(surface === 'terminal' ? /^Alerts on$/ : /^\u{1F514}\uFE0E  Alerts on$/u)
    await pane.press({ key: 'alerts' })
    expect((await pane.find({ key: 'alerts' }))?.text).toMatch(surface === 'terminal' ? /^Alerts silent$/ : /^\u{1F514}\uFE0E  Alerts silent$/u)
    await pane.press({ key: 'alerts' })
    expect((await pane.find({ key: 'alerts' }))?.text).toMatch(surface === 'terminal' ? /^Alerts off$/ : /^\u{1F515}\uFE0E  Alerts off$/u)
    await pane.press({ key: 'alerts' })
    await pane.unmount()
  }
})

test('between two phases the list holds on to the workflow itself', async ($, on) => {
  const { clock } = await working($, on, { kept: { isTall: true, hasOthers: false } })
  await clock.advance(11_000)
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await said(band)).not.toMatch(/1 agent done/)
  await $.turn.complete({ turnId: 'x', agentId: 'id-engine', reason: 'answer', answer: '' } as any)
  expect((await band.find({ key: 'tall' }))?.text).toBe('Less')
  expect(await said(band)).toMatch(/1 of 1 agent done/)
  expect((await band.findAll({ type: 'Button' })).filter((x: any) => (x.key ?? x.props.key) === 'stop-wf_9').length).toBe(1)
  await band.unmount()
})

test('with nothing to list there is no More, even when it was left open', async ($, on) => {
  engine(on, {}, [], { isTall: true, hasOthers: false })
  await start($)
  for (const surface of SURFACES) {
    const band = await $.ui.mount({ ...BAND, surface })
    expect(await band.find({ key: 'tall' })).toBe(undefined)
    expect(await band.find({ key: 'open' })).toBeDefined()
    await band.unmount()
  }
})

test('a question about something that has ended does not come back', async ($, on) => {
  const chats = [{ ...CHAT }]
  const { clock } = await working($, on, { chats })
  await clock.advance(11_000)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await pane.press({ key: 'stop-chat:local_c' })
  expect(await said(pane)).toMatch(/Stop what Claude is doing/)
  chats[0]!.state = 'unread'
  await clock.advance(45_000)
  chats[0]!.state = 'working'
  await clock.advance(45_000)
  expect(await pane.find({ key: 'stop-chat:local_c' })).toBeDefined()
  expect(await said(pane)).not.toMatch(/Stop what Claude is doing/)
  await pane.unmount()
})

test('on a crowded pane every Stop button and everything under it is still there', async ($, on) => {
  await working($, on)
  await $.turn.start({ turnId: 't1', text: '' } as any)
  const tools = ['Edit', 'Read', 'Bash', 'WebFetch']
  for (let i = 0; i < 30; i++) {
    await spawn($, `Rebuild the account settings page, part ${i}`, { workflow: { runId: 'wf_9', agentIndex: i } })
    void $.tool.call({ tool: tools[i % 4], file_path: '/src/pages/settings/account.tsx', tool_use_id: `u${i}`, agentId: `id-Rebuild the account settings page, part ${i}` } as any)
  }
  for (let i = 0; i < 30; i++) {
    await spawn($, `Finished ${i}`, { workflow: { runId: 'wf_9', agentIndex: 100 + i } })
    await $.turn.complete({ turnId: 'x', agentId: `id-Finished ${i}`, reason: 'answer', answer: '' } as any)
  }
  for (const surface of SURFACES) for (const bodyColumns of [40, 190]) {
    const pane = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns }, surface })
    const keys = (await pane.findAll({ type: 'Button' })).map((x: any) => x.key ?? x.props.key)
    expect(keys.filter((k: string) => k?.startsWith('stop-id-')).length).toBe(31)
    expect(keys.filter((k: string) => k?.startsWith('agent-id-Finished')).length).toBe(30)
    expect(keys).toContain('others')
    expect((await pane.findAll({ type: 'Client' })).filter((x: any) => x.props.module.includes('frames')).length).toBeLessThanOrEqual(26)
    await pane.unmount()
  }
})

for (const surface of SURFACES) test(`several crowded workflows with long names lose no Stop button, no question and no chat: ${surface}`, { timeoutMs: 30_000 }, async ($, on) => {
  const long = 'Rebuild the account settings page and everything that hangs off it, then verify it end to end'
  const chats = Array.from({ length: 12 }, (_, i) => ({ ...CHAT, sessionId: `local_x${i}`, title: `${long} ${i}` }))
  const { clock } = await working($, on, { chats })
  await $.turn.start({ turnId: 't1', text: '' } as any)
  for (let r = 0; r < 4; r++) {
    for (let i = 0; i < 45; i++) if (r === 0 || i < 14) await spawn($, `${long} over ${r}-${i}`, { workflow: { runId: `wf_c${r}`, agentIndex: 100 + i } })
    for (let i = 0; i < 45; i++) if (r === 0 || i < 14) await $.turn.complete({ turnId: 'x', agentId: `id-${long} over ${r}-${i}`, reason: 'answer', answer: '' } as any)
    for (let i = 0; i < 16; i++) {
      await spawn($, `${long} live ${r}-${i}`, { workflow: { runId: `wf_c${r}`, agentIndex: i } })
      void $.tool.call({ tool: 'Bash', command: 'x', description: long, tool_use_id: `u${r}-${i}`, agentId: `id-${long} live ${r}-${i}` } as any)
    }
  }
  await clock.advance(11_000)
  const pane = await $.ui.mount({ ...PANE, surface })
  const asked = `id-${long} live 3-15`
  await pane.press({ key: `stop-${asked}` })
  const keys = (await pane.findAll({ type: 'Button' })).map((x: any) => x.key ?? x.props.key)
  expect(keys.filter((k: string) => k?.startsWith('stop-id-')).length).toBe(65)
  expect(keys).toContain(`yes-${asked}`)
  expect(keys.filter((k: string) => k?.startsWith('chat-')).length).toBe(12)
  // The first group has many finished; the others still show theirs.
  for (let r = 1; r < 4; r++) expect(keys.filter((k: string) => k?.startsWith(`agent-id-${long} over ${r}-`)).length).toBe(12)
  expect(keys.filter((k: string) => k?.startsWith(`agent-id-${long} over 0-`)).length).toBe(40)
  // Every row on show has both its pictures, moving or still.
  if (surface !== 'terminal') {
    const pictures = (await pane.findAll({ type: 'Svg' })).length + (await pane.findAll({ type: 'Client' })).filter((x: any) => x.props.module.includes('frames')).length
    expect(pictures).toBeGreaterThanOrEqual(2 * (65 + 40))
  }
  await pane.press({ key: `no-${asked}` })
  await pane.unmount()
})

for (const surface of ['vscode', 'mobile'] as const) test(`where nothing can move, what runs still has its pictures and its time: ${surface}`, async ($, on) => {
  await working($, on)
  const empty = async (ui: any) => JSON.stringify(await ui.drawn()).split('"flexDirection":"column"},"children":[]}').length - 1
  const band = await $.ui.mount({ ...BAND, surface })
  expect(await empty(band)).toBe(0)
  expect((await band.findAll({ type: 'Svg' })).length).toBe(2)
  await band.unmount()
  const pane = await $.ui.mount({ ...PANE, surface })
  expect(await empty(pane)).toBe(0)
  const sizes = (await pane.findAll({ type: 'Svg' })).map((x: any) => `${x.props.width}x${x.props.height}`)
  expect(sizes).toContain('26x24')
  expect(sizes.filter((x: string) => x === '472x11').length).toBe(2)
  await pane.unmount()
})

const notice = (status: string, summary = '') => ({ ...ending, message: { type: 'user', role: 'user', content: `<task-notification><task-id>w1</task-id><status>${status}</status><summary>${summary}</summary></task-notification>` } })
const again = { tool: 'Workflow', resumeFromRunId: 'wf_9', script: `export const meta = { name: 'build-it', description: '', phases: [{ title: 'Build' }] }` }

test('a workflow taken up again leaves its old failure behind', async ($, on) => {
  await working($, on)
  await $.session.append(notice('failed', 'Workflow failed: schema error') as any)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await pane.press({ key: 'open-wf_9' })
  expect(await said(pane)).toMatch(/schema error/)
  await $.tool.call(again as any)
  expect(await pane.find({ key: 'stop-wf_9' })).toBeDefined()
  expect(await said(pane)).not.toMatch(/schema error/)
  await $.session.append(notice('completed') as any)
  expect(await said(pane)).not.toMatch(/schema error/)
  await pane.unmount()
})

test('an agent that was stopped, then woken and finished, is not said to be stopped', async ($, on) => {
  await working($, on)
  await spawn($, 'solo', { background: true })
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await pane.press({ key: 'stop-id-solo' })
  await pane.press({ key: 'yes-id-solo' })
  await pane.press({ key: 'agent-id-solo' })
  expect(await said(pane)).toMatch(/You stopped it/)
  await pane.press({ key: 'agent-id-solo' })
  await spawn($, 'solo', { background: true, resume: { agentId: 'id-solo' } })
  await $.turn.complete({ turnId: 'x', agentId: 'id-solo', reason: 'answer', answer: 'fine' } as any)
  await pane.press({ key: 'agent-id-solo' })
  expect(await said(pane)).not.toMatch(/You stopped it/)
  await pane.unmount()
})

test('stopping a workflow that died with the app does not call it finished', async ($, on) => {
  const told: string[] = []
  const toasts: string[] = []
  const clock = engine(on, {
    'C:/u/.claude/projects/p/s1.jsonl': { at: T, text: JSON.stringify({ type: 'user', timestamp: new Date(T - 20 * MIN).toISOString(), toolUseResult: { status: 'async_launched', taskId: 'w7', runId: 'wf_1', workflowName: 'check' } }) },
    [`${RUN}/journal.jsonl`]: { at: T, text: JSON.stringify({ type: 'started', key: 'a', agentId: 'a1', label: 'find', phase: 'Find' }) },
    [`${RUN}/agent-a1.meta.json`]: { at: T - 5 * MIN }, [`${RUN}/agent-a1.jsonl`]: { at: T, text: '' },
  })
  on('ui.notify', (_: any, e: any) => { told.push(e.title); return { value: { isSent: true, channel: 'client' } } })
  on('ui.toast', (_: any, e: any) => { toasts.push(e.text); return { value: undefined } })
  on('tool.call', () => ({ result: 'No task found with ID: w7', text: 'No task found with ID: w7', isError: true }))
  await start($)
  await clock.advance(11_000)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await pane.press({ key: 'stop-wf_1' })
  await pane.press({ key: 'yes-wf_1' })
  await clock.advance(3000)
  expect(told).toEqual([])
  expect(toasts).toEqual(['Workflow had already ended.'])
  expect(await said(pane)).toMatch(/stopped/)
  await pane.unmount()
})

test('a real ending replaces the guess that a workflow was over, and is told', async ($, on) => {
  on('classic.Stop', () => ({}))
  const { clock, told } = await working($, on)
  await clock.advance(20_000)
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [] } as any)
  await clock.advance(2000)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await pane.press({ key: 'open-wf_9' })
  expect(await said(pane)).toMatch(/It ended without saying how/)
  expect(told).toEqual([])
  await $.session.append(notice('failed', 'x is not defined') as any)
  await clock.advance(2000)
  expect(await said(pane)).toMatch(/x is not defined/)
  expect(await said(pane)).not.toMatch(/It ended without saying how/)
  expect(told.length).toBe(1)
  await pane.unmount()
})

test('a workflow taken up again before the mod loads is found, by name, at work and with its Stop', async ($, on) => {
  const launch = (taskId: string, at: number) => JSON.stringify({ type: 'user', timestamp: new Date(at).toISOString(), toolUseResult: { status: 'async_launched', taskId, runId: 'wf_1', workflowName: 'check' } })
  const clock = engine(on, {
    'C:/u/.claude/projects/p/s1.jsonl': { at: T, text: [launch('w1', T - 60 * MIN), launch('w2', T - 5 * MIN - 1000)].join('\n') },
    [`${HOME}/workflows/wf_1.json`]: { at: T - 30 * MIN, text: JSON.stringify({ status: 'killed', startTime: T - 60 * MIN, durationMs: 30 * MIN, workflowName: 'check', phases: [{ title: 'Find' }] }) },
    [`${HOME}/workflows/scripts/check-wf_1.js`]: { at: T, text: `export const meta = { name: 'check', description: 'd', phases: [{ title: 'Find' }] }` },
    [`${RUN}/journal.jsonl`]: { at: T, text: JSON.stringify({ type: 'started', key: 'a', agentId: 'a1', label: 'find', phase: 'Find' }) },
    [`${RUN}/agent-a1.meta.json`]: { at: T - 5 * MIN }, [`${RUN}/agent-a1.jsonl`]: { at: T, text: '' },
  })
  await start($)
  await clock.advance(11_000)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await said(pane)).toMatch(/Working normally[^]*1\nworkflow\n1\nagent\n/)
  expect(await said(pane)).toMatch(/check/)
  expect(await pane.find({ key: 'stop-wf_1' })).toBeDefined()
  await pane.unmount()
})

test('an agent found at load, outside any workflow, has the tokens it used before', async ($, on) => {
  const reply = { type: 'assistant', timestamp: new Date(T - 9000).toISOString(), message: { id: 'm', model: 'claude-opus-5-6', usage: { input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 900_000, cache_creation_input_tokens: 0 }, content: [] } }
  const clock = engine(on, { [`${HOME}/subagents/agent-p1.jsonl`]: { at: T, text: `${JSON.stringify(reply)}\n` } }, [], {
    agents: [{ id: 'p1', description: 'big job', type: 'x', status: 'running', startTime: T - 30 * MIN, cost: { usd: 5 } }],
  })
  await start($)
  await clock.advance(21_000)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await pane.press({ key: 'agent-p1' })
  expect(await said(pane)).toMatch(/90[12]k tokens · ~\$5/)
  await pane.unmount()
})

test('a failure in colour does not blank the pane', async ($, on) => {
  const text = [
    { type: 'assistant', timestamp: new Date(T - 9000).toISOString(), message: { id: 'm', model: 'claude-opus-5-6', content: [{ type: 'tool_use', id: 'c1', name: 'Bash', input: { command: 'npm test' } }] } },
    { type: 'user', timestamp: new Date(T).toISOString(), message: { content: [{ type: 'tool_result', tool_use_id: 'c1', is_error: true, content: 'Exit code 1 \x1b[31mFAIL\x1b[39m' }] } },
  ].map(x => JSON.stringify(x)).join('\n') + '\n'
  const clock = engine(on, {
    [`${RUN}/journal.jsonl`]: { at: T, text: JSON.stringify({ type: 'started', key: 'a', agentId: 'a1', label: '\x1b[1mfind', phase: 'Find' }) },
    [`${RUN}/agent-a1.meta.json`]: { at: T - 5 * MIN, text: '{}' }, [`${RUN}/agent-a1.jsonl`]: { at: T, text },
  })
  await start($)
  await clock.advance(11_000)
  for (const surface of SURFACES) {
    const pane = await $.ui.mount({ ...PANE, surface })
    await pane.press({ key: 'agent-a1' })
    expect(await said(pane)).toMatch(/Exit code 1 FAIL/)
    await pane.press({ key: 'agent-a1' })
    await pane.unmount()
  }
})

test('outside the desktop app it does not claim to know the other chats', async ($, on) => {
  const clock = engine(on, {}, [], {}, { list_sessions: () => 'no such server' })
  await start($)
  await clock.advance(11_000)
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await said(pane)).toMatch(/Other chats show only in the Claude desktop app/)
  expect(await said(pane)).not.toMatch(/No other chat is working/)
  await pane.unmount()
})

test('a tool call passes through untouched', async ($, on) => {
  engine(on)
  on('tool.call', () => ({ result: { stdout: 'hi' } }))
  await start($)
  const ran = await $.tool.call({ tool: 'Bash', command: 'echo hi' })
  expect((ran as any).result).toEqual({ stdout: 'hi' })
})

/** An agent of the workflow asks for something, as the engine tells of it. */
const asksOk = async ($: any, agentId: string | undefined, id: string) => {
  const call = $.tool.call({ tool: 'Bash', command: 'ask first', description: 'Delete the old menu', tool_use_id: id, ...(agentId ? { agentId } : {}) })
  await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' })
  await $.classic.PermissionRequest({ hook_event_name: 'PermissionRequest', session_id: 's', transcript_path: '', cwd: '/', tool_name: 'Bash', tool_input: { command: 'ask first', description: 'Delete the old menu' }, ...(agentId ? { agent_id: agentId } : {}) })
  return call
}

test('the agent that waits for approval is named, everywhere, until it may go on', { timeoutMs: 30_000 }, async ($, on) => {
  let answer = (_: unknown) => {}
  const gate = { isOpen: false }
  const { clock, sounds, told } = await working($, on, { gate, held: new Promise(r => { answer = r }) })
  await spawn($, 'reader', { workflow: { runId: 'wf_9', agentIndex: 2 } })
  const call = asksOk($, 'id-reader', 't1')
  await clock.advance(1000)
  for (const surface of SURFACES) {
    const band = await $.ui.mount({ ...BAND, surface })
    expect(await said(band)).toMatch(/reader needs your OK/)
    await band.unmount()
    const pane = await $.ui.mount({ ...PANE, surface })
    const words = await said(pane)
    for (const text of [/reader needs your OK/, /to run a command: Delete the old menu/, /Needs your OK/]) expect(words).toMatch(text)
    await pane.unmount()
  }
  // One sound, however long it waits, and it is never called stuck for that.
  expect(sounds).toEqual([])
  for (let i = 0; i < 30; i++) await clock.advance(i < 5 ? 1000 : 30_000)
  expect(sounds).toEqual(['sounds/needs-you.wav'])
  expect(told.filter(x => /reader/.test(x))).toEqual([])
  await $.session.state({ status: 'busy' })
  gate.isOpen = true
  await $.tool.run({ tool: 'Bash', command: 'ask first', tool_use_id: 't1', agentId: 'id-reader' } as any)
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await said(band)).not.toMatch(/needs your OK/)
  answer({ result: { stdout: '' } })
  await call
  await band.unmount()
})

test('of two calls that look the same, the one that was asked about keeps the mark', async ($, on) => {
  const gate = { isOpen: false }
  const waits: Record<string, (_: unknown) => void> = {}
  const held = new Promise(r => { waits.far = r })
  const { clock } = await working($, on, { gate, held })
  await spawn($, 'reader', { workflow: { runId: 'wf_9', agentIndex: 2 } })
  const grep = (id: string, path?: string) => $.tool.call({ tool: 'Grep', pattern: 'ask first', ...(path ? { path } : {}), tool_use_id: id, agentId: 'id-reader' } as never)
  const far = grep('far', '/elsewhere')
  const near = grep('near')
  await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' })
  await $.classic.PermissionRequest({ hook_event_name: 'PermissionRequest', session_id: 's', transcript_path: '', cwd: '/', tool_name: 'Grep', tool_input: { pattern: 'ask first', path: '/elsewhere' }, agent_id: 'id-reader' } as never)
  await clock.advance(1000)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await said(pane)).toMatch(/reader needs your OK/)
  gate.isOpen = true
  // Only the one that was asked about may go on: the mark goes with it, not with the other.
  await $.tool.run({ tool: 'Grep', pattern: 'ask first', tool_use_id: 'near', agentId: 'id-reader' } as never)
  expect(await said(pane)).toMatch(/reader needs your OK/)
  await $.tool.run({ tool: 'Grep', pattern: 'ask first', path: '/elsewhere', tool_use_id: 'far', agentId: 'id-reader' } as never)
  expect(await said(pane)).not.toMatch(/needs your OK/)
  waits.far!({ result: {} })
  await Promise.all([far, near])
  await pane.unmount()
})

test('an old question that is slow to be recalled makes no sound, a new one does', async ($, on) => {
  const kept: Record<string, any> = { 'chat:local_me': { v: 1, at: T, appId: 'local_me', runs: [], agents: 0, stuck: 0, asks: true, left: true, since: 7 } }
  const sounds: string[] = []
  let tell = () => {}
  const slow = new Promise<void>(r => { tell = r })
  on('audio.play', () => { sounds.push('sound'); return { value: undefined } })
  on('session.state', (_: any, e: any) => ({ status: e.status }))
  const clock = engine(on, {}, [], kept, { get_session: () => slow.then(() => JSON.stringify({ sessionId: 'local_me', title: 'Me' })) })
  const started = start($)
  await clock.advance(3000)
  tell()
  await started
  await clock.advance(9000)
  expect(kept['chat:local_me'].asks).toBe(true)
  expect(sounds).toEqual([])
  await $.session.state({ status: 'waiting', waitingFor: 'input needed' })
  await clock.advance(4000)
  expect(sounds).toEqual(['sound'])
})

test('only what waits for the person says so: a long name is cut for it in a terminal, and a quiet agent keeps its own', async ($, on) => {
  let answer = (_: unknown) => {}
  const { clock } = await working($, on, { held: new Promise(r => { answer = r }) })
  const name = 'Review of the whole checkout flow and every page that leads to it'
  await $.tool.call({ tool: 'TaskStop', task_id: 'w1' } as never)
  await spawn($, name, {})
  const narrow = { ...BAND, props: { ...BAND.props, bodyColumns: 60 } }
  await clock.advance(7 * MIN)
  const quiet = await $.ui.mount({ ...narrow, surface: 'desktop' })
  expect(await said(quiet)).not.toMatch(/Needs you/)
  await quiet.unmount()
  const call = asksOk($, `id-${name}`, 't1')
  await clock.advance(1000)
  const app = await $.ui.mount({ ...narrow, surface: 'desktop' })
  expect(await said(app)).toMatch(/Needs you/)
  await app.unmount()
  const terminal = await $.ui.mount({ ...narrow, surface: 'terminal' })
  expect((await said(terminal)).split('\n')).toContain(' needs your OK')
  answer({ result: {} })
  await call
  await terminal.unmount()
})

test('a no takes the mark away too, and Claude itself asking says so', async ($, on) => {
  let answer = (_: unknown) => {}
  const { clock, sounds } = await working($, on, { held: new Promise(r => { answer = r }) })
  const call = asksOk($, undefined, 't1')
  await clock.advance(1000)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await said(pane)).toMatch(/Claude needs your OK/)
  answer({ deny: 'not this one' })
  await call
  await $.session.state({ status: 'busy' })
  expect(await said(pane)).not.toMatch(/needs your OK/)
  await clock.advance(5000)
  // Answered at once: no sound.
  expect(sounds).toEqual([])
  await pane.unmount()
})

test('silent or off, alerts make no sound; turned on again they let themselves be heard', async ($, on) => {
  const { clock, sounds, toasts } = await working($, on, { kept: { hasSound: false }, chats: [CHAT] })
  await $.session.state({ status: 'waiting', waitingFor: 'input needed' })
  await clock.advance(6000)
  expect(sounds).toEqual([])
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await pane.press({ key: 'alerts' })
  expect(sounds).toEqual([])
  await pane.press({ key: 'alerts' })
  await clock.advance(10)
  expect(sounds).toEqual(['sounds/needs-you.wav'])
  expect(toasts.at(-1)).toBe('Alerts are on.')
  await pane.unmount()
})

test('another chat that comes to need the person is heard here, the one on the screen', async ($, on) => {
  const kept: Record<string, unknown> = {}
  const { clock, sounds, toasts } = await working($, on, { kept, chats: [CHAT] })
  await clock.advance(6000)
  expect(sounds).toEqual([])
  kept['chat:local_c'] = { v: 1, appId: 'local_c', runs: [], agents: 1, stuck: 0, asks: true, at: T + 8000 }
  await clock.advance(12_000)
  expect(toasts).toEqual(['Busy chat needs you'])
  expect(sounds).toEqual(['sounds/needs-you.wav'])
})
