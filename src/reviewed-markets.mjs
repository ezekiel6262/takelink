const nomination = {
  entity: 'Jon Ossoff',
  event: 'Wins and accepts the Democratic presidential nomination',
  cutoff: '2028 election cycle',
  jurisdiction: 'United States',
  windowStart: null, threshold: null, comparator: null, unit: null, measurementSource: null,
  winningCondition: 'Wins and accepts the nomination',
  resolutionSource: 'Consensus of official Democratic Party sources',
};

export const reviewedMarkets = new Map([['POLY-559661', {
  rules: 'This market will resolve to “Yes” if the named individual wins and accepts the 2028 nomination of the Democratic Party for U.S. president. Otherwise, this market will resolve to “No”.\n\nThe resolution source for this market will be a consensus of official Democratic Party sources.\n\nAny replacement of the democratic nominee before election day will not change the resolution of the market.',
  proposition: nomination,
}]]);

const bitcoinRules = '32122e270f1741fafae995053b22eeb35c7af5dcc9e64f9ddbfd9265ae33f3e1';
const bitcoinCloseMarkets = [
  ['POLY-7537861', '2026-12-09', '<50,000', '50000', null],
  ['POLY-7537863', '2026-12-09', '50,000-52,000', '50000', '52000'],
  ['POLY-7561343', '2026-12-10', '<46,000', '46000', null],
  ['POLY-7561346', '2026-12-10', '46,000-48,000', '46000', '48000'],
  ['POLY-7580398', '2026-12-11', '46,000-48,000', '46000', '48000'],
  ['POLY-7580401', '2026-12-11', '48,000-50,000', '48000', '50000'],
];
const reviewedQuestions = new Map();
for (const [id, date, title, lower, upper] of bitcoinCloseMarkets) {
  const cutoff = date + 'T17:00:00Z';
  const condition = upper ? 'at least ' + lower + ' and under ' + upper : 'under ' + lower;
  const proposition = {
    entity: 'bitcoin', event: 'price_close', cutoff, windowStart: null,
    threshold: upper ? lower + '–' + upper : lower, comparator: upper ? '[lower, upper)' : '<',
    unit: 'USDT', measurementSource: 'Binance BTC/USDT 1-minute candle close',
    winningCondition: 'The closing price is ' + condition + ' USDT.',
    resolutionSource: 'Binance BTC/USDT 1-minute candles', jurisdiction: null,
  };
  reviewedMarkets.set(id, { title, closesAt: cutoff, ruleHash: bitcoinRules, proposition });
  reviewedQuestions.set('will binance btc/usdt close ' + condition + ' at 17:00 utc on ' + date, proposition);
}
const fed = {
  entity: 'Federal Reserve', event: 'Federal Reserve rate cuts in 2026',
  cutoff: '2027-01-01T04:59:00Z', windowStart: '2026 calendar year in ET',
  threshold: '0', comparator: '=', unit: 'cuts', measurementSource: 'Federal funds target range decisions',
  winningCondition: 'Zero qualifying rate cuts, including unscheduled decisions.',
  resolutionSource: 'Official Federal Reserve FOMC statements', jurisdiction: 'United States',
};
reviewedMarkets.set('POLY-616902', { title: '0 (0 bps)', closesAt: fed.cutoff,
  ruleHash: 'd5fd02af7e03939d29bb8d9398514a5a29b1d4cba8aca47a3de5bdbba586e765', proposition: fed });
reviewedQuestions.set('will the fed make zero rate cuts in 2026', fed);

const nbaTeams = new Map();
for (const [id, title, shorthand] of [
  ['POLY-2243308', 'Philadelphia 76ers', '76ers'],
  ['POLY-2243297', 'Boston Celtics', 'celtics'],
]) {
  const proposition = {
    entity: title, event: 'NBA championship', cutoff: '2027-07-01T03:59:00Z',
    windowStart: '2026–27 NBA season', threshold: null, comparator: null,
    unit: null, measurementSource: null,
    winningCondition: 'Named champion for 2026–27. Multiple champions use alphabetical order. Cancellation, postponement beyond cutoff, or no champion resolves Other.',
    resolutionSource: 'Official NBA information or a consensus of credible reporting', jurisdiction: null,
  };
  reviewedMarkets.set(id, { title, closesAt: proposition.cutoff,
    ruleHash: 'ce3efa01f29eac860f206862006d35de657ac51d1b82208674088dc39c250e18', proposition });
  nbaTeams.set(shorthand, proposition);
  nbaTeams.set(title.toLowerCase(), proposition);
}

export function parseReviewedTake(text) {
  const key = text.trim().toLowerCase().replace(/[$,]/g, '').replace(/[.!?]$/, '').replace(/\s+/g, ' ');
  const reviewed = reviewedQuestions.get(key);
  if (reviewed) return { claim: { ...reviewed }, missing: [] };
  const nba = key.match(/^(?:(?:will|i think) )?(?:the )?(.+?) (?:will )?wins? the (?:2027 |2026[-–]27 )?(nba championship|eastern conference(?: championship)?)(?: (?:in 2027|this season))?$/);
  const team = nba && nbaTeams.get(nba[1]);
  if (team && /2027|2026[-–]27/.test(key)) {
    if (nba[2] === 'nba championship') return { claim: { ...team }, missing: [] };
    const { cutoff, resolutionSource, ...shared } = team;
    return { claim: { ...shared, event: 'Eastern Conference championship',
      winningCondition: 'Wins the Eastern Conference for 2026–27.' }, missing: ['cutoff', 'resolutionSource'] };
  }
  if (/^(?:i think )?jon ossoff (?:will win and accept|wins and accepts) the 2028 democratic presidential nomination[.!?]?$/i.test(text)) {
    return { claim: { ...nomination }, missing: [] };
  }
  if (/^(?:i think )?jon ossoff (?:will win|wins) the 2028 (?:u\.?s\.? )?presidential election[.!?]?$/i.test(text)) {
    const { resolutionSource, ...shared } = nomination;
    return { claim: { ...shared, event: 'Wins the presidential general election',
      winningCondition: 'Wins the general election' }, missing: ['resolutionSource'] };
  }
}
