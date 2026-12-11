// In-memory stand-in for a Netlify Blobs store, for local testing.
export function createFakeStore() {
  const m = new Map();
  const write = (k, data, { metadata, onlyIfNew } = {}) => {
    if (onlyIfNew && m.has(k)) return { modified: false };
    m.set(k, { data, metadata });
    return { modified: true };
  };
  return {
    async list({ prefix = '' } = {}) {
      return { blobs: [...m.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key, etag: '' })), directories: [] };
    },
    async get(k, { type } = {}) {
      if (!m.has(k)) return null;
      const d = m.get(k).data;
      return type === 'json' ? JSON.parse(d) : d;
    },
    async getMetadata(k) { return m.has(k) ? { etag: '', metadata: m.get(k).metadata } : null; },
    async getWithMetadata(k) { return m.has(k) ? { data: m.get(k).data, metadata: m.get(k).metadata } : null; },
    async set(k, data, opts) { return write(k, data, opts); },
    async setJSON(k, data, opts) { return write(k, JSON.stringify(data), opts); },
    async delete(k) { m.delete(k); },
  };
}
