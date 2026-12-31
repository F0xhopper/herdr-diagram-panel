# Herdr Diagram Panel

For the [Herdr](https://herdr.dev) desktop app. The agent you are talking to draws the system or flow you are discussing, beside the chat. Click a box and ask about it, and the question goes back to that agent.

![A system diagram beside a chat, its boundaries, stores and queues drawn in a light theme](preview.png)

*A test window with a stand-in agent.*

## Use it

1. In a tab with an agent, open the command palette and run **Diagram: open beside the chat**.
2. Press **Ask Claude Code to draw this chat**. The message holds the whole format, so the agent needs nothing installed.
3. Click a box to read its note and ask about it. An empty question means "tell me more". From the same card:
   - **The file name** shows the code behind the box, at its line.
   - **Look inside**, or a double-click, opens the box's own diagram. If it has none, **Draw inside** asks the agent for one. The names at the top lead back out.
   - **Leads here** and **Goes on to** light everything that reaches the box, or that it reaches, following the arrows all the way.
4. Press a flow, such as ▶ Happy path, and step through it one arrow at a time. You can ask about a step too.

Drag or scroll to move, ⌘-scroll or pinch to zoom, **Fit** to go back. With the panel focused, the arrow keys step through boxes or a flow, Enter goes inside and Esc goes back.

When the agent updates a diagram, a filled dot marks a new box and a ring marks a changed one, until you press **Got it**. A line at the top names any file in the diagram that does not exist. The panel can't tell whether a line number still points at the right code after an edit, so look at the code it shows.

## The file

Each agent has one file, `~/.config/herdr-app/data/diagram-panel/<terminal>.json`. The panel redraws when it changes. If the file is broken, the last good drawing stays, with the reason above it. [examples/this-panel.json](examples/this-panel.json) draws this mod, linked to its code; [examples/orders.json](examples/orders.json) is a made-up shop.

| Part | What it is |
| --- | --- |
| `nodes` | Boxes: `id`, `label`, and optionally `sub`, `note`, `group`, `strong`, `file` (`src/api.go:42` or `:42-60`, relative to the project), `inside` (a diagram in the same format, up to four levels) and `kind` (`service`, `store`, `queue`, `person`, `external`, `decision`) |
| `edges` | Arrows: `from`, `to` and an optional `label` |
| `groups` | Boundaries drawn around boxes: `id`, `label` |
| `flows` | Paths to step through: `title`, and `steps` of `from`, `to`, `text` |

The panel places everything itself, down or to the right, whichever shows bigger. The limits are 60 boxes and 150 arrows a level.

## Keys

None are set. In `keys.json` you can bind `diagram-panel:` followed by `next`, `previous`, `flow`, `ask`, `code`, `inside`, `back`, `leads-here`, `goes-to`, `clear`, `zoom-in`, `zoom-out` or `fit`.

## Install

```sh
rsync -a --delete --exclude gpui-kit.d.ts --exclude jsconfig.json mods/diagram-panel/ ~/.config/herdr-app/mods/diagram-panel/
herdr-app check ~/.config/herdr-app/mods/diagram-panel
```

It adds nothing to your layout. To remove it, delete that folder and `data/diagram-panel/`.

It runs `mkdir`, `ls`, `git rev-parse` and `hc send`, reads the files a diagram names when you open them, and never uses the network. Agents on other machines are not supported yet.

## Develop

`npm test` runs the format and layout tests. Built against Herdr's core 0.1.23.
