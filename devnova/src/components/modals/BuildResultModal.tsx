import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { X, Download, Copy, Check, ExternalLink } from 'lucide-react';
import type { ApkAsset } from '../../types/devnova';

interface BuildResultModalProps {
  apk: ApkAsset | null;
  onClose: () => void;
}

export function BuildResultModal({ apk, onClose }: BuildResultModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!apk?.url) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(apk.url, {
      width: 220,
      margin: 2,
      color: { dark: '#09090B', light: '#FFFFFF' },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [apk]);

  if (!apk) return null;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(apk.url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md dn-glass border rounded-2xl overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--dn-border)]">
          <div>
            <h2 className="text-base font-semibold text-[var(--dn-text)]">APK Ready for Install</h2>
            <p className="text-xs text-[var(--dn-muted)] mt-0.5">
              {apk.releaseName} · {(apk.size / 1048576).toFixed(2)} MB
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-[var(--dn-muted)] hover:text-[var(--dn-text)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 flex flex-col items-center text-center space-y-4">
          {qrDataUrl ? (
            <div className="p-3 bg-white rounded-xl">
              <img src={qrDataUrl} alt={`QR Code for ${apk.name}`} className="w-48 h-48" />
            </div>
          ) : (
            <div className="w-48 h-48 dn-surface-2 rounded-xl flex items-center justify-center text-xs text-[var(--dn-muted)]">
              Generating QR Code...
            </div>
          )}

          <div className="space-y-1">
            <div className="text-sm font-semibold text-[var(--dn-text)] font-mono break-all">
              {apk.name}
            </div>
            <p className="text-xs text-[var(--dn-muted)]">
              Scan this QR code with your Android camera to download and install directly on your device.
            </p>
          </div>

          <div className="w-full flex items-center gap-2 dn-surface-2 border rounded-lg p-2">
            <input
              readOnly
              value={apk.url}
              className="flex-1 bg-transparent text-xs font-mono text-[var(--dn-text)] focus:outline-none truncate"
            />
            <button
              type="button"
              onClick={handleCopy}
              className="px-2.5 py-1.5 rounded dn-glass border text-xs font-medium flex items-center gap-1 shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>

          <div className="w-full grid grid-cols-2 gap-2 pt-1">
            <a
              href={apk.url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 py-2.5 rounded-lg text-xs font-semibold text-white"
              style={{ backgroundColor: 'var(--dn-accent)' }}
            >
              <Download className="w-4 h-4" />
              <span>Download APK</span>
            </a>
            <a
              href={apk.url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 py-2.5 rounded-lg text-xs font-medium dn-surface-2 border text-[var(--dn-text)]"
            >
              <ExternalLink className="w-4 h-4" />
              <span>Open Release</span>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
