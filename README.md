# TakeLink

TakeLink helps people discover live prediction markets around what they read. Start with a public post or article link, paste an excerpt from a longer piece, or write an idea. Discover searches Jupiter by topic for readable X posts and compares rule terms when the input describes a specific outcome. When there is no direct match, users can draft and request a market. For links that need more context, users can paste the relevant passage.

- [Live app](https://takelink.vercel.app/)
- [Discover](https://takelink.vercel.app/#discover)

## Judge walkthrough

World discovery can be enabled with a server-only WORLD_API_KEY from World’s developer program. World results are discovery candidates. Optional AI-assisted topic extraction for public links requires AI_GATEWAY_API_KEY and TAKELINK_AI_MODEL (a Vercel AI Gateway model ID). Pasted private excerpts use local topic extraction.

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

The app supports discovery, market rules and indicative prices, Watchlist, public share links, request capture, Phantom address autofill, unsigned buy preparation, Portfolio lookup, and unsigned reviews for full-position sales and eligible claims. Direct matching uses reviewed rules. Wallet submission requires a controlled mainnet verification. General public-link extraction and out-of-app listing notifications remain pending.

TakeLink fits the [Solana Perps and Prediction Markets main track](https://hackathons.solana.com/hackathons/perps-and-prediction-markets#rules). Its primary product category is Trading, with Consumer as a secondary fit. Jupiter supplies market inventory and constructs Solana transactions for Phantom authorization. Matching, saved markets, sharing, and requests are handled off-chain. The Spark bounty requires core use of the PREDICT pm-AMM and is outside this Jupiter build.
