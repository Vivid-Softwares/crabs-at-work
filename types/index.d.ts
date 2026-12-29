/** How a run, an agent or a task stands. */
export type Status = 'running' | 'done' | 'failed' | 'stopped'

/** A stretch of activity, from and to in milliseconds. */
export type Beat = [number, number]

export type OpenTool = { id: string; tool: string; note: string; at: number }

export type Agent = {
  id: string
  name: string
  /** The workflow run it belongs to; '' for an agent the Agent tool started. */
  runId: string
  phase: string
  status: Status
  startedAt: number
  endedAt: number | null
  lastAt: number
  /** Whether its events are heard live; else only its transcript's date is known. */
  isHeard: boolean
  open: OpenTool[]
  beats: Beat[]
  calls: number
  /** Read and written by the model so far; absent until a reply was counted. */
  tokens?: number
  /** What its replies would cost at API list prices, in US dollars; absent until one was priced. */
  usd?: number
  /** Some of it ran on a model whose price is not known, so `usd` is too low. */
  hasUnknownPrice?: boolean
  /** The chat's own turn waits for it, so it can only be stopped with that turn. */
  isInline?: boolean
  /** Was already there when the mod loaded: what it did before is known from its files alone. */
  isFound?: boolean
  /** Why it failed, where the engine said so. */
  why?: string
}

export type Run = {
  id: string
  taskId: string
  name: string
  summary: string
  phases: string[]
  dir: string
  status: Status
  startedAt: number
  endedAt: number | null
  why?: string
}

export type Task = {
  id: string
  name: string
  status: Status
  startedAt: number
  endedAt: number | null
  why?: string
}

/** One call an agent made; `ms` and `isOk` are null until its answer came. */
export type Step = { id: string; tool: string; note: string; at: number; ms: number | null; isOk: boolean | null; why: string }

/** What an agent did last and how it ended, read from its own file when the person asks. */
export type Detail = { agentId: string; steps: Step[]; why: string; readAt: number }

export type Main = {
  isWorking: boolean
  startedAt: number
  lastAt: number
  waitingFor: string
  open: OpenTool[]
  /** Claude's last reply ended with a question that nobody has answered yet. */
  asks?: boolean
}

export type Board = { main: Main; runs: Run[]; agents: Agent[]; tasks: Task[] }

/** What a session tells the others about its own work. */
export type Snapshot = {
  v: 1
  at: number
  appId: string
  runs: { name: string; phase: string; done: number; total: number; progress: number; startedAt: number }[]
  agents: number
  stuck: number
  /** It waits for the person: for an approval, or for the answer to a question. */
  asks?: boolean
  /** Whether it is a question left open by a reply: what the chat goes by when it is loaded again. */
  left?: boolean
  /** Since when it waits, so that one question is told of once. */
  since?: number
}

/**
 * `isRunning`: Claude is in the middle of a reply there. `state` is the app's word, put right by what the
 * chat itself says; `background` is work left running there by a reply that has ended.
 */
export type OtherChat = { id: string; title: string; state: string; link: string; isRunning?: boolean; work: Snapshot | null }

export type Motion = 'full' | 'still' | 'light'

/**
 * `hasOthers`: the other chats are shown, not this chat alone. `isDoneFolded`:
 * finished agents are folded to a count. `openRun`: the ended workflow whose
 * agents are listed, '' for none. `openAgent`: the agent whose steps are shown.
 * `hasAlerts`: trouble and endings are told as they happen. `askStop`: what the
 * person is being asked about stopping, or ''; it starts with `line:` where
 * they asked above the prompt. `isTall`: the line above the prompt has its rows
 * under it.
 */
export type View = {
  hasOthers: boolean
  isDoneFolded: boolean
  openRun: string
  openAgent: string
  hasAlerts: boolean
  askStop: string
  isTall: boolean
  /** `still`: the pictures stand still. `light`: words alone. Left out, everything moves. */
  motion?: Motion
  /** The rows under the line are on their way open or shut. */
  slide?: '' | 'opening' | 'closing'
}

declare module 'claude-code' {
  interface PluginState {
    'crabs-at-work': {
      board: Shaped<Board>
      others: Shaped<OtherChat[]>
      view: Shaped<View>
      detail: Shaped<Detail | null>
      /** What this chat would have cost at API list prices, as the engine counts it; 0 while unknown. */
      chatUsd: number
      /** Some of it ran on a model whose price is not known. */
      isUsdPart: boolean
      /** The desktop app has said which chats there are. */
      hasApp: boolean
      tick: number
      /** How long the last agents took, in milliseconds. */
      pace: number[]
    }
  }
}
