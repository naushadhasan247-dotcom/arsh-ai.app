import { initializeApp, getApps, deleteApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  sendEmailVerification,
  signOut,
  onAuthStateChanged,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  updateDoc,
  collection,
  query,
  limit,
  writeBatch,
  serverTimestamp,
  Timestamp,
  runTransaction,
  increment,
  type Firestore,
} from 'firebase/firestore';
import defaultAppletConfig from '../../firebase-applet-config.json';
import type {
  CloudPaymentRecord,
  CloudUserProfile,
  FirebaseWebConfig,
  UserPlan,
} from '../types/devnova';

export const OWNER_ADMIN_EMAIL = 'noushadalam5507@gmail.com';
const CUSTOM_APP_NAME = 'devnova-custom-client';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

let activeApp: FirebaseApp = initializeApp(defaultAppletConfig);
let activeAuth: Auth = getAuth(activeApp);
let activeDb: Firestore = getFirestore(
  activeApp,
  defaultAppletConfig.firestoreDatabaseId || '(default)'
);
let activeConfig: FirebaseWebConfig = {
  apiKey: defaultAppletConfig.apiKey,
  authDomain: defaultAppletConfig.authDomain,
  projectId: defaultAppletConfig.projectId,
  appId: defaultAppletConfig.appId,
  firestoreDatabaseId: defaultAppletConfig.firestoreDatabaseId,
  storageBucket: defaultAppletConfig.storageBucket,
  messagingSenderId: defaultAppletConfig.messagingSenderId,
};
let activeIsCustom = false;

function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: activeAuth.currentUser?.uid,
      email: activeAuth.currentUser?.email,
      emailVerified: activeAuth.currentUser?.emailVerified,
      isAnonymous: activeAuth.currentUser?.isAnonymous,
      tenantId: activeAuth.currentUser?.tenantId,
      providerInfo:
        activeAuth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(activeDb, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    return true;
  }
}

void testConnection();

export function getDefaultFirebaseConfig(): FirebaseWebConfig {
  return {
    apiKey: defaultAppletConfig.apiKey,
    authDomain: defaultAppletConfig.authDomain,
    projectId: defaultAppletConfig.projectId,
    appId: defaultAppletConfig.appId,
    firestoreDatabaseId: defaultAppletConfig.firestoreDatabaseId,
    storageBucket: defaultAppletConfig.storageBucket,
    messagingSenderId: defaultAppletConfig.messagingSenderId,
  };
}

export function getActiveFirebaseInfo() {
  return {
    app: activeApp,
    auth: activeAuth,
    db: activeDb,
    config: activeConfig,
    isCustom: activeIsCustom,
  };
}

export function parseFirebaseConfigInput(rawInput: string): FirebaseWebConfig | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  try {
    // Allow either pure JSON or pasted JS object literal snippet
    const jsonNormalized = trimmed
      .replace(/^(?:export\s+)?(?:const|let|var)\s+\w+\s*=\s*/, '')
      .replace(/;\s*$/, '')
      .replace(/([{,]\s*)([A-Za-z0-9_]+)\s*:/g, '$1"$2":')
      .replace(/'/g, '"');
    const parsed = JSON.parse(jsonNormalized) as Partial<FirebaseWebConfig>;
    if (parsed.apiKey && parsed.authDomain && parsed.projectId && parsed.appId) {
      return {
        apiKey: String(parsed.apiKey).trim(),
        authDomain: String(parsed.authDomain).trim(),
        projectId: String(parsed.projectId).trim(),
        appId: String(parsed.appId).trim(),
        firestoreDatabaseId: parsed.firestoreDatabaseId
          ? String(parsed.firestoreDatabaseId).trim()
          : undefined,
        storageBucket: parsed.storageBucket ? String(parsed.storageBucket).trim() : undefined,
        messagingSenderId: parsed.messagingSenderId
          ? String(parsed.messagingSenderId).trim()
          : undefined,
      };
    }
  } catch {
    return null;
  }
  return null;
}

export async function switchFirebaseConfig(
  customConfig: FirebaseWebConfig | null
): Promise<{ config: FirebaseWebConfig; isCustom: boolean }> {
  if (!customConfig) {
    activeApp = getApps().find((a) => a.name === '[DEFAULT]') || initializeApp(defaultAppletConfig);
    activeAuth = getAuth(activeApp);
    activeDb = getFirestore(
      activeApp,
      defaultAppletConfig.firestoreDatabaseId || '(default)'
    );
    activeConfig = getDefaultFirebaseConfig();
    activeIsCustom = false;
    await testConnection();
    return { config: activeConfig, isCustom: false };
  }

  const existingCustom = getApps().find((a) => a.name === CUSTOM_APP_NAME);
  if (existingCustom) {
    await deleteApp(existingCustom).catch(() => {});
  }

  const customApp = initializeApp(
    {
      apiKey: customConfig.apiKey,
      authDomain: customConfig.authDomain,
      projectId: customConfig.projectId,
      appId: customConfig.appId,
      storageBucket: customConfig.storageBucket,
      messagingSenderId: customConfig.messagingSenderId,
    },
    CUSTOM_APP_NAME
  );
  activeApp = customApp;
  activeAuth = getAuth(customApp);
  activeDb = getFirestore(customApp, customConfig.firestoreDatabaseId || '(default)');
  activeConfig = { ...customConfig };
  activeIsCustom = true;
  await testConnection();
  return { config: activeConfig, isCustom: true };
}

export function subscribeFirebaseAuth(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(activeAuth, callback);
}

export function isOwnerAdminUser(user: User | null): boolean {
  if (!user || !user.email) return false;
  return user.email.toLowerCase() === OWNER_ADMIN_EMAIL && user.emailVerified;
}

export async function signInWithGooglePopup(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(activeAuth, provider);
  return cred.user;
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  const cred = await signInWithEmailAndPassword(activeAuth, email.trim(), password);
  return cred.user;
}

export async function signUpWithEmail(
  name: string,
  email: string,
  password: string
): Promise<User> {
  const cred = await createUserWithEmailAndPassword(activeAuth, email.trim(), password);
  if (name.trim()) {
    await updateProfile(cred.user, { displayName: name.trim().slice(0, 120) }).catch(() => {});
  }
  await sendEmailVerification(cred.user).catch(() => {});
  return cred.user;
}

export async function resendVerificationEmail(): Promise<void> {
  if (!activeAuth.currentUser) {
    throw new Error('Sign in first to resend a verification email.');
  }
  await sendEmailVerification(activeAuth.currentUser);
}

export async function refreshCurrentUser(): Promise<User | null> {
  if (!activeAuth.currentUser) return null;
  await activeAuth.currentUser.reload();
  return activeAuth.currentUser;
}

export async function signOutFirebase(): Promise<void> {
  await signOut(activeAuth);
}

function toMs(ts: unknown): number {
  if (ts instanceof Timestamp) return ts.toMillis();
  if (ts && typeof ts === 'object' && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

function mapUserDoc(uid: string, data: Record<string, unknown>): CloudUserProfile {
  return {
    uid: String(data.uid || uid),
    email: String(data.email || ''),
    name: String(data.name || 'Developer'),
    photoUrl: String(data.photoUrl || ''),
    plan: data.plan === 'PRO' ? 'PRO' : 'FREE',
    apkBuildsRemaining:
      typeof data.apkBuildsRemaining === 'number' ? data.apkBuildsRemaining : 2,
    proPlanTier:
      data.proPlanTier === 'monthly' || data.proPlanTier === 'yearly'
        ? data.proPlanTier
        : 'none',
    proPaymentId: String(data.proPaymentId || ''),
    createdAtMs: toMs(data.createdAt),
    updatedAtMs: toMs(data.updatedAt),
  };
}

export async function ensureUserProfileDoc(user: User): Promise<CloudUserProfile> {
  const safeName = (user.displayName || user.email?.split('@')[0] || 'DevNova Builder')
    .trim()
    .slice(0, 120);
  const safeEmail = (user.email || 'user@devnova.local').trim().slice(0, 254);
  const safePhoto = (user.photoURL || '').trim().slice(0, 1000);

  if (!user.emailVerified) {
    return {
      uid: user.uid,
      email: safeEmail,
      name: safeName,
      photoUrl: safePhoto,
      plan: 'FREE',
      apkBuildsRemaining: 2,
      proPlanTier: 'none',
      proPaymentId: '',
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    };
  }

  const userRef = doc(activeDb, 'users', user.uid);
  const path = `users/${user.uid}`;
  let snap;
  try {
    snap = await getDoc(userRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }

  if (snap.exists()) {
    const mapped = mapUserDoc(user.uid, snap.data() as Record<string, unknown>);
    if (
      (safeName && mapped.name !== safeName) ||
      (safePhoto && mapped.photoUrl !== safePhoto)
    ) {
      try {
        await updateDoc(userRef, {
          name: safeName,
          photoUrl: safePhoto,
          updatedAt: serverTimestamp(),
        });
        return { ...mapped, name: safeName, photoUrl: safePhoto, updatedAtMs: Date.now() };
      } catch {
        return mapped;
      }
    }
    return mapped;
  }

  const newProfilePayload = {
    uid: user.uid,
    email: safeEmail,
    name: safeName,
    photoUrl: safePhoto,
    plan: 'FREE' as const,
    apkBuildsRemaining: 2,
    proPlanTier: 'none' as const,
    proPaymentId: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const referralUid = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('ref') || '' : '';
    if (referralUid && referralUid !== user.uid && /^[A-Za-z0-9_-]{1,128}$/.test(referralUid)) {
      const referrerRef = doc(activeDb, 'users', referralUid);
      const batch = writeBatch(activeDb);
      batch.set(userRef, newProfilePayload);
      batch.set(doc(activeDb, 'referrals', user.uid), { referredUid: user.uid, referrerUid: referralUid, createdAt: serverTimestamp() });
      batch.update(referrerRef, { apkBuildsRemaining: increment(2), updatedAt: serverTimestamp() });
      try { await batch.commit(); } catch { await setDoc(userRef, newProfilePayload); }
    } else {
      await setDoc(userRef, newProfilePayload);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }

  return {
    uid: user.uid,
    email: safeEmail,
    name: safeName,
    photoUrl: safePhoto,
    plan: 'FREE',
    apkBuildsRemaining: 2,
    proPlanTier: 'none',
    proPaymentId: '',
    createdAtMs: Date.now(),
    updatedAtMs: Date.now(),
  };
}

export async function decrementFreeApkBuildCredit(uid: string): Promise<number> {
  const userRef = doc(activeDb, 'users', uid);
  const path = `users/${uid}`;
  let snap;
  try {
    snap = await getDoc(userRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
  if (!snap.exists()) {
    throw new Error('User profile document not found in Firestore.');
  }
  const current = snap.data() as { plan?: string; apkBuildsRemaining?: number };
  if (current.plan === 'PRO') return 999;
  const remaining = typeof current.apkBuildsRemaining === 'number' ? current.apkBuildsRemaining : 0;
  if (remaining <= 0) {
    throw new Error('No free APK build credits remaining.');
  }
  const nextRemaining = remaining - 1;
  try {
    await updateDoc(userRef, {
      apkBuildsRemaining: nextRemaining,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
  return nextRemaining;
}

export async function upgradeUserToProAtomic(params: {
  user: User;
  tier: 'monthly' | 'yearly';
  amountInr: number;
  razorpayPaymentId: string;
  razorpayOrderId: string;
}): Promise<{ profile: CloudUserProfile; payment: CloudPaymentRecord }> {
  const { user, tier, amountInr, razorpayPaymentId, razorpayOrderId } = params;
  if (!user.emailVerified) {
    throw new Error('Please verify your email address before activating a Pro subscription.');
  }

  const sanitizedRzpId = razorpayPaymentId.trim();
  const paymentId = `paydoc_${sanitizedRzpId.replace(/[^a-zA-Z0-9_-]/g, '')}_${Date.now()}`.slice(
    0,
    120
  );
  const userRef = doc(activeDb, 'users', user.uid);
  const payRef = doc(activeDb, 'payments', paymentId);
  const safeName = (user.displayName || user.email?.split('@')[0] || 'DevNova Builder')
    .trim()
    .slice(0, 120);
  const safeEmail = (user.email || 'user@devnova.local').trim().slice(0, 254);

  const batch = writeBatch(activeDb);
  batch.set(payRef, {
    paymentId,
    uid: user.uid,
    userEmail: safeEmail,
    userName: safeName,
    plan: 'PRO',
    tier,
    amountInr,
    currency: 'INR',
    razorpayPaymentId: sanitizedRzpId,
    razorpayOrderId: razorpayOrderId.trim().slice(0, 80),
    status: 'captured',
    createdAt: serverTimestamp(),
  });
  batch.update(userRef, {
    plan: 'PRO',
    proPlanTier: tier,
    proPaymentId: paymentId,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${user.uid} & payments/${paymentId}`);
  }

  const updated = await ensureUserProfileDoc(user);
  return {
    profile: {
      ...updated,
      plan: 'PRO',
      proPlanTier: tier,
      proPaymentId: paymentId,
    },
    payment: {
      paymentId,
      uid: user.uid,
      userEmail: safeEmail,
      userName: safeName,
      plan: 'PRO',
      tier,
      amountInr,
      currency: 'INR',
      razorpayPaymentId: sanitizedRzpId,
      razorpayOrderId: razorpayOrderId.trim().slice(0, 80),
      status: 'captured',
      createdAtMs: Date.now(),
    },
  };
}


export interface UpiPaymentRecord {
  id: string; uid: string; userEmail: string; userName: string; plan: 'PRO'; tier: 'monthly' | 'yearly';
  amountInr: number; utr: string; status: 'pending' | 'approved' | 'rejected'; createdAtMs: number;
}

export async function getPublicPaymentSettings(): Promise<{ upiId: string; payeeName: string }> {
  const snap = await getDoc(doc(activeDb, 'settings', 'payment'));
  if (!snap.exists()) return { upiId: '', payeeName: '' };
  const d = snap.data();
  return { upiId: String(d.upiId || ''), payeeName: String(d.payeeName || '') };
}

export async function saveOwnerPaymentSettings(upiId: string, payeeName: string): Promise<void> {
  await setDoc(doc(activeDb, 'settings', 'payment'), { upiId: upiId.trim(), payeeName: payeeName.trim(), updatedAt: serverTimestamp() }, { merge: true });
}

export async function submitUpiPayment(user: User, tier: 'monthly' | 'yearly', utr: string): Promise<void> {
  if (!user.emailVerified) throw new Error('Verify your email before submitting payment.');
  if (!/^\d{12}$/.test(utr.trim())) throw new Error('Enter a valid 12-digit UTR number.');
  const id = `upi_${user.uid}_${Date.now()}`;
  await setDoc(doc(activeDb, 'upi_payments', id), {
    uid: user.uid, userEmail: user.email || '', userName: user.displayName || user.email?.split('@')[0] || 'DevNova user',
    plan: 'PRO', tier, amountInr: tier === 'yearly' ? 999 : 299, utr: utr.trim(), status: 'pending', createdAt: serverTimestamp(),
  });
}

export async function fetchPendingUpiPayments(): Promise<UpiPaymentRecord[]> {
  const snap = await getDocs(query(collection(activeDb, 'upi_payments'), limit(200)));
  return snap.docs.map(d => { const x=d.data(); return { id:d.id, uid:String(x.uid||''), userEmail:String(x.userEmail||''), userName:String(x.userName||''), plan:'PRO' as const, tier:x.tier==='yearly'?'yearly':'monthly', amountInr:Number(x.amountInr||0), utr:String(x.utr||''), status:(x.status||'pending') as UpiPaymentRecord['status'], createdAtMs:toMs(x.createdAt) }; }).filter(x=>x.status==='pending').sort((a,b)=>a.createdAtMs-b.createdAtMs);
}

export async function reviewUpiPayment(payment: UpiPaymentRecord, approve: boolean): Promise<void> {
  const paymentRef=doc(activeDb,'upi_payments',payment.id); const userRef=doc(activeDb,'users',payment.uid);
  await runTransaction(activeDb, async tx => {
    const p=await tx.get(paymentRef); const u=await tx.get(userRef);
    if (!p.exists() || p.data().status !== 'pending' || !u.exists()) throw new Error('Payment is no longer pending or user profile is missing.');
    tx.update(paymentRef,{ status:approve?'approved':'rejected', reviewedAt:serverTimestamp() });
    if (approve) tx.update(userRef,{ plan:'PRO', proPlanTier:payment.tier, proPaymentId:payment.id, updatedAt:serverTimestamp() });
  });
}

export async function createPromoCode(code: string, uses: number): Promise<void> {
  const normalized=code.trim().toUpperCase(); if (!/^[A-Z0-9_-]{4,24}$/.test(normalized)) throw new Error('Use 4–24 letters, numbers, _ or -.');
  await setDoc(doc(activeDb,'promo_codes',normalized),{ code:normalized, active:true, remainingUses:Math.max(1,Math.min(10000,Math.floor(uses))), createdAt:serverTimestamp() });
}

export async function redeemPromoCode(user: User, code: string): Promise<void> {
  if (!user.emailVerified) throw new Error('Verify your email before redeeming a code.');
  const codeId=code.trim().toUpperCase(); const promoRef=doc(activeDb,'promo_codes',codeId); const userRef=doc(activeDb,'users',user.uid); const redemptionRef=doc(activeDb,'promo_redemptions',`${codeId}_${user.uid}`);
  await runTransaction(activeDb,async tx=>{ const [promo,profile,used]=await Promise.all([tx.get(promoRef),tx.get(userRef),tx.get(redemptionRef)]); if(!promo.exists()||!promo.data().active||Number(promo.data().remainingUses)<1) throw new Error('This promo code is invalid or expired.'); if(used.exists()) throw new Error('You have already used this code.'); if(!profile.exists()) throw new Error('User profile not found.'); tx.update(promoRef,{remainingUses:Number(promo.data().remainingUses)-1}); tx.set(redemptionRef,{uid:user.uid,code:codeId,createdAt:serverTimestamp()}); tx.update(userRef,{plan:'PRO',proPlanTier:'monthly',proPaymentId:codeId,updatedAt:serverTimestamp()}); });
}

export async function getReferralUrl(uid: string): Promise<string> { return `${window.location.origin}/?ref=${encodeURIComponent(uid)}`; }

export async function fetchUserPayments(uid: string): Promise<CloudPaymentRecord[]> {
  const path = 'payments';
  try {
    const q = query(collection(activeDb, path), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          paymentId: String(data.paymentId || d.id),
          uid: String(data.uid || ''),
          userEmail: String(data.userEmail || ''),
          userName: String(data.userName || ''),
          plan: 'PRO' as const,
          tier: (data.tier === 'yearly' ? 'yearly' : 'monthly') as 'monthly' | 'yearly',
          amountInr: typeof data.amountInr === 'number' ? data.amountInr : 0,
          currency: 'INR' as const,
          razorpayPaymentId: String(data.razorpayPaymentId || ''),
          razorpayOrderId: String(data.razorpayOrderId || ''),
          status: 'captured' as const,
          createdAtMs: toMs(data.createdAt),
        };
      })
      .filter((p) => p.uid === uid)
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch {
    return [];
  }
}

export async function fetchAdminDashboardData(): Promise<{
  users: CloudUserProfile[];
  payments: CloudPaymentRecord[];
  totalUsers: number;
  activeProUsers: number;
  totalRevenueInr: number;
}> {
  let userSnap;
  try {
    userSnap = await getDocs(query(collection(activeDb, 'users'), limit(200)));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }

  let paySnap;
  try {
    paySnap = await getDocs(query(collection(activeDb, 'payments'), limit(200)));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'payments');
  }

  const users = userSnap.docs
    .map((d) => mapUserDoc(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => b.createdAtMs - a.createdAtMs);

  const payments: CloudPaymentRecord[] = paySnap.docs
    .map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        paymentId: String(data.paymentId || d.id),
        uid: String(data.uid || ''),
        userEmail: String(data.userEmail || ''),
        userName: String(data.userName || ''),
        plan: 'PRO' as const,
        tier: (data.tier === 'yearly' ? 'yearly' : 'monthly') as 'monthly' | 'yearly',
        amountInr: typeof data.amountInr === 'number' ? data.amountInr : 0,
        currency: 'INR' as const,
        razorpayPaymentId: String(data.razorpayPaymentId || ''),
        razorpayOrderId: String(data.razorpayOrderId || ''),
        status: 'captured' as const,
        createdAtMs: toMs(data.createdAt),
      };
    })
    .sort((a, b) => b.createdAtMs - a.createdAtMs);

  const activeProUsers = users.filter((u) => u.plan === 'PRO').length;
  const totalRevenueInr = payments.reduce((sum, p) => sum + p.amountInr, 0);

  return {
    users,
    payments,
    totalUsers: users.length,
    activeProUsers,
    totalRevenueInr,
  };
}

export async function adminUpdateUserPlan(
  targetUid: string,
  nextPlan: UserPlan,
  nextBuildsRemaining?: number
): Promise<void> {
  const path = `users/${targetUid}`;
  try {
    await updateDoc(doc(activeDb, 'users', targetUid), {
      plan: nextPlan,
      ...(typeof nextBuildsRemaining === 'number'
        ? { apkBuildsRemaining: Math.max(0, nextBuildsRemaining) }
        : {}),
      ...(nextPlan === 'PRO'
        ? { proPlanTier: 'monthly' }
        : { proPlanTier: 'none', proPaymentId: '' }),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}
