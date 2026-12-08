import { useEffect, useRef, useState } from 'react';
import { Download, FileText, Image as ImageIcon, Languages, Loader2, Mic, MicOff, Presentation, Volume2, X } from 'lucide-react';
import {
  btnGhost,
  btnPrimary,
  downloadBlob,
  fileToBase64,
  inputCls,
  modalCard,
  modalShell,
  postBlob,
  postJson,
  speak,
  speechInputSupported,
  startListening,
} from './api';

type Tab = 'image' | 'voice' | 'translate' | 'pdf' | 'slides' | 'mic';
const TABS: Array<{ id: Tab; label: string; icon: typeof ImageIcon }> = [
  { id: 'image', label: 'Image / Logo', icon: ImageIcon },
  { id: 'voice', label: 'Voice Over', icon: Volume2 },
  { id: 'translate', label: 'Translator', icon: Languages },
  { id: 'pdf', label: 'PDF', icon: FileText },
  { id: 'slides', label: 'Slides', icon: Presentation },
  { id: 'mic', label: 'Voice Command', icon: Mic },
];

interface Props {
  open: boolean;
  onClose: () => void;
  /** Called with the spoken text when the user taps "Send to Builder". */
  onVoiceCommand: (text: string) => void;
  initialTab?: Tab;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

export function StudioModal({ open, onClose, onVoiceCommand, initialTab = 'image' }: Props) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // image
  const [imgPrompt, setImgPrompt] = useState('');
  const [logoMode, setLogoMode] = useState(false);
  const [imgUrl, setImgUrl] = useState('');
  const [imgEnglish, setImgEnglish] = useState('');
  const imgBlob = useRef<Blob | null>(null);
  // voice
  const [voiceText, setVoiceText] = useState('');
  const [voiceName, setVoiceName] = useState('nova');
  const [audioUrl, setAudioUrl] = useState('');
  const audioBlob = useRef<Blob | null>(null);
  // translate
  const [trText, setTrText] = useState('');
  const [trTarget, setTrTarget] = useState('English');
  const [trOut, setTrOut] = useState('');
  // pdf
  const [pdfPrompt, setPdfPrompt] = useState('');
  const [pdfQuestion, setPdfQuestion] = useState('');
  const [pdfAnswer, setPdfAnswer] = useState('');
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  // slides
  const [slidePrompt, setSlidePrompt] = useState('');
  // mic
  const [micLang, setMicLang] = useState<'hi-IN' | 'en-IN'>('hi-IN');
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState('');
  const [speakReplies, setSpeakReplies] = useState<boolean>(() => {
    try {
      return localStorage.getItem('devnova.voiceReply') === '1';
    } catch {
      return false;
    }
  });
  const stopRef = useRef<() => void>(() => {});

  useEffect(
    () => () => {
      stopRef.current();
      if (imgUrl) URL.revokeObjectURL(imgUrl);
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  if (!open) return null;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  const genImage = () =>
    run(async () => {
      const { blob, headers } = await postBlob('/api/media/image', { prompt: imgPrompt, logo: logoMode, width: 1024, height: 1024 });
      if (imgUrl) URL.revokeObjectURL(imgUrl);
      imgBlob.current = blob;
      setImgUrl(URL.createObjectURL(blob));
      try {
        setImgEnglish(decodeURIComponent(headers.get('X-Prompt-English') || ''));
      } catch {
        setImgEnglish('');
      }
    });

  const genVoice = () =>
    run(async () => {
      const { blob } = await postBlob('/api/media/voice', { text: voiceText, voice: voiceName });
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      audioBlob.current = blob;
      setAudioUrl(URL.createObjectURL(blob));
    });

  const translate = () =>
    run(async () => {
      const r = await postJson<{ translation: string }>('/api/media/translate', { text: trText, target: trTarget });
      setTrOut(r.translation);
    });

  const readPdf = () =>
    run(async () => {
      if (!pdfFile) throw new Error('पहले एक PDF चुनें।');
      if (pdfFile.size > 9 * 1024 * 1024) throw new Error('PDF 9 MB से छोटी होनी चाहिए।');
      const base64 = await fileToBase64(pdfFile);
      const r = await postJson<{ answer: string }>('/api/studio/pdf-read', { base64, question: pdfQuestion });
      setPdfAnswer(r.answer || '(खाली जवाब)');
    });

  const makePdf = () =>
    run(async () => {
      const r = await postJson<{ doc: { title?: string; sections?: Array<{ heading?: string; body?: string }> } }>('/api/studio/document', { mode: 'pdf', prompt: pdfPrompt });
      const title = String(r.doc.title || 'Document');
      const body = (r.doc.sections || [])
        .map((s) => `<h2>${esc(String(s.heading || ''))}</h2>${String(s.body || '').split(/\n+/).map((p) => `<p>${esc(p)}</p>`).join('')}`)
        .join('');
      const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font-family:system-ui,'Noto Sans Devanagari',sans-serif;max-width:720px;margin:32px auto;padding:0 20px;line-height:1.6;color:#111}h1{font-size:26px}h2{font-size:18px;margin-top:24px}p{margin:8px 0}</style></head><body><h1>${esc(title)}</h1>${body}</body></html>`;
      // HTML is printed by the browser, which handles Hindi fonts correctly (jsPDF cannot).
      const frame = document.createElement('iframe');
      frame.style.cssText = 'position:fixed;width:0;height:0;border:0;opacity:0';
      frame.srcdoc = html;
      frame.onload = () => {
        frame.contentWindow?.focus();
        frame.contentWindow?.print();
        setTimeout(() => frame.remove(), 60_000);
      };
      document.body.appendChild(frame);
      downloadBlob(new Blob([html], { type: 'text/html' }), `${title.slice(0, 40).replace(/[^\w\u0900-\u097F-]+/g, '_')}.html`);
    });

  const makeSlides = () =>
    run(async () => {
      const r = await postJson<{ doc: { title?: string; slides?: Array<{ title?: string; bullets?: string[]; notes?: string }> } }>('/api/studio/document', { mode: 'slides', prompt: slidePrompt });
      const slides = r.doc.slides || [];
      if (!slides.length) throw new Error('AI ने कोई स्लाइड नहीं बनाई। फिर कोशिश करें।');
      const { default: PptxGenJS } = await import('pptxgenjs');
      const pptx = new PptxGenJS();
      pptx.layout = 'LAYOUT_16x9';
      const cover = pptx.addSlide();
      cover.background = { color: '1E1B4B' };
      cover.addText(String(r.doc.title || 'Presentation'), { x: 0.6, y: 2, w: 8.8, h: 1.5, fontSize: 36, bold: true, color: 'FFFFFF' });
      for (const s of slides) {
        const sl = pptx.addSlide();
        sl.background = { color: 'FFFFFF' };
        sl.addText(String(s.title || ''), { x: 0.5, y: 0.3, w: 9, h: 0.9, fontSize: 28, bold: true, color: '4C1D95' });
        sl.addText((s.bullets || []).map((b) => ({ text: String(b), options: { bullet: true, breakLine: true } })), { x: 0.6, y: 1.4, w: 8.8, h: 3.8, fontSize: 20, color: '222222', valign: 'top' });
        if (s.notes) sl.addNotes(String(s.notes));
      }
      const out = (await pptx.write({ outputType: 'blob' })) as Blob;
      downloadBlob(out, `${String(r.doc.title || 'presentation').slice(0, 40).replace(/[^\w\u0900-\u097F-]+/g, '_')}.pptx`);
    });

  const toggleMic = () => {
    if (listening) {
      stopRef.current();
      return;
    }
    setError('');
    setHeard('');
    setListening(true);
    stopRef.current = startListening(
      micLang,
      (t) => setHeard(t),
      (err) => {
        setListening(false);
        if (err) setError(err);
      }
    );
  };

  return (
    <div className={modalShell} onClick={onClose}>
      <div className={modalCard} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-4 py-3 border-b border-zinc-800">
          <span className="font-semibold text-sm flex-1">AI Media & Utility Studio</span>
          <button type="button" onClick={onClose} className="p-1 text-zinc-400 hover:text-white" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex gap-1 px-3 py-2 overflow-x-auto border-b border-zinc-800">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                setError('');
              }}
              className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs ${tab === t.id ? 'bg-violet-600 text-white' : 'text-zinc-300 hover:bg-zinc-800'}`}
            >
              <t.icon className="w-3.5 h-3.5" /> {t.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3 text-sm">
          {error && <div className="rounded-lg border border-red-900 bg-red-950/50 text-red-200 text-xs p-2.5">{error}</div>}

          {tab === 'image' && (
            <>
              <textarea className={`${inputCls} min-h-[72px]`} placeholder="जैसे: एक मॉडर्न गेमिंग लोगो बनाओ" value={imgPrompt} onChange={(e) => setImgPrompt(e.target.value)} />
              <label className="flex items-center gap-2 text-xs text-zinc-300">
                <input type="checkbox" checked={logoMode} onChange={(e) => setLogoMode(e.target.checked)} /> Logo style (साफ़, सफ़ेद बैकग्राउंड)
              </label>
              <button type="button" className={btnPrimary} disabled={busy || !imgPrompt.trim()} onClick={genImage}>
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImageIcon className="w-3.5 h-3.5" />} Generate
              </button>
              {imgUrl && (
                <div className="space-y-2">
                  <img src={imgUrl} alt="Generated" className="w-full rounded-xl border border-zinc-800" />
                  {imgEnglish && <p className="text-[11px] text-zinc-500">English prompt: {imgEnglish}</p>}
                  <button type="button" className={btnGhost} onClick={() => imgBlob.current && downloadBlob(imgBlob.current, 'devnova-image.png')}>
                    <Download className="w-3.5 h-3.5" /> Download
                  </button>
                </div>
              )}
            </>
          )}

          {tab === 'voice' && (
            <>
              <textarea className={`${inputCls} min-h-[96px]`} maxLength={1000} placeholder="वह टेक्स्ट लिखें जिसे आवाज़ में बदलना है (अधिकतम 1000 अक्षर)" value={voiceText} onChange={(e) => setVoiceText(e.target.value)} />
              <select className={inputCls} value={voiceName} onChange={(e) => setVoiceName(e.target.value)}>
                {['nova', 'alloy', 'echo', 'fable', 'onyx', 'shimmer'].map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
              <button type="button" className={btnPrimary} disabled={busy || !voiceText.trim()} onClick={genVoice}>
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Volume2 className="w-3.5 h-3.5" />} Generate voice
              </button>
              {audioUrl && (
                <div className="space-y-2">
                  <audio controls src={audioUrl} className="w-full" />
                  <button type="button" className={btnGhost} onClick={() => audioBlob.current && downloadBlob(audioBlob.current, 'devnova-voice.mp3')}>
                    <Download className="w-3.5 h-3.5" /> Download
                  </button>
                </div>
              )}
            </>
          )}

          {tab === 'translate' && (
            <>
              <textarea className={`${inputCls} min-h-[96px]`} placeholder="जो टेक्स्ट अनुवाद करना है" value={trText} onChange={(e) => setTrText(e.target.value)} />
              <select className={inputCls} value={trTarget} onChange={(e) => setTrTarget(e.target.value)}>
                {['English', 'Hindi', 'Urdu', 'Bengali', 'Tamil', 'Telugu', 'Marathi', 'Gujarati', 'Arabic', 'Spanish', 'French', 'German'].map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
              <button type="button" className={btnPrimary} disabled={busy || !trText.trim()} onClick={translate}>
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Languages className="w-3.5 h-3.5" />} Translate
              </button>
              {trOut && (
                <div className="space-y-2">
                  <div className="rounded-lg bg-zinc-900 border border-zinc-800 p-3 whitespace-pre-wrap">{trOut}</div>
                  <button type="button" className={btnGhost} onClick={() => void navigator.clipboard?.writeText(trOut)}>
                    Copy
                  </button>
                </div>
              )}
            </>
          )}

          {tab === 'pdf' && (
            <>
              <p className="text-xs text-zinc-400">PDF पढ़ें और सवाल पूछें (Gemini key चाहिए), या नया डॉक्यूमेंट बनाएँ।</p>
              <input type="file" accept="application/pdf" className="text-xs" onChange={(e) => setPdfFile(e.target.files?.[0] || null)} />
              <input className={inputCls} placeholder="सवाल (खाली छोड़ें तो सारांश मिलेगा)" value={pdfQuestion} onChange={(e) => setPdfQuestion(e.target.value)} />
              <button type="button" className={btnPrimary} disabled={busy || !pdfFile} onClick={readPdf}>
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />} Read PDF
              </button>
              {pdfAnswer && <div className="rounded-lg bg-zinc-900 border border-zinc-800 p-3 whitespace-pre-wrap text-sm">{pdfAnswer}</div>}
              <hr className="border-zinc-800" />
              <textarea className={`${inputCls} min-h-[72px]`} placeholder="कैसा डॉक्यूमेंट बनाना है? जैसे: मेरे कैफ़े का बिज़नेस प्लान" value={pdfPrompt} onChange={(e) => setPdfPrompt(e.target.value)} />
              <button type="button" className={btnPrimary} disabled={busy || !pdfPrompt.trim()} onClick={makePdf}>
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />} Generate PDF (Print → Save as PDF)
              </button>
            </>
          )}

          {tab === 'slides' && (
            <>
              <textarea className={`${inputCls} min-h-[96px]`} placeholder="प्रेजेंटेशन का विषय, जैसे: स्टार्टअप पिच डेक – AI ऐप" value={slidePrompt} onChange={(e) => setSlidePrompt(e.target.value)} />
              <button type="button" className={btnPrimary} disabled={busy || !slidePrompt.trim()} onClick={makeSlides}>
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Presentation className="w-3.5 h-3.5" />} Create .pptx
              </button>
            </>
          )}

          {tab === 'mic' && (
            <>
              <p className="text-xs text-zinc-400">बोलकर वेबसाइट/ऐप बनवाएँ या बदलाव कराएँ। AI का जवाब आवाज़ में भी सुन सकते हैं।</p>
              {!speechInputSupported() && <div className="text-xs text-amber-300">इस ब्राउज़र में वॉइस इनपुट नहीं है। Chrome इस्तेमाल करें।</div>}
              <div className="flex gap-2">
                {(['hi-IN', 'en-IN'] as const).map((l) => (
                  <button key={l} type="button" onClick={() => setMicLang(l)} className={`${btnGhost} ${micLang === l ? '!bg-violet-600 !border-violet-600 text-white' : ''}`}>
                    {l === 'hi-IN' ? 'हिंदी' : 'English'}
                  </button>
                ))}
              </div>
              <button type="button" className={`${btnPrimary} ${listening ? '!bg-red-600' : ''}`} onClick={toggleMic} disabled={!speechInputSupported()}>
                {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />} {listening ? 'सुन रहा हूँ… (रोकें)' : 'बोलना शुरू करें'}
              </button>
              <textarea className={`${inputCls} min-h-[72px]`} value={heard} onChange={(e) => setHeard(e.target.value)} placeholder="आपकी बात यहाँ दिखेगी, चाहें तो ठीक कर लें" />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={btnPrimary}
                  disabled={!heard.trim()}
                  onClick={() => {
                    onVoiceCommand(heard.trim());
                    onClose();
                  }}
                >
                  Send to Builder
                </button>
                <button type="button" className={btnGhost} disabled={!heard.trim()} onClick={() => speak(heard, micLang)}>
                  <Volume2 className="w-3.5 h-3.5" /> Test voice
                </button>
              </div>
              <label className="flex items-center gap-2 text-xs text-zinc-300">
                <input
                  type="checkbox"
                  checked={speakReplies}
                  onChange={(e) => {
                    setSpeakReplies(e.target.checked);
                    try {
                      localStorage.setItem('devnova.voiceReply', e.target.checked ? '1' : '0');
                    } catch {
                      /* ignore */
                    }
                  }}
                />
                Builder का जवाब बोलकर सुनाएँ
              </label>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
