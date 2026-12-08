import type {
  AIModelId,
  BuilderFramework,
  ChatAttachment,
  ChatMessage,
  DoctorFinding,
  ProjectFile,
} from '../types/devnova';

export interface AIChatResponse {
  reply: string;
  changes: Array<{
    path: string;
    action: 'create' | 'update' | 'delete';
    reason?: string;
    content?: string;
  }>;
  previewHtml?: string;
  tokensUsed?: number;
}


interface PuterAiGlobal {
  ai: { chat: (prompt: string, options?: Record<string, unknown>) => Promise<unknown> };
}

declare global {
  interface Window { puter?: PuterAiGlobal }
}

function getPuterText(result: unknown): string {
  if (typeof result === 'string') return result;
  if (result && typeof result === 'object') {
    const value = result as { text?: unknown; message?: { content?: unknown }; content?: unknown };
    if (typeof value.message?.content === 'string') return value.message.content;
    if (typeof value.text === 'string') return value.text;
    if (typeof value.content === 'string') return value.content;
  }
  return JSON.stringify(result);
}

async function sendChatViaPuter(params: {
  prompt: string;
  modelId: string;
  framework?: BuilderFramework;
  history: ChatMessage[];
  projectPaths: string[];
  filesContext: Array<{ path: string; content: string }>;
  attachments: ChatAttachment[];
}): Promise<AIChatResponse> {
  if (typeof window === 'undefined' || !window.puter?.ai?.chat) {
    throw new Error('Puter.js is not available. Check your network connection and reload DevNova AI.');
  }
  const prompt = [
    'You are DevNova AI, a senior software engineering assistant.',
    `Framework: ${params.framework || 'android-compose'}`,
    `Project paths: ${params.projectPaths.join(', ')}`,
    'Conversation history:',
    ...params.history.map((message) => `${message.role}: ${message.content}`),
    'Relevant project files:',
    ...params.filesContext.map((file) => `--- ${file.path} ---\n${file.content}`),
    'User request:',
    params.prompt,
    'Return JSON only with this shape: {"reply":"...","changes":[{"path":"...","action":"create|update|delete","reason":"...","content":"..."}],"previewHtml":""}. Do not include markdown fences.'
  ].join('\n\n');
  const result = await window.puter.ai.chat(prompt);
  const raw = getPuterText(result).trim();
  const jsonText = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    const parsed = JSON.parse(jsonText) as Partial<AIChatResponse>;
    if (typeof parsed.reply === 'string') {
      return {
        reply: parsed.reply,
        changes: Array.isArray(parsed.changes) ? parsed.changes.filter((change) =>
          change && typeof change.path === 'string' &&
          ['create', 'update', 'delete'].includes(change.action)
        ) : [],
        previewHtml: typeof parsed.previewHtml === 'string' ? parsed.previewHtml : undefined,
      };
    }
  } catch {
    // Providers sometimes return plain text instead of the requested JSON schema.
  }
  return { reply: raw || 'Puter completed the request.', changes: [] };
}

export async function sendAiChat(
  params: {
    prompt: string;
    modelId: AIModelId | string;
    framework?: BuilderFramework;
    history: ChatMessage[];
    projectPaths: string[];
    filesContext: Array<{ path: string; content: string }>;
    attachments: ChatAttachment[];
    externalProvider?: {
      provider: string;
      apiKey: string;
      endpointUrl?: string;
      modelName?: string;
    };
  },
  signal?: AbortSignal
): Promise<AIChatResponse> {
  let backendFailure = 'The DevNova AI backend is unavailable.';
  try {
    const res = await fetch('/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        prompt: params.prompt,
        modelId: params.modelId,
        framework: params.framework || 'android-compose',
        history: params.history.map((m) => ({ role: m.role, content: m.content })),
        projectPaths: params.projectPaths,
        filesContext: params.filesContext,
        attachments: params.attachments.map((a) => ({
          name: a.name,
          mime: a.mime,
          base64: a.base64,
          content: a.content,
        })),
        externalProvider: params.externalProvider,
      }),
    });
    const data = (await res.json()) as AIChatResponse & { error?: string };
    if (res.ok) return data;
    backendFailure = data.error || `AI request failed (${res.status})`;
  } catch (error) {
    if (signal?.aborted) throw error;
    backendFailure = error instanceof Error ? error.message : String(error);
  }

  // Puter.js runs in the browser and uses the signed-in user's Puter account/usage.
  try {
    return await sendChatViaPuter(params);
  } catch (puterError) {
    const detail = puterError instanceof Error ? puterError.message : String(puterError);
    throw new Error(`DevNova backend failed (${backendFailure}). Puter fallback failed (${detail}).`);
  }
}

export interface ExternalAiConfigPayload {
  provider: string;
  apiKey: string;
  endpointUrl?: string;
  modelName?: string;
}

export async function runAiProjectDoctor(
  files: ProjectFile[],
  options?: { activeFilePath?: string | null; externalProvider?: ExternalAiConfigPayload }
): Promise<{
  summary: string;
  findings: DoctorFinding[];
  fixes: Array<{ path: string; reason: string; content: string }>;
  tokensUsed?: number;
}> {
  const res = await fetch('/api/ai/doctor', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      files: files.filter((f) => !f.isBase64).map((f) => ({ path: f.path, content: f.content })),
      activeFilePath: options?.activeFilePath,
      externalProvider: options?.externalProvider,
    }),
  });
  const data = (await res.json()) as {
    summary: string;
    findings: DoctorFinding[];
    fixes: Array<{ path: string; reason: string; content: string }>;
    tokensUsed?: number;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `AI Project Doctor failed (${res.status})`);
  }
  return data;
}

export async function runAiQualitySuite(params: {
  mode: 'planner' | 'tests' | 'bugs' | 'security' | 'docs' | 'upgrade' | 'monetize';
  files: ProjectFile[];
  extraConfig?: Record<string, string>;
}): Promise<{
  report: string;
  checklist: string[];
  changes: Array<{ path: string; action: 'create' | 'update' | 'delete'; reason?: string; content?: string }>;
  tokensUsed?: number;
}> {
  const res = await fetch('/api/ai/quality-suite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode: params.mode,
      extraConfig: params.extraConfig,
      files: params.files.map((f) => ({ path: f.path, content: f.content })),
    }),
  });
  const data = (await res.json()) as {
    report: string;
    checklist: string[];
    changes: Array<{ path: string; action: 'create' | 'update' | 'delete'; reason?: string; content?: string }>;
    tokensUsed?: number;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `AI Quality Suite (${params.mode}) failed.`);
  }
  return data;
}

export async function runAiBuildHealer(params: {
  logs: string;
  files: ProjectFile[];
  attempt: number;
  externalProvider?: ExternalAiConfigPayload;
}): Promise<{
  diagnosis: string;
  changes: Array<{ path: string; action: 'create' | 'update' | 'delete'; reason?: string; content?: string }>;
  tokensUsed?: number;
}> {
  const res = await fetch('/api/ai/heal', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      logs: params.logs,
      attempt: params.attempt,
      files: params.files.filter((f) => !f.isBase64).map((f) => ({ path: f.path, content: f.content })),
      externalProvider: params.externalProvider,
    }),
  });
  const data = (await res.json()) as {
    diagnosis: string;
    changes: Array<{ path: string; action: 'create' | 'update' | 'delete'; reason?: string; content?: string }>;
    tokensUsed?: number;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `AI Auto-Healer failed (${res.status})`);
  }
  return data;
}

export async function runAiBackendWirer(params: {
  provider: 'supabase' | 'firebase';
  config: Record<string, string>;
  files: ProjectFile[];
}): Promise<{
  summary: string;
  changes: Array<{ path: string; action: 'create' | 'update' | 'delete'; reason?: string; content?: string }>;
  tokensUsed?: number;
}> {
  const res = await fetch('/api/ai/wire-backend', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      provider: params.provider,
      config: params.config,
      files: params.files.map((f) => ({ path: f.path, content: f.content })),
    }),
  });
  const data = (await res.json()) as {
    summary: string;
    changes: Array<{ path: string; action: 'create' | 'update' | 'delete'; reason?: string; content?: string }>;
    tokensUsed?: number;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Backend wiring failed (${res.status})`);
  }
  return data;
}

export async function generatePlayStoreListing(params: {
  appName: string;
  packageName: string;
  apkName: string;
  files: ProjectFile[];
}): Promise<{
  title: string;
  shortDescription: string;
  longDescription: string;
  privacyPolicyHtml: string;
  featureGraphicSvg: string;
  tokensUsed?: number;
}> {
  const res = await fetch('/api/ai/store-listing', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      appName: params.appName,
      packageName: params.packageName,
      apkName: params.apkName,
      files: params.files.map((f) => ({ path: f.path, content: f.content })),
    }),
  });
  const data = (await res.json()) as {
    title: string;
    shortDescription: string;
    longDescription: string;
    privacyPolicyHtml: string;
    featureGraphicSvg: string;
    tokensUsed?: number;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Store listing generation failed.');
  }
  return data;
}

export async function runApiTesterProxy(params: {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}): Promise<{
  status: number;
  statusText: string;
  durationMs: number;
  headers: Record<string, string>;
  body: string;
}> {
  const res = await fetch('/api/proxy/request', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as {
    status: number;
    statusText: string;
    durationMs: number;
    headers: Record<string, string>;
    body: string;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'API proxy request failed.');
  }
  return data;
}

export async function sendBuildWebhookAlert(webhookUrl: string, message: string): Promise<void> {
  if (!webhookUrl.trim()) return;
  await fetch('/api/webhooks/notify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ webhookUrl, message }),
  });
}

export async function fetchLiveProviderModels(params: {
  provider: string;
  apiKey: string;
  baseUrl?: string;
}): Promise<Array<{ id: string; label: string }>> {
  const res = await fetch('/api/ai/models', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as {
    models?: Array<{ id: string; label: string }>;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Failed to fetch models (${res.status})`);
  }
  return data.models || [];
}

export async function testAiProviderKey(params: {
  provider: string;
  apiKey: string;
  baseUrl?: string;
  modelId?: string;
}): Promise<{ ok: boolean; latencyMs: number; modelId: string }> {
  const res = await fetch('/api/ai/test-key', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    latencyMs?: number;
    modelId?: string;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Key verification failed (${res.status})`);
  }
  return {
    ok: Boolean(data.ok),
    latencyMs: data.latencyMs || 0,
    modelId: data.modelId || params.modelId || params.provider,
  };
}

export async function validateAndFixWorkflowYaml(params: {
  yaml: string;
  secretNames: string[];
  externalProvider?: ExternalAiConfigPayload;
}): Promise<{
  valid: boolean;
  issues: string[];
  summary: string;
  fixedYaml: string;
  tokensUsed?: number;
}> {
  const res = await fetch('/api/ai/validate-yaml', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as {
    valid?: boolean;
    issues?: string[];
    summary?: string;
    fixedYaml?: string;
    tokensUsed?: number;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `YAML validation failed (${res.status})`);
  }
  return {
    valid: Boolean(data.valid),
    issues: Array.isArray(data.issues) ? data.issues : [],
    summary: data.summary || 'Workflow YAML validated & updated.',
    fixedYaml: data.fixedYaml || params.yaml,
    tokensUsed: data.tokensUsed,
  };
}
