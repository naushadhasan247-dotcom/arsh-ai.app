import { useEffect, useRef, useState } from 'react';
import { Loader2, Square, X } from 'lucide-react';
import { btnGhost, btnPrimary, inputCls, modalCard, modalShell } from './api';

interface Line {
  kind: 'cmd' | 'log' | 'ok' | 'err' | 'dim';
  text: string;
}
interface Props {
  open: boolean;
  onClose: () => void;
  token: string;
  owner: string;
  repo: string;
}

const COLORS: Record<Line['kind'], string> = {
  cmd: 'text-violet-300',
  log: 'text-zinc-200',
  ok: 'text-emerald-300',
  err: 'text-red-300',
  dim: 'text-zinc-500',
};
const QUICK = ['runs', 'run', 'watch', 'logs', 'fix', 'prs'];

export function LiveTerminalModal({ open, onClose, token, owner, repo }: Props) {
  const [lines, setLines] = useState<Line[]>([{ kind: 'dim', text: 'DevNova Live Terminal. "help" लिखें। Commands GitHub Actions और AI से चलते हैं (सर्वर shell नहीं)।' }]);
  const [cmd, setCmd] = useState('');
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [lines]);
  useEffect(() => () => abortRef.current?.abort(), []);
  if (!open) return null;

  const push = (l: Line) => setLines((p) => [...p.slice(-400), l]);

  const send = async (raw: string) => {
    const command = raw.trim();
    if (!command || busy) return;
    if (command === 'clear') return void setLines([]);
    push({ kind: 'cmd', text: `$ ${command}` });
    setCmd('');
    if (!token || !owner || !repo) {
      return push({ kind: 'err', text: 'पहले GitHub कनेक्ट करें और एक repository चुनें।' });
    }
    setBusy(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const r = await fetch('/api/gh/agent', {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ owner, repo, command }),
      });
      if (!r.ok || !r.body) {
        let msg = `HTTP ${r.status}`;
        try {
          msg = ((await r.json()) as { error?: string }).error || msg;
        } catch {
          /* keep status */
        }
        throw new Error(msg);
      }
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const parts = buf.split('\n\n');
        buf = parts.pop() || '';
        for (const part of parts) {
          const m = /^data: (.*)$/m.exec(part);
          if (!m) continue;
          try {
            const ev = JSON.parse(m[1]) as { kind: string; text: string };
            if (ev.kind !== 'done') push({ kind: (['log', 'ok', 'err', 'dim'].includes(ev.kind) ? ev.kind : 'log') as Line['kind'], text: ev.text });
          } catch {
            /* ignore malformed event */
          }
        }
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') push({ kind: 'err', text: e instanceof Error ? e.message : 'Command failed.' });
      else push({ kind: 'dim', text: '(रोक दिया गया)' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={modalShell} onClick={onClose}>
      <div className={`${modalCard} h-[88vh]`} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-4 py-3 border-b border-zinc-800">
          <span className="font-semibold text-sm flex-1">Live Terminal · {owner && repo ? `${owner}/${repo}` : 'repo चुनें'}</span>
          <button type="button" onClick={onClose} className="p-1 text-zinc-400 hover:text-white" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto bg-black p-3 font-mono text-[12px] leading-relaxed">
          {lines.map((l, i) => (
            <div key={i} className={`whitespace-pre-wrap break-words ${COLORS[l.kind]}`}>
              {l.text}
            </div>
          ))}
          {busy && (
            <div className="text-zinc-500 flex items-center gap-1">
              <Loader2 className="w-3 h-3 animate-spin" /> काम चल रहा है…
            </div>
          )}
          <div ref={endRef} />
        </div>
        <div className="flex gap-1.5 px-3 pt-2 overflow-x-auto">
          {QUICK.map((q) => (
            <button key={q} type="button" className={btnGhost} disabled={busy} onClick={() => void send(q)}>
              {q}
            </button>
          ))}
        </div>
        <div className="flex gap-2 p-3">
          <input
            className={`${inputCls} font-mono`}
            value={cmd}
            placeholder='fix  |  feature "login page जोड़ो"  |  help'
            onChange={(e) => setCmd(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void send(cmd);
            }}
            autoCapitalize="off"
            autoCorrect="off"
          />
          {busy ? (
            <button type="button" className={btnGhost} onClick={() => abortRef.current?.abort()}>
              <Square className="w-3.5 h-3.5" /> Stop
            </button>
          ) : (
            <button type="button" className={btnPrimary} onClick={() => void send(cmd)} disabled={!cmd.trim()}>
              Run
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
