const RENDER_HTTP = 'https://prodigy-trackcode-4.onrender.com';

function resolveApiUrl() {
  if (process.env.REACT_APP_API_URL) return process.env.REACT_APP_API_URL;
  const host = window.location.hostname;
  if (window.location.port === '3000') {
    return `http://${host}:3001`;
  }
  if (host.endsWith('.vercel.app') || host.endsWith('.netlify.app')) {
    return RENDER_HTTP;
  }
  return window.location.origin;
}

export const API_URL = resolveApiUrl();

export async function apiFetch(path, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}
