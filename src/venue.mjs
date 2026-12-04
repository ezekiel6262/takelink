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
      throw Object.assign(new Error('Jupiter inventory or market data is unavailable.'), { status: 502 });
    }
    return response.json();
  };
}
