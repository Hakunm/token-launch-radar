// Token Launch Radar v5 — Shared Econometric, LOOCV, Peer-Odds & Pro-Rata Farm Engine.
// Runs identically in Node (main.ts) and Browser (dashboard/index.html) for live refit parity.
// Offline walk-forward, 10-fold, 5-seed placebo & 100x bootstrap drivers in main.ts wrap these core functions.
(function defineRadarModel() {
  const EB_TAU = 12, EB_MIN = 2, OUTFLOW_GATE = -15;
  const VER_RE = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/, WRAP_RE = /\b(wrapped|staked|staking|restaked|restaking)\b/i;
  const CEX_RE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
  const EX_CATS = new Set(['Bridge', 'Canonical Bridge', 'Cross Chain Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX', 'Stablecoin Wrapper']);
  const STEM_STOP = new Set('protocol finance network defi dao swap dex exchange capital markets labs chain vault vaults pool pools yield credit liquid staking bridge perps spot prime core lending asset management fund usd usdc eth btc sol the open onchain global digital crypto money cash pay trade trading pro v2 v3 v4 bit one app web hub net'.split(' '));
  const PREF_CH = 'Arbitrum|Base|Optimism|Solana|Hyperliquid L1|Hyperliquid|Polygon|Binance|BSC|Sui|Aptos|Avalanche|Linea|Scroll|Sonic|Berachain|Mantle|zkSync Era|ZKSync Era'.split('|');
  const ULTRA_CH = new Set('Solana|Sui|Aptos|Hyperliquid|Hyperliquid L1|TON|Tron|Sei|Near|Starknet|Stellar|Cardano|Algorand|XRPL|Ripple|Movement|Plasma|Bittensor|Noble|Qubic'.split('|'));
  const NON_EVM = new Set('Solana|Sui|Aptos|TON|Tron|Near|Starknet|Stellar|Cardano|Algorand|XRPL|Ripple|Bitcoin|Movement|Bittensor|Noble|Stacks|Qubic'.split('|'));

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const rN = (v, d = 4) => Math.round(v * 10 ** d) / 10 ** d;
  const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
  const sigmoid = (z) => 1 / (1 + Math.exp(-clamp(z, -30, 30)));
  const sortNum = (a) => [...a].sort((x, y) => x - y);
  const zeros = (k) => Array.from({ length: k }, () => new Array(k).fill(0));
  const isPreToken = (p) => p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
  const exclusionReason = (p) => (p.category !== null && EX_CATS.has(p.category)) ? `Category: ${p.category}` : CEX_RE.test(p.name) ? 'Exchange-branded' : WRAP_RE.test(p.name) ? 'Wrapped/staked derivative' : VER_RE.test(p.name) ? 'Versioned pool' : null;
  const isExcludedStructure = (p) => exclusionReason(p) !== null;

  function quantile(sorted, p) {
    if (!sorted.length) return 0;
    const i = clamp(p, 0, 1) * (sorted.length - 1), lo = Math.floor(i), hi = Math.ceil(i);
    return lo === hi ? sorted[lo] : sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
  }

  /** Robust Huber M-estimator of location scaled by MAD. */
  function huberLocation(vals, delta = 1.35) {
    if (!vals.length) return 0;
    let mu = quantile(sortNum(vals), 0.5);
    const thr = delta * Math.max(0.3, quantile(sortNum(vals.map((v) => Math.abs(v - mu))), 0.5) * 1.4826);
    for (let it = 0; it < 18; it++) {
      let sw = 0, swx = 0;
      for (const v of vals) { const d = Math.abs(v - mu), w = d <= thr ? 1 : thr / d; sw += w; swx += w * v; }
      if (sw > 0) mu = swx / sw;
    }
    return mu;
  }

  function solveLinear(A, b) {
    const k = b.length, aug = A.map((r, i) => [...r, b[i]]);
    for (let c = 0; c < k; c++) {
      let piv = c; for (let r = c + 1; r < k; r++) if (Math.abs(aug[r][c]) > Math.abs(aug[piv][c])) piv = r;
      [aug[c], aug[piv]] = [aug[piv], aug[c]];
      const d = Math.abs(aug[c][c]) < 1e-12 ? 1e-12 : aug[c][c];
      for (let j = c; j <= k; j++) aug[c][j] /= d;
      for (let r = 0; r < k; r++) if (r !== c) { const f = aug[r][c]; for (let j = c; j <= k; j++) aug[r][j] -= f * aug[c][j]; }
    }
    return aug.map((r) => r[k]);
  }

  function symRidge(A, b, ridge, beta) {
    for (let j = 0; j < b.length; j++) {
      for (let m = 0; m < j; m++) A[j][m] = A[m][j];
      if (j > 0) { A[j][j] += ridge; if (beta) b[j] -= ridge * beta[j]; }
    }
    return solveLinear(A, b);
  }

  function fitWeightedRidge(X, y, w, ridge = 1e-4) {
    const k = X[0].length, A = zeros(k), b = new Array(k).fill(0);
    for (let i = 0; i < X.length; i++) for (let j = 0; j < k; j++) { b[j] += w[i] * X[i][j] * y[i]; for (let m = j; m < k; m++) A[j][m] += w[i] * X[i][j] * X[i][m]; }
    return symRidge(A, b, ridge);
  }

  /** Huber-IRLS regression with MAD scale and L2 slope ridge. */
  function fitHuberIRLS(X, y, delta = 1.35, ridge = 1e-4, iters = 26) {
    const n = y.length, w = new Array(n).fill(1); let beta = fitWeightedRidge(X, y, w, ridge);
    for (let it = 0; it < iters; it++) {
      const res = y.map((yi, i) => yi - dot(X[i], beta)), thr = delta * Math.max(0.25, quantile(sortNum(res.map(Math.abs)), 0.5) * 1.4826);
      res.forEach((r, i) => { const d = Math.abs(r); w[i] = d <= thr ? 1 : thr / d; });
      beta = fitWeightedRidge(X, y, w, ridge);
    }
    return { beta, residuals: y.map((yi, i) => yi - dot(X[i], beta)) };
  }

  /** L2-regularized Logistic Regression via Newton-Raphson IRLS (Peer Tokenization Odds). */
  function fitLogisticIRLS(X, y, ridge = 2.0, iters = 26) {
    const n = y.length, k = X[0].length, beta = new Array(k).fill(0);
    for (let it = 0; it < iters; it++) {
      const H = zeros(k), g = new Array(k).fill(0);
      for (let i = 0; i < n; i++) {
        const p = sigmoid(dot(X[i], beta)), wi = Math.max(1e-6, p * (1 - p)), df = y[i] - p;
        for (let j = 0; j < k; j++) { g[j] += df * X[i][j]; for (let m = j; m < k; m++) H[j][m] += wi * X[i][j] * X[i][m]; }
      }
      const step = symRidge(H, g, ridge, beta);
      for (let j = 0; j < k; j++) beta[j] += step[j];
      if (Math.max(...step.map(Math.abs)) < 1e-7) break;
    }
    return beta;
  }

  function regMetrics(errs, acts, preds) {
    const abs = sortNum(errs.map(Math.abs)), n = Math.max(1, abs.length), mae = abs.reduce((s, v) => s + v, 0) / n, medae = quantile(abs, 0.5);
    let r2 = 0, rho = 0;
    if (acts && preds && acts.length > 1) {
      const m = acts.reduce((s, v) => s + v, 0) / acts.length;
      const sst = acts.reduce((s, v) => s + (v - m) ** 2, 0), sse = errs.reduce((s, v) => s + v * v, 0);
      r2 = rN(sst > 0 ? 1 - sse / sst : 0, 3);
      const rk = (a) => { const r = []; a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]).forEach((p, i) => { r[p[1]] = i + 1; }); return r; };
      const ra = rk(acts), rb = rk(preds), rm = (acts.length + 1) / 2;
      let num = 0, da = 0, db = 0;
      for (let i = 0; i < acts.length; i++) { num += (ra[i] - rm) * (rb[i] - rm); da += (ra[i] - rm) ** 2; db += (rb[i] - rm) ** 2; }
      rho = rN(num / Math.sqrt(da * db || 1), 3);
    }
    return { mae: rN(mae, 4), medae: rN(medae, 4), multMed: rN(Math.exp(medae), 2), r2, rho };
  }

  function detectSiblingTokens(protocols) {
    const live = new Map(), hits = new Map();
    for (const p of protocols) {
      if (isPreToken(p)) continue;
      const st = p.slug.split('-')[0] || '';
      if (st.length < 3 || STEM_STOP.has(st)) continue;
      const pr = live.get(st); if (!pr || (p.mcap_usd || 0) > (pr.mcap_usd || 0)) live.set(st, p);
    }
    for (const p of protocols) {
      if (!isPreToken(p)) continue;
      const m = live.get(p.slug.split('-')[0] || '');
      if (m && m.slug !== p.slug) hits.set(p.slug, { slug: m.slug, name: m.name, symbol: m.symbol, mcap_usd: m.mcap_usd });
    }
    return hits;
  }

  function fitValuationCore(tr, extraFn, useCatEB, tau = EB_TAU, minC = EB_MIN, ridge = 2.0) {
    const rowX = (r) => (extraFn ? [1, r.xTvl, ...extraFn(r)] : [1, r.xTvl]);
    const X = tr.map(rowX), y = tr.map((r) => r.y);
    const { beta } = fitHuberIRLS(X, y, 1.35, extraFn ? ridge : 1e-4, 24), catRes = new Map(), catOffsets = new Map();
    if (useCatEB) {
      tr.forEach((r, j) => { const a = catRes.get(r.cat) || []; a.push(y[j] - dot(X[j], beta)); catRes.set(r.cat, a); });
      for (const [cat, arr] of catRes.entries()) catOffsets.set(cat, { n: arr.length, logAdj: arr.length >= minC ? (arr.length / (arr.length + tau)) * huberLocation(arr, 1.35) : 0 });
    }
    return { beta, catOffsets, pred: (te) => dot(rowX(te), beta) + (useCatEB ? (catOffsets.get(te.cat)?.logAdj || 0) : 0) };
  }

  /** Fits Huber power-law + optional multi-chain slope + EB category offsets (Node + Browser). */
  function fitValuationFromComps(train, includeChains, tau = EB_TAU, minC = EB_MIN) {
    const f = fitValuationCore(train, includeChains ? (r) => [r.logChains] : null, true, tau, minC, 2.0);
    return { alpha: f.beta[0], betaTvl: f.beta[1], betaChains: includeChains ? f.beta[2] : 0, catOffsets: f.catOffsets };
  }

  /** Strict Leave-One-Out CV + nested 80% conformal coverage (executed in Node + Browser self-check). */
  function runValuationLOOCV(comps, extraFn, useCatEB, ridge = 2.0) {
    const preds = comps.map((c, i) => fitValuationCore(comps.filter((_, j) => j !== i), extraFn, useCatEB, EB_TAU, EB_MIN, ridge).pred(c));
    const acts = comps.map((c) => c.y), errs = acts.map((y, i) => y - preds[i]);
    const cov = errs.filter((e, i) => { const o = sortNum(errs.filter((_, j) => j !== i)); return e >= quantile(o, 0.1) && e <= quantile(o, 0.9); }).length;
    return { errors: errs, preds, metrics: regMetrics(errs, acts, preds), cov80: rN((cov / Math.max(1, errs.length)) * 100, 1) };
  }

  function fitOddsPriors(tr, catM = 5, chM = 6) {
    const base = tr.reduce((s, r) => s + r.yTok, 0) / Math.max(1, tr.length), catC = new Map(), chC = new Map();
    const lg = (p) => Math.log(p / (1 - p)), rate = (m, k, pri) => { const [s, n] = m.get(k) || [0, 0]; return clamp((s + pri * base) / (n + pri), 0.02, 0.98); };
    for (const r of tr) {
      const c = catC.get(r.cat) || [0, 0]; c[0] += r.yTok; c[1]++; catC.set(r.cat, c);
      for (const ch of r.chains) { const x = chC.get(ch) || [0, 0]; x[0] += r.yTok; x[1]++; chC.set(ch, x); }
    }
    const catRate = (c) => rate(catC, c, catM);
    const chainLogit = (chs) => (!chs || !chs.length) ? lg(clamp(base, 0.02, 0.98)) : chs.reduce((s, c) => s + lg(rate(chC, c, chM)), 0) / chs.length;
    return { base, catRate, catLogit: (c) => lg(catRate(c)), chainLogit };
  }

  function fitPredictOdds(tr, te, featFn) {
    const pr = fitOddsPriors(tr), mk = (r) => featFn(r, pr.catLogit(r.cat), pr.chainLogit(r.chains));
    const beta = fitLogisticIRLS(tr.map(mk), tr.map((r) => r.yTok), 2.0, 24);
    return te.map((r) => sigmoid(dot(mk(r), beta)));
  }

  function selectExecutionChain(chains) {
    const ch = chains?.length ? (PREF_CH.find((c) => chains.includes(c)) || chains.find((c) => ULTRA_CH.has(c)) || chains.find((c) => c !== 'Ethereum' && c !== 'Bitcoin') || chains[0]) : 'primary';
    const [tier, setupGas, wkGas, claimGas, note] = ULTRA_CH.has(ch) ? ['ultra-low', 0.05, 0.02, 0.05, `<$0.05 ${ch}`]
      : ch === 'Bitcoin' ? ['btc', 3.5, 1.8, 3.5, '~$3.50 BTC']
      : ch === 'Ethereum' ? ['l1', 14, 6, 6, '~$14 L1'] : ['l2', 0.45, 0.2, 0.5, `~$0.45 ${ch}`];
    return { chain: ch, tier, setupGas, wkGas, claimGas, note };
  }

  const chainAsset = (ch) => /^(Bitcoin|BSquared|RSK|CORE|Stacks)$/.test(ch) ? 'BTC' : ({ Bittensor: 'TAO', Solana: 'USDC/SOL', Algorand: 'USDC/ALGO', Tron: 'USDT/TRX', Sui: 'USDC/SUI', Aptos: 'USDC/APT', TON: 'USDT/TON', Ripple: 'XRP/RLUSD', XRPL: 'XRP/RLUSD', Stellar: 'USDC/XLM' }[ch] || 'USDC/ETH');
  const fmtUsd = (n) => n >= 999_500_000 ? `$${(n / 1e9).toFixed(2)}B` : n >= 999_500 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n).toLocaleString('en-US')}`;

  /** Pro-rata farm economics & market-relative -15% outflow risk gate. */
  function computeFarmEconomics(p, capitalUsd = 2500, airdropShare = 0.10) {
    const g = selectExecutionChain(p.chains), age = p.age_days, hold = age === null ? 45 : age < 120 ? 75 : age < 300 ? 60 : age < 600 ? 45 : 30;
    const wks = Math.max(4, Math.round(hold / 7)), cap = Math.max(100, Number(capitalUsd) || 2500), wkGas = g.tier === 'l1' || g.tier === 'btc' ? g.wkGas * 0.5 : g.wkGas;
    const gas_usd = rN(g.setupGas * 2 + wkGas * wks + g.claimGas, 2), cat = (p.category || '').toLowerCase();
    const fee_usd = rN(cap * (cat.includes('prediction') ? 0.0025 : /dex|liquidity/.test(cat) ? 0.002 : /derivative|perp/.test(cat) ? 0.001 : 0.0005), 2);
    const opp_usd = rN(cap * (/rwa|yield|curator|allocator|lend|basis|staking/.test(cat) ? 0.015 : 0.04) * (hold / 365), 2);
    const total_cost_usd = rN(gas_usd + fee_usd + opp_usd, 2), total_hrs = rN((20 + wks * 6 + 15) / 60, 2);
    const val = p.eff_val ?? p.implied_value_usd, share = cap / Math.max(cap, p.tvl_usd);
    const gross_ev_usd = rN(val * airdropShare * share, 2), net_ev_usd = rN(gross_ev_usd - total_cost_usd, 2), net_per_hr = rN(net_ev_usd / Math.max(0.25, total_hrs), 2);
    const be_airdrop_pct = val * share > 0 ? rN((total_cost_usd / (val * share)) * 100, 1) : 999, outflow = p.change_7d !== null && p.change_7d <= OUTFLOW_GATE;
    const [verdict, vCode] = p.sibling_token ? ['CHECK SIBLING', 'sibling'] : outflow ? ['WAIT · OUTFLOW', 'wait'] : (net_ev_usd >= 10 && net_per_hr >= 10) ? ['FARM', 'farm'] : net_ev_usd > 0 ? ['WATCH', 'watch'] : ['DILUTED', 'diluted'];
    return { chain: g.chain, tier: g.tier, gasNote: g.note, capital_usd: cap, airdrop_pct: Math.round(airdropShare * 100), hold_days: hold, weeks: wks, pool_share_bps: rN(share * 10000, 4), gas_usd, fee_usd, opp_usd, total_cost_usd, total_hrs, gross_ev_usd, net_ev_usd, net_per_hr, be_airdrop_pct, outflow, verdict, vCode, wkGas };
  }

  const CAT_TPL = [
    [/curator|allocator/, 'Vault Deposit', 'Deposit in deepest curated vault', 'fee', '15m', 'Underlying bad debt & curator fee drag'],
    [/dex|liquidity/, 'Core Liquidity', 'Seed correlated LP + 2 organic swaps', 'swap', '20m', 'Impermanent loss; prefer correlated pairs'],
    [/lend|cdp|collateral/, 'Supply & Borrow', 'Supply collateral (<=25% LTV opt)', 'spread', '15m', 'Keep health factor > 2.2 on borrows'],
    [/derivative|perp|basis/, 'Hedged Margin', 'Post margin; <=2x funding-neutral', 'fees', '20m', 'Funding flips; cap leverage <=2x'],
    [/rwa/, 'RWA Subscribe', 'Subscribe yield asset (KYC if gated)', 'gas', '20m', 'T+1..T+5 settlement lag & KYC gate'],
    [/prediction/, 'Maker Orders', 'Place 3–5 balanced limit orders', 'spread', '20m', 'Binary outcome risk; hedge markets'],
  ];

  function buildStructuredFarmPlan(p, capitalUsd = 2500, airdropShare = 0.10) {
    const e = computeFarmEconomics(p, capitalUsd, airdropShare), asset = chainAsset(e.chain), cat = (p.category || '').toLowerCase();
    const perm = e.chain === 'Solana' ? 'SPL delegates' : e.chain === 'Algorand' ? 'ASA opt-ins' : NON_EVM.has(e.chain) ? `${e.chain} perms` : 'ERC-20 approvals';
    const sh = e.pool_share_bps < 0.001 ? `${(e.pool_share_bps * 1000).toFixed(2)} ppb` : `${e.pool_share_bps.toFixed(3)} bps`, sg = e.net_ev_usd >= 0 ? '+' : '';
    const mk = (phase, brief, action, cost, time, risk) => ({ phase, brief, action, cost, time, risk }), C = `$${e.capital_usd}`;
    const s1 = p.sibling_token ? mk('Sibling Audit', `Verify vs ${p.sibling_token.symbol || 'sibling'}`, `Verify ${p.name} docs: live sibling ${p.sibling_token.name} (${p.sibling_token.symbol || p.sibling_token.slug}) trades; confirm new TGE.`, '$0 gate', '10m', 'Sibling token may absorb points')
      : e.outflow ? mk('Outflow Gate', `Hold (${p.change_7d.toFixed(1)}% flight)`, `WAIT on ${C}: 7d TVL fell ${p.change_7d.toFixed(1)}% (<=${OUTFLOW_GATE}% rule); require 7 stable days.`, '$0 hold', '10m', 'Active TVL flight risks liquidity crunch')
      : mk('Fund Wallet', `Isolated ${e.chain} (${C})`, `Fund isolated ${e.chain} wallet with ${C} ${asset} + $${Math.max(5, Math.ceil(e.gas_usd * 2))} gas.`, e.gasNote, '10m', 'Sybil filters flag recycled clusters');
    const m = CAT_TPL.find(([re]) => re.test(cat));
    const s2 = m ? mk(m[1], m[2], `${m[2]} on ${p.name} (${e.chain}, ${C} ${asset}, ${sh} of ${fmtUsd(p.tvl_usd)} TVL).`, m[3] === 'gas' ? `${C} + ${e.gasNote}` : `${C} + $${e.fee_usd.toFixed(2)} ${m[3]}`, m[4], m[5])
      : mk('Core Deposit', `Deposit ${C} ${asset}`, `Deposit ${C} ${asset} in ${p.name} (${e.chain}, ${sh} of ${fmtUsd(p.tvl_usd)} TVL).`, `${C} + ${e.gasNote}`, '15m', 'Smart-contract & withdrawal risk');
    const slow = e.tier === 'l1' || e.tier === 'btc', nW = Math.min(8, e.weeks);
    return { econ: e, steps: [
      s1, s2,
      mk('Weekly Cadence', slow ? '1 off-peak tx / 2 wks' : `1 tx/wk × ${nW} wks`, slow ? `Batch 1 ${p.name} tx biweekly off-peak UTC.` : `Run 1 weekly tx on ${p.name} (${e.chain}) for ${nW} weeks.`, `~$${e.wkGas.toFixed(2)}/w ($${e.gas_usd.toFixed(2)})`, `${e.total_hrs.toFixed(1)}h`, 'Single-tx wallets miss epoch tiers'),
      mk('Snapshot Hold', `Hold >=${e.hold_days}d (-15% stop)`, `Hold ${C} >=${e.hold_days}d (opp $${e.opp_usd.toFixed(2)}) with -15% 7d TVL stop-loss.`, `$${e.opp_usd.toFixed(2)} opp`, `${e.hold_days}d`, 'Early exit forfeits points'),
      mk('EV & Claim Gate', `Net ${sg}$${e.net_ev_usd.toFixed(1)} (BE ${e.be_airdrop_pct}%)`, `EV (${e.airdrop_pct}%) = $${e.gross_ev_usd.toFixed(2)} vs $${e.total_cost_usd.toFixed(2)} (${sg}$${e.net_ev_usd.toFixed(2)}, ${sg}$${e.net_per_hr.toFixed(1)}/h).`, `$${e.total_cost_usd.toFixed(2)} cost`, '10m', 'Simulate claim on official domain'),
      mk('Log & Revoke', `Log txs; revoke ${perm}`, `Log tx hashes, ${C} principal & $${e.gas_usd.toFixed(2)} gas; revoke unused ${perm}.`, e.gasNote, '10m', `Unused ${perm} expose dormant wallets`),
    ] };
  }

  /** Live browser rescoring (re-fits Huber-EB via fitValuationFromComps when sliders change). */
  function rescoreRows(rows, fit, sb, liveComps) {
    const isDef = Math.abs(sb.beta - fit.tvl_elasticity) < 1e-4 && Math.abs(sb.tau - fit.eb_tau) < 1e-4 && Math.abs(sb.growthTilt) < 1e-4 && Math.abs(sb.ageTilt) < 1e-4;
    const refit = (!isDef && liveComps) ? fitValuationFromComps(liveComps, fit.chains_kept, sb.tau, fit.eb_min_comps) : null;
    const out = rows.map((r) => {
      let c = r.cond_value_usd, v = r.implied_value_usd, lo = r.low_80_usd, hi = r.high_80_usd;
      if (!isDef) {
        const lC = (refit ? refit.alpha : fit.intercept_at_100m) + sb.beta * Math.log(Math.max(1, r.tvl_usd) / 1e8)
          + (fit.chains_kept ? (refit ? refit.betaChains : fit.chains_slope) * Math.log(Math.max(1, r.chains.length)) : 0)
          + (refit ? (refit.catOffsets.get(r.category)?.logAdj || 0) : 0)
          + sb.growthTilt * (clamp(r.change_7d || 0, -60, 120) / 100) + (r.age_days !== null ? sb.ageTilt * Math.log(Math.max(14, r.age_days) / 365) : 0);
        c = Math.max(1, Math.round(Math.exp(lC))); v = Math.max(1, Math.round(c * r.peer_odds));
        lo = Math.max(1, Math.round(Math.exp(lC + fit.conformal_q10_log) * r.peer_odds)); hi = Math.max(v, Math.round(Math.exp(lC + fit.conformal_q90_log) * r.peer_odds));
      }
      const x = { ...r, eff_cond: c, eff_val: v, eff_low: lo, eff_high: hi }; x.econ = computeFarmEconomics(x, sb.capital, sb.airdropPct / 100); return x;
    });
    if (isDef) out.forEach((r) => { r.eff_rank = r.rank; }); else { out.sort((a, b) => b.eff_val - a.eff_val || a.slug.localeCompare(b.slug)); out.forEach((r, i) => { r.eff_rank = i + 1; }); }
    return out;
  }

  const api = { EB_TAU, EB_MIN, OUTFLOW_GATE, clamp, rN, dot, sigmoid, quantile, isPreToken, exclusionReason, isExcludedStructure, huberLocation, fitHuberIRLS, fitLogisticIRLS, regMetrics, detectSiblingTokens, fitValuationCore, fitValuationFromComps, runValuationLOOCV, fitOddsPriors, fitPredictOdds, selectExecutionChain, computeFarmEconomics, buildStructuredFarmPlan, rescoreRows };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof globalThis !== 'undefined') globalThis.RADAR_MODEL = api;
})();
