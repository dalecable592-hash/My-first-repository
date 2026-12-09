// Date helpers. Dates are 'YYYY-MM-DD' and times 'HH:MM', both in the shop's local time zone.

export function localParts(instant, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(instant);
  const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
  const hour = Number(p.hour);
  return { date: `${p.year}-${p.month}-${p.day}`, hour, minutes: hour * 60 + Number(p.minute) };
}

export const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
export const fromMin = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export const weekday = date => new Date(`${date}T00:00:00Z`).getUTCDay();

export const prettyDate = date =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC',
  });

export function slotTimes({ openTime, closeTime, slotMinutes }) {
  const out = [];
  for (let m = toMin(openTime); m + slotMinutes <= toMin(closeTime); m += slotMinutes) out.push(fromMin(m));
  return out;
}
