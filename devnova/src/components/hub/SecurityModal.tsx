import { useCallback, useEffect, useState } from 'react';
import { Loader2, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { btnGhost, btnPrimary, inputCls, modalCard, modalShell, postJson } from './api';

interface Overview {
  admin: boolean;
  events: Array<{ t: number; type: string; ip: string; ua: string }>;
  alerts: Array<{ level: string; kind: string; detail: string; ip: string; at: number }>;
  totals: { events: number; failedLogins10m: number; rateLimited10m: number };
  rateLimits: Record<string, string>;
  note: string;
}
interface Review {
  score: number;
  scanned: number;
  aiSummary: string;
  findings: Array<{ path: string; line: number; severity: string; message: string }>;
  aiIssues: Array<{ path?: string; severity?: string; problem?: string; fix?: string }>;
}
interface Props {
  open: boolean;
  onClose: () => void;
  /** Files of the project to review (for example the Multi-Agent project or the IDE workspace). */
  getFiles: () => Array<{ path: string; content: string }>;
}

const SEV: Record<string, string> = { critical: 'text-red-300', high: 'text-orange-300', medium: 'text-amber-300', low: 'text-zinc-400' };

export function SecurityModal({ open, onClose, getFiles }: Props) {
  const [ov, setOv] = useState<Overview | null>(null);
  const [adminKey, setAdminKey] = useState('');
  const [review, setReview] = useState<Review | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/security/overview', { headers: adminKey ? { 'x-admin-key': adminKey } : {} });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setOv((await r.json()) as Overview);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load security data.');
    }
  }, [adminKey]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);
  if (!open) return null;

  const runReview = async () => {
    const files = getFiles();
    if (!files.length) return setError('रिव्यू के लिए कोई प्रोजेक्ट फ़ाइल नहीं मिली।');
    setBusy(true);
    setError('');
    try {
      setReview(await postJson<Review>('/api/security/review', { files }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Review failed.');
    } finally {
      setBusy(false);
    }
  };

  const scoreColor = review ? (review.score >= 80 ? 'text-emerald-300' : review.score >= 50 ? 'text-amber-300' : 'text-red-300') : '';

  return (
    <div className={modalShell} onClick={onClose}>
      <div className={modalCard} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-4 py-3 border-b border-zinc-800">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          <span className="font-semibold text-sm flex-1">Security Panel</span>
          <button type="button" onClick={() => void load()} className="p-1 text-zinc-400 hover:text-white" aria-label="Refresh">
            <RefreshCw className="w-4 h-4" />
          </button>
          <button type="button" onClick={onClose} className="p-1 text-zinc-400 hover:text-white" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-sm">
          {error && <div className="rounded-lg border border-red-900 bg-red-950/50 text-red-200 text-xs p-2.5">{error}</div>}

          <section className="space-y-2">
            <h3 className="text-xs uppercase tracking-wide text-zinc-400">Suspicious Activity & Login Security</h3>
            {ov ? (
              <>
                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="rounded-lg bg-zinc-900 p-2"><div className="text-lg font-semibold">{ov.totals.events}</div>events</div>
                  <div className="rounded-lg bg-zinc-900 p-2"><div className="text-lg font-semibold">{ov.totals.failedLogins10m}</div>failed logins (10m)</div>
                  <div className="rounded-lg bg-zinc-900 p-2"><div className="text-lg font-semibold">{ov.totals.rateLimited10m}</div>blocked (10m)</div>
                </div>
                {ov.alerts.length === 0 ? (
                  <div className="text-xs text-emerald-300">कोई संदिग्ध गतिविधि नहीं मिली।</div>
                ) : (
                  <ul className="space-y-1.5">
                    {ov.alerts.map((a, i) => (
                      <li key={i} className="rounded-lg border border-zinc-800 bg-zinc-900 p-2 text-xs">
                        <span className={`font-semibold ${SEV[a.level] || ''}`}>{a.kind.replace(/_/g, ' ')}</span> · {a.detail} · {a.ip}
                      </li>
                    ))}
                  </ul>
                )}
                <details className="text-xs text-zinc-400">
                  <summary className="cursor-pointer">Rate limits और ताज़ा लॉगिन</summary>
                  <div className="mt-2 grid grid-cols-2 gap-1">
                    {Object.entries(ov.rateLimits).map(([k, v]) => (
                      <div key={k}>{k}: {v}</div>
                    ))}
                  </div>
                  <ul className="mt-2 space-y-0.5">
                    {ov.events.map((e, i) => (
                      <li key={i}>{new Date(e.t).toLocaleTimeString()} · {e.type} · {e.ip} · {e.ua}</li>
                    ))}
                  </ul>
                </details>
                <p className="text-[11px] text-zinc-500">{ov.note} {ov.admin ? 'Admin view: सभी IP दिख रहे हैं।' : 'आपको सिर्फ़ अपने IP की गतिविधि दिखती है।'}</p>
              </>
            ) : (
              <Loader2 className="w-4 h-4 animate-spin" />
            )}
            <div className="flex gap-2">
              <input className={inputCls} type="password" placeholder="Admin key (वैकल्पिक, ADMIN_SECRET)" value={adminKey} onChange={(e) => setAdminKey(e.target.value)} />
              <button type="button" className={btnGhost} onClick={() => void load()}>Load</button>
            </div>
          </section>

          <section className="space-y-2">
            <h3 className="text-xs uppercase tracking-wide text-zinc-400">Project Code Security Review</h3>
            <button type="button" className={btnPrimary} disabled={busy} onClick={() => void runReview()}>
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />} Review current project
            </button>
            {review && (
              <div className="space-y-2">
                <div className={`text-3xl font-bold ${scoreColor}`}>{review.score}<span className="text-sm text-zinc-500">/100 · {review.scanned} files</span></div>
                {review.aiSummary && <p className="text-xs text-zinc-300">{review.aiSummary}</p>}
                <ul className="space-y-1">
                  {review.findings.map((f, i) => (
                    <li key={i} className="text-xs rounded bg-zinc-900 p-2">
                      <span className={`font-semibold ${SEV[f.severity] || ''}`}>{f.severity}</span> · {f.message}
                      <div className="text-zinc-500">{f.path}:{f.line}</div>
                    </li>
                  ))}
                  {review.aiIssues.map((f, i) => (
                    <li key={`ai${i}`} className="text-xs rounded bg-zinc-900 p-2">
                      <span className={`font-semibold ${SEV[String(f.severity)] || ''}`}>AI · {f.severity}</span> · {f.problem}
                      {f.fix && <div className="text-emerald-300/80">Fix: {f.fix}</div>}
                      <div className="text-zinc-500">{f.path}</div>
                    </li>
                  ))}
                  {!review.findings.length && !review.aiIssues.length && <li className="text-xs text-emerald-300">कोई समस्या नहीं मिली।</li>}
                </ul>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
