import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse, askMessage, stepMessage, drawMessage, SAMPLE } from "../mods/diagram-panel/format.js";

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
