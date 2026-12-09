// Shared leaderboard API for the games, kept separate from Netlify so it can be tested.
// No password: anyone playing a game can read its board and post a score.
// Options let a board rank by lowest score first (race times) and set the allowed score range.
import { randomUUID } from 'node:crypto';

const MAX_AVATAR_CHARS = 60000;   // small JPEG thumbnail as a data URL
const KEEP = 200;                 // entries kept in the store; the worst are pruned
const TOP = 25;                   // entries returned to the page
const ID_RE = /^\d{13}-[0-9a-f]{8}$/;

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });

const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);

async function allEntries(store, ascending) {
  const { blobs } = await store.list();
  const items = await Promise.all(
    blobs.map(async ({ key }) => {
      const meta = await store.getMetadata(key);
      return meta ? { id: key, ...meta.metadata } : null;
    }),
  );
  return items
    .filter(Boolean)
    .sort((a, b) => (ascending ? a.score - b.score : b.score - a.score) || (a.at || '').localeCompare(b.at || ''));
}

// Defaults suit DAX or Die: 60 questions x at most ~300 points each, plus slack.
export function createScoresHandler({ getStore, minScore = 0, maxScore = 20000, ascending = false }) {
  return async function handler(req, id, part) {
    const store = getStore();

    // GET /api/scores -> top of the board
    if (req.method === 'GET' && !id) {
      const entries = await allEntries(store, ascending);
      return json(200, { scores: entries.slice(0, TOP) });
    }

    // GET /api/scores/:id/avatar -> the player's face thumbnail
    if (req.method === 'GET' && id && part === 'avatar') {
      if (!ID_RE.test(id)) return json(404, { error: 'Not found.' });
      const result = await store.getWithMetadata(id);
      const m = typeof result?.data === 'string' && result.data.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
      if (!m) return json(404, { error: 'No avatar.' });
      return new Response(Buffer.from(m[1], 'base64'), {
        status: 200,
        headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=86400' },
      });
    }

    // POST /api/scores {name, score, correct, death, avatar?}
    if (req.method === 'POST' && !id) {
      let body;
      try { body = await req.json(); } catch { return json(400, { error: 'Invalid JSON.' }); }
      const name = clean(body?.name, 24);
      const score = Number(body?.score);
      const correct = Number(body?.correct ?? 0);
      const death = clean(body?.death, 200);
      const avatar = typeof body?.avatar === 'string' ? body.avatar : '';
      if (!name) return json(400, { error: 'name is required.' });
      if (!Number.isInteger(score) || score < minScore || score > maxScore) return json(400, { error: 'Invalid score.' });
      if (!Number.isInteger(correct) || correct < 0 || correct > 100) return json(400, { error: 'Invalid correct count.' });
      const hasAvatar = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(avatar) && avatar.length <= MAX_AVATAR_CHARS;

      const at = new Date().toISOString();
      const key = `${Date.now()}-${randomUUID().slice(0, 8)}`;
      const metadata = { name, score, correct, death, at, avatar: hasAvatar };
      await store.set(key, hasAvatar ? avatar : '', { metadata });

      const entries = await allEntries(store, ascending);
      const rank = entries.findIndex(e => e.id === key) + 1;
      await Promise.all(entries.slice(KEEP).map(e => store.delete(e.id)));
      return json(201, { id: key, rank, ...metadata });
    }

    return json(405, { error: 'Method not allowed.' });
  };
}
