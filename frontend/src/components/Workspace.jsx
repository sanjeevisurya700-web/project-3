import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { qualityLabel, qualityScore } from '../quality.js';
import DataTable from './DataTable.jsx';
import StepBuilder, { STEP_TYPES } from './StepBuilder.jsx';

const PAGE_SIZE = 25;
const mk = (type, patch = {}) => ({ type, ...STEP_TYPES[type].init(), ...patch });
const n = (x) => x.toLocaleString();
const stepName = (o) => STEP_TYPES[o.type]?.label ?? o.type;
const STEPS = [['upload', 'Upload'], ['review', 'Review'], ['clean', 'Clean'], ['download', 'Download']];

/** Short, plain problems with one-click fixes. */
function findProblems(profile, ops) {
  const out = [];
  const cols = profile.column_info;
  if (profile.duplicate_rows > 0) {
    out.push({ key: 'dup', title: `${n(profile.duplicate_rows)} duplicate rows`, fixes: [['Remove', [mk('remove_duplicates')]]] });
  }
  for (const c of cols.filter((c) => c.nulls > 0).slice(0, 5)) {
    const num = c.type === 'integer' || c.type === 'float';
    out.push({
      key: `b-${c.name}`, title: `${c.name}: ${n(c.nulls)} blank`,
      fixes: [
        [num ? 'Fill with median' : 'Fill with common', [mk('fill_nulls', { columns: [c.name], strategy: num ? 'median' : 'mode' })]],
        ['Delete rows', [mk('drop_nulls', { columns: [c.name] })]],
      ],
    });
  }
  for (const c of cols.filter((c) => c.suggested_type)) {
    const label = { integer: 'numbers', float: 'numbers', datetime: 'dates', boolean: 'yes/no' }[c.suggested_type];
    out.push({ key: `t-${c.name}`, title: `${c.name}: text that looks like ${label}`, fixes: [[`Convert to ${label}`, [mk('convert_type', { column: c.name, to: c.suggested_type })]]] });
  }
  const text = cols.filter((c) => c.type === 'text');
  if (text.length && !ops.some((o) => o.type === 'format_text' && o.action === 'trim')) {
    out.push({ key: 'trim', title: 'Extra spaces in text', fixes: [['Trim spaces', text.map((c) => mk('format_text', { column: c.name, action: 'trim' }))]] });
  }
  return out;
}

function Stepper({ step, setStep, reached }) {
  const at = STEPS.findIndex(([x]) => x === step);
  return (
    <ol className="stepper">
      {STEPS.map(([k, label], i) => {
        const state = k === step ? 'now' : i < at ? 'done' : '';
        return (
          <li key={k} className={state}>
            <button disabled={k === 'upload' || !reached.includes(k)} onClick={() => setStep(k)}>
              <span className="num-badge sm">{state === 'done' ? '✓' : i + 1}</span>{label}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function Score({ score }) {
  const [label, tone] = qualityLabel(score);
  return (
    <div className={`score ${tone}`}>
      <div className="scorenum">{score}</div>
      <div><strong>{label}</strong><div className="muted small">quality score</div></div>
    </div>
  );
}

export default function Workspace({ file, onBack }) {
  const [ops, setOps] = useState(null);
  const [original, setOriginal] = useState(null);
  const [cleaned, setCleaned] = useState(null);
  const [history, setHistory] = useState([]);
  const [past, setPast] = useState([]);
  const [future, setFuture] = useState([]);
  const [step, setStep] = useState('review');
  const [reached, setReached] = useState(['review']);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState({ by: '', dir: 'asc' });
  const [search, setSearch] = useState('');
  const [compare, setCompare] = useState('after');
  const [error, setError] = useState('');
  const [stepError, setStepError] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const seq = useRef(0);
  const lastPush = useRef(0);

  const loadHistory = () => api.operations(file.id).then((r) => { setHistory(r.history); return r; });

  useEffect(() => {
    Promise.all([api.preview(file.id, [], 1, PAGE_SIZE), loadHistory()])
      .then(([orig, h]) => { setOriginal(orig); setOps(h.active); })
      .catch((e) => setError(e.message));
  }, [file.id]);

  useEffect(() => {
    if (ops === null) return;
    const mine = ++seq.current;
    const t = setTimeout(() => {
      api.preview(file.id, ops, page, PAGE_SIZE, { sortBy: sort.by, sortDir: sort.dir, search })
        .then((r) => { if (mine === seq.current) { setCleaned(r); setStepError(''); } })
        .catch((e) => { if (mine === seq.current) setStepError(e.message); });
    }, 300);
    return () => clearTimeout(t);
  }, [ops, page, sort, search, file.id]);

  const go = (s) => { setStep(s); setReached((r) => (r.includes(s) ? r : [...r, s])); setNotice(''); setError(''); window.scrollTo(0, 0); };

  // Undo/redo. Rapid edits (typing in a field) are merged into one undo step.
  const changeOps = (next) => {
    if (Date.now() - lastPush.current > 800) setPast((p) => [...p.slice(-49), ops]);
    lastPush.current = Date.now();
    setFuture([]);
    setOps(next); setPage(1); setNotice('');
  };
  const undo = () => { lastPush.current = 0; setFuture((f) => [ops, ...f]); setOps(past[past.length - 1]); setPast((p) => p.slice(0, -1)); setPage(1); };
  const redo = () => { lastPush.current = 0; setPast((p) => [...p, ops]); setOps(future[0]); setFuture((f) => f.slice(1)); setPage(1); };
  const restore = (h) => { changeOps(h.ops); go('clean'); };

  const onSort = (col) => { setSort((s) => (s.by === col ? (s.dir === 'asc' ? { by: col, dir: 'desc' } : { by: '', dir: 'asc' }) : { by: col, dir: 'asc' })); setPage(1); };

  async function run(name, fn, done) {
    setBusy(name); setError(''); setNotice('');
    try { await fn(); setNotice(done); await loadHistory(); } catch (e) { setError(e.message); } finally { setBusy(''); }
  }

  if (error && !original) return <><button className="btn ghost" onClick={onBack}>← Files</button><div className="error">{error}</div></>;
  if (!original || ops === null) return <p className="muted">Loading…</p>;

  const view = cleaned ?? original;
  const orig = original.profile;
  const after = view.profile;
  const problems = findProblems(after, ops);
  const before = compare === 'before';
  const shown = before ? original : view;
  const matched = before ? original.total_rows : view.matched_rows ?? view.total_rows;

  const compareRows = [
    ['Rows', orig.rows, after.rows], ['Columns', orig.columns, after.columns],
    ['Blank cells', orig.null_cells, after.null_cells], ['Duplicate rows', orig.duplicate_rows, after.duplicate_rows],
    ['Quality score', qualityScore(orig), qualityScore(after)],
  ];

  return (
    <div className="wizard">
      <div className="wizbar">
        <button className="btn ghost" onClick={onBack}>← Files</button>
        <span className="filename">{file.original_name}</span>
      </div>
      <Stepper step={step} setStep={go} reached={reached} />

      {/* ---------------- REVIEW ---------------- */}
      {step === 'review' && (
        <div className="screen">
          <h2>Data quality report</h2>
          <div className="reporttop">
            <Score score={qualityScore(orig)} />
            <div className="stats">
              <div className="stat"><div className="statv">{n(orig.rows)}</div>rows</div>
              <div className="stat"><div className="statv">{orig.columns}</div>columns</div>
              <div className={`stat ${orig.null_cells ? 'warn' : ''}`}><div className="statv">{n(orig.null_cells)}</div>blank cells</div>
              <div className={`stat ${orig.duplicate_rows ? 'warn' : ''}`}><div className="statv">{n(orig.duplicate_rows)}</div>duplicates</div>
            </div>
          </div>

          <h4>Columns</h4>
          <div className="tablewrap"><table>
            <thead><tr><th>Column</th><th>Type</th><th>Blank</th><th className="num">Unique</th><th>Notes</th></tr></thead>
            <tbody>{orig.column_info.map((c) => (
              <tr key={c.name}>
                <td><strong>{c.name}</strong></td>
                <td>{c.type}</td>
                <td><span className="bar"><span style={{ width: `${c.null_pct}%` }} /></span> {c.nulls ? `${c.nulls} (${c.null_pct}%)` : '—'}</td>
                <td className="num">{n(c.unique)}</td>
                <td className="muted small">{c.suggested_type ? `looks like ${c.suggested_type}` : c.min !== undefined ? `${c.min} to ${c.max}` : ''}</td>
              </tr>))}
            </tbody>
          </table></div>

          <h4>First rows</h4>
          <DataTable columns={original.columns} rows={original.rows.slice(0, 8)} page={1} pageSize={8} total={orig.rows} hidePager />
          <div className="nav"><span /><button className="btn primary big" onClick={() => go('clean')}>Next: Clean →</button></div>
        </div>
      )}

      {/* ---------------- CLEAN ---------------- */}
      {step === 'clean' && (
        <div className="screen">
          <div className="cleanhead">
            <h2>Clean it</h2>
            <span className="spacer" />
            <button className="btn" disabled={!past.length} onClick={undo}>↶ Undo</button>
            <button className="btn" disabled={!future.length} onClick={redo}>↷ Redo</button>
          </div>
          {stepError && <div className="error" role="alert">{stepError}</div>}
          <div className="split">
            <div>
              {problems.length > 0 ? (
                <>
                  <h4>Quick fixes</h4>
                  <div className="problems">
                    {problems.map((p) => (
                      <div className="problem" key={p.key}>
                        <span>{p.title}</span>
                        <span className="fixes">{p.fixes.map(([label, fixOps]) => <button key={label} className="btn" onClick={() => changeOps([...ops, ...fixOps])}>{label}</button>)}</span>
                      </div>
                    ))}
                  </div>
                </>
              ) : <p className="okline">✓ No problems found</p>}
              <h4>Your changes</h4>
              <StepBuilder ops={ops} setOps={changeOps} originalColumns={orig.column_info.map((c) => c.name)} log={stepError ? null : cleaned?.log} />
            </div>

            <div>
              <div className="previewbar">
                <div className="seg" role="tablist">
                  <button role="tab" aria-selected={!before} className={!before ? 'on' : ''} onClick={() => setCompare('after')}>After</button>
                  <button role="tab" aria-selected={before} className={before ? 'on' : ''} onClick={() => setCompare('before')}>Before</button>
                </div>
                <span className="muted">{n(orig.rows)} → <strong>{n(view.total_rows)}</strong> rows</span>
                <span className="spacer" />
                {!before && <input className="search" type="search" placeholder="Search rows…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />}
              </div>
              <DataTable
                columns={shown.columns} rows={shown.rows} page={before ? 1 : view.page} pageSize={shown.page_size} total={matched}
                onPage={setPage} hidePager={before} onSort={before ? undefined : onSort} sortBy={sort.by} sortDir={sort.dir}
              />
              {before && <p className="muted small">Original data, first {PAGE_SIZE} rows. Nothing here has been changed.</p>}
              {!before && <p className="muted small">Click a column heading to sort. Sorting and search only change what you see, not your file.</p>}
            </div>
          </div>
          <div className="nav">
            <button className="btn big" onClick={() => go('review')}>← Back</button>
            <button className="btn primary big" disabled={!!stepError} onClick={() => go('download')}>Next: Download →</button>
          </div>
        </div>
      )}

      {/* ---------------- DOWNLOAD ---------------- */}
      {step === 'download' && (
        <div className="screen">
          <div className="center-screen">
            <div className="bigcheck">✓</div>
            <h2>Your file is ready</h2>
            {error && <div className="error" role="alert">{error}</div>}
            {notice && <div className="notice" role="status">{notice}</div>}
            <div className="row center-row">
              <button className="btn primary big" disabled={!!busy} onClick={() => run('csv', () => api.exportFile(file.id, ops, 'csv'), 'CSV downloaded.')}>{busy === 'csv' ? 'Preparing…' : '⬇ CSV'}</button>
              <button className="btn primary big" disabled={!!busy} onClick={() => run('xlsx', () => api.exportFile(file.id, ops, 'xlsx'), 'Excel file downloaded.')}>{busy === 'xlsx' ? 'Preparing…' : '⬇ Excel'}</button>
            </div>
            <div className="row center-row">
              <button className="btn ghost" onClick={() => run('save', () => api.saveOps(file.id, ops), 'Saved. Your changes will be here next time.')}>Save my changes</button>
              <button className="btn ghost" onClick={() => go('clean')}>← Back to edit</button>
              <button className="btn ghost" onClick={onBack}>Clean another file</button>
            </div>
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

          {ops.length > 0 && <>
            <h4>What was done</h4>
            <ol className="donelist">{ops.map((o, i) => {
              const r = cleaned?.log?.find((l) => l.step === i + 1);
              const d = r ? r.rows_after - r.rows_before : 0;
              return <li key={i}><strong>{stepName(o)}</strong> <span className="muted">{r?.note}</span>{d !== 0 && <span className="delta neg"> {d > 0 ? '+' : '−'}{Math.abs(d)} rows</span>}</li>;
            })}</ol>
          </>}

          <h4>History</h4>
          {history.length === 0 ? <p className="muted small">Nothing saved or downloaded yet. Saving keeps a version you can come back to.</p> : (
            <div className="tablewrap"><table>
              <thead><tr><th>When</th><th>What</th><th>Changes</th><th className="num">Rows</th><th /></tr></thead>
              <tbody>{history.slice(0, 15).map((h) => (
                <tr key={h.id}>
                  <td>{new Date(h.created_at).toLocaleString()}</td>
                  <td>{h.exported_format ? `Downloaded ${h.exported_format.toUpperCase()}` : 'Saved'}</td>
                  <td className="small">{h.ops.map(stepName).join(', ') || '—'}</td>
                  <td className="num">{n(h.rows_before)} → {n(h.rows_after)}</td>
                  <td><button className="btn ghost" onClick={() => restore(h)}>Restore</button></td>
                </tr>))}
              </tbody>
            </table></div>
          )}
        </div>
      )}
    </div>
  );
}
