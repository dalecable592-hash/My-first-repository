// Scheduled function: sends each barber their day's schedule in the morning,
// and reminds customers to come back REMINDER_DAYS after their last visit.
import { buildApp } from '../../lib/netlify-app.mjs';

export default async () => {
  const done = await buildApp().jobs.runHourly();
  console.log('hourly jobs:', JSON.stringify(done));
};

export const config = { schedule: '@hourly' };
