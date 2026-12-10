import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { qualityLabel, qualityScore } from '../quality.js';
import DataTable from './DataTable.jsx';
import Flow from './Flow.jsx';
import { Fields, STEP_TYPES, columnsBefore } from './steps.jsx';

const PAGE_SIZE = 25;
const mk = (type, patch = {}) => ({ type, ...STEP_TYPES[type].init(), ...patch });
const n = (x) => (x ?? 0).toLocaleString();
const stepName = (o) => STEP_TYPES[o.type]?.label ?? o.type;

/** Suggested steps based on what is still wrong with the data. `order` decides the safe run order for "apply all". */
function suggestions(profile, ops) {
  const out = [];
  const cols = profile.column_info;
  const text = cols.filter((c) => c.type === 'text');
  if (text.length && !ops.some((o) => o.type === 'format_text' && o.action === 'trim')) {
    out.push({ key: 'trim', order: 0, title: 'Trim extra spaces in text columns', fixes: text.map((c) => mk('format_text', { column: c.name, action: 'trim' })) });
  }
  if (profile.duplicate_rows > 0) out.push({ key: 'dup', order: 1, title: `Remove ${n(profile.duplicate_rows)} duplicate rows`, fixes: [mk('remove_duplicates')] });
  for (const c of cols.filter((c) => c.suggested_type)) {
    const label = { integer: 'numbers', float: 'numbers', datetime: 'dates', boolean: 'yes/no' }[c.suggested_type];
    out.push({ key: `t-${c.name}`, order: 2, title: `Turn “${c.name}” into ${label}`, fixes: [mk('convert_type', { column: c.name, to: c.suggested_type })] });
  }
  for (const c of cols.filter((c) => c.nulls > 0)) {
    const num = c.type === 'integer' || c.type === 'float';
    out.push({ key: `b-${c.name}`, order: 3, title: `Fill ${n(c.nulls)} blanks in “${c.name}”`, fixes: [mk('fill_nulls', { columns: [c.name], strategy: num ? 'median' : 'mode' })] });
  }
  return out;
}

function Score({ score }) {
  const [label, tone] = qualityLabel(score);
  return <div className={`score ${tone}`}><div className="scorenum">{score}</div><div><strong>{label}</strong><div className="muted small">quality score</div></div></div>;
}

export default function Workspace({ file, onBack }) {
  const [ops, setOps] = useState(null); // the workflow being edited
  const [ranOps, setRanOps] = useState([]); // the workflow as of the last Run
  const [runKey, setRunKey] = useState(0);
  const [running, setRunning] = useState(false);
  const [original, setOriginal] = useState(null);
  const [node, setNode] = useState(null); // data at the selected node
  const [full, setFull] = useState(null); // result of the whole workflow
  const [nodeErr, setNodeErr] = useState('');
  const [fullErr, setFullErr] = useState('');
  const [history, setHistory] = useState([]);
  const [past, setPast] = useState([]);
  const [future, setFuture] = useState([]);
  const [sel, setSel] = useState('source'); // 'source' | index | 'output'
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState({ by: '', dir: 'asc' });
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const seq = useRef(0);
  const lastPush = useRef(0);

  const loadHistory = () => api.operations(file.id).then((r) => { setHistory(r.history); return r; });

  useEffect(() => {
    Promise.all([api.preview(file.id, [], 1, 1), loadHistory()])
      .then(([orig, h]) => { setOriginal(orig); setOps(h.active); })
      .catch((e) => setError(e.message));
  }, [file.id]);

  // how many steps feed the selected node (the table shows the data *after* that node)
  const upTo = ops === null ? 0 : sel === 'source' ? 0 : sel === 'output' ? ranOps.length : Math.min(sel + 1, ranOps.length);

  // Nothing runs while you edit. This fetches only after "Run workflow" or when you change what you're viewing.
  useEffect(() => {
    if (ops === null) return;
    const mine = ++seq.current;
    setRunning(true);
    const t = setTimeout(() => {
      const nodeReq = api.preview(file.id, ranOps.slice(0, upTo), page, PAGE_SIZE, { sortBy: sort.by, sortDir: sort.dir, search });
      const fullReq = upTo === ranOps.length ? nodeReq : api.preview(file.id, ranOps, 1, 1);
      nodeReq.then((r) => { if (mine === seq.current) { setNode(r); setNodeErr(''); } }).catch((e) => { if (mine === seq.current) setNodeErr(e.message); });
      fullReq.then((r) => { if (mine === seq.current) { setFull(r); setFullErr(''); } }).catch((e) => { if (mine === seq.current) setFullErr(e.message); });
      Promise.allSettled([nodeReq, fullReq]).then(() => { if (mine === seq.current) setRunning(false); });
    }, 200);
    return () => clearTimeout(t);
  }, [runKey, upTo, page, sort, search, file.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const runWorkflow = () => { setRanOps(ops); setRunKey((k) => k + 1); setPage(1); setNotice(''); setError(''); };

  // Undo/redo. Only rapid edits to a step's settings (typing) merge into one undo step; add/delete/move never do.
  const changeOps = (next, { merge = false } = {}) => {
    if (!merge || Date.now() - lastPush.current > 800) setPast((p) => [...p.slice(-49), ops]);
    lastPush.current = Date.now();
    setFuture([]); setOps(next); setPage(1); setNotice('');
  };
  const undo = () => { lastPush.current = 0; setFuture((f) => [ops, ...f]); setOps(past[past.length - 1]); setPast((p) => p.slice(0, -1)); setSel('source'); setPage(1); };
  const redo = () => { lastPush.current = 0; setPast((p) => [...p, ops]); setOps(future[0]); setFuture((f) => f.slice(1)); setSel('source'); setPage(1); };

  const select = (s) => { setSel(s); setPage(1); setSearch(''); setSort({ by: '', dir: 'asc' }); setNotice(''); setError(''); };
  const insert = (i, type) => { changeOps([...ops.slice(0, i), mk(type), ...ops.slice(i)]); setSel(i); setPage(1); setSearch(''); setSort({ by: '', dir: 'asc' }); };
  const remove = (i) => { changeOps(ops.filter((_, j) => j !== i)); setSel(ops.length > 1 ? Math.max(0, i - 1) : 'source'); };
  const move = (i, d) => { const next = [...ops]; [next[i], next[i + d]] = [next[i + d], next[i]]; changeOps(next); setSel(i + d); };
  const onSort = (col) => { setSort((s) => (s.by === col ? (s.dir === 'asc' ? { by: col, dir: 'desc' } : { by: '', dir: 'asc' }) : { by: col, dir: 'asc' })); setPage(1); };

  async function run(name, fn, done) {
    setBusy(name); setError(''); setNotice('');
    try { await fn(); setNotice(done); await loadHistory(); } catch (e) { setError(e.message); } finally { setBusy(''); }
  }

  if (error && !original) return <><button className="btn ghost" onClick={onBack}>← Files</button><div className="error">{error}</div></>;
  if (!original || ops === null) return <p className="muted">Loading…</p>;

  const orig = original.profile;
  const stale = JSON.stringify(ops) !== JSON.stringify(ranOps); // edited since the last Run
  const result = full?.profile ?? orig;
  const log = fullErr || stale ? [] : full?.log ?? [];
  const rowsAfter = ops.map((_, i) => log.find((l) => l.step === i + 1)?.rows_after);
  const errorIndex = !stale && fullErr && /^Step (\d+)/.test(fullErr) ? Number(/^Step (\d+)/.exec(fullErr)[1]) - 1 : null;
  const selectedOp = typeof sel === 'number' ? ops[sel] : null;
  const canUndo = past.length > 0;
  const todo = stale ? [] : suggestions(result, ops).sort((a, b) => a.order - b.order);

  const compareRows = [
    ['Rows', orig.rows, result.rows], ['Columns', orig.columns, result.columns],
    ['Blank cells', orig.null_cells, result.null_cells], ['Duplicate rows', orig.duplicate_rows, result.duplicate_rows],
    ['Quality score', qualityScore(orig), qualityScore(result)],
  ];

  const runPrompt = (
    <div className="runprompt">
      <p><strong>Not run yet.</strong> Click Run to see what this step does to your data.</p>
      <button className="btn primary" disabled={running} onClick={runWorkflow}>▶ Run workflow</button>
    </div>
  );

  const table = node && (
    <>
      <div className="previewbar">
        <span className="muted">{sel === 'source' ? 'Your original data' : `Data after this step`} · <strong>{n(node.matched_rows ?? node.total_rows)}</strong> rows</span>
        <span className="spacer" />
        <input className="search" type="search" placeholder="Search rows…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
      </div>
      <DataTable columns={node.columns} rows={node.rows} page={node.page} pageSize={node.page_size} total={node.matched_rows ?? node.total_rows} onPage={setPage} onSort={onSort} sortBy={sort.by} sortDir={sort.dir} />
      <p className="muted small">Click a heading to sort. Sorting and search only change what you see.</p>
    </>
  );

  return (
    <div className="wf">
      <div className="wfbar">
        <button className="btn ghost" onClick={onBack}>← Files</button>
        <strong className="filename">{file.original_name}</strong>
        <span className="spacer" />
        {stale && <span className="stale">● Changes not run yet</span>}
        <button className="btn" disabled={!canUndo} onClick={undo}>↶ Undo</button>
        <button className="btn" disabled={!future.length} onClick={redo}>↷ Redo</button>
        <button className="btn runbtn" disabled={running || ops.length === 0} onClick={runWorkflow}>{running ? 'Running…' : '▶ Run workflow'}</button>
        <button className="btn primary" onClick={() => select('output')}>Download ⬇</button>
      </div>

      <div className="wfbody">
        <aside className="canvas">
          <Flow fileName={file.original_name} sourceRows={orig.rows} ops={ops} rowsAfter={rowsAfter} errorIndex={errorIndex} selected={sel} onSelect={select} onInsert={insert} />
        </aside>

        <section className="panel">
          {/* ---------- SOURCE ---------- */}
          {sel === 'source' && (
            <>
              <h2>📄 Your file</h2>
              <div className="reporttop">
                <Score score={qualityScore(result)} />
                <div className="stats">
                  <div className="stat"><div className="statv">{n(result.rows)}</div>rows</div>
                  <div className="stat"><div className="statv">{result.columns}</div>columns</div>
                  <div className={`stat ${result.null_cells ? 'warn' : ''}`}><div className="statv">{n(result.null_cells)}</div>blank cells</div>
                  <div className={`stat ${result.duplicate_rows ? 'warn' : ''}`}><div className="statv">{n(result.duplicate_rows)}</div>duplicates</div>
                </div>
              </div>
              <p className="muted small">{stale ? 'Run the workflow to refresh these numbers and the suggestions.' : ops.length ? 'These numbers are from the last run.' : ' '}</p>

              <h4>{todo.length ? 'Suggested steps' : '✓ Nothing obvious left to fix'}</h4>
              {todo.length > 0 && (
                <>
                  <div className="problems">
                    {todo.map((t) => (
                      <div className="problem" key={t.key}><span>{t.title}</span><button className="btn" onClick={() => changeOps([...ops, ...t.fixes])}>Add step</button></div>
                    ))}
                  </div>
                  {todo.length > 1 && <button className="btn primary" onClick={() => changeOps([...ops, ...todo.flatMap((t) => t.fixes)])}>✨ Add all suggestions</button>}
                </>
              )}
              <h4>Columns</h4>
              <div className="tablewrap"><table>
                <thead><tr><th>Column</th><th>Type</th><th>Blank</th><th className="num">Unique</th></tr></thead>
                <tbody>{orig.column_info.map((c) => (
                  <tr key={c.name}><td><strong>{c.name}</strong></td><td>{c.type}{c.suggested_type && <span className="tag">looks like {c.suggested_type}</span>}</td>
                    <td><span className="bar"><span style={{ width: `${c.null_pct}%` }} /></span> {c.nulls ? `${c.nulls} (${c.null_pct}%)` : '—'}</td><td className="num">{n(c.unique)}</td></tr>))}
                </tbody>
              </table></div>
              <h4>Data</h4>
              {nodeErr ? <div className="error">{nodeErr}</div> : table}
            </>
          )}

          {/* ---------- A TRANSFORM STEP ---------- */}
          {selectedOp && (
            <>
              <div className="panelhead">
                <h2><span className={`nodeicon cat-${STEP_TYPES[selectedOp.type]?.cat}`}>{STEP_TYPES[selectedOp.type]?.icon}</span> {stepName(selectedOp)}</h2>
                <span className="spacer" />
                <button className="btn ghost" disabled={sel === 0} onClick={() => move(sel, -1)}>↑ Earlier</button>
                <button className="btn ghost" disabled={sel === ops.length - 1} onClick={() => move(sel, 1)}>↓ Later</button>
                <button className="btn ghost danger" onClick={() => remove(sel)}>Delete step</button>
              </div>
              <div className="card settings">
                <Fields step={selectedOp} set={(p) => changeOps(ops.map((o, j) => (j === sel ? { ...o, ...p } : o)), { merge: true })} cols={columnsBefore(orig.column_info.map((c) => c.name), ops, sel)} />
              </div>
              {stale ? runPrompt : (
                <>
                  {nodeErr
                    ? <div className="error" role="alert">{nodeErr}</div>
                    : log.find((l) => l.step === sel + 1) && <div className="notice">{log.find((l) => l.step === sel + 1).note}</div>}
                  <h4>Result of this step</h4>
                  {table}
                </>
              )}
            </>
          )}

          {/* ---------- OUTPUT ---------- */}
          {sel === 'output' && (
            <>
              <h2>📥 Cleaned file</h2>
              {stale && <div className="error" role="status">Your workflow changed since the last run. <button className="btn" disabled={running} onClick={runWorkflow}>▶ Run workflow</button> to get a file with your latest changes.</div>}
              {!stale && fullErr && <div className="error" role="alert"><strong>Fix this step first:</strong> {fullErr}</div>}
              <div className="reporttop">
                <Score score={qualityScore(result)} />
                <div className="stats">
                  <div className="stat"><div className="statv">{n(result.rows)}</div>rows</div>
                  <div className="stat"><div className="statv">{result.columns}</div>columns</div>
                </div>
              </div>
              {error && <div className="error" role="alert">{error}</div>}
              {notice && <div className="notice" role="status">{notice}</div>}
              <div className="row">
                <button className="btn primary big" disabled={!!busy || !!fullErr || stale || running} onClick={() => run('csv', () => api.exportFile(file.id, ops, 'csv'), 'CSV downloaded.')}>{busy === 'csv' ? 'Preparing…' : '⬇ Download CSV'}</button>
                <button className="btn primary big" disabled={!!busy || !!fullErr || stale || running} onClick={() => run('xlsx', () => api.exportFile(file.id, ops, 'xlsx'), 'Excel file downloaded.')}>{busy === 'xlsx' ? 'Preparing…' : '⬇ Download Excel'}</button>
                <button className="btn big" disabled={!!busy} onClick={() => run('save', () => api.saveOps(file.id, ops), 'Workflow saved.')}>{busy === 'save' ? 'Saving…' : 'Save workflow'}</button>
              </div>

              <h4>Before and after</h4>
              <div className="tablewrap"><table className="compare">
                <thead><tr><th /><th className="num">Before</th><th className="num">After</th><th className="num">Change</th></tr></thead>
                <tbody>{compareRows.map(([label, a, b]) => {
                  const d = b - a;
                  const good = label === 'Quality score' ? d > 0 : d < 0;
                  return (<tr key={label}><td>{label}</td><td className="num">{n(a)}</td><td className="num"><strong>{n(b)}</strong></td>
                    <td className={`num ${d === 0 ? 'muted' : good ? 'goodtext' : ''}`}>{d === 0 ? '—' : `${d > 0 ? '+' : '−'}${n(Math.abs(d))}`}</td></tr>);
                })}</tbody>
              </table></div>

              <h4>Saved versions</h4>
              {history.length === 0 ? <p className="muted small">None yet. “Save workflow” keeps a version you can restore later.</p> : (
                <div className="tablewrap"><table>
                  <thead><tr><th>When</th><th>What</th><th>Steps</th><th className="num">Rows</th><th /></tr></thead>
                  <tbody>{history.slice(0, 15).map((h) => (
                    <tr key={h.id}>
                      <td>{new Date(h.created_at).toLocaleString()}</td>
                      <td>{h.exported_format ? `Downloaded ${h.exported_format.toUpperCase()}` : 'Saved'}</td>
                      <td className="small">{h.ops.map(stepName).join(' → ') || '—'}</td>
                      <td className="num">{n(h.rows_before)} → {n(h.rows_after)}</td>
                      <td><button className="btn ghost" onClick={() => { changeOps(h.ops); select('source'); }}>Restore</button></td>
                    </tr>))}
                  </tbody>
                </table></div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
