const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const KEY = 'dataclean_token';
export const getToken = () => localStorage.getItem(KEY);
export const setToken = (t) => (t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY));

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => (onUnauthorized = fn);

async function request(path, { method = 'GET', body, form, raw } = {}) {
  const headers = {};
  if (getToken()) headers.Authorization = `Bearer ${getToken()}`;
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${API}/api${path}`, { method, headers, body: form ?? (body ? JSON.stringify(body) : undefined) });
  if (!res.ok) {
    if (res.status === 401 && getToken()) onUnauthorized();
    const msg = (await res.json().catch(() => ({}))).error || `Request failed (${res.status})`;
    throw new Error(msg);
  }
  if (raw) return res;
  return res.status === 204 ? null : res.json();
}

export const api = {
  login: (b) => request('/auth/login', { method: 'POST', body: b }),
  register: (b) => request('/auth/register', { method: 'POST', body: b }),
  me: () => request('/auth/me'),
  files: () => request('/files'),
  upload: (file) => {
    const form = new FormData();
    form.append('file', file);
    return request('/files', { method: 'POST', form });
  },
  deleteFile: (id) => request(`/files/${id}`, { method: 'DELETE' }),
  preview: (id, ops, page, pageSize, view = {}) => request(`/files/${id}/preview`, { method: 'POST', body: { ops, page, pageSize, ...view } }),
  operations: (id) => request(`/files/${id}/operations`),
  saveOps: (id, ops, graph) => request(`/files/${id}/operations`, { method: 'POST', body: { ops, graph } }),
  async exportFile(id, ops, format, graph) {
    const res = await request(`/files/${id}/export`, { method: 'POST', body: { ops, format, graph }, raw: true });
    const name = /filename="?([^"]+)"?/.exec(res.headers.get('Content-Disposition') || '')?.[1] || `cleaned.${format}`;
    const url = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    a.click();
    URL.revokeObjectURL(url);
  },
};
