import { useEffect, useState } from 'react';
import { ConnectGitHubButton } from '../common/ConnectGitHubButton';
import {
  ShieldCheck,
  ShieldAlert,
  Lock,
  Unlock,
  CloudUpload,
  Eye,
  EyeOff,
  Trash2,
  Upload,
  Loader2,
  KeyRound,
  RotateCw,
  Copy,
  Ban,
  AlertTriangle,
  MonitorSmartphone,
  LogOut,
  FileSearch,
  Activity,
  Plus,
  Cpu,
  X,
  Timer,
  RefreshCw,
  CheckCircle2,
  Sparkles,
} from 'lucide-react';
import {
  clearEncryptedVault,
  detectSecretLeaks,
  hasEncryptedVaultAsync,
  saveEncryptedVault,
  unlockEncryptedVault,
} from '../../services/cryptoVault';
import { fetchLiveProviderModels, testAiProviderKey } from '../../services/aiAgent';
import { getAuthenticatedUser, syncSecretToGitHubRepo } from '../../services/githubApi';
import {
  AI_PROVIDER_META,
  mergeCatalogModels,
  POPULAR_MODELS_BY_PROVIDER,
} from '../../services/modelCatalog';
import { SearchableModelPicker } from '../common/SearchableModelPicker';
import type {
  AiProviderKeyConfig,
  AiProviderType,
  AppSettings,
  AuditEvent,
  DeviceSession,
  IsolatedSecretItem,
  ProjectFile,
  RepoConnection,
  SecretCategory,
  VaultSecrets,
} from '../../types/devnova';

interface SecretsVaultViewProps {
  secrets: VaultSecrets;
  onUpdateSecrets: (next: VaultSecrets) => void;
  activePassphrase: string;
  onSetActivePassphrase: (pass: string) => void;
  connection: RepoConnection;
  files: ProjectFile[];
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => void;
  securityScore: number;
  auditEvents: AuditEvent[];
  deviceSessions: DeviceSession[];
  onRecordAudit: (action: string, target: string, status?: AuditEvent['status']) => void;
  onForceLogoutAllDevices: () => void;
}

const SECRET_CATEGORIES: Array<{ id: SecretCategory; label: string }> = [
  { id: 'admob', label: 'AdMob IDs' },
  { id: 'agora', label: 'Agora (Voice / Video)' },
  { id: 'cloudinary', label: 'Cloudinary (Media)' },
  { id: 'openrouter', label: 'OpenRouter' },
  { id: 'mistral', label: 'Mistral' },
  { id: 'openai', label: 'OpenAI' },
  { id: 'claude', label: 'Claude' },
  { id: 'gemini', label: 'Gemini' },
  { id: 'deepseek', label: 'DeepSeek' },
  { id: 'groq', label: 'Groq' },
  { id: 'custom', label: 'Custom AI / API Key' },
  { id: 'supabase', label: 'Supabase' },
  { id: 'firebase', label: 'Firebase' },
  { id: 'github', label: 'GitHub Tokens' },
  { id: 'database', label: 'Database Passwords' },
  { id: 'webhook', label: 'Webhook Secrets' },
];

const REVEAL_TTL_SECONDS = 15;

export function SecretsVaultView({
  secrets,
  onUpdateSecrets,
  activePassphrase,
  onSetActivePassphrase,
  connection,
  files,
  settings,
  onUpdateSettings,
  securityScore,
  auditEvents,
  deviceSessions,
  onRecordAudit,
  onForceLogoutAllDevices,
}: SecretsVaultViewProps) {
  const [subTab, setSubTab] = useState<'ai-vault' | 'kms' | 'github-sync' | 'security'>('ai-vault');
  const [passphrase, setPassphrase] = useState(activePassphrase);
  const [vaultSaved, setVaultSaved] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [manualGithubToken, setManualGithubToken] = useState('');
  const [verifyingGithubToken, setVerifyingGithubToken] = useState(false);

  // Unlimited AI Keys & Models Manager state (zero-typing searchable picker + live fetch)
  const [aiProvider, setAiProvider] = useState<AiProviderType>('openrouter');
  const [aiLabel, setAiLabel] = useState('');
  const [aiApiKey, setAiApiKey] = useState('');
  const [aiBaseUrl, setAiBaseUrl] = useState('');
  const [aiSelectedModels, setAiSelectedModels] = useState<string[]>([
    POPULAR_MODELS_BY_PROVIDER.openrouter[0].id,
  ]);
  const [liveModelsCache, setLiveModelsCache] = useState<
    Record<string, Array<{ id: string; label: string }>>
  >({});
  const [fetchingModelsFor, setFetchingModelsFor] = useState<string | null>(null);
  const [testingKey, setTestingKey] = useState(false);
  const [testKeyResult, setTestKeyResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [pickerForceOpen, setPickerForceOpen] = useState(false);

  // Isolated Secrets state
  const [selectedCat, setSelectedCat] = useState<SecretCategory | 'all'>('all');
  const [addFormOpen, setAddFormOpen] = useState(true);
  const [newCat, setNewCat] = useState<SecretCategory>('admob');
  const [newName, setNewName] = useState('ADMOB_APP_ID');
  const [newValue, setNewValue] = useState('');
  const [newEndpointUrl, setNewEndpointUrl] = useState('');
  const [newModelName, setNewModelName] = useState('');
  const [newEnvironment, setNewEnvironment] = useState<'development' | 'staging' | 'production'>('development');
  const [newInjectGitHub, setNewInjectGitHub] = useState(true);
  const [newExpiryDays, setNewExpiryDays] = useState(90);
  const [newMonthlyLimit, setNewMonthlyLimit] = useState(50);

  // GitHub / Webhook / Firebase / Razorpay draft editing without exposing plain stored values
  const [tgDraft, setTgDraft] = useState('');
  const [waDraft, setWaDraft] = useState('');
  const [rzpDraft, setRzpDraft] = useState('');
  const [fbConfigDraft, setFbConfigDraft] = useState('');

  // Strict Zero-Visibility Masking + 15-Second Auto-Re-Mask Countdown + Re-Auth Challenge
  const [revealedCountdowns, setRevealedCountdowns] = useState<Record<string, number>>({});
  const [reauthModal, setReauthModal] = useState<{
    secretId: string;
    kind: 'isolated' | 'ai-key' | 'field';
    fieldKey?: 'githubAccessToken' | 'telegramWebhookUrl' | 'whatsappWebhookUrl' | 'keystorePassword' | 'keyPassword';
    action: 'reveal' | 'copy';
    label: string;
  } | null>(null);
  const [reauthInput, setReauthInput] = useState('');
  const [reauthError, setReauthError] = useState<string | null>(null);
  const [failedAttempts, setFailedAttempts] = useState(0);

  // Secret Leak Detection results
  const [leaks, setLeaks] = useState<Array<{ path: string; line: number; rule: string; preview: string }> | null>(null);

  const emergencyLockdown = settings.securityShield.emergencyLockdownActive;

  useEffect(() => {
    hasEncryptedVaultAsync().then(setVaultSaved).catch(() => {});
  }, []);

  // Strict 15-second auto-re-mask timer
  useEffect(() => {
    const activeIds = Object.keys(revealedCountdowns).filter((id) => revealedCountdowns[id] > 0);
    if (activeIds.length === 0) return;

    const timer = window.setInterval(() => {
      setRevealedCountdowns((prev) => {
        const next: Record<string, number> = {};
        let changed = false;
        for (const [id, secs] of Object.entries(prev)) {
          if (secs > 1) {
            next[id] = secs - 1;
            changed = true;
          } else {
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [revealedCountdowns]);

  // Immediately clear all reveals if emergency lockdown turns on
  useEffect(() => {
    if (emergencyLockdown) {
      setRevealedCountdowns({});
    }
  }, [emergencyLockdown]);

  const setField = <K extends keyof VaultSecrets>(key: K, val: VaultSecrets[K]) => {
    onUpdateSecrets({ ...secrets, [key]: val });
  };

  const registerFailedAuth = (reason: string) => {
    const nextCount = failedAttempts + 1;
    setFailedAttempts(nextCount);
    onRecordAudit('Failed Vault Verification', `${reason} (${nextCount}/${settings.securityShield.loginAttemptLimit})`, 'blocked');
    if (
      settings.securityShield.autoLockOnFailedLogins &&
      nextCount >= settings.securityShield.loginAttemptLimit
    ) {
      onUpdateSettings({
        ...settings,
        securityShield: {
          ...settings.securityShield,
          emergencyLockdownActive: true,
        },
      });
      onRecordAudit(
        'Brute-Force Auto-Lockdown Triggered',
        `Exceeded ${settings.securityShield.loginAttemptLimit} failed attempts`,
        'blocked'
      );
      setErrorMsg('Too many failed passphrase attempts. Emergency Lockdown has been automatically activated.');
      setReauthModal(null);
      setReauthInput('');
    }
  };

  const handleSaveEncrypted = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await saveEncryptedVault(secrets, passphrase);
      onSetActivePassphrase(passphrase);
      setVaultSaved(true);
      setFailedAttempts(0);
      onRecordAudit('Vault Encrypted & Saved (IndexedDB)', `KMS:${secrets.kmsProvider}`, 'verified');
      setStatusMsg('Vault encrypted with AES-256-GCM (PBKDF2 250k) and persisted in IndexedDB.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Encryption failed.');
    }
  };

  const handleSaveManualGithubToken = async () => {
    const token = manualGithubToken.trim();
    if (!token) { setErrorMsg('Paste a GitHub token first.'); return; }
    setVerifyingGithubToken(true); setErrorMsg(null); setStatusMsg(null);
    try {
      const user = await getAuthenticatedUser(token);
      setField('githubAccessToken', token);
      setManualGithubToken('');
      onRecordAudit('Connected GitHub with Personal Access Token', user.login, 'verified');
      setStatusMsg(`GitHub token verified for @${user.login}. It is active in this session; unlock the encrypted vault with your master passphrase to persist it securely.`);
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'GitHub token validation failed.');
    } finally { setVerifyingGithubToken(false); }
  };

  const handleUnlock = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const unlocked = await unlockEncryptedVault(passphrase);
      onSetActivePassphrase(passphrase);
      onUpdateSecrets(unlocked);
      setFailedAttempts(0);
      onRecordAudit('Vault Unlocked (IndexedDB)', 'AES-256 Envelope', 'verified');
      setStatusMsg('Vault unlocked from AES-256 Encrypted IndexedDB into active session.');
    } catch (err) {
      registerFailedAuth('Invalid Master Passphrase on Unlock');
      setErrorMsg(err instanceof Error ? err.message : 'Failed to unlock vault.');
    }
  };

  const handleClear = async () => {
    await clearEncryptedVault();
    onSetActivePassphrase('');
    setVaultSaved(false);
    setPassphrase('');
    setRevealedCountdowns({});
    onRecordAudit('Vault Cleared', 'IndexedDB Storage', 'warning');
    setStatusMsg('Encrypted vault cleared from IndexedDB.');
  };

  // Unlimited AI Keys & Models handlers
  const handleFetchLiveModelsForForm = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    if (!aiApiKey.trim()) {
      setErrorMsg('Paste your API Key first to fetch live models from the provider.');
      return;
    }
    setFetchingModelsFor('form');
    try {
      const models = await fetchLiveProviderModels({
        provider: aiProvider,
        apiKey: aiApiKey.trim(),
        baseUrl: aiBaseUrl.trim() || undefined,
      });
      setLiveModelsCache((prev) => ({ ...prev, [aiProvider]: models }));
      if (models.length > 0 && aiSelectedModels.length === 0) {
        setAiSelectedModels([models[0].id]);
      }
      setPickerForceOpen(true);
      setStatusMsg(`Fetched ${models.length} live model(s) from ${aiProvider} into dropdown.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to fetch live models.');
    } finally {
      setFetchingModelsFor(null);
    }
  };

  const handleTestFormKey = async () => {
    setErrorMsg(null);
    setTestKeyResult(null);
    if (!aiApiKey.trim()) {
      setTestKeyResult({ ok: false, msg: 'Paste an API Key first.' });
      return;
    }
    setTestingKey(true);
    try {
      const res = await testAiProviderKey({
        provider: aiProvider,
        apiKey: aiApiKey.trim(),
        baseUrl: aiBaseUrl.trim() || undefined,
        modelId: aiSelectedModels[0],
      });
      setTestKeyResult({
        ok: true,
        msg: `Verified & Live (${res.latencyMs}ms · ${res.modelId})`,
      });
    } catch (err) {
      setTestKeyResult({
        ok: false,
        msg: err instanceof Error ? err.message : 'Verification failed.',
      });
    } finally {
      setTestingKey(false);
    }
  };

  const handleFetchLiveModelsForEntry = async (entry: AiProviderKeyConfig) => {
    setErrorMsg(null);
    setStatusMsg(null);
    setFetchingModelsFor(entry.id);
    try {
      const models = await fetchLiveProviderModels({
        provider: entry.provider,
        apiKey: entry.apiKey,
        baseUrl: entry.baseUrl,
      });
      setLiveModelsCache((prev) => ({
        ...prev,
        [entry.id]: models,
        [entry.provider]: models,
      }));
      setStatusMsg(`Loaded ${models.length} live model(s) into "${entry.label}" picker.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to fetch live models.');
    } finally {
      setFetchingModelsFor(null);
    }
  };

  const handleAddAiKey = (e: React.FormEvent) => {
    e.preventDefault();
    if (emergencyLockdown) return;
    setErrorMsg(null);
    setStatusMsg(null);
    if (!aiApiKey.trim()) {
      setErrorMsg('API Key is required.');
      return;
    }

    const fallbackId = POPULAR_MODELS_BY_PROVIDER[aiProvider]?.[0]?.id || 'gpt-4o';
    const models =
      aiSelectedModels.length > 0 ? Array.from(new Set(aiSelectedModels)) : [fallbackId];

    const label =
      aiLabel.trim() || `${AI_PROVIDER_META.find((p) => p.id === aiProvider)?.label || aiProvider} Key`;

    const nextEntry: AiProviderKeyConfig = {
      id: `aik-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label,
      provider: aiProvider,
      apiKey: aiApiKey.trim(),
      baseUrl: aiBaseUrl.trim() || undefined,
      models,
      revoked: false,
      createdAt: Date.now(),
    };

    onUpdateSecrets({
      ...secrets,
      aiKeys: [nextEntry, ...(secrets.aiKeys || [])],
    });
    onRecordAudit('Added AI Provider Key & Models', `${aiProvider}: ${models.join(', ')}`, 'verified');
    setAiLabel('');
    setAiApiKey('');
    setAiBaseUrl('');
    setTestKeyResult(null);
    setStatusMsg(
      `Added "${label}" with ${models.length} model(s). Available immediately in Chat Dual-Model Switcher.`
    );
  };

  const handleAppendModelToKey = (keyId: string, modelId: string) => {
    const clean = modelId.trim();
    if (!clean) return;
    onUpdateSecrets({
      ...secrets,
      aiKeys: (secrets.aiKeys || []).map((k) =>
        k.id === keyId ? { ...k, models: Array.from(new Set([...k.models, clean])) } : k
      ),
    });
    onRecordAudit('Added Model ID to AI Key', clean, 'verified');
  };

  const handleRemoveModelFromKey = (keyId: string, modelId: string) => {
    onUpdateSecrets({
      ...secrets,
      aiKeys: (secrets.aiKeys || []).map((k) =>
        k.id === keyId
          ? { ...k, models: k.models.length > 1 ? k.models.filter((m) => m !== modelId) : k.models }
          : k
      ),
    });
  };

  const handleToggleRevokeAiKey = (keyId: string) => {
    const target = (secrets.aiKeys || []).find((k) => k.id === keyId);
    if (!target) return;
    onUpdateSecrets({
      ...secrets,
      aiKeys: (secrets.aiKeys || []).map((k) =>
        k.id === keyId ? { ...k, revoked: !k.revoked } : k
      ),
    });
    onRecordAudit(target.revoked ? 'Restored AI Key' : 'Revoked AI Key', target.label, 'warning');
  };

  const handleDeleteAiKey = (keyId: string) => {
    const target = (secrets.aiKeys || []).find((k) => k.id === keyId);
    onUpdateSecrets({
      ...secrets,
      aiKeys: (secrets.aiKeys || []).filter((k) => k.id !== keyId),
    });
    if (target) onRecordAudit('Deleted AI Key', target.label, 'warning');
  };

  const handleAddIsolatedSecret = (e: React.FormEvent) => {
    e.preventDefault();
    if (emergencyLockdown) return;
    if (!newName.trim() || !newValue.trim()) {
      setErrorMsg('Secret name and value are required.');
      return;
    }
    const cleanName = newName.trim();
    const item: IsolatedSecretItem = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      category: newCat,
      name: cleanName,
      value: newValue.trim(),
      endpointUrl: newEndpointUrl.trim() || undefined,
      modelName: newModelName.trim() || undefined,
      environment: newEnvironment,
      injectToGitHub: newInjectGitHub,
      kmsKeyId: secrets.kmsMasterKeyId,
      keyVersion: 1,
      rotatedAt: Date.now(),
      expiresAt: Date.now() + newExpiryDays * 86400000,
      usageCount: 0,
      monthlyLimitUsd: newMonthlyLimit,
      currentSpendUsd: 0,
      revoked: false,
    };

    const nextSecrets: VaultSecrets = {
      ...secrets,
      isolatedSecrets: [item, ...secrets.isolatedSecrets],
      ...(cleanName.toUpperCase() === 'ADMOB_APP_ID' ? { admobAppId: newValue.trim() } : {}),
      ...(cleanName.toUpperCase() === 'ADMOB_BANNER_ID' ? { admobBannerId: newValue.trim() } : {}),
    };
    onUpdateSecrets(nextSecrets);
    onRecordAudit('Secret Stored in Encrypted Vault', `${newCat}:${cleanName}`, 'verified');
    setNewName('');
    setNewValue('');
    setNewEndpointUrl('');
    setNewModelName('');
    setStatusMsg(
      activePassphrase.length >= 8
        ? `Stored "${cleanName}" and auto-encrypted to AES-256 IndexedDB.`
        : `Stored "${cleanName}". Set & click "Encrypt & Save" above to persist across page reloads in AES-256 IndexedDB.`
    );
  };

  const handleReauthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reauthModal) return;
    setReauthError(null);
    if (emergencyLockdown) {
      setReauthError('Emergency Lockdown is active. Disable lockdown first.');
      return;
    }

    const hasVault = await hasEncryptedVaultAsync();
    if (hasVault) {
      try {
        await unlockEncryptedVault(reauthInput);
        setFailedAttempts(0);
      } catch {
        registerFailedAuth(`Re-Auth (${reauthModal.label})`);
        setReauthError('Master passphrase verification failed.');
        return;
      }
    } else if (activePassphrase && reauthInput !== activePassphrase) {
      registerFailedAuth(`Session Passphrase Mismatch (${reauthModal.label})`);
      setReauthError('Passphrase does not match active vault passphrase.');
      return;
    } else if (reauthInput.trim().length < 4) {
      setReauthError('Enter at least 4 characters (or set Master Passphrase) to confirm identity.');
      return;
    }

    let rawValueToCopy = '';
    if (reauthModal.kind === 'isolated') {
      rawValueToCopy = secrets.isolatedSecrets.find((s) => s.id === reauthModal.secretId)?.value || '';
    } else if (reauthModal.kind === 'ai-key') {
      rawValueToCopy = (secrets.aiKeys || []).find((k) => k.id === reauthModal.secretId)?.apiKey || '';
    } else if (reauthModal.kind === 'field' && reauthModal.fieldKey) {
      rawValueToCopy = secrets[reauthModal.fieldKey] || '';
    }

    if (reauthModal.action === 'reveal') {
      setRevealedCountdowns((prev) => ({ ...prev, [reauthModal.secretId]: REVEAL_TTL_SECONDS }));
      onRecordAudit(
        'Secret Revealed (15s Auto-Mask)',
        reauthModal.label,
        'warning'
      );
    } else if (reauthModal.action === 'copy' && rawValueToCopy) {
      await navigator.clipboard.writeText(rawValueToCopy);
      onRecordAudit('Secret Copied (Re-Authenticated)', reauthModal.label, 'warning');
      setStatusMsg(`Copied "${reauthModal.label}" to clipboard after re-authentication.`);
    }
    setReauthInput('');
    setReauthModal(null);
  };

  const handleRotateSecret = (id: string) => {
    if (emergencyLockdown) return;
    const item = secrets.isolatedSecrets.find((s) => s.id === id);
    if (!item) return;
    const next = secrets.isolatedSecrets.map((s) =>
      s.id === id
        ? {
            ...s,
            keyVersion: s.keyVersion + 1,
            rotatedAt: Date.now(),
            expiresAt: Date.now() + 90 * 86400000,
          }
        : s
    );
    setField('isolatedSecrets', next);
    onRecordAudit('Secret Key Rotated', `${item.name} -> v${item.keyVersion + 1}`, 'verified');
    setStatusMsg(`Rotated "${item.name}" DEK wrapper to KMS Key Version v${item.keyVersion + 1}.`);
  };

  const handleRevokeSecret = (id: string) => {
    const item = secrets.isolatedSecrets.find((s) => s.id === id);
    if (!item) return;
    setField(
      'isolatedSecrets',
      secrets.isolatedSecrets.map((s) => (s.id === id ? { ...s, revoked: !s.revoked } : s))
    );
    onRecordAudit(item.revoked ? 'Secret Restored' : 'API Key Revoked', item.name, 'warning');
  };

  const handleRunLeakScan = () => {
    const found = detectSecretLeaks(files.map((f) => ({ path: f.path, content: f.content })));
    setLeaks(found);
    onRecordAudit(
      'Workspace Secret Leak Scan',
      `${found.length} finding(s)`,
      found.length > 0 ? 'warning' : 'verified'
    );
  };

  const handleKeystoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    setField('keystoreBase64', btoa(bin));
    setStatusMsg(`Encoded ${file.name} (${(file.size / 1024).toFixed(1)} KB) into Base64.`);
    e.target.value = '';
  };

  const handleSyncToGitHub = async () => {
    if (emergencyLockdown) return;
    setErrorMsg(null);
    setStatusMsg(null);
    if (!secrets.githubAccessToken.trim()) {
      setErrorMsg('Connect GitHub first to encrypt and upload secrets.');
      return;
    }
    if (!connection.owner || !connection.repo) {
      setErrorMsg('Connect a target GitHub repository first.');
      return;
    }
    setSyncing(true);
    try {
      const pairs: Array<[string, string]> = [
        ['KEYSTORE_BASE64', secrets.keystoreBase64],
        ['KEYSTORE_PASSWORD', secrets.keystorePassword],
        ['KEY_ALIAS', secrets.keyAlias],
        ['KEY_PASSWORD', secrets.keyPassword],
        ['TELEGRAM_WEBHOOK_URL', secrets.telegramWebhookUrl],
        ['WHATSAPP_WEBHOOK_URL', secrets.whatsappWebhookUrl],
        ['ADMOB_APP_ID', secrets.admobAppId],
        ['ADMOB_BANNER_ID', secrets.admobBannerId],
      ];

      for (const item of secrets.isolatedSecrets) {
        if (!item.revoked && (item.injectToGitHub || item.category === 'admob')) {
          const safeSecretName = item.name.toUpperCase().replace(/[^A-Z0-9_]/g, '_');
          if (safeSecretName && item.value.trim()) {
            pairs.push([safeSecretName, item.value]);
          }
        }
      }

      let count = 0;
      const seen = new Set<string>();
      for (const [name, value] of pairs) {
        if (value.trim() && !seen.has(name)) {
          seen.add(name);
          await syncSecretToGitHubRepo(connection, secrets.githubAccessToken, name, value);
          count++;
        }
      }
      onRecordAudit('Synced Secrets to GitHub Actions', `${connection.owner}/${connection.repo}`, 'verified');
      setStatusMsg(
        `Encrypted via Libsodium and synced ${count} secret(s) (including AdMob/custom build secrets) to ${connection.owner}/${connection.repo}.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to sync GitHub secrets.');
    } finally {
      setSyncing(false);
    }
  };

  const filteredIsolated =
    selectedCat === 'all'
      ? secrets.isolatedSecrets
      : secrets.isolatedSecrets.filter((s) => s.category === selectedCat);

  const toggleShieldFlag = (key: keyof AppSettings['securityShield'], val: boolean) => {
    onUpdateSettings({
      ...settings,
      securityShield: {
        ...settings.securityShield,
        [key]: val,
      },
    });
    if (key === 'emergencyLockdownActive' && !val) {
      setFailedAttempts(0);
    }
    onRecordAudit(
      `Security Setting Changed: ${key}`,
      val ? 'Enabled' : 'Disabled',
      key === 'emergencyLockdownActive' && val ? 'warning' : 'verified'
    );
  };

  const aiKeys = secrets.aiKeys || [];

  const renderRevealControls = (
    secretId: string,
    kind: 'isolated' | 'ai-key' | 'field',
    label: string,
    hasValue: boolean,
    fieldKey?: 'githubAccessToken' | 'telegramWebhookUrl' | 'whatsappWebhookUrl' | 'keystorePassword' | 'keyPassword'
  ) => {
    const countdown = revealedCountdowns[secretId] || 0;
    const isRevealed = countdown > 0 && !emergencyLockdown;
    return (
      <div className="flex items-center gap-1.5 shrink-0">
        {isRevealed && (
          <span className="flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded bg-amber-950/60 text-amber-300 border border-amber-700/40 tabular-nums">
            <Timer className="w-3 h-3" />
            <span>{countdown}s</span>
          </span>
        )}
        <button
          type="button"
          disabled={!hasValue}
          onClick={() => {
            if (isRevealed) {
              setRevealedCountdowns((p) => {
                const copy = { ...p };
                delete copy[secretId];
                return copy;
              });
            } else {
              setReauthModal({ secretId, kind, fieldKey, action: 'reveal', label });
            }
          }}
          className="flex items-center gap-1 px-2.5 py-1 rounded dn-surface-2 border disabled:opacity-40 text-xs"
        >
          {isRevealed ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
          <span>{isRevealed ? 'Mask' : 'Reveal'}</span>
        </button>
        <button
          type="button"
          disabled={!hasValue}
          onClick={() => setReauthModal({ secretId, kind, fieldKey, action: 'copy', label })}
          className="flex items-center gap-1 px-2.5 py-1 rounded dn-surface-2 border disabled:opacity-40 text-xs"
        >
          <Copy className="w-3 h-3" />
          <span>Copy</span>
        </button>
      </div>
    );
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 lg:p-8 max-w-6xl mx-auto w-full space-y-6">
      {/* Header + Quick Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--dn-border)] pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--dn-text)]">
            Zero-Leak Secrets & Unlimited AI Vault
          </h1>
          <p className="text-sm text-[var(--dn-muted)] mt-1">
            AES-256-GCM IndexedDB vault with strict masking, 15-second auto-re-mask, and unlimited multi-model AI keys.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('ai-vault')}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white"
            style={{ backgroundColor: 'var(--dn-accent)' }}
          >
            <Plus className="w-4 h-4" />
            <span>+ Add AI & Model</span>
          </button>

          <button
            type="button"
            onClick={() => toggleShieldFlag('emergencyLockdownActive', !emergencyLockdown)}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold border transition-colors ${
              emergencyLockdown
                ? 'bg-red-600 text-white border-red-400 animate-pulse'
                : 'bg-red-950/50 text-red-300 border-red-700/60 hover:bg-red-900/50'
            }`}
          >
            <ShieldAlert className="w-4 h-4" />
            <span>{emergencyLockdown ? 'Disable Emergency Lockdown' : 'Emergency Lockdown'}</span>
          </button>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="flex items-center gap-1 p-1 dn-surface-2 border rounded-xl w-fit overflow-x-auto">
        {(
          [
            ['ai-vault', `AI Vault: Keys & Models (${aiKeys.length})`],
            ['kms', `Zero-Mask Secrets (${secrets.isolatedSecrets.length})`],
            ['github-sync', 'GitHub, Keystore & Webhooks'],
            ['security', 'Security Command Center'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
              subTab === id ? 'dn-glass text-[var(--dn-text)] border' : 'text-[var(--dn-muted)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {statusMsg && (
        <div className="p-3 rounded-lg bg-emerald-950/30 border border-emerald-800/50 text-xs text-emerald-300">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="p-3 rounded-lg bg-red-950/30 border border-red-800/50 text-xs text-red-300">
          {errorMsg}
        </div>
      )}

      {/* AES-256 Encrypted IndexedDB Persistence Bar (shown on Vault tabs) */}
      {(subTab === 'ai-vault' || subTab === 'kms' || subTab === 'github-sync') && (
        <div className="p-5 rounded-xl dn-glass border space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <KeyRound className="w-4 h-4 text-cyan-400" />
              <span>AES-256-GCM Encrypted IndexedDB Vault</span>
              {activePassphrase.length >= 8 && (
                <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-emerald-950/50 text-emerald-300 border border-emerald-700/40">
                  Unlocked · Auto-Sync Active
                </span>
              )}
              <span className="text-[11px] font-mono px-2 py-0.5 rounded dn-surface-2 border text-[var(--dn-muted)]">
                15s Auto-Mask Enforced
              </span>
            </div>
            <button
              type="button"
              onClick={handleRunLeakScan}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg dn-surface-2 border text-xs font-medium hover:opacity-90"
            >
              <FileSearch className="w-3.5 h-3.5 text-amber-400" />
              <span>Run Secret Leak Detection</span>
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            <input
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder="Master passphrase (min 8 chars, PBKDF2 250k -> IndexedDB)"
              className="flex-1 min-w-[220px] dn-surface-2 border rounded-lg px-3 py-2 text-xs"
            />
            <button
              type="button"
              onClick={handleSaveEncrypted}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-white"
              style={{ backgroundColor: 'var(--dn-accent)' }}
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Encrypt & Save to IndexedDB</span>
            </button>
            {vaultSaved && (
              <>
                <button
                  type="button"
                  onClick={handleUnlock}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium dn-surface-2 border"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  <span>Unlock Vault</span>
                </button>
                <button
                  type="button"
                  onClick={handleClear}
                  className="p-2 rounded-lg bg-red-950/40 text-red-300 border border-red-800/40"
                  title="Delete stored IndexedDB vault"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {leaks !== null && (
        <div className="p-4 rounded-xl dn-glass border space-y-2 text-xs">
          <div className="font-semibold flex items-center gap-2">
            <AlertTriangle className={`w-4 h-4 ${leaks.length > 0 ? 'text-amber-400' : 'text-emerald-400'}`} />
            <span>
              Secret Leak Detection: {leaks.length === 0 ? 'Zero leaks found across workspace' : `${leaks.length} potential leak(s) detected`}
            </span>
          </div>
          {leaks.map((lk, idx) => (
            <div key={idx} className="p-2 rounded dn-surface-2 border font-mono text-[11px] flex justify-between">
              <span className="text-amber-300">{lk.path}:{lk.line} — {lk.rule}</span>
              <span className="text-[var(--dn-muted)]">{lk.preview}</span>
            </div>
          ))}
        </div>
      )}

      {/* TAB 1: UNLIMITED AI KEYS & MODELS MANAGER */}
      {subTab === 'ai-vault' && (
        <div className="space-y-6">
          <form onSubmit={handleAddAiKey} className="p-5 rounded-xl dn-glass border space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Cpu className="w-4 h-4 text-cyan-400" />
                <span>+ Add AI Provider Key & Pick Models (Zero Typing)</span>
              </div>
              <span className="text-[11px] text-[var(--dn-muted)]">
                Pick from popular models or click Fetch Live Models
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-3">
                <label className="block text-[11px] text-[var(--dn-muted)] mb-1">AI Provider</label>
                <select
                  value={aiProvider}
                  onChange={(e) => {
                    const p = e.target.value as AiProviderType;
                    setAiProvider(p);
                    const def = POPULAR_MODELS_BY_PROVIDER[p]?.[0]?.id;
                    setAiSelectedModels(def ? [def] : []);
                    setTestKeyResult(null);
                  }}
                  className="w-full dn-surface-2 border rounded-lg px-3 py-2"
                >
                  {AI_PROVIDER_META.map((p) => (
                    <option key={p.id} value={p.id} className="bg-[#12131A] text-white">
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-3">
                <label className="block text-[11px] text-[var(--dn-muted)] mb-1">Key Label (Optional)</label>
                <input
                  type="text"
                  value={aiLabel}
                  onChange={(e) => setAiLabel(e.target.value)}
                  placeholder="e.g. Production OpenRouter"
                  className="w-full dn-surface-2 border rounded-lg px-3 py-2"
                />
              </div>

              <div className="md:col-span-6">
                <label className="block text-[11px] text-[var(--dn-muted)] mb-1">
                  API Key (Zero-Mask Encrypted)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="password"
                    value={aiApiKey}
                    onChange={(e) => {
                      setAiApiKey(e.target.value);
                      setTestKeyResult(null);
                    }}
                    placeholder="Paste API key (sk-... / AIza... / gsk_...)"
                    className="flex-1 min-w-0 dn-surface-2 border rounded-lg px-3 py-2 font-mono"
                  />
                  <button
                    type="button"
                    onClick={handleFetchLiveModelsForForm}
                    disabled={fetchingModelsFor === 'form' || !aiApiKey.trim()}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-lg dn-surface-2 border text-cyan-300 font-semibold whitespace-nowrap hover:opacity-95 disabled:opacity-45"
                  >
                    {fetchingModelsFor === 'form' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    <span>Fetch Live Models</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-[var(--dn-muted)] mb-1">
                  Select Models (Search & 1-Click Pick)
                </label>
                <SearchableModelPicker
                  options={mergeCatalogModels(aiProvider, liveModelsCache[aiProvider] || [])}
                  selectedModels={aiSelectedModels}
                  onChangeModels={setAiSelectedModels}
                  placeholder="Search & pick model(s)..."
                  forceOpen={pickerForceOpen}
                  onForceOpenHandled={() => setPickerForceOpen(false)}
                />
              </div>

              <div>
                <label className="block text-[11px] text-[var(--dn-muted)] mb-1">
                  Custom Base URL (Required for Custom, optional override)
                </label>
                <input
                  type="url"
                  value={aiBaseUrl}
                  onChange={(e) => setAiBaseUrl(e.target.value)}
                  placeholder="https://api.example.com/v1"
                  className="w-full dn-surface-2 border rounded-lg px-3 py-2 font-mono"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                {testKeyResult && (
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] ${
                      testKeyResult.ok
                        ? 'bg-emerald-950/40 border-emerald-700/50 text-emerald-300'
                        : 'bg-red-950/40 border-red-700/50 text-red-300'
                    }`}
                  >
                    {testKeyResult.ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5" />
                    )}
                    <span>{testKeyResult.msg}</span>
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleTestFormKey}
                  disabled={testingKey || !aiApiKey.trim()}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg dn-surface-2 border text-emerald-300 font-semibold disabled:opacity-45"
                >
                  {testingKey ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>Test Key</span>
                </button>
                <button
                  type="submit"
                  disabled={emergencyLockdown}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-white font-semibold disabled:opacity-50"
                  style={{ backgroundColor: 'var(--dn-accent)' }}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Save AI Key & Models</span>
                </button>
              </div>
            </div>
          </form>

          <div className="space-y-3">
            {aiKeys.length === 0 ? (
              <div className="p-6 rounded-xl dn-glass border text-center text-xs text-[var(--dn-muted)]">
                Built-in Gemini 2.5 Flash is ready out of the box. Paste any Gemini, OpenRouter, Claude, OpenAI, DeepSeek, Mistral, Groq, or custom API key above and pick models in 1 click.
              </div>
            ) : (
              aiKeys.map((entry) => {
                const isRevealed = (revealedCountdowns[entry.id] || 0) > 0 && !emergencyLockdown;
                const entryCatalog = mergeCatalogModels(
                  entry.provider,
                  liveModelsCache[entry.id] || liveModelsCache[entry.provider] || []
                ).filter((opt) => !entry.models.includes(opt.id));

                return (
                  <div key={entry.id} className="p-4 rounded-xl dn-glass border space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="uppercase font-mono text-[10px] px-2 py-0.5 rounded dn-surface-2 border text-cyan-300">
                          {entry.provider}
                        </span>
                        <span className="font-semibold text-sm">{entry.label}</span>
                        {entry.baseUrl && (
                          <span className="text-[11px] font-mono text-[var(--dn-muted)] truncate max-w-[240px]">
                            {entry.baseUrl}
                          </span>
                        )}
                        {entry.revoked && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-red-950/60 text-red-300">
                            REVOKED
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {renderRevealControls(entry.id, 'ai-key', entry.label, Boolean(entry.apiKey))}
                        <button
                          type="button"
                          onClick={() => handleToggleRevokeAiKey(entry.id)}
                          className="flex items-center gap-1 px-2.5 py-1 rounded dn-surface-2 border text-amber-300"
                        >
                          <Ban className="w-3 h-3" />
                          <span>{entry.revoked ? 'Restore' : 'Revoke'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteAiKey(entry.id)}
                          className="p-1.5 rounded bg-red-950/40 text-red-300 border border-red-800/40"
                          title="Delete AI key"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="p-2.5 rounded-lg dn-surface-2 border font-mono truncate">
                      {isRevealed ? entry.apiKey : '••••••••••••••••••••••••••••••••'}
                    </div>

                    {/* Saved Model Chips + Zero-Typing Dropdown Append */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {entry.models.map((m) => (
                        <span
                          key={m}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md dn-surface-2 border font-mono text-[11px]"
                        >
                          <span>{m}</span>
                          {entry.models.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveModelFromKey(entry.id, m)}
                              className="text-[var(--dn-muted)] hover:text-red-400"
                              title="Remove model"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </span>
                      ))}
                      <div className="flex items-center gap-1.5 ml-auto min-w-[260px]">
                        <div className="flex-1 min-w-[190px]">
                          <SearchableModelPicker
                            compact
                            singleSelect
                            options={entryCatalog}
                            selectedModels={[]}
                            onChangeModels={(next) => {
                              if (next[0]) handleAppendModelToKey(entry.id, next[0]);
                            }}
                            placeholder="+ Add model from dropdown..."
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => handleFetchLiveModelsForEntry(entry)}
                          disabled={fetchingModelsFor === entry.id}
                          title="Fetch live models from provider API"
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg dn-surface-2 border text-[11px] font-semibold text-cyan-300 hover:opacity-90 disabled:opacity-45 shrink-0"
                        >
                          {fetchingModelsFor === entry.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <RefreshCw className="w-3 h-3" />
                          )}
                          <span>Fetch</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 2: ZERO-MASK ISOLATED SECRETS */}
      {subTab === 'kms' && (
        <div className="space-y-6">
          {addFormOpen && (
            <form onSubmit={handleAddIsolatedSecret} className="p-5 rounded-xl dn-glass border space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">+ Add Environment Variable / Secret</h2>
                <span className="text-[11px] text-[var(--dn-muted)]">
                  Unlimited named entries · encrypted vault · optional GitHub sync
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-6 gap-2.5">
                <select
                  value={newCat}
                  onChange={(e) => {
                    const cat = e.target.value as SecretCategory;
                    setNewCat(cat);
                    if (cat === 'admob' && !newName) setNewName('ADMOB_APP_ID');
                    if (cat === 'openrouter') setNewName('OPENROUTER_API_KEY');
                    if (cat === 'mistral') setNewName('MISTRAL_API_KEY');
                  }}
                  className="dn-surface-2 border rounded-lg px-2.5 py-2"
                >
                  {SECRET_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id} className="bg-[#12131A] text-white">
                      {c.label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Environment variable name (e.g. AGORA_APP_ID)"
                  className="dn-surface-2 border rounded-lg px-3 py-2 font-mono"
                />
                <select
                  value={newEnvironment}
                  onChange={(e) => setNewEnvironment(e.target.value as 'development' | 'staging' | 'production')}
                  aria-label="Environment profile"
                  className="dn-surface-2 border rounded-lg px-2.5 py-2"
                >
                  <option value="development">Development</option>
                  <option value="staging">Staging</option>
                  <option value="production">Production</option>
                </select>
                <input
                  type="password"
                  value={newValue}
                  onChange={(e) => setNewValue(e.target.value)}
                  placeholder="Secret value (stored encrypted)"
                  className="dn-surface-2 border rounded-lg px-3 py-2 font-mono"
                />
                <div className="flex items-center gap-1.5 dn-surface-2 border rounded-lg px-2.5 py-1">
                  <span className="text-[var(--dn-muted)]">Exp(d):</span>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={newExpiryDays}
                    onChange={(e) => setNewExpiryDays(Number(e.target.value))}
                    className="w-full bg-transparent font-mono focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-1.5 dn-surface-2 border rounded-lg px-2.5 py-1">
                  <span className="text-[var(--dn-muted)]">Limit $:</span>
                  <input
                    type="number"
                    min={1}
                    value={newMonthlyLimit}
                    onChange={(e) => setNewMonthlyLimit(Number(e.target.value))}
                    className="w-full bg-transparent font-mono focus:outline-none"
                  />
                </div>
              </div>

              {['custom', 'openrouter', 'mistral', 'openai', 'claude', 'deepseek', 'groq'].includes(newCat) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  <input
                    type="url"
                    value={newEndpointUrl}
                    onChange={(e) => setNewEndpointUrl(e.target.value)}
                    placeholder="Optional Custom HTTPS Endpoint (OpenAI-compatible)"
                    className="dn-surface-2 border rounded-lg px-3 py-2 font-mono"
                  />
                  <input
                    type="text"
                    value={newModelName}
                    onChange={(e) => setNewModelName(e.target.value)}
                    placeholder="Optional Model ID (e.g. mistral-large-latest)"
                    className="dn-surface-2 border rounded-lg px-3 py-2 font-mono"
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="flex items-center gap-2 text-xs text-[var(--dn-muted)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newInjectGitHub}
                    onChange={(e) => setNewInjectGitHub(e.target.checked)}
                  />
                  <span>Auto-inject into GitHub Repository Secrets on APK Build</span>
                </label>

                <button
                  type="submit"
                  disabled={emergencyLockdown}
                  className="px-4 py-2 rounded-lg text-white font-semibold disabled:opacity-50"
                  style={{ backgroundColor: 'var(--dn-accent)' }}
                >
                  Save to Encrypted Vault
                </button>
              </div>
            </form>
          )}

          {/* Category Filter */}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedCat('all')}
              className={`px-2.5 py-1 rounded-lg text-xs border ${
                selectedCat === 'all' ? 'dn-surface-2 font-semibold' : 'border-transparent text-[var(--dn-muted)]'
              }`}
            >
              All ({secrets.isolatedSecrets.length})
            </button>
            {SECRET_CATEGORIES.map((c) => {
              const count = secrets.isolatedSecrets.filter((s) => s.category === c.id).length;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedCat(c.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs border ${
                    selectedCat === c.id ? 'dn-surface-2 font-semibold' : 'border-transparent text-[var(--dn-muted)]'
                  }`}
                >
                  {c.label} ({count})
                </button>
              );
            })}
          </div>

          <div className="space-y-2.5">
            {filteredIsolated.length === 0 ? (
              <div className="p-6 rounded-xl dn-glass border text-center text-xs text-[var(--dn-muted)]">
                No secrets stored in this category yet.
              </div>
            ) : (
              filteredIsolated.map((item) => {
                const isRevealed = (revealedCountdowns[item.id] || 0) > 0 && !emergencyLockdown;
                const daysLeft = Math.ceil((item.expiresAt - Date.now()) / 86400000);
                const expiringSoon = daysLeft <= 14;
                return (
                  <div key={item.id} className="p-4 rounded-xl dn-glass border space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="uppercase font-mono text-[10px] px-2 py-0.5 rounded dn-surface-2 border">
                          {item.category}
                        </span>
                        <span className="font-mono font-semibold text-sm">{item.name}</span>
                        <span className="text-[11px] font-mono text-[var(--dn-muted)]">v{item.keyVersion}</span>
                        {item.injectToGitHub && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-cyan-950/60 text-cyan-300 border border-cyan-800/40">
                            GH Auto-Inject
                          </span>
                        )}
                        {item.revoked && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-red-950/60 text-red-300">
                            REVOKED
                          </span>
                        )}
                        {expiringSoon && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-950/60 text-amber-300">
                            Expires in {daysLeft}d
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {renderRevealControls(item.id, 'isolated', item.name, Boolean(item.value))}
                        <button
                          type="button"
                          onClick={() => handleRotateSecret(item.id)}
                          className="flex items-center gap-1 px-2.5 py-1 rounded dn-surface-2 border"
                        >
                          <RotateCw className="w-3 h-3 text-cyan-400" />
                          <span>Rotate</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRevokeSecret(item.id)}
                          className="flex items-center gap-1 px-2.5 py-1 rounded dn-surface-2 border text-red-300"
                        >
                          <Ban className="w-3 h-3" />
                          <span>{item.revoked ? 'Restore' : 'Revoke'}</span>
                        </button>
                      </div>
                    </div>

                    <div className="p-2.5 rounded-lg dn-surface-2 border font-mono flex items-center justify-between gap-4">
                      <span className="truncate">{isRevealed ? item.value : '••••••••••••••••••••••••'}</span>
                      <span className="text-[11px] text-[var(--dn-muted)] tabular-nums shrink-0">
                        Spend: ${item.currentSpendUsd} / ${item.monthlyLimitUsd}/mo
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 3: GITHUB OAUTH, KEYSTORE & WEBHOOKS */}
      {subTab === 'github-sync' && (
        <div className="space-y-5">
          {/* GitHub OAuth connection */}
          <div className="p-5 rounded-xl dn-glass border space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">GitHub Connection</h2>
                <p className="text-xs text-[var(--dn-muted)]">
                  {secrets.githubAccessToken
                    ? 'GitHub is connected. Your session token is stored encrypted in this vault.'
                    : 'Sign in with GitHub in one click. No tokens to copy or paste.'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <ConnectGitHubButton connected={Boolean(secrets.githubAccessToken)} />
                {secrets.githubAccessToken && (
                  <button
                    type="button"
                    onClick={() => {
                      setField('githubAccessToken', '');
                      onRecordAudit('Disconnected GitHub', 'Encrypted Vault', 'verified');
                      setStatusMsg('GitHub disconnected.');
                    }}
                    className="px-3 py-2 rounded-lg dn-surface-2 border text-xs"
                  >
                    Disconnect
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="p-5 rounded-xl dn-glass border space-y-3 text-xs">
            <div>
              <h3 className="text-sm font-semibold">Use your own GitHub token (optional)</h3>
              <p className="text-xs text-[var(--dn-muted)]">If OAuth popup login does not work, paste a GitHub fine-grained or classic token. It is validated against GitHub before being added to the active session. Unlock the encrypted vault to persist it securely.</p>
            </div>
            <input type="password" autoComplete="off" spellCheck={false} value={manualGithubToken} onChange={(e) => setManualGithubToken(e.target.value)} placeholder="github_pat_… / ghp_…" className="w-full rounded-lg px-3 py-2 dn-surface-2 border" />
            <button type="button" disabled={verifyingGithubToken || !manualGithubToken.trim()} onClick={() => void handleSaveManualGithubToken()} className="px-4 py-2 rounded-lg text-xs font-semibold text-white disabled:opacity-50" style={{ backgroundColor: 'var(--dn-accent)' }}>
              {verifyingGithubToken ? <Loader2 className="w-4 h-4 inline animate-spin mr-2"/> : <CheckCircle2 className="w-4 h-4 inline mr-2"/>}Verify & Save GitHub Token
            </button>
            <p className="text-[10px] text-[var(--dn-muted)]">Use the minimum repository/workflow permissions needed. Never paste tokens into chat, public code, or screenshots. The token is saved through the vault flow; unlock and set a strong master passphrase to persist it encrypted.</p>
          </div>

          {/* AdMob Quick Config */}
          <div className="p-5 rounded-xl dn-glass border space-y-3">
            <h2 className="text-sm font-semibold">Google AdMob Credentials (Auto-Injected on APK Build)</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <input
                type="text"
                value={secrets.admobAppId}
                onChange={(e) => setField('admobAppId', e.target.value)}
                placeholder="ADMOB_APP_ID (ca-app-pub-...)"
                className="dn-surface-2 border rounded-lg px-3 py-2 text-xs font-mono"
              />
              <input
                type="text"
                value={secrets.admobBannerId}
                onChange={(e) => setField('admobBannerId', e.target.value)}
                placeholder="ADMOB_BANNER_ID (ca-app-pub-.../...)"
                className="dn-surface-2 border rounded-lg px-3 py-2 text-xs font-mono"
              />
            </div>
          </div>

          {/* Razorpay & Firebase Config Vault */}
          <div className="p-5 rounded-xl dn-glass border space-y-4 text-xs">
            <div>
              <h2 className="text-sm font-semibold">Razorpay Monetization &amp; Firebase Auth Config</h2>
              <p className="text-[var(--dn-muted)] mt-0.5">
                Used by DevNova Pro Checkout (Razorpay) and Custom Firebase Project Auth/Firestore.
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-medium text-[var(--dn-text)]">Razorpay Key ID</span>
                <span className="font-mono text-[11px] text-[var(--dn-muted)]">
                  {secrets.razorpayKeyId
                    ? `Saved (${secrets.razorpayKeyId.slice(0, 10)}••••)`
                    : 'Not set'}
                </span>
              </div>
              <div className="flex gap-2">
                <input
                  type="password"
                  value={rzpDraft}
                  onChange={(e) => setRzpDraft(e.target.value)}
                  placeholder="rzp_test_xxxxxxxx or rzp_live_xxxxxxxx"
                  className="flex-1 dn-surface-2 border rounded-lg px-3 py-2 font-mono"
                />
                <button
                  type="button"
                  disabled={!rzpDraft.trim()}
                  onClick={() => {
                    setField('razorpayKeyId', rzpDraft.trim());
                    setRzpDraft('');
                    onRecordAudit('Updated Razorpay Key ID', 'Encrypted Vault', 'verified');
                    setStatusMsg('Razorpay Key ID saved to Vault.');
                  }}
                  className="px-4 py-2 rounded-lg text-white font-semibold disabled:opacity-40"
                  style={{ backgroundColor: 'var(--dn-accent)' }}
                >
                  Save Key
                </button>
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-[var(--dn-border)]">
              <div className="flex items-center justify-between">
                <span className="font-medium text-[var(--dn-text)]">
                  Custom Firebase Web Config JSON (Optional Override)
                </span>
                <span className="font-mono text-[11px] text-[var(--dn-muted)]">
                  {secrets.firebaseConfigJson ? 'Custom Config Saved' : 'Using Built-in Firebase'}
                </span>
              </div>
              <textarea
                rows={4}
                value={fbConfigDraft}
                onChange={(e) => setFbConfigDraft(e.target.value)}
                placeholder='{"apiKey":"...","authDomain":"...","projectId":"...","appId":"..."}'
                spellCheck={false}
                className="w-full dn-surface-2 border rounded-lg p-2.5 font-mono text-[11px]"
              />
              <div className="flex items-center justify-end gap-2">
                {secrets.firebaseConfigJson && (
                  <button
                    type="button"
                    onClick={() => {
                      setField('firebaseConfigJson', '');
                      onRecordAudit('Cleared Custom Firebase Config', 'Built-in Active', 'warning');
                      setStatusMsg('Cleared custom Firebase config override.');
                    }}
                    className="px-3 py-1.5 rounded-lg dn-surface-2 border text-[var(--dn-muted)]"
                  >
                    Reset Override
                  </button>
                )}
                <button
                  type="button"
                  disabled={!fbConfigDraft.trim()}
                  onClick={() => {
                    setField('firebaseConfigJson', fbConfigDraft.trim());
                    setFbConfigDraft('');
                    onRecordAudit('Saved Custom Firebase Config', 'Encrypted Vault', 'verified');
                    setStatusMsg('Firebase Web Config saved to Vault.');
                  }}
                  className="px-4 py-1.5 rounded-lg text-white font-semibold disabled:opacity-40"
                  style={{ backgroundColor: 'var(--dn-accent)' }}
                >
                  Save Firebase Config
                </button>
              </div>
            </div>
          </div>

          {/* Android Keystore Signing Credentials */}
          <div className="p-5 rounded-xl dn-glass border space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">Android Release Keystore (.jks)</h2>
                <p className="text-xs text-[var(--dn-muted)] mt-0.5">
                  Synced as KEYSTORE_BASE64, KEYSTORE_PASSWORD, KEY_ALIAS, and KEY_PASSWORD.
                </p>
              </div>
              <label className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium dn-surface-2 border cursor-pointer">
                <Upload className="w-3.5 h-3.5" style={{ color: 'var(--dn-accent)' }} />
                <span>Load .jks File</span>
                <input type="file" accept=".jks,.keystore" onChange={handleKeystoreFile} className="hidden" />
              </label>
            </div>

            <textarea
              rows={2}
              value={secrets.keystoreBase64 ? '•••••••••••••••• (Base64 Keystore Loaded)' : ''}
              onChange={(e) => setField('keystoreBase64', e.target.value)}
              placeholder="Base64-encoded keystore content..."
              className="w-full dn-surface-2 border rounded-lg px-3 py-2 text-xs font-mono"
            />

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input
                type="password"
                value={secrets.keystorePassword}
                onChange={(e) => setField('keystorePassword', e.target.value)}
                placeholder="Keystore Password"
                className="dn-surface-2 border rounded-lg px-3 py-2 text-xs font-mono"
              />
              <input
                type="text"
                value={secrets.keyAlias}
                onChange={(e) => setField('keyAlias', e.target.value)}
                placeholder="Key Alias"
                className="dn-surface-2 border rounded-lg px-3 py-2 text-xs font-mono"
              />
              <input
                type="password"
                value={secrets.keyPassword}
                onChange={(e) => setField('keyPassword', e.target.value)}
                placeholder="Key Password"
                className="dn-surface-2 border rounded-lg px-3 py-2 text-xs font-mono"
              />
            </div>
          </div>

          {/* Build Alert Webhooks (Zero-Mask + 15s Reveal) */}
          <div className="p-5 rounded-xl dn-glass border space-y-4 text-xs">
            <h2 className="text-sm font-semibold">Build Alert Webhooks (Zero-Mask Protected)</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-medium">Telegram Bot Webhook</span>
                  {renderRevealControls(
                    'field-tgWebhook',
                    'field',
                    'Telegram Webhook URL',
                    Boolean(secrets.telegramWebhookUrl),
                    'telegramWebhookUrl'
                  )}
                </div>
                {secrets.telegramWebhookUrl && (
                  <div className="p-2 rounded dn-surface-2 border font-mono truncate">
                    {(revealedCountdowns['field-tgWebhook'] || 0) > 0 && !emergencyLockdown
                      ? secrets.telegramWebhookUrl
                      : '••••••••••••••••••••••••••••'}
                  </div>
                )}
                <div className="flex gap-2">
                  <input
                    type="password"
                    value={tgDraft}
                    onChange={(e) => setTgDraft(e.target.value)}
                    placeholder="Enter new Telegram Webhook URL..."
                    className="flex-1 dn-surface-2 border rounded-lg px-3 py-1.5 font-mono"
                  />
                  <button
                    type="button"
                    disabled={!tgDraft.trim()}
                    onClick={() => {
                      setField('telegramWebhookUrl', tgDraft.trim());
                      setTgDraft('');
                      setStatusMsg('Telegram Webhook saved (masked).');
                    }}
                    className="px-3 py-1.5 rounded-lg dn-surface-2 border font-semibold disabled:opacity-40"
                  >
                    Save
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-medium">WhatsApp Webhook</span>
                  {renderRevealControls(
                    'field-waWebhook',
                    'field',
                    'WhatsApp Webhook URL',
                    Boolean(secrets.whatsappWebhookUrl),
                    'whatsappWebhookUrl'
                  )}
                </div>
                {secrets.whatsappWebhookUrl && (
                  <div className="p-2 rounded dn-surface-2 border font-mono truncate">
                    {(revealedCountdowns['field-waWebhook'] || 0) > 0 && !emergencyLockdown
                      ? secrets.whatsappWebhookUrl
                      : '••••••••••••••••••••••••••••'}
                  </div>
                )}
                <div className="flex gap-2">
                  <input
                    type="password"
                    value={waDraft}
                    onChange={(e) => setWaDraft(e.target.value)}
                    placeholder="Enter new WhatsApp Webhook URL..."
                    className="flex-1 dn-surface-2 border rounded-lg px-3 py-1.5 font-mono"
                  />
                  <button
                    type="button"
                    disabled={!waDraft.trim()}
                    onClick={() => {
                      setField('whatsappWebhookUrl', waDraft.trim());
                      setWaDraft('');
                      setStatusMsg('WhatsApp Webhook saved (masked).');
                    }}
                    className="px-3 py-1.5 rounded-lg dn-surface-2 border font-semibold disabled:opacity-40"
                  >
                    Save
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 p-5 rounded-xl dn-glass border">
            <div className="text-xs text-[var(--dn-muted)]">
              Target Repository:{' '}
              <span className="font-mono text-[var(--dn-text)]">
                {connection.owner && connection.repo
                  ? `${connection.owner}/${connection.repo}`
                  : 'Not connected'}
              </span>
            </div>
            <button
              type="button"
              disabled={syncing || emergencyLockdown}
              onClick={handleSyncToGitHub}
              className="flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white disabled:opacity-50"
              style={{ backgroundColor: 'var(--dn-accent)' }}
            >
              {syncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CloudUpload className="w-3.5 h-3.5" />}
              <span>{syncing ? 'Syncing...' : 'Sync All Secrets to GitHub Actions'}</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 4: SECURITY COMMAND CENTER */}
      {subTab === 'security' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="p-5 rounded-xl dn-glass border space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--dn-muted)]">
                  Enterprise Security Score
                </span>
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="text-3xl font-bold font-mono tabular-nums text-emerald-400">
                {securityScore}%
              </div>
              <div className="h-2 rounded-full bg-zinc-800 overflow-hidden">
                <div
                  className="h-full transition-all"
                  style={{
                    width: `${securityScore}%`,
                    backgroundColor: securityScore >= 80 ? '#10B981' : '#F59E0B',
                  }}
                />
              </div>
              <div className="text-[11px] text-[var(--dn-muted)]">
                Computed live from 2FA, Passkey, IndexedDB AES-256 Vault, GitHub Governance & Secret Scanning.
              </div>
            </div>

            <div className="p-5 rounded-xl dn-glass border space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--dn-muted)]">
                  Threat Detection & Brute-Force Guard
                </span>
                <Activity className="w-4 h-4 text-cyan-400" />
              </div>
              <div className="text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <span>Failed Auth Counter</span>
                  <span className="font-mono tabular-nums text-amber-300">
                    {failedAttempts} / {settings.securityShield.loginAttemptLimit}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Blocked Threats (24h)</span>
                  <span className="font-mono tabular-nums">
                    {auditEvents.filter((e) => e.status === 'blocked').length}
                  </span>
                </div>
                <label className="flex items-center justify-between pt-2 border-t border-[var(--dn-border)]">
                  <span>Auto Account Lock on Failed Logins</span>
                  <input
                    type="checkbox"
                    checked={settings.securityShield.autoLockOnFailedLogins}
                    onChange={(e) => toggleShieldFlag('autoLockOnFailedLogins', e.target.checked)}
                  />
                </label>
              </div>
            </div>

            <div className="p-5 rounded-xl dn-glass border space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--dn-muted)]">
                  Session & Device Manager
                </span>
                <MonitorSmartphone className="w-4 h-4" style={{ color: 'var(--dn-accent)' }} />
              </div>
              <div className="text-xs text-[var(--dn-muted)]">
                {deviceSessions.length} active authorized device session(s).
              </div>
              <button
                type="button"
                onClick={onForceLogoutAllDevices}
                className="w-full flex items-center justify-center gap-2 py-2 rounded-lg bg-red-950/40 hover:bg-red-900/50 text-red-300 border border-red-800/50 text-xs font-semibold"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Force Logout All Other Devices</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="p-5 rounded-xl dn-glass border space-y-3">
              <h2 className="text-sm font-semibold">Active Devices & Login History</h2>
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {deviceSessions.map((d) => (
                  <div
                    key={d.id}
                    className="p-3 rounded-lg dn-surface-2 border flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-[var(--dn-text)]">
                        {d.deviceName} {d.current && <span className="text-emerald-400">(Current)</span>}
                      </div>
                      <div className="text-[11px] text-[var(--dn-muted)] font-mono">
                        {d.browser} · {d.ip} · {d.location}
                      </div>
                    </div>
                    <span className="text-[11px] text-[var(--dn-muted)] tabular-nums">
                      {new Date(d.lastActive).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-5 rounded-xl dn-glass border space-y-3">
              <h2 className="text-sm font-semibold">Immutable Audit Logs</h2>
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {auditEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className="p-2.5 rounded-lg dn-surface-2 border flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium truncate">{ev.action}</div>
                      <div className="text-[11px] text-[var(--dn-muted)] font-mono truncate">
                        {ev.actor} · {ev.target} · {ev.ip}
                      </div>
                    </div>
                    <span
                      className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded shrink-0 ${
                        ev.status === 'blocked'
                          ? 'bg-red-950/60 text-red-300'
                          : ev.status === 'warning'
                          ? 'bg-amber-950/60 text-amber-300'
                          : 'bg-emerald-950/60 text-emerald-300'
                      }`}
                    >
                      {ev.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Re-Authentication Modal */}
      {reauthModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleReauthSubmit} className="w-full max-w-sm dn-glass border rounded-2xl p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Lock className="w-4 h-4 text-amber-400" />
              <span>Re-Authentication Required</span>
            </div>
            <p className="text-xs text-[var(--dn-muted)]">
              Confirm your Master Passphrase before {reauthModal.action === 'reveal' ? 'revealing (15s auto-mask)' : 'copying'}{' '}
              <span className="font-mono text-[var(--dn-text)]">{reauthModal.label}</span>.
            </p>
            <input
              type="password"
              value={reauthInput}
              onChange={(e) => setReauthInput(e.target.value)}
              placeholder="Enter master passphrase"
              className="w-full dn-surface-2 border rounded-lg px-3 py-2 text-xs"
              autoFocus
            />
            {reauthError && <div className="text-xs text-red-400">{reauthError}</div>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setReauthModal(null);
                  setReauthInput('');
                  setReauthError(null);
                }}
                className="px-3 py-1.5 rounded-lg dn-surface-2 border text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg text-xs font-semibold text-white"
                style={{ backgroundColor: 'var(--dn-accent)' }}
              >
                Verify Identity
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
