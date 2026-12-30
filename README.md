<h1 align="center">Crabs at Work</h1>

<p align="center">
  <b>See what Claude's agents are doing, whether one is stuck, and stop it.</b><br>
  A free mod for Claude Code, in the Claude desktop app and in a terminal.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="License: MIT"></a>
  <a href=".claude-plugin/plugin.json"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2FVivid-Softwares%2Fcrabs-at-work%2Fmain%2F.claude-plugin%2Fplugin.json&query=%24.version&label=version&color=8b7cf6" alt="Version"></a>
  <a href="https://code.claude.com/docs/en/plugins/mods/overview"><img src="https://img.shields.io/badge/Claude%20Code-mod-d97757" alt="Claude Code mod"></a>
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#what-it-looks-like">What it looks like</a> ·
  <a href="#stop-something">Stop something</a> ·
  <a href="#update-or-remove">Update or remove</a> ·
  <a href="#questions">Questions</a> ·
  <a href="#privacy">Privacy</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="pictures/demo-dark.png">
  <img src="pictures/demo-light.png" alt="A moving demo. The line above the prompt box says recipe-search, Build 1 of 4, about 30 minutes left, 1 chat needs you. More is pressed, and rows slide open for three agents, a background task and two other chats. Then Less slides them shut">
</picture>

In the desktop app every agent is a small crab, dressed for its job. You choose how much you see.

**Collapsed:** one line, right above your prompt box.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="pictures/prompt-dark.png">
  <img src="pictures/prompt-light.png" alt="The line sitting directly above the prompt box in the Claude desktop app">
</picture>

**More:** press **More**, and rows open under the line for your agents and background tasks. If there are many, the ones
that need you come first and the rest are counted. Your other chats come last, under **Other chats**: each is a link that
says whether it is working, finished or needs you, for example because it asked you something. **Less** folds them away again.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="pictures/more-dark.png">
  <img src="pictures/more-light.png" alt="The same line opened: under it are rows for the agents and background tasks, with small bars, times and Stop buttons, then one small line with the usage limits and the context, and last, under a divider that says Other chats, links to two other chats">
</picture>

**Timeline:** press **Timeline**, and the full panel opens beside the chat.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="pictures/app-dark.png">
  <img src="pictures/app-light.png" alt="A chat in the Claude desktop app. A line above the prompt box says recipe-search, Build 1 of 4, about 30 minutes left. The Timeline panel beside the chat shows bars for the context, the 5-hour limit and the weekly limit, and lists three working agents, two background tasks and two other chats, with Stop buttons">
</picture>

When Claude starts a workflow or several agents, it is hard to tell what they are doing. This mod adds:

- **A line above your prompt box:** what is running, how far it is and roughly how long is left.
- **Rows under that line, if you want them:** a handful, with whatever needs you kept in view.
- **A Timeline panel beside the chat:** each agent, what it is doing right now, and a rough cost.
- **Your limits:** how much of the 5-hour and weekly limit is used, when each resets, and how full this chat is.
- **A warning when an agent goes silent,** so you don't sit waiting for one that has stopped.
- **Stop buttons,** which always ask first.

## Install

Pick the one you use.

### Claude desktop app

It works in the **Code** tab, not in ordinary chats.

1. Open **Plugins** in the sidebar. If you see **Customize** instead, open that, then **Plugins**.
2. Press **Add** at the top right, then **Add marketplace**.

   <img src="pictures/add-marketplace.png" width="339" alt="The Add menu on the Plugins page. 1: the Add button. 2: Add marketplace">

3. A window opens. Choose **Add from a repository**.

   <img src="pictures/add-repository.png" width="440" alt="The Add marketplace window. 3: Add from a repository">

4. Press **Select a repository** and paste this link into the search box:

   ```
   https://github.com/Vivid-Softwares/crabs-at-work
   ```

   <img src="pictures/paste-link.png" width="440" alt="The Add marketplace window with the list under URL open. 4: the box that says Search GitHub or paste a repository URL">

   Pick **crabs-at-work** if it is listed, then confirm. The note in this window is Claude's own advice:
   only add what you trust. All the code is on this page for you to read.

5. Back on the Plugins page, search for **crabs-at-work**. Open it and press the **Add** button on its own page.
6. Go to the **Code** tab, start a new chat, type `/reload-plugins` and press Enter.

**It worked if** a line above your prompt box says **Nothing running**. If not, see
[I don't see the line](#i-dont-see-the-line).

> **New words?** A *plugin* is an add-on for Claude. A *mod* is a plugin that changes how Claude looks or
> behaves. A *marketplace* is a place to get plugins from; here, it is this GitHub page.

### Terminal

Start Claude Code with `claude`, then type these one at a time:

```
/plugin marketplace add https://github.com/Vivid-Softwares/crabs-at-work
```

```
/plugin install crabs-at-work@vivid-software
```

If it asks where to install, choose **Install for you**. If it tells you to run `/reload-plugins`, type that.

**It worked if** a line above your prompt says **Nothing running**.

## Use it

There is nothing to set up. Ask Claude for something big, such as "use a workflow to…", and watch the line.

Press **More** on the line to see what is running. It is there when there is more to list than the line already says.
To open the full panel, press **Timeline**, or type:

```
/timeline
```

## What it looks like

### The line above your prompt box

It stays one line unless you press **More**, and it changes with what is going on:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="pictures/bar-dark.png">
  <img src="pictures/bar-light.png" width="720" alt="Six states of the line: Claude thinking, a workflow with about 30 minutes left, one agent may be stuck in red, waiting for you in amber, a single agent searching, and nothing running">
</picture>

A workflow's bar fills up as its agents finish. For Claude or an agent on its own nobody can know how much is left, so
the bar only moves, to show that work is going on. On a very narrow window the bar gives way to words.

### When something needs your OK

When an agent wants to do something that needs your permission, the line turns amber and names that agent. In a
narrow window it only says that one needs you. Press **More** to see which one, and what it wants to do. You still
answer in Claude's own box, as always.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="pictures/ok-dark.png">
  <img src="pictures/ok-light.png" width="780" alt="The line in amber says recipe-search, Search box needs your OK. Opened, the Search box row says needs your OK and what for: Clear old index">
</picture>

In the desktop app you also hear a short, soft sound when a chat needs you: for your OK, or because Claude asked you
something. If you answer right away, there is none. To turn it
off, press the bell in the Timeline panel once: it then says **Alerts silent**.

### In a terminal

**Collapsed:** the same line in words, right above your prompt.

<img src="pictures/terminal-closed.png" width="883" alt="Claude Code in a terminal: one line above the prompt says recipe-search, Build 1 of 4, about 30 minutes left, More, Timeline">

**More:** rows for what is running.

<img src="pictures/terminal-more.png" width="883" alt="Claude Code in a terminal: under the line are five rows, for three agents with small bars and two background tasks, with times and Stop buttons, and a line with the usage limits and the context">

**Timeline:** type `/timeline`, and the panel opens above your prompt too. It has plain bars instead of pictures; grey
in a working agent's bar means it is thinking. Your other chats are not listed here.

<img src="pictures/terminal.png" width="883" alt="Claude Code in a terminal after typing /timeline: the panel with the usage limits, the workflow and its agents, their bars and Stop buttons, and under it the line above the prompt">

To press the buttons with the keyboard:

| Keys | What they do |
| --- | --- |
| <kbd>Ctrl</kbd>+<kbd>X</kbd> then <kbd>Tab</kbd> | Go to the line. Do it again to go to the open panel |
| <kbd>Tab</kbd> | Next button |
| <kbd>↑</kbd> <kbd>↓</kbd> | Scroll the panel |
| <kbd>Enter</kbd> | Press the button |
| <kbd>Esc</kbd> | Back to your prompt |

To use the mouse instead, type `/tui fullscreen` first.

### An agent's last steps

Press an agent's name to see what it did, how long each step took, and what went wrong. You can keep several open.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="pictures/steps-dark.png">
  <img src="pictures/steps-light.png" width="676" alt="An opened agent listing its last seven steps, one of them a failed test run with the reason in red">
</picture>

### What the colours mean

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="pictures/key-dark.png">
  <img src="pictures/key-light.png" width="780" alt="Key to the bars. Full purple: working. Sparse purple: thinking. Empty: not running, as it had not started yet or had already ended. Amber: too quiet, silent for 3 minutes, or 6 while thinking. Red: may be stuck, silent for 8 minutes, or 12 while thinking or in one command. Green: done. Red all the way along: failed. Grey: stopped">
</picture>

In the desktop app, each agent's crab dresses for what it is doing:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="pictures/crabs-dark.png">
  <img src="pictures/crabs-light.png" width="700" alt="Six crabs: a hard hat for running a command, a detective for reading and searching, a chef for editing, a pirate for the web, an astronaut for thinking and a flag for done">
</picture>

## Stop something

Press **Stop** beside it. In the desktop app it turns red when you point at it. It says what will
happen, and nothing stops until you agree.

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
| Another chat, from the Timeline panel | Claude's current reply there. Work in its background may carry on |

### Can I carry on with it afterwards?

There is no Resume button. Ask Claude in the same chat instead:

| You stopped | What to ask | What you keep |
| --- | --- | --- |
| A workflow | "Resume that workflow" | The answers of agents that had finished. The others start again |
| An agent | "Start that agent again" | Files it had already changed. The new agent starts from the beginning |
| A background task | "Start it again" | Anything it had already saved |
| Claude's reply, here or in another chat | "Continue", in that chat | The whole conversation up to there |

Stopping never undoes changes that were already made to your files.

## Update or remove

### Claude desktop app

- **Update:** open **Plugins**, press **Add**, then **Manage marketplaces**. On this marketplace, choose
  **Check for updates**, or turn on **Sync automatically**. Then type `/reload-plugins` in a new Code chat.
- **Remove:** open **Plugins**, then **crabs-at-work**. Open its menu and choose **Remove**.

### Terminal

Type these in your normal shell, not inside Claude. To update:

```
claude plugin marketplace update vivid-software
claude plugin update crabs-at-work@vivid-software
```

Then type `/reload-plugins` in any Claude chat that is already open. To remove:

```
claude plugin uninstall crabs-at-work@vivid-software
```

## Questions

### I don't see the line

1. In the desktop app, check that you are in the **Code** tab, in a chat that runs on this computer. It does not
   work in WSL or SSH chats there, and may not show in cloud chats.
2. Open a new chat and type `/reload-plugins`. Do the same once in any older chat where you want the line.
3. Check that **crabs-at-work** is really added: on the **Plugins** page, or with `/plugin` in a terminal.
4. Check your version. Mods need Claude Code 2.1.287 or newer in a terminal (`claude --version`), or 2.1.286 or
   newer in the desktop app (type `/status` in a Code chat).

### Other questions

<details>
<summary><b>What is the difference between a workflow, an agent and a background task?</b></summary>
<br>

- An **agent** is one Claude working on one piece of a job.
- A **workflow** is a planned job where several agents work in phases.
- A **background task** is an ordinary program left running, such as a local website. There is no AI in it.

</details>

<details>
<summary><b>Is an agent marked "may be stuck" really stuck?</b></summary>
<br>

Not always. It is a guess from how long the agent has been silent. Open it to see its last steps before
you stop it.

</details>

<details>
<summary><b>Do I pay the cost it shows?</b></summary>
<br>

Not on a subscription. It is an estimate of what the work would cost at Anthropic's API list prices, not a
bill. The figure at the top of the panel is for the whole of this chat, its agents included, and for no other chat. A `+` means some work ran on a model whose price isn't known.

</details>

<details>
<summary><b>How good is the time left?</b></summary>
<br>

Rough. It is worked out from how long earlier agents took. A workflow doesn't say in advance how many
agents it will start, so its bar stays short of full until it ends.

</details>

<details>
<summary><b>How do I hide my other chats, or turn off alerts or the sound?</b></summary>
<br>

In the panel, press **Hide** beside **Other chats**. Hiding them also stops their alerts and their sound.

For alerts, press the bell at the top. Each press goes on to the next:

- **Alerts on**: messages, and a sound when a chat needs you.
- **Alerts silent**: the messages, without the sound.
- **Alerts off**: neither.

</details>

<details>
<summary><b>Can it move less, or be lighter?</b></summary>
<br>

Yes, in the desktop app. At the top of the panel, press the small button that says **Animated**. Each press goes on to the next:

- **Animated**: the crabs move and the rows slide.
- **Still**: the same pictures, but only the clocks move.
- **Text only**: no crabs and no bars, just the words. This is the lightest.

All your chats follow what you pick, within about ten seconds. A terminal has no pictures to begin with, so it has no such button.

</details>

<details>
<summary><b>Where do I see my usage limits?</b></summary>
<br>

At the top of the Timeline panel, and in small words under the rows that **More** opens. **Context** is how full this chat is.
The figures turn amber when they run high, and a limit turns red from 90%. When nothing is running, the line itself
names a limit that is at 90% or more.

They are Claude Code's own figures, and appear once Claude has answered. If you pay per use with an API key there are no such
limits, so only the context shows.

</details>

<details>
<summary><b>When do alerts come?</b></summary>
<br>

Alerts come when an agent may be stuck, when a workflow finishes or fails, and when another chat needs you,
fails or has an agent that may be stuck. One also comes when a usage limit reaches 80%, and one more at 95%.

The sound comes only when a chat needs you, and only once, however long it waits. Several agents asking at about the same
time make one sound. It plays from the chat you have open, so with no chat open in the app you won't hear it. In a
terminal, only a Mac plays it.

</details>

## Privacy

Nothing leaves your computer. The mod reads this chat's own files under `~/.claude/projects` and asks the
desktop app for your list of chats. It keeps a short summary of each chat (workflow and phase names,
counts and times, and whether it is waiting for you), how long the last 60 workflow agents took, how much of your usage limits is used, and whether you turned alerts, their sound or
other chats off, left the rows under the line open or chose to have less movement. The only program it starts is the one that opens a chat
when you press its name.

## License and credits

[MIT](LICENSE): free to use, change and share.

The pixel bar, the crabs and the look come from [savvy-progress](https://github.com/johnnyvizz/claude-kit),
and the running clock from [Flightdeck](https://github.com/scasella/claude-flightdeck) and GlitchDeck. Other
ideas came from GlitchDeck, Lot Map and Session Board. The notices for the code used here are in
[THIRD-PARTY.md](THIRD-PARTY.md).

The pictures show made-up work. The terminal ones are Claude Code itself. The desktop ones are the mod's own
drawings, set in a redrawn chat window.
