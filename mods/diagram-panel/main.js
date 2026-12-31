// Diagram panel: shows the diagram the agent in this tab wrote, and sends what
// you ask about a box back to that agent.
//
// Each agent has one file, data/diagram-panel/<its terminal>.json in the app
// folder. The file's name is who drew it, so it is also who hears a question.
import { View, div, PathBuilder } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { appHome, agents, checking, exec, focused, nextCommand, panes, props, readTextFile, settings, theme, watchFolder } from "herdr";
import { parse, askMessage, stepMessage, drawMessage } from "./format.js";
import { layout, fit, choose } from "./layout.js";

const FOLDER = `${appHome()}/data/diagram-panel`;
const fileOf = (terminal) => `${FOLDER}/${terminal}.json`;
// `hc send` waits up to 60 s for an unfinished draft in the agent's prompt.
const SEND_MS = 90000;
const CARD = 148; // kept free under a fitted drawing for the card
const ZOOM = [0.25, 3];
const clamp = (v, [lo, hi]) => Math.max(lo, Math.min(hi, v));

export default class DiagramPanel extends View {
  init(_props, cx) {
    this.docs = {}; // terminal -> { text, title, nodes, drawings, error }
    this.size = null;
    this.picked = null; // a box's id
    this.flow = null; // { at, step }: the flow being stepped through
    this.view = null; // { s, x, y } once zoomed or moved; null fits the space
    this.drag = null;
    this.sent = null; // { state: "sending" | "sent" | "failed", text }
    this.sends = 0;
    this.typing = false;
    this.input = InputState.new({ placeholder: "Ask about this…" });
    this.input.on("submit", (_e, cx) => this.ask(cx));
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    if (checking()) return;
    cx.spawn((cx) => this.follow(cx));
    cx.spawn((cx) => this.listen(cx));
  }

  // --- Whose diagram -------------------------------------------------------

  // The tab this copy sits in: its own pane's, else (docked) the shown one.
  tab() {
    const own = props()?.pane && panes().find((p) => p.pane === props().pane);
    return own?.tab ?? focused()?.tab ?? null;
  }

  // The agent in the tab: the focused one, else one that has drawn, else the
  // first. Agents on other machines are left out: their files are not here.
  agent() {
    const tab = this.tab();
    const here = agents().filter((a) => a.tab === tab && !a.address.includes("/"));
    return here.find((a) => a.focused) ?? here.find((a) => a.address === this.last)
      ?? here.find((a) => this.docs[a.address]) ?? here[0] ?? null;
  }

  // --- The files -----------------------------------------------------------

  async follow(cx) {
    await exec("mkdir", ["-p", FOLDER]);
    for (;;) {
      // Watch first, then read, so a write in between is not missed.
      const change = watchFolder(FOLDER);
      await this.load();
      cx.notify();
      try {
        await change;
      } catch {
        await cx.timer.sleep(3000);
      }
    }
  }

  async load() {
    const { stdout } = await exec("ls", [FOLDER]);
    const docs = {};
    for (const name of stdout.split("\n")) {
      const terminal = name.match(/^(\w+)\.json$/)?.[1];
      if (!terminal) continue;
      const old = this.docs[terminal];
      const text = await readTextFile(fileOf(terminal)).catch(() => null);
      if (text == null) continue;
      docs[terminal] = old?.text === text ? old : this.read(text, old);
    }
    this.docs = docs;
  }

  // A file that can't be read keeps the last good drawing under its error.
  read(text, old) {
    try {
      const diagram = parse(text);
      return { ...diagram, text, error: null, drawings: [layout(diagram, "down"), layout(diagram, "right")] };
    } catch (e) {
      return { ...old, text, error: e.message };
    }
  }

  // --- Clicks and messages -------------------------------------------------

  pick(id, cx) {
    this.picked = id;
    this.flow = null;
    this.sent = null;
    if (id) {
      this.reveal([id]);
      this.input.focus();
    } else this.input.blur();
    cx.notify();
  }

  // Step `step` of flow `at`; null leaves the flow.
  walk(at, step, cx) {
    const steps = this.doc()?.flows[at]?.steps;
    this.flow = steps ? { at, step: clamp(step, [0, steps.length - 1]) } : null;
    this.picked = null;
    this.sent = null;
    if (this.flow) this.reveal([steps[this.flow.step].from, steps[this.flow.step].to]);
    cx.notify();
  }

  ask(cx) {
    const doc = this.doc(), node = this.node(doc), flow = this.flow && doc?.flows?.[this.flow.at];
    const text = this.input.value();
    const message = node ? askMessage(doc, node, text) : flow ? stepMessage(doc, flow, this.flow.step, text) : null;
    if (message) this.send(this.agent(), message, cx, () => this.input.set_value(""));
  }

  doc() { return this.docs[this.agent()?.address] ?? null; }
  node(doc) { return doc?.nodes?.find((n) => n.id === this.picked) ?? null; }

  // --- Moving around -------------------------------------------------------

  // The drawing in use and where it sits: screen = x + drawing * s.
  placed(doc) {
    const { w, h } = this.size;
    const room = h > 460 ? h - CARD : h;
    const d = choose(doc.drawings, w, room);
    if (this.view) return { d, ...this.view };
    const s = fit(d, w, room);
    return { d, s, x: Math.max(20, (w - d.w * s) / 2), y: Math.max(16, (room - d.h * s) / 2) };
  }

  // Moves the drawing, if it must, so these boxes are clear of the card.
  reveal(ids) {
    const doc = this.doc();
    if (!this.size || !doc?.drawings) return;
    const { d, s, x, y } = this.placed(doc);
    const boxes = d.nodes.filter((n) => ids.includes(n.id));
    const shift = (from, to, start, end) => (from < start ? start - from : to > end ? Math.max(end - to, start - from) : 0);
    const dx = shift(x + Math.min(...boxes.map((n) => n.x)) * s, x + Math.max(...boxes.map((n) => n.x + n.w)) * s, 16, this.size.w - 16);
    const dy = shift(y + Math.min(...boxes.map((n) => n.y)) * s, y + Math.max(...boxes.map((n) => n.y + n.h)) * s, 16, this.size.h - CARD - 16);
    if (dx || dy) this.view = { s, x: x + dx, y: y + dy };
  }

  // Zooms and keeps the point under the pointer where it is.
  zoom(by, cx, at = { x: this.size.w / 2, y: this.size.h / 2 }) {
    const doc = this.doc();
    if (!doc?.drawings) return;
    const v = this.placed(doc), s = clamp(v.s * by, ZOOM), k = s / v.s;
    this.view = { s, x: at.x - (at.x - v.x) * k, y: at.y - (at.y - v.y) * k };
    cx.notify();
  }

  move(dx, dy, cx) {
    const doc = this.doc();
    if (!doc?.drawings) return;
    const { s, x, y } = this.placed(doc);
    this.view = { s, x: x + dx, y: y + dy };
    cx.notify();
  }

  send(agent, message, cx, done) {
    if (this.sent?.state === "sending") return;
    const name = agent.program?.name ?? "the agent";
    const turn = ++this.sends;
    this.sent = { state: "sending", text: `Sending to ${name}…` };
    cx.notify();
    cx.spawn(async (cx) => {
      let failed = null;
      try {
        const r = await exec("hc", ["send", agent.address, message], { timeout: SEND_MS });
        if (r.code !== 0) failed = r.stderr.trim().split("\n")[0] || `hc send ended with ${r.code}`;
      } catch (e) {
        failed = e?.message ?? String(e);
      }
      if (turn !== this.sends) return;
      this.sent = failed ? { state: "failed", text: `Not sent: ${failed}` } : { state: "sent", text: `Sent to ${name}` };
      if (!failed) done?.();
      cx.notify();
    });
  }

  // Keys can be bound to these: "<key>": "diagram-panel:next".
  async listen(cx) {
    for (;;) {
      const c = await nextCommand();
      const doc = this.doc(), nodes = doc?.nodes ?? [];
      const by = c === "next" ? 1 : c === "previous" ? -1 : 0;
      if (by && this.flow) this.walk(this.flow.at, this.flow.step + by, cx);
      else if (by && nodes.length) {
        const at = nodes.findIndex((n) => n.id === this.picked);
        this.pick(nodes[at < 0 ? 0 : (at + by + nodes.length) % nodes.length].id, cx);
      } else if (c === "flow" && doc?.flows?.length) {
        const at = this.flow ? this.flow.at + 1 : 0;
        this.walk(at < doc.flows.length ? at : -1, 0, cx);
      } else if (c === "ask") this.ask(cx);
      else if (c === "zoom-in") this.zoom(1.25, cx);
      else if (c === "zoom-out") this.zoom(0.8, cx);
      else if (c === "fit") (this.view = null), cx.notify();
      else if (c === "clear") this.pick(null, cx);
    }
  }

  // --- Drawing -------------------------------------------------------------

  render() {
    const t = theme();
    this.scale = Number(settings().zoom) || 1; // events come in window px
    const agent = this.agent();
    if (agent && this.last !== agent.address) {
      this.last = agent.address;
      this.picked = this.flow = this.view = this.sent = null;
    }
    const doc = this.docs[agent?.address];
    // Another diagram starts fitted; an update to this one stays put.
    if (doc && doc.title !== this.title) {
      this.title = doc.title;
      this.view = null;
    }
    if (this.flow && !doc?.flows?.[this.flow.at]?.steps[this.flow.step]) this.flow = null;
    return v_flex().size_full().bg(t.background).text_color(t.foreground).text_size(13)
      .child(this.header(t, doc))
      .when(Boolean(doc?.error), (el) => el.child(
        div().mx(14).mb(8).px(10).py(6).rounded(7).bg(t.raised).text_size(12).text_color(t.muted)
          .child(`${doc.error}. ${doc.nodes ? "Showing the last good one." : ""}`)))
      .child(doc?.nodes ? this.canvas(t, doc, agent) : this.empty(t, agent));
  }

  header(t, doc) {
    const chip = (id, on, text, click) =>
      div().id(id).flex_none().px(9).py(3).rounded(6).text_size(12).cursor_pointer().whitespace_nowrap()
        .bg(on ? t.solid : t.raised).text_color(on ? t.solid_foreground : t.muted)
        .when(!on, (el) => el.hover((h) => h.bg(t.selected).text_color(t.foreground)))
        .on_click(click).child(text);
    return v_flex().flex_none().px(14).pt(10).pb(8).gap(8)
      .child(div().truncate().font_semibold().child(doc?.title ?? "Diagram"))
      .when(Boolean(doc?.flows?.length), (el) => el.child(
        h_flex().flex_wrap().gap(6).items_center().children(doc.flows.map((f, i) => {
          const on = this.flow?.at === i;
          return chip(`dp-flow-${i}`, on, `${on ? "■" : "▶"}  ${f.title}`, (_e, cx) => this.walk(on ? -1 : i, 0, cx));
        }))));
  }

  empty(t, agent) {
    const sent = this.sent;
    return v_flex().flex_1().min_h(0).w_full().items_center().justify_center().gap(12).px(24)
      .child(div().text_center().text_color(t.muted)
        .child(agent ? "No diagram yet." : "No agent in this tab."))
      .when(Boolean(agent), (el) => el.child(
        div().id("dp-draw").px(12).py(6).rounded(7).border_1().border_color(t.input).text_size(12.5).text_center().cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => this.send(agent, drawMessage(fileOf(agent.address)), cx))
          .child(`Ask ${agent.program?.name ?? "the agent"} to draw this chat`)))
      .when(Boolean(sent), (el) => el.child(div().text_center().text_size(12).text_color(t.muted).child(sent?.text ?? "")));
  }

  canvas(t, doc, agent) {
    const Z = this.scale;
    const at = (e) => (e.local_position ? { x: e.local_position.x / Z, y: e.local_position.y / Z } : undefined);
    return div().id("dp-canvas").relative().flex_1().min_h(0).w_full().overflow_hidden()
      .on_size_change((s, cx) => {
        const size = { w: s.width / Z, h: s.height / Z };
        if (this.size && Math.abs(size.w - this.size.w) < 0.5 && Math.abs(size.h - this.size.h) < 0.5) return;
        this.size = size;
        cx.notify();
      })
      .on_scroll_wheel((e, cx) => {
        if (e.modifiers.platform || e.modifiers.control) this.zoom(Math.exp(e.delta.y / Z / 300), cx, at(e));
        else this.move(e.delta.x / Z, e.delta.y / Z, cx);
      })
      .on_pinch((e, cx) => this.zoom(1 + e.delta, cx, at(e)))
      .on_mouse_down("left", (e) => { this.drag = { x: e.position.x, y: e.position.y, far: false }; })
      .on_window_mouse_move((e, cx) => {
        const from = this.drag;
        if (!from || e.pressed_button !== "left") return;
        const dx = e.position.x - from.x, dy = e.position.y - from.y;
        if (!from.far && Math.hypot(dx, dy) < 4) return;
        this.drag = { x: e.position.x, y: e.position.y, far: true };
        this.move(dx / Z, dy / Z, cx);
      })
      .on_click((_e, cx) => { if (!this.drag?.far && this.picked) this.pick(null, cx); })
      .when(Boolean(this.size), (el) => el.children(this.drawing(t, doc)).child(this.tools(t)))
      .child(this.card(t, doc, agent));
  }

  drawing(t, doc) {
    const { d, s, x: ox, y: oy } = this.placed(doc);
    const { w: W, h: H } = this.size;
    const X = (x) => ox + x * s, Y = (y) => oy + y * s;
    const steps = this.flow ? doc.flows[this.flow.at].steps : null;
    const step = steps?.[this.flow.step];
    const picked = this.node(doc)?.id ?? null;
    const joins = (e, a, b) => (e.from === a && e.to === b) || (e.from === b && e.to === a);

    // How much an arrow or a box matters now: 2 lit, 1 normal, 0 faded.
    const edgeLevel = (e) => step
      ? joins(e, step.from, step.to) ? 2 : steps.some((o) => joins(e, o.from, o.to)) ? 1 : 0
      : picked ? (e.from === picked || e.to === picked ? 2 : 0) : 1;
    const nodeLevel = (n) => step
      ? n.id === step.from || n.id === step.to ? 2 : steps.some((o) => o.from === n.id || o.to === n.id) ? 1 : 0
      : n.id === picked ? 2 : 1;

    const layer = (level, color, width) => {
      const list = d.edges.filter((e) => edgeLevel(e) === level);
      if (!list.length) return [];
      const lines = PathBuilder.stroke(width), heads = PathBuilder.fill();
      const tips = new Set(); // two heads on one spot would cancel out
      for (const e of list) {
        const pts = e.points.map(([x, y]) => [X(x), Y(y)]);
        // A step against its arrow is a reply: drawn the way it goes.
        const reply = step && level === 2 && e.from !== step.from;
        arrow(lines, heads, tips, reply ? pts.reverse() : pts, d.dir === "down", s);
      }
      return [lines, heads].map((path) => div().absolute().left(0).top(0).w(W).h(H).child(window.paint_path(path.build(), color)));
    };

    return [
      ...d.groups.map((g) => div().absolute().left(X(g.x)).top(Y(g.y)).w(g.w * s).h(g.h * s)
        .rounded(14 * s).border_1().border_color(t.input).bg(t.surface)
        .child(div().absolute().left(13 * s).top(8 * s).whitespace_nowrap().text_size(11.5 * s).text_color(t.muted).child(g.label))),
      ...layer(0, t.input, 1.2),
      ...layer(1, t.muted, 1.3),
      ...layer(2, t.foreground, 1.9),
      ...d.edges.filter((e) => e.label).map((e) => {
        const l = e.label, level = edgeLevel(e);
        const home = doc.nodes.find((n) => n.id === e.from).group;
        const inside = home && home === doc.nodes.find((n) => n.id === e.to).group;
        return h_flex().absolute().left(X(l.x)).top(Y(l.y)).w(l.w * s).h(l.h * s)
          .items_center().justify_center().bg(inside ? t.surface : t.background).whitespace_nowrap()
          .text_size(11 * s).text_color(level === 2 ? t.foreground : level ? t.muted : t.dim).child(l.text);
      }),
      ...d.nodes.map((n) => {
        const level = nodeLevel(n), w = n.w * s, h = n.h * s;
        return div().id(`dp-box-${n.id}`).absolute().left(X(n.x)).top(Y(n.y)).w(w).h(h)
          .cursor_pointer().opacity(level ? 1 : 0.35)
          .on_click((_e, cx) => {
            cx.stop_propagation();
            if (!this.drag?.far) this.pick(n.id === picked ? null : n.id, cx);
          })
          .children(shape(t, n, w, h, s, level === 2))
          .child(v_flex().absolute().left(0).top(0).w(w).h(h).items_center().justify_center()
            .when(n.kind === "store", (el) => el.pt(12 * s))
            .when(n.kind === "queue", (el) => el.pr(12 * s))
            .text_color(n.strong ? t.solid_foreground : t.foreground)
            .children(n.lines.map((line) => h_flex().h(18 * s).items_center().whitespace_nowrap().text_size(13 * s).child(line)))
            .when(Boolean(n.sub), (el) => el.child(
              h_flex().h(15 * s).items_center().whitespace_nowrap().text_size(11 * s)
                .text_color(n.strong ? t.solid_foreground : t.muted).opacity(n.strong ? 0.65 : 1).child(n.sub))));
      }),
    ];
  }

  tools(t) {
    const button = (id, text, click) => div().id(id).px(8).py(3).text_size(12).text_color(t.muted).cursor_pointer()
      .hover((h) => h.text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); click(cx); }).child(text);
    return h_flex().absolute().right(12).top(4).rounded(7).bg(t.raised)
      .child(button("dp-out", "−", (cx) => this.zoom(0.8, cx)))
      .child(button("dp-in", "+", (cx) => this.zoom(1.25, cx)))
      .when(Boolean(this.view), (el) => el.child(button("dp-fit", "Fit", (cx) => { this.view = null; cx.notify(); })));
  }

  // What is picked, or the step the flow is at, and the line to ask about it.
  card(t, doc, agent) {
    const node = this.node(doc), flow = this.flow && doc.flows[this.flow.at];
    if (!node && !flow) {
      return div().absolute().left(14).bottom(10).text_size(12).text_color(t.dim)
        .child(doc.flows.length ? "Click a box to ask about it, or play a flow." : "Click a box to ask about it.");
    }
    const step = flow?.steps[this.flow.step], name = (id) => doc.nodes.find((n) => n.id === id).label;
    const busy = this.sent?.state === "sending";
    const turn = (id, text, by) => {
      const off = !flow.steps[this.flow.step + by];
      return div().id(id).px(9).py(2).rounded(6).border_1().border_color(t.input).text_size(12.5).opacity(off ? 0.35 : 1).cursor_pointer()
        .when(!off, (el) => el.hover((h) => h.bg(t.selected)))
        .on_click((_e, cx) => { if (!off) this.walk(this.flow.at, this.flow.step + by, cx); }).child(text);
    };
    const text = node ? node.note : step.text;
    return v_flex().id("dp-card").absolute().left(12).right(12).bottom(12).px(14).py(12).gap(8)
      .rounded(12).border_1().border_color(t.border).bg(t.popover).shadow_md()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => cx.stop_propagation())
      .child(h_flex().gap(10).items_center().justify_between()
        .child(h_flex().min_w(0).gap(8).items_center()
          .child(div().min_w(0).truncate().font_semibold().child(node ? node.label : `${name(step.from)} → ${name(step.to)}`))
          .when(Boolean(node?.sub), (el) => el.child(div().flex_none().text_size(12).text_color(t.dim).child(node?.sub ?? ""))))
        .when(Boolean(flow), (el) => el.child(h_flex().flex_none().gap(6).items_center()
          .child(div().text_size(12).text_color(t.dim).child(`${this.flow?.step + 1} of ${flow?.steps.length}`))
          .children(flow ? [turn("dp-back", "←", -1), turn("dp-on", "→", 1)] : []))))
      .when(Boolean(text), (el) => el.child(div().text_size(12.5).text_color(t.muted).child(text)))
      .child(h_flex().gap(8).items_center()
        .child(Input.new(this.input).flex_1().h(30).px(10).rounded(8).border_1()
          .border_color(this.typing ? t.muted : t.input).bg(t.background).text_size(12.5).text_color(t.foreground))
        .child(div().id("dp-send").flex_none().px(12).py(5).rounded(8).bg(t.solid).text_color(t.solid_foreground).text_size(12.5)
          .cursor_pointer().opacity(busy ? 0.5 : 1)
          .on_click((_e, cx) => this.ask(cx)).child("Ask")))
      .when(Boolean(this.sent), (el) => el.child(div().text_size(11.5).text_color(t.dim).child(this.sent?.text ?? "")));
  }
}

// A box's outline by its kind, as elements that fill it.
function shape(t, n, w, h, s, lit) {
  const fill = n.strong ? t.solid : t.raised;
  const line = lit ? (n.strong ? t.muted : t.foreground) : n.strong ? t.solid : t.dim;
  const width = lit ? 2 : 1.3;
  const whole = (el) => el.absolute().left(0).top(0).w(w).h(h);
  if (n.kind === "service" || n.kind === "person" || n.kind === "external") {
    return [whole(div()).bg(n.kind === "external" && !n.strong ? t.background : fill).border(width).border_color(line)
      .rounded(n.kind === "person" ? h / 2 : 9 * s).when(n.kind === "external", (el) => el.border_dashed())];
  }
  const outline = (p) => {
    if (n.kind === "decision") return p.add_polygon([[w / 2, 1], [w - 1, h / 2], [w / 2, h - 1], [1, h / 2]], true);
    // A drum: upright for a store, on its side for a queue. One cubic makes
    // half an ellipse when its handles reach 4/3 of the way.
    const r = 6 * s, k = r * 4 / 3;
    if (n.kind === "store") {
      return p.move_to(1, r + 1).cubic_bezier_to(w - 1, r + 1, 1, r + 1 - k, w - 1, r + 1 - k).line_to(w - 1, h - r - 1)
        .cubic_bezier_to(1, h - r - 1, w - 1, h - r - 1 + k, 1, h - r - 1 + k).close();
    }
    return p.move_to(r + 1, 1).line_to(w - r - 1, 1).cubic_bezier_to(w - r - 1, h - 1, w - r - 1 + k, 1, w - r - 1 + k, h - 1)
      .line_to(r + 1, h - 1).cubic_bezier_to(r + 1, 1, r + 1 - k, h - 1, r + 1 - k, 1).close();
  };
  const paint = (path, color) => whole(div()).child(window.paint_path(path.build(), color));
  const out = [paint(outline(PathBuilder.fill()), fill), paint(outline(PathBuilder.stroke(width)), line)];
  const r = 6 * s, k = r * 4 / 3, lip = PathBuilder.stroke(width);
  if (n.kind === "store") out.push(paint(lip.move_to(1, r + 1).cubic_bezier_to(w - 1, r + 1, 1, r + 1 + k, w - 1, r + 1 + k), line));
  if (n.kind === "queue") out.push(paint(lip.move_to(w - r - 1, 1).cubic_bezier_to(w - r - 1, h - 1, w - r - 1 - k, 1, w - r - 1 - k, h - 1), line));
  return out;
}

// One arrow: curves between the points, straight at both ends, and a head.
function arrow(lines, heads, tips, pts, down, s) {
  const end = pts.at(-1), before = pts.at(-2);
  const size = 7 * Math.max(0.8, s);
  const sign = Math.sign(down ? end[1] - before[1] : end[0] - before[0]) || 1;
  const tip = down ? [end[0], end[1] - sign * size] : [end[0] - sign * size, end[1]];
  const path = [...pts.slice(0, -1), tip];
  lines.move_to(path[0][0], path[0][1]);
  for (let i = 1; i < path.length; i++) {
    const [x0, y0] = path[i - 1], [x, y] = path[i];
    if (down) lines.cubic_bezier_to(x, y, x0, (y0 + y) / 2, x, (y0 + y) / 2);
    else lines.cubic_bezier_to(x, y, (x0 + x) / 2, y0, (x0 + x) / 2, y);
  }
  const at = `${end[0].toFixed(1)},${end[1].toFixed(1)},${sign}`;
  if (tips.has(at)) return;
  tips.add(at);
  const half = size * 0.55;
  if (down) heads.add_polygon([end, [end[0] - half, tip[1]], [end[0] + half, tip[1]]], true);
  else heads.add_polygon([end, [tip[0], end[1] - half], [tip[0], end[1] + half]], true);
}
