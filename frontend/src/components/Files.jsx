import { useEffect, useRef, useState } from 'react';
import { FileSpreadsheet, Trash2, Upload } from 'lucide-react';
import { api } from '../api.js';

const size = (b) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);

const SAMPLE = `name,age,city
Alice,30,New York
Bob,,Chicago
Carol,29,Houston
Bob,,Chicago
David,41,
Eva,52,Phoenix
Frank,35,Boston
Grace,,Seattle
Henry,27,Denver
Ivy,38,Dallas
`;

export default function Files({ onOpen, user }) {
  const [files, setFiles] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const input = useRef();

  const load = () => api.files().then((r) => setFiles(r.files)).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  async function upload(file) {
    if (!file) return;
    setBusy(true);
    setError('');
    try { onOpen((await api.upload(file)).file); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  async function remove(f) {
    if (!confirm(`Delete "${f.original_name}" and its saved workflows?`)) return;
    try { await api.deleteFile(f.id); load(); } catch (e) { setError(e.message); }
  }

  return (
    <div className="page">
      <header className="pagehead">
        <div><h1>Datasets</h1><p className="muted">Hi {user?.name?.split(' ')[0] ?? 'there'} — upload a file, then build a workflow that cleans it.</p></div>
      </header>

      <div
        className={`drop ${drag ? 'over' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); upload(e.dataTransfer.files[0]); }}
      >
        <span className="dropicon"><Upload size={22} /></span>
        <div className="droptext"><strong>{busy ? 'Reading your file…' : 'Drop a CSV or Excel file here'}</strong><span className="muted small">.csv, .xlsx or .xls · up to 25 MB</span></div>
        <span className="spacer" />
        <button className="btn" disabled={busy} onClick={() => upload(new File([SAMPLE], 'sample_data.csv', { type: 'text/csv' }))}>Try a sample</button>
        <button className="btn primary" disabled={busy} onClick={() => input.current.click()}>Choose file</button>
        <input ref={input} type="file" accept=".csv,.xlsx,.xls" hidden onChange={(e) => { upload(e.target.files[0]); e.target.value = ''; }} />
      </div>
      {error && <div className="error" role="alert">{error}</div>}

      {files && files.length > 0 && (
        <div className="stats dash">
          <div className="stat"><div className="statv">{files.length}</div>datasets</div>
          <div className="stat"><div className="statv">{files.reduce((a, f) => a + f.row_count, 0).toLocaleString()}</div>total rows</div>
          <div className="stat"><div className="statv">{files.filter((f) => f.versions > 0).length}</div>with a saved workflow</div>
        </div>
      )}

      {files === null ? <p className="muted">Loading…</p> : files.length === 0 ? <p className="muted">No datasets yet. Upload one above, or try the sample.</p> : (
        <div className="cards">
          {files.map((f) => (
            <article className="dscard" key={f.id}>
              <button className="dsmain" onClick={() => onOpen(f)}>
                <span className="dsicon"><FileSpreadsheet size={22} /></span>
                <span className="dsname">{f.original_name}</span>
                <span className="muted small">{f.row_count.toLocaleString()} rows · {f.col_count} columns · {size(Number(f.size_bytes))}</span>
              </button>
              <div className="dsfoot">
                {f.versions > 0 ? <span className="pill ok">Workflow saved</span> : <span className="pill">New</span>}
                <span className="muted small">{new Date(f.created_at).toLocaleDateString()}</span>
                <span className="spacer" />
                <button className="btn ghost danger icon" onClick={() => remove(f)} title="Delete" aria-label={`Delete ${f.original_name}`}><Trash2 size={16} /></button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
