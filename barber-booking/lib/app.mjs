// Core booking logic, kept separate from Netlify so it can be tested with fakes.
//
// Storage layout (one Netlify Blobs store):
//   barbers                         JSON list of barbers
//   b/<date>/<barberId>/<HHMM>      one booking; the key itself is the slot, so a slot holds one booking
//   c/<phone>                       last visit date per customer (for the reminder)
//   m/<iso time>_<rand>             log of WhatsApp messages sent
//   jobs/<name>/<date>              marks a daily job as done
import { randomBytes, timingSafeEqual, createHmac } from 'node:crypto';
import { localParts, toMin, addDays, weekday, prettyDate, slotTimes } from './time.mjs';

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ID_RE = /^(\d{4}-\d{2}-\d{2})_([a-z0-9]{1,24})_(\d{4})$/;

function safeEqual(a, b) {
  if (!a || !b) return false;
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

// Accepts "+234 801 234 5678", "00234…", or a local "0801…" when DEFAULT_COUNTRY_CODE is set.
export function normalizePhone(raw, countryCode = '') {
  let p = String(raw || '').replace(/[\s\-().]/g, '');
  if (p.startsWith('00')) p = `+${p.slice(2)}`;
  else if (!p.startsWith('+') && countryCode) p = `+${countryCode}${p.replace(/^0+/, '')}`;
  return /^\+\d{8,15}$/.test(p) ? p : null;
}

export function formatMoney(minor, currency) {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency: currency.toUpperCase() }).format(minor / 100);
  } catch {
    return `${(minor / 100).toFixed(2)} ${currency.toUpperCase()}`;
  }
}

export function verifyStripeSignature(rawBody, header, secret, nowSeconds, toleranceSeconds = 300) {
  if (!header || !secret) return false;
  const parts = header.split(',').map(s => s.split('='));
  const t = parts.find(([k]) => k === 't')?.[1];
  const sigs = parts.filter(([k]) => k === 'v1').map(([, v]) => v);
  if (!t || !sigs.length || Math.abs(nowSeconds - Number(t)) > toleranceSeconds) return false;
  const expected = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
  return sigs.some(s => safeEqual(s, expected));
}

export function createApp({ store, messenger, payments, config: cfg, now = () => new Date() }) {
  const price = formatMoney(cfg.priceMinor, cfg.currency);
  // Without Twilio, messages can't be sent in the background. People send them from their own
  // WhatsApp instead, through wa.me links with the text already filled in.
  const autoWhatsApp = messenger.mode !== 'log';
  const local = () => localParts(now(), cfg.timezone);

  // ---------- storage helpers ----------
  const makeId = (date, barberId, time) => `${date}_${barberId}_${time.replace(':', '')}`;
  const keyOf = id => {
    const m = ID_RE.exec(id || '');
    return m ? `b/${m[1]}/${m[2]}/${m[3]}` : null;
  };
  const getBarbers = async () => (await store.get('barbers', { type: 'json' })) || [];
  const saveBarbers = list => store.setJSON('barbers', list);

  async function dayBookings(date) {
    const { blobs } = await store.list({ prefix: `b/${date}/` });
    const items = await Promise.all(blobs.map(x => store.get(x.key, { type: 'json' })));
    return items.filter(Boolean).sort((a, b) => a.time.localeCompare(b.time));
  }

  // A booking blocks its slot if it is confirmed, or unpaid but still inside the payment window.
  const holdsSlot = b =>
    b.status === 'confirmed' ||
    (b.status === 'pending' && now() - Date.parse(b.createdAt) < cfg.holdMinutes * 60_000);

  const displayStatus = b => (b.status === 'pending' && !holdsSlot(b) ? 'expired' : b.status);

  const publicBooking = b => ({
    id: b.id, barberName: b.barberName, date: b.date, time: b.time, name: b.name,
    status: displayStatus(b), pay: b.pay, paid: b.paid, price,
  });

  // ---------- calendar ----------
  function bookableDates() {
    const today = local().date;
    const out = [];
    for (let i = 0; i < cfg.daysAhead; i++) {
      const d = addDays(today, i);
      if (cfg.openDays.includes(weekday(d))) out.push(d);
    }
    return out;
  }

  // Times on a date that have not already started (for today).
  function openTimes(date) {
    const { date: today, minutes } = local();
    return slotTimes(cfg).filter(t => date !== today || toMin(t) > minutes);
  }

  // ---------- WhatsApp ----------
  async function notify(to, text, kind) {
    let r;
    try { r = await messenger.send(to, text); } catch (e) { r = { ok: false, status: 'failed', error: e.message }; }
    if (!r.ok) console.error(`WhatsApp ${kind} to ${to} failed: ${r.error}`);
    const at = now().toISOString();
    await store.setJSON(`m/${at}_${randomBytes(3).toString('hex')}`, { at, to, kind, text, ...r });
    return r;
  }

  async function scheduleText(barber, date) {
    const list = (await dayBookings(date)).filter(b => b.barberId === barber.id && b.status === 'confirmed');
    const lines = list.map(b => `• ${b.time} — ${b.name} (${b.phone})${b.paid ? ' · paid' : ''}`);
    return `📅 ${barber.name}, your schedule for ${prettyDate(date)}:\n` +
      (lines.length ? lines.join('\n') : 'No bookings yet.');
  }

  const barberMessage = b =>
    `Hi ${b.barberName}, I've booked a cut ✂️\n${b.name} (${b.phone})\n${prettyDate(b.date)} at ${b.time}\n` +
    `${b.paid ? `Paid online (${price})` : `Paying at the shop (${price})`}`;

  const reminderText = b => {
    const weeks = Math.round(cfg.reminderDays / 7);
    const link = cfg.siteUrl ? `\nBook your next cut: ${cfg.siteUrl}` : '';
    return `Hi ${b.name} 👋 It's been ${weeks} weeks since your last cut with ${b.barberName} at ${cfg.shopName}. ` +
      `Time for a fresh one?${link}`;
  };

  // What the customer sees after booking; in link mode it includes the barber's WhatsApp message.
  async function customerView(b) {
    const view = publicBooking(b);
    if (autoWhatsApp || b.status !== 'confirmed') return view;
    const barber = (await getBarbers()).find(x => x.id === b.barberId);
    return barber?.whatsapp
      ? { ...view, barberWhatsapp: barber.whatsapp, barberMessage: barberMessage(b) }
      : view;
  }

  // Confirmed bookings from at least REMINDER_DAYS ago whose customer hasn't been reminded
  // and hasn't booked again since.
  async function dueReminders(today, spanDays) {
    const out = [];
    for (let back = cfg.reminderDays; back < cfg.reminderDays + spanDays; back++) {
      for (const b of await dayBookings(addDays(today, -back))) {
        if (b.status !== 'confirmed' || !b.remind || b.remindedAt) continue;
        const c = await store.get(`c/${b.phone}`, { type: 'json' });
        if (c && c.lastDate > b.date) continue;
        out.push(b);
      }
    }
    return out;
  }

  async function afterConfirm(b) {
    const barber = (await getBarbers()).find(x => x.id === b.barberId);
    const cKey = `c/${b.phone}`;
    const c = await store.get(cKey, { type: 'json' });
    if (!c || c.lastDate <= b.date) await store.setJSON(cKey, { name: b.name, lastDate: b.date });

    if (!autoWhatsApp) return; // the customer sends it from the confirmation page instead
    const jobs = [];
    if (barber?.whatsapp) {
      const head = `✂️ New booking\n${b.name} (${b.phone})\n${prettyDate(b.date)} at ${b.time}\n` +
        `${b.paid ? `Paid online (${price})` : `Pays at the shop (${price})`}\n\n`;
      jobs.push(notify(barber.whatsapp, head + (await scheduleText(barber, b.date)), 'new booking'));
    }
    jobs.push(notify(b.phone,
      `Hi ${b.name}, your booking at ${cfg.shopName} is confirmed ✅\n` +
      `${prettyDate(b.date)} at ${b.time} with ${b.barberName}.\n` +
      `${b.paid ? `Paid: ${price}.` : `Price: ${price}, pay at the shop.`} See you then!`,
      'confirmation'));
    await Promise.all(jobs);
  }

  // Moves a pending booking to confirmed once. Notifications go out only on that change.
  async function confirmBooking(id, token, { paid }) {
    const key = keyOf(id);
    if (!key) return null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await store.getWithMetadata(key, { type: 'json' });
      if (!r || !safeEqual(r.data.token, token)) return null;
      if (r.data.status !== 'pending') return r.data;
      const next = { ...r.data, status: 'confirmed', paid: paid || r.data.paid, confirmedAt: now().toISOString() };
      const w = await store.setJSON(key, next, { onlyIfMatch: r.etag });
      if (w.modified) { await afterConfirm(next); return next; }
    }
    return null;
  }

  async function setStatus(key, change) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await store.getWithMetadata(key, { type: 'json' });
      if (!r) return null;
      const next = change(r.data);
      if (!next) return r.data;
      const w = await store.setJSON(key, next, { onlyIfMatch: r.etag });
      if (w.modified) return next;
    }
    return null;
  }

  const readBody = async req => { try { return await req.json(); } catch { return null; } };

  // ---------- public API ----------
  async function shopInfo() {
    const barbers = (await getBarbers()).filter(b => b.active !== false).map(b => ({ id: b.id, name: b.name }));
    return json(200, {
      name: cfg.shopName, price, paymentsEnabled: !!payments.enabled, autoWhatsApp,
      slotMinutes: cfg.slotMinutes, dates: bookableDates(), barbers,
    });
  }

  async function slots(params) {
    const barberId = params.get('barber');
    const date = params.get('date');
    if (!DATE_RE.test(date || '') || !bookableDates().includes(date)) return json(200, { slots: [] });
    const taken = new Set((await dayBookings(date)).filter(b => b.barberId === barberId && holdsSlot(b)).map(b => b.time));
    return json(200, { slots: openTimes(date).map(time => ({ time, free: !taken.has(time) })) });
  }

  async function createBooking(req, url) {
    const body = await readBody(req);
    if (!body) return json(400, { error: 'Invalid request.' });
    const barber = (await getBarbers()).find(b => b.id === body.barberId && b.active !== false);
    if (!barber) return json(400, { error: 'Please choose a barber.' });
    const name = String(body.name || '').trim().slice(0, 60);
    if (!name) return json(400, { error: 'Please enter your name.' });
    const phone = normalizePhone(body.phone, cfg.defaultCountryCode);
    if (!phone) return json(400, { error: 'Please enter your WhatsApp number with the country code, e.g. +234 801 234 5678.' });
    const { date, time } = body;
    if (!bookableDates().includes(date)) return json(400, { error: 'That day is not available.' });
    if (!openTimes(date).includes(time)) return json(400, { error: 'That time is not available.' });
    const online = body.pay === 'online';
    if (online && !payments.enabled) return json(400, { error: 'Online payment is not available.' });

    const id = makeId(date, barber.id, time);
    const key = keyOf(id);
    const booking = {
      id, token: randomBytes(16).toString('hex'),
      barberId: barber.id, barberName: barber.name, date, time, name, phone,
      remind: body.remind !== false, pay: online ? 'online' : 'shop', paid: false,
      status: online ? 'pending' : 'confirmed', createdAt: now().toISOString(),
    };

    // Claim the slot: write only if it is empty, or replace a cancelled/expired booking.
    const existing = await store.getWithMetadata(key, { type: 'json' });
    const claim = !existing
      ? await store.setJSON(key, booking, { onlyIfNew: true })
      : holdsSlot(existing.data)
        ? { modified: false }
        : await store.setJSON(key, booking, { onlyIfMatch: existing.etag });
    if (!claim.modified) return json(409, { error: 'Sorry, that time was just taken. Please pick another.' });

    if (online) {
      const back = `${cfg.siteUrl || url.origin}/?booking=${id}&token=${booking.token}`;
      try {
        const session = await payments.createCheckout({
          bookingId: id, token: booking.token, amount: cfg.priceMinor, currency: cfg.currency,
          description: `${cfg.shopName}: haircut with ${barber.name}, ${prettyDate(date)} ${time}`,
          successUrl: `${back}&session_id={CHECKOUT_SESSION_ID}`,
          cancelUrl: `${back}&cancelled=1`,
          // Stripe's minimum is 30 minutes; the slot is held a little longer than that.
          expiresAt: Math.floor(now().getTime() / 1000) + 31 * 60,
        });
        return json(201, { ...publicBooking(booking), token: booking.token, checkoutUrl: session.url });
      } catch (e) {
        console.error('Stripe checkout failed:', e.message);
        await store.delete(key);
        return json(502, { error: 'Could not start online payment. Try again, or choose to pay at the shop.' });
      }
    }

    await afterConfirm(booking);
    return json(201, { ...(await customerView(booking)), token: booking.token });
  }

  async function loadOwnBooking(id, token) {
    const key = keyOf(id);
    const b = key && (await store.get(key, { type: 'json' }));
    return b && safeEqual(b.token, token) ? b : null;
  }

  async function verifyPayment(req, id) {
    const body = (await readBody(req)) || {};
    const b = await loadOwnBooking(id, body.token);
    if (!b) return json(404, { error: 'Booking not found. If you paid, please contact the shop.' });
    if (b.status === 'pending' && body.sessionId && payments.enabled) {
      if (await payments.isPaid(String(body.sessionId), id)) {
        const done = await confirmBooking(id, body.token, { paid: true });
        if (done) return json(200, await customerView(done));
      }
    }
    return json(200, await customerView(b));
  }

  async function customerCancel(req, id) {
    const body = (await readBody(req)) || {};
    const b = await loadOwnBooking(id, body.token);
    if (!b) return json(404, { error: 'Booking not found.' });
    // Customers can only drop an unpaid online booking (e.g. they left the payment page).
    const next = await setStatus(keyOf(id), cur =>
      cur.status === 'pending' && cur.token === b.token ? { ...cur, status: 'cancelled' } : null);
    return json(200, publicBooking(next || b));
  }

  async function stripeWebhook(req) {
    const raw = await req.text();
    const ok = verifyStripeSignature(raw, req.headers.get('stripe-signature'), cfg.stripeWebhookSecret,
      Math.floor(now().getTime() / 1000));
    if (!ok) return json(400, { error: 'Bad signature.' });
    const event = JSON.parse(raw);
    const s = event.data?.object;
    if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type) &&
        s?.payment_status === 'paid') {
      const done = await confirmBooking(s.client_reference_id, s.metadata?.token, { paid: true });
      if (!done) console.error(`Paid Stripe session ${s.id} has no matching pending booking. Refund or rebook by hand.`);
    }
    return json(200, { received: true });
  }

  // ---------- admin API ----------
  async function admin(req, url, seg) {
    if (!cfg.adminPassword) return json(500, { error: 'ADMIN_PASSWORD is not set on the server.' });
    if (!safeEqual(req.headers.get('x-admin-password'), cfg.adminPassword)) return json(401, { error: 'Wrong password.' });
    const [area, id, action] = seg;
    const m = req.method;

    if (area === 'bookings' && m === 'GET' && !id) {
      const date = url.searchParams.get('date') || local().date;
      if (!DATE_RE.test(date)) return json(400, { error: 'Bad date.' });
      const list = (await dayBookings(date)).map(b => ({ ...publicBooking(b), phone: b.phone, barberId: b.barberId }));
      return json(200, { date, bookings: list });
    }
    if (area === 'bookings' && m === 'POST' && action === 'cancel') {
      const key = keyOf(id);
      if (!key) return json(404, { error: 'Not found.' });
      let was = null;
      const b = await setStatus(key, cur => {
        if (cur.status === 'cancelled') return null;
        was = cur.status;
        return { ...cur, status: 'cancelled', cancelledAt: now().toISOString() };
      });
      if (!b) return json(404, { error: 'Not found.' });
      if (was === 'confirmed' && !autoWhatsApp) {
        return json(200, { ...publicBooking(b), phone: b.phone,
          message: `Hi ${b.name}, your booking at ${cfg.shopName} on ${prettyDate(b.date)} at ${b.time} has been cancelled. Please contact us or book a new time.` });
      }
      if (was === 'confirmed') {
        await notify(b.phone, `Hi ${b.name}, your booking at ${cfg.shopName} on ${prettyDate(b.date)} at ${b.time} has been cancelled. ` +
          'Please contact us or book a new time.', 'cancellation');
      }
      return json(200, publicBooking(b));
    }

    if (area === 'barbers') {
      const list = await getBarbers();
      if (m === 'GET' && !id) return json(200, { barbers: list });

      if (m === 'POST' && !id) {
        const body = (await readBody(req)) || {};
        const name = String(body.name || '').trim().slice(0, 40);
        if (!name) return json(400, { error: 'Name is required.' });
        const whatsapp = body.whatsapp ? normalizePhone(body.whatsapp, cfg.defaultCountryCode) : '';
        if (whatsapp === null) return json(400, { error: 'WhatsApp number must include the country code, e.g. +234…' });
        const barber = { id: randomBytes(4).toString('hex'), name, whatsapp, active: true };
        await saveBarbers([...list, barber]);
        return json(201, barber);
      }

      const barber = list.find(b => b.id === id);
      if (!barber) return json(404, { error: 'Barber not found.' });

      if (m === 'PUT' && !action) {
        const body = (await readBody(req)) || {};
        if (body.name !== undefined) barber.name = String(body.name).trim().slice(0, 40) || barber.name;
        if (body.whatsapp !== undefined) {
          const w = body.whatsapp ? normalizePhone(body.whatsapp, cfg.defaultCountryCode) : '';
          if (w === null) return json(400, { error: 'WhatsApp number must include the country code, e.g. +234…' });
          barber.whatsapp = w;
        }
        if (body.active !== undefined) barber.active = !!body.active;
        await saveBarbers(list);
        return json(200, barber);
      }
      if (m === 'DELETE' && !action) {
        await saveBarbers(list.filter(b => b.id !== id));
        return json(200, { ok: true });
      }
      if (m === 'GET' && action === 'schedule') {
        const date = url.searchParams.get('date');
        const d = DATE_RE.test(date || '') ? date : local().date;
        return json(200, { whatsapp: barber.whatsapp, text: await scheduleText(barber, d) });
      }
      if (m === 'POST' && action === 'send-schedule') {
        if (!barber.whatsapp) return json(400, { error: 'This barber has no WhatsApp number.' });
        const body = (await readBody(req)) || {};
        const date = DATE_RE.test(body.date || '') ? body.date : local().date;
        const r = await notify(barber.whatsapp, await scheduleText(barber, date), 'schedule');
        return r.ok ? json(200, { ok: true, status: r.status }) : json(502, { error: `WhatsApp failed: ${r.error}` });
      }
    }

    if (area === 'reminders' && m === 'GET') {
      const list = await dueReminders(local().date, 60);
      return json(200, { autoWhatsApp, reminders: list.map(b => ({
        id: b.id, name: b.name, phone: b.phone, date: b.date, barberName: b.barberName, text: reminderText(b),
      })) });
    }
    if (area === 'reminders' && m === 'POST' && action === 'done') {
      const key = keyOf(id);
      const b = key && (await setStatus(key, cur => ({ ...cur, remindedAt: now().toISOString() })));
      return b ? json(200, { ok: true }) : json(404, { error: 'Not found.' });
    }

    if (area === 'messages' && m === 'GET') {
      const { blobs } = await store.list({ prefix: 'm/' });
      const keys = blobs.map(b => b.key).sort().reverse().slice(0, 100);
      const items = await Promise.all(keys.map(k => store.get(k, { type: 'json' })));
      return json(200, { messages: items.filter(Boolean) });
    }

    return json(404, { error: 'Not found.' });
  }

  // ---------- router ----------
  async function handle(req) {
    const url = new URL(req.url);
    const seg = url.pathname.replace(/\/+$/, '').split('/').slice(2).map(decodeURIComponent); // after /api
    const m = req.method;
    try {
      if (seg[0] === 'shop' && m === 'GET') return await shopInfo();
      if (seg[0] === 'slots' && m === 'GET') return await slots(url.searchParams);
      if (seg[0] === 'bookings') {
        if (!seg[1] && m === 'POST') return await createBooking(req, url);
        if (seg[1] && !seg[2] && m === 'GET') {
          const b = await loadOwnBooking(seg[1], url.searchParams.get('token'));
          return b ? json(200, await customerView(b)) : json(404, { error: 'Booking not found.' });
        }
        if (seg[2] === 'verify' && m === 'POST') return await verifyPayment(req, seg[1]);
        if (seg[2] === 'cancel' && m === 'POST') return await customerCancel(req, seg[1]);
      }
      if (seg[0] === 'stripe-webhook' && m === 'POST') return await stripeWebhook(req);
      if (seg[0] === 'admin') return await admin(req, url, seg.slice(1));
      return json(404, { error: 'Not found.' });
    } catch (e) {
      console.error(e);
      return json(500, { error: `Server error: ${e.message}` });
    }
  }

  // ---------- scheduled jobs ----------
  async function sendDailySchedules(date) {
    if (!autoWhatsApp) return 0; // sent by hand from the admin page instead
    const barbers = (await getBarbers()).filter(b => b.active !== false && b.whatsapp);
    for (const b of barbers) await notify(b.whatsapp, await scheduleText(b, date), 'schedule');
    return barbers.length;
  }

  // Messages customers whose last visit was REMINDER_DAYS ago (checks a 7-day window so a
  // missed run catches up) and who haven't booked again since.
  async function sendReminders(today) {
    if (!autoWhatsApp) return 0; // listed under "Reminders due" on the admin page instead
    let sent = 0;
    for (const b of await dueReminders(today, 7)) {
      await notify(b.phone, reminderText(b), 'reminder');
      await setStatus(keyOf(b.id), cur => ({ ...cur, remindedAt: now().toISOString() }));
      sent++;
    }
    return sent;
  }

  // Runs every hour; each job fires once a day at its local hour.
  async function runHourly() {
    const { date, hour } = local();
    const done = {};
    const once = async (name, fn) => {
      const mark = await store.setJSON(`jobs/${name}/${date}`, { at: now().toISOString() }, { onlyIfNew: true });
      if (mark.modified) done[name] = await fn();
    };
    if (hour === cfg.scheduleHour) await once('schedule', () => sendDailySchedules(date));
    if (hour === cfg.reminderHour) await once('reminders', () => sendReminders(date));
    return done;
  }

  return { handle, jobs: { runHourly, sendDailySchedules, sendReminders } };
}
