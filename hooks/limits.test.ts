import { expect, test } from 'claude-code/testing'

import { fillFrom, isKept, isTold, joinLimits, limitNewsOf, limitsFrom, metersOf, nearlyOut, stillTold, untilOf } from './limits'

const T = 1_798_490_000_000
const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const iso = (at: number) => new Date(at).toISOString()
const five = (percent: number, resetsAt = T + 2 * HOUR) => ({ kind: 'five_hour', percent, resetsAt })

test('figures are read to the whole percent and minute, the shortest limit first, and nonsense is left out', () => {
  const read = limitsFrom([
    { kind: 'seven_day_opus', percentUsed: 5 }, { kind: 'seven_day', percentUsed: 99.9, resetsAt: iso(T + DAY + 12_345) },
    { kind: 'five_hour', percentUsed: 41.7, resetsAt: 'soon' }, { kind: 'five_hour' }, null, { percentUsed: 4 }, { kind: 'x', percentUsed: NaN },
  ])
  expect(read.map(l => [l.kind, l.percent])).toEqual([['five_hour', 41], ['seven_day', 99], ['seven_day_opus', 5]])
  expect(read[0]!.resetsAt).toBe(0)
  expect(read[1]!.resetsAt % MIN).toBe(0)
  for (const x of [undefined, null, 'x', {}]) expect(limitsFrom(x)).toEqual([])
  expect(metersOf(null, read, T).map(m => m.label)).toEqual(['5-hour limit', 'Weekly limit', 'Seven day opus'])
})

test('a chat Claude has not answered in has no meter', () => {
  expect(fillFrom({ window: 200_000 })).toBe(null)
  expect(fillFrom(undefined)).toBe(null)
  expect(fillFrom({ tokens: 50_000, window: 200_000, percent: 25 })).toEqual({ tokens: 50_000, window: 200_000, percent: 25 })
})

test('a limit whose time is up has started again', () => {
  const [m] = metersOf(null, [five(97, T - MIN)], T)
  expect([m!.percent, m!.note, m!.tone]).toEqual([0, 'has reset', 'suggestion'])
  expect(nearlyOut([five(97, T - MIN)], T)).toEqual([])
  expect(nearlyOut([five(89)], T)).toEqual([])
  expect(nearlyOut([five(91), { ...five(97), kind: 'seven_day' }], T)).toEqual(['Weekly limit 97% used, resets in 2h', 'Weekly limit 97%', 'Weekly 97%'])
  expect(limitNewsOf({}, [five(97, T - MIN)], T).news).toEqual([])
})

test('the colours warn, and a full chat is never red', () => {
  const tone = (percent: number) => metersOf(null, [five(percent)], T)[0]!.tone
  expect([74, 75, 89, 90, 100].map(tone)).toEqual(['suggestion', 'warning', 'warning', 'error', 'error'])
  expect(metersOf({ tokens: 99, window: 100, percent: 99 }, [], T)[0]!.tone).toBe('warning')
})

test('the time left is said roughly', () => {
  expect([20_000, 5 * MIN, 2 * HOUR + 10 * MIN, DAY, 3 * DAY + 4 * HOUR + 50 * MIN].map(untilOf)).toEqual(['in under 1m', 'in 5m', 'in 2h 10m', 'in 1d', 'in 3d 4h'])
})

test('each step is told once for each window', () => {
  const go = (told: any, ...limits: any[]) => limitNewsOf(told, limits, T)
  const first = go({}, five(83))
  expect(first.news.map(n => [n.title, n.key])).toEqual([['5-hour limit 83% used', 'limit-five_hour']])
  // Its end is given a few minutes off: still the same one.
  expect(go(first.told, five(90, T + 2 * HOUR + 4 * MIN)).news).toEqual([])
  const second = go(first.told, five(96))
  expect(second.news.length).toBe(1)
  expect(go(second.told, five(100)).news).toEqual([])
  // The next window begins again.
  const next = go(second.told, five(12, T + 7 * HOUR))
  expect(next).toEqual({ told: {}, news: [] })
  expect(go(second.told, five(85, T + 7 * HOUR)).news.length).toBe(1)
  // A chat that waited since the window before says nothing of this one.
  expect(go(first.told, five(40, T - MIN))).toEqual({ told: first.told, news: [] })
  // Straight past both is told once.
  expect(go({}, five(98)).news.length).toBe(1)
  // Without an end to go by it falls back first.
  const spent = { kind: 'spend_limit', percent: 85, resetsAt: 0 }
  const told = go({}, spent).told
  expect(go(told, { ...spent, percent: 79 }).told).toEqual(told)
  expect(go(go(told, { ...spent, percent: 10 }).told, spent).news.length).toBe(1)
})

test('figures passed on late do not take the place of newer ones', () => {
  const join = (kept: any[], own: any[], isNew = true) => joinLimits(kept, own, T, isNew).map(l => l.percent)
  // A chat that waited for two hours passes on what it was told before.
  expect(join([five(92)], [five(40)])).toEqual([92])
  expect(join([five(40)], [five(92, T + 2 * HOUR + MIN)])).toEqual([92])
  // The window before this one, and the one after.
  expect(join([five(30)], [five(95, T - HOUR)])).toEqual([30])
  expect(join([five(95, T - HOUR)], [five(3)])).toEqual([3])
  // Both still run, so it is another account's.
  expect(join([five(60, T + 4 * HOUR)], [five(5)])).toEqual([5])
  // Without an end only a change counts.
  const spent = (percent: number) => ({ kind: 'spend_limit', percent, resetsAt: 0 })
  expect([join([spent(50)], [spent(20)], false), join([spent(50)], [spent(20)])]).toEqual([[50], [20]])
  expect(joinLimits([five(5)], [{ ...five(7), kind: 'seven_day' }], T, true).map(l => l.kind)).toEqual(['five_hour', 'seven_day'])
})

test('what another chat kept is checked, and forgotten a day after it ran out', () => {
  expect(isKept({ v: 1, at: T, limits: [five(5)] })).toBe(true)
  for (const x of [null, 1, {}, { v: 2, at: T, limits: [] }, { v: 1, at: T, limits: [{}] }, { v: 1, at: T, limits: [null] }]) expect(isKept(x)).toBe(false)
  expect(isTold({})).toBe(true)
  for (const x of [null, [], { a: 1 }, { a: null }]) expect(isTold(x)).toBe(false)
  expect(stillTold({ v: 1, at: T, limits: [five(5, T - 2 * DAY), five(6, T - HOUR), five(7, 0)] }, T).map(l => l.percent)).toEqual([6, 7])
  expect(stillTold({ v: 1, at: T - 2 * DAY, limits: [five(7, 0)] }, T)).toEqual([])
})
