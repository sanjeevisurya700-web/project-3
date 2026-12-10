import { useEffect, useRef, useState } from 'react';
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
      <section className="hero">
        <h1>Clean your data</h1>
        <p className="flow">Upload <i>→</i> Review <i>→</i> Clean <i>→</i> Download</p>
      </section>

      <div
        className={`drop ${drag ? 'over' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); upload(e.dataTransfer.files[0]); }}
      >
        <div className="dropicon">⬆</div>
        <p><strong>{busy ? 'Reading your file…' : 'Drop a CSV or Excel file here'}</strong></p>
        <div className="row center-row">
          <button className="btn primary big" disabled={busy} onClick={() => input.current.click()}>Choose a file</button>
          <span className="muted">or</span>
          <button className="btn big" disabled={busy} onClick={() => upload(new File([SAMPLE], 'sample_data.csv', { type: 'text/csv' }))}>Try a sample file</button>
        </div>
        <input ref={input} type="file" accept=".csv,.xlsx,.xls" hidden onChange={(e) => { upload(e.target.files[0]); e.target.value = ''; }} />
      </div>
      {error && <div className="error" role="alert">{error}</div>}

      {files && files.length > 0 && (
        <div className="stats dash">
          <div className="stat"><div className="statv">{files.length}</div>datasets</div>
          <div className="stat"><div className="statv">{files.reduce((a, f) => a + f.row_count, 0).toLocaleString()}</div>total rows</div>
          <div className="stat"><div className="statv">{files.filter((f) => f.versions > 0).length}</div>cleaned</div>
          <div className="stat"><div className="statv">{files.filter((f) => f.versions === 0).length}</div>not cleaned yet</div>
        </div>
      )}
      <h2>Your datasets</h2>
      {files === null ? <p className="muted">Loading…</p> : files.length === 0 ? <p className="muted">No files yet.</p> : (
        <div className="card flush">
          <table>
            <thead><tr><th>File</th><th className="num">Rows</th><th className="num">Columns</th><th className="num">Size</th><th>Status</th><th>Uploaded</th><th /></tr></thead>
            <tbody>
              {files.map((f) => (
                <tr key={f.id}>
                  <td><button className="link" onClick={() => onOpen(f)}>{f.original_name}</button></td>
                  <td className="num">{f.row_count.toLocaleString()}</td>
                  <td className="num">{f.col_count}</td>
                  <td className="num">{size(Number(f.size_bytes))}</td>
                  <td>{f.versions > 0 ? <span className="pill ok">Cleaned</span> : <span className="pill">New</span>}</td>
                  <td>{new Date(f.created_at).toLocaleDateString()}</td>
                  <td className="num">
                    <button className="btn" onClick={() => onOpen(f)}>Open</button>{' '}
                    <button className="btn ghost danger" onClick={() => remove(f)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
