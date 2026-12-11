import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background, BackgroundVariant, Controls, MarkerType, ReactFlow, ReactFlowProvider,
  applyEdgeChanges, applyNodeChanges, useReactFlow,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  ArrowLeft, ChevronDown, ChevronUp, LayoutTemplate, PanelRightClose, PanelRightOpen, Play, Redo2, Save, Search, Sparkles, Table2, Trash2, Undo2,
} from 'lucide-react';
import { api } from '../api.js';
import {
  SOURCE, addStep, addSteps, connect, endpoints, layout, loadGraph, makeNode, opsFor, parentOf, pathIds, removeEdges,
  removeNode, serialize, stepIdsFor, structKey, updateParams,
} from '../graph.js';
import { qualityLabel, qualityScore } from '../quality.js';
import DataTable from './DataTable.jsx';
import { ICONS, OUTPUT_META } from './icons.jsx';
import { nodeTypes } from './nodes.jsx';
import { Fields, STEP_TYPES, columnsBefore } from './steps.jsx';

const PAGE_SIZE = 25;
const n = (x) => (x ?? 0).toLocaleString();
const metaOf = (type) => (type === 'output' ? OUTPUT_META : STEP_TYPES[type]);
const stepLabel = (o) => STEP_TYPES[o.type]?.label ?? o.type;
const GROUPS = [
  ['Clean', ['remove_duplicates', 'drop_nulls', 'fill_nulls']],
  ['Transform', ['convert_type', 'format_text']],
  ['Filter', ['filter']],
  ['Columns', ['drop_columns', 'rename_column']],
  ['Download', ['output']],
];
const mk = (type, patch = {}) => ({ type, ...STEP_TYPES[type].init(), ...patch });
const withSelection = (g, id) => ({ ...g, nodes: g.nodes.map((x) => ({ ...x, selected: x.id === id })) });

/** Suggested steps for what is still wrong with the data, in a safe run order. */
function suggestions(profile, ops) {
  const out = [];
  const cols = profile.column_info;
  const text = cols.filter((c) => c.type === 'text');
  if (text.length && !ops.some((o) => o.type === 'format_text' && o.action === 'trim')) {
    out.push({ key: 'trim', order: 0, title: 'Trim extra spaces in text columns', steps: text.map((c) => mk('format_text', { column: c.name, action: 'trim' })) });
  }
  if (profile.duplicate_rows > 0) out.push({ key: 'dup', order: 1, title: `Remove ${n(profile.duplicate_rows)} duplicate rows`, steps: [mk('remove_duplicates')] });
  for (const c of cols.filter((c) => c.suggested_type)) {
    const label = { integer: 'numbers', float: 'numbers', datetime: 'dates', boolean: 'yes/no' }[c.suggested_type];
    out.push({ key: `t-${c.name}`, order: 2, title: `Turn “${c.name}” into ${label}`, steps: [mk('convert_type', { column: c.name, to: c.suggested_type })] });
  }
  for (const c of cols.filter((c) => c.nulls > 0)) {
    const num = c.type === 'integer' || c.type === 'float';
    out.push({ key: `b-${c.name}`, order: 3, title: `Fill ${n(c.nulls)} blanks in “${c.name}”`, steps: [mk('fill_nulls', { columns: [c.name], strategy: num ? 'median' : 'mode' })] });
  }
  return out.sort((a, b) => a.order - b.order);
}

function Score({ score }) {
  const [label, tone] = qualityLabel(score);
  return <div className={`score ${tone}`} title="Quality score"><span className="scorenum">{score}</span><strong>{label}</strong></div>;
}

function PaletteItem({ type, onAdd }) {
  const meta = metaOf(type);
  const Icon = ICONS[type];
  return (
    <button
      className="pitem" title={meta.desc} draggable
      onDragStart={(e) => { e.dataTransfer.setData('application/dc-step', type); e.dataTransfer.effectAllowed = 'move'; }}
      onClick={() => onAdd(type)}
    >
      <span className="nicon"><Icon size={16} strokeWidth={1.8} /></span>
      <span>{meta.label}</span>
    </button>
  );
}

function Editor({ file, onBack }) {
  const { screenToFlowPosition, fitView } = useReactFlow();
  const [graph, setGraph] = useState(null);
  const [original, setOriginal] = useState(null);
  const [history, setHistory] = useState([]);
  const [past, setPast] = useState([]);
  const [future, setFuture] = useState([]);
  const [run, setRun] = useState(null); // { key, results, errors } from the last Run
  const [running, setRunning] = useState(false);
  const [node, setNode] = useState(null);
  const [nodeErr, setNodeErr] = useState('');
  const [nodeLoading, setNodeLoading] = useState(false);
  const [tab, setTab] = useState('steps');
  const [panelOpen, setPanelOpen] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState({ by: '', dir: 'asc' });
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const seq = useRef(0);
  const lastPush = useRef(0);
  const dragSnap = useRef(null);
  const graphRef = useRef(null);
  graphRef.current = graph;

  const loadHistory = () => api.operations(file.id).then((r) => { setHistory(r.history); return r; });

  useEffect(() => {
    Promise.all([api.preview(file.id, [], 1, 1), loadHistory()])
      .then(([orig, h]) => { setOriginal(orig); setGraph(loadGraph(h.graph, h.active)); })
      .catch((e) => setError(e.message));
  }, [file.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const selId = graph?.nodes.find((x) => x.selected)?.id ?? null;
  const selNode = graph?.nodes.find((x) => x.id === selId) ?? null;
  const key = graph ? structKey(graph) : '';
  const stepCount = graph ? graph.nodes.filter((x) => x.type === 'step').length : 0;
  const stale = run ? run.key !== key : stepCount > 0;

  // ---- data for the selected node (only a view; never re-runs the workflow) ----
  useEffect(() => {
    const g = graphRef.current;
    if (!g || !selId) { setNode(null); return undefined; }
    const ops = opsFor(g, selId);
    if (ops === null || (selId !== SOURCE && (stale || !run))) { setNode(null); setNodeErr(''); return undefined; }
    const mine = ++seq.current;
    setNodeLoading(true);
    const t = setTimeout(() => {
      api.preview(file.id, ops, page, PAGE_SIZE, { sortBy: sort.by, sortDir: sort.dir, search })
        .then((r) => { if (mine === seq.current) { setNode(r); setNodeErr(''); } })
        .catch((e) => { if (mine === seq.current) { setNode(null); setNodeErr(e.message); } })
        .finally(() => { if (mine === seq.current) setNodeLoading(false); });
    }, 150);
    return () => clearTimeout(t);
  }, [selId, run, stale, page, sort, search, file.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- history (undo/redo) ----
  const pushPast = (snap) => { setPast((p) => [...p.slice(-49), snap]); setFuture([]); };
  const commit = (next, { merge = false } = {}) => {
    if (!merge || Date.now() - lastPush.current > 800) pushPast(graph);
    lastPush.current = Date.now();
    setGraph(next); setNotice('');
  };
  const undo = () => { lastPush.current = 0; setFuture((f) => [graph, ...f]); setGraph(past[past.length - 1]); setPast((p) => p.slice(0, -1)); };
  const redo = () => { lastPush.current = 0; setPast((p) => [...p, graph]); setGraph(future[0]); setFuture((f) => f.slice(1)); };

  const resetView = () => { setPage(1); setSearch(''); setSort({ by: '', dir: 'asc' }); };
  const choose = (id, nextTab = 'settings') => { setGraph((g) => withSelection(g, id)); setTab(nextTab); setPanelOpen(true); resetView(); setNotice(''); setError(''); };

  // ---- canvas events ----
  const onNodesChange = useCallback((changes) => {
    setGraph((g) => g && { ...g, nodes: applyNodeChanges(changes.filter((c) => c.type !== 'remove'), g.nodes) });
  }, []);
  const onEdgesChange = useCallback((changes) => {
    setGraph((g) => g && { ...g, edges: applyEdgeChanges(changes.filter((c) => c.type !== 'remove'), g.edges) });
  }, []);
  const onConnect = (conn) => { const next = connect(graph, conn); if (next) commit(next); };
  const isValidConnection = useCallback((conn) => connect(graphRef.current, conn) !== null, []);
  const onNodesDelete = (deleted) => commit(deleted.reduce((g, d) => removeNode(g, d.id), graph));
  const onEdgesDelete = (deleted) => commit(removeEdges(graph, deleted.map((e) => e.id)));
  const onNodeClick = (_e, nd) => { setTab('settings'); setPanelOpen(true); if (nd.id !== selId) resetView(); };
  const onDragOver = (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; };
  const onDrop = (e) => {
    e.preventDefault();
    const type = e.dataTransfer.getData('application/dc-step');
    if (!type || !metaOf(type)) return;
    const nd = { ...makeNode(type, screenToFlowPosition({ x: e.clientX, y: e.clientY })), selected: true };
    commit({ ...graph, nodes: [...graph.nodes.map((x) => ({ ...x, selected: false })), nd] });
    setTab('settings'); resetView();
  };

  const addFromPalette = (type) => {
    const r = addStep(graph, selId, type);
    commit(withSelection(r.graph, r.id));
    setTab('settings'); resetView();
    setTimeout(() => fitView({ duration: 250, padding: 0.3 }), 50);
  };
  const addSuggested = (steps) => {
    const r = addSteps(graph, steps);
    commit(withSelection(r.graph, r.id));
    setTimeout(() => fitView({ duration: 250, padding: 0.3 }), 50);
  };
  const remove = (id) => { commit(removeNode(graph, id)); resetView(); };
  const tidy = () => { commit(layout(graph)); setTimeout(() => fitView({ duration: 300, padding: 0.3 }), 50); };

  // ---- run ----
  async function runWorkflow() {
    const g = graph;
    const ends = endpoints(g);
    if (!ends.length) { setError('Add a step and connect it to your file first.'); return; }
    setRunning(true); setError(''); setNotice('');
    const results = {};
    const errors = {};
    await Promise.all(ends.map(async (end) => {
      const ids = stepIdsFor(g, end);
      const ops = opsFor(g, end);
      const record = (r) => r.log.forEach((l, i) => { results[ids[i]] = { rows_before: l.rows_before, rows_after: l.rows_after, note: l.note }; });
      try {
        const r = await api.preview(file.id, ops, 1, 1);
        record(r);
        results[end] = { ...(results[end] || {}), rows_after: r.total_rows, profile: r.profile };
      } catch (e) {
        const m = /^Step (\d+)/.exec(e.message);
        const k = m ? Number(m[1]) - 1 : -1;
        if (ids[k]) {
          errors[ids[k]] = e.message;
          if (k > 0) { try { record(await api.preview(file.id, ops.slice(0, k), 1, 1)); } catch { /* keep the error above */ } }
        } else errors[end] = e.message;
      }
    }));
    setRun({ key: structKey(g), results, errors });
    setRunning(false);
  }

  async function act(name, fn, done) {
    setBusy(name); setError(''); setNotice('');
    try { await fn(); setNotice(done); await loadHistory(); } catch (e) { setError(e.message); } finally { setBusy(''); }
  }
  const saveWorkflow = () => {
    const end = endpoints(graph)[0];
    return act('save', () => api.saveOps(file.id, end ? opsFor(graph, end) : [], serialize(graph)), 'Workflow saved.');
  };

  // ---- derived display data ----
  const orig = original?.profile;
  const origCols = useMemo(() => orig?.column_info.map((c) => c.name) ?? [], [orig]);
  const displayNodes = useMemo(() => {
    if (!graph) return [];
    return graph.nodes.map((nd) => {
      let stat = null;
      if (nd.id === SOURCE) stat = { rows: orig.rows };
      else if (run && !stale && run.results[nd.id]) {
        const r = run.results[nd.id];
        stat = { rows: r.rows_after, delta: r.rows_before !== undefined ? r.rows_after - r.rows_before : null };
      }
      const orphan = nd.id !== SOURCE && pathIds(graph, nd.id) === null;
      return { ...nd, data: { ...nd.data, fileName: file.original_name, stat, orphan, error: !stale && run?.errors[nd.id], onAdd: (id) => choose(id, 'steps') } };
    });
  }, [graph, run, stale, orig, file.original_name]); // eslint-disable-line react-hooks/exhaustive-deps

  const displayEdges = useMemo(() => {
    if (!graph) return [];
    return graph.edges.map((e) => {
      const rows = e.source === SOURCE ? orig.rows : run && !stale ? run.results[e.source]?.rows_after : undefined;
      return {
        ...e, animated: running, markerEnd: { type: MarkerType.ArrowClosed, color: '#a1a1aa' }, style: { stroke: '#a1a1aa', strokeWidth: 2 },
        label: rows === undefined ? undefined : `${n(rows)} rows`, labelStyle: { fontSize: 11, fill: '#71717a' },
        labelBgStyle: { fill: '#fff' }, labelBgPadding: [6, 3], labelBgBorderRadius: 8,
      };
    });
  }, [graph, run, stale, running, orig]);

  if (error && !original) return <div className="pad"><button className="btn ghost" onClick={onBack}><ArrowLeft size={16} /> Datasets</button><div className="error">{error}</div></div>;
  if (!graph || !original) return <p className="muted pad">Loading…</p>;

  const mainEnd = endpoints(graph)[0];
  const mainOps = mainEnd ? opsFor(graph, mainEnd) : [];
  const baseProfile = run && !stale && mainEnd && run.results[mainEnd]?.profile ? run.results[mainEnd].profile : orig;
  const todo = stale ? [] : suggestions(baseProfile, mainOps);
  const selOps = selId ? opsFor(graph, selId) : null;
  const selResult = selId && run && !stale ? run.results[selId] : null;
  const selError = selId && !stale ? run?.errors[selId] : null;
  const canDownload = !stale && !!run && !running && !selError && !!selResult && !busy;
  const runButton = (
    <button className="btn run" disabled={running || endpoints(graph).length === 0} onClick={runWorkflow}><Play size={14} /> {running ? 'Running…' : 'Run'}</button>
  );
  const upstreamOps = selNode?.type === 'step' ? opsFor(graph, parentOf(graph, selId)) ?? [] : [];

  // ---------------- right panel ----------------
  const anchorName = !selNode ? '' : selNode.type === 'source' ? 'Your file' : selNode.type === 'output' ? 'Download' : STEP_TYPES[selNode.data.params.type].label;
  const stepsTab = (
    <div className="palette">
      {GROUPS.map(([title, types]) => (
        <div key={title} className="pgroup">
          <div className="pgrouptitle">{title}</div>
          {types.map((t) => <PaletteItem key={t} type={t} onAdd={addFromPalette} />)}
        </div>
      ))}
    </div>
  );

  let settingsTab;
  if (!selNode) {
    settingsTab = <p className="muted pad-sm">Select a step</p>;
  } else if (selNode.type === 'source') {
    settingsTab = (
      <>
        <Score score={qualityScore(baseProfile)} />
        <div className="mini">{n(baseProfile.rows)} rows · {baseProfile.columns} columns · {n(baseProfile.null_cells)} blank · {n(baseProfile.duplicate_rows)} duplicates</div>
        {todo.length > 0 && (
          <>
            <h4>Suggestions</h4>
            <div className="suggest">
              {todo.map((t) => <div key={t.key} className="srow"><span>{t.title}</span><button className="btn sm" onClick={() => addSuggested(t.steps)}>Add</button></div>)}
            </div>
            {todo.length > 1 && <button className="btn primary wide" onClick={() => addSuggested(todo.flatMap((t) => t.steps))}><Sparkles size={14} /> Add all</button>}
          </>
        )}
        <h4>Columns</h4>
        <div className="collist">
          {orig.column_info.map((c) => (
            <div key={c.name} className="colrow"><strong>{c.name}</strong><span className="muted">{c.type}{c.nulls ? ` · ${c.nulls} blank` : ''}</span></div>
          ))}
        </div>
      </>
    );
  } else if (selNode.type === 'step') {
    const p = selNode.data.params;
    const Icon = ICONS[p.type];
    settingsTab = (
      <>
        <div className="ptitlebar">
          <span className="nicon"><Icon size={16} /></span>
          <h3 className="ptitle">{STEP_TYPES[p.type].label}</h3>
          <span className="spacer" />
          <button className="btn ghost danger icon" onClick={() => remove(selId)} title="Delete" aria-label="Delete"><Trash2 size={14} /></button>
        </div>
        {selOps === null && <div className="error">Not connected</div>}
        <div className="settings"><Fields step={p} set={(patch) => commit(updateParams(graph, selId, patch), { merge: true })} cols={columnsBefore(origCols, upstreamOps, upstreamOps.length)} /></div>
        {selError && <div className="error" role="alert">{selError}</div>}
        {selResult && !selError && <div className="notice">{selResult.note}</div>}
      </>
    );
  } else {
    const after = selResult?.profile;
    const rows = after ? [['Rows', orig.rows, after.rows], ['Columns', orig.columns, after.columns], ['Blank cells', orig.null_cells, after.null_cells],
      ['Duplicates', orig.duplicate_rows, after.duplicate_rows], ['Quality', qualityScore(orig), qualityScore(after)]] : [];
    settingsTab = (
      <>
        <div className="ptitlebar"><h3 className="ptitle">Download</h3><span className="spacer" />
          <button className="btn ghost danger icon" onClick={() => remove(selId)} title="Delete" aria-label="Delete"><Trash2 size={14} /></button></div>
        {selOps === null && <div className="error">Not connected</div>}
        {stale && selOps !== null && <div className="error" role="status">Run the workflow first</div>}
        {selError && <div className="error" role="alert">{selError}</div>}
        {error && <div className="error" role="alert">{error}</div>}
        {notice && <div className="notice" role="status">{notice}</div>}
        <div className="dlrow">
          <button className="btn primary" disabled={!canDownload} onClick={() => act('csv', () => api.exportFile(file.id, selOps, 'csv', serialize(graph)), 'CSV downloaded.')}>{busy === 'csv' ? 'Preparing…' : 'CSV'}</button>
          <button className="btn primary" disabled={!canDownload} onClick={() => act('xlsx', () => api.exportFile(file.id, selOps, 'xlsx', serialize(graph)), 'Excel downloaded.')}>{busy === 'xlsx' ? 'Preparing…' : 'Excel'}</button>
        </div>
        {after && (
          <>
            <h4>Before / after</h4>
            <table className="compare">
              <tbody>{rows.map(([label, a, b]) => {
                const d = b - a;
                const good = label === 'Quality' ? d > 0 : d < 0;
                return <tr key={label}><td>{label}</td><td className="num muted">{n(a)}</td><td className="num"><strong>{n(b)}</strong></td><td className={`num ${d === 0 ? 'muted' : good ? 'goodtext' : ''}`}>{d === 0 ? '—' : `${d > 0 ? '+' : '−'}${n(Math.abs(d))}`}</td></tr>;
              })}</tbody>
            </table>
          </>
        )}
        {history.length > 0 && <h4>Versions</h4>}
        {history.length > 0 && (
          <div className="versions">
            {history.slice(0, 10).map((h) => (
              <div key={h.id} className="vrow">
                <div><strong>{h.exported_format ? `Downloaded ${h.exported_format.toUpperCase()}` : 'Saved'}</strong><div className="muted small">{new Date(h.created_at).toLocaleString()} · {h.ops.map(stepLabel).join(' → ') || 'no steps'}</div></div>
                <button className="btn sm" onClick={() => { commit(loadGraph(h.graph, h.ops)); setRun(null); }}>Restore</button>
              </div>
            ))}
          </div>
        )}
      </>
    );
  }

  return (
    <div className="wf2">
      <header className="wfbar">
        <button className="btn ghost icon" onClick={onBack} title="Datasets" aria-label="Datasets"><ArrowLeft size={16} /></button>
        <h1 className="filename">{file.original_name}</h1>
        {stale && stepCount > 0 && <span className="dot" title="Not run yet" />}
        <span className="spacer" />
        <button className="btn ghost icon" disabled={!past.length} onClick={undo} title="Undo" aria-label="Undo"><Undo2 size={16} /></button>
        <button className="btn ghost icon" disabled={!future.length} onClick={redo} title="Redo" aria-label="Redo"><Redo2 size={16} /></button>
        <button className="btn ghost icon" onClick={tidy} title="Tidy layout" aria-label="Tidy layout"><LayoutTemplate size={16} /></button>
        <button className="btn" disabled={!!busy} onClick={saveWorkflow}><Save size={14} /> Save</button>
        {runButton}
      </header>

      <div className="canvasarea" onDrop={onDrop} onDragOver={onDragOver}>
        <div className="canvaswrap">
        <ReactFlow
          nodes={displayNodes} edges={displayEdges} nodeTypes={nodeTypes}
          onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect} isValidConnection={isValidConnection}
          onNodesDelete={onNodesDelete} onEdgesDelete={onEdgesDelete} onNodeClick={onNodeClick}
          onNodeDragStart={() => { dragSnap.current = graphRef.current; }}
          onNodeDragStop={() => { if (dragSnap.current) { pushPast(dragSnap.current); dragSnap.current = null; } }}
          onPaneClick={() => setGraph((g) => withSelection(g, null))}
          fitView fitViewOptions={{ padding: 0.3, maxZoom: 1 }} minZoom={0.3} maxZoom={1.6} deleteKeyCode={['Backspace', 'Delete']}
        >
          <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} color="#d4d4d8" />
          <Controls position="bottom-left" showInteractive={false} />
        </ReactFlow>

        <aside className={`rpanel ${panelOpen ? '' : 'closed'}`}>
          <div className="rtabs">
            <button className={tab === 'steps' ? 'on' : ''} onClick={() => setTab('steps')}>Steps</button>
            <button className={tab === 'settings' ? 'on' : ''} onClick={() => setTab('settings')}>Settings</button>
            <span className="spacer" />
            <button className="collapse" onClick={() => setPanelOpen(false)} title="Hide panel"><PanelRightClose size={17} /></button>
          </div>
          <div className="rbody">{tab === 'steps' ? stepsTab : settingsTab}</div>
        </aside>
        {!panelOpen && <button className="btn icon reopen" onClick={() => setPanelOpen(true)} title="Show panel" aria-label="Show panel"><PanelRightOpen size={16} /></button>}
        </div>

        <section className={`drawer ${drawerOpen ? 'open' : ''}`}>
          <div className="drawerbar" onClick={() => setDrawerOpen((o) => !o)}>
            <Table2 size={14} className="muted" /><strong>{selNode ? anchorName : 'Data'}</strong>
            {node && <span className="muted">· {n(node.matched_rows ?? node.total_rows)} rows</span>}
            <span className="spacer" />
            {drawerOpen && node && (
              <span className="searchbox" onClick={(e) => e.stopPropagation()}>
                <Search size={14} /><input type="search" placeholder="Search rows" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
              </span>
            )}
            {drawerOpen ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
          </div>
          {drawerOpen && (
            <div className="drawerbody">
              {selNode && selOps !== null && selNode.type !== 'source' && (stale || !run) && (
                <div className="runprompt">{runButton}</div>
              )}
              {nodeErr && <div className="error">{nodeErr}</div>}
              {node && !nodeErr && (
                <DataTable columns={node.columns} rows={node.rows} page={node.page} pageSize={node.page_size} total={node.matched_rows ?? node.total_rows}
                  onPage={setPage} onSort={(col) => { setSort((s) => (s.by === col ? (s.dir === 'asc' ? { by: col, dir: 'desc' } : { by: '', dir: 'asc' }) : { by: col, dir: 'asc' })); setPage(1); }} sortBy={sort.by} sortDir={sort.dir} />
              )}
              {nodeLoading && !node && <p className="muted pad-sm">Loading…</p>}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default function Workspace(props) {
  return <ReactFlowProvider><Editor {...props} /></ReactFlowProvider>;
}
