import { useState } from 'react';
import {
  X,
  Database,
  Flame,
  Loader2,
  DollarSign,
  Table2,
  Send,
  Users,
  Download,
  Upload,
} from 'lucide-react';
import { runApiTesterProxy } from '../../services/aiAgent';

interface ConnectBackendModalProps {
  open: boolean;
  onClose: () => void;
  initialSupabaseUrl?: string;
  initialSupabaseAnonKey?: string;
  initialFirebaseJson?: string;
  initialAdmobAppId?: string;
  initialAdmobBannerId?: string;
  initialRazorpayKeyId?: string;
  initialStripeKey?: string;
  onWireBackend: (provider: 'supabase' | 'firebase', config: Record<string, string>) => Promise<void>;
  onWireMonetization: (config: {
    admobAppId: string;
    admobBannerId: string;
    razorpayKeyId: string;
    stripePublishableKey: string;
  }) => Promise<void>;
  onStageBackendFiles: (changes: Array<{ path: string; action: 'create' | 'update'; content: string; reason: string }>) => void;
}

type BackendStudioTab = 'backend' | 'monetization' | 'database' | 'api-tester' | 'users';

export function ConnectBackendModal({
  open,
  onClose,
  initialSupabaseUrl = '',
  initialSupabaseAnonKey = '',
  initialFirebaseJson = '',
  initialAdmobAppId = '',
  initialAdmobBannerId = '',
  initialRazorpayKeyId = '',
  initialStripeKey = '',
  onWireBackend,
  onWireMonetization,
  onStageBackendFiles,
}: ConnectBackendModalProps) {
  const [studioTab, setStudioTab] = useState<BackendStudioTab>('backend');
  const [provider, setProvider] = useState<'supabase' | 'firebase'>('supabase');
  const [supabaseUrl, setSupabaseUrl] = useState(initialSupabaseUrl);
  const [supabaseAnonKey, setSupabaseAnonKey] = useState(initialSupabaseAnonKey);
  const [firebaseConfig, setFirebaseConfig] = useState(initialFirebaseJson);
  const [authProviders, setAuthProviders] = useState({
    email: true,
    google: true,
    magicLink: false,
  });

  // Monetization state
  const [admobAppId, setAdmobAppId] = useState(initialAdmobAppId);
  const [admobBannerId, setAdmobBannerId] = useState(initialAdmobBannerId);
  const [razorpayKeyId, setRazorpayKeyId] = useState(initialRazorpayKeyId);
  const [stripeKey, setStripeKey] = useState(initialStripeKey);

  // Live Database Viewer state
  const [tableName, setTableName] = useState('profiles');
  const [dbRows, setDbRows] = useState<Array<Record<string, unknown>>>([]);
  const [dbLoading, setDbLoading] = useState(false);

  // API Tester (Postman) state
  const [reqMethod, setReqMethod] = useState<'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'>('GET');
  const [reqUrl, setReqUrl] = useState('https://jsonplaceholder.typicode.com/todos/1');
  const [reqHeaders, setReqHeaders] = useState('{\n  "Accept": "application/json"\n}');
  const [reqBody, setReqBody] = useState('{\n  "title": "DevNova Test"\n}');
  const [apiResp, setApiResp] = useState<{
    status: number;
    statusText: string;
    durationMs: number;
    body: string;
  } | null>(null);
  const [apiLoading, setApiLoading] = useState(false);

  // RBAC User Management
  const [roles, setRoles] = useState<Array<{ email: string; role: 'admin' | 'editor' | 'viewer' }>>([
    { email: 'owner@devnova.app', role: 'admin' },
  ]);
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserRole, setNewUserRole] = useState<'admin' | 'editor' | 'viewer'>('editor');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!open) return null;

  const isBackendConnected = Boolean((supabaseUrl.trim() && supabaseAnonKey.trim()) || firebaseConfig.trim());

  const handleBackendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      if (provider === 'supabase') {
        if (!supabaseUrl.trim() || !supabaseAnonKey.trim()) {
          throw new Error('Supabase URL and Anon Key are required.');
        }
        setLoading(true);
        await onWireBackend('supabase', {
          supabaseUrl: supabaseUrl.trim(),
          supabaseAnonKey: supabaseAnonKey.trim(),
          authProviders: Object.entries(authProviders)
            .filter(([, v]) => v)
            .map(([k]) => k)
            .join(','),
        });
      } else {
        if (!firebaseConfig.trim()) {
          throw new Error('Paste google-services.json or Firebase Web Config JSON.');
        }
        setLoading(true);
        await onWireBackend('firebase', {
          firebaseConfig: firebaseConfig.trim(),
          authProviders: Object.entries(authProviders)
            .filter(([, v]) => v)
            .map(([k]) => k)
            .join(','),
        });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to wire backend.');
    } finally {
      setLoading(false);
    }
  };

  const handleMonetizationSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await onWireMonetization({
        admobAppId: admobAppId.trim(),
        admobBannerId: admobBannerId.trim(),
        razorpayKeyId: razorpayKeyId.trim(),
        stripePublishableKey: stripeKey.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Monetization SDK injection failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleFetchDbRows = async () => {
    setError(null);
    setNotice(null);
    if (!supabaseUrl.trim() || !supabaseAnonKey.trim()) {
      setError('Enter your Supabase Project URL and Anon Key in the Backend & Auth tab first.');
      return;
    }
    setDbLoading(true);
    try {
      const cleanBase = supabaseUrl.trim().replace(/\/+$/, '');
      const res = await fetch(
        `${cleanBase}/rest/v1/${encodeURIComponent(tableName.trim())}?select=*&limit=50`,
        {
          headers: {
            apikey: supabaseAnonKey.trim(),
            Authorization: `Bearer ${supabaseAnonKey.trim()}`,
          },
        }
      );
      if (!res.ok) {
        const msg = await res.text();
        throw new Error(`Supabase REST ${res.status}: ${msg.slice(0, 200)}`);
      }
      const rows = (await res.json()) as Array<Record<string, unknown>>;
      setDbRows(Array.isArray(rows) ? rows : []);
      setNotice(`Loaded ${Array.isArray(rows) ? rows.length : 0} row(s) from "${tableName}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not fetch table rows.');
    } finally {
      setDbLoading(false);
    }
  };

  const handleExportDbBackup = () => {
    const blob = new Blob(
      [JSON.stringify({ table: tableName, exportedAt: new Date().toISOString(), rows: dbRows }, null, 2)],
      { type: 'application/json' }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${tableName || 'database'}-backup.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const handleRestoreDbBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { rows?: Array<Record<string, unknown>> };
      if (Array.isArray(parsed.rows)) {
        setDbRows(parsed.rows);
        setNotice(`Loaded ${parsed.rows.length} row(s) from backup JSON into viewer.`);
      }
    } catch {
      setError('Invalid backup JSON file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleRunApiTest = async () => {
    setError(null);
    setApiLoading(true);
    try {
      const parsedHeaders = reqHeaders.trim() ? (JSON.parse(reqHeaders) as Record<string, string>) : {};
      const resp = await runApiTesterProxy({
        url: reqUrl.trim(),
        method: reqMethod,
        headers: parsedHeaders,
        body: reqMethod === 'GET' ? undefined : reqBody,
      });
      setApiResp(resp);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'API request failed.');
    } finally {
      setApiLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-3xl dn-glass border rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--dn-border)] shrink-0">
          <div className="flex items-center gap-3">
            <h2 className="text-base font-semibold text-[var(--dn-text)]">
              Backend, Monetization & API Studio
            </h2>
            <span
              className={`text-[11px] font-mono px-2 py-0.5 rounded border ${
                isBackendConnected
                  ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-400'
                  : 'border-zinc-700 text-[var(--dn-muted)]'
              }`}
            >
              {isBackendConnected ? 'Connected' : 'Standby'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-[var(--dn-muted)] hover:text-[var(--dn-text)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Studio Tabs */}
        <div className="flex items-center gap-1 px-5 py-2 border-b border-[var(--dn-border)] dn-surface-2 overflow-x-auto shrink-0">
          {(
            [
              ['backend', 'Backend & Auth', Database],
              ['monetization', 'Monetization SDKs', DollarSign],
              ['database', 'Database Viewer', Table2],
              ['api-tester', 'API Tester', Send],
              ['users', 'Users & RBAC', Users],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setStudioTab(id);
                setError(null);
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                studioTab === id ? 'dn-glass text-[var(--dn-text)] border' : 'text-[var(--dn-muted)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {error && (
            <div className="p-3 rounded-lg bg-red-950/40 border border-red-800/60 text-xs text-red-300">
              {error}
            </div>
          )}
          {notice && (
            <div className="p-3 rounded-lg bg-emerald-950/40 border border-emerald-800/60 text-xs text-emerald-300">
              {notice}
            </div>
          )}

          {studioTab === 'backend' && (
            <form onSubmit={handleBackendSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-2 p-1 dn-surface-2 border rounded-lg">
                <button
                  type="button"
                  onClick={() => setProvider('supabase')}
                  className={`flex items-center justify-center gap-2 py-2 rounded-md text-xs font-semibold ${
                    provider === 'supabase' ? 'dn-glass text-[var(--dn-text)] border' : 'text-[var(--dn-muted)]'
                  }`}
                >
                  <Database className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Supabase</span>
                </button>
                <button
                  type="button"
                  onClick={() => setProvider('firebase')}
                  className={`flex items-center justify-center gap-2 py-2 rounded-md text-xs font-semibold ${
                    provider === 'firebase' ? 'dn-glass text-[var(--dn-text)] border' : 'text-[var(--dn-muted)]'
                  }`}
                >
                  <Flame className="w-3.5 h-3.5 text-amber-400" />
                  <span>Firebase</span>
                </button>
              </div>

              {provider === 'supabase' ? (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-[var(--dn-muted)] mb-1">
                      Supabase Project URL
                    </label>
                    <input
                      type="url"
                      value={supabaseUrl}
                      onChange={(e) => setSupabaseUrl(e.target.value)}
                      placeholder="https://xyzcompany.supabase.co"
                      className="w-full dn-surface-2 border rounded-lg px-3 py-2 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[var(--dn-muted)] mb-1">
                      Supabase Anon Public Key
                    </label>
                    <textarea
                      rows={2}
                      value={supabaseAnonKey}
                      onChange={(e) => setSupabaseAnonKey(e.target.value)}
                      placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
                      className="w-full dn-surface-2 border rounded-lg px-3 py-2 text-xs font-mono"
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-medium text-[var(--dn-muted)] mb-1">
                    Firebase Config (`google-services.json` or Web Config JSON)
                  </label>
                  <textarea
                    rows={5}
                    value={firebaseConfig}
                    onChange={(e) => setFirebaseConfig(e.target.value)}
                    placeholder='{"project_info": {"project_id": "..."}, "client": [...]}'
                    className="w-full dn-surface-2 border rounded-lg px-3 py-2 text-xs font-mono"
                  />
                </div>
              )}

              <div className="p-3 rounded-lg dn-surface-2 border space-y-2">
                <div className="text-xs font-semibold">Auto-Wire Auth Providers</div>
                <div className="flex flex-wrap gap-4 text-xs text-[var(--dn-muted)]">
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={authProviders.email}
                      onChange={(e) => setAuthProviders({ ...authProviders, email: e.target.checked })}
                    />
                    <span>Email / Password</span>
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={authProviders.google}
                      onChange={(e) => setAuthProviders({ ...authProviders, google: e.target.checked })}
                    />
                    <span>Google OAuth</span>
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={authProviders.magicLink}
                      onChange={(e) => setAuthProviders({ ...authProviders, magicLink: e.target.checked })}
                    />
                    <span>Magic Link</span>
                  </label>
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="submit"
                  disabled={loading}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--dn-accent)' }}
                >
                  {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Auto-Wire Auth, DB & Storage</span>
                </button>
              </div>
            </form>
          )}

          {studioTab === 'monetization' && (
            <form onSubmit={handleMonetizationSubmit} className="space-y-4">
              <p className="text-xs text-[var(--dn-muted)]">
                Paste your AdMob or payment gateway public identifiers. AI will wire AndroidManifest metadata, Gradle SDKs, and checkout/ad components into Diff Viewer.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-[var(--dn-muted)] mb-1">Google AdMob App ID</label>
                  <input
                    type="text"
                    value={admobAppId}
                    onChange={(e) => setAdmobAppId(e.target.value)}
                    placeholder="ca-app-pub-xxxxxxxxxxxxxxxx~yyyyyyyyyy"
                    className="w-full dn-surface-2 border rounded-lg px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[var(--dn-muted)] mb-1">AdMob Banner Unit ID</label>
                  <input
                    type="text"
                    value={admobBannerId}
                    onChange={(e) => setAdmobBannerId(e.target.value)}
                    placeholder="ca-app-pub-xxxxxxxxxxxxxxxx/zzzzzzzzzz"
                    className="w-full dn-surface-2 border rounded-lg px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[var(--dn-muted)] mb-1">Razorpay Key ID</label>
                  <input
                    type="text"
                    value={razorpayKeyId}
                    onChange={(e) => setRazorpayKeyId(e.target.value)}
                    placeholder="rzp_live_..."
                    className="w-full dn-surface-2 border rounded-lg px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[var(--dn-muted)] mb-1">Stripe Publishable Key</label>
                  <input
                    type="text"
                    value={stripeKey}
                    onChange={(e) => setStripeKey(e.target.value)}
                    placeholder="pk_live_..."
                    className="w-full dn-surface-2 border rounded-lg px-3 py-2 font-mono"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={loading}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--dn-accent)' }}
                >
                  {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Inject Monetization SDKs</span>
                </button>
              </div>
            </form>
          )}

          {studioTab === 'database' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={tableName}
                  onChange={(e) => setTableName(e.target.value)}
                  placeholder="Table name (e.g. profiles)"
                  className="flex-1 min-w-[180px] dn-surface-2 border rounded-lg px-3 py-2 text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={handleFetchDbRows}
                  disabled={dbLoading}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--dn-accent)' }}
                >
                  {dbLoading ? 'Loading...' : 'Query Supabase Table'}
                </button>
                <button
                  type="button"
                  onClick={handleExportDbBackup}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs dn-surface-2 border"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Backup JSON</span>
                </button>
                <label className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs dn-surface-2 border cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Restore</span>
                  <input type="file" accept=".json" onChange={handleRestoreDbBackup} className="hidden" />
                </label>
              </div>

              <div className="rounded-xl dn-surface-2 border overflow-x-auto max-h-64">
                {dbRows.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[var(--dn-muted)]">
                    Query any live Supabase REST table or load a JSON backup snapshot to inspect records.
                  </div>
                ) : (
                  <table className="w-full text-left text-xs font-mono">
                    <thead>
                      <tr className="border-b border-[var(--dn-border)] text-[var(--dn-muted)]">
                        {Object.keys(dbRows[0]).map((col) => (
                          <th key={col} className="py-2 px-3">{col}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--dn-border)]">
                      {dbRows.map((row, idx) => (
                        <tr key={idx}>
                          {Object.keys(dbRows[0]).map((col) => (
                            <td key={col} className="py-2 px-3 max-w-[180px] truncate">
                              {typeof row[col] === 'object' ? JSON.stringify(row[col]) : String(row[col] ?? '')}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {studioTab === 'api-tester' && (
            <div className="space-y-3">
              <div className="flex gap-2">
                <select
                  value={reqMethod}
                  onChange={(e) => setReqMethod(e.target.value as typeof reqMethod)}
                  className="dn-surface-2 border rounded-lg px-2.5 py-2 text-xs font-mono font-semibold"
                >
                  {(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const).map((m) => (
                    <option key={m} value={m} className="bg-[#12131A] text-white">
                      {m}
                    </option>
                  ))}
                </select>
                <input
                  type="url"
                  value={reqUrl}
                  onChange={(e) => setReqUrl(e.target.value)}
                  placeholder="https://api.example.com/v1/resource"
                  className="flex-1 dn-surface-2 border rounded-lg px-3 py-2 text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={handleRunApiTest}
                  disabled={apiLoading}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--dn-accent)' }}
                >
                  {apiLoading ? 'Sending...' : 'Send'}
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-[var(--dn-muted)] mb-1">Headers (JSON)</label>
                  <textarea
                    rows={3}
                    value={reqHeaders}
                    onChange={(e) => setReqHeaders(e.target.value)}
                    className="w-full dn-surface-2 border rounded-lg p-2.5 font-mono text-[11px]"
                  />
                </div>
                <div>
                  <label className="block text-[var(--dn-muted)] mb-1">Body (JSON)</label>
                  <textarea
                    rows={3}
                    value={reqBody}
                    disabled={reqMethod === 'GET'}
                    onChange={(e) => setReqBody(e.target.value)}
                    className="w-full dn-surface-2 border rounded-lg p-2.5 font-mono text-[11px] disabled:opacity-40"
                  />
                </div>
              </div>

              {apiResp && (
                <div className="p-3 rounded-xl dn-surface-2 border space-y-2">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className={apiResp.status < 400 ? 'text-emerald-400' : 'text-red-400'}>
                      HTTP {apiResp.status} {apiResp.statusText}
                    </span>
                    <span className="text-[var(--dn-muted)] tabular-nums">{apiResp.durationMs} ms</span>
                  </div>
                  <pre className="text-[11px] font-mono max-h-44 overflow-auto whitespace-pre-wrap text-[var(--dn-muted)]">
                    {apiResp.body}
                  </pre>
                </div>
              )}
            </div>
          )}

          {studioTab === 'users' && (
            <div className="space-y-4 text-xs">
              <div className="flex gap-2">
                <input
                  type="email"
                  value={newUserEmail}
                  onChange={(e) => setNewUserEmail(e.target.value)}
                  placeholder="teammate@company.com"
                  className="flex-1 dn-surface-2 border rounded-lg px-3 py-2"
                />
                <select
                  value={newUserRole}
                  onChange={(e) => setNewUserRole(e.target.value as 'admin' | 'editor' | 'viewer')}
                  className="dn-surface-2 border rounded-lg px-2.5 py-2"
                >
                  <option value="admin">Admin</option>
                  <option value="editor">Editor</option>
                  <option value="viewer">Viewer</option>
                </select>
                <button
                  type="button"
                  onClick={() => {
                    if (!newUserEmail.trim()) return;
                    setRoles([...roles, { email: newUserEmail.trim(), role: newUserRole }]);
                    setNewUserEmail('');
                  }}
                  className="px-4 py-2 rounded-lg text-white font-semibold"
                  style={{ backgroundColor: 'var(--dn-accent)' }}
                >
                  Add Role
                </button>
              </div>

              <div className="space-y-1.5">
                {roles.map((r, i) => (
                  <div key={i} className="p-2.5 rounded-lg dn-surface-2 border flex items-center justify-between">
                    <span className="font-mono">{r.email}</span>
                    <span className="uppercase font-mono text-[11px]" style={{ color: 'var(--dn-accent)' }}>
                      {r.role}
                    </span>
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  onStageBackendFiles([
                    {
                      path: 'supabase/rbac_policies.sql',
                      action: 'create',
                      reason: 'Generated Row-Level Security RBAC policies from User Management',
                      content: `-- DevNova Auto-Generated RBAC Policies\nalter table public.profiles enable row level security;\ncreate policy "owner_read" on public.profiles for select using (auth.uid() = id);\n-- Roles configured: ${roles.map((r) => `${r.email}:${r.role}`).join(', ')}\n`,
                    },
                  ]);
                  onClose();
                }}
                className="w-full py-2 rounded-lg dn-surface-2 border font-semibold hover:opacity-90"
              >
                Stage RBAC Security Policy SQL in Workspace
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
