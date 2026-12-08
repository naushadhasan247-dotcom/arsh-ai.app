// serverExtras.ts — Media proxy, Studio tools, GitHub live terminal/auto-fix PR agent, Security monitor.
// Wire-up (2 calls) is described in INTEGRATION.md. No new npm dependency is needed on the server.
import crypto from 'node:crypto';
import type express from 'express';

export interface ExtraDeps {
  callWithAutoRotation: (system: string, prompt: string) => Promise<{ parsed: Record<string, unknown>; tokensUsed: number }>;
  sendApiError: (res: express.Response, error: unknown, fallback: string) => void;
  cleanErrorMessage: (error: unknown, fallback: string) => string;
  redactSecrets: (text: string) => string;
  getGeminiClient: () => { models: { generateContent: (params: any) => Promise<any> } };
  rateLimit: (name: string, windowMs: number, max: number) => express.RequestHandler;
  modelPrimary: string;
}

// ---------------------------------------------------------------------------
// Security monitor state (in memory: resets when the server restarts)
// ---------------------------------------------------------------------------
interface SecEvent {
  t: number;
  ip: string;
  ua: string;
  type: string;
  uid: string;
  emailHash: string;
}
const secEvents: SecEvent[] = [];
const blockedHits: Array<{ t: number; ip: string; path: string }> = [];
const WINDOW = 10 * 60_000;

const h12 = (v: string) => (v ? crypto.createHash('sha256').update(v.toLowerCase()).digest('hex').slice(0, 12) : '');

/** Call BEFORE the rate limiters so every 429 is counted. */
export function installSecurityMonitor(app: express.Express): void {
  app.use('/api', (req, res, next) => {
    res.on('finish', () => {
      if (res.statusCode === 429) {
        blockedHits.push({ t: Date.now(), ip: req.ip || 'unknown', path: req.path.slice(0, 80) });
        if (blockedHits.length > 1000) blockedHits.splice(0, blockedHits.length - 1000);
      }
    });
    next();
  });
}

interface Alert {
  level: 'critical' | 'high' | 'medium';
  kind: string;
  detail: string;
  ip: string;
  at: number;
}

function analyze(): Alert[] {
  const now = Date.now();
  const recent = secEvents.filter((e) => now - e.t < WINDOW);
  const alerts: Alert[] = [];
  const byIp = new Map<string, SecEvent[]>();
  for (const e of recent) byIp.set(e.ip, [...(byIp.get(e.ip) || []), e]);
  for (const [ip, list] of byIp) {
    const fails = list.filter((e) => e.type === 'login_failed');
    if (fails.length >= 5) alerts.push({ level: 'high', kind: 'brute_force', detail: `${fails.length} failed logins in 10 min`, ip, at: fails[fails.length - 1].t });
    const accounts = new Set(fails.map((e) => e.emailHash).filter(Boolean));
    if (accounts.size >= 3) alerts.push({ level: 'critical', kind: 'credential_stuffing', detail: `${accounts.size} different accounts tried from one IP`, ip, at: now });
  }
  const floods = new Map<string, number>();
  for (const b of blockedHits) if (now - b.t < WINDOW) floods.set(b.ip, (floods.get(b.ip) || 0) + 1);
  for (const [ip, n] of floods) if (n >= 10) alerts.push({ level: 'medium', kind: 'request_flood', detail: `${n} requests were rate-limited in 10 min`, ip, at: now });
  // new device: successful login whose ip AND user-agent were never seen for this user before
  const seen = new Map<string, Set<string>>();
  for (const e of secEvents) {
    if (e.type !== 'login_success' || !e.uid) continue;
    const key = `${e.ip}|${e.ua}`;
    const set = seen.get(e.uid) || new Set<string>();
    if (set.size > 0 && !set.has(key) && now - e.t < 24 * 3600_000) {
      const ips = new Set([...set].map((s) => s.split('|')[0]));
      const uas = new Set([...set].map((s) => s.split('|').slice(1).join('|')));
      if (!ips.has(e.ip) && !uas.has(e.ua)) alerts.push({ level: 'medium', kind: 'new_device_login', detail: 'Login from a new IP and a new device', ip: e.ip, at: e.t });
    }
    set.add(key);
    seen.set(e.uid, set);
  }
  return alerts.sort((a, b) => b.at - a.at).slice(0, 50);
}

// ---------------------------------------------------------------------------
// Static code security rules (deterministic, no AI needed)
// ---------------------------------------------------------------------------
const CODE_RULES: Array<{ id: string; severity: 'critical' | 'high' | 'medium' | 'low'; re: RegExp; msg: string }> = [
  { id: 'secret-key', severity: 'critical', re: /(AIza[0-9A-Za-z_\-]{30,}|sk-[A-Za-z0-9_\-]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|AKIA[0-9A-Z]{16}|-----BEGIN (RSA |EC )?PRIVATE KEY-----)/, msg: 'Hard-coded secret / private key' },
  { id: 'secret-assign', severity: 'high', re: /\b(password|passwd|secret|api[_-]?key|access[_-]?token)\b\s*[:=]\s*['"][^'"\s]{12,}['"]/i, msg: 'Possible hard-coded credential' },
  { id: 'eval', severity: 'high', re: /\beval\s*\(|new\s+Function\s*\(/, msg: 'Dynamic code execution (eval / new Function)' },
  { id: 'child-process', severity: 'medium', re: /child_process|\bexecSync?\s*\(/, msg: 'Shell command execution: validate every input' },
  { id: 'inner-html', severity: 'medium', re: /\.innerHTML\s*=|dangerouslySetInnerHTML|document\.write\s*\(/, msg: 'Unsafe HTML injection (XSS risk)' },
  { id: 'cors-star', severity: 'medium', re: /Access-Control-Allow-Origin['"]?\s*[:,]\s*['"]\*['"]|origin\s*:\s*['"]\*['"]/, msg: 'CORS allows every origin' },
  { id: 'token-storage', severity: 'medium', re: /localStorage\.setItem\([^)]*(token|password|secret)/i, msg: 'Sensitive value saved in localStorage' },
  { id: 'cleartext', severity: 'medium', re: /usesCleartextTraffic\s*=\s*"true"/, msg: 'Android cleartext HTTP traffic allowed' },
  { id: 'http-url', severity: 'low', re: /['"]http:\/\/(?!localhost|127\.0\.0\.1|10\.0\.2\.2)[^'"\s]+/, msg: 'Insecure http:// URL' },
  { id: 'blank-target', severity: 'low', re: /target=["']_blank["'](?![^>]*noopener)/, msg: 'target=_blank without rel="noopener"' },
];
const SEV_PENALTY = { critical: 25, high: 12, medium: 5, low: 2 } as const;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
const SLUG = /^[a-zA-Z0-9._-]+$/;
const BRANCH_RE = /^[\w./-]{1,200}$/;
const VOICES = new Set(['alloy', 'echo', 'fable', 'onyx', 'nova', 'shimmer']);
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

class HttpErr extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function fetchMedia(urls: Array<{ url: string; headers?: Record<string, string> }>, prefix: string): Promise<{ buf: Buffer; type: string }> {
  let last = 'Pollinations did not return media.';
  for (const u of urls) {
    try {
      const r = await fetch(u.url, { headers: u.headers, signal: AbortSignal.timeout(90_000), redirect: 'follow' });
      const type = r.headers.get('content-type') || '';
      if (r.ok && type.startsWith(prefix)) return { buf: Buffer.from(await r.arrayBuffer()), type };
      last = `Pollinations HTTP ${r.status}${r.ok ? ` (unexpected type ${type.split(';')[0]})` : ''}`;
    } catch (e) {
      last = e instanceof Error ? e.message : 'network error';
    }
  }
  throw new HttpErr(last, 502);
}

// ---------------------------------------------------------------------------
// GitHub helpers for the live agent
// ---------------------------------------------------------------------------
async function gh<T = any>(token: string, method: string, apiPath: string, body?: unknown): Promise<T> {
  const r = await fetch(`https://api.github.com${apiPath}`, {
    method,
    signal: AbortSignal.timeout(30_000),
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'User-Agent': 'DevNova-AI',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { message: text.slice(0, 200) };
  }
  if (!r.ok) throw new HttpErr(`GitHub ${r.status}: ${String(data?.message || 'request failed')}`, r.status);
  return data as T;
}

async function ghJobLog(token: string, owner: string, repo: string, jobId: number): Promise<string> {
  const r = await fetch(`https://api.github.com/repos/${owner}/${repo}/actions/jobs/${jobId}/logs`, {
    redirect: 'follow',
    signal: AbortSignal.timeout(30_000),
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'User-Agent': 'DevNova-AI', 'X-GitHub-Api-Version': '2022-11-28' },
  });
  if (!r.ok) return `(could not download job log: HTTP ${r.status})`;
  return await r.text();
}

const SAFE_PATH = /^[\w@.\- /]+$/;
function okRepoPath(p: unknown): string | null {
  if (typeof p !== 'string') return null;
  const s = p.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (!s || s.length > 200 || s.startsWith('/') || s.split('/').some((x) => x === '..' || x === '' || x === '.git')) return null;
  if (!SAFE_PATH.test(s)) return null;
  if (/(^|\/)(\.env[\w.]*|node_modules|dist|build|\.git)(\/|$)/.test(s)) return null;
  if (/\.(jks|keystore|pem|p12|png|jpg|jpeg|zip|apk|aab)$/i.test(s)) return null;
  return s;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
export function registerExtraRoutes(app: express.Express, d: ExtraDeps): void {
  const { callWithAutoRotation, sendApiError, cleanErrorMessage, redactSecrets } = d;
  const pKey = () => (process.env.POLLINATIONS_API_KEY || '').trim();
  const pAuth = (): Record<string, string> => (pKey() ? { Authorization: `Bearer ${pKey()}` } : {});

  app.use('/api/media', d.rateLimit('media', 60_000, 20));
  app.use('/api/studio', d.rateLimit('studio', 60_000, 12));
  app.use('/api/gh/agent', d.rateLimit('gh-agent', 60_000, 6));
  app.use('/api/security/event', d.rateLimit('sec-event', 60_000, 40));
  app.use('/api/security/review', d.rateLimit('sec-review', 60_000, 6));

  const toEnglish = async (text: string): Promise<string> => {
    if (/^[\x00-\x7F]*$/.test(text)) return text;
    try {
      const { parsed } = await callWithAutoRotation(
        'You translate user text into short, vivid English for an AI image generator. Keep brand names. Return only JSON.',
        `Text: ${text}\n\nRespond STRICTLY with valid JSON: {"english": string}`
      );
      return typeof parsed.english === 'string' && parsed.english.trim() ? parsed.english.trim().slice(0, 800) : text;
    } catch {
      return text;
    }
  };

  // ---- Media: image / logo --------------------------------------------------
  app.post('/api/media/image', async (req, res) => {
    try {
      const b = (req.body || {}) as Record<string, unknown>;
      const prompt = str(b.prompt, 800);
      if (!prompt) return void res.status(400).json({ error: 'Prompt is required.' });
      const logo = b.logo === true;
      const w = Math.min(1536, Math.max(256, Number(b.width) || 1024));
      const h = Math.min(1536, Math.max(256, Number(b.height) || 1024));
      const seed = Number.isInteger(Number(b.seed)) ? Number(b.seed) : Math.floor(Math.random() * 1e6);
      const english = await toEnglish(prompt);
      const full = logo ? `${english}, professional vector logo design, flat, clean, centered, white background` : english;
      const enc = encodeURIComponent(full);
      const q = `width=${w}&height=${h}&nologo=true&seed=${seed}`;
      const media = await fetchMedia(
        [
          { url: `https://gen.pollinations.ai/image/${enc}?${q}`, headers: pAuth() },
          { url: `https://image.pollinations.ai/prompt/${enc}?${q}` },
        ],
        'image/'
      );
      res.setHeader('Content-Type', media.type.split(';')[0]);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Prompt-English', encodeURIComponent(english).slice(0, 900));
      res.send(media.buf);
    } catch (e) {
      sendApiError(res, e, 'Image generation failed.');
    }
  });

  // ---- Media: voice / speech ------------------------------------------------
  app.post('/api/media/voice', async (req, res) => {
    try {
      const b = (req.body || {}) as Record<string, unknown>;
      const text = str(b.text, 1000);
      if (!text) return void res.status(400).json({ error: 'Text is required.' });
      const voice = VOICES.has(String(b.voice)) ? String(b.voice) : 'nova';
      const enc = encodeURIComponent(text);
      const media = await fetchMedia(
        [
          { url: `https://gen.pollinations.ai/audio/${enc}?voice=${voice}`, headers: pAuth() },
          { url: `https://text.pollinations.ai/${enc}?model=openai-audio&voice=${voice}` },
        ],
        'audio/'
      );
      res.setHeader('Content-Type', media.type.split(';')[0]);
      res.setHeader('Cache-Control', 'no-store');
      res.send(media.buf);
    } catch (e) {
      sendApiError(res, e, 'Voice generation failed.');
    }
  });

  // ---- Media: translator ------------------------------------------------------
  app.post('/api/media/translate', async (req, res) => {
    try {
      const b = (req.body || {}) as Record<string, unknown>;
      const text = str(b.text, 6000);
      const target = str(b.target, 40) || 'English';
      if (!text) return void res.status(400).json({ error: 'Text is required.' });
      const { parsed, tokensUsed } = await callWithAutoRotation(
        'You are a precise professional translator. Keep meaning, tone, names, numbers and formatting. Return only JSON.',
        `Translate into ${target}:\n\n${text}\n\nRespond STRICTLY with valid JSON: {"translation": string, "detectedLanguage": string}`
      );
      res.json({ translation: String(parsed.translation || ''), detectedLanguage: String(parsed.detectedLanguage || ''), tokensUsed });
    } catch (e) {
      sendApiError(res, e, 'Translation failed.');
    }
  });

  // ---- Studio: PDF text / slides generator --------------------------------------
  app.post('/api/studio/document', async (req, res) => {
    try {
      const b = (req.body || {}) as Record<string, unknown>;
      const mode = b.mode === 'slides' ? 'slides' : 'pdf';
      const prompt = str(b.prompt, 4000);
      const language = str(b.language, 30) || 'the same language as the request';
      if (!prompt) return void res.status(400).json({ error: 'Describe the document first.' });
      const schema =
        mode === 'slides'
          ? '{"title": string, "slides": [{"title": string, "bullets": [string], "notes": string}]}'
          : '{"title": string, "sections": [{"heading": string, "body": string}]}';
      const { parsed, tokensUsed } = await callWithAutoRotation(
        `You write clear, accurate ${mode === 'slides' ? 'presentation slides (6-12 slides, max 5 short bullets each)' : 'documents (clear headings, complete paragraphs)'} in ${language}. Never invent statistics or sources.`,
        `${prompt}\n\nRespond STRICTLY with valid JSON matching: ${schema}`
      );
      res.json({ mode, doc: parsed, tokensUsed });
    } catch (e) {
      sendApiError(res, e, 'Document generation failed.');
    }
  });

  // ---- Studio: PDF reader (Gemini reads the PDF natively) ------------------------
  app.post('/api/studio/pdf-read', async (req, res) => {
    try {
      const b = (req.body || {}) as Record<string, unknown>;
      const data = typeof b.base64 === 'string' ? b.base64.replace(/^data:application\/pdf;base64,/, '') : '';
      if (!data || data.length < 100 || data.length > 12_000_000 || !/^[A-Za-z0-9+/=]+$/.test(data)) {
        return void res.status(400).json({ error: 'Send a PDF smaller than about 9 MB.' });
      }
      const question = str(b.question, 1500) || 'Summarize this document with the key points.';
      const ai = d.getGeminiClient();
      const out = await ai.models.generateContent({
        model: d.modelPrimary,
        contents: { parts: [{ inlineData: { mimeType: 'application/pdf', data } }, { text: `${question}\n\nAnswer in the language of the question.` }] },
      });
      res.json({ answer: String(out?.text || '').slice(0, 20000), tokensUsed: out?.usageMetadata?.totalTokenCount || 0 });
    } catch (e) {
      sendApiError(res, e, 'PDF reading failed (needs a Gemini key).');
    }
  });

  // ---- Security: event intake, overview, code review ------------------------------
  app.post('/api/security/event', (req, res) => {
    const b = (req.body || {}) as Record<string, unknown>;
    const type = ['login_success', 'login_failed', 'logout', 'password_reset', 'signup'].includes(String(b.type)) ? String(b.type) : '';
    if (!type) return void res.status(400).json({ error: 'Unknown event type.' });
    secEvents.push({
      t: Date.now(),
      ip: req.ip || 'unknown',
      ua: String(req.headers['user-agent'] || '').slice(0, 160),
      type,
      uid: str(b.uid, 80),
      emailHash: h12(str(b.email, 200)),
    });
    if (secEvents.length > 1000) secEvents.splice(0, secEvents.length - 1000);
    res.json({ ok: true });
  });

  app.get('/api/security/overview', (req, res) => {
    const adminSecret = (process.env.ADMIN_SECRET || '').trim();
    const given = String(req.headers['x-admin-key'] || '');
    const isAdmin = Boolean(adminSecret) && given.length === adminSecret.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(adminSecret));
    const me = req.ip || 'unknown';
    const alerts = analyze().filter((a) => isAdmin || a.ip === me);
    const events = secEvents.filter((e) => isAdmin || e.ip === me).slice(-40).reverse();
    const now = Date.now();
    res.json({
      admin: isAdmin,
      events: events.map((e) => ({ t: e.t, type: e.type, ip: isAdmin ? e.ip : 'your IP', ua: e.ua.slice(0, 60) })),
      alerts: alerts.map((a) => ({ ...a, ip: isAdmin ? a.ip : 'your IP' })),
      totals: {
        events: secEvents.length,
        failedLogins10m: secEvents.filter((e) => e.type === 'login_failed' && now - e.t < WINDOW).length,
        rateLimited10m: blockedHits.filter((x) => now - x.t < WINDOW).length,
      },
      rateLimits: {
        api: `${process.env.RATE_LIMIT_API_PER_MIN || 120}/min`,
        ai: `${process.env.RATE_LIMIT_AI_PER_MIN || 30}/min`,
        auth: '30 / 5 min',
        payments: '15/min',
        media: '20/min',
        githubAgent: '6/min',
      },
      note: 'Events live in server memory and reset when the server restarts.',
    });
  });

  app.post('/api/security/review', async (req, res) => {
    try {
      const files = (Array.isArray((req.body as any)?.files) ? (req.body as any).files : [])
        .slice(0, 60)
        .filter((f: any) => f && typeof f.path === 'string' && typeof f.content === 'string')
        .map((f: any) => ({ path: String(f.path).slice(0, 200), content: String(f.content).slice(0, 120_000) }));
      if (!files.length) return void res.status(400).json({ error: 'No project files to review.' });
      const findings: Array<{ path: string; line: number; severity: string; rule: string; message: string }> = [];
      for (const f of files) {
        const lines = f.content.split('\n');
        lines.forEach((ln: string, i: number) => {
          if (ln.length > 600) return;
          for (const r of CODE_RULES) if (r.re.test(ln)) findings.push({ path: f.path, line: i + 1, severity: r.severity, rule: r.id, message: r.msg });
        });
      }
      const capped = findings.slice(0, 80);
      const penalty = capped.reduce((n, x) => n + SEV_PENALTY[x.severity as keyof typeof SEV_PENALTY], 0);
      let aiSummary = '';
      let aiIssues: unknown[] = [];
      try {
        const ctx = files.slice(0, 14).map((f: { path: string; content: string }) => `### ${f.path}\n${f.content.slice(0, 5000)}`).join('\n\n');
        const { parsed } = await callWithAutoRotation(
          'You are an application security reviewer. Report only real, specific problems (auth, injection, XSS, secrets, insecure payments, unsafe permissions). Do not invent issues.',
          `FILES:\n${ctx}\n\nRespond STRICTLY with valid JSON: {"summary": string, "issues": [{"path": string, "severity": "low"|"medium"|"high"|"critical", "problem": string, "fix": string}]}`
        );
        aiSummary = String(parsed.summary || '').slice(0, 800);
        aiIssues = Array.isArray(parsed.issues) ? parsed.issues.slice(0, 20) : [];
      } catch {
        aiSummary = 'AI review unavailable; showing automatic checks only.';
      }
      res.json({ score: Math.max(0, 100 - penalty), findings: capped, aiSummary, aiIssues, scanned: files.length });
    } catch (e) {
      sendApiError(res, e, 'Security review failed.');
    }
  });

  // ---- GitHub live terminal agent (SSE). Fixed command set, NOT a server shell. ------
  app.post('/api/gh/agent', async (req, res) => {
    const b = (req.body || {}) as Record<string, unknown>;
    const owner = str(b.owner, 100);
    const repo = str(b.repo, 100);
    const line = str(b.command, 600);
    const bearer = /^Bearer\s+(.+)$/i.exec(String(req.headers.authorization || ''))?.[1] || '';
    const token = (bearer || str(b.token, 300)).trim();
    if (!SLUG.test(owner) || !SLUG.test(repo) || !token || !line) {
      return void res.status(400).json({ error: 'owner, repo, GitHub token and command are required.' });
    }
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    let closed = false;
    res.on('close', () => {
      closed = true;
    });
    const emit = (kind: 'log' | 'ok' | 'err' | 'dim', text: string) => {
      if (!closed) res.write(`data: ${JSON.stringify({ kind, text: redactSecrets(text).slice(0, 4000) })}\n\n`);
    };
    const beat = setInterval(() => {
      if (!closed) res.write(': ping\n\n');
    }, 15_000);
    const R = `/repos/${owner}/${repo}`;

    const getFile = async (p: string, ref: string): Promise<{ content: string; sha: string } | null> => {
      try {
        const f = await gh<any>(token, 'GET', `${R}/contents/${p.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(ref)}`);
        if (Array.isArray(f) || !f.content) return null;
        return { content: Buffer.from(String(f.content).replace(/\n/g, ''), 'base64').toString('utf8'), sha: String(f.sha) };
      } catch {
        return null;
      }
    };

    const failedLogs = async (runId?: number): Promise<{ runId: number; path: string; logs: string } | null> => {
      let run: any;
      if (runId) run = await gh<any>(token, 'GET', `${R}/actions/runs/${runId}`);
      else run = (await gh<any>(token, 'GET', `${R}/actions/runs?status=failure&per_page=1`)).workflow_runs?.[0];
      if (!run) return null;
      const jobs = (await gh<any>(token, 'GET', `${R}/actions/runs/${run.id}/jobs?per_page=30`)).jobs || [];
      const bad = jobs.filter((j: any) => j.conclusion === 'failure').slice(0, 2);
      let logs = '';
      for (const j of bad.length ? bad : jobs.slice(0, 1)) logs += `\n=== job: ${j.name} ===\n${(await ghJobLog(token, owner, repo, j.id)).slice(-9000)}`;
      return { runId: run.id, path: String(run.path || ''), logs: logs.slice(-16000) };
    };

    const pickFiles = async (ref: string, hint: string, extra: string[]): Promise<Array<{ path: string; content: string }>> => {
      const wanted = new Set<string>(extra);
      for (const m of hint.matchAll(/([\w@./-]+\.(?:kt|java|tsx?|jsx?|gradle|kts|ya?ml|json|xml|dart|py|properties|toml))/g)) {
        const p = okRepoPath(m[1].replace(/^\/?(home\/runner\/work\/[^/]+\/[^/]+\/)/, ''));
        if (p) wanted.add(p);
      }
      for (const p of ['package.json', 'build.gradle', 'build.gradle.kts', 'app/build.gradle', 'app/build.gradle.kts']) wanted.add(p);
      const out: Array<{ path: string; content: string }> = [];
      for (const p of wanted) {
        if (out.length >= 10) break;
        const f = await getFile(p, ref);
        if (f) out.push({ path: p, content: f.content.slice(0, 12_000) });
      }
      return out;
    };

    const askAi = async (instruction: string, logs: string, files: Array<{ path: string; content: string }>) => {
      const ctx = files.map((f) => `### ${f.path}\n${f.content}`).join('\n\n');
      const { parsed } = await callWithAutoRotation(
        'You are a senior engineer. Make the SMALLEST correct change. Return COMPLETE new content for every changed file. Never touch secrets, never add API keys, never delete tests to make them pass.',
        `TASK: ${instruction}\n\n${logs ? `FAILED CI LOGS:\n${logs}\n\n` : ''}FILES:\n${ctx}\n\nRespond STRICTLY with valid JSON: {"diagnosis": string, "changes": [{"path": string, "reason": string, "content": string}]}`
      );
      const seen = new Set<string>();
      const changes = (Array.isArray(parsed.changes) ? parsed.changes : [])
        .map((c: any) => ({ path: okRepoPath(c?.path), content: typeof c?.content === 'string' ? c.content.slice(0, 200_000) : '', reason: String(c?.reason || '').slice(0, 200) }))
        .filter((c: any) => c.path && c.content && !seen.has(c.path) && seen.add(c.path))
        .slice(0, 8) as Array<{ path: string; content: string; reason: string }>;
      return { diagnosis: String(parsed.diagnosis || '').slice(0, 1500), changes };
    };

    const commitAll = async (branch: string, changes: Array<{ path: string; content: string; reason: string }>, msg: string) => {
      for (const c of changes) {
        const old = await getFile(c.path, branch);
        await gh(token, 'PUT', `${R}/contents/${c.path.split('/').map(encodeURIComponent).join('/')}`, {
          message: `${msg}: ${c.path}`.slice(0, 200),
          content: Buffer.from(c.content, 'utf8').toString('base64'),
          branch,
          ...(old ? { sha: old.sha } : {}),
        });
        emit('dim', `  committed ${c.path}`);
      }
    };

    // run workflow on the branch and wait; returns 'success' | 'failure' | 'none' | 'timeout'
    const testOnBranch = async (branch: string, workflowPath: string, since: number): Promise<{ result: string; runId?: number }> => {
      const wf = workflowPath.split('/').pop() || '';
      if (wf) {
        try {
          await gh(token, 'POST', `${R}/actions/workflows/${encodeURIComponent(wf)}/dispatches`, { ref: branch });
          emit('log', `Started workflow ${wf} on ${branch}`);
        } catch {
          emit('dim', 'Workflow has no manual trigger; waiting for a push-triggered run…');
        }
      }
      for (let i = 0; i < 60 && !closed; i++) {
        await sleep(10_000);
        const runs = (await gh<any>(token, 'GET', `${R}/actions/runs?branch=${encodeURIComponent(branch)}&per_page=5`)).workflow_runs || [];
        const run = runs.find((r: any) => new Date(r.created_at).getTime() >= since - 5000);
        if (!run) {
          if (i >= 8) return { result: 'none' };
          continue;
        }
        emit('dim', `  run #${run.id}: ${run.status}${run.conclusion ? ` / ${run.conclusion}` : ''}`);
        if (run.status === 'completed') return { result: run.conclusion === 'success' ? 'success' : 'failure', runId: run.id };
      }
      return { result: 'timeout' };
    };

    const pipeline = async (kind: 'fix' | 'feature', instruction: string) => {
      const repoInfo = await gh<any>(token, 'GET', R);
      const base = String(repoInfo.default_branch || 'main');
      let logs = '';
      let wfPath = '';
      let hint = instruction;
      if (kind === 'fix') {
        emit('log', 'Looking for the latest failed workflow run…');
        const f = await failedLogs();
        if (!f) return void emit('ok', 'No failed run found. Nothing to fix.');
        logs = f.logs;
        wfPath = f.path;
        hint = f.logs;
        emit('log', `Found failed run #${f.runId}. Reading logs…`);
      } else {
        const tree = (await gh<any>(token, 'GET', `${R}/git/trees/${encodeURIComponent(base)}?recursive=1`)).tree || [];
        const words = instruction.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3);
        const scored = tree
          .filter((t: any) => t.type === 'blob' && /\.(kt|java|tsx?|jsx?|dart|py|html|css)$/.test(t.path) && !/node_modules|dist|build/.test(t.path))
          .map((t: any) => ({ p: String(t.path), s: words.filter((w) => String(t.path).toLowerCase().includes(w)).length * 3 - String(t.path).split('/').length }))
          .sort((a: any, z: any) => z.s - a.s)
          .slice(0, 6)
          .map((x: any) => x.p);
        hint = scored.join(' ');
        const wf = tree.find((t: any) => /^\.github\/workflows\/.+\.ya?ml$/.test(t.path));
        wfPath = wf ? String(wf.path) : '';
      }
      const files = await pickFiles(base, hint, wfPath ? [wfPath] : []);
      emit('log', `Reading ${files.length} file(s) and asking the AI…`);
      let plan = await askAi(kind === 'fix' ? 'Find the root cause of the CI failure and fix it.' : `Implement this feature: ${instruction}`, logs, files);
      if (!plan.changes.length) return void emit('err', `AI proposed no file changes. ${plan.diagnosis}`);
      emit('ok', `Diagnosis: ${plan.diagnosis}`);

      const branch = `devnova/${kind}-${Date.now().toString(36)}`;
      const baseSha = (await gh<any>(token, 'GET', `${R}/git/ref/heads/${encodeURIComponent(base)}`)).object?.sha;
      if (!baseSha) throw new HttpErr('Could not read the default branch.', 502);
      await gh(token, 'POST', `${R}/git/refs`, { ref: `refs/heads/${branch}`, sha: baseSha });
      emit('log', `Created branch ${branch}`);

      const allChanged = new Map<string, string>();
      let verdict = 'none';
      for (let attempt = 1; attempt <= 2 && !closed; attempt++) {
        const since = Date.now();
        await commitAll(branch, plan.changes, `DevNova AI ${kind}`);
        plan.changes.forEach((c) => allChanged.set(c.path, c.reason));
        emit('log', `Running tests (attempt ${attempt}/2)…`);
        const t = await testOnBranch(branch, wfPath, since);
        verdict = t.result;
        if (verdict === 'success') {
          emit('ok', 'Tests passed.');
          break;
        }
        if (verdict !== 'failure' || attempt === 2) {
          emit(verdict === 'failure' ? 'err' : 'dim', verdict === 'failure' ? 'Tests still fail after the retry.' : `Tests: ${verdict}.`);
          break;
        }
        emit('err', 'Tests failed. Asking the AI to correct its own fix…');
        const nf = await failedLogs(t.runId);
        const cur = await pickFiles(branch, nf?.logs || '', [...allChanged.keys()]);
        plan = await askAi('Your previous fix did not make CI pass. Fix the remaining error.', nf?.logs || '', cur);
        if (!plan.changes.length) {
          emit('err', 'AI had no further changes.');
          break;
        }
      }
      const label = verdict === 'success' ? 'tests passed' : verdict === 'failure' ? 'tests FAILING: needs human review' : 'tests not run';
      const pr = await gh<any>(token, 'POST', `${R}/pulls`, {
        title: `${kind === 'fix' ? 'Fix' : 'Feature'}: ${(kind === 'fix' ? plan.diagnosis : instruction).slice(0, 70)} (DevNova AI)`,
        head: branch,
        base,
        body: `Created by DevNova AI (${label}).\n\n**${kind === 'fix' ? 'Diagnosis' : 'Request'}:** ${kind === 'fix' ? plan.diagnosis : instruction}\n\n**Changed files**\n${[...allChanged].map(([p, r]) => `- \`${p}\`: ${r}`).join('\n')}\n\nPlease review before merging. The AI never merges by itself.`,
      });
      emit('ok', `Pull Request opened (${label}): ${pr.html_url}`);
    };

    try {
      const [cmd, ...rest] = line.split(/\s+/);
      const arg = rest.join(' ');
      switch ((cmd || '').toLowerCase()) {
        case 'help':
          emit('log', 'runs | run [workflow.yml] [branch] | logs [runId] | watch [runId] | fix | feature <what to add> | prs');
          break;
        case 'runs': {
          const runs = (await gh<any>(token, 'GET', `${R}/actions/runs?per_page=8`)).workflow_runs || [];
          if (!runs.length) emit('log', 'No workflow runs yet.');
          for (const r of runs) emit(r.conclusion === 'failure' ? 'err' : r.conclusion === 'success' ? 'ok' : 'log', `#${r.id}  ${r.name}  ${r.status}${r.conclusion ? '/' + r.conclusion : ''}  (${r.head_branch})`);
          break;
        }
        case 'run': {
          const wf = rest[0] && /^[\w.-]+\.ya?ml$/i.test(rest[0]) ? rest[0] : 'build-apk.yml';
          const ref = rest[1] && BRANCH_RE.test(rest[1]) ? rest[1] : String((await gh<any>(token, 'GET', R)).default_branch || 'main');
          await gh(token, 'POST', `${R}/actions/workflows/${encodeURIComponent(wf)}/dispatches`, { ref });
          emit('ok', `Workflow ${wf} started on ${ref}. Use "watch" to follow it.`);
          break;
        }
        case 'logs': {
          const id = Number(rest[0]);
          const f = await failedLogs(Number.isInteger(id) && id > 0 ? id : undefined);
          if (!f) emit('log', 'No failed run found.');
          else f.logs.split('\n').slice(-80).forEach((l) => emit('dim', l));
          break;
        }
        case 'watch': {
          let id = Number(rest[0]);
          if (!Number.isInteger(id) || id <= 0) id = (await gh<any>(token, 'GET', `${R}/actions/runs?per_page=1`)).workflow_runs?.[0]?.id;
          if (!id) return void emit('log', 'No runs to watch.');
          for (let i = 0; i < 90 && !closed; i++) {
            const r = await gh<any>(token, 'GET', `${R}/actions/runs/${id}`);
            emit('dim', `run #${id}: ${r.status}${r.conclusion ? '/' + r.conclusion : ''}`);
            if (r.status === 'completed') {
              emit(r.conclusion === 'success' ? 'ok' : 'err', `Finished: ${r.conclusion}. ${r.conclusion === 'success' ? '' : 'Type "fix" to let the AI repair it.'}`);
              break;
            }
            await sleep(10_000);
          }
          break;
        }
        case 'fix':
          await pipeline('fix', 'fix');
          break;
        case 'feature':
          if (arg.length < 5) emit('err', 'Usage: feature <what to add>');
          else await pipeline('feature', arg.slice(0, 800));
          break;
        case 'prs': {
          const prs = await gh<any[]>(token, 'GET', `${R}/pulls?state=open&per_page=8`);
          if (!prs.length) emit('log', 'No open pull requests.');
          for (const p of prs) emit('log', `#${p.number}  ${p.title}  ${p.html_url}`);
          break;
        }
        default:
          emit('err', `Unknown command "${cmd}". Type "help".`);
      }
    } catch (e) {
      emit('err', cleanErrorMessage(e, 'Command failed.'));
    } finally {
      clearInterval(beat);
      if (!closed) res.write(`data: ${JSON.stringify({ kind: 'done', text: '' })}\n\n`);
      res.end();
    }
  });
}
