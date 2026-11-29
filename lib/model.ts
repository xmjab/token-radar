// Token Radar model "peerline-2": a ranked board of protocols that record no token yet.
//
// Where the model differs from a flat TVL multiple: the multiple is not a constant. For every
// category the snapshot itself supplies the evidence — the protocols in that category whose
// token already trades. Their median market-cap-to-TVL ratio is what the market currently pays
// for a dollar of TVL in that line of business, so a pre-token protocol is valued against its
// own traded peers, then adjusted by three factors the snapshot also carries:
//
//   implied = tvl_usd x peer_multiple(category) x LAUNCH_DISCOUNT x growth x track x breadth
//
//   peer_multiple  median mcap/TVL of the category's live-token protocols (n >= 3), clamped to
//                  [0.04, 1.50]; a category with fewer traded peers falls back to the global
//                  median of every live-token protocol in the snapshot.
//   LAUNCH_DISCOUNT 0.85: a token that does not exist yet is worth less than the peer median —
//                  it carries launch, liquidity and vesting risk the traded peers have survived.
//   growth         1 + clamp(change_7d, -50, 100) / 100 x 0.35: a week of TVL momentum moves
//                  the value, damped so one hot week cannot double a board position.
//   track          0.60 + 0.40 x min(age_days, 1460) / 1460: a protocol that has run for years
//                  with no token has both a record and an overdue launch; a brand-new one has
//                  neither. Unknown listing date counts as 270 days.
//   breadth        1 + 0.03 x min(chains - 1, 4): each extra chain is distribution a launch
//                  inherits, worth a little, capped at +12%.
//
// The board ranks every protocol that passes the snapshot's own "genuine pre-token" test — the
// watchlist's rule applied to the whole file, not only above its $50M floor: records no token,
// is not a wrapped, staked or bridged product of a token that trades, is not an exchange or a
// versioned pool of another protocol. On this snapshot that is 198 of 758 protocols, and it
// includes all 40 watchlist slugs. No name is ever special-cased: one function scores every row.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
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

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's stated constants: the dashboard prints them and the detail view shows each factor. */
export const MODEL = {
  version: 'peerline-3',
  launch_discount: 0.85,
  growth_weight: 0.35,
  growth_floor: -50,
  growth_cap: 100,
  track_floor: 0.6,
  track_range: 0.4,
  track_days: 1460,
  unknown_age_days: 270,
  breadth_step: 0.03,
  breadth_max_extra_chains: 4,
  multiple_min: 0.04,
  multiple_max: 1.5,
  peer_min_count: 3,
} as const;

/** How many live-token protocols the dashboard's comparison strip carries, by market cap. */
export const LIVE_ROWS = 24;

/** One board row: the gate's five fields plus the model evidence behind the number. */
export interface BoardRow {
  rank: number;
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
  token_status: 'pre-token';
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
  model: {
    peer_multiple: number;
    peer_p25: number;
    peer_p75: number;
    peer_count: number;
    peer_basis: string;
    launch_discount: number;
    growth_multiplier: number;
    track_multiplier: number;
    breadth_multiplier: number;
  };
  farm_steps: string[];
  farm_schedule: { week: string; action: string; cost_usd: number; minutes: number }[];
  readiness: { score: number; label: 'High' | 'Building' | 'Early'; components: { track: number; momentum: number; scale: number; breadth: number } };
  risk_flags: string[];
  farm_cost: {
    capital_usd: number;
    setup_gas_usd: number;
    weekly_gas_usd: number;
    weekly_minutes: number;
    hold_days: number;
    total_cost_usd: number;
  };
}

/** The dashboard's view of one row: everything the board and the detail view render. */
export interface RadarRow extends BoardRow {}

/** A live-token protocol: it already trades, so the page shows the market's own value for it. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  mcap_tvl: number | null;
}

/** Everything the dashboard needs, written beside it as data.js. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  audited_size: number;
  board_size: number;
  watchlist_size: number;
  early_size: number;
  live_size: number;
  global_peer_multiple: number;
  insights: {
    total_implied_usd: number;
    median_implied_usd: number;
    readiness_counts: { High: number; Building: number; Early: number };
    flagged_count: number;
    top_momentum: { slug: string; name: string; change_7d: number } | null;
    largest_early_gem: { slug: string; name: string; implied_value_usd: number } | null;
  };
  categories: { category: string; count: number; median_implied_usd: number; top_slug: string }[];
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** A whole day count from the listing date to the snapshot date; null when the date is absent. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all in the snapshot. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const DERIVATIVE_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/**
 * The house's genuine pre-token test, applied to every protocol in the file: records no token,
 * is not a wrapped, staked or bridged product of one that trades, not an exchange front-end and
 * not a versioned pool of another protocol. This is the board's universe.
 */
export function isGenuinePreToken(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && DERIVATIVE_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  const words = p.name.toLowerCase().split(/[^a-z0-9]+/);
  if (words.includes('wrapped') || words.includes('staked') || words.includes('staking')) return false;
  if (EXCHANGE_PREFIXES.some((x) => p.name.startsWith(x))) return false;
  return true;
}

/** The median of a non-empty list of numbers. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A percentile of a non-empty list: linear interpolation on the sorted values. */
function percentile(values: number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (sorted.length - 1) * q;
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return lo === hi ? sorted[lo]! : sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (at - lo);
}

/**
 * What the market pays per TVL dollar, per category and globally, from the snapshot's live
 * set: the median is the model's multiple, and the 25th and 75th percentiles bound the value
 * range, so every implied value ships with the spread of the evidence behind it.
 */
export function peerMultiples(snapshot: Snapshot): {
  byCategory: Map<string, { multiple: number; count: number; p25: number; p75: number }>;
  global: number;
  globalCount: number;
  globalP25: number;
  globalP75: number;
} {
  const ratios = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (isPreToken(p) || p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    all.push(ratio);
    if (p.category !== null) {
      const list = ratios.get(p.category) ?? [];
      list.push(ratio);
      ratios.set(p.category, list);
    }
  }
  const byCategory = new Map<string, { multiple: number; count: number; p25: number; p75: number }>();
  for (const [category, list] of ratios) {
    if (list.length >= MODEL.peer_min_count) {
      byCategory.set(category, {
        multiple: clamp(median(list), MODEL.multiple_min, MODEL.multiple_max),
        count: list.length,
        p25: clamp(percentile(list, 0.25), MODEL.multiple_min, MODEL.multiple_max),
        p75: clamp(percentile(list, 0.75), MODEL.multiple_min, MODEL.multiple_max),
      });
    }
  }
  return {
    byCategory,
    global: clamp(median(all), MODEL.multiple_min, MODEL.multiple_max),
    globalCount: all.length,
    globalP25: clamp(percentile(all, 0.25), MODEL.multiple_min, MODEL.multiple_max),
    globalP75: clamp(percentile(all, 0.75), MODEL.multiple_min, MODEL.multiple_max),
  };
}

/** One protocol's factors and implied value under the peerline model, with its value range. */
export function impliedValue(
  p: SnapshotProtocol,
  asOf: string,
  peers: ReturnType<typeof peerMultiples>,
): { implied: number; impliedLow: number; impliedHigh: number; age: number | null; model: BoardRow['model'] } {
  const age = ageDays(asOf, p.listed_at);
  const peer = p.category !== null ? peers.byCategory.get(p.category) : undefined;
  const peerMultiple = peer?.multiple ?? peers.global;
  const peerP25 = peer?.p25 ?? peers.globalP25;
  const peerP75 = peer?.p75 ?? peers.globalP75;
  const peerCount = peer?.count ?? peers.globalCount;
  const peerBasis = peer !== undefined ? `median of ${peerCount} traded ${p.category} peers` : `global median of ${peerCount} traded protocols (too few ${p.category ?? 'uncategorised'} peers)`;
  const growthPct = clamp(typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : 0, MODEL.growth_floor, MODEL.growth_cap);
  const growthMult = 1 + (growthPct / 100) * MODEL.growth_weight;
  const effectiveAge = age ?? MODEL.unknown_age_days;
  const trackMult = MODEL.track_floor + (Math.min(Math.max(effectiveAge, 0), MODEL.track_days) / MODEL.track_days) * MODEL.track_range;
  const breadthMult = 1 + MODEL.breadth_step * Math.min(Math.max(p.chains.length - 1, 0), MODEL.breadth_max_extra_chains);
  const rest = MODEL.launch_discount * growthMult * trackMult * breadthMult;
  const implied = Math.max(1, Math.round(p.tvl_usd * peerMultiple * rest));
  return {
    implied,
    impliedLow: Math.max(1, Math.round(p.tvl_usd * peerP25 * rest)),
    impliedHigh: Math.max(1, Math.round(p.tvl_usd * peerP75 * rest)),
    age,
    model: {
      peer_multiple: round4(peerMultiple),
      peer_p25: round4(peerP25),
      peer_p75: round4(peerP75),
      peer_count: peerCount,
      peer_basis: peerBasis,
      launch_discount: MODEL.launch_discount,
      growth_multiplier: round4(growthMult),
      track_multiplier: round4(trackMult),
      breadth_multiplier: round4(breadthMult),
    },
  };
}

/**
 * A launch-readiness score, 0 to 100: how much a launch looks due, separate from what it would
 * be worth. Track record is worth 45 (full at three years run with no token), momentum 25 (a
 * 7-day TVL change of -20% scores 0 and +20% scores full), scale 15 (log TVL between the
 * snapshot's $5M entry floor and $1B), breadth 15 (chains, full at 6). Calibrated so High is
 * rare on this snapshot (4 of 198): a high score should mean something. Every input is the
 * snapshot's own.
 */
export function readinessFor(p: SnapshotProtocol, age: number | null): BoardRow['readiness'] {
  const effectiveAge = age ?? MODEL.unknown_age_days;
  const track = (Math.min(effectiveAge, 1095) / 1095) * 45;
  const growth = typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : 0;
  const momentum = clamp((growth + 20) / 40, 0, 1) * 25;
  const scale = clamp((Math.log10(Math.max(p.tvl_usd, 1)) - Math.log10(5_000_000)) / (Math.log10(1_000_000_000) - Math.log10(5_000_000)), 0, 1) * 15;
  const breadth = (Math.min(p.chains.length, 6) / 6) * 15;
  const score = Math.round(track + momentum + scale + breadth);
  return {
    score,
    label: score >= 70 ? 'High' : score >= 45 ? 'Building' : 'Early',
    components: { track: Math.round(track), momentum: Math.round(momentum), scale: Math.round(scale), breadth: Math.round(breadth) },
  };
}

/** Honest cautions a reader should see before farming: derived only from the protocol's record. */
export function riskFlagsFor(p: SnapshotProtocol, age: number | null): string[] {
  const flags: string[] = [];
  if (typeof p.change_7d === 'number' && p.change_7d <= -10) flags.push(`TVL falling fast: ${p.change_7d.toFixed(1)}% in 7 days`);
  if (age !== null && age < 90) flags.push('Tracked under 90 days: little history to judge by');
  if (age === null) flags.push('Listing date unknown: track record cannot be verified from the snapshot');
  if (p.chains.length <= 1) flags.push('Single chain only: no cross-chain distribution yet');
  if (p.tvl_usd < 10_000_000) flags.push('Small TVL: liquidity is likely thin and positions harder to exit');
  return flags.slice(0, 3);
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** Capital tiers for a farm position, from the protocol's own TVL: bigger pools absorb more. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 500;
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 100_000_000) return 100;
  if (p.tvl_usd >= 10_000_000) return 50;
  return 25;
}

/** How long a qualifying position should be held, from the protocol's age. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/**
 * What one farm position costs, in the same terms the farm plan states: the capital tier for
 * the protocol's TVL, the setup gas for its first chain (Ethereum is dearer), the weekly gas
 * of the repeat action, 15 minutes of upkeep a week, and the hold the plan asks for. The total
 * is capital plus every gas cost across the hold, so the board can price a farm at a glance.
 */
export function farmCostFor(p: SnapshotProtocol, age: number | null): BoardRow['farm_cost'] {
  const capital = capitalFor(p);
  const gas = chainOf(p) === 'Ethereum' ? 12 : 3;
  const weeklyGas = Math.max(1, Math.round(gas / 3));
  const hold = holdDaysFor(age);
  const weeks = Math.ceil(hold / 7);
  return {
    capital_usd: capital,
    setup_gas_usd: gas,
    weekly_gas_usd: weeklyGas,
    weekly_minutes: 15,
    hold_days: hold,
    total_cost_usd: capital + gas + weeklyGas * weeks,
  };
}

/**
 * The farm plan as a week-by-week schedule: week 1 sets up and opens the position, the middle
 * weeks repeat the qualifying action, and the final week reviews the hold and checks for a
 * points or snapshot announcement. Costs and minutes match the farm cost's own figures.
 */
export function farmScheduleFor(p: SnapshotProtocol, age: number | null): BoardRow['farm_schedule'] {
  const cost = farmCostFor(p, age);
  const weeks = Math.ceil(cost.hold_days / 7);
  const chain = chainOf(p);
  return [
    { week: 'Week 1', action: `Fund the fresh wallet on ${chain}, approve, and open the $${cost.capital_usd} position from the farm plan.`, cost_usd: cost.capital_usd + cost.setup_gas_usd, minutes: 25 },
    { week: weeks > 2 ? `Weeks 2-${weeks - 1}` : 'Week 2', action: `One qualifying action a week (top-up, swap, borrow-repay or vote), and a five-minute check of ${p.name}'s own announcements.`, cost_usd: cost.weekly_gas_usd, minutes: cost.weekly_minutes },
    { week: `Week ${weeks}`, action: `Hold review: confirm the position still counts, screenshot the position page, and check for a points season or snapshot notice before deciding to exit.`, cost_usd: 0, minutes: 15 },
  ];
}

/** The category's core farming action, in words a reader can follow without a glossary. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('risk curator') || c.includes('allocator') || c.includes('curator')) {
    return `Deposit $${capital} of USDC into a ${name} curated vault on ${chain}; curator vaults route the funds to lending markets and the vault share is the position a points program counts.`;
  }
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    return `Supply $${capital} of USDC as collateral to ${name} on ${chain}, then borrow no more than 40% against it so the health factor stays safely above liquidation.`;
  }
  if (c.includes('dex')) {
    return `Add $${capital} of liquidity to ${name}'s deepest USDC pair on ${chain}, split evenly across both sides of the pool, and keep the LP position open.`;
  }
  if (c.includes('derivative') || c.includes('perpetual')) {
    return `Post $${capital} of USDC as margin on ${name} and trade one small hedged position a week; volume and open interest are what derivatives points programs measure.`;
  }
  if (c.includes('basis')) {
    return `Open the $${capital} basis position ${name} offers on ${chain}: the spot leg and the hedge leg together, never one leg alone.`;
  }
  if (c.includes('rwa')) {
    return `Mint $${capital} of ${name}'s real-world-asset token on ${chain} with USDC and hold it in the farming wallet; mint-and-hold is the activity RWA issuers can verify on-chain.`;
  }
  if (c.includes('yield')) {
    return `Deposit $${capital} of USDC into ${name}'s main yield vault on ${chain} and keep the vault shares; do not loop them through a second protocol.`;
  }
  if (c.includes('chain')) {
    return `Bridge $${capital} of USDC to ${name} and make one transaction a week there: a swap, a transfer to your second wallet, or a contract call in its own apps.`;
  }
  if (c.includes('staking')) {
    return `Stake $${capital} of the chain's native asset through ${name} on ${chain} and keep the staking receipt in the farming wallet.`;
  }
  return `Deposit $${capital} of USDC into ${name} on ${chain} through its own app and keep the position open; use the product the way its documentation describes, not a third-party wrapper.`;
}

/**
 * A protocol's farm plan: six steps, each an action with its cost and its time. The plan is
 * derived from the protocol's own record — category, first chain, TVL tier and age — never
 * from a hand-written list of names, so the same plan logic serves all 198 rows.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = chain === 'Ethereum' ? 12 : 3;
  return [
    `Set up one fresh wallet for this farm and fund it with $${capital + gas + 10} on ${chain}: the position capital plus gas headroom. Cost: about $${gas} of gas to fund and approve. Time: 10 minutes.`,
    `${actionFor(p, capital, chain)} Cost: $${capital} of capital plus about $${gas} of gas. Time: 15 minutes to set up.`,
    `Repeat one small qualifying action every week — a top-up, a swap, a borrow-repay cycle or a vote, matching what ${p.name} sells — so the wallet shows a pattern, not a single touch. Cost: about $${Math.max(1, Math.round(gas / 3))} of gas a week. Time: 10 minutes a week.`,
    `Hold the position at least ${hold} days without withdrawing below half the starting size; snapshots and points seasons reward wallets that stay, and a full exit before a season ends usually zeroes the balance that counts. Cost: the $${capital} stays deployed. Time: ${hold} days.`,
    `Check ${p.name}'s own app and announcements once a week for a points page, a season start or a snapshot notice, and screenshot the wallet's position page when a season opens. Cost: nothing. Time: 5 minutes a week.`,
    `Keep a farm log: wallet address, dates, amounts and transaction hashes for every step above. If a token launches, claim only from the link the protocol's own app publishes — never from a DM or a search ad. Cost: nothing. Time: 5 minutes a week.`,
  ];
}

/** The full ranked board: every genuine pre-token protocol, most implied value first. */
export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const peers = peerMultiples(snapshot);
  const watch = new Set(snapshot.watchlist);
  const scored = snapshot.protocols
    .filter(isGenuinePreToken)
    .map((p) => {
      const { implied, impliedLow, impliedHigh, age, model } = impliedValue(p, snapshot.as_of, peers);
      return { p, implied, impliedLow, impliedHigh, age, model };
    });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token' as const,
    watchlist: watch.has(s.p.slug),
    age_days: s.age,
    implied_value_usd: s.implied,
    implied_low_usd: s.impliedLow,
    implied_high_usd: s.impliedHigh,
    model: s.model,
    farm_steps: farmSteps(s.p, s.age),
    farm_schedule: farmScheduleFor(s.p, s.age),
    readiness: readinessFor(s.p, s.age),
    risk_flags: riskFlagsFor(s.p, s.age),
    farm_cost: farmCostFor(s.p, s.age),
  }));
}

/** The board grouped by category: how many rows, the median implied value, and its top row. */
export function categorySummary(board: BoardRow[]): RadarData['categories'] {
  const groups = new Map<string, BoardRow[]>();
  for (const r of board) {
    const key = r.category ?? 'Uncategorised';
    const list = groups.get(key) ?? [];
    list.push(r);
    groups.set(key, list);
  }
  return [...groups.entries()]
    .map(([category, rows]) => ({
      category,
      count: rows.length,
      median_implied_usd: Math.round(median(rows.map((r) => r.implied_value_usd))),
      top_slug: rows[0]!.slug,
    }))
    .sort((a, b) => b.count - a.count || (a.category < b.category ? -1 : 1));
}

/** The live-token protocols, by market cap: the comparison set the peer multiples came from. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      mcap_tvl: p.mcap_usd !== null && p.tvl_usd > 0 ? round4(p.mcap_usd / p.tvl_usd) : null,
    }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot);
  const live = liveRows(snapshot);
  const peers = peerMultiples(snapshot);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL.version,
    audited_size: snapshot.protocols.length,
    board_size: board.length,
    watchlist_size: snapshot.watchlist.length,
    early_size: board.filter((r) => !r.watchlist).length,
    live_size: live.length,
    global_peer_multiple: round4(peers.global),
    insights: {
      total_implied_usd: board.reduce((sum, r) => sum + r.implied_value_usd, 0),
      median_implied_usd: Math.round(median(board.map((r) => r.implied_value_usd))),
      readiness_counts: {
        High: board.filter((r) => r.readiness.label === 'High').length,
        Building: board.filter((r) => r.readiness.label === 'Building').length,
        Early: board.filter((r) => r.readiness.label === 'Early').length,
      },
      flagged_count: board.filter((r) => r.risk_flags.length > 0).length,
      top_momentum: (() => {
        const movers = board.filter((r) => r.change_7d !== null && r.change_7d <= 200 && r.tvl_usd >= 10_000_000).sort((a, b) => (b.change_7d ?? 0) - (a.change_7d ?? 0));
        const top = movers[0];
        return top !== undefined && top.change_7d !== null ? { slug: top.slug, name: top.name, change_7d: top.change_7d } : null;
      })(),
      largest_early_gem: (() => {
        const gems = board.filter((r) => !r.watchlist && r.tvl_usd < snapshot.floor_usd && r.change_7d !== null && r.change_7d >= 3);
        const top = gems[0];
        return top !== undefined ? { slug: top.slug, name: top.name, implied_value_usd: top.implied_value_usd } : null;
      })(),
    },
    categories: categorySummary(board),
    rows: board,
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, farm steps, values. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100) return `the board holds ${board.length} rows, under the 100-row floor`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return 'every row shares one implied value: a board that ranks nothing by value is not a ranking';
  }
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
