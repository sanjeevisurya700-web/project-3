import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import DataTable from './DataTable.jsx';
import Profile from './Profile.jsx';
import StepBuilder, { STEP_TYPES } from './StepBuilder.jsx';

const PAGE_SIZE = 50;
const mk = (type, patch = {}) => ({ type, ...STEP_TYPES[type].init(), ...patch });
const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;

/** Turn the current data profile into plain-language problems, each with one-click fixes. */
function findProblems(profile) {
  const out = [];
  const cols = profile.column_info;
  if (profile.duplicate_rows > 0) {
    out.push({
      key: 'dup', title: `${plural(profile.duplicate_rows, 'duplicate row')}`,
      text: 'These rows are exact copies of another row.',
      fixes: [{ label: 'Remove duplicates', ops: [mk('remove_duplicates')] }],
    });
  }
  const withNulls = cols.filter((c) => c.nulls > 0);
  for (const c of withNulls.slice(0, 6)) {
    const numeric = c.type === 'integer' || c.type === 'float';
    out.push({
      key: `null-${c.name}`, title: `“${c.name}” has ${plural(c.nulls, 'empty cell')}`,
      text: `${c.null_pct}% of this column is blank.`,
      fixes: [
        numeric
          ? { label: 'Fill with the middle value', ops: [mk('fill_nulls', { columns: [c.name], strategy: 'median' })] }
          : { label: 'Fill with the most common value', ops: [mk('fill_nulls', { columns: [c.name], strategy: 'mode' })] },
        { label: 'Delete those rows', ops: [mk('drop_nulls', { columns: [c.name] })] },
      ],
    });
  }
  if (withNulls.length > 6) {
    out.push({ key: 'more', title: `${withNulls.length - 6} more columns have empty cells`, text: 'Fix the ones above first, or use “Fill empty cells” below for the rest.', fixes: [] });
  }
  for (const c of cols.filter((c) => c.suggested_type)) {
    const to = c.suggested_type;
    const nice = { integer: 'whole numbers', float: 'numbers', datetime: 'dates', boolean: 'yes/no values' }[to];
    out.push({
      key: `type-${c.name}`, title: `“${c.name}” looks like ${nice} but is stored as text`,
      text: `Example: ${c.sample.slice(0, 2).join(', ')}. Converting lets you sort, filter and calculate.`,
      fixes: [{ label: `Convert to ${nice}`, ops: [mk('convert_type', { column: c.name, to })] }],
    });
  }
  const textCols = cols.filter((c) => c.type === 'text');
  if (textCols.length) {
    out.push({
      key: 'trim', title: 'Extra spaces may be hiding in text columns', text: 'Leading, trailing or double spaces make identical values look different.',
      fixes: [{ label: 'Trim spaces in all text columns', ops: textCols.map((c) => mk('format_text', { column: c.name, action: 'trim' })), hideWhenDone: 'trim' }],
    });
  }
  return out;
}

export default function Workspace({ file, onBack }) {
  const [ops, setOps] = useState(null); // null until the saved recipe has loaded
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
  const applyFix = (fix) => { changeOps([...ops, ...fix.ops]); setTab('preview'); };

  async function run(name, fn, done) {
    setBusy(name);
    setError('');
    setNotice('');
    try { await fn(); setNotice(done); await loadHistory(); } catch (e) { setError(e.message); } finally { setBusy(''); }
  }

  if (error && !original) return <><button className="btn ghost" onClick={onBack}>← Back to files</button><div className="error">{error}</div></>;
  if (!original || ops === null) return <p className="muted">Loading your file…</p>;

  const view = cleaned ?? original;
  const orig = original.profile;
  const problems = findProblems(view.profile).filter((p) => !(p.key === 'trim' && ops.some((o) => o.type === 'format_text' && o.action === 'trim')));
  const disabled = !!busy || !!stepError;

  return (
    <>
      <div className="wshead">
        <button className="btn ghost" onClick={onBack}>← All files</button>
        <h2>{file.original_name}</h2>
      </div>

      {/* ---------- 1. CHECK ---------- */}
      <section className="block">
        <h3 className="blockhead"><span className="num-badge">1</span>Check your data</h3>
        <div className="stats">
          <div className="stat"><div className="statv">{orig.rows.toLocaleString()}</div><div className="muted">rows</div></div>
          <div className="stat"><div className="statv">{orig.columns}</div><div className="muted">columns</div></div>
          <div className={`stat ${orig.null_cells ? 'warn' : ''}`}><div className="statv">{orig.null_cells.toLocaleString()}</div><div className="muted">empty cells</div></div>
          <div className={`stat ${orig.duplicate_rows ? 'warn' : ''}`}><div className="statv">{orig.duplicate_rows.toLocaleString()}</div><div className="muted">duplicate rows</div></div>
        </div>
        <h4>{problems.length ? 'Problems we found — click a fix to apply it' : '✓ No obvious problems found'}</h4>
        {problems.length === 0 && <p className="muted">Your data looks clean. You can still filter rows or reshape columns in step 2, or go straight to download.</p>}
        <div className="problems">
          {problems.map((p) => (
            <div className="problem" key={p.key}>
              <div><strong>{p.title}</strong><div className="muted small">{p.text}</div></div>
              <div className="fixes">{p.fixes.map((f) => <button key={f.label} className="btn" onClick={() => applyFix(f)}>{f.label}</button>)}</div>
            </div>
          ))}
        </div>
      </section>

      {/* ---------- 2. CLEAN ---------- */}
      <section className="block">
        <h3 className="blockhead"><span className="num-badge">2</span>Clean it <span className="muted small">— the preview updates after every change</span></h3>
        {stepError && <div className="error" role="alert"><strong>One of your steps needs attention:</strong> {stepError}</div>}
        <div className="split">
          <div>
            <div className="sechead">
              <h4>Your cleaning recipe</h4>
              <span className="spacer" />
              {ops.length > 0 && <button className="btn ghost danger" onClick={() => changeOps([])}>Start over</button>}
            </div>
            <StepBuilder ops={ops} setOps={changeOps} originalColumns={orig.column_info.map((c) => c.name)} log={stepError ? null : cleaned?.log} />
          </div>

          <div>
            <div className="sechead">
              <h4>Result</h4>
              <span className="muted">{orig.rows.toLocaleString()} rows → <strong>{view.total_rows.toLocaleString()}</strong> rows · {orig.columns} columns → <strong>{view.profile.columns}</strong></span>
            </div>
            <div className="tabs" role="tablist">
              {[['preview', 'Cleaned data'], ['cleaned', 'Column details'], ['original', 'Before cleaning'], ['history', `History (${history.length})`]].map(([k, l]) => (
                <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>
              ))}
            </div>
            {tab === 'preview' && <>
              <p className="muted small">Cells highlighted “empty” are blank. This is a preview of your cleaned file.</p>
              <DataTable columns={view.columns} rows={view.rows} page={view.page} pageSize={view.page_size} total={view.total_rows} onPage={setPage} />
            </>}
            {tab === 'cleaned' && <Profile profile={view.profile} />}
            {tab === 'original' && <Profile profile={orig} />}
            {tab === 'history' && (history.length === 0 ? <p className="muted">Nothing saved or downloaded yet.</p> : (
              <div className="tablewrap"><table>
                <thead><tr><th>When</th><th>Action</th><th>Steps</th><th className="num">Rows</th><th /></tr></thead>
                <tbody>{history.map((h) => (
                  <tr key={h.id}>
                    <td>{new Date(h.created_at).toLocaleString()}</td>
                    <td>{h.exported_format ? `Downloaded ${h.exported_format.toUpperCase()}` : 'Saved'}</td>
                    <td>{h.ops.map((o) => STEP_TYPES[o.type]?.label ?? o.type).join(', ') || '—'}</td>
                    <td className="num">{h.rows_before.toLocaleString()} → {h.rows_after.toLocaleString()}</td>
                    <td><button className="btn ghost" onClick={() => { changeOps(h.ops); setTab('preview'); }}>Reuse</button></td>
                  </tr>))}
                </tbody>
              </table></div>
            ))}
          </div>
        </div>
      </section>

      {/* ---------- 3. DOWNLOAD ---------- */}
      <section className="block download">
        <h3 className="blockhead"><span className="num-badge">3</span>Download your cleaned file</h3>
        <p className="muted">
          {ops.length === 0 ? 'You haven’t added any cleaning yet, so this would be the same as your original.' : `Your file will have ${plural(view.total_rows, 'row')} and ${plural(view.profile.columns, 'column')}.`}
          {' '}Your original upload stays untouched.
        </p>
        {error && <div className="error" role="alert">{error}</div>}
        {notice && <div className="notice" role="status">{notice}</div>}
        <div className="row">
          <button className="btn primary big" disabled={disabled} onClick={() => run('csv', () => api.exportFile(file.id, ops, 'csv'), 'Your CSV was downloaded.')}>{busy === 'csv' ? 'Preparing…' : '⬇ Download CSV'}</button>
          <button className="btn primary big" disabled={disabled} onClick={() => run('xlsx', () => api.exportFile(file.id, ops, 'xlsx'), 'Your Excel file was downloaded.')}>{busy === 'xlsx' ? 'Preparing…' : '⬇ Download Excel'}</button>
          <button className="btn big" disabled={disabled} title="Keep this recipe so you can come back to it later" onClick={() => run('save', () => api.saveOps(file.id, ops), 'Recipe saved. It will be here next time you open this file.')}>{busy === 'save' ? 'Saving…' : 'Save my recipe'}</button>
        </div>
      </section>
    </>
  );
}
