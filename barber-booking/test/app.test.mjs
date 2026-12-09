import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createApp, normalizePhone } from '../lib/app.mjs';
import { loadConfig } from '../lib/config.mjs';
import { createFakeStore, createFakePayments } from './fake-store.mjs';

// Wednesday 9 Dec 2026, 08:00 UTC. Shop is open Mon–Sat, 09:00–18:00, 30-minute slots.
function setup({ payments = createFakePayments(), env = {}, mode } = {}) {
  const clock = { t: Date.parse('2026-12-09T08:00:00Z') };
  const store = createFakeStore();
  const sent = [];
  const messenger = { mode, async send(to, body) { sent.push({ to, body }); return { ok: true, status: 'sent' }; } };
  const config = loadConfig({ ADMIN_PASSWORD: 'pw', STRIPE_WEBHOOK_SECRET: 'whsec_test', SITE_URL: 'https://shop.example', ...env });
  const app = createApp({ store, messenger, payments, config, now: () => new Date(clock.t) });
  const call = async (method, path, body, headers = {}) => {
    const r = await app.handle(new Request(`https://shop.example/api${path}`, {
      method, headers: { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    }));
    return { status: r.status, body: await r.json() };
  };
  const admin = (method, path, body) => call(method, `/admin${path}`, body, { 'x-admin-password': 'pw' });
  return { app, store, sent, clock, call, admin };
}

async function withBarber(ctx) {
  const { body } = await ctx.admin('POST', '/barbers', { name: 'Mike', whatsapp: '+234 801 111 2222' });
  return body;
}

const book = (ctx, barberId, extra = {}) => ctx.call('POST', '/bookings', {
  barberId, date: '2026-12-10', time: '10:00', name: 'Ada', phone: '+2348030000000', pay: 'shop', ...extra,
});

test('phone numbers are normalized', () => {
  assert.equal(normalizePhone('+234 803 000 0000'), '+2348030000000');
  assert.equal(normalizePhone('00447700900123'), '+447700900123');
  assert.equal(normalizePhone('0803 000 0000', '234'), '+2348030000000');
  assert.equal(normalizePhone('0803 000 0000'), null);
  assert.equal(normalizePhone('hello'), null);
});

test('shop info lists active barbers and skips closed days', async () => {
  const ctx = setup();
  const mike = await withBarber(ctx);
  const off = (await ctx.admin('POST', '/barbers', { name: 'Off' })).body;
  await ctx.admin('PUT', `/barbers/${off.id}`, { active: false });
  const { body } = await ctx.call('GET', '/shop');
  assert.deepEqual(body.barbers, [{ id: mike.id, name: 'Mike' }]);
  assert.equal(body.dates[0], '2026-12-09');
  assert.ok(!body.dates.includes('2026-12-13'), 'Sunday is closed');
  assert.equal(body.price, '$15.00');
});

test('pay-at-shop booking confirms, messages the barber and customer, and takes the slot', async () => {
  const ctx = setup();
  const mike = await withBarber(ctx);
  const r = await book(ctx, mike.id);
  assert.equal(r.status, 201);
  assert.equal(r.body.status, 'confirmed');

  const toBarber = ctx.sent.find(m => m.to === '+2348011112222');
  assert.match(toBarber.body, /New booking/);
  assert.match(toBarber.body, /your schedule for Thu 10 Dec/);
  assert.match(toBarber.body, /10:00 — Ada/);
  assert.match(ctx.sent.find(m => m.to === '+2348030000000').body, /confirmed/);

  const { body } = await ctx.call('GET', `/slots?barber=${mike.id}&date=2026-12-10`);
  assert.equal(body.slots.find(s => s.time === '10:00').free, false);
  assert.equal(body.slots.find(s => s.time === '10:30').free, true);

  const again = await book(ctx, mike.id, { name: 'Bob', phone: '+2348039999999' });
  assert.equal(again.status, 409);
});

test('past times today and closed days cannot be booked', async () => {
  const ctx = setup();
  ctx.clock.t = Date.parse('2026-12-09T11:10:00Z');
  const mike = await withBarber(ctx);
  const { body } = await ctx.call('GET', `/slots?barber=${mike.id}&date=2026-12-09`);
  assert.equal(body.slots[0].time, '11:30');
  assert.equal((await book(ctx, mike.id, { date: '2026-12-09', time: '11:00' })).status, 400);
  assert.equal((await book(ctx, mike.id, { date: '2026-12-13' })).status, 400);
});

test('online payment holds the slot, then confirms on return from checkout', async () => {
  const ctx = setup();
  const mike = await withBarber(ctx);
  const r = await book(ctx, mike.id, { pay: 'online' });
  assert.equal(r.body.status, 'pending');
  assert.ok(r.body.checkoutUrl.startsWith('https://shop.example/?booking='));
  assert.equal(ctx.sent.length, 0, 'nothing sent before payment');
  assert.equal((await book(ctx, mike.id, { name: 'Bob' })).status, 409, 'slot is held');

  const sessionId = new URL(r.body.checkoutUrl).searchParams.get('session_id');
  const wrong = await ctx.call('POST', `/bookings/${r.body.id}/verify`, { token: 'nope', sessionId });
  assert.equal(wrong.status, 404);
  const v = await ctx.call('POST', `/bookings/${r.body.id}/verify`, { token: r.body.token, sessionId });
  assert.equal(v.body.status, 'confirmed');
  assert.equal(v.body.paid, true);
  assert.match(ctx.sent.find(m => m.to === '+2348011112222').body, /Paid online/);

  await ctx.call('POST', `/bookings/${r.body.id}/verify`, { token: r.body.token, sessionId });
  assert.equal(ctx.sent.length, 2, 'confirming twice sends nothing more');
});

test('leaving checkout releases the slot, and an abandoned hold expires', async () => {
  const ctx = setup();
  const mike = await withBarber(ctx);
  const a = await book(ctx, mike.id, { pay: 'online' });
  const c = await ctx.call('POST', `/bookings/${a.body.id}/cancel`, { token: a.body.token });
  assert.equal(c.body.status, 'cancelled');
  const b = await book(ctx, mike.id, { pay: 'online', name: 'Bob' });
  assert.equal(b.status, 201);

  ctx.clock.t += 41 * 60_000;
  assert.equal((await book(ctx, mike.id, { name: 'Cy' })).status, 201);
});

test('online payment is refused when Stripe is not configured', async () => {
  const ctx = setup({ payments: { enabled: false } });
  const mike = await withBarber(ctx);
  assert.equal((await ctx.call('GET', '/shop')).body.paymentsEnabled, false);
  assert.equal((await book(ctx, mike.id, { pay: 'online' })).status, 400);
});

test('Stripe webhook confirms a paid booking only with a valid signature', async () => {
  const ctx = setup();
  const mike = await withBarber(ctx);
  const r = await book(ctx, mike.id, { pay: 'online' });
  const payload = JSON.stringify({
    type: 'checkout.session.completed',
    data: { object: { id: 'cs_1', payment_status: 'paid', client_reference_id: r.body.id, metadata: { token: r.body.token } } },
  });
  const t = Math.floor(ctx.clock.t / 1000);
  const sig = createHmac('sha256', 'whsec_test').update(`${t}.${payload}`).digest('hex');

  assert.equal((await ctx.call('POST', '/stripe-webhook', payload, { 'stripe-signature': `t=${t},v1=bad` })).status, 400);
  assert.equal((await ctx.call('POST', '/stripe-webhook', payload, { 'stripe-signature': `t=${t},v1=${sig}` })).status, 200);
  const b = await ctx.call('GET', `/bookings/${r.body.id}?token=${r.body.token}`);
  assert.equal(b.body.status, 'confirmed');
  assert.equal(b.body.paid, true);
});

test('admin routes need the password; admin can cancel and the customer is told', async () => {
  const ctx = setup();
  assert.equal((await ctx.call('GET', '/admin/barbers')).status, 401);
  const mike = await withBarber(ctx);
  const r = await book(ctx, mike.id);
  const list = await ctx.admin('GET', '/bookings?date=2026-12-10');
  assert.equal(list.body.bookings.length, 1);
  await ctx.admin('POST', `/bookings/${r.body.id}/cancel`);
  assert.match(ctx.sent.at(-1).body, /cancelled/);
  assert.equal((await book(ctx, mike.id, { name: 'Bob' })).status, 201, 'slot is free again');
});

test('reminder goes out 3 weeks after a visit, once, and not if they booked again', async () => {
  const ctx = setup();
  const mike = await withBarber(ctx);
  await book(ctx, mike.id);                                                       // Ada, 10 Dec
  await book(ctx, mike.id, { name: 'Bob', phone: '+2348039999999', time: '11:00' }); // Bob, 10 Dec
  await book(ctx, mike.id, { name: 'Bob', phone: '+2348039999999', date: '2026-12-22' }); // Bob again
  await book(ctx, mike.id, { name: 'Cy', phone: '+2348037777777', time: '12:00', remind: false });
  ctx.sent.length = 0;

  ctx.clock.t = Date.parse('2026-12-31T10:00:00Z'); // 21 days after 10 Dec
  assert.equal(await ctx.app.jobs.sendReminders('2026-12-31'), 1);
  assert.equal(ctx.sent.length, 1);
  assert.equal(ctx.sent[0].to, '+2348030000000');
  assert.match(ctx.sent[0].body, /3 weeks since your last cut with Mike/);
  assert.match(ctx.sent[0].body, /https:\/\/shop\.example/);
  assert.equal(await ctx.app.jobs.sendReminders('2027-01-01'), 0, 'not sent twice');
});

test('hourly job sends barbers their schedule once, at the configured hour', async () => {
  const ctx = setup();
  const mike = await withBarber(ctx);
  await book(ctx, mike.id, { date: '2026-12-10', time: '15:00' });
  ctx.sent.length = 0;

  ctx.clock.t = Date.parse('2026-12-10T06:00:00Z');
  assert.deepEqual(await ctx.app.jobs.runHourly(), {});
  ctx.clock.t = Date.parse('2026-12-10T07:00:00Z');
  assert.deepEqual(await ctx.app.jobs.runHourly(), { schedule: 1 });
  assert.match(ctx.sent[0].body, /15:00 — Ada/);
  ctx.clock.t = Date.parse('2026-12-10T07:30:00Z');
  assert.deepEqual(await ctx.app.jobs.runHourly(), {}, 'only once a day');
});

test('bad settings fall back to safe defaults instead of crashing', () => {
  const c = loadConfig({ SHOP_TIMEZONE: 'Lagos', CURRENCY: 'naira', PRICE: '₦5,000', OPEN_TIME: '9:00', CLOSE_TIME: 'late', OPEN_DAYS: 'mon' });
  assert.equal(c.timezone, 'UTC');
  assert.equal(c.currency, 'usd');
  assert.equal(c.priceMinor, 500000);
  assert.equal(c.openTime, '09:00');
  assert.equal(c.closeTime, '18:00');
  assert.deepEqual(c.openDays, [1, 2, 3, 4, 5, 6]);
  assert.equal(loadConfig({ SHOP_TIMEZONE: ' Africa/Lagos ' }).timezone, 'Africa/Lagos');
});

test('without Twilio, the customer gets a WhatsApp link for the barber and admin lists reminders', async () => {
  const ctx = setup({ mode: 'log' });
  const mike = await withBarber(ctx);
  assert.equal((await ctx.call('GET', '/shop')).body.autoWhatsApp, false);
  const r = await book(ctx, mike.id);
  assert.equal(r.body.barberWhatsapp, '+2348011112222');
  assert.match(r.body.barberMessage, /Hi Mike, I've booked a cut/);
  assert.match(r.body.barberMessage, /Ada \(\+2348030000000\)/);
  assert.equal(ctx.sent.length, 0, 'nothing sent in the background');

  const sched = await ctx.admin('GET', `/barbers/${mike.id}/schedule?date=2026-12-10`);
  assert.match(sched.body.text, /10:00 — Ada/);

  ctx.clock.t = Date.parse('2027-01-05T10:00:00Z');
  assert.equal(await ctx.app.jobs.sendReminders('2027-01-05'), 0);
  const due = await ctx.admin('GET', '/reminders');
  assert.equal(due.body.reminders.length, 1);
  assert.match(due.body.reminders[0].text, /3 weeks since your last cut/);
  await ctx.admin('POST', `/reminders/${due.body.reminders[0].id}/done`);
  assert.equal((await ctx.admin('GET', '/reminders')).body.reminders.length, 0);
});
