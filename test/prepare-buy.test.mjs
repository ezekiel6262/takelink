import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepareBuy } from '../src/prepare-buy.mjs';
import { createApp } from '../src/server.mjs';
import { once } from 'node:events';

test('prepares a NO order in exact USDC units and stops on invalid inputs', async () => {
  const ownerPubkey = '11111111111111111111111111111111';
  const input = { ownerPubkey, marketId: 'POLY-123', side: 'no', amount: '5.000001' };
  const calls = [];
  const venue = async (path, order) => {
    calls.push([path, order]);
    if (path.startsWith('/markets/')) return { status: 'open', closeTime: 2 };
    if (path === '/trading-status') return { trading_active: true };
    return { transaction: 'dGVzdA==', requiredSigners: [ownerPubkey], order: {
      orderPubkey: ownerPubkey, orderCostUsd: '4900000', maxBuyPriceUsd: '735001',
      estimatedProtocolFeeUsd: '100000', estimatedVenueFeeUsd: '0', estimatedTotalFeeUsd: '100000',
    } };
  };
  const result = await prepareBuy(venue, input, 0);
  assert.equal(result.state, 'unsigned');
  assert.deepEqual(result.quote, {
    orderCostMicroUsd: '4900000', maxPriceMicroUsd: '735001',
    protocolFeeMicroUsd: '100000', venueFeeMicroUsd: '0', totalFeeMicroUsd: '100000',
  });
  assert.deepEqual(calls.map(([path]) => path), ['/markets/POLY-123', '/trading-status', '/orders']);
  assert.equal(calls[2][1].depositAmount, '5000001');
  assert.equal(calls[2][1].isYes, false);
  calls.length = 0;
  await assert.rejects(prepareBuy(venue, { ...input, amount: '4.99' }, 0), { status: 400 });
  assert.equal(calls.length, 0);
  await assert.rejects(prepareBuy(venue, input, 2000), { status: 409 });
  assert.equal(calls.length, 1);
});

test('order status lookup preserves a partial fill and omits unrelated venue fields', async () => {
  const previous = process.env.JUPITER_API_KEY;
  process.env.JUPITER_API_KEY = 'simulated';
  const orderPubkey = '11111111111111111111111111111111';
  const app = createApp({ venue: async (path) => {
    assert.equal(path, '/orders/status/' + orderPubkey);
    return { orderPubkey, status: 'partiallyfilled', latestSignature: null, history: [] };
  } });
  try {
    app.listen(0, '127.0.0.1');
    await once(app, 'listening');
    const base = 'http://127.0.0.1:' + app.address().port + '/api';
    const endpoint = base + '/orders/status/' + orderPubkey;
    const noSession = await fetch(endpoint);
    assert.equal(noSession.status, 401);
    const session = await fetch(base + '/sessions', { method: 'POST' });
    const { token } = await session.json();
    const response = await fetch(endpoint, { headers: { Authorization: 'Bearer ' + token } });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'partiallyfilled', latestSignature: null });
  } finally {
    if (previous === undefined) delete process.env.JUPITER_API_KEY;
    else process.env.JUPITER_API_KEY = previous;
    await new Promise((resolve) => app.close(resolve));
  }
});
