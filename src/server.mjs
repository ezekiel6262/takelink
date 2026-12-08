import { createServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { matchMarkets } from './matching.mjs';
import { createVenue } from './venue.mjs';
import { parseTake } from './parse-take.mjs';
import { contentDrafts, postTopics, readTakeLink } from './take-link.mjs';
import { interpretPublicContent, searchWorld } from './discovery-integrations.mjs';
import { prepareBuy } from './prepare-buy.mjs';
import { preparePosition } from './prepare-position.mjs';
import { reviewedMarkets } from './reviewed-markets.mjs';

const fields = ['entity', 'event', 'windowStart', 'cutoff', 'threshold',
  'comparator', 'unit', 'measurementSource', 'winningCondition', 'resolutionSource', 'jurisdiction'];

const frontend = new Map([
  ['/', ['index.html', 'text/html']],
  ['/takelink.css', ['takelink.css', 'text/css']],
  ['/favicon.svg', ['takelink-white-mark.svg', 'image/svg+xml']],
  ['/takelink-white-mark.svg', ['takelink-white-mark.svg', 'image/svg+xml']],
  ['/takelink-butter-icon.svg', ['takelink-butter-icon.svg', 'image/svg+xml']],
  ['/wallet-browser.mjs', ['wallet-browser.mjs', 'text/javascript']],
  ['/frontend.mjs', ['frontend.mjs', 'text/javascript']],
]);

function problem(status, message) {
  return Object.assign(new Error(message), { status });
}

function string(value, name, max = 200) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw problem(400, `Provide a valid ${name}.`);
  }
  return value.trim();
}

function proposition(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw problem(400, 'Provide a structured claim.');
  const normalized = {};
  for (const field of fields) {
    if (Object.hasOwn(value, field)) {
      normalized[field] = value[field] === null ? null : string(value[field], field, 500);
    }
  }
  string(normalized.entity, 'entity');
  string(normalized.event, 'event');
  return normalized;
}

async function body(request) {
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 32_768) throw problem(413, 'Request body is too large.');
    chunks.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
    return data;
  } catch {
    throw problem(400, 'Expected a JSON object.');
  }
}

export function createApp({ venue = createVenue(), database = ':memory:', verifiedRules = reviewedMarkets, readOnly = false, sql } = {}) {
  const db = sql ? null : new DatabaseSync(database);
  const schema = `
    CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS saved (
      session_id TEXT, market_id TEXT, PRIMARY KEY (session_id, market_id)
    );
    CREATE TABLE IF NOT EXISTS requests (
      id TEXT PRIMARY KEY, fingerprint TEXT UNIQUE, question TEXT, terms TEXT
    );
    CREATE TABLE IF NOT EXISTS interests (
      request_id TEXT, session_id TEXT, opted_in INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (request_id, session_id)
    );
    CREATE TABLE IF NOT EXISTS shares (id TEXT PRIMARY KEY, owner TEXT, data TEXT);
    CREATE TABLE IF NOT EXISTS request_listings (
      request_id TEXT PRIMARY KEY REFERENCES requests(id), market_id TEXT NOT NULL,
      reviewed_rules TEXT NOT NULL, reviewed_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS public_requests (
      request_id TEXT PRIMARY KEY REFERENCES requests(id)
    );
    CREATE TABLE IF NOT EXISTS request_suggestions (
      request_id TEXT REFERENCES requests(id), url TEXT, session_id TEXT,
      PRIMARY KEY (request_id, url)
    );
  `;
  db?.exec(schema);
  let ready;
  async function query(statement, args) {
    ready ??= sql.transaction(schema.split(';').map((part) => part.trim()).filter(Boolean)
      .map((part) => sql.query(part))).catch((error) => { ready = undefined; throw error; });
    await ready;
    let index = 0;
    return sql.query(statement.replace(/\?/g, () => '$' + ++index), args);
  }
  const get = async (statement, ...args) => sql ? (await query(statement, args))[0] : db.prepare(statement).get(...args);
  const all = (statement, ...args) => sql ? query(statement, args) : db.prepare(statement).all(...args);
  const run = (statement, ...args) => sql ? query(statement, args) : db.prepare(statement).run(...args);

  async function session(req) {
    const token = req.headers.authorization?.match(/^Bearer ([a-f0-9-]{36})$/)?.[1];
    if (!token || !await get('SELECT id FROM sessions WHERE id = ?', token)) throw problem(401, 'A session is required.');
    return token;
  }

  function requireOperator(req) {
    const secret = process.env.TAKELINK_OPERATOR_TOKEN;
    if (!secret || req.headers.authorization !== 'Bearer ' + secret) throw problem(401, 'Operator access is required.');
  }

  async function openListing(marketId) {
    const result = await venue('/markets/' + encodeURIComponent(marketId));
    const market = result.data ?? result;
    const cutoff = typeof market.closeTime === 'number' ? market.closeTime * 1000 : Date.parse(market.closeTime);
    const rules = [market.rulesPrimary, market.rulesSecondary].filter(Boolean).join('\n\n') || market.metadata?.rules;
    if (market.marketId !== marketId || market.status !== 'open' || !Number.isFinite(cutoff)
      || cutoff <= Date.now() || typeof rules !== 'string' || !rules.trim()) {
      throw problem(409, 'The venue could not confirm an open market with readable rules.');
    }
    return rules;
  }

  async function search(query) {
    const result = await venue('/events/search?' + new URLSearchParams({ query }));
    const events = result.data ?? result;
    if (!Array.isArray(events)) throw problem(502, 'Unexpected Jupiter search response.');
    const missing = events.filter((event) => event.eventId && !event.markets?.length).slice(0, 4);
    if (!missing.length) return events;
    const fetched = await Promise.allSettled(missing.map(async (event) => {
      const response = await venue('/events/' + encodeURIComponent(event.eventId) + '/markets?start=0&end=20');
      const markets = response.data ?? response;
      if (!Array.isArray(markets)) throw problem(502, 'Unexpected Jupiter event market response.');
      return [event.eventId, markets];
    }));
    const hydrated = new Map(fetched.filter((result) => result.status === 'fulfilled').map((result) => result.value));
    return events.map((event) => hydrated.has(event.eventId) ? { ...event, markets: hydrated.get(event.eventId) } : event);
  }

  async function analyze(claim, searchText = claim.entity) {
    const coverage = { complete: false, venues: ['jupiter'], searchedAt: new Date().toISOString() };
    function toCandidate(market, eventTitle) {
      const reviewed = verifiedRules.get(market.marketId);
      const rules = [market.rulesPrimary, market.rulesSecondary].filter(Boolean).join('\n\n') || market.metadata?.rules;
      const closesAt = typeof market.closeTime === 'number'
        ? new Date(market.closeTime * 1000).toJSON() : market.closeTime;
      const rulesVerified = Boolean(reviewed && typeof rules === 'string' && (reviewed.ruleHash
        ? market.title === reviewed.title && Date.parse(closesAt) === Date.parse(reviewed.closesAt)
          && createHash('sha256').update(rules).digest('hex') === reviewed.ruleHash
        : reviewed.rules === rules));
      return { id: market.marketId, title: market.title, status: market.status, eventTitle,
        closesAt, proposition: rulesVerified ? reviewed.proposition : {}, rulesVerified, pricing: market.pricing };
    }
    const lookup = async (id) => {
      const response = await venue('/markets/' + encodeURIComponent(id));
      return response.data ?? response;
    };
    const reviewedIds = [...verifiedRules].filter(([, record]) => record.proposition.entity === claim.entity
      && (!record.closesAt || Date.parse(record.closesAt) > Date.now()))
      .sort(([, a], [, b]) => Number(b.proposition.cutoff === claim.cutoff) - Number(a.proposition.cutoff === claim.cutoff))
      .slice(0, 3);
    const exact = reviewedIds.find(([, record]) => fields.every((field) => claim[field] === record.proposition[field]));
    let first;
    if (exact) {
      try {
        first = await lookup(exact[0]);
        const result = matchMarkets(claim, [toCandidate(first)], coverage);
        if (result.direct.length) return { ...result, unverifiedCandidates: [] };
      } catch {}
    }
    const [venueSearch, ...lookups] = await Promise.allSettled([search(searchText), ...reviewedIds.map(async ([id]) => {
      return first?.marketId === id ? first : lookup(id);
    })]);
    const details = lookups.filter((entry) => entry.status === 'fulfilled').map((entry) => entry.value);
    if (venueSearch.status === 'rejected' && !details.length) throw venueSearch.reason;
    const events = venueSearch.value ?? [];
    const titles = new Map();
    const inventory = events.flatMap((event) => (event.markets ?? []).map((market) => {
      titles.set(market.marketId, event.metadata?.title ?? event.title);
      return market;
    }));
    const seen = new Set();
    const markets = [...details, ...inventory]
      .filter((market) => typeof market.marketId === 'string')
      .filter((market) => {
        if (seen.has(market.marketId)) return false;
        seen.add(market.marketId);
        return true;
      })
      .map((market) => toCandidate(market, titles.get(market.marketId)));
    return {
      ...matchMarkets(claim, markets, coverage),
      unverifiedCandidates: markets.filter((market) => !market.rulesVerified && market.status === 'open'
        && Date.parse(market.closesAt) > Date.now()).slice(0, 20),
    };
  }

  const app = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    const send = (status, data) => { res.statusCode = status; res.end(JSON.stringify(data)); };
    try {
      const url = new URL(req.url, 'http://localhost');
      const asset = req.method === 'GET' && frontend.get(url.pathname);
      if (asset) {
        res.setHeader('Content-Type', asset[1] + '; charset=utf-8');
        return res.end(readFileSync(new URL('../public/' + asset[0], import.meta.url)));
      }
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts[0] !== 'api') return send(404, { error: 'Route not found.' });
      const route = req.method + ' ' + url.pathname;
      if (route === 'GET /api/health') {
        const orderPreparation = Boolean(process.env.JUPITER_API_KEY) && !readOnly;
        const walletSubmission = process.env.TAKELINK_ENABLE_WALLET_SUBMISSION === 'true' && orderPreparation;
        return send(200, { status: 'ok', execution: walletSubmission ? 'phantom' : 'disabled',
          readOnly, walletSubmission, orderPreparation });
      }
      if (route === 'POST /api/orders/prepare') {
        if (!process.env.JUPITER_API_KEY || readOnly) throw problem(503, 'Order preparation is unavailable.');
        await session(req);
        return send(200, await prepareBuy(venue, await body(req)));
      }
      if (route === 'POST /api/positions/prepare') {
        if (!process.env.JUPITER_API_KEY || readOnly) throw problem(503, 'Position preparation is unavailable.');
        await session(req);
        return send(200, await preparePosition(venue, await body(req)));
      }
      if (req.method === 'GET' && parts.length === 4 && parts[1] === 'orders' && parts[2] === 'status') {
        const orderPubkey = parts[3];
        if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(orderPubkey)) throw problem(400, 'Enter a valid Solana order account address.');
        if (!process.env.JUPITER_API_KEY) throw problem(503, 'Order tracking is awaiting Jupiter credentials.');
        await session(req);
        const result = await venue('/orders/status/' + orderPubkey);
        const order = result.data ?? result;
        if (order.orderPubkey !== orderPubkey || typeof order.status !== 'string') throw problem(502, 'Jupiter returned an unexpected order status.');
        return send(200, { status: order.status, latestSignature: order.latestSignature ?? null });
      }
      if (readOnly && (['sessions', 'watchlist', 'requests', 'shares', 'internal'].includes(parts[1]))) {
        return send(503, { error: 'Saved data is unavailable in this preview.' });
      }
      if (route === 'POST /api/sessions') {
        const token = randomUUID();
        await run('INSERT INTO sessions VALUES (?)', token);
        return send(201, { token });
      }
      if (route === 'GET /api/markets') {
        const query = url.searchParams.get('query');
        return send(200, query ? await search(string(query, 'query')) : await venue('/events?filter=trending&includeMarkets=true&start=0&end=20'));
      }
      if (route === 'POST /api/takes/analyze') {
        const input = await body(req);
        if (input.claim !== undefined) return send(200, await analyze(proposition(input.claim)));
        const value = string(input.input, 'take or excerpt', 8000);
        const source = await readTakeLink(value.trim());
        if (['post', 'article'].includes(source?.kind) && input.searchTerms === undefined) {
          const parsed = parseTake(source.text);
          if (parsed.claim) return send(200, { ...await analyze(parsed.claim), ...parsed, source });
          const words = source.text.match(/[\p{L}\p{N}]+/gu) ?? [];
          const phrase = words.filter((word) => word.length > 2 && !/^(the|and|that|this|will|with|from|have|what|about|think|could|would|should|for|are)$/i.test(word)).slice(0, 4).join(' ').slice(0, 120);
          const topics = [...new Set([...await interpretPublicContent(source.text), ...postTopics(source.text)])].slice(0, 4);
          if (!topics.length && phrase) topics.push(phrase);
          if (topics.length) {
            const [searches, world] = await Promise.all([
              Promise.allSettled(topics.map((topic) => analyze({}, topic))),
              Promise.all(topics.map((topic) => searchWorld(topic))),
            ]);
            const topicResults = topics.map((topic, index) => {
              const result = searches[index];
              const terms = topic.toLowerCase() === 'nvidia' ? ['nvidia', 'nvda']
                : topic.toLowerCase() === 'sandisk' ? ['sandisk', 'sndk'] : [topic.toLowerCase()];
              const markets = result.value?.unverifiedCandidates ?? [];
              const normalize = (value) => ' ' + String(value ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' ';
              const hasTopic = (value) => terms.some((term) => normalize(value).includes(normalize(term)));
              const ranked = markets.map((market) => ({ market, score: 2 * Number(hasTopic(market.eventTitle)) + Number(hasTopic(market.title)) }));
              return { topic, world: world[index], unavailable: result.status === 'rejected',
                markets: ranked.filter(({ score }) => score > 0).sort((a, b) => b.score - a.score).slice(0, 6).map(({ market }) => market) };
            });
            return send(200, { source, outcome: 'topic_search', topicResults, drafts: contentDrafts(source.text, topics) });
          }
        }
        if (source && input.searchTerms === undefined) {
          return send(200, { outcome: 'needs_clarification', source });
        }
        const parsed = parseTake(value);
        if (!parsed.claim) {
          if (input.searchTerms !== undefined) {
            const terms = string(input.searchTerms, 'approved market search terms', 120);
            const [candidates, world] = await Promise.all([analyze({}, terms), searchWorld(terms)]);
            return send(200, { ...candidates, ...parsed, world, outcome: 'search_incomplete' });
          }
          const suggestedTopics = postTopics(value);
          return send(200, { outcome: 'needs_clarification', ...parsed, suggestedTopics,
            drafts: contentDrafts(value, suggestedTopics),
            message: 'Edit the question or provide a short public search phrase to find candidate markets.' });
        }
        return send(200, { ...await analyze(parsed.claim), ...parsed });
      }
      if (parts[1] === 'markets' && parts.length === 3 && req.method === 'GET') {
        return send(200, await venue('/markets/' + encodeURIComponent(parts[2])));
      }
      if (parts[1] === 'markets' && parts.length === 4 && parts[3] === 'orderbook' && req.method === 'GET') {
        return send(200, await venue('/orderbook/' + encodeURIComponent(parts[2])));
      }
      if (route === 'GET /api/watchlist') {
        return send(200, await all('SELECT market_id AS "marketId" FROM saved WHERE session_id = ?', await session(req)));
      }
      if (parts[1] === 'watchlist' && parts.length === 3 && ['PUT', 'DELETE'].includes(req.method)) {
        const id = await session(req);
        const market = string(parts[2], 'market ID');
        if (req.method === 'PUT') await run('INSERT INTO saved VALUES (?, ?) ON CONFLICT DO NOTHING', id, market);
        else await run('DELETE FROM saved WHERE session_id = ? AND market_id = ?', id, market);
        return send(200, { saved: req.method === 'PUT' });
      }
      if (route === 'GET /api/portfolio') {
        const owner = url.searchParams.get('owner') ?? '';
        if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(owner)) throw problem(400, 'Provide a Solana wallet address.');
        return send(200, await venue('/positions?' + new URLSearchParams({ ownerPubkey: owner })));
      }
      if (route === 'GET /api/request-board') {
        const query = (url.searchParams.get('q') ?? '').trim().toLowerCase().slice(0, 120);
        const rows = await all(`SELECT requests.id, requests.question, requests.terms, request_listings.market_id
          FROM public_requests JOIN requests ON requests.id = public_requests.request_id
          LEFT JOIN request_listings ON request_listings.request_id = requests.id
          WHERE LOWER(requests.question) LIKE ? OR LOWER(requests.terms) LIKE ?
          ORDER BY CASE WHEN request_listings.market_id IS NULL THEN 1 ELSE 0 END, requests.question, requests.id LIMIT 60`, '%' + query + '%', '%' + query + '%');
        const suggestions = await all('SELECT request_id, url FROM request_suggestions ORDER BY url LIMIT 600');
        return send(200, rows.map(({ id, question, terms, market_id }) => ({
          id, question, terms: JSON.parse(terms), marketId: market_id,
          suggestions: suggestions.filter((item) => item.request_id === id).slice(0, 5).map((item) => item.url),
        })));
      }
      if (req.method === 'POST' && parts[1] === 'request-board' && parts[3] === 'suggestions' && parts.length === 4) {
        if (readOnly) throw problem(503, 'Market suggestions are unavailable.');
        const owner = await session(req);
        const requestId = parts[2];
        if (!await get('SELECT request_id FROM public_requests WHERE request_id = ?', requestId)) throw problem(404, 'Public request not found.');
        const input = await body(req);
        const value = string(input.url, 'listing URL', 1000);
        let listing;
        try { listing = new URL(value); } catch { throw problem(400, 'Enter a valid HTTPS listing URL.'); }
        if (listing.protocol !== 'https:' || listing.username || listing.password) throw problem(400, 'Enter a valid HTTPS listing URL.');
        const existing = await get('SELECT url FROM request_suggestions WHERE request_id = ? AND session_id = ?', requestId, owner);
        if (existing && existing.url !== listing.href) throw problem(409, 'You already suggested a link for this request.');
        await run('INSERT INTO request_suggestions VALUES (?, ?, ?) ON CONFLICT DO NOTHING', requestId, listing.href, owner);
        return send(200, { url: listing.href, status: 'suggested' });
      }
      if (route === 'GET /api/requests') {
        const owner = await session(req);
        const requests = await all(`SELECT requests.id, requests.question, requests.terms, interests.opted_in, request_listings.reviewed_at, public_requests.request_id AS public_id
          FROM interests JOIN requests ON requests.id = interests.request_id
          LEFT JOIN request_listings ON request_listings.request_id = requests.id
          LEFT JOIN public_requests ON public_requests.request_id = requests.id
          WHERE interests.session_id = ? ORDER BY requests.question, requests.id LIMIT 100`, owner);
        return send(200, requests.map(({ id, question, terms, opted_in, reviewed_at, public_id }) => ({
          id, question, cutoff: JSON.parse(terms).cutoff, listingInterest: Number(opted_in) === 1, published: Boolean(public_id),
          listingReviewedAt: reviewed_at ?? null,
        })));
      }
      if (req.method === 'PUT' && parts[1] === 'requests' && parts[3] === 'publication' && parts.length === 4) {
        const owner = await session(req);
        const id = parts[2];
        if (!await get('SELECT request_id FROM interests WHERE request_id = ? AND session_id = ?', id, owner)) {
          throw problem(404, 'Market request not found.');
        }
        await run('INSERT INTO public_requests VALUES (?) ON CONFLICT DO NOTHING', id);
        return send(200, { published: true });
      }
      if (req.method === 'GET' && parts.length === 4 && parts[1] === 'requests' && parts[3] === 'listing') {
        const owner = await session(req);
        const listing = await get(`SELECT request_listings.market_id, request_listings.reviewed_rules
          FROM interests JOIN request_listings ON request_listings.request_id = interests.request_id
          WHERE interests.request_id = ? AND interests.session_id = ?`, parts[2], owner);
        if (!listing) throw problem(404, 'No reviewed listing found for this request.');
        if (await openListing(listing.market_id) !== listing.reviewed_rules) {
          throw problem(409, 'Market rules changed after review. The listing needs a new review.');
        }
        return send(200, { marketId: listing.market_id });
      }
      if (req.method === 'PATCH' && parts.length === 3 && parts[1] === 'requests') {
        const owner = await session(req);
        const { listingInterest } = await body(req);
        if (typeof listingInterest !== 'boolean') throw problem(400, 'Provide a listing-interest preference.');
        const updated = await get(`UPDATE interests SET opted_in = ?
          WHERE request_id = ? AND session_id = ? RETURNING request_id`,
        Number(listingInterest), parts[2], owner);
        if (!updated) throw problem(404, 'Market request not found in this session.');
        return send(200, { listingInterest });
      }
      if (route === 'POST /api/requests') {
        const owner = await session(req);
        const input = await body(req);
        const claim = proposition(input.claim);
        for (const field of ['cutoff', 'winningCondition', 'resolutionSource']) string(claim[field], field, 500);
        if (!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(claim.cutoff)
          || !Number.isFinite(Date.parse(claim.cutoff))) throw problem(400, 'Use a cutoff with an explicit time zone.');
        claim.cutoff = new Date(claim.cutoff).toISOString();
        const analysis = await analyze(claim);
        if (analysis.direct.length) return send(409, { error: 'A verified live match exists.', direct: analysis.direct });
        const question = string(input.question, 'binary question', 500);
        // Incomplete terms get a distinct request pending review.
        const fingerprint = fields.every((field) => Object.hasOwn(claim, field)) ? JSON.stringify(claim) : randomUUID();
        const { id } = await get(`INSERT INTO requests VALUES (?, ?, ?, ?)
          ON CONFLICT(fingerprint) DO UPDATE SET fingerprint = excluded.fingerprint RETURNING id`,
          randomUUID(), fingerprint, question, JSON.stringify(claim));
        await run(`INSERT INTO interests VALUES (?, ?, ?)
          ON CONFLICT(request_id, session_id) DO UPDATE SET opted_in = excluded.opted_in`,
          id, owner, Number(input.notify === true));
        if (input.publish === true) await run('INSERT INTO public_requests VALUES (?) ON CONFLICT DO NOTHING', id);
        return send(200, { id, status: 'requested', optInRecorded: input.notify === true, coverage: analysis.coverage });
      }
      if (req.method === 'PUT' && parts.length === 5 && parts[1] === 'internal'
        && parts[2] === 'requests' && parts[4] === 'listing') {
        requireOperator(req);
        const requestId = parts[3];
        if (!await get('SELECT id FROM requests WHERE id = ?', requestId)) throw problem(404, 'Market request not found.');
        const input = await body(req);
        const marketId = string(input.marketId, 'market ID', 100);
        if (!/^[\w-]+$/.test(marketId) || input.confirmTermsMatch !== true
            || typeof input.reviewedRules !== 'string' || !input.reviewedRules.trim()) {
          throw problem(400, 'Provide the market ID, reviewed venue rules, and confirmation that the terms match.');
        }
        const rules = await openListing(marketId);
        if (rules !== input.reviewedRules) throw problem(409, 'Live venue rules differ from the reviewed copy.');
        const reviewedAt = new Date().toISOString();
        await run(`INSERT INTO request_listings VALUES (?, ?, ?, ?)
          ON CONFLICT(request_id) DO UPDATE SET market_id = excluded.market_id,
          reviewed_rules = excluded.reviewed_rules, reviewed_at = excluded.reviewed_at`,
        requestId, marketId, rules, reviewedAt);
        return send(200, { requestId, marketId, reviewedAt });
      }
      if (route === 'GET /api/internal/request-counts') {
        requireOperator(req);
        const report = await all(`SELECT requests.id, requests.question, requests.terms, COUNT(*) AS sessions, SUM(interests.opted_in) AS "notificationOptIns"
          FROM requests JOIN interests ON interests.request_id = requests.id
          GROUP BY requests.id, requests.question, requests.terms ORDER BY SUM(interests.opted_in) DESC, requests.id LIMIT 100`);
        return send(200, report.map(({ id, question, terms, sessions, notificationOptIns }) => ({
          id, question, cutoff: JSON.parse(terms).cutoff, sessions: Number(sessions),
          notificationOptIns: Number(notificationOptIns),
        })));
      }
      if (route === 'POST /api/shares') {
        const owner = await session(req);
        const input = await body(req);
        const data = { summary: string(input.publicSummary, 'approved public summary', 500) };
        if (input.marketId !== undefined) {
          const marketId = string(input.marketId, 'market ID');
          if (!/^[A-Za-z0-9_-]+$/.test(marketId)) throw problem(400, 'Invalid market ID.');
          data.marketId = marketId;
        }
        const id = randomUUID();
        await run('INSERT INTO shares VALUES (?, ?, ?)', id, owner, JSON.stringify(data));
        return send(201, { id, path: '/api/shares/' + id });
      }
      if (parts[1] === 'shares' && parts.length === 3) {
        if (req.method === 'GET') {
          const row = await get('SELECT data FROM shares WHERE id = ?', parts[2]);
          if (row) return send(200, JSON.parse(row.data));
        }
        if (req.method === 'DELETE') {
          await run('DELETE FROM shares WHERE id = ? AND owner = ?', parts[2], await session(req));
          return send(200, { revoked: true });
        }
      }
      return send(404, { error: 'Route not found.' });
    } catch (error) {
      return send(error.status ?? 500, { error: error.status ? error.message : 'Request could not be completed.' });
    }
  });
  app.on('close', () => db?.close());
  return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rulesFile = process.env.TAKELINK_REVIEWED_RULES;
  const verifiedRules = rulesFile ? new Map(Object.entries(JSON.parse(readFileSync(rulesFile, 'utf8')))) : reviewedMarkets;
  createApp({ database: process.env.TAKELINK_DB ?? 'takelink.sqlite', verifiedRules })
    .listen(Number(process.env.PORT ?? 3000), '127.0.0.1', () => console.log('TakeLink API ready.'));
}
