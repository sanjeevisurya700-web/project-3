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

export default function Files({ onOpen }) {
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
    if (!confirm(`Delete "${f.original_name}"?`)) return;
    try { await api.deleteFile(f.id); load(); } catch (e) { setError(e.message); }
  }

  return (
    <>
      <header className="topbar"><h1>Datasets</h1></header>
      <div className="page">
        <div
          className={`drop ${drag ? 'over' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); upload(e.dataTransfer.files[0]); }}
        >
          <Upload size={16} />
          <span>{busy ? 'Uploading…' : 'Drop CSV or Excel'}</span>
          <button className="btn primary" disabled={busy} onClick={() => input.current.click()}>Upload</button>
          <button className="btn ghost" disabled={busy} onClick={() => upload(new File([SAMPLE], 'sample_data.csv', { type: 'text/csv' }))}>Sample</button>
          <input ref={input} type="file" accept=".csv,.xlsx,.xls" hidden onChange={(e) => { upload(e.target.files[0]); e.target.value = ''; }} />
        </div>
        {error && <div className="error" role="alert">{error}</div>}

        {files && files.length > 0 && (
          <div className="list">
            {files.map((f) => (
              <div className="row" key={f.id}>
                <button className="rowmain" onClick={() => onOpen(f)}>
                  <FileSpreadsheet size={16} className="muted" />
                  <span className="name">{f.original_name}</span>
                </button>
                <span className="rowmeta">{f.row_count.toLocaleString()} rows · {f.col_count} cols · {size(Number(f.size_bytes))}</span>
                <span className="rowmeta">{new Date(f.created_at).toLocaleDateString()}</span>
                <button className="btn ghost danger icon" onClick={() => remove(f)} title="Delete" aria-label={`Delete ${f.original_name}`}><Trash2 size={14} /></button>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
