import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import DataTable from './DataTable.jsx';
import Profile from './Profile.jsx';
import StepBuilder, { STEP_TYPES } from './StepBuilder.jsx';

const PAGE_SIZE = 50;

export default function Workspace({ file, onBack }) {
  const [ops, setOps] = useState(null); // null until the saved pipeline has loaded
  const [original, setOriginal] = useState(null);
  const [cleaned, setCleaned] = useState(null);
  const [history, setHistory] = useState([]);
  const [page, setPage] = useState(1);
  const [tab, setTab] = useState('preview');
  const [error, setError] = useState('');
  const [stepError, setStepError] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const seq = useRef(0);

  const loadHistory = () => api.operations(file.id).then((r) => { setHistory(r.history); return r; });

  useEffect(() => {
    Promise.all([api.preview(file.id, [], 1, PAGE_SIZE), loadHistory()])
      .then(([orig, h]) => { setOriginal(orig); setOps(h.active); })
      .catch((e) => setError(e.message));
  }, [file.id]);

  // Live preview, debounced; stale responses are ignored.
  useEffect(() => {
    if (ops === null) return;
    const mine = ++seq.current;
    const t = setTimeout(() => {
      api.preview(file.id, ops, page, PAGE_SIZE)
        .then((r) => { if (mine === seq.current) { setCleaned(r); setStepError(''); } })
        .catch((e) => { if (mine === seq.current) setStepError(e.message); });
    }, 300);
    return () => clearTimeout(t);
  }, [ops, page, file.id]);

  const changeOps = (next) => { setOps(next); setPage(1); setNotice(''); };

  async function run(name, fn, done) {
    setBusy(name);
    setError('');
    setNotice('');
    try { await fn(); setNotice(done); await loadHistory(); } catch (e) { setError(e.message); } finally { setBusy(''); }
  }

  const quickClean = () => {
    const text = (original?.profile.column_info ?? []).filter((c) => c.type === 'text');
    changeOps([
      ...ops,
      ...text.map((c) => ({ type: 'format_text', ...STEP_TYPES.format_text.init(), column: c.name, action: 'trim' })),
      { type: 'remove_duplicates', ...STEP_TYPES.remove_duplicates.init() },
    ]);
  };

  if (error && !original) return <><button className="btn ghost" onClick={onBack}>← Back</button><div className="error">{error}</div></>;
  if (!original || ops === null) return <p className="muted">Loading…</p>;

  const view = cleaned ?? original;
  const orig = original.profile;
  const hasSteps = ops.length > 0;

  return (
    <>
      <div className="wshead">
        <button className="btn ghost" onClick={onBack}>← Files</button>
        <h2>{file.original_name}</h2>
        <span className="muted">{orig.rows.toLocaleString()} rows × {orig.columns} columns{hasSteps && ` → ${view.total_rows.toLocaleString()} × ${view.profile.columns}`}</span>
        <span className="spacer" />
        <button className="btn" disabled={!!busy || !!stepError} onClick={() => run('save', () => api.saveOps(file.id, ops), 'Pipeline saved.')}>{busy === 'save' ? 'Saving…' : 'Save pipeline'}</button>
        <button className="btn primary" disabled={!!busy || !!stepError} onClick={() => run('csv', () => api.exportFile(file.id, ops, 'csv'), 'Downloaded CSV.')}>{busy === 'csv' ? 'Preparing…' : 'Download CSV'}</button>
        <button className="btn primary" disabled={!!busy || !!stepError} onClick={() => run('xlsx', () => api.exportFile(file.id, ops, 'xlsx'), 'Downloaded Excel.')}>{busy === 'xlsx' ? 'Preparing…' : 'Download Excel'}</button>
      </div>
      {error && <div className="error" role="alert">{error}</div>}
      {notice && <div className="notice" role="status">{notice}</div>}

      <div className="split">
        <section>
          <div className="sechead">
            <h3>Cleaning steps</h3>
            <span className="spacer" />
            <button className="btn ghost" onClick={quickClean} title="Trim spaces in every text column and remove duplicate rows">Quick clean</button>
            {hasSteps && <button className="btn ghost danger" onClick={() => changeOps([])}>Clear</button>}
          </div>
          {stepError && <div className="error" role="alert">{stepError}</div>}
          <StepBuilder ops={ops} setOps={changeOps} originalColumns={orig.column_info.map((c) => c.name)} log={stepError ? null : cleaned?.log} />
        </section>

        <section>
          <div className="tabs" role="tablist">
            {[['preview', 'Cleaned data'], ['cleaned', 'Cleaned profile'], ['original', 'Original profile'], ['history', `History (${history.length})`]].map(([k, l]) => (
              <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>
            ))}
          </div>
          {tab === 'preview' && <DataTable columns={view.columns} rows={view.rows} page={view.page} pageSize={view.page_size} total={view.total_rows} onPage={setPage} />}
          {tab === 'cleaned' && <Profile profile={view.profile} />}
          {tab === 'original' && <Profile profile={orig} />}
          {tab === 'history' && (history.length === 0 ? <p className="muted">Nothing saved or exported yet.</p> : (
            <div className="tablewrap"><table>
              <thead><tr><th>When</th><th>Action</th><th>Steps</th><th className="num">Rows</th><th /></tr></thead>
              <tbody>{history.map((h) => (
                <tr key={h.id}>
                  <td>{new Date(h.created_at).toLocaleString()}</td>
                  <td>{h.exported_format ? `Exported ${h.exported_format.toUpperCase()}` : 'Saved'}</td>
                  <td>{h.ops.map((o) => STEP_TYPES[o.type]?.label ?? o.type).join(', ') || '—'}</td>
                  <td className="num">{h.rows_before.toLocaleString()} → {h.rows_after.toLocaleString()}</td>
                  <td><button className="btn ghost" onClick={() => { changeOps(h.ops); setTab('preview'); }}>Load</button></td>
                </tr>))}
              </tbody>
            </table></div>
          ))}
        </section>
      </div>
    </>
  );
}
