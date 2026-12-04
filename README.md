# TakeLink

TakeLink compares a take with live Jupiter prediction-market rules. It shows a direct match when reviewed terms agree, explains a related result, and makes search coverage visible.

- [Live app](https://takelink.vercel.app/)
- [Discover](https://takelink.vercel.app/#discover)

## Judge walkthrough

1. Try **Jon Ossoff wins and accepts the 2028 Democratic presidential nomination** in Discover. While the reviewed market remains open and its rules remain unchanged, it appears as a direct match.
2. Try **Jon Ossoff wins the 2028 presidential election**. A nomination and a general election are different outcomes, which the comparison explains.
3. Open the market, read its rules, save it, then revisit Watchlist. Optional sharing publishes only the summary you enter and a market link.
4. Try a broader question. Use an approved public search phrase to retrieve Jupiter candidates, or correct the interpreted terms before searching again.

## Local setup

Requires Node.js 24 and npm. Run `npm ci`, then `npm start`. Open `http://127.0.0.1:3000`. The start script builds the browser wallet bundle. Run `npm test` for the automated suite. Local storage defaults to SQLite.

## Deployment

Vercel serves the browser app and Node API. Production uses Neon Postgres via `DATABASE_URL`. `JUPITER_API_KEY` is a server-only key for authenticated venue requests. Leave wallet submission disabled until a real order has been independently reviewed and a controlled end-to-end test is authorized.

## Scope today

An operator can attach a reviewed listing using an authenticated `PUT /api/internal/requests/:id/listing` with `marketId`, the exact venue `reviewedRules`, and `confirmTermsMatch: true` after comparing the request terms. Configure `TAKELINK_OPERATOR_TOKEN` as a server secret. Watchlist shows the update in-app and rechecks live rules before opening the listing.

Production supports discovery, market rules and indicative prices, Watchlist, public share links, request capture, Phantom address autofill, unsigned buy preparation, and Portfolio lookup. Direct matching uses reviewed rules. General public-link extraction, on-chain buy verification, selling, claims, and out-of-app listing notifications are pending.

Hackathon positioning: Trading with a Consumer entry point for Solana prediction markets. The app uses Jupiter for market inventory and order construction and Phantom for user authorization. Matching, saved markets, sharing, and requests are handled off-chain.
