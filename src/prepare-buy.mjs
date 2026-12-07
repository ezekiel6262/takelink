const usdc = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const publicKey = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

function microUsd(value) {
  return typeof value === 'string' && /^\d{1,18}$/.test(value) ? value : null;
}

export async function prepareBuy(venue, input, now = Date.now()) {
  const { marketId, ownerPubkey, side, amount } = input;
  if (typeof marketId !== 'string' || !/^[\w-]{1,100}$/.test(marketId)
      || typeof ownerPubkey !== 'string' || !publicKey.test(ownerPubkey)
      || (side !== 'yes' && side !== 'no')) fail(400, 'Provide a market, public Solana address and YES or NO side.');
  if (typeof amount !== 'string' || !/^\d{1,9}(\.\d{1,6})?$/.test(amount)) fail(400, 'Enter a USDC amount with up to six decimals.');
  const [whole, fractional = ''] = amount.split('.');
  const deposit = BigInt(whole) * 1_000_000n + BigInt(fractional.padEnd(6, '0'));
  if (deposit < 5_000_000n) fail(400, 'Jupiter requires at least 5 USDC.');
  const marketResponse = await venue('/markets/' + encodeURIComponent(marketId));
  const market = marketResponse.data ?? marketResponse;
  const cutoff = typeof market.closeTime === 'number' ? market.closeTime * 1000 : Date.parse(market.closeTime);
  if (market.status !== 'open' || !Number.isFinite(cutoff) || cutoff <= now) fail(409, 'This market is closed to new orders.');
  const statusResponse = await venue('/trading-status');
  if ((statusResponse.data ?? statusResponse).trading_active !== true) fail(409, 'Jupiter is not accepting new orders.');
  const result = await venue('/orders', {
    ownerPubkey, marketId, isYes: side === 'yes', isBuy: true,
    depositAmount: String(deposit), depositMint: usdc,
  });
  if (result.executionModel || result.execution?.context) {
    fail(409, 'This market uses a Jupiter execution flow that TakeLink does not yet support.');
  }
  const signers = result.requiredSigners ?? result.order?.requiredSigners;
  if (typeof result.transaction !== 'string' || !result.transaction
      || !publicKey.test(result.order?.orderPubkey ?? '')
      || !Array.isArray(signers) || !signers.includes(ownerPubkey)) fail(502, 'Jupiter returned an incomplete unsigned order.');
  return {
    state: 'unsigned', side, amount, marketId, transaction: result.transaction,
    reviewExpiresAt: now + 30_000,
    expiresAtBlockHeight: result.txMeta?.lastValidBlockHeight ?? null,
    orderPubkey: result.order.orderPubkey,
    estimatedContracts: result.order.contractsDecimal ?? null,
    quote: {
      orderCostMicroUsd: microUsd(result.order.orderCostUsd),
      maxPriceMicroUsd: microUsd(result.order.maxBuyPriceUsd),
      protocolFeeMicroUsd: microUsd(result.order.estimatedProtocolFeeUsd),
      venueFeeMicroUsd: microUsd(result.order.estimatedVenueFeeUsd),
      totalFeeMicroUsd: microUsd(result.order.estimatedTotalFeeUsd),
    },
  };
}
