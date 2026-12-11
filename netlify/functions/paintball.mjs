import { getStore } from '@netlify/blobs';
import { createPaintballHandler } from '../../lib/paintball-handler.mjs';

const handler = createPaintballHandler({
  getStore: () => getStore({ name: 'paintball', consistency: 'strong' }),
});

export default async req => handler(req);

export const config = { path: '/api/pb' };
