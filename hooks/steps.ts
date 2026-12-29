// What an agent did last and how it stands, out of the tail of its own file. No `$` here, so tests can hold it.
import type { Step } from '../types'
import { brief, noteOf, str, textOf } from './core'

export type End = { state: 'running' | 'done' | 'failed' | 'stopped' | 'unknown'; why: string }

/** Calls that hand an agent's answer in: its last act. */
const FINAL = new Set(['StructuredOutput', 'SubagentHandback'])
export const STEPS_KEPT = 12

type Block = { type?: unknown; id?: unknown; name?: unknown; input?: unknown; tool_use_id?: unknown; content?: unknown; is_error?: unknown }

export const parseSteps = (text: string, max = STEPS_KEPT): { steps: Step[]; end: End } => {
  const open = new Map<string, Step>()
  let steps: Step[] = []
  let end: End = { state: 'unknown', why: '' }
  for (const line of text.split('\n')) {
    const isUser = line.includes('"type":"user"')
    if (line[0] !== '{' || line.startsWith('{"type":"api-request') || (!isUser && !line.includes('"type":"assistant"'))) continue
    let row: any
    try {
      row = JSON.parse(line)
    } catch {
      continue // The first line, cut by the tail, or the last, half written.
    }
    if ((row?.type !== 'user' && row?.type !== 'assistant') || !row.message) continue
    const at = Date.parse(row.timestamp) || 0
    const content: unknown = row.message.content
    const blocks: Block[] = Array.isArray(content) ? content.filter(Boolean) : []
    if (row.type === 'assistant') {
      if (row.isApiErrorMessage) {
        end = { state: 'failed', why: brief(textOf(content)) }
        continue
      }
      const uses = blocks.filter(b => b.type === 'tool_use')
      for (const u of uses) {
        const step: Step = { id: str(u.id), tool: str(u.name), note: noteOf(u.input), at, ms: null, isOk: null, why: '' }
        open.set(step.id, step)
        steps.push(step)
      }
      if (steps.length > max * 4) steps = steps.slice(-max)
      end = { state: uses.length === 0 && row.message.stop_reason === 'end_turn' ? 'done' : 'running', why: '' }
      continue
    }
    if (row.isMeta) continue
    const results = blocks.filter(b => b.type === 'tool_result')
    let isFinal = false
    for (const b of results) {
      const step = open.get(str(b.tool_use_id))
      if (!step) continue // Its call lies before the tail.
      open.delete(step.id)
      step.ms = Math.max(0, at - step.at)
      step.isOk = b.is_error !== true
      if (!step.isOk) step.why = brief(textOf(b.content))
      else if (FINAL.has(step.tool)) isFinal = true
    }
    const said = results.length > 0 ? '' : textOf(content)
    end = said.startsWith('[Request interrupted by user')
      ? { state: 'stopped', why: row.interruptedBySystem ? 'Interrupted by the app' : 'Interrupted' }
      : { state: isFinal ? 'done' : 'running', why: '' }
  }
  return { steps: steps.slice(-max), end }
}
