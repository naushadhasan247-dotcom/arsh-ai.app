import { useCallback, useEffect, useState } from 'react';
import {
  Users,
  Crown,
  IndianRupee,
  RefreshCw,
  Receipt,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import {
  adminUpdateUserPlan,
  fetchAdminDashboardData,
  fetchPendingUpiPayments, reviewUpiPayment, getPublicPaymentSettings, saveOwnerPaymentSettings, createPromoCode,
  OWNER_ADMIN_EMAIL,
} from '../../services/firebaseClient';
import type { UpiPaymentRecord } from '../../services/firebaseClient';
import type { CloudPaymentRecord, CloudUserProfile, UserPlan } from '../../types/devnova';

interface AdminRevenueViewProps {
  currentUserEmail: string | null;
  onProfilePlanUpdated?: () => void;
}

export function AdminRevenueView({
  currentUserEmail,
  onProfilePlanUpdated,
}: AdminRevenueViewProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [users, setUsers] = useState<CloudUserProfile[]>([]);
  const [payments, setPayments] = useState<CloudPaymentRecord[]>([]);
  const [totalRevenueInr, setTotalRevenueInr] = useState(0);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [upiPayments, setUpiPayments] = useState<UpiPaymentRecord[]>([]);
  const [upiId, setUpiId] = useState(''); const [payeeName, setPayeeName] = useState('');
  const [promoCode, setPromoCode] = useState(''); const [promoUses, setPromoUses] = useState('100');
  const [adminBusy, setAdminBusy] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminDashboardData();
      setUsers(res.users);
      setPayments(res.payments);
      setTotalRevenueInr(res.totalRevenueInr);
      const [pending, paymentSettings] = await Promise.all([fetchPendingUpiPayments(), getPublicPaymentSettings()]);
      setUpiPayments(pending); setUpiId(paymentSettings.upiId); setPayeeName(paymentSettings.payeeName);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to fetch Cloud Firestore admin telemetry.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activeProCount = users.filter((u) => u.plan === 'PRO').length;
  const freeUsersCount = users.length - activeProCount;

  const handleTogglePlan = async (u: CloudUserProfile) => {
    setBusyUid(u.uid);
    setError(null);
    try {
      const nextPlan: UserPlan = u.plan === 'PRO' ? 'FREE' : 'PRO';
      await adminUpdateUserPlan(u.uid, nextPlan, nextPlan === 'FREE' ? 2 : u.apkBuildsRemaining);
      await loadData();
      onProfilePlanUpdated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update user plan.');
    } finally {
      setBusyUid(null);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 lg:p-8 max-w-6xl mx-auto w-full space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--dn-border)] pb-5">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-[var(--dn-text)]">
              Owner Revenue &amp; Users Admin
            </h1>
            <span className="px-2.5 py-0.5 rounded-full dn-premium-pill text-white text-[10px] font-bold">
              OWNER ONLY
            </span>
          </div>
          <p className="text-sm text-[var(--dn-muted)] mt-1">
            Live Cloud Firestore subscribers, plan control, and Razorpay revenue ledger ({currentUserEmail || OWNER_ADMIN_EMAIL}).
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={loadData}
          className="flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold text-white"
          style={{ backgroundColor: 'var(--dn-accent)' }}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Live Stats</span>
        </button>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-950/35 border border-red-700/50 text-xs text-red-300 break-all">
          {error}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl dn-glass border space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[var(--dn-muted)]">
            <span>Total Registered Users</span>
            <Users className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[var(--dn-text)]">
            {users.length}
          </div>
          <div className="text-[11px] text-[var(--dn-muted)]">{freeUsersCount} on Free Tier</div>
        </div>

        <div className="p-5 rounded-xl dn-glass border space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[var(--dn-muted)]">
            <span>Active Pro Subscribers</span>
            <Crown className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[var(--dn-text)]">
            {activeProCount}
          </div>
          <div className="text-[11px] text-emerald-400">
            {users.length > 0 ? Math.round((activeProCount / users.length) * 100) : 0}% conversion
          </div>
        </div>

        <div className="p-5 rounded-xl dn-glass border space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[var(--dn-muted)]">
            <span>Total Razorpay Earnings</span>
            <IndianRupee className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[var(--dn-text)]">
            ₹{totalRevenueInr.toLocaleString('en-IN')}
          </div>
          <div className="text-[11px] text-[var(--dn-muted)]">
            {payments.length} captured checkout(s)
          </div>
        </div>

        <div className="p-5 rounded-xl dn-glass border space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[var(--dn-muted)]">
            <span>Security Enforcement</span>
            <ShieldCheck className="w-4 h-4" style={{ color: 'var(--dn-accent)' }} />
          </div>
          <div className="text-sm font-semibold text-emerald-400 pt-1">
            Verified Owner Rules
          </div>
          <div className="text-[11px] text-[var(--dn-muted)]">
            Email-verified RBAC &amp; atomic payments
          </div>
        </div>
      </div>

      <section className="rounded-xl dn-glass border p-5 space-y-3">
        <h2 className="text-sm font-semibold text-[var(--dn-text)]">UPI Payment Settings (Owner Only)</h2>
        <div className="grid sm:grid-cols-2 gap-3">
          <input value={upiId} onChange={e=>setUpiId(e.target.value)} placeholder="yourname@upi" className="dn-surface-2 border rounded-lg px-3 py-2 text-xs" />
          <input value={payeeName} onChange={e=>setPayeeName(e.target.value)} placeholder="Payee name" className="dn-surface-2 border rounded-lg px-3 py-2 text-xs" />
        </div>
        <button disabled={adminBusy} onClick={async()=>{setAdminBusy(true);try{await saveOwnerPaymentSettings(upiId,payeeName);setError(null);}catch(e){setError(e instanceof Error?e.message:'Unable to save UPI settings');}finally{setAdminBusy(false);}}} className="px-4 py-2 rounded-lg text-white text-xs font-semibold" style={{backgroundColor:'var(--dn-accent)'}}>Save UPI Details</button>
      </section>

      <section className="rounded-xl dn-glass border p-5 space-y-3">
        <h2 className="text-sm font-semibold text-[var(--dn-text)]">Create Promo Code</h2>
        <div className="flex flex-wrap gap-2"><input value={promoCode} onChange={e=>setPromoCode(e.target.value.toUpperCase())} placeholder="NOVA2026" className="dn-surface-2 border rounded-lg px-3 py-2 text-xs"/><input type="number" min="1" max="10000" value={promoUses} onChange={e=>setPromoUses(e.target.value)} className="dn-surface-2 border rounded-lg px-3 py-2 text-xs w-28"/><button disabled={adminBusy} onClick={async()=>{setAdminBusy(true);try{await createPromoCode(promoCode,Number(promoUses));setPromoCode('');setError(null);}catch(e){setError(e instanceof Error?e.message:'Unable to create promo');}finally{setAdminBusy(false);}}} className="px-4 py-2 rounded-lg text-white text-xs font-semibold" style={{backgroundColor:'var(--dn-accent)'}}>Create Code</button></div>
      </section>

      <section className="rounded-xl dn-glass border overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--dn-border)]"><h2 className="text-sm font-semibold text-[var(--dn-text)]">Pending UPI Payments ({upiPayments.length})</h2></div>
        {!upiPayments.length ? <p className="p-6 text-xs text-[var(--dn-muted)]">No pending UPI payments.</p> : <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr className="dn-surface-2 text-[var(--dn-muted)]"><th className="p-3">User</th><th className="p-3">Plan</th><th className="p-3">Amount</th><th className="p-3">12-digit UTR</th><th className="p-3">Actions</th></tr></thead><tbody>{upiPayments.map(p=><tr key={p.id} className="border-t border-[var(--dn-border)]"><td className="p-3">{p.userEmail}</td><td className="p-3 capitalize">{p.tier}</td><td className="p-3">₹{p.amountInr}</td><td className="p-3 font-mono">{p.utr}</td><td className="p-3 flex gap-2"><button disabled={adminBusy} onClick={async()=>{setAdminBusy(true);try{await reviewUpiPayment(p,true);await loadData();onProfilePlanUpdated?.();}catch(e){setError(e instanceof Error?e.message:'Approval failed');}finally{setAdminBusy(false);}}} className="px-2 py-1 rounded bg-emerald-700 text-white">Approve &amp; Unlock Pro</button><button disabled={adminBusy} onClick={async()=>{setAdminBusy(true);try{await reviewUpiPayment(p,false);await loadData();}catch(e){setError(e instanceof Error?e.message:'Rejection failed');}finally{setAdminBusy(false);}}} className="px-2 py-1 rounded bg-red-800 text-white">Reject</button></td></tr>)}</tbody></table></div>}
      </section>

      {/* Users Table */}
      <div className="rounded-xl dn-glass border overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--dn-border)] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[var(--dn-text)]">
            Registered Users ({users.length})
          </h2>
          {loading && <Loader2 className="w-4 h-4 animate-spin text-[var(--dn-muted)]" />}
        </div>
        {users.length === 0 ? (
          <div className="p-8 text-center text-xs text-[var(--dn-muted)]">
            {loading ? 'Loading users from Cloud Firestore...' : 'No user documents stored yet.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--dn-border)] dn-surface-2 text-[11px] text-[var(--dn-muted)]">
                  <th className="py-2.5 px-4">User</th>
                  <th className="py-2.5 px-4">Email</th>
                  <th className="py-2.5 px-4">Plan</th>
                  <th className="py-2.5 px-4 text-right">APK Credits</th>
                  <th className="py-2.5 px-4">Joined</th>
                  <th className="py-2.5 px-4 text-right">Owner Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--dn-border)]">
                {users.map((u) => (
                  <tr key={u.uid} className="hover:bg-white/[0.02]">
                    <td className="py-2.5 px-4 font-medium text-[var(--dn-text)]">{u.name}</td>
                    <td className="py-2.5 px-4 font-mono text-[var(--dn-muted)]">{u.email}</td>
                    <td className="py-2.5 px-4">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold font-mono ${
                          u.plan === 'PRO'
                            ? 'dn-premium-pill text-white'
                            : 'dn-surface-2 border text-[var(--dn-muted)]'
                        }`}
                      >
                        {u.plan}
                        {u.plan === 'PRO' && u.proPlanTier !== 'none' ? ` · ${u.proPlanTier}` : ''}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[var(--dn-text)]">
                      {u.plan === 'PRO' ? '∞' : u.apkBuildsRemaining}
                    </td>
                    <td className="py-2.5 px-4 text-[var(--dn-muted)]">
                      {new Date(u.createdAtMs).toLocaleDateString()}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        disabled={busyUid === u.uid}
                        onClick={() => handleTogglePlan(u)}
                        className="px-2.5 py-1 rounded dn-surface-2 border font-medium text-[var(--dn-text)] hover:opacity-90 disabled:opacity-50"
                      >
                        {busyUid === u.uid
                          ? 'Saving...'
                          : u.plan === 'PRO'
                          ? 'Set FREE'
                          : 'Grant PRO'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Razorpay Payments Ledger */}
      <div className="rounded-xl dn-glass border overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--dn-border)] flex items-center gap-2">
          <Receipt className="w-4 h-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-[var(--dn-text)]">
            Razorpay Payments Ledger ({payments.length})
          </h2>
        </div>
        {payments.length === 0 ? (
          <div className="p-8 text-center text-xs text-[var(--dn-muted)]">
            No Razorpay transactions logged in Firestore yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--dn-border)] dn-surface-2 text-[11px] text-[var(--dn-muted)]">
                  <th className="py-2.5 px-4">Razorpay Payment ID</th>
                  <th className="py-2.5 px-4">Subscriber</th>
                  <th className="py-2.5 px-4">Tier</th>
                  <th className="py-2.5 px-4 text-right">Amount</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--dn-border)]">
                {payments.map((p) => (
                  <tr key={p.paymentId} className="hover:bg-white/[0.02]">
                    <td className="py-2.5 px-4 font-mono text-[var(--dn-text)]">
                      {p.razorpayPaymentId}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-[var(--dn-text)]">{p.userName}</div>
                      <div className="text-[11px] text-[var(--dn-muted)] font-mono">
                        {p.userEmail}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 capitalize text-[var(--dn-text)]">{p.tier}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-400 font-semibold">
                      ₹{p.amountInr}
                    </td>
                    <td className="py-2.5 px-4">
                      <span className="px-2 py-0.5 rounded bg-emerald-950/40 border border-emerald-700/40 text-emerald-300 font-mono text-[10px]">
                        {p.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right text-[var(--dn-muted)]">
                      {new Date(p.createdAtMs).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
