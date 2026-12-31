# Herdr Diagram Panel

For the [Herdr](https://herdr.dev) desktop app. The agent you are talking to draws the system or flow you are discussing, beside the chat. Click a box and ask about it, and the question goes back to that agent.

![A system diagram beside a chat, one step of a flow lit](preview.png)

*A test window with a stand-in agent.*

## Use it

1. In a tab with an agent, open the command palette and run **Diagram: open beside the chat**.
2. Press **Ask Claude Code to draw this chat**. The message holds the whole format, so the agent needs nothing installed.
3. Click a box to read its note and ask about it. An empty question means "tell me more".
4. Press a flow, such as ▶ Happy path, and step through it one arrow at a time. You can ask about a step too.

Drag or scroll to move, ⌘-scroll or pinch to zoom, **Fit** to go back.

## The file

Each agent has one file, `~/.config/herdr-app/data/diagram-panel/<terminal>.json`. The panel redraws when it changes. If the file is broken, the last good drawing stays, with the reason above it. [examples/orders.json](examples/orders.json) uses everything:

| Part | What it is |
| --- | --- |
| `nodes` | Boxes: `id`, `label`, and optionally `sub`, `note`, `group`, `strong` and `kind` (`service`, `store`, `queue`, `person`, `external`, `decision`) |
| `edges` | Arrows: `from`, `to` and an optional `label` |
| `groups` | Boundaries drawn around boxes: `id`, `label` |
| `flows` | Paths to step through: `title`, and `steps` of `from`, `to`, `text` |

The panel places everything itself, down or to the right, whichever shows bigger. The limits are 60 boxes and 150 arrows.

## Keys

None are set. In `keys.json` you can bind `diagram-panel:` followed by `next`, `previous`, `flow`, `ask`, `clear`, `zoom-in`, `zoom-out` or `fit`.

## Install

```sh
rsync -a --delete --exclude gpui-kit.d.ts --exclude jsconfig.json mods/diagram-panel/ ~/.config/herdr-app/mods/diagram-panel/
herdr-app check ~/.config/herdr-app/mods/diagram-panel
```

It adds nothing to your layout. To remove it, delete that folder and `data/diagram-panel/`.

It runs `mkdir`, `ls` and `hc send`, and never uses the network. Agents on other machines are not supported yet.

## Develop

`npm test` runs the format and layout tests. Built against Herdr's core 0.1.23.
