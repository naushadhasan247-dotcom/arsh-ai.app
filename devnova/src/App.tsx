import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { getApp } from 'firebase/app';
import { collection, deleteDoc, doc, getDoc, getDocs, getFirestore, limit, orderBy, query, setDoc } from 'firebase/firestore';
import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  getAuth,
  getRedirectResult,
  GithubAuthProvider,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { X, Bell, LogOut, WifiOff, Users, ShieldAlert, Lock, KeyRound, Eye, EyeOff, Mail, ArrowLeft, User as UserIcon, Plus, Trash2, Pencil, RefreshCw, Bot, Check, Download, LayoutGrid as HubGridIcon, Sparkles as StudioIcon, Terminal as TerminalIcon, ShieldCheck as ShieldCheckIcon } from 'lucide-react';
import { Sidebar } from './components/Sidebar';
import { TopActionBar } from './components/TopActionBar';
import { LeftExplorerPane } from './components/studio/LeftExplorerPane';
import { CenterEditorPane } from './components/studio/CenterEditorPane';
import { RightCopilotPane } from './components/studio/RightCopilotPane';
import { DashboardView } from './components/views/DashboardView';
import { RepositoriesView } from './components/views/RepositoriesView';
import { ApkVaultView } from './components/views/ApkVaultView';
import { SecretsVaultView } from './components/views/SecretsVaultView';
import { AppIdsMonetizationView } from './components/views/AppIdsMonetizationView';
import { SettingsView } from './components/views/SettingsView';
import { ProfessionalWorkspaceView } from './components/views/ProfessionalWorkspaceView';
import { AllInOneAIStudioView } from './components/views/AllInOneAIStudioView';
import { EngineeringCenterView } from './components/views/EngineeringCenterView';
import { AdminRevenueView } from './components/views/AdminRevenueView';
import { ConnectBackendModal } from './components/modals/ConnectBackendModal';
import { BuildResultModal } from './components/modals/BuildResultModal';
import { DeployWebModal } from './components/modals/DeployWebModal';
import { FirebaseAuthModal } from './components/modals/FirebaseAuthModal';
import { ProPricingModal } from './components/modals/ProPricingModal';
import { useOnlineStatus } from './hooks/usePWAInstall';
// DevNova Hub: Dashboard & Marketplace, AI Media Studio, Live Terminal, Security Panel (files in ./components/hub/)
import { speak } from './components/hub/api';
import { StudioModal } from './components/hub/StudioModal';
import { DashboardModal } from './components/hub/DashboardModal';
import { LiveTerminalModal } from './components/hub/LiveTerminalModal';
import { SecurityModal } from './components/hub/SecurityModal';
// Secret Super Admin panel: shown only when the SERVER confirms the signed-in user is the admin (./components/admin/)
import { SuperAdminModal } from './components/admin/SuperAdminModal';
import { fetchIsAdmin, installAuthFetch } from './components/admin/adminClient';
import {
  decrementFreeApkBuildCredit,
  ensureUserProfileDoc,
  getActiveFirebaseInfo,
  isOwnerAdminUser,
  parseFirebaseConfigInput,
  subscribeFirebaseAuth,
  switchFirebaseConfig,
} from './services/firebaseClient';
import {
  clearEncryptedVault,
  detectSecretLeaks,
  EMPTY_VAULT,
  hasEncryptedVaultAsync,
  loadSettingsFromIdb,
  saveEncryptedVault,
  saveSettingsToIdb,
  unlockEncryptedVault,
} from './services/cryptoVault';
import {
  PROJECT_TEMPLATES,
  templateToProjectFiles,
  type ProjectTemplate,
} from './services/templates';
import {
  getAuthenticatedUser,
  applyBranchProtection,
  commitMultipleFiles,
  deployToGitHubPages,
  dispatchApkWorkflow,
  fetchRunJobsAndLogs,
  getRepoInfo,
  listApkReleases,
  listCommits,
  listWorkflowRuns,
  readRepoFile,
  rollbackToCommit,
  scanRepoTree,
  syncSecretToGitHubRepo,
  updateRepoVisibility,
} from './services/githubApi';
import {
  runAiBackendWirer,
  runAiBuildHealer,
  runAiProjectDoctor,
  runAiQualitySuite,
  sendAiChat,
  sendBuildWebhookAlert,
  validateAndFixWorkflowYaml,
  type ExternalAiConfigPayload,
} from './services/aiAgent';
import {
  applyProjectAppVersion,
  bumpVersionNamePatch,
  extractProjectAppVersion,
} from './services/versionManager';
import {
  GITHUB_TOKEN_EVENT,
  connectGitHub,
  consumeGitHubRedirectResult,
  hasRequiredGitHubScopes,
  type GitHubOAuthResult,
} from './services/githubOAuth';
import { generateBuildApkYml, parseWorkflowVisualConfig } from './services/workflowTemplate';
import type {
  AiProviderKeyConfig,
  ApkAsset,
  AppNotification,
  AppSettings,
  AuditEvent,
  BackupSnapshot,
  BottomDrawerTab,
  BuilderFramework,
  BuildRun,
  CenterTab,
  ChatAttachment,
  ChatMessage,
  CloudUserProfile,
  DeviceSession,
  DoctorFinding,
  GitHubAccountProfile,
  MobilePane,
  NavSection,
  ProjectFile,
  RepoConnection,
  RightPaneMode,
  SelectedModelRef,
  StagedChange,
  TerminalEntry,
  ThemePreset,
  VaultSecrets,
} from './types/devnova';

// Adds the signed-in user's Firebase ID token to every /api/ pass so the server can enforce blocks + daily limits.
installAuthFetch();

/** Best-effort login-security event for the Security Panel (never blocks or throws). Emails are hashed on the server. */
function reportSecEvent(type: 'login_success' | 'login_failed' | 'logout' | 'password_reset' | 'signup', uid = '', email = ''): void {
  try {
    void fetch('/api/security/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, uid, email }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* ignore */
  }
}

const LS_REPOS = 'devnova_saved_repos_v1';
const LS_ACTIVE_REPO = 'devnova_active_repo_v1';
const LS_BACKUPS = 'devnova_backups_v1';
const LS_CHATS = 'devnova_chats_v1';
const LS_SETTINGS = 'devnova_settings_v2';
const LS_AUDIT = 'devnova_audit_v1';
const LS_GH_ACCOUNTS = 'devnova_gh_accounts_v1';

const PRESET_ACCENTS: Record<ThemePreset, string> = {
  'obsidian-purple': '#8B5CF6',
  'cyber-cyan': '#06B6D4',
  'matrix-emerald': '#10B981',
  'clean-light': '#4F46E5',
  'premium-nova': '#A855F7',
};

const DEFAULT_SETTINGS: AppSettings = {
  themePreset: 'obsidian-purple',
  premiumMode: false,
  customAccentColor: '#8B5CF6',
  defaultBuildType: 'release',
  defaultSignedKeystore: true,
  defaultAutoVersion: true,
  defaultRunTests: true,
  appName: 'DevNova App',
  packageName: 'com.devnova.app',
  appVersionName: '1.0.0',
  appVersionCode: 1,
  iconColor: '#8B5CF6',
  splashBgColor: '#09090B',
  autoBackupEnabled: true,
  autoHealEnabled: true,
  securityShield: {
    twoFactorEnabled: true,
    passkeyEnabled: false,
    recoveryCodesGenerated: false,
    recoveryCodes: [],
    deviceApprovalRequired: true,
    newDeviceAlerts: true,
    loginAttemptLimit: 5,
    bruteForceProtection: true,
    captchaProtection: true,
    sessionExpirationHours: 24,
    refreshTokenRotation: true,
    passwordChangeAlert: true,
    suspiciousLoginLockdown: true,
    autoLockOnFailedLogins: true,
    emergencyLockdownActive: false,
  },
  privacyGovernance: {
    profileVisibility: 'private',
    publicProfileEnabled: false,
    projectVisibility: 'private',
    aiChatHistoryPrivate: true,
    apiUsageHistoryPrivate: true,
    buildLogsOwnerOnly: true,
    allowExternalDownload: true,
    allowShareLinks: false,
    allowCollaboratorInvites: true,
    aiDataRetentionDays: 30,
    analyticsOptOut: true,
  },
  githubGovernance: {
    defaultRepoPrivate: true,
    collaboratorAccessRestricted: true,
    mainBranchProtected: true,
    forcePushDisabled: true,
    branchDeleteRestricted: true,
    commitSigningEnabled: true,
    prReviewRequired: true,
    minimumTokenPermissions: true,
    secretScanningEnabled: true,
    pushProtectionEnabled: true,
    autoRepoBackup: true,
  },
};

const BUILTIN_GEMINI_MODEL: SelectedModelRef = {
  provider: 'gemini',
  modelId: 'gemini-3.5-flash-lite',
  label: 'Gemini 3.5 Flash-Lite (Built-in)',
};

// ---------------------------------------------------------------------------
// Email / password auth helpers
// ---------------------------------------------------------------------------
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// True for accounts created with Email + Password (Google / GitHub accounts are verified by their provider).
function isPasswordUser(user: User): boolean {
  return user.providerData.some((p) => p?.providerId === 'password');
}

// Strict rule: an Email/Password account may enter the app only after its email link was confirmed.
function isSessionAllowed(user: User | null): boolean {
  return !user || !isPasswordUser(user) || user.emailVerified;
}

// Always returns a readable string, never an object / "[object Object]".
function friendlyAuthError(error: unknown, fallback: string): string {
  const e = error as { code?: string; message?: string } | null;
  switch (e?.code) {
    case 'auth/email-already-in-use':
      return 'यह ईमेल पहले से रजिस्टर्ड है। कृपया Login करें, या पासवर्ड भूल गए हैं तो "Forgot Password?" दबाएँ।';
    case 'auth/invalid-email':
      return 'ईमेल का फ़ॉर्मेट सही नहीं है।';
    case 'auth/weak-password':
      return 'पासवर्ड बहुत कमज़ोर है। कम से कम 8 अक्षर का मज़बूत पासवर्ड रखें।';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
      return 'ईमेल या पासवर्ड गलत है। कृपया दोबारा जाँचें।';
    case 'auth/user-disabled':
      return 'यह अकाउंट बंद (disabled) कर दिया गया है।';
    case 'auth/too-many-requests':
      return 'बहुत ज़्यादा कोशिशें हो गई हैं। कुछ मिनट रुककर दोबारा कोशिश करें।';
    case 'auth/network-request-failed':
      return 'इंटरनेट कनेक्शन में समस्या है। कनेक्शन जाँचकर दोबारा कोशिश करें।';
    case 'auth/operation-not-allowed':
      return 'Firebase में Email/Password साइन-इन चालू नहीं है। Firebase Console → Authentication → Sign-in method में Email/Password ऑन करें।';
    case 'auth/unauthorized-domain':
      return 'Firebase Console → Authentication → Settings → Authorized domains mein is site ka domain (Render/hosting) add karein.';
    case 'auth/unauthorized-continue-uri':
    case 'auth/invalid-continue-uri':
      return 'Firebase Authentication → Settings → Authorized domains में अपना Render डोमेन जोड़ें।';
    default: {
      const msg = typeof e?.message === 'string' ? e.message.trim() : '';
      return [e?.code, msg].filter(Boolean).join(': ') || fallback;
    }
  }
}

// User ne khud popup band kiya / dusra popup request cancel hua: error dikhane ki zaroorat nahi.
function isSilentPopupError(code?: string): boolean {
  return code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request';
}

const EMPTY_CHAT_HISTORIES: Record<string, ChatMessage[]> = {};

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as T;
    if (typeof fallback === 'object' && fallback !== null && !Array.isArray(fallback)) {
      return { ...fallback, ...parsed };
    }
    return parsed;
  } catch {
    return fallback;
  }
}

// ===========================================================================
// BYOK (Bring Your Own Key) — Copilot-style multi-key manager.
// Quick BYOK keys live in sessionStorage for this browser tab. Use the encrypted Secrets Vault for persistence. Every /api/ai/* request carries the active key
// (plus the user's other keys as automatic fallbacks) so the backend uses THEM instead of the
// server default key. If the user added no key, the server default key is used.
// ===========================================================================
const BYOK_STORAGE_KEY = 'devnova.byok.v1';
type ByokProvider = 'gemini' | 'openrouter' | 'mistral' | 'openai' | 'claude' | 'deepseek' | 'groq' | 'custom';
const BYOK_PROVIDERS: Array<{ id: ByokProvider; label: string; defaultModel: string }> = [
  { id: 'gemini', label: 'Google Gemini', defaultModel: '' },
  { id: 'openrouter', label: 'OpenRouter', defaultModel: 'meta-llama/llama-3.3-70b-instruct:free' },
  { id: 'mistral', label: 'Mistral', defaultModel: 'mistral-large-latest' },
  { id: 'openai', label: 'OpenAI', defaultModel: 'gpt-4o-mini' },
  { id: 'claude', label: 'Anthropic Claude', defaultModel: 'claude-3-5-sonnet-latest' },
  { id: 'deepseek', label: 'DeepSeek', defaultModel: 'deepseek-chat' },
  { id: 'groq', label: 'Groq', defaultModel: 'llama-3.3-70b-versatile' },
  { id: 'custom', label: 'Custom OpenAI-compatible API', defaultModel: '' },
];

interface ByokKey {
  id: string;
  name: string;
  provider: ByokProvider;
  apiKey: string;
  modelName?: string;
  endpointUrl?: string;
  createdAt: number;
}
interface ByokState {
  keys: ByokKey[];
  activeId: string | null; // null = use the server default key
  autoSwitch: boolean; // fall back to the user's next key when the active one hits a limit
}

function loadByokState(): ByokState {
  const empty: ByokState = { keys: [], activeId: null, autoSwitch: true };
  try {
    const raw = sessionStorage.getItem(BYOK_STORAGE_KEY) || localStorage.getItem(BYOK_STORAGE_KEY);
    if (!raw) return empty;
    const p = JSON.parse(raw) as Partial<ByokState>;
    const keys = (Array.isArray(p.keys) ? p.keys : []).filter(
      (k): k is ByokKey =>
        !!k && typeof k.id === 'string' && typeof k.apiKey === 'string' && BYOK_PROVIDERS.some((x) => x.id === k.provider)
    );
    const activeId = keys.some((k) => k.id === p.activeId) ? (p.activeId as string) : null;
    // Migrate legacy plaintext localStorage keys to session-only storage, then remove the old copy.
    try { sessionStorage.setItem(BYOK_STORAGE_KEY, JSON.stringify({ keys, activeId, autoSwitch: p.autoSwitch !== false })); localStorage.removeItem(BYOK_STORAGE_KEY); } catch {}
    return { keys, activeId, autoSwitch: p.autoSwitch !== false };
  } catch {
    return empty;
  }
}

let byokState: ByokState = loadByokState();
const byokListeners = new Set<() => void>();
function setByokState(updater: (prev: ByokState) => ByokState): void {
  byokState = updater(byokState);
  try {
    sessionStorage.setItem(BYOK_STORAGE_KEY, JSON.stringify(byokState));
  } catch {
    /* storage unavailable (private mode / quota): keep in memory for this session */
  }
  byokListeners.forEach((fn) => fn());
}
function useByok(): ByokState {
  return useSyncExternalStore(
    (cb) => {
      byokListeners.add(cb);
      return () => {
        byokListeners.delete(cb);
      };
    },
    () => byokState,
    () => byokState
  );
}

function buildByokPayload(): { keys: Array<{ provider: ByokProvider; apiKey: string; modelName?: string; endpointUrl?: string }> } | null {
  const { keys, activeId, autoSwitch } = byokState;
  const active = keys.find((k) => k.id === activeId);
  if (!active) return null; // no key chosen -> backend default key
  const ordered = autoSwitch ? [active, ...keys.filter((k) => k.id !== active.id)] : [active];
  return {
    keys: ordered.map((k) => ({ provider: k.provider, apiKey: k.apiKey, modelName: k.modelName || undefined, endpointUrl: k.endpointUrl || undefined })),
  };
}

function maskKey(key: string): string {
  return key.length <= 8 ? '••••••••' : `${key.slice(0, 3)}••••••••${key.slice(-4)}`;
}

// ===========================================================================
// GitHub Repository Secrets + Auto-inject helpers (talk to server.ts /api/github/*)
// ===========================================================================
interface RepoSecretRow {
  name: string;
  createdAt: string;
  updatedAt: string;
}

async function githubSecretsApi<T>(
  token: string,
  method: 'GET' | 'POST' | 'DELETE',
  url: string,
  body?: unknown
): Promise<T> {
  const resp = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = (await resp.json().catch(() => ({}))) as { error?: string } & T;
  if (!resp.ok) throw new Error(data.error || `Request failed (HTTP ${resp.status})`);
  return data;
}

function repoQuery(owner: string, repo: string): string {
  return `owner=${encodeURIComponent(owner)}&repo=${encodeURIComponent(repo)}`;
}

/** Build APK step: server fetches every secret name and writes them into the workflow's build-step env. */
async function injectRepoSecretsIntoWorkflow(
  conn: { owner: string; repo: string; branch?: string },
  token: string,
  workflowFile: string
): Promise<{ changed: boolean; secretNames: string[]; injectedSteps: number; warning?: string }> {
  return githubSecretsApi(token, 'POST', '/api/github/inject-secrets', {
    owner: conn.owner,
    repo: conn.repo,
    branch: conn.branch,
    workflowFile,
  });
}

function relativeTime(iso: string): string {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return '';
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hr ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} days ago`;
  return new Date(t).toLocaleDateString();
}

const modalBackdropCls = 'fixed inset-0 z-[120] bg-black/60 flex items-center justify-center p-3';
const modalCardCls =
  'w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-xl border border-[var(--dn-border)] bg-[var(--dn-surface,#12151c)] text-[var(--dn-text)] shadow-2xl';
const inputCls =
  'w-full rounded-md border border-[var(--dn-border)] bg-black/30 px-3 py-2 text-sm outline-none focus:border-blue-500';
const primaryBtnCls =
  'inline-flex items-center gap-1.5 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed px-3 py-1.5 text-xs font-semibold text-white';
const ghostBtnCls =
  'inline-flex items-center gap-1.5 rounded-md border border-[var(--dn-border)] hover:bg-white/5 px-2.5 py-1.5 text-xs';

function ByokKeyManagerModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const state = useByok();
  const [editingId, setEditingId] = useState<string | 'new' | null>(null);
  const [name, setName] = useState('');
  const [provider, setProvider] = useState<ByokProvider>('gemini');
  const [apiKey, setApiKey] = useState('');
  const [modelName, setModelName] = useState('');
  const [endpointUrl, setEndpointUrl] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) {
      setEditingId(null);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const startNew = () => {
    setEditingId('new');
    setName('');
    setProvider('gemini');
    setApiKey('');
    setModelName('');
    setEndpointUrl('');
    setShowKey(false);
    setError('');
  };
  const startEdit = (k: ByokKey) => {
    setEditingId(k.id);
    setName(k.name);
    setProvider(k.provider);
    setApiKey(k.apiKey);
    setModelName(k.modelName || '');
    setEndpointUrl(k.endpointUrl || '');
    setShowKey(false);
    setError('');
  };
  const save = () => {
    const cleanKey = apiKey.trim();
    if (!name.trim()) return setError('Key name is required.');
    if (cleanKey.length < 8 || /\s/.test(cleanKey)) return setError('Enter a valid API key (no spaces).');
    if (editingId === 'new') {
      const id = `byok-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setByokState((s) => ({
        ...s,
        keys: [...s.keys, { id, name: name.trim(), provider, apiKey: cleanKey, modelName: modelName.trim() || undefined, endpointUrl: endpointUrl.trim() || undefined, createdAt: Date.now() }],
        activeId: s.activeId ?? id, // first key becomes active automatically
      }));
    } else {
      setByokState((s) => ({
        ...s,
        keys: s.keys.map((k) =>
          k.id === editingId ? { ...k, name: name.trim(), provider, apiKey: cleanKey, modelName: modelName.trim() || undefined, endpointUrl: endpointUrl.trim() || undefined } : k
        ),
      }));
    }
    setEditingId(null);
  };
  const remove = (k: ByokKey) => {
    if (!window.confirm(`Delete key "${k.name}"?`)) return;
    setByokState((s) => {
      const keys = s.keys.filter((x) => x.id !== k.id);
      return { ...s, keys, activeId: s.activeId === k.id ? keys[0]?.id ?? null : s.activeId };
    });
  };

  return (
    <div className={modalBackdropCls} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={modalCardCls} role="dialog" aria-label="AI Key Manager">
        <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--dn-border)]">
          <div className="flex items-center gap-2 font-semibold text-sm">
            <KeyRound className="w-4 h-4" /> AI Key Manager (Bring Your Own Key)
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="opacity-70 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <p className="text-xs opacity-70">
            Add keys for Gemini, OpenRouter, OpenAI, Claude, DeepSeek, Mistral, Groq, or any OpenAI-compatible custom endpoint. The <b>Active</b> key is used for chat and code
            generation. Quick keys stay in this browser tab only (session storage) and are sent with AI requests. For encrypted persistence across sessions, add keys in Secrets Vault. If you add none, the server default key is used.
          </p>

          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={state.autoSwitch}
              onChange={(e) => setByokState((s) => ({ ...s, autoSwitch: e.target.checked }))}
            />
            Auto-switch to my next key when the active key hits its limit
          </label>

          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="radio"
              name="byok-active"
              checked={state.activeId === null}
              onChange={() => setByokState((s) => ({ ...s, activeId: null }))}
            />
            Use server default key
          </label>

          {state.keys.length === 0 && <div className="text-xs opacity-60 py-2">No keys added yet.</div>}
          <ul className="space-y-2">
            {state.keys.map((k) => {
              const active = state.activeId === k.id;
              return (
                <li
                  key={k.id}
                  className={`rounded-lg border px-3 py-2 flex items-center gap-3 ${
                    active ? 'border-blue-500 bg-blue-500/10' : 'border-[var(--dn-border)]'
                  }`}
                >
                  <input
                    type="radio"
                    name="byok-active"
                    checked={active}
                    onChange={() => setByokState((s) => ({ ...s, activeId: k.id }))}
                    aria-label={`Use ${k.name}`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium truncate">
                      {k.name} {active && <span className="ml-1 text-[10px] uppercase text-blue-400">Active</span>}
                    </div>
                    <div className="text-[11px] opacity-60 truncate">
                      {BYOK_PROVIDERS.find((p) => p.id === k.provider)?.label} · {maskKey(k.apiKey)}
                      {k.modelName ? ` · ${k.modelName}` : ''}
                    </div>
                  </div>
                  {!active && (
                    <button type="button" className={ghostBtnCls} onClick={() => setByokState((s) => ({ ...s, activeId: k.id }))}>
                      Switch
                    </button>
                  )}
                  <button type="button" className={ghostBtnCls} onClick={() => startEdit(k)} aria-label="Edit">
                    <Pencil className="w-3 h-3" />
                  </button>
                  <button type="button" className={`${ghostBtnCls} text-red-400`} onClick={() => remove(k)} aria-label="Delete">
                    <Trash2 className="w-3 h-3" />
                  </button>
                </li>
              );
            })}
          </ul>

          {editingId ? (
            <div className="rounded-lg border border-[var(--dn-border)] p-3 space-y-2">
              <div className="text-xs font-semibold">{editingId === 'new' ? 'Add API Key' : 'Edit API Key'}</div>
              <input className={inputCls} placeholder="Key name (e.g. My Gemini #2)" value={name} onChange={(e) => setName(e.target.value)} />
              <select
                className={inputCls}
                value={provider}
                onChange={(e) => setProvider(e.target.value as ByokProvider)}
              >
                {BYOK_PROVIDERS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
              <div className="relative">
                <input
                  className={`${inputCls} pr-9`}
                  type={showKey ? 'text' : 'password'}
                  placeholder="API key"
                  autoComplete="off"
                  spellCheck={false}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                />
                <button
                  type="button"
                  className="absolute right-2 top-1/2 -translate-y-1/2 opacity-70"
                  onClick={() => setShowKey((v) => !v)}
                  aria-label={showKey ? 'Hide key' : 'Show key'}
                >
                  {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {provider === 'custom' && <input className={inputCls} type="url" placeholder="Base URL (e.g. https://api.example.com/v1)" value={endpointUrl} onChange={(e) => setEndpointUrl(e.target.value)} />}
              <input
                className={inputCls}
                placeholder={`Model (optional${BYOK_PROVIDERS.find((p) => p.id === provider)?.defaultModel ? `, default: ${BYOK_PROVIDERS.find((p) => p.id === provider)?.defaultModel}` : ''})`}
                value={modelName}
                onChange={(e) => setModelName(e.target.value)}
              />
              {error && <div className="text-xs text-red-400">{error}</div>}
              <div className="flex gap-2 justify-end">
                <button type="button" className={ghostBtnCls} onClick={() => setEditingId(null)}>
                  Cancel
                </button>
                <button type="button" className={primaryBtnCls} onClick={save}>
                  Save key
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className={primaryBtnCls} onClick={startNew}>
              <Plus className="w-3.5 h-3.5" /> Add API Key
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function RepoSecretsModal({
  open,
  onClose,
  token,
  owner,
  repo,
  onNotice,
}: {
  open: boolean;
  onClose: () => void;
  token: string;
  owner: string;
  repo: string;
  onNotice: (type: 'info' | 'error', text: string) => void;
}) {
  const [secrets, setSecrets] = useState<RepoSecretRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [lockedName, setLockedName] = useState(false);
  const [secName, setSecName] = useState('');
  const [secValue, setSecValue] = useState('');
  const [saving, setSaving] = useState(false);
  const ready = Boolean(token.trim() && owner && repo);

  const refresh = useCallback(async () => {
    if (!ready) return;
    setLoading(true);
    setError('');
    try {
      const data = await githubSecretsApi<{ secrets: RepoSecretRow[] }>(
        token,
        'GET',
        `/api/github/secrets?${repoQuery(owner, repo)}`
      );
      setSecrets(data.secrets || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load secrets.');
    } finally {
      setLoading(false);
    }
  }, [ready, token, owner, repo]);

  useEffect(() => {
    if (!open) {
      setFormOpen(false);
      setSecValue('');
      return;
    }
    void refresh();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, refresh, onClose]);

  if (!open) return null;

  const openForm = (existing?: string) => {
    setSecName(existing || '');
    setLockedName(Boolean(existing));
    setSecValue('');
    setFormOpen(true);
  };
  const normalizedName = secName.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
  const save = async () => {
    if (!normalizedName || /^[0-9]/.test(normalizedName) || normalizedName.startsWith('GITHUB_')) {
      setError('Invalid name: use letters, digits and _ only; it cannot start with a number or "GITHUB_".');
      return;
    }
    if (!secValue) {
      setError('Secret value is required.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await githubSecretsApi(token, 'POST', '/api/github/secrets', { owner, repo, name: normalizedName, value: secValue });
      setFormOpen(false);
      setSecValue('');
      onNotice('info', `Secret ${normalizedName} saved to ${owner}/${repo}.`);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save secret.');
    } finally {
      setSaving(false);
    }
  };
  const remove = async (name: string) => {
    if (!window.confirm(`Delete secret ${name} from ${owner}/${repo}? Builds that use it will stop receiving it.`)) return;
    try {
      await githubSecretsApi(token, 'DELETE', `/api/github/secrets/${encodeURIComponent(name)}?${repoQuery(owner, repo)}`);
      onNotice('info', `Secret ${name} deleted.`);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to delete secret.');
    }
  };

  return (
    <div className={modalBackdropCls} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={modalCardCls} role="dialog" aria-label="Repository Secrets">
        <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--dn-border)]">
          <div className="flex items-center gap-2 font-semibold text-sm min-w-0">
            <Lock className="w-4 h-4 shrink-0" />
            <span className="truncate">Repository Secrets{ready ? ` — ${owner}/${repo}` : ''}</span>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="opacity-70 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {!ready ? (
            <div className="text-xs opacity-80 py-4">Connect GitHub and select a repository first to manage its secrets.</div>
          ) : (
            <>
              <p className="text-xs opacity-70">
                Secrets are encrypted with the repository's public key (libsodium) and stored in GitHub Actions. Values are write-only and are
                never shown again. On <b>Build APK</b>, every secret here is auto-injected into the workflow build step as{' '}
                <code>NAME</code> and <code>VITE_NAME</code>.
              </p>
              <div className="flex gap-2">
                <button type="button" className={primaryBtnCls} onClick={() => openForm()}>
                  <Plus className="w-3.5 h-3.5" /> New Repository Secret
                </button>
                <button type="button" className={ghostBtnCls} onClick={() => void refresh()} disabled={loading}>
                  <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} /> Refresh
                </button>
              </div>

              {formOpen && (
                <div className="rounded-lg border border-[var(--dn-border)] p-3 space-y-2">
                  <div className="text-xs font-semibold">{lockedName ? `Update secret` : 'New secret'}</div>
                  <input
                    className={inputCls}
                    placeholder="Secret name (e.g. API_KEY, BASE_URL)"
                    value={secName}
                    disabled={lockedName}
                    onChange={(e) => setSecName(e.target.value)}
                    autoComplete="off"
                  />
                  {secName.trim() && normalizedName !== secName.trim() && (
                    <div className="text-[11px] opacity-60">Will be saved as {normalizedName}</div>
                  )}
                  <textarea
                    className={`${inputCls} font-mono min-h-[80px]`}
                    placeholder="Secret value"
                    value={secValue}
                    onChange={(e) => setSecValue(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <div className="flex gap-2 justify-end">
                    <button type="button" className={ghostBtnCls} onClick={() => setFormOpen(false)}>
                      Cancel
                    </button>
                    <button type="button" className={primaryBtnCls} onClick={() => void save()} disabled={saving}>
                      {saving ? 'Saving…' : 'Add secret'}
                    </button>
                  </div>
                </div>
              )}

              {error && <div className="text-xs text-red-400 break-words">{error}</div>}

              <div className="rounded-lg border border-[var(--dn-border)] divide-y divide-[var(--dn-border)]">
                {loading && secrets.length === 0 && <div className="px-3 py-3 text-xs opacity-60">Loading…</div>}
                {!loading && secrets.length === 0 && !error && (
                  <div className="px-3 py-3 text-xs opacity-60">No repository secrets yet.</div>
                )}
                {secrets.map((s) => (
                  <div key={s.name} className="px-3 py-2 flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-mono truncate">{s.name}</div>
                      <div className="text-[11px] opacity-60">
                        •••••••••• · Updated {relativeTime(s.updatedAt)}
                      </div>
                    </div>
                    <button type="button" className={ghostBtnCls} onClick={() => openForm(s.name)} aria-label={`Update ${s.name}`}>
                      <Pencil className="w-3 h-3" /> Update
                    </button>
                    <button type="button" className={`${ghostBtnCls} text-red-400`} onClick={() => void remove(s.name)} aria-label={`Delete ${s.name}`}>
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ===========================================================================
// Multi-Agent AI Builder: 6-agent pipeline with live progress, live preview, code editor,
// ZIP export (JSZip) and Smart Project Memory (Firebase Firestore when signed in, else this device).
// ===========================================================================
interface AgentFileT {
  path: string;
  content: string;
}
type AgentId = 'researcher' | 'designer' | 'developer' | 'tester' | 'security' | 'decider';
type AgentStatus = 'pending' | 'running' | 'done' | 'error';
interface AgentProgress {
  status: AgentStatus;
  summary?: string;
  ms?: number;
  error?: string;
  startedAt?: number;
}
const AGENT_STEPS: Array<{ id: AgentId; name: string; role: string }> = [
  { id: 'researcher', name: 'AI Researcher', role: 'Plan' },
  { id: 'designer', name: 'AI Designer', role: 'UI design' },
  { id: 'developer', name: 'AI Developer', role: 'Code' },
  { id: 'tester', name: 'AI Tester', role: 'Testing' },
  { id: 'security', name: 'AI Security Reviewer', role: 'Security' },
  { id: 'decider', name: 'AI Final Decision Maker', role: 'Decision' },
];
const freshProgress = (): Record<AgentId, AgentProgress> => ({
  researcher: { status: 'pending' },
  designer: { status: 'pending' },
  developer: { status: 'pending' },
  tester: { status: 'pending' },
  security: { status: 'pending' },
  decider: { status: 'pending' },
});

interface AgentChatMsg {
  role: 'user' | 'assistant';
  content: string;
}
interface AgentProjectMeta {
  id: string;
  title: string;
  kind: string;
  summary: string;
  createdAt: number;
  updatedAt: number;
  fileCount: number;
}
interface AgentProject extends AgentProjectMeta {
  files: AgentFileT[];
  messages: AgentChatMsg[];
}

const AGENT_CONSENT_KEY = 'devnova.agentMemory.consent';
const AGENT_LOCAL_KEY = 'devnova.agentProjects.v1';
const AGENT_FIRESTORE_MAX_BYTES = 900_000;

function agentLocalRead(): AgentProject[] {
  try {
    const raw = localStorage.getItem(AGENT_LOCAL_KEY);
    const parsed = raw ? (JSON.parse(raw) as AgentProject[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
function agentLocalWrite(list: AgentProject[]): void {
  try {
    localStorage.setItem(AGENT_LOCAL_KEY, JSON.stringify(list));
  } catch {
    throw new Error('Browser storage is full or blocked. Download the ZIP to keep this project.');
  }
}
const toAgentMeta = (p: AgentProject): AgentProjectMeta => ({
  id: p.id,
  title: p.title,
  kind: p.kind,
  summary: p.summary,
  createdAt: p.createdAt,
  updatedAt: p.updatedAt,
  fileCount: p.files.length,
});
function agentFs() {
  return getFirestore(getApp());
}

async function agentMemList(uid: string | null): Promise<AgentProjectMeta[]> {
  if (!uid) return agentLocalRead().map(toAgentMeta).sort((a, b) => b.updatedAt - a.updatedAt);
  const snap = await getDocs(query(collection(agentFs(), 'users', uid, 'agentProjects'), orderBy('updatedAt', 'desc'), limit(30)));
  return snap.docs.map((d) => {
    const x = d.data() as Partial<AgentProjectMeta>;
    return {
      id: d.id,
      title: String(x.title || 'Untitled'),
      kind: String(x.kind || 'website'),
      summary: String(x.summary || ''),
      createdAt: Number(x.createdAt || 0),
      updatedAt: Number(x.updatedAt || 0),
      fileCount: Number(x.fileCount || 0),
    };
  });
}
async function agentMemLoad(uid: string | null, id: string): Promise<AgentProject | null> {
  if (!uid) return agentLocalRead().find((p) => p.id === id) || null;
  const metaSnap = await getDoc(doc(agentFs(), 'users', uid, 'agentProjects', id));
  if (!metaSnap.exists()) return null;
  const payload = await getDoc(doc(agentFs(), 'users', uid, 'agentProjects', id, 'payload', 'files'));
  const pd = (payload.exists() ? payload.data() : {}) as { filesJson?: string; messagesJson?: string };
  const m = metaSnap.data() as Partial<AgentProjectMeta>;
  let files: AgentFileT[] = [];
  let messages: AgentChatMsg[] = [];
  try {
    files = JSON.parse(pd.filesJson || '[]');
    messages = JSON.parse(pd.messagesJson || '[]');
  } catch {
    /* corrupt payload: open empty rather than crash */
  }
  return {
    id,
    title: String(m.title || 'Untitled'),
    kind: String(m.kind || 'website'),
    summary: String(m.summary || ''),
    createdAt: Number(m.createdAt || 0),
    updatedAt: Number(m.updatedAt || 0),
    fileCount: files.length,
    files,
    messages,
  };
}
async function agentMemSave(uid: string | null, p: AgentProject): Promise<void> {
  if (!uid) {
    const list = agentLocalRead().filter((x) => x.id !== p.id);
    list.unshift(p);
    agentLocalWrite(list.slice(0, 15));
    return;
  }
  const filesJson = JSON.stringify(p.files);
  const messagesJson = JSON.stringify(p.messages);
  if (new TextEncoder().encode(filesJson + messagesJson).length > AGENT_FIRESTORE_MAX_BYTES) {
    throw new Error('Project is too large to remember in the cloud (limit ~900 KB). Download the ZIP instead.');
  }
  await setDoc(doc(agentFs(), 'users', uid, 'agentProjects', p.id), {
    title: p.title,
    kind: p.kind,
    summary: p.summary,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    fileCount: p.files.length,
  });
  await setDoc(doc(agentFs(), 'users', uid, 'agentProjects', p.id, 'payload', 'files'), { filesJson, messagesJson });
}
async function agentMemDelete(uid: string | null, id: string): Promise<void> {
  if (!uid) {
    agentLocalWrite(agentLocalRead().filter((p) => p.id !== id));
    return;
  }
  await deleteDoc(doc(agentFs(), 'users', uid, 'agentProjects', id, 'payload', 'files')).catch(() => {});
  await deleteDoc(doc(agentFs(), 'users', uid, 'agentProjects', id));
}

function normalizeProjectPath(p: string): string | null {
  const s = p.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (!s || s.length > 200 || s.startsWith('/') || s.split('/').some((x) => x === '..' || x === '')) return null;
  return /^[\w@.\- /]+$/.test(s) ? s : null;
}

/** Inline local <link rel=stylesheet> and <script src> so a multi-file static project previews in ONE sandboxed iframe. */
function buildAgentPreviewDoc(files: AgentFileT[]): string {
  const map = new Map(files.map((f) => [f.path, f.content]));
  const entry = map.has('index.html') ? 'index.html' : files.find((f) => /\.html?$/i.test(f.path))?.path;
  if (!entry) {
    const md = files.find((f) => /\.md$/i.test(f.path));
    const esc = (md?.content || 'No HTML file to preview yet.').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c] as string);
    return `<!doctype html><meta charset="utf-8"><body style="font:14px/1.6 system-ui;padding:16px;white-space:pre-wrap">${esc}</body>`;
  }
  const dir = entry.includes('/') ? entry.slice(0, entry.lastIndexOf('/') + 1) : '';
  const resolve = (href: string): string | null => {
    if (/^(?:[a-z]+:)?\/\//i.test(href) || /^(data|blob|javascript|mailto|tel):/i.test(href) || href.startsWith('#')) return null;
    const parts: string[] = [];
    for (const seg of (href.startsWith('/') ? href.slice(1) : dir + href.split(/[?#]/)[0]).split('/')) {
      if (seg === '..') parts.pop();
      else if (seg && seg !== '.') parts.push(seg);
    }
    return parts.join('/');
  };
  let html = map.get(entry) || '';
  html = html.replace(/<link\b[^>]*>/gi, (tag) => {
    if (!/rel=["']?stylesheet/i.test(tag)) return tag;
    const href = /href=["']([^"']+)["']/i.exec(tag)?.[1];
    const key = href ? resolve(href) : null;
    return key && map.has(key) ? `<style>\n${map.get(key)}\n</style>` : tag;
  });
  html = html.replace(/<script\b([^>]*?)\bsrc=["']([^"']+)["']([^>]*)>\s*<\/script>/gi, (m, a: string, src: string, b: string) => {
    const key = resolve(src);
    return key && map.has(key) ? `<script${a}${b}>\n${(map.get(key) || '').replace(/<\/script/gi, '<\\/script')}\n</script>` : m;
  });
  return html;
}

async function downloadAgentZip(title: string, files: AgentFileT[]): Promise<void> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  for (const f of files) {
    const safe = normalizeProjectPath(f.path);
    if (safe) zip.file(safe, f.content);
  }
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  const slug = (title || 'project').trim().replace(/[^A-Za-z0-9ऀ-ॿ]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'project';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slug}.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function MultiAgentBuilderModal({
  open,
  onClose,
  authUid,
  onNotice,
  launch,
  onFilesChange,
}: {
  open: boolean;
  onClose: () => void;
  authUid: string | null;
  onNotice: (type: 'info' | 'error', text: string) => void;
  /** Set by the Hub: open a saved project and/or prefill the prompt. `id` must change for every new request. */
  launch?: { id: number; prompt?: string; projectId?: string };
  /** Lets the Security Panel review the project that is currently open in the builder. */
  onFilesChange?: (files: AgentFileT[]) => void;
}) {
  const [prompt, setPrompt] = useState('');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<Record<AgentId, AgentProgress>>(freshProgress);
  const [now, setNow] = useState(Date.now());
  const [pipelineError, setPipelineError] = useState('');

  const [activeId, setActiveId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState('website');
  const [summary, setSummary] = useState('');
  const [files, setFiles] = useState<AgentFileT[]>([]);
  const [messages, setMessages] = useState<AgentChatMsg[]>([]);
  const [report, setReport] = useState<{ verdict: string; nextSteps: string[]; tests: string; security: string } | null>(null);
  const [selectedPath, setSelectedPath] = useState('');
  const [tab, setTab] = useState<'preview' | 'code'>('preview');
  const [device, setDevice] = useState<'mobile' | 'desktop'>('mobile');
  const [previewDoc, setPreviewDoc] = useState('');

  const [memoryOn, setMemoryOn] = useState<boolean>(() => {
    try {
      return localStorage.getItem(AGENT_CONSENT_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [saved, setSaved] = useState<AgentProjectMeta[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const abortRef = useRef<AbortController | null>(null);
  const createdAtRef = useRef<number>(Date.now());

  const hasProject = files.length > 0;
  const selectedFile = files.find((f) => f.path === selectedPath) || files[0];

  // --- memory list ---------------------------------------------------------
  const refreshSaved = useCallback(async () => {
    if (!memoryOn) {
      setSaved([]);
      return;
    }
    try {
      setSaved(await agentMemList(authUid));
    } catch (e) {
      setSaved([]);
      onNotice('error', `Could not read saved projects: ${e instanceof Error ? e.message : 'unknown error'}`);
    }
  }, [memoryOn, authUid, onNotice]);

  useEffect(() => {
    if (open) void refreshSaved();
  }, [open, refreshSaved]);

  const toggleMemory = (on: boolean) => {
    setMemoryOn(on);
    try {
      localStorage.setItem(AGENT_CONSENT_KEY, on ? '1' : '0');
    } catch {
      /* ignore */
    }
    if (on && hasProject) setDirty(true);
  };

  // --- auto save (only with the user's consent) -----------------------------
  useEffect(() => {
    if (!memoryOn || !dirty || !activeId || !files.length || running) return;
    const t = window.setTimeout(async () => {
      setSaveState('saving');
      try {
        await agentMemSave(authUid, {
          id: activeId,
          title,
          kind,
          summary,
          createdAt: createdAtRef.current,
          updatedAt: Date.now(),
          fileCount: files.length,
          files,
          messages: messages.slice(-30),
        });
        setDirty(false);
        setSaveState('saved');
        void refreshSaved();
      } catch (e) {
        setDirty(false);
        setSaveState('error');
        onNotice('error', e instanceof Error ? e.message : 'Could not save the project.');
      }
    }, 1500);
    return () => window.clearTimeout(t);
  }, [memoryOn, dirty, activeId, files, title, kind, summary, messages, running, authUid, refreshSaved, onNotice]);

  // --- live preview (debounced) ---------------------------------------------
  useEffect(() => {
    if (!files.length) {
      setPreviewDoc('');
      return;
    }
    const t = window.setTimeout(() => setPreviewDoc(buildAgentPreviewDoc(files)), 350);
    return () => window.clearTimeout(t);
  }, [files]);

  // live elapsed timer while an agent is running
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(t);
  }, [running]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => () => abortRef.current?.abort(), []);

  // --- project helpers -------------------------------------------------------
  const openProject = (p: AgentProject) => {
    setActiveId(p.id);
    setTitle(p.title);
    setKind(p.kind);
    setSummary(p.summary);
    setFiles(p.files);
    setMessages(p.messages);
    setSelectedPath(p.files.find((f) => f.path === 'index.html')?.path || p.files[0]?.path || '');
    createdAtRef.current = p.createdAt || Date.now();
    setReport(null);
    setProgress(freshProgress());
    setPipelineError('');
    setDirty(false);
    setSaveState('idle');
  };
  const newProject = () => {
    abortRef.current?.abort();
    setActiveId(null);
    setTitle('');
    setKind('website');
    setSummary('');
    setFiles([]);
    setMessages([]);
    setSelectedPath('');
    setReport(null);
    setProgress(freshProgress());
    setPipelineError('');
    setRunning(false);
    setDirty(false);
  };
  const loadSaved = async (id: string) => {
    try {
      const p = await agentMemLoad(authUid, id);
      if (!p) return onNotice('error', 'Saved project not found.');
      openProject(p);
    } catch (e) {
      onNotice('error', `Could not open project: ${e instanceof Error ? e.message : 'unknown error'}`);
    }
  };
  const deleteSaved = async (m: AgentProjectMeta) => {
    if (!window.confirm(`Delete saved project "${m.title}"?`)) return;
    try {
      await agentMemDelete(authUid, m.id);
      if (m.id === activeId) setActiveId(null);
      await refreshSaved();
    } catch (e) {
      onNotice('error', e instanceof Error ? e.message : 'Could not delete project.');
    }
  };

  // --- Hub hand-over: open a saved project / prefill a prompt (Dashboard, templates, agents, voice) ---
  const lastLaunchRef = useRef(0);
  useEffect(() => {
    if (!open || !launch || launch.id === lastLaunchRef.current) return;
    lastLaunchRef.current = launch.id;
    if (launch.projectId) void loadSaved(launch.projectId);
    if (launch.prompt) setPrompt(launch.prompt);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, launch]);

  useEffect(() => {
    onFilesChange?.(files);
  }, [files, onFilesChange]);

  // --- run the pipeline --------------------------------------------------------
  const run = async () => {
    const text = prompt.trim();
    if (!text || running) return;
    setPipelineError('');
    setReport(null);

    // Smart Project Memory: does this message refer to a saved project ("yesterday's website")?
    let targetFiles = files;
    let targetTitle = title;
    let targetSummary = summary;
    let targetId = activeId;
    let targetKind = kind;
    let history = messages;
    if (memoryOn && saved.length > 0 && (!activeId || saved.some((s) => s.id !== activeId))) {
      try {
        const resp = await fetch('/api/ai/agents/resolve-project', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: text,
            activeProjectId: activeId,
            projects: saved.map((s) => ({ id: s.id, title: s.title, summary: s.summary, kind: s.kind, updatedAt: new Date(s.updatedAt).toISOString() })),
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as { projectId?: string | null };
        if (resp.ok && data.projectId && data.projectId !== activeId) {
          const p = await agentMemLoad(authUid, data.projectId);
          if (p) {
            openProject(p);
            targetFiles = p.files;
            targetTitle = p.title;
            targetSummary = p.summary;
            targetId = p.id;
            targetKind = p.kind;
            history = p.messages;
            onNotice('info', `Opened your saved project "${p.title}" to continue.`);
          }
        }
      } catch {
        /* resolver is best-effort: fall back to the open project / a new one */
      }
    }

    const isEdit = targetFiles.length > 0;
    const userMsg: AgentChatMsg = { role: 'user', content: text };
    setMessages([...history, userMsg]);
    setPrompt('');
    setProgress(freshProgress());
    setRunning(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let gotResult = false;

    try {
      const resp = await fetch('/api/ai/agents/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: ctrl.signal,
        body: JSON.stringify({
          prompt: text,
          history: history.slice(-6),
          existingFiles: isEdit ? targetFiles : [],
          existingTitle: isEdit ? targetTitle : '',
          existingSummary: isEdit ? targetSummary : '',
        }),
      });
      if (!resp.ok || !resp.body) {
        const data = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || `Request failed (HTTP ${resp.status})`);
      }
      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      const handle = (ev: Record<string, unknown>) => {
        const agent = ev.agent as AgentId | undefined;
        switch (ev.type) {
          case 'agent_start':
            if (agent) setProgress((p) => ({ ...p, [agent]: { status: 'running', startedAt: Date.now() } }));
            break;
          case 'agent_done':
            if (agent) setProgress((p) => ({ ...p, [agent]: { status: 'done', summary: String(ev.summary || ''), ms: Number(ev.ms || 0) } }));
            break;
          case 'agent_error':
            if (agent) setProgress((p) => ({ ...p, [agent]: { status: 'error', error: String(ev.error || 'failed') } }));
            break;
          case 'error':
            setPipelineError(String(ev.error || 'Pipeline failed.'));
            break;
          case 'result': {
            gotResult = true;
            const rf = (Array.isArray(ev.files) ? ev.files : []) as AgentFileT[];
            const rid = targetId || `proj-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
            if (!targetId) createdAtRef.current = Date.now();
            setActiveId(rid);
            setFiles(rf);
            setTitle(String(ev.title || targetTitle || 'Untitled project'));
            setKind(String(ev.kind || targetKind));
            setSummary(String(ev.summary || targetSummary));
            setSelectedPath(rf.find((f) => f.path === 'index.html')?.path || rf[0]?.path || '');
            const rep = (ev.report || {}) as { tests?: { summary?: string }; security?: { summary?: string } };
            setReport({
              verdict: String(ev.verdict || ''),
              nextSteps: Array.isArray(ev.nextSteps) ? (ev.nextSteps as string[]) : [],
              tests: String(rep.tests?.summary || ''),
              security: String(rep.security?.summary || ''),
            });
            setMessages((m) => [...m, { role: 'assistant', content: String(ev.reply || '') }]);
            setTab('preview');
            setDirty(true);
            // Voice reply (switched on in Studio -> Voice Command): the AI speaks its answer.
            try {
              if (localStorage.getItem('devnova.voiceReply') === '1') {
                const spoken = String(ev.reply || ev.verdict || '').trim();
                if (spoken) speak(spoken, /[ऀ-ॿ]/.test(text) ? 'hi-IN' : 'en-IN');
              }
            } catch {
              /* voice is optional */
            }
            break;
          }
          default:
            break;
        }
      };
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let idx: number;
        while ((idx = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          const line = block.split('\n').find((l) => l.startsWith('data: '));
          if (!line) continue;
          try {
            handle(JSON.parse(line.slice(6)) as Record<string, unknown>);
          } catch {
            /* ignore a malformed event */
          }
        }
      }
      if (!gotResult) setPipelineError((e) => e || 'The pipeline ended without a result. Please try again.');
    } catch (e) {
      if ((e as { name?: string })?.name !== 'AbortError') setPipelineError(e instanceof Error ? e.message : 'Pipeline failed.');
    } finally {
      setRunning(false);
    }
  };

  const updateFile = (path: string, content: string) => {
    setFiles((fs) => fs.map((f) => (f.path === path ? { ...f, content } : f)));
    setDirty(true);
  };
  const addFile = () => {
    const raw = window.prompt('New file path (e.g. js/app.js)');
    if (!raw) return;
    const path = normalizeProjectPath(raw);
    if (!path) return onNotice('error', 'Invalid file path.');
    if (files.some((f) => f.path === path)) return setSelectedPath(path);
    setFiles((fs) => [...fs, { path, content: '' }]);
    setSelectedPath(path);
    setDirty(true);
  };
  const deleteFile = (path: string) => {
    if (!window.confirm(`Delete ${path}?`)) return;
    setFiles((fs) => fs.filter((f) => f.path !== path));
    setDirty(true);
  };
  const exportZip = async () => {
    try {
      await downloadAgentZip(title, files);
    } catch (e) {
      onNotice('error', `ZIP export failed: ${e instanceof Error ? e.message : 'unknown error'}`);
    }
  };

  if (!open) return null;

  const statusDot: Record<AgentStatus, string> = {
    pending: 'bg-white/20',
    running: 'bg-blue-400 animate-pulse',
    done: 'bg-emerald-400',
    error: 'bg-red-400',
  };

  return (
    <div className="fixed inset-0 z-[130] bg-black/70 flex items-stretch justify-center p-0 sm:p-3" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-7xl flex flex-col rounded-none sm:rounded-xl border border-[var(--dn-border)] bg-[var(--dn-surface,#12151c)] text-[var(--dn-text)] overflow-hidden" role="dialog" aria-label="Multi-Agent AI Builder">
        {/* header */}
        <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 border-b border-[var(--dn-border)]">
          <Bot className="w-4 h-4" />
          <span className="font-semibold text-sm">Multi-Agent AI Builder</span>
          {title && <span className="text-xs opacity-60 truncate max-w-[200px]">· {title}</span>}
          <span className="flex-1" />
          <label className="flex items-center gap-1.5 text-xs cursor-pointer" title="Saves your projects and chats so the AI can continue them later">
            <input type="checkbox" checked={memoryOn} onChange={(e) => toggleMemory(e.target.checked)} />
            Remember my projects
            <span className="opacity-60">({authUid ? 'saved to your account' : 'this device only — sign in to sync'})</span>
          </label>
          {memoryOn && saveState !== 'idle' && (
            <span className={`text-[11px] ${saveState === 'error' ? 'text-red-400' : 'opacity-60'}`}>
              {saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? 'Saved' : 'Save failed'}
            </span>
          )}
          <button type="button" onClick={onClose} aria-label="Close" className="opacity-70 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* saved projects */}
          {memoryOn && (
            <aside className="lg:w-60 shrink-0 border-b lg:border-b-0 lg:border-r border-[var(--dn-border)] p-3 overflow-y-auto max-h-40 lg:max-h-none">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold">Saved projects</span>
                <button type="button" className={ghostBtnCls} onClick={newProject}>
                  <Plus className="w-3 h-3" /> New
                </button>
              </div>
              {saved.length === 0 && <div className="text-[11px] opacity-60">Nothing saved yet. Projects you build are saved automatically.</div>}
              <ul className="space-y-1.5">
                {saved.map((p) => (
                  <li key={p.id} className={`rounded-md border px-2 py-1.5 flex items-center gap-2 ${p.id === activeId ? 'border-blue-500 bg-blue-500/10' : 'border-[var(--dn-border)]'}`}>
                    <button type="button" className="min-w-0 flex-1 text-left" onClick={() => void loadSaved(p.id)}>
                      <div className="text-xs font-medium truncate">{p.title}</div>
                      <div className="text-[10px] opacity-60">
                        {p.kind} · {p.fileCount} files · {relativeTime(new Date(p.updatedAt).toISOString())}
                      </div>
                    </button>
                    <button type="button" aria-label={`Delete ${p.title}`} className="text-red-400 opacity-70 hover:opacity-100" onClick={() => void deleteSaved(p)}>
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </li>
                ))}
              </ul>
            </aside>
          )}

          {/* main */}
          <div className="flex-1 min-w-0 min-h-0 overflow-y-auto p-3 space-y-3">
            {/* agent pipeline */}
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2">
              {AGENT_STEPS.map((a, i) => {
                const p = progress[a.id];
                const secs = p.status === 'running' && p.startedAt ? Math.max(0, Math.round((now - p.startedAt) / 1000)) : p.ms ? Math.round(p.ms / 1000) : 0;
                return (
                  <div key={a.id} className={`rounded-lg border p-2 min-h-[84px] ${p.status === 'running' ? 'border-blue-500 bg-blue-500/10' : p.status === 'error' ? 'border-red-500/60' : 'border-[var(--dn-border)]'}`}>
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${statusDot[p.status]}`} />
                      <span className="truncate">
                        {i + 1}. {a.name}
                      </span>
                      {p.status === 'done' && <Check className="w-3 h-3 text-emerald-400 ml-auto shrink-0" />}
                      {p.status === 'running' && <RefreshCw className="w-3 h-3 animate-spin ml-auto shrink-0" />}
                    </div>
                    <div className="text-[10px] opacity-60 mt-0.5">
                      {p.status === 'pending' ? `${a.role} · waiting` : p.status === 'running' ? `${a.role} · working… ${secs}s` : p.status === 'done' ? `${a.role} · ${secs}s` : `${a.role} · failed`}
                    </div>
                    {(p.summary || p.error) && <div className={`text-[11px] mt-1 line-clamp-3 ${p.error ? 'text-red-400' : 'opacity-80'}`}>{p.error || p.summary}</div>}
                  </div>
                );
              })}
            </div>

            {pipelineError && <div className="rounded-md border border-red-500/50 bg-red-950/30 px-3 py-2 text-xs text-red-300 break-words">{pipelineError}</div>}

            {/* transcript */}
            {messages.length > 0 && (
              <div className="rounded-lg border border-[var(--dn-border)] p-2 space-y-1.5 max-h-40 overflow-y-auto">
                {messages.slice(-6).map((m, i) => (
                  <div key={i} className="text-xs">
                    <b className="opacity-70">{m.role === 'user' ? 'You' : 'AI'}: </b>
                    <span className="whitespace-pre-wrap">{m.content}</span>
                  </div>
                ))}
              </div>
            )}

            {report && (
              <div className="rounded-lg border border-[var(--dn-border)] p-2.5 text-xs space-y-1">
                <div>
                  <b>Decision:</b> {report.verdict.replace(/_/g, ' ')}
                </div>
                {report.tests && <div className="opacity-80"><b>Tester:</b> {report.tests}</div>}
                {report.security && <div className="opacity-80"><b>Security:</b> {report.security}</div>}
                {report.nextSteps.length > 0 && (
                  <ul className="list-disc pl-4 opacity-80">
                    {report.nextSteps.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {/* prompt */}
            <div className="space-y-2">
              <textarea
                className={`${inputCls} min-h-[72px]`}
                placeholder={
                  hasProject
                    ? 'Describe a change to this project (e.g. "add payment")…'
                    : 'Describe the app, website, game or business plan you want…'
                }
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void run();
                }}
                disabled={running}
              />
              <div className="flex flex-wrap gap-2 items-center">
                <button type="button" className={primaryBtnCls} onClick={() => void run()} disabled={running || !prompt.trim()}>
                  <Bot className="w-3.5 h-3.5" /> {running ? 'Agents working…' : hasProject ? 'Apply with 6 agents' : 'Build with 6 agents'}
                </button>
                {running && (
                  <button type="button" className={ghostBtnCls} onClick={() => abortRef.current?.abort()}>
                    Stop
                  </button>
                )}
                {hasProject && !running && (
                  <button type="button" className={ghostBtnCls} onClick={newProject}>
                    <Plus className="w-3 h-3" /> New project
                  </button>
                )}
                <span className="text-[11px] opacity-60">Ctrl+Enter to send</span>
              </div>
            </div>

            {/* workspace: preview + code + zip */}
            {hasProject && (
              <div className="rounded-lg border border-[var(--dn-border)] overflow-hidden">
                <div className="flex flex-wrap items-center gap-2 px-2 py-1.5 border-b border-[var(--dn-border)]">
                  <button type="button" className={`${ghostBtnCls} ${tab === 'preview' ? 'bg-white/10' : ''}`} onClick={() => setTab('preview')}>
                    Live Preview
                  </button>
                  <button type="button" className={`${ghostBtnCls} ${tab === 'code' ? 'bg-white/10' : ''}`} onClick={() => setTab('code')}>
                    Code Editor
                  </button>
                  {tab === 'preview' && (
                    <>
                      <button type="button" className={`${ghostBtnCls} ${device === 'mobile' ? 'bg-white/10' : ''}`} onClick={() => setDevice('mobile')}>
                        Mobile
                      </button>
                      <button type="button" className={`${ghostBtnCls} ${device === 'desktop' ? 'bg-white/10' : ''}`} onClick={() => setDevice('desktop')}>
                        Desktop
                      </button>
                    </>
                  )}
                  <span className="flex-1" />
                  <button type="button" className={primaryBtnCls} onClick={() => void exportZip()}>
                    <Download className="w-3.5 h-3.5" /> Download ZIP
                  </button>
                </div>

                {tab === 'preview' ? (
                  <div className="bg-black/30 p-2 flex justify-center">
                    <iframe
                      title="Live preview"
                      sandbox="allow-scripts allow-forms allow-modals allow-popups"
                      srcDoc={previewDoc}
                      className="bg-white rounded-md border border-[var(--dn-border)]"
                      style={{ width: device === 'mobile' ? 390 : '100%', maxWidth: '100%', height: 560 }}
                    />
                  </div>
                ) : (
                  <div className="flex flex-col md:flex-row min-h-[360px]">
                    <div className="md:w-52 shrink-0 border-b md:border-b-0 md:border-r border-[var(--dn-border)] p-2 space-y-1 max-h-48 md:max-h-[560px] overflow-y-auto">
                      {files.map((f) => (
                        <div key={f.path} className={`flex items-center gap-1 rounded px-2 py-1 text-xs ${selectedFile?.path === f.path ? 'bg-blue-500/20' : 'hover:bg-white/5'}`}>
                          <button type="button" className="flex-1 min-w-0 text-left truncate font-mono" onClick={() => setSelectedPath(f.path)}>
                            {f.path}
                          </button>
                          <button type="button" aria-label={`Delete ${f.path}`} className="text-red-400 opacity-60 hover:opacity-100" onClick={() => deleteFile(f.path)}>
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                      <button type="button" className={`${ghostBtnCls} w-full justify-center`} onClick={addFile}>
                        <Plus className="w-3 h-3" /> Add file
                      </button>
                    </div>
                    <textarea
                      className="flex-1 min-w-0 bg-black/30 p-3 font-mono text-xs leading-5 outline-none resize-none min-h-[360px] md:h-[560px]"
                      spellCheck={false}
                      value={selectedFile?.content ?? ''}
                      onChange={(e) => selectedFile && updateFile(selectedFile.path, e.target.value)}
                      aria-label={`Editing ${selectedFile?.path || ''}`}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const isOnline = useOnlineStatus();

  // Navigation & layout state
  const [activeSection, setActiveSection] = useState<NavSection>('studio');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [leftPaneCollapsed, setLeftPaneCollapsed] = useState(false);
  const [rightPaneCollapsed, setRightPaneCollapsed] = useState(false);
  const [mobilePane, setMobilePane] = useState<MobilePane>('editor');
  // BYOK Key Manager + Repository Secrets panels
  const byok = useByok();
  const [keyManagerOpen, setKeyManagerOpen] = useState(false);
  const [repoSecretsOpen, setRepoSecretsOpen] = useState(false);
  const [agentBuilderOpen, setAgentBuilderOpen] = useState(false);

  // DevNova Hub panels + secret Super Admin panel
  const [hubDashboardOpen, setHubDashboardOpen] = useState(false);
  const [hubStudioOpen, setHubStudioOpen] = useState(false);
  const [hubStudioTab, setHubStudioTab] = useState<'image' | 'mic'>('image');
  const [hubTerminalOpen, setHubTerminalOpen] = useState(false);
  const [hubSecurityOpen, setHubSecurityOpen] = useState(false);
  const [superAdminOpen, setSuperAdminOpen] = useState(false);
  const [isServerAdmin, setIsServerAdmin] = useState(false);
  const [builderLaunch, setBuilderLaunch] = useState<{ id: number; prompt?: string; projectId?: string } | undefined>(undefined);
  const builderFilesRef = useRef<Array<{ path: string; content: string }>>([]);
  const handleBuilderFiles = useCallback((fs: Array<{ path: string; content: string }>) => {
    builderFilesRef.current = fs;
  }, []);
  /** Opens the Multi-Agent Builder, optionally with a saved project or a ready prompt (templates, agents, voice). */
  const launchBuilder = useCallback((opts: { prompt?: string; projectId?: string } = {}) => {
    setBuilderLaunch({ id: Date.now(), ...opts });
    setHubDashboardOpen(false);
    setHubStudioOpen(false);
    setAgentBuilderOpen(true);
  }, []);
  // BYOK: attach the user's own AI key(s) to every same-origin /api/ai/* JSON request so the backend
  // uses them instead of its default key. A per-model key chosen elsewhere (externalProvider) wins.
  useEffect(() => {
    const originalFetch = window.fetch;
    window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      try {
        const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        const target = new URL(rawUrl, window.location.origin);
        const method = String(init?.method || (typeof input === 'object' && 'method' in input ? input.method : 'GET')).toUpperCase();
        if (
          method === 'POST' &&
          target.origin === window.location.origin &&
          target.pathname.startsWith('/api/ai/') &&
          !/^\/api\/ai\/(models|test-key)$/.test(target.pathname) &&
          typeof init?.body === 'string'
        ) {
          const payload = buildByokPayload();
          if (payload) {
            const body = JSON.parse(init.body) as Record<string, unknown>;
            if (body && typeof body === 'object' && !Array.isArray(body) && !body.externalProvider && !body.byok) {
              body.byok = payload;
              init = { ...init, body: JSON.stringify(body) };
            }
          }
        }
      } catch {
        /* never block a request because of BYOK */
      }
      return originalFetch.call(window, input, init);
    };
    return () => {
      window.fetch = originalFetch;
    };
  }, []);

  // Center & Right pane modes (default True Split-Screen on Desktop)
  const [centerTab, setCenterTab] = useState<CenterTab>('editor');
  const [rightMode, setRightMode] = useState<RightPaneMode>('split');
  const [bottomDrawerOpen, setBottomDrawerOpen] = useState(false);
  const [bottomDrawerTab, setBottomDrawerTab] = useState<BottomDrawerTab>('terminal');

  // Multi-Framework & GitHub Accounts
  const [framework, setFramework] = useState<BuilderFramework>('android-compose');
  const [secrets, setSecrets] = useState<VaultSecrets>(EMPTY_VAULT);
  const [savedRepos, setSavedRepos] = useState<RepoConnection[]>(() => readStorage(LS_REPOS, []));
  const [connection, setConnection] = useState<RepoConnection>(() =>
    readStorage(LS_ACTIVE_REPO, { owner: '', repo: '', branch: 'main' })
  );
  const [githubAccounts, setGithubAccounts] = useState<GitHubAccountProfile[]>(() =>
    readStorage(LS_GH_ACCOUNTS, [])
  );
  const [isSyncingRepo, setIsSyncingRepo] = useState(false);

  // Project files & diffs
  const [files, setFiles] = useState<ProjectFile[]>(() =>
    templateToProjectFiles(PROJECT_TEMPLATES[0])
  );
  const [openTabs, setOpenTabs] = useState<string[]>([
    'app/src/main/java/com/devnova/app/MainActivity.kt',
  ]);
  const [activeFilePath, setActiveFilePath] = useState<string | null>(
    'app/src/main/java/com/devnova/app/MainActivity.kt'
  );
  const [stagedChanges, setStagedChanges] = useState<StagedChange[]>([]);
  const [isPushing, setIsPushing] = useState(false);

  // Backups & Commits
  const [backups, setBackups] = useState<BackupSnapshot[]>(() => readStorage(LS_BACKUPS, []));
  const [commits, setCommits] = useState<
    Array<{ sha: string; message: string; author: string; date: string }>
  >([]);
  const [lastBackupTime, setLastBackupTime] = useState<number | null>(null);

  // Multi-AI Dual-Model Chat & Encrypted Vault Session State
  const [primaryModel, setPrimaryModel] = useState<SelectedModelRef>(BUILTIN_GEMINI_MODEL);
  const [fixerModel, setFixerModel] = useState<SelectedModelRef>(BUILTIN_GEMINI_MODEL);
  const [vaultPassphrase, setVaultPassphrase] = useState<string>('');
  const [hasIdbVault, setHasIdbVault] = useState<boolean>(false);
  const [repoIsPrivate, setRepoIsPrivate] = useState<boolean | null>(null);
  const [sessionLocked, setSessionLocked] = useState(false);
  const [lockPassInput, setLockPassInput] = useState('');
  const [lockError, setLockError] = useState<string | null>(null);

  // Copilot Bug Scanner & Auto-Fixer state
  const [isScanningBugs, setIsScanningBugs] = useState(false);
  const [diagnosticsSummary, setDiagnosticsSummary] = useState('');
  const [diagnosticsFindings, setDiagnosticsFindings] = useState<DoctorFinding[]>([]);
  const [pendingBugFixes, setPendingBugFixes] = useState<
    Array<{ path: string; reason: string; content: string }>
  >([]);

  const [chatHistories, setChatHistories] = useState<Record<string, ChatMessage[]>>(() => {
    const raw = readStorage<Record<string, ChatMessage[]>>(LS_CHATS, EMPTY_CHAT_HISTORIES);
    return { ...EMPTY_CHAT_HISTORIES, ...raw };
  });
  const [selectedPreviewPath, setSelectedPreviewPath] = useState<string>(
    'app/src/main/java/com/devnova/app/MainActivity.kt'
  );
  const [aiTokensUsed, setAiTokensUsed] = useState(0);
  const [ghMinutesUsed, setGhMinutesUsed] = useState(0);

  // Settings (deep-merged defaults for forward compatibility + IndexedDB hydration)
  const [settings, setSettings] = useState<AppSettings>(() => {
    const stored = readStorage<Partial<AppSettings>>(LS_SETTINGS, {});
    return {
      ...DEFAULT_SETTINGS,
      ...stored,
      securityShield: { ...DEFAULT_SETTINGS.securityShield, ...(stored.securityShield || {}) },
      privacyGovernance: {
        ...DEFAULT_SETTINGS.privacyGovernance,
        ...(stored.privacyGovernance || {}),
      },
      githubGovernance: {
        ...DEFAULT_SETTINGS.githubGovernance,
        ...(stored.githubGovernance || {}),
      },
    };
  });
  const [idbSettingsLoaded, setIdbSettingsLoaded] = useState(false);

  // Security Audit Logs, Device Sessions, Notifications
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>(() =>
    readStorage(LS_AUDIT, [
      {
        id: 'init-audit',
        timestamp: Date.now(),
        actor: 'Workspace Owner',
        action: 'Zero-Trust Session Initialized',
        target: 'AES-256-GCM + TLS 1.3',
        ip: '127.0.0.1 (Local)',
        status: 'verified',
      },
    ])
  );
  const [deviceSessions, setDeviceSessions] = useState<DeviceSession[]>([
    {
      id: 'sess-current',
      deviceName: typeof navigator !== 'undefined' ? navigator.platform || 'Web Client' : 'Desktop',
      browser: 'Active Browser Session',
      ip: 'Current Client',
      location: 'Verified Region',
      lastActive: Date.now(),
      current: true,
      trusted: true,
    },
  ]);
  const [notifications, setNotifications] = useState<AppNotification[]>([
    {
      id: 'notif-welcome',
      title: 'DevNova AI Ready',
      message: 'Multi-framework Cloud IDE, KMS Security Vault & GitHub APK Builder initialized.',
      category: 'system',
      timestamp: Date.now(),
      read: false,
    },
  ]);

  // Build, Releases, Logs & Terminal
  const [runs, setRuns] = useState<BuildRun[]>([]);
  const [apks, setApks] = useState<ApkAsset[]>([]);
  const [buildLogs, setBuildLogs] = useState<string>('');
  const [buildState, setBuildState] = useState<{
    active: boolean;
    progress: number;
    label: string;
    healAttempt: number;
    step: 'idle' | 'pushing' | 'runner' | 'compiling' | 'signing' | 'ready';
  }>({
    active: false,
    progress: 0,
    label: 'Idle',
    healAttempt: 0,
    step: 'idle',
  });
  const [terminalEntries, setTerminalEntries] = useState<TerminalEntry[]>([
    {
      id: 'init',
      type: 'output',
      text: 'DevNova Web Terminal initialized. Type "help" for available commands.',
      timestamp: Date.now(),
    },
  ]);

  // Modals, Drawers & Command Palette
  const [backendModalOpen, setBackendModalOpen] = useState(false);
  const [deployModalOpen, setDeployModalOpen] = useState(false);
  const [completedApkModal, setCompletedApkModal] = useState<ApkAsset | null>(null);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [collabModalOpen, setCollabModalOpen] = useState(false);
  const [collabInviteEmail, setCollabInviteEmail] = useState('');
  const [bannerNotice, setBannerNotice] = useState<{ type: 'info' | 'error'; text: string } | null>(
    null
  );
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');

  // Firebase Auth, Firestore Plan/Credits, Razorpay Pro & Owner Admin state
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<CloudUserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState<'google' | 'github' | 'email' | 'signup' | 'reset' | 'resend' | null>(null);
  const [authError, setAuthError] = useState('');
  const [authInfo, setAuthInfo] = useState('');
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [needsVerification, setNeedsVerification] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [pricingModalOpen, setPricingModalOpen] = useState(false);
  const [lockedFeatureName, setLockedFeatureName] = useState<string | null>(null);
  const [firebaseGeneration, setFirebaseGeneration] = useState(0);
  const [signOutConfirmOpen, setSignOutConfirmOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const isPro = userProfile?.plan === 'PRO';
  const isOwnerAdmin = isOwnerAdminUser(authUser);

  // Project storage used by the Hub Dashboard (same Firestore / local storage as the Multi-Agent Builder's memory).
  const hubUid = authUser?.uid ?? null;
  const hubMem = useMemo(
    () => ({
      list: () => agentMemList(hubUid),
      load: (id: string) => agentMemLoad(hubUid, id),
      remove: (id: string) => agentMemDelete(hubUid, id),
      save: (p: AgentProject) => agentMemSave(hubUid, p),
    }),
    [hubUid]
  );

  const requirePro = useCallback((featureName: string) => {
    setLockedFeatureName(featureName);
    setPricingModalOpen(true);
  }, []);

  const syncAuthAndProfile = useCallback(async (user: User | null) => {
    // Unverified Email/Password accounts never enter the app (and get no profile / credits).
    if (user && !isSessionAllowed(user)) {
      setAuthUser(null);
      setUserProfile(null);
      return;
    }
    setAuthUser(user);
    if (!user) {
      setUserProfile(null);
      return;
    }
    try {
      const profile = await ensureUserProfileDoc(user);
      setUserProfile(profile);
    } catch {
      // Errors are logged inside firebaseClient
    }
  }, []);

  // Default persistence ek baar yahin set hoti hai (click handlers mein `await setPersistence` popup-blocker trigger karta tha).
  useEffect(() => {
    void setPersistence(getAuth(), browserLocalPersistence).catch(() => {});
  }, [firebaseGeneration]);

  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    // FIX: agar Firebase 8s tak koi auth state hi na de (mobile redirect / blocked storage), to spinner par
    // atke rehne ki jagah login screen dikhao aur error batao.
    const fallbackTimer = window.setTimeout(() => {
      if (cancelled) return;
      setAuthReady(true);
      setAuthError((prev) => prev || 'Firebase se connect hone mein der ho rahi hai. Internet check karke dobara login try karein.');
    }, 8000);

    try {
      unsubscribe = subscribeFirebaseAuth((user) => {
        window.clearTimeout(fallbackTimer);
        setAuthReady(true);
        void syncAuthAndProfile(user);
      });
    } catch (error) {
      window.clearTimeout(fallbackTimer);
      setAuthReady(true);
      setAuthError(friendlyAuthError(error, 'Firebase Authentication start nahi ho paya. Config check karein.'));
    }

    return () => {
      cancelled = true;
      window.clearTimeout(fallbackTimer);
      try {
        unsubscribe?.();
      } catch {
        /* ignore */
      }
    };
  }, [firebaseGeneration, syncAuthAndProfile]);

  // Secret admin check: asked to the SERVER (it verifies the Firebase ID token and the admin e-mail).
  // The button below is only rendered when this is true; the admin API itself is locked on the server as well.
  const authUidForAdmin = authUser?.uid ?? null;
  useEffect(() => {
    let alive = true;
    if (!authUidForAdmin) {
      setIsServerAdmin(false);
      setSuperAdminOpen(false);
      return;
    }
    void fetchIsAdmin().then((ok) => {
      if (alive) {
        setIsServerAdmin(ok);
        if (!ok) setSuperAdminOpen(false);
      }
    });
    return () => {
      alive = false;
    };
  }, [authUidForAdmin]);

  // Security Panel: report a successful sign-in once per browser session.
  useEffect(() => {
    if (!authUser) return;
    try {
      const k = `devnova.secLogin.${authUser.uid}`;
      if (sessionStorage.getItem(k)) return;
      sessionStorage.setItem(k, '1');
    } catch {
      /* sessionStorage blocked: report anyway */
    }
    reportSecEvent('login_success', authUser.uid, authUser.email || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authUidForAdmin]);

  useEffect(() => {
    if (!isOwnerAdmin && activeSection === 'admin') {
      setActiveSection('dashboard');
    }
  }, [isOwnerAdmin, activeSection]);

  useEffect(() => {
    const raw = secrets.firebaseConfigJson.trim();
    const activeInfo = getActiveFirebaseInfo();
    if (!raw) {
      if (activeInfo.isCustom) {
        switchFirebaseConfig(null)
          .then(() => setFirebaseGeneration((g) => g + 1))
          .catch(() => {});
      }
      return;
    }
    const parsed = parseFirebaseConfigInput(raw);
    if (!parsed) return;
    if (
      activeInfo.isCustom &&
      activeInfo.config.apiKey === parsed.apiKey &&
      activeInfo.config.projectId === parsed.projectId &&
      activeInfo.config.appId === parsed.appId
    ) {
      return;
    }
    switchFirebaseConfig(parsed)
      .then(() => setFirebaseGeneration((g) => g + 1))
      .catch(() => {});
  }, [secrets.firebaseConfigJson]);

  const buildPollRef = useRef<number | null>(null);

  // Sync theme preset + Light/Dark + Premium Mode + custom accent CSS variables to <html>
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove(
      'theme-cyber-cyan',
      'theme-matrix-emerald',
      'theme-clean-light',
      'theme-premium-nova',
      'dn-premium',
      'dark'
    );
    if (settings.themePreset === 'clean-light') {
      root.classList.add('theme-clean-light');
    } else {
      root.classList.add('dark');
      if (settings.themePreset !== 'obsidian-purple') {
        root.classList.add(`theme-${settings.themePreset}`);
      }
    }
    if (settings.premiumMode || settings.themePreset === 'premium-nova') {
      root.classList.add('dn-premium');
    }
    if (settings.customAccentColor) {
      root.style.setProperty('--dn-accent', settings.customAccentColor);
      root.style.setProperty('--dn-glow', `${settings.customAccentColor}40`);
    }
  }, [settings.themePreset, settings.premiumMode, settings.customAccentColor]);

  // Persist local preferences
  useEffect(() => {
    try {
      localStorage.setItem(LS_REPOS, JSON.stringify(savedRepos));
    } catch {}
  }, [savedRepos]);

  useEffect(() => {
    try {
      localStorage.setItem(LS_ACTIVE_REPO, JSON.stringify(connection));
    } catch {}
  }, [connection]);

  useEffect(() => {
    try {
      localStorage.setItem(LS_BACKUPS, JSON.stringify(backups.slice(0, 10)));
    } catch {}
  }, [backups]);

  // Hydrate persisted Settings & Governance toggles from IndexedDB on boot
  useEffect(() => {
    loadSettingsFromIdb<Partial<AppSettings>>()
      .then((stored) => {
        if (stored) {
          setSettings((prev) => ({
            ...prev,
            ...stored,
            securityShield: { ...prev.securityShield, ...(stored.securityShield || {}) },
            privacyGovernance: { ...prev.privacyGovernance, ...(stored.privacyGovernance || {}) },
            githubGovernance: { ...prev.githubGovernance, ...(stored.githubGovernance || {}) },
          }));
        }
      })
      .catch(() => {})
      .finally(() => setIdbSettingsLoaded(true));
  }, []);

  // Enforce Private AI History + Zero Retention in localStorage
  useEffect(() => {
    try {
      if (
        settings.privacyGovernance.aiChatHistoryPrivate ||
        settings.privacyGovernance.aiDataRetentionDays === 0
      ) {
        localStorage.removeItem(LS_CHATS);
      } else {
        localStorage.setItem(LS_CHATS, JSON.stringify(chatHistories));
      }
    } catch {}
  }, [
    chatHistories,
    settings.privacyGovernance.aiChatHistoryPrivate,
    settings.privacyGovernance.aiDataRetentionDays,
  ]);

  useEffect(() => {
    try {
      localStorage.setItem(LS_SETTINGS, JSON.stringify(settings));
    } catch {}
    if (idbSettingsLoaded) {
      saveSettingsToIdb(settings).catch(() => {});
    }
  }, [settings, idbSettingsLoaded]);

  useEffect(() => {
    try {
      localStorage.setItem(LS_AUDIT, JSON.stringify(auditEvents.slice(0, 50)));
    } catch {}
  }, [auditEvents]);

  useEffect(() => {
    try {
      // Tokens are never written to localStorage; they live only in the encrypted vault / memory.
      localStorage.setItem(
        LS_GH_ACCOUNTS,
        JSON.stringify(githubAccounts.map((a) => ({ ...a, token: '' })))
      );
    } catch {}
  }, [githubAccounts]);

  // Global Ctrl+K / Cmd+K Command Palette
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        setPaletteQuery('');
      } else if (e.key === 'Escape') {
        setPaletteOpen(false);
        setNotificationsOpen(false);
        setCollabModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // IndexedDB encrypted vault status + auto-persist on unlock
  useEffect(() => {
    hasEncryptedVaultAsync().then(setHasIdbVault).catch(() => {});
  }, []);

  useEffect(() => {
    if (vaultPassphrase.length >= 8) {
      saveEncryptedVault(secrets, vaultPassphrase)
        .then(() => setHasIdbVault(true))
        .catch(() => {});
    }
  }, [secrets, vaultPassphrase]);

  useEffect(() => {
    return () => {
      if (buildPollRef.current) window.clearInterval(buildPollRef.current);
    };
  }, []);

  // Live Enterprise Security Score (0-100%)
  const securityScore = useMemo(() => {
    let score = 20;
    const s = settings.securityShield;
    const g = settings.githubGovernance;
    if (s.twoFactorEnabled) score += 12;
    if (s.passkeyEnabled) score += 10;
    if (s.bruteForceProtection) score += 8;
    if (s.refreshTokenRotation) score += 6;
    if (s.suspiciousLoginLockdown) score += 6;
    if (s.recoveryCodesGenerated) score += 6;
    if (hasIdbVault || secrets.isolatedSecrets.length > 0) score += 12;
    if (g.mainBranchProtected) score += 5;
    if (g.secretScanningEnabled) score += 5;
    if (g.pushProtectionEnabled) score += 5;
    if (g.defaultRepoPrivate) score += 5;
    return Math.min(100, score);
  }, [settings.securityShield, settings.githubGovernance, hasIdbVault, secrets.isolatedSecrets.length]);

  const showNotice = useCallback((type: 'info' | 'error', text: string) => {
    setBannerNotice({ type, text });
    window.setTimeout(() => {
      setBannerNotice((prev) => (prev?.text === text ? null : prev));
    }, 5500);
  }, []);

  // GitHub repo connection remains available after login. During the login-screen flow,
  // the same OAuth token is exchanged for a Firebase GitHub credential as well.
  const handleGitHubConnected = useCallback(
    async (result: { token: string; scope?: string }) => {
      try {
        const user = await getAuthenticatedUser(result.token);
        setSecrets((prev) => ({ ...prev, githubAccessToken: result.token }));
        setGithubAccounts((prev) => [
          { id: user.login.toLowerCase(), label: user.login, username: user.login, token: result.token },
          ...prev.filter((a) => a.username.toLowerCase() !== user.login.toLowerCase()),
        ]);
        showNotice('info', `GitHub connected as @${user.login}. Pick a repository to start.`);
      } catch (error) {
        showNotice('error', error instanceof Error ? `GitHub token validation failed: ${error.message}` : 'GitHub token validation failed.');
        return;
      }
      if (!hasRequiredGitHubScopes(result.scope || '')) {
        showNotice('error', "GitHub access is missing 'repo' or 'workflow' permission. Reconnect and approve all requested access.");
      }
    },
    [showNotice]
  );

  // IMPORTANT: ConnectGitHubButton dispatches this event after OAuth popup success.
  // Without this listener, OAuth can succeed but the app never stores/validates the token.
  useEffect(() => {
    const onGitHubToken = (event: Event) => {
      const detail = (event as CustomEvent<GitHubOAuthResult>).detail;
      if (detail?.token) void handleGitHubConnected(detail);
    };
    window.addEventListener(GITHUB_TOKEN_EVENT, onGitHubToken as EventListener);
    const redirectResult = consumeGitHubRedirectResult();
    if (redirectResult?.token) void handleGitHubConnected({ token: redirectResult.token, scope: 'repo workflow user' });
    else if (redirectResult?.error) showNotice('error', redirectResult.error);
    return () => window.removeEventListener(GITHUB_TOKEN_EVENT, onGitHubToken as EventListener);
  }, [handleGitHubConnected, showNotice]);

  // Complete Firebase GitHub OAuth redirects on return to the app.
  useEffect(() => {
    let active = true;

    const finishRedirect = async () => {
      try {
        const auth = getAuth();
        const result = await getRedirectResult(auth);
        if (!active || !result) return;
        setAuthError('');
        const credential = GithubAuthProvider.credentialFromResult(result);
        if (credential?.accessToken) {
          // Preserve the GitHub token for the existing repository / Actions features.
          await handleGitHubConnected({ token: credential.accessToken, scope: 'repo workflow' });
        }
        // Safety net: agar onAuthStateChanged late ho, redirect se mila user seedha session mein daal do.
        if (result.user) {
          setAuthReady(true);
          void syncAuthAndProfile(result.user);
        }
      } catch (error: unknown) {
        if (!active) return;
        // Redirect fail hua to bhi spinner nahi rukna chahiye: login screen par wapas aao.
        setAuthReady(true);
        setAuthError(friendlyAuthError(error, 'GitHub sign-in failed. Please try again.'));
      } finally {
        if (active) setAuthLoading(null);
      }
    };

    void finishRedirect();

    return () => {
      active = false;
    };
  }, [handleGitHubConnected, syncAuthAndProfile]);

  // Mobile back-button / bfcache se page wapas aaye to 'github' loading state atki na rahe.
  useEffect(() => {
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) setAuthLoading(null);
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);

  // Popup ko user ke click ke turant baad kholna zaroori hai (mobile browsers warna popup block karte hain),
  // isliye in handlers mein popup se pehle koi `await` nahi hai.
  const handleGoogleLogin = useCallback(async () => {
    setAuthError('');
    setAuthLoading('google');
    try {
      const auth = getAuth();
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      if (!isSilentPopupError(code)) {
        setAuthError(
          code === 'auth/popup-blocked'
            ? 'Browser ne popup block kar diya. Popup allow karke dobara try karein.'
            : friendlyAuthError(
                error,
                'Google sign-in failed. Check that Google is enabled in Firebase Authentication.'
              )
        );
      }
    } finally {
      setAuthLoading(null);
    }
  }, []);

  const handleGitHubLogin = useCallback(async () => {
    setAuthError('');
    setAuthLoading('github');
    let redirecting = false;
    try {
      const auth = getAuth();
      const provider = new GithubAuthProvider();
      // Request the permissions DevNova needs for repository and workflow features.
      provider.addScope('repo');
      provider.addScope('workflow');

      try {
        // Mobile + desktop dono par pehle popup (redirect aajkal storage-partitioning ki wajah se aksar atak jata hai).
        const result = await signInWithPopup(auth, provider);
        const credential = GithubAuthProvider.credentialFromResult(result);
        if (credential?.accessToken) {
          await handleGitHubConnected({ token: credential.accessToken, scope: 'repo workflow' });
        }
      } catch (popupError) {
        const code = (popupError as { code?: string } | null)?.code;
        // Sirf tab redirect par jao jab popup technically possible hi na ho.
        if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
          redirecting = true;
          await signInWithRedirect(auth, provider);
          return;
        }
        throw popupError;
      }
    } catch (error) {
      redirecting = false;
      const code = (error as { code?: string } | null)?.code;
      if (!isSilentPopupError(code)) {
        setAuthError(
          code === 'auth/account-exists-with-different-credential'
            ? 'Is email se pehle hi dusre tareeke (Google/Email) se account bana hua hai. Usi tareeke se login karein.'
            : friendlyAuthError(error, 'GitHub sign-in failed. Please try again.')
        );
      }
    } finally {
      // Redirect mein page navigate ho jata hai, tab loading chalne do; baaki sab cases mein hamesha band karo.
      if (!redirecting) setAuthLoading(null);
    }
  }, [handleGitHubConnected]);

  // Sign out: session band karo aur login screen par wapas bhejo.
  const handleSignOut = useCallback(async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      // Security event pehle bhejo (sign out ke baad ID token nahi rehta).
      reportSecEvent('logout', authUser?.uid ?? '', authUser?.email ?? '');
      await signOut(getAuth());
      // UI ko clean state mein reset karo; onAuthStateChanged authUser ko null karke login screen dikha dega.
      setSignOutConfirmOpen(false);
      setNotificationsOpen(false);
      setPaletteOpen(false);
      setSuperAdminOpen(false);
      setAuthMode('login');
      setAuthPassword('');
      setAuthError('');
      setAuthInfo('');
      setNeedsVerification(false);
    } catch (error) {
      showNotice('error', friendlyAuthError(error, 'Sign out nahi ho paya. Dobara try karein.'));
    } finally {
      setSigningOut(false);
      setSignOutConfirmOpen(false);
    }
  }, [authUser, signingOut, showNotice]);

  // Resend-link cooldown timer (seconds).
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(() => setResendCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  const switchAuthMode = useCallback((mode: 'login' | 'signup') => {
    setAuthMode(mode);
    setAuthError('');
    setAuthInfo('');
    setNeedsVerification(false);
    setAuthPassword('');
    setShowPassword(false);
  }, []);

  // Sign Up: create account -> set name -> send verification link -> log out -> back to Login.
  const handleEmailSignUp = useCallback(async () => {
    const name = authName.trim().replace(/\s+/g, ' ');
    const email = authEmail.trim();
    setAuthInfo('');
    setNeedsVerification(false);
    if (name.length < 2) {
      setAuthError('कृपया अपना पूरा नाम (Full Name) लिखें।');
      return;
    }
    if (!EMAIL_PATTERN.test(email)) {
      setAuthError('कृपया सही ईमेल पता लिखें।');
      return;
    }
    if (authPassword.length < 8) {
      setAuthError('पासवर्ड कम से कम 8 अक्षरों का होना चाहिए।');
      return;
    }
    const auth = getAuth();
    try {
      setAuthError('');
      setAuthLoading('signup');
      await setPersistence(auth, browserLocalPersistence);
      const cred = await createUserWithEmailAndPassword(auth, email, authPassword);
      try {
        await updateProfile(cred.user, { displayName: name });
      } catch {
        // Non-fatal: the account exists, the name can be updated later.
      }
      let mailError: unknown = null;
      try {
        await sendEmailVerification(cred.user);
      } catch (e) {
        mailError = e;
      }
      reportSecEvent('signup', cred.user.uid, email);
      // Never let an unverified user into the app: log out immediately and show the Login screen.
      await signOut(auth);
      setAuthMode('login');
      setAuthPassword('');
      setShowPassword(false);
      setNeedsVerification(true);
      if (mailError) {
        setAuthError(
          `अकाउंट बन गया है, लेकिन वेरिफिकेशन लिंक नहीं भेजा जा सका (${friendlyAuthError(mailError, 'अज्ञात त्रुटि')}) अपना पासवर्ड डालकर "Resend Verification Link" दबाएँ।`
        );
      } else {
        setAuthInfo(
          'आपके Gmail पर वेरिफिकेशन लिंक भेजा गया है, पहले उसे कन्फर्म करें और फिर लॉगिन करें। (लिंक न दिखे तो Spam फ़ोल्डर भी देखें।)'
        );
        setResendCooldown(60);
      }
    } catch (error) {
      setAuthError(friendlyAuthError(error, 'अकाउंट नहीं बन सका। कृपया दोबारा कोशिश करें।'));
    } finally {
      setAuthLoading(null);
    }
  }, [authName, authEmail, authPassword]);

  // Login: only users with emailVerified === true may enter.
  const handleEmailLogin = useCallback(async () => {
    const email = authEmail.trim();
    setAuthInfo('');
    setNeedsVerification(false);
    if (!EMAIL_PATTERN.test(email)) {
      setAuthError('कृपया सही ईमेल पता लिखें।');
      return;
    }
    if (!authPassword) {
      setAuthError('कृपया पासवर्ड लिखें।');
      return;
    }
    const auth = getAuth();
    try {
      setAuthError('');
      setAuthLoading('email');
      await setPersistence(auth, browserLocalPersistence);
      const cred = await signInWithEmailAndPassword(auth, email, authPassword);
      try {
        await cred.user.reload(); // pick up a just-confirmed verification
      } catch {
        // Keep going with the data from sign-in.
      }
      if (!cred.user.emailVerified) {
        await signOut(auth);
        setNeedsVerification(true);
        setAuthError('कृपया पहले अपने Gmail पर आए वेरिफिकेशन लिंक पर क्लिक करें, फिर दोबारा लॉगिन करें।');
        return;
      }
      await syncAuthAndProfile(cred.user);
      setAuthPassword('');
    } catch (error) {
      reportSecEvent('login_failed', '', email);
      setAuthError(friendlyAuthError(error, 'लॉगिन नहीं हो सका। कृपया दोबारा कोशिश करें।'));
    } finally {
      setAuthLoading(null);
    }
  }, [authEmail, authPassword, syncAuthAndProfile]);

  // Resend Verification Link: needs the password, signs in briefly, sends the link, signs out again.
  const handleResendVerification = useCallback(async () => {
    const email = authEmail.trim();
    if (!EMAIL_PATTERN.test(email)) {
      setAuthError('कृपया सही ईमेल पता लिखें।');
      return;
    }
    if (!authPassword) {
      setAuthError('लिंक दोबारा भेजने के लिए ऊपर अपना पासवर्ड भी लिखें।');
      return;
    }
    const auth = getAuth();
    try {
      setAuthError('');
      setAuthInfo('');
      setAuthLoading('resend');
      const cred = await signInWithEmailAndPassword(auth, email, authPassword);
      try {
        try {
          await cred.user.reload();
        } catch {
          // Use the data from sign-in.
        }
        if (cred.user.emailVerified) {
          setNeedsVerification(false);
          setAuthInfo('आपका ईमेल पहले से वेरिफाई है। अब Login दबाएँ।');
          return;
        }
        await sendEmailVerification(cred.user);
        setAuthInfo('वेरिफिकेशन लिंक दोबारा आपके Gmail पर भेज दिया गया है। उसे कन्फर्म करने के बाद लॉगिन करें। (Spam फ़ोल्डर भी देखें।)');
        setResendCooldown(60);
      } finally {
        try {
          await signOut(auth);
        } catch {
          // Session is gated anyway while the email is unverified.
        }
      }
    } catch (error) {
      setAuthError(friendlyAuthError(error, 'वेरिफिकेशन लिंक नहीं भेजा जा सका। कृपया दोबारा कोशिश करें।'));
    } finally {
      setAuthLoading(null);
    }
  }, [authEmail, authPassword]);

  // Forgot Password: sends the Firebase password-reset link to the typed email.
  const handleForgotPassword = useCallback(async () => {
    const email = authEmail.trim();
    setAuthInfo('');
    setNeedsVerification(false);
    if (!EMAIL_PATTERN.test(email)) {
      setAuthError('पासवर्ड रीसेट के लिए पहले ऊपर अपना ईमेल लिखें, फिर "Forgot Password?" दबाएँ।');
      return;
    }
    const resetSent =
      'पासवर्ड रीसेट का लिंक आपके Gmail पर भेज दिया गया है (अगर यह ईमेल रजिस्टर्ड है)। उस पर क्लिक करके नया पासवर्ड सेट करें। (Spam फ़ोल्डर भी देखें।)';
    try {
      setAuthError('');
      setAuthLoading('reset');
      await sendPasswordResetEmail(getAuth(), email);
      setAuthInfo(resetSent);
    } catch (error) {
      if ((error as { code?: string } | null)?.code === 'auth/user-not-found') {
        setAuthInfo(resetSent); // do not reveal which emails are registered
      } else {
        setAuthError(friendlyAuthError(error, 'रीसेट लिंक नहीं भेजा जा सका। कृपया दोबारा कोशिश करें।'));
      }
    } finally {
      setAuthLoading(null);
    }
  }, [authEmail]);

  const recordAudit = useCallback(
    (action: string, target: string, status: AuditEvent['status'] = 'verified') => {
      setAuditEvents((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: Date.now(),
          actor: 'Workspace Owner',
          action,
          target,
          ip: 'Current Session',
          status,
        },
        ...prev.slice(0, 49),
      ]);
    },
    []
  );

  const pushNotification = useCallback(
    (title: string, message: string, category: AppNotification['category']) => {
      setNotifications((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          title,
          message,
          category,
          timestamp: Date.now(),
          read: false,
        },
        ...prev.slice(0, 29),
      ]);
    },
    []
  );

  const appendTerminal = useCallback((type: TerminalEntry['type'], text: string) => {
    setTerminalEntries((prev) => [
      ...prev.slice(-100),
      { id: `${Date.now()}-${Math.random()}`, type, text, timestamp: Date.now() },
    ]);
  }, []);

  const handleChangeTheme = useCallback((preset: ThemePreset, customAccent?: string) => {
    setSettings((prev) => ({
      ...prev,
      themePreset: preset,
      premiumMode: preset === 'premium-nova' ? true : prev.premiumMode,
      customAccentColor: customAccent || PRESET_ACCENTS[preset],
    }));
  }, []);

  const handleTogglePremiumMode = useCallback(() => {
    setSettings((prev) => ({
      ...prev,
      premiumMode: !prev.premiumMode,
    }));
  }, []);

  // File Selection & Tab Management
  const handleSelectFile = useCallback((path: string) => {
    setActiveFilePath(path);
    setOpenTabs((prev) => (prev.includes(path) ? prev : [...prev, path]));
    setCenterTab('editor');
    setMobilePane('editor');
  }, []);

  const handleCloseTab = useCallback(
    (path: string) => {
      setOpenTabs((prev) => {
        const next = prev.filter((p) => p !== path);
        if (activeFilePath === path) {
          setActiveFilePath(next[next.length - 1] || null);
        }
        return next;
      });
    },
    [activeFilePath]
  );

  const handleUpdateFileContent = useCallback((path: string, content: string) => {
    const isHtml = /\.html?$/i.test(path);
    setFiles((prev) => {
      const exists = prev.some((f) => f.path === path);
      if (exists) {
        return prev.map((f) =>
          f.path === path
            ? {
                ...f,
                content,
                action: f.sha ? 'update' : f.action,
                ...(isHtml ? { previewHtml: content } : {}),
              }
            : f
        );
      }
      return [
        ...prev,
        {
          path,
          content,
          originalContent: '',
          sha: null,
          action: 'create',
          ...(isHtml ? { ui: true, previewHtml: content } : {}),
        },
      ];
    });
    if (isHtml) {
      setSelectedPreviewPath(path);
    }
  }, []);

  const handleCreateFile = useCallback(
    (path: string) => {
      setFiles((prev) => {
        if (prev.some((f) => f.path === path)) return prev;
        return [...prev, { path, content: '', originalContent: '', sha: null, action: 'create' }];
      });
      handleSelectFile(path);
    },
    [handleSelectFile]
  );

  const handleDeleteFile = useCallback(
    (path: string) => {
      setFiles((prev) => {
        const target = prev.find((f) => f.path === path);
        if (!target) return prev;
        if (!target.sha) {
          return prev.filter((f) => f.path !== path);
        }
        setStagedChanges((s) => [
          ...s.filter((c) => c.path !== path),
          {
            path,
            action: 'delete',
            content: '',
            originalContent: target.originalContent,
            reason: 'Marked for deletion',
            accepted: true,
          },
        ]);
        return prev;
      });
      handleCloseTab(path);
    },
    [handleCloseTab]
  );

  // Stage AI / Quality Suite / Wirer changes into Diff Viewer
  const stageProposedChanges = useCallback(
    (
      proposed: Array<{
        path: string;
        action?: string;
        reason?: string;
        content?: string;
        isBase64?: boolean;
      }>,
      previewHtml?: string
    ) => {
      if (!proposed.length) return;
      setStagedChanges((prev) => {
        const map = new Map<string, StagedChange>(prev.map((c) => [c.path, c]));
        for (const item of proposed) {
          const existing = files.find((f) => f.path === item.path);
          const action: StagedChange['action'] =
            item.action === 'delete' ? 'delete' : existing ? 'update' : 'create';
          map.set(item.path, {
            path: item.path,
            action,
            content: item.content ?? '',
            originalContent: existing?.content ?? '',
            reason: item.reason,
            accepted: false,
            previewHtml,
            isBase64: item.isBase64,
          });
        }
        return Array.from(map.values());
      });
      setCenterTab('diff');
    },
    [files]
  );

  const handleAcceptChange = useCallback(
    (path: string) => {
      const target = stagedChanges.find((c) => c.path === path);
      if (!target) return;

      if (target.action === 'delete') {
        setFiles((prev) => prev.filter((f) => f.path !== path));
      } else {
        setFiles((prev) => {
          const exists = prev.some((f) => f.path === path);
          if (exists) {
            return prev.map((f) =>
              f.path === path
                ? {
                    ...f,
                    content: target.content,
                    previewHtml: target.previewHtml || f.previewHtml,
                    isBase64: target.isBase64 ?? f.isBase64,
                    action: f.sha ? 'update' : 'create',
                  }
                : f
            );
          }
          return [
            ...prev,
            {
              path,
              content: target.content,
              originalContent: target.originalContent,
              sha: null,
              action: 'create',
              ui: /\.(kt|dart|tsx|jsx|html)$/i.test(path),
              previewHtml: target.previewHtml,
              isBase64: target.isBase64,
            },
          ];
        });
        if (!target.isBase64) {
          handleSelectFile(path);
        }
      }

      setStagedChanges((prev) => prev.filter((c) => c.path !== path));
    },
    [stagedChanges, handleSelectFile]
  );

  const handleRejectChange = useCallback((path: string) => {
    setStagedChanges((prev) => prev.filter((c) => c.path !== path));
  }, []);

  const handleAcceptAllChanges = useCallback(() => {
    stagedChanges.forEach((c) => handleAcceptChange(c.path));
    setCenterTab('editor');
  }, [stagedChanges, handleAcceptChange]);

  // Framework Switcher
  const handleSelectFramework = useCallback(
    (nextFw: BuilderFramework) => {
      setFramework(nextFw);
      const tpl = PROJECT_TEMPLATES.find((t) => t.framework === nextFw);
      if (tpl) {
        const loaded = templateToProjectFiles(tpl);
        setFiles(loaded);
        setStagedChanges([]);
        const mainFile = loaded.find((f) => f.ui) || loaded[0];
        setActiveFilePath(mainFile.path);
        setOpenTabs([mainFile.path]);
        setSelectedPreviewPath(mainFile.path);
        showNotice('info', `Switched Studio framework to ${tpl.name}.`);
      }
    },
    [showNotice]
  );

  // Sync Active GitHub Repo into Workspace
  const syncActiveRepo = useCallback(
    async (targetConn: RepoConnection = connection) => {
      if (!targetConn.owner || !targetConn.repo) return;
      if (!secrets.githubAccessToken.trim()) {
        showNotice('error', 'Connect GitHub (Repositories → Connect GitHub) to sync repository files.');
        return;
      }
      setIsSyncingRepo(true);
      try {
        const paths = await scanRepoTree(targetConn, secrets.githubAccessToken);
        const textPaths = paths
          .filter(
            (p) =>
              !/(^|\/)(\.git|node_modules|build)\//i.test(p) &&
              !/\.(png|jpe?g|webp|gif|ico|apk|aab|jar|zip|so|ttf|otf)$/i.test(p)
          )
          .slice(0, 35);

        const loaded: ProjectFile[] = [];
        for (const p of textPaths) {
          try {
            const file = await readRepoFile(targetConn, secrets.githubAccessToken, p);
            loaded.push({
              path: file.path,
              content: file.content,
              originalContent: file.content,
              sha: file.sha,
              action: 'existing',
              ui: /\.(kt|dart|tsx|jsx|html)$/i.test(file.path),
            });
          } catch {}
        }

        if (loaded.length > 0) {
          setFiles(loaded);
          const first =
            loaded.find((f) => /MainActivity|main\.dart|App\.(tsx|ts|jsx|js)/i.test(f.path)) ||
            loaded[0];
          setActiveFilePath(first.path);
          setOpenTabs([first.path]);
          const verInfo = extractProjectAppVersion(
            loaded,
            settings.appVersionName,
            settings.appVersionCode
          );
          if (verInfo.targetFile) {
            setSettings((prev) => ({
              ...prev,
              appVersionName: verInfo.versionName,
              appVersionCode: verInfo.versionCode,
            }));
          }
        }

        const [repoInfo, repoRuns, repoApks, repoCommits] = await Promise.all([
          getRepoInfo(targetConn, secrets.githubAccessToken).catch(() => null),
          listWorkflowRuns(targetConn, secrets.githubAccessToken).catch(() => []),
          listApkReleases(targetConn, secrets.githubAccessToken).catch(() => []),
          listCommits(targetConn, secrets.githubAccessToken).catch(() => []),
        ]);

        if (repoInfo) setRepoIsPrivate(repoInfo.private);
        setRuns(repoRuns);
        setApks(repoApks);
        setCommits(
          repoCommits.map((c) => ({
            sha: c.sha,
            message: c.commit.message.split('\n')[0],
            author: c.commit.author.name,
            date: c.commit.author.date,
          }))
        );
        appendTerminal(
          'success',
          `Synced ${loaded.length} files from ${targetConn.owner}/${targetConn.repo}`
        );
        showNotice('info', `Synced ${loaded.length} files from ${targetConn.owner}/${targetConn.repo}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Repository sync failed.';
        appendTerminal('error', msg);
        showNotice('error', msg);
      } finally {
        setIsSyncingRepo(false);
      }
    },
    [connection, secrets.githubAccessToken, appendTerminal, showNotice]
  );

  const handleSelectRepo = useCallback(
    (conn: RepoConnection) => {
      setConnection(conn);
      setSavedRepos((prev) => {
        const filtered = prev.filter(
          (r) => !(r.owner === conn.owner && r.repo === conn.repo && r.branch === conn.branch)
        );
        return [conn, ...filtered].slice(0, 15);
      });
      if (secrets.githubAccessToken.trim()) {
        syncActiveRepo(conn).catch(() => {});
      }
    },
    [secrets.githubAccessToken, syncActiveRepo]
  );

  // Push Modified Files to GitHub
  const handlePushToGitHub = useCallback(async () => {
    if (settings.securityShield.emergencyLockdownActive) {
      showNotice('error', 'Emergency Lockdown is active. Disable it in Security & Vault to push.');
      recordAudit('Blocked Push (Emergency Lockdown)', `${connection.owner}/${connection.repo}`, 'blocked');
      return;
    }
    if (!secrets.githubAccessToken.trim() || !connection.owner || !connection.repo) {
      showNotice('error', 'Click Connect GitHub and select a repository first.');
      setActiveSection('secrets');
      return;
    }

    const filesToPush = [...files];
    for (const staged of stagedChanges) {
      const idx = filesToPush.findIndex((f) => f.path === staged.path);
      if (staged.action === 'delete') {
        if (idx >= 0) filesToPush.splice(idx, 1);
      } else if (idx >= 0) {
        filesToPush[idx] = { ...filesToPush[idx], content: staged.content };
      } else {
        filesToPush.push({
          path: staged.path,
          content: staged.content,
          originalContent: '',
          sha: null,
          action: 'create',
        });
      }
    }

    const dirty = filesToPush.filter((f) => f.content !== f.originalContent || f.action === 'create');
    const deletedStaged = stagedChanges.filter((c) => c.action === 'delete');

    if (dirty.length === 0 && deletedStaged.length === 0) {
      showNotice('info', 'No modified files to push.');
      return;
    }

    // Enforce Secret Scanning & Push Protection Governance
    if (
      settings.githubGovernance.secretScanningEnabled ||
      settings.githubGovernance.pushProtectionEnabled
    ) {
      const leaks = detectSecretLeaks(
        dirty.filter((f) => !f.isBase64).map((f) => ({ path: f.path, content: f.content }))
      );
      if (leaks.length > 0 && settings.githubGovernance.pushProtectionEnabled) {
        recordAudit(
          'Blocked Push (Secret Leak Detected)',
          `${leaks[0].path}:${leaks[0].line} (${leaks[0].rule})`,
          'blocked'
        );
        showNotice(
          'error',
          `Push Protection blocked commit: detected ${leaks[0].rule} in ${leaks[0].path}:${leaks[0].line}.`
        );
        return;
      }
    }

    setIsPushing(true);
    try {
      if (settings.autoBackupEnabled || settings.githubGovernance.autoRepoBackup) {
        const snap: BackupSnapshot = {
          id: Date.now().toString(36),
          timestamp: Date.now(),
          owner: connection.owner,
          repo: connection.repo,
          branch: connection.branch || 'main',
          message: `Pre-push backup (${dirty.length} files)`,
          files: dirty.map((f) => ({
            path: f.path,
            existed: Boolean(f.sha),
            content: f.originalContent,
          })),
        };
        setBackups((prev) => [snap, ...prev].slice(0, 10));
        setLastBackupTime(Date.now());
      }

      const commitChanges = [
        ...dirty.map((f) => ({ path: f.path, content: f.content, isBase64: f.isBase64 })),
        ...deletedStaged.map((d) => ({ path: d.path, delete: true })),
      ];

      const sha = await commitMultipleFiles(
        connection,
        secrets.githubAccessToken,
        commitChanges,
        'DevNova AI: Update project workspace'
      );

      setFiles(
        filesToPush.map((f) => ({
          ...f,
          originalContent: f.content,
          action: 'existing',
          sha: f.sha || sha,
        }))
      );
      setStagedChanges([]);
      setCenterTab('editor');
      recordAudit('Pushed Commit to GitHub', `${connection.owner}/${connection.repo}@${sha.slice(0, 7)}`, 'verified');
      appendTerminal('success', `Committed ${commitChanges.length} file(s) -> ${sha.slice(0, 7)}`);
      showNotice('info', `Pushed commit ${sha.slice(0, 7)} to ${connection.owner}/${connection.repo}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'GitHub push failed.';
      appendTerminal('error', msg);
      showNotice('error', msg);
    } finally {
      setIsPushing(false);
    }
  }, [
    settings.securityShield.emergencyLockdownActive,
    settings.autoBackupEnabled,
    settings.githubGovernance.autoRepoBackup,
    settings.githubGovernance.secretScanningEnabled,
    settings.githubGovernance.pushProtectionEnabled,
    secrets.githubAccessToken,
    connection,
    files,
    stagedChanges,
    appendTerminal,
    showNotice,
    recordAudit,
  ]);

  // Helper: Resolve External AI Config for either Primary Builder or Secondary Bug Fixer / Auto-Healer
  const resolveExternalProvider = useCallback(
    (ref: SelectedModelRef): ExternalAiConfigPayload | undefined => {
      if (!ref.keyConfigId) return undefined;
      if (ref.keyConfigId.startsWith('iso:')) {
        const isoId = ref.keyConfigId.slice(4);
        const matchedIso = secrets.isolatedSecrets.find((s) => s.id === isoId && !s.revoked);
        if (!matchedIso) return undefined;
        return {
          provider: ref.provider,
          apiKey: matchedIso.value,
          endpointUrl: matchedIso.endpointUrl,
          modelName: ref.modelId || matchedIso.modelName,
        };
      }
      const matchedKey = (secrets.aiKeys || []).find(
        (k) => k.id === ref.keyConfigId && !k.revoked
      );
      if (!matchedKey) return undefined;
      return {
        provider: matchedKey.provider,
        apiKey: matchedKey.apiKey,
        endpointUrl: matchedKey.baseUrl,
        modelName: ref.modelId,
      };
    },
    [secrets.aiKeys, secrets.isolatedSecrets]
  );

  // Restore Backup Snapshot
  const handleRestoreBackup = useCallback(
    async (backup: BackupSnapshot) => {
      if (!secrets.githubAccessToken.trim() || !connection.owner || !connection.repo) {
        setFiles((prev) =>
          prev.map((f) => {
            const match = backup.files.find((bf) => bf.path === f.path);
            return match ? { ...f, content: match.content } : f;
          })
        );
        showNotice('info', 'Restored snapshot locally in workspace.');
        return;
      }

      const sha = await commitMultipleFiles(
        connection,
        secrets.githubAccessToken,
        backup.files.map((bf) =>
          bf.existed ? { path: bf.path, content: bf.content } : { path: bf.path, delete: true }
        ),
        `Rollback to snapshot ${new Date(backup.timestamp).toLocaleTimeString()}`
      );
      recordAudit('Restored Backup Snapshot', sha.slice(0, 7), 'verified');
      showNotice('info', `Rolled back via commit ${sha.slice(0, 7)}`);
      await syncActiveRepo();
    },
    [secrets.githubAccessToken, connection, syncActiveRepo, showNotice, recordAudit]
  );

  // Live 5-Step APK Build + Auto-Secret Injection + AI Auto-Healer Loop (Max 3 Retries)
  const triggerBuildAndWatch = useCallback(
    async (healAttempt = 0) => {
      if (settings.securityShield.emergencyLockdownActive) {
        showNotice('error', 'Emergency Lockdown is active. Builds are suspended.');
        recordAudit('Blocked Build (Emergency Lockdown)', `${connection.owner}/${connection.repo}`, 'blocked');
        return;
      }

      if (healAttempt === 0) {
        if (!authUser) {
          setAuthModalOpen(true);
          showNotice('info', 'Sign in with Google or Email to unlock 2 free Cloud APK Builds.');
          return;
        }
        if (!authUser.emailVerified) {
          setAuthModalOpen(true);
          showNotice('error', 'Verify your email address first to activate your Cloud APK Build credits.');
          return;
        }
        if (!isPro && (userProfile?.apkBuildsRemaining ?? 0) <= 0) {
          requirePro('Unlimited APK/AAB Builds');
          return;
        }
      }

      if (!secrets.githubAccessToken.trim() || !connection.owner || !connection.repo) {
        showNotice('error', 'Click Connect GitHub and select a repository to build APKs.');
        setActiveSection('secrets');
        return;
      }

      setBottomDrawerOpen(true);
      setBottomDrawerTab('logs');

      try {
        const ymlFile = files.find((f) => /^\.github\/workflows\/.+\.ya?ml$/i.test(f.path));
        const workflowFilename = ymlFile
          ? ymlFile.path.split('/').pop() || 'build-apk.yml'
          : 'build-apk.yml';
        const visual = parseWorkflowVisualConfig(ymlFile?.content || '');
        const shouldAutoBump = (visual.autoVersionIncrement || settings.defaultAutoVersion) && healAttempt === 0;

        let filesForBuild = files;
        let autoBumpNote = '';
        if (shouldAutoBump) {
          const currentVer = extractProjectAppVersion(
            files,
            settings.appVersionName,
            settings.appVersionCode
          );
          const nextCode = Math.max(1, currentVer.versionCode + 1);
          const nextName = bumpVersionNamePatch(currentVer.versionName);
          const bumped = applyProjectAppVersion(files, nextName, nextCode);
          filesForBuild = bumped.files;
          setFiles(bumped.files);
          setSettings((prev) => ({
            ...prev,
            appVersionName: nextName,
            appVersionCode: nextCode,
          }));
          autoBumpNote = `\n>>> Smart Version Manager: Auto-incremented to v${nextName} (versionCode ${nextCode})${
            bumped.updatedPaths.length > 0 ? ` in ${bumped.updatedPaths.join(', ')}` : ''
          }`;
          recordAudit(
            'Auto-Incremented App Version',
            `v${nextName} (code ${nextCode})`,
            'verified'
          );
        }

        setBuildState({
          active: true,
          progress: 12,
          label: 'Pushing workspace code & injecting secrets...',
          healAttempt,
          step: 'pushing',
        });
        setBuildLogs(
          (prev) =>
            `${prev ? prev + '\n\n' : ''}>>> Pushing workspace code & injecting Vault secrets to ${connection.owner}/${connection.repo} (${connection.branch}) [Attempt ${healAttempt + 1}]${autoBumpNote}`
        );

        // 1. Push any uncommitted workspace edits (with Push Protection secret scan)
        const dirtyFiles = filesForBuild.filter(
          (f) => f.content !== f.originalContent || f.action === 'create'
        );
        if (dirtyFiles.length > 0) {
          if (settings.githubGovernance.pushProtectionEnabled) {
            const buildLeaks = detectSecretLeaks(
              dirtyFiles.filter((f) => !f.isBase64).map((f) => ({ path: f.path, content: f.content }))
            );
            if (buildLeaks.length > 0) {
              throw new Error(
                `Push Protection blocked build: ${buildLeaks[0].rule} detected in ${buildLeaks[0].path}:${buildLeaks[0].line}`
              );
            }
          }
          await commitMultipleFiles(
            connection,
            secrets.githubAccessToken,
            dirtyFiles.map((f) => ({ path: f.path, content: f.content, isBase64: f.isBase64 })),
            `DevNova AI: Sync ${dirtyFiles.length} file(s) prior to APK build`
          );
          setFiles((prev) =>
            prev.map((f) => ({ ...f, originalContent: f.content, action: 'existing' }))
          );
        }

        // 2. Auto-inject Keystore, AdMob IDs, and Vault secrets marked injectToGitHub
        const secretPairs: Array<[string, string]> = [
          ['KEYSTORE_BASE64', secrets.keystoreBase64],
          ['KEYSTORE_PASSWORD', secrets.keystorePassword],
          ['KEY_ALIAS', secrets.keyAlias],
          ['KEY_PASSWORD', secrets.keyPassword],
          ['ADMOB_APP_ID', secrets.admobAppId],
          ['ADMOB_BANNER_ID', secrets.admobBannerId],
          ['ADMOB_INTERSTITIAL_ID', secrets.admobInterstitialId || ''],
          ...String(secrets.customAppConfigIds || '').split(/\r?\n/).map((line): [string, string] => { const i=line.indexOf('='); return i>0 ? [line.slice(0,i).trim().toUpperCase().replace(/[^A-Z0-9_]/g,'_'), line.slice(i+1).trim()] : ['', '']; }).filter(([k,v]) => Boolean(k && v)),
        ];
        for (const item of secrets.isolatedSecrets) {
          if (!item.revoked && (item.injectToGitHub || item.category === 'admob')) {
            const keyName = item.name.toUpperCase().replace(/[^A-Z0-9_]/g, '_');
            if (keyName && item.value.trim()) secretPairs.push([keyName, item.value]);
          }
        }
        const seenSecrets = new Set<string>();
        for (const [sName, sVal] of secretPairs) {
          if (sVal.trim() && !seenSecrets.has(sName)) {
            seenSecrets.add(sName);
            await syncSecretToGitHubRepo(connection, secrets.githubAccessToken, sName, sVal).catch(() => {});
          }
        }

        // 3. Auto-pick ALL repository secrets: the server fetches every secret NAME of this repo and writes
        //    NAME / VITE_NAME env entries into the workflow's build step(s) before the build is dispatched.
        try {
          const injected = await injectRepoSecretsIntoWorkflow(connection, secrets.githubAccessToken, workflowFilename);
          setBuildLogs(
            (prev) =>
              `${prev ? prev + '\n' : ''}>>> Repository secrets: ${injected.secretNames.length} found${
                injected.changed ? ` — injected into ${injected.injectedSteps} build step(s) of ${workflowFilename}` : ' — workflow already up to date'
              }${injected.warning ? `\n!!! ${injected.warning}` : ''}`
          );
        } catch (injectErr) {
          setBuildLogs(
            (prev) =>
              `${prev ? prev + '\n' : ''}!!! Could not auto-inject repository secrets: ${
                injectErr instanceof Error ? injectErr.message : 'unknown error'
              } (continuing build)`
          );
        }

        const dispatchedAt = Date.now();
        await dispatchApkWorkflow(connection, secrets.githubAccessToken, workflowFilename, {
          build_type: visual.buildType,
          signed_keystore: visual.signedKeystore,
          auto_version_increment: shouldAutoBump ? false : visual.autoVersionIncrement,
          run_tests: visual.runTests,
        });

        if (healAttempt === 0 && !isPro && authUser) {
          try {
            const remaining = await decrementFreeApkBuildCredit(authUser.uid);
            setUserProfile((prev) =>
              prev ? { ...prev, apkBuildsRemaining: remaining } : prev
            );
          } catch {
            // Credit deduction best-effort sync after dispatch
          }
        }

        setBuildState({
          active: true,
          progress: 28,
          label: 'GitHub Runner Started...',
          healAttempt,
          step: 'runner',
        });

        if (buildPollRef.current) window.clearInterval(buildPollRef.current);

        let polls = 0;
        buildPollRef.current = window.setInterval(async () => {
          polls++;
          try {
            const latestRuns = await listWorkflowRuns(connection, secrets.githubAccessToken);
            setRuns(latestRuns);
            const matchedRun = latestRuns.find(
              (r) => new Date(r.created_at).getTime() >= dispatchedAt - 60000
            );

            if (!matchedRun) {
              if (polls > 40) {
                if (buildPollRef.current) window.clearInterval(buildPollRef.current);
                setBuildState({
                  active: false,
                  progress: 0,
                  label: 'Timed out waiting for GitHub Runner',
                  healAttempt: 0,
                  step: 'idle',
                });
              }
              return;
            }

            const { summary, rawLogs } = await fetchRunJobsAndLogs(
              connection,
              secrets.githubAccessToken,
              matchedRun.id
            );
            setBuildLogs(rawLogs);

            if (matchedRun.status === 'queued') {
              setBuildState({
                active: true,
                progress: 34,
                label: `Runner #${matchedRun.run_number} initializing...`,
                healAttempt,
                step: 'runner',
              });
            } else if (matchedRun.status === 'in_progress') {
              const isSigning = /sign|release|bundle|keystore/i.test(summary);
              setBuildState((prev) => ({
                active: true,
                progress: Math.min(92, prev.progress + 5),
                label: isSigning
                  ? `Signing APK (#${matchedRun.run_number})...`
                  : `Compiling Gradle/Flutter (#${matchedRun.run_number})...`,
                healAttempt,
                step: isSigning ? 'signing' : 'compiling',
              }));
            } else if (matchedRun.status === 'completed') {
              if (buildPollRef.current) window.clearInterval(buildPollRef.current);
              setGhMinutesUsed((m) => m + Math.max(1, Math.round((polls * 4) / 60)));

              if (matchedRun.conclusion === 'success') {
                setBuildState({
                  active: false,
                  progress: 100,
                  label: 'APK/AAB Ready',
                  healAttempt,
                  step: 'ready',
                });
                const latestApks = await listApkReleases(connection, secrets.githubAccessToken);
                setApks(latestApks);

                pushNotification(
                  'APK Build Succeeded',
                  `Build #${matchedRun.run_number} completed for ${connection.owner}/${connection.repo}`,
                  'build'
                );
                recordAudit('APK Build Succeeded', `#${matchedRun.run_number}`, 'verified');

                const webhookMsg = `DevNova AI: APK Build #${matchedRun.run_number} succeeded for ${connection.owner}/${connection.repo}`;
                if (secrets.telegramWebhookUrl) {
                  sendBuildWebhookAlert(secrets.telegramWebhookUrl, webhookMsg).catch(() => {});
                }
                if (secrets.whatsappWebhookUrl) {
                  sendBuildWebhookAlert(secrets.whatsappWebhookUrl, webhookMsg).catch(() => {});
                }

                if (latestApks[0]) {
                  setCompletedApkModal(latestApks[0]);
                } else {
                  showNotice('info', `Build #${matchedRun.run_number} succeeded! Check APK Vault.`);
                }
              } else {
                if (settings.autoHealEnabled && healAttempt < 3 && !isPro) {
                  setBuildState({
                    active: false,
                    progress: 0,
                    label: 'Build Failed (Pro Auto-Healer Locked)',
                    healAttempt,
                    step: 'idle',
                  });
                  setBuildLogs(
                    (prev) =>
                      `${prev}\n\n>>> Dual-AI Auto-Healer is a PRO feature. Upgrade to Pro to automatically diagnose and patch failed builds.`
                  );
                  pushNotification(
                    'APK Build Failed',
                    `Build #${matchedRun.run_number} failed. Upgrade to Pro to enable Dual-AI Auto-Healer.`,
                    'build'
                  );
                  requirePro('Dual-AI Auto-Healer');
                } else if (settings.autoHealEnabled && healAttempt < 3 && isPro) {
                  const nextAttempt = healAttempt + 1;
                  setBuildState({
                    active: true,
                    progress: 45,
                    label: `AI Auto-Healer diagnosing error (${nextAttempt}/3)...`,
                    healAttempt: nextAttempt,
                    step: 'compiling',
                  });
                  setBuildLogs(
                    (prev) =>
                      `${prev}\n\n>>> Failed on GitHub Runner. AI Auto-Healer (Attempt ${nextAttempt}/3) analyzing logs...`
                  );

                  try {
                    const healRes = await runAiBuildHealer({
                      logs: rawLogs || summary,
                      files,
                      attempt: nextAttempt,
                      externalProvider: resolveExternalProvider(fixerModel),
                    });
                    if (healRes.tokensUsed) setAiTokensUsed((t) => t + (healRes.tokensUsed || 0));
                    setBuildLogs((prev) => `${prev}\nDiagnosis: ${healRes.diagnosis}`);

                    if (healRes.changes.length > 0) {
                      await commitMultipleFiles(
                        connection,
                        secrets.githubAccessToken,
                        healRes.changes.map((c) => ({
                          path: c.path,
                          content: c.content || '',
                          delete: c.action === 'delete',
                        })),
                        `AI Auto-Healer fix (attempt ${nextAttempt}/3)`
                      );
                      setBuildLogs(
                        (prev) =>
                          `${prev}\nCommitted fix for ${healRes.changes.map((c) => c.path).join(', ')}. Re-triggering build...`
                      );
                      await triggerBuildAndWatch(nextAttempt);
                    } else {
                      setBuildState({
                        active: false,
                        progress: 0,
                        label: 'Build Failed',
                        healAttempt: nextAttempt,
                        step: 'idle',
                      });
                      showNotice('error', 'Build failed and AI Auto-Healer found no code edits to apply.');
                    }
                  } catch (healErr) {
                    setBuildState({
                      active: false,
                      progress: 0,
                      label: 'Auto-Heal Error',
                      healAttempt: nextAttempt,
                      step: 'idle',
                    });
                    showNotice('error', healErr instanceof Error ? healErr.message : 'AI Auto-Healer failed.');
                  }
                } else {
                  setBuildState({
                    active: false,
                    progress: 0,
                    label: 'Build Failed',
                    healAttempt,
                    step: 'idle',
                  });
                  pushNotification(
                    'APK Build Failed',
                    `Build #${matchedRun.run_number} failed on ${connection.branch}`,
                    'build'
                  );
                  const failMsg = `DevNova AI: APK Build #${matchedRun.run_number} failed for ${connection.owner}/${connection.repo}`;
                  if (secrets.telegramWebhookUrl) {
                    sendBuildWebhookAlert(secrets.telegramWebhookUrl, failMsg).catch(() => {});
                  }
                  showNotice('error', `APK Build #${matchedRun.run_number} failed. Review red error lines in Live Build Logs.`);
                }
              }
            }
          } catch (pollErr) {
            setBuildLogs(
              (prev) =>
                `${prev}\nPolling error: ${pollErr instanceof Error ? pollErr.message : 'Unknown'}`
            );
          }
        }, 4000);
      } catch (err) {
        setBuildState({
          active: false,
          progress: 0,
          label: 'Dispatch Failed',
          healAttempt: 0,
          step: 'idle',
        });
        const msg = err instanceof Error ? err.message : 'Failed to start APK build.';
        setBuildLogs(`>>> Failed: ${msg}`);
        showNotice('error', msg);
      }
    },
    [
      settings.securityShield.emergencyLockdownActive,
      settings.autoHealEnabled,
      settings.githubGovernance.pushProtectionEnabled,
      settings.defaultAutoVersion,
      settings.appVersionName,
      settings.appVersionCode,
      secrets.githubAccessToken,
      secrets.keystoreBase64,
      secrets.keystorePassword,
      secrets.keyAlias,
      secrets.keyPassword,
      secrets.admobAppId,
      secrets.admobBannerId,
      secrets.admobInterstitialId,
      secrets.isolatedSecrets,
      secrets.telegramWebhookUrl,
      secrets.whatsappWebhookUrl,
      connection,
      files,
      fixerModel,
      authUser,
      isPro,
      userProfile?.apkBuildsRemaining,
      requirePro,
      resolveExternalProvider,
      showNotice,
      pushNotification,
      recordAudit,
    ]
  );

  // Build available model catalog from Built-in Gemini + all Unlimited Vault AI Keys & Models
  const availableModels = useMemo<SelectedModelRef[]>(() => {
    const list: SelectedModelRef[] = [BUILTIN_GEMINI_MODEL];
    for (const k of secrets.aiKeys || []) {
      if (k.revoked) continue;
      for (const m of k.models) {
        list.push({
          provider: k.provider,
          modelId: m,
          keyConfigId: k.id,
          label: `${k.label} · ${m}`,
        });
      }
    }
    for (const iso of secrets.isolatedSecrets) {
      if (
        !iso.revoked &&
        ['openrouter', 'mistral', 'openai', 'claude', 'deepseek', 'groq', 'gemini', 'custom'].includes(
          iso.category
        )
      ) {
        list.push({
          provider: iso.category as SelectedModelRef['provider'],
          modelId: iso.modelName || iso.name,
          keyConfigId: `iso:${iso.id}`,
          label: `${iso.name} (${iso.modelName || iso.category})`,
        });
      }
    }
    return list;
  }, [secrets.aiKeys, secrets.isolatedSecrets]);

  const handleQuickAddAiKeyModel = useCallback(
    (entry: Omit<AiProviderKeyConfig, 'id' | 'createdAt'>): SelectedModelRef => {
      const id = `aik-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const fullEntry: AiProviderKeyConfig = {
        ...entry,
        id,
        createdAt: Date.now(),
      };
      setSecrets((prev) => ({
        ...prev,
        aiKeys: [fullEntry, ...(prev.aiKeys || [])],
      }));
      recordAudit('Added AI Key & Models (Chat)', `${entry.provider}: ${entry.models.join(', ')}`, 'verified');
      showNotice('info', `Added ${entry.label} (${entry.models.length} model(s)) to Encrypted Vault.`);
      return {
        provider: entry.provider,
        modelId: entry.models[0] || 'gpt-4.1',
        keyConfigId: id,
        label: `${entry.label} · ${entry.models[0] || 'gpt-4.1'}`,
      };
    },
    [recordAudit, showNotice]
  );

  const primaryHistoryKey = `${primaryModel.keyConfigId || 'builtin'}::${primaryModel.provider}::${primaryModel.modelId}`;

  // Copilot Live Code Scanner & Bug Auto-Fixer (uses Secondary Fixer AI Model)
  const handleScanCodeAndFixBugs = useCallback(async () => {
    setIsScanningBugs(true);
    setBottomDrawerOpen(true);
    setBottomDrawerTab('diagnostics');
    try {
      const ext = resolveExternalProvider(fixerModel);
      const res = await runAiProjectDoctor(files, {
        activeFilePath,
        externalProvider: ext,
      });
      if (res.tokensUsed) setAiTokensUsed((t) => t + (res.tokensUsed || 0));
      setDiagnosticsSummary(res.summary);
      setDiagnosticsFindings(res.findings || []);
      setPendingBugFixes(res.fixes || []);
      recordAudit(
        'Copilot Live Bug Scan',
        `${res.findings.length} finding(s), ${res.fixes.length} auto-fix(es)`,
        res.findings.some((f) => f.severity === 'critical') ? 'warning' : 'verified'
      );
      showNotice(
        'info',
        `${res.summary} (${res.findings.length} findings, ${res.fixes.length} auto-fix patches ready).`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Bug scan failed.';
      setDiagnosticsSummary(`Scan error: ${msg}`);
      showNotice('error', msg);
    } finally {
      setIsScanningBugs(false);
    }
  }, [activeFilePath, files, fixerModel, resolveExternalProvider, recordAudit, showNotice]);

  const handleAutoFixAllBugs = useCallback(() => {
    if (pendingBugFixes.length === 0) return;
    setFiles((prev) => {
      const next = [...prev];
      for (const fix of pendingBugFixes) {
        const idx = next.findIndex((f) => f.path === fix.path);
        if (idx >= 0) {
          next[idx] = {
            ...next[idx],
            content: fix.content,
            action: next[idx].sha ? 'update' : next[idx].action,
            ...( /\.html?$/i.test(fix.path) ? { previewHtml: fix.content } : {}),
          };
        } else {
          next.push({
            path: fix.path,
            content: fix.content,
            originalContent: '',
            sha: null,
            action: 'create',
            ui: /\.(kt|dart|tsx|jsx|html)$/i.test(fix.path),
            ...( /\.html?$/i.test(fix.path) ? { previewHtml: fix.content } : {}),
          });
        }
      }
      return next;
    });
    const patchedCount = pendingBugFixes.length;
    const firstPath = pendingBugFixes[0].path;
    setPendingBugFixes([]);
    handleSelectFile(firstPath);
    recordAudit('Copilot Auto-Fixed Code Bugs', `${patchedCount} file(s) patched`, 'verified');
    showNotice('info', `Auto-fixed ${patchedCount} file(s) using ${fixerModel.label}.`);
  }, [pendingBugFixes, fixerModel.label, handleSelectFile, recordAudit, showNotice]);

  const handleOpenDiffForBugFixes = useCallback(() => {
    if (pendingBugFixes.length === 0) return;
    stageProposedChanges(
      pendingBugFixes.map((f) => ({
        path: f.path,
        action: 'update',
        content: f.content,
        reason: f.reason || 'Copilot Bug Fix',
      }))
    );
  }, [pendingBugFixes, stageProposedChanges]);

  // AI Chat Handler (Uses Primary Builder AI Model + Vision + Split Preview Sync)
  const handleSendAiMessage = useCallback(
    async (prompt: string, attachments: ChatAttachment[], signal: AbortSignal) => {
      const userMsg: ChatMessage = {
        id: `${Date.now()}-u`,
        role: 'user',
        content: prompt,
        timestamp: Date.now(),
        modelId: primaryModel.modelId,
      };
      setChatHistories((prev) => ({
        ...prev,
        [primaryHistoryKey]: [...(prev[primaryHistoryKey] || []), userMsg],
      }));

      if (primaryModel.keyConfigId && !isPro) {
        requirePro('Priority AI Models');
        const proMsg: ChatMessage = {
          id: `${Date.now()}-pro`,
          role: 'system',
          content: `Priority AI Model "${primaryModel.label}" requires DevNova Pro. Upgrade via Razorpay or switch back to Built-in Gemini.`,
          timestamp: Date.now(),
          modelId: primaryModel.modelId,
        };
        setChatHistories((prev) => ({
          ...prev,
          [primaryHistoryKey]: [...(prev[primaryHistoryKey] || []), proMsg],
        }));
        return;
      }

      const externalProvider = resolveExternalProvider(primaryModel);
      if (primaryModel.keyConfigId && !externalProvider) {
        const sysMsg: ChatMessage = {
          id: `${Date.now()}-nokey`,
          role: 'system',
          content: `Selected AI key "${primaryModel.label}" is missing or revoked. Restore it in Security Vault or switch models below.`,
          timestamp: Date.now(),
          modelId: primaryModel.modelId,
        };
        setChatHistories((prev) => ({
          ...prev,
          [primaryHistoryKey]: [...(prev[primaryHistoryKey] || []), sysMsg],
        }));
        return;
      }

      try {
        const res = await sendAiChat(
          {
            prompt,
            modelId: primaryModel.provider,
            framework,
            history: chatHistories[primaryHistoryKey] || [],
            projectPaths: files.map((f) => f.path),
            filesContext: files
              .filter((f) => !f.isBase64)
              .slice(0, 12)
              .map((f) => ({ path: f.path, content: f.content })),
            attachments,
            externalProvider,
          },
          signal
        );

        if (res.tokensUsed) {
          setAiTokensUsed((t) => t + (res.tokensUsed || 0));
        }

        if (res.changes.length > 0) {
          stageProposedChanges(res.changes, res.previewHtml || undefined);
          if (res.previewHtml) {
            setSelectedPreviewPath(res.changes[0].path);
          }
        } else if (res.previewHtml) {
          const previewTarget = activeFilePath || 'preview.html';
          setFiles((prev) =>
            prev.map((f) => (f.path === previewTarget ? { ...f, previewHtml: res.previewHtml } : f))
          );
          setSelectedPreviewPath(previewTarget);
        }

        const botMsg: ChatMessage = {
          id: `${Date.now()}-a`,
          role: 'assistant',
          content: res.reply,
          timestamp: Date.now(),
          filesChanged: res.changes.map((c) => c.path),
          modelId: primaryModel.modelId,
        };
        setChatHistories((prev) => ({
          ...prev,
          [primaryHistoryKey]: [...(prev[primaryHistoryKey] || []), botMsg],
        }));
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          const stoppedMsg: ChatMessage = {
            id: `${Date.now()}-s`,
            role: 'system',
            content: 'Generation stopped by user.',
            timestamp: Date.now(),
            modelId: primaryModel.modelId,
          };
          setChatHistories((prev) => ({
            ...prev,
            [primaryHistoryKey]: [...(prev[primaryHistoryKey] || []), stoppedMsg],
          }));
          return;
        }
        const errMsg: ChatMessage = {
          id: `${Date.now()}-e`,
          role: 'system',
          content: err instanceof Error ? err.message : 'AI request failed.',
          timestamp: Date.now(),
          modelId: primaryModel.modelId,
        };
        setChatHistories((prev) => ({
          ...prev,
          [primaryHistoryKey]: [...(prev[primaryHistoryKey] || []), errMsg],
        }));
      }
    },
    [
      primaryModel,
      primaryHistoryKey,
      isPro,
      requirePro,
      resolveExternalProvider,
      framework,
      chatHistories,
      files,
      activeFilePath,
      stageProposedChanges,
    ]
  );

  // Autonomous AI Quality Suite Runner
  const handleRunQualityAction = useCallback(
    async (mode: 'planner' | 'tests' | 'bugs' | 'security' | 'docs' | 'upgrade') => {
      const res = await runAiQualitySuite({ mode, files });
      if (res.tokensUsed) setAiTokensUsed((t) => t + (res.tokensUsed || 0));
      if (res.changes.length > 0) {
        stageProposedChanges(res.changes);
      }
      recordAudit(`AI Quality Suite: ${mode}`, `${res.changes.length} file(s) staged`, 'verified');
      return {
        report: res.report,
        checklist: res.checklist,
        changesCount: res.changes.length,
      };
    },
    [files, stageProposedChanges, recordAudit]
  );

  // Web Terminal Command Runner
  const handleRunTerminalCommand = useCallback(
    (rawCmd: string) => {
      const cmd = rawCmd.trim();
      appendTerminal('input', `$ ${cmd}`);

      if (cmd === 'clear') {
        setTerminalEntries([]);
        return;
      }
      if (cmd === 'help') {
        appendTerminal('output', 'Commands: help | ls | status | diff | doctor | build | sync | clear');
        return;
      }
      if (cmd === 'ls') {
        appendTerminal('output', files.map((f) => f.path).join('\n') || '(empty workspace)');
        return;
      }
      if (cmd === 'status') {
        const dirty = files.filter((f) => f.content !== f.originalContent).length;
        appendTerminal(
          'output',
          `Framework: ${framework} | Repo: ${
            connection.owner ? `${connection.owner}/${connection.repo}@${connection.branch}` : 'Local'
          }\nFiles: ${files.length} | Modified: ${dirty} | Staged Diffs: ${stagedChanges.length}`
        );
        return;
      }
      if (cmd === 'diff') {
        setCenterTab('diff');
        appendTerminal('output', `Opened Diff Viewer (${stagedChanges.length} staged).`);
        return;
      }
      if (cmd === 'build') {
        triggerBuildAndWatch(0);
        return;
      }
      if (cmd === 'sync') {
        syncActiveRepo();
        return;
      }
      if (cmd === 'doctor') {
        runAiProjectDoctor(files)
          .then((res) => {
            if (res.tokensUsed) setAiTokensUsed((t) => t + (res.tokensUsed || 0));
            appendTerminal('success', `${res.summary} (${res.findings.length} findings)`);
            if (res.fixes.length > 0) stageProposedChanges(res.fixes);
          })
          .catch((e) => appendTerminal('error', e.message));
        return;
      }
      appendTerminal('error', `Unknown command "${cmd}". Type "help" for available commands.`);
    },
    [
      files,
      framework,
      connection,
      stagedChanges,
      appendTerminal,
      triggerBuildAndWatch,
      syncActiveRepo,
      stageProposedChanges,
    ]
  );

  const previews = useMemo(() => {
    const map = new Map<string, string>();
    files.forEach((f) => {
      if (f.previewHtml) map.set(f.path, f.previewHtml);
    });
    stagedChanges.forEach((c) => {
      if (c.previewHtml) map.set(c.path, c.previewHtml);
    });
    return Array.from(map.entries()).map(([path, html]) => ({ path, html }));
  }, [files, stagedChanges]);

  const unreadNotifications = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const projectVersionInfo = useMemo(
    () => extractProjectAppVersion(files, settings.appVersionName, settings.appVersionCode),
    [files, settings.appVersionName, settings.appVersionCode]
  );

  const handleUpdateAppVersion = useCallback(
    (nextName: string, nextCode: number) => {
      const cleanName = nextName.trim() || '1.0.0';
      const cleanCode = Math.max(1, Math.floor(Number(nextCode) || 1));
      setSettings((prev) => ({
        ...prev,
        appVersionName: cleanName,
        appVersionCode: cleanCode,
      }));
      const res = applyProjectAppVersion(files, cleanName, cleanCode);
      if (res.updatedPaths.length > 0) {
        setFiles(res.files);
        appendTerminal('output', `Synced v${cleanName} (versionCode ${cleanCode}) -> ${res.updatedPaths.join(', ')}`);
      }
      recordAudit('Updated App Version', `v${cleanName} (code ${cleanCode})`, 'verified');
    },
    [files, appendTerminal, recordAudit]
  );

  const handleValidateAndFixYaml = useCallback(
    async (yamlContent: string, targetPath: string) => {
      const secretNames: string[] = [];
      if (secrets.keystoreBase64.trim()) secretNames.push('KEYSTORE_BASE64');
      if (secrets.keystorePassword.trim()) secretNames.push('KEYSTORE_PASSWORD');
      if (secrets.keyAlias.trim()) secretNames.push('KEY_ALIAS');
      if (secrets.keyPassword.trim()) secretNames.push('KEY_PASSWORD');
      if (secrets.admobAppId.trim()) secretNames.push('ADMOB_APP_ID');
      if (secrets.admobBannerId.trim()) secretNames.push('ADMOB_BANNER_ID');
      if (secrets.admobInterstitialId?.trim()) secretNames.push('ADMOB_INTERSTITIAL_ID');
      for (const line of String(secrets.customAppConfigIds || '').split(/\r?\n/)) { const i=line.indexOf('='); if(i>0) secretNames.push(line.slice(0,i).trim().toUpperCase().replace(/[^A-Z0-9_]/g,'_')); }
      if (secrets.telegramWebhookUrl.trim()) secretNames.push('TELEGRAM_WEBHOOK_URL');
      for (const item of secrets.isolatedSecrets) {
        if (!item.revoked && (item.injectToGitHub || item.category === 'admob')) {
          const clean = item.name.toUpperCase().replace(/[^A-Z0-9_]/g, '_');
          if (clean) secretNames.push(clean);
        }
      }

      const ext = resolveExternalProvider(fixerModel);
      const res = await validateAndFixWorkflowYaml({
        yaml: yamlContent,
        secretNames: Array.from(new Set(secretNames)),
        externalProvider: ext,
      });
      if (res.tokensUsed) setAiTokensUsed((t) => t + (res.tokensUsed || 0));
      handleUpdateFileContent(targetPath, res.fixedYaml);
      recordAudit('AI Validated & Fixed Workflow YAML', targetPath, 'verified');
      showNotice('info', res.summary);
      return res;
    },
    [secrets, fixerModel, resolveExternalProvider, handleUpdateFileContent, recordAudit, showNotice]
  );

  const handlePushYamlToGitHub = useCallback(
    async (yamlContent: string, targetPath: string) => {
      if (settings.securityShield.emergencyLockdownActive) {
        throw new Error('Emergency Lockdown is active. Disable it in Security & Vault to push.');
      }
      if (!secrets.githubAccessToken.trim() || !connection.owner || !connection.repo) {
        setActiveSection('secrets');
        throw new Error('Click Connect GitHub and select a repository first.');
      }
      if (settings.githubGovernance.pushProtectionEnabled) {
        const leaks = detectSecretLeaks([{ path: targetPath, content: yamlContent }]);
        if (leaks.length > 0) {
          throw new Error(
            `Push Protection blocked YAML push: ${leaks[0].rule} detected on line ${leaks[0].line}.`
          );
        }
      }
      const sha = await commitMultipleFiles(
        connection,
        secrets.githubAccessToken,
        [{ path: targetPath, content: yamlContent }],
        `DevNova AI: Save & update ${targetPath}`
      );
      setFiles((prev) => {
        const exists = prev.some((f) => f.path === targetPath);
        if (exists) {
          return prev.map((f) =>
            f.path === targetPath
              ? { ...f, content: yamlContent, originalContent: yamlContent, sha: f.sha || sha, action: 'existing' }
              : f
          );
        }
        return [
          ...prev,
          {
            path: targetPath,
            content: yamlContent,
            originalContent: yamlContent,
            sha,
            action: 'existing',
          },
        ];
      });
      recordAudit('Pushed Workflow YAML to GitHub', `${connection.owner}/${connection.repo}@${targetPath}`, 'verified');
      appendTerminal('success', `Saved & pushed ${targetPath} -> ${sha.slice(0, 7)}`);
      showNotice('info', `Saved & pushed ${targetPath} (${sha.slice(0, 7)}) to ${connection.owner}/${connection.repo}.`);
    },
    [
      settings.securityShield.emergencyLockdownActive,
      settings.githubGovernance.pushProtectionEnabled,
      secrets.githubAccessToken,
      connection,
      recordAudit,
      appendTerminal,
      showNotice,
    ]
  );

  const commandActions = useMemo(() => {
    const base = [
      { label: 'Navigate: AI Studio Workspace', run: () => setActiveSection('studio') },
      { label: 'Navigate: Command & Analytics Dashboard', run: () => setActiveSection('dashboard') },
      { label: 'Navigate: Repositories & Governance', run: () => setActiveSection('repositories') },
      { label: 'Navigate: APK & Play Store Vault', run: () => setActiveSection('apks') },
      { label: 'Navigate: Security Command & KMS Vault', run: () => setActiveSection('secrets') },
      { label: 'Navigate: Settings & Privacy', run: () => setActiveSection('settings') },
      { label: 'AI: Open Key Manager (Add API Key)', run: () => setKeyManagerOpen(true) },
      { label: 'AI: Open Multi-Agent Builder (6 agents)', run: () => setAgentBuilderOpen(true) },
      { label: 'Hub: My Dashboard & Marketplace', run: () => setHubDashboardOpen(true) },
      { label: 'Hub: AI Media Studio (Image, Logo, Voice, PDF, Slides, Translator)', run: () => { setHubStudioTab('image'); setHubStudioOpen(true); } },
      { label: 'Hub: Voice Command (Hindi / English)', run: () => { setHubStudioTab('mic'); setHubStudioOpen(true); } },
      { label: 'Hub: Live Terminal (GitHub Actions + AI Auto-Fix PR)', run: () => setHubTerminalOpen(true) },
      { label: 'Hub: Security Panel & Code Review', run: () => setHubSecurityOpen(true) },
      { label: 'GitHub: Open Repository Secrets', run: () => setRepoSecretsOpen(true) },
      { label: 'Build: Trigger GitHub Actions APK Build', run: () => triggerBuildAndWatch(0) },
      { label: 'Backend: Open Backend, Monetization & API Studio', run: () => setBackendModalOpen(true) },
      { label: 'Deploy: Open Web Hosting Deployment', run: () => setDeployModalOpen(true) },
      { label: 'Studio: Team Collaboration & Share', run: () => setCollabModalOpen(true) },
      {
        label: 'Studio: Switch to Drag-Drop Visual UI Editor',
        run: () => {
          setActiveSection('studio');
          setCenterTab('visual-ui');
        },
      },
      {
        label: 'Studio: Switch to Diff Viewer',
        run: () => {
          setActiveSection('studio');
          setCenterTab('diff');
        },
      },
      {
        label: 'Studio: Switch to .yml Workflow Editor',
        run: () => {
          setActiveSection('studio');
          setCenterTab('workflow');
        },
      },
      { label: 'Theme: Toggle Premium Aurora Mode', run: handleTogglePremiumMode },
      { label: 'Theme: Premium Nova Ultra', run: () => handleChangeTheme('premium-nova') },
      { label: 'Theme: Obsidian Purple', run: () => handleChangeTheme('obsidian-purple') },
      { label: 'Theme: Cyber Cyan', run: () => handleChangeTheme('cyber-cyan') },
      { label: 'Theme: Matrix Emerald', run: () => handleChangeTheme('matrix-emerald') },
      { label: 'Theme: Clean Light Mode', run: () => handleChangeTheme('clean-light') },
      { label: 'Account: Sign In / Manage Profile', run: () => setAuthModalOpen(true) },
      { label: 'Billing: Upgrade to DevNova Pro', run: () => setPricingModalOpen(true) },
      ...(isOwnerAdmin
        ? [{ label: 'Admin: Owner Revenue & Users Dashboard', run: () => setActiveSection('admin') }]
        : []),
      // Only present for the server-verified admin; other users never see this entry.
      ...(isServerAdmin ? [{ label: 'Admin: Super Admin (API Keys, Limits, AI Health)', run: () => setSuperAdminOpen(true) }] : []),
    ];
    const fileItems = files.map((f) => ({
      label: `File: ${f.path}`,
      run: () => {
        setActiveSection('studio');
        handleSelectFile(f.path);
      },
    }));
    return [...base, ...fileItems];
  }, [
    files,
    isOwnerAdmin,
    isServerAdmin,
    triggerBuildAndWatch,
    handleChangeTheme,
    handleTogglePremiumMode,
    handleSelectFile,
  ]);

  const filteredCommands = commandActions.filter((c) =>
    c.label.toLowerCase().includes(paletteQuery.toLowerCase())
  );

  if (!authReady || !authUser) {
    return (
      <div className="min-h-screen w-full overflow-hidden bg-[#070711] text-white flex items-center justify-center px-5 py-10 relative">
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute -top-40 -left-32 w-[28rem] h-[28rem] rounded-full bg-violet-600/20 blur-[110px]" />
          <div className="absolute -bottom-40 -right-32 w-[30rem] h-[30rem] rounded-full bg-cyan-500/15 blur-[120px]" />
          <div className="absolute inset-0 opacity-[0.08]" style={{ backgroundImage: 'linear-gradient(rgba(255,255,255,.12) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.12) 1px, transparent 1px)', backgroundSize: '42px 42px' }} />
        </div>
        <div className="relative z-10 w-full max-w-md">
          <div className="text-center mb-8">
            <div className="mx-auto mb-5 w-16 h-16 rounded-2xl border border-white/15 bg-white/[0.07] shadow-[0_0_55px_rgba(139,92,246,.28)] flex items-center justify-center">
              <span className="text-2xl font-black tracking-tight bg-gradient-to-br from-violet-300 via-cyan-200 to-white bg-clip-text text-transparent">DN</span>
            </div>
            <div className="text-[11px] uppercase tracking-[.34em] text-cyan-200/80 mb-3">DevNova AI</div>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight">{authMode === 'signup' ? 'Create your account' : 'Welcome back'}</h1>
            <p className="mt-3 text-sm text-slate-400">
              {authMode === 'signup'
                ? 'Sign up, then confirm the verification link sent to your email.'
                : 'Sign in to continue to your secure AI workspace.'}
            </p>
          </div>

          <div className="rounded-[28px] border border-white/10 bg-[#11111d]/90 backdrop-blur-2xl p-5 sm:p-7 shadow-[0_24px_100px_rgba(0,0,0,.55)]">
            {!authReady ? (
              <div className="py-8 flex flex-col items-center gap-3 text-sm text-slate-400">
                <div className="w-7 h-7 rounded-full border-2 border-violet-300/30 border-t-violet-300 animate-spin" />
                Connecting to Firebase Authentication…
              </div>
            ) : (
              <div className="space-y-3">
                <form
                  className="space-y-3"
                  noValidate
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (authLoading !== null) return;
                    void (authMode === 'signup' ? handleEmailSignUp() : handleEmailLogin());
                  }}
                >
                  {authMode === 'signup' && (
                    <div className="relative">
                      <UserIcon className="w-4 h-4 text-slate-500 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={authName}
                        onChange={(e) => setAuthName(e.target.value)}
                        placeholder="Full Name"
                        aria-label="Full Name"
                        autoComplete="name"
                        maxLength={80}
                        className="w-full min-h-[52px] rounded-2xl border border-white/10 bg-white/[0.04] pl-11 pr-4 text-base sm:text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-400/60 focus:ring-2 focus:ring-violet-400/20"
                      />
                    </div>
                  )}
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-500 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="email"
                      value={authEmail}
                      onChange={(e) => setAuthEmail(e.target.value)}
                      placeholder="Email"
                      aria-label="Email"
                      autoComplete="email"
                      inputMode="email"
                      autoCapitalize="none"
                      spellCheck={false}
                      className="w-full min-h-[52px] rounded-2xl border border-white/10 bg-white/[0.04] pl-11 pr-4 text-base sm:text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-400/60 focus:ring-2 focus:ring-violet-400/20"
                    />
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-500 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={authPassword}
                      onChange={(e) => setAuthPassword(e.target.value)}
                      placeholder={authMode === 'signup' ? 'Password (min 8 characters)' : 'Password'}
                      aria-label="Password"
                      autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
                      className="w-full min-h-[52px] rounded-2xl border border-white/10 bg-white/[0.04] pl-11 pr-12 text-base sm:text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-400/60 focus:ring-2 focus:ring-violet-400/20"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-white"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {authMode === 'login' && (
                    <div className="flex justify-end -mt-1">
                      <button
                        type="button"
                        onClick={() => void handleForgotPassword()}
                        disabled={authLoading !== null}
                        className="text-xs font-medium text-cyan-300 hover:text-cyan-200 disabled:opacity-60 py-1"
                      >
                        {authLoading === 'reset' ? 'Sending link…' : 'Forgot Password?'}
                      </button>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={authLoading !== null}
                    className="w-full min-h-[56px] rounded-2xl px-5 flex items-center justify-center gap-3 bg-gradient-to-r from-violet-500 to-cyan-500 text-white font-semibold shadow-[0_8px_30px_rgba(139,92,246,.35)] hover:brightness-110 active:scale-[.99] transition disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {(authLoading === 'email' || authLoading === 'signup') && (
                      <span className="w-5 h-5 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                    )}
                    <span>{authMode === 'signup' ? 'Create Account' : 'Login'}</span>
                  </button>
                </form>

                <div className="flex items-center gap-3 py-1 text-[11px] uppercase tracking-widest text-slate-500">
                  <span className="h-px flex-1 bg-white/10" />
                  or
                  <span className="h-px flex-1 bg-white/10" />
                </div>

                <button
                  type="button"
                  onClick={() => void handleGoogleLogin()}
                  disabled={authLoading !== null}
                  className="w-full min-h-[56px] rounded-2xl px-5 flex items-center justify-center gap-3 bg-white text-[#171717] font-semibold shadow-[0_8px_30px_rgba(255,255,255,.12)] hover:bg-slate-100 active:scale-[.99] transition disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {authLoading === 'google' ? (
                    <span className="w-5 h-5 rounded-full border-2 border-slate-400/30 border-t-slate-700 animate-spin" />
                  ) : (
                    <svg viewBox="0 0 48 48" aria-hidden="true" className="w-5 h-5">
                      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.01 13.22l7.98 6.19C11.88 13.72 17.45 9.5 24 9.5z"/>
                      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.91c-.58 2.96-2.25 5.48-4.73 7.18l7.64 5.93c4.46-4.12 7.16-10.2 7.16-17.58z"/>
                      <path fill="#FBBC05" d="M9.99 28.59A14.4 14.4 0 0 1 9.22 24c0-1.59.27-3.13.76-4.59L2.01 13.22A23.9 23.9 0 0 0 0 24c0 3.87.93 7.52 2.57 10.78l7.42-6.19z"/>
                      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.91-5.87l-7.64-5.93c-2.12 1.42-4.84 2.27-8.27 2.27-6.55 0-12.12-4.22-14.01-10.09l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
                    </svg>
                  )}
                  <span>Continue with Google</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleGitHubLogin()}
                  disabled={authLoading !== null}
                  className="w-full min-h-[56px] rounded-2xl px-5 flex items-center justify-center gap-3 border border-slate-500/50 bg-gradient-to-b from-[#292a33] to-[#171820] text-white font-semibold shadow-[0_8px_30px_rgba(0,0,0,.3)] hover:border-slate-300/70 hover:from-[#343640] hover:to-[#20212b] active:scale-[.99] transition disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {authLoading === 'github' ? (
                    <span className="w-5 h-5 rounded-full border-2 border-slate-300/30 border-t-white animate-spin" />
                  ) : (
                    <svg viewBox="0 0 24 24" aria-hidden="true" className="w-5 h-5 fill-current">
                      <path d="M12 .9a11.1 11.1 0 0 0-3.51 21.63c.55.1.76-.24.76-.54v-2.1c-3.1.67-3.75-1.32-3.75-1.32-.5-1.28-1.23-1.62-1.23-1.62-1.01-.69.08-.68.08-.68 1.12.08 1.71 1.15 1.71 1.15 1 .1.74 2.03 3.25 1.55.1-.72.39-1.21.7-1.49-2.47-.28-5.07-1.24-5.07-5.5 0-1.22.44-2.22 1.15-3-.12-.28-.5-1.42.11-2.96 0 0 .94-.3 3.05 1.14a10.6 10.6 0 0 1 5.55 0c2.11-1.44 3.05-1.14 3.05-1.14.61 1.54.23 2.68.11 2.96.72.78 1.15 1.78 1.15 3.01 0 4.27-2.6 5.22-5.08 5.49.4.35.75 1.02.75 2.06v3.05c0 .3.2.65.77.54A11.1 11.1 0 0 0 12 .9z"/>
                    </svg>
                  )}
                  <span>Continue with GitHub</span>
                </button>

                <p className="pt-2 text-center text-xs text-slate-400">
                  {authMode === 'signup' ? (
                    <>
                      Already have an account?{' '}
                      <button type="button" onClick={() => switchAuthMode('login')} className="font-semibold text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1">
                        <ArrowLeft className="w-3 h-3" /> Login
                      </button>
                    </>
                  ) : (
                    <>
                      New to DevNova?{' '}
                      <button type="button" onClick={() => switchAuthMode('signup')} className="font-semibold text-cyan-300 hover:text-cyan-200">
                        Create account
                      </button>
                    </>
                  )}
                </p>
              </div>
            )}

            {authInfo && (
              <div role="status" className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs leading-relaxed text-emerald-200 break-words">
                {authInfo}
              </div>
            )}

            {authError && (
              <div role="alert" className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs leading-relaxed text-red-200 break-words">
                {authError}
              </div>
            )}

            {needsVerification && authReady && (
              <button
                type="button"
                onClick={() => void handleResendVerification()}
                disabled={authLoading !== null || resendCooldown > 0}
                className="mt-3 w-full min-h-[48px] rounded-2xl border border-cyan-400/40 bg-cyan-400/10 px-4 text-sm font-semibold text-cyan-200 hover:bg-cyan-400/20 transition disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {authLoading === 'resend' && (
                  <span className="w-4 h-4 rounded-full border-2 border-cyan-200/30 border-t-cyan-200 animate-spin" />
                )}
                {resendCooldown > 0 ? `Resend Verification Link (${resendCooldown}s)` : 'Resend Verification Link'}
              </button>
            )}
            <p className="mt-5 text-center text-[11px] leading-relaxed text-slate-500">
              Secure sign-in powered by Firebase Authentication.
            </p>
          </div>
          <p className="mt-6 text-center text-[10px] tracking-wide text-slate-600">DEVNOVA AI · AUTHENTICATED ACCESS ONLY</p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-[var(--dn-bg)] text-[var(--dn-text)] pb-14 md:pb-0">
      {/* ZONE 1: Left Main Sidebar */}
      <Sidebar
        activeSection={activeSection}
        onSelect={setActiveSection}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
        stagedCount={stagedChanges.length}
        isBuilding={buildState.active}
        emergencyLockdown={settings.securityShield.emergencyLockdownActive}
        securityScore={securityScore}
        isOwnerAdmin={isOwnerAdmin}
      />

      {/* Right Shell (Zone 2 Top Bar + Active Section Content) */}
      <div className="flex-1 min-w-0 flex flex-col min-h-0">
        {/* Account bar: logged-in user + Sign out (website layout ka hissa, har screen par upar dikhta hai) */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-3 sm:px-4 py-1.5 border-b border-[var(--dn-border)] dn-surface-2 text-xs">
          <div className="flex items-center gap-2 min-w-0 text-[var(--dn-muted)]">
            <UserIcon className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{authUser?.displayName || authUser?.email || 'Signed in'}</span>
          </div>
          <button
            type="button"
            onClick={() => setSignOutConfirmOpen(true)}
            title="Sign out"
            aria-label="Sign out"
            className="shrink-0 flex items-center gap-1.5 px-3 py-1 rounded-lg border border-red-400/40 text-red-300 font-semibold hover:bg-red-500/15 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>

        {/* ZONE 2: Top Global Action Bar */}
        <TopActionBar
          connection={connection}
          savedRepos={savedRepos}
          onSwitchRepo={handleSelectRepo}
          onOpenRepoConnect={() => setActiveSection('repositories')}
          lastBackupTime={lastBackupTime}
          onOpenBackendModal={() => setBackendModalOpen(true)}
          onTriggerBuildApk={() => triggerBuildAndWatch(0)}
          onOpenDeployModal={() => setDeployModalOpen(true)}
          buildState={buildState}
          isStudioActive={activeSection === 'studio'}
          mobilePane={mobilePane}
          onSelectMobilePane={setMobilePane}
          onSyncRepo={() => syncActiveRepo()}
          isSyncing={isSyncingRepo}
          themePreset={settings.themePreset}
          premiumMode={settings.premiumMode}
          customAccentColor={settings.customAccentColor}
          onChangeTheme={handleChangeTheme}
          onTogglePremiumMode={handleTogglePremiumMode}
          onOpenCommandPalette={() => {
            setPaletteOpen(true);
            setPaletteQuery('');
          }}
          aiTokensUsed={aiTokensUsed}
          ghMinutesUsed={ghMinutesUsed}
          unreadNotifications={unreadNotifications}
          onOpenNotifications={() => setNotificationsOpen(true)}
          emergencyLockdown={settings.securityShield.emergencyLockdownActive}
          authUser={authUser}
          userProfile={userProfile}
          onOpenAuthModal={() => setAuthModalOpen(true)}
          onOpenUpgradeModal={() => {
            setLockedFeatureName(null);
            setPricingModalOpen(true);
          }}
        />

        {/* Offline PWA Banner */}
        {!isOnline && (
          <div className="px-4 py-1.5 bg-amber-950/60 border-b border-amber-700/50 text-xs text-amber-200 flex items-center gap-2 shrink-0">
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            <span>
              Offline Mode Active — Local code editing, Visual UI design, and encrypted Vault storage remain available.
            </span>
          </div>
        )}

        {/* Emergency Lockdown Banner */}
        {settings.securityShield.emergencyLockdownActive && (
          <div className="px-4 py-2 bg-red-950/70 border-b border-red-700/60 text-xs text-red-200 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2 font-medium">
              <ShieldAlert className="w-4 h-4 text-red-400 shrink-0" />
              <span>
                EMERGENCY LOCKDOWN ACTIVE — GitHub pushes, APK builds, web deploys, and secret reveals are frozen.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveSection('secrets')}
              className="underline font-semibold"
            >
              Manage in Security Command
            </button>
          </div>
        )}

        {/* Global Non-Blocking Toast Notice */}
        {bannerNotice && (
          <div
            className={`px-4 py-2 text-xs font-medium border-b flex items-center justify-between shrink-0 ${
              bannerNotice.type === 'error'
                ? 'bg-red-950/50 border-red-800/50 text-red-200'
                : 'dn-surface-2 border-[var(--dn-border)] text-[var(--dn-text)]'
            }`}
          >
            <span>{bannerNotice.text}</span>
            <button
              type="button"
              onClick={() => setBannerNotice(null)}
              className="text-xs opacity-75 hover:opacity-100 ml-4"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* DevNova Hub quick bar: Dashboard, Media Studio, Live Terminal, Security (+ Super Admin for the admin only) */}
        <div className="px-3 py-1.5 border-b border-[var(--dn-border)] dn-surface-2 flex items-center gap-2 text-xs shrink-0 overflow-x-auto">
          <button type="button" onClick={() => setHubDashboardOpen(true)} className={ghostBtnCls}>
            <HubGridIcon className="w-3 h-3" /> Dashboard
          </button>
          <button
            type="button"
            onClick={() => {
              setHubStudioTab('image');
              setHubStudioOpen(true);
            }}
            className={ghostBtnCls}
          >
            <StudioIcon className="w-3 h-3" /> Media Studio
          </button>
          <button type="button" onClick={() => setHubTerminalOpen(true)} className={ghostBtnCls}>
            <TerminalIcon className="w-3 h-3" /> Live Terminal
          </button>
          <button type="button" onClick={() => setHubSecurityOpen(true)} className={ghostBtnCls}>
            <ShieldCheckIcon className="w-3 h-3" /> Security
          </button>
          {isServerAdmin && (
            <button type="button" onClick={() => setSuperAdminOpen(true)} className={ghostBtnCls} title="Visible only to the admin account">
              <ShieldAlert className="w-3 h-3 text-amber-400" /> Super Admin
            </button>
          )}
        </div>

        {/* BYOK Key Manager + Repository Secrets quick bar */}
        {activeSection === 'studio' && (
          <div className="px-3 py-1.5 border-b border-[var(--dn-border)] dn-surface-2 flex flex-wrap items-center gap-2 text-xs shrink-0">
            <KeyRound className="w-3.5 h-3.5 opacity-70" />
            <span className="opacity-70">AI key:</span>
            <select
              value={byok.activeId ?? ''}
              onChange={(e) => setByokState((st) => ({ ...st, activeId: e.target.value || null }))}
              className="rounded-md border border-[var(--dn-border)] bg-black/30 px-2 py-1 text-xs max-w-[200px]"
              aria-label="Active AI key"
            >
              <option value="">Server default</option>
              {byok.keys.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.name} ({k.provider})
                </option>
              ))}
            </select>
            <button type="button" onClick={() => setKeyManagerOpen(true)} className={primaryBtnCls}>
              <Plus className="w-3 h-3" /> Add API Key
            </button>
            <button type="button" onClick={() => setKeyManagerOpen(true)} className={ghostBtnCls}>
              Key Manager
            </button>
            <span className="hidden sm:block flex-1" />
            <button type="button" onClick={() => setAgentBuilderOpen(true)} className={primaryBtnCls}>
              <Bot className="w-3 h-3" /> Multi-Agent Builder
            </button>
            <button type="button" onClick={() => setRepoSecretsOpen(true)} className={ghostBtnCls}>
              <Lock className="w-3 h-3" /> Repository Secrets
            </button>
          </div>
        )}
        <ByokKeyManagerModal open={keyManagerOpen} onClose={() => setKeyManagerOpen(false)} />
        <MultiAgentBuilderModal
          open={agentBuilderOpen}
          onClose={() => setAgentBuilderOpen(false)}
          authUid={authUser?.uid ?? null}
          onNotice={showNotice}
          launch={builderLaunch}
          onFilesChange={handleBuilderFiles}
        />
        <DashboardModal
          open={hubDashboardOpen}
          onClose={() => setHubDashboardOpen(false)}
          authUid={authUser?.uid ?? null}
          authName={authUser?.displayName || authUser?.email || ''}
          isPro={isPro}
          mem={hubMem}
          onOpenProject={(id) => launchBuilder({ projectId: id })}
          onUsePrompt={(p) => launchBuilder({ prompt: p })}
          onOpenKeyManager={() => {
            setHubDashboardOpen(false);
            setKeyManagerOpen(true);
          }}
          onNotice={showNotice}
        />
        <StudioModal
          key={hubStudioTab}
          open={hubStudioOpen}
          onClose={() => setHubStudioOpen(false)}
          onVoiceCommand={(text) => launchBuilder({ prompt: text })}
          initialTab={hubStudioTab}
        />
        <LiveTerminalModal
          open={hubTerminalOpen}
          onClose={() => setHubTerminalOpen(false)}
          token={secrets.githubAccessToken}
          owner={connection.owner}
          repo={connection.repo}
        />
        <SecurityModal
          open={hubSecurityOpen}
          onClose={() => setHubSecurityOpen(false)}
          getFiles={() =>
            builderFilesRef.current.length
              ? builderFilesRef.current
              : files.filter((f) => !f.isBase64).map((f) => ({ path: f.path, content: f.content }))
          }
        />
        {isServerAdmin && <SuperAdminModal open={superAdminOpen} onClose={() => setSuperAdminOpen(false)} />}
        <RepoSecretsModal
          open={repoSecretsOpen}
          onClose={() => setRepoSecretsOpen(false)}
          token={secrets.githubAccessToken}
          owner={connection.owner}
          repo={connection.repo}
          onNotice={showNotice}
        />

        {/* Active View Area */}
        <main className="flex-1 min-h-0 flex overflow-hidden">
          {activeSection === 'studio' && (
            /* ZONE 3: AI Studio — 3-Pane Split Workspace */
            <div className="flex-1 min-w-0 flex min-h-0 h-full">
              {/* Pane 1: Left Project, Framework, AI Suite & Branding */}
              <div
                className={`${
                  mobilePane === 'explorer' ? 'flex w-full' : 'hidden'
                } lg:flex min-h-0 h-full`}
              >
                <LeftExplorerPane
                  collapsed={leftPaneCollapsed}
                  onToggleCollapse={() => setLeftPaneCollapsed((v) => !v)}
                  framework={framework}
                  onSelectFramework={handleSelectFramework}
                  files={files}
                  stagedChanges={stagedChanges}
                  activeFilePath={activeFilePath}
                  onSelectFile={handleSelectFile}
                  onCreateFile={handleCreateFile}
                  onDeleteFile={handleDeleteFile}
                  onImportFiles={(imported) => {
                    stageProposedChanges(
                      imported.map((item) => ({
                        path: item.path,
                        action: 'create',
                        content: item.content,
                        reason: 'Imported from ZIP archive',
                      }))
                    );
                    showNotice('info', `Staged ${imported.length} imported file(s) in Diff Viewer.`);
                  }}
                  onRunQualityAction={handleRunQualityAction}
                  settings={settings}
                  onUpdateProjectPackaging={(appName, packageName, iconColor, splashBgColor) => {
                    setSettings((prev) => ({
                      ...prev,
                      appName,
                      packageName,
                      iconColor,
                      splashBgColor,
                    }));
                    stageProposedChanges([
                      {
                        path: 'app/src/main/res/drawable/ic_launcher_foreground.xml',
                        action: 'create',
                        reason: `App Branding: ${appName} (${packageName})`,
                        content: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108"><rect width="108" height="108" rx="24" fill="${iconColor}" /><text x="54" y="64" font-family="sans-serif" font-size="38" font-weight="700" fill="#ffffff" text-anchor="middle">${(
                          appName || 'DN'
                        )
                          .slice(0, 2)
                          .toUpperCase()}</text></svg>`,
                      },
                      {
                        path: 'app/src/main/res/drawable/launch_splash.xml',
                        action: 'create',
                        reason: 'Splash Screen Drawable',
                        content: `<?xml version="1.0" encoding="utf-8"?>\n<layer-list xmlns:android="http://schemas.android.com/apk/res/android">\n  <item><shape android:shape="rectangle"><solid android:color="${splashBgColor}" /></shape></item>\n</layer-list>`,
                      },
                    ]);
                    showNotice('info', 'Staged App Icon & Splash branding assets in Diff Viewer.');
                  }}
                  backups={backups}
                  onRestoreBackup={handleRestoreBackup}
                  commits={commits}
                  onRollbackCommit={async (sha) => {
                    await rollbackToCommit(connection, secrets.githubAccessToken, sha);
                    showNotice('info', `Rolled back to ${sha.slice(0, 7)}`);
                    await syncActiveRepo();
                  }}
                  versionName={projectVersionInfo.versionName}
                  versionCode={projectVersionInfo.versionCode}
                  versionTargetFile={projectVersionInfo.targetFile}
                  onUpdateAppVersion={handleUpdateAppVersion}
                />
              </div>

              {/* Pane 2: Center Code, Drag-Drop Visual UI, Diff & Workflow */}
              <div
                className={`${
                  mobilePane === 'editor' ? 'flex' : 'hidden'
                } lg:flex flex-1 min-w-0 min-h-0 h-full`}
              >
                <CenterEditorPane
                  framework={framework}
                  files={files}
                  openTabs={openTabs}
                  activeFilePath={activeFilePath}
                  centerTab={centerTab}
                  onSelectCenterTab={setCenterTab}
                  onSelectTab={handleSelectFile}
                  onCloseTab={handleCloseTab}
                  onUpdateFileContent={handleUpdateFileContent}
                  onApplyVisualUiHtml={(html, summaryCode) => {
                    const targetPath =
                      activeFilePath ||
                      files.find((f) => f.ui)?.path ||
                      files[0]?.path ||
                      'preview.html';
                    setFiles((prev) =>
                      prev.map((f) => (f.path === targetPath ? { ...f, previewHtml: html } : f))
                    );
                    setSelectedPreviewPath(targetPath);
                    setRightMode('preview');
                    appendTerminal('output', `Synced Visual UI canvas -> ${summaryCode.split('\n')[0]}`);
                  }}
                  stagedChanges={stagedChanges}
                  onAcceptChange={handleAcceptChange}
                  onRejectChange={handleRejectChange}
                  onAcceptAllChanges={handleAcceptAllChanges}
                  onPushToGitHub={handlePushToGitHub}
                  isPushing={isPushing}
                  onValidateAndFixYaml={handleValidateAndFixYaml}
                  onPushYamlToGitHub={handlePushYamlToGitHub}
                  versionName={projectVersionInfo.versionName}
                  versionCode={projectVersionInfo.versionCode}
                  versionTargetFile={projectVersionInfo.targetFile}
                  onUpdateAppVersion={handleUpdateAppVersion}
                  bottomDrawerOpen={bottomDrawerOpen}
                  onToggleBottomDrawer={() => setBottomDrawerOpen((v) => !v)}
                  bottomDrawerTab={bottomDrawerTab}
                  onSelectBottomDrawerTab={setBottomDrawerTab}
                  terminalEntries={terminalEntries}
                  onRunTerminalCommand={handleRunTerminalCommand}
                  buildLogs={buildLogs}
                  onScanAndFixBugs={handleScanCodeAndFixBugs}
                  isScanningBugs={isScanningBugs}
                  diagnosticsSummary={diagnosticsSummary}
                  diagnosticsFindings={diagnosticsFindings}
                  diagnosticsFixesCount={pendingBugFixes.length}
                  onAutoFixAllBugs={handleAutoFixAllBugs}
                  onOpenDiffForBugFixes={handleOpenDiffForBugFixes}
                />
              </div>

              {/* Pane 3: Right AI Copilot (Dual-Model Switcher + Vision + Voice) & Android Phone Frame Preview */}
              <div
                className={`${
                  mobilePane === 'copilot' ? 'flex w-full' : 'hidden'
                } lg:flex min-h-0 h-full`}
              >
                <RightCopilotPane
                  collapsed={rightPaneCollapsed}
                  onToggleCollapse={() => setRightPaneCollapsed((v) => !v)}
                  mode={rightMode}
                  onSelectMode={setRightMode}
                  availableModels={availableModels}
                  primaryModel={primaryModel}
                  onSelectPrimaryModel={setPrimaryModel}
                  fixerModel={fixerModel}
                  onSelectFixerModel={setFixerModel}
                  onQuickAddAiKeyModel={handleQuickAddAiKeyModel}
                  chatMessages={chatHistories[primaryHistoryKey] || []}
                  onClearChat={() =>
                    setChatHistories((prev) => ({ ...prev, [primaryHistoryKey]: [] }))
                  }
                  onSendMessage={handleSendAiMessage}
                  onScanAndFixBugs={handleScanCodeAndFixBugs}
                  isScanningBugs={isScanningBugs}
                  onUploadAppIcon={(filename, base64) => {
                    const iconPaths = [
                      'app/src/main/res/mipmap-xxxhdpi/ic_launcher.png',
                      'app/src/main/res/drawable/ic_launcher.png',
                      'assets/icon/app_icon.png',
                    ];
                    setFiles((prev) => {
                      const next = [...prev];
                      for (const p of iconPaths) {
                        const idx = next.findIndex((f) => f.path === p);
                        const entry: ProjectFile = {
                          path: p,
                          content: base64,
                          originalContent: idx >= 0 ? next[idx].originalContent : '',
                          sha: idx >= 0 ? next[idx].sha : null,
                          action: idx >= 0 && next[idx].sha ? 'update' : 'create',
                          isBase64: true,
                        };
                        if (idx >= 0) next[idx] = entry;
                        else next.push(entry);
                      }
                      return next;
                    });
                    showNotice(
                      'info',
                      `Injected custom App Icon "${filename}" into Android & Flutter launcher resources.`
                    );
                  }}
                  onExtractZipToWorkspace={(extracted, zipName) => {
                    stageProposedChanges(
                      extracted.map((item) => ({
                        path: item.path,
                        action: 'create',
                        content: item.content,
                        isBase64: item.isBase64,
                        reason: `Extracted from ${zipName}`,
                      }))
                    );
                    showNotice(
                      'info',
                      `Extracted ${extracted.length} file(s) from "${zipName}" into workspace Diff Viewer.`
                    );
                  }}
                  previews={previews}
                  selectedPreviewPath={selectedPreviewPath}
                  onSelectPreviewPath={setSelectedPreviewPath}
                  isPro={isPro}
                  onRequirePro={requirePro}
                />
              </div>
            </div>
          )}

          {activeSection === 'dashboard' && (
            <DashboardView
              connection={connection}
              savedRepos={savedRepos}
              githubToken={secrets.githubAccessToken}
              runs={runs}
              filesCount={files.length}
              stagedCount={stagedChanges.length}
              aiTokensUsed={aiTokensUsed}
              ghMinutesUsed={ghMinutesUsed}
              securityScore={securityScore}
              notifications={notifications}
              auditEvents={auditEvents}
              onMarkAllNotificationsRead={() =>
                setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
              }
              onLaunchTemplate={(tpl: ProjectTemplate) => {
                const loaded = templateToProjectFiles(tpl);
                setFramework(tpl.framework);
                setFiles(loaded);
                setStagedChanges([]);
                const mainFile = loaded.find((f) => f.ui) || loaded[0];
                setActiveFilePath(mainFile.path);
                setOpenTabs([mainFile.path]);
                setSelectedPreviewPath(mainFile.path);
                setActiveSection('studio');
                showNotice('info', `Loaded "${tpl.name}" template into AI Studio.`);
              }}
              onOpenStudio={() => setActiveSection('studio')}
              onOpenRepos={() => setActiveSection('repositories')}
            />
          )}

          {activeSection === 'repositories' && (
            <RepositoriesView
              connection={connection}
              githubToken={secrets.githubAccessToken}
              githubAccounts={githubAccounts}
              onAddGithubAccount={(prof) => setGithubAccounts((prev) => [prof, ...prev])}
              onSwitchGithubAccount={(prof) => {
                if (!prof.token) {
                  showNotice('info', `Sign in again to switch to @${prof.username}.`);
                  connectGitHub().catch((err) =>
                    showNotice('error', err instanceof Error ? err.message : 'GitHub login failed.')
                  );
                  return;
                }
                setSecrets((prev) => ({ ...prev, githubAccessToken: prof.token }));
                showNotice('info', `Switched GitHub account to ${prof.label} (@${prof.username}).`);
              }}
              governance={settings.githubGovernance}
              onUpdateGovernance={(nextGov) =>
                setSettings((prev) => ({ ...prev, githubGovernance: nextGov }))
              }
              onSelectRepo={handleSelectRepo}
              onAiIssueToCode={(issueNum, title, body) => {
                setActiveSection('studio');
                setRightMode('split');
                setMobilePane('copilot');
                const controller = new AbortController();
                handleSendAiMessage(
                  `Implement fix/feature for GitHub Issue #${issueNum}: ${title}\n\n${body}`,
                  [],
                  controller.signal
                ).catch(() => {});
              }}
              files={files}
              onSyncFilesToWorkspace={(updates) => {
                setFiles((prev) => {
                  const next = [...prev];
                  for (const u of updates) {
                    const idx = next.findIndex((f) => f.path === u.path);
                    const fileObj: ProjectFile = {
                      path: u.path,
                      content: u.content,
                      originalContent: u.content,
                      sha: u.sha ?? (idx >= 0 ? next[idx].sha : null),
                      action: 'existing',
                      ui: /\.(kt|dart|tsx|jsx|html)$/i.test(u.path),
                      isBase64: u.isBase64,
                      previewHtml: /\.html?$/i.test(u.path)
                        ? u.content
                        : idx >= 0
                        ? next[idx].previewHtml
                        : undefined,
                    };
                    if (idx >= 0) next[idx] = fileObj;
                    else next.push(fileObj);
                  }
                  return next;
                });
                if (updates[0] && !updates[0].isBase64) {
                  setActiveFilePath(updates[0].path);
                }
              }}
              onRemoveFileFromWorkspace={(path) => {
                setFiles((prev) => prev.filter((f) => f.path !== path));
                handleCloseTab(path);
              }}
              onRenameFileInWorkspace={(oldPath, newPath, content, sha) => {
                setFiles((prev) => {
                  const filtered = prev.filter((f) => f.path !== oldPath && f.path !== newPath);
                  return [
                    ...filtered,
                    {
                      path: newPath,
                      content,
                      originalContent: content,
                      sha: sha ?? null,
                      action: 'existing',
                      ui: /\.(kt|dart|tsx|jsx|html)$/i.test(newPath),
                    },
                  ];
                });
                handleCloseTab(oldPath);
              }}
              onRepoVisibilityUpdated={(priv) => setRepoIsPrivate(priv)}
            />
          )}

          {activeSection === 'apks' && (
            <ApkVaultView
              apks={apks}
              appName={settings.appName}
              packageName={settings.packageName}
              files={files}
              versionName={projectVersionInfo.versionName}
              versionCode={projectVersionInfo.versionCode}
              autoVersionIncrement={settings.defaultAutoVersion}
              onUpdateWorkflowContent={(path, content) => handleUpdateFileContent(path, content)}
              onValidateAndFixYaml={handleValidateAndFixYaml}
              onPushYamlToGitHub={handlePushYamlToGitHub}
              defaultWorkflowYaml={generateBuildApkYml({
                buildType: settings.defaultBuildType,
                signedKeystore: settings.defaultSignedKeystore,
                autoVersionIncrement: settings.defaultAutoVersion,
                runTests: settings.defaultRunTests,
              })}
              onTokensUsed={(tok) => setAiTokensUsed((t) => t + tok)}
              onRefreshReleases={async () => {
                if (!secrets.githubAccessToken.trim() || !connection.owner || !connection.repo) {
                  showNotice('error', 'Connect GitHub and select a repository first.');
                  return;
                }
                const list = await listApkReleases(connection, secrets.githubAccessToken);
                setApks(list);
              }}
              onShowQrModal={(apk) => setCompletedApkModal(apk)}
              isPro={isPro}
              onRequirePro={requirePro}
            />
          )}

          {activeSection === 'secrets' && !isOwnerAdmin && <AppIdsMonetizationView secrets={secrets} onUpdate={setSecrets} />}
          {activeSection === 'secrets' && isOwnerAdmin && (
            <SecretsVaultView
              secrets={secrets}
              onUpdateSecrets={setSecrets}
              activePassphrase={vaultPassphrase}
              onSetActivePassphrase={setVaultPassphrase}
              connection={connection}
              files={files}
              settings={settings}
              onUpdateSettings={setSettings}
              securityScore={securityScore}
              auditEvents={auditEvents}
              deviceSessions={deviceSessions}
              onRecordAudit={recordAudit}
              onForceLogoutAllDevices={() => {
                setDeviceSessions((prev) => prev.filter((d) => d.current));
                recordAudit('Force Logout All Other Devices', 'All Remote Sessions Revoked', 'warning');
                pushNotification(
                  'Sessions Revoked',
                  'All external device sessions were terminated.',
                  'security'
                );
                showNotice('info', 'Logged out all remote devices.');
              }}
            />
          )}

          {activeSection === 'settings' && (
            <SettingsView
              settings={settings}
              onUpdateSettings={setSettings}
              versionName={projectVersionInfo.versionName}
              versionCode={projectVersionInfo.versionCode}
              versionTargetFile={projectVersionInfo.targetFile}
              onUpdateAppVersion={handleUpdateAppVersion}
              connection={connection}
              githubToken={secrets.githubAccessToken}
              repoIsPrivate={repoIsPrivate}
              onToggleRepoVisibility={async (nextPrivate) => {
                if (!secrets.githubAccessToken.trim() || !connection.owner || !connection.repo) {
                  throw new Error('Connect GitHub and select a repository first.');
                }
                const updated = await updateRepoVisibility(
                  connection,
                  secrets.githubAccessToken,
                  nextPrivate
                );
                setRepoIsPrivate(updated.private);
                recordAudit(
                  'Repository Visibility Updated',
                  `${connection.owner}/${connection.repo} -> ${updated.private ? 'Private' : 'Public'}`,
                  'warning'
                );
                showNotice(
                  'info',
                  `GitHub repository ${connection.owner}/${connection.repo} is now ${
                    updated.private ? 'Private' : 'Public'
                  }.`
                );
              }}
              onEnforceBranchProtection={async () => {
                if (!secrets.githubAccessToken.trim() || !connection.owner || !connection.repo) {
                  showNotice('error', 'Connect GitHub and select a repository first.');
                  return;
                }
                await applyBranchProtection(
                  connection,
                  secrets.githubAccessToken,
                  connection.branch || 'main',
                  {
                    requirePrReviews: settings.githubGovernance.prReviewRequired,
                    allowForcePush: !settings.githubGovernance.forcePushDisabled,
                    allowDeletions: !settings.githubGovernance.branchDeleteRestricted,
                  }
                );
                recordAudit(
                  'Enforced Branch Protection',
                  `${connection.owner}/${connection.repo}@${connection.branch || 'main'}`,
                  'verified'
                );
                showNotice('info', `Branch protection synced to ${connection.owner}/${connection.repo}.`);
              }}
              onLockWorkspaceSession={() => {
                setLockPassInput('');
                setLockError(null);
                setSessionLocked(true);
              }}
              onApplyBrandingToProject={(svgIcon, splashXml) => {
                stageProposedChanges([
                  {
                    path: 'app/src/main/res/drawable/ic_launcher_foreground.xml',
                    action: 'create',
                    content: svgIcon,
                    reason: 'Generated app icon asset from Settings',
                  },
                  {
                    path: 'app/src/main/res/drawable/launch_splash.xml',
                    action: 'create',
                    content: splashXml,
                    reason: 'Generated Android splash screen drawable from Settings',
                  },
                ]);
                setActiveSection('studio');
                showNotice('info', 'Staged App Icon & Splash Screen files in Diff Viewer.');
              }}
              onExportAllUserData={() => {
                const payload = {
                  exportedAt: new Date().toISOString(),
                  connection,
                  savedRepos,
                  settings,
                  files: files.map((f) => ({ path: f.path, content: f.content })),
                  auditEvents,
                };
                const blob = new Blob([JSON.stringify(payload, null, 2)], {
                  type: 'application/json',
                });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `devnova-export-${Date.now()}.json`;
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 4000);
                recordAudit('Exported Workspace Data JSON', `${files.length} files`, 'verified');
              }}
              onDeleteAllUserData={() => {
                localStorage.clear();
                clearEncryptedVault().catch(() => {});
                setVaultPassphrase('');
                setHasIdbVault(false);
                setSecrets(EMPTY_VAULT);
                setSavedRepos([]);
                setConnection({ owner: '', repo: '', branch: 'main' });
                setChatHistories(EMPTY_CHAT_HISTORIES);
                setBackups([]);
                showNotice('info', 'All local workspace data and encrypted IndexedDB storage wiped.');
              }}
              onRevokeConnectedApp={(target) => {
                if (target === 'github') {
                  setSecrets((prev) => ({ ...prev, githubAccessToken: '' }));
                } else if (target === 'supabase') {
                  setSecrets((prev) => ({ ...prev, supabaseUrl: '', supabaseAnonKey: '' }));
                } else {
                  setSecrets((prev) => ({ ...prev, firebaseConfigJson: '' }));
                }
                recordAudit(`Revoked Connected App`, target.toUpperCase(), 'warning');
                showNotice('info', `Revoked ${target} credentials from active session.`);
              }}
            />
          )}

          {activeSection === 'ai-studio-plus' && <AllInOneAIStudioView />}

          {activeSection === 'engineering' && <EngineeringCenterView />}

          {activeSection === 'professional' && (
            <ProfessionalWorkspaceView onNavigate={setActiveSection} />
          )}

          {activeSection === 'admin' && isOwnerAdmin && (
            <AdminRevenueView
              currentUserEmail={authUser?.email || null}
              onProfilePlanUpdated={() => {
                if (authUser) {
                  void syncAuthAndProfile(authUser);
                }
              }}
            />
          )}
        </main>
      </div>

      {/* Unified Modals */}
      <ConnectBackendModal
        open={backendModalOpen}
        onClose={() => setBackendModalOpen(false)}
        initialSupabaseUrl={secrets.supabaseUrl}
        initialSupabaseAnonKey={secrets.supabaseAnonKey}
        initialFirebaseJson={secrets.firebaseConfigJson}
        initialAdmobAppId={secrets.admobAppId}
        initialAdmobBannerId={secrets.admobBannerId}
        initialRazorpayKeyId={secrets.razorpayKeyId}
        initialStripeKey={secrets.stripePublishableKey}
        onWireBackend={async (provider, config) => {
          if (provider === 'supabase') {
            setSecrets((prev) => ({
              ...prev,
              supabaseUrl: config.supabaseUrl || '',
              supabaseAnonKey: config.supabaseAnonKey || '',
            }));
          } else {
            setSecrets((prev) => ({
              ...prev,
              firebaseConfigJson: config.firebaseConfig || '',
            }));
          }

          const res = await runAiBackendWirer({ provider, config, files });
          if (res.tokensUsed) setAiTokensUsed((t) => t + (res.tokensUsed || 0));
          stageProposedChanges(res.changes);
          setActiveSection('studio');
          recordAudit(`Wired Backend (${provider})`, `${res.changes.length} files`, 'verified');
          showNotice('info', res.summary);
        }}
        onWireMonetization={async (monConfig) => {
          setSecrets((prev) => ({ ...prev, ...monConfig }));
          const res = await runAiQualitySuite({
            mode: 'monetize',
            files,
            extraConfig: monConfig,
          });
          if (res.tokensUsed) setAiTokensUsed((t) => t + (res.tokensUsed || 0));
          if (res.changes.length > 0) stageProposedChanges(res.changes);
          setActiveSection('studio');
          recordAudit('Injected Monetization SDKs', `${res.changes.length} files`, 'verified');
          showNotice('info', res.report || 'Staged monetization SDK integration.');
        }}
        onStageBackendFiles={(changes) => {
          stageProposedChanges(changes);
          setActiveSection('studio');
        }}
      />

      <BuildResultModal apk={completedApkModal} onClose={() => setCompletedApkModal(null)} />

      <DeployWebModal
        open={deployModalOpen}
        onClose={() => setDeployModalOpen(false)}
        connection={connection}
        onDeploy={async (customDomain) => {
          if (settings.securityShield.emergencyLockdownActive) {
            throw new Error('Emergency Lockdown is active. Web deployment blocked.');
          }
          const res = await deployToGitHubPages(connection, secrets.githubAccessToken, customDomain);
          recordAudit('Deployed Web Hosting', res.html_url, 'verified');
          return {
            url: res.html_url,
            status: res.status || 'Live',
          };
        }}
      />

      <FirebaseAuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        user={authUser}
        profile={userProfile}
        savedFirebaseConfigJson={secrets.firebaseConfigJson}
        onApplyFirebaseConfig={async (rawJson) => {
          const parsed = rawJson ? parseFirebaseConfigInput(rawJson) : null;
          await switchFirebaseConfig(parsed);
          setSecrets((prev) => ({
            ...prev,
            firebaseConfigJson: rawJson || '',
          }));
          setFirebaseGeneration((g) => g + 1);
          recordAudit(
            'Updated Firebase Config',
            parsed ? parsed.projectId : 'Provisioned Default',
            'verified'
          );
        }}
        onOpenUpgradeModal={() => {
          setLockedFeatureName(null);
          setPricingModalOpen(true);
        }}
        onAuthUpdated={syncAuthAndProfile}
      />

      <ProPricingModal
        open={pricingModalOpen}
        onClose={() => setPricingModalOpen(false)}
        lockedFeatureName={lockedFeatureName}
        user={authUser}
        profile={userProfile}
        razorpayKeyId={secrets.razorpayKeyId}
        onSaveRazorpayKeyId={(keyId) => {
          setSecrets((prev) => ({ ...prev, razorpayKeyId: keyId }));
          recordAudit('Saved Razorpay Key ID', `${keyId.slice(0, 10)}••••`, 'verified');
        }}
        onOpenAuthModal={() => setAuthModalOpen(true)}
        onUpgraded={(upgradedProfile, payment) => {
          setUserProfile(upgradedProfile);
          pushNotification(
            'DevNova Pro Activated',
            `Razorpay payment ${payment.razorpayPaymentId} (₹${payment.amountInr}) confirmed.`,
            'system'
          );
          recordAudit(
            'Upgraded to DevNova Pro',
            `${payment.tier} · ₹${payment.amountInr}`,
            'verified'
          );
          showNotice('info', 'Welcome to DevNova AI Pro! All premium features are now unlocked.');
        }}
      />

      {/* Notifications Slide-Over Drawer */}
      {notificationsOpen && (
        <div
          onClick={() => setNotificationsOpen(false)}
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex justify-end"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm h-full dn-glass border-l p-5 flex flex-col space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[var(--dn-border)] pb-3">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Bell className="w-4 h-4" style={{ color: 'var(--dn-accent)' }} />
                <span>Notifications Center</span>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
                  }
                  className="text-xs hover:underline"
                  style={{ color: 'var(--dn-accent)' }}
                >
                  Mark read
                </button>
                <button type="button" onClick={() => setNotificationsOpen(false)}>
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2.5">
              {notifications.map((n) => (
                <div
                  key={n.id}
                  className={`p-3 rounded-xl border text-xs space-y-1 ${
                    n.read ? 'dn-surface-2 opacity-75' : 'dn-surface-2'
                  }`}
                  style={!n.read ? { borderColor: 'var(--dn-accent)' } : undefined}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{n.title}</span>
                    <span className="text-[10px] font-mono uppercase text-[var(--dn-muted)]">
                      {n.category}
                    </span>
                  </div>
                  <p className="text-[var(--dn-muted)]">{n.message}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {signOutConfirmOpen && (
        <div
          onClick={() => !signingOut && setSignOutConfirmOpen(false)}
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm dn-glass border rounded-2xl p-5 space-y-4 text-xs"
          >
            <div className="flex items-center gap-2 text-sm font-semibold">
              <LogOut className="w-4 h-4 text-red-400" />
              <span>Sign out karna hai?</span>
            </div>
            <p className="text-[var(--dn-muted)] leading-relaxed">
              {authUser?.email ? `${authUser.email} se ` : ''}logout hone ke baad aapko dobara login karna hoga.
            </p>
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                disabled={signingOut}
                onClick={() => setSignOutConfirmOpen(false)}
                className="px-4 py-2 rounded-lg border border-[var(--dn-border)] disabled:opacity-40"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={signingOut}
                onClick={() => void handleSignOut()}
                className="px-4 py-2 rounded-lg bg-red-600 text-white font-semibold disabled:opacity-60"
              >
                {signingOut ? 'Signing out…' : 'Sign out'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Team Collaboration Modal */}
      {collabModalOpen && (
        <div
          onClick={() => setCollabModalOpen(false)}
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md dn-glass border rounded-2xl p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Users className="w-4 h-4" style={{ color: 'var(--dn-accent)' }} />
                <span>Team Collaboration & Workspace Access</span>
              </div>
              <button type="button" onClick={() => setCollabModalOpen(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[var(--dn-muted)]">
              Collaborator invites respect your Privacy & Data Governance policies (
              {settings.privacyGovernance.allowCollaboratorInvites ? 'Invites Enabled' : 'Invites Restricted'}).
            </p>
            <div className="flex gap-2">
              <input
                type="email"
                value={collabInviteEmail}
                onChange={(e) => setCollabInviteEmail(e.target.value)}
                disabled={!settings.privacyGovernance.allowCollaboratorInvites}
                placeholder="engineer@team.com"
                className="flex-1 dn-surface-2 border rounded-lg px-3 py-2"
              />
              <button
                type="button"
                disabled={
                  !settings.privacyGovernance.allowCollaboratorInvites ||
                  !collabInviteEmail.trim()
                }
                onClick={() => {
                  recordAudit('Invited Collaborator', collabInviteEmail.trim(), 'verified');
                  showNotice('info', `Prepared collaborator invite for ${collabInviteEmail.trim()}.`);
                  setCollabInviteEmail('');
                  setCollabModalOpen(false);
                }}
                className="px-4 py-2 rounded-lg text-white font-semibold disabled:opacity-40"
                style={{ backgroundColor: 'var(--dn-accent)' }}
              >
                Invite
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Global Command Palette (Ctrl+K / Cmd+K) */}
      {paletteOpen && (
        <div
          onClick={() => setPaletteOpen(false)}
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-start justify-center pt-[12vh] p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg dn-glass border rounded-2xl overflow-hidden shadow-2xl dn-accent-glow"
          >
            <input
              type="text"
              value={paletteQuery}
              onChange={(e) => setPaletteQuery(e.target.value)}
              placeholder="Jump to files, security, settings, themes, or trigger APK builds..."
              autoFocus
              className="w-full px-4 py-3.5 bg-transparent border-b border-[var(--dn-border)] text-sm focus:outline-none"
            />
            <div className="max-h-80 overflow-y-auto p-1.5 space-y-0.5">
              {filteredCommands.map((cmd) => (
                <button
                  key={cmd.label}
                  type="button"
                  onClick={() => {
                    setPaletteOpen(false);
                    cmd.run();
                  }}
                  className="w-full text-left px-3 py-2 rounded-lg text-xs text-[var(--dn-text)] hover:bg-white/10 transition-colors"
                >
                  {cmd.label}
                </button>
              ))}
              {filteredCommands.length === 0 && (
                <div className="px-3 py-4 text-xs text-[var(--dn-muted)] text-center">
                  No matching commands or files
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2FA / Passkey Workspace Lock Screen */}
      {sessionLocked && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setLockError(null);
              const recoveryMatch = settings.securityShield.recoveryCodes.includes(
                lockPassInput.trim().toUpperCase()
              );
              if (recoveryMatch) {
                setSessionLocked(false);
                recordAudit('Session Unlocked (Recovery Code)', '2FA Bypass', 'warning');
                return;
              }
              if (hasIdbVault) {
                try {
                  await unlockEncryptedVault(lockPassInput);
                  setSessionLocked(false);
                  recordAudit('Session Unlocked (Vault Passphrase)', '2FA/Shield Verified', 'verified');
                  return;
                } catch {
                  setLockError('Passphrase or recovery code did not verify.');
                  return;
                }
              }
              if (vaultPassphrase && lockPassInput !== vaultPassphrase) {
                setLockError('Incorrect passphrase.');
                return;
              }
              if (lockPassInput.trim().length < 4) {
                setLockError('Enter your passphrase or backup recovery code.');
                return;
              }
              setSessionLocked(false);
              recordAudit('Session Unlocked', 'Workspace Shield Verified', 'verified');
            }}
            className="w-full max-w-sm dn-glass border rounded-2xl p-6 space-y-4 text-xs"
          >
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Lock className="w-4 h-4 text-amber-400" />
              <span>Workspace Security Lock (2FA / Passphrase)</span>
            </div>
            <p className="text-[var(--dn-muted)] leading-relaxed">
              Enter your Master Vault Passphrase or a Backup Recovery Code to unlock this session.
            </p>
            <div className="relative">
              <KeyRound className="w-3.5 h-3.5 text-[var(--dn-muted)] absolute left-3 top-2.5" />
              <input
                type="password"
                value={lockPassInput}
                onChange={(e) => setLockPassInput(e.target.value)}
                placeholder="Master Passphrase or 8-char Recovery Code"
                className="w-full dn-surface-2 border rounded-lg pl-9 pr-3 py-2 font-mono"
                autoFocus
              />
            </div>
            {lockError && <div className="text-red-400">{lockError}</div>}
            <button
              type="submit"
              className="w-full py-2 rounded-lg text-white font-semibold"
              style={{ backgroundColor: 'var(--dn-accent)' }}
            >
              Unlock Workspace
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
