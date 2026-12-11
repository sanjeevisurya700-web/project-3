import { useEffect, useState } from 'react';
import { CircleHelp, LayoutGrid, LogOut, Workflow, X } from 'lucide-react';
import { api, getToken, setToken, setUnauthorizedHandler } from './api.js';
import Auth from './components/Auth.jsx';
import Files from './components/Files.jsx';
import Workspace from './components/Workspace.jsx';

function Help({ onClose }) {
  return (
    <div className="modalback" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="How it works" onClick={(e) => e.stopPropagation()}>
        <div className="modalhead"><h3>How it works</h3><button className="btn ghost icon" onClick={onClose} aria-label="Close"><X size={16} /></button></div>
        <ol className="helplist">
          <li>Upload a file</li>
          <li>Add steps (click or drag)</li>
          <li>Connect them with the dots</li>
          <li>Run</li>
          <li>Download</li>
        </ol>
      </div>
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(!getToken());
  const [file, setFile] = useState(null);
  const [help, setHelp] = useState(false);

  const signOut = () => { setToken(null); setUser(null); setFile(null); };

  useEffect(() => {
    setUnauthorizedHandler(signOut);
    if (getToken()) api.me().then((r) => setUser(r.user)).catch(() => setToken(null)).finally(() => setReady(true));
  }, []);

  if (!ready) return null;
  if (!user) return <Auth onAuth={(r) => { setToken(r.token); setUser(r.user); }} />;

  return (
    <div className="shell">
      <nav className="rail" aria-label="Main">
        <div className="logo" title="DataClean"><Workflow size={16} /></div>
        <button className={`railbtn ${file ? '' : 'on'}`} onClick={() => setFile(null)} title="Datasets" aria-label="Datasets"><LayoutGrid size={16} /></button>
        <span className="spacer" />
        <button className="railbtn" onClick={() => setHelp(true)} title="How it works" aria-label="How it works"><CircleHelp size={16} /></button>
        <button className="railbtn" onClick={signOut} title={`Sign out (${user.name})`} aria-label="Sign out"><LogOut size={16} /></button>
        <div className="avatar" title={user.name}>{user.name.trim()[0]?.toUpperCase()}</div>
      </nav>
      <div className="stage">{file ? <Workspace key={file.id} file={file} onBack={() => setFile(null)} /> : <Files onOpen={setFile} />}</div>
      {help && <Help onClose={() => setHelp(false)} />}
    </div>
  );
}
