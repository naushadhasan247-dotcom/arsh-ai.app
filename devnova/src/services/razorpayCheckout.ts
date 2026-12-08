export interface RazorpaySuccessResult {
  razorpayPaymentId: string;
  razorpayOrderId: string;
  amountInr: number;
  tier: 'monthly' | 'yearly';
}

interface RazorpayHandlerResponse {
  razorpay_payment_id: string;
  razorpay_order_id?: string;
  razorpay_signature?: string;
}

interface RazorpayInstance {
  open: () => void;
  on: (event: string, cb: (res: { error?: { description?: string } }) => void) => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
  }
}

let scriptPromise: Promise<void> | null = null;

export function loadRazorpayCheckoutScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Razorpay requires a browser window.'));
  }
  if (window.Razorpay) return Promise.resolve();
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => reject(new Error('Failed to load Razorpay Checkout SDK.')),
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error('Unable to load Razorpay Checkout script. Check network connectivity.'));
    };
    document.head.appendChild(script);
  });

  return scriptPromise;
}

export async function launchRazorpayProCheckout(params: {
  keyId: string;
  tier: 'monthly' | 'yearly';
  userName: string;
  userEmail: string;
}): Promise<RazorpaySuccessResult> {
  const keyId = params.keyId.trim();
  if (!keyId) {
    throw new Error('Add your Razorpay Key ID (rzp_test_... or rzp_live_...) in Secrets first.');
  }

  await loadRazorpayCheckoutScript();
  if (!window.Razorpay) {
    throw new Error('Razorpay Checkout SDK did not initialize.');
  }

  const orderResp = await fetch('/api/razorpay/create-order', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tier: params.tier, razorpayKeyId: keyId }),
  });
  const orderData = (await orderResp.json()) as {
    orderId?: string | null;
    amountInr?: number;
    amountPaise?: number;
    error?: string;
  };
  if (!orderResp.ok) {
    throw new Error(orderData.error || 'Failed to prepare Razorpay checkout order.');
  }

  const amountInr = orderData.amountInr || (params.tier === 'yearly' ? 999 : 299);
  const amountPaise = orderData.amountPaise || amountInr * 100;

  return new Promise<RazorpaySuccessResult>((resolve, reject) => {
    const RazorpayCtor = window.Razorpay!;
    const rzp = new RazorpayCtor({
      key: keyId,
      amount: amountPaise,
      currency: 'INR',
      name: 'DevNova AI',
      description:
        params.tier === 'yearly'
          ? 'DevNova AI Pro Yearly Plan (₹999/yr)'
          : 'DevNova AI Pro Monthly Plan (₹299/mo)',
      ...(orderData.orderId ? { order_id: orderData.orderId } : {}),
      prefill: {
        name: params.userName,
        email: params.userEmail,
      },
      theme: {
        color: '#8B5CF6',
      },
      modal: {
        ondismiss: () => reject(new Error('Checkout dismissed before payment completion.')),
      },
      handler: async (resp: RazorpayHandlerResponse) => {
        try {
          const verifyResp = await fetch('/api/razorpay/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              razorpay_payment_id: resp.razorpay_payment_id,
              razorpay_order_id: resp.razorpay_order_id || orderData.orderId || '',
              razorpay_signature: resp.razorpay_signature || '',
              tier: params.tier,
            }),
          });
          const verifyJson = (await verifyResp.json()) as {
            verified?: boolean;
            amountInr?: number;
            razorpayPaymentId?: string;
            error?: string;
          };
          if (!verifyResp.ok || !verifyJson.verified) {
            reject(new Error(verifyJson.error || 'Payment verification failed.'));
            return;
          }
          resolve({
            razorpayPaymentId: verifyJson.razorpayPaymentId || resp.razorpay_payment_id,
            razorpayOrderId: resp.razorpay_order_id || orderData.orderId || '',
            amountInr: verifyJson.amountInr || amountInr,
            tier: params.tier,
          });
        } catch (err) {
          reject(err instanceof Error ? err : new Error('Payment verification failed.'));
        }
      },
    });

    rzp.on('payment.failed', (failure) => {
      reject(
        new Error(failure?.error?.description || 'Razorpay payment failed. Please try again.')
      );
    });

    rzp.open();
  });
}
