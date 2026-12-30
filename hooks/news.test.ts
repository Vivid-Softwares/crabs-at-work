import { describe, expect, test } from 'claude-code/testing'

import type { Board, Main, OtherChat } from '../types'
import { EMPTY, MINUTE, endAgent, endById, heard, paceOf, startAgent, upsertRun } from './core'
import { aboutOf, chatNewsOf, leftOf, newsOf, ringOf, type Rung } from './news'

const T = 1_798_490_000_000
const run = (phases: string[]) => upsertRun(EMPTY, { id: 'r', name: 'build-it', phases, startedAt: T })
const add = (b: Board, id: string, phase: string, at: number) => startAgent(b, { id, name: id, runId: 'r', phase, at, isHeard: true })

describe('alerts', () => {
  test('what is so at the first look is no news', () => {
    const b = add(run([]), 'a', '', T)
    expect(newsOf(null, b, T + 20 * MINUTE).news).toEqual([])
  })
  test('an agent gone silent is told once, and again after it came back and went silent again', () => {
    let b = add(run([]), 'a', '', T)
    let seen = newsOf(null, b, T).seen
    const told: string[] = []
    const until = (from: number, to: number) => {
      for (let m = from; m <= to; m += 0.5) {
        const x = newsOf(seen, b, T + m * MINUTE)
        seen = x.seen
        told.push(...x.news.map(n => `${n.title} | ${n.text}`))
      }
    }
    until(0, 12)
    expect(told).toEqual(['a may be stuck | No sign of life for 8m, in build-it.'])
    b = heard(b, 'a', T + 12 * MINUTE)
    until(12, 25)
    expect(told.length).toBe(2)
  })
  test('a computer back from sleep does not call everything stuck at once', () => {
    const b = add(run([]), 'a', '', T)
    const { seen } = newsOf(null, b, T)
    const woke = newsOf(seen, b, T + 60 * MINUTE)
    expect(woke.news).toEqual([])
    // Still silent once it has had time to be heard: then it is told.
    let next = woke
    for (let s = 1; s <= 130; s++) {
      next = newsOf(next.seen, b, T + 60 * MINUTE + s * 1000)
      if (next.news.length) break
    }
    expect(next.news[0]?.kind).toBe('stuck')
  })
  test('a workflow that ends well or fails is told, one the person stopped is not', () => {
    const b = add(run([]), 'a', '', T)
    const { seen } = newsOf(null, b, T)
    const at = T + 30_000
    expect(newsOf(seen, endById(b, 'r', 'done', at), at).news).toEqual([{ kind: 'done', title: 'build-it finished', text: '1 agent, 0:30.' }])
    expect(newsOf(seen, endById(b, 'r', 'failed', at), at).news[0]?.title).toBe('build-it failed')
    expect(newsOf(seen, endById(b, 'r', 'stopped', at), at).news).toEqual([])
    expect(newsOf(seen, endById(b, 'r', 'done', at), at).took).toEqual([30_000])
  })
  test('another chat is told when it comes to need the person, not on the first look or again', () => {
    const chat = (state: string, stuck = 0): OtherChat => ({
      id: 'x', title: 'Billing', state, link: '', work: { v: 1, at: T, appId: 'x', runs: [], agents: 1, stuck },
    })
    expect(chatNewsOf(null, [chat('needs_input')])).toEqual([])
    expect(chatNewsOf([], [chat('needs_input')])).toEqual(['Billing needs you'])
    expect(chatNewsOf([chat('needs_input')], [chat('needs_input')])).toEqual([])
    expect(chatNewsOf([chat('working')], [chat('working', 2)])).toEqual(['Billing: 2 agents may be stuck'])
  })
  test('one question is told of once, however often the app forgets it and thinks of it again', () => {
    const told = new Set<string>()
    const chat = (state: string, since: number): OtherChat => ({ id: 'x', title: 'Billing', state, link: '', work: { v: 1, at: T, appId: 'x', runs: [], agents: 0, stuck: 0, asks: true, since } })
    expect(chatNewsOf([], [chat('needs_input', 5)], told)).toEqual(['Billing needs you'])
    expect(chatNewsOf([chat('needs_input', 5)], [], told)).toEqual([])
    expect(chatNewsOf([], [chat('needs_input', 5)], told)).toEqual([])
    expect(chatNewsOf([], [chat('needs_input', 9)], told)).toEqual(['Billing needs you'])
    // Answered, and asking the next thing, before anyone looked again.
    expect(chatNewsOf([chat('needs_input', 5)], [chat('needs_input', 12)], told)).toEqual(['Billing needs you'])
    expect(chatNewsOf([chat('needs_input', 5)], [chat('needs_input', 5)])).toEqual([])
  })
})

describe('the sound', () => {
  /** How the chat stands at each second; the seconds at which there is a sound. */
  const heardAt = (stands: Partial<Main>[]): number[] => {
    let rung: Rung | null = null
    let rangAt = 0
    return stands.flatMap((main, i) => {
      const x = ringOf(rung, { ...EMPTY, main: { ...EMPTY.main, ...main } }, T + i * 1000, rangAt)
      rung = x.rung
      if (x.isDue) rangAt = T + i * 1000
      return x.isDue ? [i] : []
    })
  }
  const ask = (id: string) => ({ id, tool: 'Bash', note: '', at: T, asksAt: T })
  const wait = (...ids: string[]): Partial<Main> => ({ isWorking: true, waitingFor: 'permission prompt', open: ids.map(ask) })
  test('comes once for each thing asked, and not for what was there at the first look', () => {
    expect(heardAt([{}, ...Array(15).fill(wait('a')), ...Array(9).fill(wait('a', 'b')), wait('a')])).toEqual([3, 18])
    expect(heardAt([wait('a'), wait('a'), wait('a'), wait('a')])).toEqual([])
  })
  test('comes once for several asked at about the same time, however many', () => {
    const more = ['a', 'b', 'c', 'd', 'e']
    expect(heardAt([{}, ...more.map((_, i) => wait(...more.slice(0, i + 1))), ...Array(30).fill(wait(...more))])).toEqual([3])
  })
  test('for what is asked soon after an answer it waits a little, and still comes', () => {
    expect(heardAt([{}, wait('a'), wait('a'), wait('a'), {}, ...Array(30).fill(wait('b'))])).toEqual([3, 13])
  })
  test('does not come for what was answered at once, nor for a menu the person opened', () => {
    expect(heardAt([{}, wait('a'), {}, {}, {}])).toEqual([])
    expect(heardAt([{}, ...Array(5).fill({ waitingFor: 'dialog open' })])).toEqual([])
  })
  test('comes when a reply that asks something is over, and not again while a finished task has Claude at work', () => {
    const left = { asks: true }
    expect(heardAt([{}, { ...left, isWorking: true }, { ...left, isWorking: true }, { ...left, isWorking: true }, left, left, { ...left, isWorking: true }, left, left, {}, ...Array(8).fill(left)])).toEqual([4, 14])
  })
  test('an approval Claude settles by itself has none', () => {
    expect(heardAt([{}, ...Array(5).fill({ isWorking: true, open: [ask('a')] })])).toEqual([])
  })
})

describe('time left', () => {
  const pace = Array(5).fill(10 * MINUTE)
  const left = (b: Board, m: number, p: number[] = pace) => {
    const ms = leftOf(b.runs[0]!, b.agents, p, T + m * MINUTE)
    return ms === null ? null : ms / MINUTE
  }
  test('with nothing to go by there is no guess', () => expect(left(add(run(['A']), 'a', 'A', T), 1, [])).toBe(null))
  test('earlier runs give the first guess, phases still to come included', () => expect(left(add(run(['A', 'B']), 'a', 'A', T), 2)).toBe(18))
  test('agents side by side count once, by the one with most to do', () => {
    expect(left(add(add(run(['A']), 'a', 'A', T), 'b', 'A', T + 2 * MINUTE), 4)).toBe(8)
  })
  test("the run's own agents count for more than earlier runs", () => {
    let b = add(add(run(['A', 'B']), 'a', 'A', T), 'b', 'B', T + 4 * MINUTE)
    b = endAgent(b, 'a', 'done', T + 4 * MINUTE)
    expect(left(b, 5)).toBe(3)
  })
  test('past its usual time it still needs some, and stuck there is no guess', () => {
    const b = heard(add(run(['A']), 'a', 'A', T), 'a', T + 19 * MINUTE)
    expect(left(b, 20)).toBe(8)
    expect(left(b, 40)).toBe(null)
  })
  test('said roughly', () => {
    expect([0.4, 3.4, 13, 58, 100].map(m => aboutOf(m * MINUTE))).toEqual(['under 1m', 'about 3m', 'about 15m', 'about 1h', 'about 1h 45m'])
  })
  test('the usual time is read off the files of a finished run', () => {
    const f = (name: string, mtimeMs: number) => ({ name, mtimeMs })
    expect(paceOf([f('agent-a.meta.json', T), f('agent-a.jsonl', T + MINUTE), f('agent-b.meta.json', T), f('journal.jsonl', T)])).toEqual([MINUTE])
  })
})
