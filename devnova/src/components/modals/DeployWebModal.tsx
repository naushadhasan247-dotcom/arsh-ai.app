import { useState } from 'react';
import { X, Globe, Loader2, ExternalLink } from 'lucide-react';
import type { RepoConnection } from '../../types/devnova';

interface DeployWebModalProps {
  open: boolean;
  onClose: () => void;
  connection: RepoConnection;
  onDeploy: (customDomain: string) => Promise<{ url: string; status: string }>;
}

export function DeployWebModal({ open, onClose, connection, onDeploy }: DeployWebModalProps) {
  const [customDomain, setCustomDomain] = useState('');
  const [deploying, setDeploying] = useState(false);
  const [result, setResult] = useState<{ url: string; status: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleDeploy = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setDeploying(true);
    try {
      const res = await onDeploy(customDomain);
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Web deployment failed.');
    } finally {
      setDeploying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md dn-glass border rounded-2xl overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--dn-border)]">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-emerald-400" />
            <h2 className="text-base font-semibold text-[var(--dn-text)]">Deploy Web Hosting</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-[var(--dn-muted)] hover:text-[var(--dn-text)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleDeploy} className="p-5 space-y-4">
          <div className="p-3 rounded-lg dn-surface-2 border text-xs space-y-1">
            <div className="text-[var(--dn-muted)]">Target Repository</div>
            <div className="font-mono text-[var(--dn-text)]">
              {connection.owner && connection.repo
                ? `${connection.owner}/${connection.repo} (${connection.branch || 'main'})`
                : 'No GitHub repository connected'}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--dn-muted)] mb-1.5">
              Custom Domain (optional)
            </label>
            <input
              type="text"
              value={customDomain}
              onChange={(e) => setCustomDomain(e.target.value)}
              placeholder="app.yourdomain.com"
              className="w-full dn-surface-2 border rounded-lg px-3 py-2 text-sm font-mono focus:outline-none"
            />
            <p className="text-[11px] text-[var(--dn-muted)] mt-1.5">
              Enables GitHub Pages HTTPS hosting from your active branch and configures CNAME if provided.
            </p>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-950/40 border border-red-800/60 text-xs text-red-300">
              {error}
            </div>
          )}

          {result && (
            <div className="p-3 rounded-lg bg-emerald-950/30 border border-emerald-800/50 text-xs space-y-2">
              <div className="font-semibold text-emerald-300">Deployment Configured ({result.status})</div>
              <a
                href={result.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 font-mono text-cyan-400 hover:underline break-all"
              >
                <span>{result.url}</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              </a>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-xs font-medium dn-surface-2 border"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={deploying || !connection.owner || !connection.repo}
              className="flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white"
            >
              {deploying && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{deploying ? 'Deploying...' : 'Deploy Live'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
