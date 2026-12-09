import { buildApp } from '../../lib/netlify-app.mjs';

export default async req => buildApp().handle(req);

export const config = { path: '/api/*' };
