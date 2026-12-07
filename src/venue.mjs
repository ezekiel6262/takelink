const base = 'https://api.jup.ag/prediction/v1';

export function createVenue({ key = process.env.JUPITER_API_KEY, fetcher = fetch } = {}) {
  return async function venue(path, order, method = order ? 'POST' : 'GET') {
    const allowedWrite = (method === 'POST' && (path === '/orders' || /^\/positions\/[A-Za-z0-9]+\/claim$/.test(path)))
      || (method === 'DELETE' && /^\/positions\/[A-Za-z0-9]+$/.test(path));
    if (method !== 'GET' && (!allowedWrite || !key)) {
      throw Object.assign(new Error('Order preparation requires a Jupiter API key.'), { status: 503 });
    }
    const response = await fetcher(base + path, {
      method,
      headers: { ...(key && { 'x-api-key': key }), ...(order && { 'Content-Type': 'application/json' }) },
      body: order ? JSON.stringify(order) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    }).catch((cause) => {
      throw Object.assign(new Error('TakeLink could not reach Jupiter. Try again when the venue connection is available.', { cause }), { status: 502 });
    });
    if (!response.ok) {
      if (response.status === 429) {
        throw Object.assign(new Error('Jupiter is rate limiting requests. Wait a moment and try again.'), { status: 503 });
      }
      if (response.status === 451 || response.status === 403 && method !== 'GET') {
        throw Object.assign(new Error('Jupiter denied this trading request. Check venue eligibility and API permissions.'), { status: 403 });
      }
      if (method !== 'GET' && (response.status === 400 || response.status === 422)) {
        const details = await response.json().catch(() => ({}));
        const reason = String(details?.message ?? details?.error ?? '');
        if (/insufficient|balance|insufficient_funds/i.test(reason)) {
          throw Object.assign(new Error('Jupiter could not prepare this transaction because the wallet balance is insufficient.'), { status: 422 });
        }
        throw Object.assign(new Error('Jupiter rejected transaction preparation. Check the wallet, order amount, and market status.'), { status: 422 });
      }
      if (path === '/trading-status') {
        throw Object.assign(new Error('Jupiter trading status is unavailable. Try preparing the transaction again shortly.'), { status: 503 });
      }
      if (method !== 'GET') {
        throw Object.assign(new Error('Jupiter could not prepare the unsigned transaction.'), { status: 502 });
      }
      throw Object.assign(new Error('Jupiter inventory or market data is unavailable.'), { status: 502 });
    }
    return response.json();
  };
}
