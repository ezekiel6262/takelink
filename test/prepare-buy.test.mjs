import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepareBuy } from '../src/prepare-buy.mjs';

test('prepares a NO order in exact USDC units and stops on invalid inputs', async () => {
  const ownerPubkey = '11111111111111111111111111111111';
  const input = { ownerPubkey, marketId: 'POLY-123', side: 'no', amount: '5.000001' };
  const calls = [];
  const venue = async (path, order) => {
    calls.push([path, order]);
    if (path.startsWith('/markets/')) return { status: 'open', closeTime: 2 };
    if (path === '/trading-status') return { trading_active: true };
    return { transaction: 'dGVzdA==', order: { orderPubkey: ownerPubkey, requiredSigners: [ownerPubkey] } };
  };
  const result = await prepareBuy(venue, input, 0);
  assert.equal(result.state, 'unsigned');
  assert.deepEqual(calls.map(([path]) => path), ['/markets/POLY-123', '/trading-status', '/orders']);
  assert.equal(calls[2][1].depositAmount, '5000001');
  assert.equal(calls[2][1].isYes, false);
  calls.length = 0;
  await assert.rejects(prepareBuy(venue, { ...input, amount: '4.99' }, 0), { status: 400 });
  assert.equal(calls.length, 0);
  await assert.rejects(prepareBuy(venue, input, 2000), { status: 409 });
  assert.equal(calls.length, 1);
});
