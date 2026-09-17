// One fetch wrapper for the whole app. It holds the access token in memory,
// keeps the refresh token in localStorage, and transparently retries a request
// once after refreshing - so a 30-minute access token is invisible to screens.

const ACCESS_KEY = 'aco.access';
const REFRESH_KEY = 'aco.refresh';

let accessToken = sessionStorage.getItem(ACCESS_KEY) || null;
let refreshPromise = null;
const listeners = new Set();

export function onAuthLost(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getTokens() {
  return { access: accessToken, refresh: localStorage.getItem(REFRESH_KEY) };
}

export function setTokens({ token, refreshToken }) {
  accessToken = token || null;
  if (token) sessionStorage.setItem(ACCESS_KEY, token);
  else sessionStorage.removeItem(ACCESS_KEY);
  if (refreshToken) localStorage.setItem(REFRESH_KEY, refreshToken);
}

export function clearTokens() {
  accessToken = null;
  sessionStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
}

export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

async function readError(response) {
  let payload = null;
  try { payload = await response.json(); } catch (e) { /* not JSON */ }
  const message = (payload && (payload.error || payload.message))
    || (response.status === 500
      ? 'Something went wrong on the server.'
      : `Request failed (${response.status})`);
  return new ApiError(response.status, message, payload && payload.details);
}

// Only one refresh is ever in flight: parallel 401s all await the same call
// instead of racing and invalidating each other's rotated token.
async function refreshAccess() {
  if (refreshPromise) return refreshPromise;
  const refreshToken = localStorage.getItem(REFRESH_KEY);
  if (!refreshToken) return null;

  refreshPromise = (async () => {
    try {
      const response = await fetch('/api/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (!response.ok) throw await readError(response);
      const data = await response.json();
      setTokens(data);
      return data.token;
    } catch (err) {
      clearTokens();
      listeners.forEach((fn) => fn());
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

async function request(method, path, { body, query, isForm, signal } = {}, retry = true) {
  const url = new URL(path.startsWith('/api') ? path : `/api${path}`, window.location.origin);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
    }
  }

  const headers = {};
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  if (body && !isForm) headers['Content-Type'] = 'application/json';

  const response = await fetch(url.toString(), {
    method,
    headers,
    signal,
    body: isForm ? body : (body ? JSON.stringify(body) : undefined),
  });

  if (response.status === 401 && retry) {
    const fresh = await refreshAccess();
    if (fresh) return request(method, path, { body, query, isForm, signal }, false);
    listeners.forEach((fn) => fn());
  }

  if (!response.ok) throw await readError(response);
  if (response.status === 204) return null;

  const type = response.headers.get('content-type') || '';
  return type.includes('application/json') ? response.json() : response.text();
}

export const api = {
  get: (path, query, opts) => request('GET', path, { query, ...opts }),
  post: (path, body, opts) => request('POST', path, { body, ...opts }),
  put: (path, body, opts) => request('PUT', path, { body, ...opts }),
  del: (path, opts) => request('DELETE', path, opts),
  upload: (path, formData, method = 'POST') => request(method, path, { body: formData, isForm: true }),
  fileUrl: (relPath, download) => (relPath
    ? `/api/files/${relPath}${download ? '?download=1' : ''}`
    : null),
};

export default api;
