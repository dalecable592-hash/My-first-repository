// Online payment through Stripe Checkout. Without STRIPE_SECRET_KEY, online payment is
// switched off and customers can only choose "pay at the shop".
export function createPayments(env = {}) {
  const key = env.STRIPE_SECRET_KEY;
  if (!key) return { enabled: false };

  async function stripe(method, path, params) {
    const res = await fetch(`https://api.stripe.com/v1/${path}`, {
      method,
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/x-www-form-urlencoded' },
      body: params ? new URLSearchParams(params) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error?.message || `Stripe HTTP ${res.status}`);
    return data;
  }

  return {
    enabled: true,
    async createCheckout({ bookingId, token, description, amount, currency, successUrl, cancelUrl, expiresAt }) {
      const s = await stripe('POST', 'checkout/sessions', {
        mode: 'payment',
        client_reference_id: bookingId,
        'metadata[bookingId]': bookingId,
        'metadata[token]': token,
        'line_items[0][quantity]': '1',
        'line_items[0][price_data][currency]': currency,
        'line_items[0][price_data][unit_amount]': String(amount),
        'line_items[0][price_data][product_data][name]': description,
        success_url: successUrl,
        cancel_url: cancelUrl,
        expires_at: String(expiresAt),
      });
      return { id: s.id, url: s.url };
    },
    async isPaid(sessionId, bookingId) {
      const s = await stripe('GET', `checkout/sessions/${encodeURIComponent(sessionId)}`);
      return s.payment_status === 'paid' && s.client_reference_id === bookingId;
    },
  };
}
