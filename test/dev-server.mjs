// Local server: serves public/ plus the /api/files, /api/scores and /api/race-times APIs with in-memory stores.
// Usage: APP_PASSWORD=secret node test/dev-server.mjs   (then open http://localhost:8888)
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHandler } from '../lib/files-handler.mjs';
import { createScoresHandler } from '../lib/scores-handler.mjs';
import { createFakeStore } from './fake-store.mjs';

const files = createHandler({ getStore: () => filesStore, getPassword: () => process.env.APP_PASSWORD });
const scores = createScoresHandler({ getStore: () => scoresStore });
const raceTimes = createScoresHandler({ getStore: () => raceStore, minScore: 10000, maxScore: 3600000, ascending: true });
const filesStore = createFakeStore();
const scoresStore = createFakeStore();
const raceStore = createFakeStore();
const port = Number(process.env.PORT || 8888);
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', svg: 'image/svg+xml' };

async function toRequest(req, url) {
  const chunks = []; for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  return new Request(url, { method: req.method, headers: req.headers, body });
}

async function send(res, r) {
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(Buffer.from(await r.arrayBuffer()));
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  let m = url.pathname.match(/^\/api\/files(?:\/([^/]+))?\/?$/);
  if (m) return send(res, await files(await toRequest(req, url), m[1] && decodeURIComponent(m[1])));
  m = url.pathname.match(/^\/api\/scores(?:\/([^/]+)\/([^/]+))?\/?$/);
  if (m) return send(res, await scores(await toRequest(req, url), m[1], m[2]));
  m = url.pathname.match(/^\/api\/race-times(?:\/([^/]+)\/([^/]+))?\/?$/);
  if (m) return send(res, await raceTimes(await toRequest(req, url), m[1], m[2]));

  const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  if (!/^[\w.-]+(\/[\w.-]+)?$/.test(name) || name.includes('..')) { res.writeHead(404); return res.end(); }
  try {
    const data = await readFile(new URL(`../public/${name}`, import.meta.url));
    res.writeHead(200, { 'content-type': types[name.split('.').pop()] || 'application/octet-stream' });
    res.end(data);
  } catch { res.writeHead(404); res.end(); }
}).listen(port, () => console.log(`http://localhost:${port}`));
