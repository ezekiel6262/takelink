import assert from 'node:assert/strict';
import { test } from 'node:test';
import { preparePosition } from '../src/prepare-position.mjs';

test('prepares only positions owned by the requested wallet and supports sell and claim', async () => {
  const ownerPubkey = '11111111111111111111111111111111';
  const positionPubkey = '22222222222222222222222222222222';
  const calls = [];
  const position = { pubkey: positionPubkey, ownerPubkey, marketId: 'POLY-123', claimable: true, payoutUsd: '5000000' };
  const venue = async (path, input, method) => {
    calls.push({ path, method });
    if (input) return { transaction: 'dGVzdA==' };
    if (path.startsWith('/positions/')) return position;
    if (path.startsWith('/markets/')) return { status: 'open' };
    return { trading_active: true };
  };
  const input = { ownerPubkey, positionPubkey, action: 'claim' };
  const claim = await preparePosition(venue, input, 100);
  assert.equal(claim.payoutMicroUsd, '5000000');
  assert.equal(calls.at(-1).path, '/positions/' + positionPubkey + '/claim');
  await preparePosition(venue, { ...input, action: 'sell' }, 100);
  assert.equal(calls.at(-1).method, 'DELETE');
  await assert.rejects(preparePosition(venue, { ...input, ownerPubkey: positionPubkey }), { status: 404 });
  position.claimable = false;
  await assert.rejects(preparePosition(venue, input), { status: 409 });
});
