import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse } from "../mods/diagram-panel/format.js";
import { layout, wrap } from "../mods/diagram-panel/layout.js";

const example = parse(readFileSync(new URL("../examples/request.json", import.meta.url), "utf8"));
const orders = parse(readFileSync(new URL("../examples/orders.json", import.meta.url), "utf8"));
const graph = (nodes, edges) => parse(JSON.stringify({
  nodes: nodes.map((id) => ({ id })), edges: edges.map(([from, to, label]) => ({ from, to, label })),
}));
const overlap = (a, b) => a.x < b.x + b.w - 0.01 && b.x < a.x + a.w - 0.01 && a.y < b.y + b.h - 0.01 && b.y < a.y + a.h - 0.01;

function sound(diagram) {
  for (const dir of ["down", "right"]) {
    const d = layout(diagram, dir);
    const things = [...d.nodes, ...d.edges.filter((e) => e.label).map((e) => e.label)];
    for (const t of things) {
      assert.ok(t.x >= -0.01 && t.y >= -0.01 && t.x + t.w <= d.w + 0.01 && t.y + t.h <= d.h + 0.01, "inside the drawing");
      for (const u of things) if (t !== u) assert.ok(!overlap(t, u), `${JSON.stringify(t)} over ${JSON.stringify(u)}`);
    }
    const home = new Map(diagram.nodes.map((n) => [n.id, n.group]));
    for (const g of d.groups) {
      for (const h of d.groups) if (g !== h) assert.ok(!overlap(g, h), `${dir}: frames ${g.id} and ${h.id} overlap`);
      for (const n of d.nodes) {
        const inside = n.x >= g.x && n.y >= g.y && n.x + n.w <= g.x + g.w && n.y + n.h <= g.y + g.h;
        assert.ok(home.get(n.id) === g.id ? inside : !overlap(n, g), `${dir}: ${n.id} and frame ${g.id}`);
      }
    }
    for (const e of d.edges) assert.ok(e.points.flat().every(Number.isFinite));
  }
}

test("nothing overlaps", () => {
  sound(example);
  sound(orders);
  const panel = parse(readFileSync(new URL("../examples/this-panel.json", import.meta.url), "utf8"));
  sound(panel);
  sound(panel.nodes.find((n) => n.inside).inside);
  sound(graph(["a"], []));
  sound(graph(["a", "b", "c"], []));
});

test("loops, self arrows and long arrows", () => {
  const g = graph(["a", "b", "c", "d"], [["a", "b"], ["b", "a"], ["b", "c", "then"], ["c", "a"], ["d", "d"], ["a", "c"]]);
  sound(g);
  assert.equal(layout(g).edges.length, 5);
});

test("arrows start and end on their boxes", () => {
  const d = layout(graph(["a", "b"], [["a", "b"], ["b", "a"]]));
  const box = Object.fromEntries(d.nodes.map((n) => [n.id, n]));
  const [go, back] = d.edges;
  assert.equal(go.points[0][1], box.a.y + box.a.h);
  assert.equal(go.points.at(-1)[1], box.b.y);
  assert.equal(back.points[0][1], box.b.y);
  assert.equal(back.points.at(-1)[1], box.a.y + box.a.h);
});

test("60 boxes lay out quickly", () => {
  const ids = Array.from({ length: 60 }, (_, i) => `n${i}`);
  const g = graph(ids, ids.slice(1).map((id, i) => [`n${i >> 1}`, id]));
  const from = performance.now();
  sound(g);
  assert.ok(performance.now() - from < 250);
});

test("long labels wrap", () => assert.ok(wrap("a fairly long label that has to wrap").length > 1));

test("random grouped diagrams keep every rule", () => {
  let seed = 7;
  const rand = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 150; i++) {
    const n = 3 + rand(16);
    sound(parse(JSON.stringify({
      groups: [{ id: "g0" }, { id: "g1" }, { id: "g2", label: "A group with a long name" }],
      nodes: Array.from({ length: n }, (_, k) => ({ id: `n${k}`, label: `Box ${k}`, ...(rand(4) ? { group: `g${rand(3)}` } : {}) })),
      edges: Array.from({ length: n + rand(6) }, () => ({ from: `n${rand(n)}`, to: `n${rand(n)}`, label: rand(2) ? "calls" : "" })),
    })));
  }
});
