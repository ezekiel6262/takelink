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
  const venueCalls = [];
  const app = createApp({
    verifiedRules: new Map([['m1', { rules: 'full rules', proposition: claim }]]),
    venue: async (path) => {
      venueCalls.push(path);
      return path.startsWith('/markets/') ? market : ({ data: [{ markets: [market, {
        marketId: 'm2', title: 'Club wins the league', status: 'open', closeTime: claim.cutoff,
      }] }] });
    },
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
  const previousOperatorToken = process.env.TAKELINK_OPERATOR_TOKEN;
  process.env.TAKELINK_OPERATOR_TOKEN = 'local-operator-test';
  try {
    const { data: { token } } = await call('/sessions', 'POST');
    const { data: { token: other } } = await call('/sessions', 'POST');
    assert.equal((await call('/takes/analyze', 'POST', { claim })).data.outcome, 'direct');
    assert.ok(venueCalls.includes('/events/search?query=btc'));
    const broad = (await call('/takes/analyze', 'POST', { input: 'A private excerpt', searchTerms: 'Manchester City' })).data;
    assert.equal(broad.outcome, 'search_incomplete');
    assert.equal(broad.direct.length, 0);
    assert.equal(broad.unverifiedCandidates[0].id, 'm2');
    assert.equal(venueCalls.at(-1), '/events/search?query=Manchester+City');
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
    assert.deepEqual((await call('/request-board', 'GET')).data, []);
    const shared = await call('/requests', 'POST', { ...request, publish: true }, token);
    const board = await call('/request-board?q=BTC', 'GET');
    assert.equal(board.data[0].id, shared.data.id);
    const suggestion = '/request-board/' + shared.data.id + '/suggestions';
    assert.equal((await call(suggestion, 'POST', { url: 'javascript:alert(1)' }, other)).status, 400);
    assert.equal((await call(suggestion, 'POST', { url: 'https://example.com/market' }, other)).status, 200);
    assert.deepEqual((await call('/request-board', 'GET')).data[0].suggestions, ['https://example.com/market']);
    const ownRequests = await call('/requests', 'GET', undefined, token);
    assert.equal(ownRequests.data[0].question, request.question);
    assert.deepEqual((await call('/requests', 'GET', undefined, other)).data, []);
    const attach = '/internal/requests/' + a.data.id + '/listing';
    const lookup = '/requests/' + a.data.id + '/listing';
    const listing = { marketId: 'm1', reviewedRules: 'amended', confirmTermsMatch: true };
    assert.equal((await call(attach, 'PUT', listing, token)).status, 401);
    assert.equal((await call(attach, 'PUT', { ...listing, reviewedRules: 'old rules' }, 'local-operator-test')).status, 409);
    assert.equal((await call(attach, 'PUT', listing, 'local-operator-test')).status, 200);
    assert.equal((await call(lookup, 'GET', undefined, other)).status, 404);
    assert.deepEqual((await call(lookup, 'GET', undefined, token)).data, { marketId: 'm1' });
    market.metadata.rules = 'changed after review';
    assert.equal((await call(lookup, 'GET', undefined, token)).status, 409);
    assert.equal((await call('/requests/' + a.data.id, 'PATCH', { listingInterest: false }, other)).status, 404);
    assert.deepEqual((await call('/requests/' + a.data.id, 'PATCH', { listingInterest: false }, token)).data,
      { listingInterest: false });
    assert.equal((await call('/requests', 'GET', undefined, token)).data[0].listingInterest, false);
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
    if (previousOperatorToken === undefined) delete process.env.TAKELINK_OPERATOR_TOKEN;
    else process.env.TAKELINK_OPERATOR_TOKEN = previousOperatorToken;
    await new Promise((resolve) => app.close(resolve));
  }
});
