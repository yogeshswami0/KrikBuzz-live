const TOKEN_KEY = 'krikbuzz_auth_token';

export const getStoredToken = () => {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
};

export const setStoredToken = (token) => {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
};

const normalizeHttpBase = (raw) => {
  const cleaned = String(raw || '').trim().replace(/\/$/, '');
  if (!cleaned) return '';
  if (/^https?:\/\//i.test(cleaned)) return cleaned;
  return `https://${cleaned}`;
};

const normalizeWsBase = (raw) => {
  const cleaned = String(raw || '').trim().replace(/\/$/, '');
  if (!cleaned) return '';
  if (/^wss?:\/\//i.test(cleaned)) return cleaned;
  if (/^https?:\/\//i.test(cleaned)) {
    return cleaned.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
  }
  return `wss://${cleaned}`;
};

const API_BASE = normalizeHttpBase(import.meta.env.VITE_API_URL);

export async function apiRequest(path, { method = 'GET', body, token, signal } = {}) {
  const authToken = token !== undefined ? token : getStoredToken();
  const headers = {
    'Content-Type': 'application/json',
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  });

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const err = new Error(data?.error || data?.message || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }

  return data;
}

export const getWsBaseUrl = () => {
  const configured = normalizeWsBase(import.meta.env.VITE_WS_URL);
  if (configured) return configured;
  if (API_BASE) {
    return normalizeWsBase(API_BASE);
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}`;
};
