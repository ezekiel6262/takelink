import { once } from 'node:events';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.mjs';

test('matches reviewed rules and isolates session data at the HTTP boundary', { timeout: 15_000 }, async () => {
  const claim = {
    entity: 'btc', event: 'touch', windowStart: null, cutoff: '2099-12-01T00:00:00.000Z',
    threshold: '150000', comparator: '>=', unit: 'usd', measurementSource: 'index',
    winningCondition: 'one observation touches', resolutionSource: 'index', jurisdiction: null,
  };
  const market = { marketId: 'm1', status: 'open', closeTime: claim.cutoff, metadata: { rules: 'full rules' } };
  const app = createApp({
    verifiedRules: new Map([['m1', { rules: 'full rules', proposition: claim }]]),
    venue: async (path) => path.startsWith('/markets/') ? market : ({ data: [{ markets: [market] }] }),
  });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  const call = async (path, method = 'GET', input, token) => {
    const response = await fetch(`http://127.0.0.1:${app.address().port}/api${path}`, {
      method, body: JSON.stringify(input), signal: AbortSignal.timeout(3000),
      headers: token ? { Authorization: 'Bearer ' + token } : {},
    });
    return { status: response.status, data: await response.json() };
  };
  try {
    const { data: { token } } = await call('/sessions', 'POST');
    const { data: { token: other } } = await call('/sessions', 'POST');
    assert.equal((await call('/takes/analyze', 'POST', { claim })).data.outcome, 'direct');
    const extracted = (await call('/takes/analyze', 'POST', { input: 'BTC will touch $150k by 2099-12-01' })).data;
    assert.equal(extracted.claim.threshold, '150000');
    assert.equal(extracted.claim.event, 'price_reaches');
    assert.equal(extracted.dateHint.boundary, 'by');
    assert.equal(extracted.direct.length, 0);
    assert.equal((await call('/takes/analyze', 'POST', { input: 'BTC will not touch $150k' })).data.outcome, 'needs_clarification');
    assert.equal((await call('/requests', 'POST', { claim }, token)).status, 409);
    market.metadata.rules = 'amended';
    assert.equal((await call('/takes/analyze', 'POST', { claim })).data.outcome, 'search_incomplete');
    const request = { claim, question: 'Will BTC touch $150,000?', notify: true };
    const a = await call('/requests', 'POST', request, token);
    const b = await call('/requests', 'POST', request, other);
    assert.ok(a.data.id);
    assert.equal(a.data.id, b.data.id);
    await call('/watchlist/m1', 'PUT', undefined, token);
    assert.deepEqual((await call('/watchlist', 'GET', undefined, other)).data, []);
    assert.deepEqual((await call('/watchlist', 'GET', undefined, token)).data, [{ marketId: 'm1' }]);
    const share = await call('/shares', 'POST', { publicSummary: 'Public summary', privateExcerpt: 'secret' }, token);
    const path = '/shares/' + share.data.id;
    assert.deepEqual((await call(path)).data, { summary: 'Public summary' });
    await call(path, 'DELETE', undefined, token);
    assert.equal((await call(path)).status, 404);
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
});
