import assert from 'node:assert/strict';
import { createHandler } from '../lib/players-handler.mjs';
import { createFakeStore } from './fake-store.mjs';

const store = createFakeStore();
const h = createHandler({ getStore: () => store, getAdminPassword: () => 'pw' });
const call = (method, body, headers = {}) =>
  h(new Request('http://x/api/players', { method, headers: { 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) }));
const spin = async (name) => (await (await call('POST', { name })).json()).player;

for (const n of ['Taahir', 'RODNEY', 'chris']) assert.equal((await spin(n)).team, 'T1', n);
for (const n of ['Dale', 'shade']) assert.equal((await spin(n)).team, 'T2', n);
assert.equal((await spin('Sam')).team, 'T2', 'Sam balances to smaller team');

const again = await call('POST', { name: ' dale ' });
assert.equal(again.status, 409);
assert.equal((await again.json()).player.team, 'T2');

const list = (await (await call('GET')).json()).players;
assert.deepEqual(list.map((p) => p.name), ['Taahir', 'RODNEY', 'chris', 'Dale', 'shade', 'Sam']);

assert.equal((await call('DELETE', null, { 'x-admin-password': 'nope' })).status, 401);
assert.equal((await call('DELETE', null, { 'x-admin-password': 'pw' })).status, 200);
assert.equal((await (await call('GET')).json()).players.length, 0);
console.log('All tests passed');
