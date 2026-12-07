const assets = new Map([
  ['btc', 'bitcoin'], ['bitcoin', 'bitcoin'],
  ['eth', 'ethereum'], ['ethereum', 'ethereum'],
  ['sol', 'solana'], ['solana', 'solana'],
]);

// Deliberately narrow grammar. Anything outside it goes through claim review.
export function parseTake(text) {
  const reviewed = parseReviewedTake(text);
  if (reviewed) return reviewed;
  const match = text.match(/^(?:will\s+|i think\s+)?(bitcoin|btc|ethereum|eth|solana|sol)\s+(?:will\s+)?(touch(?:es)?|reach(?:es)?|tags?|hits?|close(?:s)? above|close(?:s)? below)\s+\$([0-9]+(?:,[0-9]{3})*(?:\.[0-9]+)?)([km])?(?:\s+(?:(by|before)\s+(\d{4}-\d{2}-\d{2})|(?:at some point\s+)?in\s+(\d{4})))?[.!?]?$/i);
  if (!match) return { claim: null, missing: ['entity', 'event'] };
  const [, asset, verb, rawAmount, suffix, boundary, date, year] = match;
  const action = verb.toLowerCase();
  const [whole, fraction = ''] = rawAmount.replaceAll(',', '').split('.');
  const digits = whole + fraction;
  const point = whole.length + (suffix?.toLowerCase() === 'm' ? 6 : suffix ? 3 : 0);
  const padded = digits.padEnd(point, '0');
  const integer = padded.slice(0, point).replace(/^0+(?=\d)/, '');
  const decimal = padded.slice(point).replace(/0+$/, '');
  const claim = {
    entity: assets.get(asset.toLowerCase()),
    event: action.startsWith('close') ? 'price_close' : 'price_reaches',
    threshold: decimal ? integer + '.' + decimal : integer,
    comparator: action.endsWith(' below') ? '<' : action.endsWith(' above') ? '>' : '>=',
    unit: 'USD',
  };
  // Date-only language has no timezone and does not define trading close.
  const dateHint = date ? { boundary: boundary.toLowerCase(), date } : year ? { boundary: 'in', date: year } : null;
  return { claim, dateHint, missing: ['cutoff', 'measurementSource', 'winningCondition', 'resolutionSource'] };
}
import { parseReviewedTake } from './reviewed-markets.mjs';

