import { useMemo, useState } from 'react';
import {
  Activity, ArrowRight, Bot, Boxes, CheckCircle2, ChevronDown, Cloud, Code2,
  FileArchive, Globe2, Headphones, LockKeyhole, Rocket, Search, ShieldCheck,
  Users, Wrench, X,
} from 'lucide-react';
import type { NavSection } from '../../types/devnova';

type Feature = { name: string; description: string; area: string; route?: NavSection; ready?: boolean };
type Group = { title: string; description: string; icon: typeof Code2; features: Feature[] };

const GROUPS: Group[] = [
  { title: 'Advanced Developer Features', description: 'Design, inspect, test and package projects from one workspace.', icon: Code2, features: [
    { name: 'Visual Drag & Drop', description: 'Plan screens, buttons, cards and navigation visually. Code generation still needs a connected project and supported editor workflow.', area: 'Studio', route: 'studio', ready: true },
    { name: 'Visual Database Designer', description: 'Plan tables, relations, collections and schema before connecting a live database.', area: 'Design' },
    { name: 'API Testing Playground', description: 'Prepare API requests and inspect response, headers and authentication requirements.', area: 'Testing' },
    { name: 'Automated Testing Lab', description: 'Organize unit, integration and UI test runs; an execution runner must be configured.', area: 'Testing' },
    { name: 'AI Design-to-Code', description: 'Turn a design brief into a code-generation task in AI Studio.', area: 'AI', route: 'studio', ready: true },
    { name: 'Screenshot-to-Code', description: 'Use a supplied screenshot as a visual reference for a code-generation task.', area: 'AI', route: 'studio', ready: true },
    { name: 'AI Migration Studio', description: 'Plan migration between frameworks and identify files and dependencies that need conversion.', area: 'Migration' },
    { name: 'One-Click Environment Setup', description: 'Create a setup checklist for the selected project; actual provisioning requires a configured runner.', area: 'Cloud' },
    { name: 'AI Build Doctor', description: 'Use the existing AI build-healer workflow to diagnose build errors.', area: 'AI', route: 'apks', ready: true },
    { name: 'Smart Cost Optimizer', description: 'Review cloud and AI usage before connecting billing and provider telemetry.', area: 'Analytics' },
    { name: 'Universal Project Export', description: 'Prepare a complete project ZIP export from the workspace.', area: 'Export' },
    { name: 'Project Recovery Center', description: 'Review recovery and rollback options; restore points depend on connected Git history or backups.', area: 'Recovery', route: 'repositories', ready: true },
    { name: 'AI Release Engineer', description: 'Prepare release checks and verify build artifacts before publishing.', area: 'Release', route: 'apks', ready: true },
  ] },
  { title: 'Advanced AI Features', description: 'AI-assisted project understanding, code changes and quality workflows.', icon: Bot, features: [
    { name: 'AI Autonomous Developer', description: 'Read imported project context, answer code questions and prepare file changes in the Studio review workflow; changes remain staged for your approval.', area: 'AI', route: 'studio', ready: true },
    { name: 'Smart Error Fixer', description: 'Use build logs with the AI Build Healer to diagnose errors and prepare targeted file fixes; review changes before retrying the build.', area: 'AI', route: 'apks', ready: true },
    { name: 'Missing Feature Detector', description: 'Compare project files with feature requests and create a gap-analysis checklist with proposed changes for review.', area: 'AI', route: 'studio', ready: true },
    { name: 'AI Project Rebuilder', description: 'Analyze a legacy project and prepare a staged rebuild plan.', area: 'AI', route: 'studio', ready: true },
    { name: 'AI Error Explainer', description: 'Explain compiler and runtime errors in simpler language.', area: 'AI', route: 'studio', ready: true },
    { name: 'AI Performance Optimizer', description: 'Review performance bottlenecks and propose focused optimizations.', area: 'AI', route: 'studio', ready: true },
    { name: 'AI Accessibility Checker', description: 'Review UI code for labels, contrast, keyboard access and semantics.', area: 'AI', route: 'studio', ready: true },
    { name: 'AI Theme Generator', description: 'Create a theme brief and apply design changes through the staged editor.', area: 'AI', route: 'studio', ready: true },
    { name: 'AI Multi-Language Translator', description: 'Plan localization strings and language resources for a project.', area: 'AI' },
    { name: 'AI Database Migration Assistant', description: 'Plan a safe schema migration and identify backup and compatibility checks.', area: 'AI' },
    { name: 'AI Code Explainer', description: 'Explain the purpose, flow, dependencies and key functions of a selected project file using its source context.', area: 'AI', route: 'studio', ready: true },
    { name: 'AI Auto Documentation', description: 'Generate README, setup notes, API references and module documentation as reviewable project files.', area: 'AI', route: 'studio', ready: true },
    { name: 'AI Project Migration', description: 'Inspect older Flutter/Android versions, detect incompatible dependencies and prepare a migration plan with staged edits.', area: 'Migration', route: 'studio', ready: true },
  ] },
  { title: 'Advanced Build Center', description: 'Manage build runs, inspect logs and compare release artifacts.', icon: Wrench, features: [
    { name: 'Cloud Build Queue', description: 'Track multiple build jobs and their queued/running/completed states; concurrent execution requires connected CI workers.', area: 'Build', route: 'apks', ready: true },
    { name: 'Live Build Logs', description: 'Inspect build output and error logs from connected GitHub Actions or build runs.', area: 'Build', route: 'apks', ready: true },
    { name: 'Build Comparison', description: 'Compare build metadata, versions, artifact sizes and available reports between runs.', area: 'Build', route: 'apks', ready: true },
    { name: 'Automatic Build Retry', description: 'Retry eligible failed runs with bounded attempts; review changes and avoid retry loops.', area: 'Build', route: 'apks', ready: true },
  ] },
  { title: 'Cloud & API Integration Center', description: 'Configure service credentials and validate project integration settings.', icon: Cloud, features: [
    { name: 'Firebase Configuration Wizard', description: 'Validate Firebase app configuration, project identifiers and required Android files before integration.', area: 'Integrations', route: 'secrets', ready: true },
    { name: 'Agora Integration Center', description: 'Store Agora App ID/token settings securely and prepare voice/video SDK configuration.', area: 'Integrations', route: 'secrets', ready: true },
    { name: 'Cloudinary Media Center', description: 'Store Cloudinary cloud name and API credentials securely and prepare upload configuration.', area: 'Integrations', route: 'secrets', ready: true },
    { name: 'Supabase Integration', description: 'Configure Supabase URL and public client key; server-only secrets must stay on a backend.', area: 'Integrations', route: 'secrets', ready: true },
    { name: 'Secrets Manager & Environment Profiles', description: 'Save as many named environment variables and profiles as needed in the encrypted vault; choose dev/staging/production and inject only selected values during a build.', area: 'Security', route: 'secrets', ready: true },
  ] },
  { title: 'Professional Cloud Infrastructure', description: 'Cloud build and artifact capabilities that require provider configuration.', icon: Cloud, features: [
    { name: 'Cloud Workspace Manager', description: 'Workspace configuration overview; live provisioning requires a cloud provider connection.', area: 'Cloud' },
    { name: 'Build Worker Auto Scaling', description: 'Capacity policy for build workers; requires a managed worker service.', area: 'Build' },
    { name: 'Build Queue Priority', description: 'Define queue priority policy for a connected build service.', area: 'Build' },
    { name: 'Build Cancellation', description: 'Cancel supported GitHub Actions runs from the build workflow.', area: 'Build', route: 'apks', ready: true },
    { name: 'Build Retry Manager', description: 'Plan retry rules for transient build failures.', area: 'Build' },
    { name: 'Build Cache', description: 'Configure cache strategy in the CI workflow.', area: 'Build', route: 'apks', ready: true },
    { name: 'Artifact Storage', description: 'Review artifact storage through connected release workflows.', area: 'Build', route: 'apks', ready: true },
    { name: 'Server Resource Monitoring', description: 'Live CPU, memory and disk metrics require a monitoring agent.', area: 'Monitoring' },
    { name: 'Automatic Worker Recovery', description: 'Recovery policy for managed workers; requires infrastructure integration.', area: 'Cloud' },
    { name: 'Build Timeout Protection', description: 'Configure timeout limits in the CI workflow.', area: 'Build', route: 'apks', ready: true },
    { name: 'Project Storage Quotas', description: 'Storage quota policy requires a connected storage backend.', area: 'Storage' },
  ] },
  { title: 'Team & Collaboration Center', description: 'Shared development workflows and team governance.', icon: Users, features: [
    { name: 'Team Workspace', description: 'A shared workspace requires team identity and database rules to be configured.', area: 'Team' },
    { name: 'Invite Developer', description: 'Invite flow requires an email delivery and membership backend.', area: 'Team' },
    { name: 'Team Roles & Permissions', description: 'Define least-privilege roles before enabling shared access.', area: 'Security', route: 'secrets', ready: true },
    { name: 'Real-Time Collaborative Coding', description: 'Requires a realtime collaboration service and conflict handling.', area: 'Team' },
    { name: 'Shared AI Conversations', description: 'Shared chat history requires team-scoped storage and access rules.', area: 'Team' },
    { name: 'Team Project Activity', description: 'Activity feed requires team audit events.', area: 'Team' },
    { name: 'Code Review Comments', description: 'Use connected GitHub pull requests and review discussions.', area: 'GitHub', route: 'repositories', ready: true },
    { name: 'Task Assignment', description: 'Assign work after a team/task backend is connected.', area: 'Team' },
    { name: 'Team Notifications', description: 'Team notifications require membership and delivery configuration.', area: 'Team' },
    { name: 'Shared Project Templates', description: 'Start from the existing project template catalog.', area: 'Templates', route: 'dashboard', ready: true },
  ] },
  { title: 'App Publishing Center', description: 'Release preparation and validation for Android applications.', icon: Rocket, features: [
    { name: 'Google Play Release Checklist', description: 'Track store listing, policy, testing and release readiness.', area: 'Publishing', route: 'apks', ready: true },
    { name: 'App Bundle Validation', description: 'Validate an uploaded AAB with a configured Android toolchain.', area: 'Publishing' },
    { name: 'Version Management', description: 'Manage version name and version code in project settings.', area: 'Publishing', route: 'settings', ready: true },
    { name: 'Release Track Management', description: 'Manage internal, closed, open and production track plans.', area: 'Publishing' },
    { name: 'Internal Testing Release', description: 'Prepare an internal testing release; Play Console credentials are required.', area: 'Publishing' },
    { name: 'Beta Testing Management', description: 'Prepare beta testing groups and rollout notes.', area: 'Publishing' },
    { name: 'Release Approval Workflow', description: 'Define human approval gates before production release.', area: 'Governance' },
    { name: 'App Signing Verification', description: 'Review signing configuration and artifact identity.', area: 'Security', route: 'secrets', ready: true },
    { name: 'App Screenshot Generator', description: 'Plan store screenshots and device-specific layouts.', area: 'Assets' },
    { name: 'Release History', description: 'Review available build and release history.', area: 'Publishing', route: 'apks', ready: true },
  ] },
  { title: 'Advanced Monitoring & Analytics', description: 'Operational metrics and alerts; live telemetry needs provider agents.', icon: Activity, features: [
    { name: 'Live Application Monitoring', description: 'Requires an application monitoring SDK or agent.', area: 'Monitoring' },
    { name: 'Crash Analytics', description: 'Crash reporting requires a configured crash analytics provider.', area: 'Monitoring' },
    { name: 'API Response Time', description: 'Requires API instrumentation and a metrics backend.', area: 'Monitoring' },
    { name: 'Database Performance', description: 'Requires database metrics access.', area: 'Monitoring' },
    { name: 'Build Duration Analytics', description: 'Analyze durations from connected build runs.', area: 'Build', route: 'apks', ready: true },
    { name: 'Build Failure Trends', description: 'Review failure history from connected CI runs.', area: 'Build', route: 'apks', ready: true },
    { name: 'User Activity Analytics', description: 'Requires privacy-reviewed application analytics.', area: 'Analytics' },
    { name: 'Storage Analytics', description: 'Requires storage provider usage metrics.', area: 'Analytics' },
    { name: 'Cloud Cost Analytics', description: 'Requires cloud billing export or provider API access.', area: 'Analytics' },
    { name: 'AI Token Consumption', description: 'Review AI usage counters available in the workspace.', area: 'AI', route: 'dashboard', ready: true },
    { name: 'Provider Performance Comparison', description: 'Compare providers after collecting consistent latency and cost data.', area: 'AI' },
    { name: 'Automatic Performance Alerts', description: 'Requires alert thresholds and a notification provider.', area: 'Monitoring' },
  ] },
  { title: 'DevNova Marketplace', description: 'Catalog and import starting points for your projects.', icon: Boxes, features: [
    { name: 'Android App Templates', description: 'Browse Android starter templates.', area: 'Templates', route: 'dashboard', ready: true },
    { name: 'Flutter Templates', description: 'Browse Flutter starter templates.', area: 'Templates', route: 'dashboard', ready: true },
    { name: 'React Native Templates', description: 'Marketplace catalog integration required.', area: 'Marketplace' },
    { name: 'UI Component Marketplace', description: 'A curated component catalog requires marketplace content.', area: 'Marketplace' },
    { name: 'Backend Starter Kits', description: 'Browse available backend integration patterns.', area: 'Marketplace' },
    { name: 'API Integration Marketplace', description: 'Provider catalog and secure install flow required.', area: 'Marketplace' },
    { name: 'Developer Plugins', description: 'Plugin registry and permission review required.', area: 'Marketplace' },
    { name: 'Community Extensions', description: 'Community publishing and review workflow required.', area: 'Marketplace' },
    { name: 'Free & Premium Templates', description: 'Template catalog with entitlement checks required.', area: 'Marketplace' },
    { name: 'One-Click Project Import', description: 'Import supported projects into the workspace.', area: 'Import', route: 'repositories', ready: true },
  ] },
  { title: 'Enterprise-Level Security', description: 'Security governance and compliance controls.', icon: LockKeyhole, features: [
    { name: 'Dependency License Checker', description: 'Requires dependency inventory and license policy data.', area: 'Security' },
    { name: 'Software Bill of Materials (SBOM)', description: 'Generate an SBOM with a configured package scanner.', area: 'Security' },
    { name: 'Container Image Scanner', description: 'Requires container image registry access and scanner integration.', area: 'Security' },
    { name: 'Secret Rotation History', description: 'Review secret governance; automated rotation needs provider integrations.', area: 'Security', route: 'secrets', ready: true },
    { name: 'Database Access Audit', description: 'Requires database audit log integration.', area: 'Security' },
    { name: 'Data Retention Controls', description: 'Retention policy controls require backend enforcement.', area: 'Governance' },
    { name: 'Backup Encryption', description: 'Encrypted backup policy requires configured backup storage.', area: 'Security' },
    { name: 'Permission Change Alerts', description: 'Requires audit event subscriptions and notifications.', area: 'Security' },
    { name: 'Admin Approval Workflows', description: 'Approval gates require server-side role enforcement.', area: 'Governance' },
    { name: 'Disaster Recovery Center', description: 'Recovery plans and tested backups require infrastructure setup.', area: 'Recovery' },
  ] },
  { title: 'Professional Support Center', description: 'Support intake and incident response workflows.', icon: Headphones, features: [
    { name: 'AI Support Assistant', description: 'Use the existing AI assistant for technical questions.', area: 'AI', route: 'studio', ready: true },
    { name: 'Live Support Tickets', description: 'Ticketing provider and support team integration required.', area: 'Support' },
    { name: 'Bug Report Submission', description: 'Prepare reproducible bug reports from project diagnostics.', area: 'Support', route: 'studio', ready: true },
    { name: 'Incident History', description: 'Incident records require a support/monitoring backend.', area: 'Support' },
  ] },
  { title: 'AI Project Operations', description: 'Migration, export, recovery and release helper workflows.', icon: Wrench, features: [
    { name: 'Project Export ZIP', description: 'Package the current workspace files for transfer.', area: 'Export' },
    { name: 'Framework Compatibility Review', description: 'Review dependency and framework compatibility before a migration.', area: 'Migration' },
    { name: 'Release Readiness Review', description: 'Check version, signing, build workflow and release artifacts.', area: 'Release', route: 'apks', ready: true },
  ] },
];

export function ProfessionalWorkspaceView({ onNavigate }: { onNavigate: (section: NavSection) => void }) {
  const [query, setQuery] = useState('');
  const [onlyReady, setOnlyReady] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [activeGroup, setActiveGroup] = useState('All features');
  const groups = useMemo(() => GROUPS.map((g) => ({ ...g, features: g.features.filter((f) =>
    (!onlyReady || f.ready) && (!query.trim() || `${f.name} ${f.description} ${g.title}`.toLowerCase().includes(query.toLowerCase()))
  ) })).filter((g) => (activeGroup === 'All features' || g.title === activeGroup) && g.features.length), [query, onlyReady, activeGroup]);
  const total = GROUPS.reduce((n, g) => n + g.features.length, 0);
  const ready = GROUPS.reduce((n, g) => n + g.features.filter((f) => f.ready).length, 0);

  return <div className="h-full overflow-y-auto p-4 md:p-7 space-y-6">
    <header className="rounded-2xl border border-[var(--dn-border)] p-5 md:p-7" style={{ background: 'linear-gradient(125deg, color-mix(in srgb, var(--dn-accent) 18%, var(--dn-surface)), var(--dn-surface))' }}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl"><div className="text-xs uppercase tracking-[.22em] font-semibold" style={{ color: 'var(--dn-accent)' }}>DevNova AI / Professional</div>
          <h1 className="text-2xl md:text-3xl font-bold mt-2">Professional Workspace</h1>
          <p className="text-sm mt-2 text-[var(--dn-muted)]">One control center for development, AI workflows, cloud operations, publishing, collaboration and security.</p>
        </div>
        <div className="flex gap-2"><div className="rounded-xl border border-[var(--dn-border)] bg-[var(--dn-surface)] px-4 py-3"><div className="text-2xl font-bold tabular-nums">{total}</div><div className="text-xs text-[var(--dn-muted)]">Catalogued features</div></div><div className="rounded-xl border border-[var(--dn-border)] bg-[var(--dn-surface)] px-4 py-3"><div className="text-2xl font-bold tabular-nums">{ready}</div><div className="text-xs text-[var(--dn-muted)]">Linked to current modules</div></div></div>
      </div>
      <div className="mt-5 flex flex-wrap gap-2"><button onClick={() => onNavigate('studio')} className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold text-white" style={{ background: 'var(--dn-accent)' }}>Open AI Studio <ArrowRight size={15}/></button><button onClick={() => onNavigate('apks')} className="rounded-lg border border-[var(--dn-border)] px-4 py-2 text-sm">Open Build Center</button></div>
    </header>
    <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
      <div className="dn-glass rounded-xl border border-[var(--dn-border)] p-4"><div className="flex items-center gap-2 text-sm font-semibold"><CheckCircle2 size={16} className="text-emerald-400"/> Existing workspace modules</div><p className="text-xs text-[var(--dn-muted)] mt-2">AI Studio, GitHub repositories, build vault, settings and security tools remain connected to their current screens.</p></div>
      <div className="dn-glass rounded-xl border border-[var(--dn-border)] p-4"><div className="flex items-center gap-2 text-sm font-semibold"><Globe2 size={16}/> External integrations</div><p className="text-xs text-[var(--dn-muted)] mt-2">Cloud provisioning, Play publishing, monitoring and ticketing need provider credentials and server-side services.</p></div>
      <div className="dn-glass rounded-xl border border-[var(--dn-border)] p-4"><div className="flex items-center gap-2 text-sm font-semibold"><ShieldCheck size={16}/> Honest readiness</div><p className="text-xs text-[var(--dn-muted)] mt-2">A linked feature opens its existing module. Other items are clearly marked as requiring integration, not shown as live services.</p></div>
    </section>
    <section className="space-y-3">
      <div className="flex flex-col md:flex-row gap-3 md:items-center md:justify-between"><div><h2 className="text-lg font-bold">Feature catalog</h2><p className="text-xs text-[var(--dn-muted)]">Search all professional capabilities and open the modules already present.</p></div><label className="relative block md:w-72"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--dn-muted)]"/><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search features..." className="w-full rounded-lg border border-[var(--dn-border)] bg-[var(--dn-surface)] py-2 pl-9 pr-3 text-sm outline-none focus:ring-1" /></label></div>
      <div className="flex flex-wrap items-center gap-2"><button onClick={() => setActiveGroup('All features')} className={`rounded-full px-3 py-1.5 text-xs border ${activeGroup === 'All features' ? 'font-semibold' : 'text-[var(--dn-muted)]'}`} style={activeGroup === 'All features' ? { borderColor: 'var(--dn-accent)', color: 'var(--dn-accent)' } : { borderColor: 'var(--dn-border)' }}>All features</button>{GROUPS.map((g) => <button key={g.title} onClick={() => setActiveGroup(g.title)} className={`rounded-full px-3 py-1.5 text-xs border ${activeGroup === g.title ? 'font-semibold' : 'text-[var(--dn-muted)]'}`} style={activeGroup === g.title ? { borderColor: 'var(--dn-accent)', color: 'var(--dn-accent)' } : { borderColor: 'var(--dn-border)' }}>{g.title.replace(' Center', '').replace('Professional ', '')}</button>)}<label className="ml-auto flex items-center gap-2 text-xs text-[var(--dn-muted)]"><input type="checkbox" checked={onlyReady} onChange={(e) => setOnlyReady(e.target.checked)}/> Linked modules only</label></div>
      {groups.length === 0 && <div className="rounded-xl border border-dashed border-[var(--dn-border)] p-8 text-center text-sm text-[var(--dn-muted)]">No features match this search.</div>}
      <div className="space-y-4">{groups.map((g) => { const Icon = g.icon; return <section key={g.title} className="rounded-xl border border-[var(--dn-border)] overflow-hidden"><div className="flex items-center gap-3 p-4 bg-[var(--dn-surface-2)]"><div className="rounded-lg p-2" style={{ color: 'var(--dn-accent)', background: 'color-mix(in srgb, var(--dn-accent) 12%, transparent)' }}><Icon size={19}/></div><div className="min-w-0 flex-1"><h3 className="font-semibold text-sm">{g.title}</h3><p className="text-xs text-[var(--dn-muted)] mt-0.5">{g.description}</p></div><span className="text-xs text-[var(--dn-muted)]">{g.features.length}</span></div><div className="divide-y divide-[var(--dn-border)]">{g.features.map((f) => { const open = expanded === f.name; return <div key={f.name} className="px-4 py-3"><div className="flex items-center gap-3"><div className="min-w-0 flex-1"><div className="font-medium text-sm">{f.name}</div><div className="text-[11px] text-[var(--dn-muted)] mt-0.5">{f.area}</div></div><span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-semibold ${f.ready ? 'text-emerald-400 bg-emerald-500/10' : 'text-amber-400 bg-amber-500/10'}`}>{f.ready ? 'Linked module' : 'Integration needed'}</span><button aria-label={`Details for ${f.name}`} onClick={() => setExpanded(open ? null : f.name)} className="p-2 rounded-lg hover:bg-[var(--dn-surface-2)]">{open ? <X size={15}/> : <ChevronDown size={15}/>}</button></div>{open && <div className="mt-3 ml-0 md:ml-2 rounded-lg bg-[var(--dn-surface-2)] p-3"><p className="text-sm text-[var(--dn-muted)]">{f.description}</p>{f.route && <button onClick={() => onNavigate(f.route!)} className="mt-3 inline-flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--dn-accent)' }}>Open {f.route === 'studio' ? 'AI Studio' : f.route === 'apks' ? 'Build Vault' : f.route === 'repositories' ? 'Repositories' : f.route === 'settings' ? 'Settings' : f.route === 'secrets' ? 'Security' : 'Dashboard'} <ArrowRight size={13}/></button>}</div>}</div>; })}</div></section>; })}</div>
    </section>
    <footer className="flex items-start gap-2 rounded-xl border border-[var(--dn-border)] p-4 text-xs text-[var(--dn-muted)]"><FileArchive size={16} className="shrink-0 mt-0.5"/><p>This workspace update adds a feature catalog and navigation to existing modules. Features marked “Integration needed” are documented entry points, not claims that cloud infrastructure, marketplace services, monitoring agents or external support systems are already provisioned.</p></footer>
  </div>;
}
