import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { connectGitHub } from '../../services/githubOAuth';

function GitHubMark({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="currentColor" aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.5 7.5 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  );
}

interface Props {
  connected?: boolean;
  className?: string;
  label?: string;
}

export function ConnectGitHubButton({ connected = false, className = '', label }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleClick = async () => {
    setBusy(true);
    setError('');
    try {
      await connectGitHub();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'GitHub login failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="inline-flex flex-col gap-1">
      <button
        type="button"
        onClick={handleClick}
        disabled={busy}
        className={`flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white disabled:opacity-60 ${className}`}
        style={{ backgroundColor: 'var(--dn-accent)' }}
      >
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <GitHubMark />}
        <span>{label || (connected ? 'Reconnect GitHub' : 'Connect GitHub')}</span>
      </button>
      {error && <span className="text-[11px] text-red-400 max-w-xs">{error}</span>}
    </div>
  );
}
