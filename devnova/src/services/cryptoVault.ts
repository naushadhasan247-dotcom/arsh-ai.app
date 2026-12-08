import sodium from 'libsodium-wrappers';
import type { VaultSecrets } from '../types/devnova';

const IDB_NAME = 'devnova_vault_idb_v1';
const IDB_STORE = 'encrypted_vaults';
const IDB_RECORD_KEY = 'primary_vault';
const IDB_SETTINGS_KEY = 'app_settings_state';
const LEGACY_LS_KEY = 'devnova_encrypted_vault_v1';

export const EMPTY_VAULT: VaultSecrets = {
  githubAccessToken: '',
  keystoreBase64: '',
  keystorePassword: '',
  keyAlias: '',
  keyPassword: '',
  telegramWebhookUrl: '',
  whatsappWebhookUrl: '',
  supabaseUrl: '',
  supabaseAnonKey: '',
  firebaseConfigJson: '',
  admobAppId: '',
  admobBannerId: '',
  admobInterstitialId: '',
  customAppConfigIds: '',
  razorpayKeyId: '',
  stripePublishableKey: '',
  kmsProvider: 'gcp-kms',
  kmsMasterKeyId: 'projects/devnova-kms/locations/global/keyRings/vault/cryptoKeys/dek-wrap-v1',
  isolatedSecrets: [],
  aiKeys: [],
};

interface EncryptedVaultEnvelope {
  v: 2;
  salt: string;
  iv: string;
  ct: string;
  updatedAt: number;
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser context.'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB vault.'));
  });
}

async function idbGetEnvelope(): Promise<EncryptedVaultEnvelope | null> {
  try {
    const db = await openVaultDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(IDB_RECORD_KEY);
      req.onsuccess = () => resolve((req.result as EncryptedVaultEnvelope) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

async function idbPutEnvelope(envelope: EncryptedVaultEnvelope): Promise<void> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    const store = tx.objectStore(IDB_STORE);
    const req = store.put(envelope, IDB_RECORD_KEY);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error || new Error('Failed to write encrypted vault to IndexedDB.'));
  });
}

async function idbDeleteEnvelope(): Promise<void> {
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const req = store.delete(IDB_RECORD_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore if unavailable
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  if (!crypto?.subtle) {
    throw new Error('Web Crypto API is unavailable in this browser context.');
  }
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations: 250000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function hasEncryptedVaultAsync(): Promise<boolean> {
  const env = await idbGetEnvelope();
  if (env && env.ct && env.iv && env.salt) return true;
  try {
    const legacy = localStorage.getItem(LEGACY_LS_KEY);
    return Boolean(legacy && JSON.parse(legacy).ct);
  } catch {
    return false;
  }
}

export function hasEncryptedVault(): boolean {
  try {
    const raw = localStorage.getItem(LEGACY_LS_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Partial<EncryptedVaultEnvelope>;
    return Boolean(parsed && parsed.ct && parsed.iv && parsed.salt);
  } catch {
    return false;
  }
}

export async function saveEncryptedVault(secrets: VaultSecrets, passphrase: string): Promise<void> {
  if (passphrase.length < 8) {
    throw new Error('Master passphrase must be at least 8 characters.');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt);
  const plaintext = new TextEncoder().encode(JSON.stringify(secrets));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext)
  );
  const envelope: EncryptedVaultEnvelope = {
    v: 2,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ct: bytesToBase64(ciphertext),
    updatedAt: Date.now(),
  };
  await idbPutEnvelope(envelope);
  try {
    localStorage.setItem(LEGACY_LS_KEY, JSON.stringify({ v: 2, hasIdb: true, updatedAt: envelope.updatedAt }));
  } catch {
    // ignore localStorage quota fallback
  }
}

export async function unlockEncryptedVault(passphrase: string): Promise<VaultSecrets> {
  let envelope = await idbGetEnvelope();
  if (!envelope) {
    const raw = localStorage.getItem(LEGACY_LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as EncryptedVaultEnvelope;
      if (parsed.ct && parsed.iv && parsed.salt) {
        envelope = parsed;
      }
    }
  }
  if (!envelope) {
    throw new Error('No AES-256 encrypted vault found in IndexedDB.');
  }
  const key = await deriveAesKey(passphrase, base64ToBytes(envelope.salt));
  try {
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64ToBytes(envelope.iv) as unknown as BufferSource },
      key,
      base64ToBytes(envelope.ct) as unknown as BufferSource
    );
    const parsed = JSON.parse(new TextDecoder().decode(decrypted)) as Partial<VaultSecrets>;
    return { ...EMPTY_VAULT, ...parsed };
  } catch {
    throw new Error('Invalid passphrase — unable to decrypt IndexedDB vault.');
  }
}

export async function saveSettingsToIdb<T>(settings: T): Promise<void> {
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const req = store.put(settings, IDB_SETTINGS_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // fallback silently to localStorage if IDB restricted
  }
}

export async function loadSettingsFromIdb<T>(): Promise<T | null> {
  try {
    const db = await openVaultDb();
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(IDB_SETTINGS_KEY);
      req.onsuccess = () => resolve((req.result as T) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function clearEncryptedVault(): Promise<void> {
  await idbDeleteEnvelope();
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(IDB_SETTINGS_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {}
  localStorage.removeItem(LEGACY_LS_KEY);
}

export async function encryptForGitHubSecret(
  secretValue: string,
  repoPublicKeyBase64: string
): Promise<string> {
  await sodium.ready;
  const binKey = sodium.from_base64(repoPublicKeyBase64, sodium.base64_variants.ORIGINAL);
  const binSec = sodium.from_string(secretValue);
  const encryptedBytes = sodium.crypto_box_seal(binSec, binKey);
  return sodium.to_base64(encryptedBytes, sodium.base64_variants.ORIGINAL);
}

export function detectSecretLeaks(files: Array<{ path: string; content: string }>): Array<{
  path: string;
  line: number;
  rule: string;
  preview: string;
}> {
  const rules: Array<[string, RegExp]> = [
    ['Google API Key', /AIza[0-9A-Za-z_\-]{35}/],
    ['OpenAI / OpenRouter Key', /\bsk-(?:proj-|or-v1-)?[A-Za-z0-9_\-]{20,}/],
    ['Anthropic Key', /\bsk-ant-[A-Za-z0-9_\-]{20,}/],
    ['GitHub Token', /\b(?:ghp_|github_pat_)[A-Za-z0-9_]{20,}/],
    ['AWS Access Key', /\bAKIA[0-9A-Z]{16}\b/],
    ['Supabase service_role', /service_role/i],
    ['Private Key Block', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ];

  const leaks: Array<{ path: string; line: number; rule: string; preview: string }> = [];
  for (const f of files) {
    if (f.content.length > 200000) continue;
    const lines = f.content.split('\n');
    lines.forEach((lineText, idx) => {
      for (const [rule, regex] of rules) {
        const m = lineText.match(regex);
        if (m) {
          leaks.push({
            path: f.path,
            line: idx + 1,
            rule,
            preview: m[0].slice(0, 8) + '••••••••',
          });
        }
      }
    });
  }
  return leaks;
}
