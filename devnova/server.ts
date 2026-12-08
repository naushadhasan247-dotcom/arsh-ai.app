import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import sodium from 'libsodium-wrappers';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Type, type GenerateContentParameters, type GenerateContentResponse } from '@google/genai';
import { registerExtraRoutes, installSecurityMonitor } from './serverExtras.ts';
import { registerAdminRoutes, installUsageGate, adminKeys, adminEnabled, recordProvider } from './adminPanel.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MODEL_PRIMARY = (process.env.GEMINI_MODEL || '').trim() || 'gemini-3.5-flash-lite';
// Free OpenRouter models (must end with :free), tried in this order. Override with OPENROUTER_MODEL (comma separated).
const OPENROUTER_FREE_MODELS = ['meta-llama/llama-3.3-70b-instruct:free', 'google/gemini-2.0-flash-exp:free'];
const OPENROUTER_FREE_MODEL = OPENROUTER_FREE_MODELS[0];
const AI_TIMEOUT_MS = Math.max(10_000, Number(process.env.AI_PROVIDER_TIMEOUT_MS || 90_000));

// ---------------------------------------------------------------------------
// Safe error handling helpers: every API error reaches the frontend as a plain string
// (never "[object Object]"), secrets are redacted, and nothing here can throw.
// ---------------------------------------------------------------------------
class AiProviderError extends Error {
  status?: number;
  provider?: string;
  constructor(message: string, status?: number, provider?: string) {
    super(message);
    this.name = 'AiProviderError';
    this.status = status;
    this.provider = provider;
  }
}

function redactSecrets(text: string): string {
  return text
    .replace(/([?&]key=)[^&\s"']+/gi, '$1[redacted]')
    .replace(/\bBearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer [redacted]')
    .replace(/\bAIza[0-9A-Za-z_\-]{20,}/g, '[redacted]')
    .replace(/\bsk-[A-Za-z0-9_\-]{16,}/g, '[redacted]')
    .replace(/\bgh[pousr]_[A-Za-z0-9]{20,}/g, '[redacted]');
}

function extractErrorMessage(err: unknown, depth = 0): string {
  if (err === null || err === undefined || depth > 4) return '';
  if (typeof err === 'string') {
    const t = err.trim();
    if (t.startsWith('{') || t.startsWith('[')) {
      try {
        const inner = extractErrorMessage(JSON.parse(t), depth + 1);
        if (inner) return inner;
      } catch { /* not JSON, use as is */ }
    }
    return t;
  }
  if (typeof err === 'number' || typeof err === 'boolean') return String(err);
  if (err instanceof Error) return extractErrorMessage(err.message, depth + 1) || err.name;
  if (typeof err === 'object') {
    const o = err as Record<string, unknown>;
    for (const key of ['message', 'error_description', 'error', 'detail', 'details', 'reason']) {
      if (key in o) {
        const m = extractErrorMessage(o[key], depth + 1);
        if (m) return m;
      }
    }
    try {
      const j = JSON.stringify(err);
      if (j && j !== '{}') return j.slice(0, 300);
    } catch { /* ignore */ }
  }
  return '';
}

function getErrorStatus(err: unknown): number | undefined {
  const o = err as { status?: unknown; statusCode?: unknown; code?: unknown; error?: { code?: unknown } } | null;
  for (const v of [o?.status, o?.statusCode, o?.code, o?.error?.code]) {
    const n = Number(v);
    if (Number.isInteger(n) && n >= 400 && n <= 599) return n;
  }
  if (err instanceof Error) {
    try {
      const parsed = JSON.parse(err.message) as { error?: { code?: unknown } };
      const n = Number(parsed?.error?.code);
      if (Number.isInteger(n) && n >= 400 && n <= 599) return n;
    } catch { /* message is not JSON */ }
    const m = /HTTP (\d{3})/.exec(err.message);
    if (m) return Number(m[1]);
  }
  return undefined;
}

function cleanErrorMessage(error: unknown, fallback: string): string {
  const msg = redactSecrets(extractErrorMessage(error) || fallback).replace(/\s+/g, ' ').trim();
  return (msg || fallback).slice(0, 600);
}

function sendApiError(res: express.Response, error: unknown, fallback: string): void {
  const message = cleanErrorMessage(error, fallback);
  const upstream = getErrorStatus(error);
  let status = 500;
  if (upstream === 429) status = 429;
  else if (upstream === 413) status = 413;
  else if (upstream === 400) status = 400;
  else if (upstream === 408 || upstream === 504) status = 504;
  else if (upstream && upstream >= 400) status = 502;
  console.error(`[api-error] ${res.req?.method || ''} ${res.req?.originalUrl || ''} -> ${status}: ${message}`);
  if (res.headersSent) return;
  try {
    res.status(status).json({ error: message });
  } catch (sendErr) {
    console.error('[api-error] failed to send error response:', extractErrorMessage(sendErr));
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new AiProviderError(`${label} (timed out after ${Math.round(ms / 1000)}s)`, 504)), ms);
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); }
    );
  });
}

async function readJsonResponse<T>(resp: Response, label: string): Promise<T> {
  const text = await resp.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new AiProviderError(`${label} returned a non-JSON response (HTTP ${resp.status}): ${redactSecrets(text.slice(0, 120))}`, resp.status >= 400 ? resp.status : 502, label);
  }
}

process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', cleanErrorMessage(reason, 'unknown rejection'));
});
process.on('uncaughtException', (err) => {
  console.error('[uncaughtException]', cleanErrorMessage(err, 'unknown exception'));
});

// ---------------------------------------------------------------------------
// BYOK (Bring Your Own Key): the browser sends the user's own AI key(s) with every /api/ai request.
// When present they are used INSTEAD of the server default keys (tried in order: active key first,
// then the user's other keys, so a rate-limited key switches to the next one immediately).
// The server default key is only used when the user supplied no key at all. Keys are request-scoped
// (AsyncLocalStorage), are never stored and never logged.
// ---------------------------------------------------------------------------
interface UserAiKey {
  provider: string;
  apiKey: string;
  modelName?: string;
  endpointUrl?: string;
}
const BYOK_PROVIDERS = new Set(['gemini', 'openrouter', 'mistral', 'openai', 'claude', 'deepseek', 'groq', 'custom']);
const userKeyStore = new AsyncLocalStorage<UserAiKey[]>();

function normalizeUserAiKey(raw: unknown): UserAiKey | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const provider = typeof r.provider === 'string' ? r.provider.trim().toLowerCase() : '';
  const apiKey = typeof r.apiKey === 'string' ? r.apiKey.trim() : '';
  if (!BYOK_PROVIDERS.has(provider) || apiKey.length < 8 || apiKey.length > 600 || /\s/.test(apiKey)) return null;
  const modelName = typeof r.modelName === 'string' && r.modelName.trim() ? r.modelName.trim().slice(0, 120) : undefined;
  const endpointUrl = typeof r.endpointUrl === 'string' && r.endpointUrl.trim() ? r.endpointUrl.trim().slice(0, 500) : undefined;
  return { provider, apiKey, modelName, endpointUrl };
}

function extractUserAiKeys(body: unknown): UserAiKey[] {
  if (!body || typeof body !== 'object') return [];
  const b = body as Record<string, unknown>;
  const out: UserAiKey[] = [];
  const seen = new Set<string>();
  const push = (raw: unknown) => {
    const k = normalizeUserAiKey(raw);
    if (k && !seen.has(`${k.provider}:${k.apiKey}`)) {
      seen.add(`${k.provider}:${k.apiKey}`);
      out.push(k);
    }
  };
  push(b.externalProvider); // explicit per-request choice first
  const byok = b.byok as { keys?: unknown } | undefined;
  if (byok && Array.isArray(byok.keys)) for (const k of byok.keys.slice(0, 12)) push(k);
  return out;
}

function getGeminiKeys(): string[] {
  const userKeys = userKeyStore.getStore();
  if (userKeys && userKeys.length) {
    return userKeys.filter((k) => k.provider === 'gemini').map((k) => k.apiKey);
  }
  // GEMINI_API_KEY may hold one key, or several separated by comma / semicolon / newline (tried in order).
  // Keys saved in the Super Admin panel win over the env keys; a provider disabled there returns no keys.
  const raw = process.env.GEMINI_API_KEY || '';
  return adminKeys('gemini', raw.split(/[\n,;]+/).map((key) => key.trim()).filter(Boolean));
}

// Free, key-less coding backup (OpenAI-compatible). Tried LAST so the coding chat keeps working with no API key at all.
// text.pollinations.ai/openai needs no key; with POLLINATIONS_API_KEY set, gen.pollinations.ai is used instead.
const POLLINATIONS_MODELS = (process.env.POLLINATIONS_MODELS || 'qwen-coder,openai').split(/[\n,;]+/).map((m) => m.trim()).filter(Boolean);

let warnedPaidOpenRouter = false;
function getOpenRouterModels(): string[] {
  const fromEnv = (process.env.OPENROUTER_MODEL || '').split(/[\n,;]+/).map((m) => m.trim()).filter(Boolean);
  const models = fromEnv.length ? fromEnv : OPENROUTER_FREE_MODELS;
  if (!warnedPaidOpenRouter) {
    warnedPaidOpenRouter = true;
    for (const m of models) if (!m.endsWith(':free')) console.warn(`[openrouter] model "${m}" does not end with ":free" and may be billed.`);
  }
  return models;
}

type ResilientGemini = {
  models: { generateContent: (params: GenerateContentParameters) => Promise<GenerateContentResponse> };
};

// Gemini client that automatically fails over across every key in GEMINI_API_KEY and has a timeout.
function getGeminiClient(): ResilientGemini {
  const keys = getGeminiKeys();
  if (!keys.length) {
    if (userKeyStore.getStore()?.length) {
      throw new AiProviderError('This action (image / vision / structured output) needs a Gemini key, but your active key is for another provider. Add or activate a Gemini key in the Key Manager.', 400, 'gemini');
    }
    throw new AiProviderError('GEMINI_API_KEY is not set on the server. Add it in Render -> Environment, or add your own key with the + (Add API Key) button.', 503, 'gemini');
  }
  return {
    models: {
      generateContent: async (params) => {
        let lastError: unknown;
        for (let i = 0; i < keys.length; i++) {
          try {
            const client = new GoogleGenAI({ apiKey: keys[i], httpOptions: { headers: { 'User-Agent': 'devnova-ai' } } });
            return await withTimeout(client.models.generateContent(params), AI_TIMEOUT_MS, `Gemini (${params.model})`);
          } catch (error) {
            lastError = error;
            const status = getErrorStatus(error);
            console.warn(`[gemini] key#${i + 1}/${keys.length} model=${params.model} status=${status ?? 'n/a'}: ${cleanErrorMessage(error, 'unknown error').slice(0, 250)}`);
            if (status === 404) break; // model not found: identical for every key
          }
        }
        throw lastError;
      },
    },
  };
}

function getModelPersonaInstruction(modelId: string): string {
  switch (modelId) {
    case 'claude':
      return 'Operate with architectural precision, clean refactoring discipline, and thorough edge-case reasoning.';
    case 'openai':
      return 'Operate with rapid full-stack pragmatism, clear step-by-step explanations, and complete runnable code.';
    case 'openrouter':
      return 'Operate as a multi-model software architect balancing concise UX design and clean build configurations.';
    case 'mistral':
      return 'Operate with high-efficiency, lean Android/Kotlin/Flutter/Web implementation and clear typing.';
    case 'deepseek':
      return 'Operate with deep algorithmic reasoning, strict compiler verification, and clean multi-file fixes.';
    case 'groq':
      return 'Operate with ultra-fast, concise, accurate code synthesis and immediate bug remediation.';
    case 'custom':
      return 'Operate as a specialized custom engineering model tailored to the active project stack.';
    case 'gemini':
    default:
      return 'Operate as a senior multi-platform mobile (Kotlin Jetpack Compose, Flutter, Android) and full-stack web architect.';
  }
}

interface ExternalProviderConfig {
  provider: string;
  apiKey: string;
  endpointUrl?: string;
  modelName?: string;
}

function normalizeOpenAiCompatibleUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (/\/(chat\/completions|completions|responses)$/i.test(trimmed)) {
    return trimmed;
  }
  return `${trimmed}/chat/completions`;
}

async function callExternalJson(
  cfg: ExternalProviderConfig,
  systemInstruction: string,
  promptWithSchemaHint: string
): Promise<{ parsed: Record<string, unknown>; tokensUsed: number }> {
  if (cfg.provider === 'gemini') {
    const customGemini = new GoogleGenAI({
      apiKey: cfg.apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    const response = await withTimeout(
      customGemini.models.generateContent({
        model: cfg.modelName || MODEL_PRIMARY,
        contents: promptWithSchemaHint,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
        },
      }),
      AI_TIMEOUT_MS,
      `Gemini (${cfg.modelName || MODEL_PRIMARY})`
    );
    const rawText = (response.text || '').trim();
    if (!rawText) {
      const blocked = response.promptFeedback?.blockReason ? ` (blocked: ${response.promptFeedback.blockReason})` : '';
      throw new AiProviderError(`Gemini (${cfg.modelName || MODEL_PRIMARY}) returned an empty response${blocked}.`, 502, 'gemini');
    }
    const parsed = safeJsonParse(rawText);
    return {
      parsed,
      tokensUsed: response.usageMetadata?.totalTokenCount || 400,
    };
  }

  if (cfg.provider === 'claude') {
    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: AbortSignal.timeout(AI_TIMEOUT_MS),
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': cfg.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: cfg.modelName || 'claude-3-7-sonnet-latest',
        max_tokens: 4096,
        system: systemInstruction,
        messages: [{ role: 'user', content: promptWithSchemaHint }],
      }),
    });
    const data = await readJsonResponse<{
      content?: Array<{ text?: string }>;
      error?: unknown;
      usage?: { input_tokens?: number; output_tokens?: number };
    }>(resp, 'Anthropic');
    if (!resp.ok) {
      throw new AiProviderError(extractErrorMessage(data.error) || `Anthropic API HTTP ${resp.status}`, resp.status, 'claude');
    }
    const raw = data.content?.[0]?.text || '{}';
    return {
      parsed: safeJsonParse(raw),
      tokensUsed: (data.usage?.input_tokens || 0) + (data.usage?.output_tokens || 0) || 400,
    };
  }

  const endpointMap: Record<string, { url: string; defaultModel: string }> = {
    openai: { url: 'https://api.openai.com/v1/chat/completions', defaultModel: 'gpt-4o-mini' },
    openrouter: { url: 'https://openrouter.ai/api/v1/chat/completions', defaultModel: OPENROUTER_FREE_MODEL },
    mistral: { url: 'https://api.mistral.ai/v1/chat/completions', defaultModel: 'mistral-large-latest' },
    deepseek: { url: 'https://api.deepseek.com/chat/completions', defaultModel: 'deepseek-chat' },
    groq: { url: 'https://api.groq.com/openai/v1/chat/completions', defaultModel: 'llama-3.3-70b-versatile' },
    pollinations: {
      url: cfg.apiKey ? 'https://gen.pollinations.ai/v1/chat/completions' : 'https://text.pollinations.ai/openai',
      defaultModel: POLLINATIONS_MODELS[0] || 'qwen-coder',
    },
  };
  const rawEndpoint =
    cfg.endpointUrl && cfg.endpointUrl.trim()
      ? normalizeOpenAiCompatibleUrl(cfg.endpointUrl)
      : endpointMap[cfg.provider]?.url || 'https://api.openai.com/v1/chat/completions';

  if (!isSafePublicHttpsUrl(rawEndpoint) || !rawEndpoint.startsWith('https://')) {
    throw new Error('Custom AI Base URL must be a valid public HTTPS endpoint.');
  }

  const model = cfg.modelName || endpointMap[cfg.provider]?.defaultModel || 'gpt-4o-mini';
  const resp = await fetch(rawEndpoint, {
    method: 'POST',
    signal: AbortSignal.timeout(AI_TIMEOUT_MS),
    headers: {
      'Content-Type': 'application/json',
      ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
      ...(cfg.provider === 'openrouter'
        ? { 'HTTP-Referer': (process.env.APP_URL || 'https://devnova.ai').trim(), 'X-Title': 'DevNova AI' }
        : {}),
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: systemInstruction },
        { role: 'user', content: promptWithSchemaHint },
      ],
    }),
  });
  const data = await readJsonResponse<{
    choices?: Array<{ message?: { content?: string } }>;
    error?: unknown;
    usage?: { total_tokens?: number };
  }>(resp, cfg.provider);
  if (!resp.ok) {
    throw new AiProviderError(extractErrorMessage(data.error) || `Upstream AI API HTTP ${resp.status}`, resp.status, cfg.provider);
  }
  // OpenRouter (esp. free models) can answer HTTP 200 with an "error" body or no choices at all.
  if (data.error && !data.choices?.length) {
    throw new AiProviderError(extractErrorMessage(data.error) || 'Provider returned an error body.', getErrorStatus(data.error) || 502, cfg.provider);
  }
  const raw = (data.choices?.[0]?.message?.content || '').trim();
  if (!raw) {
    throw new AiProviderError(`${cfg.provider} (${model}) returned an empty response.`, 502, cfg.provider);
  }
  return {
    parsed: safeJsonParse(raw),
    tokensUsed: data.usage?.total_tokens || 400,
  };
}

// Provider chain: every Gemini key -> every OpenRouter free model -> Mistral.
// If one entry fails (quota, 404, timeout, bad JSON ...) the next one is tried immediately.
function buildProviderChain(): Array<{ label: string; cfg: ExternalProviderConfig }> {
  const chain: Array<{ label: string; cfg: ExternalProviderConfig }> = [];
  const userKeys = userKeyStore.getStore();
  if (userKeys && userKeys.length) {
    // BYOK: the user's own keys only (active first). Server default keys are NOT used.
    userKeys.forEach((k, i) => {
      chain.push({
        label: `your-key#${i + 1}(${k.provider})`,
        cfg: { provider: k.provider, apiKey: k.apiKey, endpointUrl: k.endpointUrl, modelName: k.modelName },
      });
    });
    return chain;
  }
  getGeminiKeys().forEach((apiKey, i) => {
    chain.push({ label: `gemini#${i + 1}`, cfg: { provider: 'gemini', apiKey, modelName: MODEL_PRIMARY } });
  });
  const orKeys = adminKeys('openrouter', [(process.env.OPENROUTER_API_KEY || '').trim()].filter(Boolean));
  for (const orKey of orKeys.slice(0, 3)) {
    for (const modelName of getOpenRouterModels()) {
      chain.push({ label: 'openrouter', cfg: { provider: 'openrouter', apiKey: orKey, modelName } });
    }
  }
  for (const mistralKey of adminKeys('mistral', [(process.env.MISTRAL_API_KEY || '').trim()].filter(Boolean)).slice(0, 3)) {
    chain.push({ label: 'mistral', cfg: { provider: 'mistral', apiKey: mistralKey, modelName: process.env.MISTRAL_MODEL || 'mistral-large-latest' } });
  }
  for (const groqKey of adminKeys('groq', [(process.env.GROQ_API_KEY || '').trim()].filter(Boolean)).slice(0, 3)) {
    chain.push({ label: 'groq', cfg: { provider: 'groq', apiKey: groqKey, modelName: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile' } });
  }
  // Last resort, always free: Pollinations (qwen-coder, then openai). No key needed.
  if (adminEnabled('pollinations')) {
    const pKey = (process.env.POLLINATIONS_API_KEY || '').trim();
    for (const modelName of POLLINATIONS_MODELS) {
      chain.push({ label: 'pollinations', cfg: { provider: 'pollinations', apiKey: pKey, modelName } });
    }
  }
  return chain;
}

async function callWithAutoRotation(systemInstruction: string, prompt: string): Promise<{ parsed: Record<string, unknown>; tokensUsed: number }> {
  const chain = buildProviderChain();
  if (!chain.length) {
    throw new AiProviderError('No AI provider is configured on the server. Set GEMINI_API_KEY (and optionally OPENROUTER_API_KEY / MISTRAL_API_KEY) in Render -> Environment, or add your own key with the + (Add API Key) button.', 503);
  }
  const failures: Array<{ summary: string; status?: number }> = [];
  const deadModels = new Set<string>();
  for (const { label, cfg } of chain) {
    const modelKey = `${cfg.provider}:${cfg.modelName}`;
    if (deadModels.has(modelKey)) continue; // model returned 404 already, other keys cannot fix that
    const started = Date.now();
    try {
      const result = await callExternalJson(cfg, systemInstruction, prompt);
      recordProvider(userKeyStore.getStore()?.length ? 'byok' : cfg.provider, true, Date.now() - started);
      if (failures.length) console.log(`[ai-rotation] OK via ${label} model=${cfg.modelName} after ${failures.length} failed attempt(s) (${Date.now() - started}ms)`);
      return result;
    } catch (error) {
      const status = getErrorStatus(error);
      const message = cleanErrorMessage(error, 'unknown error');
      recordProvider(userKeyStore.getStore()?.length ? 'byok' : cfg.provider, false, Date.now() - started, message);
      failures.push({ summary: `${label} [${cfg.modelName}]${status ? ` HTTP ${status}` : ''}: ${message.slice(0, 160)}`, status });
      if (status === 404) deadModels.add(modelKey);
      console.warn(`[ai-rotation] FAILED ${label} model=${cfg.modelName} status=${status ?? 'n/a'} (${Date.now() - started}ms): ${message.slice(0, 300)} -> trying next provider`);
    }
  }
  const allRateLimited = failures.length > 0 && failures.every((f) => f.status === 429);
  throw new AiProviderError(
    `All AI providers failed. ${failures.map((f) => f.summary).join(' | ')}`.slice(0, 600),
    allRateLimited ? 429 : 502
  );
}

async function callExternalAiProvider(
  cfg: ExternalProviderConfig,
  systemInstruction: string,
  fullPrompt: string
): Promise<{ reply: string; changes: unknown[]; previewHtml: string; tokensUsed: number }> {
  const jsonPrompt = `${fullPrompt}\n\nRespond STRICTLY with valid JSON matching: {"reply": string, "changes": [{"path": string, "action": "create"|"update"|"delete", "reason": string, "content": string}], "previewHtml": string}`;
  const { parsed, tokensUsed } = await callExternalJson(cfg, systemInstruction, jsonPrompt);
  return {
    reply: typeof parsed.reply === 'string' ? parsed.reply : `Completed via ${cfg.provider}.`,
    changes: Array.isArray(parsed.changes) ? parsed.changes : [],
    previewHtml: typeof parsed.previewHtml === 'string' ? parsed.previewHtml : '',
    tokensUsed,
  };
}

function safeJsonParse(raw: string): Record<string, unknown> {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  try {
    return JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
    }
    throw new Error('AI response could not be parsed as valid JSON.');
  }
}

function isSafePublicHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

interface RequestAttachment {
  mime?: string;
  base64?: string;
  name?: string;
  content?: string;
}

interface WorkspaceFileInput {
  path: string;
  content: string;
}


// ---------------------------------------------------------------------------
// GitHub OAuth (1-click "Connect GitHub")
// Env: GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, APP_URL (e.g. https://your-app.onrender.com - NOT bare onrender.com)
// GitHub OAuth App -> Authorization callback URL: {APP_URL}/api/auth/github/callback
// ---------------------------------------------------------------------------
const GITHUB_OAUTH_SCOPE = 'repo workflow user';
const GITHUB_STATE_COOKIE = 'dn_gh_state';

function getGithubOAuthCredentials(): { clientId: string; clientSecret: string } | null {
  const clientId = (process.env.GITHUB_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GITHUB_CLIENT_SECRET || '').trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

function normalizeBaseUrl(raw: string): string {
  let value = (raw || '').trim();
  if (!value) return '';
  if (!/^https?:\/\//i.test(value)) value = `https://${value}`;
  try {
    const url = new URL(value);
    // "https://onrender.com" is not a valid app URL - it must be https://<your-service>.onrender.com
    if (url.hostname === 'onrender.com' || url.hostname === 'www.onrender.com') {
      console.warn('[github-oauth] APP_URL points to bare onrender.com. Set it to your full service URL, e.g. https://your-app.onrender.com');
      return '';
    }
    return url.origin; // drops any trailing path / slash
  } catch {
    return '';
  }
}

function getAppBaseUrl(req: express.Request): string {
  // Priority: APP_URL -> Render's auto-provided RENDER_EXTERNAL_URL -> incoming request headers.
  const configured = normalizeBaseUrl(process.env.APP_URL || '') || normalizeBaseUrl(process.env.RENDER_EXTERNAL_URL || '');
  if (configured) return configured;
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
  return `${proto}://${host}`;
}

function readCookie(req: express.Request, name: string): string {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return '';
}

function stateCookie(value: string, maxAge: number, secure: boolean): string {
  return `${GITHUB_STATE_COOKIE}=${value}; HttpOnly; SameSite=Lax; Path=/api/auth/github; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

// Small page shown in the OAuth popup: hands the result to the opener window (or, if there is no
// opener, e.g. installed PWA / popup blocked, returns to the app with the result in the URL fragment).
function renderGithubOAuthPage(payload: { token?: string; scope?: string; error?: string }): string {
  const json = JSON.stringify({ type: 'devnova-github-oauth', ...payload })
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
  const heading = payload.error ? 'GitHub connection failed' : 'GitHub connected';
  const detail = payload.error ? 'You can close this window and try again.' : 'Returning to DevNova AI…';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><title>${heading}</title>
<style>body{font-family:system-ui,sans-serif;background:#09090b;color:#e4e4e7;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;text-align:center}div{padding:24px;max-width:360px}h1{font-size:18px}p{font-size:13px;color:#a1a1aa}</style>
</head><body><div><h1>${heading}</h1><p>${detail}</p></div>
<script>
(function () {
  var payload = ${json};
  try {
    if (window.opener && !window.opener.closed) {
      window.opener.postMessage(payload, window.location.origin);
      window.close();
      return;
    }
  } catch (e) {}
  var frag = payload.error
    ? 'github_error=' + encodeURIComponent(payload.error)
    : 'github_token=' + encodeURIComponent(payload.token || '');
  window.location.replace('/#' + frag);
})();
</script></body></html>`;
}

function sendGithubOAuthPage(res: express.Response, payload: { token?: string; scope?: string; error?: string }, status = 200) {
  res.status(status);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'"
  );
  res.send(renderGithubOAuthPage(payload));
}

// ---------------------------------------------------------------------------
// GitHub Repository Secrets (Settings -> Secrets and variables -> Actions) + Auto-Inject into build-apk.yml
// ---------------------------------------------------------------------------
const GH_SLUG = /^[a-zA-Z0-9._-]+$/;
const GH_API = 'https://api.github.com';

class GithubApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'GithubApiError';
    this.status = status;
  }
}

function readGithubToken(req: express.Request): string {
  const auth = String(req.headers.authorization || '').trim();
  const bearer = /^Bearer\s+(.+)$/i.exec(auth)?.[1] || '';
  const header = String(req.headers['x-github-token'] || '').trim();
  const body = typeof (req.body as { token?: unknown } | undefined)?.token === 'string' ? String((req.body as { token: string }).token).trim() : '';
  const token = bearer || header || body;
  if (!token) throw new GithubApiError('GitHub access token is required. Connect GitHub first.', 401);
  return token;
}

function readRepoRef(source: Record<string, unknown> | undefined): { owner: string; repo: string } {
  const owner = typeof source?.owner === 'string' ? source.owner.trim() : '';
  const repo = typeof source?.repo === 'string' ? source.repo.trim() : '';
  if (!owner || !repo || !GH_SLUG.test(owner) || !GH_SLUG.test(repo)) {
    throw new GithubApiError('Valid GitHub owner and repo are required.', 400);
  }
  return { owner, repo };
}

// GitHub rules: letters, digits, underscore only; must not start with a digit or "GITHUB_".
function normalizeSecretName(raw: unknown): string {
  const name = String(raw ?? '').trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
  if (!name) throw new GithubApiError('Secret name is required.', 400);
  if (name.length > 100) throw new GithubApiError('Secret name is too long (max 100 characters).', 400);
  if (/^[0-9]/.test(name)) throw new GithubApiError('Secret name must not start with a number.', 400);
  if (name.startsWith('GITHUB_')) throw new GithubApiError('Secret names must not start with "GITHUB_".', 400);
  return name;
}

async function githubRequest<T = unknown>(
  token: string,
  method: 'GET' | 'PUT' | 'DELETE' | 'POST',
  apiPath: string,
  body?: unknown
): Promise<{ status: number; data: T }> {
  const resp = await fetch(`${GH_API}${apiPath}`, {
    method,
    signal: AbortSignal.timeout(30_000),
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'User-Agent': 'DevNova-AI',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await resp.text();
  let data: unknown = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text.slice(0, 200) };
    }
  }
  if (!resp.ok) {
    const ghMsg = typeof (data as { message?: unknown }).message === 'string' ? (data as { message: string }).message : `HTTP ${resp.status}`;
    let msg = `GitHub: ${ghMsg}`;
    if (resp.status === 401) msg = 'GitHub token is invalid or expired. Reconnect GitHub.';
    else if (resp.status === 403) msg = `GitHub denied access (${ghMsg}). The token needs the "repo" and "workflow" scopes and admin/write access to this repository's secrets.`;
    else if (resp.status === 404) msg = `GitHub: not found (${ghMsg}). Check owner/repo and that your token can access this repository.`;
    throw new GithubApiError(msg, resp.status);
  }
  return { status: resp.status, data: data as T };
}

function sendGithubError(res: express.Response, error: unknown, fallback: string): void {
  if (error instanceof GithubApiError) {
    res.status(error.status >= 400 && error.status < 600 ? error.status : 502).json({ error: redactSecrets(error.message) });
    return;
  }
  sendApiError(res, error, fallback);
}

interface RepoSecretMeta {
  name: string;
  createdAt: string;
  updatedAt: string;
}

async function fetchRepoSecretList(token: string, owner: string, repo: string): Promise<RepoSecretMeta[]> {
  const all: RepoSecretMeta[] = [];
  for (let page = 1; page <= 10; page++) {
    const { data } = await githubRequest<{ total_count?: number; secrets?: Array<{ name: string; created_at: string; updated_at: string }> }>(
      token,
      'GET',
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/secrets?per_page=100&page=${page}`
    );
    const batch = data.secrets || [];
    for (const s of batch) all.push({ name: s.name, createdAt: s.created_at, updatedAt: s.updated_at });
    if (batch.length < 100) break;
  }
  return all.sort((a, b) => a.name.localeCompare(b.name));
}

async function encryptForGithub(publicKeyB64: string, value: string): Promise<string> {
  await sodium.ready;
  const binKey = sodium.from_base64(publicKeyB64, sodium.base64_variants.ORIGINAL);
  const sealed = sodium.crypto_box_seal(sodium.from_string(value), binKey);
  return sodium.to_base64(sealed, sodium.base64_variants.ORIGINAL);
}

const AUTO_INJECT_TAG = '# devnova-auto';
const BUILD_STEP_RE = /(gradlew|gradle\s|flutter\s+build|npm\s+run\s+build|npx\s+vite|yarn\s+build|pnpm\s+(run\s+)?build|expo\s|cordova\s|capacitor|assemble|bundleRelease|bundle[A-Z]\w*)/;

function leadingSpaces(line: string): number {
  return line.length - line.trimStart().length;
}

/**
 * Inject `NAME: ${{ secrets.NAME }}` and `VITE_NAME: ${{ secrets.NAME }}` into the `env:` of every build step
 * (a step with a `run:` that compiles the app). Idempotent: entries it added earlier are tagged
 * "# devnova-auto", removed and re-created, so deleted secrets disappear and new ones appear.
 * Entries the user wrote by hand are never touched or duplicated.
 */
function injectSecretsIntoWorkflowYaml(yml: string, secretNames: string[]): { yaml: string; injectedSteps: number; envKeys: string[] } {
  const eol = yml.includes('\r\n') ? '\r\n' : '\n';
  let lines = yml.split(/\r?\n/);

  // 1. strip entries added by a previous run
  lines = lines.filter((l) => !l.includes(AUTO_INJECT_TAG));
  // 2. drop `env:` keys that are now empty (they would become `env: null`)
  lines = lines.filter((l, i) => {
    if (!/^\s*env:\s*$/.test(l)) return true;
    let j = i + 1;
    while (j < lines.length && lines[j].trim() === '') j++;
    return j < lines.length && leadingSpaces(lines[j]) > leadingSpaces(l);
  });

  const names = Array.from(new Set(secretNames.filter((n) => /^[A-Z_][A-Z0-9_]*$/.test(n) && !n.startsWith('GITHUB_'))));
  const wanted: Array<[string, string]> = [];
  for (const n of names) {
    wanted.push([n, n]);
    if (!n.startsWith('VITE_')) wanted.push([`VITE_${n}`, n]);
  }
  const envKeys = wanted.map(([k]) => k);
  if (!wanted.length) return { yaml: lines.join(eol), injectedSteps: 0, envKeys: [] };

  // 3. locate steps: lines that start a list item under a `steps:` key
  const out: string[] = [];
  let injectedSteps = 0;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    out.push(line);
    const stepsMatch = /^(\s*)steps:\s*$/.exec(line);
    if (!stepsMatch) {
      i++;
      continue;
    }
    const stepsIndent = stepsMatch[1].length;
    i++;
    // collect the whole steps block (until a non-blank, non-comment line with indent <= stepsIndent)
    const block: string[] = [];
    while (i < lines.length) {
      const l = lines[i];
      if (l.trim() !== '' && !l.trim().startsWith('#') && leadingSpaces(l) <= stepsIndent && !(leadingSpaces(l) === stepsIndent && l.trim().startsWith('- '))) break;
      block.push(l);
      i++;
    }
    const firstItem = block.find((l) => l.trim().startsWith('- '));
    if (!firstItem) {
      out.push(...block);
      continue;
    }
    const itemIndent = leadingSpaces(firstItem);
    const keyIndent = itemIndent + 2;
    // split block into steps
    const steps: string[][] = [];
    for (const l of block) {
      if (l.trim().startsWith('- ') && leadingSpaces(l) === itemIndent) steps.push([l]);
      else if (steps.length) steps[steps.length - 1].push(l);
      else out.push(l);
    }
    for (const step of steps) {
      const text = step.join('\n');
      const hasRun = step.some((l) => new RegExp(`^\\s{${keyIndent}}run:|^\\s{${itemIndent}}-\\s+run:`).test(l));
      const stepName = (step.find((l) => /^\s*(-\s+)?name:/.test(l)) || '').toLowerCase();
      if (!hasRun || !(BUILD_STEP_RE.test(text) || /build/.test(stepName))) {
        out.push(...step);
        continue;
      }
      // find an existing step-level env:
      const envIdx = step.findIndex((l, idx) => idx > 0 && leadingSpaces(l) === keyIndent && /^env:\s*(\{\s*\})?\s*$/.test(l.trim()));
      const inlineEnv = step.findIndex((l, idx) => idx > 0 && leadingSpaces(l) === keyIndent && /^env:\s*\S/.test(l.trim()) && !/^env:\s*\{\s*\}/.test(l.trim()));
      if (inlineEnv >= 0) {
        out.push(...step); // flow-style env with content: leave untouched
        continue;
      }
      const pad = (n: number) => ' '.repeat(n);
      if (envIdx >= 0) {
        // existing block: add entries that are not already defined
        let end = envIdx + 1;
        let childIndent = keyIndent + 2;
        const existing = new Set<string>();
        while (end < step.length && (step[end].trim() === '' || leadingSpaces(step[end]) > keyIndent)) {
          if (step[end].trim() !== '') {
            childIndent = leadingSpaces(step[end]);
            const k = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/.exec(step[end])?.[1];
            if (k) existing.add(k);
          }
          end++;
        }
        while (end > envIdx + 1 && step[end - 1].trim() === '') end--; // keep trailing blank lines after
        const adds = wanted.filter(([k]) => !existing.has(k)).map(([k, n]) => `${pad(childIndent)}${k}: \${{ secrets.${n} }} ${AUTO_INJECT_TAG}`);
        const fixedHead = step[envIdx].includes('{}') ? [`${pad(keyIndent)}env:`] : [step[envIdx]];
        const rebuilt = [...step.slice(0, envIdx), ...fixedHead, ...step.slice(envIdx + 1, end), ...adds, ...step.slice(end)];
        out.push(...rebuilt);
      } else {
        let end = step.length;
        while (end > 1 && step[end - 1].trim() === '') end--;
        const adds = [`${pad(keyIndent)}env:`, ...wanted.map(([k, n]) => `${pad(keyIndent + 2)}${k}: \${{ secrets.${n} }} ${AUTO_INJECT_TAG}`)];
        out.push(...step.slice(0, end), ...adds, ...step.slice(end));
      }
      injectedSteps++;
    }
  }
  return { yaml: out.join(eol), injectedSteps, envKeys };
}

// ---------------------------------------------------------------------------
// Multi-Agent AI Builder: Researcher -> Designer -> Developer -> Tester -> Security Reviewer -> Final Decision Maker
// ---------------------------------------------------------------------------
type AgentId = 'researcher' | 'designer' | 'developer' | 'tester' | 'security' | 'decider';
interface AgentFile {
  path: string;
  content: string;
}
const AGENT_MAX_FILES = 60;
const AGENT_MAX_FILE_CHARS = 220_000;

function cleanAgentPath(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const p = raw.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (!p || p.length > 200 || p.startsWith('/') || p.split('/').some((seg) => seg === '..' || seg === '')) return null;
  if (!/^[\w@.\- /]+$/.test(p)) return null;
  return p;
}

function sanitizeAgentFiles(raw: unknown): AgentFile[] {
  if (!Array.isArray(raw)) return [];
  const map = new Map<string, string>();
  for (const item of raw.slice(0, AGENT_MAX_FILES * 2)) {
    const r = item as { path?: unknown; content?: unknown };
    const path = cleanAgentPath(r?.path);
    if (!path || typeof r.content !== 'string') continue;
    map.set(path, r.content.slice(0, AGENT_MAX_FILE_CHARS));
    if (map.size >= AGENT_MAX_FILES) break;
  }
  return Array.from(map, ([path, content]) => ({ path, content }));
}

function agentFilesToText(files: AgentFile[], perFile = 16_000, total = 80_000): string {
  let used = 0;
  const parts: string[] = [];
  for (const f of files) {
    if (used >= total) {
      parts.push(`### ${f.path}\n(omitted: size limit)`);
      continue;
    }
    const body = f.content.slice(0, Math.min(perFile, total - used));
    used += body.length;
    parts.push(`### ${f.path}\n${body}${body.length < f.content.length ? '\n...(truncated)' : ''}`);
  }
  return parts.join('\n\n');
}

function strList(v: unknown, max = 12): string[] {
  return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, max).map((x) => (x as string).slice(0, 300)) : [];
}

const AGENT_COMMON_RULES = `You are one specialist agent inside a 6-agent AI software studio (Researcher, Designer, Developer, Tester, Security Reviewer, Final Decision Maker).
The user may write in English, Hindi or Hinglish. Write human-readable fields in the user's language; code, identifiers and file names stay in English.
Never invent API keys or secrets; use clearly named placeholders and tell the user where to put real values.`;

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Security monitor must come BEFORE the rate limiters so every 429 is counted.
  installSecurityMonitor(app);

  // In-memory per-IP rate limiting (cheap, no extra dependency). Limits can be tuned via env vars.
  const rateLimit = (name: string, windowMs: number, max: number, skipHealth = false): express.RequestHandler => {
    const hits = new Map<string, { count: number; resetAt: number }>();
    setInterval(() => {
      const now = Date.now();
      for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
    }, Math.max(windowMs, 30_000)).unref();
    return (req, res, next) => {
      if (skipHealth && req.path === '/health') return next();
      const key = req.ip || req.socket.remoteAddress || 'unknown';
      const now = Date.now();
      let entry = hits.get(key);
      if (!entry || entry.resetAt <= now) {
        entry = { count: 0, resetAt: now + windowMs };
        hits.set(key, entry);
      }
      entry.count += 1;
      res.setHeader('X-RateLimit-Limit', String(max));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - entry.count)));
      if (entry.count > max) {
        const retry = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
        res.setHeader('Retry-After', String(retry));
        console.warn(`[rate-limit] ${name} blocked ${key} on ${req.originalUrl}`);
        res.status(429).json({ error: `Too many requests. Please wait ${retry}s and try again.` });
        return;
      }
      next();
    };
  };
  app.use('/api', rateLimit('api', 60_000, Number(process.env.RATE_LIMIT_API_PER_MIN || 120), true));
  app.use('/api/ai', rateLimit('ai', 60_000, Number(process.env.RATE_LIMIT_AI_PER_MIN || 30)));
  app.use('/api/auth', rateLimit('auth', 5 * 60_000, 30));
  app.use('/api/razorpay', rateLimit('payments', 60_000, 15));

  app.use(express.json({ limit: '15mb' }));

  // BYOK: make the user's own key(s) (sent by the browser) available to every AI call of this request.
  // Also covers the Studio / Media routes (translator, slides, PDF) that call the AI provider chain.
  app.use(['/api/ai', '/api/media', '/api/studio'], (req, _res, next) => {
    const keys = extractUserAiKeys(req.body);
    if (!keys.length) {
      next();
      return;
    }
    userKeyStore.run(keys, () => next());
  });

  // Per-user blocks + daily limits (active once FIREBASE_API_KEY is set). Must come after express.json() and BYOK.
  installUsageGate(app, (body) => extractUserAiKeys(body).length > 0);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'devnova-ai' });
  });


  // 0. GitHub OAuth: "Connect GitHub" (replaces Personal Access Tokens)
  app.get('/api/auth/github/config', (_req, res) => {
    res.json({ configured: Boolean(getGithubOAuthCredentials()), scope: GITHUB_OAUTH_SCOPE });
  });

  app.get('/api/auth/github', (req, res) => {
    const creds = getGithubOAuthCredentials();
    if (!creds) {
      sendGithubOAuthPage(res, { error: 'GitHub login is not configured on this server (missing GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET).' }, 503);
      return;
    }
    const baseUrl = getAppBaseUrl(req);
    console.log(`[github-oauth] redirect_uri = ${baseUrl}/api/auth/github/callback (must match GitHub OAuth App callback URL exactly)`);
    const state = crypto.randomBytes(24).toString('hex');
    res.setHeader('Set-Cookie', stateCookie(state, 600, baseUrl.startsWith('https://')));
    const params = new URLSearchParams({
      client_id: creds.clientId,
      redirect_uri: `${baseUrl}/api/auth/github/callback`,
      scope: GITHUB_OAUTH_SCOPE,
      state,
      allow_signup: 'true',
    });
    res.redirect(`https://github.com/login/oauth/authorize?${params.toString()}`);
  });

  app.get('/api/auth/github/callback', async (req, res) => {
    const baseUrl = getAppBaseUrl(req);
    const clearCookie = stateCookie('', 0, baseUrl.startsWith('https://'));
    res.setHeader('Set-Cookie', clearCookie);
    try {
      const creds = getGithubOAuthCredentials();
      if (!creds) {
        sendGithubOAuthPage(res, { error: 'GitHub login is not configured on this server.' }, 503);
        return;
      }
      const code = typeof req.query.code === 'string' ? req.query.code : '';
      const state = typeof req.query.state === 'string' ? req.query.state : '';
      const ghError = typeof req.query.error === 'string' ? req.query.error : '';
      if (ghError) {
        const desc = typeof req.query.error_description === 'string' ? req.query.error_description : ghError;
        sendGithubOAuthPage(res, { error: `GitHub: ${desc}` }, 400);
        return;
      }
      const expectedState = readCookie(req, GITHUB_STATE_COOKIE);
      if (!code || !state) {
        console.warn('[github-oauth] callback missing code/state. Opened directly instead of via /api/auth/github?');
        sendGithubOAuthPage(res, { error: 'Invalid GitHub callback (missing code). Start again from the Connect GitHub button.' }, 400);
        return;
      }
      if (!expectedState) {
        console.warn(`[github-oauth] state cookie missing at ${baseUrl}. Login started on a different host than the callback (check APP_URL / callback URL).`);
        sendGithubOAuthPage(res, { error: 'Login session cookie not found. Make sure APP_URL and the GitHub callback URL use the exact same domain you are visiting, then try again.' }, 400);
        return;
      }
      if (!safeEqual(state, expectedState)) {
        sendGithubOAuthPage(res, { error: 'Login session expired or invalid. Please try again.' }, 400);
        return;
      }

      const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        signal: AbortSignal.timeout(15_000),
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'DevNova-AI' },
        body: JSON.stringify({
          client_id: creds.clientId,
          client_secret: creds.clientSecret,
          code,
          redirect_uri: `${baseUrl}/api/auth/github/callback`,
        }),
      });
      const tokenData = (await tokenRes.json().catch(() => ({}))) as {
        access_token?: string;
        scope?: string;
        error?: string;
        error_description?: string;
      };
      if (!tokenRes.ok || tokenData.error || !tokenData.access_token) {
        const redirectUri = `${baseUrl}/api/auth/github/callback`;
        let msg: string;
        switch (tokenData.error) {
          case 'redirect_uri_mismatch':
            msg = `GitHub redirect_uri mismatch. In your GitHub OAuth App set "Authorization callback URL" to exactly: ${redirectUri}`;
            break;
          case 'incorrect_client_credentials':
            msg = 'GitHub rejected the client credentials. Check GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in Render -> Environment (no spaces/quotes, secret from the same OAuth App).';
            break;
          case 'bad_verification_code':
            msg = 'GitHub login code expired or was already used. Please click Connect GitHub again.';
            break;
          default:
            msg = tokenData.error_description || tokenData.error || `GitHub did not return an access token (HTTP ${tokenRes.status}).`;
        }
        console.warn(`[github-oauth] token exchange failed: ${tokenData.error || tokenRes.status} (redirect_uri=${redirectUri})`);
        sendGithubOAuthPage(res, { error: msg }, tokenData.error ? 400 : 502);
        return;
      }
      sendGithubOAuthPage(res, { token: tokenData.access_token, scope: tokenData.scope || '' });
    } catch (error) {
      console.error('[github-oauth] callback failed:', cleanErrorMessage(error, 'GitHub login failed.'));
      sendGithubOAuthPage(res, { error: cleanErrorMessage(error, 'GitHub login failed.') }, 500);
    }
  });

  // 1. Unified Multi-Model AI Chat + Vision Screenshot-to-Code + Idea-to-Full-App
  app.post('/api/ai/chat', async (req, res) => {
    try {
      const {
        prompt,
        modelId = 'gemini',
        framework = 'android-compose',
        history = [],
        projectPaths = [],
        filesContext = [],
        attachments = [],
      } = req.body as {
        prompt?: string;
        modelId?: string;
        framework?: string;
        history?: Array<{ role: string; content: string }>;
        projectPaths?: string[];
        filesContext?: WorkspaceFileInput[];
        attachments?: RequestAttachment[];
      };

      if (!prompt || typeof prompt !== 'string') {
        res.status(400).json({ error: 'Prompt is required.' });
        return;
      }

      const persona = getModelPersonaInstruction(modelId);

      const historyText = history
        .slice(-8)
        .map((m) => `${m.role.toUpperCase()}: ${m.content.slice(0, 1200)}`)
        .join('\n');

      const filesText = filesContext
        .slice(0, 12)
        .map((f) => `### ${f.path}\n${f.content.slice(0, 12000)}`)
        .join('\n\n');

      const textAttachments = attachments
        .filter((a) => a.content)
        .map((a) => `### Attached: ${a.name || 'file'}\n${String(a.content).slice(0, 10000)}`)
        .join('\n\n');

      const hasImages = attachments.some((a) => a.base64 && a.mime);
      const hasWorkflow = projectPaths.some((p) => /^\.github\/workflows\/.+\.ya?ml$/i.test(p));

      const systemInstruction = `${persona}
You are DevNova AI inside an integrated Cloud IDE, Multi-Framework App Builder (${framework}), and GitHub Actions Android APK/AAB Builder.
The user may write or speak via Voice-to-Code in English, Hindi, or Hinglish; understand accurately and respond clearly.
${
  hasImages
    ? 'VISION SCREENSHOT-TO-CODE MODE: A UI screenshot/photo is attached. Carefully replicate its exact layout, typography, spacing, colors, cards, inputs, and buttons into complete code for the active framework AND matching interactive previewHtml.'
    : ''
}
IDEA-TO-FULL-APP MODE: When the user asks to build a new app or major feature, output complete multi-file code (MainActivity.kt / main.dart / App.tsx, build.gradle.kts / pubspec.yaml, AndroidManifest.xml, screens/components) with zero TODO placeholders, PLUS an interactive standalone previewHtml (~390px mobile viewport) so the Live Phone Frame updates immediately.${
        !hasWorkflow
          ? ' Also generate .github/workflows/build.yml configured to compile the Android/Flutter APK and attach it to a GitHub Release.'
          : ''
      }
If the user is just asking a question, return empty "changes" and answer clearly in "reply".`;

      const fullPrompt = `ACTIVE FRAMEWORK: ${framework}
CONVERSATION HISTORY:
${historyText || '(new conversation)'}

PROJECT FILE PATHS (${projectPaths.length}):
${projectPaths.slice(0, 300).join('\n')}

RELEVANT WORKSPACE FILES:
${filesText || '(none provided)'}

${textAttachments ? `TEXT ATTACHMENTS:\n${textAttachments}\n` : ''}
USER MESSAGE:
${prompt}`;

      if (!hasImages) {
        const rotated = await callWithAutoRotation(systemInstruction, `${fullPrompt}\n\nRespond STRICTLY with valid JSON matching: {"reply": string, "changes": [{"path": string, "action": "create"|"update"|"delete", "reason": string, "content": string}], "previewHtml": string}`);
        const parsed = rotated.parsed;
        res.json({ reply: typeof parsed.reply === 'string' ? parsed.reply : 'Completed.', changes: Array.isArray(parsed.changes) ? parsed.changes : [], previewHtml: typeof parsed.previewHtml === 'string' ? parsed.previewHtml : '', tokensUsed: rotated.tokensUsed });
        return;
      }

      const ai = getGeminiClient();
      const imageParts = attachments
        .filter((a) => a.base64 && a.mime)
        .slice(0, 4)
        .map((a) => ({
          inlineData: {
            mimeType: a.mime || 'image/png',
            data: a.base64 || '',
          },
        }));

      const response = await ai.models.generateContent({
        model: MODEL_PRIMARY,
        contents: imageParts.length > 0 ? { parts: [{ text: fullPrompt }, ...imageParts] } : fullPrompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              reply: {
                type: Type.STRING,
                description: 'Helpful conversational answer or summary of changes made.',
              },
              changes: {
                type: Type.ARRAY,
                description: 'Complete file updates/creations/deletions to stage in the IDE.',
                items: {
                  type: Type.OBJECT,
                  properties: {
                    path: { type: Type.STRING },
                    action: { type: Type.STRING },
                    reason: { type: Type.STRING },
                    content: { type: Type.STRING },
                  },
                },
              },
              previewHtml: {
                type: Type.STRING,
                description: 'Standalone interactive HTML/CSS/JS mobile preview (~390px wide) reflecting UI changes.',
              },
            },
          },
        },
      });

      const parsed = safeJsonParse(response.text || '{}');
      const tokensUsed = response.usageMetadata?.totalTokenCount || Math.round((response.text?.length || 400) / 4);

      res.json({
        reply: typeof parsed.reply === 'string' ? parsed.reply : 'Completed.',
        changes: Array.isArray(parsed.changes) ? parsed.changes : [],
        previewHtml: typeof parsed.previewHtml === 'string' ? parsed.previewHtml : '',
        tokensUsed,
      });
    } catch (error) {
      sendApiError(res, error, 'AI request failed.');
    }
  });

  // 2. Copilot-Style Live Bug Scanner & Auto-Fixer
  app.post('/api/ai/doctor', async (req, res) => {
    try {
      const { files = [], activeFilePath } = req.body as {
        files?: WorkspaceFileInput[];
        activeFilePath?: string | null;
      };
      if (!files.length) {
        res.status(400).json({ error: 'No workspace files provided to scan.' });
        return;
      }

      const prioritized = activeFilePath
        ? [...files].sort((a, b) => (a.path === activeFilePath ? -1 : b.path === activeFilePath ? 1 : 0))
        : files;

      const context = prioritized
        .slice(0, 18)
        .map((f) => `### ${f.path}\n${f.content.slice(0, 10000)}`)
        .join('\n\n');

      const doctorPrompt = `Scan these workspace files like GitHub Copilot diagnostics for syntax errors, missing imports, broken logic, null-safety bugs, Gradle/manifest mismatches, and hardcoded secrets. List clear findings AND provide complete patched file contents in "fixes" to auto-resolve the bugs.

FILES:
${context}`;
      const sysInst = 'You are an expert Copilot Bug Scanner & Auto-Fixer for Android, Flutter, and Web codebases.';

      {
        const { parsed, tokensUsed } = await callWithAutoRotation(
          sysInst,
          `${doctorPrompt}\n\nRespond STRICTLY with JSON: {"summary": string, "findings": [{"path": string, "severity": "critical"|"warning"|"info", "issue": string, "suggestion": string}], "fixes": [{"path": string, "reason": string, "content": string}]}`
        );
        res.json({
          summary: parsed.summary || 'Scan completed.',
          findings: Array.isArray(parsed.findings) ? parsed.findings : [],
          fixes: Array.isArray(parsed.fixes) ? parsed.fixes : [],
          tokensUsed,
        });
        return;
      }

      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: MODEL_PRIMARY,
        contents: doctorPrompt,
        config: {
          systemInstruction: sysInst,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              findings: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    path: { type: Type.STRING },
                    severity: { type: Type.STRING },
                    issue: { type: Type.STRING },
                    suggestion: { type: Type.STRING },
                  },
                },
              },
              fixes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    path: { type: Type.STRING },
                    reason: { type: Type.STRING },
                    content: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      const parsed = safeJsonParse(response.text || '{}');
      res.json({
        summary: parsed.summary || 'Scan completed.',
        findings: Array.isArray(parsed.findings) ? parsed.findings : [],
        fixes: Array.isArray(parsed.fixes) ? parsed.fixes : [],
        tokensUsed: response.usageMetadata?.totalTokenCount || 350,
      });
    } catch (error) {
      sendApiError(res, error, 'Doctor scan failed.');
    }
  });

  // 3. Autonomous AI Quality Suite (Planner, Tests, Bugs, Security, Docs, Upgrade, Monetize)
  app.post('/api/ai/quality-suite', async (req, res) => {
    try {
      const { mode, files = [], extraConfig = {} } = req.body as {
        mode?: 'planner' | 'tests' | 'bugs' | 'security' | 'docs' | 'upgrade' | 'monetize';
        files?: WorkspaceFileInput[];
        extraConfig?: Record<string, string>;
      };

      if (!mode) {
        res.status(400).json({ error: 'Quality suite mode is required.' });
        return;
      }

      const ai = getGeminiClient();
      const context = files
        .slice(0, 15)
        .map((f) => `### ${f.path}\n${f.content.slice(0, 9000)}`)
        .join('\n\n');

      const instructionsByMode: Record<string, string> = {
        planner:
          'Generate a crisp step-by-step build plan, module architecture, and milestone checklist for this project.',
        tests:
          'Generate real unit and UI tests matching the project stack (JUnit/ComposeTest for Kotlin, flutter_test for Flutter, Vitest/Jest for Web). Stage test files in changes.',
        bugs:
          'Perform deep bug detection across state management, nullability, lifecycles, and async flows. Propose fixed files in changes.',
        security:
          'Run a deep DevSecOps security scan for exposed secrets, insecure HTTP, weak auth checks, and Android manifest risks. Stage remediated files in changes.',
        docs:
          'Generate comprehensive README.md architecture docs, API contracts, and setup guide in changes.',
        upgrade:
          'Upgrade outdated SDK versions, Gradle plugins, Compose/Flutter/React dependencies, and deprecated APIs cleanly in changes.',
        monetize: `Inject production-ready monetization SDK integration (${extraConfig.provider || 'AdMob / Razorpay / Stripe'}) using these IDs/Keys: ${JSON.stringify(
          extraConfig
        )}. Never embed secret keys in client apps; only use App/Unit IDs or publishable keys.`,
      };

      const response = await ai.models.generateContent({
        model: MODEL_PRIMARY,
        contents: `${instructionsByMode[mode] || 'Analyze project.'}

WORKSPACE FILES:
${context}`,
        config: {
          systemInstruction: 'You are an autonomous DevNova AI Quality & Architecture Agent.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              report: { type: Type.STRING },
              checklist: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              changes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    path: { type: Type.STRING },
                    action: { type: Type.STRING },
                    reason: { type: Type.STRING },
                    content: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      const parsed = safeJsonParse(response.text || '{}');
      res.json({
        report: typeof parsed.report === 'string' ? parsed.report : 'Completed.',
        checklist: Array.isArray(parsed.checklist) ? parsed.checklist : [],
        changes: Array.isArray(parsed.changes) ? parsed.changes : [],
        tokensUsed: response.usageMetadata?.totalTokenCount || 400,
      });
    } catch (error) {
      sendApiError(res, error, 'Quality suite execution failed.');
    }
  });

  // 4. AI Auto-Healer for GitHub Actions APK Build Failures (supports Secondary Fixer AI)
  app.post('/api/ai/heal', async (req, res) => {
    try {
      const { logs, files = [], attempt = 1 } = req.body as {
        logs?: string; files?: WorkspaceFileInput[]; attempt?: number;
      };

      if (!logs) {
        res.status(400).json({ error: 'Build logs are required for auto-healing.' });
        return;
      }

      const context = files
        .slice(0, 15)
        .map((f) => `### ${f.path}\n${f.content.slice(0, 12000)}`)
        .join('\n\n');

      const healPrompt = `Attempt #${attempt}/3 of autonomous Android APK build healing.
Analyze the failed GitHub Actions / Gradle logs and return complete replacement file contents to fix the root cause.

BUILD FAILURE LOGS:
${logs.slice(-18000)}

PROJECT FILES:
${context}`;
      const sysInst = 'You are an expert Android Gradle & Kotlin DevOps engineer. Fix compilation, dependency, manifest, or workflow errors cleanly with minimal changes.';

      {
        const { parsed, tokensUsed } = await callWithAutoRotation(sysInst, `${healPrompt}\n\nRespond STRICTLY with JSON: {"diagnosis": string, "changes": [{"path": string, "action": "create"|"update"|"delete", "reason": string, "content": string}]}`);
        res.json({ diagnosis: parsed.diagnosis || 'Identified build issue.', changes: Array.isArray(parsed.changes) ? parsed.changes : [], tokensUsed });
        return;
      }

      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: MODEL_PRIMARY,
        contents: healPrompt,
        config: {
          systemInstruction: sysInst,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              diagnosis: { type: Type.STRING },
              changes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    path: { type: Type.STRING },
                    action: { type: Type.STRING },
                    reason: { type: Type.STRING },
                    content: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      const parsed = safeJsonParse(response.text || '{}');
      res.json({
        diagnosis: parsed.diagnosis || 'Identified build issue.',
        changes: Array.isArray(parsed.changes) ? parsed.changes : [],
        tokensUsed: response.usageMetadata?.totalTokenCount || 450,
      });
    } catch (error) {
      sendApiError(res, error, 'Auto-healer failed.');
    }
  });

  // 5. Backend Auto-Wirer (Supabase / Firebase)
  app.post('/api/ai/wire-backend', async (req, res) => {
    try {
      const { provider, config, files = [] } = req.body as {
        provider?: 'supabase' | 'firebase';
        config?: Record<string, string>;
        files?: WorkspaceFileInput[];
      };

      if (!provider || !config) {
        res.status(400).json({ error: 'Provider and configuration are required.' });
        return;
      }

      const ai = getGeminiClient();
      const fileList = files.map((f) => f.path).join('\n');
      const keyFiles = files
        .filter((f) => /(build\.gradle|pubspec\.yaml|package\.json|AndroidManifest|MainActivity|App\.)/i.test(f.path))
        .slice(0, 8)
        .map((f) => `### ${f.path}\n${f.content.slice(0, 10000)}`)
        .join('\n\n');

      const response = await ai.models.generateContent({
        model: MODEL_PRIMARY,
        contents: `Wire ${provider.toUpperCase()} Auth, Database, and Storage cleanly into this project.
Use the supplied public configuration and follow best practices for the detected stack.
Never embed private service_role keys in client code.

SUPPLIED CONFIG:
${JSON.stringify(config, null, 2)}

EXISTING PATHS:
${fileList}

KEY FILES:
${keyFiles}`,
        config: {
          systemInstruction: 'You are a principal cloud integration architect. Generate clean, complete, production-ready Auth, Database, and Storage integration files.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              changes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    path: { type: Type.STRING },
                    action: { type: Type.STRING },
                    reason: { type: Type.STRING },
                    content: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      const parsed = safeJsonParse(response.text || '{}');
      res.json({
        summary: parsed.summary || `Wired ${provider} into project.`,
        changes: Array.isArray(parsed.changes) ? parsed.changes : [],
        tokensUsed: response.usageMetadata?.totalTokenCount || 400,
      });
    } catch (error) {
      sendApiError(res, error, 'Backend wiring failed.');
    }
  });

  // 6. Play Store Release Kit Generator
  app.post('/api/ai/store-listing', async (req, res) => {
    try {
      const { appName, packageName, apkName, files = [] } = req.body as {
        appName?: string;
        packageName?: string;
        apkName?: string;
        files?: WorkspaceFileInput[];
      };

      const ai = getGeminiClient();
      const context = files
        .slice(0, 8)
        .map((f) => `### ${f.path}\n${f.content.slice(0, 4000)}`)
        .join('\n\n');

      const response = await ai.models.generateContent({
        model: MODEL_PRIMARY,
        contents: `Generate an ASO/SEO-optimized Google Play Store Release Kit for "${appName || 'DevNova App'}" (${packageName || 'com.devnova.app'}, artifact ${apkName || 'app-release.apk'}).
Include:
1) Play Store Title (max 30 chars)
2) Short Description (max 80 chars)
3) Full Description (rich, bulleted, compliant with Google Play policies)
4) Complete standalone Privacy Policy HTML page
5) Clean 1024x500 SVG Feature Graphic markup

PROJECT CONTEXT:
${context}`,
        config: {
          systemInstruction: 'You are a Google Play Store ASO & Mobile Release specialist.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              shortDescription: { type: Type.STRING },
              longDescription: { type: Type.STRING },
              privacyPolicyHtml: { type: Type.STRING },
              featureGraphicSvg: { type: Type.STRING },
            },
          },
        },
      });

      const parsed = safeJsonParse(response.text || '{}');
      res.json({
        title: parsed.title || appName || 'DevNova App',
        shortDescription: parsed.shortDescription || '',
        longDescription: parsed.longDescription || '',
        privacyPolicyHtml: parsed.privacyPolicyHtml || '',
        featureGraphicSvg: parsed.featureGraphicSvg || '',
        tokensUsed: response.usageMetadata?.totalTokenCount || 450,
      });
    } catch (error) {
      sendApiError(res, error, 'Store listing generation failed.');
    }
  });

  // 6b. Fetch Live Models from Provider /models API
  app.post('/api/ai/models', async (req, res) => {
    try {
      const { provider, apiKey, baseUrl } = req.body as {
        provider?: string;
        apiKey?: string;
        baseUrl?: string;
      };

      if (!provider || typeof provider !== 'string') {
        res.status(400).json({ error: 'Provider is required.' });
        return;
      }
      if (!apiKey || typeof apiKey !== 'string' || !apiKey.trim()) {
        res.status(400).json({ error: 'API Key is required to fetch live models.' });
        return;
      }

      const trimmedKey = apiKey.trim();
      const customBase = baseUrl && typeof baseUrl === 'string' ? baseUrl.trim().replace(/\/+$/, '') : '';
      if (customBase) {
        if (!isSafePublicHttpsUrl(customBase) || !customBase.startsWith('https://')) {
          res.status(400).json({ error: 'Custom Base URL must be a valid public HTTPS endpoint.' });
          return;
        }
      }

      const modelsOut: Array<{ id: string; label: string }> = [];

      if (provider === 'gemini') {
        const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(trimmedKey)}`;
        const upstream = await fetch(geminiUrl);
        const data = (await upstream.json()) as {
          models?: Array<{ name?: string; displayName?: string; supportedGenerationMethods?: string[] }>;
          error?: { message?: string };
        };
        if (!upstream.ok) {
          throw new Error(data.error?.message || `Gemini API HTTP ${upstream.status}`);
        }
        for (const m of data.models || []) {
          const methods = m.supportedGenerationMethods || [];
          if (methods.length > 0 && !methods.includes('generateContent')) continue;
          const cleanId = (m.name || '').replace(/^models\//, '').trim();
          if (cleanId) {
            modelsOut.push({ id: cleanId, label: m.displayName || cleanId });
          }
        }
      } else if (provider === 'claude') {
        const upstream = await fetch('https://api.anthropic.com/v1/models', {
          headers: {
            'x-api-key': trimmedKey,
            'anthropic-version': '2023-06-01',
          },
        });
        const data = (await upstream.json()) as {
          data?: Array<{ id?: string; display_name?: string }>;
          error?: { message?: string };
        };
        if (!upstream.ok) {
          throw new Error(data.error?.message || `Anthropic API HTTP ${upstream.status}`);
        }
        for (const m of data.data || []) {
          if (m.id) {
            modelsOut.push({ id: m.id, label: m.display_name || m.id });
          }
        }
      } else {
        const modelsEndpointMap: Record<string, string> = {
          openai: 'https://api.openai.com/v1/models',
          openrouter: 'https://openrouter.ai/api/v1/models',
          mistral: 'https://api.mistral.ai/v1/models',
          deepseek: 'https://api.deepseek.com/models',
          groq: 'https://api.groq.com/openai/v1/models',
        };

        let targetUrl = modelsEndpointMap[provider] || '';
        if (customBase) {
          const stripped = customBase.replace(/\/(chat\/completions|completions|responses)$/i, '');
          targetUrl = stripped.endsWith('/models') ? stripped : `${stripped}/models`;
        }
        if (!targetUrl) {
          res.status(400).json({ error: 'Provide a valid Base URL to fetch models for custom provider.' });
          return;
        }
        if (!isSafePublicHttpsUrl(targetUrl) || !targetUrl.startsWith('https://')) {
          res.status(400).json({ error: 'Models endpoint must be a valid public HTTPS URL.' });
          return;
        }

        const upstream = await fetch(targetUrl, {
          headers: {
            Authorization: `Bearer ${trimmedKey}`,
          },
        });
        const data = (await upstream.json()) as {
          data?: Array<{ id?: string; name?: string }>;
          models?: Array<{ id?: string; name?: string }>;
          error?: { message?: string };
        };
        if (!upstream.ok) {
          throw new Error(data.error?.message || `Provider API HTTP ${upstream.status}`);
        }
        const items = data.data || data.models || [];
        for (const m of items) {
          const id = (m.id || m.name || '').trim();
          if (id) {
            modelsOut.push({ id, label: m.name && m.name !== id ? m.name : id });
          }
        }
      }

      const dedup = Array.from(new Map(modelsOut.map((m) => [m.id, m])).values()).sort((a, b) =>
        a.id.localeCompare(b.id)
      );
      res.json({ models: dedup });
    } catch (error) {
      sendApiError(res, error, 'Failed to fetch live models.');
    }
  });

  // 6c. Live Test Key & Selected Model Verification
  app.post('/api/ai/test-key', async (req, res) => {
    try {
      const { provider, apiKey, baseUrl, modelId } = req.body as {
        provider?: string;
        apiKey?: string;
        baseUrl?: string;
        modelId?: string;
      };

      if (!provider || !apiKey || !apiKey.trim()) {
        res.status(400).json({ error: 'Provider and API Key are required.' });
        return;
      }

      const trimmedKey = apiKey.trim();
      const customBase = baseUrl && typeof baseUrl === 'string' ? baseUrl.trim() : undefined;
      if (customBase && (!isSafePublicHttpsUrl(customBase) || !customBase.startsWith('https://'))) {
        res.status(400).json({ error: 'Custom Base URL must be a valid public HTTPS endpoint.' });
        return;
      }

      const start = Date.now();
      if (provider === 'gemini') {
        const customGemini = new GoogleGenAI({
          apiKey: trimmedKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });
        await customGemini.models.generateContent({
          model: modelId || MODEL_PRIMARY,
          contents: 'Reply with OK',
        });
      } else if (provider === 'claude') {
        const resp = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': trimmedKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model: modelId || 'claude-3-7-sonnet-latest',
            max_tokens: 8,
            messages: [{ role: 'user', content: 'OK' }],
          }),
        });
        const data = (await resp.json()) as { error?: { message?: string } };
        if (!resp.ok) throw new Error(data.error?.message || `Anthropic HTTP ${resp.status}`);
      } else {
        const endpointMap: Record<string, { url: string; defaultModel: string }> = {
          openai: { url: 'https://api.openai.com/v1/chat/completions', defaultModel: 'gpt-4o-mini' },
          openrouter: { url: 'https://openrouter.ai/api/v1/chat/completions', defaultModel: OPENROUTER_FREE_MODEL },
          mistral: { url: 'https://api.mistral.ai/v1/chat/completions', defaultModel: 'mistral-small-latest' },
          deepseek: { url: 'https://api.deepseek.com/chat/completions', defaultModel: 'deepseek-chat' },
          groq: { url: 'https://api.groq.com/openai/v1/chat/completions', defaultModel: 'llama-3.3-70b-versatile' },
        };
        const rawEndpoint = customBase
          ? normalizeOpenAiCompatibleUrl(customBase)
          : endpointMap[provider]?.url || 'https://api.openai.com/v1/chat/completions';

        if (!isSafePublicHttpsUrl(rawEndpoint) || !rawEndpoint.startsWith('https://')) {
          throw new Error('Custom AI Base URL must be a valid public HTTPS endpoint.');
        }

        const resp = await fetch(rawEndpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${trimmedKey}`,
          },
          body: JSON.stringify({
            model: modelId || endpointMap[provider]?.defaultModel || 'gpt-4o-mini',
            max_tokens: 8,
            messages: [{ role: 'user', content: 'Reply with OK' }],
          }),
        });
        const data = (await resp.json()) as { error?: { message?: string } };
        if (!resp.ok) throw new Error(data.error?.message || `Upstream API HTTP ${resp.status}`);
      }

      res.json({
        ok: true,
        latencyMs: Date.now() - start,
        modelId: modelId || provider,
      });
    } catch (error) {
      sendApiError(res, error, 'API key verification failed.');
    }
  });

  // 6d. AI GitHub Actions Workflow YAML Validator & Secret Env Injector
  app.post('/api/ai/validate-yaml', async (req, res) => {
    try {
      const { yaml = '', secretNames = [] } = req.body as { yaml?: string; secretNames?: string[] };

      if (typeof yaml !== 'string' || !yaml.trim()) {
        res.status(400).json({ error: 'YAML workflow content is required.' });
        return;
      }

      const safeSecrets = Array.isArray(secretNames)
        ? Array.from(
            new Set(
              secretNames
                .map((s) => String(s).toUpperCase().replace(/[^A-Z0-9_]/g, '_'))
                .filter(Boolean)
            )
          ).slice(0, 30)
        : [];

      const sysInst = `You are a Principal DevOps & GitHub Actions CI/CD Engineer specializing in Android Gradle and Flutter APK/AAB builds.
Validate the provided GitHub Actions .yml workflow and fix any indentation, tab, syntax, or missing expression issues.
CRITICAL RULES:
1. Use strictly 2-space YAML indentation (no tabs).
2. Ensure all provided GitHub Secret names are referenced cleanly via \${{ secrets.NAME }} in job/build env blocks (never hardcode literal secret values).
3. Keep existing workflow_dispatch inputs (build_type, signed_keystore, auto_version_increment, run_tests), JDK 17, Android SDK setup, and APK artifact/release steps intact.
4. Return pure valid JSON with keys: valid (boolean), issues (string[]), summary (string), fixedYaml (string).`;

      const prompt = `ACTIVE VAULT SECRET NAMES TO INJECT AS ENV REFS:
${safeSecrets.length > 0 ? safeSecrets.join(', ') : 'KEYSTORE_BASE64, KEYSTORE_PASSWORD, KEY_ALIAS, KEY_PASSWORD'}

WORKFLOW YAML TO VALIDATE & FIX:
\`\`\`yaml
${yaml.slice(0, 24000)}
\`\`\`

Return JSON:
{
  "valid": boolean,
  "issues": ["list of syntax/indentation/missing secret env issues found, or empty if clean"],
  "summary": "short plain-language summary of validation and injected secrets",
  "fixedYaml": "the complete, properly indented, valid .yml file content"
}`;

      {
        const result = await callWithAutoRotation(sysInst, prompt); const parsed = result.parsed;
        res.json({ valid: Boolean(parsed.valid), issues: Array.isArray(parsed.issues) ? parsed.issues.map(String) : [], summary: String(parsed.summary || 'Validated & formatted GitHub Actions workflow.'), fixedYaml: String(parsed.fixedYaml || yaml), tokensUsed: result.tokensUsed });
        return;
      }

      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: MODEL_PRIMARY,
        contents: prompt,
        config: {
          systemInstruction: sysInst,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              valid: { type: Type.BOOLEAN },
              issues: { type: Type.ARRAY, items: { type: Type.STRING } },
              summary: { type: Type.STRING },
              fixedYaml: { type: Type.STRING },
            },
          },
        },
      });

      const parsed = safeJsonParse(response.text || '{}');
      res.json({
        valid: Boolean(parsed.valid),
        issues: Array.isArray(parsed.issues) ? (parsed.issues as string[]).map(String) : [],
        summary: String(parsed.summary || 'Validated & formatted GitHub Actions workflow.'),
        fixedYaml: String(parsed.fixedYaml || yaml),
        tokensUsed: response.usageMetadata?.totalTokenCount || 350,
      });
    } catch (error) {
      sendApiError(res, error, 'YAML validation failed.');
    }
  });

  // 7. Postman-Style API Request Tester Proxy (with SSRF guard)
  app.post('/api/proxy/request', async (req, res) => {
    try {
      const { url, method = 'GET', headers = {}, body } = req.body as {
        url?: string;
        method?: string;
        headers?: Record<string, string>;
        body?: string;
      };

      if (!url || !isSafePublicHttpsUrl(url)) {
        res.status(400).json({ error: 'Target URL must be a valid public http(s) URL.' });
        return;
      }

      const start = Date.now();
      const allowedMethods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'];
      const upperMethod = method.toUpperCase();
      if (!allowedMethods.includes(upperMethod)) {
        res.status(400).json({ error: 'Unsupported HTTP method.' });
        return;
      }

      const upstream = await fetch(url, {
        method: upperMethod,
        headers,
        body: ['GET', 'HEAD'].includes(upperMethod) ? undefined : body,
      });
      const text = await upstream.text();
      const durationMs = Date.now() - start;

      res.json({
        status: upstream.status,
        statusText: upstream.statusText,
        durationMs,
        headers: Object.fromEntries(upstream.headers.entries()),
        body: text.slice(0, 50000),
      });
    } catch (error) {
      sendApiError(res, error, 'API request failed.');
    }
  });

  // 8. Server-side Webhook Relay for Telegram / WhatsApp Build Alerts
  app.post('/api/webhooks/notify', async (req, res) => {
    try {
      const { webhookUrl, message } = req.body as { webhookUrl?: string; message?: string };
      if (!webhookUrl || !message) {
        res.status(400).json({ error: 'webhookUrl and message are required.' });
        return;
      }
      if (!isSafePublicHttpsUrl(webhookUrl) || !webhookUrl.startsWith('https://')) {
        res.status(400).json({ error: 'Webhook URL must be a valid public HTTPS endpoint.' });
        return;
      }

      const upstream = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: message, message }),
      });

      if (!upstream.ok) {
        res.status(502).json({ error: `Webhook responded with HTTP ${upstream.status}` });
        return;
      }

      res.json({ ok: true });
    } catch (error) {
      sendApiError(res, error, 'Webhook dispatch failed.');
    }
  });

  // 9. Server-side Proxy for GitHub Actions Raw Job Logs (handles 302 Azure blob redirect cleanly)
  app.post('/api/github/job-logs', async (req, res) => {
    try {
      const { owner, repo, jobId, token } = req.body as {
        owner?: string;
        repo?: string;
        jobId?: number | string;
        token?: string;
      };

      const slugPattern = /^[a-zA-Z0-9._-]+$/;
      if (!owner || !repo || !slugPattern.test(owner) || !slugPattern.test(repo)) {
        res.status(400).json({ error: 'Valid GitHub owner and repo are required.' });
        return;
      }
      const numericJobId = Number(jobId);
      if (!Number.isInteger(numericJobId) || numericJobId <= 0) {
        res.status(400).json({ error: 'Valid numeric jobId is required.' });
        return;
      }
      if (!token || !token.trim()) {
        res.status(400).json({ error: 'GitHub access token is required. Connect GitHub first.' });
        return;
      }

      const ghUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/jobs/${numericJobId}/logs`;
      const upstream = await fetch(ghUrl, {
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token.trim()}`,
          'User-Agent': 'DevNova-AI',
          'X-GitHub-Api-Version': '2022-11-28',
        },
        redirect: 'follow',
      });

      if (!upstream.ok) {
        res.status(upstream.status).json({ error: `GitHub logs returned HTTP ${upstream.status}` });
        return;
      }

      const text = await upstream.text();
      res.json({ logs: text.slice(-30000) });
    } catch (error) {
      sendApiError(res, error, 'Failed to fetch GitHub job logs.');
    }
  });

  // 9d. Multi-Agent Builder (Server-Sent Events: live progress of every agent)
  app.post('/api/ai/agents/run', async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 8000) : '';
    if (!prompt) {
      res.status(400).json({ error: 'Prompt is required.' });
      return;
    }
    const existing = sanitizeAgentFiles(body.existingFiles);
    const existingTitle = typeof body.existingTitle === 'string' ? body.existingTitle.slice(0, 120) : '';
    const existingSummary = typeof body.existingSummary === 'string' ? body.existingSummary.slice(0, 1500) : '';
    const history = Array.isArray(body.history)
      ? (body.history as Array<{ role?: string; content?: string }>)
          .slice(-6)
          .map((m) => `${String(m?.role || 'user').toUpperCase()}: ${String(m?.content || '').slice(0, 800)}`)
          .join('\n')
      : '';
    const isEdit = existing.length > 0;

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    let closed = false;
    res.on('close', () => {
      closed = true;
    });
    const send = (event: Record<string, unknown>) => {
      if (!closed) res.write(`data: ${JSON.stringify(event)}\n\n`);
    };
    const heartbeat = setInterval(() => {
      if (!closed) res.write(': ping\n\n');
    }, 15_000);

    let totalTokens = 0;
    const step = async (
      id: AgentId,
      system: string,
      userPrompt: string,
      schema: string,
      summarize: (p: Record<string, unknown>) => string
    ): Promise<Record<string, unknown> | null> => {
      if (closed) throw new AiProviderError('Client disconnected.', 499);
      send({ type: 'agent_start', agent: id });
      const started = Date.now();
      try {
        const r = await callWithAutoRotation(
          `${AGENT_COMMON_RULES}\n${system}`,
          `${userPrompt}\n\nRespond STRICTLY with valid JSON matching: ${schema}`
        );
        totalTokens += r.tokensUsed || 0;
        send({ type: 'agent_done', agent: id, ms: Date.now() - started, summary: summarize(r.parsed).slice(0, 600) });
        return r.parsed;
      } catch (error) {
        send({ type: 'agent_error', agent: id, error: cleanErrorMessage(error, 'Agent failed.').slice(0, 300) });
        return null;
      }
    };

    try {
      const projectContext = isEdit
        ? `EXISTING PROJECT "${existingTitle || 'untitled'}" (the user wants this SAME project changed, not a new one)
Summary: ${existingSummary || '(none)'}
FILES:
${agentFilesToText(existing)}`
        : 'NEW PROJECT (nothing exists yet).';
      const baseContext = `${history ? `CONVERSATION SO FAR:\n${history}\n\n` : ''}${projectContext}\n\nUSER REQUEST:\n${prompt}`;

      // 1. Researcher
      const research = await step(
        'researcher',
        `ROLE: AI Researcher. Understand what the user wants (app, website, game, business plan, or a change to the existing project) and write a concrete, realistic plan. ${
          isEdit ? 'This is an EDIT: list exactly what must change and what must stay untouched.' : ''
        }`,
        baseContext,
        '{"kind":"website"|"app"|"game"|"business-plan"|"other","title":string,"summary":string,"goals":[string],"features":[string],"techPlan":string,"filePlan":[{"path":string,"purpose":string}],"risks":[string]}',
        (p) => `${String(p.title || 'Plan')}: ${String(p.summary || '')}`
      );
      if (!research) {
        send({ type: 'error', error: 'The Researcher agent failed, so the pipeline was stopped. Check your AI key / quota and try again.' });
        return;
      }
      const kind = ['website', 'app', 'game', 'business-plan', 'other'].includes(String(research.kind)) ? String(research.kind) : 'website';
      const title = (typeof research.title === 'string' && research.title.trim() ? research.title.trim() : existingTitle || 'Untitled project').slice(0, 100);
      const researchText = JSON.stringify(research).slice(0, 9000);

      // 2. Designer
      const design = await step(
        'designer',
        'ROLE: AI Designer. Define the UI/UX: visual style, color palette (hex), typography, layout of every screen/section, components, states and interactions. Mobile-first and accessible.',
        `${baseContext}\n\nRESEARCHER PLAN:\n${researchText}`,
        '{"style":string,"palette":{"primary":string,"secondary":string,"background":string,"text":string,"accent":string},"typography":string,"screens":[{"name":string,"layout":string}],"components":[string],"interactions":[string],"accessibility":[string]}',
        (p) => `${String(p.style || 'Design ready')} · ${(Array.isArray(p.screens) ? p.screens.length : 0)} screen(s)`
      );
      const designText = JSON.stringify(design || { note: 'Designer unavailable: choose a clean modern style.' }).slice(0, 9000);

      // 3. Developer
      const dev = await step(
        'developer',
        `ROLE: AI Developer. Write the COMPLETE, working project as plain static files that run when index.html is opened in a browser inside a sandboxed iframe: HTML + CSS + vanilla JavaScript (CDN libraries over https are allowed). No build step, no Node server, no TODO/placeholder code, relative links between files, responsive (mobile-first ~390px and desktop). The sandbox has no same-origin access, so wrap every localStorage/sessionStorage use in try/catch.
Project kinds: "website" -> real multi-section site; "app" -> interactive mobile-first app prototype in HTML/JS; "game" -> playable game (canvas or DOM) with score and restart; "business-plan" -> BUSINESS_PLAN.md (market, customers, model, pricing, costs, 12-month roadmap, risks) plus an index.html that presents it nicely.
Payments: use the provider's client-side checkout (e.g. Razorpay Checkout) with a clearly named placeholder key; order creation and verification must be server-side, so add a short README note explaining that.
${
          isEdit
            ? 'This is an EDIT: return ONLY the files you create or change (complete new content for each), and list removed files in deletedPaths. Keep every other file exactly as it is.'
            : 'Return every file of the project, including index.html and a short README.md.'
        }`,
        `${baseContext}\n\nRESEARCHER PLAN:\n${researchText}\n\nDESIGNER SPEC:\n${designText}`,
        '{"files":[{"path":string,"content":string}],"deletedPaths":[string],"notes":string}',
        (p) => `${sanitizeAgentFiles(p.files).length} file(s) written${typeof p.notes === 'string' && p.notes ? ` — ${p.notes}` : ''}`
      );
      const devFiles = dev ? sanitizeAgentFiles(dev.files) : [];
      if (!dev || (!devFiles.length && !isEdit)) {
        send({ type: 'error', error: 'The Developer agent did not return any code. Try again, or simplify the request.' });
        return;
      }

      // merge developer output onto the existing project
      const fileMap = new Map<string, string>(existing.map((f) => [f.path, f.content]));
      const changed = new Set<string>();
      for (const f of devFiles) {
        fileMap.set(f.path, f.content);
        changed.add(f.path);
      }
      for (const raw of strList(dev.deletedPaths, 30)) {
        const p = cleanAgentPath(raw);
        if (p && fileMap.delete(p)) changed.add(p);
      }
      const currentFiles = () => Array.from(fileMap, ([path, content]) => ({ path, content }));
      const applyFixes = (raw: unknown): number => {
        let n = 0;
        for (const f of sanitizeAgentFiles(raw)) {
          if (!fileMap.has(f.path) && fileMap.size >= AGENT_MAX_FILES) continue;
          fileMap.set(f.path, f.content);
          changed.add(f.path);
          n++;
        }
        return n;
      };
      if (!fileMap.size) {
        send({ type: 'error', error: 'The project is empty after the Developer step.' });
        return;
      }

      // 4. Tester
      const tests = await step(
        'tester',
        'ROLE: AI Tester. Mentally execute the project like a QA engineer: broken links between files, JS errors, missing elements/ids, logic bugs, mobile layout problems, broken flows (forms, payments, game restart). Fix REAL bugs by returning the complete corrected content of each fixed file in fixedFiles; return an empty fixedFiles if nothing is broken. Do not restyle or rewrite working code.',
        `USER REQUEST:\n${prompt}\n\nPROJECT FILES:\n${agentFilesToText(currentFiles())}`,
        '{"passed":boolean,"summary":string,"issues":[{"severity":"low"|"medium"|"high","path":string,"problem":string}],"fixedFiles":[{"path":string,"content":string}]}',
        (p) => `${p.passed ? 'Passed' : 'Issues found'} — ${String(p.summary || '')}`
      );
      const testFixes = tests ? applyFixes(tests.fixedFiles) : 0;

      // 5. Security Reviewer
      const security = await step(
        'security',
        'ROLE: AI Security Reviewer. Audit the code: XSS / unsafe innerHTML with user data, eval or Function, hard-coded secrets or API keys, insecure payment handling (secrets in the browser, no server verification), unvalidated input, third-party scripts over http, missing rel="noopener", open redirects, sensitive data in localStorage. Fix real problems by returning the complete corrected files in fixedFiles; otherwise return an empty fixedFiles.',
        `USER REQUEST:\n${prompt}\n\nPROJECT FILES:\n${agentFilesToText(currentFiles())}`,
        '{"riskLevel":"low"|"medium"|"high","summary":string,"issues":[{"severity":"low"|"medium"|"high","path":string,"problem":string}],"fixedFiles":[{"path":string,"content":string}]}',
        (p) => `Risk: ${String(p.riskLevel || 'unknown')} — ${String(p.summary || '')}`
      );
      const securityFixes = security ? applyFixes(security.fixedFiles) : 0;

      // 6. Final Decision Maker
      const decision = await step(
        'decider',
        'ROLE: AI Final Decision Maker. Weigh the Researcher goals, Tester report and Security report and decide whether the result can be delivered. Write the final message for the user: what was built or changed, anything they must configure (keys, backend), and sensible next steps.',
        `USER REQUEST:\n${prompt}\n\nGOALS:\n${researchText.slice(0, 3000)}\n\nTESTER REPORT:\n${JSON.stringify({ ...tests, fixedFiles: undefined }).slice(0, 3000)} (auto-fixed files: ${testFixes})\n\nSECURITY REPORT:\n${JSON.stringify({ ...security, fixedFiles: undefined }).slice(0, 3000)} (auto-fixed files: ${securityFixes})\n\nFINAL FILES: ${currentFiles().map((f) => f.path).join(', ')}`,
        '{"verdict":"approve"|"approve_with_notes"|"needs_work","summary":string,"reply":string,"nextSteps":[string]}',
        (p) => `${String(p.verdict || 'approve_with_notes')} — ${String(p.summary || '')}`
      );

      const finalFiles = currentFiles();
      send({
        type: 'result',
        title,
        kind,
        files: finalFiles,
        changedPaths: Array.from(changed),
        isEdit,
        verdict: decision && typeof decision.verdict === 'string' ? decision.verdict : 'approve_with_notes',
        reply:
          decision && typeof decision.reply === 'string' && decision.reply.trim()
            ? decision.reply
            : `${title} तैयार है (${finalFiles.length} फ़ाइलें).`,
        summary: typeof research.summary === 'string' ? research.summary : '',
        nextSteps: strList(decision?.nextSteps, 8),
        report: {
          research: { goals: strList(research.goals), features: strList(research.features), risks: strList(research.risks) },
          tests: { passed: Boolean(tests?.passed), summary: String(tests?.summary || 'Tester unavailable'), fixed: testFixes, issues: Array.isArray(tests?.issues) ? (tests!.issues as unknown[]).slice(0, 15) : [] },
          security: { riskLevel: String(security?.riskLevel || 'unknown'), summary: String(security?.summary || 'Security review unavailable'), fixed: securityFixes, issues: Array.isArray(security?.issues) ? (security!.issues as unknown[]).slice(0, 15) : [] },
        },
        tokensUsed: totalTokens,
      });
    } catch (error) {
      send({ type: 'error', error: cleanErrorMessage(error, 'Multi-agent pipeline failed.') });
    } finally {
      clearInterval(heartbeat);
      send({ type: 'done' });
      res.end();
    }
  });

  // 9e. Smart Project Memory: which saved project does the user mean ("the website from yesterday")?
  app.post('/api/ai/agents/resolve-project', async (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 2000) : '';
      const projects = (Array.isArray(body.projects) ? body.projects : [])
        .slice(0, 40)
        .map((p) => p as { id?: unknown; title?: unknown; summary?: unknown; kind?: unknown; updatedAt?: unknown })
        .filter((p) => typeof p.id === 'string' && p.id)
        .map((p) => ({
          id: String(p.id).slice(0, 80),
          title: String(p.title || '').slice(0, 100),
          summary: String(p.summary || '').slice(0, 300),
          kind: String(p.kind || '').slice(0, 20),
          updatedAt: String(p.updatedAt || '').slice(0, 40),
        }));
      if (!prompt || !projects.length) {
        res.json({ projectId: null, reason: 'no saved projects' });
        return;
      }
      const activeId = typeof body.activeProjectId === 'string' ? body.activeProjectId : '';
      const { parsed } = await callWithAutoRotation(
        `${AGENT_COMMON_RULES}\nROLE: Project Memory resolver. Decide whether the user's message is about changing/continuing one of their SAVED projects (for example "add payment to yesterday's website", "कल वाली वेबसाइट में पेमेंट जोड़ दो", "continue the game") or asks for something NEW. Match by meaning, kind, title, summary and recency. Today is ${new Date().toISOString().slice(0, 10)}. If the message clearly asks to build something new, or you are not reasonably sure, answer null.`,
        `SAVED PROJECTS (newest first):\n${JSON.stringify(projects)}\n\nPROJECT CURRENTLY OPEN: ${activeId || 'none'}\n\nUSER MESSAGE:\n${prompt}\n\nRespond STRICTLY with valid JSON matching: {"projectId": string|null, "reason": string}`
      );
      const id = typeof parsed.projectId === 'string' ? parsed.projectId : null;
      res.json({ projectId: id && projects.some((p) => p.id === id) ? id : null, reason: typeof parsed.reason === 'string' ? parsed.reason.slice(0, 200) : '' });
    } catch (error) {
      sendApiError(res, error, 'Failed to resolve the project.');
    }
  });

  // 9b. GitHub-style Repository Secrets (names only are ever returned; values are write-only)
  // GET    /api/github/secrets?owner=&repo=            -> list secret names + updated time
  // POST   /api/github/secrets {owner,repo,name,value} -> encrypt with the repo public key (libsodium) and PUT to GitHub
  // DELETE /api/github/secrets/:name?owner=&repo=      -> delete a secret
  // The GitHub token travels in the "Authorization: Bearer <token>" header and is never stored or logged.
  app.get('/api/github/secrets', async (req, res) => {
    try {
      const token = readGithubToken(req);
      const { owner, repo } = readRepoRef(req.query as Record<string, unknown>);
      const secrets = await fetchRepoSecretList(token, owner, repo);
      res.json({ secrets, total: secrets.length });
    } catch (error) {
      sendGithubError(res, error, 'Failed to list repository secrets.');
    }
  });

  app.post('/api/github/secrets', async (req, res) => {
    try {
      const token = readGithubToken(req);
      const body = (req.body || {}) as Record<string, unknown>;
      const { owner, repo } = readRepoRef(body);
      const name = normalizeSecretName(body.name);
      const value = typeof body.value === 'string' ? body.value : '';
      if (!value) throw new GithubApiError('Secret value is required.', 400);
      if (Buffer.byteLength(value, 'utf8') > 48 * 1024) throw new GithubApiError('Secret value is too large (GitHub limit is 48 KB).', 400);

      const base = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/secrets`;
      const { data: pk } = await githubRequest<{ key_id: string; key: string }>(token, 'GET', `${base}/public-key`);
      if (!pk?.key || !pk?.key_id) throw new GithubApiError('GitHub did not return a repository public key.', 502);
      const encrypted_value = await encryptForGithub(pk.key, value);
      const put = await githubRequest(token, 'PUT', `${base}/${encodeURIComponent(name)}`, { encrypted_value, key_id: pk.key_id });
      res.json({ ok: true, name, created: put.status === 201, updatedAt: new Date().toISOString() });
    } catch (error) {
      sendGithubError(res, error, 'Failed to save repository secret.');
    }
  });

  app.delete('/api/github/secrets/:name', async (req, res) => {
    try {
      const token = readGithubToken(req);
      const { owner, repo } = readRepoRef(req.query as Record<string, unknown>);
      const name = normalizeSecretName(req.params.name);
      await githubRequest(token, 'DELETE', `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/secrets/${encodeURIComponent(name)}`);
      res.json({ ok: true, name });
    } catch (error) {
      sendGithubError(res, error, 'Failed to delete repository secret.');
    }
  });

  // 9c. Build APK -> auto-inject ALL repository secrets into the workflow's build step(s).
  // Fetches every secret NAME of the repo, then edits .github/workflows/<file> so each build step gets
  //   NAME: ${{ secrets.NAME }}   and   VITE_NAME: ${{ secrets.NAME }}
  // and commits it (only when something changed). Call this right before dispatching the workflow.
  app.post('/api/github/inject-secrets', async (req, res) => {
    try {
      const token = readGithubToken(req);
      const body = (req.body || {}) as Record<string, unknown>;
      const { owner, repo } = readRepoRef(body);
      const branch = typeof body.branch === 'string' && /^[\w./-]{1,200}$/.test(body.branch) ? body.branch : '';
      const workflowFile = typeof body.workflowFile === 'string' && /^[\w.-]+\.ya?ml$/i.test(body.workflowFile) ? body.workflowFile : 'build-apk.yml';
      const filePath = `.github/workflows/${workflowFile}`;

      const secrets = await fetchRepoSecretList(token, owner, repo);
      const names = secrets.map((s) => s.name);

      const contentsUrl = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${filePath.split('/').map(encodeURIComponent).join('/')}`;
      let file: { content?: string; sha?: string };
      try {
        file = (await githubRequest<{ content?: string; sha?: string }>(token, 'GET', `${contentsUrl}${branch ? `?ref=${encodeURIComponent(branch)}` : ''}`)).data;
      } catch (e) {
        if (e instanceof GithubApiError && e.status === 404) {
          throw new GithubApiError(`Workflow file ${filePath} was not found in ${owner}/${repo}${branch ? ` (${branch})` : ''}. Create it first from the Workflow tab.`, 404);
        }
        throw e;
      }
      if (!file.content || !file.sha) throw new GithubApiError(`Could not read ${filePath}.`, 502);
      const original = Buffer.from(file.content.replace(/\n/g, ''), 'base64').toString('utf8');
      const result = injectSecretsIntoWorkflowYaml(original, names);

      if (result.yaml === original) {
        res.json({ ok: true, changed: false, secretNames: names, envKeys: result.envKeys, injectedSteps: result.injectedSteps, file: filePath });
        return;
      }
      if (result.injectedSteps === 0 && names.length > 0) {
        res.json({
          ok: true,
          changed: false,
          secretNames: names,
          envKeys: result.envKeys,
          injectedSteps: 0,
          file: filePath,
          warning: 'No build step (gradlew / flutter build / npm run build ...) was found in the workflow, so nothing was injected.',
        });
        return;
      }
      const put = await githubRequest<{ commit?: { sha?: string } }>(token, 'PUT', contentsUrl, {
        message: `DevNova AI: auto-inject ${names.length} repository secret(s) into ${workflowFile}`,
        content: Buffer.from(result.yaml, 'utf8').toString('base64'),
        sha: file.sha,
        ...(branch ? { branch } : {}),
      });
      res.json({
        ok: true,
        changed: true,
        secretNames: names,
        envKeys: result.envKeys,
        injectedSteps: result.injectedSteps,
        file: filePath,
        commitSha: put.data?.commit?.sha || null,
      });
    } catch (error) {
      sendGithubError(res, error, 'Failed to inject repository secrets into the workflow.');
    }
  });

  // 10. Razorpay Order Creation & HMAC Signature Verification
  app.post('/api/razorpay/create-order', async (req, res) => {
    try {
      const { tier, razorpayKeyId } = req.body as {
        tier?: 'monthly' | 'yearly';
        razorpayKeyId?: string;
      };
      if (tier !== 'monthly' && tier !== 'yearly') {
        res.status(400).json({ error: 'tier must be "monthly" or "yearly".' });
        return;
      }

      const amountInr = tier === 'yearly' ? 999 : 299;
      const amountPaise = amountInr * 100;
      const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
      const keyId = (razorpayKeyId || '').trim();

      if (keySecret && keyId && /^rzp_(test|live)_[A-Za-z0-9]+$/.test(keyId)) {
        const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
        const orderRes = await fetch('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Basic ${authHeader}`,
          },
          body: JSON.stringify({
            amount: amountPaise,
            currency: 'INR',
            receipt: `dn_${tier}_${Date.now()}`,
            notes: { product: 'DevNova AI Pro', tier },
          }),
        });
        const orderData = (await orderRes.json()) as {
          id?: string;
          error?: { description?: string };
        };
        if (!orderRes.ok || !orderData.id) {
          res.status(502).json({
            error: orderData.error?.description || `Razorpay order creation failed (HTTP ${orderRes.status}).`,
          });
          return;
        }
        res.json({
          orderId: orderData.id,
          amountInr,
          amountPaise,
          currency: 'INR',
          mode: 'signed-order',
        });
        return;
      }

      res.json({
        orderId: null,
        amountInr,
        amountPaise,
        currency: 'INR',
        mode: 'client-checkout',
      });
    } catch (error) {
      sendApiError(res, error, 'Unable to prepare Razorpay checkout.');
    }
  });

  app.post('/api/razorpay/verify', (req, res) => {
    try {
      const { razorpay_payment_id, razorpay_order_id, razorpay_signature, tier } = req.body as {
        razorpay_payment_id?: string;
        razorpay_order_id?: string;
        razorpay_signature?: string;
        tier?: 'monthly' | 'yearly';
      };

      if (tier !== 'monthly' && tier !== 'yearly') {
        res.status(400).json({ error: 'Invalid subscription tier.' });
        return;
      }
      if (!razorpay_payment_id || !/^pay_[A-Za-z0-9]+$/.test(razorpay_payment_id.trim())) {
        res.status(400).json({ error: 'Invalid Razorpay payment ID.' });
        return;
      }

      const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
      if (keySecret && razorpay_order_id && razorpay_signature) {
        const expected = crypto
          .createHmac('sha256', keySecret)
          .update(`${razorpay_order_id.trim()}|${razorpay_payment_id.trim()}`)
          .digest('hex');
        const expectedBuf = Buffer.from(expected, 'utf8');
        const actualBuf = Buffer.from(razorpay_signature.trim(), 'utf8');
        if (
          expectedBuf.length !== actualBuf.length ||
          !crypto.timingSafeEqual(expectedBuf, actualBuf)
        ) {
          res.status(400).json({ error: 'Razorpay payment signature verification failed.' });
          return;
        }
      }

      res.json({
        verified: true,
        tier,
        amountInr: tier === 'yearly' ? 999 : 299,
        razorpayPaymentId: razorpay_payment_id.trim(),
      });
    } catch (error) {
      sendApiError(res, error, 'Payment verification failed.');
    }
  });

  // Unknown /api routes must answer with JSON, not the SPA index.html.
  // Hub / Studio / Live Terminal / Security routes (serverExtras.ts) and the Super Admin panel (adminPanel.ts).
  registerExtraRoutes(app, {
    callWithAutoRotation,
    sendApiError,
    cleanErrorMessage,
    redactSecrets,
    getGeminiClient,
    rateLimit,
    modelPrimary: MODEL_PRIMARY,
  });
  registerAdminRoutes(app, { rateLimit });

  app.use('/api', (req, res) => {
    res.status(404).json({ error: `API route not found: ${req.method} ${req.path}` });
  });

  // Mount Vite middleware in development, static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Final error handler: bad JSON, oversized bodies and anything unexpected become a clean JSON error.
  app.use((err: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const type = (err as { type?: string } | null)?.type;
    if (type === 'entity.too.large') {
      res.status(413).json({ error: 'Request is too large (limit 15 MB). Send fewer or smaller files.' });
      return;
    }
    if (type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Invalid JSON in request body.' });
      return;
    }
    console.error(`[unhandled-route-error] ${req.method} ${req.originalUrl}: ${cleanErrorMessage(err, 'Internal server error.')}`);
    if (!res.headersSent) res.status(500).json({ error: cleanErrorMessage(err, 'Internal server error.') });
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DevNova AI running at http://0.0.0.0:${PORT}`);
    const appUrl = normalizeBaseUrl(process.env.APP_URL || '') || normalizeBaseUrl(process.env.RENDER_EXTERNAL_URL || '') || '(auto-detected from request)';
    console.log(
      `[config] gemini keys=${getGeminiKeys().length} model=${MODEL_PRIMARY} | openrouter=${process.env.OPENROUTER_API_KEY ? getOpenRouterModels().join(',') : 'off'} | mistral=${process.env.MISTRAL_API_KEY ? 'on' : 'off'} | groq=${process.env.GROQ_API_KEY ? 'on' : 'off'} | free-backup=pollinations(${POLLINATIONS_MODELS.join(',')}) | github-oauth=${getGithubOAuthCredentials() ? 'on' : 'OFF (missing GITHUB_CLIENT_ID/SECRET)'} | base-url=${appUrl}`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start DevNova AI server:', err);
  process.exit(1);
});
