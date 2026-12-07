// Token Launch Radar v8 — Shared Econometric, LOOCV, Peer-Odds & Reconciled Farm Engine.
// Runs identically in Node 22 (main.ts) and browser (app.js) for Δ=0.0000 parity.
// Implied Value = Cond MCap(TVL, chains, listed_at age, Chain EB) x
// Peer Odds(cat EB, age+hinge, 7d growth g7, TVL, chain EB+depth); double OOS + placebo gated.
(function defineRadarModel() {
const OG_AGE_DAYS = 2100, HUBER_DELTA = 0.75, VAL_RIDGE = 8.0;
const CHAIN_EB_TAU = 8, CHAIN_EB_MIN = 3, ODDS_RIDGE = 6.0, OUTFLOW_GATE = -15;

const PREF_CHAINS = (
  'Arbitrum|Base|Optimism|Solana|Hyperliquid L1|Hyperliquid|Polygon|Binance|BSC|' +
  'Sui|Aptos|Avalanche|Linea|Scroll|Sonic|Berachain|Mantle|zkSync Era|ZKSync Era'
).split('|');
const ULTRA_NON_EVM = 'Solana|Sui|Aptos|TON|Tron|Near|Starknet|Stellar|Cardano|Algorand|' +
  'XRPL|Ripple|Movement|Bittensor|Noble|Qubic';
const ULTRA_CHAINS = new Set(`${ULTRA_NON_EVM}|Hyperliquid|Hyperliquid L1|Sei|Plasma`.split('|'));
const NON_EVM = new Set(`${ULTRA_NON_EVM}|Bitcoin|Stacks`.split('|'));

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const roundTo = (v, d = 4) => Math.round(v * 10 ** d) / 10 ** d;
const sum = (arr) => arr.reduce((a, v) => a + v, 0);
const dot = (a, b) => a.reduce((acc, v, i) => acc + v * b[i], 0);
const sigmoid = (z) => 1 / (1 + Math.exp(-clamp(z, -30, 30)));
const sortNum = (arr) => [...arr].sort((a, b) => a - b);
const zeroMat = (k) => Array.from({ length: k }, () => new Array(k).fill(0));
const usd = (v) => `$${v.toFixed(2)}`;

function quantile(sorted, prob) {
  if (!sorted.length) return 0;
  const pos = clamp(prob, 0, 1) * (sorted.length - 1);
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return lo === hi ? sorted[lo] : sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** Standardizes non-intercept columns strictly inside each training fold. */
function standardizeCols(rawX) {
  const k = rawX[0].length, n = Math.max(1, rawX.length);
  const mu = new Array(k).fill(0), sd = new Array(k).fill(1);
  for (let j = 1; j < k; j++) {
    mu[j] = sum(rawX.map((r) => r[j])) / n;
    sd[j] = Math.sqrt(sum(rawX.map((r) => (r[j] - mu[j]) ** 2)) / n) || 1;
  }
  const normalize = (row) => row.map((v, j) => (j === 0 ? 1 : (v - mu[j]) / sd[j]));
  return { mu, sd, normX: rawX.map(normalize), normalize };
}

/** Robust Huber M-estimator of location with MAD scale. */
function huberLocation(vals, delta = HUBER_DELTA) {
  if (!vals.length) return 0;
  let loc = quantile(sortNum(vals), 0.5);
  const thr = delta * Math.max(0.3, quantile(sortNum(vals.map((v) => Math.abs(v - loc))), 0.5) * 1.4826);
  for (let t = 0; t < 18; t++) {
    let sw = 0, sv = 0;
    for (const v of vals) { const w = Math.abs(v - loc) <= thr ? 1 : thr / Math.abs(v - loc); sw += w; sv += w * v; }
    if (sw > 0) loc = sv / sw;
  }
  return loc;
}

/** Solves symmetric L2-ridged normal equations via pivoted Gaussian elimination. */
function solveSymmetricRidge(mat, rhs, ridge, betaPrev) {
  const k = rhs.length;
  for (let j = 0; j < k; j++) {
    for (let m = 0; m < j; m++) mat[j][m] = mat[m][j];
    if (j > 0) { mat[j][j] += ridge; if (betaPrev) rhs[j] -= ridge * betaPrev[j]; }
  }
  const a = mat.map((r, i) => [...r, rhs[i]]);
  for (let c = 0; c < k; c++) {
    let p = c;
    for (let r = c + 1; r < k; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]];
    const d = Math.abs(a[c][c]) < 1e-12 ? 1e-12 : a[c][c];
    for (let j = c; j <= k; j++) a[c][j] /= d;
    for (let r = 0; r < k; r++) if (r !== c) { const f = a[r][c]; for (let j = c; j <= k; j++) a[r][j] -= f * a[c][j]; }
  }
  return a.map((r) => r[k]);
}

/** Huber-IRLS regression with MAD scale and L2 slope ridge (intercept unpenalized). */
function fitHuberIRLS(X, y, delta = HUBER_DELTA, ridge = VAL_RIDGE, iters = 28) {
  const k = X[0].length, weights = new Array(y.length).fill(1);
  const solveW = () => {
    const gram = zeroMat(k), rhs = new Array(k).fill(0);
    for (let i = 0; i < X.length; i++) {
      for (let j = 0; j < k; j++) {
        rhs[j] += weights[i] * X[i][j] * y[i];
        for (let m = j; m < k; m++) gram[j][m] += weights[i] * X[i][j] * X[i][m];
      }
    }
    return solveSymmetricRidge(gram, rhs, ridge, null);
  };
  let beta = solveW();
  for (let t = 0; t < iters; t++) {
    const resid = y.map((yi, i) => yi - dot(X[i], beta));
    const thr = delta * Math.max(0.25, quantile(sortNum(resid.map(Math.abs)), 0.5) * 1.4826);
    resid.forEach((r, i) => { const a = Math.abs(r); weights[i] = a <= thr ? 1 : thr / a; });
    beta = solveW();
  }
  return { beta, weights, residuals: y.map((yi, i) => yi - dot(X[i], beta)) };
}

/** L2-regularized Logistic IRLS (Newton-Raphson) for Entity-Resolved Peer Tokenization Odds. */
function fitLogisticIRLS(X, y, ridge = ODDS_RIDGE, iters = 30) {
  const k = X[0].length, beta = new Array(k).fill(0);
  for (let t = 0; t < iters; t++) {
    const hess = zeroMat(k), grad = new Array(k).fill(0);
    for (let i = 0; i < y.length; i++) {
      const p = sigmoid(dot(X[i], beta)), wt = Math.max(1e-6, p * (1 - p)), diff = y[i] - p;
      for (let j = 0; j < k; j++) {
        grad[j] += diff * X[i][j];
        for (let m = j; m < k; m++) hess[j][m] += wt * X[i][j] * X[i][m];
      }
    }
    const step = solveSymmetricRidge(hess, grad, ridge, beta);
    for (let j = 0; j < k; j++) beta[j] += step[j];
    if (Math.max(...step.map(Math.abs)) < 1e-7) break;
  }
  return beta;
}

/** Valuation covariates: log(TVL/$100M), log(chains), listed_at vintage age (yrs). */
const valFeaturesV7 = (r) => [r.xTvl, r.logChains, r.ageYrs];

/** Peer-Odds covariates: cat EB, age+hinge, 7d growth (asinh g7/8), log TVL, chain EB+depth. */
const oddsFeatures = (r, pr, isTr) => [
  1, pr.catLogit(r, isTr), r.ageYrs, r.ageHinge,
  r.g7asinh, r.xTvl, pr.chLogit(r, isTr), pr.chDepth(r, isTr),
];

/** Fits standardized Huber-IRLS + strictly in-fold Chain Ecosystem EB residual offsets. */
function fitValuationCore(trainRows, featFn = valFeaturesV7, opts = {}) {
  const useChainEB = opts.useChainEB ?? true;
  const delta = opts.delta ?? HUBER_DELTA, ridge = opts.ridge ?? VAL_RIDGE;
  const { mu, sd, normX, normalize } = standardizeCols(trainRows.map((r) => [1, ...featFn(r)]));
  const { beta, weights, residuals } = fitHuberIRLS(normX, trainRows.map((r) => r.y), delta, ridge, 28);

  const rawBeta = new Array(beta.length).fill(0);
  rawBeta[0] = beta[0];
  for (let j = 1; j < beta.length; j++) {
    rawBeta[j] = beta[j] / sd[j];
    rawBeta[0] -= (beta[j] * mu[j]) / sd[j];
  }

  const chainOffsets = new Map();
  if (useChainEB) {
    const byChain = new Map();
    trainRows.forEach((r, i) => r.chains.forEach((ch) => {
      const a = byChain.get(ch) || [];
      a.push(residuals[i]);
      byChain.set(ch, a);
    }));
    for (const [ch, a] of byChain) {
      const logAdj = a.length >= CHAIN_EB_MIN
        ? (a.length / (a.length + CHAIN_EB_TAU)) * huberLocation(a, delta) : 0;
      chainOffsets.set(ch, { n: a.length, logAdj });
    }
  }
  const chainAdjFor = (chs) => (!useChainEB || !chs?.length)
    ? 0 : sum(chs.map((c) => chainOffsets.get(c)?.logAdj || 0)) / chs.length;
  const predict = (row) => dot(normalize([1, ...featFn(row)]), beta) + chainAdjFor(row.chains);
  return { beta, rawBeta, weights, residuals, chainOffsets, chainAdjFor, predict };
}

/** Canonical valuation fit shared identically between Node main.ts and browser parity. */
function fitValuationFromComps(comps) {
  const fit = fitValuationCore(comps, valFeaturesV7, { useChainEB: true });
  const [alpha, betaTvl, betaChains, betaAge] = fit.rawBeta;
  return { ...fit, alpha, betaTvl, betaChains, betaAge };
}

/** Strict Leave-One-Out CV + nested 80% conformal coverage (runs in Node & browser). */
function runValuationLOOCV(comps, featFn = valFeaturesV7, opts = {}) {
  const preds = comps.map((row, idx) =>
    fitValuationCore(comps.filter((_, j) => j !== idx), featFn, opts).predict(row)
  );
  const actuals = comps.map((c) => c.y), errors = actuals.map((y, i) => y - preds[i]);
  const absSorted = sortNum(errors.map(Math.abs));
  const mae = roundTo(sum(absSorted) / Math.max(1, absSorted.length), 4);
  const medae = roundTo(quantile(absSorted, 0.5), 4);
  const covered = errors.filter((e, i) => {
    const o = sortNum(errors.filter((_, j) => j !== i));
    return e >= quantile(o, 0.1) && e <= quantile(o, 0.9);
  }).length;
  return {
    errors, preds, actuals,
    metrics: { mae, medae, multMed: roundTo(Math.exp(medae), 2) },
    cov80: roundTo((covered / Math.max(1, errors.length)) * 100, 1),
  };
}

function selectExecutionChain(chains) {
  const chain = chains?.length
    ? (PREF_CHAINS.find((c) => chains.includes(c)) || chains.find((c) => ULTRA_CHAINS.has(c)) ||
      chains.find((c) => c !== 'Ethereum' && c !== 'Bitcoin') || chains[0]) : 'primary';
  const mk = (tier, setupGas, wkGas, claimGas, exitGas) => ({ chain, tier, setupGas, wkGas, claimGas, exitGas });
  return ULTRA_CHAINS.has(chain) ? mk('ultra-low', 0.05, 0.02, 0.05, 0.05)
    : chain === 'Bitcoin' ? mk('btc', 3.5, 1.8, 3.5, 3.5)
    : chain === 'Ethereum' ? mk('l1', 14, 6, 6, 14) : mk('l2', 0.45, 0.2, 0.5, 0.45);
}

const CHAIN_ASSETS = {
  Binance: 'USDC/BNB', BSC: 'USDC/BNB', Polygon: 'USDC/POL', Avalanche: 'USDC/AVAX',
  Bittensor: 'TAO', Solana: 'USDC/SOL', Algorand: 'USDC/ALGO', Tron: 'USDT/TRX',
  Sui: 'USDC/SUI', Aptos: 'USDC/APT', TON: 'USDT/TON', Ripple: 'XRP/RLUSD',
  XRPL: 'XRP/RLUSD', Stellar: 'USDC/XLM',
};
const chainAssetLabel = (ch) =>
  (/^(Bitcoin|BSquared|RSK|CORE|Stacks)$/.test(ch) ? 'BTC' : CHAIN_ASSETS[ch] || 'USDC/ETH');

const fmtUsdShort = (n) => (n >= 999_500_000 ? `${usd(n / 1e9)}B`
  : n >= 999_500 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n).toLocaleString('en-US')}`);

const FARM_TPL = [
  [/curator|allocator/, 'Vault Deposit', 'Deposit in deepest curated vault', 'fee', 15, 'Curator fee & bad debt'],
  [/dex|liquidity/, 'Core Liquidity', 'Seed correlated LP + 2 organic swaps', 'swap', 20, 'IL risk; paired pools'],
  [/lend|cdp|collateral/, 'Supply & Borrow', 'Supply collateral (<=25% LTV opt)', 'spread', 15, 'Keep HF > 2.2'],
  [/derivative|perp|basis|otc/, 'Hedged Margin', 'Post margin; <=2x funding-neutral', 'fees', 20, 'Funding flips'],
  [/rwa|stablecoin/, 'RWA Subscribe', 'Subscribe yield asset (KYC if gated)', 'fee', 20, 'T+1..T+5 lag & KYC'],
  [/prediction/, 'Maker Orders', 'Place 3-5 balanced limit orders', 'spread', 20, 'Binary risk; hedge'],
  [/yield|farm/, 'Epoch Stake', 'Stake principal in non-leveraged pool', 'fee', 15, 'Strategy & lockup risk'],
  [/payment|chain|card/, 'Organic Routing', 'Bridge & route recurring chain txs', 'fee', 15, 'Bridge fee drag'],
];

/** Penny- and minute-reconciled pro-rata farm economics across $500/$5k/$25k/$100k tiers. */
function computeFarmEconomics(p, capitalUsd = 5000, airdropShare = 0.1) {
  const gas = selectExecutionChain(p.chains), age = p.age_days;
  const holdDays = age === null ? 45 : age < 120 ? 75 : age < 300 ? 60 : age < 600 ? 45 : 30;
  const weeks = Math.max(4, Math.round(holdDays / 7)), slow = gas.tier === 'l1' || gas.tier === 'btc';
  const nTx = slow ? Math.max(2, Math.round(weeks / 2)) : Math.min(8, weeks);
  const cap = Math.max(100, Number(capitalUsd) || 5000), cat = (p.category || '').toLowerCase();
  const tpl = FARM_TPL.find(([re]) => re.test(cat)), cadGas = roundTo(nTx * gas.wkGas, 2);
  const gasUsd = roundTo(gas.setupGas * 2 + cadGas + gas.claimGas + gas.exitGas, 2);
  const feeRate = cat.includes('prediction') ? 0.0025
    : /dex|liquidity/.test(cat) ? 0.002 : /derivative|perp/.test(cat) ? 0.001 : 0.0005;
  const feeUsd = roundTo(cap * feeRate, 2);
  const oppRate = /rwa|yield|curator|allocator|lend|basis|staking|stablecoin/.test(cat) ? 0.015 : 0.04;
  const oppUsd = roundTo(cap * oppRate * (holdDays / 365), 2);
  const totalCostUsd = roundTo(gasUsd + feeUsd + oppUsd, 2);
  const cadMin = nTx * 6, totalMin = 30 + (tpl ? tpl[4] : 15) + cadMin, totalHrs = roundTo(totalMin / 60, 2);
  const val = p.eff_val ?? p.implied_value_usd, share = cap / Math.max(cap, p.tvl_usd);
  const grossEvUsd = roundTo(val * airdropShare * share, 2), netEvUsd = roundTo(grossEvUsd - totalCostUsd, 2);
  const netPerHr = roundTo(netEvUsd / Math.max(0.25, totalHrs), 2);
  const beAirdropPct = val * share > 0 ? roundTo((totalCostUsd / (val * share)) * 100, 1) : 999;
  const outflow = p.change_7d !== null && p.change_7d <= OUTFLOW_GATE;
  const [verdict, vCode] = p.sibling_token ? ['CHECK SIBLING', 'sibling']
    : outflow ? ['WAIT · OUTFLOW', 'wait'] : (netEvUsd >= 10 && netPerHr >= 10) ? ['FARM', 'farm']
    : netEvUsd > 0 ? ['WATCH', 'watch'] : ['DILUTED', 'diluted'];
  return {
    ...gas, cadGas, nTx, slow, cadMin, total_min: totalMin,
    capital_usd: cap, airdrop_pct: Math.round(airdropShare * 100), hold_days: holdDays,
    pool_share_bps: roundTo(share * 1e4, 4), gas_usd: gasUsd, fee_usd: feeUsd, opp_usd: oppUsd,
    total_cost_usd: totalCostUsd, total_hrs: totalHrs, gross_ev_usd: grossEvUsd,
    net_ev_usd: netEvUsd, net_per_hr: netPerHr, be_airdrop_pct: beAirdropPct, outflow, verdict, vCode,
  };
}

/** Builds 6 concrete steps whose dollar costs & active minutes tie out exactly ($0.00 / 0m). */
function buildStructuredFarmPlan(p, capitalUsd = 5000, airdropShare = 0.1) {
  const e = computeFarmEconomics(p, capitalUsd, airdropShare);
  const asset = chainAssetLabel(e.chain), cat = (p.category || '').toLowerCase(), capStr = `$${e.capital_usd}`;
  const perms = e.chain === 'Solana' ? 'SPL delegates' : e.chain === 'Algorand' ? 'ASA opt-ins'
    : NON_EVM.has(e.chain) ? `${e.chain} perms` : 'ERC-20 approvals';
  const shStr = e.pool_share_bps < 0.001
    ? `${(e.pool_share_bps * 1e3).toFixed(2)} ppb` : `${e.pool_share_bps.toFixed(3)} bps`;
  const sgn = e.net_ev_usd >= 0 ? '+' : '';
  const mk = (phase, brief, action, cost, time, risk, cost_usd, active_min) =>
    ({ phase, brief, action, cost, time, risk, cost_usd, active_min });
  const step1 = p.sibling_token
    ? mk('Sibling Audit', `Verify vs ${p.sibling_token.symbol || 'sib'}`,
      `Verify ${p.name} vs live sibling ${p.sibling_token.name}; confirm TGE.`,
      `${usd(e.setupGas)} prep`, '10m', 'Sibling may absorb points', e.setupGas, 10)
    : e.outflow
      ? mk('Outflow Gate', `Hold (${p.change_7d.toFixed(1)}% flight)`,
        `WAIT ${capStr}: 7d TVL ${p.change_7d.toFixed(1)}% (<=${OUTFLOW_GATE}% gate).`,
        `${usd(e.setupGas)} prep`, '10m', 'Active TVL flight risk', e.setupGas, 10)
      : mk('Fund Wallet', `Isolated ${e.chain} (${capStr})`,
        `Fund isolated ${e.chain} wallet: ${capStr} ${asset} + $${Math.max(5, Math.ceil(e.gas_usd * 2))} gas.`,
        `${usd(e.setupGas)} gas`, '10m', 'Sybil filters flag clusters', e.setupGas, 10);
  const tpl = FARM_TPL.find(([re]) => re.test(cat)), s2 = roundTo(e.setupGas + e.fee_usd, 2);
  const loc = `on ${p.name} (${e.chain}, ${capStr} ${asset}, ${shStr} of ${fmtUsdShort(p.tvl_usd)}).`;
  const step2 = tpl
    ? mk(tpl[1], tpl[2], `${tpl[2]} ${loc}`, `${usd(s2)} ${tpl[3]}`, `${tpl[4]}m`, tpl[5], s2, tpl[4])
    : mk('Core Deposit', `Deposit ${capStr} ${asset}`, `Deposit ${capStr} ${asset} ${loc}`,
      `${usd(s2)} dep`, '15m', 'Smart-contract risk', s2, 15);
  return {
    econ: e,
    steps: [
      step1, step2,
      mk('Epoch Cadence', e.slow ? `${e.nTx} biweekly txs` : `1 tx/wk × ${e.nTx} wks`,
        e.slow ? `Batch ${e.nTx} organic ${p.name} txs biweekly off-peak UTC.`
          : `Run 1 weekly tx on ${p.name} (${e.chain}) for ${e.nTx} weeks.`,
        `${usd(e.cadGas)} (${e.nTx}×${usd(e.wkGas)})`, `${e.cadMin}m`,
        'Single-tx misses epochs', e.cadGas, e.cadMin),
      mk('Snapshot Hold', `Hold >=${e.hold_days}d (-15% stop)`,
        `Hold ${capStr} >=${e.hold_days}d (T-bill opp ${usd(e.opp_usd)}); -15% 7d TVL stop.`,
        `${usd(e.opp_usd)} opp`, `${e.hold_days}d`, 'Early exit forfeits points', e.opp_usd, 0),
      mk('EV & Claim Gate', `Net ${sgn}$${e.net_ev_usd.toFixed(1)} (BE ${e.be_airdrop_pct}%)`,
        `EV (${e.airdrop_pct}%) = ${usd(e.gross_ev_usd)} vs ${usd(e.total_cost_usd)} (${sgn}${usd(e.net_ev_usd)}).`,
        `${usd(e.claimGas)} claim`, '10m', 'Simulate claim on official site', e.claimGas, 10),
      mk('Log & Revoke', `Log txs; revoke ${perms}`,
        `Log tx hashes, ${capStr} & ${usd(e.gas_usd)} gas; revoke unused ${perms}.`,
        `${usd(e.exitGas)} exit`, '10m', `Unused ${perms} expose wallets`, e.exitGas, 10),
    ],
  };
}

const api = {
  OG_AGE_DAYS, HUBER_DELTA, VAL_RIDGE, CHAIN_EB_TAU, CHAIN_EB_MIN, ODDS_RIDGE, OUTFLOW_GATE,
  clamp, roundTo, sum, dot, sigmoid, quantile, standardizeCols, solveSymmetricRidge,
  huberLocation, fitHuberIRLS, fitLogisticIRLS, valFeaturesV7, oddsFeatures, fitValuationCore,
  fitValuationFromComps, runValuationLOOCV, selectExecutionChain, computeFarmEconomics, buildStructuredFarmPlan,
};
if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof globalThis !== 'undefined') globalThis.RADAR_MODEL = api;
})();
