// Shared logic for the team wheel API. Kept separate from the Netlify
// wrapper so it can run against an in-memory store in tests.

// Names that always land on a set team (lower case; first name also matches).
export const FIXED = {
  taahir: 'T1', tahir: 'T1', taabir: 'T1', rodney: 'T1', chris: 'T1',
  dale: 'T2', shade: 'T2',
};

export const keyOf = (n) => String(n).trim().toLowerCase().replace(/\s+/g, ' ');
const blobKey = (k) => k.replace(/[^a-z0-9_-]/g, '_').slice(0, 120) || '_';

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });

async function allPlayers(store) {
  const { blobs } = await store.list();
  const out = [];
  for (const b of blobs) {
    const p = await store.get(b.key, { type: 'json' });
    if (p && p.name && (p.team === 'T1' || p.team === 'T2')) out.push(p);
  }
  return out.sort((a, b) => (a.at || 0) - (b.at || 0));
}

export function chooseTeam(key, players, rand = Math.random) {
  const first = key.split(' ')[0];
  if (FIXED[key]) return FIXED[key];
  if (FIXED[first]) return FIXED[first];
  const n1 = players.filter((p) => p.team === 'T1').length;
  const n2 = players.length - n1;
  if (n1 < n2) return 'T1';
  if (n2 < n1) return 'T2';
  return rand() < 0.5 ? 'T1' : 'T2';
}

export function createHandler({ getStore, getAdminPassword }) {
  return async (req) => {
    const store = getStore();

    if (req.method === 'GET') {
      return json(200, { players: await allPlayers(store) });
    }

    if (req.method === 'POST') {
      let body;
      try { body = await req.json(); } catch { return json(400, { error: 'Bad request' }); }
      const name = String(body?.name ?? '').trim().replace(/\s+/g, ' ').slice(0, 30);
      if (!name) return json(400, { error: 'Type your name first.' });
      const key = keyOf(name);
      const id = blobKey(key);

      const existing = await store.get(id, { type: 'json' });
      if (existing) return json(409, { error: 'already_spun', player: existing });

      const team = chooseTeam(key, await allPlayers(store));
      const player = { name, team, at: Date.now() };
      const res = await store.setJSON(id, player, { onlyIfNew: true });
      if (res && res.modified === false) {
        return json(409, { error: 'already_spun', player: await store.get(id, { type: 'json' }) });
      }
      return json(200, { player });
    }

    if (req.method === 'DELETE') {
      const expected = getAdminPassword();
      if (!expected) return json(503, { error: 'Set ADMIN_PASSWORD in Netlify to enable reset.' });
      if (req.headers.get('x-admin-password') !== expected) return json(401, { error: 'Wrong password.' });
      const { blobs } = await store.list();
      for (const b of blobs) await store.delete(b.key);
      return json(200, { ok: true });
    }

    return json(405, { error: 'Method not allowed' });
  };
}
