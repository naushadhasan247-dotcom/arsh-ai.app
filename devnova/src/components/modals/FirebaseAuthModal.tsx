import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  X,
  LogIn,
  Mail,
  Lock,
  User as UserIcon,
  Crown,
  LogOut,
  Settings2,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  getActiveFirebaseInfo,
  parseFirebaseConfigInput,
  refreshCurrentUser,
  resendVerificationEmail,
  signInWithEmail,
  signInWithGooglePopup,
  signOutFirebase,
  signUpWithEmail,
  getReferralUrl,
} from '../../services/firebaseClient';
import type { CloudUserProfile, FirebaseWebConfig } from '../../types/devnova';

interface FirebaseAuthModalProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  profile: CloudUserProfile | null;
  savedFirebaseConfigJson: string;
  onApplyFirebaseConfig: (rawJson: string | null) => Promise<void>;
  onOpenUpgradeModal: () => void;
  onAuthUpdated: (user: User | null) => Promise<void>;
}

export function FirebaseAuthModal({
  open,
  onClose,
  user,
  profile,
  savedFirebaseConfigJson,
  onApplyFirebaseConfig,
  onOpenUpgradeModal,
  onAuthUpdated,
}: FirebaseAuthModalProps) {
  const [tab, setTab] = useState<'account' | 'config'>('account');
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [referralUrl,setReferralUrl]=useState('');

  const activeInfo = getActiveFirebaseInfo();
  const [configDraft, setConfigDraft] = useState<string>(savedFirebaseConfigJson || '');

  useEffect(() => { if (open && user) void getReferralUrl(user.uid).then(setReferralUrl); }, [open,user]);

  useEffect(() => {
    if (open) {
      setError(null);
      setNotice(null);
      setConfigDraft(savedFirebaseConfigJson || '');
    }
  }, [open, savedFirebaseConfigJson]);

  if (!open) return null;

  const currentConfig: FirebaseWebConfig = activeInfo.config;

  const handleGoogleSignIn = async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const loggedIn = await signInWithGooglePopup();
      await onAuthUpdated(loggedIn);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Google Sign-In failed. Check popup blockers or authorized domains in Firebase.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!email.trim() || !password) {
      setError('Enter both email and password.');
      return;
    }
    setBusy(true);
    try {
      if (authMode === 'signup') {
        const created = await signUpWithEmail(name, email, password);
        await onAuthUpdated(created);
        setNotice(
          'Account created! Verification email sent. Click the verification link in your inbox, then click "Refresh Status".'
        );
      } else {
        const signed = await signInWithEmail(email, password);
        await onAuthUpdated(signed);
        if (signed.emailVerified) {
          onClose();
        } else {
          setNotice('Signed in. Please verify your email address to activate cloud Firestore sync.');
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      if (msg.includes('operation-not-allowed')) {
        setError(
          'Email/Password login is not enabled yet in Firebase Console (Authentication → Sign-in method → Email/Password). Use "Continue with Google" for instant 1-click login or enable Email/Password in Firebase Console.'
        );
      } else {
        setError(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleApplyConfig = async () => {
    setError(null);
    setNotice(null);
    const parsed = parseFirebaseConfigInput(configDraft);
    if (!parsed) {
      setError(
        'Paste a valid Firebase Web Config JSON containing apiKey, authDomain, projectId, and appId.'
      );
      return;
    }
    setBusy(true);
    try {
      await onApplyFirebaseConfig(JSON.stringify(parsed, null, 2));
      setNotice(`Connected to custom Firebase project "${parsed.projectId}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to initialize custom Firebase config.');
    } finally {
      setBusy(false);
    }
  };

  const handleResetConfig = async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await onApplyFirebaseConfig(null);
      setConfigDraft('');
      setNotice('Switched back to built-in provisioned Firebase project.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset Firebase config.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg dn-glass border rounded-2xl overflow-hidden shadow-2xl dn-accent-glow text-xs"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--dn-border)] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center text-white"
              style={{ backgroundColor: 'var(--dn-accent)' }}
            >
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[var(--dn-text)]">
                DevNova Account & Cloud Sync
              </h2>
              <p className="text-[11px] text-[var(--dn-muted)]">
                Firebase Authentication, Build Credits & Pro Membership
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[var(--dn-muted)] hover:text-[var(--dn-text)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sub-Tabs */}
        <div className="px-5 pt-3 flex items-center gap-2 border-b border-[var(--dn-border)] pb-3">
          <button
            type="button"
            onClick={() => setTab('account')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium ${
              tab === 'account' ? 'dn-surface-2 border text-[var(--dn-text)]' : 'text-[var(--dn-muted)]'
            }`}
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>{user ? 'Profile & Plan' : 'Sign In / Sign Up'}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('config')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium ${
              tab === 'config' ? 'dn-surface-2 border text-[var(--dn-text)]' : 'text-[var(--dn-muted)]'
            }`}
          >
            <Settings2 className="w-3.5 h-3.5" />
            <span>Firebase Config</span>
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
          {error && (
            <div className="p-3 rounded-xl bg-red-950/35 border border-red-700/50 text-red-300 leading-relaxed">
              {error}
            </div>
          )}
          {notice && (
            <div className="p-3 rounded-xl bg-emerald-950/35 border border-emerald-700/50 text-emerald-300 leading-relaxed">
              {notice}
            </div>
          )}

          {tab === 'account' ? (
            user ? (
              <div className="space-y-4">
                <div className="p-4 rounded-xl dn-surface-2 border space-y-2"><div className="font-semibold text-[var(--dn-text)]">Refer a Friend</div><p className="text-[11px] text-[var(--dn-muted)]">Share your link. When a new user verifies their account through it, you receive 2 extra APK build credits.</p><div className="flex gap-2"><input readOnly value={referralUrl} className="min-w-0 flex-1 dn-glass border rounded-lg px-2 py-2 text-[10px] font-mono"/><button type="button" onClick={()=>{if(referralUrl)void navigator.clipboard.writeText(referralUrl);}} className="px-3 rounded-lg text-white text-xs" style={{backgroundColor:'var(--dn-accent)'}}>Copy</button></div></div>
                <div className="p-4 rounded-xl dn-surface-2 border flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {user.photoURL ? (
                      <img
                        src={user.photoURL}
                        alt={user.displayName || 'User'}
                        referrerPolicy="no-referrer"
                        className="w-11 h-11 rounded-full object-cover border border-[var(--dn-border)] shrink-0"
                      />
                    ) : (
                      <div
                        className="w-11 h-11 rounded-full flex items-center justify-center text-white font-bold text-sm shrink-0"
                        style={{ backgroundColor: 'var(--dn-accent)' }}
                      >
                        {(user.displayName || user.email || 'D').slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-[var(--dn-text)] truncate">
                        {profile?.name || user.displayName || 'Developer'}
                      </div>
                      <div className="text-[11px] text-[var(--dn-muted)] truncate">{user.email}</div>
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full font-mono text-[11px] font-bold shrink-0 ${
                      profile?.plan === 'PRO'
                        ? 'dn-premium-pill text-white'
                        : 'dn-glass border text-[var(--dn-text)]'
                    }`}
                  >
                    {profile?.plan === 'PRO' ? 'PRO PLAN' : 'FREE PLAN'}
                  </span>
                </div>

                {!user.emailVerified && (
                  <div className="p-3.5 rounded-xl bg-amber-950/30 border border-amber-700/40 text-amber-200 space-y-2.5">
                    <div className="font-semibold">Email Verification Pending</div>
                    <p className="text-[11px] opacity-90">
                      Verify your email address via the link sent to {user.email} to enable Cloud Firestore profile & build credit syncing.
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            await resendVerificationEmail();
                            setNotice('Verification email resent.');
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Unable to resend email.');
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg dn-surface-2 border font-semibold"
                      >
                        Resend Email
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            const updated = await refreshCurrentUser();
                            await onAuthUpdated(updated);
                            if (updated?.emailVerified) {
                              setNotice('Email verified and synced with Cloud Firestore!');
                            } else {
                              setError('Still unverified — check your inbox and click the link first.');
                            }
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>I&apos;ve Verified — Refresh</span>
                      </button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-xl dn-surface-2 border">
                    <div className="text-[11px] text-[var(--dn-muted)]">APK / AAB Builds Left</div>
                    <div className="text-lg font-bold font-mono tabular-nums mt-1 text-[var(--dn-text)]">
                      {profile?.plan === 'PRO'
                        ? 'Unlimited'
                        : `${profile?.apkBuildsRemaining ?? 2} / 2`}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl dn-surface-2 border">
                    <div className="text-[11px] text-[var(--dn-muted)]">Subscription Status</div>
                    <div className="text-sm font-semibold mt-1 text-[var(--dn-text)]">
                      {profile?.plan === 'PRO'
                        ? `Pro (${profile.proPlanTier === 'yearly' ? 'Yearly' : 'Monthly'})`
                        : 'Free Starter'}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  {profile?.plan !== 'PRO' && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenUpgradeModal();
                      }}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-lg dn-premium-pill text-white font-semibold"
                    >
                      <Crown className="w-3.5 h-3.5" />
                      <span>Upgrade to Pro (₹299/mo)</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await signOutFirebase();
                        await onAuthUpdated(null);
                        onClose();
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg dn-surface-2 border text-red-400 font-semibold ml-auto"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleGoogleSignIn}
                  className="w-full py-2.5 px-4 rounded-xl bg-white text-slate-900 hover:bg-slate-100 border border-slate-300 font-semibold flex items-center justify-center gap-2.5 shadow-sm disabled:opacity-50"
                >
                  {busy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4 text-indigo-600" />
                  )}
                  <span>Continue with Google (1-Click Login)</span>
                </button>

                <div className="flex items-center gap-3 text-[11px] text-[var(--dn-muted)]">
                  <div className="flex-1 h-px bg-[var(--dn-border)]" />
                  <span>OR EMAIL &amp; PASSWORD</span>
                  <div className="flex-1 h-px bg-[var(--dn-border)]" />
                </div>

                <form onSubmit={handleEmailSubmit} className="space-y-3">
                  {authMode === 'signup' && (
                    <div className="relative">
                      <UserIcon className="w-3.5 h-3.5 text-[var(--dn-muted)] absolute left-3 top-2.5" />
                      <input
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Full Name"
                        className="w-full dn-surface-2 border rounded-lg pl-9 pr-3 py-2 text-[var(--dn-text)]"
                      />
                    </div>
                  )}
                  <div className="relative">
                    <Mail className="w-3.5 h-3.5 text-[var(--dn-muted)] absolute left-3 top-2.5" />
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="developer@domain.com"
                      required
                      className="w-full dn-surface-2 border rounded-lg pl-9 pr-3 py-2 text-[var(--dn-text)]"
                    />
                  </div>
                  <div className="relative">
                    <Lock className="w-3.5 h-3.5 text-[var(--dn-muted)] absolute left-3 top-2.5" />
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Password (min 6 characters)"
                      required
                      className="w-full dn-surface-2 border rounded-lg pl-9 pr-3 py-2 text-[var(--dn-text)]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full py-2.5 rounded-xl text-white font-semibold disabled:opacity-50"
                    style={{ backgroundColor: 'var(--dn-accent)' }}
                  >
                    {busy
                      ? 'Please wait...'
                      : authMode === 'signin'
                      ? 'Sign In with Email'
                      : 'Create Free Account (2 Free APK Builds)'}
                  </button>
                </form>

                <div className="text-center text-[11px] text-[var(--dn-muted)]">
                  {authMode === 'signin' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setAuthMode('signup');
                      }}
                      className="hover:underline"
                      style={{ color: 'var(--dn-accent)' }}
                    >
                      New to DevNova AI? Create an account with 2 Free APK Builds
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setAuthMode('signin');
                      }}
                      className="hover:underline"
                      style={{ color: 'var(--dn-accent)' }}
                    >
                      Already have an account? Sign in
                    </button>
                  )}
                </div>
              </div>
            )
          ) : (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl dn-surface-2 border space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[var(--dn-text)] flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    <span>
                      {activeInfo.isCustom
                        ? 'Active: Custom Firebase Config'
                        : 'Active: Built-In Provisioned Firebase'}
                    </span>
                  </span>
                  <span className="font-mono text-[11px] text-[var(--dn-muted)]">
                    {currentConfig.projectId}
                  </span>
                </div>
                <div className="text-[11px] text-[var(--dn-muted)] font-mono truncate">
                  Auth Domain: {currentConfig.authDomain}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[11px] font-medium text-[var(--dn-muted)]">
                  Paste Custom Firebase Config JSON (optional — synced with Secrets Vault)
                </label>
                <textarea
                  rows={7}
                  value={configDraft}
                  onChange={(e) => setConfigDraft(e.target.value)}
                  placeholder={`{\n  "apiKey": "AIza...",\n  "authDomain": "your-app.firebaseapp.com",\n  "projectId": "your-app",\n  "appId": "1:123:web:abc",\n  "firestoreDatabaseId": "(default)"\n}`}
                  spellCheck={false}
                  className="w-full dn-surface-2 border rounded-xl p-3 font-mono text-[11px] text-[var(--dn-text)]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleResetConfig}
                  className="px-3 py-1.5 rounded-lg dn-surface-2 border font-medium text-[var(--dn-muted)] hover:text-[var(--dn-text)]"
                >
                  Use Provisioned Default
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleApplyConfig}
                  className="px-4 py-1.5 rounded-lg text-white font-semibold"
                  style={{ backgroundColor: 'var(--dn-accent)' }}
                >
                  Save &amp; Connect Firebase
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
