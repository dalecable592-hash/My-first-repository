// In-memory stand-in for a Netlify Blobs store (the parts this app uses).
export function createFakeStore() {
  const m = new Map();
  let n = 0;
  const read = (e, type) => (type === 'json' ? JSON.parse(e.data) : e.data);
  return {
    async get(k, { type } = {}) { return m.has(k) ? read(m.get(k), type) : null; },
    async getWithMetadata(k, { type } = {}) {
      return m.has(k) ? { data: read(m.get(k), type), etag: m.get(k).etag, metadata: {} } : null;
    },
    async setJSON(k, v, o = {}) {
      const cur = m.get(k);
      if (o.onlyIfNew && cur) return { modified: false };
      if (o.onlyIfMatch && (!cur || cur.etag !== o.onlyIfMatch)) return { modified: false };
      const etag = `"${++n}"`;
      m.set(k, { data: JSON.stringify(v), etag });
      return { modified: true, etag };
    },
    async list({ prefix = '' } = {}) {
      const keys = [...m.keys()].filter(k => k.startsWith(prefix)).sort();
      return { blobs: keys.map(key => ({ key, etag: m.get(key).etag })), directories: [] };
    },
    async delete(k) { m.delete(k); },
  };
}

// Payments that "succeed" straight away: checkout redirects to the success URL.
export function createFakePayments() {
  return {
    enabled: true,
    async createCheckout({ bookingId, successUrl }) {
      const id = `fake_${bookingId}`;
      return { id, url: successUrl.replace('{CHECKOUT_SESSION_ID}', id) };
    },
    async isPaid(sessionId, bookingId) { return sessionId === `fake_${bookingId}`; },
  };
}
