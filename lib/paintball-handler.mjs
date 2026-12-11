// Multiplayer paintball API. Kept separate from Netlify so it can run against a fake store locally.
//
// Storage layout (one Netlify Blobs store):
//   ROOM/meta                         room state: host, round number, seed, start time
//   ROOM/p/ID~NAME~COLOR              one key per player (empty value; data lives in the key)
//   ROOM/rN/c/TARGET                  claim: first write wins, value = player id
//   ROOM/rN/s/TARGET~ID~PTS~IX~IY     score record written by the claim winner
//
// Every client builds the same pop-up schedule from the round's seed, so the server only
// has to decide who hit each target first and keep the scores.
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

export const ROUND_MS = 120_000;
const COUNTDOWN_MS = 5_000;
const MAX_PLAYERS = 8;
const CODE_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });

const b64 = s => Buffer.from(s, 'utf8').toString('base64url');
const unb64 = s => Buffer.from(s, 'base64url').toString('utf8');
const cleanName = n => String(n || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16) || 'Player';
const validCode = c => typeof c === 'string' && /^[A-Z]{4}$/.test(c);
const id = () => randomBytes(6).toString('base64url').replace(/[-_~]/g, 'x');
const sameSecret = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

async function players(store, code) {
  const { blobs } = await store.list({ prefix: `${code}/p/` });
  return blobs.map(({ key }) => {
    const [pid, name, color] = key.slice(code.length + 3).split('~');
    return { id: pid, name: unb64(name), color: Number(color) };
  });
}

async function addPlayer(store, code, name) {
  const list = await players(store, code);
  if (list.length >= MAX_PLAYERS) return null;
  const used = new Set(list.map(p => p.color));
  let color = 0;
  while (used.has(color)) color++;
  const pid = id();
  await store.set(`${code}/p/${pid}~${b64(name)}~${color}`, '');
  return { id: pid, name, color };
}

export function createPaintballHandler({ getStore, now = () => Date.now() }) {
  return async function handler(req) {
    const store = getStore();
    const url = new URL(req.url);

    // GET /api/pb?room=CODE  -> everything a client needs to draw the room
    if (req.method === 'GET') {
      const code = (url.searchParams.get('room') || '').toUpperCase();
      if (!validCode(code)) return json(400, { error: 'Bad room code.' });
      const meta = await store.get(`${code}/meta`, { type: 'json' });
      if (!meta) return json(404, { error: 'Room not found.' });
      const [plist, scores] = await Promise.all([
        players(store, code),
        meta.round ? store.list({ prefix: `${code}/r${meta.round}/s/` }) : { blobs: [] },
      ]);
      const hits = scores.blobs.map(({ key }) => {
        const [tid, pid, pts, ix, iy] = key.split('/').pop().split('~');
        return { tid: Number(tid), pid, pts: Number(pts), ix: Number(ix), iy: Number(iy) };
      });
      const { hostKey, ...pub } = meta;
      return json(200, { now: now(), roundMs: ROUND_MS, meta: pub, players: plist, hits });
    }

    if (req.method !== 'POST') return json(405, { error: 'Method not allowed.' });
    let body;
    try { body = await req.json(); } catch { return json(400, { error: 'Invalid JSON.' }); }
    const action = body?.action;

    if (action === 'create') {
      const name = cleanName(body.name);
      for (let i = 0; i < 10; i++) {
        const code = Array.from({ length: 4 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');
        const hostKey = randomBytes(16).toString('hex');
        const meta = { code, hostId: null, hostKey, round: 0, seed: 0, startAt: 0, createdAt: now() };
        const res = await store.setJSON(`${code}/meta`, meta, { onlyIfNew: true });
        if (res && res.modified === false) continue;            // code taken, try another
        const me = await addPlayer(store, code, name);
        meta.hostId = me.id;
        await store.setJSON(`${code}/meta`, meta);
        return json(201, { room: code, player: me, hostKey });
      }
      return json(503, { error: 'Could not create a room, try again.' });
    }

    const code = String(body.room || '').toUpperCase();
    if (!validCode(code)) return json(400, { error: 'Bad room code.' });
    const meta = await store.get(`${code}/meta`, { type: 'json' });
    if (!meta) return json(404, { error: 'Room not found.' });

    if (action === 'join') {
      const me = await addPlayer(store, code, cleanName(body.name));
      if (!me) return json(409, { error: 'Room is full (8 players).' });
      return json(201, { room: code, player: me });
    }

    if (action === 'leave') {
      const pid = String(body.player || '');
      const { blobs } = await store.list({ prefix: `${code}/p/${pid}~` });
      await Promise.all(blobs.map(({ key }) => store.delete(key)));
      return json(200, { ok: true });
    }

    if (action === 'start') {
      if (!sameSecret(body.hostKey, meta.hostKey)) return json(403, { error: 'Only the host can start.' });
      if (meta.round && now() < meta.startAt + ROUND_MS) return json(409, { error: 'A round is already running.' });
      meta.round += 1;
      meta.seed = randomInt(1, 2 ** 31 - 1);
      meta.startAt = now() + COUNTDOWN_MS;
      await store.setJSON(`${code}/meta`, meta);
      const { hostKey, ...pub } = meta;
      return json(200, { now: now(), meta: pub });
    }

    if (action === 'hit') {
      const pid = String(body.player || '');
      const tid = Number(body.target);
      const pts = Number(body.pts) === 150 ? 150 : 100;
      const ix = Math.round(Number(body.ix) || 0), iy = Math.round(Number(body.iy) || 0);
      if (!/^[A-Za-z0-9]{1,12}$/.test(pid) || !Number.isInteger(tid) || tid < 0 || tid > 10_000) {
        return json(400, { error: 'Bad hit.' });
      }
      if (Number(body.round) !== meta.round) return json(409, { error: 'Round is over.' });
      const t = now();
      if (t < meta.startAt - 1000 || t > meta.startAt + ROUND_MS + 1500) return json(409, { error: 'Round is not running.' });
      const res = await store.set(`${code}/r${meta.round}/c/${tid}`, pid, { onlyIfNew: true });
      if (res && res.modified === false) {
        const by = await store.get(`${code}/r${meta.round}/c/${tid}`);
        return json(200, { won: by === pid, by });
      }
      await store.set(`${code}/r${meta.round}/s/${tid}~${pid}~${pts}~${ix}~${iy}`, '');
      return json(200, { won: true, by: pid });
    }

    return json(400, { error: 'Unknown action.' });
  };
}
