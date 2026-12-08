import { useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  Package,
  Download,
  QrCode,
  RefreshCw,
  Upload,
  HardDrive,
  Sparkles,
  Loader2,
  X,
  FileText,
  UploadCloud,
  Tag,
  ChevronDown,
  ChevronUp,
  Crown,
} from 'lucide-react';
import { generatePlayStoreListing } from '../../services/aiAgent';
import type { ApkAsset, ProjectFile } from '../../types/devnova';

interface ApkVaultViewProps {
  apks: ApkAsset[];
  appName: string;
  packageName: string;
  files: ProjectFile[];
  versionName: string;
  versionCode: number;
  autoVersionIncrement: boolean;
  onUpdateWorkflowContent: (path: string, content: string) => void;
  onValidateAndFixYaml: (
    yaml: string,
    targetPath: string
  ) => Promise<{ valid: boolean; issues: string[]; summary: string; fixedYaml: string }>;
  onPushYamlToGitHub: (yaml: string, targetPath: string) => Promise<void>;
  defaultWorkflowYaml: string;
  onRefreshReleases: () => Promise<void>;
  onShowQrModal: (apk: ApkAsset) => void;
  onTokensUsed?: (tokens: number) => void;
  isPro: boolean;
  onRequirePro: (featureName: string) => void;
}

interface ApkBreakdown {
  fileName: string;
  totalBytes: number;
  categories: Array<{ label: string; bytes: number; percent: number }>;
}

interface StoreKitResult {
  apkName: string;
  title: string;
  shortDescription: string;
  longDescription: string;
  privacyPolicyHtml: string;
  featureGraphicSvg: string;
}

export function ApkVaultView({
  apks,
  appName,
  packageName,
  files,
  versionName,
  versionCode,
  autoVersionIncrement,
  onUpdateWorkflowContent,
  onValidateAndFixYaml,
  onPushYamlToGitHub,
  defaultWorkflowYaml,
  onRefreshReleases,
  onShowQrModal,
  onTokensUsed,
  isPro,
  onRequirePro,
}: ApkVaultViewProps) {
  const [refreshing, setRefreshing] = useState(false);
  const [breakdown, setBreakdown] = useState<ApkBreakdown | null>(null);
  const [analyzerError, setAnalyzerError] = useState<string | null>(null);

  const [storeLoadingId, setStoreLoadingId] = useState<number | null>(null);
  const [storeError, setStoreError] = useState<string | null>(null);
  const [storeKit, setStoreKit] = useState<StoreKitResult | null>(null);
  const [yamlPanelOpen, setYamlPanelOpen] = useState(true);
  const [yamlValidating, setYamlValidating] = useState(false);
  const [yamlPushing, setYamlPushing] = useState(false);
  const [yamlStatus, setYamlStatus] = useState<{ ok: boolean; msg: string; issues?: string[] } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const workflowFile = files.find((f) => /^\.github\/workflows\/.+\.ya?ml$/i.test(f.path));
  const workflowPath = workflowFile?.path || '.github/workflows/build-apk.yml';
  const workflowText = workflowFile?.content || defaultWorkflowYaml;

  const handleAnalyzeLocalApk = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAnalyzerError(null);
    try {
      const zip = await JSZip.loadAsync(file);
      const buckets: Record<string, number> = {
        'DEX Bytecode (classes*.dex)': 0,
        'Native Libraries (lib/)': 0,
        'Resources & UI (res/ + resources.arsc)': 0,
        'Assets & Fonts (assets/)': 0,
        'Other / Signing (META-INF)': 0,
      };
      let total = 0;

      for (const [name, entry] of Object.entries(zip.files)) {
        if (entry.dir) continue;
        const data = await entry.async('uint8array');
        const len = data.byteLength;
        total += len;
        if (/\.dex$/i.test(name)) buckets['DEX Bytecode (classes*.dex)'] += len;
        else if (name.startsWith('lib/')) buckets['Native Libraries (lib/)'] += len;
        else if (name.startsWith('res/') || name === 'resources.arsc')
          buckets['Resources & UI (res/ + resources.arsc)'] += len;
        else if (name.startsWith('assets/')) buckets['Assets & Fonts (assets/)'] += len;
        else buckets['Other / Signing (META-INF)'] += len;
      }

      const denom = total || 1;
      setBreakdown({
        fileName: file.name,
        totalBytes: file.size,
        categories: Object.entries(buckets).map(([label, bytes]) => ({
          label,
          bytes,
          percent: Math.round((bytes / denom) * 100),
        })),
      });
    } catch (err) {
      setAnalyzerError(err instanceof Error ? err.message : 'Unable to inspect APK archive.');
    } finally {
      e.target.value = '';
    }
  };

  const handleGenerateStoreKit = async (apk: ApkAsset) => {
    if (!isPro) {
      onRequirePro('Play Store Release Kit');
      return;
    }
    setStoreLoadingId(apk.id);
    setStoreError(null);
    try {
      const res = await generatePlayStoreListing({
        appName,
        packageName,
        apkName: apk.name,
        files,
      });
      if (res.tokensUsed && onTokensUsed) onTokensUsed(res.tokensUsed);
      setStoreKit({
        apkName: apk.name,
        title: res.title,
        shortDescription: res.shortDescription,
        longDescription: res.longDescription,
        privacyPolicyHtml: res.privacyPolicyHtml,
        featureGraphicSvg: res.featureGraphicSvg,
      });
    } catch (err) {
      setStoreError(err instanceof Error ? err.message : 'Failed to generate Play Store listing.');
    } finally {
      setStoreLoadingId(null);
    }
  };

  const downloadBlob = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 lg:p-8 max-w-6xl mx-auto w-full space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--dn-border)] pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--dn-text)]">
            APK, AAB & Play Store Vault
          </h1>
          <p className="text-sm text-[var(--dn-muted)] mt-1">
            Release downloads, QR device install, APK size analyzer, and AI Play Store release kit.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium dn-surface-2 border text-[var(--dn-text)]"
          >
            <Upload className="w-3.5 h-3.5" style={{ color: 'var(--dn-accent)' }} />
            <span>Analyze Local APK</span>
          </button>
          <button
            type="button"
            onClick={async () => {
              setRefreshing(true);
              try {
                await onRefreshReleases();
              } finally {
                setRefreshing(false);
              }
            }}
            disabled={refreshing}
            className="flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold text-white"
            style={{ backgroundColor: 'var(--dn-accent)' }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Fetch Releases</span>
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".apk,.aab,.zip"
            onChange={handleAnalyzeLocalApk}
            className="hidden"
          />
        </div>
      </div>

      {storeError && (
        <div className="p-3 rounded-lg bg-red-950/30 border border-red-800/50 text-xs text-red-300">
          {storeError}
        </div>
      )}

      {/* APK Size Analyzer */}
      {(breakdown || analyzerError) && (
        <div className="p-5 rounded-xl dn-glass border space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <HardDrive className="w-4 h-4" style={{ color: 'var(--dn-accent)' }} />
              <h2 className="text-sm font-semibold text-[var(--dn-text)]">
                APK Size Analyzer {breakdown ? `— ${breakdown.fileName}` : ''}
              </h2>
            </div>
            {breakdown && (
              <span className="text-xs font-mono tabular-nums text-[var(--dn-muted)]">
                {(breakdown.totalBytes / 1048576).toFixed(2)} MB compressed
              </span>
            )}
          </div>
          {analyzerError ? (
            <div className="text-xs text-red-400">{analyzerError}</div>
          ) : (
            breakdown && (
              <div className="space-y-2.5">
                {breakdown.categories.map((cat) => (
                  <div key={cat.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[var(--dn-text)]">{cat.label}</span>
                      <span className="font-mono tabular-nums text-[var(--dn-muted)]">
                        {(cat.bytes / 1048576).toFixed(2)} MB ({cat.percent}%)
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                      <div
                        className="h-full"
                        style={{ width: `${cat.percent}%`, backgroundColor: 'var(--dn-accent)' }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )
          )}
        </div>
      )}

      {/* GitHub Actions .yml Workflow & Smart App Version Card */}
      <div className="p-5 rounded-xl dn-glass border space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setYamlPanelOpen((v) => !v)}
            className="flex items-center gap-2 text-left"
          >
            <Tag className="w-4 h-4" style={{ color: 'var(--dn-accent)' }} />
            <div>
              <div className="text-sm font-semibold text-[var(--dn-text)] flex items-center gap-2">
                <span>GitHub Actions Workflow & App Version</span>
                <span className="font-mono text-[11px] px-2 py-0.5 rounded dn-surface-2 border text-[var(--dn-text)]">
                  v{versionName} ({versionCode})
                </span>
                <span
                  className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                    autoVersionIncrement
                      ? 'bg-emerald-950/40 border-emerald-700/40 text-emerald-300'
                      : 'dn-surface-2 text-[var(--dn-muted)]'
                  }`}
                >
                  {autoVersionIncrement ? 'Auto-Increment ON' : 'Manual Version'}
                </span>
              </div>
              <div className="text-xs text-[var(--dn-muted)] font-mono">{workflowPath}</div>
            </div>
            {yamlPanelOpen ? (
              <ChevronUp className="w-4 h-4 text-[var(--dn-muted)] ml-1" />
            ) : (
              <ChevronDown className="w-4 h-4 text-[var(--dn-muted)] ml-1" />
            )}
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={yamlValidating || yamlPushing}
              onClick={async () => {
                setYamlValidating(true);
                setYamlStatus(null);
                try {
                  const res = await onValidateAndFixYaml(workflowText, workflowPath);
                  setYamlStatus({
                    ok: true,
                    msg: res.summary || 'YAML validated & Secrets synced.',
                    issues: res.issues,
                  });
                } catch (err) {
                  setYamlStatus({
                    ok: false,
                    msg: err instanceof Error ? err.message : 'YAML validation failed.',
                  });
                } finally {
                  setYamlValidating(false);
                }
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold dn-surface-2 border text-cyan-300 hover:opacity-90 disabled:opacity-50"
            >
              {yamlValidating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>{yamlValidating ? 'Validating...' : 'AI Validate & Fix YAML'}</span>
            </button>

            <button
              type="button"
              disabled={yamlValidating || yamlPushing}
              onClick={async () => {
                setYamlPushing(true);
                setYamlStatus(null);
                try {
                  await onPushYamlToGitHub(workflowText, workflowPath);
                  setYamlStatus({
                    ok: true,
                    msg: `Committed & pushed ${workflowPath} directly to GitHub.`,
                  });
                } catch (err) {
                  setYamlStatus({
                    ok: false,
                    msg: err instanceof Error ? err.message : 'Failed to push YAML.',
                  });
                } finally {
                  setYamlPushing(false);
                }
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50"
            >
              {yamlPushing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <UploadCloud className="w-3.5 h-3.5" />
              )}
              <span>{yamlPushing ? 'Pushing...' : 'Save & Push YAML to GitHub'}</span>
            </button>
          </div>
        </div>

        {yamlStatus && (
          <div
            className={`p-3 rounded-lg border text-xs space-y-1 ${
              yamlStatus.ok
                ? 'bg-emerald-950/30 border-emerald-700/40 text-emerald-300'
                : 'bg-red-950/30 border-red-700/40 text-red-300'
            }`}
          >
            <div className="font-semibold">{yamlStatus.msg}</div>
            {yamlStatus.issues && yamlStatus.issues.length > 0 && (
              <ul className="list-disc pl-4 text-[11px] opacity-90 space-y-0.5">
                {yamlStatus.issues.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {yamlPanelOpen && (
          <textarea
            value={workflowText}
            onChange={(e) => onUpdateWorkflowContent(workflowPath, e.target.value)}
            spellCheck={false}
            className="w-full h-64 p-3.5 rounded-xl dn-surface-2 border text-xs font-mono leading-5 text-[var(--dn-text)] focus:outline-none"
          />
        )}
      </div>

      {/* Released APKs Table */}
      <div className="rounded-xl dn-glass border overflow-hidden">
        {apks.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <Package className="w-8 h-8 text-[var(--dn-muted)] opacity-50 mx-auto" />
            <div className="text-sm font-medium text-[var(--dn-text)]">
              No APK or AAB Releases Found
            </div>
            <p className="text-xs text-[var(--dn-muted)] max-w-md mx-auto">
              Trigger a build from AI Studio using Build APK, or click Fetch Releases once connected.
            </p>
            <button
              type="button"
              onClick={() =>
                handleGenerateStoreKit({
                  id: 0,
                  name: `${appName.toLowerCase().replace(/\s+/g, '-')}-release.aab`,
                  url: '',
                  size: 0,
                  tag: 'v1.0.0',
                  releaseName: 'Draft Release',
                  createdAt: new Date().toISOString(),
                  downloadCount: 0,
                })
              }
              disabled={storeLoadingId !== null}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg dn-surface-2 border text-xs font-semibold hover:opacity-90"
            >
              {storeLoadingId === 0 ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--dn-accent)' }} />
              )}
              <span>Generate Play Store Kit from Workspace</span>
              {!isPro && (
                <span className="ml-1 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded dn-premium-pill text-white text-[9px] font-bold">
                  <Crown className="w-2.5 h-2.5" />
                  PRO
                </span>
              )}
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--dn-border)] text-[11px] font-medium text-[var(--dn-muted)] dn-surface-2">
                  <th className="py-3 px-4">Artifact</th>
                  <th className="py-3 px-4">Release Tag</th>
                  <th className="py-3 px-4 text-right">Size</th>
                  <th className="py-3 px-4 text-right">Downloads</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--dn-border)] text-xs">
                {apks.map((apk) => (
                  <tr key={apk.id} className="hover:bg-white/[0.02] transition-colors">
                    <td className="py-3 px-4 font-mono text-[var(--dn-text)]">{apk.name}</td>
                    <td className="py-3 px-4 text-[var(--dn-muted)]">{apk.releaseName}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[var(--dn-text)]">
                      {(apk.size / 1048576).toFixed(2)} MB
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[var(--dn-muted)]">
                      {apk.downloadCount}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleGenerateStoreKit(apk)}
                          disabled={storeLoadingId === apk.id}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded dn-surface-2 border text-[var(--dn-text)]"
                        >
                          {storeLoadingId === apk.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                          )}
                          <span>Store Kit</span>
                          {!isPro && (
                            <span className="px-1 py-0.5 rounded dn-premium-pill text-white text-[8px] font-bold">
                              PRO
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onShowQrModal(apk)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded dn-surface-2 border text-[var(--dn-text)]"
                        >
                          <QrCode className="w-3.5 h-3.5" style={{ color: 'var(--dn-accent)' }} />
                          <span>QR</span>
                        </button>
                        <a
                          href={apk.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-white font-medium"
                          style={{ backgroundColor: 'var(--dn-accent)' }}
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Download</span>
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Play Store Release Kit Output Modal / Drawer */}
      {storeKit && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-3xl dn-glass border rounded-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-4 border-b border-[var(--dn-border)] flex items-center justify-between shrink-0">
              <div>
                <h2 className="text-base font-semibold text-[var(--dn-text)]">
                  Play Store Release Kit — {storeKit.apkName}
                </h2>
                <p className="text-xs text-[var(--dn-muted)]">
                  ASO Title, Descriptions, Privacy Policy HTML & Promo Feature Graphic
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStoreKit(null)}
                className="p-1 text-[var(--dn-muted)] hover:text-[var(--dn-text)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="p-3 rounded-lg dn-surface-2 border">
                  <div className="text-[11px] text-[var(--dn-muted)]">ASO Play Store Title</div>
                  <div className="font-semibold text-sm mt-1">{storeKit.title}</div>
                </div>
                <div className="p-3 rounded-lg dn-surface-2 border">
                  <div className="text-[11px] text-[var(--dn-muted)]">Short Description</div>
                  <div className="mt-1">{storeKit.shortDescription}</div>
                </div>
              </div>

              <div className="p-3 rounded-lg dn-surface-2 border space-y-1">
                <div className="text-[11px] text-[var(--dn-muted)]">Full Play Store Description</div>
                <div className="whitespace-pre-wrap leading-relaxed">{storeKit.longDescription}</div>
              </div>

              {storeKit.featureGraphicSvg && (
                <div className="p-3 rounded-lg dn-surface-2 border space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-[var(--dn-muted)]">
                      1024×500 Promo Feature Graphic
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        downloadBlob(storeKit.featureGraphicSvg, 'feature-graphic.svg', 'image/svg+xml')
                      }
                      className="flex items-center gap-1 font-medium"
                      style={{ color: 'var(--dn-accent)' }}
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download SVG</span>
                    </button>
                  </div>
                  <img
                    alt="Play Store Feature Graphic"
                    src={`data:image/svg+xml;utf8,${encodeURIComponent(storeKit.featureGraphicSvg)}`}
                    className="w-full rounded-lg border border-[var(--dn-border)] max-h-56 object-contain bg-black"
                  />
                </div>
              )}

              <div className="flex items-center justify-between p-3 rounded-lg dn-surface-2 border">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-emerald-400" />
                  <span>Generated Play Store Privacy Policy (privacy-policy.html)</span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    downloadBlob(storeKit.privacyPolicyHtml, 'privacy-policy.html', 'text/html')
                  }
                  className="px-3 py-1.5 rounded-lg text-white font-semibold"
                  style={{ backgroundColor: 'var(--dn-accent)' }}
                >
                  Download HTML
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
