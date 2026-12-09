import { getStore } from '@netlify/blobs';
import { createScoresHandler } from '../../lib/scores-handler.mjs';

const handler = createScoresHandler({
  getStore: () => getStore({ name: 'dax-or-die-scores', consistency: 'strong' }),
});

export default async (req, context) => handler(req, context.params?.id, context.params?.part);

export const config = { path: ['/api/scores', '/api/scores/:id/:part'] };
