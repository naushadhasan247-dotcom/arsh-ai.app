import { useMemo, useState } from 'react';
import {
  X,
  Check,
  XCircle,
  GitCommitHorizontal,
  Terminal as TerminalIcon,
  ScrollText,
  ChevronUp,
  ChevronDown,
  FileDiff,
  Sliders,
  Code2,
  Loader2,
  LayoutGrid,
  ArrowUp,
  ArrowDown,
  Trash2,
  Plus,
  Bug,
  Sparkles,
  Wrench,
  UploadCloud,
  Tag,
} from 'lucide-react';
import {
  generateBuildApkYml,
  parseWorkflowVisualConfig,
} from '../../services/workflowTemplate';
import type {
  BottomDrawerTab,
  BuilderFramework,
  CenterTab,
  DoctorFinding,
  ProjectFile,
  StagedChange,
  TerminalEntry,
  WorkflowVisualConfig,
} from '../../types/devnova';

interface CenterEditorPaneProps {
  framework: BuilderFramework;
  files: ProjectFile[];
  openTabs: string[];
  activeFilePath: string | null;
  centerTab: CenterTab;
  onSelectCenterTab: (tab: CenterTab) => void;
  onSelectTab: (path: string) => void;
  onCloseTab: (path: string) => void;
  onUpdateFileContent: (path: string, content: string) => void;
  onApplyVisualUiHtml: (html: string, summaryCode: string) => void;
  stagedChanges: StagedChange[];
  onAcceptChange: (path: string) => void;
  onRejectChange: (path: string) => void;
  onAcceptAllChanges: () => void;
  onPushToGitHub: () => Promise<void>;
  isPushing: boolean;
  bottomDrawerOpen: boolean;
  onToggleBottomDrawer: () => void;
  bottomDrawerTab: BottomDrawerTab;
  onSelectBottomDrawerTab: (tab: BottomDrawerTab) => void;
  terminalEntries: TerminalEntry[];
  onRunTerminalCommand: (cmd: string) => void;
  buildLogs: string;
  onScanAndFixBugs: () => Promise<void>;
  isScanningBugs: boolean;
  diagnosticsSummary: string;
  diagnosticsFindings: DoctorFinding[];
  diagnosticsFixesCount: number;
  onAutoFixAllBugs: () => void;
  onOpenDiffForBugFixes: () => void;
  onValidateAndFixYaml: (
    yaml: string,
    targetPath: string
  ) => Promise<{ valid: boolean; issues: string[]; summary: string; fixedYaml: string }>;
  onPushYamlToGitHub: (yaml: string, targetPath: string) => Promise<void>;
  versionName: string;
  versionCode: number;
  versionTargetFile: string | null;
  onUpdateAppVersion: (nextName: string, nextCode: number) => void;
}

interface VisualUiBlock {
  id: string;
  kind: 'appbar' | 'hero' | 'stats' | 'input' | 'button' | 'admob' | 'bottomnav';
  title: string;
  subtitle: string;
}

const BLOCK_PALETTE: Array<Omit<VisualUiBlock, 'id'>> = [
  { kind: 'appbar', title: 'Top App Bar', subtitle: 'Navigation header + profile icon' },
  { kind: 'hero', title: 'Feature Card', subtitle: 'Elevated card with title & caption' },
  { kind: 'stats', title: 'KPI Metric Row', subtitle: '2-column tabular figures block' },
  { kind: 'input', title: 'Form Input Field', subtitle: 'Text / email input with label' },
  { kind: 'button', title: 'Primary CTA Button', subtitle: 'Full-width action button' },
  { kind: 'admob', title: 'AdMob Banner Slot', subtitle: 'Monetization adaptive banner' },
  { kind: 'bottomnav', title: 'Bottom Navigation', subtitle: '3-tab mobile navigation bar' },
];

function compileVisualBlocksToHtml(blocks: VisualUiBlock[]): string {
  const body = blocks
    .map((b) => {
      switch (b.kind) {
        case 'appbar':
          return `<div style="display:flex;justify-content:space-between;align-items:center;padding:12px 16px;border-bottom:1px solid rgba(255,255,255,.08);font-weight:700">${b.title}<span style="font-size:12px;color:#06B6D4">Pro</span></div>`;
        case 'hero':
          return `<div style="margin:12px 16px;padding:16px;border-radius:14px;background:#141620;border:1px solid rgba(139,92,246,.3)"><div style="font-weight:600;font-size:15px">${b.title}</div><div style="font-size:12px;color:#A1A1AA;margin-top:4px">${b.subtitle}</div></div>`;
        case 'stats':
          return `<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:12px 16px"><div style="padding:12px;border-radius:12px;background:#141620;border:1px solid rgba(255,255,255,.08)"><div style="font-size:11px;color:#A1A1AA">${b.title}</div><div style="font-size:20px;font-weight:700;margin-top:4px">1,420</div></div><div style="padding:12px;border-radius:12px;background:#141620;border:1px solid rgba(255,255,255,.08)"><div style="font-size:11px;color:#A1A1AA">Growth</div><div style="font-size:20px;font-weight:700;color:#10B981;margin-top:4px">+24%</div></div></div>`;
        case 'input':
          return `<div style="margin:10px 16px"><label style="display:block;font-size:11px;color:#A1A1AA;margin-bottom:4px">${b.title}</label><input placeholder="${b.subtitle}" style="width:100%;box-sizing:border-box;padding:10px 12px;border-radius:10px;background:#141620;border:1px solid rgba(255,255,255,.12);color:#fff"/></div>`;
        case 'button':
          return `<div style="margin:12px 16px"><button style="width:100%;padding:12px;border-radius:10px;border:0;background:#8B5CF6;color:#fff;font-weight:600;cursor:pointer">${b.title}</button></div>`;
        case 'admob':
          return `<div style="margin:12px 16px;padding:10px;border-radius:8px;border:1px dashed rgba(255,255,255,.2);text-align:center;font-size:11px;color:#A1A1AA">AdMob Banner (${b.title})</div>`;
        case 'bottomnav':
          return `<div style="margin-top:20px;padding:12px 16px;border-top:1px solid rgba(255,255,255,.08);display:flex;justify-content:space-around;font-size:12px;color:#A1A1AA"><span style="color:#8B5CF6;font-weight:600">Home</span><span>Explore</span><span>Profile</span></div>`;
      }
    })
    .join('');

  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#09090B;color:#F4F4F5;font-family:system-ui,sans-serif;min-height:100vh">${body}</body></html>`;
}

interface DiffLine {
  type: 'add' | 'del' | 'ctx';
  text: string;
}

function computeLineDiff(beforeText: string, afterText: string): DiffLine[] {
  const a = beforeText.split('\n');
  const b = afterText.split('\n');
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const out: DiffLine[] = [];
  for (let i = Math.max(0, start - 2); i < start; i++) out.push({ type: 'ctx', text: a[i] });
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  midA.forEach((line) => out.push({ type: 'del', text: line }));
  midB.forEach((line) => out.push({ type: 'add', text: line }));
  for (let i = endA; i < Math.min(a.length, endA + 2); i++) out.push({ type: 'ctx', text: a[i] });
  return out;
}

export function CenterEditorPane({
  framework,
  files,
  openTabs,
  activeFilePath,
  centerTab,
  onSelectCenterTab,
  onSelectTab,
  onCloseTab,
  onUpdateFileContent,
  onApplyVisualUiHtml,
  stagedChanges,
  onAcceptChange,
  onRejectChange,
  onAcceptAllChanges,
  onPushToGitHub,
  isPushing,
  bottomDrawerOpen,
  onToggleBottomDrawer,
  bottomDrawerTab,
  onSelectBottomDrawerTab,
  terminalEntries,
  onRunTerminalCommand,
  buildLogs,
  onScanAndFixBugs,
  isScanningBugs,
  diagnosticsSummary,
  diagnosticsFindings,
  diagnosticsFixesCount,
  onAutoFixAllBugs,
  onOpenDiffForBugFixes,
  onValidateAndFixYaml,
  onPushYamlToGitHub,
  versionName,
  versionCode,
  versionTargetFile,
  onUpdateAppVersion,
}: CenterEditorPaneProps) {
  const [workflowViewMode, setWorkflowViewMode] = useState<'visual' | 'yaml'>('visual');
  const [terminalInput, setTerminalInput] = useState('');
  const [yamlValidating, setYamlValidating] = useState(false);
  const [yamlPushing, setYamlPushing] = useState(false);
  const [yamlResult, setYamlResult] = useState<{
    ok: boolean;
    msg: string;
    issues?: string[];
  } | null>(null);
  const [blocks, setBlocks] = useState<VisualUiBlock[]>([
    { id: 'b1', kind: 'appbar', title: 'DevNova App', subtitle: 'Header' },
    { id: 'b2', kind: 'hero', title: 'Welcome Back', subtitle: 'Live synced cloud workspace' },
    { id: 'b3', kind: 'stats', title: 'Active Users', subtitle: 'KPI' },
    { id: 'b4', kind: 'button', title: 'Get Started', subtitle: 'CTA' },
    { id: 'b5', kind: 'bottomnav', title: 'Nav', subtitle: 'Tabs' },
  ]);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const activeFile = files.find((f) => f.path === activeFilePath) || null;
  const isActiveWorkflowFile = Boolean(
    activeFile && /^\.github\/workflows\/.+\.ya?ml$/i.test(activeFile.path)
  );
  const workflowFile = files.find((f) => /^\.github\/workflows\/.+\.ya?ml$/i.test(f.path));
  const workflowPath = workflowFile?.path || '.github/workflows/build-apk.yml';
  const workflowContent =
    workflowFile?.content ||
    generateBuildApkYml({
      buildType: 'release',
      signedKeystore: true,
      autoVersionIncrement: true,
      runTests: true,
    });

  const visualConfig: WorkflowVisualConfig = useMemo(
    () => parseWorkflowVisualConfig(workflowContent),
    [workflowContent]
  );

  const modifiedCount = files.filter((f) => f.content !== f.originalContent).length;
  const pendingDiffCount = stagedChanges.length;

  const updateWorkflowToggle = (patch: Partial<WorkflowVisualConfig>) => {
    const nextCfg = { ...visualConfig, ...patch };
    const nextYaml = generateBuildApkYml(nextCfg);
    onUpdateFileContent(workflowPath, nextYaml);
  };

  const handleValidateYaml = async (yamlText: string, targetPath: string) => {
    setYamlValidating(true);
    setYamlResult(null);
    try {
      const res = await onValidateAndFixYaml(yamlText, targetPath);
      setYamlResult({
        ok: true,
        msg: res.summary || 'YAML validated & synced with saved Secrets.',
        issues: res.issues,
      });
    } catch (err) {
      setYamlResult({
        ok: false,
        msg: err instanceof Error ? err.message : 'YAML validation failed.',
      });
    } finally {
      setYamlValidating(false);
    }
  };

  const handlePushYaml = async (yamlText: string, targetPath: string) => {
    setYamlPushing(true);
    setYamlResult(null);
    try {
      await onPushYamlToGitHub(yamlText, targetPath);
      setYamlResult({
        ok: true,
        msg: `Committed & pushed ${targetPath} directly to GitHub.`,
      });
    } catch (err) {
      setYamlResult({
        ok: false,
        msg: err instanceof Error ? err.message : 'Failed to push YAML to GitHub.',
      });
    } finally {
      setYamlPushing(false);
    }
  };

  const syncBlocksToStudio = (nextBlocks: VisualUiBlock[]) => {
    setBlocks(nextBlocks);
    const html = compileVisualBlocksToHtml(nextBlocks);
    const codeSnippet =
      framework === 'android-compose'
        ? `// Generated from Visual Drag-Drop UI (${nextBlocks.length} components)\n@Composable\nfun GeneratedScreen() {\n    Column(modifier = Modifier.fillMaxSize()) {\n${nextBlocks
            .map((b) => `        Text("${b.title}")`)
            .join('\n')}\n    }\n}`
        : framework === 'flutter'
        ? `// Generated Flutter Widget Tree (${nextBlocks.length} widgets)\nColumn(children: [\n${nextBlocks
            .map((b) => `  Text('${b.title}'),`)
            .join('\n')}\n])`
        : html;
    onApplyVisualUiHtml(html, codeSnippet);
  };

  const lineCount = activeFile ? activeFile.content.split('\n').length : 0;

  return (
    <section className="flex-1 min-w-0 flex flex-col min-h-0 h-full bg-[var(--dn-bg)]">
      {/* Top Editor Mode Bar */}
      <div className="border-b border-[var(--dn-border)] dn-glass shrink-0">
        <div className="h-10 px-3 flex items-center justify-between gap-2 overflow-x-auto">
          <div className="flex items-center gap-1 dn-surface-2 p-0.5 rounded-lg border shrink-0">
            <button
              type="button"
              onClick={() => onSelectCenterTab('editor')}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${
                centerTab === 'editor' ? 'dn-glass text-[var(--dn-text)]' : 'text-[var(--dn-muted)]'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              <span>Code</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectCenterTab('visual-ui')}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${
                centerTab === 'visual-ui' ? 'dn-glass text-[var(--dn-text)]' : 'text-[var(--dn-muted)]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Visual UI</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectCenterTab('diff')}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${
                centerTab === 'diff' ? 'dn-glass text-[var(--dn-text)]' : 'text-[var(--dn-muted)]'
              }`}
            >
              <FileDiff className="w-3.5 h-3.5" />
              <span>Diff</span>
              {pendingDiffCount > 0 && (
                <span className="font-mono tabular-nums" style={{ color: 'var(--dn-accent)' }}>
                  ({pendingDiffCount})
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => onSelectCenterTab('workflow')}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${
                centerTab === 'workflow' ? 'dn-glass text-[var(--dn-text)]' : 'text-[var(--dn-muted)]'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>.yml Workflow</span>
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onScanAndFixBugs}
              disabled={isScanningBugs}
              title="Copilot Live Bug Scanner & Auto-Fixer"
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold dn-surface-2 border text-amber-300 hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
            >
              {isScanningBugs ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Bug className="w-3.5 h-3.5" />
              )}
              <span>{isScanningBugs ? 'Scanning...' : 'Scan Code & Fix Bugs'}</span>
            </button>

            <button
              type="button"
              onClick={onPushToGitHub}
              disabled={isPushing || (modifiedCount === 0 && pendingDiffCount === 0)}
              className="flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white whitespace-nowrap shrink-0"
            >
              {isPushing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <GitCommitHorizontal className="w-3.5 h-3.5" />}
              <span>
                {isPushing
                  ? 'Pushing...'
                  : `Push${modifiedCount + pendingDiffCount > 0 ? ` (${modifiedCount + pendingDiffCount})` : ''}`}
              </span>
            </button>
          </div>
        </div>

        {centerTab === 'editor' && openTabs.length > 0 && (
          <div className="flex items-center overflow-x-auto border-t border-[var(--dn-border)] px-2">
            {openTabs.map((tabPath) => {
              const file = files.find((f) => f.path === tabPath);
              const dirty = file ? file.content !== file.originalContent : false;
              const active = tabPath === activeFilePath;
              const name = tabPath.split('/').pop() || tabPath;
              return (
                <div
                  key={tabPath}
                  onClick={() => onSelectTab(tabPath)}
                  className={`flex items-center gap-2 px-3 py-2 text-xs font-mono border-r border-[var(--dn-border)] cursor-pointer whitespace-nowrap shrink-0 ${
                    active ? 'dn-surface-2 text-[var(--dn-text)] border-t-2' : 'text-[var(--dn-muted)]'
                  }`}
                  style={active ? { borderTopColor: 'var(--dn-accent)' } : undefined}
                >
                  <span title={tabPath}>{name}</span>
                  {dirty && <span className="text-amber-400">•</span>}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseTab(tabPath);
                    }}
                    className="opacity-60 hover:opacity-100"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Main Viewport */}
      <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
        {centerTab === 'editor' && (
          <div className="flex-1 min-h-0 flex flex-col">
            {activeFile ? (
              <>
                {isActiveWorkflowFile && (
                  <div className="px-3 py-2 border-b border-[var(--dn-border)] dn-surface-2 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
                    <span className="font-mono text-[11px] text-[var(--dn-muted)]">
                      GitHub Workflow Mode · <span className="text-[var(--dn-text)]">{activeFile.path}</span>
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={yamlValidating || yamlPushing}
                        onClick={() => handleValidateYaml(activeFile.content, activeFile.path)}
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-md dn-glass border font-semibold text-cyan-300 hover:opacity-90 disabled:opacity-50"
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
                        onClick={() => handlePushYaml(activeFile.content, activeFile.path)}
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-semibold disabled:opacity-50"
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
                )}
                {isActiveWorkflowFile && yamlResult && (
                  <div
                    className={`px-3 py-2 border-b text-xs ${
                      yamlResult.ok
                        ? 'bg-emerald-950/30 border-emerald-700/40 text-emerald-300'
                        : 'bg-red-950/30 border-red-700/40 text-red-300'
                    }`}
                  >
                    {yamlResult.msg}
                  </div>
                )}
                <div className="flex-1 min-h-0 flex overflow-hidden">
                  <div
                    aria-hidden="true"
                    className="w-11 py-3 pr-2.5 text-right font-mono text-xs leading-6 text-[var(--dn-muted)] opacity-50 select-none border-r border-[var(--dn-border)] overflow-hidden shrink-0 tabular-nums"
                  >
                    {Array.from({ length: Math.min(lineCount, 400) }, (_, idx) => (
                      <div key={idx}>{idx + 1}</div>
                    ))}
                  </div>
                  <textarea
                    value={activeFile.content}
                    onChange={(e) => onUpdateFileContent(activeFile.path, e.target.value)}
                    spellCheck={false}
                    className="flex-1 w-full h-full p-3 bg-transparent text-[var(--dn-text)] font-mono text-xs leading-6 resize-none focus:outline-none overflow-auto"
                  />
                </div>
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-[var(--dn-muted)] space-y-2">
                <Code2 className="w-8 h-8 opacity-40" />
                <p className="text-sm font-medium text-[var(--dn-text)]">Select a file or use Visual UI</p>
              </div>
            )}
          </div>
        )}

        {centerTab === 'visual-ui' && (
          <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Component Palette */}
            <div className="p-4 rounded-xl dn-glass border space-y-3 h-fit">
              <div className="text-xs font-semibold text-[var(--dn-text)]">
                Drag & Drop UI Components
              </div>
              <p className="text-[11px] text-[var(--dn-muted)]">
                Click or drag blocks into the screen tree to update your live phone preview.
              </p>
              <div className="space-y-1.5">
                {BLOCK_PALETTE.map((item) => (
                  <button
                    key={item.kind}
                    type="button"
                    onClick={() =>
                      syncBlocksToStudio([
                        ...blocks,
                        { ...item, id: `${Date.now()}-${Math.random()}` },
                      ])
                    }
                    className="w-full flex items-center justify-between p-2.5 rounded-lg dn-surface-2 border text-left hover:opacity-90"
                  >
                    <div>
                      <div className="text-xs font-medium text-[var(--dn-text)]">{item.title}</div>
                      <div className="text-[11px] text-[var(--dn-muted)]">{item.subtitle}</div>
                    </div>
                    <Plus className="w-4 h-4 shrink-0" style={{ color: 'var(--dn-accent)' }} />
                  </button>
                ))}
              </div>
            </div>

            {/* Active Layout Canvas */}
            <div className="p-4 rounded-xl dn-glass border space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--dn-text)]">
                  Screen Layout Stack ({blocks.length})
                </span>
                <button
                  type="button"
                  onClick={() => syncBlocksToStudio(blocks)}
                  className="px-3 py-1 rounded-lg text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--dn-accent)' }}
                >
                  Sync to Preview
                </button>
              </div>

              <div className="space-y-2">
                {blocks.map((block, idx) => (
                  <div
                    key={block.id}
                    draggable
                    onDragStart={() => setDragIndex(idx)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (dragIndex === null || dragIndex === idx) return;
                      const copy = [...blocks];
                      const [moved] = copy.splice(dragIndex, 1);
                      copy.splice(idx, 0, moved);
                      setDragIndex(null);
                      syncBlocksToStudio(copy);
                    }}
                    className="p-3 rounded-lg dn-surface-2 border flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing"
                  >
                    <input
                      type="text"
                      value={block.title}
                      onChange={(e) => {
                        const next = blocks.map((b) =>
                          b.id === block.id ? { ...b, title: e.target.value } : b
                        );
                        syncBlocksToStudio(next);
                      }}
                      className="flex-1 bg-transparent text-xs font-medium text-[var(--dn-text)] focus:outline-none"
                    />
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => {
                          const copy = [...blocks];
                          [copy[idx - 1], copy[idx]] = [copy[idx], copy[idx - 1]];
                          syncBlocksToStudio(copy);
                        }}
                        className="p-1 text-[var(--dn-muted)] hover:text-[var(--dn-text)] disabled:opacity-30"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === blocks.length - 1}
                        onClick={() => {
                          const copy = [...blocks];
                          [copy[idx + 1], copy[idx]] = [copy[idx], copy[idx + 1]];
                          syncBlocksToStudio(copy);
                        }}
                        className="p-1 text-[var(--dn-muted)] hover:text-[var(--dn-text)] disabled:opacity-30"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => syncBlocksToStudio(blocks.filter((b) => b.id !== block.id))}
                        className="p-1 text-[var(--dn-muted)] hover:text-red-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {centerTab === 'diff' && (
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {stagedChanges.length === 0 ? (
              <div className="py-12 text-center space-y-2">
                <FileDiff className="w-8 h-8 opacity-40 mx-auto" />
                <p className="text-sm font-medium">No pending AI diffs to review</p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[var(--dn-muted)]">
                    {stagedChanges.length} file(s) staged
                  </span>
                  <button
                    type="button"
                    onClick={onAcceptAllChanges}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white"
                    style={{ backgroundColor: 'var(--dn-accent)' }}
                  >
                    Accept All Changes
                  </button>
                </div>

                {stagedChanges.map((change) => {
                  const lines = computeLineDiff(change.originalContent, change.content);
                  return (
                    <div key={change.path} className="rounded-xl border dn-glass overflow-hidden">
                      <div className="px-4 py-2.5 border-b border-[var(--dn-border)] dn-surface-2 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs font-mono">
                            <span className="uppercase font-semibold text-amber-400">{change.action}</span>
                            <span className="truncate">{change.path}</span>
                          </div>
                          {change.reason && (
                            <div className="text-[11px] text-[var(--dn-muted)] truncate">{change.reason}</div>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => onAcceptChange(change.path)}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-emerald-600/20 text-emerald-400 border border-emerald-600/40"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Accept</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onRejectChange(change.path)}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-red-600/15 text-red-400 border border-red-600/40"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Reject</span>
                          </button>
                        </div>
                      </div>
                      <div className="p-3 font-mono text-[11px] leading-5 overflow-x-auto max-h-72 overflow-y-auto">
                        {lines.map((ln, idx) => (
                          <div
                            key={idx}
                            className={`px-2 whitespace-pre ${
                              ln.type === 'add'
                                ? 'bg-emerald-950/50 text-emerald-300'
                                : ln.type === 'del'
                                ? 'bg-red-950/50 text-red-300'
                                : 'text-[var(--dn-muted)]'
                            }`}
                          >
                            {ln.type === 'add' ? '+ ' : ln.type === 'del' ? '- ' : '  '}
                            {ln.text}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </>
            )}
          </div>
        )}

        {centerTab === 'workflow' && (
          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold">GitHub Actions APK/AAB Workflow</h3>
                <p className="text-xs text-[var(--dn-muted)] mt-0.5">
                  Bi-directionally synced with <span className="font-mono">{workflowPath}</span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={yamlValidating || yamlPushing}
                  onClick={() => handleValidateYaml(workflowContent, workflowPath)}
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
                  onClick={() => handlePushYaml(workflowContent, workflowPath)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50"
                >
                  {yamlPushing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <UploadCloud className="w-3.5 h-3.5" />
                  )}
                  <span>{yamlPushing ? 'Pushing...' : 'Save & Push YAML to GitHub'}</span>
                </button>
                <div className="flex items-center gap-1 p-1 dn-surface-2 border rounded-lg">
                  <button
                    type="button"
                    onClick={() => setWorkflowViewMode('visual')}
                    className={`px-3 py-1 rounded-md text-xs font-medium ${
                      workflowViewMode === 'visual' ? 'dn-glass text-[var(--dn-text)]' : 'text-[var(--dn-muted)]'
                    }`}
                  >
                    Visual Toggles
                  </button>
                  <button
                    type="button"
                    onClick={() => setWorkflowViewMode('yaml')}
                    className={`px-3 py-1 rounded-md text-xs font-medium ${
                      workflowViewMode === 'yaml' ? 'dn-glass text-[var(--dn-text)]' : 'text-[var(--dn-muted)]'
                    }`}
                  >
                    Raw .yml Editor
                  </button>
                </div>
              </div>
            </div>

            {yamlResult && (
              <div
                className={`p-3 rounded-xl border text-xs space-y-1 ${
                  yamlResult.ok
                    ? 'bg-emerald-950/30 border-emerald-700/40 text-emerald-300'
                    : 'bg-red-950/30 border-red-700/40 text-red-300'
                }`}
              >
                <div className="font-semibold">{yamlResult.msg}</div>
                {yamlResult.issues && yamlResult.issues.length > 0 && (
                  <ul className="list-disc pl-4 text-[11px] opacity-90 space-y-0.5">
                    {yamlResult.issues.map((issue, idx) => (
                      <li key={idx}>{issue}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {/* Smart App Version Manager */}
            <div className="p-4 rounded-xl dn-glass border space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Tag className="w-4 h-4" style={{ color: 'var(--dn-accent)' }} />
                  <div>
                    <div className="text-xs font-semibold text-[var(--dn-text)]">
                      Smart App Version Manager
                    </div>
                    <div className="text-[11px] text-[var(--dn-muted)]">
                      Synced live with{' '}
                      <span className="font-mono text-[var(--dn-text)]">
                        {versionTargetFile || 'build.gradle / pubspec.yaml'}
                      </span>
                    </div>
                  </div>
                </div>
                <span className="text-[11px] font-mono text-emerald-400">
                  {visualConfig.autoVersionIncrement
                    ? 'Auto-Increment on APK Build: ON'
                    : 'Manual Versioning'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-[11px] text-[var(--dn-muted)]">Version Name (e.g. 1.0.0)</span>
                  <input
                    type="text"
                    value={versionName}
                    onChange={(e) => onUpdateAppVersion(e.target.value, versionCode)}
                    className="w-full dn-surface-2 border rounded-lg px-3 py-1.5 font-mono text-[var(--dn-text)]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-[var(--dn-muted)]">Version Code (Android integer)</span>
                  <input
                    type="number"
                    min={1}
                    value={versionCode}
                    onChange={(e) =>
                      onUpdateAppVersion(versionName, Math.max(1, Number(e.target.value) || 1))
                    }
                    className="w-full dn-surface-2 border rounded-lg px-3 py-1.5 font-mono text-[var(--dn-text)]"
                  />
                </label>
              </div>
            </div>

            {workflowViewMode === 'visual' ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl dn-glass border space-y-3">
                  <div className="text-xs font-semibold">Build Variant</div>
                  <div className="grid grid-cols-2 gap-2">
                    {(['debug', 'release'] as const).map((variant) => (
                      <button
                        key={variant}
                        type="button"
                        onClick={() => updateWorkflowToggle({ buildType: variant })}
                        className="py-2 rounded-lg text-xs font-semibold capitalize border"
                        style={
                          visualConfig.buildType === variant
                            ? { borderColor: 'var(--dn-accent)', color: 'var(--dn-accent)' }
                            : { borderColor: 'var(--dn-border)', color: 'var(--dn-muted)' }
                        }
                      >
                        {variant} Build
                      </button>
                    ))}
                  </div>
                </div>

                {(
                  [
                    ['signedKeystore', 'Signed Keystore (.jks)', 'Uses KEYSTORE_BASE64 secret'],
                    ['autoVersionIncrement', 'Auto Version Increment', 'Increments Gradle versionCode & patch'],
                    ['runTests', 'Run Unit Tests', 'Executes ./gradlew testDebugUnitTest'],
                  ] as const
                ).map(([key, title, desc]) => (
                  <div key={key} className="p-4 rounded-xl dn-glass border flex items-center justify-between gap-4">
                    <div>
                      <div className="text-xs font-semibold">{title}</div>
                      <p className="text-xs text-[var(--dn-muted)] mt-1">{desc}</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={visualConfig[key]}
                      onChange={() => updateWorkflowToggle({ [key]: !visualConfig[key] })}
                      className="w-4 h-4 accent-indigo-500 cursor-pointer"
                    />
                  </div>
                ))}
              </div>
            ) : (
              <textarea
                value={workflowContent}
                onChange={(e) => onUpdateFileContent(workflowPath, e.target.value)}
                spellCheck={false}
                className="w-full h-96 p-4 rounded-xl dn-surface-2 border text-xs font-mono leading-6 focus:outline-none text-[var(--dn-text)]"
              />
            )}
          </div>
        )}
      </div>

      {/* Collapsible Bottom Drawer */}
      <div className="border-t border-[var(--dn-border)] dn-glass shrink-0">
        <div className="h-9 px-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                onSelectBottomDrawerTab('terminal');
                if (!bottomDrawerOpen) onToggleBottomDrawer();
              }}
              className={`flex items-center gap-1.5 text-xs font-medium ${
                bottomDrawerTab === 'terminal' && bottomDrawerOpen ? 'text-[var(--dn-text)]' : 'text-[var(--dn-muted)]'
              }`}
            >
              <TerminalIcon className="w-3.5 h-3.5" />
              <span>Web Terminal</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onSelectBottomDrawerTab('logs');
                if (!bottomDrawerOpen) onToggleBottomDrawer();
              }}
              className={`flex items-center gap-1.5 text-xs font-medium ${
                bottomDrawerTab === 'logs' && bottomDrawerOpen ? 'text-[var(--dn-text)]' : 'text-[var(--dn-muted)]'
              }`}
            >
              <ScrollText className="w-3.5 h-3.5" />
              <span>Live Build Logs</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onSelectBottomDrawerTab('diagnostics');
                if (!bottomDrawerOpen) onToggleBottomDrawer();
              }}
              className={`flex items-center gap-1.5 text-xs font-medium ${
                bottomDrawerTab === 'diagnostics' && bottomDrawerOpen ? 'text-[var(--dn-text)]' : 'text-[var(--dn-muted)]'
              }`}
            >
              <Bug className="w-3.5 h-3.5 text-amber-400" />
              <span>
                Copilot Bugs{diagnosticsFindings.length > 0 ? ` (${diagnosticsFindings.length})` : ''}
              </span>
            </button>
          </div>
          <button
            type="button"
            onClick={onToggleBottomDrawer}
            className="p-1 text-[var(--dn-muted)] hover:text-[var(--dn-text)]"
          >
            {bottomDrawerOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
          </button>
        </div>

        {bottomDrawerOpen && (
          <div className="h-48 border-t border-[var(--dn-border)] bg-black/40 flex flex-col">
            {bottomDrawerTab === 'terminal' ? (
              <>
                <div className="flex-1 overflow-y-auto p-3 font-mono text-xs space-y-1">
                  {terminalEntries.map((entry) => (
                    <div
                      key={entry.id}
                      className={`whitespace-pre-wrap ${
                        entry.type === 'input'
                          ? 'text-cyan-300'
                          : entry.type === 'error'
                          ? 'text-red-400'
                          : entry.type === 'success'
                          ? 'text-emerald-400'
                          : 'text-[var(--dn-muted)]'
                      }`}
                    >
                      {entry.text}
                    </div>
                  ))}
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!terminalInput.trim()) return;
                    onRunTerminalCommand(terminalInput);
                    setTerminalInput('');
                  }}
                  className="px-3 py-1.5 border-t border-[var(--dn-border)] flex items-center gap-2 font-mono text-xs"
                >
                  <span style={{ color: 'var(--dn-accent)' }}>$</span>
                  <input
                    type="text"
                    value={terminalInput}
                    onChange={(e) => setTerminalInput(e.target.value)}
                    placeholder="Type help, ls, status, doctor, build, clear..."
                    className="flex-1 bg-transparent focus:outline-none"
                  />
                </form>
              </>
            ) : bottomDrawerTab === 'logs' ? (
              <div className="flex-1 overflow-y-auto p-3 font-mono text-[11px] leading-5 space-y-0.5">
                {buildLogs ? (
                  buildLogs.split('\n').map((line, idx) => {
                    const isErr = /(error:|exception|failure|failed|>>> Failed|Could not|FATAL|✕)/i.test(line);
                    const isHeal = /(Auto-Healer|Diagnosis|Committed fix|Re-triggering)/i.test(line);
                    const isOk = /(✓|BUILD SUCCESSFUL|succeeded|APK\/AAB Ready)/i.test(line);
                    return (
                      <div
                        key={idx}
                        className={`whitespace-pre-wrap px-1.5 rounded ${
                          isErr
                            ? 'text-red-400 font-semibold bg-red-950/30'
                            : isHeal
                            ? 'text-amber-300 bg-amber-950/20'
                            : isOk
                            ? 'text-emerald-400'
                            : 'text-[var(--dn-muted)]'
                        }`}
                      >
                        {line || ' '}
                      </div>
                    );
                  })
                ) : (
                  <div className="text-[var(--dn-muted)]">No build logs streamed yet.</div>
                )}
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--dn-border)]">
                  <div className="text-[var(--dn-text)] font-medium truncate">
                    {diagnosticsSummary || 'Click "Scan Code & Fix Bugs" to run live Copilot diagnostics across your workspace.'}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {diagnosticsFixesCount > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={onAutoFixAllBugs}
                          className="flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-500 text-white"
                        >
                          <Wrench className="w-3 h-3" />
                          <span>Auto-Fix All ({diagnosticsFixesCount})</span>
                        </button>
                        <button
                          type="button"
                          onClick={onOpenDiffForBugFixes}
                          className="flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold dn-surface-2 border"
                        >
                          <Sparkles className="w-3 h-3 text-cyan-400" />
                          <span>Review in Diff</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {diagnosticsFindings.length === 0 ? (
                  <div className="text-[11px] text-[var(--dn-muted)]">
                    No bug findings currently listed. Run a live scan anytime to catch syntax, import, Gradle/Dart, or security defects.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {diagnosticsFindings.map((f, idx) => (
                      <div
                        key={`${f.path}-${idx}`}
                        className="p-2 rounded-lg dn-surface-2 border flex items-start justify-between gap-3"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded ${
                                f.severity === 'critical'
                                  ? 'bg-red-950/70 text-red-300'
                                  : f.severity === 'warning'
                                  ? 'bg-amber-950/70 text-amber-300'
                                  : 'bg-cyan-950/70 text-cyan-300'
                              }`}
                            >
                              {f.severity}
                            </span>
                            <span className="font-mono text-[11px] text-cyan-300 truncate">{f.path}</span>
                          </div>
                          <div className="text-[11px] text-[var(--dn-text)]">{f.issue}</div>
                          <div className="text-[10px] text-[var(--dn-muted)]">Fix: {f.suggestion}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
