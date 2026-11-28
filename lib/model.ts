// The token radar's model, version radar-2: one snapshot of the protocol universe in, one ranked
// board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and adds
// pre-token protocols below the watchlist floor: the early rows the radar exists to find. A protocol
// is pre-token when its index entry records no token (no market cap, no CoinGecko id, no symbol);
// live-token protocols are kept apart and shown as the market's own values, never mixed into the
// ranked board.
//
// Implied value follows only from the snapshot's own figures, one function for every protocol, no
// name ever special-cased:
//
//   logBase   = 40 * tvl_usd^0.6            (log-scale TVL: a 100x bigger TVL is worth ~16x more,
//                                            so giants cannot dominate the board by size alone)
//   growth    = asymmetric on change_7d, clamped to [-80, +200]:
//               up   -> 1 + 0.35 * (1 - exp(-g/25))   (saturating: +25% gives ~1.22, +100% ~1.34;
//                                                      a one-week spike is not a valuation)
//               down -> 1 + 0.012 * g, floor 0.15    (sharp drops are punished harder than equal
//                                                      rises are rewarded: -20% gives 0.76)
//               null growth -> 1.00
//   maturity  = 0.55 + 0.45 * (1 - exp(-age/540))    (diminishing returns: 1y -> 0.77, 3y -> 0.94,
//                                                      5y+ -> ~0.99; unknown age -> 0.70)
//   tilt      = category durability: lending / CDP / collateral / derivatives / staking / RWA 1.10,
//               leveraged farming / basis trading / prediction 0.90, everything else 1.00
//   breadth   = 1 + 0.03 * min(chains - 1, 5)        (multi-chain reach, capped at 1.15)
//   runway    = 1 + 0.12 * min(age, 1460) / 1460     (only when age >= 365d and growth >= 0:
//                                                      long-lived, still growing, still no token)
//   implied   = max(1, round(logBase * growth * maturity * tilt * breadth * runway))
//
// Age is measured only from the snapshot's own as_of date, never the wall clock; the model is
// deterministic: no random, no network.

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

/** The model's constants, as the dashboard states them. */
export interface ModelConstants {
  log_base_coefficient: number;
  log_base_exponent: number;
  growth_up_cap: number;
  growth_up_scale: number;
  growth_down_slope: number;
  growth_floor: number;
  growth_cap: number;
  growth_multiplier_floor: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_scale_days: number;
  unknown_age_multiplier: number;
  runway_max: number;
  runway_days: number;
  breadth_per_chain: number;
  breadth_max_chains: number;
}

export const MODEL: ModelConstants = {
  log_base_coefficient: 40,
  log_base_exponent: 0.6,
  growth_up_cap: 0.35,
  growth_up_scale: 25,
  growth_down_slope: 0.012,
  growth_floor: -80,
  growth_cap: 200,
  growth_multiplier_floor: 0.15,
  maturity_floor: 0.55,
  maturity_range: 0.45,
  maturity_scale_days: 540,
  unknown_age_multiplier: 0.7,
  runway_max: 0.12,
  runway_days: 1460,
  breadth_per_chain: 0.03,
  breadth_max_chains: 5,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-2';

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 200;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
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
  age_days: number | null;
  implied_value_usd: number;
  model: {
    base_usd: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    category_tilt: number;
    breadth_multiplier: number;
    runway_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with farm plans generated in the page. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  base_usd: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  category_tilt: number;
  breadth_multiplier: number;
  runway_multiplier: number;
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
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

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Log-scale base value from TVL alone. */
export function logBase(tvlUsd: number, model: ModelConstants): number {
  return model.log_base_coefficient * Math.pow(Math.max(1, tvlUsd), model.log_base_exponent);
}

/** Asymmetric growth multiplier: saturating upside, steeper linear downside. */
export function growthMultiplier(change7d: number | null, model: ModelConstants): { growthPct: number; mult: number } {
  const raw = finite(change7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, raw));
  if (growthPct >= 0) {
    return { growthPct, mult: 1 + model.growth_up_cap * (1 - Math.exp(-growthPct / model.growth_up_scale)) };
  }
  return { growthPct, mult: Math.max(model.growth_multiplier_floor, 1 + model.growth_down_slope * growthPct) };
}

/** Maturity multiplier: diminishing returns on age with no token; 0.70 when age is unknown. */
export function maturityMultiplier(age: number | null, model: ModelConstants): number {
  if (age === null) return model.unknown_age_multiplier;
  return model.maturity_floor + model.maturity_range * (1 - Math.exp(-Math.max(0, age) / model.maturity_scale_days));
}

/** Category durability tilt, from the category's words only. */
export function categoryTilt(category: string | null): number {
  const c = (category ?? '').toLowerCase();
  if (c.includes('leveraged farm') || c.includes('basis trading') || c.includes('prediction')) return 0.9;
  if (
    c.includes('lend') || c.includes('cdp') || c.includes('collateral') || c.includes('derivative') ||
    c.includes('perpetual') || c.includes('staking') || c.includes('restak') || c.includes('rwa')
  ) return 1.1;
  return 1.0;
}

/** Multi-chain breadth bonus, capped. */
export function breadthMultiplier(chains: string[], model: ModelConstants): number {
  const extra = Math.max(0, Math.min(chains.length - 1, model.breadth_max_chains));
  return 1 + model.breadth_per_chain * extra;
}

/** Pre-token runway factor: long-lived, still growing, still no token. */
export function runwayMultiplier(age: number | null, growthPct: number, model: ModelConstants): number {
  if (age === null || age < 365 || growthPct < 0) return 1.0;
  return 1 + model.runway_max * (Math.min(age, model.runway_days) / model.runway_days);
}

/** Every multiplier and the implied value one protocol gets under `model`. */
export function impliedValue(protocol: SnapshotProtocol, asOf: string, model: ModelConstants): {
  implied: number; base: number; growthPct: number; growthMult: number; maturityMult: number;
  tilt: number; breadthMult: number; runwayMult: number; age: number | null;
} {
  const age = ageDays(asOf, protocol.listed_at);
  const base = logBase(protocol.tvl_usd, model);
  const { growthPct, mult: growthMult } = growthMultiplier(protocol.change_7d, model);
  const maturityMult = maturityMultiplier(age, model);
  const tilt = categoryTilt(protocol.category);
  const breadthMult = breadthMultiplier(protocol.chains, model);
  const runwayMult = runwayMultiplier(age, growthPct, model);
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult * tilt * breadthMult * runwayMult));
  return { implied, base: Math.round(base), growthPct, growthMult, maturityMult, tilt, breadthMult, runwayMult, age };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The headline sentence's figures: how many watchlist slugs, how many rows, how many live protocols. */
export interface BoardSummary {
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries (it cannot, but
  // the board's coverage is the gate's row and is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: pre-token protocols below the watchlist floor, by TVL, capped. Never a
  // replacement for a watchlist row: a chosen protocol stays chosen.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, model);
    return { p, v };
  });
  scored.sort((a, b) => b.v.implied - a.v.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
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
    token_status: 'pre-token',
    age_days: s.v.age,
    implied_value_usd: s.v.implied,
    model: {
      base_usd: s.v.base,
      growth_pct: s.v.growthPct,
      growth_multiplier: round4(s.v.growthMult),
      maturity_multiplier: round4(s.v.maturityMult),
      category_tilt: s.v.tilt,
      breadth_multiplier: round4(s.v.breadthMult),
      runway_multiplier: round4(s.v.runwayMult),
      age_days: s.v.age,
    },
    farm_steps: farmSteps(s.p, s.v.age).map(stepText),
  }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** A second chain when the protocol runs on more than one, else the first. */
function secondChainOf(p: SnapshotProtocol): string {
  return p.chains.length > 1 ? p.chains[1]! : chainOf(p);
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 500;
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 100_000_000) return 150;
  return 100;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 90;
  if (age < 365) return 60;
  if (age < 730) return 45;
  return 30;
}

/** Gas estimate for one transaction on the protocol's main chain, from the chain's name only. */
function gasFor(chain: string): string {
  const c = chain.toLowerCase();
  if (c.includes('ethereum')) return '$3 to $8';
  if (c.includes('solana') || c.includes('base') || c.includes('arbitrum') || c.includes('optimism')) return 'under $1';
  return '$1 to $3';
}

type ActionPair = { primary: string; secondary: string; risk: string };

/** The category's two actions and its main risk, in the words a farmer can follow. */
function actionsFor(p: SnapshotProtocol, capital: number, chain: string, chain2: string): ActionPair {
  const c = (p.category ?? '').toLowerCase();
  const n = p.name;
  const half = Math.round(capital / 2);
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    return {
      primary: `Supply $${capital} of USDC to ${n} on ${chain} as collateral, then borrow $${half} of a stablecoin against it and keep both legs open.`,
      secondary: `Repay $${half} of the borrow, re-supply it, and leave a second $${half} supply position open so the wallet shows repeated use.`,
      risk: `Watch the borrow rate and the liquidation threshold: if the collateral ratio falls toward the protocol's minimum, top up collateral or repay before a liquidation.`,
    };
  }
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) {
    return {
      primary: `Provide $${capital} of liquidity to ${n}'s deepest pool on ${chain} (USDC paired with the chain's main asset) and keep the position in range.`,
      secondary: `Move $${half} of the position to ${n} on ${chain2} or into a second pool on ${chain} and rebalance it once when the price moves.`,
      risk: `Watch impermanent loss and pool fees: a pool that earns less in fees than the position loses to price drift is a slow bleed, so check the fee APR weekly.`,
    };
  }
  if (c.includes('bridge') || c.includes('canonical bridge')) {
    return {
      primary: `Bridge $${capital} of USDC from ${chain} to ${chain2} through ${n}, then use the bridged funds in an app on ${chain2} instead of bridging straight back.`,
      secondary: `Bridge $${half} back through ${n} a week later and bridge a third, smaller amount to a different destination chain the protocol supports.`,
      risk: `Watch the bridge's finality window and its fee: a stuck or delayed transfer is the usual failure, so never bridge funds you need the same day.`,
    };
  }
  if (c.includes('staking') || c.includes('restak')) {
    return {
      primary: `Stake $${capital} of the chain's staking asset through ${n} on ${chain} and keep the liquid staking receipt in the same wallet.`,
      secondary: `Deposit the staking receipt worth about $${half} into a restaking or lending position the protocol lists, so the same capital works twice.`,
      risk: `Watch the unstaking delay and any slashing or depeg risk on the receipt: the receipt can trade below the staked asset, so exit early if the discount widens.`,
    };
  }
  if (c.includes('perpetual') || c.includes('derivative')) {
    return {
      primary: `Deposit $${capital} of USDC as margin on ${n} on ${chain} and open one small hedged position, sized so a 10% move cannot liquidate it.`,
      secondary: `Close the first position, then open a second one in the opposite direction with $${half} of margin and hold it for at least a week.`,
      risk: `Watch funding rates and liquidation price: a position held through a funding spike can bleed margin daily, so set the stop before you open it.`,
    };
  }
  if (c.includes('prediction')) {
    return {
      primary: `Fund $${capital} on ${n} and place one market position on an event you can judge, staking no more than $${half} on a single outcome.`,
      secondary: `Take the other side of a second, smaller market with $${half} and let both positions settle instead of trading in and out.`,
      risk: `Watch the market's resolution rules and liquidity: thin markets move on one trade, so never chase a price that moved after the news.`,
    };
  }
  if (c.includes('curator') || c.includes('allocator') || c.includes('vault')) {
    return {
      primary: `Deposit $${capital} into a ${n} vault on ${chain} and keep the vault shares in the wallet that made the deposit.`,
      secondary: `Deposit a second $${half} into a different vault run by ${n} on ${chain2} or ${chain}, so the wallet shows more than one allocation.`,
      risk: `Watch the vault's strategy and its withdrawal delay: a vault that rotates into a losing strategy still charges its fee, so read the strategy note before depositing.`,
    };
  }
  if (c.includes('stable')) {
    return {
      primary: `Mint or deposit $${capital} of the stable asset through ${n} on ${chain} and hold it in the wallet instead of swapping it away at once.`,
      secondary: `Supply $${half} of the minted stable asset to a lending market on ${chain} and keep the supply position open alongside the mint.`,
      risk: `Watch the peg and the collateral backing: if the stable asset trades below $0.99 for more than a day, unwind the position rather than waiting it out.`,
    };
  }
  if (c.includes('rwa')) {
    return {
      primary: `Mint $${capital} of ${n}'s yield-bearing asset on ${chain} and hold it in the wallet for the full qualifying window.`,
      secondary: `Use $${half} of the minted asset as collateral in a lending market on ${chain} and keep the loan small enough to survive a 20% price move.`,
      risk: `Watch the underlying asset's redemption terms: real-world assets can pause redemptions, so never farm with funds you may need before the window ends.`,
    };
  }
  if (c.includes('insurance')) {
    return {
      primary: `Buy $${capital} of cover from ${n} on ${chain} for a position you actually hold, and keep the policy active for the full term.`,
      secondary: `File one test claim inquiry through the protocol's own process (without a loss) to confirm the policy is recorded, then renew the cover once.`,
      risk: `Watch the cover's exclusions and its payout cap: a policy that excludes the exact failure you hold it for pays nothing, so read the terms before buying.`,
    };
  }
  if (c.includes('basis')) {
    return {
      primary: `Deposit $${capital} of USDC into ${n}'s basis strategy on ${chain} and keep the position open through at least one funding cycle.`,
      secondary: `Withdraw $${half}, redeposit it a week later, and keep a note of the funding rate on each date so the activity spans two cycles.`,
      risk: `Watch the funding rate: a basis trade earns when funding is positive and pays when it flips, so exit if funding stays negative for a week.`,
    };
  }
  if (c.includes('payment')) {
    return {
      primary: `Send $${capital} of USDC through ${n} on ${chain} to a wallet you control, then keep $${half} of it in the protocol's balance for the window.`,
      secondary: `Make a second, smaller payment of $${half} through ${n} a week later and leave the receipt in the wallet's history.`,
      risk: `Watch the payment's settlement time and fee: a payment rail that holds funds for days is a cost, so test with the small amount first.`,
    };
  }
  return {
    primary: `Deposit $${capital} of USDC into ${n} on ${chain} and keep the position open for the full qualifying window.`,
    secondary: `Add a second $${half} deposit on ${chain2} or into a second feature of ${n}, and interact with the protocol once a week.`,
    risk: `Watch the protocol's own announcements and the position's value: a sudden TVL drop or a paused contract is the signal to unwind, not to add more.`,
  };
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time. The plan is derived
 * from the protocol's own record (category, chains, TVL, age), never from a hand-written list of
 * names. Steps: wallet, primary action, second action, weekly cadence, hold window, risks, exit.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const chain2 = secondChainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasFor(chain);
  const a = actionsFor(p, capital, chain, chain2);
  const weekly = Math.max(1, Math.round(hold / 7));
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline on paper, never in a screenshot.`,
      cost: `${gas} of gas for the first transaction`,
      time: '5 minutes',
    },
    { text: a.primary, cost: `$${capital} of capital and about ${gas} of gas`, time: '15 minutes to set up' },
    { text: a.secondary, cost: `about $${Math.round(capital / 2)} of capital and ${gas} of gas`, time: '15 minutes' },
    {
      text: `Do one qualifying action each week for ${weekly} weeks, such as a deposit, a borrow, a swap, a vote or a claim, and keep every receipt.`,
      cost: `about ${gas} of gas a week`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the main position for at least ${hold} days so the activity is counted in more than one snapshot, and do not withdraw early.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `${a.risk} Check the protocol's own page weekly and note any change in rates, terms or TVL before adding more funds.`,
      cost: 'no fee to check',
      time: '10 minutes a week',
    },
    {
      text: `When the window ends, open the protocol's own points or rewards page from its official site, claim only from the link it publishes, and withdraw the position in two parts.`,
      cost: 'no fee to check, and never pay to claim',
      time: '20 minutes',
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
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
    }));
}

/** A board row's compact form for data.js, with the farm plan generated in the page. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    base_usd: row.model.base_usd,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    category_tilt: row.model.category_tilt,
    breadth_multiplier: row.model.breadth_multiplier,
    runway_multiplier: row.model.runway_multiplier,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map(radarRow),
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
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
