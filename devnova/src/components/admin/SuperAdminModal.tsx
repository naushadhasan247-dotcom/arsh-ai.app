import { useCallback, useEffect, useState } from 'react';
import { Activity, KeyRound, Loader2, ShieldAlert, Users, X } from 'lucide-react';
import { btnGhost, btnPrimary, inputCls, modalCard, modalShell } from '../hub/api';
import { adminApi } from './adminClient';

interface Prov {
  id: string;
  enabled: boolean;
  needsKey: boolean;
  source: 'admin' | 'env' | 'none';
  keyCount: number;
  masked: string[];
  ok: number;
  fail: number;
}
interface ProvResp {
  providers: Prov[];
  persistence: string;
  persistenceNote: string;
}
interface UserRow {
  uid: string;
  email: string;
  ai: number;
  img: number;
  today: number;
  limit: number;
  customLimit: boolean;
  blocked: boolean;
  lastSeen: number;
}
interface UsersResp {
  users: UserRow[];
  defaultDailyLimit: number;
  note: string;
}
interface HealthRow {
  id: string;
  enabled: boolean;
  hasKey: boolean;
  ok: number;
  fail: number;
  lastOkAgo: number | null;
  lastFailAgo: number | null;
  lastError: string;
  lastMs: number | null;
}
interface HealthResp {
  active: { id: string; agoSeconds: number } | null;
  providers: HealthRow[];
  uptimeMinutes: number;
  usersTracked: number;
  gateOn: boolean;
}

type Tab = 'keys' | 'users' | 'health';
const LABEL: Record<string, string> = { gemini: 'Gemini', openrouter: 'OpenRouter', groq: 'Groq', mistral: 'Mistral', pollinations: 'Pollinations (free)', byok: 'User own keys' };
const ago = (s: number | null) => (s === null ? '—' : s < 90 ? `${s}s ago` : s < 5400 ? `${Math.round(s / 60)}m ago` : `${Math.round(s / 3600)}h ago`);

export function SuperAdminModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>('keys');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [prov, setProv] = useState<ProvResp | null>(null);
  const [users, setUsers] = useState<UsersResp | null>(null);
  const [health, setHealth] = useState<HealthResp | null>(null);
  const [keyInput, setKeyInput] = useState<Record<string, string>>({});
  const [limitInput, setLimitInput] = useState<Record<string, string>>({});
  const [defLimit, setDefLimit] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState('');

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : 'Request failed.');
  const loadProv = useCallback(() => adminApi<ProvResp>('GET', '/api/admin/providers').then(setProv).catch(fail), []);
  const loadUsers = useCallback(
    () =>
      adminApi<UsersResp>('GET', '/api/admin/users')
        .then((r) => {
          setUsers(r);
          setDefLimit(String(r.defaultDailyLimit));
        })
        .catch(fail),
    []
  );
  const loadHealth = useCallback(() => adminApi<HealthResp>('GET', '/api/admin/health').then(setHealth).catch(fail), []);

  useEffect(() => {
    if (!open) return;
    setError('');
    if (tab === 'keys') void loadProv();
    if (tab === 'users') void loadUsers();
    if (tab === 'health') {
      void loadHealth();
      const t = window.setInterval(() => void loadHealth(), 5000);
      return () => window.clearInterval(t);
    }
    return undefined;
  }, [open, tab, loadProv, loadUsers, loadHealth]);
  if (!open) return null;

  const act = async (key: string, fn: () => Promise<unknown>, okMsg?: string) => {
    setBusy(key);
    setError('');
    setInfo('');
    try {
      await fn();
      if (okMsg) setInfo(okMsg);
    } catch (e) {
      fail(e);
    } finally {
      setBusy('');
    }
  };

  const saveKey = (id: string, mode: 'replace' | 'add') =>
    act(`k${id}`, async () => {
      await adminApi('PUT', `/api/admin/providers/${id}`, { apiKey: keyInput[id], mode });
      setKeyInput((p) => ({ ...p, [id]: '' }));
      await loadProv();
    }, 'Key saved. यह अभी से पूरे ऐप में लागू है।');

  const card = 'rounded-xl border border-zinc-800 bg-zinc-900 p-3 space-y-2';
  const filtered = (users?.users || []).filter((u) => !search || u.email.toLowerCase().includes(search.toLowerCase()));

  return (
    <div className={modalShell} onClick={onClose}>
      <div className={`${modalCard} sm:max-w-4xl`} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-4 py-3 border-b border-zinc-800">
          <ShieldAlert className="w-4 h-4 text-amber-400" />
          <span className="font-semibold text-sm flex-1">Super Admin</span>
          <button type="button" onClick={onClose} className="p-1 text-zinc-400 hover:text-white" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex gap-1 px-3 py-2 border-b border-zinc-800">
          {([['keys', 'API Keys & AI', KeyRound], ['users', 'Users & Limits', Users], ['health', 'AI Health', Activity]] as const).map(([id, label, Icon]) => (
            <button key={id} type="button" onClick={() => setTab(id)} className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs ${tab === id ? 'bg-violet-600 text-white' : 'text-zinc-300 hover:bg-zinc-800'}`}>
              <Icon className="w-3.5 h-3.5" /> {label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3 text-sm">
          {error && <div className="rounded-lg border border-red-900 bg-red-950/50 text-red-200 text-xs p-2.5">{error}</div>}
          {info && <div className="rounded-lg border border-emerald-900 bg-emerald-950/40 text-emerald-200 text-xs p-2.5">{info}</div>}

          {tab === 'keys' && (prov ? (
            <>
              <div className={`text-xs rounded-lg p-2.5 ${prov.persistence === 'memory-only' ? 'bg-amber-950/50 text-amber-200 border border-amber-900' : 'bg-zinc-900 text-zinc-300'}`}>{prov.persistenceNote}</div>
              {prov.providers.map((p) => (
                <div key={p.id} className={card}>
                  <div className="flex items-center gap-2">
                    <span className="font-medium flex-1">{LABEL[p.id] || p.id}</span>
                    <span className="text-[11px] text-zinc-500">{p.needsKey ? (p.source === 'none' ? 'no key' : `${p.keyCount} key(s) · ${p.source}`) : 'no key needed'}</span>
                    <button
                      type="button"
                      disabled={busy === `e${p.id}`}
                      onClick={() => void act(`e${p.id}`, async () => { await adminApi('PUT', `/api/admin/providers/${p.id}`, { enabled: !p.enabled }); await loadProv(); })}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-medium ${p.enabled ? 'bg-emerald-600 text-white' : 'bg-zinc-700 text-zinc-300'}`}
                    >
                      {p.enabled ? 'Enabled' : 'Disabled'}
                    </button>
                  </div>
                  {p.masked.map((m, i) => (
                    <div key={i} className="flex items-center gap-2 text-xs">
                      <code className="flex-1 text-zinc-400">{m}</code>
                      <button type="button" className={btnGhost} onClick={() => void act(`t${p.id}${i}`, async () => {
                        const r = await adminApi<{ ok: boolean; message: string }>('POST', `/api/admin/providers/${p.id}/test`, { index: i });
                        if (r.ok) setInfo(`${LABEL[p.id]}: ${r.message}`); else setError(`${LABEL[p.id]}: ${r.message}`);
                      })}>Test</button>
                      {p.source === 'admin' && (
                        <button type="button" className={btnGhost} onClick={() => void act(`r${p.id}${i}`, async () => { await adminApi('PUT', `/api/admin/providers/${p.id}`, { removeIndex: i }); await loadProv(); })}>Remove</button>
                      )}
                    </div>
                  ))}
                  {p.needsKey && (
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input className={inputCls} type="password" autoComplete="off" placeholder={p.id === 'gemini' ? 'API key (कई keys: comma से अलग करें)' : 'API key'} value={keyInput[p.id] || ''} onChange={(e) => setKeyInput((s) => ({ ...s, [p.id]: e.target.value }))} />
                      <button type="button" className={btnPrimary} disabled={!keyInput[p.id]?.trim() || busy === `k${p.id}`} onClick={() => void saveKey(p.id, 'replace')}>{busy === `k${p.id}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null} Replace</button>
                      <button type="button" className={btnGhost} disabled={!keyInput[p.id]?.trim() || busy === `k${p.id}`} onClick={() => void saveKey(p.id, 'add')}>Add</button>
                    </div>
                  )}
                </div>
              ))}
              <p className="text-[11px] text-zinc-500">सेव होने के बाद key कभी वापस नहीं दिखती, सिर्फ़ मास्क्ड रूप (पहले/आखिरी 4 अक्षर)।</p>
            </>
          ) : <Loader2 className="w-4 h-4 animate-spin" />)}

          {tab === 'users' && (users ? (
            <>
              <div className={`${card} flex flex-wrap items-center gap-2`}>
                <span className="text-xs text-zinc-300">Default daily limit</span>
                <input className={`${inputCls} !w-24`} inputMode="numeric" value={defLimit} onChange={(e) => setDefLimit(e.target.value.replace(/\D/g, ''))} />
                <button type="button" className={btnPrimary} onClick={() => void act('def', async () => { await adminApi('PUT', '/api/admin/settings', { defaultDailyLimit: Number(defLimit) }); await loadUsers(); }, 'Default limit updated.')}>Save</button>
              </div>
              <input className={inputCls} placeholder="ईमेल से खोजें" value={search} onChange={(e) => setSearch(e.target.value)} />
              {filtered.map((u) => (
                <div key={u.uid} className={card}>
                  <div className="flex items-center gap-2">
                    <span className="flex-1 truncate font-medium">{u.email || u.uid}</span>
                    {u.blocked && <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-900 text-red-200">BLOCKED</span>}
                  </div>
                  <div className="text-xs text-zinc-400">AI messages: {u.ai} · Images: {u.img} · आज: {u.today}/{u.limit}{u.customLimit ? ' (custom)' : ''} · {new Date(u.lastSeen).toLocaleString()}</div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button type="button" className={btnGhost} onClick={() => void act(`l${u.uid}`, async () => { await adminApi('PATCH', `/api/admin/users/${u.uid}`, { dailyLimit: Math.max(0, u.limit - 10) }); await loadUsers(); })}>−10</button>
                    <button type="button" className={btnGhost} onClick={() => void act(`l${u.uid}`, async () => { await adminApi('PATCH', `/api/admin/users/${u.uid}`, { dailyLimit: u.limit + 10 }); await loadUsers(); })}>+10</button>
                    <input className={`${inputCls} !w-20`} inputMode="numeric" placeholder="limit" value={limitInput[u.uid] || ''} onChange={(e) => setLimitInput((s) => ({ ...s, [u.uid]: e.target.value.replace(/\D/g, '') }))} />
                    <button type="button" className={btnGhost} disabled={!limitInput[u.uid]} onClick={() => void act(`l${u.uid}`, async () => { await adminApi('PATCH', `/api/admin/users/${u.uid}`, { dailyLimit: Number(limitInput[u.uid]) }); setLimitInput((s) => ({ ...s, [u.uid]: '' })); await loadUsers(); })}>Set</button>
                    {u.customLimit && <button type="button" className={btnGhost} onClick={() => void act(`l${u.uid}`, async () => { await adminApi('PATCH', `/api/admin/users/${u.uid}`, { dailyLimit: null }); await loadUsers(); })}>Default</button>}
                    <button type="button" className={`${btnGhost} ${u.blocked ? '' : '!text-red-300'}`} onClick={() => void act(`b${u.uid}`, async () => { await adminApi('PATCH', `/api/admin/users/${u.uid}`, { blocked: !u.blocked }); await loadUsers(); })}>{u.blocked ? 'Unblock' : 'Block'}</button>
                  </div>
                </div>
              ))}
              {!filtered.length && <p className="text-xs text-zinc-400">अभी कोई यूज़र नहीं मिला।</p>}
              <p className="text-[11px] text-zinc-500">{users.note}</p>
            </>
          ) : <Loader2 className="w-4 h-4 animate-spin" />)}

          {tab === 'health' && (health ? (
            <>
              {!health.gateOn && <div className="text-xs rounded-lg bg-amber-950/50 border border-amber-900 text-amber-200 p-2.5">FIREBASE_API_KEY सर्वर पर सेट नहीं है, इसलिए यूज़र लिमिट/ब्लॉक अभी लागू नहीं हो रहे।</div>}
              <div className={`${card} text-xs`}>
                अभी Active: <b>{health.active ? `${LABEL[health.active.id] || health.active.id} (${ago(health.active.agoSeconds)})` : 'अभी तक कोई रिक्वेस्ट नहीं'}</b>
                <span className="text-zinc-500"> · uptime {health.uptimeMinutes}m · {health.usersTracked} users tracked</span>
              </div>
              {health.providers.map((h) => (
                <div key={h.id} className={card}>
                  <div className="flex items-center gap-2">
                    <span className={`w-2 h-2 rounded-full ${!h.enabled || !h.hasKey ? 'bg-zinc-600' : h.lastFailAgo !== null && (h.lastOkAgo === null || h.lastFailAgo < h.lastOkAgo) ? 'bg-red-500' : 'bg-emerald-500'}`} />
                    <span className="font-medium flex-1">{LABEL[h.id] || h.id}</span>
                    <span className="text-[11px] text-zinc-500">{!h.enabled ? 'disabled' : !h.hasKey ? 'no key' : 'ready'}</span>
                  </div>
                  <div className="text-xs text-zinc-400">सफल: {h.ok} · फ़ेल: {h.fail} · आखिरी सफल {ago(h.lastOkAgo)} · latency {h.lastMs ?? '—'} ms</div>
                  {h.lastError && <div className="text-[11px] text-red-300/80 break-words">आखिरी error ({ago(h.lastFailAgo)}): {h.lastError}</div>}
                </div>
              ))}
              <p className="text-[11px] text-zinc-500">हर 5 सेकंड में अपने आप अपडेट होता है। गिनती सर्वर रीस्टार्ट पर 0 हो जाती है।</p>
            </>
          ) : <Loader2 className="w-4 h-4 animate-spin" />)}
        </div>
      </div>
    </div>
  );
}
