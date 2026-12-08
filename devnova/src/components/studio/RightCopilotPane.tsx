import { useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  MessageSquare,
  Smartphone,
  Columns2,
  Mic,
  MicOff,
  Plus,
  Image as ImageIcon,
  AppWindow,
  FileArchive,
  ArrowUp,
  Square,
  RefreshCw,
  Trash2,
  X,
  ChevronRight,
  ChevronLeft,
  Sun,
  Moon,
  Wifi,
  BatteryCharging,
  Bug,
  Sparkles,
  Wrench,
  Loader2,
  Cpu,
  CheckCircle2,
  AlertTriangle,
  Crown,
} from 'lucide-react';
import { fetchLiveProviderModels, testAiProviderKey } from '../../services/aiAgent';
import {
  AI_PROVIDER_META,
  mergeCatalogModels,
  POPULAR_MODELS_BY_PROVIDER,
} from '../../services/modelCatalog';
import {
  SearchableChatModelSelect,
  SearchableModelPicker,
} from '../common/SearchableModelPicker';
import type {
  AiProviderKeyConfig,
  AiProviderType,
  ChatAttachment,
  ChatMessage,
  RightPaneMode,
  SelectedModelRef,
} from '../../types/devnova';

interface RightCopilotPaneProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  mode: RightPaneMode;
  onSelectMode: (mode: RightPaneMode) => void;
  availableModels: SelectedModelRef[];
  primaryModel: SelectedModelRef;
  onSelectPrimaryModel: (model: SelectedModelRef) => void;
  fixerModel: SelectedModelRef;
  onSelectFixerModel: (model: SelectedModelRef) => void;
  onQuickAddAiKeyModel: (entry: Omit<AiProviderKeyConfig, 'id' | 'createdAt'>) => SelectedModelRef;
  chatMessages: ChatMessage[];
  onClearChat: () => void;
  onSendMessage: (
    prompt: string,
    attachments: ChatAttachment[],
    signal: AbortSignal
  ) => Promise<void>;
  onScanAndFixBugs: () => Promise<void>;
  isScanningBugs: boolean;
  onUploadAppIcon: (filename: string, base64: string) => void;
  onExtractZipToWorkspace: (
    extracted: Array<{ path: string; content: string; isBase64?: boolean }>,
    zipName: string
  ) => void;
  previews: Array<{ path: string; html: string }>;
  selectedPreviewPath: string;
  onSelectPreviewPath: (path: string) => void;
  isPro: boolean;
  onRequirePro: (featureName: string) => void;
}

const BINARY_EXT_RE = /\.(png|jpe?g|webp|gif|ico|ttf|otf|woff2?)$/i;

export function RightCopilotPane({
  collapsed,
  onToggleCollapse,
  mode,
  onSelectMode,
  availableModels,
  primaryModel,
  onSelectPrimaryModel,
  fixerModel,
  onSelectFixerModel,
  onQuickAddAiKeyModel,
  chatMessages,
  onClearChat,
  onSendMessage,
  onScanAndFixBugs,
  isScanningBugs,
  onUploadAppIcon,
  onExtractZipToWorkspace,
  previews,
  selectedPreviewPath,
  onSelectPreviewPath,
  isPro,
  onRequirePro,
}: RightCopilotPaneProps) {
  const [prompt, setPrompt] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [micLang, setMicLang] = useState<'en-IN' | 'hi-IN' | 'en-US'>('en-IN');
  const [micNotice, setMicNotice] = useState<string | null>(null);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [mobileSubView, setMobileSubView] = useState<'chat' | 'preview'>('chat');
  const [previewKey, setPreviewKey] = useState(0);
  const [phoneTheme, setPhoneTheme] = useState<'dark' | 'light'>('dark');

  // Quick "+ Add AI & Model" modal right from chat (zero-typing searchable picker + live fetch)
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [qaProvider, setQaProvider] = useState<AiProviderType>('openrouter');
  const [qaLabel, setQaLabel] = useState('');
  const [qaKey, setQaKey] = useState('');
  const [qaBaseUrl, setQaBaseUrl] = useState('');
  const [qaSelectedModels, setQaSelectedModels] = useState<string[]>([
    POPULAR_MODELS_BY_PROVIDER.openrouter[0].id,
  ]);
  const [qaLiveModels, setQaLiveModels] = useState<
    Record<string, Array<{ id: string; label: string }>>
  >({});
  const [qaFetching, setQaFetching] = useState(false);
  const [qaTesting, setQaTesting] = useState(false);
  const [qaStatus, setQaStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [qaPickerForceOpen, setQaPickerForceOpen] = useState(false);
  const [qaAssignTarget, setQaAssignTarget] = useState<'primary' | 'fixer' | 'both'>('primary');

  const abortRef = useRef<AbortController | null>(null);
  const visionInputRef = useRef<HTMLInputElement>(null);
  const iconInputRef = useRef<HTMLInputElement>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  if (collapsed) {
    return (
      <div className="w-10 shrink-0 dn-glass border-l flex flex-col items-center py-3 gap-3">
        <button
          type="button"
          onClick={onToggleCollapse}
          title="Expand Copilot & Preview"
          className="p-1.5 rounded text-[var(--dn-muted)] hover:text-[var(--dn-text)]"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <MessageSquare className="w-4 h-4 text-[var(--dn-muted)]" />
      </div>
    );
  }

  const activePreview =
    previews.find((p) => p.path === selectedPreviewPath) || previews[0] || null;

  const themedPreviewHtml = activePreview?.html
    ? phoneTheme === 'light'
      ? activePreview.html
          .replace(/#09090B|#0F1117|#0A0B0F/gi, '#F8FAFC')
          .replace(/#F4F4F5|#E5E7EB/gi, '#0F172A')
      : activePreview.html
    : '';

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isGenerating || !prompt.trim()) return;

    const currentPrompt = prompt.trim();
    const currentAttachments = [...attachments];
    setPrompt('');
    setAttachments([]);
    setPlusMenuOpen(false);
    setIsGenerating(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await onSendMessage(currentPrompt, currentAttachments, controller.signal);
    } finally {
      abortRef.current = null;
      setIsGenerating(false);
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
    setIsGenerating(false);
  };

  const handleQaFetchModels = async () => {
    setQaStatus(null);
    if (!qaKey.trim()) {
      setQaStatus({ ok: false, msg: 'Paste an API Key first to fetch live models.' });
      return;
    }
    setQaFetching(true);
    try {
      const models = await fetchLiveProviderModels({
        provider: qaProvider,
        apiKey: qaKey.trim(),
        baseUrl: qaBaseUrl.trim() || undefined,
      });
      setQaLiveModels((prev) => ({ ...prev, [qaProvider]: models }));
      if (models.length > 0 && qaSelectedModels.length === 0) {
        setQaSelectedModels([models[0].id]);
      }
      setQaPickerForceOpen(true);
      setQaStatus({ ok: true, msg: `Fetched ${models.length} live model(s) into dropdown.` });
    } catch (err) {
      setQaStatus({
        ok: false,
        msg: err instanceof Error ? err.message : 'Failed to fetch models.',
      });
    } finally {
      setQaFetching(false);
    }
  };

  const handleQaTestKey = async () => {
    setQaStatus(null);
    if (!qaKey.trim()) {
      setQaStatus({ ok: false, msg: 'Paste an API Key first.' });
      return;
    }
    setQaTesting(true);
    try {
      const res = await testAiProviderKey({
        provider: qaProvider,
        apiKey: qaKey.trim(),
        baseUrl: qaBaseUrl.trim() || undefined,
        modelId: qaSelectedModels[0],
      });
      setQaStatus({
        ok: true,
        msg: `Verified & Live (${res.latencyMs}ms · ${res.modelId})`,
      });
    } catch (err) {
      setQaStatus({
        ok: false,
        msg: err instanceof Error ? err.message : 'Verification failed.',
      });
    } finally {
      setQaTesting(false);
    }
  };

  const handleQuickAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!qaKey.trim()) return;
    const fallbackId = POPULAR_MODELS_BY_PROVIDER[qaProvider]?.[0]?.id || 'gpt-4.1';
    const models =
      qaSelectedModels.length > 0 ? Array.from(new Set(qaSelectedModels)) : [fallbackId];
    const createdRef = onQuickAddAiKeyModel({
      provider: qaProvider,
      label: qaLabel.trim() || `${qaProvider.toUpperCase()} Key`,
      apiKey: qaKey.trim(),
      baseUrl: qaBaseUrl.trim() || undefined,
      models,
      revoked: false,
    });
    if (qaAssignTarget === 'primary' || qaAssignTarget === 'both') {
      onSelectPrimaryModel(createdRef);
    }
    if (qaAssignTarget === 'fixer' || qaAssignTarget === 'both') {
      onSelectFixerModel(createdRef);
    }
    setQaLabel('');
    setQaKey('');
    setQaBaseUrl('');
    setQaStatus(null);
    setQuickAddOpen(false);
  };

  const toggleMic = () => {
    setMicNotice(null);
    if (isRecording) {
      recognitionRef.current?.stop();
      setIsRecording(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        continuous: boolean;
        onresult: (event: {
          resultIndex: number;
          results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
        }) => void;
        onerror: (ev: { error?: string }) => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        continuous: boolean;
        onresult: (event: {
          resultIndex: number;
          results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
        }) => void;
        onerror: (ev: { error?: string }) => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
    };

    const SpeechRecognition = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setMicNotice('Voice-to-Code requires Chrome, Edge, or Safari with Web Speech API support.');
      return;
    }

    const rec = new SpeechRecognition();
    rec.lang = micLang;
    rec.interimResults = true;
    rec.continuous = true;
    const base = prompt ? prompt + ' ' : '';

    rec.onresult = (ev) => {
      let transcript = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        transcript += ev.results[i][0].transcript;
      }
      setPrompt(base + transcript);
    };
    rec.onerror = (ev) => {
      setIsRecording(false);
      setMicNotice(
        ev.error === 'not-allowed'
          ? 'Microphone permission denied. Allow mic access in browser settings.'
          : `Voice recognition stopped (${ev.error || 'error'}).`
      );
    };
    rec.onend = () => setIsRecording(false);

    try {
      rec.start();
      recognitionRef.current = rec;
      setIsRecording(true);
    } catch {
      setMicNotice('Unable to start microphone recording.');
      setIsRecording(false);
    }
  };

  const handleScreenshotSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []);
    e.target.value = '';
    setPlusMenuOpen(false);
    const next: ChatAttachment[] = [];

    for (const file of selected) {
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.readAsDataURL(file);
      });
      next.push({
        id: `${Date.now()}-${file.name}`,
        kind: 'image',
        name: file.name,
        mime: file.type || 'image/png',
        base64: dataUrl.split(',')[1],
      });
    }
    if (next.length > 0) {
      setAttachments((prev) => [...prev, ...next]);
      if (!prompt.trim()) {
        setPrompt('Replicate this uploaded UI screenshot with exact layout, typography, colors, and interactive live preview.');
      }
    }
  };

  const handleAppIconSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setPlusMenuOpen(false);
    if (!file) return;

    const dataUrl = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsDataURL(file);
    });
    const base64 = dataUrl.split(',')[1] || '';
    onUploadAppIcon(file.name, base64);
    setAttachments((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${file.name}`,
        kind: 'icon',
        name: `App Icon: ${file.name}`,
        mime: file.type || 'image/png',
        base64,
      },
    ]);
  };

  const handleZipSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setPlusMenuOpen(false);
    if (!file) return;

    const zip = await JSZip.loadAsync(file);
    const extracted: Array<{ path: string; content: string; isBase64?: boolean }> = [];
    const entries = Object.entries(zip.files).filter(([, entry]) => !entry.dir);
    const firstParts = entries.map(([p]) => p.split('/')[0]);
    const commonRoot =
      firstParts.length > 1 && firstParts.every((p) => p === firstParts[0]) ? `${firstParts[0]}/` : '';

    for (const [rawPath, entry] of entries.slice(0, 50)) {
      const cleanPath = (commonRoot && rawPath.startsWith(commonRoot)
        ? rawPath.slice(commonRoot.length)
        : rawPath
      ).replace(/^\/+/, '');
      if (!cleanPath || /(^|\/)(\.git|node_modules|build)\//i.test(cleanPath)) continue;
      if (BINARY_EXT_RE.test(cleanPath)) {
        const b64 = await entry.async('base64');
        extracted.push({ path: cleanPath, content: b64, isBase64: true });
      } else {
        const text = await entry.async('string');
        extracted.push({ path: cleanPath, content: text.slice(0, 60000), isBase64: false });
      }
    }

    if (extracted.length > 0) {
      onExtractZipToWorkspace(extracted, file.name);
      setAttachments((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${file.name}`,
          kind: 'zip',
          name: `${file.name} (${extracted.length} files)`,
        },
      ]);
    }
  };

  const panelWidthClass =
    mode === 'split'
      ? 'w-full lg:w-[680px] xl:w-[760px]'
      : 'w-full lg:w-[400px] xl:w-[440px]';

  const showChatDesktop = mode === 'split' || mode === 'chat';
  const showPreviewDesktop = mode === 'split' || mode === 'preview';

  const renderChatColumn = () => (
    <div
      className={`flex-1 min-w-0 flex flex-col min-h-0 h-full ${
        mode === 'split' ? 'lg:border-r lg:border-[var(--dn-border)]' : ''
      } ${mode === 'split' && mobileSubView !== 'chat' ? 'hidden lg:flex' : 'flex'}`}
    >
      {/* Active Dual-Role Header Strip */}
      <div className="px-3 py-2 border-b border-[var(--dn-border)] dn-surface-2 flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0 flex items-center gap-2 text-[11px]">
          <span className="font-semibold text-[var(--dn-text)] truncate">{primaryModel.label}</span>
          <span className="text-[var(--dn-muted)] truncate hidden sm:inline">
            · Fixer: {fixerModel.label}
          </span>
        </div>
        <button
          type="button"
          onClick={onClearChat}
          title="Clear history for this model"
          className="p-1.5 rounded-lg text-[var(--dn-muted)] hover:text-[var(--dn-text)] shrink-0"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Chat Messages */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 min-h-0">
        {chatMessages.length === 0 ? (
          <div className="py-8 px-4 text-center space-y-2">
            <div className="text-sm font-semibold">{primaryModel.label}</div>
            <p className="text-xs text-[var(--dn-muted)] leading-relaxed">
              Switch between your Primary Builder AI and Secondary Bug Fixer AI instantly in the input bar below, click <strong>+ Add AI</strong> to register unlimited keys & models, or run <strong>Scan & Fix Bugs</strong>.
            </p>
          </div>
        ) : (
          chatMessages.map((msg) => (
            <div
              key={msg.id}
              className={`rounded-xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap border ${
                msg.role === 'user'
                  ? 'dn-surface-2 ml-6'
                  : msg.role === 'system'
                  ? 'bg-amber-950/30 border-amber-700/40 text-amber-300'
                  : 'dn-glass mr-4'
              }`}
              style={msg.role === 'user' ? { borderColor: 'var(--dn-accent)' } : undefined}
            >
              <div>{msg.content}</div>
              {msg.filesChanged && msg.filesChanged.length > 0 && (
                <div
                  className="mt-2 pt-2 border-t border-[var(--dn-border)] text-[11px] font-mono"
                  style={{ color: 'var(--dn-accent)' }}
                >
                  Updated: {msg.filesChanged.join(', ')}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Prompt + Dual-Model Switcher + Voice + Universal + Bug Scanner Bar */}
      <form onSubmit={handleSubmit} className="p-3 border-t border-[var(--dn-border)] space-y-2 shrink-0 relative">
        {micNotice && (
          <div className="px-2.5 py-1.5 rounded-lg bg-amber-950/40 border border-amber-800/50 text-[11px] text-amber-200 flex items-center justify-between gap-2">
            <span>{micNotice}</span>
            <button type="button" onClick={() => setMicNotice(null)}>
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        {isRecording && (
          <div className="px-2.5 py-1.5 rounded-lg bg-red-950/40 border border-red-700/50 text-[11px] text-red-300 flex items-center justify-between">
            <span className="flex items-center gap-2 font-medium">
              <span className="relative flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-red-500" />
              </span>
              Listening ({micLang}) — Speak your app idea hands-free...
            </span>
            <button type="button" onClick={toggleMic} className="underline">
              Stop
            </button>
          </div>
        )}

        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {attachments.map((att) => (
              <span
                key={att.id}
                className="inline-flex items-center gap-1.5 text-[11px] font-mono dn-surface-2 border px-2 py-0.5 rounded"
              >
                <span className="truncate max-w-[160px]">
                  {att.kind === 'image' ? 'IMG: ' : ''}
                  {att.name}
                </span>
                <button
                  type="button"
                  onClick={() => setAttachments((prev) => prev.filter((x) => x.id !== att.id))}
                  className="hover:text-red-400"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}

        {/* Instant Dual-Model Switcher Bar (Searchable 1-Tap Switcher + Quick "+ Add AI & Model") */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          <div className="flex items-center gap-1 dn-surface-2 border rounded-lg px-2 py-1 min-w-0">
            <SearchableChatModelSelect
              models={availableModels}
              value={primaryModel}
              onChange={(next) => {
                if (!isPro && next.keyConfigId) {
                  onRequirePro('Priority AI Models');
                  return;
                }
                onSelectPrimaryModel(next);
              }}
              prefixLabel="Builder"
              accentIcon="builder"
              align="left"
            />
            {!isPro && (
              <button
                type="button"
                onClick={() => onRequirePro('Priority AI Models')}
                title="Unlock Priority AI Models"
                className="px-1.5 py-0.5 rounded dn-premium-pill text-white text-[9px] font-bold shrink-0"
              >
                PRO
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (!isPro) {
                  onRequirePro('Priority AI Models');
                  return;
                }
                setQaStatus(null);
                setQuickAddOpen(true);
              }}
              title={isPro ? 'Add custom AI API Key & Models' : 'Pro: Add Priority AI Keys & Models'}
              className="p-0.5 rounded dn-glass border text-[var(--dn-text)] hover:opacity-90 shrink-0"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>

          <div className="flex items-center gap-1 dn-surface-2 border rounded-lg px-2 py-1 min-w-0">
            <Wrench className="w-3 h-3 shrink-0 text-amber-400" />
            {isPro ? (
              <SearchableChatModelSelect
                models={availableModels}
                value={fixerModel}
                onChange={onSelectFixerModel}
                prefixLabel="Fixer"
                accentIcon="fixer"
                align="right"
              />
            ) : (
              <button
                type="button"
                onClick={() => onRequirePro('Dual-AI Auto-Healer')}
                className="flex-1 flex items-center justify-between gap-1.5 text-[11px] text-[var(--dn-muted)] hover:text-[var(--dn-text)] truncate py-0.5"
              >
                <span className="truncate">Fixer: Auto-Healer</span>
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded dn-premium-pill text-white text-[9px] font-bold shrink-0">
                  <Crown className="w-2.5 h-2.5" />
                  PRO
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Universal + Attachment Menu Popover */}
        {plusMenuOpen && (
          <div className="absolute bottom-[106px] left-3 w-64 rounded-xl dn-glass border p-1.5 shadow-2xl z-40 space-y-1">
            <button
              type="button"
              onClick={() => visionInputRef.current?.click()}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-left hover:bg-white/10"
            >
              <ImageIcon className="w-4 h-4 text-cyan-400 shrink-0" />
              <div>
                <div className="font-medium text-[var(--dn-text)]">UI Screenshot / Photo</div>
                <div className="text-[10px] text-[var(--dn-muted)]">Vision AI replicates exact design</div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => iconInputRef.current?.click()}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-left hover:bg-white/10"
            >
              <AppWindow className="w-4 h-4 text-emerald-400 shrink-0" />
              <div>
                <div className="font-medium text-[var(--dn-text)]">Custom App Icon (.png/.jpg)</div>
                <div className="text-[10px] text-[var(--dn-muted)]">Injects into Android & Flutter mipmap</div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => zipInputRef.current?.click()}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-left hover:bg-white/10"
            >
              <FileArchive className="w-4 h-4 text-purple-400 shrink-0" />
              <div>
                <div className="font-medium text-[var(--dn-text)]">Project .ZIP Archive</div>
                <div className="text-[10px] text-[var(--dn-muted)]">Extracts all files into repository</div>
              </div>
            </button>
          </div>
        )}

        <textarea
          rows={3}
          value={prompt}
          disabled={isGenerating}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSubmit();
            }
          }}
          placeholder={
            isGenerating
              ? 'AI is generating code & live preview...'
              : 'Describe an app, speak in Hindi/English, or press + to upload...'
          }
          className="w-full dn-surface-2 border rounded-xl p-3 text-xs placeholder-[var(--dn-muted)] resize-none focus:outline-none disabled:opacity-60"
        />

        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setPlusMenuOpen((v) => !v)}
              disabled={isGenerating}
              title="Universal Upload (+): Screenshot, App Icon, or ZIP"
              className="w-8 h-8 rounded-lg dn-surface-2 border flex items-center justify-center text-[var(--dn-text)] hover:opacity-90 disabled:opacity-50"
            >
              <Plus className={`w-4 h-4 transition-transform ${plusMenuOpen ? 'rotate-45' : ''}`} />
            </button>

            <button
              type="button"
              onClick={toggleMic}
              disabled={isGenerating}
              title="Voice-to-Code Microphone (English & Hindi)"
              className={`relative h-8 px-2.5 rounded-lg border flex items-center gap-1.5 text-[11px] font-medium disabled:opacity-50 ${
                isRecording
                  ? 'bg-red-600/20 border-red-500 text-red-300'
                  : 'dn-surface-2 text-[var(--dn-muted)] hover:text-[var(--dn-text)]'
              }`}
            >
              {isRecording ? (
                <>
                  <MicOff className="w-3.5 h-3.5 animate-pulse" />
                  <span>Stop</span>
                </>
              ) : (
                <>
                  <Mic className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Voice</span>
                </>
              )}
            </button>

            <select
              aria-label="Voice recognition language"
              value={micLang}
              onChange={(e) => setMicLang(e.target.value as 'en-IN' | 'hi-IN' | 'en-US')}
              className="h-8 dn-surface-2 border rounded-lg px-1.5 text-[10px] text-[var(--dn-muted)] focus:outline-none"
            >
              <option value="en-IN">EN-IN</option>
              <option value="hi-IN">HI-IN</option>
              <option value="en-US">EN-US</option>
            </select>

            <button
              type="button"
              onClick={onScanAndFixBugs}
              disabled={isScanningBugs || isGenerating}
              title="Copilot Live Bug Scanner & Auto-Fixer"
              className="h-8 px-2.5 rounded-lg dn-surface-2 border flex items-center gap-1.5 text-[11px] font-semibold text-amber-300 hover:opacity-90 disabled:opacity-50"
            >
              {isScanningBugs ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Bug className="w-3.5 h-3.5" />
              )}
              <span>{isScanningBugs ? 'Scanning...' : 'Scan & Fix'}</span>
            </button>

            <input
              ref={visionInputRef}
              type="file"
              accept="image/*"
              onChange={handleScreenshotSelected}
              className="hidden"
            />
            <input
              ref={iconInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleAppIconSelected}
              className="hidden"
            />
            <input
              ref={zipInputRef}
              type="file"
              accept=".zip"
              onChange={handleZipSelected}
              className="hidden"
            />
          </div>

          {isGenerating ? (
            <button
              type="button"
              onClick={handleStop}
              title="Stop generation"
              className="relative w-9 h-9 rounded-full dn-surface-2 border flex items-center justify-center shrink-0"
              style={{ borderColor: 'var(--dn-accent)' }}
            >
              <span
                aria-hidden="true"
                className="absolute inset-0 rounded-full border-2 border-transparent animate-spin"
                style={{ borderTopColor: 'var(--dn-accent)' }}
              />
              <Square className="w-3 h-3 fill-current relative z-10" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!prompt.trim()}
              title="Send prompt"
              className="w-9 h-9 rounded-full flex items-center justify-center text-white disabled:opacity-40 shrink-0"
              style={{ backgroundColor: 'var(--dn-accent)' }}
            >
              <ArrowUp className="w-4 h-4" />
            </button>
          )}
        </div>
      </form>

      {/* Quick "+ Add AI & Model" Modal right from Chat */}
      {quickAddOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleQuickAddSubmit} className="w-full max-w-lg dn-glass border rounded-2xl p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Cpu className="w-4 h-4 text-cyan-400" />
                <span>+ Add AI Key & Pick Models</span>
              </div>
              <button type="button" onClick={() => setQuickAddOpen(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <select
                value={qaProvider}
                onChange={(e) => {
                  const p = e.target.value as AiProviderType;
                  setQaProvider(p);
                  const def = POPULAR_MODELS_BY_PROVIDER[p]?.[0]?.id;
                  setQaSelectedModels(def ? [def] : []);
                  setQaStatus(null);
                }}
                className="dn-surface-2 border rounded-lg px-2.5 py-2"
              >
                {AI_PROVIDER_META.map((p) => (
                  <option key={p.id} value={p.id} className="bg-[#12131A] text-white">
                    {p.label}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={qaLabel}
                onChange={(e) => setQaLabel(e.target.value)}
                placeholder="Key Label (optional)"
                className="dn-surface-2 border rounded-lg px-2.5 py-2"
              />
            </div>

            <div className="flex items-center gap-2">
              <input
                type="password"
                value={qaKey}
                onChange={(e) => {
                  setQaKey(e.target.value);
                  setQaStatus(null);
                }}
                placeholder="Paste API Key (stored masked in AES-256 Vault)"
                className="flex-1 min-w-0 dn-surface-2 border rounded-lg px-3 py-2 font-mono"
                autoFocus
              />
              <button
                type="button"
                onClick={handleQaFetchModels}
                disabled={qaFetching || !qaKey.trim()}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg dn-surface-2 border text-cyan-300 font-semibold whitespace-nowrap hover:opacity-95 disabled:opacity-45"
              >
                {qaFetching ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>Fetch Live Models</span>
              </button>
            </div>

            <div>
              <label className="block text-[11px] text-[var(--dn-muted)] mb-1">
                Pick Model(s) from Searchable Catalog
              </label>
              <SearchableModelPicker
                options={mergeCatalogModels(qaProvider, qaLiveModels[qaProvider] || [])}
                selectedModels={qaSelectedModels}
                onChangeModels={setQaSelectedModels}
                placeholder="Search & pick model(s)..."
                forceOpen={qaPickerForceOpen}
                onForceOpenHandled={() => setQaPickerForceOpen(false)}
              />
            </div>

            <input
              type="url"
              value={qaBaseUrl}
              onChange={(e) => setQaBaseUrl(e.target.value)}
              placeholder="Optional HTTPS Base URL (for Custom endpoint)"
              className="w-full dn-surface-2 border rounded-lg px-3 py-2 font-mono"
            />

            {qaStatus && (
              <div
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[11px] ${
                  qaStatus.ok
                    ? 'bg-emerald-950/40 border-emerald-700/50 text-emerald-300'
                    : 'bg-red-950/40 border-red-700/50 text-red-300'
                }`}
              >
                {qaStatus.ok ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{qaStatus.msg}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <select
                value={qaAssignTarget}
                onChange={(e) => setQaAssignTarget(e.target.value as 'primary' | 'fixer' | 'both')}
                className="dn-surface-2 border rounded-lg px-2.5 py-1.5"
              >
                <option value="primary" className="bg-[#12131A] text-white">Assign as Builder AI</option>
                <option value="fixer" className="bg-[#12131A] text-white">Assign as Bug Fixer AI</option>
                <option value="both" className="bg-[#12131A] text-white">Assign to Both</option>
              </select>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleQaTestKey}
                  disabled={qaTesting || !qaKey.trim()}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg dn-surface-2 border text-emerald-300 font-semibold disabled:opacity-45"
                >
                  {qaTesting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>Test Key</span>
                </button>
                <button
                  type="button"
                  onClick={() => setQuickAddOpen(false)}
                  className="px-3 py-1.5 rounded-lg dn-surface-2 border"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!qaKey.trim()}
                  className="px-4 py-1.5 rounded-lg text-white font-semibold disabled:opacity-40"
                  style={{ backgroundColor: 'var(--dn-accent)' }}
                >
                  Save & Select
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );

  const renderPhoneColumn = () => (
    <div
      className={`${
        mode === 'split'
          ? `w-full lg:w-[325px] xl:w-[345px] shrink-0 ${
              mobileSubView === 'preview' ? 'flex' : 'hidden lg:flex'
            }`
          : 'flex-1 flex'
      } flex-col min-h-0 h-full`}
    >
      <div className="px-3 py-2 border-b border-[var(--dn-border)] dn-surface-2 flex items-center justify-between gap-2 shrink-0">
        <select
          aria-label="Select screen preview"
          value={activePreview?.path || ''}
          onChange={(e) => onSelectPreviewPath(e.target.value)}
          className="flex-1 dn-glass border rounded-lg px-2.5 py-1 text-xs font-mono focus:outline-none truncate"
        >
          {previews.length === 0 ? (
            <option value="">No screen preview yet</option>
          ) : (
            previews.map((p) => (
              <option key={p.path} value={p.path} className="bg-[#12131A] text-white">
                {p.path}
              </option>
            ))
          )}
        </select>

        <button
          type="button"
          onClick={() => setPhoneTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          title="Toggle Dark / Light Preview"
          className="p-1.5 rounded-lg dn-glass border text-[var(--dn-muted)] hover:text-[var(--dn-text)]"
        >
          {phoneTheme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
        </button>
        <button
          type="button"
          onClick={() => setPreviewKey((k) => k + 1)}
          title="Refresh preview"
          className="p-1.5 rounded-lg dn-glass border text-[var(--dn-muted)] hover:text-[var(--dn-text)]"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 flex items-center justify-center bg-black/30">
        <div className="w-full max-w-[310px] rounded-[34px] border-[4px] border-zinc-700 bg-[#050608] p-2 shadow-2xl">
          <div className="flex items-center justify-between px-4 pt-1 pb-2 text-[10px] font-mono text-zinc-300 relative">
            <span>9:41</span>
            <div className="w-3 h-3 rounded-full bg-zinc-900 border border-zinc-700" />
            <div className="flex items-center gap-1.5">
              <Wifi className="w-3 h-3" />
              <BatteryCharging className="w-3.5 h-3.5 text-emerald-400" />
            </div>
          </div>

          <iframe
            key={`${activePreview?.path || 'empty'}-${previewKey}-${phoneTheme}`}
            title="Live Android Phone Preview"
            sandbox="allow-scripts"
            srcDoc={
              themedPreviewHtml ||
              '<!doctype html><html><body style="margin:0;background:#09090B;color:#A1A1AA;font-family:system-ui,sans-serif;display:grid;place-items:center;height:100vh;text-align:center;padding:24px"><div><div style="font-size:14px;font-weight:600;color:#F4F4F5;margin-bottom:6px">Live Android Frame</div><div style="font-size:12px">Ask AI to build an app, edit HTML/UI code, or drag components to see real-time updates.</div></div></body></html>'
            }
            className="w-full h-[490px] rounded-[22px] bg-white border-0"
          />

          <div className="w-24 h-1 rounded-full bg-zinc-700 mx-auto mt-2" />
        </div>
      </div>
    </div>
  );

  return (
    <aside className={`${panelWidthClass} shrink-0 dn-glass border-l flex flex-col min-h-0 h-full transition-all`}>
      {/* Top Mode Switcher */}
      <div className="h-10 px-3 border-b border-[var(--dn-border)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1 dn-surface-2 p-0.5 rounded-lg border">
          <button
            type="button"
            onClick={() => onSelectMode('split')}
            className={`hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${
              mode === 'split' ? 'dn-glass text-[var(--dn-text)]' : 'text-[var(--dn-muted)]'
            }`}
          >
            <Columns2 className="w-3.5 h-3.5" />
            <span>Split Screen</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onSelectMode('chat');
              setMobileSubView('chat');
            }}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${
              mode === 'chat' || (mode === 'split' && mobileSubView === 'chat')
                ? 'dn-glass text-[var(--dn-text)]'
                : 'text-[var(--dn-muted)]'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>AI Chat</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onSelectMode('preview');
              setMobileSubView('preview');
            }}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${
              mode === 'preview' || (mode === 'split' && mobileSubView === 'preview')
                ? 'dn-glass text-[var(--dn-text)]'
                : 'text-[var(--dn-muted)]'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>Phone Preview</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleCollapse}
          title="Collapse Copilot & Preview"
          className="hidden lg:inline-flex p-1 rounded text-[var(--dn-muted)] hover:text-[var(--dn-text)]"
        >
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Body: Side-by-side in Split Mode on Desktop */}
      <div className="flex-1 min-h-0 flex">
        {showChatDesktop && renderChatColumn()}
        {showPreviewDesktop && renderPhoneColumn()}
      </div>
    </aside>
  );
}
