// In-memory stand-in for a Netlify Blobs store, for local testing.
export function createFakeStore() {
  const m = new Map();
  return {
    async list() { return { blobs: [...m.keys()].map((key) => ({ key, etag: '' })), directories: [] }; },
    async get(k, { type } = {}) { if (!m.has(k)) return null; const v = m.get(k); return type === 'json' ? JSON.parse(v) : v; },
    async setJSON(k, data, { onlyIfNew } = {}) {
      if (onlyIfNew && m.has(k)) return { modified: false };
      m.set(k, JSON.stringify(data)); return { modified: true };
    },
    async delete(k) { m.delete(k); },
  };
}
