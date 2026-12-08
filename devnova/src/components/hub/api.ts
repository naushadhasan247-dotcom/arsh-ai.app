// Shared helpers for the Hub modals (Studio, Dashboard, Live Terminal, Security).
const BYOK_KEY = 'devnova.byok.v1';

export function byokPayload(): { keys: Array<{ provider: string; apiKey: string; modelName?: string }> } | null {
  try {
    const p = JSON.parse(localStorage.getItem(BYOK_KEY) || 'null') as {
      keys?: Array<{ id: string; provider: string; apiKey: string; modelName?: string }>;
      activeId?: string | null;
      autoSwitch?: boolean;
    } | null;
    const keys = p?.keys || [];
    const active = keys.find((k) => k.id === p?.activeId);
    if (!active) return null;
    const ordered = p?.autoSwitch === false ? [active] : [active, ...keys.filter((k) => k.id !== active.id)];
    return { keys: ordered.map((k) => ({ provider: k.provider, apiKey: k.apiKey, modelName: k.modelName || undefined })) };
  } catch {
    return null;
  }
}

async function readError(r: Response): Promise<string> {
  const t = await r.text();
  try {
    const j = JSON.parse(t) as { error?: unknown };
    if (typeof j.error === 'string') return j.error;
  } catch {
    /* not json */
  }
  return t.slice(0, 200) || `HTTP ${r.status}`;
}

export async function postJson<T>(url: string, body: Record<string, unknown>, withByok = true): Promise<T> {
  const byok = withByok ? byokPayload() : null;
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(byok ? { ...body, byok } : body),
  });
  if (!r.ok) throw new Error(await readError(r));
  return (await r.json()) as T;
}

export async function postBlob(url: string, body: Record<string, unknown>): Promise<{ blob: Blob; headers: Headers }> {
  const byok = byokPayload();
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(byok ? { ...body, byok } : body),
  });
  if (!r.ok) throw new Error(await readError(r));
  return { blob: await r.blob(), headers: r.headers };
}

export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result).split(',')[1] || '');
    fr.onerror = () => reject(new Error('Could not read the file.'));
    fr.readAsDataURL(file);
  });
}

// ---- Voice: Web Speech API (works in Chrome/Edge/Android; Safari support is limited) ----
type SR = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

export function speechInputSupported(): boolean {
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export function startListening(
  lang: 'hi-IN' | 'en-IN',
  onText: (text: string, final: boolean) => void,
  onEnd: (error?: string) => void
): () => void {
  const w = window as unknown as Record<string, new () => SR>;
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) {
    onEnd('इस ब्राउज़र में वॉइस इनपुट सपोर्ट नहीं है। Chrome (Android/Desktop) इस्तेमाल करें।');
    return () => {};
  }
  const rec = new Ctor();
  rec.lang = lang;
  rec.interimResults = true;
  rec.continuous = false;
  let err: string | undefined;
  rec.onresult = (e) => {
    let text = '';
    let fin = false;
    for (let i = 0; i < e.results.length; i++) {
      text += e.results[i][0].transcript;
      fin = e.results[i].isFinal;
    }
    onText(text, fin);
  };
  rec.onerror = (e) => {
    err = e.error === 'not-allowed' ? 'माइक की अनुमति नहीं मिली। ब्राउज़र सेटिंग में माइक चालू करें।' : `Voice error: ${e.error}`;
  };
  rec.onend = () => onEnd(err);
  try {
    rec.start();
  } catch (e) {
    onEnd(e instanceof Error ? e.message : 'Could not start the microphone.');
  }
  return () => {
    try {
      rec.stop();
    } catch {
      /* already stopped */
    }
  };
}

/** Speak with the device voice (free, instant, works offline for many voices). */
export function speak(text: string, lang: 'hi-IN' | 'en-IN'): void {
  if (!('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.slice(0, 600));
  u.lang = lang;
  const voice = window.speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith(lang.slice(0, 2)));
  if (voice) u.voice = voice;
  window.speechSynthesis.speak(u);
}

export const modalShell = 'fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4';
export const modalCard = 'w-full sm:max-w-3xl max-h-[94vh] bg-zinc-950 border border-zinc-800 sm:rounded-2xl rounded-t-2xl flex flex-col overflow-hidden text-zinc-100';
export const inputCls = 'w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-violet-500';
export const btnPrimary = 'inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-medium';
export const btnGhost = 'inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-700 hover:bg-zinc-800 disabled:opacity-50 text-zinc-200 text-xs';
  
