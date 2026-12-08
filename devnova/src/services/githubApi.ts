import { encryptForGitHubSecret } from './cryptoVault';
import type { ApkAsset, BuildRun, RepoConnection } from '../types/devnova';

const GH_API = 'https://api.github.com';

function ghHeaders(token: string, extra: Record<string, string> = {}): Record<string, string> {
  if (!token.trim()) {
    throw new Error("GitHub is not connected. Click 'Connect GitHub' to sign in.");
  }
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token.trim()}`,
    'X-GitHub-Api-Version': '2022-11-28',
    ...extra,
  };
}

async function ghFetch<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${GH_API}${path}`, {
    ...init,
    headers: ghHeaders(token, (init.headers as Record<string, string>) || {}),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`GitHub API ${res.status}: ${txt.slice(0, 400)}`);
  }
  if (res.status === 204) return null as T;
  return (await res.json()) as T;
}

function encodePath(filePath: string): string {
  return filePath.split('/').map(encodeURIComponent).join('/');
}

function base64DecodeUtf8(b64: string): string {
  const bin = atob(b64.replace(/\n/g, ''));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function base64EncodeUtf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return btoa(bin);
}

export async function getAuthenticatedUser(token: string) {
  return ghFetch<{
    login: string;
    name: string | null;
    avatar_url: string;
    html_url: string;
    public_repos: number;
    followers: number;
  }>('/user', token);
}

export async function listUserRepos(token: string) {
  return ghFetch<
    Array<{
      id: number;
      name: string;
      full_name: string;
      private: boolean;
      default_branch: string;
      description: string | null;
      stargazers_count: number;
      forks_count: number;
      open_issues_count: number;
      html_url: string;
      owner: { login: string };
    }>
  >('/user/repos?sort=updated&per_page=40', token);
}

export async function getRepoInfo(conn: RepoConnection, token: string) {
  return ghFetch<{
    id: number;
    full_name: string;
    private: boolean;
    default_branch: string;
    description: string | null;
    stargazers_count: number;
    forks_count: number;
    open_issues_count: number;
    subscribers_count: number;
    html_url: string;
  }>(`/repos/${encodeURIComponent(conn.owner)}/${encodeURIComponent(conn.repo)}`, token);
}

export async function createRepository(
  token: string,
  name: string,
  description: string,
  isPrivate: boolean
) {
  return ghFetch<{ full_name: string; html_url: string; default_branch: string; owner: { login: string }; name: string }>(
    '/user/repos',
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, description, private: isPrivate, auto_init: true }),
    }
  );
}

export async function updateRepoVisibility(
  conn: RepoConnection,
  token: string,
  isPrivate: boolean
) {
  return ghFetch<{ private: boolean; full_name: string }>(
    `/repos/${encodeURIComponent(conn.owner)}/${encodeURIComponent(conn.repo)}`,
    token,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ private: isPrivate }),
    }
  );
}

export async function applyBranchProtection(
  conn: RepoConnection,
  token: string,
  branch: string,
  options: { requirePrReviews: boolean; allowForcePush: boolean; allowDeletions: boolean }
) {
  return ghFetch(
    `/repos/${encodeURIComponent(conn.owner)}/${encodeURIComponent(conn.repo)}/branches/${encodeURIComponent(
      branch
    )}/protection`,
    token,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        required_status_checks: null,
        enforce_admins: false,
        required_pull_request_reviews: options.requirePrReviews
          ? { required_approving_review_count: 1 }
          : null,
        restrictions: null,
        allow_force_pushes: options.allowForcePush,
        allow_deletions: options.allowDeletions,
      }),
    }
  );
}

export async function deleteRepository(conn: RepoConnection, token: string): Promise<void> {
  await ghFetch(
    `/repos/${encodeURIComponent(conn.owner)}/${encodeURIComponent(conn.repo)}`,
    token,
    { method: 'DELETE' }
  );
}

export async function scanRepoTree(conn: RepoConnection, token: string): Promise<string[]> {
  const data = await ghFetch<{ truncated: boolean; tree: Array<{ path: string; type: string }> }>(
    `/repos/${encodeURIComponent(conn.owner)}/${encodeURIComponent(conn.repo)}/git/trees/${encodeURIComponent(
      conn.branch || 'main'
    )}?recursive=1`,
    token
  );
  return data.tree.filter((item) => item.type === 'blob').map((item) => item.path);
}

export async function readRepoFile(
  conn: RepoConnection,
  token: string,
  filePath: string
): Promise<{ path: string; sha: string; content: string }> {
  const data = await ghFetch<{ type: string; encoding: string; sha: string; content: string }>(
    `/repos/${encodeURIComponent(conn.owner)}/${encodeURIComponent(conn.repo)}/contents/${encodePath(
      filePath
    )}?ref=${encodeURIComponent(conn.branch || 'main')}`,
    token
  );
  if (data.type !== 'file' || data.encoding !== 'base64') {
    throw new Error(`Cannot decode file: ${filePath}`);
  }
  return {
    path: filePath,
    sha: data.sha,
    content: base64DecodeUtf8(data.content),
  };
}

export interface CommitFileChange {
  path: string;
  content?: string;
  isBase64?: boolean;
  delete?: boolean;
}

export async function upsertRepoFile(
  conn: RepoConnection,
  token: string,
  filePath: string,
  content: string,
  message: string,
  sha?: string | null,
  isBase64 = false
): Promise<{ sha: string; commitSha: string }> {
  const repoBase = `/repos/${encodeURIComponent(conn.owner)}/${encodeURIComponent(conn.repo)}`;
  let currentSha = sha;
  if (!currentSha) {
    try {
      const existing = await ghFetch<{ sha: string }>(
        `${repoBase}/contents/${encodePath(filePath)}?ref=${encodeURIComponent(conn.branch || 'main')}`,
        token
      );
      currentSha = existing.sha;
    } catch {
      currentSha = undefined;
    }
  }
  const res = await ghFetch<{ content: { sha: string }; commit: { sha: string } }>(
    `${repoBase}/contents/${encodePath(filePath)}`,
    token,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message,
        content: isBase64 ? content : base64EncodeUtf8(content),
        branch: conn.branch || 'main',
        ...(currentSha ? { sha: currentSha } : {}),
      }),
    }
  );
  return { sha: res.content.sha, commitSha: res.commit.sha };
}

export async function deleteRepoFile(
  conn: RepoConnection,
  token: string,
  filePath: string,
  message: string,
  sha?: string | null
): Promise<void> {
  const repoBase = `/repos/${encodeURIComponent(conn.owner)}/${encodeURIComponent(conn.repo)}`;
  let targetSha = sha;
  if (!targetSha) {
    const existing = await ghFetch<{ sha: string }>(
      `${repoBase}/contents/${encodePath(filePath)}?ref=${encodeURIComponent(conn.branch || 'main')}`,
      token
    );
    targetSha = existing.sha;
  }
  await ghFetch(`${repoBase}/contents/${encodePath(filePath)}`, token, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message,
      sha: targetSha,
      branch: conn.branch || 'main',
    }),
  });
}

export async function renameRepoFile(
  conn: RepoConnection,
  token: string,
  oldPath: string,
  newPath: string,
  content: string,
  oldSha?: string | null,
  isBase64 = false
): Promise<{ sha: string }> {
  const upserted = await upsertRepoFile(
    conn,
    token,
    newPath,
    content,
    `Rename ${oldPath} -> ${newPath}`,
    null,
    isBase64
  );
  await deleteRepoFile(conn, token, oldPath, `Remove old path ${oldPath}`, oldSha);
  return { sha: upserted.sha };
}

export async function commitMultipleFiles(
  conn: RepoConnection,
  token: string,
  changes: CommitFileChange[],
  message: string
): Promise<string> {
  const branch = conn.branch || 'main';
  const repoBase = `/repos/${encodeURIComponent(conn.owner)}/${encodeURIComponent(conn.repo)}`;

  for (let attempt = 1; attempt <= 3; attempt++) {
    const ref = await ghFetch<{ object: { sha: string } }>(`${repoBase}/git/ref/heads/${encodeURIComponent(branch)}`, token);
    const headSha = ref.object.sha;
    const headCommit = await ghFetch<{ tree: { sha: string } }>(`${repoBase}/git/commits/${headSha}`, token);

    const treeEntries: Array<{ path: string; mode: string; type: string; sha?: string | null }> = [];
    for (const ch of changes) {
      if (ch.delete) {
        treeEntries.push({ path: ch.path, mode: '100644', type: 'blob', sha: null });
      } else {
        const blob = await ghFetch<{ sha: string }>(`${repoBase}/git/blobs`, token, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            content: ch.isBase64 ? ch.content ?? '' : base64EncodeUtf8(ch.content ?? ''),
            encoding: 'base64',
          }),
        });
        treeEntries.push({ path: ch.path, mode: '100644', type: 'blob', sha: blob.sha });
      }
    }

    const newTree = await ghFetch<{ sha: string }>(`${repoBase}/git/trees`, token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        base_tree: headCommit.tree.sha,
        tree: treeEntries,
      }),
    });

    const newCommit = await ghFetch<{ sha: string }>(`${repoBase}/git/commits`, token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message,
        tree: newTree.sha,
        parents: [headSha],
      }),
    });

    try {
      await ghFetch(`${repoBase}/git/refs/heads/${encodeURIComponent(branch)}`, token, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sha: newCommit.sha, force: false }),
      });
      return newCommit.sha;
    } catch (err) {
      if (attempt === 3) throw err;
    }
  }
  throw new Error('Failed to push commit after 3 retries.');
}

export async function listBranches(conn: RepoConnection, token: string) {
  return ghFetch<Array<{ name: string; protected: boolean; commit: { sha: string } }>>(
    `/repos/${encodeURIComponent(conn.owner)}/${encodeURIComponent(conn.repo)}/branches?per_page=50`,
    token
  );
}

export async function createBranch(conn: RepoConnection, token: string, newBranch: string, fromBranch?: string) {
  const base = fromBranch || conn.branch || 'main';
  const ref = await ghFetch<{ object: { sha: string } }>(
    `/repos/${encodeURIComponent(conn.owner)}/${encodeURIComponent(conn.repo)}/git/ref/heads/${encodeURIComponent(base)}`,
    token
  );
  return ghFetch(`/repos/${encodeURIComponent(conn.owner)}/${encodeURIComponent(conn.repo)}/git/refs`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ref: `refs/heads/${newBranch}`, sha: ref.object.sha }),
  });
}

export async function listCommits(conn: RepoConnection, token: string) {
  return ghFetch<
    Array<{
      sha: string;
      html_url: string;
      commit: { message: string; author: { name: string; date: string } };
    }>
  >(
    `/repos/${encodeURIComponent(conn.owner)}/${encodeURIComponent(conn.repo)}/commits?sha=${encodeURIComponent(
      conn.branch || 'main'
    )}&per_page=25`,
    token
  );
}

export async function rollbackToCommit(conn: RepoConnection, token: string, targetSha: string): Promise<string> {
  const repoBase = `/repos/${encodeURIComponent(conn.owner)}/${encodeURIComponent(conn.repo)}`;
  const branch = conn.branch || 'main';
  const ref = await ghFetch<{ object: { sha: string } }>(`${repoBase}/git/ref/heads/${encodeURIComponent(branch)}`, token);
  const oldCommit = await ghFetch<{ tree: { sha: string } }>(`${repoBase}/git/commits/${targetSha}`, token);
  const rollbackCommit = await ghFetch<{ sha: string }>(`${repoBase}/git/commits`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: `Rollback workspace to ${targetSha.slice(0, 7)}`,
      tree: oldCommit.tree.sha,
      parents: [ref.object.sha],
    }),
  });
  await ghFetch(`${repoBase}/git/refs/heads/${encodeURIComponent(branch)}`, token, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sha: rollbackCommit.sha, force: false }),
  });
  return rollbackCommit.sha;
}

export async function listIssues(conn: RepoConnection, token: string) {
  const items = await ghFetch<
    Array<{
      number: number;
      title: string;
      body: string | null;
      state: string;
      html_url: string;
      created_at: string;
      user: { login: string };
      pull_request?: unknown;
    }>
  >(`/repos/${encodeURIComponent(conn.owner)}/${encodeURIComponent(conn.repo)}/issues?state=all&per_page=30`, token);
  return items.filter((x) => !x.pull_request);
}

export async function createIssue(conn: RepoConnection, token: string, title: string, body: string) {
  return ghFetch<{ number: number; html_url: string }>(
    `/repos/${encodeURIComponent(conn.owner)}/${encodeURIComponent(conn.repo)}/issues`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, body }),
    }
  );
}

export async function listPullRequests(conn: RepoConnection, token: string) {
  return ghFetch<
    Array<{
      number: number;
      title: string;
      body: string | null;
      state: string;
      html_url: string;
      head: { ref: string };
      base: { ref: string };
      user: { login: string };
    }>
  >(`/repos/${encodeURIComponent(conn.owner)}/${encodeURIComponent(conn.repo)}/pulls?state=all&per_page=30`, token);
}

export async function createPullRequest(
  conn: RepoConnection,
  token: string,
  title: string,
  head: string,
  base: string,
  body: string
) {
  return ghFetch<{ number: number; html_url: string }>(
    `/repos/${encodeURIComponent(conn.owner)}/${encodeURIComponent(conn.repo)}/pulls`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, head, base, body }),
    }
  );
}

export async function mergePullRequest(conn: RepoConnection, token: string, prNumber: number) {
  return ghFetch<{ merged: boolean; sha: string; message: string }>(
    `/repos/${encodeURIComponent(conn.owner)}/${encodeURIComponent(conn.repo)}/pulls/${prNumber}/merge`,
    token,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ merge_method: 'squash' }),
    }
  );
}

export async function toggleStarRepo(conn: RepoConnection, token: string): Promise<boolean> {
  const url = `${GH_API}/user/starred/${encodeURIComponent(conn.owner)}/${encodeURIComponent(conn.repo)}`;
  const check = await fetch(url, { headers: ghHeaders(token) });
  const currentlyStarred = check.status === 204;
  await fetch(url, {
    method: currentlyStarred ? 'DELETE' : 'PUT',
    headers: ghHeaders(token),
  });
  return !currentlyStarred;
}

export async function forkRepo(conn: RepoConnection, token: string) {
  return ghFetch<{ full_name: string; html_url: string }>(
    `/repos/${encodeURIComponent(conn.owner)}/${encodeURIComponent(conn.repo)}/forks`,
    token,
    { method: 'POST', body: '{}' }
  );
}

export async function watchRepo(conn: RepoConnection, token: string) {
  return ghFetch(
    `/repos/${encodeURIComponent(conn.owner)}/${encodeURIComponent(conn.repo)}/subscription`,
    token,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subscribed: true, ignored: false }),
    }
  );
}

export async function fetchContributionCalendar(username: string, token: string) {
  const query = `query($login: String!) {
    user(login: $login) {
      contributionsCollection {
        contributionCalendar {
          totalContributions
          weeks {
            contributionDays {
              contributionCount
              date
            }
          }
        }
      }
    }
  }`;
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: ghHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ query, variables: { login: username } }),
  });
  const json = (await res.json()) as {
    data?: {
      user?: {
        contributionsCollection?: {
          contributionCalendar?: {
            totalContributions: number;
            weeks: Array<{ contributionDays: Array<{ contributionCount: number; date: string }> }>;
          };
        };
      };
    };
    errors?: Array<{ message: string }>;
  };
  if (json.errors?.length) {
    throw new Error(json.errors.map((e) => e.message).join('; '));
  }
  return json.data?.user?.contributionsCollection?.contributionCalendar ?? null;
}

export async function dispatchApkWorkflow(
  conn: RepoConnection,
  token: string,
  workflowFile: string,
  inputs: Record<string, string | boolean>
): Promise<void> {
  await ghFetch(
    `/repos/${encodeURIComponent(conn.owner)}/${encodeURIComponent(conn.repo)}/actions/workflows/${encodeURIComponent(
      workflowFile
    )}/dispatches`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ref: conn.branch || 'main',
        inputs: Object.fromEntries(Object.entries(inputs).map(([k, val]) => [k, String(val)])),
      }),
    }
  );
}

export async function listWorkflowRuns(conn: RepoConnection, token: string): Promise<BuildRun[]> {
  const data = await ghFetch<{ workflow_runs: BuildRun[] }>(
    `/repos/${encodeURIComponent(conn.owner)}/${encodeURIComponent(conn.repo)}/actions/runs?per_page=15`,
    token
  );
  return data.workflow_runs || [];
}

export async function fetchRunJobsAndLogs(
  conn: RepoConnection,
  token: string,
  runId: number
): Promise<{ summary: string; rawLogs: string }> {
  const repoBase = `/repos/${encodeURIComponent(conn.owner)}/${encodeURIComponent(conn.repo)}`;
  const jobsData = await ghFetch<{
    jobs: Array<{
      id: number;
      name: string;
      status: string;
      conclusion: string | null;
      steps?: Array<{ name: string; status: string; conclusion: string | null }>;
    }>;
  }>(`${repoBase}/actions/runs/${runId}/jobs?per_page=30`, token);

  let summary = '';
  let rawLogs = '';

  for (const job of jobsData.jobs || []) {
    summary += `\n[Job] ${job.name} (${job.conclusion || job.status})\n`;
    for (const step of job.steps || []) {
      const icon = step.conclusion === 'success' ? '✓' : step.conclusion === 'failure' ? '✕' : '•';
      summary += `  ${icon} ${step.name}: ${step.conclusion || step.status}\n`;
    }
    if (job.conclusion === 'failure' || job.status === 'in_progress') {
      try {
        const proxyRes = await fetch('/api/github/job-logs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            owner: conn.owner,
            repo: conn.repo,
            jobId: job.id,
            token: token.trim(),
          }),
        });
        if (proxyRes.ok) {
          const logData = (await proxyRes.json()) as { logs?: string };
          if (logData.logs) {
            rawLogs += `\n=== ${job.name} ===\n${logData.logs.slice(-24000)}\n`;
          }
        }
      } catch {
        // fallback cleanly to step summary if upstream log fetch unavailable
      }
    }
  }

  return { summary: summary.trim(), rawLogs: rawLogs.trim() || summary.trim() };
}

export async function listApkReleases(conn: RepoConnection, token: string): Promise<ApkAsset[]> {
  const releases = await ghFetch<
    Array<{
      name: string | null;
      tag_name: string;
      created_at: string;
      assets: Array<{
        id: number;
        name: string;
        size: number;
        browser_download_url: string;
        download_count: number;
      }>;
    }>
  >(`/repos/${encodeURIComponent(conn.owner)}/${encodeURIComponent(conn.repo)}/releases?per_page=30`, token);

  const apks: ApkAsset[] = [];
  for (const rel of releases) {
    for (const asset of rel.assets || []) {
      if (/\.(apk|aab)$/i.test(asset.name)) {
        apks.push({
          id: asset.id,
          name: asset.name,
          url: asset.browser_download_url,
          size: asset.size,
          tag: rel.tag_name,
          releaseName: rel.name || rel.tag_name,
          createdAt: rel.created_at,
          downloadCount: asset.download_count,
        });
      }
    }
  }
  return apks;
}

export async function syncSecretToGitHubRepo(
  conn: RepoConnection,
  token: string,
  secretName: string,
  secretValue: string
): Promise<void> {
  if (!secretValue.trim()) return;
  const repoBase = `/repos/${encodeURIComponent(conn.owner)}/${encodeURIComponent(conn.repo)}`;
  const pubKey = await ghFetch<{ key_id: string; key: string }>(
    `${repoBase}/actions/secrets/public-key`,
    token
  );
  const encryptedValue = await encryptForGitHubSecret(secretValue, pubKey.key);
  await ghFetch(`${repoBase}/actions/secrets/${encodeURIComponent(secretName)}`, token, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      encrypted_value: encryptedValue,
      key_id: pubKey.key_id,
    }),
  });
}

export async function deployToGitHubPages(
  conn: RepoConnection,
  token: string,
  customDomain?: string
): Promise<{ html_url: string; status?: string }> {
  const repoBase = `/repos/${encodeURIComponent(conn.owner)}/${encodeURIComponent(conn.repo)}`;
  try {
    await ghFetch(`${repoBase}/pages`, token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: { branch: conn.branch || 'main', path: '/' } }),
    });
  } catch {
    // Pages may already exist; update below
  }

  if (customDomain?.trim()) {
    await ghFetch(`${repoBase}/pages`, token, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cname: customDomain.trim(), https_enforced: true }),
    });
  }

  return ghFetch<{ html_url: string; status?: string }>(`${repoBase}/pages`, token);
}
