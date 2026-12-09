// Local server: serves public/ and the /api routes with an in-memory store.
//   npm run dev            → http://localhost:8888  (admin: /admin.html, password "admin")
// Online payment is simulated unless STRIPE_SECRET_KEY is set; WhatsApp messages are
// printed here unless the TWILIO_* variables are set.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { createApp } from '../lib/app.mjs';
import { loadConfig } from '../lib/config.mjs';
import { createMessenger } from '../lib/messenger.mjs';
import { createPayments } from '../lib/payments.mjs';
import { createFakeStore, createFakePayments } from './fake-store.mjs';

const port = Number(process.env.PORT || 8888);
const env = { ADMIN_PASSWORD: 'admin', ...process.env, URL: `http://localhost:${port}` };
const store = createFakeStore();
await store.setJSON('barbers', [
  { id: 'b1', name: 'Mike', whatsapp: '+15550000001', active: true },
  { id: 'b2', name: 'Tunde', whatsapp: '+15550000002', active: true },
]);
const app = createApp({
  store,
  messenger: createMessenger(env),
  payments: env.STRIPE_SECRET_KEY ? createPayments(env) : createFakePayments(),
  config: loadConfig(env),
});

const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  if (url.pathname.startsWith('/api/')) {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const r = await app.handle(new Request(url, { method: req.method, headers: req.headers, body }));
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(await r.text()); return;
  }
  if (url.pathname === '/run-jobs') { // handy for trying the scheduled jobs locally
    const today = new Date().toISOString().slice(0, 10);
    const out = { schedules: await app.jobs.sendDailySchedules(today), reminders: await app.jobs.sendReminders(today) };
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(out)); return;
  }
  const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  if (!/^[\w.-]+$/.test(file)) { res.writeHead(404); res.end(); return; }
  try {
    const data = await readFile(new URL(`../public/${file}`, import.meta.url));
    res.writeHead(200, { 'content-type': types[file.slice(file.lastIndexOf('.'))] || 'application/octet-stream' });
    res.end(data);
  } catch { res.writeHead(404); res.end('Not found'); }
}).listen(port, () => console.log(`Booking page: http://localhost:${port}\nAdmin page:   http://localhost:${port}/admin.html (password: ${env.ADMIN_PASSWORD})`));
