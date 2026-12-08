import { useCallback, useEffect, useState } from 'react';
import { getApp } from 'firebase/app';
import { addDoc, collection, getDocs, getFirestore, limit, orderBy, query } from 'firebase/firestore';
import { Bot, Download, FolderOpen, Loader2, Trash2, X } from 'lucide-react';
import { btnGhost, btnPrimary, inputCls, modalCard, modalShell } from './api';

export interface HubProjectMeta {
  id: string;
  title: string;
  kind: string;
  summary: string;
  createdAt: number;
  updatedAt: number;
  fileCount: number;
}
export interface HubProject extends HubProjectMeta {
  files: Array<{ path: string; content: string }>;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
}
interface Props {
  open: boolean;
  onClose: () => void;
  authUid: string | null;
  authName: string;
  isPro: boolean;
  mem: {
    list: () => Promise<HubProjectMeta[]>;
    load: (id: string) => Promise<HubProject | null>;
    remove: (id: string) => Promise<void>;
    save: (p: HubProject) => Promise<void>;
  };
  onOpenProject: (id: string) => void;
  onUsePrompt: (prompt: string) => void;
  onOpenKeyManager: () => void;
  onNotice: (type: 'info' | 'error', text: string) => void;
}

type Sec = 'projects' | 'files' | 'agents' | 'chats' | 'apps' | 'keys' | 'templates' | 'market' | 'community';
const SECTIONS: Array<[Sec, string]> = [
  ['projects', 'My Projects'],
  ['files', 'My Files'],
  ['agents', 'My AI Agents'],
  ['chats', 'My Conversations'],
  ['apps', 'My Generated Apps'],
  ['keys', 'My API Connections'],
  ['templates', 'My Templates'],
  ['market', 'AI Agents Market'],
  ['community', 'Community'],
];

interface Agent {
  id: string;
  name: string;
  role: string;
  prompt: string;
  premium?: boolean;
}
const MARKET: Agent[] = [
  { id: 'm-landing', name: 'Landing Page Pro', role: 'Free', prompt: 'तुम एक conversion-focused landing page designer हो। हमेशा hero, फ़ायदे, सोशल प्रूफ़, FAQ और CTA रखो।' },
  { id: 'm-game', name: 'Mini Game Maker', role: 'Free', prompt: 'तुम एक HTML5 कैनवास गेम डेवलपर हो। गेम में स्कोर, restart और मोबाइल टच कंट्रोल ज़रूर रखो।' },
  { id: 'm-shop', name: 'Online Shop Builder', role: 'Premium', premium: true, prompt: 'तुम एक e-commerce डेवलपर हो। प्रोडक्ट ग्रिड, कार्ट, चेकआउट UI और Razorpay का क्लाइंट-साइड चेकआउट रखो (secret key कभी नहीं)।' },
  { id: 'm-biz', name: 'Business Plan Analyst', role: 'Premium', premium: true, prompt: 'तुम एक बिज़नेस एनालिस्ट हो। मार्केट, ग्राहक, प्राइसिंग, खर्च और 12 महीने का रोडमैप दो।' },
];
const TEMPLATES: Array<{ title: string; kind: string; prompt: string }> = [
  { title: 'Portfolio वेबसाइट', kind: 'Website', prompt: 'मेरे लिए एक मॉडर्न पर्सनल पोर्टफ़ोलियो वेबसाइट बनाओ: about, projects, skills, contact फ़ॉर्म।' },
  { title: 'रेस्टोरेंट मेन्यू', kind: 'Website', prompt: 'एक रेस्टोरेंट की वेबसाइट बनाओ जिसमें मेन्यू, फ़ोटो गैलरी, टेबल बुकिंग फ़ॉर्म और लोकेशन हो।' },
  { title: 'To-Do / Notes ऐप', kind: 'App', prompt: 'एक मोबाइल-फ़र्स्ट To-Do ऐप बनाओ जिसमें टास्क जोड़ना, पूरा करना, फ़िल्टर और डार्क मोड हो।' },
  { title: 'Snake गेम', kind: 'Game', prompt: 'एक Snake गेम बनाओ: स्कोर, हाई-स्कोर, स्पीड बढ़ना और restart बटन के साथ।' },
  { title: 'Startup Business Plan', kind: 'Plan', prompt: 'एक छोटे ऑनलाइन कपड़ों के स्टोर का पूरा बिज़नेस प्लान बनाओ।' },
];

const AGENTS_KEY = 'devnova.myAgents.v1';
const readAgents = (): Agent[] => {
  try {
    const a = JSON.parse(localStorage.getItem(AGENTS_KEY) || '[]');
    return Array.isArray(a) ? (a as Agent[]) : [];
  } catch {
    return [];
  }
};
const writeAgents = (a: Agent[]) => {
  try {
    localStorage.setItem(AGENTS_KEY, JSON.stringify(a.slice(0, 30)));
  } catch {
    /* storage full or blocked */
  }
};
const readKeys = (): Array<{ id: string; name: string; provider: string; apiKey: string }> => {
  try {
    const p = JSON.parse(localStorage.getItem('devnova.byok.v1') || '{}') as { keys?: Array<{ id: string; name: string; provider: string; apiKey: string }> };
    return Array.isArray(p.keys) ? p.keys : [];
  } catch {
    return [];
  }
};
const mask = (k: string) => (k.length <= 8 ? '••••' : `${k.slice(0, 4)}••••${k.slice(-4)}`);

interface Creation {
  id: string;
  title: string;
  summary: string;
  kind: string;
  author: string;
  indexHtml: string;
}

export function DashboardModal({ open, onClose, authUid, authName, isPro, mem, onOpenProject, onUsePrompt, onOpenKeyManager, onNotice }: Props) {
  const [sec, setSec] = useState<Sec>('projects');
  const [projects, setProjects] = useState<HubProjectMeta[]>([]);
  const [loading, setLoading] = useState(false);
  const [detail, setDetail] = useState<HubProject | null>(null);
  const [agents, setAgents] = useState<Agent[]>(readAgents);
  const [newName, setNewName] = useState('');
  const [newPrompt, setNewPrompt] = useState('');
  const [creations, setCreations] = useState<Creation[]>([]);
  const [preview, setPreview] = useState<Creation | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setProjects(await mem.list());
    } catch (e) {
      onNotice('error', e instanceof Error ? e.message : 'Could not load projects.');
    } finally {
      setLoading(false);
    }
  }, [mem, onNotice]);

  const loadCommunity = useCallback(async () => {
    setLoading(true);
    try {
      const snap = await getDocs(query(collection(getFirestore(getApp()), 'communityCreations'), orderBy('createdAt', 'desc'), limit(24)));
      setCreations(
        snap.docs.map((d) => {
          const x = d.data() as Partial<Creation>;
          return { id: d.id, title: String(x.title || 'Untitled'), summary: String(x.summary || ''), kind: String(x.kind || 'website'), author: String(x.author || 'Anonymous'), indexHtml: String(x.indexHtml || '') };
        })
      );
    } catch (e) {
      onNotice('error', `Community load failed: ${e instanceof Error ? e.message : 'check Firestore rules'}`);
    } finally {
      setLoading(false);
    }
  }, [onNotice]);

  useEffect(() => {
    if (!open) return;
    if (sec === 'community') void loadCommunity();
    else if (['projects', 'files', 'chats', 'apps', 'market'].includes(sec)) void refresh();
    setDetail(null);
  }, [open, sec, refresh, loadCommunity]);
  if (!open) return null;

  const openDetail = async (id: string) => {
    setLoading(true);
    try {
      setDetail(await mem.load(id));
    } catch (e) {
      onNotice('error', e instanceof Error ? e.message : 'Could not open.');
    } finally {
      setLoading(false);
    }
  };
  const del = async (m: HubProjectMeta) => {
    if (!window.confirm(`"${m.title}" हटाएँ?`)) return;
    try {
      await mem.remove(m.id);
      await refresh();
    } catch (e) {
      onNotice('error', e instanceof Error ? e.message : 'Delete failed.');
    }
  };
  const publish = async (m: HubProjectMeta) => {
    if (!authUid) return onNotice('error', 'Community में पब्लिश करने के लिए साइन-इन करें।');
    if (!window.confirm('यह प्रोजेक्ट सबको दिखेगा (सिर्फ़ index.html)। पब्लिश करें?')) return;
    try {
      const p = await mem.load(m.id);
      const html = p?.files.find((f) => f.path === 'index.html')?.content || '';
      if (!html) return onNotice('error', 'इस प्रोजेक्ट में index.html नहीं है।');
      if (html.length > 150_000) return onNotice('error', 'index.html बहुत बड़ी है (सीमा 150 KB)।');
      await addDoc(collection(getFirestore(getApp()), 'communityCreations'), { title: m.title, summary: m.summary.slice(0, 300), kind: m.kind, author: authName || 'Anonymous', authorUid: authUid, indexHtml: html, createdAt: Date.now() });
      onNotice('info', 'Community में पब्लिश हो गया।');
    } catch (e) {
      onNotice('error', `Publish failed: ${e instanceof Error ? e.message : 'check Firestore rules'}`);
    }
  };
  const remix = async (c: Creation) => {
    const now = Date.now();
    const id = `remix-${now}`;
    try {
      await mem.save({ id, title: `${c.title} (remix)`, kind: c.kind, summary: c.summary, createdAt: now, updatedAt: now, fileCount: 1, files: [{ path: 'index.html', content: c.indexHtml }], messages: [] });
      onOpenProject(id);
    } catch (e) {
      onNotice('error', e instanceof Error ? e.message : 'Remix failed.');
    }
  };
  const addAgent = (a: Agent) => {
    const next = [...agents.filter((x) => x.id !== a.id), a];
    setAgents(next);
    writeAgents(next);
  };
  const removeAgent = (id: string) => {
    const next = agents.filter((a) => a.id !== id);
    setAgents(next);
    writeAgents(next);
  };

  const card = 'rounded-xl border border-zinc-800 bg-zinc-900 p-3 space-y-2';
  const list = sec === 'apps' ? projects.filter((p) => p.kind !== 'business-plan') : projects;

  return (
    <div className={modalShell} onClick={onClose}>
      <div className={`${modalCard} sm:max-w-4xl`} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-4 py-3 border-b border-zinc-800">
          <span className="font-semibold text-sm flex-1">My Dashboard & Marketplace</span>
          <button type="button" onClick={onClose} className="p-1 text-zinc-400 hover:text-white" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex gap-1 px-3 py-2 overflow-x-auto border-b border-zinc-800">
          {SECTIONS.map(([id, label]) => (
            <button key={id} type="button" onClick={() => setSec(id)} className={`shrink-0 px-2.5 py-1.5 rounded-lg text-xs ${sec === id ? 'bg-violet-600 text-white' : 'text-zinc-300 hover:bg-zinc-800'}`}>
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3 text-sm">
          {loading && <Loader2 className="w-4 h-4 animate-spin" />}

          {(sec === 'projects' || sec === 'apps') && !loading && (
            <>
              {list.length === 0 && <p className="text-xs text-zinc-400">अभी कोई प्रोजेक्ट नहीं। Multi-Agent Builder में बनाएँ और "Smart Memory" चालू रखें।</p>}
              <div className="grid sm:grid-cols-2 gap-2">
                {list.map((p) => (
                  <div key={p.id} className={card}>
                    <div className="font-medium">{p.title}</div>
                    <div className="text-xs text-zinc-400 line-clamp-2">{p.summary || p.kind}</div>
                    <div className="text-[11px] text-zinc-500">{p.kind} · {p.fileCount} files · {new Date(p.updatedAt).toLocaleDateString()}</div>
                    <div className="flex gap-1.5 flex-wrap">
                      <button type="button" className={btnPrimary} onClick={() => onOpenProject(p.id)}><FolderOpen className="w-3.5 h-3.5" /> Open</button>
                      <button type="button" className={btnGhost} onClick={() => void publish(p)}>Publish</button>
                      <button type="button" className={btnGhost} onClick={() => void del(p)}><Trash2 className="w-3.5 h-3.5" /></button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {(sec === 'files' || sec === 'chats') && !loading && (
            detail ? (
              <div className="space-y-2">
                <button type="button" className={btnGhost} onClick={() => setDetail(null)}>← वापस</button>
                <div className="font-medium">{detail.title}</div>
                {sec === 'files'
                  ? detail.files.map((f) => (
                      <div key={f.path} className="flex items-center gap-2 text-xs rounded bg-zinc-900 p-2">
                        <span className="flex-1 truncate">{f.path}</span>
                        <span className="text-zinc-500">{(f.content.length / 1024).toFixed(1)} KB</span>
                        <button type="button" className={btnGhost} onClick={() => void navigator.clipboard?.writeText(f.content)}>Copy</button>
                      </div>
                    ))
                  : detail.messages.length === 0
                    ? <p className="text-xs text-zinc-400">इस प्रोजेक्ट की कोई बातचीत सेव नहीं है।</p>
                    : detail.messages.map((m, i) => (
                        <div key={i} className={`text-xs rounded p-2 ${m.role === 'user' ? 'bg-violet-950/60' : 'bg-zinc-900'}`}>
                          <b>{m.role === 'user' ? 'आप' : 'AI'}:</b> {m.content}
                        </div>
                      ))}
              </div>
            ) : (
              <div className="space-y-2">
                {projects.map((p) => (
                  <button key={p.id} type="button" onClick={() => void openDetail(p.id)} className={`${card} w-full text-left hover:border-violet-600`}>
                    <div className="font-medium">{p.title}</div>
                    <div className="text-[11px] text-zinc-500">{p.fileCount} files</div>
                  </button>
                ))}
                {!projects.length && <p className="text-xs text-zinc-400">अभी कुछ सेव नहीं है।</p>}
              </div>
            )
          )}

          {sec === 'agents' && (
            <>
              {agents.length === 0 && <p className="text-xs text-zinc-400">अभी कोई एजेंट नहीं। नीचे अपना बनाएँ या Market से जोड़ें।</p>}
              {agents.map((a) => (
                <div key={a.id} className={card}>
                  <div className="font-medium flex items-center gap-1.5"><Bot className="w-3.5 h-3.5 text-violet-400" />{a.name}</div>
                  <div className="text-xs text-zinc-400 line-clamp-3">{a.prompt}</div>
                  <div className="flex gap-1.5">
                    <button type="button" className={btnPrimary} onClick={() => onUsePrompt(`${a.prompt}\n\nअब यह बनाओ: `)}>Use in Builder</button>
                    <button type="button" className={btnGhost} onClick={() => removeAgent(a.id)}><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                </div>
              ))}
              <div className={card}>
                <input className={inputCls} placeholder="एजेंट का नाम" value={newName} onChange={(e) => setNewName(e.target.value)} />
                <textarea className={`${inputCls} min-h-[72px]`} placeholder="एजेंट की भूमिका और नियम" value={newPrompt} onChange={(e) => setNewPrompt(e.target.value)} />
                <button
                  type="button"
                  className={btnPrimary}
                  disabled={!newName.trim() || !newPrompt.trim()}
                  onClick={() => {
                    addAgent({ id: `c-${Date.now()}`, name: newName.trim().slice(0, 60), role: 'Custom', prompt: newPrompt.trim().slice(0, 1500) });
                    setNewName('');
                    setNewPrompt('');
                  }}
                >
                  Save agent
                </button>
              </div>
            </>
          )}

          {sec === 'keys' && (
            <>
              <p className="text-xs text-zinc-400">आपकी keys सिर्फ़ इसी ब्राउज़र में रहती हैं और हर AI रिक्वेस्ट के साथ भेजी जाती हैं।</p>
              {readKeys().map((k) => (
                <div key={k.id} className={`${card} flex items-center gap-2`}>
                  <span className="flex-1">{k.name || k.provider} <span className="text-zinc-500 text-xs">({k.provider})</span></span>
                  <code className="text-xs text-zinc-400">{mask(k.apiKey)}</code>
                </div>
              ))}
              <button type="button" className={btnPrimary} onClick={onOpenKeyManager}>Key Manager खोलें</button>
            </>
          )}

          {sec === 'templates' && (
            <div className="grid sm:grid-cols-2 gap-2">
              {TEMPLATES.map((t) => (
                <div key={t.title} className={card}>
                  <div className="font-medium">{t.title}</div>
                  <div className="text-[11px] text-zinc-500">{t.kind}</div>
                  <div className="text-xs text-zinc-400 line-clamp-2">{t.prompt}</div>
                  <button type="button" className={btnPrimary} onClick={() => onUsePrompt(t.prompt)}>Use template</button>
                </div>
              ))}
            </div>
          )}

          {sec === 'market' && (
            <div className="grid sm:grid-cols-2 gap-2">
              {MARKET.map((a) => {
                const locked = a.premium && !isPro;
                return (
                  <div key={a.id} className={card}>
                    <div className="font-medium">{a.name} <span className={`text-[10px] px-1.5 py-0.5 rounded ${a.premium ? 'bg-amber-900 text-amber-200' : 'bg-emerald-900 text-emerald-200'}`}>{a.role}</span></div>
                    <div className="text-xs text-zinc-400 line-clamp-3">{a.prompt}</div>
                    <button type="button" className={btnPrimary} disabled={locked} onClick={() => { addAgent(a); onNotice('info', `${a.name} जोड़ा गया (My AI Agents)।`); }}>
                      {locked ? 'Premium चाहिए' : 'Add to My Agents'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {sec === 'community' && !loading && (
            preview ? (
              <div className="space-y-2">
                <button type="button" className={btnGhost} onClick={() => setPreview(null)}>← वापस</button>
                <iframe title="preview" sandbox="allow-scripts" srcDoc={preview.indexHtml} className="w-full h-[55vh] rounded-lg border border-zinc-800 bg-white" />
                <button type="button" className={btnPrimary} onClick={() => void remix(preview)}><Download className="w-3.5 h-3.5" /> Remix in Builder</button>
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 gap-2">
                {creations.map((c) => (
                  <div key={c.id} className={card}>
                    <div className="font-medium">{c.title}</div>
                    <div className="text-xs text-zinc-400 line-clamp-2">{c.summary}</div>
                    <div className="text-[11px] text-zinc-500">by {c.author} · {c.kind}</div>
                    <button type="button" className={btnGhost} onClick={() => setPreview(c)}>Preview</button>
                  </div>
                ))}
                {!creations.length && <p className="text-xs text-zinc-400">अभी कोई क्रिएशन नहीं। अपना प्रोजेक्ट "Publish" करें।</p>}
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}
