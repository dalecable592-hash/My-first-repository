import { getStore } from '@netlify/blobs';
import { createHandler } from '../../lib/players-handler.mjs';

const handler = createHandler({
  getStore: () => getStore({ name: 'team-wheel-players', consistency: 'strong' }),
  getAdminPassword: () => Netlify.env.get('ADMIN_PASSWORD'),
});

export default async (req) => handler(req);

export const config = { path: '/api/players' };
