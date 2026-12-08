import { useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  FileCode2,
  FolderOpen,
  Upload,
  Download,
  Sparkles,
  History,
  Plus,
  Trash2,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  Loader2,
  PackageCheck,
} from 'lucide-react';
import type {
  AppSettings,
  BackupSnapshot,
  BuilderFramework,
  ProjectFile,
  StagedChange,
} from '../../types/devnova';

interface LeftExplorerPaneProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  framework: BuilderFramework;
  onSelectFramework: (fw: BuilderFramework) => void;
  files: ProjectFile[];
  stagedChanges: StagedChange[];
  activeFilePath: string | null;
  onSelectFile: (path: string) => void;
  onCreateFile: (path: string) => void;
  onDeleteFile: (path: string) => void;
  onImportFiles: (imported: Array<{ path: string; content: string }>) => void;
  onRunQualityAction: (
    mode: 'planner' | 'tests' | 'bugs' | 'security' | 'docs' | 'upgrade'
  ) => Promise<{ report: string; checklist: string[]; changesCount: number }>;
  settings: AppSettings;
  onUpdateProjectPackaging: (appName: string, packageName: string, iconColor: string, splashBg: string) => void;
  backups: BackupSnapshot[];
  onRestoreBackup: (backup: BackupSnapshot) => Promise<void>;
  commits: Array<{ sha: string; message: string; author: string; date: string }>;
  onRollbackCommit: (sha: string) => Promise<void>;
  versionName: string;
  versionCode: number;
  versionTargetFile: string | null;
  onUpdateAppVersion: (nextName: string, nextCode: number) => void;
}

function detectSmartTag(path: string): { label: string; colorClass: string } | null {
  if (/AndroidManifest\.xml$/i.test(path)) return { label: 'Manifest', colorClass: 'text-amber-400' };
  if (/build\.gradle(\.kts)?$|pubspec\.yaml$/i.test(path))
    return { label: 'Config', colorClass: 'text-emerald-400' };
  if (/^\.github\/workflows\/.+\.ya?ml$/i.test(path))
    return { label: 'Workflow', colorClass: 'text-indigo-400' };
  if (/\.(kt|dart|tsx|jsx|html)$/i.test(path) && /(Screen|Activity|App|main|index)/i.test(path))
    return { label: 'UI', colorClass: 'text-cyan-400' };
  return null;
}

export function LeftExplorerPane({
  collapsed,
  onToggleCollapse,
  framework,
  onSelectFramework,
  files,
  stagedChanges,
  activeFilePath,
  onSelectFile,
  onCreateFile,
  onDeleteFile,
  onImportFiles,
  onRunQualityAction,
  settings,
  onUpdateProjectPackaging,
  backups,
  onRestoreBackup,
  commits,
  onRollbackCommit,
  versionName,
  versionCode,
  versionTargetFile,
  onUpdateAppVersion,
}: LeftExplorerPaneProps) {
  const [subPanel, setSubPanel] = useState<'files' | 'ai-suite' | 'packaging' | 'history'>('files');
  const [newFilePath, setNewFilePath] = useState('');
  const [creating, setCreating] = useState(false);

  const [suiteLoading, setSuiteLoading] = useState<string | null>(null);
  const [suiteReport, setSuiteReport] = useState<{
    report: string;
    checklist: string[];
    changesCount: number;
  } | null>(null);
  const [suiteError, setSuiteError] = useState<string | null>(null);

  const [pkgAppName, setPkgAppName] = useState(settings.appName);
  const [pkgId, setPkgId] = useState(settings.packageName);
  const [pkgIconColor, setPkgIconColor] = useState(settings.iconColor);
  const [pkgSplashBg, setPkgSplashBg] = useState(settings.splashBgColor);

  const [rollingBack, setRollingBack] = useState<string | null>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);

  if (collapsed) {
    return (
      <div className="w-10 shrink-0 dn-glass border-r flex flex-col items-center py-3 gap-3">
        <button
          type="button"
          onClick={onToggleCollapse}
          title="Expand Explorer"
          className="p-1.5 rounded text-[var(--dn-muted)] hover:text-[var(--dn-text)]"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
        <FolderOpen className="w-4 h-4 text-[var(--dn-muted)]" />
      </div>
    );
  }

  const handleZipUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const zip = await JSZip.loadAsync(file);
      const entries = Object.entries(zip.files).filter(([, entry]) => !entry.dir);
      const imported: Array<{ path: string; content: string }> = [];
      for (const [rawPath, entry] of entries) {
        if (/(^|\/)(\.git|node_modules|build)\//i.test(rawPath)) continue;
        if (/\.(png|jpe?g|webp|gif|jar|apk|aab|zip|so|ttf|otf)$/i.test(rawPath)) continue;
        const text = await entry.async('string');
        if (text.includes('\u0000') || text.length > 250000) continue;
        imported.push({ path: rawPath, content: text });
      }
      if (imported.length > 0) onImportFiles(imported);
    } finally {
      e.target.value = '';
    }
  };

  const handleZipDownload = async () => {
    const zip = new JSZip();
    for (const f of files) zip.file(f.path, f.content);
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(pkgAppName || 'devnova-project').toLowerCase().replace(/\s+/g, '-')}.zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const triggerSuiteTool = async (
    mode: 'planner' | 'tests' | 'bugs' | 'security' | 'docs' | 'upgrade'
  ) => {
    setSuiteLoading(mode);
    setSuiteError(null);
    try {
      const res = await onRunQualityAction(mode);
      setSuiteReport(res);
    } catch (err) {
      setSuiteError(err instanceof Error ? err.message : 'AI Suite action failed.');
    } finally {
      setSuiteLoading(null);
    }
  };

  return (
    <aside className="w-full lg:w-72 shrink-0 dn-glass border-r flex flex-col min-h-0 h-full">
      {/* Header + Framework Switcher */}
      <div className="px-3 py-2 border-b border-[var(--dn-border)] space-y-2 shrink-0">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-[var(--dn-text)]">Workspace & AI Suite</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setSubPanel('files');
                setCreating((v) => !v);
              }}
              title="New File"
              className="p-1 rounded text-[var(--dn-muted)] hover:text-[var(--dn-text)]"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onToggleCollapse}
              title="Collapse Explorer"
              className="hidden lg:inline-flex p-1 rounded text-[var(--dn-muted)] hover:text-[var(--dn-text)]"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <select
          aria-label="Project Builder Framework"
          value={framework}
          onChange={(e) => onSelectFramework(e.target.value as BuilderFramework)}
          className="w-full dn-surface-2 border rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--dn-text)] focus:outline-none"
        >
          <option value="android-compose" className="bg-[#12131A] text-white">
            Android APK / AAB (Kotlin Compose)
          </option>
          <option value="flutter" className="bg-[#12131A] text-white">
            Flutter Mobile App (Dart)
          </option>
          <option value="react-web" className="bg-[#12131A] text-white">
            React Web + Capacitor APK
          </option>
          <option value="html5" className="bg-[#12131A] text-white">
            HTML5 Web Project
          </option>
        </select>
      </div>

      {/* Compact Tools Strip */}
      <div className="grid grid-cols-5 border-b border-[var(--dn-border)] shrink-0">
        <button
          type="button"
          onClick={() => zipInputRef.current?.click()}
          title="Import Project ZIP"
          className="flex flex-col items-center justify-center py-2 text-[10px] text-[var(--dn-muted)] hover:text-[var(--dn-text)] border-r border-[var(--dn-border)] gap-1"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>ZIP Up</span>
        </button>
        <button
          type="button"
          onClick={handleZipDownload}
          title="Export Project ZIP"
          className="flex flex-col items-center justify-center py-2 text-[10px] text-[var(--dn-muted)] hover:text-[var(--dn-text)] border-r border-[var(--dn-border)] gap-1"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export</span>
        </button>
        <button
          type="button"
          onClick={() => setSubPanel(subPanel === 'ai-suite' ? 'files' : 'ai-suite')}
          title="Autonomous AI Quality Suite"
          className={`flex flex-col items-center justify-center py-2 text-[10px] border-r border-[var(--dn-border)] gap-1 ${
            subPanel === 'ai-suite' ? 'dn-surface-2 text-[var(--dn-text)]' : 'text-[var(--dn-muted)] hover:text-[var(--dn-text)]'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--dn-accent)' }} />
          <span>AI Suite</span>
        </button>
        <button
          type="button"
          onClick={() => setSubPanel(subPanel === 'packaging' ? 'files' : 'packaging')}
          title="App Branding & Packaging"
          className={`flex flex-col items-center justify-center py-2 text-[10px] border-r border-[var(--dn-border)] gap-1 ${
            subPanel === 'packaging' ? 'dn-surface-2 text-[var(--dn-text)]' : 'text-[var(--dn-muted)] hover:text-[var(--dn-text)]'
          }`}
        >
          <PackageCheck className="w-3.5 h-3.5" />
          <span>Brand</span>
        </button>
        <button
          type="button"
          onClick={() => setSubPanel(subPanel === 'history' ? 'files' : 'history')}
          title="Snapshots & Rollback"
          className={`flex flex-col items-center justify-center py-2 text-[10px] gap-1 ${
            subPanel === 'history' ? 'dn-surface-2 text-[var(--dn-text)]' : 'text-[var(--dn-muted)] hover:text-[var(--dn-text)]'
          }`}
        >
          <History className="w-3.5 h-3.5" />
          <span>History</span>
        </button>
        <input ref={zipInputRef} type="file" accept=".zip" onChange={handleZipUpload} className="hidden" />
      </div>

      {subPanel !== 'files' && (
        <div className="px-3 py-2 border-b border-[var(--dn-border)] dn-surface-2 flex items-center justify-between text-xs shrink-0">
          <span className="font-medium">
            {subPanel === 'ai-suite'
              ? 'Autonomous AI Quality Suite'
              : subPanel === 'packaging'
              ? 'Branding & Packaging'
              : 'Snapshots & Rollback'}
          </span>
          <button
            type="button"
            onClick={() => setSubPanel('files')}
            className="text-xs font-medium hover:underline"
            style={{ color: 'var(--dn-accent)' }}
          >
            Files
          </button>
        </div>
      )}

      {creating && subPanel === 'files' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!newFilePath.trim()) return;
            onCreateFile(newFilePath.trim());
            setNewFilePath('');
            setCreating(false);
          }}
          className="p-2 border-b border-[var(--dn-border)] flex gap-1.5 shrink-0"
        >
          <input
            type="text"
            value={newFilePath}
            onChange={(e) => setNewFilePath(e.target.value)}
            placeholder="app/src/Screen.kt"
            className="flex-1 dn-surface-2 border rounded px-2 py-1 text-xs font-mono focus:outline-none"
            autoFocus
          />
          <button
            type="submit"
            className="px-2.5 py-1 rounded text-white text-xs font-medium shrink-0"
            style={{ backgroundColor: 'var(--dn-accent)' }}
          >
            Add
          </button>
        </form>
      )}

      {/* Pane Content */}
      <div className="flex-1 overflow-y-auto min-h-0 p-2">
        {subPanel === 'files' && (
          <div className="space-y-0.5">
            {files.map((file) => {
              const isActive = file.path === activeFilePath;
              const staged = stagedChanges.find((s) => s.path === file.path);
              const modified = file.content !== file.originalContent;
              const smart = detectSmartTag(file.path);
              return (
                <div
                  key={file.path}
                  onClick={() => onSelectFile(file.path)}
                  className={`group flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-xs cursor-pointer transition-colors ${
                    isActive
                      ? 'dn-surface-2 text-[var(--dn-text)] font-medium'
                      : 'text-[var(--dn-muted)] hover:text-[var(--dn-text)]'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-70" />
                    <span className="truncate font-mono text-[12px]" title={file.path}>
                      {file.path}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {smart && <span className={`text-[10px] font-medium ${smart.colorClass}`}>{smart.label}</span>}
                    {(modified || staged) && (
                      <span className="text-[10px] font-mono text-amber-400">
                        {staged ? 'Staged' : 'Mod'}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteFile(file.path);
                      }}
                      title="Delete file"
                      className="opacity-0 group-hover:opacity-100 p-0.5 hover:text-red-400"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {subPanel === 'ai-suite' && (
          <div className="p-1.5 space-y-3">
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ['planner', 'AI Planner'],
                  ['tests', 'Test Gen'],
                  ['bugs', 'Bug Detector'],
                  ['security', 'Security Scan'],
                  ['docs', 'Docs Gen'],
                  ['upgrade', 'App Upgrade'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  disabled={suiteLoading !== null}
                  onClick={() => triggerSuiteTool(mode)}
                  className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg dn-surface-2 border text-[11px] font-medium hover:opacity-90 disabled:opacity-50"
                >
                  {suiteLoading === mode && <Loader2 className="w-3 h-3 animate-spin" />}
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {suiteError && (
              <div className="p-2.5 rounded-lg bg-red-950/40 border border-red-800/50 text-xs text-red-300">
                {suiteError}
              </div>
            )}

            {suiteReport && (
              <div className="p-3 rounded-lg dn-surface-2 border space-y-2 text-xs">
                <div className="font-semibold text-[var(--dn-text)]">
                  Report ({suiteReport.changesCount} file(s) staged in Diff)
                </div>
                <p className="text-[var(--dn-muted)] leading-relaxed">{suiteReport.report}</p>
                {suiteReport.checklist.length > 0 && (
                  <ul className="space-y-1 pt-1 border-t border-[var(--dn-border)] text-[11px] text-[var(--dn-muted)]">
                    {suiteReport.checklist.map((item, idx) => (
                      <li key={idx}>• {item}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}

        {subPanel === 'packaging' && (
          <div className="p-2 space-y-3 text-xs">
            <div>
              <label className="block text-[var(--dn-muted)] mb-1">App Display Name</label>
              <input
                type="text"
                value={pkgAppName}
                onChange={(e) => setPkgAppName(e.target.value)}
                className="w-full dn-surface-2 border rounded-lg px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-[var(--dn-muted)] mb-1">Package ID</label>
              <input
                type="text"
                value={pkgId}
                onChange={(e) => setPkgId(e.target.value)}
                className="w-full dn-surface-2 border rounded-lg px-2.5 py-1.5 text-xs font-mono"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[var(--dn-muted)] mb-1">Icon Color</label>
                <input
                  type="color"
                  value={pkgIconColor}
                  onChange={(e) => setPkgIconColor(e.target.value)}
                  className="w-full h-8 rounded cursor-pointer"
                />
              </div>
              <div>
                <label className="block text-[var(--dn-muted)] mb-1">Splash BG</label>
                <input
                  type="color"
                  value={pkgSplashBg}
                  onChange={(e) => setPkgSplashBg(e.target.value)}
                  className="w-full h-8 rounded cursor-pointer"
                />
              </div>
            </div>
            <div className="pt-2 border-t border-[var(--dn-border)] space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[var(--dn-text)]">App Version Manager</span>
                {versionTargetFile && (
                  <span className="text-[10px] font-mono text-emerald-400 truncate max-w-[130px]">
                    {versionTargetFile}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-[var(--dn-muted)] mb-1">Version Name</label>
                  <input
                    type="text"
                    value={versionName}
                    onChange={(e) => onUpdateAppVersion(e.target.value, versionCode)}
                    placeholder="1.0.0"
                    className="w-full dn-surface-2 border rounded-lg px-2.5 py-1.5 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--dn-muted)] mb-1">Version Code</label>
                  <input
                    type="number"
                    min={1}
                    value={versionCode}
                    onChange={(e) => onUpdateAppVersion(versionName, Number(e.target.value) || 1)}
                    className="w-full dn-surface-2 border rounded-lg px-2.5 py-1.5 text-xs font-mono tabular-nums"
                  />
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onUpdateProjectPackaging(pkgAppName, pkgId, pkgIconColor, pkgSplashBg)}
              className="w-full py-2 rounded-lg text-white font-semibold"
              style={{ backgroundColor: 'var(--dn-accent)' }}
            >
              Stage Icon, Splash & Gradle Package
            </button>
          </div>
        )}

        {subPanel === 'history' && (
          <div className="p-1.5 space-y-3">
            <div className="text-[11px] font-semibold text-[var(--dn-muted)]">Project Snapshots</div>
            {backups.length === 0 ? (
              <div className="text-xs text-[var(--dn-muted)]">No snapshots captured yet.</div>
            ) : (
              backups.map((b) => (
                <div key={b.id} className="p-2.5 rounded-lg dn-surface-2 border space-y-1.5">
                  <div className="flex justify-between text-[11px] text-[var(--dn-muted)] tabular-nums">
                    <span>{new Date(b.timestamp).toLocaleTimeString()}</span>
                    <span className="font-mono">{b.files.length} files</span>
                  </div>
                  <div className="text-xs truncate">{b.message}</div>
                  <button
                    type="button"
                    disabled={rollingBack === b.id}
                    onClick={async () => {
                      setRollingBack(b.id);
                      try {
                        await onRestoreBackup(b);
                      } finally {
                        setRollingBack(null);
                      }
                    }}
                    className="flex items-center gap-1 text-xs font-medium"
                    style={{ color: 'var(--dn-accent)' }}
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>{rollingBack === b.id ? 'Restoring...' : 'Restore Snapshot'}</span>
                  </button>
                </div>
              ))
            )}
            {commits.length > 0 && (
              <div className="pt-2 border-t border-[var(--dn-border)] space-y-1.5">
                <div className="text-[11px] font-semibold text-[var(--dn-muted)]">GitHub Commits</div>
                {commits.slice(0, 6).map((c) => (
                  <div key={c.sha} className="p-2 rounded-lg dn-surface-2 border space-y-1">
                    <div className="text-[11px] font-mono" style={{ color: 'var(--dn-accent)' }}>
                      {c.sha.slice(0, 7)}
                    </div>
                    <div className="text-xs truncate">{c.message}</div>
                    <button
                      type="button"
                      onClick={() => onRollbackCommit(c.sha)}
                      className="text-[11px] text-[var(--dn-muted)] hover:text-[var(--dn-text)]"
                    >
                      Rollback SHA
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
