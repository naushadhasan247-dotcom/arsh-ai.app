import { useState } from 'react';
import {
  Sliders,
  Palette,
  Check,
  Shield,
  EyeOff,
  Download,
  Trash2,
  KeyRound,
  Copy,
  Lock,
  Globe,
  Loader2,
  X,
  Sun,
  Moon,
  Crown,
  Tag,
} from 'lucide-react';
import { generateBuildApkYml } from '../../services/workflowTemplate';
import type { AppSettings, RepoConnection, ThemePreset } from '../../types/devnova';

interface SettingsViewProps {
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => void;
  onApplyBrandingToProject: (svgIcon: string, splashXml: string) => void;
  onExportAllUserData: () => void;
  onDeleteAllUserData: () => void;
  onRevokeConnectedApp: (target: 'github' | 'supabase' | 'firebase') => void;
  connection: RepoConnection;
  githubToken: string;
  repoIsPrivate: boolean | null;
  onToggleRepoVisibility: (nextPrivate: boolean) => Promise<void>;
  onEnforceBranchProtection: () => Promise<void>;
  onLockWorkspaceSession: () => void;
  versionName: string;
  versionCode: number;
  versionTargetFile: string | null;
  onUpdateAppVersion: (nextName: string, nextCode: number) => void;
}

function calculatePasswordStrength(pw: string): { score: number; label: string; color: string } {
  if (!pw) return { score: 0, label: 'Enter a password to evaluate', color: '#71717A' };
  let score = 0;
  if (pw.length >= 8) score += 25;
  if (pw.length >= 14) score += 20;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 20;
  if (/[0-9]/.test(pw)) score += 15;
  if (/[^A-Za-z0-9]/.test(pw)) score += 20;
  if (score >= 85) return { score, label: 'Strong (Enterprise Compliant)', color: '#10B981' };
  if (score >= 55) return { score, label: 'Moderate', color: '#F59E0B' };
  return { score, label: 'Weak — Add symbols & length', color: '#EF4444' };
}

export function SettingsView({
  settings,
  onUpdateSettings,
  onApplyBrandingToProject,
  onExportAllUserData,
  onDeleteAllUserData,
  onRevokeConnectedApp,
  connection,
  githubToken,
  repoIsPrivate,
  onToggleRepoVisibility,
  onEnforceBranchProtection,
  onLockWorkspaceSession,
  versionName,
  versionCode,
  versionTargetFile,
  onUpdateAppVersion,
}: SettingsViewProps) {
  const [subTab, setSubTab] = useState<'theme' | 'branding' | 'shield' | 'privacy'>('theme');
  const [savedNotice, setSavedNotice] = useState(false);
  const [pwCheckInput, setPwCheckInput] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [visibilityBusy, setVisibilityBusy] = useState(false);
  const [visibilityError, setVisibilityError] = useState<string | null>(null);
  const [confirmMakePublicOpen, setConfirmMakePublicOpen] = useState(false);
  const [protectionBusy, setProtectionBusy] = useState(false);

  const pingSaved = () => {
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1800);
  };

  const update = <K extends keyof AppSettings>(key: K, val: AppSettings[K]) => {
    onUpdateSettings({ ...settings, [key]: val });
    pingSaved();
  };

  const updateShield = <K extends keyof AppSettings['securityShield']>(
    key: K,
    val: AppSettings['securityShield'][K]
  ) => {
    onUpdateSettings({
      ...settings,
      securityShield: { ...settings.securityShield, [key]: val },
    });
    pingSaved();
  };

  const updatePrivacy = <K extends keyof AppSettings['privacyGovernance']>(
    key: K,
    val: AppSettings['privacyGovernance'][K]
  ) => {
    onUpdateSettings({
      ...settings,
      privacyGovernance: { ...settings.privacyGovernance, [key]: val },
    });
    pingSaved();
  };

  const updateGovernance = <K extends keyof AppSettings['githubGovernance']>(
    key: K,
    val: AppSettings['githubGovernance'][K]
  ) => {
    onUpdateSettings({
      ...settings,
      githubGovernance: { ...settings.githubGovernance, [key]: val },
    });
    pingSaved();
  };

  const handleVisibilitySwitch = async (nextPrivate: boolean) => {
    setVisibilityError(null);
    setVisibilityBusy(true);
    try {
      await onToggleRepoVisibility(nextPrivate);
      pingSaved();
    } catch (err) {
      setVisibilityError(err instanceof Error ? err.message : 'Failed to update GitHub repository visibility.');
    } finally {
      setVisibilityBusy(false);
    }
  };

  const previewYaml = generateBuildApkYml({
    buildType: settings.defaultBuildType,
    signedKeystore: settings.defaultSignedKeystore,
    autoVersionIncrement: settings.defaultAutoVersion,
    runTests: settings.defaultRunTests,
  });

  const handleStageBranding = () => {
    const svgIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108">
  <rect width="108" height="108" rx="24" fill="${settings.iconColor}" />
  <text x="54" y="64" font-family="sans-serif" font-size="38" font-weight="700" fill="#ffffff" text-anchor="middle">${(
    settings.appName || 'DN'
  )
    .slice(0, 2)
    .toUpperCase()}</text>
</svg>`;

    const splashXml = `<?xml version="1.0" encoding="utf-8"?>
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
    <item android:drawable="@android:color/black" />
    <item>
        <shape android:shape="rectangle">
            <solid android:color="${settings.splashBgColor}" />
        </shape>
    </item>
</layer-list>`;

    onApplyBrandingToProject(svgIcon, splashXml);
    pingSaved();
  };

  const generateRecoveryCodes = () => {
    const codes = Array.from({ length: 6 }, () =>
      Array.from(crypto.getRandomValues(new Uint8Array(4)))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase()
    );
    onUpdateSettings({
      ...settings,
      securityShield: {
        ...settings.securityShield,
        recoveryCodesGenerated: true,
        recoveryCodes: codes,
      },
    });
    pingSaved();
  };

  const pwStrength = calculatePasswordStrength(pwCheckInput);

  return (
    <div className="flex-1 overflow-y-auto p-6 lg:p-8 max-w-5xl mx-auto w-full space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--dn-border)] pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--dn-text)]">
            Workspace Preferences, Security Shield & Privacy
          </h1>
          <p className="text-sm text-[var(--dn-muted)] mt-1">
            Themes, CI/CD workflow defaults, 2FA/Passkey authentication shield, and granular data controls.
          </p>
        </div>
        {savedNotice && (
          <span className="flex items-center gap-1 text-xs font-medium text-emerald-400">
            <Check className="w-3.5 h-3.5" />
            <span>Saved</span>
          </span>
        )}
      </div>

      {/* Settings Sub-Tabs */}
      <div className="flex items-center gap-1 p-1 dn-surface-2 border rounded-xl w-fit overflow-x-auto">
        {(
          [
            ['theme', 'Themes & Workflow', Sliders],
            ['branding', 'App Branding', Palette],
            ['shield', 'Security Shield', Shield],
            ['privacy', 'Privacy & Data', EyeOff],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
              subTab === id ? 'dn-glass text-[var(--dn-text)] border' : 'text-[var(--dn-muted)]'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {subTab === 'theme' && (
        <div className="space-y-6">
          {/* Light Mode, Dark Mode & Premium Mode */}
          <section className="p-5 rounded-xl dn-glass border space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">Appearance: Light, Dark & Premium Mode</h2>
                <p className="text-xs text-[var(--dn-muted)] mt-0.5">
                  Switch smoothly between Clean Light, Obsidian Dark, or layer animated Aurora Glass Premium Mode on top.
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => update('themePreset', 'clean-light')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-semibold ${
                    settings.themePreset === 'clean-light'
                      ? 'dn-glass text-[var(--dn-text)]'
                      : 'dn-surface-2 text-[var(--dn-muted)]'
                  }`}
                  style={
                    settings.themePreset === 'clean-light'
                      ? { borderColor: 'var(--dn-accent)' }
                      : undefined
                  }
                >
                  <Sun className="w-3.5 h-3.5 text-amber-400" />
                  <span>Light Mode</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    update(
                      'themePreset',
                      settings.themePreset === 'clean-light'
                        ? settings.premiumMode
                          ? 'premium-nova'
                          : 'obsidian-purple'
                        : settings.themePreset
                    )
                  }
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-semibold ${
                    settings.themePreset !== 'clean-light'
                      ? 'dn-glass text-[var(--dn-text)]'
                      : 'dn-surface-2 text-[var(--dn-muted)]'
                  }`}
                  style={
                    settings.themePreset !== 'clean-light'
                      ? { borderColor: 'var(--dn-accent)' }
                      : undefined
                  }
                >
                  <Moon className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Dark Mode</span>
                </button>
              </div>
            </div>

            {/* Insane Premium Mode Toggle Card */}
            <div
              className={`p-4 rounded-xl border flex flex-wrap items-center justify-between gap-4 ${
                settings.premiumMode ? 'dn-glass dn-accent-glow' : 'dn-surface-2'
              }`}
              style={settings.premiumMode ? { borderColor: 'var(--dn-accent)' } : undefined}
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg dn-premium-pill flex items-center justify-center text-white shrink-0">
                  <Crown className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-bold flex items-center gap-2">
                    <span>Premium Aurora Glass Mode</span>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full dn-premium-pill text-white">
                      ULTRA
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--dn-muted)] mt-0.5">
                    Animated multi-tone aurora mesh, 24px specular frosted glass, and luminous accent depth (works in both Dark & Light mode).
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => update('premiumMode', !settings.premiumMode)}
                className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  settings.premiumMode
                    ? 'dn-premium-pill text-white'
                    : 'dn-glass border text-[var(--dn-text)]'
                }`}
              >
                {settings.premiumMode ? 'Premium Active' : 'Enable Premium'}
              </button>
            </div>

            <h3 className="text-xs font-semibold text-[var(--dn-muted)] pt-1">Theme Preset & Custom Accent</h3>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
              {(
                [
                  ['premium-nova', 'Premium Nova Ultra', '#A855F7'],
                  ['obsidian-purple', 'Obsidian Purple', '#8B5CF6'],
                  ['cyber-cyan', 'Cyber Cyan', '#06B6D4'],
                  ['matrix-emerald', 'Matrix Emerald', '#10B981'],
                  ['clean-light', 'Clean Light', '#4F46E5'],
                ] as Array<[ThemePreset, string, string]>
              ).map(([preset, label, color]) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => update('themePreset', preset)}
                  className="p-3 rounded-lg dn-surface-2 border flex items-center justify-between gap-2"
                  style={
                    settings.themePreset === preset
                      ? { borderColor: 'var(--dn-accent)' }
                      : undefined
                  }
                >
                  <span className="truncate">{label}</span>
                  <span className="w-3.5 h-3.5 rounded-full shrink-0" style={{ backgroundColor: color }} />
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between p-3 rounded-lg dn-surface-2 border text-xs">
              <span>Custom Accent Hex Color</span>
              <input
                type="color"
                value={settings.customAccentColor}
                onChange={(e) => update('customAccentColor', e.target.value)}
                className="w-10 h-7 rounded cursor-pointer"
              />
            </div>
          </section>

          {/* Default Workflow, Smart App Version Manager & Autonomous Engine */}
          <section className="p-5 rounded-xl dn-glass border space-y-4">
            <h2 className="text-sm font-semibold">Default .yml Workflow, App Version & Autonomous Engine</h2>

            {/* Smart App Version Manager */}
            <div className="p-4 rounded-xl dn-surface-2 border space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold">
                  <Tag className="w-4 h-4" style={{ color: 'var(--dn-accent)' }} />
                  <span>Smart App Version Manager</span>
                </div>
                <span className="font-mono text-[11px] text-[var(--dn-muted)]">
                  Target: {versionTargetFile || 'build.gradle / pubspec.yaml'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-[11px] text-[var(--dn-muted)]">Version Name</span>
                  <input
                    type="text"
                    value={versionName}
                    onChange={(e) => onUpdateAppVersion(e.target.value, versionCode)}
                    className="w-full dn-glass border rounded-lg px-3 py-1.5 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-[var(--dn-muted)]">Version Code</span>
                  <input
                    type="number"
                    min={1}
                    value={versionCode}
                    onChange={(e) =>
                      onUpdateAppVersion(versionName, Math.max(1, Number(e.target.value) || 1))
                    }
                    className="w-full dn-glass border rounded-lg px-3 py-1.5 font-mono"
                  />
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="flex items-center justify-between p-3 rounded-lg dn-surface-2 border">
                <span>Default Build Type</span>
                <select
                  value={settings.defaultBuildType}
                  onChange={(e) => update('defaultBuildType', e.target.value as 'debug' | 'release')}
                  className="dn-glass border rounded px-2 py-1"
                >
                  <option value="release" className="bg-[var(--dn-popover-bg)] text-[var(--dn-text)]">Release</option>
                  <option value="debug" className="bg-[var(--dn-popover-bg)] text-[var(--dn-text)]">Debug</option>
                </select>
              </label>
              <label className="flex items-center justify-between p-3 rounded-lg dn-surface-2 border">
                <span>Signed Keystore</span>
                <input
                  type="checkbox"
                  checked={settings.defaultSignedKeystore}
                  onChange={(e) => update('defaultSignedKeystore', e.target.checked)}
                />
              </label>
              <label className="flex items-center justify-between p-3 rounded-lg dn-surface-2 border">
                <span>Auto Version Increment on Build</span>
                <input
                  type="checkbox"
                  checked={settings.defaultAutoVersion}
                  onChange={(e) => update('defaultAutoVersion', e.target.checked)}
                />
              </label>
              <label className="flex items-center justify-between p-3 rounded-lg dn-surface-2 border">
                <span>Run Unit Tests</span>
                <input
                  type="checkbox"
                  checked={settings.defaultRunTests}
                  onChange={(e) => update('defaultRunTests', e.target.checked)}
                />
              </label>
              <label className="flex items-center justify-between p-3 rounded-lg dn-surface-2 border">
                <span>Auto-Backup Before Push</span>
                <input
                  type="checkbox"
                  checked={settings.autoBackupEnabled}
                  onChange={(e) => update('autoBackupEnabled', e.target.checked)}
                />
              </label>
              <label className="flex items-center justify-between p-3 rounded-lg dn-surface-2 border">
                <span>AI Auto-Healer Loop (Max 3 Retries)</span>
                <input
                  type="checkbox"
                  checked={settings.autoHealEnabled}
                  onChange={(e) => update('autoHealEnabled', e.target.checked)}
                />
              </label>
            </div>
            <pre className="p-3 rounded-lg dn-surface-2 border text-[11px] font-mono text-[var(--dn-muted)] max-h-44 overflow-y-auto">
              {previewYaml}
            </pre>
          </section>
        </div>
      )}

      {subTab === 'branding' && (
        <section className="p-5 rounded-xl dn-glass border space-y-4">
          <h2 className="text-sm font-semibold">App Icon & Splash Screen Generator Defaults</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-[var(--dn-muted)] mb-1">App Display Name</label>
                <input
                  type="text"
                  value={settings.appName}
                  onChange={(e) => update('appName', e.target.value)}
                  className="w-full dn-surface-2 border rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-[var(--dn-muted)] mb-1">Android Application ID</label>
                <input
                  type="text"
                  value={settings.packageName}
                  onChange={(e) => update('packageName', e.target.value)}
                  className="w-full dn-surface-2 border rounded-lg px-3 py-2 font-mono"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[var(--dn-muted)] mb-1">Icon Accent</label>
                  <input
                    type="color"
                    value={settings.iconColor}
                    onChange={(e) => update('iconColor', e.target.value)}
                    className="w-full h-9 rounded cursor-pointer"
                  />
                </div>
                <div>
                  <label className="block text-[var(--dn-muted)] mb-1">Splash Background</label>
                  <input
                    type="color"
                    value={settings.splashBgColor}
                    onChange={(e) => update('splashBgColor', e.target.value)}
                    className="w-full h-9 rounded cursor-pointer"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-col items-center justify-center p-6 rounded-xl dn-surface-2 border space-y-4">
              <div className="flex items-center gap-6">
                <div
                  className="w-20 h-20 rounded-2xl flex items-center justify-center text-2xl font-bold text-white"
                  style={{ backgroundColor: settings.iconColor }}
                >
                  {(settings.appName || 'DN').slice(0, 2).toUpperCase()}
                </div>
                <div
                  className="w-16 h-28 rounded-xl border border-[var(--dn-border)] flex items-center justify-center text-xs font-semibold text-white"
                  style={{ backgroundColor: settings.splashBgColor }}
                >
                  Splash
                </div>
              </div>
              <button
                type="button"
                onClick={handleStageBranding}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-white"
                style={{ backgroundColor: 'var(--dn-accent)' }}
              >
                Stage Icon & Splash XML in Workspace
              </button>
            </div>
          </div>
        </section>
      )}

      {subTab === 'shield' && (
        <div className="space-y-6">
          <section className="p-5 rounded-xl dn-glass border space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Authentication & Account Shield</h2>
              <button
                type="button"
                onClick={onLockWorkspaceSession}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg dn-surface-2 border font-semibold hover:opacity-90"
              >
                <Lock className="w-3.5 h-3.5 text-amber-400" />
                <span>Test / Lock Session Now</span>
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(
                [
                  ['twoFactorEnabled', 'Two-Factor Authentication (2FA TOTP)', 'Require 6-digit authenticator code'],
                  ['passkeyEnabled', 'Passkey Login (WebAuthn FIDO2)', 'Hardware biometric / YubiKey sign-in'],
                  ['deviceApprovalRequired', 'New Device Approval', 'Require verification for unknown hardware'],
                  ['newDeviceAlerts', 'New Device Login Alerts', 'Send webhook/notification on fresh sign-in'],
                  ['bruteForceProtection', 'Brute Force Protection', 'Exponential backoff after failed entries'],
                  ['captchaProtection', 'CAPTCHA Challenge Shield', 'Verify human user under anomalous traffic'],
                  ['refreshTokenRotation', 'Refresh Token Rotation', 'Rotate session tokens on every renewal'],
                  ['passwordChangeAlert', 'Password / Key Change Alert', 'Immediate alert on credential update'],
                  ['suspiciousLoginLockdown', 'Suspicious Login Lockdown', 'Automatically freeze session on anomaly'],
                ] as const
              ).map(([key, title, desc]) => (
                <label
                  key={key}
                  className="p-3 rounded-lg dn-surface-2 border flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div>
                    <div className="font-medium text-[var(--dn-text)]">{title}</div>
                    <div className="text-[11px] text-[var(--dn-muted)]">{desc}</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(settings.securityShield[key])}
                    onChange={(e) => updateShield(key, e.target.checked)}
                  />
                </label>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <label className="flex items-center justify-between p-3 rounded-lg dn-surface-2 border">
                <span>Login Attempt Limit</span>
                <select
                  value={settings.securityShield.loginAttemptLimit}
                  onChange={(e) => updateShield('loginAttemptLimit', Number(e.target.value))}
                  className="dn-glass border rounded px-2 py-1 font-mono"
                >
                  <option value={3} className="bg-[var(--dn-popover-bg)] text-[var(--dn-text)]">3 attempts</option>
                  <option value={5} className="bg-[var(--dn-popover-bg)] text-[var(--dn-text)]">5 attempts</option>
                  <option value={10} className="bg-[var(--dn-popover-bg)] text-[var(--dn-text)]">10 attempts</option>
                </select>
              </label>
              <label className="flex items-center justify-between p-3 rounded-lg dn-surface-2 border">
                <span>Session Expiration (Hours)</span>
                <select
                  value={settings.securityShield.sessionExpirationHours}
                  onChange={(e) => updateShield('sessionExpirationHours', Number(e.target.value))}
                  className="dn-glass border rounded px-2 py-1 font-mono"
                >
                  <option value={1} className="bg-[var(--dn-popover-bg)] text-[var(--dn-text)]">1 hour</option>
                  <option value={8} className="bg-[var(--dn-popover-bg)] text-[var(--dn-text)]">8 hours</option>
                  <option value={24} className="bg-[var(--dn-popover-bg)] text-[var(--dn-text)]">24 hours</option>
                  <option value={168} className="bg-[var(--dn-popover-bg)] text-[var(--dn-text)]">7 days</option>
                </select>
              </label>
            </div>
          </section>

          {/* Password Strength Checker + Backup Recovery Codes + Account Recovery */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
            <div className="p-5 rounded-xl dn-glass border space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <KeyRound className="w-4 h-4 text-cyan-400" />
                <span>Password Strength Checker</span>
              </div>
              <input
                type="password"
                value={pwCheckInput}
                onChange={(e) => setPwCheckInput(e.target.value)}
                placeholder="Test passphrase entropy..."
                className="w-full dn-surface-2 border rounded-lg px-3 py-2"
              />
              <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                <div
                  className="h-full transition-all"
                  style={{ width: `${pwStrength.score}%`, backgroundColor: pwStrength.color }}
                />
              </div>
              <div className="font-medium" style={{ color: pwStrength.color }}>
                {pwStrength.label}
              </div>

              <div className="pt-3 border-t border-[var(--dn-border)] space-y-2">
                <div className="font-semibold">Account Recovery Contact</div>
                <div className="flex gap-2">
                  <input
                    type="email"
                    value={recoveryEmail}
                    onChange={(e) => setRecoveryEmail(e.target.value)}
                    placeholder="recovery@yourdomain.com"
                    className="flex-1 dn-surface-2 border rounded-lg px-3 py-1.5"
                  />
                  <button
                    type="button"
                    onClick={pingSaved}
                    className="px-3 py-1.5 rounded-lg dn-surface-2 border font-medium"
                  >
                    Save
                  </button>
                </div>
              </div>
            </div>

            <div className="p-5 rounded-xl dn-glass border space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold">Backup Recovery Codes</span>
                <button
                  type="button"
                  onClick={generateRecoveryCodes}
                  className="px-3 py-1.5 rounded-lg text-white font-semibold"
                  style={{ backgroundColor: 'var(--dn-accent)' }}
                >
                  Generate 6 Codes
                </button>
              </div>
              {settings.securityShield.recoveryCodes.length === 0 ? (
                <p className="text-[var(--dn-muted)]">
                  Generate single-use offline recovery codes for 2FA fallback.
                </p>
              ) : (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2 font-mono">
                    {settings.securityShield.recoveryCodes.map((c) => (
                      <div key={c} className="p-2 rounded dn-surface-2 border text-center">
                        {c}
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => navigator.clipboard.writeText(settings.securityShield.recoveryCodes.join('\n'))}
                    className="flex items-center gap-1 text-[var(--dn-muted)] hover:text-[var(--dn-text)]"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy all codes</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === 'privacy' && (
        <div className="space-y-6 text-xs">
          {/* LIVE GITHUB REPOSITORY VISIBILITY SWITCH */}
          <section className="p-5 rounded-xl dn-glass border space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">Live GitHub Repository Visibility</h2>
                <p className="text-[var(--dn-muted)] mt-0.5">
                  Calls GitHub REST API (<span className="font-mono">PATCH /repos/{'{owner}'}/{'{repo}'}</span>) for{' '}
                  <span className="font-mono text-[var(--dn-text)]">
                    {connection.owner && connection.repo
                      ? `${connection.owner}/${connection.repo}`
                      : 'No repository connected'}
                  </span>
                  .
                </p>
              </div>
              {connection.owner && connection.repo && githubToken.trim() ? (
                <div className="flex items-center gap-2">
                  <span
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-md font-mono text-[11px] border ${
                      repoIsPrivate === false
                        ? 'bg-amber-950/50 text-amber-300 border-amber-700/50'
                        : 'bg-emerald-950/50 text-emerald-300 border-emerald-700/50'
                    }`}
                  >
                    {repoIsPrivate === false ? <Globe className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                    <span>{repoIsPrivate === null ? 'Unknown' : repoIsPrivate ? 'Private' : 'Public'}</span>
                  </span>
                  <button
                    type="button"
                    disabled={visibilityBusy}
                    onClick={() => {
                      if (repoIsPrivate !== false) {
                        setConfirmMakePublicOpen(true);
                      } else {
                        handleVisibilitySwitch(true);
                      }
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white disabled:opacity-50"
                    style={{ backgroundColor: 'var(--dn-accent)' }}
                  >
                    {visibilityBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>
                      {repoIsPrivate === false ? 'Switch to Private' : 'Switch to Public'}
                    </span>
                  </button>
                </div>
              ) : (
                <span className="text-[11px] text-amber-300 font-mono">
                  Connect GitHub & select a repo first
                </span>
              )}
            </div>
            {visibilityError && (
              <div className="p-2.5 rounded-lg bg-red-950/40 border border-red-800/50 text-red-300">
                {visibilityError}
              </div>
            )}
          </section>

          {/* REAL GITHUB GOVERNANCE & SAFETY ENFORCEMENT */}
          <section className="p-5 rounded-xl dn-glass border space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">GitHub Branch, Push & Secret Governance (Enforced Live)</h2>
                <p className="text-[var(--dn-muted)] mt-0.5">
                  Persisted in AES-256 IndexedDB state and enforced during commits, pushes, and repo creation.
                </p>
              </div>
              {connection.owner && connection.repo && githubToken.trim() && (
                <button
                  type="button"
                  disabled={protectionBusy}
                  onClick={async () => {
                    setProtectionBusy(true);
                    try {
                      await onEnforceBranchProtection();
                      pingSaved();
                    } finally {
                      setProtectionBusy(false);
                    }
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg dn-surface-2 border font-semibold"
                >
                  {protectionBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Sync Branch Protection Now</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(
                [
                  ['defaultRepoPrivate', 'Default New Repo = Private'],
                  ['mainBranchProtected', 'Main Branch Protection'],
                  ['forcePushDisabled', 'Force Push Disabled'],
                  ['branchDeleteRestricted', 'Restrict Branch Deletion'],
                  ['prReviewRequired', 'Require Pull Request Reviews'],
                  ['secretScanningEnabled', 'Secret Scanning Before Push'],
                  ['pushProtectionEnabled', 'Block Push on Secret Leak'],
                  ['autoRepoBackup', 'Auto-Backup Snapshot Before Push'],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center justify-between p-3 rounded-lg dn-surface-2 border cursor-pointer"
                >
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(settings.githubGovernance[key])}
                    onChange={(e) => updateGovernance(key, e.target.checked)}
                  />
                </label>
              ))}
            </div>
          </section>

          <section className="p-5 rounded-xl dn-glass border space-y-4">
            <h2 className="text-sm font-semibold">Granular Privacy & Data Governance</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="flex items-center justify-between p-3 rounded-lg dn-surface-2 border">
                <span>Profile Visibility</span>
                <select
                  value={settings.privacyGovernance.profileVisibility}
                  onChange={(e) =>
                    updatePrivacy('profileVisibility', e.target.value as 'private' | 'public')
                  }
                  className="dn-glass border rounded px-2 py-1"
                >
                  <option value="private" className="bg-[var(--dn-popover-bg)] text-[var(--dn-text)]">Private</option>
                  <option value="public" className="bg-[var(--dn-popover-bg)] text-[var(--dn-text)]">Public</option>
                </select>
              </label>

              <label className="flex items-center justify-between p-3 rounded-lg dn-surface-2 border">
                <span>Project Default Visibility</span>
                <select
                  value={settings.privacyGovernance.projectVisibility}
                  onChange={(e) =>
                    updatePrivacy('projectVisibility', e.target.value as 'private' | 'public')
                  }
                  className="dn-glass border rounded px-2 py-1"
                >
                  <option value="private" className="bg-[var(--dn-popover-bg)] text-[var(--dn-text)]">Private</option>
                  <option value="public" className="bg-[var(--dn-popover-bg)] text-[var(--dn-text)]">Public</option>
                </select>
              </label>

              {(
                [
                  ['publicProfileEnabled', 'Public Developer Profile Toggle'],
                  ['aiChatHistoryPrivate', 'Keep AI Chat History Private (No LocalStorage)'],
                  ['apiUsageHistoryPrivate', 'Keep API Usage History Private'],
                  ['buildLogsOwnerOnly', 'Build Logs Owner-Only Visibility'],
                  ['allowExternalDownload', 'Allow External Artifact Downloads'],
                  ['allowShareLinks', 'Allow Project Share Links'],
                  ['allowCollaboratorInvites', 'Allow Collaborator Invites'],
                  ['analyticsOptOut', 'Telemetry & Usage Analytics Opt-Out'],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center justify-between p-3 rounded-lg dn-surface-2 border cursor-pointer"
                >
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(settings.privacyGovernance[key])}
                    onChange={(e) => updatePrivacy(key, e.target.checked)}
                  />
                </label>
              ))}

              <label className="flex items-center justify-between p-3 rounded-lg dn-surface-2 border">
                <span>AI Prompt Data Retention</span>
                <select
                  value={settings.privacyGovernance.aiDataRetentionDays}
                  onChange={(e) =>
                    updatePrivacy('aiDataRetentionDays', Number(e.target.value) as 0 | 7 | 30 | 90)
                  }
                  className="dn-glass border rounded px-2 py-1 font-mono"
                >
                  <option value={0} className="bg-[var(--dn-popover-bg)] text-[var(--dn-text)]">Zero Retention (0d)</option>
                  <option value={7} className="bg-[var(--dn-popover-bg)] text-[var(--dn-text)]">7 Days</option>
                  <option value={30} className="bg-[var(--dn-popover-bg)] text-[var(--dn-text)]">30 Days</option>
                  <option value={90} className="bg-[var(--dn-popover-bg)] text-[var(--dn-text)]">90 Days</option>
                </select>
              </label>
            </div>
          </section>

          {/* Connected Apps Revoke + Data Export + Account Delete */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="p-5 rounded-xl dn-glass border space-y-3">
              <h2 className="text-sm font-semibold">Connected Apps & Integrations Revoke</h2>
              {(['github', 'supabase', 'firebase'] as const).map((app) => (
                <div
                  key={app}
                  className="p-3 rounded-lg dn-surface-2 border flex items-center justify-between"
                >
                  <span className="capitalize font-medium">{app} OAuth / Token Session</span>
                  <button
                    type="button"
                    onClick={() => onRevokeConnectedApp(app)}
                    className="px-2.5 py-1 rounded bg-red-950/50 text-red-300 border border-red-800/50"
                  >
                    Revoke
                  </button>
                </div>
              ))}
            </div>

            <div className="p-5 rounded-xl dn-glass border space-y-3">
              <h2 className="text-sm font-semibold">Data Portability & Account Deletion</h2>
              <button
                type="button"
                onClick={onExportAllUserData}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg dn-surface-2 border font-semibold"
              >
                <Download className="w-4 h-4 text-cyan-400" />
                <span>Export Complete Workspace Data (JSON)</span>
              </button>

              <div className="pt-3 border-t border-[var(--dn-border)] space-y-2">
                <div className="text-red-300 font-semibold">Delete All Local Account Data</div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={deleteConfirm}
                    onChange={(e) => setDeleteConfirm(e.target.value)}
                    placeholder='Type "DELETE" to confirm'
                    className="flex-1 dn-surface-2 border rounded-lg px-3 py-1.5 font-mono"
                  />
                  <button
                    type="button"
                    disabled={deleteConfirm.trim() !== 'DELETE'}
                    onClick={() => {
                      onDeleteAllUserData();
                      setDeleteConfirm('');
                    }}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-600 disabled:opacity-40 text-white font-semibold"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Wipe</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Private -> Public Repository Visibility Modal */}
      {confirmMakePublicOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md dn-glass border rounded-2xl p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-amber-300">Make Repository Public?</h3>
              <button type="button" onClick={() => setConfirmMakePublicOpen(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[var(--dn-muted)] leading-relaxed">
              Making <span className="font-mono text-[var(--dn-text)]">{connection.owner}/{connection.repo}</span>{' '}
              public via GitHub REST API exposes all source files and commit history publicly. Confirm to proceed.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmMakePublicOpen(false)}
                className="px-3 py-1.5 rounded-lg dn-surface-2 border"
              >
                Keep Private
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmMakePublicOpen(false);
                  handleVisibilitySwitch(false);
                }}
                className="px-4 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold"
              >
                Confirm Make Public
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
