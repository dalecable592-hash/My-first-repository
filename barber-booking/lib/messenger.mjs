// Sends WhatsApp messages through Twilio. Without Twilio settings, messages are only logged
// (they still show up in the admin page's Messages tab), so the app works before WhatsApp is set up.
export function createMessenger(env = {}) {
  const sid = env.TWILIO_ACCOUNT_SID;
  const token = env.TWILIO_AUTH_TOKEN;
  const from = (env.TWILIO_WHATSAPP_FROM || '').replace(/^whatsapp:/, '');

  if (!sid || !token || !from) {
    return {
      mode: 'log',
      async send(to, body) {
        console.log(`[whatsapp not configured] to ${to}:\n${body}\n`);
        return { ok: true, status: 'logged only (WhatsApp not configured)' };
      },
    };
  }

  return {
    mode: 'twilio',
    async send(to, body) {
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
        method: 'POST',
        headers: {
          authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`,
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ From: `whatsapp:${from}`, To: `whatsapp:${to}`, Body: body }),
      });
      const data = await res.json().catch(() => ({}));
      return res.ok
        ? { ok: true, status: 'sent' }
        : { ok: false, status: 'failed', error: data.message || `Twilio HTTP ${res.status}` };
    },
  };
}
