import { getStore } from '@netlify/blobs';
import { createScoresHandler } from '../../lib/scores-handler.mjs';

// Skyline Swing ring-race times in milliseconds: lowest first, 10 s to 1 hour allowed.
const handler = createScoresHandler({
  getStore: () => getStore({ name: 'skyline-race-times', consistency: 'strong' }),
  minScore: 10000,
  maxScore: 3600000,
  ascending: true,
});

export default async (req, context) => handler(req, context.params?.id, context.params?.part);

export const config = { path: ['/api/race-times', '/api/race-times/:id/:part'] };
