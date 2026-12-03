// Compare normalized claims. Missing information must never establish equivalence.
const fields = [
  'entity', 'event', 'windowStart', 'cutoff', 'threshold', 'comparator',
  'unit', 'measurementSource', 'winningCondition', 'resolutionSource', 'jurisdiction',
];

function compare(claim, contract) {
  return fields.flatMap((field) => {
    const expected = claim[field];
    const actual = contract[field];
    if (expected === actual && expected !== undefined) return [];
    return [{ field, expected: expected ?? null, actual: actual ?? null,
      reason: expected === undefined || actual === undefined ? 'unverified' : 'different' }];
  });
}

// Values are canonical strings. Use null only for explicitly inapplicable fields.
// An adapter must verify the authoritative rules before setting rulesVerified.
export function matchMarkets(claim, markets, coverage, now = Date.now()) {
  const candidates = [];
  for (const market of markets) {
    const contract = market.proposition;
    const closesAt = Date.parse(market.closesAt);
    if (market.status !== 'open' || !Number.isFinite(closesAt) || closesAt <= now) continue;
    const sameEntity = Boolean(claim.entity) && claim.entity === contract.entity;
    const sameEvent = Boolean(claim.event) && claim.event === contract.event;
    if (!sameEntity && !sameEvent) continue;
    const differences = compare(claim, contract);
    if (!market.rulesVerified) differences.push({ field: 'rules', reason: 'unverified' });
    candidates.push({ market, differences, direct: sameEntity && sameEvent && differences.length === 0 });
  }
  candidates.sort((a, b) => Number(b.direct) - Number(a.direct)
    || a.differences.length - b.differences.length
    || a.market.id.localeCompare(b.market.id));
  const direct = candidates.filter((candidate) => candidate.direct);
  const related = candidates.filter((candidate) => !candidate.direct);
  return {
    outcome: direct.length ? 'direct' : coverage.complete === true
      ? related.length ? 'related_only' : 'no_direct_match'
      : 'search_incomplete',
    coverage,
    direct,
    related,
  };
}
