/**
 * Workflow graph helpers. A workflow is { nodes, edges } in React Flow's shape:
 *   source  - the uploaded file (exactly one, id "source", cannot be deleted)
 *   step    - one cleaning step; data.params is the engine step, e.g. { type:'filter', ... }
 *   output  - a download point
 * Every node accepts at most ONE incoming connection, so the data feeding any node is a single
 * path back to the source. That path is exactly the ordered step list the Python engine runs.
 * One node may feed several others (branches).
 */
import { STEP_TYPES } from './components/steps.jsx';

export const SOURCE = 'source';
export const GAP_X = 300;
export const GAP_Y = 120;

const uid = () => 'n' + Math.random().toString(36).slice(2, 8);
const edge = (source, target) => ({ id: `${source}->${target}`, source, target });

export const sourceNode = (position = { x: 40, y: 40 }) => ({ id: SOURCE, type: 'source', position, data: {}, deletable: false });

export function makeNode(type, position = { x: 0, y: 0 }, id = uid()) {
  if (type === 'output') return { id, type: 'output', position, data: {} };
  return { id, type: 'step', position, data: { params: { type, ...STEP_TYPES[type].init() } } };
}

const byId = (g, id) => g.nodes.find((n) => n.id === id);
export const parentOf = (g, id) => g.edges.find((e) => e.target === id)?.source ?? null;
export const childrenOf = (g, id) => g.edges.filter((e) => e.source === id).map((e) => e.target);

export function descendants(g, id) {
  const seen = new Set();
  const stack = [id];
  while (stack.length) for (const c of childrenOf(g, stack.pop())) if (!seen.has(c)) { seen.add(c); stack.push(c); }
  return seen;
}

/** Node ids from the source down to `id`, or null when `id` is not connected to the source. */
export function pathIds(g, id) {
  const ids = [id];
  const seen = new Set([id]);
  let cur = id;
  while (cur !== SOURCE) {
    const p = parentOf(g, cur);
    if (!p || seen.has(p)) return null;
    ids.push(p); seen.add(p); cur = p;
  }
  return ids.reverse();
}

/** The engine steps that produce the data at `id` (outputs and the source add no step). */
export function opsFor(g, id) {
  const path = pathIds(g, id);
  if (!path) return null;
  return path.map((x) => byId(g, x)).filter((n) => n.type === 'step').map((n) => n.data.params);
}

/** Step node ids on the path to `id`, aligned 1:1 with opsFor(). */
export function stepIdsFor(g, id) {
  const path = pathIds(g, id);
  return path ? path.filter((x) => byId(g, x).type === 'step') : null;
}

/** Nodes with nothing after them that are connected to the source: what "Run" computes. */
export function endpoints(g) {
  return g.nodes.filter((n) => n.id !== SOURCE && childrenOf(g, n.id).length === 0 && pathIds(g, n.id)).map((n) => n.id);
}

/** Add a connection. Returns the new graph, or null if it is not allowed. */
export function connect(g, { source, target }) {
  if (!source || !target || source === target || target === SOURCE) return null;
  const s = byId(g, source);
  if (!s || !byId(g, target) || s.type === 'output') return null;
  if (descendants(g, target).has(source)) return null; // would create a loop
  const edges = g.edges.filter((e) => e.target !== target); // one input per node: replace the old one
  return { ...g, edges: [...edges, edge(source, target)] };
}

function shift(g, ids, dx) {
  return g.nodes.map((n) => (ids.has(n.id) ? { ...n, position: { x: n.position.x + dx, y: n.position.y } } : n));
}

/**
 * Add a step. Next to `afterId` it is spliced in when that node has exactly one thing after it
 * (everything downstream moves right), otherwise it starts a new branch.
 * With no `afterId` it goes at the end of the main path, just before the first output.
 */
export function addStep(g, afterId, type) {
  let anchor = afterId && byId(g, afterId) ? afterId : null;
  if (anchor && byId(g, anchor).type === 'output' && type !== 'output') anchor = parentOf(g, anchor) ?? SOURCE; // can't build after a download
  if (anchor && byId(g, anchor).type === 'output') anchor = null;
  if (!anchor) {
    const out = g.nodes.find((n) => n.type === 'output' && pathIds(g, n.id));
    anchor = out && type !== 'output' ? parentOf(g, out.id) : endpoints(g).find((id) => byId(g, id).type !== 'output') ?? SOURCE;
    if (!anchor) anchor = SOURCE;
  }
  const a = byId(g, anchor);
  const outs = childrenOf(g, anchor);
  const splice = type !== 'output' && outs.length === 1;
  const node = makeNode(type, { x: a.position.x + GAP_X, y: a.position.y + (splice ? 0 : outs.length * GAP_Y) });
  let nodes = g.nodes;
  let edges = g.edges;
  if (splice) {
    const next = outs[0];
    edges = [...edges.filter((e) => !(e.source === anchor && e.target === next)), edge(anchor, node.id), edge(node.id, next)];
    nodes = shift(g, new Set([next, ...descendants(g, next)]), GAP_X);
  } else {
    edges = [...edges, edge(anchor, node.id)];
  }
  return { graph: { nodes: [...nodes, node], edges }, id: node.id };
}

/** Insert several steps one after another at the end of the main path. */
export function addSteps(g, paramsList) {
  let graph = g;
  let last = null;
  for (const params of paramsList) {
    const r = addStep(graph, last, params.type);
    r.graph = { ...r.graph, nodes: r.graph.nodes.map((n) => (n.id === r.id ? { ...n, data: { params } } : n)) };
    graph = r.graph; last = r.id;
  }
  return { graph, id: last };
}

/** Delete a node. Its input is reconnected to what came after it, so the flow stays whole. */
export function removeNode(g, id) {
  if (id === SOURCE || !byId(g, id)) return g;
  const parent = parentOf(g, id);
  const kids = childrenOf(g, id);
  let edges = g.edges.filter((e) => e.source !== id && e.target !== id);
  if (parent) edges = [...edges, ...kids.map((k) => edge(parent, k))];
  return { nodes: g.nodes.filter((n) => n.id !== id), edges };
}

export function removeEdges(g, ids) {
  const drop = new Set(ids);
  return { ...g, edges: g.edges.filter((e) => !drop.has(e.id)) };
}

export function updateParams(g, id, patch) {
  return { ...g, nodes: g.nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, params: { ...n.data.params, ...patch } } } : n)) };
}

/** Tidy left-to-right tree layout. */
export function layout(g) {
  const pos = {};
  let row = 0;
  const seen = new Set();
  const go = (id, depth) => {
    seen.add(id);
    const kids = childrenOf(g, id).filter((k) => !seen.has(k));
    let y;
    if (!kids.length) y = row++;
    else { const ys = kids.map((k) => go(k, depth + 1)); y = (Math.min(...ys) + Math.max(...ys)) / 2; }
    pos[id] = { x: 40 + depth * GAP_X, y: 40 + y * GAP_Y };
    return y;
  };
  go(SOURCE, 0);
  for (const n of g.nodes) if (!pos[n.id]) pos[n.id] = { x: 40, y: 40 + row++ * GAP_Y }; // disconnected nodes go underneath
  return { ...g, nodes: g.nodes.map((n) => ({ ...n, position: pos[n.id] })) };
}

/** source -> steps... -> output, e.g. for an older saved step list. */
export function chainGraph(ops = []) {
  const nodes = [sourceNode()];
  const edges = [];
  let prev = SOURCE;
  for (const params of ops) {
    const n = { id: uid(), type: 'step', position: { x: 0, y: 0 }, data: { params } };
    nodes.push(n); edges.push(edge(prev, n.id)); prev = n.id;
  }
  const out = makeNode('output');
  nodes.push(out); edges.push(edge(prev, out.id));
  return layout({ nodes, edges });
}

/** Everything that changes what the workflow computes (not positions or selection). Used to tell if a re-run is needed. */
export const structKey = (g) =>
  JSON.stringify([g.nodes.map((n) => [n.id, n.type, n.data?.params ?? null]), g.edges.map((e) => [e.source, e.target])]);

/** Strip view-only fields before saving. */
export const serialize = (g) => ({
  nodes: g.nodes.map(({ id, type, position, data }) => ({ id, type, position, data: type === 'step' ? { params: data.params } : {} })),
  edges: g.edges.map(({ id, source, target }) => ({ id, source, target })),
});

/** Turn whatever the server returned into a valid graph. */
export function loadGraph(saved, ops) {
  if (saved?.nodes?.length && saved.edges) {
    const nodes = saved.nodes.filter((n) => ['source', 'step', 'output'].includes(n.type) && (n.type !== 'step' || STEP_TYPES[n.data?.params?.type]));
    if (!nodes.some((n) => n.id === SOURCE)) nodes.unshift(sourceNode());
    const ids = new Set(nodes.map((n) => n.id));
    const edges = saved.edges.filter((e) => ids.has(e.source) && ids.has(e.target));
    return { nodes: nodes.map((n) => (n.id === SOURCE ? { ...n, deletable: false } : n)), edges };
  }
  return chainGraph(Array.isArray(ops) ? ops.filter((o) => STEP_TYPES[o?.type]) : []);
}
