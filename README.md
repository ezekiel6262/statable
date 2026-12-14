# Statable

**Your crypto income has a bigger story.**

Statable is a consumer finance app that helps crypto earners understand and prove their income. Using Solana transaction history and CoinGecko market data, Statable lets users reconstruct their earnings, simulate alternative financial decisions, measure the impact of volatility, and generate verifiable financial evidence for real-world applications.

## Your Income Story

The dashboard charts priced, reviewed income by month and flags missing quotes. Consistency counts calendar months with reviewed income across the selected period, including partial months. The highest and lowest earning months exclude months with missing prices and months without reviewed payments. Incomplete scans can change these results.

Choose a conversion strategy and download the story PNG. The image contains consistency and simulated returns as percentages. Names, amounts, dates and addresses stay out of the export.

## Same income. Different outcomes.

Compare holding SOL with converting any percentage of each reviewed SOL payment to USDC. The simulation uses receipt-day USD values and the CoinGecko SOL quote at the end of the last completed UTC day in the period. Reviewed USDC income stays at its receipt value. The model assumes a $1 peg and excludes fees, taxes, spending, unpriced receipts and other tokens. Hypothetical balances stay out of reports.

Select Holder (0%), Balanced (70%), Conservative (100%) or Custom. Scrub the chart to inspect gains and losses against full conversion at each SOL receipt date and at the close. Load up to five additional daily CoinGecko prices for the live chart. The observed price range depends on the sampled dates. The 10% sensitivity example is hypothetical.

The observed swaps comparison uses finalized wallet activity. For supported Jupiter sales with exactly two net changes (native SOL out and USDC in), it allocates reviewed SOL first and prorates the proceeds of larger sales. It assumes proceeds are retained and ignores network fees. The estimate cannot establish which SOL funded a sale or reconstruct the actual wallet balance. Incomplete scans, missing receipts, ambiguous ordering and unsupported outflows can prevent comparison. Estimates stay out of proof documents and recap images.

Download a PNG locally to share the strategy and percentage difference from holding. The card omits amounts, dates and wallet identifiers. Demo prices and outcomes are fictional.

## Explore what could be. Prove what is.

Statable turns reviewed Solana receipts into Freelance Proof, Nomad Proof, Gift Statement, or Full Source-of-Funds for an application reviewer. The evidence records what happened onchain, the applicant's explanation, and the USD valuation or price gap.

[Production](https://statable.scionhub.xyz/) · [Live onboarding](https://statable.scionhub.xyz/onboarding/) · [Demo workspace](https://statable.scionhub.xyz/demo/) · [Sample reviewer view](https://statable.scionhub.xyz/demo/#reviewer) · [Demo video](https://statable.scionhub.xyz/demovideo)

## Judge walkthrough

[Follow Zek’s guided demo](https://statable.scionhub.xyz/demo/#tour). Compare Zek’s 18 SOL payment at two prices, adjust the USDC share and open the income statement to check what counts. All data is fictional. No registration or wallet connection is required.


1. Open the separate demo workspace and move the conversion slider from 0% to 70% to 100%. Compare the four statement templates and inspect the pooled payout and own-wallet transfer. Sample names, payments, valuations, and signatures are fictional. The live workspace starts empty.
2. [Explore income as a guest](https://statable.scionhub.xyz/quick-preview/). Paste a public Solana address or sign a wallet-control message with Phantom. Guest reviews last until reload or exit. Public-address drafts explicitly mark ownership as unverified. No email or transfer is required.
3. In Receipts, browse a preset or custom date range and scan that range if more history is needed. In Statements, use Prepare freelance income to confirm the payer, explain the purpose, and explicitly include eligible payments. Preview the disclosure and check scan coverage before exporting the PDF.
4. For Nomad Proof, review recurring receipts and compare priced totals by month. For Gift Statement, mark reviewed gifts and use the receipt note for the donor relationship, purpose, or declaration reference. Donor names and payment purposes are applicant declarations. Live exports can include applicant notes when records are disclosed.
5. Sign in with a confirmed Statable account to publish a reviewer link. Open it in another browser, inspect the evidence, then revoke the link and reload the reviewer page.

## Run locally

Use Node.js 22 or later.

```sh
npm ci
node build.mjs
node --test
node server.mjs
```

Open [localhost:3000](http://localhost:3000). For live accounts and reviewer sharing, copy `.env.example` to an ignored `.env.local`, configure the values, and start with `node --env-file=.env.local server.mjs`. Apply the SQL files in `database/` to a dedicated Supabase project and allow the intended app URL in Supabase Auth redirects. For deployment, use the repository root in Vercel with the tracked `vercel.json`.

## How CoinGecko API is used

In a connected live workspace, open **DeFi Positions and Pools**. Enter a Solana DEX pool address to inspect CoinGecko reserves, 24-hour volume, up to 14 daily OHLCV candles, and recent liquidity changes where the configured plan supplies them. Kamino's public data API supplies separate lending and managed liquidity positions and the latest lending activity. Missing coverage and unknown values are labeled. This view is read-only.

CoinGecko resolves SPL mints on Solana to asset IDs and supplies historical daily USD prices. Statable multiplies the original token amount by the daily quote, reports the quote date separately from the transaction timestamp, and excludes unpriced rows from fiat totals. The Analyst key uses `STATABLE_COINGECKO_PRO_KEY` and the Pro endpoint. A Demo key is optional for basic development. Keep either key server-side.

## How Solana is used

A Phantom Ed25519 message proves control of a wallet at signing time. Statable scans finalized activity on the wallet and discovered token accounts, checks direct transfers, and preserves the mint, amount, timestamp, and direct sender. The earlier funding lookup shows bounded same-asset observations. Applicant labels and purposes are declarations.

Signed-in users can create wallet- or mint-based rules on Saved Payers. An exact wallet match suggests the saved payer name. A mint match identifies the saved asset only. Categories such as salary, staking rewards and airdrops are applicant-defined and never automatically counted as income. A verified wallet connected while signed in automatically restores account reviews and saves changes. Use Link wallet & save to account to explicitly move a guest workspace into a signed-in account.

## Build-window scope

Statable had an earlier reference app and a supplied frontend design. The December build adds the live Solana receipt pipeline, historical mint pricing, multi-year review, bounded upstream inspection, Supabase account backups, and expiring reviewer publication. The December commits and contemporaneous project history support the distinction between the reference and this entry.

## Design reference

These handoff screenshots show the sample layout before the latest live-account and reviewer updates.

![Desktop receipt review](statable-handoff/screenshots/desktop/receipts.png)
![Mobile statement builder](statable-handoff/screenshots/mobile/statements.png)
![Desktop reviewer view](statable-handoff/screenshots/desktop/reviewer.png)

## Current coverage

Live import covers eligible direct transfers. Networks with incomplete RPC history, closed token accounts, swaps, and multi-transfer transactions can leave gaps. Reports are USD-only. Public links recheck the submitted direct receipts and their price evidence and currently accept up to 20 rows. Upstream leads stay in the local preview and PDF. Document uploads, multi-wallet reconciliation, and automated historical backfill are pending. Verify confirmation and recovery email delivery with your Supabase Auth configuration before release.

The wallet overview loads current finalized SOL and SPL balances alongside a one-year activity window. Wallet flows are by asset and exclude separately listed SOL network fees. Scans show when coverage is incomplete. Older years are loaded on request. Token names and symbols are resolved by Solana mint using CoinGecko onchain metadata. The trading section matches simple Jupiter v6 token/USDC swaps when the loaded balances reconcile to known FIFO lots. It reports realized trading P&L in USDC before SOL fees and can export the available trade results as CSV. Other swaps, missing cost basis, off-wallet trades, and unrealized P&L are outside this calculation.
