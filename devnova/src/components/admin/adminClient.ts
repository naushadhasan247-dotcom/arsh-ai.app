import { getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';

export async function getIdToken(): Promise<string> {
  try {
    const u = getAuth(getApp()).currentUser;
    return u ? await u.getIdToken() : '';
  } catch {
    return '';
  }
}

let installed = false;
/**
 * Adds the signed-in user's Firebase ID token (header x-fb-id-token) to every same-origin /api/ request, so the
 * server can enforce blocks and daily limits. Call once at app start. The token never leaves your own domain.
 */
export function installAuthFetch(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const orig = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    try {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const u = new URL(raw, window.location.origin);
      if (u.origin === window.location.origin && u.pathname.startsWith('/api/') && !u.pathname.startsWith('/api/auth/')) {
        const token = await getIdToken();
        if (token) {
          const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
          headers.set('x-fb-id-token', token);
          return orig(input, { ...init, headers });
        }
      }
    } catch {
      /* fall through to the plain request */
    }
    return orig(input, init);
  };
}

/** Asks the SERVER whether this user is the admin. The panel button is shown only when this returns true. */
export async function fetchIsAdmin(): Promise<boolean> {
  try {
    const token = await getIdToken();
    if (!token) return false;
    const r = await fetch('/api/admin/whoami', { headers: { 'x-fb-id-token': token } });
    if (!r.ok) return false;
    return ((await r.json()) as { admin?: boolean }).admin === true;
  } catch {
    return false;
  }
}

export async function adminApi<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = await getIdToken();
  const r = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-fb-id-token': token },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let j: { error?: string } = {};
  try {
    j = JSON.parse(text);
  } catch {
    /* non-json */
  }
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j as T;
}

