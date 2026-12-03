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

export function parseReviewedTake(text) {
  if (/^(?:i think )?jon ossoff (?:will win and accept|wins and accepts) the 2028 democratic presidential nomination[.!?]?$/i.test(text)) {
    return { claim: { ...nomination }, missing: [] };
  }
  if (/^(?:i think )?jon ossoff (?:will win|wins) the 2028 (?:u\.?s\.? )?presidential election[.!?]?$/i.test(text)) {
    const { resolutionSource, ...shared } = nomination;
    return { claim: { ...shared, event: 'Wins the presidential general election',
      winningCondition: 'Wins the general election' }, missing: ['resolutionSource'] };
  }
}
