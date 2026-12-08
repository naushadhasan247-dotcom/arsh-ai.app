import { useEffect, useMemo, useState } from 'react';
import { Activity, Bot, Bug, CheckCircle2, CloudUpload, Code2, ExternalLink, Gauge, Globe, Link2, Loader2, Search, ShieldCheck, Sparkles, TestTube2, TriangleAlert, AlertOctagon, Server, GitPullRequest, SlidersHorizontal } from 'lucide-react';
import { runAiQualitySuite } from '../../services/aiAgent';
import type { ProjectFile } from '../../types/devnova';

type ToolId = 'engineer' | 'browser' | 'review' | 'deploy' | 'performance' | 'seo' | 'crashes' | 'environments';
type Finding = { level: 'error' | 'warning' | 'info'; message: string };
const API = 'https://api.grexlabs.in/v1/chat/completions';

async function askAi(prompt: string): Promise<string> {
  const response = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'auto:free', messages: [{ role: 'system', content: 'You are DevNova Engineering AI. Give actionable, secure, concise engineering guidance. Never claim you executed code, tests, deployment, or scans unless a tool actually did so.' }, { role: 'user', content: prompt }] }) });
  if (!response.ok) throw new Error(`AI service returned HTTP ${response.status}.`);
  const data = await response.json();
  const result = data?.choices?.[0]?.message?.content;
  if (typeof result !== 'string' || !result.trim()) throw new Error('AI returned an empty response.');
  return result;
}

function auditHtml(html: string): Finding[] {
  const findings: Finding[] = [];
  if (!html.trim()) return [{ level: 'info', message: 'Paste HTML source to start the SEO and markup audit.' }];
  const doc = new DOMParser().parseFromString(html, 'text/html');
  if (!doc.documentElement.lang) findings.push({ level: 'error', message: 'Missing lang attribute on <html>.' });
  if (!doc.title.trim()) findings.push({ level: 'error', message: 'Missing or empty <title>.' });
  else if (doc.title.length > 60) findings.push({ level: 'warning', message: `Title is ${doc.title.length} characters; consider keeping it near 50–60.` });
  const description = doc.querySelector('meta[name="description"]')?.getAttribute('content')?.trim();
  if (!description) findings.push({ level: 'error', message: 'Missing meta description.' });
  else if (description.length > 160) findings.push({ level: 'warning', message: 'Meta description is longer than 160 characters.' });
  if (!doc.querySelector('meta[name="viewport"]')) findings.push({ level: 'error', message: 'Missing responsive viewport metadata.' });
  if (!doc.querySelector('link[rel="canonical"]')) findings.push({ level: 'warning', message: 'Missing canonical URL.' });
  if (!doc.querySelector('meta[property="og:title"]')) findings.push({ level: 'warning', message: 'Missing Open Graph title.' });
  if (!doc.querySelector('meta[property="og:description"]')) findings.push({ level: 'warning', message: 'Missing Open Graph description.' });
  if (!doc.querySelector('meta[property="og:image"]')) findings.push({ level: 'warning', message: 'Missing Open Graph image.' });
  if (!doc.querySelector('meta[name="twitter:card"]')) findings.push({ level: 'warning', message: 'Missing Twitter card metadata.' });
  if (doc.querySelector('meta[name="robots"]')?.getAttribute('content')?.toLowerCase().includes('noindex')) findings.push({ level: 'warning', message: 'Robots metadata contains noindex; search engines may exclude this page.' });
  if (doc.querySelectorAll('h1').length === 0) findings.push({ level: 'warning', message: 'No H1 heading found.' });
  if (doc.querySelectorAll('h1').length > 1) findings.push({ level: 'warning', message: 'Multiple H1 headings found; verify heading hierarchy.' });
  const images = [...doc.querySelectorAll('img')];
  const missingAlt = images.filter((img) => !img.hasAttribute('alt'));
  if (missingAlt.length) findings.push({ level: 'error', message: `${missingAlt.length} image(s) are missing alt attributes.` });
  const anchors = [...doc.querySelectorAll('a')];
  const noHref = anchors.filter((a) => !a.getAttribute('href')?.trim());
  if (noHref.length) findings.push({ level: 'warning', message: `${noHref.length} anchor(s) have no href.` });
  if (!findings.length) findings.push({ level: 'info', message: 'No issues found in the local HTML checks.' });
  return findings;
}

export function EngineeringCenterView() {
  const [active, setActive] = useState<ToolId>('engineer');
  const [prompt, setPrompt] = useState('');
  const [code, setCode] = useState('');
  const [html, setHtml] = useState('');
  const [url, setUrl] = useState('');
  const [result, setResult] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [findings, setFindings] = useState<Finding[]>([]);
  const [metrics, setMetrics] = useState<{ name: string; value: string }[]>([]);
  const [repo, setRepo] = useState('');
  const [linkResults, setLinkResults] = useState<string[]>([]);
  type CrashEvent = { id: string; message: string; stack: string; platform: string; device: string; os: string; browser: string; createdAt: string; source: string };
  const [crashes, setCrashes] = useState<CrashEvent[]>([]);
  const [selectedCrash, setSelectedCrash] = useState('');
  const [manualCrash, setManualCrash] = useState('');
  const [envText, setEnvText] = useState({ development: '', staging: '', production: '' });
  const [envSource, setEnvSource] = useState<'development' | 'staging' | 'production'>('development');
  const [envTarget, setEnvTarget] = useState<'development' | 'staging' | 'production'>('staging');
  const [envDiff, setEnvDiff] = useState<{ key: string; values: Record<string, string>; status: string }[]>([]);

  const tools: { id: ToolId; label: string; desc: string; icon: typeof Bot }[] = [
    { id: 'engineer', label: 'Autonomous Project Engineer', desc: 'Plan changes and generate a safe project implementation plan.', icon: Bot },
    { id: 'browser', label: 'Browser Testing Agent', desc: 'Check a public page response and produce a browser test checklist.', icon: TestTube2 },
    { id: 'review', label: 'Code Review Pro', desc: 'Review pasted source for bugs, security and maintainability.', icon: ShieldCheck },
    { id: 'deploy', label: 'Deployment Center', desc: 'Prepare deployment guidance and open supported hosting dashboards.', icon: CloudUpload },
    { id: 'performance', label: 'Performance Monitor', desc: 'Inspect current browser performance entries and get optimization advice.', icon: Gauge },
    { id: 'seo', label: 'SEO & HTML Inspector', desc: 'Validate metadata, HTML structure, images and link attributes.', icon: Search },
    { id: 'crashes', label: 'Error & Crash Intelligence', desc: 'Collect browser runtime errors, inspect stack traces and generate AI root-cause and fix/PR suggestions.', icon: AlertOctagon },
    { id: 'environments', label: 'Multi-Environment Config Diff', desc: 'Compare Development, Staging and Production keys, detect missing values and safely sync selected entries.', icon: SlidersHorizontal },
  ];
  const seoFindings = useMemo(() => auditHtml(html), [html]);
  useEffect(() => {
    const addCrash = (message: string, stack: string, source: string) => {
      const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
      const event: CrashEvent = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, message, stack, platform: 'Web', device: nav.userAgentData?.platform || navigator.platform || 'Unknown device', os: navigator.userAgent, browser: navigator.userAgent, createdAt: new Date().toISOString(), source };
      setCrashes((previous) => [event, ...previous].slice(0, 100));
      setSelectedCrash(event.id);
    };
    const onError = (event: ErrorEvent) => addCrash(event.message || 'Uncaught browser error', event.error?.stack || `${event.filename || ''}:${event.lineno || 0}:${event.colno || 0}`, 'window.error');
    const onRejection = (event: PromiseRejectionEvent) => { const reason = event.reason; addCrash(reason?.message || String(reason || 'Unhandled promise rejection'), reason?.stack || '', 'unhandledrejection'); };
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => { window.removeEventListener('error', onError); window.removeEventListener('unhandledrejection', onRejection); };
  }, []);
  const parseEnv = (raw: string) => Object.fromEntries(raw.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#') && line.includes('=')).map((line) => { const i = line.indexOf('='); return [line.slice(0, i).trim().replace(/^export\s+/, ''), line.slice(i + 1).trim().replace(/^['\"]|['\"]$/g, '')]; }).filter(([key]) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(key)));
  const compareEnvironments = () => {
    const parsed = { development: parseEnv(envText.development), staging: parseEnv(envText.staging), production: parseEnv(envText.production) };
    const keys = [...new Set(Object.values(parsed).flatMap((values) => Object.keys(values)))].sort();
    setEnvDiff(keys.map((key) => { const values = { development: parsed.development[key] || '', staging: parsed.staging[key] || '', production: parsed.production[key] || '' }; const present = Object.values(values).filter(Boolean).length; const status = present < 3 ? 'Missing in one or more environments' : new Set(Object.values(values)).size > 1 ? 'Values differ' : 'Matched'; return { key, values, status }; }));
  };
  const syncMissingEnvKeys = () => {
    if (envSource === envTarget) return;
    const source = parseEnv(envText[envSource]); const target = parseEnv(envText[envTarget]);
    const missing = Object.entries(source).filter(([key]) => !(key in target));
    if (!missing.length) { setError(`No missing keys in ${envTarget}.`); return; }
    const next = `${envText[envTarget].trim()}${envText[envTarget].trim() ? '\n' : ''}${missing.map(([key, value]) => `${key}=${value}`).join('\n')}`;
    setEnvText((previous) => ({ ...previous, [envTarget]: next }));
    setError('');
    setResult(`Added ${missing.length} missing key(s) from ${envSource} to ${envTarget} in the editor. Values remain masked in the comparison table. Review environment-specific secrets before saving or deploying.`);
    compareEnvironments();
  };
  const addManualCrash = () => {
    if (!manualCrash.trim()) return;
    const lines = manualCrash.trim().split('\n');
    const event: CrashEvent = { id: `${Date.now()}`, message: lines[0].slice(0, 500), stack: lines.slice(1).join('\n'), platform: /android|kotlin|java\./i.test(manualCrash) ? 'Android/APK (imported)' : 'Imported', device: 'Not provided', os: 'Not provided', browser: 'Not provided', createdAt: new Date().toISOString(), source: 'Manual/imported log' };
    setCrashes((previous) => [event, ...previous].slice(0, 100)); setSelectedCrash(event.id); setManualCrash('');
  };
  const analyzeCrash = (event: CrashEvent) => void runAi(`Analyze this runtime crash. Explain likely root cause, confidence, affected platform/device/OS, relevant stack frames, reproduction steps, minimal safe fix, regression tests, and a GitHub PR title/body plus suggested patch. Do not claim to have created a PR or applied a fix.\nPlatform: ${event.platform}\nDevice: ${event.device}\nOS/User-Agent: ${event.os}\nBrowser: ${event.browser}\nSource: ${event.source}\nMessage: ${event.message}\nStack trace:\n${event.stack}`);

  const runAi = async (task: string) => {
    setBusy(true); setError(''); setResult('');
    try { setResult(await askAi(task)); } catch (e) { setError(e instanceof Error ? e.message : 'Request failed.'); } finally { setBusy(false); }
  };
  const runBrowserCheck = async () => {
    if (!url.trim()) return;
    setBusy(true); setError(''); setResult('');
    try {
      const parsed = new URL(url);
      if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Only HTTP and HTTPS URLs are supported.');
      const response = await fetch(parsed.href, { method: 'HEAD', mode: 'cors', redirect: 'follow' });
      setResult(`HTTP status: ${response.status} ${response.statusText}\nFinal URL: ${response.url}\nContent-Type: ${response.headers.get('content-type') || 'Not exposed'}\n\nThis is a basic reachability check only. Browser CORS policies may block checks; it does not replace full Playwright or cross-browser testing.`);
    } catch (e) { setError(`${e instanceof Error ? e.message : 'Could not check URL.'} The target may block browser CORS. For reliable broken-link and browser testing, connect a server-side crawler or Playwright runner.`); }
    finally { setBusy(false); }
  };
  const runPerformance = () => {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    const resources = performance.getEntriesByType('resource');
    const rows = [
      { name: 'DOM interactive', value: nav ? `${Math.round(nav.domInteractive)} ms` : 'Unavailable' },
      { name: 'DOM content loaded', value: nav ? `${Math.round(nav.domContentLoadedEventEnd)} ms` : 'Unavailable' },
      { name: 'Page load event', value: nav ? `${Math.round(nav.loadEventEnd)} ms` : 'Unavailable' },
      { name: 'Resource requests', value: String(resources.length) },
      { name: 'Transferred resource size', value: `${(resources.reduce((n, r) => n + (r.transferSize || 0), 0) / 1024).toFixed(1)} KB (where exposed)` },
    ];
    setMetrics(rows); setError(''); setResult('Browser Performance API snapshot for the currently open DevNova page. This is not a Lighthouse score or a remote-site audit.');
  };
  const runSeo = () => { setFindings(seoFindings); setLinkResults([]); setError(''); setResult('Local HTML metadata and structure checks completed. Use Check Links to test destinations that permit browser requests.'); };
  const checkLinks = async () => {
    setBusy(true); setError(''); setLinkResults([]);
    try {
      const parsed = new DOMParser().parseFromString(html, 'text/html');
      const base = url.trim() ? new URL(url) : new URL(window.location.href);
      const links = [...new Set([...parsed.querySelectorAll('a[href]')].map((a) => a.getAttribute('href') || '').filter((href) => href && !href.startsWith('#') && !/^(mailto:|tel:|javascript:)/i.test(href)))].slice(0, 30);
      if (!links.length) { setLinkResults(['No testable links found in the pasted HTML.']); return; }
      const checks = await Promise.all(links.map(async (href) => {
        try { const target = new URL(href, base); const response = await fetch(target.href, { method: 'HEAD', mode: 'cors' }); return `${response.ok ? 'OK' : 'HTTP ' + response.status} — ${target.href}`; }
        catch { return `UNVERIFIED (CORS/network blocked) — ${new URL(href, base).href}`; }
      }));
      setLinkResults(checks);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not parse links.'); }
    finally { setBusy(false); }
  };
  const runQuality = async (mode: 'planner' | 'bugs' | 'security' | 'tests') => {
    setBusy(true); setError(''); setResult('');
    try {
      const files: ProjectFile[] = [{ path: 'review-input.txt', content: code || prompt, originalContent: '', sha: null, action: 'create' }];
      const response = await runAiQualitySuite({ mode, files, extraConfig: { source: 'Engineering Center' } });
      setResult([response.report, ...response.checklist.map((item) => `• ${item}`), response.changes.length ? `\nProposed file changes: ${response.changes.length}. Review and stage them in AI Studio before applying.` : ''].filter(Boolean).join('\n'));
    } catch (e) { setError(e instanceof Error ? e.message : 'AI quality task failed. Check sign-in and server configuration.'); }
    finally { setBusy(false); }
  };
  const field = 'w-full rounded-xl border border-[var(--dn-border)] bg-[var(--dn-surface)] px-3 py-3 text-sm text-[var(--dn-text)] outline-none focus:border-[var(--dn-accent)]';
  const button = 'inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:opacity-50';

  return <div className="h-full w-full overflow-y-auto p-4 pb-24 sm:p-7">
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3"><div><div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[.2em]" style={{ color: 'var(--dn-accent)' }}><Sparkles size={14}/> DevNova Engineering</div><h1 className="text-2xl font-bold sm:text-3xl">Engineering & Quality Center</h1><p className="mt-1 text-sm" style={{ color: 'var(--dn-muted)' }}>AI-assisted development, testing, SEO, deployment planning and performance checks.</p></div><span className="rounded-full border px-3 py-1.5 text-xs" style={{ borderColor: 'var(--dn-border)', color: 'var(--dn-muted)' }}>8 engineering tools</span></header>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{tools.map(({ id, label, desc, icon: Icon }) => <button key={id} onClick={() => { setActive(id); setError(''); setResult(''); }} className="rounded-2xl border p-4 text-left transition hover:-translate-y-0.5" style={{ background: active === id ? 'var(--dn-surface-2)' : 'var(--dn-surface)', borderColor: active === id ? 'var(--dn-accent)' : 'var(--dn-border)' }}><div className="mb-3 flex items-center justify-between"><span className="rounded-xl p-2" style={{ background: 'var(--dn-surface-2)', color: 'var(--dn-accent)' }}><Icon size={19}/></span>{active === id && <CheckCircle2 size={17} style={{ color: 'var(--dn-accent)' }}/>}</div><h2 className="text-sm font-semibold">{label}</h2><p className="mt-1 text-xs leading-5" style={{ color: 'var(--dn-muted)' }}>{desc}</p></button>)}</div>
      <section className="rounded-2xl border p-4 sm:p-6" style={{ background: 'var(--dn-surface)', borderColor: 'var(--dn-border)' }}>
        {active === 'engineer' && <div className="space-y-4"><h2 className="flex items-center gap-2 text-lg font-semibold"><Bot size={20}/> Autonomous Project Engineer</h2><p className="text-sm" style={{ color: 'var(--dn-muted)' }}>Describe a feature or bug. AI will create a file-by-file plan and implementation guidance. Review changes before applying them.</p><textarea className={`${field} min-h-32`} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Example: Add a secure user profile page with responsive layout, validation and tests..."/><button className={button} style={{ background: 'var(--dn-accent)', color: 'white' }} disabled={busy || !prompt.trim()} onClick={() => void runAi(`Create a detailed autonomous engineering plan for this project request. Include files to inspect/change, implementation steps, tests, security risks, rollback plan, and acceptance criteria. Do not claim changes were applied.\n\n${prompt}`)}>{busy ? <Loader2 className="animate-spin" size={16}/> : <Sparkles size={16}/>}Generate Project Plan</button></div>}
        {active === 'browser' && <div className="space-y-4"><h2 className="flex items-center gap-2 text-lg font-semibold"><TestTube2 size={20}/> Browser Testing Agent</h2><p className="text-sm" style={{ color: 'var(--dn-muted)' }}>Run a basic HTTP HEAD check, then generate a practical browser test checklist. Full browser automation requires a server-side Playwright runner.</p><input className={field} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com"/><div className="flex flex-wrap gap-2"><button className={button} style={{ background: 'var(--dn-accent)', color: 'white' }} disabled={busy || !url.trim()} onClick={() => void runBrowserCheck()}>{busy ? <Loader2 className="animate-spin" size={16}/> : <Globe size={16}/>}Check URL</button><button className={button} style={{ border: '1px solid var(--dn-border)' }} disabled={busy || !url.trim()} onClick={() => void runAi(`Create a cross-browser, mobile and accessibility test checklist for ${url}. Include forms, navigation, keyboard, console errors, responsive breakpoints and acceptance criteria.`)}>Create Test Checklist</button></div></div>}
        {active === 'review' && <div className="space-y-4"><h2 className="flex items-center gap-2 text-lg font-semibold"><ShieldCheck size={20}/> Code Review Pro</h2><textarea className={`${field} min-h-48 font-mono text-xs`} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Paste code to review..."/><div className="flex flex-wrap gap-2"><button className={button} style={{ background: 'var(--dn-accent)', color: 'white' }} disabled={busy || !code.trim()} onClick={() => void runQuality('bugs')}>{busy ? <Loader2 className="animate-spin" size={16}/> : <Bug size={16}/>}Review Bugs</button><button className={button} style={{ border: '1px solid var(--dn-border)' }} disabled={busy || !code.trim()} onClick={() => void runQuality('security')}>Security Review</button><button className={button} style={{ border: '1px solid var(--dn-border)' }} disabled={busy || !code.trim()} onClick={() => void runQuality('tests')}>Test Suggestions</button></div></div>}
        {active === 'deploy' && <div className="space-y-4"><h2 className="flex items-center gap-2 text-lg font-semibold"><CloudUpload size={20}/> Deployment Center</h2><p className="text-sm" style={{ color: 'var(--dn-muted)' }}>Prepare a deployment checklist and open your hosting provider. Actual publish/rollback needs a connected deployment provider and repository permissions.</p><input className={field} value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="GitHub repository URL (optional)"/><div className="flex flex-wrap gap-2"><button className={button} style={{ background: 'var(--dn-accent)', color: 'white' }} disabled={busy} onClick={() => void runAi(`Create a production deployment plan for this app. Include preflight checks, environment variables, build command, health check, rollback steps and security checklist. Repository: ${repo || 'Not supplied'}. Do not claim deployment was performed.`)}>{busy ? <Loader2 className="animate-spin" size={16}/> : <CloudUpload size={16}/>}Generate Deployment Plan</button><a className={button} style={{ border: '1px solid var(--dn-border)' }} href="https://vercel.com/dashboard" target="_blank" rel="noreferrer">Vercel <ExternalLink size={14}/></a><a className={button} style={{ border: '1px solid var(--dn-border)' }} href="https://github.com" target="_blank" rel="noreferrer">GitHub <ExternalLink size={14}/></a></div></div>}
        {active === 'performance' && <div className="space-y-4"><h2 className="flex items-center gap-2 text-lg font-semibold"><Gauge size={20}/> Performance Monitor</h2><p className="text-sm" style={{ color: 'var(--dn-muted)' }}>Capture Navigation Timing and Resource Timing for this open app. For Core Web Vitals and Lighthouse, run a dedicated lab audit.</p><button className={button} style={{ background: 'var(--dn-accent)', color: 'white' }} onClick={runPerformance}><Activity size={16}/>Capture Performance</button>{metrics.length > 0 && <div className="grid gap-2 sm:grid-cols-2">{metrics.map((m) => <div key={m.name} className="rounded-xl border p-3" style={{ borderColor: 'var(--dn-border)' }}><p className="text-xs" style={{ color: 'var(--dn-muted)' }}>{m.name}</p><p className="mt-1 font-mono text-lg">{m.value}</p></div>)}</div>}</div>}
        {active === 'seo' && <div className="space-y-4"><h2 className="flex items-center gap-2 text-lg font-semibold"><Search size={20}/> SEO & HTML Inspector</h2><p className="text-sm" style={{ color: 'var(--dn-muted)' }}>Paste a page's HTML to check title, description, canonical, Open Graph, heading structure, image alt text and empty links. Broken external destinations need a server-side crawler because browsers enforce CORS.</p><textarea className={`${field} min-h-48 font-mono text-xs`} value={html} onChange={(e) => setHtml(e.target.value)} placeholder="Paste full HTML document here..."/><div className="flex flex-wrap gap-2"><button className={button} style={{ background: 'var(--dn-accent)', color: 'white' }} onClick={runSeo}><Search size={16}/>Validate SEO & HTML</button><button className={button} style={{ border: '1px solid var(--dn-border)' }} disabled={busy || !html.trim()} onClick={() => void checkLinks()}>{busy ? <Loader2 className="animate-spin" size={16}/> : <Link2 size={16}/>}Check Links (max 30)</button></div>{findings.length > 0 && <div className="space-y-2">{findings.map((f, i) => <div key={`${f.message}-${i}`} className="flex gap-2 rounded-xl border p-3 text-sm" style={{ borderColor: 'var(--dn-border)' }}><span className={f.level === 'error' ? 'text-red-400' : f.level === 'warning' ? 'text-amber-400' : 'text-emerald-400'}>{f.level === 'error' ? <TriangleAlert size={17}/> : f.level === 'warning' ? <Link2 size={17}/> : <CheckCircle2 size={17}/>}</span>{f.message}</div>)}</div>}{linkResults.length > 0 && <div className="mt-3 space-y-2"><h3 className="text-sm font-semibold">Link check results</h3>{linkResults.map((item, i) => <p key={`${item}-${i}`} className="break-all rounded-lg border p-2 text-xs" style={{ borderColor: 'var(--dn-border)' }}>{item}</p>)}</div>}</div>}
        {active === 'crashes' && <div className="space-y-4"><h2 className="flex items-center gap-2 text-lg font-semibold"><AlertOctagon size={20}/> Error & Crash Intelligence</h2><p className="text-sm" style={{ color: 'var(--dn-muted)' }}>Captures uncaught JavaScript errors and unhandled promise rejections in this browser session. Import Android/APK or server crash logs below to analyze them. Native Android crash collection requires an Android crash SDK and ingestion endpoint.</p><div className="grid gap-3 sm:grid-cols-3"><div className="rounded-xl border p-3" style={{ borderColor: 'var(--dn-border)' }}><p className="text-xs" style={{ color: 'var(--dn-muted)' }}>Captured / imported</p><p className="text-2xl font-bold">{crashes.length}</p></div><div className="rounded-xl border p-3" style={{ borderColor: 'var(--dn-border)' }}><p className="text-xs" style={{ color: 'var(--dn-muted)' }}>Web runtime</p><p className="text-2xl font-bold">{crashes.filter((c) => c.platform === 'Web').length}</p></div><div className="rounded-xl border p-3" style={{ borderColor: 'var(--dn-border)' }}><p className="text-xs" style={{ color: 'var(--dn-muted)' }}>Android / imported</p><p className="text-2xl font-bold">{crashes.filter((c) => c.platform !== 'Web').length}</p></div></div><div className="space-y-2"><label className="text-sm font-semibold">Import stack trace / Android logcat / server error</label><textarea className={`${field} min-h-28 font-mono text-xs`} value={manualCrash} onChange={(e) => setManualCrash(e.target.value)} placeholder={'NullPointerException: ...\n at com.example.MainActivity...'} /><button className={button} style={{ border: '1px solid var(--dn-border)' }} onClick={addManualCrash} disabled={!manualCrash.trim()}><Activity size={16}/>Import Error Log</button></div><div className="space-y-2"><h3 className="text-sm font-semibold">Crash events & device breakdown</h3>{crashes.map((event) => <div key={event.id} className="rounded-xl border p-3" style={{ borderColor: selectedCrash === event.id ? 'var(--dn-accent)' : 'var(--dn-border)', background: 'var(--dn-surface-2)' }}><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-semibold">{event.message}</p><p className="mt-1 text-xs" style={{ color: 'var(--dn-muted)' }}>{event.platform} · {event.device} · {new Date(event.createdAt).toLocaleString()} · {event.source}</p></div><button className={button} style={{ background: 'var(--dn-accent)', color: 'white' }} disabled={busy} onClick={() => analyzeCrash(event)}><Sparkles size={15}/>AI Root Cause + Fix/PR Suggestion</button></div><details className="mt-2"><summary className="cursor-pointer text-xs">View stack trace and OS details</summary><pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-all text-xs">{event.stack || 'No stack trace supplied'}\n\nOS / User-Agent: {event.os}\nBrowser: {event.browser}</pre></details></div>)}{!crashes.length && <p className="rounded-xl border p-4 text-xs" style={{ borderColor: 'var(--dn-border)', color: 'var(--dn-muted)' }}>No runtime errors captured in this session yet.</p>}</div><p className="text-xs" style={{ color: 'var(--dn-muted)' }}>AI analysis is advisory. Device/OS breakdown is limited to available browser metadata or fields in imported logs. No crash data is uploaded to a central analytics service by this view, and PR creation requires a connected GitHub workflow.</p></div>}
        {active === 'environments' && <div className="space-y-4"><h2 className="flex items-center gap-2 text-lg font-semibold"><SlidersHorizontal size={20}/> Multi-Environment Config Diff Viewer</h2><p className="text-sm" style={{ color: 'var(--dn-muted)' }}>Compare .env-style key/value entries for Development, Staging and Production. Secret values are masked in the diff table. Values are held in this page's memory only; do not paste live production secrets into an untrusted browser session.</p><div className="grid gap-3 lg:grid-cols-3">{(['development','staging','production'] as const).map((env) => <div key={env}><label className="mb-2 block text-xs font-semibold uppercase">{env}</label><textarea className={`${field} min-h-44 font-mono text-xs`} value={envText[env]} onChange={(e) => setEnvText((prev) => ({ ...prev, [env]: e.target.value }))} placeholder={'FIREBASE_PROJECT_ID=...\nRAZORPAY_KEY_ID=...\nJWT_SECRET_EXPIRY=...'} /></div>)}</div><div className="flex flex-wrap gap-2"><button className={button} style={{ background: 'var(--dn-accent)', color: 'white' }} onClick={compareEnvironments}><SlidersHorizontal size={16}/>Compare Environments</button><select className={field} style={{ width: 'auto' }} value={envSource} onChange={(e) => setEnvSource(e.target.value as typeof envSource)}><option value="development">Source: Development</option><option value="staging">Source: Staging</option><option value="production">Source: Production</option></select><select className={field} style={{ width: 'auto' }} value={envTarget} onChange={(e) => setEnvTarget(e.target.value as typeof envTarget)}><option value="development">Target: Development</option><option value="staging">Target: Staging</option><option value="production">Target: Production</option></select><button className={button} style={{ border: '1px solid var(--dn-border)' }} disabled={envSource === envTarget} onClick={syncMissingEnvKeys}><Server size={16}/>Sync Missing Keys</button></div>{envDiff.length > 0 && <div className="overflow-x-auto rounded-xl border" style={{ borderColor: 'var(--dn-border)' }}><table className="w-full min-w-[650px] text-left text-xs"><thead style={{ background: 'var(--dn-surface-2)' }}><tr>{['Key','Development','Staging','Production','Status'].map((h) => <th key={h} className="p-3">{h}</th>)}</tr></thead><tbody>{envDiff.map((row) => <tr key={row.key} className="border-t" style={{ borderColor: 'var(--dn-border)' }}><td className="p-3 font-mono font-semibold">{row.key}</td>{(['development','staging','production'] as const).map((env) => <td key={env} className="p-3 font-mono">{row.values[env] ? /secret|token|password|private|key/i.test(row.key) ? '••••••••' : row.values[env] : <span className="text-amber-400">Missing</span>}</td>)}<td className="p-3"><span className={row.status === 'Matched' ? 'text-emerald-400' : 'text-amber-400'}>{row.status}</span></td></tr>)}</tbody></table></div>}<p className="text-xs" style={{ color: 'var(--dn-muted)' }}>Sync adds only keys missing in the selected target and never overwrites existing values. It edits the text area only; it does not write to hosting providers, Firebase, GitHub Actions or production. Review values manually before exporting or deploying.</p></div>}
      </section>
      {error && <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">{error}</div>}
      {result && <section className="rounded-2xl border p-4" style={{ background: 'var(--dn-surface)', borderColor: 'var(--dn-border)' }}><h3 className="mb-3 flex items-center gap-2 font-semibold"><Code2 size={17}/> Results</h3><pre className="whitespace-pre-wrap break-words text-sm leading-6" style={{ color: 'var(--dn-text)' }}>{result}</pre></section>}
      <p className="text-xs leading-5" style={{ color: 'var(--dn-muted)' }}>AI-generated plans and reviews are advisory. Browser runtime capture is session-local; native Android crash ingestion and centralized telemetry require an SDK/backend. Environment comparison is local and masked; no remote secrets are synchronized from this screen.</p>
    </div>
  </div>;
}
