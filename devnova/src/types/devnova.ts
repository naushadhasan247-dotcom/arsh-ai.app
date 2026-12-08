export type NavSection =
  | 'dashboard'
  | 'studio'
  | 'repositories'
  | 'apks'
  | 'secrets'
  | 'settings'
  | 'professional'
  | 'ai-studio-plus'
  | 'engineering'
  | 'admin';

export type ThemePreset =
  | 'obsidian-purple'
  | 'cyber-cyan'
  | 'matrix-emerald'
  | 'clean-light'
  | 'premium-nova';

export type BuilderFramework =
  | 'android-compose'
  | 'flutter'
  | 'react-web'
  | 'html5';

export type AIModelId =
  | 'gemini'
  | 'openrouter'
  | 'mistral'
  | 'openai'
  | 'claude'
  | 'deepseek'
  | 'groq'
  | 'custom';

export type AiProviderType = AIModelId;

export interface AiProviderKeyConfig {
  id: string;
  label: string;
  provider: AiProviderType;
  apiKey: string;
  baseUrl?: string;
  models: string[];
  revoked?: boolean;
  createdAt: number;
}

export interface SelectedModelRef {
  provider: AiProviderType;
  modelId: string;
  keyConfigId?: string;
  label: string;
}

export type CenterTab = 'editor' | 'visual-ui' | 'diff' | 'workflow';
export type RightPaneMode = 'split' | 'chat' | 'preview';
export type BottomDrawerTab = 'terminal' | 'logs' | 'diagnostics';
export type MobilePane = 'explorer' | 'editor' | 'copilot';

export interface ProjectFile {
  path: string;
  content: string;
  originalContent: string;
  sha: string | null;
  action: 'existing' | 'create' | 'update' | 'delete';
  ui?: boolean;
  previewHtml?: string;
  isBase64?: boolean;
}

export interface StagedChange {
  path: string;
  action: 'create' | 'update' | 'delete';
  content: string;
  originalContent: string;
  reason?: string;
  accepted: boolean;
  previewHtml?: string;
  isBase64?: boolean;
}

export interface WorkflowVisualConfig {
  buildType: 'debug' | 'release';
  signedKeystore: boolean;
  autoVersionIncrement: boolean;
  runTests: boolean;
}

export interface ChatAttachment {
  id: string;
  kind: 'image' | 'icon' | 'zip' | 'text';
  name: string;
  path?: string;
  mime?: string;
  base64?: string;
  content?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: number;
  filesChanged?: string[];
  modelId: string;
}

export interface RepoConnection {
  owner: string;
  repo: string;
  branch: string;
  accountLabel?: string;
}

export interface GitHubAccountProfile {
  id: string;
  label: string;
  username: string;
  token: string;
}

export interface BuildRun {
  id: number;
  run_number: number;
  name: string;
  status: 'queued' | 'in_progress' | 'completed' | string;
  conclusion: 'success' | 'failure' | 'cancelled' | null;
  head_branch: string;
  html_url: string;
  created_at: string;
  updated_at: string;
}

export interface ApkAsset {
  id: number;
  name: string;
  url: string;
  size: number;
  tag: string;
  releaseName: string;
  createdAt: string;
  downloadCount: number;
}

export interface BackupSnapshot {
  id: string;
  timestamp: number;
  owner: string;
  repo: string;
  branch: string;
  message: string;
  commitSha?: string;
  files: Array<{
    path: string;
    existed: boolean;
    content: string;
  }>;
}

export interface DoctorFinding {
  path: string;
  severity: 'critical' | 'warning' | 'info';
  issue: string;
  suggestion: string;
}

export type SecretCategory =
  | 'openai'
  | 'gemini'
  | 'claude'
  | 'openrouter'
  | 'mistral'
  | 'deepseek'
  | 'groq'
  | 'admob'
  | 'agora'
  | 'cloudinary'
  | 'supabase'
  | 'firebase'
  | 'github'
  | 'custom'
  | 'database'
  | 'webhook';

export interface IsolatedSecretItem {
  id: string;
  category: SecretCategory;
  name: string;
  value: string;
  endpointUrl?: string;
  modelName?: string;
  environment?: 'development' | 'staging' | 'production' | string;
  injectToGitHub?: boolean;
  kmsKeyId: string;
  keyVersion: number;
  rotatedAt: number;
  expiresAt: number;
  usageCount: number;
  monthlyLimitUsd: number;
  currentSpendUsd: number;
  revoked: boolean;
}

export interface VaultSecrets {
  githubAccessToken: string;
  keystoreBase64: string;
  keystorePassword: string;
  keyAlias: string;
  keyPassword: string;
  telegramWebhookUrl: string;
  whatsappWebhookUrl: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  firebaseConfigJson: string;
  admobAppId: string;
  admobBannerId: string;
  admobInterstitialId?: string;
  customAppConfigIds?: string;
  razorpayKeyId: string;
  stripePublishableKey: string;
  kmsProvider: 'gcp-kms' | 'aws-kms' | 'hashicorp-vault';
  kmsMasterKeyId: string;
  isolatedSecrets: IsolatedSecretItem[];
  aiKeys: AiProviderKeyConfig[];
}

export interface AuditEvent {
  id: string;
  timestamp: number;
  actor: string;
  action: string;
  target: string;
  ip: string;
  status: 'verified' | 'warning' | 'blocked';
}

export interface DeviceSession {
  id: string;
  deviceName: string;
  browser: string;
  ip: string;
  location: string;
  lastActive: number;
  current: boolean;
  trusted: boolean;
}

export interface SecurityShieldSettings {
  twoFactorEnabled: boolean;
  passkeyEnabled: boolean;
  recoveryCodesGenerated: boolean;
  recoveryCodes: string[];
  deviceApprovalRequired: boolean;
  newDeviceAlerts: boolean;
  loginAttemptLimit: number;
  bruteForceProtection: boolean;
  captchaProtection: boolean;
  sessionExpirationHours: number;
  refreshTokenRotation: boolean;
  passwordChangeAlert: boolean;
  suspiciousLoginLockdown: boolean;
  autoLockOnFailedLogins: boolean;
  emergencyLockdownActive: boolean;
}

export interface PrivacyGovernanceSettings {
  profileVisibility: 'private' | 'public';
  publicProfileEnabled: boolean;
  projectVisibility: 'private' | 'public';
  aiChatHistoryPrivate: boolean;
  apiUsageHistoryPrivate: boolean;
  buildLogsOwnerOnly: boolean;
  allowExternalDownload: boolean;
  allowShareLinks: boolean;
  allowCollaboratorInvites: boolean;
  aiDataRetentionDays: 0 | 7 | 30 | 90;
  analyticsOptOut: boolean;
}

export interface GitHubGovernanceSettings {
  defaultRepoPrivate: boolean;
  collaboratorAccessRestricted: boolean;
  mainBranchProtected: boolean;
  forcePushDisabled: boolean;
  branchDeleteRestricted: boolean;
  commitSigningEnabled: boolean;
  prReviewRequired: boolean;
  minimumTokenPermissions: boolean;
  secretScanningEnabled: boolean;
  pushProtectionEnabled: boolean;
  autoRepoBackup: boolean;
}

export interface TerminalEntry {
  id: string;
  type: 'input' | 'output' | 'error' | 'success';
  text: string;
  timestamp: number;
}

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  category: 'build' | 'security' | 'system';
  timestamp: number;
  read: boolean;
}

export interface AppSettings {
  themePreset: ThemePreset;
  premiumMode: boolean;
  customAccentColor: string;
  defaultBuildType: 'debug' | 'release';
  defaultSignedKeystore: boolean;
  defaultAutoVersion: boolean;
  defaultRunTests: boolean;
  appName: string;
  packageName: string;
  appVersionName: string;
  appVersionCode: number;
  iconColor: string;
  splashBgColor: string;
  autoBackupEnabled: boolean;
  autoHealEnabled: boolean;
  securityShield: SecurityShieldSettings;
  privacyGovernance: PrivacyGovernanceSettings;
  githubGovernance: GitHubGovernanceSettings;
}

export type UserPlan = 'FREE' | 'PRO';
export type ProPlanTier = 'none' | 'monthly' | 'yearly';

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
}

export interface CloudUserProfile {
  uid: string;
  email: string;
  name: string;
  photoUrl: string;
  plan: UserPlan;
  apkBuildsRemaining: number;
  proPlanTier: ProPlanTier;
  proPaymentId: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface CloudPaymentRecord {
  paymentId: string;
  uid: string;
  userEmail: string;
  userName: string;
  plan: 'PRO';
  tier: 'monthly' | 'yearly';
  amountInr: number;
  currency: 'INR';
  razorpayPaymentId: string;
  razorpayOrderId: string;
  status: 'captured';
  createdAtMs: number;
}

