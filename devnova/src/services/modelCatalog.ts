import type { AiProviderType } from '../types/devnova';

export interface CatalogModelItem {
  id: string;
  label: string;
  source: 'popular' | 'live';
}

export const AI_PROVIDER_META: Array<{ id: AiProviderType; label: string }> = [
  { id: 'gemini', label: 'Google Gemini' },
  { id: 'openrouter', label: 'OpenRouter' },
  { id: 'openai', label: 'OpenAI' },
  { id: 'claude', label: 'Anthropic Claude' },
  { id: 'deepseek', label: 'DeepSeek' },
  { id: 'mistral', label: 'Mistral AI' },
  { id: 'groq', label: 'Groq' },
  { id: 'custom', label: 'Custom Base URL' },
];

export const POPULAR_MODELS_BY_PROVIDER: Record<AiProviderType, Array<{ id: string; label: string }>> = {
  gemini: [
    { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
    { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
    { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash-Lite' },
  ],
  openrouter: [
    { id: 'anthropic/claude-3.7-sonnet', label: 'Claude 3.7 Sonnet (OpenRouter)' },
    { id: 'anthropic/claude-3.5-sonnet', label: 'Claude 3.5 Sonnet (OpenRouter)' },
    { id: 'google/gemini-2.5-pro', label: 'Gemini 2.5 Pro (OpenRouter)' },
    { id: 'google/gemini-2.5-flash', label: 'Gemini 2.5 Flash (OpenRouter)' },
    { id: 'openai/gpt-4.1', label: 'GPT-4.1 (OpenRouter)' },
    { id: 'openai/gpt-4o', label: 'GPT-4o (OpenRouter)' },
    { id: 'openai/o3-mini', label: 'o3-mini (OpenRouter)' },
    { id: 'deepseek/deepseek-r1', label: 'DeepSeek R1 (OpenRouter)' },
    { id: 'deepseek/deepseek-chat-v3-0324', label: 'DeepSeek V3 (OpenRouter)' },
    { id: 'qwen/qwen-2.5-coder-32b-instruct', label: 'Qwen 2.5 Coder 32B' },
    { id: 'meta-llama/llama-3.3-70b-instruct', label: 'Llama 3.3 70B Instruct' },
    { id: 'mistralai/mistral-large-2411', label: 'Mistral Large 2411' },
  ],
  mistral: [
    { id: 'mistral-large-latest', label: 'Mistral Large Latest' },
    { id: 'codestral-latest', label: 'Codestral Latest (Code)' },
    { id: 'mistral-medium-latest', label: 'Mistral Medium Latest' },
    { id: 'mistral-small-latest', label: 'Mistral Small Latest' },
    { id: 'pixtral-large-latest', label: 'Pixtral Large (Vision)' },
    { id: 'ministral-8b-latest', label: 'Ministral 8B' },
    { id: 'open-mistral-nemo', label: 'Mistral Nemo' },
  ],
  openai: [
    { id: 'gpt-4.1', label: 'GPT-4.1' },
    { id: 'gpt-4.1-mini', label: 'GPT-4.1 Mini' },
    { id: 'gpt-4.1-nano', label: 'GPT-4.1 Nano' },
    { id: 'gpt-4o', label: 'GPT-4o' },
    { id: 'gpt-4o-mini', label: 'GPT-4o Mini' },
    { id: 'o3', label: 'OpenAI o3' },
    { id: 'o3-mini', label: 'OpenAI o3-mini' },
    { id: 'o4-mini', label: 'OpenAI o4-mini' },
    { id: 'o1', label: 'OpenAI o1' },
  ],
  claude: [
    { id: 'claude-3-7-sonnet-20250219', label: 'Claude 3.7 Sonnet' },
    { id: 'claude-3-5-sonnet-20241022', label: 'Claude 3.5 Sonnet v2' },
    { id: 'claude-3-5-haiku-20241022', label: 'Claude 3.5 Haiku' },
    { id: 'claude-3-opus-20240229', label: 'Claude 3 Opus' },
  ],
  deepseek: [
    { id: 'deepseek-chat', label: 'DeepSeek Chat (V3)' },
    { id: 'deepseek-reasoner', label: 'DeepSeek Reasoner (R1)' },
    { id: 'deepseek-r1', label: 'DeepSeek R1' },
    { id: 'deepseek-coder', label: 'DeepSeek Coder' },
  ],
  groq: [
    { id: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B Versatile' },
    { id: 'llama-3.1-8b-instant', label: 'Llama 3.1 8B Instant' },
    { id: 'deepseek-r1-distill-llama-70b', label: 'DeepSeek R1 Distill Llama 70B' },
    { id: 'qwen-qwq-32b', label: 'Qwen QwQ 32B' },
    { id: 'mixtral-8x7b-32768', label: 'Mixtral 8x7B' },
    { id: 'gemma2-9b-it', label: 'Gemma 2 9B' },
  ],
  custom: [
    { id: 'gpt-4o', label: 'GPT-4o Compatible' },
    { id: 'deepseek-r1', label: 'DeepSeek R1' },
    { id: 'qwen-2.5-coder-32b-instruct', label: 'Qwen 2.5 Coder 32B' },
    { id: 'llama-3.3-70b-instruct', label: 'Llama 3.3 70B Instruct' },
  ],
};

export function mergeCatalogModels(
  provider: AiProviderType,
  liveModels: Array<{ id: string; label: string }> = []
): CatalogModelItem[] {
  const map = new Map<string, CatalogModelItem>();
  for (const m of liveModels) {
    map.set(m.id, { id: m.id, label: m.label || m.id, source: 'live' });
  }
  for (const p of POPULAR_MODELS_BY_PROVIDER[provider] || []) {
    if (!map.has(p.id)) {
      map.set(p.id, { id: p.id, label: p.label, source: 'popular' });
    }
  }
  return Array.from(map.values());
}
