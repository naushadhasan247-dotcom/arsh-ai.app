import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, Sparkles, X } from 'lucide-react';
import type { CatalogModelItem } from '../../services/modelCatalog';
import type { SelectedModelRef } from '../../types/devnova';

interface SearchableModelPickerProps {
  options: CatalogModelItem[];
  selectedModels: string[];
  onChangeModels: (next: string[]) => void;
  placeholder?: string;
  singleSelect?: boolean;
  compact?: boolean;
  forceOpen?: boolean;
  onForceOpenHandled?: () => void;
}

export function SearchableModelPicker({
  options,
  selectedModels,
  onChangeModels,
  placeholder = 'Select model(s) from dropdown...',
  singleSelect = false,
  compact = false,
  forceOpen,
  onForceOpenHandled,
}: SearchableModelPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [filterSource, setFilterSource] = useState<'all' | 'live' | 'popular'>('all');
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (forceOpen) {
      setOpen(true);
      onForceOpenHandled?.();
    }
  }, [forceOpen, onForceOpenHandled]);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const liveCount = useMemo(
    () => options.filter((o) => o.source === 'live').length,
    [options]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return options.filter((opt) => {
      if (filterSource !== 'all' && opt.source !== filterSource) return false;
      if (!q) return true;
      return opt.id.toLowerCase().includes(q) || opt.label.toLowerCase().includes(q);
    });
  }, [options, query, filterSource]);

  const toggleModel = (id: string) => {
    if (singleSelect) {
      onChangeModels([id]);
      setOpen(false);
      return;
    }
    if (selectedModels.includes(id)) {
      if (selectedModels.length > 1) {
        onChangeModels(selectedModels.filter((m) => m !== id));
      } else {
        onChangeModels([]);
      }
    } else {
      onChangeModels([...selectedModels, id]);
    }
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`w-full dn-surface-2 border rounded-lg flex items-center justify-between gap-2 text-left transition-colors hover:opacity-95 ${
          compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-2 text-xs'
        }`}
      >
        <div className="flex flex-wrap items-center gap-1 min-w-0 flex-1">
          {selectedModels.length === 0 ? (
            <span className="text-[var(--dn-muted)] truncate">{placeholder}</span>
          ) : singleSelect ? (
            <span className="font-mono text-[var(--dn-text)] truncate">{selectedModels[0]}</span>
          ) : (
            selectedModels.slice(0, 3).map((m) => (
              <span
                key={m}
                onClick={(e) => {
                  e.stopPropagation();
                  onChangeModels(selectedModels.filter((x) => x !== m));
                }}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded dn-glass border font-mono text-[10px] text-[var(--dn-text)] max-w-[160px]"
              >
                <span className="truncate">{m}</span>
                <X className="w-2.5 h-2.5 shrink-0 opacity-70 hover:text-red-400" />
              </span>
            ))
          )}
          {!singleSelect && selectedModels.length > 3 && (
            <span className="text-[10px] font-mono text-cyan-300">
              +{selectedModels.length - 3} more
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {liveCount > 0 && (
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-950/60 text-emerald-300 border border-emerald-700/40">
              {liveCount} Live
            </span>
          )}
          <ChevronDown className={`w-3.5 h-3.5 text-[var(--dn-muted)] transition-transform ${open ? 'rotate-180' : ''}`} />
        </div>
      </button>

      {open && (
        <div className="absolute left-0 right-0 mt-1.5 rounded-xl bg-[var(--dn-popover-bg)] border border-[var(--dn-border)] shadow-2xl z-50 overflow-hidden">
          <div className="p-2 border-b border-[var(--dn-border)] space-y-1.5 bg-[var(--dn-popover-header)]">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--dn-muted)] absolute left-2.5 top-2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search models..."
                autoFocus
                className="w-full dn-surface-2 border border-[var(--dn-border)] rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-[var(--dn-text)] focus:outline-none"
              />
            </div>

            {liveCount > 0 && (
              <div className="flex items-center gap-1 text-[10px]">
                {(
                  [
                    ['all', `All (${options.length})`],
                    ['live', `Live API (${liveCount})`],
                    ['popular', 'Popular'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setFilterSource(id)}
                    className={`px-2 py-0.5 rounded border ${
                      filterSource === id
                        ? 'dn-surface-2 text-[var(--dn-text)] border-[var(--dn-accent)]'
                        : 'border-transparent text-[var(--dn-muted)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="max-h-56 overflow-y-auto p-1 space-y-0.5">
            {filtered.length === 0 ? (
              <div className="p-3 text-center text-[11px] text-[var(--dn-muted)] space-y-2">
                <div>No matching models found.</div>
                {query.trim() && (
                  <button
                    type="button"
                    onClick={() => {
                      toggleModel(query.trim());
                      setQuery('');
                    }}
                    className="px-2.5 py-1 rounded dn-surface-2 border text-[11px] font-mono text-cyan-300"
                  >
                    + Use &quot;{query.trim()}&quot;
                  </button>
                )}
              </div>
            ) : (
              filtered.map((opt) => {
                const selected = selectedModels.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => toggleModel(opt.id)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs transition-colors ${
                      selected
                        ? 'bg-white/10 text-[var(--dn-text)]'
                        : 'text-[var(--dn-muted)] hover:bg-white/5 hover:text-[var(--dn-text)]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-[11px] truncate text-[var(--dn-text)]">
                        {opt.id}
                      </div>
                      {opt.label !== opt.id && (
                        <div className="text-[10px] text-[var(--dn-muted)] truncate">
                          {opt.label}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`text-[9px] font-mono uppercase px-1.5 py-0.5 rounded ${
                          opt.source === 'live'
                            ? 'bg-emerald-950/60 text-emerald-300'
                            : 'dn-surface-2 text-[var(--dn-muted)]'
                        }`}
                      >
                        {opt.source}
                      </span>
                      {selected && (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

interface SearchableChatModelSelectProps {
  models: SelectedModelRef[];
  value: SelectedModelRef;
  onChange: (next: SelectedModelRef) => void;
  prefixLabel: string;
  accentIcon?: 'builder' | 'fixer';
  align?: 'left' | 'right';
}

export function SearchableChatModelSelect({
  models,
  value,
  onChange,
  prefixLabel,
  accentIcon = 'builder',
  align = 'left',
}: SearchableChatModelSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return models;
    return models.filter(
      (m) =>
        m.label.toLowerCase().includes(q) ||
        m.modelId.toLowerCase().includes(q) ||
        m.provider.toLowerCase().includes(q)
    );
  }, [models, query]);

  const currentKey = `${value.keyConfigId || 'builtin'}::${value.provider}::${value.modelId}`;

  return (
    <div ref={ref} className="relative flex-1 min-w-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-1 text-left text-[11px] font-medium truncate py-0.5"
        title={value.label}
      >
        <span className="flex items-center gap-1 min-w-0">
          {accentIcon === 'builder' && (
            <Sparkles className="w-3 h-3 shrink-0" style={{ color: 'var(--dn-accent)' }} />
          )}
          <span className="text-[10px] text-[var(--dn-muted)] shrink-0">{prefixLabel}:</span>
          <span className="truncate text-[var(--dn-text)]">{value.modelId}</span>
        </span>
        <ChevronDown className="w-3 h-3 text-[var(--dn-muted)] shrink-0" />
      </button>

      {open && (
        <div
          className={`absolute bottom-full mb-1.5 w-72 rounded-xl bg-[var(--dn-popover-bg)] border border-[var(--dn-border)] shadow-2xl z-50 overflow-hidden ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          <div className="p-2 border-b border-[var(--dn-border)] bg-[var(--dn-popover-header)]">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--dn-muted)] absolute left-2.5 top-2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search saved models..."
                autoFocus
                className="w-full dn-surface-2 border border-[var(--dn-border)] rounded-lg pl-8 pr-2 py-1 text-xs text-[var(--dn-text)] focus:outline-none"
              />
            </div>
          </div>

          <div className="max-h-56 overflow-y-auto p-1 space-y-0.5">
            {filtered.map((m) => {
              const key = `${m.keyConfigId || 'builtin'}::${m.provider}::${m.modelId}`;
              const active = key === currentKey;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    onChange(m);
                    setOpen(false);
                    setQuery('');
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs ${
                    active ? 'bg-white/10 text-[var(--dn-text)]' : 'text-[var(--dn-muted)] hover:bg-white/5'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-mono text-[11px] truncate text-[var(--dn-text)]">
                      {m.modelId}
                    </div>
                    <div className="text-[10px] text-[var(--dn-muted)] truncate">{m.label}</div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded dn-surface-2">
                      {m.provider}
                    </span>
                    {active && <Check className="w-3.5 h-3.5 text-emerald-400" />}
                  </div>
                </button>
              );
            })}
            {filtered.length === 0 && (
              <div className="p-3 text-center text-[11px] text-[var(--dn-muted)]">
                No matching saved models. Click + to add models.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
