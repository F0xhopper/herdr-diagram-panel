// Places a diagram: boxes in layers, arrows from layer to layer (Sugiyama's
// method, kept small). No Herdr imports, so node can test it.
//
// "main" is the way the arrows run and "cross" is across it: y and x when the
// diagram runs down, x and y when it runs right.

const LINE = 18; // px per line of a box's text, at 13px
const WRAP = 150; // px a box's text may take before it wraps
const PAD_X = 16, PAD_Y = 11;
const GAP = 30; // between neighbours in a layer
const LANE = 14; // the width kept for an arrow passing through a layer
const LABEL_H = 18;
const SUB = 15; // px for a box's second, smaller line
const FRAME = 16; // between a group's frame and what is in it
const TITLE = 34; // the same on the frame's top side, where its name is

// An estimate: mods can't measure text before it is drawn.
export function textWidth(text, size = 13) {
  let w = 0;
  for (const c of text) {
    if ("ijlI.,:;'|!()[] ".includes(c)) w += 0.34;
    else if ("mwMW@".includes(c)) w += 0.9;
    else if (c.codePointAt(0) > 0x2e80) w += 1.05;
    else w += c >= "A" && c <= "Z" ? 0.7 : 0.58;
  }
  return w * size;
}

export function wrap(text, max = WRAP) {
  const lines = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && textWidth(next) > max) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

// Arrows that close a loop, found depth first. They are laid out backwards.
function backEdges(nodes, edges) {
  const out = new Map(nodes.map((n) => [n.id, []]));
  for (const e of edges) out.get(e.from).push(e);
  const state = new Map(), back = new Set();
  const visit = (id) => {
    state.set(id, 1);
    for (const e of out.get(id)) {
      if (state.get(e.to) === 1) back.add(e);
      else if (!state.has(e.to)) visit(e.to);
    }
    state.set(id, 2);
  };
  const entered = new Set(edges.map((e) => e.to));
  for (const n of nodes) if (!entered.has(n.id)) visit(n.id);
  for (const n of nodes) if (!state.has(n.id)) visit(n.id);
  return back;
}

// Everything's place across the layers, as rules of the form "b sits at least
// `gap` after a". Groups take part as two edges, L and R, so nothing outside a
// group can end up inside its frame.
function rulesFor(rows, frames, pad) {
  const next = new Map();
  const rule = (a, b, gap) => {
    if (!next.has(a)) next.set(a, []);
    next.get(a).push([b, gap]);
  };
  for (const f of frames.values()) rule(f.L, f.R, f.min);
  for (const row of rows) {
    row.forEach((it, i) => {
      const f = frames.get(it.group);
      if (f) {
        rule(f.L, it, pad.start + it.cross / 2);
        rule(it, f.R, pad.end + it.cross / 2);
      }
      const p = row[i - 1];
      if (!p) return;
      const g = frames.get(p.group);
      if (p.group === it.group) rule(p, it, (p.cross + it.cross) / 2 + (p.node || it.node ? GAP : GAP / 2));
      else rule(g ? g.R : p, f ? f.L : it, (g ? 0 : p.cross / 2) + (f ? 0 : it.cross / 2) + GAP * 0.8);
    });
  }
  // Every variable after the ones it depends on.
  const vars = [...rows.flat(), ...[...frames.values()].flatMap((f) => [f.L, f.R])];
  const waits = new Map(vars.map((v) => [v, 0]));
  for (const list of next.values()) for (const [b] of list) waits.set(b, waits.get(b) + 1);
  const order = vars.filter((v) => !waits.get(v));
  for (let i = 0; i < order.length; i++)
    for (const [b] of next.get(order[i]) ?? []) {
      waits.set(b, waits.get(b) - 1);
      if (!waits.get(b)) order.push(b);
    }
  return { order, next };
}

// Moves things as little as it can to follow the rules: once by pushing right,
// once by pushing left. Halfway between two answers that follow them does too.
function settle({ order, next }, frames, pad) {
  for (const f of frames.values()) {
    f.L.c = Math.min(...f.items.map((it) => it.c - it.cross / 2)) - pad.start;
    f.R.c = Math.max(...f.items.map((it) => it.c + it.cross / 2)) + pad.end;
  }
  const want = order.map((v) => v.c);
  for (const v of order) for (const [b, gap] of next.get(v) ?? []) if (b.c < v.c + gap) b.c = v.c + gap;
  const right = order.map((v) => v.c);
  order.forEach((v, i) => (v.c = want[i]));
  for (let i = order.length - 1; i >= 0; i--)
    for (const [b, gap] of next.get(order[i]) ?? []) if (order[i].c > b.c - gap) order[i].c = b.c - gap;
  order.forEach((v, i) => (v.c = (v.c + right[i]) / 2));
}

// Sorts a layer by `key`, keeping each group together and the groups in the
// same order in every layer.
function arrange(row, key, ranks) {
  const units = new Map();
  for (const it of row) {
    const id = it.group ?? it;
    if (!units.has(id)) units.set(id, { group: it.group, items: [] });
    units.get(id).items.push(it);
  }
  const list = [...units.values()];
  for (const u of list) {
    u.items.sort((x, y) => key.get(x) - key.get(y) || x.at - y.at);
    u.key = mean(u.items.map((it) => key.get(it)));
  }
  list.sort((x, y) => x.key - y.key);
  const groups = list.filter((u) => u.group).sort((x, y) => ranks.get(x.group) - ranks.get(y.group));
  const sorted = list.map((u) => (u.group ? groups.shift() : u)).flatMap((u) => u.items);
  sorted.forEach((it, i) => (row[i] = it));
  row.forEach((it, i) => (it.at = i));
}

const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;

// Where an item's neighbours pull it. Lanes pull each other harder, which
// keeps a long arrow straight.
function pull(it, near) {
  let sum = 0, n = 0;
  for (const o of near) {
    const weight = it.node || o.node ? 1 : 8;
    sum += o.c * weight;
    n += weight;
  }
  return n ? sum / n : it.c;
}

function crossings(rows) {
  let total = 0;
  for (const row of rows) {
    const ends = [];
    for (const it of row) ends.push(...it.down.map((d) => [it.at, d.at]));
    for (let i = 0; i < ends.length; i++)
      for (let j = i + 1; j < ends.length; j++)
        if ((ends[i][0] - ends[j][0]) * (ends[i][1] - ends[j][1]) < 0) total++;
  }
  return total;
}

// Which side of a group an item is on: -1, 1, or 0 inside it.
function sideOf(it, id, ranks, frames) {
  if (it.group === id) return 0;
  if (it.group) return ranks.get(it.group) < ranks.get(id) ? -1 : 1;
  const f = frames.get(id).items.find((o) => o.rank === it.rank);
  return it.at < f.at ? -1 : 1;
}

// Gives as many layers in a row as it can the same place along a long arrow,
// within the room its neighbours leave, so it runs straight.
function straighten(path, rows, frames) {
  const lanes = path.filter((it) => !it.node && !it.group);
  const room = (it) => {
    const row = rows[it.rank], p = row[it.at - 1], n = row[it.at + 1], half = it.cross / 2 + GAP / 2;
    const end = !p ? -Infinity : p.group ? frames.get(p.group).R.c : p.c + p.cross / 2;
    const start = !n ? Infinity : n.group ? frames.get(n.group).L.c : n.c - n.cross / 2;
    return [Math.min(it.c, end + half), Math.max(it.c, start - half)];
  };
  let run = [], lo = -Infinity, hi = Infinity;
  const close = () => {
    if (!run.length) return;
    const c = Math.max(lo, Math.min(hi, mean(run.map((it) => it.c))));
    for (const it of run) it.c = c;
  };
  for (const it of lanes) {
    const [a, b] = room(it);
    if (run.length && (Math.max(lo, a) > Math.min(hi, b) || it.rank !== run.at(-1).rank + 1)) {
      close();
      run = [];
      lo = -Infinity;
      hi = Infinity;
    }
    run.push(it);
    lo = Math.max(lo, a);
    hi = Math.min(hi, b);
  }
  close();
}

// The price of arrows that go across a group they have no business in.
function detours(links, frames, ranks) {
  let total = 0;
  for (const { path } of links)
    for (let i = 1; i < path.length; i++)
      for (const [id, f] of frames) {
        const spans = (r) => r >= f.from && r <= f.to;
        if (!spans(path[i - 1].rank) || !spans(path[i].rank)) continue;
        const a = sideOf(path[i - 1], id, ranks, frames), b = sideOf(path[i], id, ranks, frames);
        if (a && b && a !== b) total += 4;
        else if (a !== b) total += 0.5;
      }
  return total;
}

// Moves one arrow at a time, as a whole, into the gap beside or between the
// groups where it costs least, so a long arrow keeps to one side.
function* reroute(rows, links, frames, ranks, least) {
  const order = [...ranks.keys()].sort((x, y) => ranks.get(x) - ranks.get(y));
  let tries = 200;
  const long = links.map((l) => ({ l, lanes: l.path.filter((it) => !it.node && !it.group) }))
    .filter((x) => x.lanes.length).sort((x, y) => y.lanes.length - x.lanes.length);
  for (const { lanes } of long) {
    const touched = lanes.map((it) => rows[it.rank]);
    const put = (lists) => touched.forEach((row, i) => {
      row.splice(0, row.length, ...lists[i]);
      row.forEach((it, k) => (it.at = k));
    });
    let keep = touched.map((row) => [...row]);
    for (let gap = 0; gap <= order.length; gap++)
      for (const atEnd of [false, true]) {
        if (tries-- <= 0) return;
        yield;
        put(lanes.map((lane) => {
          const row = rows[lane.rank].filter((it) => it !== lane);
          const isBefore = (it) => it.group && ranks.get(it.group) < gap;
          const from = row.findLastIndex(isBefore) + 1;
          let to = row.findIndex((it) => it.group && !isBefore(it));
          if (to < 0) to = row.length;
          row.splice(atEnd ? to : from, 0, lane);
          return row;
        }));
        const now = crossings(rows) + detours(links, frames, ranks);
        if (now < least - 0.01) {
          least = now;
          keep = touched.map((row) => [...row]);
        }
      }
    put(keep);
  }
}

export function layout(diagram, dir) {
  const work = plan(diagram, dir);
  for (;;) {
    const { done, value } = work.next();
    if (done) return value;
  }
}

// The same, stopping at every `yield` so that a caller can spread the work out:
// Herdr cuts off script that runs long without a break.
export function* plan(diagram, dir = "down") {
  const down = dir === "down";
  const { nodes } = diagram;
  const edges = diagram.edges.filter((e) => e.from !== e.to);
  const back = backEdges(nodes, edges);
  // With labels or loops, a layer of its own between boxes holds the labels
  // and keeps the two arrows of a loop apart.
  const step = back.size || edges.some((e) => e.label) ? 2 : 1;

  const items = new Map();
  for (const n of nodes) {
    const lines = wrap(n.label, n.kind === "decision" ? 110 : WRAP);
    const text = Math.max(...lines.map((l) => textWidth(l)), textWidth(n.sub ?? "", 11));
    let w = Math.max(72, text + PAD_X * 2), h = lines.length * LINE + (n.sub ? SUB : 0) + PAD_Y * 2;
    if (n.kind === "store") h += 14; // the lid
    if (n.kind === "queue") w += 14;
    if (n.kind === "person") w += 8;
    if (n.kind === "decision") (w = w * 1.35 + 14), (h = h * 1.45 + 6);
    items.set(n.id, { node: n, group: n.group ?? null, lines, w, h, cross: down ? w : h, main: down ? h : w, rank: 0, up: [], down: [] });
  }

  // Each box goes one layer past the last box that points at it.
  const links = edges.map((e) => (back.has(e) ? { e, a: e.to, b: e.from } : { e, a: e.from, b: e.to }));
  for (let moved = true, i = 0; moved && i <= nodes.length; i++) {
    moved = false;
    for (const { a, b } of links) {
      const want = items.get(a).rank + step;
      if (items.get(b).rank < want) {
        items.get(b).rank = want;
        moved = true;
      }
    }
  }

  const all = [...items.values()];
  for (const link of links) {
    const a = items.get(link.a), b = items.get(link.b);
    link.path = [a];
    for (let r = a.rank + 1; r < b.rank; r++) {
      const label = link.e.label && r === a.rank + 1 ? link.e.label : "";
      const w = label ? textWidth(label, 11) + 12 : LANE, h = label ? LABEL_H : LANE;
      const lane = { label, w, h, cross: down ? w : h, main: label ? (down ? h : w) : 0, rank: r, group: a.group && a.group === b.group ? a.group : null, up: [], down: [] };
      all.push(lane);
      link.path.push(lane);
    }
    link.path.push(b);
    for (let i = 1; i < link.path.length; i++) {
      link.path[i - 1].down.push(link.path[i]);
      link.path[i].up.push(link.path[i - 1]);
    }
  }

  // A group holds its place in every layer it spans, also where it has nothing.
  const frames = new Map();
  for (const g of diagram.groups ?? []) {
    const inside = all.filter((it) => it.group === g.id);
    if (!inside.length) continue;
    const ranks = inside.map((it) => it.rank);
    const from = Math.min(...ranks), to = Math.max(...ranks);
    for (let rank = from; rank <= to; rank++) {
      if (ranks.includes(rank)) continue;
      const hold = { w: 1, h: 1, cross: 1, main: 0, rank, group: g.id, up: [], down: [] };
      all.push(hold);
      inside.push(hold);
    }
    frames.set(g.id, { ...g, from, to, items: inside, L: { c: 0 }, R: { c: 0 }, min: down ? textWidth(g.label, 12) + 28 : 0 });
  }
  const pad = down ? { start: FRAME, end: FRAME } : { start: TITLE, end: FRAME };

  let rows = [];
  for (const it of all) (rows[it.rank] ??= []).push(it);
  const still = (row) => new Map(row.map((it, i) => [it, i]));
  const first = rows.map((row) => [...row]);
  const number = () => rows.forEach((row) => row.forEach((it, i) => (it.at = i)));

  // Order each layer by where its neighbours are, starting with the groups one
  // way round and then the other; keep the best order seen.
  const ids = [...frames.keys()];
  let best = null, least = Infinity, bestRanks = null;
  for (const start of ids.length > 1 ? [ids, ids.toReversed()] : [ids]) {
    let ranks = new Map(start.map((id, i) => [id, i]));
    rows = first.map((row) => [...row]);
    number();
    for (const row of rows) arrange(row, still(row), ranks);
    for (let pass = 0; pass < 14 && least > 0; pass++) {
      yield;
      const now = crossings(rows) + detours(links, frames, ranks);
      if (now < least) {
        least = now;
        best = rows.map((row) => [...row]);
        bestRanks = ranks;
      }
      const place = new Map([...frames].map(([id, f]) => [id, mean(f.items.map((it) => it.at / rows[it.rank].length))]));
      ranks = new Map([...place.keys()].sort((x, y) => place.get(x) - place.get(y)).map((id, i) => [id, i]));
      const side = pass % 2 ? "down" : "up";
      for (const row of pass % 2 ? rows.toReversed() : rows)
        arrange(row, new Map(row.map((it) => [it, it[side].length ? mean(it[side].map((o) => o.at)) : it.at])), ranks);
    }
  }
  rows = best;
  number();
  yield* reroute(rows, links, frames, bestRanks, least);

  // Pull each layer over its neighbours, down the layers and back up.
  for (const it of all) it.c = 0;
  const rules = rulesFor(rows, frames, pad);
  settle(rules, frames, pad);
  for (let pass = 0; pass < 8; pass++) {
    for (const row of pass % 2 ? rows.toReversed() : rows) {
      const near = (it) => (pass > 5 ? [...it.up, ...it.down] : pass % 2 ? it.down : it.up);
      for (const [it, c] of row.map((it) => [it, pull(it, near(it))])) it.c = c;
      settle(rules, frames, pad);
      yield;
    }
  }
  for (const { path } of links) straighten(path, rows, frames);

  const edgesOf = [...frames.values()];
  const left = Math.min(...all.map((it) => it.c - it.cross / 2), ...edgesOf.map((f) => f.L.c));
  const cross = Math.max(...all.map((it) => it.c + it.cross / 2), ...edgesOf.map((f) => f.R.c)) - left;
  const between = step === 2 ? 20 : 48;
  let main = 0;
  const top = down ? TITLE : FRAME;
  rows.forEach((row, rank) => {
    if (edgesOf.some((f) => f.from === rank)) main += top;
    const thick = Math.max(...row.map((it) => it.main));
    for (const it of row) {
      it.c -= left;
      it.m = main + thick / 2;
      it.start = main;
      it.end = main + thick;
    }
    main += thick + (edgesOf.some((f) => f.to === rank) ? FRAME : 0) + (rank < rows.length - 1 ? between : 0);
  });

  const point = (c, m) => (down ? [c, m] : [m, c]);
  const box = (it) => {
    const [x, y] = point(it.c, it.m);
    return { x: x - it.w / 2, y: y - it.h / 2, w: it.w, h: it.h };
  };
  const groups = edgesOf.map((f) => {
    const from = rows[f.from][0].start - top, to = rows[f.to][0].end + FRAME;
    const [x, y] = point(f.L.c - left, from), [x2, y2] = point(f.R.c - left, to);
    return { id: f.id, label: f.label, x, y, w: x2 - x, h: y2 - y };
  });
  // Whether x..y across this layer is clear of labels, boxes and frame edges.
  const clear = (rank, self, lo, hi) =>
    rows[rank].every((it) => it === self || !(it.label || it.node) || it.c + it.cross / 2 < lo || it.c - it.cross / 2 > hi);
  const inFrames = (rank, self, lo, hi) => edgesOf.every((f) => {
    if (rank < f.from || rank > f.to) return true;
    const L = f.L.c - left, R = f.R.c - left;
    return self.group === f.id ? lo > L + 4 && hi < R - 4 : hi < L - 4 || lo > R + 4;
  });
  const routes = links.map(({ e, path }) => {
    const a = path[0], b = path.at(-1);
    const pair = back.has(e) || edges.some((o) => o.from === e.to && o.to === e.from);
    const stops = [{ c: a.c, m: a.m + a.main / 2 }];
    for (let i = 1; i < path.length - 1; i++) {
      const lane = path[i];
      // The layers between boxes exist for labels. An arrow need not bend there:
      // it runs in one curve, and its label moves onto the curve.
      if (step === 2 && lane.rank % 2 && !pair) {
        const from = stops.at(-1), n = path[i + 1], to = { c: n.c, m: n.node ? n.m - n.main / 2 : n.start };
        const c = curveAt(from, to, lane.m);
        const lo = Math.min(lane.c, c), hi = Math.max(lane.c, c), half = lane.label ? lane.cross / 2 : 0;
        if (clear(lane.rank, lane, lo - half - 8, hi + half + 8) && (!lane.label || inFrames(lane.rank, lane, c - half, c + half))) {
          lane.c = c;
          continue;
        }
      }
      stops.push({ c: lane.c, m: lane.start });
      if (lane.end > lane.start) stops.push({ c: lane.c, m: lane.end });
    }
    stops.push({ c: b.c, m: b.m - b.main / 2 });
    const points = stops.map((p) => point(p.c, p.m));
    if (back.has(e)) points.reverse();
    const lane = path.find((it) => it.label);
    return { from: e.from, to: e.to, points, label: lane ? { text: e.label, ...box(lane) } : null };
  });
  // A label that moved may stick out past the boxes.
  const labels = routes.filter((e) => e.label).map((e) => e.label);
  const far = Math.max(cross, ...labels.map((l) => (down ? l.x + l.w : l.y + l.h)));
  return {
    dir,
    groups,
    w: down ? far : main,
    h: down ? main : far,
    nodes: [...items.values()].map((it) => ({ ...it.node, lines: it.lines, ...box(it) })),
    edges: routes,
  };
}

// Where the drawn curve between two stops is at `m` (see arrow() in main.js:
// both handles sit halfway along).
function curveAt(from, to, m) {
  const want = (m - from.m) / (to.m - from.m);
  let lo = 0, hi = 1;
  for (let i = 0; i < 20; i++) {
    const t = (lo + hi) / 2;
    if (1.5 * t - 1.5 * t * t + t * t * t < want) lo = t;
    else hi = t;
  }
  return from.c + (to.c - from.c) * (3 * lo * lo - 2 * lo * lo * lo);
}

// The scale that fits a drawing in a space, kept readable.
export function fit(drawing, width, height, margin = 24) {
  const s = Math.min((width - margin * 2) / drawing.w, (height - margin * 2) / drawing.h);
  return Math.max(0.6, Math.min(1.2, s));
}

// Down or right, whichever shows bigger in the space.
export function choose(drawings, width, height) {
  const raw = (d) => Math.min(1.2, width / (d.w + 48), height / (d.h + 48));
  return drawings.reduce((a, b) => (raw(b) > raw(a) * 1.05 ? b : a));
}
