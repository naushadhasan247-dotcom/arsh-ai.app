// adminPanel.ts — Super Admin: server-verified admin lock, encrypted key vault, per-user limits/blocks, AI health.
// Admin identity is verified on the SERVER from the Firebase ID token (Google Identity Toolkit), never from
// anything the browser claims. Wire-up is described in ADMIN_INTEGRATION.md.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type express from 'express';

export const DEFAULT_ADMIN_EMAIL = 'noushadalam5507@gmail.com';
const adminEmail = () => (process.env.ADMIN_EMAIL || DEFAULT_ADMIN_EMAIL).trim().toLowerCase();

export const PROVIDERS = ['gemini', 'openrouter', 'groq', 'mistral', 'pollinations'] as const;
export type ProviderId = (typeof PROVIDERS)[number];
const isProvider = (v: string): v is ProviderId => (PROVIDERS as readonly string[]).includes(v);

interface UserRec {
  email: string;
  firstSeen: number;
  lastSeen: number;
  ai: number;
  img: number;
  day: string;
  dayUsed: number;
  limit: number | null; // null = default limit
  blocked: boolean;
}
interface State {
  providers: Partial<Record<ProviderId, { enabled: boolean; keys: string[] }>>;
  users: Record<string, UserRec>;
  settings: { defaultDailyLimit: number };
}
const state: State = {
  providers: {},
  users: {},
  settings: { defaultDailyLimit: Math.max(1, Number(process.env.DEFAULT_DAILY_LIMIT || 50)) },
};

// ---------------------------------------------------------------------------
// Encrypted persistence (AES-256-GCM, key from ADMIN_VAULT_SECRET). Without the secret: memory only.
// ---------------------------------------------------------------------------
const DATA_DIR = process.env.DATA_DIR || path.resolve(process.cwd(), 'data');
const VAULT_FILE = path.join(DATA_DIR, 'admin-vault.enc');
const vaultSecret = () => (process.env.ADMIN_VAULT_SECRET || '').trim();
const persistence = () => (vaultSecret().length >= 16 ? 'encrypted-file' : 'memory-only');
let saveTimer: NodeJS.Timeout | null = null;
let lastSaveError = '';

function deriveKey(salt: Buffer): Buffer {
  return crypto.scryptSync(vaultSecret(), salt, 32);
}

function writeVault(): void {
  if (persistence() !== 'encrypted-file') return;
  try {
    const salt = crypto.randomBytes(16);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(salt), iv);
    const data = Buffer.concat([cipher.update(JSON.stringify(state), 'utf8'), cipher.final()]);
    const blob = JSON.stringify({ v: 1, salt: salt.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') });
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${VAULT_FILE}.tmp`;
    fs.writeFileSync(tmp, blob, { mode: 0o600 });
    fs.renameSync(tmp, VAULT_FILE);
    lastSaveError = '';
  } catch (e) {
    lastSaveError = e instanceof Error ? e.message : 'could not write vault';
    console.error('[admin] vault write failed:', lastSaveError);
  }
}
function scheduleSave(): void {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    writeVault();
  }, 800);
  saveTimer.unref?.();
}
function loadVault(): void {
  if (persistence() !== 'encrypted-file' || !fs.existsSync(VAULT_FILE)) return;
  try {
    const b = JSON.parse(fs.readFileSync(VAULT_FILE, 'utf8')) as { salt: string; iv: string; tag: string; data: string };
    const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey(Buffer.from(b.salt, 'base64')), Buffer.from(b.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(b.tag, 'base64'));
    const plain = Buffer.concat([decipher.update(Buffer.from(b.data, 'base64')), decipher.final()]).toString('utf8');
    const s = JSON.parse(plain) as Partial<State>;
    if (s.providers) state.providers = s.providers;
    if (s.users) state.users = s.users;
    if (s.settings?.defaultDailyLimit) state.settings.defaultDailyLimit = s.settings.defaultDailyLimit;
    console.log(`[admin] vault loaded (${Object.keys(state.users).length} users)`);
  } catch {
    console.error('[admin] vault could not be decrypted (wrong ADMIN_VAULT_SECRET?). Starting with an empty vault; the old file is untouched.');
  }
}

// ---------------------------------------------------------------------------
// Used by server.ts (provider chain + health)
// ---------------------------------------------------------------------------
/** Keys for a provider: admin-panel keys win, else the env keys. Disabled provider -> no keys. */
export function adminKeys(id: ProviderId, envKeys: string[]): string[] {
  const cfg = state.providers[id];
  if (cfg && cfg.enabled === false) return [];
  if (cfg?.keys?.length) return cfg.keys;
  return envKeys;
}
export function adminEnabled(id: ProviderId): boolean {
  return state.providers[id]?.enabled !== false;
}

interface Health {
  ok: number;
  fail: number;
  lastOk?: number;
  lastFail?: number;
  lastError?: string;
  lastMs?: number;
}
const health = new Map<string, Health>();
let lastActive: { id: string; at: number } | null = null;
const startedAt = Date.now();

export function recordProvider(id: string, ok: boolean, ms: number, err?: string): void {
  const h = health.get(id) || { ok: 0, fail: 0 };
  h.lastMs = ms;
  if (ok) {
    h.ok++;
    h.lastOk = Date.now();
    lastActive = { id, at: Date.now() };
  } else {
    h.fail++;
    h.lastFail = Date.now();
    h.lastError = (err || 'error').replace(/\s+/g, ' ').slice(0, 200);
  }
  health.set(id, h);
}

// ---------------------------------------------------------------------------
// Firebase ID-token verification (server side)
// ---------------------------------------------------------------------------
interface FbUser {
  uid: string;
  email: string;
  verified: boolean;
}
const tokenCache = new Map<string, { user: FbUser; until: number }>();

function headerToken(req: express.Request): string {
  const t = String(req.headers['x-fb-id-token'] || '').trim();
  return t.length > 20 && t.length < 4096 ? t : '';
}

async function verifyIdToken(token: string): Promise<FbUser | null> {
  const apiKey = (process.env.FIREBASE_API_KEY || '').trim();
  if (!apiKey || !token) return null;
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const hit = tokenCache.get(hash);
  if (hit && hit.until > Date.now()) return hit.user;
  try {
    const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: token }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) return null;
    const data = (await r.json()) as { users?: Array<{ localId?: string; email?: string; emailVerified?: boolean; disabled?: boolean }> };
    const u = data.users?.[0];
    if (!u?.localId || u.disabled) return null;
    const user: FbUser = { uid: u.localId, email: String(u.email || '').toLowerCase(), verified: u.emailVerified === true };
    if (tokenCache.size > 2000) tokenCache.clear();
    tokenCache.set(hash, { user, until: Date.now() + 5 * 60_000 });
    return user;
  } catch {
    return null;
  }
}

const isAdminUser = (u: FbUser | null): u is FbUser => Boolean(u && u.verified && u.email && u.email === adminEmail());

// ---------------------------------------------------------------------------
// Usage gate: blocks + daily limits for the AI routes. Install right after express.json() and the BYOK middleware.
// ---------------------------------------------------------------------------
const today = () => new Date().toISOString().slice(0, 10);
const GATE_EXEMPT = new Set(['/api/ai/models', '/api/ai/test-key', '/api/ai/agents/resolve-project']);

function touchUser(u: FbUser): UserRec {
  let rec = state.users[u.uid];
  if (!rec) {
    if (Object.keys(state.users).length >= 5000) {
      const oldest = Object.entries(state.users).sort((a, b) => a[1].lastSeen - b[1].lastSeen)[0];
      if (oldest) delete state.users[oldest[0]];
    }
    rec = { email: u.email, firstSeen: Date.now(), lastSeen: Date.now(), ai: 0, img: 0, day: today(), dayUsed: 0, limit: null, blocked: false };
    state.users[u.uid] = rec;
  }
  rec.email = u.email || rec.email;
  rec.lastSeen = Date.now();
  if (rec.day !== today()) {
    rec.day = today();
    rec.dayUsed = 0;
  }
  return rec;
}

export function installUsageGate(app: express.Express, hasByok: (body: unknown) => boolean): void {
  app.use(['/api/ai', '/api/media', '/api/studio'], async (req, res, next) => {
    try {
      if (req.method !== 'POST') return next();
      const p = req.originalUrl.split('?')[0].replace(/\/+$/, '');
      if (GATE_EXEMPT.has(p)) return next();
      if (!(process.env.FIREBASE_API_KEY || '').trim()) return next(); // gate is off until FIREBASE_API_KEY is set
      const user = await verifyIdToken(headerToken(req));
      if (!user) return void res.status(401).json({ error: 'Session expired. Please sign in again.' });
      const rec = touchUser(user);
      scheduleSave();
      if (user.email === adminEmail()) return next(); // the admin is never limited
      if (rec.blocked) return void res.status(403).json({ error: 'आपका अकाउंट एडमिन द्वारा ब्लॉक किया गया है। / Your account has been blocked by the admin.' });
      const byok = hasByok(req.body);
      const limit = rec.limit ?? state.settings.defaultDailyLimit;
      if (!byok && rec.dayUsed >= limit) {
        return void res.status(429).json({ error: `आज की लिमिट (${limit}) पूरी हो गई। कल फिर कोशिश करें, या अपनी API Key जोड़ें। / Daily limit reached.` });
      }
      res.on('finish', () => {
        if (res.statusCode >= 400) return;
        if (p === '/api/media/image') rec.img++;
        else rec.ai++;
        if (!byok) rec.dayUsed++;
        scheduleSave();
      });
      next();
    } catch {
      res.status(500).json({ error: 'Usage check failed.' });
    }
  });
}

// ---------------------------------------------------------------------------
// Admin routes
// ---------------------------------------------------------------------------
const ENV_KEYS: Record<ProviderId, () => string[]> = {
  gemini: () => (process.env.GEMINI_API_KEY || '').split(/[\n,;]+/).map((k) => k.trim()).filter(Boolean),
  openrouter: () => [(process.env.OPENROUTER_API_KEY || '').trim()].filter(Boolean),
  groq: () => [(process.env.GROQ_API_KEY || '').trim()].filter(Boolean),
  mistral: () => [(process.env.MISTRAL_API_KEY || '').trim()].filter(Boolean),
  pollinations: () => [],
};
const mask = (k: string) => (k.length < 12 ? '••••' : `${k.slice(0, 4)}••••${k.slice(-4)}`);
const validKey = (k: string) => k.length >= 8 && k.length <= 600 && !/\s/.test(k);

function providerView(id: ProviderId) {
  const cfg = state.providers[id];
  const env = ENV_KEYS[id]();
  const keys = cfg?.keys?.length ? cfg.keys : env;
  const h = health.get(id);
  return {
    id,
    enabled: cfg?.enabled !== false,
    needsKey: id !== 'pollinations',
    source: cfg?.keys?.length ? 'admin' : env.length ? 'env' : 'none',
    keyCount: keys.length,
    masked: keys.map(mask), // full keys are NEVER sent to any client
    ok: h?.ok || 0,
    fail: h?.fail || 0,
  };
}

const TEST_URLS: Partial<Record<ProviderId, { url: string; header: (k: string) => Record<string, string> }>> = {
  gemini: { url: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', header: (k) => ({ 'x-goog-api-key': k }) },
  openrouter: { url: 'https://openrouter.ai/api/v1/auth/key', header: (k) => ({ Authorization: `Bearer ${k}` }) },
  groq: { url: 'https://api.groq.com/openai/v1/models', header: (k) => ({ Authorization: `Bearer ${k}` }) },
  mistral: { url: 'https://api.mistral.ai/v1/models', header: (k) => ({ Authorization: `Bearer ${k}` }) },
};

export function registerAdminRoutes(
  app: express.Express,
  deps: { rateLimit: (name: string, windowMs: number, max: number) => express.RequestHandler }
): void {
  loadVault();
  console.log(`[admin] panel locked to ${adminEmail()} | token check=${(process.env.FIREBASE_API_KEY || '').trim() ? 'on' : 'OFF (set FIREBASE_API_KEY)'} | storage=${persistence()}`);

  app.use('/api/admin', deps.rateLimit('admin', 60_000, 40));
  app.use('/api/admin', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // The only admin route a normal user may call: it just answers true/false.
  app.get('/api/admin/whoami', async (req, res) => {
    const u = await verifyIdToken(headerToken(req));
    res.json({ admin: isAdminUser(u), configured: Boolean((process.env.FIREBASE_API_KEY || '').trim()) });
  });

  // Everything below: admin email + verified token, otherwise a generic 403.
  app.use('/api/admin', async (req, res, next) => {
    const u = await verifyIdToken(headerToken(req));
    if (!isAdminUser(u)) {
      console.warn(`[admin] denied ${req.method} ${req.originalUrl.split('?')[0]} from ${req.ip}`);
      return void res.status(403).json({ error: 'Forbidden' });
    }
    next();
  });

  app.get('/api/admin/providers', (_req, res) => {
    res.json({
      providers: PROVIDERS.map(providerView),
      persistence: persistence(),
      persistenceNote:
        persistence() === 'memory-only'
          ? 'Keys are kept in memory only and vanish on restart. Set ADMIN_VAULT_SECRET (16+ chars) and a persistent DATA_DIR to keep them.'
          : lastSaveError
            ? `Vault write problem: ${lastSaveError}`
            : 'Keys are stored AES-256-GCM encrypted on the server disk.',
    });
  });

  app.put('/api/admin/providers/:id', (req, res) => {
    const id = String(req.params.id);
    if (!isProvider(id)) return void res.status(404).json({ error: 'Unknown provider.' });
    const b = (req.body || {}) as { enabled?: unknown; apiKey?: unknown; mode?: unknown; removeIndex?: unknown; clear?: unknown };
    const cfg = state.providers[id] || { enabled: true, keys: [] };
    if (typeof b.enabled === 'boolean') cfg.enabled = b.enabled;
    if (b.clear === true) cfg.keys = [];
    if (Number.isInteger(b.removeIndex) && Number(b.removeIndex) >= 0) cfg.keys = cfg.keys.filter((_, i) => i !== Number(b.removeIndex));
    if (typeof b.apiKey === 'string' && b.apiKey.trim()) {
      const incoming = b.apiKey.split(/[\n,;]+/).map((k) => k.trim()).filter(Boolean);
      if (!incoming.length || incoming.some((k) => !validKey(k))) return void res.status(400).json({ error: 'Invalid key format (8-600 chars, no spaces).' });
      const merged = b.mode === 'add' ? [...cfg.keys, ...incoming] : incoming;
      cfg.keys = Array.from(new Set(merged)).slice(0, 10);
    }
    state.providers[id] = cfg;
    scheduleSave();
    res.json({ provider: providerView(id) });
  });

  app.post('/api/admin/providers/:id/test', async (req, res) => {
    const id = String(req.params.id);
    if (!isProvider(id)) return void res.status(404).json({ error: 'Unknown provider.' });
    const t = TEST_URLS[id];
    if (!t) return void res.json({ ok: true, message: 'No key needed for this provider.' });
    const cfg = state.providers[id];
    const keys = cfg?.keys?.length ? cfg.keys : ENV_KEYS[id]();
    const idx = Math.min(Math.max(0, Number((req.body as { index?: unknown })?.index) || 0), Math.max(0, keys.length - 1));
    if (!keys[idx]) return void res.json({ ok: false, message: 'No key is set for this provider.' });
    const t0 = Date.now();
    try {
      const r = await fetch(t.url, { headers: t.header(keys[idx]), signal: AbortSignal.timeout(15_000) });
      res.json({ ok: r.ok, status: r.status, ms: Date.now() - t0, message: r.ok ? 'Key works.' : `Provider answered HTTP ${r.status}.` });
    } catch (e) {
      res.json({ ok: false, message: e instanceof Error ? e.message.slice(0, 120) : 'Network error.' });
    }
  });

  app.get('/api/admin/users', (_req, res) => {
    const day = today();
    const users = Object.entries(state.users)
      .sort((a, b) => b[1].lastSeen - a[1].lastSeen)
      .slice(0, 500)
      .map(([uid, r]) => ({
        uid,
        email: r.email,
        ai: r.ai,
        img: r.img,
        today: r.day === day ? r.dayUsed : 0,
        limit: r.limit ?? state.settings.defaultDailyLimit,
        customLimit: r.limit !== null,
        blocked: r.blocked,
        firstSeen: r.firstSeen,
        lastSeen: r.lastSeen,
      }));
    res.json({
      users,
      defaultDailyLimit: state.settings.defaultDailyLimit,
      note: 'Lists users who have used the AI features since tracking started (Firebase Auth itself is not readable from this server).',
    });
  });

  app.patch('/api/admin/users/:uid', (req, res) => {
    const uid = String(req.params.uid);
    const rec = /^[\w-]{1,128}$/.test(uid) ? state.users[uid] : undefined;
    if (!rec) return void res.status(404).json({ error: 'User not found.' });
    const b = (req.body || {}) as { dailyLimit?: unknown; blocked?: unknown };
    if (b.blocked === true && rec.email === adminEmail()) return void res.status(400).json({ error: 'The admin account cannot be blocked.' });
    if (typeof b.blocked === 'boolean') rec.blocked = b.blocked;
    if (b.dailyLimit === null) rec.limit = null;
    else if (Number.isInteger(b.dailyLimit) && Number(b.dailyLimit) >= 0 && Number(b.dailyLimit) <= 1_000_000) rec.limit = Number(b.dailyLimit);
    else if (b.dailyLimit !== undefined) return void res.status(400).json({ error: 'dailyLimit must be a whole number from 0 to 1,000,000 (or null for default).' });
    scheduleSave();
    res.json({ ok: true, limit: rec.limit ?? state.settings.defaultDailyLimit, blocked: rec.blocked });
  });

  app.put('/api/admin/settings', (req, res) => {
    const n = Number((req.body as { defaultDailyLimit?: unknown })?.defaultDailyLimit);
    if (!Number.isInteger(n) || n < 1 || n > 1_000_000) return void res.status(400).json({ error: 'defaultDailyLimit must be 1 to 1,000,000.' });
    state.settings.defaultDailyLimit = n;
    scheduleSave();
    res.json({ ok: true, defaultDailyLimit: n });
  });

  app.get('/api/admin/health', (_req, res) => {
    const now = Date.now();
    const rows = [...PROVIDERS, 'byok'].map((id) => {
      const h = health.get(id);
      const v = isProvider(id) ? providerView(id) : null;
      return {
        id,
        enabled: v ? v.enabled : true,
        hasKey: v ? v.keyCount > 0 || id === 'pollinations' : true,
        ok: h?.ok || 0,
        fail: h?.fail || 0,
        lastOkAgo: h?.lastOk ? Math.round((now - h.lastOk) / 1000) : null,
        lastFailAgo: h?.lastFail ? Math.round((now - h.lastFail) / 1000) : null,
        lastError: h?.lastError || '',
        lastMs: h?.lastMs ?? null,
      };
    });
    res.json({
      active: lastActive ? { id: lastActive.id, agoSeconds: Math.round((now - lastActive.at) / 1000) } : null,
      providers: rows,
      uptimeMinutes: Math.round((now - startedAt) / 60_000),
      usersTracked: Object.keys(state.users).length,
      gateOn: Boolean((process.env.FIREBASE_API_KEY || '').trim()),
    });
  });
}
