import { getStore } from '@netlify/blobs';
import { createFpsSignalHandler } from '../../lib/fps-signal.mjs';

const handler = createFpsSignalHandler({
  getStore: () => getStore({ name: 'fps-rooms', consistency: 'strong' }),
});

export default async req => handler(req);

export const config = { path: '/api/fps' };
