import { useState } from 'react';
import {
  Database,
  Hammer,
  Globe,
  RefreshCw,
  CheckCircle2,
  FolderGit2,
  Loader2,
  Search,
  Palette,
  Download,
  Bell,
  Cpu,
  Sun,
  Moon,
  Crown,
  LogIn,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { CloudUserProfile, MobilePane, RepoConnection, ThemePreset } from '../types/devnova';

interface TopActionBarProps {
  connection: RepoConnection;
  savedRepos: RepoConnection[];
  onSwitchRepo: (conn: RepoConnection) => void;
  onOpenRepoConnect: () => void;
  lastBackupTime: number | null;
  onOpenBackendModal: () => void;
  onTriggerBuildApk: () => void;
  onOpenDeployModal: () => void;
  buildState: {
    active: boolean;
    progress: number;
    label: string;
    healAttempt: number;
    step: 'idle' | 'pushing' | 'runner' | 'compiling' | 'signing' | 'ready';
  };
  isStudioActive: boolean;
  mobilePane: MobilePane;
  onSelectMobilePane: (pane: MobilePane) => void;
  onSyncRepo: () => void;
  isSyncing: boolean;
  themePreset: ThemePreset;
  premiumMode: boolean;
  customAccentColor: string;
  onChangeTheme: (preset: ThemePreset, customAccent?: string) => void;
  onTogglePremiumMode: () => void;
  onOpenCommandPalette: () => void;
  aiTokensUsed: number;
  ghMinutesUsed: number;
  unreadNotifications: number;
  onOpenNotifications: () => void;
  emergencyLockdown: boolean;
  authUser: User | null;
  userProfile: CloudUserProfile | null;
  onOpenAuthModal: () => void;
  onOpenUpgradeModal: () => void;
}

const BUILD_STEPS: Array<{
  id: 'pushing' | 'runner' | 'compiling' | 'signing' | 'ready';
  label: string;
}> = [
  { id: 'pushing', label: 'Pushing Code' },
  { id: 'runner', label: 'Runner Started' },
  { id: 'compiling', label: 'Compiling' },
  { id: 'signing', label: 'Signing APK' },
  { id: 'ready', label: 'Ready' },
];

const THEME_PRESETS: Array<{ id: ThemePreset; label: string; dot: string }> = [
  { id: 'premium-nova', label: 'Premium Nova Ultra', dot: '#A855F7' },
  { id: 'obsidian-purple', label: 'Obsidian Purple', dot: '#8B5CF6' },
  { id: 'cyber-cyan', label: 'Cyber Cyan', dot: '#06B6D4' },
  { id: 'matrix-emerald', label: 'Matrix Emerald', dot: '#10B981' },
  { id: 'clean-light', label: 'Clean Light Mode', dot: '#4F46E5' },
];

export function TopActionBar({
  connection,
  savedRepos,
  onSwitchRepo,
  onOpenRepoConnect,
  lastBackupTime,
  onOpenBackendModal,
  onTriggerBuildApk,
  onOpenDeployModal,
  buildState,
  isStudioActive,
  mobilePane,
  onSelectMobilePane,
  onSyncRepo,
  isSyncing,
  themePreset,
  premiumMode,
  customAccentColor,
  onChangeTheme,
  onTogglePremiumMode,
  onOpenCommandPalette,
  aiTokensUsed,
  ghMinutesUsed,
  unreadNotifications,
  onOpenNotifications,
  emergencyLockdown,
  authUser,
  userProfile,
  onOpenAuthModal,
  onOpenUpgradeModal,
}: TopActionBarProps) {
  const [themeOpen, setThemeOpen] = useState(false);
  const [iosGuideOpen, setIosGuideOpen] = useState(false);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const isLightMode = themePreset === 'clean-light';

  const activeValue =
    connection.owner && connection.repo
      ? `${connection.owner}/${connection.repo}@${connection.branch}`
      : '';

  const currentStepIdx = BUILD_STEPS.findIndex((s) => s.id === buildState.step);

  return (
    <header className="shrink-0 dn-glass border-b relative z-30">
      <div className="h-14 px-3 md:px-4 flex items-center justify-between gap-2 overflow-x-auto">
        {/* Left: Project Switcher + Auto-Backup + Search */}
        <div className="flex items-center gap-2 min-w-0 shrink-0">
          <div className="flex items-center gap-2 dn-surface-2 border rounded-lg px-2.5 py-1.5">
            <FolderGit2 className="w-4 h-4 shrink-0" style={{ color: 'var(--dn-accent)' }} />
            <select
              aria-label="Active Project Switcher"
              value={activeValue}
              onChange={(e) => {
                const val = e.target.value;
                if (val === '__connect__') {
                  onOpenRepoConnect();
                  return;
                }
                const match = savedRepos.find((r) => `${r.owner}/${r.repo}@${r.branch}` === val);
                if (match) onSwitchRepo(match);
              }}
              className="bg-transparent text-xs sm:text-sm font-medium text-[var(--dn-text)] focus:outline-none max-w-[150px] sm:max-w-[210px] truncate cursor-pointer"
            >
              {!activeValue && (
                <option value="" className="bg-[#12131A] text-white">
                  Local Workspace
                </option>
              )}
              {savedRepos.map((r) => {
                const key = `${r.owner}/${r.repo}@${r.branch}`;
                return (
                  <option key={key} value={key} className="bg-[#12131A] text-white">
                    {r.owner}/{r.repo} ({r.branch})
                  </option>
                );
              })}
              <option value="__connect__" className="bg-[#12131A] text-white">
                + Connect GitHub Repo...
              </option>
            </select>
            {connection.owner && connection.repo && (
              <button
                type="button"
                onClick={onSyncRepo}
                disabled={isSyncing}
                title="Sync repository files"
                className="p-0.5 rounded text-[var(--dn-muted)] hover:text-[var(--dn-text)]"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenCommandPalette}
            title="Command Palette (Ctrl+K)"
            className="hidden sm:flex items-center gap-2 px-2.5 py-1.5 rounded-lg dn-surface-2 border text-xs text-[var(--dn-muted)] hover:text-[var(--dn-text)] whitespace-nowrap shrink-0"
          >
            <Search className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Search</span>
            <kbd className="font-mono text-[10px] opacity-75">Ctrl+K</kbd>
          </button>

          <div className="hidden xl:flex items-center gap-1.5 text-xs text-[var(--dn-muted)] whitespace-nowrap shrink-0">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span>
              {lastBackupTime
                ? `Backed up ${new Date(lastBackupTime).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}`
                : 'Auto-Backup'}
            </span>
          </div>
        </div>

        {/* Center: AI Token & GitHub Minutes Pill + Animated 4-Step Build Tracker */}
        <div className="hidden lg:flex items-center gap-3 shrink-0">
          {buildState.active || buildState.step === 'ready' ? (
            <div className="flex items-center gap-2.5 px-3 py-1.5 rounded-lg dn-surface-2 border dn-accent-glow">
              {BUILD_STEPS.map((st, idx) => {
                const passed = currentStepIdx > idx || buildState.step === 'ready';
                const current = currentStepIdx === idx && buildState.active;
                return (
                  <div key={st.id} className="flex items-center gap-1.5 text-[11px] whitespace-nowrap">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        passed
                          ? 'bg-emerald-400'
                          : current
                          ? 'bg-cyan-400 animate-pulse'
                          : 'bg-zinc-600'
                      }`}
                    />
                    <span
                      className={
                        passed
                          ? 'text-emerald-400 font-medium'
                          : current
                          ? 'text-cyan-300 font-semibold'
                          : 'text-[var(--dn-muted)]'
                      }
                    >
                      {st.label}
                    </span>
                    {idx < BUILD_STEPS.length - 1 && (
                      <span className="text-[var(--dn-muted)] opacity-40">→</span>
                    )}
                  </div>
                );
              })}
              {buildState.healAttempt > 0 && (
                <span className="text-[11px] font-mono text-amber-400 ml-1">
                  Heal {buildState.healAttempt}/3
                </span>
              )}
            </div>
          ) : (
            <div
              className="flex items-center gap-2 px-3 py-1 rounded-full dn-surface-2 border text-[11px] font-mono tabular-nums text-[var(--dn-muted)] whitespace-nowrap"
              title="Session AI Tokens & Estimated GitHub Actions Minutes"
            >
              <Cpu className="w-3 h-3 text-cyan-400" />
              <span>{aiTokensUsed.toLocaleString()} AI tok</span>
              <span>·</span>
              <span>{ghMinutesUsed}m Actions</span>
            </div>
          )}
        </div>

        {/* Right: Light/Dark Toggle, Premium Mode, Theme Switcher, Notifications, PWA Install, Backend, Build APK, Deploy Web */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* 1-Tap Light / Dark Mode Switch */}
          <button
            type="button"
            onClick={() => onChangeTheme(isLightMode ? (premiumMode ? 'premium-nova' : 'obsidian-purple') : 'clean-light')}
            title={isLightMode ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg dn-surface-2 border text-xs font-medium text-[var(--dn-text)] hover:opacity-90 transition-colors whitespace-nowrap shrink-0"
          >
            {isLightMode ? (
              <Moon className="w-3.5 h-3.5 text-indigo-500" />
            ) : (
              <Sun className="w-3.5 h-3.5 text-amber-400" />
            )}
            <span className="hidden xl:inline">{isLightMode ? 'Dark' : 'Light'}</span>
          </button>

          {/* 1-Tap Insane Premium Mode Toggle */}
          <button
            type="button"
            onClick={onTogglePremiumMode}
            title="Toggle Premium Aurora Glass Mode"
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
              premiumMode
                ? 'dn-premium-pill text-white border-white/25 dn-accent-glow'
                : 'dn-surface-2 text-[var(--dn-text)] hover:opacity-90'
            }`}
          >
            <Crown className={`w-3.5 h-3.5 ${premiumMode ? 'text-amber-200' : 'text-amber-400'}`} />
            <span className="hidden md:inline">{premiumMode ? 'Premium ON' : 'Premium'}</span>
          </button>

          {/* Theme Switcher */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setThemeOpen((v) => !v)}
              title="Switch Theme Preset"
              className="p-2 rounded-lg dn-surface-2 border text-[var(--dn-muted)] hover:text-[var(--dn-text)] transition-colors"
            >
              <Palette className="w-3.5 h-3.5" />
            </button>

            {themeOpen && (
              <div className="absolute right-0 mt-2 w-60 rounded-xl bg-[var(--dn-popover-bg)] border border-[var(--dn-border)] p-3 space-y-2.5 shadow-2xl z-50">
                <div className="text-xs font-semibold text-[var(--dn-text)]">Theme Preset</div>
                <div className="space-y-1">
                  {THEME_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        onChangeTheme(preset.id);
                        setThemeOpen(false);
                      }}
                      className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
                        themePreset === preset.id
                          ? 'dn-surface-2 font-semibold text-[var(--dn-text)]'
                          : 'text-[var(--dn-muted)] hover:text-[var(--dn-text)]'
                      }`}
                    >
                      <span>{preset.label}</span>
                      <span
                        className="w-3 h-3 rounded-full border border-white/20"
                        style={{ backgroundColor: preset.dot }}
                      />
                    </button>
                  ))}
                </div>
                <div className="pt-2 border-t border-[var(--dn-border)] flex items-center justify-between text-xs">
                  <span className="text-[var(--dn-muted)]">Custom Accent</span>
                  <input
                    type="color"
                    value={customAccentColor}
                    onChange={(e) => onChangeTheme(themePreset, e.target.value)}
                    className="w-7 h-6 rounded cursor-pointer bg-transparent"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Notifications Bell */}
          <button
            type="button"
            onClick={onOpenNotifications}
            title="Notifications Center"
            className="relative p-2 rounded-lg dn-surface-2 border text-[var(--dn-muted)] hover:text-[var(--dn-text)] transition-colors"
          >
            <Bell className="w-3.5 h-3.5" />
            {unreadNotifications > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-indigo-600 text-[10px] font-mono text-white flex items-center justify-center">
                {unreadNotifications > 9 ? '9+' : unreadNotifications}
              </span>
            )}
          </button>

          {/* In-App PWA Install */}
          {!isInstalled && isInstallable && (
            <button
              type="button"
              onClick={() => install()}
              className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium dn-surface-2 border text-[var(--dn-text)] hover:opacity-90 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5 text-cyan-400" />
              <span>Install App</span>
            </button>
          )}
          {!isInstalled && !isInstallable && isIOS && (
            <button
              type="button"
              onClick={() => setIosGuideOpen(true)}
              className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium dn-surface-2 border text-[var(--dn-text)] whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Install iOS</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenBackendModal}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium dn-surface-2 border text-[var(--dn-text)] hover:opacity-90 transition-colors whitespace-nowrap shrink-0"
          >
            <Database className="w-3.5 h-3.5" style={{ color: 'var(--dn-accent)' }} />
            <span>Connect Backend</span>
          </button>

          <button
            type="button"
            onClick={onTriggerBuildApk}
            disabled={buildState.active || emergencyLockdown}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white transition-all whitespace-nowrap shrink-0 disabled:opacity-50 dn-accent-glow"
            style={{ backgroundColor: 'var(--dn-accent)' }}
          >
            {buildState.active ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <Hammer className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{emergencyLockdown ? 'Locked' : buildState.active ? 'Building...' : 'Build APK'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenDeployModal}
            disabled={emergencyLockdown}
            className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium dn-surface-2 border text-[var(--dn-text)] hover:opacity-90 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Globe className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>Deploy Web</span>
          </button>

          {/* Firebase User Profile Photo, Name & FREE/PRO Plan Badge */}
          {authUser ? (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onOpenAuthModal}
                title="Account & Firebase Settings"
                className="flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-full dn-surface-2 border text-xs hover:opacity-95 whitespace-nowrap"
              >
                {authUser.photoURL ? (
                  <img
                    src={authUser.photoURL}
                    alt={userProfile?.name || authUser.displayName || 'User'}
                    referrerPolicy="no-referrer"
                    className="w-6 h-6 rounded-full object-cover border border-[var(--dn-border)] shrink-0"
                  />
                ) : (
                  <span
                    className="w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold text-white shrink-0"
                    style={{ backgroundColor: 'var(--dn-accent)' }}
                  >
                    {(userProfile?.name || authUser.displayName || authUser.email || 'U')
                      .slice(0, 1)
                      .toUpperCase()}
                  </span>
                )}
                <span className="hidden xl:inline font-medium text-[var(--dn-text)] max-w-[110px] truncate">
                  {userProfile?.name || authUser.displayName || authUser.email?.split('@')[0]}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                    userProfile?.plan === 'PRO'
                      ? 'dn-premium-pill text-white'
                      : 'dn-glass border text-[var(--dn-muted)]'
                  }`}
                >
                  {userProfile?.plan === 'PRO' ? 'PRO' : 'FREE'}
                </span>
              </button>
              {userProfile?.plan !== 'PRO' && (
                <button
                  type="button"
                  onClick={onOpenUpgradeModal}
                  title="Upgrade to DevNova Pro"
                  className="hidden md:flex items-center gap-1 px-2.5 py-1.5 rounded-lg dn-premium-pill text-white text-[11px] font-bold whitespace-nowrap shrink-0"
                >
                  <Crown className="w-3 h-3" />
                  <span>Upgrade</span>
                </button>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenAuthModal}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg dn-surface-2 border text-xs font-semibold text-[var(--dn-text)] hover:opacity-90 whitespace-nowrap shrink-0"
            >
              <LogIn className="w-3.5 h-3.5" style={{ color: 'var(--dn-accent)' }} />
              <span>Sign In</span>
            </button>
          )}
        </div>
      </div>

      {/* Compact Mobile Build Tracker */}
      {buildState.active && (
        <div className="lg:hidden px-3 pb-2">
          <div className="flex items-center justify-between text-[11px] text-[var(--dn-muted)] mb-1">
            <span className="truncate">{buildState.label}</span>
            <span className="font-mono tabular-nums">{buildState.progress}%</span>
          </div>
          <div className="h-1 bg-zinc-800 rounded-full overflow-hidden">
            <div
              className="h-full transition-all duration-300"
              style={{ width: `${buildState.progress}%`, backgroundColor: 'var(--dn-accent)' }}
            />
          </div>
        </div>
      )}

      {/* Mobile Coding Mode Pane Switcher */}
      {isStudioActive && (
        <div className="lg:hidden flex items-center gap-1 px-3 py-1.5 border-t border-[var(--dn-border)]">
          {(['explorer', 'editor', 'copilot'] as MobilePane[]).map((pane) => (
            <button
              key={pane}
              type="button"
              onClick={() => onSelectMobilePane(pane)}
              className={`flex-1 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                mobilePane === pane
                  ? 'dn-surface-2 border text-[var(--dn-text)]'
                  : 'text-[var(--dn-muted)]'
              }`}
            >
              {pane === 'explorer' ? 'Files & AI' : pane === 'editor' ? 'Code & UI' : 'Chat & Phone'}
            </button>
          ))}
        </div>
      )}

      {iosGuideOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-xl dn-glass border p-5 space-y-3">
            <h3 className="text-sm font-semibold">Install DevNova AI on iOS</h3>
            <p className="text-xs text-[var(--dn-muted)] leading-relaxed">
              1. Tap the <strong>Share</strong> icon in Safari.<br />
              2. Select <strong>Add to Home Screen</strong> to run standalone with offline editing.
            </p>
            <button
              type="button"
              onClick={() => setIosGuideOpen(false)}
              className="w-full py-2 rounded-lg dn-surface-2 border text-xs font-medium"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
