// Local server: serves public/, the /api/files API and the /api/pb game API with in-memory stores.
// Usage: APP_PASSWORD=secret node test/dev-server.mjs   (then open http://localhost:8888)
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createHandler } from '../lib/files-handler.mjs';
import { createPaintballHandler } from '../lib/paintball-handler.mjs';
import { createFpsSignalHandler } from '../lib/fps-signal.mjs';
import { createFakeStore } from './fake-store.mjs';

const fake = createFakeStore();
const handler = createHandler({ getStore: () => fake, getPassword: () => process.env.APP_PASSWORD });
const pbStore = createFakeStore();
const pb = createPaintballHandler({ getStore: () => pbStore });
const fpsStore = createFakeStore();
const fps = createFpsSignalHandler({ getStore: () => fpsStore });
const port = Number(process.env.PORT || 8888);
const root = fileURLToPath(new URL('../public/', import.meta.url));
const types = { '.html': 'text/html', '.png': 'image/png', '.js': 'text/javascript', '.css': 'text/css' };

async function toRequest(req, url) {
  const chunks = []; for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  return new Request(url, { method: req.method, headers: req.headers, body });
}
async function send(res, r) { res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(await r.text()); }

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  const m = url.pathname.match(/^\/api\/files(?:\/([^/]+))?\/?$/);
  if (m) return send(res, await handler(await toRequest(req, url), m[1] && decodeURIComponent(m[1])));
  if (url.pathname === '/api/pb') return send(res, await pb(await toRequest(req, url)));
  if (url.pathname === '/api/fps') return send(res, await fps(await toRequest(req, url)));
  try {
    let file = path.join(root, decodeURIComponent(url.pathname));
    if (!file.startsWith(root)) throw new Error('outside public');
    if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html');
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' }); res.end(data);
  } catch { res.writeHead(404); res.end('Not found'); }
}).listen(port, () => console.log(`http://localhost:${port}`));
