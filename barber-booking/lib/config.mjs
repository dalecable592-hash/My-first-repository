// Shop settings, read from environment variables (set them in Netlify → Environment variables).
export function loadConfig(env = {}) {
  const num = (v, d) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? d : Number(v));
  return {
    shopName: env.SHOP_NAME || 'Fresh Cuts Barbershop',
    timezone: env.SHOP_TIMEZONE || 'UTC',
    // 0 = Sunday … 6 = Saturday
    openDays: (env.OPEN_DAYS || '1,2,3,4,5,6').split(',').map(s => Number(s.trim())),
    openTime: env.OPEN_TIME || '09:00',
    closeTime: env.CLOSE_TIME || '18:00',
    slotMinutes: num(env.SLOT_MINUTES, 30),
    daysAhead: num(env.BOOK_DAYS_AHEAD, 14),
    priceMinor: Math.round(num(env.PRICE, 15) * 100),
    currency: (env.CURRENCY || 'usd').toLowerCase(),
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
