// Matchmaking for the first-person paintball game.
//
// The game itself runs peer-to-peer (WebRTC data channels between each player and the host's browser).
// This API only passes the connection offers/answers between browsers:
//   ROOM/meta          { hostKey, createdAt }
//   ROOM/offer/PID     { sdp, at }   written by a joining player
//   ROOM/answer/PID    { sdp }       written by the host
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

const CODE_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';
const MAX_SDP = 20_000;

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
const validCode = c => typeof c === 'string' && /^[A-Z]{4}$/.test(c);
const validPid = p => typeof p === 'string' && /^[A-Za-z0-9]{6,16}$/.test(p);
const sameSecret = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
const newId = () => randomBytes(9).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, 10).padEnd(10, 'x');

export function createFpsSignalHandler({ getStore, now = () => Date.now() }) {
  return async function handler(req) {
    const store = getStore();
    const url = new URL(req.url);

    if (req.method === 'GET') {
      const code = (url.searchParams.get('room') || '').toUpperCase();
      if (!validCode(code)) return json(400, { error: 'Bad room code.' });
      const meta = await store.get(`${code}/meta`, { type: 'json' });
      if (!meta) return json(404, { error: 'Room not found.' });

      // joining player waits for the host's answer
      const pid = url.searchParams.get('answer');
      if (pid) {
        if (!validPid(pid)) return json(400, { error: 'Bad player id.' });
        const ans = await store.get(`${code}/answer/${pid}`, { type: 'json' });
        return json(200, { answer: ans ? ans.sdp : null });
      }

      // host collects pending offers
      if (url.searchParams.has('offers')) {
        if (!sameSecret(req.headers.get('x-host-key'), meta.hostKey)) return json(403, { error: 'Host only.' });
        const { blobs } = await store.list({ prefix: `${code}/offer/` });
        const offers = (await Promise.all(blobs.map(async ({ key }) => {
          const o = await store.get(key, { type: 'json' });
          return o && now() - o.at < 60_000 ? { pid: key.split('/').pop(), sdp: o.sdp } : null;
        }))).filter(Boolean);
        return json(200, { offers });
      }
      return json(200, { ok: true });
    }

    if (req.method !== 'POST') return json(405, { error: 'Method not allowed.' });
    let body;
    try { body = await req.json(); } catch { return json(400, { error: 'Invalid JSON.' }); }

    if (body?.action === 'create') {
      for (let i = 0; i < 10; i++) {
        const code = Array.from({ length: 4 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');
        const hostKey = randomBytes(16).toString('hex');
        const res = await store.setJSON(`${code}/meta`, { hostKey, createdAt: now() }, { onlyIfNew: true });
        if (res && res.modified === false) continue;
        return json(201, { room: code, hostKey, player: newId() });
      }
      return json(503, { error: 'Could not create a room, try again.' });
    }

    const code = String(body?.room || '').toUpperCase();
    if (!validCode(code)) return json(400, { error: 'Bad room code.' });
    const meta = await store.get(`${code}/meta`, { type: 'json' });
    if (!meta) return json(404, { error: 'Room not found.' });

    if (body.action === 'offer') {
      const sdp = String(body.sdp || '');
      if (!sdp || sdp.length > MAX_SDP) return json(400, { error: 'Bad offer.' });
      const pid = newId();
      await store.setJSON(`${code}/offer/${pid}`, { sdp, at: now() });
      return json(201, { player: pid });
    }

    if (body.action === 'answer') {
      if (!sameSecret(body.hostKey, meta.hostKey)) return json(403, { error: 'Host only.' });
      const pid = String(body.player || ''), sdp = String(body.sdp || '');
      if (!validPid(pid) || !sdp || sdp.length > MAX_SDP) return json(400, { error: 'Bad answer.' });
      await store.setJSON(`${code}/answer/${pid}`, { sdp });
      await store.delete(`${code}/offer/${pid}`);
      return json(200, { ok: true });
    }

    return json(400, { error: 'Unknown action.' });
  };
}
