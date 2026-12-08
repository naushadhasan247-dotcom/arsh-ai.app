import { useState } from 'react';
import { Code2, Image as ImageIcon, Video, Copy, Download, Sparkles, Loader2, Play, WandSparkles } from 'lucide-react';

type Tab = 'code' | 'image' | 'video';
declare global {
  interface Window { puter?: { ai?: { txt2img?: (prompt: string) => Promise<unknown>; txt2vid?: (prompt: string) => Promise<unknown> } } }
}

function mediaUrl(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') {
    const v = value as { src?: string; url?: string; data?: { url?: string }; result?: { url?: string } };
    if (v.src) return v.src;
    if (v.url) return v.url;
    if (v.data?.url) return v.data.url;
    if (v.result?.url) return v.result.url;
  }
  return '';
}

export function AllInOneAIStudioView() {
  const [tab, setTab] = useState<Tab>('code');
  const [codePrompt, setCodePrompt] = useState('Create a modern responsive landing page for a creative agency. Return complete HTML, CSS and JavaScript.');
  const [code, setCode] = useState('');
  const [codeLoading, setCodeLoading] = useState(false);
  const [imagePrompt, setImagePrompt] = useState('A cinematic futuristic city at night, violet and cyan lights, ultra detailed');
  const [imageUrl, setImageUrl] = useState('');
  const [imageLoading, setImageLoading] = useState(false);
  const [videoPrompt, setVideoPrompt] = useState('A cinematic aerial shot of a futuristic city at sunset');
  const [videoUrl, setVideoUrl] = useState('');
  const [videoLoading, setVideoLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const generateCode = async () => {
    if (!codePrompt.trim()) return;
    setCodeLoading(true); setError(''); setNotice('');
    try {
      const response = await fetch('https://api.grexlabs.in/v1/chat/completions', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'auto:free', messages: [
          { role: 'system', content: 'You are an expert web developer and UI designer. Return complete, runnable HTML with embedded CSS and JavaScript. Output code only, preferably one self-contained HTML document.' },
          { role: 'user', content: codePrompt }
        ] })
      });
      if (!response.ok) throw new Error(`GrexLabs request failed (${response.status}). The service may be busy or block browser CORS.`);
      const data = await response.json();
      const content = data?.choices?.[0]?.message?.content ?? data?.message?.content ?? data?.output;
      if (typeof content !== 'string' || !content.trim()) throw new Error('The API returned an empty or unsupported response.');
      const match = content.match(/```(?:html)?\s*([\s\S]*?)```/i);
      setCode((match?.[1] || content).trim());
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not generate code.'); }
    finally { setCodeLoading(false); }
  };

  const generateImage = async () => {
    if (!imagePrompt.trim()) return;
    setImageLoading(true); setError(''); setNotice('');
    try {
      if (!window.puter?.ai?.txt2img) throw new Error('Puter.js did not load. Check your internet connection and refresh.');
      const result = await window.puter.ai.txt2img(imagePrompt);
      const url = mediaUrl(result) || (result instanceof HTMLImageElement ? result.src : '');
      if (!url) throw new Error('Puter returned an image in an unsupported format.');
      setImageUrl(url);
    } catch (e) { setError(e instanceof Error ? e.message : 'Image generation failed.'); }
    finally { setImageLoading(false); }
  };

  const generateVideo = async () => {
    if (!videoPrompt.trim()) return;
    setVideoLoading(true); setError(''); setNotice('');
    try {
      if (!window.puter?.ai?.txt2vid) throw new Error('This Puter.js build does not expose txt2vid. Check the current Puter AI video API availability.');
      const result = await window.puter.ai.txt2vid(videoPrompt);
      const url = mediaUrl(result) || (result instanceof HTMLVideoElement ? result.src : '');
      if (!url) throw new Error('Puter returned a video in an unsupported format.');
      setVideoUrl(url);
    } catch (e) { setError(e instanceof Error ? e.message : 'Video generation failed.'); }
    finally { setVideoLoading(false); }
  };

  const download = async (url: string, filename: string) => {
    try {
      const response = await fetch(url); if (!response.ok) throw new Error('Download unavailable');
      const blob = await response.blob(); const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = objectUrl; a.download = filename; a.click(); URL.revokeObjectURL(objectUrl);
    } catch { window.open(url, '_blank', 'noopener,noreferrer'); setNotice('Direct download was blocked by the media host; opened the media in a new tab instead.'); }
  };

  const tabs: { id: Tab; label: string; icon: typeof Code2 }[] = [
    { id: 'code', label: 'Code & UI Builder', icon: Code2 },
    { id: 'image', label: 'Image Generator', icon: ImageIcon },
    { id: 'video', label: 'Video Generator', icon: Video },
  ];
  const field = 'w-full rounded-xl border border-white/10 bg-[#0b0d14] px-4 py-3 text-sm text-slate-100 placeholder:text-slate-600 outline-none focus:border-violet-500/70';
  const action = 'inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50';
  return <div className="h-full w-full overflow-y-auto bg-[#090a11] p-4 text-slate-100 sm:p-7">
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div><div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[.22em] text-violet-300"><Sparkles size={14}/> DevNova Labs</div><h1 className="text-2xl font-bold tracking-tight sm:text-3xl">All-in-One AI Studio</h1><p className="mt-1 text-sm text-slate-400">Create interfaces, images and videos from one workspace.</p></div>
        <div className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-3 py-1.5 text-xs text-emerald-300">No API key fields</div>
      </header>
      <nav className="flex flex-wrap gap-2 rounded-2xl border border-white/10 bg-[#11131c] p-2">
        {tabs.map(({id,label,icon:Icon}) => <button key={id} onClick={()=>{setTab(id);setError('');setNotice('');}} className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-3 py-3 text-sm font-medium transition ${tab===id?'bg-violet-600 text-white shadow-lg shadow-violet-950/40':'text-slate-400 hover:bg-white/5 hover:text-white'}`}><Icon size={17}/><span>{label}</span></button>)}
      </nav>
      {error && <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</div>}
      {notice && <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">{notice}</div>}
      {tab==='code' && <section className="grid gap-4 xl:grid-cols-[minmax(300px,.8fr)_minmax(0,1.2fr)]">
        <div className="space-y-4 rounded-2xl border border-white/10 bg-[#11131c] p-5"><div className="flex items-center gap-2 font-semibold"><WandSparkles className="text-violet-300" size={18}/> Describe your website or UI</div><textarea className={`${field} min-h-48 resize-y`} value={codePrompt} onChange={e=>setCodePrompt(e.target.value)} placeholder="Describe the interface you want..."/><button className={`${action} w-full`} onClick={generateCode} disabled={codeLoading || !codePrompt.trim()}>{codeLoading?<><Loader2 className="animate-spin" size={17}/>Generating…</>:<><Sparkles size={17}/>Generate Code & UI</>}</button><p className="text-xs leading-5 text-slate-500">Uses GrexLabs auto:free without an Authorization header. Browser CORS or provider availability may prevent a direct request.</p></div>
        <div className="min-w-0 overflow-hidden rounded-2xl border border-white/10 bg-[#11131c]"><div className="flex items-center justify-between border-b border-white/10 px-4 py-3"><span className="text-sm font-semibold">Live Preview</span><button disabled={!code} onClick={()=>{void navigator.clipboard.writeText(code).then(()=>setNotice('Code copied to clipboard.')).catch(()=>setError('Clipboard permission was denied.'));}} className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-200 disabled:opacity-40"><Copy size={14}/>Copy Code</button></div>{code?<iframe title="Generated website preview" sandbox="allow-scripts" srcDoc={code} className="h-[520px] w-full bg-white"/>:<div className="flex h-[520px] flex-col items-center justify-center gap-3 text-center text-slate-500"><Code2 size={34}/><p className="text-sm">Your generated UI preview will appear here.</p></div>}</div>
      </section>}
      {tab==='image' && <section className="grid gap-4 lg:grid-cols-[.8fr_1.2fr]"><div className="space-y-4 rounded-2xl border border-white/10 bg-[#11131c] p-5"><div className="flex items-center gap-2 font-semibold"><ImageIcon className="text-violet-300" size={18}/> Image prompt</div><textarea className={`${field} min-h-36 resize-y`} value={imagePrompt} onChange={e=>setImagePrompt(e.target.value)}/><button className={`${action} w-full`} onClick={generateImage} disabled={imageLoading || !imagePrompt.trim()}>{imageLoading?<><Loader2 className="animate-spin" size={17}/>Creating image…</>:<><Sparkles size={17}/>Generate Image</>}</button><p className="text-xs leading-5 text-slate-500">Powered by Puter.js. Provider sign-in, usage limits or browser permissions may apply.</p></div><div className="flex min-h-[360px] flex-col items-center justify-center gap-4 rounded-2xl border border-white/10 bg-[#11131c] p-4">{imageUrl?<><img src={imageUrl} alt="AI generated artwork" className="max-h-[560px] max-w-full rounded-xl object-contain"/><button className={action} onClick={()=>void download(imageUrl,'devnova-ai-image.png')}><Download size={16}/>Download Image</button></>:<div className="text-center text-slate-500"><ImageIcon className="mx-auto mb-3" size={36}/><p className="text-sm">Your generated image will appear here.</p></div>}</div></section>}
      {tab==='video' && <section className="grid gap-4 lg:grid-cols-[.8fr_1.2fr]"><div className="space-y-4 rounded-2xl border border-white/10 bg-[#11131c] p-5"><div className="flex items-center gap-2 font-semibold"><Video className="text-violet-300" size={18}/> Video prompt</div><textarea className={`${field} min-h-36 resize-y`} value={videoPrompt} onChange={e=>setVideoPrompt(e.target.value)}/><button className={`${action} w-full`} onClick={generateVideo} disabled={videoLoading || !videoPrompt.trim()}>{videoLoading?<><Loader2 className="animate-spin" size={17}/>Creating video…</>:<><Play size={17}/>Generate Video</>}</button><p className="text-xs leading-5 text-slate-500">Calls Puter.js txt2vid when available in the loaded SDK. Video generation may not be enabled for every account or SDK release.</p></div><div className="flex min-h-[360px] flex-col items-center justify-center gap-4 rounded-2xl border border-white/10 bg-[#11131c] p-4">{videoUrl?<><video src={videoUrl} controls playsInline className="max-h-[560px] w-full rounded-xl bg-black"/><button className={action} onClick={()=>void download(videoUrl,'devnova-ai-video.mp4')}><Download size={16}/>Download Video</button></>:<div className="text-center text-slate-500"><Video className="mx-auto mb-3" size={36}/><p className="text-sm">Your generated video will appear here.</p></div>}</div></section>}
    </div>
  </div>;
}
