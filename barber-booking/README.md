# Barber booking

A booking site for a barbershop.

- **Customers** pick a barber, a day and a free time, then book. They can pay online by card (Stripe) or choose to pay at the shop.
- **Barbers** get a WhatsApp message for every new booking with their updated schedule for that day, and their full schedule every morning.
- **Customers** get a WhatsApp confirmation, then a reminder **3 weeks** after their visit to come back. No reminder is sent if they have already booked again, or if they unticked the reminder box.
- **The shop** has an admin page (`/admin.html`) to add barbers and their WhatsApp numbers, see and cancel bookings by day, and read a log of every WhatsApp message sent.

It runs on Netlify: the pages are in `public/`, the API is a Netlify Function (`netlify/functions/api.mjs`), the reminders and morning schedules are a scheduled function that runs every hour (`netlify/functions/hourly.mjs`), and data is kept in Netlify Blobs.

## Try it locally

```sh
cd barber-booking
npm install
npm run dev      # booking page: http://localhost:8888   admin: http://localhost:8888/admin.html (password: admin)
npm test
```

Locally, data is in memory, online payment is simulated (it goes straight to "paid"), and WhatsApp messages are printed in the terminal and shown in the admin page's WhatsApp log. Opening `http://localhost:8888/run-jobs` sends the morning schedules and any due reminders right away.

## Deploy to Netlify

1. In Netlify choose **Add new site → Import an existing project**, pick this repository, and set **Base directory** to `barber-booking`.
2. Under **Site configuration → Environment variables**, add at least `ADMIN_PASSWORD`, plus the settings below.
3. Redeploy, open `/admin.html`, and add your barbers with their WhatsApp numbers.

### Shop settings

| Variable | Default | Meaning |
|---|---|---|
| `ADMIN_PASSWORD` | (required) | Password for `/admin.html` |
| `SHOP_NAME` | Fresh Cuts Barbershop | Shown on the page and in messages |
| `SHOP_TIMEZONE` | `UTC` | e.g. `Africa/Lagos`, `Europe/London` |
| `OPEN_DAYS` | `1,2,3,4,5,6` | 0 = Sunday … 6 = Saturday |
| `OPEN_TIME` / `CLOSE_TIME` | `09:00` / `18:00` | Opening hours |
| `SLOT_MINUTES` | `30` | Length of one booking |
| `BOOK_DAYS_AHEAD` | `14` | How far ahead people can book |
| `PRICE` / `CURRENCY` | `15` / `usd` | Price of a cut (e.g. `5000` / `ngn`) |
| `DEFAULT_COUNTRY_CODE` | (none) | e.g. `234`, so customers can type `0803…` without `+234` |
| `REMINDER_DAYS` | `21` | Days after a visit to send the "come back" message |
| `REMINDER_HOUR` / `SCHEDULE_HOUR` | `10` / `7` | Local hour the reminders / morning schedules go out |
| `SITE_URL` | Netlify's URL | Link put in reminder messages |

### WhatsApp (Twilio)

1. Create a Twilio account and turn on WhatsApp (start with the **WhatsApp Sandbox** to test).
2. Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_WHATSAPP_FROM` (your Twilio WhatsApp number, e.g. `+14155238886` for the sandbox).

In the sandbox, every barber and customer must first send the join code to the sandbox number. For real use you need your own WhatsApp Business sender in Twilio. WhatsApp only lets a business send free-form text to someone who messaged it in the last 24 hours; other messages, such as the 3-week reminder, must use templates that WhatsApp has approved. If messages show as failed in the WhatsApp log with a template error, register templates in Twilio that match the wording in `lib/app.mjs`.

Until Twilio is set up, nothing is sent; messages only appear in the admin WhatsApp log.

### Online payment (Stripe)

1. Set `STRIPE_SECRET_KEY` (use a `sk_test_…` key first).
2. In Stripe, go to **Developers → Webhooks** and add an endpoint `https://<your-site>/api/stripe-webhook` for the event `checkout.session.completed`. Set its signing secret as `STRIPE_WEBHOOK_SECRET`. The webhook confirms bookings even if a customer closes the page right after paying.

Without `STRIPE_SECRET_KEY`, the "Pay now" option is hidden and everyone pays at the shop. An unpaid online booking holds its time for 40 minutes, then frees it again. When you cancel a booking that was paid online, refund it from the Stripe dashboard.
