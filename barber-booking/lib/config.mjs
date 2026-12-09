// Shop settings, read from environment variables (set them in Netlify → Environment variables).
function validTimezone(tz) {
  if (!tz) return 'UTC';
  try { new Intl.DateTimeFormat('en', { timeZone: tz.trim() }); return tz.trim(); }
  catch { console.warn(`SHOP_TIMEZONE "${tz}" is not a valid time zone (e.g. Africa/Lagos). Using UTC.`); return 'UTC'; }
}

function validCurrency(c) {
  const code = String(c || 'usd').trim().toLowerCase();
  try { new Intl.NumberFormat('en', { style: 'currency', currency: code }); return code; }
  catch { console.warn(`CURRENCY "${c}" is not a valid currency code (e.g. ngn, usd). Using usd.`); return 'usd'; }
}

function validTime(t, fallback) {
  const m = /^(\d{1,2})[:.](\d{2})$/.exec(String(t || '').trim());
  return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : fallback;
}

export function loadConfig(env = {}) {
  const num = (v, d) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? d : Number(v));
  return {
    shopName: env.SHOP_NAME || 'Fresh Cuts Barbershop',
    timezone: validTimezone(env.SHOP_TIMEZONE),
    // 0 = Sunday … 6 = Saturday
    openDays: (() => {
      const days = String(env.OPEN_DAYS || '').split(',').filter(s => /^\s*[0-6]\s*$/.test(s)).map(Number);
      return days.length ? days : [1, 2, 3, 4, 5, 6];
    })(),
    openTime: validTime(env.OPEN_TIME, '09:00'),
    closeTime: validTime(env.CLOSE_TIME, '18:00'),
    slotMinutes: Math.max(5, num(env.SLOT_MINUTES, 30)),
    daysAhead: num(env.BOOK_DAYS_AHEAD, 14),
    priceMinor: Math.round(num(String(env.PRICE ?? '').replace(/[^\d.]/g, ''), 15) * 100),
    currency: validCurrency(env.CURRENCY),
    reminderDays: num(env.REMINDER_DAYS, 21),
    reminderHour: num(env.REMINDER_HOUR, 10),
    scheduleHour: num(env.SCHEDULE_HOUR, 7),
    // An unpaid online booking holds its slot this long. Stripe Checkout expires a bit sooner.
    holdMinutes: 40,
    defaultCountryCode: String(env.DEFAULT_COUNTRY_CODE || '').replace(/\D/g, ''),
    adminPassword: env.ADMIN_PASSWORD || '',
    stripeWebhookSecret: env.STRIPE_WEBHOOK_SECRET || '',
    siteUrl: (env.SITE_URL || env.URL || '').replace(/\/+$/, ''),
  };
}
