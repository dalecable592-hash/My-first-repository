// Builds the app with Netlify Blobs and the real WhatsApp/Stripe clients, for the functions.
import { getStore } from '@netlify/blobs';
import { createApp } from './app.mjs';
import { loadConfig } from './config.mjs';
import { createMessenger } from './messenger.mjs';
import { createPayments } from './payments.mjs';

export function buildApp() {
  return createApp({
    store: getStore({ name: 'barber-booking', consistency: 'strong' }),
    messenger: createMessenger(process.env),
    payments: createPayments(process.env),
    config: loadConfig(process.env),
  });
}
