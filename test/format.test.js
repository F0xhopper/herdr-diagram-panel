import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse, place, everyBox, compare, trace, askMessage, stepMessage, drawMessage, SAMPLE } from "../mods/diagram-panel/format.js";

test("reads the example", () => {
  const d = parse(readFileSync(new URL("../examples/request.json", import.meta.url), "utf8"));
  assert.equal(d.nodes.length, 8);
  assert.equal(d.edges.length, 8);
});

test("the format shown to agents is itself valid", () => {
  const line = drawMessage("/x/t1.json").split("\n").find((l) => l.startsWith("{"));
  assert.equal(parse(line).nodes.length, 3);
});

test("says what is wrong with a file", () => {
  assert.throws(() => parse('{"nodes": ['), /not valid JSON/);
  assert.throws(() => parse('{"nodes":[{"id":"a","kind":"blob"}]}'), /has kind "blob"/);
  assert.throws(() => parse('{"nodes":[{"id":"a","group":"g"}]}'), /not in "groups"/);
  assert.throws(() => parse('{"nodes":[{"id":"a"},{"id":"b"}],"flows":[{"steps":[{"from":"a","to":"b"}]}]}'), /no arrow joins/);
  assert.throws(() => parse("{}"), /at least one box/);
  assert.throws(() => parse('{"nodes":[{"id":"a"},{"id":"a"}]}'), /Two boxes/);
  assert.throws(() => parse('{"nodes":[{"id":"a"}],"edges":[{"from":"a","to":"b"}]}'), /Arrow 1 has "to": "b"/);
});

test("a question names its box; an empty one asks for more", () => {
  const d = parse('{"title":"T","nodes":[{"id":"a","label":"API"}]}');
  assert.equal(askMessage(d, d.nodes[0], " why? "), 'About the "API" box (id: a) in your diagram "T": why?');
  assert.match(askMessage(d, d.nodes[0], ""), /Tell me more about this\.$/);
});

test("a question about a step names the step", () => {
  const d = parse(JSON.stringify(SAMPLE));
  assert.match(stepMessage(d, d.flows[0], 1, "why?"), /step 2 of "Place an order" \(Checkout API to Orders\).*: why\?$/);
});

const nest = (depth) => ({ nodes: [{ id: "a", ...(depth ? { inside: nest(depth - 1) } : {}) }] });

test("boxes hold diagrams, up to four levels", () => {
  assert.deepEqual(everyBox(parse(JSON.stringify(nest(3)))).map(([k]) => k), ["a", "a/a", "a/a/a", "a/a/a/a"]);
  assert.throws(() => parse(JSON.stringify(nest(4))), /too deep/);
  assert.throws(() => parse('{"nodes":[{"id":"a","label":"API","inside":{"nodes":[]}}]}'), /Inside "API"/);
});

test("reads a place in the code", () => {
  assert.deepEqual(place("src/a.go:4-9"), { path: "src/a.go", line: 4, end: 9, text: "src/a.go:4-9" });
  assert.equal(place("src/a.go").line, null);
});

const of = (...nodes) => parse(JSON.stringify({ nodes: nodes.map((n) => (typeof n === "string" ? { id: n } : n)) }));

test("says what changed", () => {
  assert.equal(compare(of("a", "b"), of("a", "b")), null);
  assert.deepEqual(compare(of("a", "b", "c"), of("a", { id: "b", note: "x" }, "d")), { added: ["d"], changed: ["b"], removed: ["c"] });
  assert.equal(compare(of("a", "b", "c"), of("x", "y", "z")), null, "another diagram");
});

test("traces arrows all the way, through loops", () => {
  const d = parse(JSON.stringify({ nodes: ["a", "b", "c", "d"].map((id) => ({ id })), edges: [["a", "b"], ["b", "c"], ["c", "b"], ["d", "c"]].map(([from, to]) => ({ from, to })) }));
  assert.deepEqual([...trace(d, "a", "down")].sort(), ["a", "b", "c"]);
  assert.deepEqual([...trace(d, "b", "up")].sort(), ["a", "b", "c", "d"]);
});

test("the example's links point at the start of what they name", () => {
  const d = parse(readFileSync(new URL("../examples/this-panel.json", import.meta.url), "utf8"));
  const linked = everyBox(d).filter(([, n]) => n.file);
  assert.ok(linked.length >= 9);
  for (const [key, { file }] of linked) {
    const line = readFileSync(new URL(`../${file.path}`, import.meta.url), "utf8").split("\n")[file.line - 1];
    assert.match(line, /^(export )?(const \w+ =|function)|^  (async )?\w+\(.*\) \{$/, `${key} at ${file.text}: ${line}`);
  }
});
