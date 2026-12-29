# Agent Timeline

**See what Claude's workflows, agents and background tasks are doing, whether one looks stuck, and stop it.**

A mod for Claude Code. It adds one line above your prompt and a Timeline panel you can open beside
the chat. It is made for the Claude desktop app (the Code tab) and also works, more plainly, in a
terminal.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="pictures/timeline-dark.png">
  <img src="pictures/timeline-light.png" width="780" alt="The Timeline panel: a workflow with three phases, three agents at work each with a moving bar and a Stop button, two finished agents, two background tasks and two other chats">
</picture>

## What you get

- **Everything running, in one place:** workflows, agents, background tasks and your other chats.
- **What each agent is doing right now,** such as the file it is reading or the command it is running.
- **A warning when one goes quiet,** so you don't sit waiting for an agent that has stopped.
- **Stop buttons** on the rows of things that can be stopped. They always ask first.
- **A rough time left and a rough cost** for each workflow.
- **Links to your other chats,** and a note when one needs you.

## Install

**Claude desktop app** (Code tab)

1. Press **+** beside the prompt box, then **Plugins**, then **Add marketplace**.
2. Enter `Vivid-Softwares/agent-timeline`.
3. Add **agent-timeline**.

**Terminal**, inside Claude Code:

```
/plugin install agent-timeline --marketplace Vivid-Softwares/agent-timeline
```

In chats that are already open, type `/reload-plugins` once.

The line then appears above your prompt. Press **Timeline** on it, or type `/timeline`, to open the
panel.

## The line above your prompt

It is always one line high, so your prompt never moves. It shows what matters most right now:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="pictures/bar-dark.png">
  <img src="pictures/bar-light.png" width="720" alt="Five states of the line: working with about 30 minutes left, one agent may be stuck in red, waiting for you in amber, a single agent searching, and nothing running">
</picture>

## The Timeline panel

### See what an agent did

Press an agent to see its last steps, how long each took, and what went wrong if one failed.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="pictures/steps-dark.png">
  <img src="pictures/steps-light.png" width="676" alt="An opened agent listing its last seven steps, one of them a failed test run with the reason in red">
</picture>

### Spot a stuck one and stop it

An agent that has been silent too long turns red. **Stop** says what will happen before you agree.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="pictures/stop-dark.png">
  <img src="pictures/stop-light.png" width="676" alt="An agent silent for 14 minutes, its bar red, with the question: Stop this agent? The workflow carries on without its answer. The buttons are Yes, stop it and Keep going">
</picture>

| Stop on | What stops |
| --- | --- |
| A workflow | The workflow and all its agents |
| One agent in a workflow | That agent. The workflow goes on without its answer |
| An agent in the background | That agent |
| An agent the chat is waiting for | The agent and Claude's current reply |
| A background task | That program |
| Another chat | Claude's current reply there. Work in its background carries on |

### Your other chats

In the desktop app, the panel also lists your other chats. Press a name to go to that chat.
**Hide** shows this chat only and stops alerts about the others.

## Reading the bars

Each agent's bar is its life so far. All the agents in a workflow share one time scale, so you can
see who started when.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="pictures/key-dark.png">
  <img src="pictures/key-light.png" width="780" alt="Key to the bars. Full purple: working. Sparse purple: thinking. Amber: too quiet, silent for 3 minutes, or 6 while thinking. Red: may be stuck, silent for 8 minutes, or 12 while thinking or in one command. Green: done. Grey: stopped">
</picture>

"May be stuck" is a guess from silence, so take it as a prompt to look.

The crab shows the kind of work:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="pictures/crabs-dark.png">
  <img src="pictures/crabs-light.png" width="700" alt="Six crabs: a hard hat for running a command, a detective for reading and searching, a chef for editing, a pirate for the web, an astronaut for thinking and a flag for done">
</picture>

## Workflow, agent or background task?

- An **agent** is one Claude working on one piece of a job, alone or inside a workflow.
- A **workflow** is a planned job where several agents work in phases.
- A **background task** is an ordinary program left running, such as a local website. There is no AI
  in it.

## Good to know

- **Time left** is a rough guess from how long earlier agents took. A workflow doesn't say in advance
  how many agents it will start, so its bar stays short of full until it ends.
- **Cost** is what the work would cost at API list prices. It is an estimate, not a bill, and on a
  subscription you don't pay it. A `+` means some work ran on a model whose price isn't known.
- **Alerts** come when an agent may be stuck, when a workflow finishes or fails, and when another chat
  needs you. Press **Alerts on** in the panel to turn them off for every chat.
- **In a terminal** there are no pictures and no list of other chats.

## Privacy

Nothing leaves your computer. The mod reads this chat's own files under `~/.claude/projects` and asks
the desktop app for your list of chats. It stores a short summary of each chat (workflow names, counts
and times) and how long the last 60 agents took. The only program it starts is the one that opens a
chat when you press its name.

## Licence and credits

[MIT](LICENSE). The pixel bar, the crabs and the look come from
[savvy-progress](https://github.com/johnnyvizz/claude-kit), and the running clock from
[Flightdeck](https://github.com/scasella/claude-flightdeck) and GlitchDeck. The "doing right now" line
follows GlitchDeck, and earlier ideas came from Lot Map and Session Board. All are MIT. The notices
for the code used here are in [THIRD-PARTY.md](THIRD-PARTY.md).

The pictures show made-up work, drawn by the mod's own code.
