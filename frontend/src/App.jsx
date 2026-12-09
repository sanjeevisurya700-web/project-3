import { useEffect, useState } from 'react';
import { api, getToken, setToken, setUnauthorizedHandler } from './api.js';
import Auth from './components/Auth.jsx';
import Files from './components/Files.jsx';
import Workspace from './components/Workspace.jsx';

export default function App() {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(!getToken());
  const [file, setFile] = useState(null);

  const signOut = () => {
    setToken(null);
    setUser(null);
    setFile(null);
  };

  useEffect(() => {
    setUnauthorizedHandler(signOut);
    if (getToken()) api.me().then((r) => setUser(r.user)).catch(() => setToken(null)).finally(() => setReady(true));
  }, []);

  if (!ready) return null;
  if (!user) return <Auth onAuth={(r) => { setToken(r.token); setUser(r.user); }} />;

  return (
    <>
      <header className="topbar">
        <strong onClick={() => setFile(null)} className="brand">DataClean</strong>
        <span className="spacer" />
        <span className="muted">{user.name}</span>
        <button className="btn ghost" onClick={signOut}>Sign out</button>
      </header>
      <main>{file ? <Workspace file={file} onBack={() => setFile(null)} /> : <Files onOpen={setFile} />}</main>
    </>
  );
}
