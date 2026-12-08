// Client side of the 1-click GitHub OAuth flow (server routes: /api/auth/github, /api/auth/github/callback).

const MESSAGE_TYPE = 'devnova-github-oauth';

export interface GitHubOAuthResult {
  token: string;
  scope: string;
}

export const GITHUB_TOKEN_EVENT = 'devnova:github-token';

export async function isGitHubOAuthConfigured(): Promise<boolean> {
  try {
    const res = await fetch('/api/auth/github/config');
    if (!res.ok) return false;
    const data = (await res.json()) as { configured?: boolean };
    return Boolean(data.configured);
  } catch {
    return false;
  }
}

/**
 * Opens the GitHub login popup. Resolves with the access token once the user approves.
 * If the popup is blocked, falls back to a full-page redirect (the app picks the token up on return).
 */
export function connectGitHub(): Promise<GitHubOAuthResult> {
  return new Promise((resolve, reject) => {
    const width = 520;
    const height = 720;
    const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
    const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
    const popup = window.open(
      '/api/auth/github',
      'devnova-github-oauth',
      `width=${width},height=${height},left=${left},top=${top}`
    );
    if (!popup) {
      window.location.href = '/api/auth/github';
      return;
    }

    let settled = false;
    const cleanup = () => {
      settled = true;
      window.removeEventListener('message', onMessage);
      window.clearInterval(timer);
    };

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as { type?: string; token?: string; scope?: string; error?: string } | null;
      if (!data || data.type !== MESSAGE_TYPE) return;
      cleanup();
      if (data.error) {
        reject(new Error(data.error));
        return;
      }
      if (!data.token) {
        reject(new Error('GitHub did not return a token.'));
        return;
      }
      const result = { token: data.token, scope: data.scope || '' };
      window.dispatchEvent(new CustomEvent<GitHubOAuthResult>(GITHUB_TOKEN_EVENT, { detail: result }));
      resolve(result);
    };

    const timer = window.setInterval(() => {
      if (!settled && popup.closed) {
        cleanup();
        reject(new Error('GitHub login window was closed before finishing.'));
      }
    }, 600);

    window.addEventListener('message', onMessage);
  });
}

/** Picks up the result of the redirect fallback (#github_token=... / #github_error=...) and clears the URL. */
export function consumeGitHubRedirectResult(): { token?: string; error?: string } | null {
  const hash = window.location.hash.replace(/^#/, '');
  if (!hash) return null;
  const params = new URLSearchParams(hash);
  const token = params.get('github_token');
  const error = params.get('github_error');
  if (!token && !error) return null;
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  return token ? { token } : { error: error || 'GitHub login failed.' };
}

export function hasRequiredGitHubScopes(scope: string): boolean {
  if (!scope) return true; // scope header not reported; let API calls surface any problem
  const granted = scope.split(/[\s,]+/).filter(Boolean);
  return granted.includes('repo') && granted.includes('workflow');
}
