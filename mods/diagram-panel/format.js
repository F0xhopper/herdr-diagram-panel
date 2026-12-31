// The diagram file, and the words sent to an agent about it. No Herdr imports,
// so node can test it.

const MAX_NODES = 60;
const MAX_EDGES = 150;
const MAX_DEPTH = 4;
export const KINDS = ["service", "store", "queue", "person", "external", "decision"];
const isText = (v) => typeof v === "string" && v.trim() !== "";

// The file's text as { title, groups, nodes, edges, flows }. A box may hold a
// diagram of its own in `inside`, of the same shape. Throws an Error whose message is
// written for the person (and the agent) to fix the file by.
export function parse(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("The file is not valid JSON");
  }
  return level(raw, 1);
}

function level(raw, depth) {
  if (!Array.isArray(raw?.nodes) || raw.nodes.length === 0) throw new Error('"nodes" needs at least one box');
  if (raw.edges != null && !Array.isArray(raw.edges)) throw new Error('"edges" must be a list');
  if (raw.nodes.length > MAX_NODES) throw new Error(`${raw.nodes.length} boxes is too many (${MAX_NODES} at most)`);
  if ((raw.edges?.length ?? 0) > MAX_EDGES) throw new Error(`${raw.edges.length} arrows is too many (${MAX_EDGES} at most)`);

  const groups = (raw.groups ?? []).map((g, i) => {
    if (!isText(g?.id)) throw new Error(`Group ${i + 1} has no "id"`);
    return { id: g.id, label: isText(g.label) ? g.label.trim() : g.id };
  });
  if (new Set(groups.map((g) => g.id)).size < groups.length) throw new Error("Two groups have the same id");

  const ids = new Set();
  const nodes = raw.nodes.map((n, i) => {
    if (!isText(n?.id)) throw new Error(`Box ${i + 1} has no "id"`);
    if (ids.has(n.id)) throw new Error(`Two boxes have the id "${n.id}"`);
    ids.add(n.id);
    if (n.kind != null && !KINDS.includes(n.kind)) throw new Error(`Box "${n.id}" has kind "${n.kind}" (use ${KINDS.join(", ")})`);
    if (n.group != null && !groups.some((g) => g.id === n.group)) throw new Error(`Box "${n.id}" is in group "${n.group}", which is not in "groups"`);
    return {
      id: n.id,
      label: isText(n.label) ? n.label.trim() : n.id,
      sub: isText(n.sub) ? n.sub.trim() : "",
      kind: n.kind ?? "service",
      group: n.group ?? null,
      note: isText(n.note) ? n.note.trim() : "",
      file: isText(n.file) ? place(n.file.trim()) : null,
      strong: n.strong === true,
      inside: n.inside ? inner(n, depth) : null,
    };
  });
  const edges = (raw.edges ?? []).map((e, i) => {
    for (const end of ["from", "to"]) {
      if (!ids.has(e?.[end])) throw new Error(`Arrow ${i + 1} has "${end}": "${e?.[end] ?? ""}", which is not a box`);
    }
    return { from: e.from, to: e.to, label: isText(e.label) ? e.label.trim() : "" };
  });
  const joined = (a, b) => edges.some((e) => (e.from === a && e.to === b) || (e.from === b && e.to === a));
  const flows = (raw.flows ?? []).map((f, i) => {
    if (!Array.isArray(f?.steps) || !f.steps.length) throw new Error(`Flow ${i + 1} has no "steps"`);
    const title = isText(f.title) ? f.title.trim() : `Flow ${i + 1}`;
    const steps = f.steps.map((s, k) => {
      if (!joined(s?.from, s?.to)) throw new Error(`Flow "${title}", step ${k + 1}: no arrow joins "${s?.from ?? ""}" and "${s?.to ?? ""}"`);
      return { from: s.from, to: s.to, text: isText(s.text) ? s.text.trim() : "" };
    });
    return { title, steps };
  });
  return { title: isText(raw.title) ? raw.title.trim() : "Diagram", groups, nodes, edges, flows };
}

function inner(n, depth) {
  const label = isText(n.label) ? n.label.trim() : n.id;
  if (depth >= MAX_DEPTH) throw new Error(`"${label}" goes too deep (${MAX_DEPTH} levels at most)`);
  try {
    return { ...level(n.inside, depth + 1), title: label };
  } catch (e) {
    throw new Error(`Inside "${label}": ${e.message}`);
  }
}

// "src/api.go:42" or "src/api.go:42-60" as { path, line, end, text }.
export function place(text) {
  const m = text.match(/^(.*?):(\d+)(?:-(\d+))?$/);
  const line = m ? Number(m[2]) : null;
  return { path: m ? m[1] : text, line, end: m ? Number(m[3] ?? m[2]) : null, text };
}

// Every box at every level, as [key, node]; the key is its ids from the top.
export function everyBox(diagram, above = []) {
  return diagram.nodes.flatMap((n) => {
    const path = [...above, n.id];
    return [[path.join("/"), n], ...(n.inside ? everyBox(n.inside, path) : [])];
  });
}

// What is new, different or gone since `before`. Null when it is another
// diagram altogether, or nothing changed.
export function compare(before, after) {
  const was = new Map(everyBox(before)), now = new Map(everyBox(after));
  const kept = [...now.keys()].filter((k) => was.has(k));
  if (kept.length < was.size / 2) return null;
  const face = (n) => JSON.stringify([n.label, n.sub, n.kind, n.note, n.group]);
  const added = [...now.keys()].filter((k) => !was.has(k));
  const changed = kept.filter((k) => face(was.get(k)) !== face(now.get(k)));
  const removed = [...was].filter(([k]) => !now.has(k)).map(([, n]) => n.label);
  return added.length || changed.length || removed.length ? { added, changed, removed } : null;
}

// Every box that leads to `id` ("up") or that it leads to ("down"), following
// the arrows all the way.
export function trace(diagram, id, way) {
  const [near, far] = way === "up" ? ["to", "from"] : ["from", "to"];
  const found = new Set([id]);
  for (const at of found) for (const e of diagram.edges) if (e[near] === at) found.add(e[far]);
  return found;
}

// Sent when a box is asked about.
export function askMessage(diagram, node, question) {
  const what = question.trim() || "Tell me more about this.";
  const code = node.file ? `, ${node.file.text}` : "";
  return `About the "${node.label}" box (id: ${node.id}${code}) in your diagram "${diagram.title}": ${what}`;
}

// Sent by "Draw inside" on a box that has nothing inside yet.
export function insideMessage(diagram, node, path) {
  return `Go one level deeper: draw what is inside the "${node.label}" box (id: ${node.id}) of your diagram "${diagram.title}". Read its code first. Add it to that box in ${path} as "inside": an object with its own "nodes", "edges", "groups" and "flows", in the same format, and leave the rest of the file as it is.`;
}

// Sent when a flow's step is asked about.
export function stepMessage(diagram, flow, index, question) {
  const step = flow.steps[index], name = (id) => diagram.nodes.find((n) => n.id === id).label;
  const what = question.trim() || "Explain this step in more depth.";
  return `About step ${index + 1} of "${flow.title}" (${name(step.from)} to ${name(step.to)}) in your diagram "${diagram.title}": ${what}`;
}

export const SAMPLE = {
  title: "Checkout",
  groups: [{ id: "backend", label: "Backend" }],
  nodes: [
    { id: "user", label: "Shopper", kind: "person" },
    { id: "api", label: "Checkout API", sub: "Go, 3 replicas", group: "backend", strong: true, file: "services/checkout/main.go:42", note: "What it does, why it is there, what breaks if it is down.", inside: { nodes: [{ id: "handler", label: "Order handler", file: "services/checkout/order.go:18-60" }, { id: "outbox", label: "Outbox writer" }], edges: [{ from: "handler", to: "outbox" }] } },
    { id: "db", label: "Orders", sub: "Postgres", kind: "store", group: "backend" },
  ],
  edges: [{ from: "user", to: "api", label: "POST /orders" }, { from: "api", to: "db", label: "insert" }],
  flows: [{ title: "Place an order", steps: [{ from: "user", to: "api", text: "The cart is sent with an idempotency key." }, { from: "api", to: "db", text: "One transaction writes the order and its lines." }] }],
};

// Sent by the empty panel's button. It carries the whole format, so an agent
// needs nothing installed.
export function drawMessage(path) {
  return `Draw the system or flow we are discussing, in enough depth to understand how it really works. Write it as JSON to ${path} (make the file if it is missing). A panel beside this chat shows that file and redraws when it changes.

${JSON.stringify(SAMPLE)}

- Draw what is really there: read the code or the plan first, and use its real names.
- "kind" is one of ${KINDS.join(", ")}; leave it out for a service. "sub" is a short second line (technology, size). "note" is two to four sentences shown when I click the box: its job, why it exists, its limits or how it fails.
- "file" is the code behind the box, relative to the project, with its line or lines. I can open it from the box, and the panel flags files that are missing, so give it wherever there is code and never guess.
- "inside" is a diagram of what is in a box, in the same format. Use it for depth on the boxes that matter, instead of crowding the top level.
- "groups" are boundaries: a system, a network, a team. Use them where there is a real one.
- "flows" are paths I step through one arrow at a time. Add the main path and the ones that matter, such as a failure or a cache miss. Each step needs an arrow between its two boxes; a reply may go against the arrow.
- 6 to 15 boxes a level, short labels, "strong" on at most one box. The panel places everything itself.

When I ask about a box or a step in the panel, it arrives here as a message naming it. If the answer changes the picture, update the file.`;
}
