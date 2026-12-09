import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

const size = (b) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);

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
    try {
      const r = await api.upload(file);
      onOpen(r.file);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(f) {
    if (!confirm(`Delete "${f.original_name}" and its history?`)) return;
    try { await api.deleteFile(f.id); load(); } catch (e) { setError(e.message); }
  }

  return (
    <>
      <div
        className={`drop ${drag ? 'over' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); upload(e.dataTransfer.files[0]); }}
      >
        <p><strong>{busy ? 'Reading your file…' : 'Drop a CSV or Excel file here'}</strong></p>
        <button className="btn primary" disabled={busy} onClick={() => input.current.click()}>Choose file</button>
        <input ref={input} type="file" accept=".csv,.xlsx,.xls" hidden onChange={(e) => { upload(e.target.files[0]); e.target.value = ''; }} />
      </div>
      {error && <div className="error" role="alert">{error}</div>}

      <h2>Your files</h2>
      {files === null ? <p className="muted">Loading…</p> : files.length === 0 ? <p className="muted">No uploads yet.</p> : (
        <div className="card flush">
          <table>
            <thead><tr><th>File</th><th className="num">Rows</th><th className="num">Columns</th><th className="num">Size</th><th>Uploaded</th><th /></tr></thead>
            <tbody>
              {files.map((f) => (
                <tr key={f.id}>
                  <td><button className="link" onClick={() => onOpen(f)}>{f.original_name}</button></td>
                  <td className="num">{f.row_count.toLocaleString()}</td>
                  <td className="num">{f.col_count}</td>
                  <td className="num">{size(Number(f.size_bytes))}</td>
                  <td>{new Date(f.created_at).toLocaleString()}</td>
                  <td className="num"><button className="btn ghost danger" onClick={() => remove(f)}>Delete</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
