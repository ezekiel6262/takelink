const pubkey = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
function fail(status, message) { throw Object.assign(new Error(message), { status }); }

export async function preparePosition(venue, input, now = Date.now()) {
  const { action, ownerPubkey, positionPubkey } = input;
  if (!pubkey.test(ownerPubkey ?? '') || !pubkey.test(positionPubkey ?? '')
      || !['sell', 'claim'].includes(action)) fail(400, 'Provide a valid position, public wallet address and action.');
  const path = '/positions/' + positionPubkey;
  const raw = await venue(path);
  const position = raw.data ?? raw;
  if (position.pubkey !== positionPubkey || position.ownerPubkey !== ownerPubkey) fail(404, 'Position was not found for this wallet.');
  if (action === 'claim' && (position.claimable !== true || position.claimed === true)) {
    fail(409, 'This position has no payout available to claim.');
  }
  if (action === 'sell') {
    const marketId = position.marketId;
    if (typeof marketId !== 'string' || !/^[\w-]{1,100}$/.test(marketId)) fail(502, 'Position market unavailable.');
    const rawMarket = await venue('/markets/' + marketId);
    const market = rawMarket.data ?? rawMarket;
    const exchange = await venue('/trading-status');
    if (market.status !== 'open' || (exchange.data ?? exchange).trading_active !== true) fail(409, 'Selling is unavailable for this market.');
  }
  const result = action === 'claim' ? await venue(path + '/claim', { ownerPubkey })
    : await venue(path, { ownerPubkey }, 'DELETE');
  if (typeof result.transaction !== 'string' || !result.transaction) fail(502, 'Jupiter returned no unsigned transaction.');
  return { state: 'unsigned', action, transaction: result.transaction, reviewExpiresAt: now + 30_000,
    orderPubkey: result.order?.orderPubkey ?? null, contracts: position.contractsDecimal ?? null,
    payoutMicroUsd: action === 'claim' ? position.payoutUsd ?? null : null };
}
