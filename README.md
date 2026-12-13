# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/prasadreddys/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/prasadreddys/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar: a dashboard that ranks pre-token DeFi protocols by what their token would be worth, and shows how to farm each one. Built for make.fun's "Build the best token launch radar" bounty. It reads the house's sealed DefiLlama snapshot (758 protocols at or above $5M TVL, 14 Nov 2026) and ranks 200 of them: all 40 watchlist protocols, every launch candidate below the $50M floor (138), and the 22 highest-value adjacent protocols below the floor, flagged as adjacent wherever they appear.

## The model

Implied value = TVL × multiple, and the multiple's base is measured from the snapshot itself, not chosen. The 128 protocols that record a token and a positive market cap each contribute their market-cap/TVL ratio (ratios above 10 capped at 10); a category's base is the median ratio of its trading peers, shrunk toward the global median (0.214) in log space when the category has fewer than eight peers, so one or two names cannot set an extreme price. Risk Curators, for example, shrink from a single peer's 2.975 to a base of 0.362. The base then moves with momentum (7-day TVL change clamped to −50%…+100%, weighted 0.6) and seasoning (+12% per year run with no token recorded, up to five years; a missing tracked-since date gets a neutral factor, flagged, never an invented age). The final multiple is clamped to 0.01…2.50. Every figure comes from the snapshot's own record: TVL, 7-day growth, time with no token, and the peer ratios above. Protocols whose token already trades are never ranked; they are the peer set, shown apart with their own ratios. "Records no token" means the snapshot's DefiLlama record carries no token for the protocol. It is not proof the protocol has none, and an implied value is this entry's own claim about what a token would be worth if the protocol stayed as it is, not a prediction of whether or when a token is issued.

## Who gets ranked

A launch candidate records no token (no market cap, no CoinGecko id, no symbol) and is not an exchange, a versioned pool, or a wrapped, staked or bridged product of a token that already trades. The board holds all 40 watchlist protocols and all 138 launch candidates below the floor, then completes its 200 rows with the 22 highest-value adjacent protocols below the floor: pre-token by the record, but in a product category the watchlist rule sets aside. Adjacent rows are flagged, never passed off as launch candidates. Protocols above the floor that the house watchlist set aside (exchanges, WBTC, Binance staked ETH and their kind) are not ranked either.

## Farm plans

Every ranked protocol carries a six-step farm plan built from its own record: its category, TVL, chains, 7-day change and tracked-since date. Ticket sizes scale with TVL ($25 to $500), the core action is the category's real one (supply and borrow 30% for lending, a two-sided LP for a DEX, a 40% CDP mint, a curated vault allocation for Risk Curators), a second chain or a growth-aware staging step follows from the protocol's own data, and every step carries its own dollar cost and time. Each detail view totals the plan: capital at most, network fees, weeks end to end.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <kit>/input/snapshot.json
```

Node 22, standard library only, no network. It writes `board.json` (200 ranked rows with farm plans), `data.js`, `dashboard/` and `screenshots/` to the output directory, and `dossier.json` last. Two runs write the same bytes.

## The dashboard

`dashboard/` is an offline static page. It opens with the model and the peer evidence table (category, trading peers, median ratio, middle half, base used, basis), then a board ranked by implied value with status badges, per-row multiples with peer counts, and value bars. Search, status, category and chain filters and five sort orders are built in. Every protocol has a detail view with the exact pricing breakdown (TVL × base × momentum × seasoning, with the peer derivation spelled out) and its six-step farm plan with a plan budget. A separate "Already trading" section lists the top 50 protocols whose token already trades by market cap, with each one's market-cap/TVL ratio.

---

<sub>Entered on [make.fun](https://make.fun/?ref=95gaw808&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
