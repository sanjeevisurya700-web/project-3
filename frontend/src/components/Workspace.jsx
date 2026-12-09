import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import DataTable from './DataTable.jsx';
import StepBuilder, { STEP_TYPES } from './StepBuilder.jsx';

const PAGE_SIZE = 25;
const mk = (type, patch = {}) => ({ type, ...STEP_TYPES[type].init(), ...patch });
const n = (x) => x.toLocaleString();

const STEPS = [['upload', 'Upload'], ['review', 'Review'], ['clean', 'Clean'], ['download', 'Download']];

/** Short, plain problems with one-click fixes. */
function findProblems(profile, ops) {
  const out = [];
  const cols = profile.column_info;
  if (profile.duplicate_rows > 0) {
    out.push({ key: 'dup', title: `${n(profile.duplicate_rows)} duplicate rows`, fixes: [['Remove', [mk('remove_duplicates')]]] });
  }
  const blanks = cols.filter((c) => c.nulls > 0);
  for (const c of blanks.slice(0, 5)) {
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
  return (
    <ol className="stepper">
      {STEPS.map(([k, label], i) => {
        const state = k === step ? 'now' : i < STEPS.findIndex(([x]) => x === step) ? 'done' : '';
        const can = k !== 'upload' && reached.includes(k);
        return (
          <li key={k} className={state}>
            <button disabled={!can} onClick={() => setStep(k)}><span className="num-badge sm">{state === 'done' ? '✓' : i + 1}</span>{label}</button>
          </li>
        );
      })}
    </ol>
  );
}

export default function Workspace({ file, onBack }) {
  const [ops, setOps] = useState(null);
  const [original, setOriginal] = useState(null);
  const [cleaned, setCleaned] = useState(null);
  const [step, setStep] = useState('review');
  const [reached, setReached] = useState(['review']);
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  const [stepError, setStepError] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const seq = useRef(0);

  useEffect(() => {
    Promise.all([api.preview(file.id, [], 1, PAGE_SIZE), api.operations(file.id)])
      .then(([orig, h]) => { setOriginal(orig); setOps(h.active); })
      .catch((e) => setError(e.message));
  }, [file.id]);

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

  const go = (s) => { setStep(s); setReached((r) => (r.includes(s) ? r : [...r, s])); setNotice(''); setError(''); window.scrollTo(0, 0); };
  const changeOps = (next) => { setOps(next); setPage(1); setNotice(''); };

  async function run(name, fn, done) {
    setBusy(name); setError(''); setNotice('');
    try { await fn(); setNotice(done); } catch (e) { setError(e.message); } finally { setBusy(''); }
  }

  if (error && !original) return <><button className="btn ghost" onClick={onBack}>← Files</button><div className="error">{error}</div></>;
  if (!original || ops === null) return <p className="muted">Loading…</p>;

  const view = cleaned ?? original;
  const orig = original.profile;
  const problems = findProblems(view.profile, ops);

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
          <h2>Here’s your data</h2>
          <div className="stats">
            <div className="stat"><div className="statv">{n(orig.rows)}</div>rows</div>
            <div className="stat"><div className="statv">{orig.columns}</div>columns</div>
            <div className={`stat ${orig.null_cells ? 'warn' : ''}`}><div className="statv">{n(orig.null_cells)}</div>blank cells</div>
            <div className={`stat ${orig.duplicate_rows ? 'warn' : ''}`}><div className="statv">{n(orig.duplicate_rows)}</div>duplicates</div>
          </div>
          <DataTable columns={original.columns} rows={original.rows.slice(0, 8)} page={1} pageSize={8} total={orig.rows} hidePager />
          {orig.rows > 8 && <p className="muted small">Showing first 8 rows.</p>}
          <div className="nav"><span /><button className="btn primary big" onClick={() => go('clean')}>Next: Clean →</button></div>
        </div>
      )}

      {/* ---------------- CLEAN ---------------- */}
      {step === 'clean' && (
        <div className="screen">
          <h2>Clean it</h2>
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
              <h4>Preview <span className="muted">· {n(orig.rows)} → <strong>{n(view.total_rows)}</strong> rows</span></h4>
              <DataTable columns={view.columns} rows={view.rows} page={view.page} pageSize={view.page_size} total={view.total_rows} onPage={setPage} />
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
        <div className="screen center-screen">
          <div className="bigcheck">✓</div>
          <h2>Your file is ready</h2>
          <p className="summary"><strong>{n(view.total_rows)}</strong> rows · <strong>{view.profile.columns}</strong> columns</p>
          {ops.length === 0 && <p className="muted">No changes were made.</p>}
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
      )}
    </div>
  );
}
