const view = document.querySelector('#view');
const ticker = document.querySelector('#live-ticker');
let homeFeed;
let session = localStorage.getItem('takelink-session');
let revision = 0;

async function api(path, method = 'GET', input) {
  const response = await fetch('/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: 'Bearer ' + session } : {}) },
    body: JSON.stringify(input),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

function node(tag, value, parent, className) {
  const el = document.createElement(tag);
  if (value) el.textContent = value;
  if (className) el.className = className;
  parent.append(el);
  return el;
}

async function ensureSession() {
  if (!session) {
    session = (await api('/sessions', 'POST')).token;
    localStorage.setItem('takelink-session', session);
  }
}

async function save(id) {
  await ensureSession();
  await api('/watchlist/' + encodeURIComponent(id), 'PUT');
}

function requestMarket(parent, claim, topics = [], drafts = []) {
  const details = node('details', '', parent, 'work-panel cocoa-request');
  node('summary', 'Request a market', details);
  const heading = node('h2', 'Ask for ', details);
  node('em', 'this market.', heading);
  node('p', 'Review the question and rules before sharing your proposal.', details);
  const suggestions = topics.length || drafts.length ? node('div', '', details, 'example-takes') : null;
  const request = node('form', '', details, 'field stacked-form');
  const inputs = {};
  for (const [key, label] of [['question', 'Public market question'], ['entity', 'Entity'],
    ['event', 'Event'], ['cutoff', 'Cutoff with time zone'],
    ['winningCondition', 'What makes YES win?'], ['resolutionSource', 'Proposed resolution source']]) {
    const field = node('label', label, request);
    const input = node('input', '', field);
    input.required = true;
    input.maxLength = 500;
    input.value = key === 'question' || key === 'cutoff' ? '' : claim?.[key] ?? '';
    const prompts = {
      question: 'Will [entity] reach [measurable outcome] by [date]?',
      cutoff: '2027-12-31T23:59:59Z',
      winningCondition: 'Specify the metric, threshold, and how to measure it',
      resolutionSource: 'Name the public report, dataset, or official announcement',
    };
    if (prompts[key]) input.placeholder = prompts[key];
    inputs[key] = input;
  }
  if (suggestions) {
    const cutoff = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10) + 'T23:59:59Z';
    const date = cutoff.slice(0, 10);
    const ideas = topics.includes('NVIDIA') && topics.includes('SanDisk') ? [{
      entity: 'NVIDIA and SanDisk', event: 'Relative stock performance',
      question: 'Will NVIDIA outperform SanDisk by ' + date + '?', cutoff,
      winningCondition: 'NVDA has a higher percentage return than SNDK, using split-adjusted closing prices for the last completed trading session before listing and before the UTC cutoff.',
      resolutionSource: 'Nasdaq historical closing prices for NVDA and SNDK',
    }] : [];
    if (topics.includes('Murmur Exchange')) ideas.push({
      entity: 'Murmur Exchange', event: 'Listed index count', cutoff,
      question: 'Will Murmur list at least 25 active indexes by ' + date + '?',
      winningCondition: 'At the cutoff, Murmur lists at least 25 distinct active indexes. Count each index once by its Base contract address. Exclude delisted indexes and test deployments.',
      resolutionSource: 'Proposed: timestamped Murmur index directory with Base contract addresses',
    });
    if (topics.includes('CHIPS2')) ideas.push({
      entity: 'CHIPS2', event: 'Holder count on Base', cutoff,
      question: 'Will CHIPS2 have at least 500 holders on Base by ' + date + '?',
      winningCondition: 'At the last finalized Base block at or before the cutoff, at least 500 distinct addresses have a positive CHIPS2 balance. Count addresses once and exclude the zero address. Confirm the CHIPS2 contract before listing.',
      resolutionSource: 'Proposed: Base token balances for the verified CHIPS2 contract at the cutoff block',
    }, {
      entity: 'CHIPS2 and a comparison index', event: 'Relative index performance', cutoff,
      question: 'Will CHIPS2 outperform the selected Murmur index by ' + date + '?',
      winningCondition: 'CHIPS2 has a higher percentage change in USDC-denominated net asset value per token than the comparison index, measured at the same minutes at listing and at cutoff. Specify both Base contract addresses and the valuation method before listing. A tie resolves NO.',
      resolutionSource: 'Proposed: a historical index valuation feed covering both verified Base contracts',
    });
    ideas.push(...drafts);
    if (!ideas.length) {
      node('p', 'Write one observable outcome. Set a deadline and name the public source that can confirm it.', suggestions);
    }
    for (const idea of ideas) {
      const use = node('button', idea.question, suggestions);
      use.type = 'button';
      use.onclick = () => {
        for (const [key, value] of Object.entries(idea)) inputs[key].value = value;
        inputs.question.focus();
      };
    }
  }
  const visibility = node('label', '', request);
  const publish = node('input', '', visibility);
  publish.type = 'checkbox';
  visibility.append(' Publish the question and rules on Explore requests');
  node('button', 'Review request', request, 'btn dark');
  const preview = node('section', '', details, 'cocoa-request-preview');
  preview.hidden = true;
  const message = node('p', '', details);
  message.setAttribute('role', 'status');
  request.addEventListener('submit', (event) => {
    event.preventDefault();
    const { question, ...terms } = Object.fromEntries(Object.entries(inputs).map(([key, input]) => [key, input.value.trim()]));
    const incomplete = Object.values(inputs).find((input) => !input.value.trim() || /\[[^\]]+\]/.test(input.value));
    if (incomplete) {
      message.textContent = 'Replace the bracketed details before reviewing your request.';
      incomplete.focus();
      return;
    }
    const isPublic = publish.checked;
    preview.replaceChildren();
    message.textContent = '';
    request.hidden = true;
    if (suggestions) suggestions.hidden = true;
    preview.hidden = false;
    const title = node('h3', question, preview);
    title.tabIndex = -1;
    title.focus();
    const rules = node('dl', '', preview);
    for (const [label, value] of [
      ['Subject', terms.entity], ['Event', terms.event], ['Cutoff', terms.cutoff],
      ['YES resolves if', terms.winningCondition], ['Proposed resolution source', terms.resolutionSource],
      ['Visibility', isPublic ? 'Public on Explore requests' : 'Private in your Watchlist'],
    ]) {
      node('dt', label, rules);
      node('dd', value, rules);
    }
    const edit = node('button', 'Edit draft', preview, 'btn ghost');
    edit.onclick = () => {
      preview.hidden = true;
      request.hidden = false;
      if (suggestions) suggestions.hidden = false;
      inputs.question.focus();
    };
    const submit = node('button', 'Submit request', preview, 'btn dark');
    submit.onclick = async () => {
      submit.disabled = edit.disabled = true;
      try {
        await ensureSession();
        await api('/requests', 'POST', { question, claim: { ...claim, ...terms }, publish: isPublic });
        preview.hidden = true;
        message.textContent = 'Market request recorded.';
        const link = node('a', 'View my requests', node('span', ' ', message));
        link.href = '#watchlist?tab=requests';
      } catch (error) {
        message.textContent = error.message;
        submit.disabled = edit.disabled = false;
      }
    };
  });
}

function marketLink(item, parent) {
  const id = item.marketId ?? item.id;
  const link = node('a', item.title ?? id, node('p', '', parent), 'market-tile');
  link.href = '#market/' + encodeURIComponent(id);
  const yes = item.pricing?.buyYesPriceUsd;
  if (yes != null && Number.isFinite(Number(yes))) node('small', 'YES · $' + (Number(yes) / 1e6).toFixed(2), link);
}

function showMarketPrices(market, parent) {
  const prices = node('div', '', parent, 'cocoa-market-prices');
  for (const [label, price] of [['YES', market.pricing?.buyYesPriceUsd], ['NO', market.pricing?.buyNoPriceUsd]]) {
    const side = node('div', '', prices);
    node('small', label, side);
    const cents = Number(price) / 10000;
    node('strong', price != null && Number.isFinite(cents) ? cents.toFixed(1).replace(/\.0$/, '') + '¢' : '—', side);
  }
}

function marketFeed() {
  homeFeed ??= api('/markets').finally(() => { homeFeed = undefined; });
  return homeFeed;
}

function browseMarkets(panel, initialQuery = '') {
  node('h2', 'Browse live markets', panel);
  const updated = node('p', 'Loading Jupiter markets…', panel);
  updated.setAttribute('role', 'status');
  const controls = node('div', '', panel, 'browse-controls');
  const search = node('form', '', controls, 'field browse-search');
  const input = node('input', '', search);
  input.type = 'search';
  input.placeholder = 'Search events';
  input.setAttribute('aria-label', 'Search events');
  node('button', 'Search', search, 'btn ghost');
  const topics = node('div', '', panel, 'browse-topics');
  const rows = node('div', '', panel, 'discover-cards');
  let events = [];
  let topic = 'Trending';
  let revision = 0;
  const categories = { Crypto: ['crypto'], Macro: ['economics', 'macro', 'finance'],
    Politics: ['politics'], Sports: ['sports'], Culture: ['culture', 'entertainment'] };
  function draw() {
    rows.replaceChildren();
    for (const event of events) {
      if (topic !== 'Trending' && !categories[topic].includes(String(event.category ?? '').toLowerCase())) continue;
      const eventTitle = event.metadata?.title ?? event.title;
      for (const market of event.markets ?? []) {
        if (market.status !== 'open' || !market.marketId) continue;
        const row = node('article', '', rows, 'discover-market-card');
        const href = '#market/' + encodeURIComponent(market.marketId);
        const title = market.title ?? market.marketId;
        const label = node('a', '', row, 'discover-market-context');
        label.href = href;
        node('small', [event.category, 'Jupiter'].filter(Boolean).join(' · '), label);
        node('h3', eventTitle ?? title, label);
        if (eventTitle && eventTitle !== title) node('p', title, row, 'discover-market-outcome');
        const outcomes = node('div', '', row, 'discover-market-prices');
        for (const [side, price] of [['YES', market.pricing?.buyYesPriceUsd], ['NO', market.pricing?.buyNoPriceUsd]]) {
          const cents = Number(price) / 10000;
          const display = price != null && Number.isFinite(cents) ? cents.toFixed(1).replace(/\.0$/, '') + '¢' : '—';
          node('span', side + ' ' + display, outcomes);
        }
        const open = node('a', 'View market', row);
        open.href = href;
      }
    }
    if (!rows.childElementCount) node('p', 'No open markets found for this view.', rows, 'browse-empty');
  }
  async function load(query) {
    const request = ++revision;
    updated.textContent = 'Loading Jupiter markets…';
    try {
      const feed = query ? await api('/markets?' + new URLSearchParams({ query })) : await marketFeed();
      if (request !== revision) return;
      events = feed.data ?? feed;
      if (!Array.isArray(events)) throw new Error('Market feed unavailable.');
      updated.textContent = 'Jupiter prices retrieved at ' + new Date().toLocaleTimeString() + '.';
      draw();
    } catch (error) {
      if (request !== revision) return;
      rows.replaceChildren();
      updated.textContent = error.message;
    }
  }
  for (const name of ['Trending', ...Object.keys(categories)]) {
    const button = node('button', name, topics, 'btn ghost');
    button.setAttribute('aria-pressed', String(name === topic));
    button.onclick = () => {
      topic = name;
      for (const control of topics.children) control.setAttribute('aria-pressed', String(control === button));
      draw();
    };
  }
  search.onsubmit = (event) => { event.preventDefault(); load(input.value.trim()); };
  input.value = initialQuery;
  load(initialQuery);
}

async function renderTicker() {
  try {
    const feed = await marketFeed();
    const markets = (feed.data ?? feed).flatMap((event) => event.markets ?? [])
      .filter((market) => market.status === 'open' && market.pricing?.buyYesPriceUsd != null).slice(0, 10);
    ticker.replaceChildren();
    if (!markets.length) return node('p', 'No priced markets available.', ticker);
    const track = node('div', '', ticker, 'ticker-track');
    for (let i = 0; i < 2; i++) {
      const group = node('div', '', track, 'ticker-group');
      if (i) { group.setAttribute('aria-hidden', 'true'); group.inert = true; }
      markets.forEach((market) => marketLink(market, group));
    }
  } catch { ticker.textContent = 'Live prices are temporarily unavailable.'; }
}

let selectedWallet;
const wallets = [
  ['Phantom', () => window.phantom?.solana ?? (window.solana?.isPhantom ? window.solana : undefined), 'https://phantom.com/ul/browse/'],
  ['Solflare', () => window.solflare ?? (window.solana?.isSolflare ? window.solana : undefined), 'https://solflare.com/ul/v1/browse/'],
];
const providers = () => [selectedWallet, ...wallets.map(([, getWallet]) => getWallet())];
const connectedWallet = () => providers().find((wallet) => wallet?.isConnected && wallet.publicKey);
const walletFor = (owner) => providers()
  .find((wallet) => wallet?.isConnected && wallet.publicKey?.toBase58() === owner);

function connectWallet(parent, input, onConnect = () => {}) {
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const current = connectedWallet();
  if (current && !input.value) input.value = current.publicKey.toBase58();

  for (const [name, getWallet, browse] of wallets) {
    if (mobile && !getWallet()?.connect) {
      const link = node('a', 'Open in ' + name, parent, 'btn ghost');
      const page = new URL(location.pathname + location.hash, location.origin);
      link.href = browse + encodeURIComponent(page.href) + '?ref=' + encodeURIComponent(location.origin);
      continue;
    }
    const button = node('button', 'Connect ' + name, parent, 'btn ghost');
    button.type = 'button';
    const status = node('p', '', parent);
    status.setAttribute('role', 'status');
    button.onclick = async () => {
      const wallet = getWallet();
      if (typeof wallet?.connect !== 'function') {
        status.textContent = 'Enable the ' + name + ' extension, then reload TakeLink and try again.';
        return;
      }
      button.disabled = true;
      try {
        const response = await wallet.connect();
        const publicKey = response?.publicKey ?? wallet.publicKey;
        const address = publicKey?.toBase58();
        if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address ?? '')) throw new Error('Invalid wallet address');
        input.value = address;
        selectedWallet = wallet;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        status.textContent = 'Connected to ' + name + '.';
        onConnect();
      } catch (error) {
        status.textContent = error?.code === 4001
          ? 'Connection declined. Select Connect ' + name + ' to try again.'
          : 'Could not connect to ' + name + '. Unlock your wallet and try again.';
      } finally { button.disabled = false; }
    };
  }
}

function form(label, buttonText, parent, action) {
  const box = node('form', '', parent, 'work-panel field stacked-form');
  const caption = node('label', label, box);
  const input = node('input', '', caption);
  input.required = true;
  const button = node('button', buttonText, box, 'btn dark');
  const result = node('div', '', parent, 'work-result');
  result.setAttribute('aria-live', 'polite');
  box.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submitted = input.value;
    button.disabled = true;
    result.textContent = 'Loading…';
    try { await action(submitted, result); }
    catch (error) { result.textContent = error.message; }
    finally { button.disabled = false; }
  });
  return input;
}

async function render() {
  const current = ++revision;
  const route = location.hash.slice(1).replace(/^profile(?=\?|$)/, 'portfolio');
  const page = !route || route === 'how-it-works' ? 'home' : route;
  const discover = page.split('?')[0] === 'discover';
  document.body.dataset.screen = page.split('/')[0];
  document.querySelector('#landing').hidden = page !== 'home';
  document.querySelector('#appshell').hidden = page === 'home';
  document.querySelector('#mobile-nav').hidden = page === 'home';
  document.querySelectorAll('.app-links a, .nav a').forEach((link) => {
    const active = link.hash === '#' + (page.startsWith('market/') ? 'discover' : page.split('?')[0]);
    link.classList.toggle('on', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  view.replaceChildren();
  view.classList.remove('market-layout');
  view.classList.toggle('discover-layout', discover);
  view.classList.toggle('cocoa-watchlist', page.split('?')[0] === 'watchlist');
  view.classList.toggle('cocoa-requests', page.split('?')[0] === 'requests');
  view.classList.toggle('cocoa-portfolio', page.split('?')[0] === 'portfolio');
  view.classList.toggle('cocoa-share', page.startsWith('share/'));
  if (page === 'home') {
    if (route === 'how-it-works') requestAnimationFrame(() => document.querySelector('#how-it-works').scrollIntoView());
    return renderTicker();
  }
  const intro = node('div', '', view, 'intro');
  const title = discover ? 'Discover' :
    page.split('?')[0] === 'watchlist' ? 'Watchlist' : page.split('?')[0] === 'requests' ? 'Explore requests' : page.split('?')[0] === 'portfolio' ? 'Portfolio' : page === 'docs' ? 'Documentation' :
      page.startsWith('share/') ? 'Shared market' : 'Market';
  if (discover) {
    const live = node('p', 'Live market data from Jupiter', intro, 'discover-live');
    live.setAttribute('aria-label', 'Market data source: Jupiter');
    node('h1', 'Discover', intro);
  } else node('h1', title, intro);
  const panel = node('section', '', view, 'work-panel');
  try {
    if (page === 'docs') {
      const sections = [
        ['Explore content', 'Paste a public link, an article excerpt, or your own words. Readable X posts can surface markets by topic. If a link needs more context, paste the relevant passage. For a specific outcome, compare the event, threshold, cutoff, and resolution source.'],
        ['Understand the result', 'Direct matches require reviewed terms that still agree with the venue’s rules. Related results expose differences. Unverified candidates are search results awaiting rule review. Incomplete coverage means the search cannot establish absence.'],
        ['Watchlist and portfolio', 'Save markets to revisit them in this browser. Portfolio reads positions by public Solana address. Where supported, review a transaction and approve it in your wallet.'],
        ['Market requests and privacy', 'The API can record normalized market requests and notification preferences. A request does not commit capital or guarantee a listing. Public summaries require a separate publishing call.'],
        ['Developer API', 'Use GET /api/health for readiness, GET /api/markets for inventory, POST /api/takes/analyze with an input string or claim object, and GET /api/portfolio?owner=ADDRESS for position lookup. Create a session with POST /api/sessions and use its bearer token for watchlist, request, and share actions.'],
      ];
      for (const [heading, copy] of sections) {
        const section = node('section', '', panel, 'work-panel');
        node('h2', heading, section);
        node('p', copy, section);
      }
    } else if (discover) {
      const workbench = node('div', '', intro, 'take-workbench');
      const modes = node('div', '', workbench, 'discover-modes');
      modes.setAttribute('aria-label', 'Input type');
      const entry = node('form', '', workbench, 'discover-entry');
      const takeInput = node('textarea', '', entry);
      takeInput.required = true;
      takeInput.maxLength = 8000;
      takeInput.rows = 2;
      takeInput.setAttribute('aria-label', 'Link, excerpt, or idea');
      setInputModes(modes, takeInput, pendingDiscovery?.mode);
      const submit = node('button', 'Explore', entry, 'btn dark');
      const result = node('div', '', workbench, 'discover-result');
      result.setAttribute('aria-live', 'polite');
      function renderMatch(data, result) {
        result.replaceChildren();
        const status = {
          direct: 'Direct match', related_only: 'Related markets',
          no_direct_match: 'No direct match in searched venues',
          topic_search: 'Explore markets about this source',
          search_incomplete: data.related?.length ? 'Related markets found. No exact match verified.' : 'No exact match verified in this search',
          needs_clarification: data.message ?? (data.source?.kind === 'unavailable' ? 'Couldn’t read this link' : 'Review the take'),
        }[data.outcome] ?? data.outcome;
        node('h2', status, result, 'cocoa-match-status');
        if (data.source?.text && ['article', 'post'].includes(data.source.kind)) {
          const context = node('blockquote', '', result, 'cocoa-context');
          node('small', data.source.kind === 'post' ? 'From the public post' : 'From the article', context);
          const text = data.source.text.trim();
          node('p', text.length > 240 ? text.slice(0, 240).trimEnd() + '…' : text, context);
        }
        function worldResults(world) {
          if (!world) return;
          node('h4', 'World.xyz', result);
          if (!world.markets.length) node('p', world.unavailable ? 'World search is temporarily unavailable.' : 'No active World listings found.', result);
          for (const market of world.markets) {
            const heading = [market.eventTitle, market.title].filter((part, index, list) => part && index === list.indexOf(part)).join(' · ');
            node('p', heading + ' · ' + market.ticker, result);
          }
          if (world.markets.length) {
            const link = node('a', 'Browse on World.xyz', result);
            link.href = 'https://world.xyz/';
          }
        }
        worldResults(data.world);
        for (const group of data.topicResults ?? []) {
          node('h3', group.topic, result);
          if (!group.markets.length) node('p', group.unavailable ? 'Search temporarily unavailable.' : 'No related listing found in this search.', result);
          for (const market of group.markets) {
            marketLink({
              ...market, title: [market.eventTitle, market.title].filter((part, index, list) => part && index === list.indexOf(part)).join(' · '),
            }, result);
            node('small', 'The listing mentions ' + group.topic + '. Open it to check the deadline and what makes YES win.', result);
          }
          worldResults(group.world);
        }
        for (const candidate of [...(data.direct ?? []), ...(data.related ?? [])]) {
          const card = node('article', '', result, 'cocoa-match-card');
          node('span', candidate.direct ? 'Direct match' : 'Related market', card, candidate.direct ? 'cocoa-badge direct' : 'cocoa-badge related');
          marketLink(candidate.market, card);
          if (!candidate.differences.length) continue;
          const details = node('details', '', card);
          details.open = true;
          node('summary', 'Compare market rules', details);
          const terms = node('table', '', details, 'term-table');
          terms.setAttribute('aria-label', 'Differences between your take and the market rules');
          const header = terms.createTHead().insertRow();
          for (const label of ['Term', 'Your take', 'Market rules']) {
            node('th', label, header).scope = 'col';
          }
          const rows = terms.createTBody();
          for (const { field, expected, actual, reason } of candidate.differences) {
            const row = rows.insertRow();
            node('th', field.replace(/([A-Z])/g, ' $1'), row).scope = 'row';
            node('td', expected ?? '—', row);
            node('td', reason === 'unverified' ? 'Could not verify' : actual ?? '—', row);
          }
        }
        if (data.unverifiedCandidates?.length) {
          node('h2', data.source?.kind === 'post' ? 'Possibly related markets' : 'Unverified candidates', result);
          data.unverifiedCandidates.forEach((item) => marketLink({
            ...item, title: [item.eventTitle, item.title].filter((part, index, list) => part && list.indexOf(part) === index).join(' · '),
          }, result));
        }
        if (data.outcome === 'needs_clarification') {
          if (data.source) {
            const { kind, text } = data.source;
            node('p', kind === 'post' ? 'Review the take from this public X post.'
              : kind === 'article' ? 'Review the text extracted from this article.'
              : kind === 'url_title' ? 'This suggestion comes from the link address. Edit it to reflect the actual take.'
              : 'Paste the post text or summarize its prediction to search for markets.', result);
            const excerpt = form('Take from the link', 'Check the take', result, async (input, checked) => {
              renderMatch(await api('/takes/analyze', 'POST', { input }), checked);
            });
            excerpt.value = text ?? '';
          }
          if (!data.source) {
          node('p', 'Only the search phrase you approve below goes to Jupiter.', result);
          const searchInput = form('Public search phrase (e.g. Manchester City)', 'Find candidate markets', result, async (searchTerms, candidates) => {
            renderMatch(await api('/takes/analyze', 'POST', { input: searchTerms, searchTerms }), candidates);
          });
          if (data.suggestedTopics?.length) {
            const topics = node('div', '', result, 'example-takes');
            for (const topic of data.suggestedTopics) {
              const choice = node('button', topic, topics);
              choice.type = 'button';
              choice.onclick = () => {
                searchInput.value = topic;
                searchInput.focus();
              };
            }
          }
          }
        }
        if (!data.direct?.length) {
          const correction = node('details', '', result, 'work-panel');
          node('summary', 'Correct the interpreted question', correction);
          const edit = node('form', '', correction, 'field stacked-form');
          const inputs = {};
          const labels = { entity: 'Entity', event: 'Event', cutoff: 'Cutoff', threshold: 'Threshold',
            comparator: 'Comparator', unit: 'Unit', measurementSource: 'Measurement source',
            resolutionSource: 'Resolution source', winningCondition: 'What makes YES win?' };
          for (const [key, caption] of Object.entries(labels)) {
            const input = node('input', '', node('label', caption, edit));
            input.required = key === 'entity' || key === 'event';
            input.maxLength = 500;
            input.value = data.claim?.[key] ?? '';
            inputs[key] = input;
          }
          const button = node('button', 'Search with corrected terms', edit, 'btn dark');
          const status = node('p', '', edit);
          status.setAttribute('role', 'status');
          edit.onsubmit = async (event) => {
            event.preventDefault();
            const claim = { ...data.claim };
            for (const [key, input] of Object.entries(inputs)) {
              const value = input.value.trim();
              if (value) claim[key] = value;
              else if (claim[key] !== null) delete claim[key];
            }
            button.disabled = true;
            status.textContent = 'Checking market rules…';
            try {
              const compared = await api('/takes/analyze', 'POST', { claim });
              renderMatch({ ...compared, claim }, result);
            } catch (error) { status.textContent = error.message; }
            finally { button.disabled = false; }
          };
          requestMarket(result, data.claim, data.topicResults?.map(({ topic }) => topic) ?? data.suggestedTopics, data.drafts);
          const prior = node('a', 'Search public requests for this topic', node('p', '', result));
          prior.href = '#requests?' + new URLSearchParams({ q: data.claim?.entity ?? data.topicResults?.[0]?.topic ?? '' });
        }
      }
      entry.onsubmit = async (event) => {
        event.preventDefault();
        const input = takeInput.value.trim();
        if (!input) return;
        submit.disabled = true;
        result.textContent = 'Looking for live markets…';
        try { renderMatch(await api('/takes/analyze', 'POST', { input }), result); }
        catch (error) { result.textContent = error.message; }
        finally { submit.disabled = false; }
      };
      const params = new URLSearchParams(page.split('?')[1]);
      const tabs = node('div', '', intro, 'screen-tabs');
      tabs.setAttribute('aria-label', 'Discover views');
      const browse = node('section', '', view, 'discover-browse');
      const correction = node('section', '', view, 'work-panel');
      form('Question to compare', 'Check the take', correction, async (input, checked) => {
        renderMatch(await api('/takes/analyze', 'POST', { input }), checked);
      });
      const views = [['Explore content', panel], ['Check the take', correction], ['Browse live markets', browse]];
      let browseLoaded = false;
      function openView(selected) {
        views.forEach(([, section], index) => { section.hidden = index !== selected; });
        [...tabs.children].forEach((button, index) => button.setAttribute('aria-pressed', String(index === selected)));
        if (selected === 2 && !browseLoaded) {
          browseLoaded = true;
          browseMarkets(browse, params.get('q') ?? '');
        }
      }
      panel.append(result);
      panel.className = 'explore-results';
      views.forEach(([label], index) => {
        const button = node('button', label, tabs);
        button.type = 'button';
        button.onclick = () => openView(index);
      });
      openView(params.has('browse') ? 2 : 0);
      if (pendingDiscovery) {
        takeInput.value = pendingDiscovery.input;
        pendingDiscovery = undefined;
        entry.requestSubmit();
      }
    } else if (page.split('?')[0] === 'requests') {
      const params = new URLSearchParams(page.split('?')[1]);
      const tabs = node('nav', '', intro, 'screen-tabs');
      tabs.setAttribute('aria-label', 'Request views');
      for (const [label, href] of [['New request', '#requests?tab=new'], ['My requests', '#watchlist?tab=requests'], ['Public requests', '#requests']]) {
        const link = node('a', label, tabs);
        link.href = href;
        if ((params.get('tab') === 'new' ? '#requests?tab=new' : '#requests') === href) link.setAttribute('aria-current', 'page');
      }
      if (params.get('tab') === 'new') {
        requestMarket(panel);
        panel.querySelector('details').open = true;
        return;
      }
      const query = params.get('q') ?? '';
      const filter = form('Search public requests', 'Search', intro, async (q) => {
        location.hash = '#requests?' + new URLSearchParams({ q });
      });
      filter.value = query;
      const items = await api('/request-board?' + new URLSearchParams({ q: query }));
      if (current !== revision) return;
      if (!items.length) node('p', 'No public requests found.', panel);
      for (const item of items) {
        const card = node('article', '', panel, 'work-panel');
        node('h2', item.question, card);
        node('p', item.marketId ? 'Listing reviewed' : item.suggestions.length ? 'Listing suggested · awaiting review' : 'Open request', card);
        node('p', 'Cutoff · ' + item.terms.cutoff, card);
        node('p', item.terms.winningCondition, card);
        node('p', 'Proposed resolution source · ' + item.terms.resolutionSource, card);
        if (item.marketId) {
          const link = node('a', 'Open reviewed market', card);
          link.href = '#market/' + encodeURIComponent(item.marketId);
        }
        for (const url of item.suggestions) {
          const link = node('a', 'Unverified suggestion · ' + new URL(url).hostname, node('p', '', card));
          link.href = url;
          link.rel = 'nofollow noreferrer';
        }
        form('Public listing URL', 'Suggest listing', card, async (url, status) => {
          await ensureSession();
          await api('/request-board/' + item.id + '/suggestions', 'POST', { url });
          status.textContent = 'Link suggested. Reload to see it on the board.';
        });
      }
    } else if (page.split('?')[0] === 'watchlist') {
      node('p', 'Markets you follow and questions you asked for.', intro);
      const requests = new URLSearchParams(page.split('?')[1]).get('tab') === 'requests';
      const tabs = node('nav', '', intro, 'browse-topics watchlist-tabs');
      tabs.setAttribute('aria-label', 'Watchlist views');
      for (const [label, href, selected] of [['Saved markets', '#watchlist', !requests],
        ['My requests', '#watchlist?tab=requests', requests]]) {
        const link = node('a', label, tabs, selected ? 'btn dark' : 'btn ghost');
        link.href = href;
        if (selected) link.setAttribute('aria-current', 'page');
      }
      const items = session ? await api(requests ? '/requests' : '/watchlist') : [];
      if (current !== revision) return;
      if (!items.length) {
        const empty = node('section', '', panel, 'cocoa-empty');
        node('h2', requests ? 'No requests yet' : 'Nothing saved yet', empty);
        const discover = node('a', 'Explore markets', empty, 'btn dark');
        discover.href = '#discover';
      }
      if (requests) {
        const cards = node('div', '', panel, 'home-grid');
        for (const item of items) {
          const card = node('article', '', cards);
          node('small', 'REQUESTED', card, 'eyebrow');
          node('h3', item.question, card);
          if (item.cutoff) node('p', 'Cutoff · ' + new Date(item.cutoff).toLocaleString(), card);
          if (item.listingReviewedAt) {
            node('p', item.listingInterest ? 'Listing update · market reviewed' : 'Market reviewed', card);
            const open = node('button', 'Check and open listing', card, 'btn dark');
            const listingStatus = node('p', '', card);
            listingStatus.setAttribute('role', 'status');
            open.onclick = async () => {
              open.disabled = true;
              try {
                const listing = await api('/requests/' + encodeURIComponent(item.id) + '/listing');
                location.hash = '#market/' + encodeURIComponent(listing.marketId);
              } catch (error) { listingStatus.textContent = error.message; }
              finally { open.disabled = false; }
            };
          }
          const visibility = node('p', '', card);
          const renderVisibility = () => {
            visibility.textContent = item.published ? 'Public · ' : 'Private · ';
            if (item.published) {
              const link = node('a', 'View on Explore requests', visibility);
              link.href = '#requests?' + new URLSearchParams({ q: item.question.slice(0, 120) });
              return;
            }
            const publish = node('button', 'Publish question and rules', visibility, 'btn ghost');
            publish.type = 'button';
            publish.onclick = async () => {
              publish.disabled = true;
              try {
                await api('/requests/' + item.id + '/publication', 'PUT');
                item.published = true;
                renderVisibility();
              } catch (error) {
                node('p', error.message, card);
                publish.disabled = false;
              }
            };
          };
          renderVisibility();
          const interest = node('button', '', card, 'btn ghost');
          interest.type = 'button';
          const status = node('p', '', card);
          status.setAttribute('role', 'status');
          const refresh = () => {
            interest.textContent = item.listingInterest ? 'Remove listing interest' : 'Record listing interest';
            status.textContent = item.listingInterest
              ? 'Listing updates appear here. Email notifications are unavailable.' : '';
          };
          refresh();
          interest.onclick = async () => {
            interest.disabled = true;
            try {
              const preference = await api('/requests/' + encodeURIComponent(item.id), 'PATCH', {
                listingInterest: !item.listingInterest,
              });
              item.listingInterest = preference.listingInterest;
              refresh();
            } catch (error) { status.textContent = error.message; }
            finally { interest.disabled = false; }
          };
        }
      } else if (items.length) {
        const cards = node('div', '', panel, 'cocoa-saved-grid');
        for (const item of items) {
          const card = node('article', '', cards, 'cocoa-match-card');
          node('span', 'Saved market', card, 'cocoa-badge');
          marketLink(item, card);
        }
      }
    } else if (page.split('?')[0] === 'portfolio') {
      node('p', 'Your Solana wallet, positions, and order activity.', intro);
      const profile = node('section', '', view, 'portfolio-profile');
      const identity = node('div', '', profile, 'portfolio-identity');
      node('div', 'TL', identity, 'portfolio-avatar').setAttribute('aria-hidden', 'true');
      const account = node('div', '', identity);
      node('p', 'SOLANA ACCOUNT', account, 'eyebrow');
      const accountName = node('h2', 'Connect your wallet', account);
      const accountStatus = node('p', 'Open your wallet to load positions automatically.', account);
      const profileActions = node('div', '', profile, 'portfolio-profile-actions');
      const refreshWallet = node('button', 'Refresh positions', profileActions, 'btn ghost');
      refreshWallet.hidden = true;
      refreshWallet.type = 'button';
      const walletPicker = node('details', '', profileActions);
      const pickerLabel = node('summary', 'Connect wallet', walletPicker);
      walletPicker.open = !connectedWallet();
      const walletActions = node('div', '', walletPicker, 'portfolio-wallet-actions');
      const stats = node('div', '', view, 'portfolio-stats');
      const metrics = ['Positions', 'Ready to claim', 'Payouts claimed'].map((label) => {
        const tile = node('div', '', stats);
        node('span', label, tile);
        return node('strong', '—', tile);
      });
      const portfolioGrid = node('div', '', view, 'portfolio-grid');
      const holdings = node('section', '', portfolioGrid, 'portfolio-card');
      node('h2', 'Positions', holdings);
      const lookup = node('details', '', holdings, 'portfolio-lookup');
      node('summary', 'Look up a public wallet', lookup);
      const holdingsResult = node('div', '', holdings, 'portfolio-results');
      holdingsResult.setAttribute('aria-live', 'polite');
      node('p', 'Connect a wallet or look up an address to see positions.', holdingsResult, 'portfolio-empty');
      portfolioGrid.append(panel);
      panel.className = 'portfolio-card portfolio-activity';
      node('h2', 'Order activity', panel);
      node('p', 'Track whether a submitted Jupiter order has filled.', panel);
      const orderLookup = node('details', '', panel, 'portfolio-lookup');
      node('summary', 'Track an order by ID', orderLookup);
      const requests = node('a', 'Market requests', node('p', '', panel), 'portfolio-link');
      requests.href = '#requests';
      const orderInput = form('Jupiter order ID', 'Check status', orderLookup, async (address, result) => {
        await ensureSession();
        const order = await api('/orders/status/' + encodeURIComponent(address.trim()));
        result.textContent = {
          created: 'Order created · awaiting fill',
          pending: 'Pending · fill unconfirmed',
          partiallyfilled: 'Partially filled',
          filled: 'Filled',
          failed: 'Order failed',
          cancelled: 'Order cancelled',
        }[order.status.toLowerCase()] ?? 'Unrecognized order status.';
        if (/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(order.latestSignature ?? '')) {
          const link = node('a', 'View latest transaction', node('p', '', result));
          link.href = 'https://solscan.io/tx/' + order.latestSignature;
          link.rel = 'noopener noreferrer';
        }
      });
      const trackingParams = new URLSearchParams(page.split('?')[1]);
      const pending = trackingParams.get('order');
      if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(pending ?? '')) {
        orderLookup.open = true;
        orderInput.value = pending;
        const signature = trackingParams.get('signature');
        if (/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(signature ?? '')) {
          const link = node('a', 'View submitted transaction', node('p', '', panel));
          link.href = 'https://solscan.io/tx/' + signature;
          orderInput.form.requestSubmit();
        } else node('p', 'This ID came from an unsigned order. Check its status after submitting it.', panel);
      }
      const portfolioWallet = form('Public Solana wallet address', 'Load positions', lookup, async (owner, status) => {
        const address = owner.trim();
        const connected = Boolean(walletFor(address));
        accountName.textContent = address.slice(0, 6) + '...' + address.slice(-4);
        accountStatus.textContent = connected ? 'Connected wallet' : 'Public wallet lookup';
        pickerLabel.textContent = connected ? 'Switch wallet' : 'Connect wallet';
        if (connected) walletPicker.open = false;
        refreshWallet.hidden = false;
        holdingsResult.textContent = 'Loading positions...';
        for (const metric of metrics) metric.textContent = '—';
        let positions;
        try {
          const response = await api('/portfolio?' + new URLSearchParams({ owner: address }));
          positions = response.data ?? response.positions ?? response;
          if (!Array.isArray(positions)) throw new Error('Position data is unavailable.');
        } catch (error) {
          holdingsResult.textContent = error.message;
          status.replaceChildren();
          return;
        }
        status.replaceChildren();
        const result = holdingsResult;
        result.replaceChildren();
        metrics[0].textContent = positions.length;
        metrics[1].textContent = positions.filter((position) => position.claimable && !position.claimed).length;
        metrics[2].textContent = positions.filter((position) => position.claimed).length;
        if (!positions.length) {
          const empty = node('div', '', result, 'portfolio-empty');
          node('h3', 'No positions found', empty);
          node('p', 'Positions appear here after an order fills.', empty);
          const browse = node('a', 'Browse live markets', empty, 'btn ghost');
          browse.href = '#discover?browse=1';
        }
        const capabilities = positions.length ? await api('/health').catch(() => ({})) : {};
        for (const position of positions) {
          const card = node('article', '', result, 'work-panel');
          if (position.marketId) marketLink(position, card);
          node('p', [position.isYes === true ? 'YES' : position.isYes === false ? 'NO' : null,
            position.contractsDecimal].filter(Boolean).join(' · '), card);
          if (position.claimed) node('p', 'Payout claimed', card);
          const action = position.claimable === true && !position.claimed ? 'claim' : 'sell';
          if (!position.pubkey || position.claimed || !capabilities.orderPreparation) continue;
          const prepare = node('button', action === 'claim' ? 'Review claim' : 'Review full sale', card, 'btn ghost');
          prepare.type = 'button';
          const review = node('div', '', card);
          review.setAttribute('role', 'status');
          prepare.onclick = async () => {
            prepare.disabled = true;
            review.textContent = 'Checking position with Jupiter…';
            try {
              await ensureSession();
              const prepared = await api('/positions/prepare', 'POST', {
                action, positionPubkey: position.pubkey, ownerPubkey: owner.trim(),
              });
              const payout = prepared.payoutMicroUsd;
              const details = action === 'claim' && /^\d+$/.test(payout ?? '')
                ? 'Estimated payout: $' + (Number(payout) / 1e6).toFixed(2) + '. '
                : action === 'sell' && prepared.contracts ? 'Full position: ' + prepared.contracts + ' contracts. ' : '';
              review.textContent = details + 'Unsigned transaction prepared. '
                + (capabilities.walletSubmission ? 'Review in wallet before authorizing.' : 'Live signing is disabled.');
              if (!capabilities.walletSubmission) return;
              const approve = node('button', 'Review in wallet', review, 'btn dark');
              approve.type = 'button';
              approve.onclick = async () => {
                approve.disabled = true;
                prepare.disabled = true;
                try {
                  const { submitPreparedOrder } = await import('/wallet-browser.mjs');
                  const signature = await submitPreparedOrder(walletFor(owner.trim()), prepared, owner.trim());
                  review.textContent = 'Submitted to Solana. Refresh positions after confirmation.';
                  const receipt = node('a', 'View transaction', node('p', '', review));
                  receipt.href = 'https://solscan.io/tx/' + signature;
                  if (prepared.orderPubkey) {
                    const status = node('a', 'Track sell order', node('p', '', review));
                    status.href = '#portfolio?' + new URLSearchParams({ order: prepared.orderPubkey, signature });
                  }
                } catch (error) { node('p', error.message, review); }
              };
            } catch (error) { review.textContent = error.message; }
            finally { prepare.disabled = false; }
          };
        }
      });
      const loadPositions = () => portfolioWallet.form.requestSubmit();
      connectWallet(walletActions, portfolioWallet, loadPositions);
      refreshWallet.onclick = loadPositions;
      portfolioWallet.pattern = '[1-9A-HJ-NP-Za-km-z]{32,44}';
      const connected = connectedWallet();
      if (connected?.isConnected && connected.publicKey) {
        portfolioWallet.value = connected.publicKey.toBase58();
        loadPositions();
      }
    } else if (page.startsWith('share/')) {
      const data = await api('/shares/' + encodeURIComponent(decodeURIComponent(page.slice(6))));
      if (current !== revision) return;
      const context = node('blockquote', '', panel, 'cocoa-context');
      node('small', 'Shared context', context);
      node('p', data.summary, context);
      if (data.marketId) {
        const card = node('article', '', panel, 'cocoa-match-card');
        node('span', 'Jupiter market', card, 'cocoa-badge');
        const link = node('a', 'Open live market and rules', card, 'btn dark');
        link.href = '#market/' + encodeURIComponent(data.marketId);
        try {
          const response = await api('/markets/' + encodeURIComponent(data.marketId));
          if (current !== revision) return;
          const market = response.data ?? response;
          const title = node('h2', market.title ?? data.marketId, card);
          const prices = node('div', '', card);
          showMarketPrices(market, prices);
          link.before(title, prices);
        } catch {}
      }
    } else if (page.startsWith('market/')) {
      const id = decodeURIComponent(page.slice(7));
      const response = await api('/markets/' + encodeURIComponent(id));
      if (current !== revision) return;
      const market = response.data ?? response;
      intro.querySelector('h1').textContent = market.title ?? id;
      const back = node('a', '← Discover', intro, 'cocoa-back');
      back.href = '#discover';
      intro.prepend(back);
      const meta = node('div', '', intro, 'cocoa-market-meta');
      node('span', 'Jupiter market', meta, 'cocoa-badge');
      if (market.status) node('span', market.status, meta, 'cocoa-badge cocoa-badge-soft');
      if (market.closeTime) {
        const close = new Date(typeof market.closeTime === 'number' ? market.closeTime * 1000 : market.closeTime);
        if (Number.isFinite(close.getTime())) node('span', 'Trading cutoff · ' + close.toISOString().replace('T', ' ').slice(0, 16) + ' UTC', meta);
      }
      showMarketPrices(market, panel);
      node('h2', 'What makes Yes win', panel);
      node('p', market.rulesPrimary ?? market.metadata?.rules ?? market.rules ?? 'Resolution rules unavailable.', panel);
      if (market.rulesSecondary) node('p', market.rulesSecondary, panel);
      const button = node('button', 'Save market', panel, 'btn dark');
      const status = node('p', '', panel);
      button.onclick = async () => {
        button.disabled = true;
        try { await save(id); status.textContent = 'Saved to Watchlist.'; }
        catch (error) { status.textContent = error.message; }
        finally { button.disabled = false; }
      };
      const share = node('details', '', panel, 'market-share');
      node('summary', 'Share this market', share);
      node('p', 'Write the summary you want anyone with the link to see.', share);
      const shareInput = form('Public summary', 'Publish share link', share, async (publicSummary, result) => {
        await ensureSession();
        const published = await api('/shares', 'POST', { marketId: id, publicSummary });
        result.replaceChildren();
        const url = new URL('#share/' + encodeURIComponent(published.id), location.href).href;
        const link = node('a', 'Open public share page', result);
        link.href = url;
        const copy = node('button', 'Copy link', result, 'btn ghost');
        const status = node('p', '', result);
        status.setAttribute('role', 'status');
        copy.onclick = async () => {
          try { await navigator.clipboard.writeText(url); status.textContent = 'Link copied.'; }
          catch { status.textContent = url; }
        };
        const revoke = node('button', 'Revoke link', result, 'btn ghost');
        revoke.onclick = async () => {
          revoke.disabled = true;
          try {
            await api('/shares/' + encodeURIComponent(published.id), 'DELETE');
            result.textContent = 'Share link revoked.';
          } catch (error) { status.textContent = error.message; revoke.disabled = false; }
        };
      });
      shareInput.maxLength = 500;
      const review = node('section', '', view, 'work-panel trade-ticket');
      view.classList.add('market-layout');
      const heading = node('h2', 'Trade ticket', review);
      heading.id = 'trade-heading';
      const dialog = node('dialog', '', view, 'trade-sheet');
      dialog.setAttribute('aria-labelledby', heading.id);
      const closeTrade = node('button', 'Close', dialog, 'btn ghost close-trade');
      closeTrade.type = 'button';
      closeTrade.onclick = () => dialog.close();
      const tradeBar = node('div', '', view, 'mobile-trade-bar');
      const smallScreen = matchMedia('(max-width:850px)');
      function layOutTicket() {
        if (smallScreen.matches) dialog.append(review);
        else {
          dialog.close();
          dialog.before(review);
        }
      }
      layOutTicket();
      dialog.addEventListener('click', (event) => {
        if (event.target === dialog) dialog.close();
      });
      window.onresize = () => {
        if (dialog.isConnected && (review.parentElement === dialog) !== smallScreen.matches) layOutTicket();
      };
      node('p', 'Choose a side, then review your order.', review);
      const preview = node('p', '', review);
      preview.setAttribute('aria-live', 'polite');
      let selectedSide;
      const sides = node('div', '', review, 'trade-sides');
      const trade = node('form', '', review, 'field trade-fields');
      function tradeField(label, placeholder) {
        const field = node('label', label, trade);
        const input = node('input', '', field);
        input.required = true;
        input.placeholder = placeholder;
        return input;
      }
      const amount = tradeField('Deposit in USDC', '5.00 minimum');
      amount.inputMode = 'decimal';
      amount.pattern = '[0-9]{1,9}(\\.[0-9]{1,6})?';
      const owner = tradeField('Public Solana wallet address', 'Wallet public address');
      owner.pattern = '[1-9A-HJ-NP-Za-km-z]{32,44}';
      owner.autocomplete = 'off';
      owner.spellcheck = false;
      connectWallet(trade, owner);
      const prepare = node('button', 'Review order', trade, 'btn dark');
      prepare.disabled = true;
      const orderReview = node('p', '', review);
      orderReview.setAttribute('role', 'status');
      let preparationAvailable = false;
      let walletSubmission = false;
      let preparing = false;
      let orderRevision = 0;
      const updatePrepare = () => { prepare.disabled = !preparationAvailable || !selectedSide || preparing; };
      if (market.status !== 'open') orderReview.textContent = 'This market is closed to new orders.';
      else api('/health').then((health) => {
        preparationAvailable = health.orderPreparation === true;
        walletSubmission = health.walletSubmission === true;
        updatePrepare();
        orderReview.textContent = preparationAvailable ? (walletSubmission ? '' : 'You can connect a wallet for address lookup. Live signing and submission are turned off.')
          : 'Order preparation is unavailable. You can still connect your wallet to fill your public address.';
      }).catch(() => { orderReview.textContent = 'Order preparation availability could not be checked.'; });
      trade.addEventListener('input', () => { orderRevision++; if (preparationAvailable) orderReview.textContent = ''; });
      trade.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (prepare.disabled) return;
        const request = ++orderRevision;
        const order = { marketId: id, ownerPubkey: owner.value.trim(), side: selectedSide, amount: amount.value.trim() };
        preparing = true;
        updatePrepare();
        orderReview.textContent = 'Preparing unsigned order…';
        try {
          await ensureSession();
          const prepared = await api('/orders/prepare', 'POST', order);
          if (request !== orderRevision) return;
          orderReview.textContent = prepared.side.toUpperCase() + ' · ' + prepared.amount + ' USDC deposit'
            + (prepared.estimatedContracts ? ' · ' + prepared.estimatedContracts + ' estimated contracts' : '')
            + ' · unsigned';
          const quote = prepared.quote ?? {};
          const costs = node('dl', '', orderReview);
          for (const [label, value] of [
            ['Quoted order cost', quote.orderCostMicroUsd],
            ['Maximum price per contract', quote.maxPriceMicroUsd],
            ['Estimated protocol fee', quote.protocolFeeMicroUsd],
            ['Estimated venue fee', quote.venueFeeMicroUsd],
            ['Estimated total trading fee', quote.totalFeeMicroUsd],
          ]) {
            node('dt', label, costs);
            const amount = value == null ? 'Unavailable' : new Intl.NumberFormat('en-US', {
              style: 'currency', currency: 'USD', maximumFractionDigits: 6,
            }).format(BigInt(value) / 1000000n + '.' + (BigInt(value) % 1000000n).toString().padStart(6, '0'));
            node('dd', amount, costs);
          }
          node('p', 'Solana network fees are separate. Prepare a fresh review after 30 seconds.', orderReview);
          if (prepared.orderPubkey) {
            const link = node('a', 'Open order in Portfolio', node('span', ' ', orderReview));
            link.href = '#portfolio?' + new URLSearchParams({ order: prepared.orderPubkey });
          }
          if (walletSubmission && quote.totalFeeMicroUsd != null) {
            const approve = node('button', 'Review and approve in wallet', orderReview, 'btn dark');
            approve.type = 'button';
            approve.onclick = async () => {
              if (request !== orderRevision) return;
              approve.disabled = true;
              preparing = true;
              updatePrepare();
              try {
                const { submitPreparedOrder } = await import('/wallet-browser.mjs');
                if (request !== orderRevision) throw new Error('Order details changed. Prepare a fresh order.');
                const signature = await submitPreparedOrder(walletFor(order.ownerPubkey), prepared, order.ownerPubkey);
                orderReview.textContent = 'Submitted to Solana. Fill unconfirmed.';
                const receipt = node('a', 'View transaction', node('p', '', orderReview));
                receipt.href = 'https://solscan.io/tx/' + signature;
                const tracking = node('a', 'Track fill in Portfolio', node('p', '', orderReview));
                tracking.href = '#portfolio?' + new URLSearchParams({ order: prepared.orderPubkey, signature });
              } catch (error) { node('p', error.message, orderReview); }
              finally { preparing = false; updatePrepare(); }
            };
          } else if (walletSubmission) {
            node('p', 'Prepare again to get a total trading fee estimate before signing.', orderReview);
          }
        } catch (error) { if (request === orderRevision) orderReview.textContent = error.message; }
        finally { preparing = false; updatePrepare(); }
      });
      for (const side of ['Yes', 'No']) {
        const choice = node('button', side.toUpperCase(), sides, 'btn ghost');
        if (market.status === 'open') {
          const openTrade = node('button', 'Buy ' + side, tradeBar, 'btn ghost');
          openTrade.type = 'button';
          openTrade.onclick = () => {
            dialog.showModal();
            choice.click();
          };
        }
        choice.setAttribute('aria-pressed', 'false');
        choice.onclick = async () => {
          selectedSide = side.toLowerCase();
          orderRevision++;
          if (preparationAvailable) orderReview.textContent = '';
          for (const control of sides.children) {
            control.disabled = true;
            control.setAttribute('aria-pressed', String(control === choice));
          }
          updatePrepare();
          preview.textContent = 'Refreshing price…';
          try {
            const updated = await api('/markets/' + encodeURIComponent(id));
            const snapshot = updated.data ?? updated;
            const price = snapshot.pricing?.['buy' + side + 'PriceUsd'];
            preview.textContent = snapshot.status !== 'open' ? 'This market is closed to new orders.'
              : price == null ? 'Price unavailable.'
              : side.toUpperCase() + ' · $' + (Number(price) / 1e6).toFixed(3) + ' per share · indicative, before fees';
          } catch (error) { preview.textContent = error.message; }
          finally { for (const control of sides.children) control.disabled = false; }
        };
      }
    }
  } catch (error) {
    if (current === revision) node('p', error.message, panel);
  }
}

let pendingDiscovery;
function setInputModes(container, input, initial = 0) {
  const options = [
    ['Link', 'Paste a public post or article link...'],
    ['Excerpt', 'Paste an excerpt from what you read...'],
    ['My words', 'Write an idea in your own words...'],
  ];
  container.dataset.mode = initial;
  input.placeholder = options[initial][1];
  options.forEach(([label, placeholder], index) => {
    const button = node('button', label, container);
    button.type = 'button';
    button.setAttribute('aria-pressed', String(index === initial));
    button.onclick = () => {
      container.dataset.mode = index;
      for (const option of container.children) option.setAttribute('aria-pressed', String(option === button));
      input.placeholder = placeholder;
      input.focus();
    };
  });
}

const homeSearch = document.querySelector('#home-search');
const homeModes = homeSearch.querySelector('.discover-modes');
const homeInput = homeSearch.querySelector('textarea');
setInputModes(homeModes, homeInput);
homeSearch.onsubmit = (event) => {
  event.preventDefault();
  if (!homeInput.value.trim()) return;
  pendingDiscovery = { input: homeInput.value.trim(), mode: Number(homeModes.dataset.mode) };
  location.hash = '#discover';
};

const examples = [
  ['EXAMPLE X POST', 'Bitcoin could ', 'touch $150k', ' at some point in ', '2027', '.', [
    ['Direct match', 'Will Bitcoin trade at or above $150,000 at any point in 2027?', 41],
    ['Related market', 'Will Bitcoin close above $150,000 on December 31, 2027?', 29],
  ]],
  ['EXAMPLE ARTICLE', 'Solana could ', 'trade above $400', ' before ', 'July 2027', '.', [
    ['Related market', 'Will SOL close above $400 on June 30, 2027?', 22],
  ]],
  ['EXAMPLE NEWSLETTER', 'The data points to a ', 'Fed rate cut', ' at the ', 'March 2027 meeting', '.', [
    ['Direct match', 'Will the Fed cut rates at its March 2027 meeting?', 33],
  ]],
];
const exampleTabs = [...document.querySelectorAll('.hero-dots button')];
function showExample(index) {
  const [source, start, first, middle, second, end, markets] = examples[index];
  document.querySelector('#hero-source').textContent = source;
  const take = document.querySelector('#hero-take');
  take.replaceChildren(start);
  node('mark', first, take);
  take.append(middle);
  node('mark', second, take);
  take.append(end);
  const results = document.querySelector('#hero-results');
  results.replaceChildren();
  for (const [badge, question, yes] of markets) {
    const row = node('article', '', results, 'sample-market');
    const terms = node('div', '', row);
    node('span', badge, terms, badge === 'Direct match' ? 'cocoa-badge direct' : 'cocoa-badge related');
    node('p', question, terms);
    const prices = node('div', '', row, 'sample-prices');
    node('b', 'Yes ' + yes + '\u00a2', prices);
    node('b', 'No ' + (100 - yes) + '\u00a2', prices);
  }
  exampleTabs.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
}
exampleTabs.forEach((button, index) => { button.onclick = () => showExample(index); });
showExample(0);
addEventListener('hashchange', () => {
  if (location.hash !== '#how-it-works') window.scrollTo(0, 0);
  render();
});
render();
