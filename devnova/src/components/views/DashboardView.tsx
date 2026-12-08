import { useEffect, useMemo, useState } from 'react';
import { ConnectGitHubButton } from '../common/ConnectGitHubButton';
import {
  Rocket,
  CheckCircle2,
  XCircle,
  Clock,
  ArrowRight,
  GitCommit,
  RefreshCw,
  Bell,
  Activity,
  FolderKanban,
  Layers,
  ShieldCheck,
  Github,
  Bot,
  Code2,
  Server,
  Zap,
  TerminalSquare,
  FolderOpen,
  CircleDot,
} from 'lucide-react';
import { PROJECT_TEMPLATES, type ProjectTemplate } from '../../services/templates';
import { fetchContributionCalendar, getAuthenticatedUser } from '../../services/githubApi';
import type {
  AppNotification,
  AuditEvent,
  BuildRun,
  RepoConnection,
} from '../../types/devnova';

interface DashboardViewProps {
  connection: RepoConnection;
  savedRepos: RepoConnection[];
  githubToken: string;
  runs: BuildRun[];
  filesCount: number;
  stagedCount: number;
  aiTokensUsed: number;
  ghMinutesUsed: number;
  securityScore: number;
  notifications: AppNotification[];
  auditEvents: AuditEvent[];
  onMarkAllNotificationsRead: () => void;
  onLaunchTemplate: (tpl: ProjectTemplate) => void;
  onOpenStudio: () => void;
  onOpenRepos: () => void;
}

export function DashboardView({
  connection,
  savedRepos,
  githubToken,
  runs,
  filesCount,
  stagedCount,
  aiTokensUsed,
  ghMinutesUsed,
  securityScore,
  notifications,
  auditEvents,
  onMarkAllNotificationsRead,
  onLaunchTemplate,
  onOpenStudio,
  onOpenRepos,
}: DashboardViewProps) {
  const [calendar, setCalendar] = useState<{
    totalContributions: number;
    weeks: Array<{ contributionDays: Array<{ contributionCount: number; date: string }> }>;
  } | null>(null);
  const [calendarError, setCalendarError] = useState<string | null>(null);
  const [loadingCal, setLoadingCal] = useState(false);
  const [serverHealth, setServerHealth] = useState<{ ok: boolean; service?: string } | null>(null);
  const [serverCheckedAt, setServerCheckedAt] = useState<number | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const loadCalendar = async () => {
    if (!githubToken.trim()) return;
    setLoadingCal(true);
    setCalendarError(null);
    try {
      const user = await getAuthenticatedUser(githubToken);
      const cal = await fetchContributionCalendar(user.login, githubToken);
      setCalendar(cal);
    } catch (err) {
      setCalendarError(err instanceof Error ? err.message : 'Could not load contribution graph.');
    } finally {
      setLoadingCal(false);
    }
  };

  useEffect(() => {
    if (githubToken.trim() && !calendar) {
      loadCalendar().catch(() => {});
    }
  }, [githubToken]);

  useEffect(() => {
    let alive = true;
    const checkServer = async () => {
      try {
        const response = await fetch('/api/health', { headers: { Accept: 'application/json' } });
        if (!response.ok) throw new Error(`Health check returned ${response.status}`);
        const data = await response.json();
        if (!alive) return;
        setServerHealth({ ok: Boolean(data?.ok), service: typeof data?.service === 'string' ? data.service : undefined });
        setServerError(null);
        setServerCheckedAt(Date.now());
      } catch (error) {
        if (!alive) return;
        setServerHealth(null);
        setServerError(error instanceof Error ? error.message : 'Health check unavailable');
        setServerCheckedAt(Date.now());
      }
    };
    checkServer();
    const timer = window.setInterval(checkServer, 30000);
    return () => { alive = false; window.clearInterval(timer); };
  }, []);

  const buildStats = useMemo(() => {
    const succeeded = runs.filter((r) => r.conclusion === 'success').length;
    const failed = runs.filter((r) => r.conclusion === 'failure').length;
    const inProgress = runs.filter((r) => r.status !== 'completed').length;
    const total = runs.length;
    const completed = succeeded + failed;
    const passRate = completed > 0 ? Math.round((succeeded / completed) * 100) : 0;
    return { succeeded, failed, inProgress, total, passRate };
  }, [runs]);

  const totalProjects = savedRepos.length;
  const recentRuns = runs.slice(0, 4);
  const recentActivities = useMemo(() => {
    const items: Array<{ id: string; label: string; detail: string; time: number; kind: string }> = [];
    runs.slice(0, 4).forEach((r) => {
      items.push({
        id: `run-${r.id}`,
        label: `APK Build #${r.run_number} (${r.conclusion || r.status})`,
        detail: `${r.name} · ${r.head_branch}`,
        time: new Date(r.updated_at || r.created_at).getTime(),
        kind: r.conclusion === 'failure' ? 'error' : 'build',
      });
    });
    auditEvents.slice(0, 4).forEach((ev) => {
      items.push({
        id: `aud-${ev.id}`,
        label: ev.action,
        detail: `${ev.target} · ${ev.ip}`,
        time: ev.timestamp,
        kind: ev.status === 'blocked' ? 'error' : 'security',
      });
    });
    return items.sort((a, b) => b.time - a.time).slice(0, 6);
  }, [runs, auditEvents]);

  const successArc =
    buildStats.succeeded + buildStats.failed > 0
      ? (buildStats.succeeded / (buildStats.succeeded + buildStats.failed)) * 251.2
      : 251.2;

  return (
    <div className="flex-1 overflow-y-auto p-6 lg:p-8 max-w-7xl mx-auto w-full space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--dn-border)] pb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--dn-text)]">
            Premium Command Center
          </h1>
          <p className="text-sm text-[var(--dn-muted)] mt-1">
            {connection.owner && connection.repo
              ? `${connection.owner}/${connection.repo} · Branch ${connection.branch || 'main'}`
              : 'Local Workspace · Connect a repository or initialize from a template'}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onOpenRepos}
            className="px-4 py-2 rounded-lg text-xs font-medium dn-surface-2 border text-[var(--dn-text)] hover:opacity-90"
          >
            Manage Repositories
          </button>
          <button
            type="button"
            onClick={onOpenStudio}
            className="flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white dn-accent-glow"
            style={{ backgroundColor: 'var(--dn-accent)' }}
          >
            <span>Open AI Studio</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Unified AI Engineer: honest status across the website workspace and GitHub runner. */}
      <section className="dn-glass border rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-violet-500/10 text-violet-400"><Bot className="w-5 h-5" /></div>
            <div>
              <h2 className="text-sm font-bold text-[var(--dn-text)]">Unified AI Engineer</h2>
              <p className="text-[11px] text-[var(--dn-muted)]">One command center for Website IDE, GitHub CI, APK builds and AI repair</p>
            </div>
          </div>
          <span className="text-[10px] px-2.5 py-1 rounded-full border border-violet-500/30 bg-violet-500/10 text-violet-300">CONTROL CENTER</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          <div className="rounded-xl dn-surface-2 border p-3 space-y-1">
            <div className="flex items-center justify-between"><span className="text-[11px] text-[var(--dn-muted)]">Website workspace</span><Code2 className="w-4 h-4 text-cyan-400" /></div>
            <div className="text-sm font-semibold text-[var(--dn-text)]">Ready for editing</div>
            <p className="text-[10px] text-[var(--dn-muted)]">Use AI Studio for website-side code changes and preview.</p>
            <button type="button" onClick={onOpenStudio} className="text-[11px] font-semibold text-cyan-400 hover:underline">Open Website IDE →</button>
          </div>
          <div className="rounded-xl dn-surface-2 border p-3 space-y-1">
            <div className="flex items-center justify-between"><span className="text-[11px] text-[var(--dn-muted)]">GitHub workflow</span><Github className="w-4 h-4 text-violet-400" /></div>
            <div className="text-sm font-semibold text-[var(--dn-text)]">{!connection.owner || !connection.repo ? 'Not connected' : runs[0]?.status === 'completed' ? (runs[0].conclusion === 'success' ? 'Last run successful' : `Last run ${runs[0].conclusion || 'completed'}`) : runs[0]?.status === 'in_progress' ? 'Build in progress' : runs[0]?.status === 'queued' ? 'Build queued' : 'No recent workflow run'}</div>
            <p className="text-[10px] text-[var(--dn-muted)]">{connection.owner && connection.repo ? `${connection.owner}/${connection.repo} · ${runs[0] ? `#${runs[0].run_number}` : 'No run data'}` : 'Connect a repository to view CI status.'}</p>
            <button type="button" onClick={onOpenRepos} className="text-[11px] font-semibold text-violet-400 hover:underline">Open GitHub Power Center →</button>
          </div>
          <div className="rounded-xl dn-surface-2 border p-3 space-y-1">
            <div className="flex items-center justify-between"><span className="text-[11px] text-[var(--dn-muted)]">Cloud website build</span><Server className="w-4 h-4 text-amber-400" /></div>
            <div className="text-sm font-semibold text-[var(--dn-text)]">Separate runner required</div>
            <p className="text-[10px] text-[var(--dn-muted)]">This ZIP has a GitHub Actions Android workflow; a standalone website-hosted Android build worker is not configured here.</p>
          </div>
          <div className="rounded-xl dn-surface-2 border p-3 space-y-1">
            <div className="flex items-center justify-between"><span className="text-[11px] text-[var(--dn-muted)]">APK verification</span><ShieldCheck className="w-4 h-4 text-emerald-400" /></div>
            <div className="text-sm font-semibold text-[var(--dn-text)]">Awaiting dual-build data</div>
            <p className="text-[10px] text-[var(--dn-muted)]">APK hash, signing certificate and test-result comparison are not yet available.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--dn-border)] pt-3">
          <p className="text-[10px] text-[var(--dn-muted)]">AI Build Healer is present in the existing build flow. Failed builds can enter its repair/retry path when that workflow is used.</p>
          <button type="button" onClick={onOpenStudio} className="px-3 py-2 rounded-lg text-[11px] font-semibold text-white" style={{ backgroundColor: 'var(--dn-accent)' }}>Open AI Engineer</button>
        </div>
      </section>

      {/* Command Center live status strip */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="dn-glass border rounded-2xl p-4 flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-cyan-500/10 text-cyan-400"><Server className="w-5 h-5" /></div>
          <div className="min-w-0 flex-1"><div className="text-xs text-[var(--dn-muted)]">Backend server health</div><div className="text-sm font-semibold text-[var(--dn-text)]">{serverHealth?.ok ? 'Operational' : serverError ? 'Unreachable' : 'Checking…'}</div><div className="text-[10px] text-[var(--dn-muted)] truncate">{serverHealth?.service || serverError || 'Live API health probe'}{serverCheckedAt ? ` · checked ${new Date(serverCheckedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}</div></div>
          <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${serverHealth?.ok ? 'bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,.75)]' : serverError ? 'bg-red-400' : 'bg-amber-400 animate-pulse'}`} />
        </div>
        <div className="dn-glass border rounded-2xl p-4 flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-violet-500/10 text-violet-400"><Bot className="w-5 h-5" /></div>
          <div className="min-w-0 flex-1"><div className="text-xs text-[var(--dn-muted)]">AI agent activity</div><div className="text-sm font-semibold text-[var(--dn-text)]">{recentActivities.length ? `${recentActivities.length} recent events` : 'Waiting for activity'}</div><div className="text-[10px] text-[var(--dn-muted)] truncate">Builds, audit events and workspace signals</div></div>
          <CircleDot className="w-4 h-4 text-violet-400" />
        </div>
        <div className="dn-glass border rounded-2xl p-4 flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-emerald-500/10 text-emerald-400"><Github className="w-5 h-5" /></div>
          <div className="min-w-0 flex-1"><div className="text-xs text-[var(--dn-muted)]">GitHub repository</div><div className="text-sm font-semibold text-[var(--dn-text)] truncate">{connection.owner && connection.repo ? `${connection.owner}/${connection.repo}` : 'Not connected'}</div><div className="text-[10px] text-[var(--dn-muted)] truncate">{connection.branch ? `Branch · ${connection.branch}` : 'Connect a repo to unlock live insights'}</div></div>
          <span className={`text-[10px] px-2 py-1 rounded-full border ${connection.owner && connection.repo ? 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10' : 'text-amber-400 border-amber-500/30 bg-amber-500/10'}`}>{connection.owner && connection.repo ? 'LINKED' : 'OFFLINE'}</span>
        </div>
      </section>

      {/* Quick actions + recent projects */}
      <section className="grid grid-cols-1 xl:grid-cols-5 gap-4">
        <div className="xl:col-span-3 dn-glass border rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between"><div><h2 className="text-sm font-semibold text-[var(--dn-text)]">Quick Actions</h2><p className="text-[11px] text-[var(--dn-muted)] mt-1">Jump straight into your development workflow</p></div><Zap className="w-4 h-4 text-amber-400" /></div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button type="button" onClick={onOpenStudio} className="p-3 rounded-xl dn-surface-2 border text-left hover:border-violet-400/50 transition-colors"><Bot className="w-4 h-4 text-violet-400 mb-2" /><span className="block text-xs font-semibold text-[var(--dn-text)]">AI Studio</span><span className="block text-[10px] text-[var(--dn-muted)] mt-1">Code with AI</span></button>
            <button type="button" onClick={onOpenRepos} className="p-3 rounded-xl dn-surface-2 border text-left hover:border-cyan-400/50 transition-colors"><Github className="w-4 h-4 text-cyan-400 mb-2" /><span className="block text-xs font-semibold text-[var(--dn-text)]">Repositories</span><span className="block text-[10px] text-[var(--dn-muted)] mt-1">Manage source</span></button>
            <button type="button" onClick={onOpenStudio} className="p-3 rounded-xl dn-surface-2 border text-left hover:border-emerald-400/50 transition-colors"><TerminalSquare className="w-4 h-4 text-emerald-400 mb-2" /><span className="block text-xs font-semibold text-[var(--dn-text)]">Open Workspace</span><span className="block text-[10px] text-[var(--dn-muted)] mt-1">Editor & preview</span></button>
            <button type="button" onClick={onOpenRepos} className="p-3 rounded-xl dn-surface-2 border text-left hover:border-amber-400/50 transition-colors"><Rocket className="w-4 h-4 text-amber-400 mb-2" /><span className="block text-xs font-semibold text-[var(--dn-text)]">Build Center</span><span className="block text-[10px] text-[var(--dn-muted)] mt-1">Workflow setup</span></button>
          </div>
        </div>
        <div className="xl:col-span-2 dn-glass border rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between"><div><h2 className="text-sm font-semibold text-[var(--dn-text)]">Recent Projects</h2><p className="text-[11px] text-[var(--dn-muted)] mt-1">Saved GitHub workspaces</p></div><FolderOpen className="w-4 h-4 text-cyan-400" /></div>
          {savedRepos.length ? <div className="space-y-2 max-h-36 overflow-y-auto">{savedRepos.slice(0, 4).map((repo, index) => <button key={`${repo.owner}/${repo.repo}/${index}`} type="button" onClick={onOpenRepos} className="w-full flex items-center gap-3 p-2.5 rounded-xl dn-surface-2 border text-left hover:border-cyan-400/40"><Github className="w-4 h-4 text-[var(--dn-accent)] shrink-0" /><span className="min-w-0 flex-1"><span className="block text-xs font-semibold text-[var(--dn-text)] truncate">{repo.owner}/{repo.repo}</span><span className="block text-[10px] text-[var(--dn-muted)]">{repo.branch || 'main'}</span></span><ArrowRight className="w-3.5 h-3.5 text-[var(--dn-muted)]" /></button>)}</div> : <div className="rounded-xl dn-surface-2 border p-4 text-xs text-[var(--dn-muted)]">No saved repositories yet. Connect GitHub to add your first project.</div>}
        </div>
      </section>

      {/* Top KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="p-4 rounded-xl dn-glass border space-y-1">
          <div className="flex items-center justify-between text-xs text-[var(--dn-muted)]">
            <span>Total Projects</span>
            <FolderKanban className="w-3.5 h-3.5" style={{ color: 'var(--dn-accent)' }} />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[var(--dn-text)]">
            {totalProjects}
          </div>
          <div className="text-[11px] text-[var(--dn-muted)]">{filesCount} active files</div>
        </div>

        <div className="p-4 rounded-xl dn-glass border space-y-1">
          <div className="flex items-center justify-between text-xs text-[var(--dn-muted)]">
            <span>Total Builds</span>
            <Layers className="w-3.5 h-3.5 text-cyan-400" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[var(--dn-text)]">
            {buildStats.total}
          </div>
          <div className="text-[11px] text-emerald-400 tabular-nums">
            {buildStats.passRate}% success rate
          </div>
        </div>

        <div className="p-4 rounded-xl dn-glass border space-y-1">
          <div className="flex items-center justify-between text-xs text-[var(--dn-muted)]">
            <span>Project Status</span>
            <Activity className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <div className="text-base font-bold text-[var(--dn-text)] pt-1">
            {stagedCount > 0 ? `${stagedCount} Pending Diffs` : 'Healthy / Synced'}
          </div>
          <div className="text-[11px] text-[var(--dn-muted)]">
            {connection.owner ? 'GitHub Linked' : 'Local Mode'}
          </div>
        </div>

        <div className="p-4 rounded-xl dn-glass border space-y-1">
          <div className="flex items-center justify-between text-xs text-[var(--dn-muted)]">
            <span>AI & Runner Usage</span>
            <Clock className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-[var(--dn-text)]">
            {aiTokensUsed.toLocaleString()}
          </div>
          <div className="text-[11px] text-[var(--dn-muted)] tabular-nums">
            AI tokens · {ghMinutesUsed}m Actions
          </div>
        </div>

        <div className="p-4 rounded-xl dn-glass border space-y-1">
          <div className="flex items-center justify-between text-xs text-[var(--dn-muted)]">
            <span>Security Score</span>
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-400">
            {securityScore}%
          </div>
          <div className="text-[11px] text-[var(--dn-muted)]">Zero-Trust Posture</div>
        </div>
      </div>

      {/* Build Analytics Chart + Recent Activities + Notifications Center */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Build Analytics & Success/Failure SVG Chart */}
        <div className="p-5 rounded-xl dn-glass border space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[var(--dn-text)]">
              Build Analytics (Pass vs. Fail)
            </h2>
            <span className="text-xs font-mono text-[var(--dn-muted)] tabular-nums">
              {buildStats.total} runs
            </span>
          </div>

          <div className="flex items-center gap-5">
            <svg viewBox="0 0 100 100" className="w-24 h-24 shrink-0 -rotate-90">
              <circle
                cx="50"
                cy="50"
                r="40"
                fill="none"
                stroke="rgba(239,68,68,0.35)"
                strokeWidth="12"
              />
              <circle
                cx="50"
                cy="50"
                r="40"
                fill="none"
                stroke="#10B981"
                strokeWidth="12"
                strokeDasharray={`${successArc} 251.2`}
                strokeLinecap="round"
              />
            </svg>
            <div className="space-y-2 text-xs flex-1">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[var(--dn-muted)]">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                  Succeeded
                </span>
                <span className="font-mono font-semibold tabular-nums">{buildStats.succeeded}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[var(--dn-muted)]">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-500" />
                  Failed
                </span>
                <span className="font-mono font-semibold tabular-nums">{buildStats.failed}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[var(--dn-muted)]">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                  Active Queue
                </span>
                <span className="font-mono font-semibold tabular-nums">{buildStats.inProgress}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Recent Activities Feed */}
        <div className="p-5 rounded-xl dn-glass border space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[var(--dn-text)]">AI Agent & System Activity</h2>
            <Activity className="w-4 h-4 text-[var(--dn-muted)]" />
          </div>
          {recentActivities.length === 0 ? (
            <div className="text-xs text-[var(--dn-muted)] py-6 text-center">
              Workspace edits, pushes, and build events will appear here.
            </div>
          ) : (
            <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
              {recentActivities.map((act) => (
                <div
                  key={act.id}
                  className="p-2.5 rounded-lg dn-surface-2 border flex items-start justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-[var(--dn-text)] truncate">{act.label}</div>
                    <div className="text-[11px] text-[var(--dn-muted)] truncate">{act.detail}</div>
                  </div>
                  <span className="text-[10px] font-mono text-[var(--dn-muted)] shrink-0 tabular-nums">
                    {new Date(act.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Centralized Notifications Center */}
        <div className="p-5 rounded-xl dn-glass border space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <Bell className="w-4 h-4" style={{ color: 'var(--dn-accent)' }} />
              <h2 className="text-sm font-semibold text-[var(--dn-text)]">Notifications Center</h2>
            </div>
            {notifications.some((n) => !n.read) && (
              <button
                type="button"
                onClick={onMarkAllNotificationsRead}
                className="text-[11px] font-medium hover:underline"
                style={{ color: 'var(--dn-accent)' }}
              >
                Mark all read
              </button>
            )}
          </div>
          <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
            {notifications.length === 0 ? (
              <div className="text-xs text-[var(--dn-muted)] py-6 text-center">
                All caught up. Build & security alerts arrive here.
              </div>
            ) : (
              notifications.slice(0, 8).map((n) => (
                <div
                  key={n.id}
                  className={`p-2.5 rounded-lg border text-xs ${
                    n.read ? 'dn-surface-2 opacity-75' : 'dn-surface-2 border-indigo-500/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--dn-text)] truncate">{n.title}</span>
                    <span className="text-[10px] uppercase font-mono text-[var(--dn-muted)]">
                      {n.category}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--dn-muted)] mt-0.5">{n.message}</div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Recent APK Build Cards */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-[var(--dn-text)]">Recent APK / AAB Builds</h2>
        {recentRuns.length === 0 ? (
          <div className="p-5 rounded-xl dn-glass border text-xs text-[var(--dn-muted)] flex items-center justify-between gap-4">
            <span>No GitHub Actions builds recorded for this repository yet.</span>
            <button
              type="button"
              onClick={onOpenStudio}
              className="px-3 py-1.5 rounded-lg dn-surface-2 border text-[var(--dn-text)] font-medium whitespace-nowrap"
            >
              Configure Workflow
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            {recentRuns.map((run) => {
              const isOk = run.conclusion === 'success';
              const isFail = run.conclusion === 'failure';
              return (
                <a
                  key={run.id}
                  href={run.html_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-4 rounded-xl dn-glass border hover:opacity-90 transition-opacity space-y-2 block"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono tabular-nums text-[var(--dn-muted)]">
                      #{run.run_number}
                    </span>
                    <span
                      className={`flex items-center gap-1 font-medium ${
                        isOk ? 'text-emerald-400' : isFail ? 'text-red-400' : 'text-amber-400'
                      }`}
                    >
                      {isOk ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : isFail ? (
                        <XCircle className="w-3.5 h-3.5" />
                      ) : (
                        <Clock className="w-3.5 h-3.5" />
                      )}
                      <span className="capitalize">{run.conclusion || run.status}</span>
                    </span>
                  </div>
                  <div className="text-sm font-medium text-[var(--dn-text)] truncate">{run.name}</div>
                  <div className="text-xs text-[var(--dn-muted)] font-mono truncate">
                    {run.head_branch} · {new Date(run.created_at).toLocaleDateString()}
                  </div>
                </a>
              );
            })}
          </div>
        )}
      </section>

      {/* GitHub Contribution Graph */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <GitCommit className="w-4 h-4 text-emerald-400" />
            <h2 className="text-base font-semibold text-[var(--dn-text)]">
              GitHub Contribution Activity
            </h2>
          </div>
          {githubToken && (
            <button
              type="button"
              onClick={loadCalendar}
              disabled={loadingCal}
              className="flex items-center gap-1.5 text-xs text-[var(--dn-muted)] hover:text-[var(--dn-text)]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingCal ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          )}
        </div>

        <div className="p-5 rounded-xl dn-glass border">
          {!githubToken ? (
            <div className="text-xs text-[var(--dn-muted)]">
              <div className="flex flex-wrap items-center gap-3">
                <span>Connect GitHub to load your live contribution graph.</span>
                <ConnectGitHubButton />
              </div>
            </div>
          ) : calendarError ? (
            <div className="text-xs text-red-400">{calendarError}</div>
          ) : calendar ? (
            <div className="space-y-3">
              <div className="text-xs text-[var(--dn-muted)] tabular-nums">
                {calendar.totalContributions.toLocaleString()} contributions in the last year
              </div>
              <div className="overflow-x-auto pb-1">
                <div className="inline-grid grid-flow-col grid-rows-7 gap-1">
                  {calendar.weeks.map((week, wIdx) =>
                    week.contributionDays.map((day, dIdx) => {
                      const c = day.contributionCount;
                      const bg =
                        c === 0
                          ? 'bg-zinc-800/70'
                          : c < 3
                          ? 'bg-emerald-900'
                          : c < 6
                          ? 'bg-emerald-700'
                          : c < 10
                          ? 'bg-emerald-500'
                          : 'bg-emerald-400';
                      return (
                        <div
                          key={`${wIdx}-${dIdx}`}
                          title={`${day.date}: ${c} contributions`}
                          className={`w-2.5 h-2.5 rounded-[2px] ${bg}`}
                        />
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="text-xs text-[var(--dn-muted)]">Loading contribution calendar...</div>
          )}
        </div>
      </section>

      {/* Professional SaaS workspace modules: routes reuse existing app views; unconnected services are labeled honestly. */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--dn-text)]">Your Development Workspace</h2>
            <p className="text-xs text-[var(--dn-muted)] mt-1">A single organized home for projects, AI tools, Android builds and account controls.</p>
          </div>
          <span className="text-[10px] px-2.5 py-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">WORKSPACE OVERVIEW</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          <div className="dn-glass border rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between"><FolderKanban className="w-5 h-5 text-cyan-400"/><span className="text-[10px] text-emerald-400">Available</span></div>
            <h3 className="text-sm font-semibold text-[var(--dn-text)]">Projects & Favorites</h3>
            <p className="text-xs text-[var(--dn-muted)]">Repositories, recent project activity and project search.</p>
            <button onClick={onOpenRepos} className="text-xs font-semibold text-cyan-400 hover:underline">Open projects →</button>
          </div>
          <div className="dn-glass border rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between"><Bot className="w-5 h-5 text-violet-400"/><span className="text-[10px] text-emerald-400">Available</span></div>
            <h3 className="text-sm font-semibold text-[var(--dn-text)]">AI Engineer & Studio</h3>
            <p className="text-xs text-[var(--dn-muted)]">Generate and edit code, chat with your project and run supported AI workflows.</p>
            <button onClick={onOpenStudio} className="text-xs font-semibold text-violet-400 hover:underline">Open AI Studio →</button>
          </div>
          <div className="dn-glass border rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between"><Rocket className="w-5 h-5 text-amber-400"/><span className="text-[10px] text-emerald-400">Available</span></div>
            <h3 className="text-sm font-semibold text-[var(--dn-text)]">APK Builds & Releases</h3>
            <p className="text-xs text-[var(--dn-muted)]">Review workflow builds, logs and downloadable release assets.</p>
            <button onClick={() => onOpenRepos()} className="text-xs font-semibold text-amber-400 hover:underline">Manage build source →</button>
          </div>
          <div className="dn-glass border rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between"><Github className="w-5 h-5 text-indigo-400"/><span className="text-[10px] text-emerald-400">Available</span></div>
            <h3 className="text-sm font-semibold text-[var(--dn-text)]">GitHub Power Center</h3>
            <p className="text-xs text-[var(--dn-muted)]">Import repositories, sync changes and monitor GitHub Actions.</p>
            <button onClick={onOpenRepos} className="text-xs font-semibold text-indigo-400 hover:underline">Open GitHub →</button>
          </div>
          <div className="dn-glass border rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between"><ShieldCheck className="w-5 h-5 text-emerald-400"/><span className="text-[10px] text-amber-400">Review setup</span></div>
            <h3 className="text-sm font-semibold text-[var(--dn-text)]">Security & 2FA</h3>
            <p className="text-xs text-[var(--dn-muted)]">Existing security controls are available; verify provider-side MFA and recovery setup.</p>
            <span className="text-[10px] text-[var(--dn-muted)]">Open Settings / Security Center</span>
          </div>
          <div className="dn-glass border rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between"><Layers className="w-5 h-5 text-fuchsia-400"/><span className="text-[10px] text-amber-400">Backend required</span></div>
            <h3 className="text-sm font-semibold text-[var(--dn-text)]">Cloud Emulator & Live Device</h3>
            <p className="text-xs text-[var(--dn-muted)]">Requires provisioned Android emulator workers and streaming infrastructure.</p>
            <span className="text-[10px] text-[var(--dn-muted)]">Not enabled by this dashboard update</span>
          </div>
          <div className="dn-glass border rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between"><Activity className="w-5 h-5 text-rose-400"/><span className="text-[10px] text-amber-400">Backend required</span></div>
            <h3 className="text-sm font-semibold text-[var(--dn-text)]">Storage & AI Credits</h3>
            <p className="text-xs text-[var(--dn-muted)]">Usage meters must be connected to authoritative server-side billing and storage data.</p>
            <span className="text-[10px] text-[var(--dn-muted)]">No fabricated usage values shown</span>
          </div>
          <div className="dn-glass border rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between"><Bell className="w-5 h-5 text-sky-400"/><span className="text-[10px] text-emerald-400">Available</span></div>
            <h3 className="text-sm font-semibold text-[var(--dn-text)]">Notifications & Activity</h3>
            <p className="text-xs text-[var(--dn-muted)]">Build activity, security events and account notifications.</p>
            <span className="text-[10px] text-[var(--dn-muted)]">{notifications.length} notification(s) in current view</span>
          </div>
        </div>
      </section>

      {/* Quick-Start Multi-Framework Project Templates */}
      <section className="space-y-3">
        <div>
          <h2 className="text-base font-semibold text-[var(--dn-text)]">
            Quick-Start Multi-Framework Templates
          </h2>
          <p className="text-xs text-[var(--dn-muted)] mt-0.5">
            Launch Android Compose, Flutter, React + Capacitor, or HTML5 Web apps in AI Studio.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {PROJECT_TEMPLATES.map((tpl) => (
            <div
              key={tpl.id}
              className="p-5 rounded-xl dn-glass border flex flex-col justify-between space-y-4"
            >
              <div className="space-y-2">
                <div className="text-xs font-mono" style={{ color: 'var(--dn-accent)' }}>
                  {tpl.stack}
                </div>
                <h3 className="text-base font-semibold text-[var(--dn-text)]">{tpl.name}</h3>
                <p className="text-xs text-[var(--dn-muted)] leading-relaxed">{tpl.description}</p>
              </div>
              <button
                type="button"
                onClick={() => onLaunchTemplate(tpl)}
                className="w-full flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold dn-surface-2 border text-[var(--dn-text)] hover:opacity-90"
              >
                <Rocket className="w-3.5 h-3.5" style={{ color: 'var(--dn-accent)' }} />
                <span>Load into Studio</span>
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
