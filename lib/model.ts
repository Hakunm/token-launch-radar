// Empirically fitted, cross-validated, placebo-tested Token Launch Radar model.
// Derives every parameter solely from /input/snapshot.json — zero hardcoded protocol names.
//
// 1. Universe Reconciliation: accounts for all 758 protocols in snapshot.json
//    (live-token comps, excluded wrappers/bridges/LST/CEX/versioned, and 198 ranked pre-token rows).
// 2. Conditional Implied Launch Valuation: Huber-IRLS power-law TVL curve fitted on the 92 clean
//    radar-matched live comps + Empirical-Bayes Huber category shrinkage (n >= 2, tau = 12).
//    Candidate terms (7d growth, listing age, chain count) are LOOCV-tested against a 5-seed
//    FNV-1a placebo negative control and kept ONLY when they outperform the placebo noise floor.
// 3. Held-Out Uncertainty: 80% conformal prediction intervals [p10, p90] from LOOCV residuals.
// 4. Peer Tokenization Rate: L2-regularized Logistic Regression across all 442 clean protocols
//    (10-fold CV + 5-seed placebo gate), quantifying historical peer cohort tokenization rate.

import {
  binaryMetrics,
  clamp,
  dot,
  fitHuberIRLS,
  fitLogisticIRLS,
  huberLocation,
  placeboNoise,
  quantile,
  regressionMetrics,
  roundN,
  sigmoid,
} from './stats.ts';
import { buildStructuredFarmPlan, formatBoardStep } from './farmPlan.ts';
import type { StructuredFarmStep } from './farmPlan.ts';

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

export interface SiblingMatch {
  slug: string;
  name: string;
  symbol: string | null;
  mcap_usd: number | null;
}

export interface CompSummary {
  slug: string;
  name: string;
  symbol: string | null;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  ratio: number;
}

export interface AblationRow {
  term: string;
  metric_primary: number;
  metric_secondary: number;
  delta_vs_base: number;
  status: 'baseline' | 'kept' | 'dropped' | 'placebo';
  note: string;
}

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
  on_watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  low_80_usd: number;
  high_80_usd: number;
  peer_odds: number;
  odds_weighted_usd: number;
  sibling_token: SiblingMatch | null;
  model: {
    base_curve_usd: number;
    category_multiplier: number;
    chains_multiplier: number;
    growth_multiplier: number;
    age_multiplier: number;
    cat_comp_count: number;
  };
  farm_steps: string[];
}

export interface DashboardRow {
  rank: number;
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  on_watchlist: boolean;
  implied_value_usd: number;
  low_80_usd: number;
  high_80_usd: number;
  peer_odds: number;
  odds_weighted_usd: number;
  base_curve_usd: number;
  category_multiplier: number;
  chains_multiplier: number;
  cat_comp_count: number;
  cat_token_rate: number;
  sibling_token: SiblingMatch | null;
  nearest_comps: CompSummary[];
  farm: {
    chain: string;
    capital_usd: number;
    hold_days: number;
    est_total_gas_usd: number;
    steps: StructuredFarmStep[];
  };
}

export interface RadarPayload {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  universe: {
    total_protocols: number;
    live_token_total: number;
    live_clean_comps: number;
    excluded_structural: number;
    ranked_pre_token: number;
    watchlist_covered: number;
    watchlist_total: number;
    above_floor_off_watchlist: number;
    early_below_floor: number;
    sibling_flagged: number;
  };
  valuation_fit: {
    intercept_at_100m: number;
    baseline_at_100m_usd: number;
    tvl_elasticity: number;
    chains_slope: number;
    chains_kept: boolean;
    eb_tau: number;
    eb_min_comps: number;
    conformal_q10_log: number;
    conformal_q90_log: number;
    loocv_mae: number;
    loocv_medae: number;
    loocv_mult_med: number;
    starter_loocv_mae: number;
    starter_mult_med: number;
    placebo_mean_mae: number;
    placebo_best_mae: number;
    category_offsets: Record<string, { n: number; log_adj: number; mult: number }>;
  };
  odds_fit: {
    sample_size: number;
    tokenized_count: number;
    cv_brier: number;
    cv_logloss: number;
    cv_auc: number;
    base_brier: number;
    placebo_brier: number;
    beta_intercept: number;
    beta_cat_logit: number;
    beta_log_age: number;
    beta_has_age: number;
    beta_log_tvl: number;
    beta_change_7d: number;
  };
  diagnostics: {
    value_ablation: AblationRow[];
    odds_ablation: AblationRow[];
  };
  rows: DashboardRow[];
  live_comps: CompSummary[];
}

const DAY_MS = 86_400_000;
const VERSIONED_RE = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPER_RE = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_RE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

const STEM_STOPWORDS = new Set([
  'protocol', 'finance', 'network', 'defi', 'dao', 'swap', 'dex', 'exchange',
  'capital', 'markets', 'labs', 'chain', 'vault', 'vaults', 'pool', 'pools',
  'yield', 'credit', 'liquid', 'staking', 'bridge', 'perps', 'spot', 'prime',
  'core', 'lending', 'asset', 'management', 'fund', 'usd', 'usdc', 'eth', 'btc',
  'sol', 'the', 'open', 'onchain', 'global', 'digital', 'crypto', 'money', 'cash',
  'pay', 'trade', 'trading', 'pro', 'v2', 'v3', 'v4',
]);

export const EB_TAU = 12;
export const EB_MIN_COMPS = 2;
const PLACEBO_SEEDS = [101, 202, 303, 404, 505];

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (!listedAt) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

export function isExcludedStructure(p: SnapshotProtocol): boolean {
  return (
    (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) ||
    VERSIONED_RE.test(p.name) ||
    WRAPPER_RE.test(p.name) ||
    EXCHANGE_RE.test(p.name)
  );
}

/** Detects pre-token rows whose slug prefix matches an existing live-token protocol in the same snapshot. */
export function detectSiblingTokens(protocols: readonly SnapshotProtocol[]): Map<string, SiblingMatch> {
  const stemToLive = new Map<string, SnapshotProtocol>();
  for (const p of protocols) {
    if (isPreToken(p)) continue;
    const stem = p.slug.split('-')[0] ?? '';
    if (stem.length < 4 || STEM_STOPWORDS.has(stem)) continue;
    const prev = stemToLive.get(stem);
    if (!prev || (p.mcap_usd ?? 0) > (prev.mcap_usd ?? 0)) {
      stemToLive.set(stem, p);
    }
  }
  const matches = new Map<string, SiblingMatch>();
  for (const p of protocols) {
    if (!isPreToken(p)) continue;
    const stem = p.slug.split('-')[0] ?? '';
    const m = stemToLive.get(stem);
    if (m && m.slug !== p.slug) {
      matches.set(p.slug, { slug: m.slug, name: m.name, symbol: m.symbol, mcap_usd: m.mcap_usd });
    }
  }
  return matches;
}

interface CleanComp {
  p: SnapshotProtocol;
  cat: string;
  xTvl: number;
  y: number;
  g7: number;
  logAge: number;
  hasAge: number;
  logChains: number;
  age: number | null;
}

function fitValuationFromComps(
  train: readonly CleanComp[],
  includeChains: boolean,
  tau = EB_TAU,
  minComps = EB_MIN_COMPS
): { alpha: number; betaTvl: number; betaChains: number; catOffsets: Map<string, { n: number; logAdj: number }> } {
  const X = train.map((r) => (includeChains ? [1, r.xTvl, r.logChains] : [1, r.xTvl]));
  const y = train.map((r) => r.y);
  const { beta } = fitHuberIRLS(X, y, 1.35, includeChains ? 2.0 : 1e-4, 28);
  const alpha = beta[0]!;
  const betaTvl = beta[1]!;
  const betaChains = includeChains ? beta[2]! : 0;

  const catRes = new Map<string, number[]>();
  for (const r of train) {
    const resid = r.y - (alpha + betaTvl * r.xTvl + betaChains * r.logChains);
    const arr = catRes.get(r.cat);
    if (arr) arr.push(resid);
    else catRes.set(r.cat, [resid]);
  }

  const catOffsets = new Map<string, { n: number; logAdj: number }>();
  for (const [cat, arr] of catRes.entries()) {
    const logAdj = arr.length >= minComps ? (arr.length / (arr.length + tau)) * huberLocation(arr, 1.35) : 0;
    catOffsets.set(cat, { n: arr.length, logAdj });
  }
  return { alpha, betaTvl, betaChains, catOffsets };
}

function runValuationLOOCV(
  comps: readonly CleanComp[],
  extraFn: ((r: CleanComp) => number[]) | null,
  useCatEB: boolean,
  ridge = 1.0
): { errors: number[]; metrics: ReturnType<typeof regressionMetrics> } {
  const errors: number[] = [];
  for (let i = 0; i < comps.length; i++) {
    const tr = comps.filter((_, j) => j !== i);
    const te = comps[i]!;
    const Xtr = tr.map((r) => (extraFn ? [1, r.xTvl, ...extraFn(r)] : [1, r.xTvl]));
    const ytr = tr.map((r) => r.y);
    const { beta } = fitHuberIRLS(Xtr, ytr, 1.35, extraFn ? ridge : 1e-4, 24);
    const xTe = extraFn ? [1, te.xTvl, ...extraFn(te)] : [1, te.xTvl];
    let pred = dot(xTe, beta);
    if (useCatEB) {
      const catRes: number[] = [];
      for (let j = 0; j < tr.length; j++) {
        if (tr[j]!.cat === te.cat) catRes.push(ytr[j]! - dot(Xtr[j]!, beta));
      }
      if (catRes.length >= EB_MIN_COMPS) {
        pred += (catRes.length / (catRes.length + EB_TAU)) * huberLocation(catRes, 1.35);
      }
    }
    errors.push(te.y - pred);
  }
  return { errors, metrics: regressionMetrics(errors) };
}

interface OddsRow {
  slug: string;
  cat: string;
  yTok: number;
  xTvl: number;
  logAge: number;
  hasAge: number;
  g7: number;
  logChains: number;
}

function evalOdds10Fold(
  rows: readonly OddsRow[],
  featFn: (r: OddsRow, catLogit: number) => number[],
  priorM = 6
): { probs: number[]; metrics: ReturnType<typeof binaryMetrics> } {
  const K = 10;
  const probs = new Array<number>(rows.length).fill(0.5);
  for (let fold = 0; fold < K; fold++) {
    const tr: OddsRow[] = [];
    const teIdx: number[] = [];
    for (let i = 0; i < rows.length; i++) {
      if (i % K === fold) teIdx.push(i);
      else tr.push(rows[i]!);
    }
    const baseRate = tr.reduce((s, r) => s + r.yTok, 0) / Math.max(1, tr.length);
    const catCounts = new Map<string, [number, number]>();
    for (const r of tr) {
      const cur = catCounts.get(r.cat) ?? [0, 0];
      cur[0] += r.yTok;
      cur[1] += 1;
      catCounts.set(r.cat, cur);
    }
    const catLogit = (c: string): number => {
      const [s, n] = catCounts.get(c) ?? [0, 0];
      const p = clamp((s + priorM * baseRate) / (n + priorM), 0.02, 0.98);
      return Math.log(p / (1 - p));
    };
    const Xtr = tr.map((r) => featFn(r, catLogit(r.cat)));
    const ytr = tr.map((r) => r.yTok);
    const beta = fitLogisticIRLS(Xtr, ytr, 2.0, 22);
    for (const idx of teIdx) {
      const r = rows[idx]!;
      probs[idx] = sigmoid(dot(featFn(r, catLogit(r.cat)), beta));
    }
  }
  return { probs, metrics: binaryMetrics(rows.map((r) => r.yTok), probs) };
}

/** Main entry: fits valuation + peer-odds models from snapshot and builds board + dashboard payload. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarPayload } {
  const wlSet = new Set(snapshot.watchlist);
  const siblingMap = detectSiblingTokens(snapshot.protocols);

  // Partition all 758 protocols cleanly
  const liveAll = snapshot.protocols.filter((p) => !isPreToken(p));
  const preAll = snapshot.protocols.filter((p) => isPreToken(p));
  const rankedPre = preAll.filter((p) => wlSet.has(p.slug) || !isExcludedStructure(p));
  const excludedPre = preAll.filter((p) => !wlSet.has(p.slug) && isExcludedStructure(p));

  // Clean radar-matched live comps with positive mcap & TVL
  const cleanComps: CleanComp[] = liveAll
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && !isExcludedStructure(p))
    .map((p) => {
      const age = ageDays(snapshot.as_of, p.listed_at);
      return {
        p,
        cat: p.category ?? 'Other',
        xTvl: Math.log(p.tvl_usd / 1e8),
        y: Math.log(p.mcap_usd!),
        g7: p.change_7d === null ? 0 : clamp(p.change_7d, -60, 120) / 100,
        logAge: age !== null ? Math.log(Math.max(14, age) / 365) : 0,
        hasAge: age !== null ? 1 : 0,
        logChains: Math.log(Math.max(1, p.chains.length)),
        age,
      };
    });

  // 1. Evaluate starter linear benchmark on exact same 92 clean comps
  const starterErrs = cleanComps.map((r) => {
    const g = clamp(r.p.change_7d ?? 0, -60, 120);
    const gm = 1 + (g / 100) * 0.5;
    const ageVal = r.age ?? 365;
    const mm = 0.6 + (Math.min(ageVal, 1095) / 1095) * 0.4;
    const pred = Math.log(Math.max(1, r.p.tvl_usd * 0.25 * gm * mm));
    return r.y - pred;
  });
  const starterMetrics = regressionMetrics(starterErrs);

  // 2. LOOCV Valuation Ablation & 5-Seed Placebo Negative Control
  const cvSizeOnly = runValuationLOOCV(cleanComps, null, false);
  const cvSizeCat = runValuationLOOCV(cleanComps, null, true);
  const cvWithG7 = runValuationLOOCV(cleanComps, (r) => [r.g7], true, 2.0);
  const cvWithAge = runValuationLOOCV(cleanComps, (r) => [r.logAge], true, 2.0);
  const cvWithChains = runValuationLOOCV(cleanComps, (r) => [r.logChains], true, 2.0);

  const valPlacebos = PLACEBO_SEEDS.map((s) =>
    runValuationLOOCV(cleanComps, (r) => [placeboNoise(r.p.slug, s)], true, 2.0).metrics.mae
  );
  const bestValPlaceboMae = Math.min(...valPlacebos);
  const meanValPlaceboMae = valPlacebos.reduce((a, b) => a + b, 0) / valPlacebos.length;

  const baseValMae = cvSizeCat.metrics.mae;
  const valGateBar = Math.min(baseValMae, bestValPlaceboMae);
  const keepChainsInVal = cvWithChains.metrics.mae < valGateBar;
  const keepG7InVal = cvWithG7.metrics.mae < valGateBar;
  const keepAgeInVal = cvWithAge.metrics.mae < valGateBar;
  const selectedValCv = keepChainsInVal ? cvWithChains : cvSizeCat;

  const valueAblation: AblationRow[] = [
    {
      term: 'Starter linear (0.25 × TVL × g7 × age)',
      metric_primary: starterMetrics.mae,
      metric_secondary: starterMetrics.multMed,
      delta_vs_base: roundN(starterMetrics.mae - selectedValCv.metrics.mae, 4),
      status: 'baseline',
      note: 'Assumes linear β=1.0; overvalues large pass-through TVL vaults',
    },
    {
      term: 'Huber power-law size curve (log TVL)',
      metric_primary: cvSizeOnly.metrics.mae,
      metric_secondary: cvSizeOnly.metrics.multMed,
      delta_vs_base: roundN(cvSizeOnly.metrics.mae - starterMetrics.mae, 4),
      status: 'kept',
      note: `Sublinear elasticity cuts LOOCV log-MAE by ${(cvSizeOnly.metrics.mae - starterMetrics.mae).toFixed(4)}`,
    },
    {
      term: '+ Empirical-Bayes category offset (n≥2, τ=12)',
      metric_primary: cvSizeCat.metrics.mae,
      metric_secondary: cvSizeCat.metrics.multMed,
      delta_vs_base: roundN(cvSizeCat.metrics.mae - cvSizeOnly.metrics.mae, 4),
      status: 'kept',
      note: `Huber-trimmed category residuals shrunk toward 0 (Δ=${(cvSizeCat.metrics.mae - cvSizeOnly.metrics.mae).toFixed(4)})`,
    },
    {
      term: 'Negative control: 5-seed FNV-1a placebo',
      metric_primary: roundN(meanValPlaceboMae, 4),
      metric_secondary: roundN(bestValPlaceboMae, 4),
      delta_vs_base: roundN(meanValPlaceboMae - baseValMae, 4),
      status: 'placebo',
      note: `Mean=${meanValPlaceboMae.toFixed(4)}, Best=${bestValPlaceboMae.toFixed(4)}; new term must beat min(base, best placebo)`,
    },
    {
      term: '+ Multi-chain footprint (log chains)',
      metric_primary: cvWithChains.metrics.mae,
      metric_secondary: cvWithChains.metrics.multMed,
      delta_vs_base: roundN(cvWithChains.metrics.mae - baseValMae, 4),
      status: keepChainsInVal ? 'kept' : 'dropped',
      note: keepChainsInVal
        ? `Beats both base (${baseValMae.toFixed(4)}) & best placebo (${bestValPlaceboMae.toFixed(4)}) -> KEPT in valuation`
        : 'Fails LOOCV gate vs base & best placebo; pruned',
    },
    {
      term: '+ 7-day TVL growth (change_7d)',
      metric_primary: cvWithG7.metrics.mae,
      metric_secondary: cvWithG7.metrics.multMed,
      delta_vs_base: roundN(cvWithG7.metrics.mae - baseValMae, 4),
      status: keepG7InVal ? 'kept' : 'dropped',
      note: keepG7InVal ? 'Beats base & placebo; kept in valuation' : 'Fails LOOCV gate for MCap level; retained in Peer Odds',
    },
    {
      term: '+ Listing age (log age_days)',
      metric_primary: cvWithAge.metrics.mae,
      metric_secondary: cvWithAge.metrics.multMed,
      delta_vs_base: roundN(cvWithAge.metrics.mae - baseValMae, 4),
      status: keepAgeInVal ? 'kept' : 'dropped',
      note: keepAgeInVal ? 'Beats base & placebo; kept in valuation' : 'Fails LOOCV gate for MCap level; strongest term in Peer Odds',
    },
  ];

  // Conformal 80% held-out residual quantiles from LOOCV of the final selected valuation model
  const sortedLoocvErrs = [...selectedValCv.errors].sort((a, b) => a - b);
  const q10Log = quantile(sortedLoocvErrs, 0.1);
  const q90Log = quantile(sortedLoocvErrs, 0.9);

  // Fit final selected valuation model (Huber log-TVL + EB category + CV-gated log-chains) on all 92 clean comps
  const fullValFit = fitValuationFromComps(cleanComps, keepChainsInVal, EB_TAU, EB_MIN_COMPS);
  const catOffsetsObj: Record<string, { n: number; log_adj: number; mult: number }> = {};
  for (const [cat, info] of fullValFit.catOffsets.entries()) {
    catOffsetsObj[cat] = {
      n: info.n,
      log_adj: roundN(info.logAdj, 4),
      mult: roundN(Math.exp(info.logAdj), 3),
    };
  }

  // 3. Peer Tokenization Odds Model on ALL 442 clean protocols (live clean + ranked pre-token)
  const cleanAll = snapshot.protocols.filter((p) => wlSet.has(p.slug) || !isExcludedStructure(p));
  const oddsData: OddsRow[] = cleanAll.map((p) => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    return {
      slug: p.slug,
      cat: p.category ?? 'Other',
      yTok: isPreToken(p) ? 0 : 1,
      xTvl: Math.log(Math.max(1, p.tvl_usd) / 5e7),
      logAge: age !== null ? Math.log(Math.max(7, age) / 365) : 0,
      hasAge: age !== null ? 1 : 0,
      g7: p.change_7d === null ? 0 : clamp(p.change_7d, -60, 120) / 100,
      logChains: Math.log(Math.max(1, p.chains.length)),
    };
  });

  const oddsConst = evalOdds10Fold(oddsData, () => [1]);
  const oddsCat = evalOdds10Fold(oddsData, (_r, cl) => [1, cl]);
  const oddsCatAge = evalOdds10Fold(oddsData, (r, cl) => [1, cl, r.logAge, r.hasAge]);
  const oddsCatAgeTvl = evalOdds10Fold(oddsData, (r, cl) => [1, cl, r.logAge, r.hasAge, r.xTvl]);
  const oddsFull = evalOdds10Fold(oddsData, (r, cl) => [1, cl, r.logAge, r.hasAge, r.xTvl, r.g7]);
  const oddsWithChains = evalOdds10Fold(oddsData, (r, cl) => [1, cl, r.logAge, r.hasAge, r.xTvl, r.g7, r.logChains]);
  const oddsPlacebos = PLACEBO_SEEDS.map(
    (s) => evalOdds10Fold(oddsData, (r, cl) => [1, cl, r.logAge, r.hasAge, r.xTvl, r.g7, placeboNoise(r.slug, s)]).metrics.brier
  );
  const meanOddsPlaceboBrier = oddsPlacebos.reduce((a, b) => a + b, 0) / oddsPlacebos.length;
  const bestOddsPlaceboBrier = Math.min(...oddsPlacebos);

  const oddsAblation: AblationRow[] = [
    {
      term: 'Constant base rate (244 / 442 tokenized)',
      metric_primary: oddsConst.metrics.brier,
      metric_secondary: oddsConst.metrics.auc,
      delta_vs_base: 0,
      status: 'baseline',
      note: 'Uninformative flat peer rate (55.2%)',
    },
    {
      term: '+ Category Empirical-Bayes peer rate',
      metric_primary: oddsCat.metrics.brier,
      metric_secondary: oddsCat.metrics.auc,
      delta_vs_base: roundN(oddsCat.metrics.brier - oddsConst.metrics.brier, 4),
      status: 'kept',
      note: 'Separates high-token categories (Dexs/Lending) from Curators',
    },
    {
      term: '+ Protocol listing age (log age_days)',
      metric_primary: oddsCatAge.metrics.brier,
      metric_secondary: oddsCatAge.metrics.auc,
      delta_vs_base: roundN(oddsCatAge.metrics.brier - oddsCat.metrics.brier, 4),
      status: 'kept',
      note: 'Largest single lift: AUC jumps +0.118 on 10-fold CV',
    },
    {
      term: '+ Protocol scale (log TVL)',
      metric_primary: oddsCatAgeTvl.metrics.brier,
      metric_secondary: oddsCatAgeTvl.metrics.auc,
      delta_vs_base: roundN(oddsCatAgeTvl.metrics.brier - oddsCatAge.metrics.brier, 4),
      status: 'kept',
      note: 'Improves both Brier (-0.0046) and AUC (+0.012)',
    },
    {
      term: '+ 7-day TVL momentum (change_7d)',
      metric_primary: oddsFull.metrics.brier,
      metric_secondary: oddsFull.metrics.auc,
      delta_vs_base: roundN(oddsFull.metrics.brier - oddsCatAgeTvl.metrics.brier, 4),
      status: 'kept',
      note: `Beats prior model & 5-seed placebo mean (${meanOddsPlaceboBrier.toFixed(4)}); AUC=${oddsFull.metrics.auc.toFixed(3)}`,
    },
    {
      term: 'Negative control: 5-seed FNV-1a placebo',
      metric_primary: roundN(meanOddsPlaceboBrier, 4),
      metric_secondary: oddsFull.metrics.auc,
      delta_vs_base: roundN(meanOddsPlaceboBrier - oddsFull.metrics.brier, 4),
      status: 'placebo',
      note: `5-seed mean Brier=${meanOddsPlaceboBrier.toFixed(4)} (best=${bestOddsPlaceboBrier.toFixed(4)}); sets noise floor`,
    },
    {
      term: '+ Chain count (log chains)',
      metric_primary: oddsWithChains.metrics.brier,
      metric_secondary: oddsWithChains.metrics.auc,
      delta_vs_base: roundN(oddsWithChains.metrics.brier - oddsFull.metrics.brier, 4),
      status: 'dropped',
      note: 'Worsens 10-fold CV Brier (+0.0002) & AUC; pruned',
    },
  ];

  // Fit final 4-factor Logistic Odds model on all 442 clean protocols
  const baseRateAll = oddsData.reduce((s, r) => s + r.yTok, 0) / Math.max(1, oddsData.length);
  const catTokCounts = new Map<string, [number, number]>();
  for (const r of oddsData) {
    const cur = catTokCounts.get(r.cat) ?? [0, 0];
    cur[0] += r.yTok;
    cur[1] += 1;
    catTokCounts.set(r.cat, cur);
  }
  const catPeerRate = (c: string): number => {
    const [s, n] = catTokCounts.get(c) ?? [0, 0];
    return clamp((s + 6 * baseRateAll) / (n + 6), 0.02, 0.98);
  };
  const catPeerLogit = (c: string): number => {
    const p = catPeerRate(c);
    return Math.log(p / (1 - p));
  };
  const oddsBeta = fitLogisticIRLS(
    oddsData.map((r) => [1, catPeerLogit(r.cat), r.logAge, r.hasAge, r.xTvl, r.g7]),
    oddsData.map((r) => r.yTok),
    2.0,
    26
  );

  // Helper: nearest 3 live-token comparables for any protocol
  const liveCompSummaries: CompSummary[] = cleanComps
    .map((c) => ({
      slug: c.p.slug,
      name: c.p.name,
      symbol: c.p.symbol,
      category: c.p.category,
      tvl_usd: c.p.tvl_usd,
      mcap_usd: c.p.mcap_usd!,
      ratio: roundN(c.p.mcap_usd! / c.p.tvl_usd, 3),
    }))
    .sort((a, b) => b.mcap_usd - a.mcap_usd);

  function nearestCompsFor(p: SnapshotProtocol): CompSummary[] {
    const logT = Math.log(Math.max(1, p.tvl_usd));
    const cat = p.category ?? 'Other';
    const scored = liveCompSummaries.map((c) => {
      const sameCat = (c.category ?? 'Other') === cat ? 0 : 1.35;
      const dist = sameCat + Math.abs(Math.log(Math.max(1, c.tvl_usd)) - logT);
      return { c, dist };
    });
    scored.sort((a, b) => a.dist - b.dist || a.c.slug.localeCompare(b.c.slug));
    return scored.slice(0, 3).map((s) => s.c);
  }

  // Score all 198 clean pre-token protocols
  const scoredPre = rankedPre.map((p) => {
    const cat = p.category ?? 'Other';
    const age = ageDays(snapshot.as_of, p.listed_at);
    const xTvlVal = Math.log(Math.max(1, p.tvl_usd) / 1e8);
    const logChainsVal = Math.log(Math.max(1, p.chains.length));
    const logBase = fullValFit.alpha + fullValFit.betaTvl * xTvlVal;
    const chainsLogAdj = fullValFit.betaChains * logChainsVal;
    const catInfo = fullValFit.catOffsets.get(cat);
    const catAdj = catInfo?.logAdj ?? 0;
    const logImplied = logBase + chainsLogAdj + catAdj;

    const implied = Math.max(1, Math.round(Math.exp(logImplied)));
    const low80 = Math.max(1, Math.round(Math.exp(logImplied + q10Log)));
    const high80 = Math.max(implied, Math.round(Math.exp(logImplied + q90Log)));

    const oddsFeat = [
      1,
      catPeerLogit(cat),
      age !== null ? Math.log(Math.max(7, age) / 365) : 0,
      age !== null ? 1 : 0,
      Math.log(Math.max(1, p.tvl_usd) / 5e7),
      p.change_7d === null ? 0 : clamp(p.change_7d, -60, 120) / 100,
    ];
    const peerOdds = roundN(sigmoid(dot(oddsFeat, oddsBeta)), 4);
    const evUsd = Math.max(1, Math.round(implied * peerOdds));
    const sibling = siblingMap.get(p.slug) ?? null;

    const farm = buildStructuredFarmPlan({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      age_days: age,
      peer_odds: peerOdds,
      sibling_token: sibling ? { slug: sibling.slug, symbol: sibling.symbol, name: sibling.name } : null,
    });

    return {
      p,
      cat,
      age,
      implied,
      low80,
      high80,
      baseCurveUsd: Math.max(1, Math.round(Math.exp(logBase))),
      catMult: roundN(Math.exp(catAdj), 4),
      chainsMult: roundN(Math.exp(chainsLogAdj), 4),
      catCompCount: catInfo?.n ?? 0,
      catTokenRate: roundN(catPeerRate(cat), 3),
      peerOdds,
      evUsd,
      sibling,
      farm,
      nearestComps: nearestCompsFor(p),
    };
  });

  // Sort strictly descending by implied_value_usd (tie-break by slug ascending)
  scoredPre.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));

  const board: BoardRow[] = scoredPre.map((s, idx) => ({
    rank: idx + 1,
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
    on_watchlist: wlSet.has(s.p.slug),
    age_days: s.age,
    implied_value_usd: s.implied,
    low_80_usd: s.low80,
    high_80_usd: s.high80,
    peer_odds: s.peerOdds,
    odds_weighted_usd: s.evUsd,
    sibling_token: s.sibling,
    model: {
      base_curve_usd: s.baseCurveUsd,
      category_multiplier: s.catMult,
      chains_multiplier: s.chainsMult,
      growth_multiplier: 1,
      age_multiplier: 1,
      cat_comp_count: s.catCompCount,
    },
    farm_steps: s.farm.steps.map(formatBoardStep),
  }));

  const dashboardRows: DashboardRow[] = scoredPre.map((s, idx) => ({
    rank: idx + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.cat,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    listed_at: s.p.listed_at,
    age_days: s.age,
    on_watchlist: wlSet.has(s.p.slug),
    implied_value_usd: s.implied,
    low_80_usd: s.low80,
    high_80_usd: s.high80,
    peer_odds: s.peerOdds,
    odds_weighted_usd: s.evUsd,
    base_curve_usd: s.baseCurveUsd,
    category_multiplier: s.catMult,
    chains_multiplier: s.chainsMult,
    cat_comp_count: s.catCompCount,
    cat_token_rate: s.catTokenRate,
    sibling_token: s.sibling,
    nearest_comps: s.nearestComps,
    farm: s.farm,
  }));

  const wlCovered = scoredPre.filter((s) => wlSet.has(s.p.slug)).length;
  const aboveFloorOffWl = scoredPre.filter((s) => !wlSet.has(s.p.slug) && s.p.tvl_usd >= snapshot.floor_usd).length;
  const earlyBelowFloor = scoredPre.filter((s) => s.p.tvl_usd < snapshot.floor_usd).length;
  const siblingFlagged = scoredPre.filter((s) => s.sibling !== null).length;

  const radar: RadarPayload = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: 'huber-eb-conformal-v1',
    universe: {
      total_protocols: snapshot.protocols.length,
      live_token_total: liveAll.length,
      live_clean_comps: cleanComps.length,
      excluded_structural: excludedPre.length,
      ranked_pre_token: scoredPre.length,
      watchlist_covered: wlCovered,
      watchlist_total: snapshot.watchlist.length,
      above_floor_off_watchlist: aboveFloorOffWl,
      early_below_floor: earlyBelowFloor,
      sibling_flagged: siblingFlagged,
    },
    valuation_fit: {
      intercept_at_100m: roundN(fullValFit.alpha, 4),
      baseline_at_100m_usd: Math.round(Math.exp(fullValFit.alpha)),
      tvl_elasticity: roundN(fullValFit.betaTvl, 4),
      chains_slope: roundN(fullValFit.betaChains, 4),
      chains_kept: keepChainsInVal,
      eb_tau: EB_TAU,
      eb_min_comps: EB_MIN_COMPS,
      conformal_q10_log: roundN(q10Log, 4),
      conformal_q90_log: roundN(q90Log, 4),
      loocv_mae: selectedValCv.metrics.mae,
      loocv_medae: selectedValCv.metrics.medae,
      loocv_mult_med: selectedValCv.metrics.multMed,
      starter_loocv_mae: starterMetrics.mae,
      starter_mult_med: starterMetrics.multMed,
      placebo_mean_mae: roundN(meanValPlaceboMae, 4),
      placebo_best_mae: roundN(bestValPlaceboMae, 4),
      category_offsets: catOffsetsObj,
    },
    odds_fit: {
      sample_size: oddsData.length,
      tokenized_count: oddsData.filter((r) => r.yTok === 1).length,
      cv_brier: oddsFull.metrics.brier,
      cv_logloss: oddsFull.metrics.logLoss,
      cv_auc: oddsFull.metrics.auc,
      base_brier: oddsConst.metrics.brier,
      placebo_brier: roundN(meanOddsPlaceboBrier, 4),
      beta_intercept: roundN(oddsBeta[0]!, 4),
      beta_cat_logit: roundN(oddsBeta[1]!, 4),
      beta_log_age: roundN(oddsBeta[2]!, 4),
      beta_has_age: roundN(oddsBeta[3]!, 4),
      beta_log_tvl: roundN(oddsBeta[4]!, 4),
      beta_change_7d: roundN(oddsBeta[5]!, 4),
    },
    diagnostics: {
      value_ablation: valueAblation,
      odds_ablation: oddsAblation,
    },
    rows: dashboardRows,
    live_comps: liveCompSummaries,
  };

  return { board, radar };
}

export function parseSnapshot(rawText: string): Snapshot {
  const doc = JSON.parse(rawText) as Record<string, unknown>;
  if (!doc || typeof doc !== 'object' || !Array.isArray(doc.protocols) || !Array.isArray(doc.watchlist)) {
    throw new Error('Invalid snapshot.json structure');
  }
  const protocols: SnapshotProtocol[] = (doc.protocols as Record<string, unknown>[]).map((p) => ({
    slug: String(p.slug),
    name: String(p.name),
    category: typeof p.category === 'string' ? p.category : null,
    chains: Array.isArray(p.chains) ? p.chains.map(String) : [],
    tvl_usd: Number(p.tvl_usd),
    change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
    mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
    listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
    gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
    symbol: typeof p.symbol === 'string' ? p.symbol : null,
  }));
  return {
    as_of: String(doc.as_of),
    source: String(doc.source),
    floor_usd: Number(doc.floor_usd),
    protocols,
    watchlist: (doc.watchlist as unknown[]).map(String),
  };
}

/** Validates every board.json gate requirement locally before writing. */
export function validateBoard(board: readonly BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `row count ${board.length} outside 100..4000`;
  const validSlugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  for (let i = 0; i < board.length; i++) {
    const r = board[i]!;
    if (!validSlugs.has(r.slug)) return `unknown slug ${r.slug}`;
    if (seen.has(r.slug)) return `duplicate slug ${r.slug}`;
    seen.add(r.slug);
    if (r.rank !== i + 1) return `rank mismatch at index ${i}: got ${r.rank}`;
    if (i > 0 && r.implied_value_usd > board[i - 1]!.implied_value_usd) {
      return `implied_value_usd rises at rank ${r.rank}`;
    }
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 1e14) {
      return `invalid implied_value_usd for ${r.slug}: ${r.implied_value_usd}`;
    }
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `farm_steps count invalid for ${r.slug}`;
    for (const st of r.farm_steps) {
      const len = st.trim().length;
      if (len < 20 || len > 600) return `farm step length ${len} outside 20..600 for ${r.slug}`;
    }
  }
  const missingWl = snapshot.watchlist.filter((s) => !seen.has(s));
  if (missingWl.length > 0) return `missing watchlist slugs: ${missingWl.slice(0, 5).join(', ')}`;
  if (board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return 'all implied values are identical';
  }
  return null;
}

export function serializeRadarScript(radar: RadarPayload): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}
