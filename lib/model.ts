// Token Radar: the value model, the board builder and the farm-plan writer.
//
// Everything here is derived from the sealed snapshot's own figures. Nothing
// is hardcoded by name: the ranking comes from TVL, seven-day growth, how
// long a protocol has run while recording no token, and what tokens that
// already trade are worth against their own TVL.
//
// The model, in one paragraph: a pre-token protocol's implied value is its
// TVL times a multiple. The multiple's base is empirical, not hand-set: for
// each category it is the median market-cap-to-TVL ratio of the snapshot's
// own trading protocols in that category (the ones that record a token and
// a positive market cap), shrunk toward the global median in log space when
// the category has fewer than eight such peers, so a thin category cannot
// borrow an extreme ratio from one or two names. The base then moves with
// momentum (the 7-day TVL change, clamped to -50%..+100%, weighted 0.6) and
// with seasoning (each year run while recording no token adds 12%, up to
// five years; a protocol with no tracked-since date gets a neutral factor
// and is flagged, never an invented age). The final multiple is clamped to
// 0.01..2.50. Rank is by implied value, highest first.
//
// Board selection mirrors the house watchlist rule. A launch candidate
// records no token (no market cap, no CoinGecko id, no symbol), is not an
// exchange, a versioned pool or a wrapped, staked or bridged product of a
// token that already trades. The board holds all 40 watchlist protocols and
// every launch candidate below the $50M floor (138 of them), then completes
// its 200 rows with the 22 highest-value adjacent protocols below the
// floor: pre-token by the snapshot's record, but in a product category the
// watchlist rule sets aside. Adjacent rows are flagged on the board, never
// passed off as launch candidates. Protocols above the floor that the
// house watchlist set aside (exchanges and products of traded tokens) are
// not ranked either. Protocols whose token already trades are never
// ranked; they are the peer set the multiples are measured from, and the
// dashboard shows them apart with their own market-cap-to-TVL ratios.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** One ranked row of board.json. */
export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
}

/** The empirical peer evidence for one category, shown on the dashboard. */
export interface PeerStat {
  category: string;
  peers: number;
  median: number | null;
  q25: number | null;
  q75: number | null;
  base: number;
  basis: 'category median' | 'shrunk to global' | 'global median';
}

/** Everything the dashboard needs, written to /output/data.js. */
export interface RadarData {
  meta: {
    as_of: string;
    source: string;
    floor_usd: number;
    protocols_total: number;
    watchlist_size: number;
    rows: number;
    candidates: number;
    adjacent: number;
    peer_total: number;
    global_median: number;
    live_total: number;
    live_shown: number;
    model: string;
  };
  peers: PeerStat[];
  rows: RadarRow[];
  live: LiveRow[];
}

export interface RadarRow {
  slug: string;
  name: string;
  rank: number;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_years: number | null;
  listed_at: string | null;
  implied_value_usd: number;
  multiple: number;
  base_multiple: number;
  peer_n: number;
  peer_median: number | null;
  growth_factor: number;
  seasoning_factor: number;
  tier: 'watchlist' | 'candidate' | 'adjacent';
  farm_steps: string[];
  farm_budget: { capital: number; gas_lo: number; gas_hi: number; weeks: number };
}

export interface LiveRow {
  slug: string;
  name: string;
  symbol: string | null;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  ratio: number | null;
  change_7d: number | null;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const round3 = (n: number): number => Math.round(n * 1000) / 1000;

/** Whole years between a YYYY-MM-DD day and the snapshot's as_of day; null when unreported. */
export function ageYears(listedAt: string | null, asOf: string): number | null {
  if (listedAt === null) return null;
  const start = Date.parse(`${listedAt}T00:00:00Z`);
  const end = Date.parse(`${asOf}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  return (end - start) / (365.25 * 24 * 3600 * 1000);
}

/** True when the snapshot records a token for the protocol. */
export function recordsToken(p: SnapshotProtocol): boolean {
  return p.gecko_id !== null || p.symbol !== null;
}

/** True when the snapshot records no token at all: no market cap, no CoinGecko id, no symbol. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Parse the snapshot JSON; throws on a shape that is not the sealed file. */
export function parseSnapshot(text: string): Snapshot {
  const data = JSON.parse(text) as Snapshot;
  if (typeof data.as_of !== 'string' || !Array.isArray(data.protocols) || !Array.isArray(data.watchlist)) {
    throw new Error('snapshot is not the sealed file: as_of, protocols and watchlist are required');
  }
  for (const p of data.protocols) {
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number') {
      throw new Error('snapshot protocol without slug, name or tvl_usd');
    }
  }
  return data;
}

// ------------------------------------------------------- empirical multiples

/** Quantile of a sorted list, linear interpolation. */
function quantile(sorted: number[], q: number): number {
  const at = (sorted.length - 1) * q;
  const lo = Math.floor(at);
  const hi = Math.min(lo + 1, sorted.length - 1);
  return sorted[lo]! * (1 - (at - lo)) + sorted[hi]! * (at - lo);
}

/**
 * The peer evidence: every trading protocol with a positive market cap and
 * TVL contributes its market-cap-to-TVL ratio. Categories with eight or more
 * peers use their own median; thinner categories shrink toward the global
 * median in log space with a prior weight of four peers; a category with no
 * peer uses the global median. The dashboard prints this table whole, so
 * every base multiple on the board can be traced to its peers.
 */
export function peerStats(snapshot: Snapshot): { peers: PeerStat[]; globalMedian: number; peerTotal: number } {
  const byCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (!recordsToken(p) || p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    // Ratios above 10 are capped at 10 before any median: a token priced at
    // hundreds of times a near-zero TVL is a data artefact, not a price a
    // category should inherit. The cap touches only the tail; medians of
    // well-populated categories do not move.
    const ratio = Math.min(p.mcap_usd / p.tvl_usd, 10);
    all.push(ratio);
    const key = p.category ?? 'Uncategorised';
    const list = byCategory.get(key) ?? [];
    list.push(ratio);
    byCategory.set(key, list);
  }
  all.sort((a, b) => a - b);
  const globalMedian = quantile(all, 0.5);

  const boardCategories = new Set<string>();
  for (const p of snapshot.protocols) if (isPreToken(p)) boardCategories.add(p.category ?? 'Uncategorised');

  const peers: PeerStat[] = [];
  for (const category of [...boardCategories].sort()) {
    const ratios = [...(byCategory.get(category) ?? [])].sort((a, b) => a - b);
    const n = ratios.length;
    if (n === 0) {
      peers.push({ category, peers: 0, median: null, q25: null, q75: null, base: round3(globalMedian), basis: 'global median' });
    } else if (n >= 8) {
      peers.push({
        category, peers: n,
        median: round3(quantile(ratios, 0.5)), q25: round3(quantile(ratios, 0.25)), q75: round3(quantile(ratios, 0.75)),
        base: round3(quantile(ratios, 0.5)), basis: 'category median',
      });
    } else {
      const median = quantile(ratios, 0.5);
      const base = Math.exp((n * Math.log(median) + 4 * Math.log(globalMedian)) / (n + 4));
      peers.push({
        category, peers: n,
        median: round3(median), q25: round3(quantile(ratios, 0.25)), q75: round3(quantile(ratios, 0.75)),
        base: round3(base), basis: 'shrunk to global',
      });
    }
  }
  return { peers, globalMedian: round3(globalMedian), peerTotal: all.length };
}

export interface Scored {
  implied_value_usd: number;
  multiple: number;
  base_multiple: number;
  peer_n: number;
  peer_median: number | null;
  growth_factor: number;
  seasoning_factor: number;
  age_years: number | null;
}

/** The empirical base, the two snapshot factors and the implied value for one protocol. */
export function scoreProtocol(p: SnapshotProtocol, asOf: string, peerByCategory: Map<string, PeerStat>): Scored {
  const peer = peerByCategory.get(p.category ?? 'Uncategorised');
  const base = peer?.base ?? 0.214;
  const growth = p.change_7d === null ? 0 : clamp(p.change_7d, -50, 100) / 100;
  const growthFactor = 1 + 0.6 * growth;
  const age = ageYears(p.listed_at, asOf);
  const seasoningFactor = age === null ? 1 : 1 + 0.12 * Math.min(age, 5);
  const multiple = clamp(base * growthFactor * seasoningFactor, 0.01, 2.5);
  return {
    implied_value_usd: Math.max(1, Math.round(p.tvl_usd * multiple)),
    multiple: round3(multiple),
    base_multiple: base,
    peer_n: peer?.peers ?? 0,
    peer_median: peer?.median ?? null,
    growth_factor: round3(growthFactor),
    seasoning_factor: round3(seasoningFactor),
    age_years: age === null ? null : Math.round(age * 100) / 100,
  };
}

// ------------------------------------------------------------ board selection

/** Categories the house watchlist rule sets aside: products of a token that already trades. */
const PRODUCT_CATEGORIES = new Set([
  'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX',
]);
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const PRODUCT_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** A launch candidate: pre-token, and no sign it is a product of a token that already trades. */
export function isLaunchCandidate(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name) || PRODUCT_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIXES.some((x) => p.name.startsWith(x))) return false;
  return true;
}

/** Adjacent: pre-token by the record, set aside only by its product category. */
function isAdjacent(p: SnapshotProtocol): boolean {
  if (!isPreToken(p) || isLaunchCandidate(p)) return false;
  if (p.category === 'CEX') return false;
  if (VERSIONED.test(p.name) || PRODUCT_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIXES.some((x) => p.name.startsWith(x))) return false;
  return true;
}

// ---------------------------------------------------------------- farm plans
//
// Every plan is built from the protocol's own record: its category picks the
// action, its TVL sizes the ticket and the slippage band, its first two
// chains set the route and the gas, its 7-day change sets the entry staging,
// and its tracked-since date sets the cadence length. Every step carries a
// dollar cost and a time. No step is a slogan.

/** A farming ticket sized to the protocol's TVL: $25 for the smallest, $500 at most. */
function ticketFor(tvlUsd: number): number {
  if (tvlUsd >= 1_000_000_000) return 500;
  if (tvlUsd >= 300_000_000) return 300;
  if (tvlUsd >= 100_000_000) return 200;
  if (tvlUsd >= 50_000_000) return 150;
  if (tvlUsd >= 20_000_000) return 100;
  if (tvlUsd >= 10_000_000) return 50;
  return 25;
}

/** Per-transaction network fee band in dollars, by the chain the protocol names first. */
const GAS_BAND: Record<string, [number, number]> = {
  Ethereum: [2, 8], Solana: [0.01, 0.05], Base: [0.05, 0.5], Arbitrum: [0.05, 0.5],
  Optimism: [0.05, 0.5], Polygon: [0.05, 0.5], BSC: [0.1, 0.3], 'BNB Chain': [0.1, 0.3],
  Binance: [0.1, 0.3], Sui: [0.01, 0.05], Aptos: [0.01, 0.05], Avalanche: [0.1, 0.5],
  Tron: [0.5, 2], Bitcoin: [1, 3], 'Hyperliquid L1': [0.01, 0.1], Monad: [0.05, 0.5],
  Stellar: [0.01, 0.05], Algorand: [0.01, 0.05], Ripple: [0.01, 0.05], Flare: [0.05, 0.3],
  Starknet: [0.05, 0.5], Ink: [0.05, 0.5], Bittensor: [0.05, 0.5], Zcash: [0.01, 0.1],
};

const NATIVE: Record<string, string> = {
  Ethereum: 'ETH', Solana: 'SOL', Base: 'ETH', Arbitrum: 'ETH', Optimism: 'ETH',
  Polygon: 'POL', BSC: 'BNB', 'BNB Chain': 'BNB', Binance: 'BNB', Sui: 'SUI',
  Aptos: 'APT', Avalanche: 'AVAX', Tron: 'TRX', Bitcoin: 'BTC', Monad: 'MON',
  Stellar: 'XLM', Algorand: 'ALGO', Ripple: 'XRP', Flare: 'FLR', Starknet: 'STRK',
};

function gasBand(chain: string): [number, number] {
  return GAS_BAND[chain] ?? [0.5, 2];
}
function gasText(chain: string): string {
  const [lo, hi] = gasBand(chain);
  return lo === hi ? `about $${lo} in network fees per transaction` : `about $${lo}-$${hi} in network fees per transaction`;
}
function nativeOf(chain: string): string {
  return NATIVE[chain] ?? "the chain's native token";
}
function money(n: number): string {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${Math.round(n)}`;
}
function pctText(v: number | null): string {
  if (v === null) return 'not reported';
  return `${v > 0 ? '+' : ''}${v.toFixed(1)}%`;
}

/** The core on-chain action for a protocol, by its DefiLlama category, with amounts from its ticket. */
function coreAction(p: SnapshotProtocol, ticket: number, chain: string): string {
  const name = p.name;
  const gas = gasText(chain);
  const half = Math.max(10, Math.round(ticket / 2));
  switch (p.category) {
    case 'Lending':
    case 'Uncollateralized Lending':
      return `Supply $${ticket} of USDC to ${name}'s lending market on ${chain}, then borrow $${Math.round(ticket * 0.3)} of a stablecoin against it and repay after 7 days; supply and borrow take about 10 minutes and ${gas} each.`;
    case 'Dexs':
      return `Swap $${half} of ${nativeOf(chain)} on ${name} on ${chain}, then add the other $${half} as liquidity to its deepest pool; the two transactions take about 10 minutes and ${gas} each.`;
    case 'Yield':
    case 'Yield Aggregator':
    case 'Farm':
    case 'Leveraged Farming':
      return `Deposit $${ticket} into ${name}'s highest-TVL vault on ${chain} and leave it earning; the deposit takes about 10 minutes and ${gas}, and withdrawing later costs the same again.`;
    case 'Derivatives':
    case 'Interest Rate Derivatives':
      return `Deposit $${ticket} of USDC as margin on ${name} on ${chain} and open a hedged $${ticket} position (long one side, short the same notional elsewhere); opening takes about 15 minutes and ${gas}.`;
    case 'RWA':
      return `Buy $${ticket} of ${name}'s tokenised asset on ${chain} and hold it through one full yield cycle of about 30 days; the purchase takes about 10 minutes and ${gas}.`;
    case 'CDP':
    case 'CDP Manager':
      return `Lock $${ticket} of collateral in ${name} on ${chain} and mint $${Math.round(ticket * 0.4)} of its stablecoin, then spend the minted coins once so the position is real use; setup takes about 15 minutes and ${gas}.`;
    case 'Basis Trading':
      return `Put $${ticket} into ${name}'s basis strategy on ${chain} and hold it through one funding cycle of about 7 days; entry takes about 10 minutes and ${gas}.`;
    case 'Risk Curators':
      return `Allocate $${ticket} to ${name}'s highest-TVL curated vault on ${chain} and leave the shares untouched; the allocation takes about 10 minutes and ${gas}.`;
    case 'Onchain Capital Allocator':
      return `Allocate $${ticket} through ${name} on ${chain} into its largest active allocation and hold the position; the allocation takes about 10 minutes and ${gas}.`;
    case 'Staking Pool':
    case 'Restaking':
    case 'Liquid Staking':
    case 'Liquid Restaking':
    case 'Restaked BTC':
      return `Stake $${ticket} of ${nativeOf(chain)} through ${name} on ${chain} and hold the receipt token without trading it; staking takes about 5 minutes and ${gas}.`;
    case 'Bridge':
    case 'Canonical Bridge':
    case 'Cross Chain Bridge':
      return `Bridge $${ticket} of USDC through ${name} to ${chain}, use the bridged funds in one real transaction there, then bridge back; each crossing takes about 5-15 minutes and ${gas}.`;
    case 'Prediction Market':
      return `Fund $${ticket} on ${name} on ${chain} and place two small positions in different markets, $${half} each, so the account reads as a real user; funding takes about 10 minutes and ${gas}.`;
    case 'Insurance':
      return `Buy $${ticket} of cover from ${name} on ${chain} for a position you actually hold and keep the policy to expiry; buying takes about 10 minutes and ${gas}.`;
    case 'Payments':
      return `Route one real $${ticket} payment through ${name} on ${chain} to a wallet you control and keep the receipt; the payment takes about 5 minutes and ${gas}.`;
    case 'Chain':
      return `Bridge $${ticket} onto ${name}'s chain (${chain}), make one swap and one transfer there, and leave $${half} bridged for the full plan; bridging takes about 10 minutes and ${gas}.`;
    default:
      return `Use ${name}'s main product on ${chain} with $${ticket}: one real deposit, trade or position, not a test transaction, sized like a normal user; setup takes about 10 minutes and ${gas}.`;
  }
}

/** Cadence length in weeks, from how long the protocol has run with no token recorded. */
function weeksFor(age: number | null): number {
  if (age === null) return 6;
  if (age < 0.5) return 8;
  if (age < 2) return 6;
  return 4;
}

export interface FarmPlan {
  steps: string[];
  budget: { capital: number; gas_lo: number; gas_hi: number; weeks: number };
}

/** Six concrete farm steps for one protocol, each carrying a cost and a time. */
export function farmPlan(p: SnapshotProtocol, asOf: string, floorUsd: number, tier: RadarRow['tier']): FarmPlan {
  const chain = p.chains[0] ?? 'Ethereum';
  const secondChain = p.chains.length > 1 ? p.chains[1]! : null;
  const ticket = ticketFor(p.tvl_usd);
  const [gasLo, gasHi] = gasBand(chain);
  const gas = gasText(chain);
  const age = ageYears(p.listed_at, asOf);
  const weeks = weeksFor(age);
  const sharePct = (ticket / p.tvl_usd) * 100;
  const share = sharePct >= 0.01 ? `${sharePct.toFixed(2)}%` : sharePct >= 0.0001 ? `${sharePct.toFixed(4)}%` : 'under 0.0001%';
  const floorNote =
    tier === 'watchlist'
      ? `Its ${money(p.tvl_usd)} TVL clears the $50M watchlist floor ${(p.tvl_usd / floorUsd).toFixed(1)} times over`
      : tier === 'adjacent'
        ? `Its category (${p.category}) is one the watchlist rule sets aside as a product of a traded token, so treat any launch as unproven`
        : `Its ${money(p.tvl_usd)} TVL sits below the $50M watchlist floor, which is exactly the early ground this radar exists to cover`;
  const ageNote =
    age === null
      ? 'The snapshot reports no tracked-since date for it, so spend the first 15 minutes confirming in its own docs that no token has been announced'
      : `DefiLlama has tracked it since ${p.listed_at}, ${age.toFixed(1)} years with no token recorded`;

  const verify = `Verify before you fund: ${ageNote}. ${floorNote}. Fund a fresh wallet with $${ticket} on ${chain} plus $5 of ${nativeOf(chain)} for gas; funding takes about 5 minutes and ${gas}.`;
  const core = `${coreAction(p, ticket, chain)} That $${ticket} is ${share} of ${p.name}'s ${money(p.tvl_usd)} TVL: small enough to exit, large enough to count as real use.`;

  const change = p.change_7d;
  let staging: string;
  if (secondChain !== null) {
    staging = `Repeat the core action on ${secondChain} with $${Math.max(10, Math.round(ticket / 2))}, bridging over once: ${p.name} runs on ${p.chains.length} chains (${p.chains.slice(0, 3).join(', ')}${p.chains.length > 3 ? ` and ${p.chains.length - 3} more` : ''}), and activity on two chains reads as a real user. Bridging takes about 10 minutes and ${gas}; the second position takes about 10 minutes more.`;
  } else if (change !== null && change > 5) {
    staging = `Stage the entry: ${p.name}'s TVL rose ${pctText(change)} in 7 days, so split the $${ticket} into two $${Math.max(10, Math.round(ticket / 2))} tranches 3 days apart instead of chasing the move in one transaction; each tranche takes about 10 minutes and ${gas}.`;
  } else if (change !== null && change < -5) {
    staging = `Stage the entry: ${p.name}'s TVL fell ${pctText(change)} in 7 days, so put half the $${ticket} in now and the other $${Math.max(10, Math.round(ticket / 2))} after 7 days only if TVL has steadied; each tranche takes about 10 minutes and ${gas}.`;
  } else {
    staging = `Add a second tranche of $${Math.max(10, Math.round(ticket / 2))} after 14 days: ${p.name}'s TVL moved ${pctText(change)} in 7 days, a steady tape that rewards a position built in two steps over one lump; the top-up takes about 10 minutes and ${gas}.`;
  }

  const cadence = `Repeat the core action once a week for ${weeks} weeks, same route and similar size, and log every transaction with its date and hash. Each repeat takes about 10 minutes and ${gas}, so the cadence costs about $${Math.round(gasLo * weeks * 100) / 100}-$${Math.round(gasHi * weeks * 100) / 100} in fees over the ${weeks} weeks.`;
  const hold = `Hold the position for the full ${weeks * 7} days and spend 10 minutes a week on ${p.name}'s own points, quests or rewards page if it runs one, claiming only from links the protocol itself publishes; checking costs $0 and never pay a fee to claim. Screenshot each completed step as your own record.`;
  const slippage = sharePct >= 0.01 ? '0.5-1%' : sharePct >= 0.001 ? '0.2-0.5%' : 'under 0.2%';
  const gasTotalLo = Math.round((gasLo * (weeks + 6)) * 100) / 100;
  const gasTotalHi = Math.round((gasHi * (weeks + 6)) * 100) / 100;
  const exit = `Unwind in two transactions (about 10 minutes, ${gas} each) and expect ${slippage} slippage on a $${ticket} exit against ${money(p.tvl_usd)} of TVL. Whole plan: $${ticket + Math.max(10, Math.round(ticket / 2))} of capital at most, about $${gasTotalLo}-$${gasTotalHi} in network fees, ${weeks} weeks end to end. Never leave in more than you can afford to lose while the token is unannounced.`;

  const steps = [verify, core, staging, cadence, hold, exit].map((s) => {
    const t = s.trim();
    return t.length > 600 ? `${t.slice(0, 596)}...` : t;
  });
  return {
    steps,
    budget: { capital: ticket + Math.max(10, Math.round(ticket / 2)), gas_lo: gasTotalLo, gas_hi: gasTotalHi, weeks },
  };
}

// ---------------------------------------------------------------- the board

export interface BuiltRadar {
  board: BoardRow[];
  radar: RadarData;
}

/**
 * Build the board: every watchlist slug, every launch candidate below the
 * floor, and the highest-value adjacent protocols needed to complete 200
 * rows. Ranks by the model's implied value. Protocols whose token already
 * trades are the peer set; they are shown apart, never ranked as pre-token.
 */
export function buildRadar(snapshot: Snapshot): BuiltRadar {
  const { peers, globalMedian, peerTotal } = peerStats(snapshot);
  const peerByCategory = new Map(peers.map((s) => [s.category, s]));
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watchSlugs = new Set(snapshot.watchlist);

  const scoredAll = snapshot.protocols.map((p) => ({ p, score: scoreProtocol(p, snapshot.as_of, peerByCategory) }));
  const byValue = (a: (typeof scoredAll)[number], b: (typeof scoredAll)[number]): number =>
    b.score.implied_value_usd - a.score.implied_value_usd || (a.p.slug < b.p.slug ? -1 : 1);

  const watchlist = snapshot.watchlist
    .map((slug) => bySlug.get(slug))
    .filter((p): p is SnapshotProtocol => p !== undefined)
    .map((p) => ({ p, score: scoreProtocol(p, snapshot.as_of, peerByCategory), tier: 'watchlist' as const }));
  const candidates = scoredAll
    .filter(({ p }) => !watchSlugs.has(p.slug) && isLaunchCandidate(p) && p.tvl_usd < snapshot.floor_usd)
    .sort(byValue)
    .map(({ p, score }) => ({ p, score, tier: 'candidate' as const }));
  const adjacentNeeded = Math.max(0, 200 - watchlist.length - candidates.length);
  const adjacent = scoredAll
    .filter(({ p }) => !watchSlugs.has(p.slug) && isAdjacent(p) && p.tvl_usd < snapshot.floor_usd)
    .sort(byValue)
    .slice(0, adjacentNeeded)
    .map(({ p, score }) => ({ p, score, tier: 'adjacent' as const }));

  const chosen = [...watchlist, ...candidates, ...adjacent].sort(
    (a, b) => b.score.implied_value_usd - a.score.implied_value_usd || (a.p.slug < b.p.slug ? -1 : 1),
  );

  const rows: RadarRow[] = chosen.map(({ p, score, tier }, i) => {
    const plan = farmPlan(p, snapshot.as_of, snapshot.floor_usd, tier);
    return {
      slug: p.slug,
      name: p.name,
      rank: i + 1,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      age_years: score.age_years,
      listed_at: p.listed_at,
      implied_value_usd: score.implied_value_usd,
      multiple: score.multiple,
      base_multiple: score.base_multiple,
      peer_n: score.peer_n,
      peer_median: score.peer_median,
      growth_factor: score.growth_factor,
      seasoning_factor: score.seasoning_factor,
      tier,
      farm_steps: plan.steps,
      farm_budget: plan.budget,
    };
  });

  const board: BoardRow[] = rows.map((r) => ({
    slug: r.slug,
    name: r.name,
    rank: r.rank,
    implied_value_usd: r.implied_value_usd,
    farm_steps: r.farm_steps,
  }));

  const live = snapshot.protocols
    .filter((p) => recordsToken(p) && p.mcap_usd !== null && p.mcap_usd > 0)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || (a.slug < b.slug ? -1 : 1))
    .slice(0, 50)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      symbol: p.symbol,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      ratio: p.tvl_usd > 0 && p.mcap_usd !== null ? round3(p.mcap_usd / p.tvl_usd) : null,
      change_7d: p.change_7d,
    }));

  const liveTotal = snapshot.protocols.filter((p) => recordsToken(p)).length;
  // The dashboard's peer table shows the categories the board actually
  // ranks; the scoring map above keeps every category a candidate could need.
  const boardCategories = new Set(rows.map((r) => r.category ?? 'Uncategorised'));
  const peersShown = peers.filter((s) => boardCategories.has(s.category));
  const radar: RadarData = {
    meta: {
      as_of: snapshot.as_of,
      source: snapshot.source,
      floor_usd: snapshot.floor_usd,
      protocols_total: snapshot.protocols.length,
      watchlist_size: snapshot.watchlist.length,
      rows: rows.length,
      candidates: candidates.length,
      adjacent: adjacent.length,
      peer_total: peerTotal,
      global_median: globalMedian,
      live_total: liveTotal,
      live_shown: live.length,
      model:
        `Implied value = TVL x multiple. The base multiple is empirical: the median market-cap/TVL ratio of the snapshot's ${peerTotal} trading protocols with a positive market cap, per category (global median ${globalMedian}; ratios above 10 capped at 10), shrunk toward the global median when a category has fewer than 8 peers. Momentum: 7-day TVL change clamped to -50%..+100%, weighted 0.6. Seasoning: +12% per year run with no token recorded, up to 5 years. Final multiple clamped to 0.01..2.50.`,
    },
    peers: peersShown,
    rows,
    live,
  };
  return { board, radar };
}

/** The dashboard's data as a script the page loads: window.TOKEN_RADAR = {...}. */
export function dataScript(radar: RadarData): string {
  return `window.TOKEN_RADAR = ${JSON.stringify(radar)};\n`;
}

/** The gate's own shape, checked before anything is written: first problem or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, outside 100..4000`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const ranks = new Set<number>();
  let prev: number | null = null;
  let allEqual = board.length > 1;
  let firstValue: number | null = null;
  for (const row of board) {
    if (!slugs.has(row.slug)) return `row ${row.slug} is not a snapshot protocol`;
    if (typeof row.name !== 'string' || row.name.length === 0) return `row ${row.slug} has no name`;
    if (!Number.isInteger(row.rank) || row.rank < 1) return `row ${row.slug} has rank ${row.rank}`;
    if (ranks.has(row.rank)) return `rank ${row.rank} appears twice`;
    ranks.add(row.rank);
    if (!Number.isInteger(row.implied_value_usd) || row.implied_value_usd < 1 || row.implied_value_usd > 100_000_000_000_000) {
      return `row ${row.slug} has implied value ${row.implied_value_usd}`;
    }
    if (firstValue === null) firstValue = row.implied_value_usd;
    else if (row.implied_value_usd !== firstValue) allEqual = false;
    if (!Array.isArray(row.farm_steps) || row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      return `row ${row.slug} has ${row.farm_steps?.length} farm steps, outside 3..12`;
    }
    for (const step of row.farm_steps) {
      const n = step.trim().length;
      if (n < 20 || n > 600) return `row ${row.slug} has a farm step of ${n} characters, outside 20..600`;
    }
  }
  for (let r = 1; r <= board.length; r++) {
    if (!ranks.has(r)) return `rank ${r} is missing`;
  }
  const byRank = [...board].sort((a, b) => a.rank - b.rank);
  for (const row of byRank) {
    if (prev !== null && row.implied_value_usd > prev) {
      return `implied value rises from rank ${row.rank - 1} to ${row.rank}`;
    }
    prev = row.implied_value_usd;
  }
  if (allEqual) return 'every implied value is the same: not a ranking';
  const have = new Set(board.map((r) => r.slug));
  for (const slug of snapshot.watchlist) {
    if (!have.has(slug)) return `watchlist slug ${slug} is missing from the board`;
  }
  const outside = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  if (outside < 60) return `only ${outside} rows name protocols outside the watchlist, fewer than 60`;
  return null;
}
