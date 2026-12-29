# Agent Timeline

See what every workflow, agent, background task and other chat is doing, whether it
looks stuck, and stop it. Made for the Claude desktop app's Code tab; it also draws in a
terminal, without the pictures and the other chats.

![The Timeline with a workflow, background tasks and other chats](pictures/moving.gif)

## Install

**In the Claude desktop app** (Code tab): press **+** beside the prompt box, then **Plugins**
and **Add marketplace**, and give it `Vivid-Softwares/agent-timeline`. Then add **agent-timeline**.

**In a terminal**, inside Claude Code:

```
/plugin install agent-timeline --marketplace Vivid-Softwares/agent-timeline
```

Then type `/reload-plugins` in each chat that is already open.

## What it shows

**One line above the prompt**, always the same height: what is running, how far it is,
and how long is left. It says so when something may be stuck or Claude is waiting for you.

**The Timeline pane** (the **Timeline** button, or `/timeline`) has the rest:

- **Workflows:** agents, time, a rough time left, tokens, a rough cost and each phase.
- **Agents:** what each is doing right now, its life so far on one shared time axis, and
  a running clock. Press an agent to see its last steps, and why it failed if it did.
- **Background tasks:** servers, tests and other commands Claude left running.
- **Finished workflows:** press one to open it.
- **Other chats** (desktop app only): press a name to go to that chat. **Hide** shows this
  chat only and also stops alerts about the others; the choice is kept, and every open chat
  follows it within ten seconds.

## Stopping things

What runs has **Stop** at the end of its row, and asks before it stops anything.

| What | What stops |
| --- | --- |
| A workflow | The workflow and all its agents |
| One agent in a workflow | That agent; the workflow goes on without its answer |
| An agent in the background | That agent |
| An agent the chat is waiting for | The agent and Claude's current reply |
| A background task | That program |
| Another chat | Claude's current reply there; work in its background carries on |

## Workflow, agent, background task

- A **workflow** is a planned job: several agents, in phases.
- An **agent** is one Claude working on one piece, by itself or in a workflow.
- A **background task** is an ordinary program left running. There is no AI in it.

## How to read it

Thick pixels are work, thin ones are thinking. Amber is a silence longer than usual: 3
minutes, or 6 while thinking. Red may be stuck: silent for 8 minutes, or 12 while thinking
or in one command. Green is done. It is a guess from silence, so "may be stuck" is a prompt
to look.

The crab dresses for the work: hard hat for a command, detective for reading and searching,
chef for editing, pirate for the web, astronaut for thinking.

A workflow does not say in advance how many agents it will start, so its bar stays short of
full until it ends. **Time left** is a rough guess from how long earlier agents took.

**Cost** is what the work would cost at API list prices. It is an estimate, not a bill: on a
subscription you do not pay it. A `+` means some of it ran on a model whose price is not known,
and so is not all in the sum.

**Alerts** tell you when an agent may be stuck, when a workflow finishes or fails, and when
another chat needs you. Those about other chats appear inside Claude only. Press **Alerts on**
in the pane to turn them all off, for every chat.

## What it reads and writes

It reads this chat's own files under `~/.claude/projects` and asks the desktop app for your
list of chats. It keeps a short summary per chat (workflow names, counts, times) in its own
store so your other chats can show it, and how long the last 60 agents took. Nothing leaves
the computer. The only program it starts opens a chat when you press its name.

## Licence and credits

MIT, see `LICENSE`.

The pixel bar, the crabs and the look come from savvy-progress (johnnyvizz/claude-kit, MIT);
the running clock comes from Flightdeck and GlitchDeck (MIT). Their notices are in
`THIRD-PARTY.md`. The "doing right now" line follows GlitchDeck. Earlier ideas came from Lot Map and
Session Board (MIT).
