import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import type { User } from 'firebase/auth';
import {
  X,
  Crown,
  Check,
  Sparkles,
  Hammer,
  Cpu,
  ShieldCheck,
  Loader2,
  LogIn,
} from 'lucide-react';
import { launchRazorpayProCheckout } from '../../services/razorpayCheckout';
import { upgradeUserToProAtomic, getPublicPaymentSettings, submitUpiPayment, redeemPromoCode } from '../../services/firebaseClient';
import type { CloudPaymentRecord, CloudUserProfile } from '../../types/devnova';

interface ProPricingModalProps {
  open: boolean;
  onClose: () => void;
  lockedFeatureName?: string | null;
  user: User | null;
  profile: CloudUserProfile | null;
  razorpayKeyId: string;
  onSaveRazorpayKeyId: (keyId: string) => void;
  onOpenAuthModal: () => void;
  onUpgraded: (profile: CloudUserProfile, payment: CloudPaymentRecord) => void;
}

const PRO_BENEFITS = [
  'Unlimited Cloud APK & AAB Builds (no 2-build cap)',
  'Dual-AI Auto-Healer (autonomous build error detection & code patching)',
  'Play Store Release Kit (ASO copy, privacy policy HTML & feature SVG)',
  'Priority AI Models (Claude, OpenAI, OpenRouter, DeepSeek, Mistral, Groq)',
];

export function ProPricingModal({
  open,
  onClose,
  lockedFeatureName,
  user,
  profile,
  razorpayKeyId,
  onSaveRazorpayKeyId,
  onOpenAuthModal,
  onUpgraded,
}: ProPricingModalProps) {
  const [selectedTier, setSelectedTier] = useState<'monthly' | 'yearly'>('monthly');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [payTab,setPayTab]=useState<'razorpay'|'upi'>('razorpay'); const [upi,setUpi]=useState({upiId:'',payeeName:''}); const [qr,setQr]=useState(''); const [utr,setUtr]=useState(''); const [promo,setPromo]=useState('');

  useEffect(()=>{ if(!open)return; getPublicPaymentSettings().then(setUpi).catch(()=>setUpi({upiId:'',payeeName:''})); },[open]);
  useEffect(()=>{ if(!upi.upiId || !upi.payeeName)return; const amount=selectedTier==='yearly'?'999':'299'; const uri=`upi://pay?pa=${encodeURIComponent(upi.upiId)}&pn=${encodeURIComponent(upi.payeeName)}&am=${amount}&cu=INR`; QRCode.toDataURL(uri,{width:220,margin:1}).then(setQr).catch(()=>setQr('')); },[upi,selectedTier]);
  if (!open) return null;

  const effectiveKeyId = razorpayKeyId.trim();

  const handleCheckout = async () => {
    setError(null);
    if (!user) {
      onClose();
      onOpenAuthModal();
      return;
    }
    if (!user.emailVerified) {
      setError('Please verify your email address first (or sign in with Google) before upgrading.');
      return;
    }
    if (!effectiveKeyId) {
      setError('Razorpay checkout is not configured. Please use UPI QR or contact the app owner.');
      return;
    }

    setBusy(true);
    try {
      const paymentResult = await launchRazorpayProCheckout({
        keyId: effectiveKeyId,
        tier: selectedTier,
        userName: profile?.name || user.displayName || 'DevNova Builder',
        userEmail: user.email || '',
      });

      const upgraded = await upgradeUserToProAtomic({
        user,
        tier: paymentResult.tier,
        amountInr: paymentResult.amountInr,
        razorpayPaymentId: paymentResult.razorpayPaymentId,
        razorpayOrderId: paymentResult.razorpayOrderId,
      });

      onUpgraded(upgraded.profile, upgraded.payment);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete Razorpay checkout.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl dn-glass border rounded-2xl overflow-hidden shadow-2xl dn-accent-glow text-xs"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[var(--dn-border)] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl dn-premium-pill flex items-center justify-center text-white shrink-0">
              <Crown className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[var(--dn-text)]">
                Upgrade to DevNova AI Pro
              </h2>
              <p className="text-[11px] text-[var(--dn-muted)]">
                Unlock Unlimited APK/AAB Builds, Dual-AI Auto-Healer, Store Kit &amp; Priority Models
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[var(--dn-muted)] hover:text-[var(--dn-text)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          {lockedFeatureName && (
            <div className="p-3.5 rounded-xl bg-amber-950/35 border border-amber-700/50 text-amber-200 flex items-center justify-between gap-3">
              <div>
                <span className="font-semibold">{lockedFeatureName}</span> is a Pro feature.
                {profile?.plan === 'FREE' && (
                  <span className="ml-1 opacity-90">
                    ({profile.apkBuildsRemaining} free APK build credit(s) left)
                  </span>
                )}
              </div>
              <span className="px-2 py-0.5 rounded dn-premium-pill text-white text-[10px] font-bold shrink-0">
                PRO
              </span>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-red-950/35 border border-red-700/50 text-red-300">
              {error}
            </div>
          )}

          {/* Pricing Plans */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <button
              type="button"
              onClick={() => setSelectedTier('monthly')}
              className={`p-4 rounded-xl border text-left space-y-2 transition-all ${
                selectedTier === 'monthly' ? 'dn-glass dn-accent-glow' : 'dn-surface-2 opacity-85'
              }`}
              style={selectedTier === 'monthly' ? { borderColor: 'var(--dn-accent)' } : undefined}
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold text-sm text-[var(--dn-text)]">Pro Monthly</span>
                <Hammer className="w-4 h-4" style={{ color: 'var(--dn-accent)' }} />
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-[var(--dn-text)]">
                ₹299 <span className="text-xs font-normal text-[var(--dn-muted)]">/ month</span>
              </div>
              <p className="text-[11px] text-[var(--dn-muted)]">
                Full access to unlimited cloud builds &amp; autonomous healing.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setSelectedTier('yearly')}
              className={`p-4 rounded-xl border text-left space-y-2 transition-all relative ${
                selectedTier === 'yearly' ? 'dn-glass dn-accent-glow' : 'dn-surface-2 opacity-85'
              }`}
              style={selectedTier === 'yearly' ? { borderColor: 'var(--dn-accent)' } : undefined}
            >
              <span className="absolute -top-2.5 right-3 px-2 py-0.5 rounded-full dn-premium-pill text-white text-[10px] font-bold">
                SAVE 72%
              </span>
              <div className="flex items-center justify-between">
                <span className="font-semibold text-sm text-[var(--dn-text)]">Pro Yearly</span>
                <Sparkles className="w-4 h-4 text-amber-400" />
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-[var(--dn-text)]">
                ₹999 <span className="text-xs font-normal text-[var(--dn-muted)]">/ year</span>
              </div>
              <p className="text-[11px] text-[var(--dn-muted)]">
                ₹83/month billed annually. Best for indie studios &amp; agencies.
              </p>
            </button>
          </div>

          {/* Benefits */}
          <div className="p-4 rounded-xl dn-surface-2 border space-y-2">
            <div className="font-semibold text-[var(--dn-text)] flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-cyan-400" />
              <span>Included in DevNova AI Pro</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {PRO_BENEFITS.map((benefit) => (
                <div key={benefit} className="flex items-start gap-2 text-[11px] text-[var(--dn-muted)]">
                  <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  <span>{benefit}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex gap-2 border-b border-[var(--dn-border)] pb-2"><button onClick={()=>setPayTab('razorpay')} className={`px-3 py-2 rounded-lg text-xs ${payTab==='razorpay'?'dn-premium-pill text-white':'dn-surface-2'}`}>Razorpay</button><button onClick={()=>setPayTab('upi')} className={`px-3 py-2 rounded-lg text-xs ${payTab==='upi'?'dn-premium-pill text-white':'dn-surface-2'}`}>Pay via UPI QR</button></div>
          {payTab==='upi' && <div className="p-4 rounded-xl dn-surface-2 border space-y-3 text-center"><h3 className="font-semibold text-[var(--dn-text)]">Scan to pay ₹{selectedTier==='yearly'?'999':'299'}</h3>{qr?<img src={qr} alt="UPI payment QR code" className="mx-auto rounded-lg bg-white p-2"/>:<p className="text-xs text-[var(--dn-muted)]">UPI payment is not configured by the owner yet.</p>}<p className="text-[11px] text-[var(--dn-muted)]">{upi.upiId ? `${upi.payeeName} · ${upi.upiId}` : 'Please contact the app owner.'}</p><input inputMode="numeric" maxLength={12} value={utr} onChange={e=>setUtr(e.target.value.replace(/\D/g,'').slice(0,12))} placeholder="Enter 12-digit UTR / Transaction ID" className="w-full dn-glass border rounded-lg px-3 py-2 text-xs font-mono"/><button disabled={busy||!user||utr.length!==12||!qr} onClick={async()=>{setBusy(true);setError(null);try{await submitUpiPayment(user!,selectedTier,utr);setUtr('');setError('Payment submitted for admin verification. Pro access unlocks after approval.');}catch(e){setError(e instanceof Error?e.message:'Unable to submit UTR');}finally{setBusy(false);}}} className="w-full py-2.5 rounded-xl text-white font-semibold disabled:opacity-50" style={{backgroundColor:'var(--dn-accent)'}}>Submit UTR for Approval</button></div>}
          <div className="p-3 rounded-xl dn-surface-2 border space-y-2"><label className="font-medium text-[var(--dn-text)]">Have a promo code?</label><div className="flex gap-2"><input value={promo} onChange={e=>setPromo(e.target.value.toUpperCase())} placeholder="Enter promo code" className="flex-1 dn-glass border rounded-lg px-3 py-2 text-xs"/><button disabled={busy||!user||!promo.trim()} onClick={async()=>{setBusy(true);setError(null);try{await redeemPromoCode(user!,promo);setError('Promo redeemed. Pro access is active.');onClose();window.location.reload();}catch(e){setError(e instanceof Error?e.message:'Promo redemption failed');}finally{setBusy(false);}}} className="px-3 rounded-lg text-white text-xs font-semibold" style={{backgroundColor:'var(--dn-accent)'}}>Redeem</button></div></div>

          {/* CTA */}
          {payTab==='razorpay' && <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            {!user ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAuthModal();
                }}
                className="w-full py-2.5 rounded-xl text-white font-semibold flex items-center justify-center gap-2"
                style={{ backgroundColor: 'var(--dn-accent)' }}
              >
                <LogIn className="w-4 h-4" />
                <span>Sign In with Google to Upgrade</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={handleCheckout}
                className="w-full py-3 rounded-xl dn-premium-pill text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg disabled:opacity-50"
              >
                {busy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Crown className="w-4 h-4" />
                )}
                <span>
                  {busy
                    ? 'Processing Razorpay Checkout...'
                    : `Pay ₹${selectedTier === 'yearly' ? '999' : '299'} via Razorpay & Unlock Pro`}
                </span>
              </button>
            )}
          </div>}
        </div>
      </div>
    </div>
  );
}
