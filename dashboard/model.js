// Token Launch Radar — Shared Econometric & Farm-Plan Engine (Node 22 + Browser UMD).
// Loaded by main.ts (to score /input/snapshot.json into board.json & data.js) and by
// dashboard/index.html (to generate live farm plans and run the interactive model sandbox).
// Zero network, zero external dependencies, zero hardcoded protocol names.

(function defineRadarModel() {
  const DAY_MS = 86_400_000, EB_TAU = 12, EB_MIN = 2, SEEDS = [101, 202, 303, 404, 505];
  const VER_RE = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
  const WRAP_RE = /\b(wrapped|staked|staking)\b/i;
  const CEX_RE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
  const EX_CATS = new Set(['Bridge', 'Canonical Bridge', 'Cross Chain Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
  const STEM_STOP = new Set('protocol finance network defi dao swap dex exchange capital markets labs chain vault vaults pool pools yield credit liquid staking bridge perps spot prime core lending asset management fund usd usdc eth btc sol the open onchain global digital crypto money cash pay trade trading pro v2 v3 v4 bit one app web hub net'.split(' '));
  const PREF_CHAINS = 'Arbitrum|Base|Optimism|Solana|Hyperliquid L1|Hyperliquid|Polygon|Binance|BSC|Sui|Aptos|Avalanche|Linea|Scroll|Sonic|Berachain|Mantle|ZKSync Era'.split('|');
  const ULTRA_LOW = new Set('Solana|Sui|Aptos|Hyperliquid|Hyperliquid L1|TON|Tron|Sei|Near|Starknet|Stellar|Cardano|Algorand|XRPL|Ripple|Movement|Plasma'.split('|'));
  const L2_CHAINS = new Set('Arbitrum|Base|Optimism|Polygon|BSC|Binance|Avalanche|Linea|Scroll|Sonic|Berachain|Blast|Mode|Mantle|ZKSync Era|Unichain|Ink|Katana|Plume|Plume Mainnet|Gnosis|Celo|Bob|BOB|Corn|Monad|Abstract|Story|Soneium|Taiko|Fraxtal'.split('|'));
  const NON_EVM = new Set('Solana|Sui|Aptos|TON|Tron|Near|Starknet|Stellar|Cardano|Algorand|XRPL|Ripple|Bitcoin|Movement|Bittensor'.split('|'));

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const rN = (v, d = 4) => { const f = 10 ** d; return Math.round(v * f) / f; };
  const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
  const sigmoid = (z) => 1 / (1 + Math.exp(-clamp(z, -30, 30)));
  const isPreToken = (p) => p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
  const isExcludedStructure = (p) => (p.category !== null && EX_CATS.has(p.category)) || VER_RE.test(p.name) || WRAP_RE.test(p.name) || CEX_RE.test(p.name);

  function quantile(sorted, p) {
    if (!sorted.length) return 0;
    const idx = clamp(p, 0, 1) * (sorted.length - 1), lo = Math.floor(idx), hi = Math.ceil(idx);
    return lo === hi ? sorted[lo] : sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
  }

  /** Deterministic FNV-1a hash noise in [-1, 1] for out-of-sample placebo controls. */
  function placeboNoise(key, seed) {
    let h = (2166136261 ^ seed) >>> 0;
    for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return (h / 4294967295 - 0.5) * 2;
  }

  /** Robust Huber M-estimator of location scaled by MAD. */
  function huberLocation(vals, delta = 1.35) {
    if (!vals.length) return 0;
    const s = [...vals].sort((a, b) => a - b);
    let mu = quantile(s, 0.5);
    const thr = delta * Math.max(0.3, quantile(s.map((v) => Math.abs(v - mu)).sort((a, b) => a - b), 0.5) * 1.4826);
    for (let it = 0; it < 18; it++) {
      let sw = 0, swx = 0;
      for (const v of vals) { const d = Math.abs(v - mu), w = d <= thr ? 1 : thr / d; sw += w; swx += w * v; }
      if (sw > 0) mu = swx / sw;
    }
    return mu;
  }

  function solveLinear(A, b) {
    const k = b.length, aug = A.map((row, i) => [...row, b[i]]);
    for (let c = 0; c < k; c++) {
      let piv = c;
      for (let r = c + 1; r < k; r++) if (Math.abs(aug[r][c]) > Math.abs(aug[piv][c])) piv = r;
      [aug[c], aug[piv]] = [aug[piv], aug[c]];
      const d = Math.abs(aug[c][c]) < 1e-12 ? 1e-12 : aug[c][c];
      for (let j = c; j <= k; j++) aug[c][j] /= d;
      for (let r = 0; r < k; r++) if (r !== c) { const f = aug[r][c]; for (let j = c; j <= k; j++) aug[r][j] -= f * aug[c][j]; }
    }
    return aug.map((row) => row[k]);
  }

  function fitWeightedRidge(X, y, w, ridge = 1e-4) {
    const k = X[0].length, A = Array.from({ length: k }, () => new Array(k).fill(0)), b = new Array(k).fill(0);
    for (let i = 0; i < X.length; i++) {
      const wi = w[i], xi = X[i], yi = y[i];
      for (let j = 0; j < k; j++) { b[j] += wi * xi[j] * yi; for (let m = j; m < k; m++) A[j][m] += wi * xi[j] * xi[m]; }
    }
    for (let j = 0; j < k; j++) { for (let m = 0; m < j; m++) A[j][m] = A[m][j]; if (j > 0) A[j][j] += ridge; }
    return solveLinear(A, b);
  }

  /** Huber-IRLS multivariate regression with MAD residual scale and L2 slope ridge. */
  function fitHuberIRLS(X, y, delta = 1.35, ridge = 1e-4, iters = 26) {
    const n = y.length, w = new Array(n).fill(1);
    let beta = fitWeightedRidge(X, y, w, ridge);
    for (let it = 0; it < iters; it++) {
      const res = y.map((yi, i) => yi - dot(X[i], beta));
      const thr = delta * Math.max(0.25, quantile(res.map(Math.abs).sort((a, b) => a - b), 0.5) * 1.4826);
      for (let i = 0; i < n; i++) { const d = Math.abs(res[i]); w[i] = d <= thr ? 1 : thr / d; }
      beta = fitWeightedRidge(X, y, w, ridge);
    }
    return { beta, residuals: y.map((yi, i) => yi - dot(X[i], beta)) };
  }

  /** L2-regularized Logistic Regression via Newton-Raphson IRLS. */
  function fitLogisticIRLS(X, y, ridge = 2.0, iters = 24) {
    const n = y.length, k = X[0].length, beta = new Array(k).fill(0);
    for (let it = 0; it < iters; it++) {
      const H = Array.from({ length: k }, () => new Array(k).fill(0)), g = new Array(k).fill(0);
      for (let i = 0; i < n; i++) {
        const xi = X[i], p = sigmoid(dot(xi, beta)), wi = Math.max(1e-6, p * (1 - p)), df = y[i] - p;
        for (let j = 0; j < k; j++) { g[j] += df * xi[j]; for (let m = j; m < k; m++) H[j][m] += wi * xi[j] * xi[m]; }
      }
      for (let j = 0; j < k; j++) { for (let m = 0; m < j; m++) H[j][m] = H[m][j]; if (j > 0) { H[j][j] += ridge; g[j] -= ridge * beta[j]; } }
      const step = solveLinear(H, g);
      let mx = 0;
      for (let j = 0; j < k; j++) { beta[j] += step[j]; mx = Math.max(mx, Math.abs(step[j])); }
      if (mx < 1e-7) break;
    }
    return beta;
  }

  function regMetrics(errs) {
    const abs = errs.map(Math.abs).sort((a, b) => a - b);
    const mae = abs.reduce((s, v) => s + v, 0) / Math.max(1, abs.length), medae = quantile(abs, 0.5);
    return { mae: rN(mae, 4), medae: rN(medae, 4), multMed: rN(Math.exp(medae), 2) };
  }

  function clsMetrics(y, probs) {
    let brier = 0, ll = 0, conc = 0, pairs = 0;
    for (let i = 0; i < y.length; i++) {
      const yi = y[i], p = clamp(probs[i], 1e-6, 1 - 1e-6);
      brier += (yi - p) ** 2; ll -= yi * Math.log(p) + (1 - yi) * Math.log(1 - p);
      if (yi === 1) for (let j = 0; j < y.length; j++) if (y[j] === 0) { pairs++; conc += probs[i] > probs[j] ? 1 : probs[i] === probs[j] ? 0.5 : 0; }
    }
    return { brier: rN(brier / Math.max(1, y.length), 4), logLoss: rN(ll / Math.max(1, y.length), 4), auc: rN(pairs ? conc / pairs : 0.5, 4) };
  }

  function ageDays(asOf, listedAt) {
    if (!listedAt) return null;
    const a = Date.parse(`${asOf}T00:00:00Z`), b = Date.parse(`${listedAt}T00:00:00Z`);
    return Number.isFinite(a) && Number.isFinite(b) ? Math.max(0, Math.floor((a - b) / DAY_MS)) : null;
  }

  /** Flags pre-token rows whose slug stem matches a live-token sibling in snapshot.json. */
  function detectSiblingTokens(protocols) {
    const stemLive = new Map(), hits = new Map();
    for (const p of protocols) {
      if (isPreToken(p)) continue;
      const stem = p.slug.split('-')[0] || '';
      if (stem.length < 3 || STEM_STOP.has(stem)) continue;
      const prev = stemLive.get(stem);
      if (!prev || (p.mcap_usd || 0) > (prev.mcap_usd || 0)) stemLive.set(stem, p);
    }
    for (const p of protocols) {
      if (!isPreToken(p)) continue;
      const m = stemLive.get(p.slug.split('-')[0] || '');
      if (m && m.slug !== p.slug) hits.set(p.slug, { slug: m.slug, name: m.name, symbol: m.symbol, mcap_usd: m.mcap_usd });
    }
    return hits;
  }

  /** Fits Huber power-law + optional multi-chain slope + Empirical-Bayes category offsets. */
  function fitValuationFromComps(train, includeChains, tau = EB_TAU, minC = EB_MIN) {
    const X = train.map((r) => (includeChains ? [1, r.xTvl, r.logChains] : [1, r.xTvl]));
    const { beta } = fitHuberIRLS(X, train.map((r) => r.y), 1.35, includeChains ? 2.0 : 1e-4, 26);
    const alpha = beta[0], betaTvl = beta[1], betaChains = includeChains ? beta[2] : 0, catRes = new Map(), catOffsets = new Map();
    for (const r of train) {
      const resid = r.y - (alpha + betaTvl * r.xTvl + betaChains * r.logChains);
      const a = catRes.get(r.cat); if (a) a.push(resid); else catRes.set(r.cat, [resid]);
    }
    for (const [cat, arr] of catRes.entries()) catOffsets.set(cat, { n: arr.length, logAdj: arr.length >= minC ? (arr.length / (arr.length + tau)) * huberLocation(arr, 1.35) : 0 });
    return { alpha, betaTvl, betaChains, catOffsets };
  }

  /** Strict leave-one-out cross-validation for conditional valuation with nested EB category offsets. */
  function runValuationLOOCV(comps, extraFn, useCatEB, ridge = 2.0) {
    const errs = [];
    for (let i = 0; i < comps.length; i++) {
      const tr = comps.filter((_, j) => j !== i), te = comps[i];
      const Xtr = tr.map((r) => (extraFn ? [1, r.xTvl, ...extraFn(r)] : [1, r.xTvl])), ytr = tr.map((r) => r.y);
      const { beta } = fitHuberIRLS(Xtr, ytr, 1.35, extraFn ? ridge : 1e-4, 24);
      let pred = dot(extraFn ? [1, te.xTvl, ...extraFn(te)] : [1, te.xTvl], beta);
      if (useCatEB) {
        const cr = [];
        for (let j = 0; j < tr.length; j++) if (tr[j].cat === te.cat) cr.push(ytr[j] - dot(Xtr[j], beta));
        if (cr.length >= EB_MIN) pred += (cr.length / (cr.length + EB_TAU)) * huberLocation(cr, 1.35);
      }
      errs.push(te.y - pred);
    }
    return { errors: errs, metrics: regMetrics(errs) };
  }

  /** Strict 10-fold cross-validation for L2-logistic peer tokenization odds (nested category prior). */
  function evalOdds10Fold(rows, featFn, priorM = 6) {
    const K = 10, probs = new Array(rows.length).fill(0.5);
    for (let f = 0; f < K; f++) {
      const tr = [], teIdx = [];
      for (let i = 0; i < rows.length; i++) (i % K === f ? teIdx.push(i) : tr.push(rows[i]));
      const base = tr.reduce((s, r) => s + r.yTok, 0) / Math.max(1, tr.length), cnt = new Map();
      for (const r of tr) { const c = cnt.get(r.cat) || [0, 0]; c[0] += r.yTok; c[1] += 1; cnt.set(r.cat, c); }
      const cLogit = (cat) => { const [s, n] = cnt.get(cat) || [0, 0]; const p = clamp((s + priorM * base) / (n + priorM), 0.02, 0.98); return Math.log(p / (1 - p)); };
      const beta = fitLogisticIRLS(tr.map((r) => featFn(r, cLogit(r.cat))), tr.map((r) => r.yTok), 2.0, 22);
      for (const idx of teIdx) probs[idx] = sigmoid(dot(featFn(rows[idx], cLogit(rows[idx].cat)), beta));
    }
    return { probs, metrics: clsMetrics(rows.map((r) => r.yTok), probs) };
  }

  /** Selects the deepest low-friction chain from the protocol's listed chains. */
  function selectExecutionChain(chains) {
    if (!chains || !chains.length) return { chain: 'primary chain', tier: 'l2', setupGas: 1.5, wkGas: 0.4, note: '~$1.50 setup gas' };
    const ch = PREF_CHAINS.find((c) => chains.includes(c)) || chains.find((c) => ULTRA_LOW.has(c)) || chains.find((c) => L2_CHAINS.has(c)) || chains[0];
    if (ULTRA_LOW.has(ch)) return { chain: ch, tier: 'ultra-low', setupGas: 0.05, wkGas: 0.02, note: `<$0.05 gas on ${ch}` };
    if (L2_CHAINS.has(ch)) return { chain: ch, tier: 'l2', setupGas: 0.45, wkGas: 0.2, note: `~$0.45 gas on ${ch}` };
    if (ch === 'Ethereum') return { chain: 'Ethereum', tier: 'l1', setupGas: 14, wkGas: 6, note: '~$10–$18 L1 gas off-peak UTC' };
    return { chain: ch, tier: 'l2', setupGas: 1.2, wkGas: 0.5, note: `~$1.20 gas on ${ch}` };
  }

  function fmtShortUsd(n) {
    return n >= 999_500_000 ? `$${(n / 1e9).toFixed(2)}B` : n >= 999_500 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n).toLocaleString('en-US')}`;
  }

  /** Generates 6 concrete chain-, category-, TVL-, age-, and sibling-calibrated farm steps. */
  function buildStructuredFarmPlan(p) {
    const g = selectExecutionChain(p.chains);
    let cap = p.tvl_usd >= 1e9 ? 1000 : p.tvl_usd >= 250e6 ? 600 : p.tvl_usd >= 50e6 ? 400 : p.tvl_usd >= 15e6 ? 250 : 150;
    if (p.peer_odds < 0.3) cap = Math.max(100, Math.round((cap * 0.65) / 50) * 50);
    const age = p.age_days, hold = age === null ? 45 : age < 120 ? 75 : age < 300 ? 60 : age < 600 ? 45 : 30;
    const wks = Math.max(4, Math.round(hold / 7)), wkG = g.tier === 'l1' ? g.wkGas * 0.5 : g.wkGas;
    const totalGas = rN(g.setupGas * 2 + wkG * wks, 2);
    const asset = g.chain === 'Solana' ? 'USDC or SOL' : g.chain === 'Sui' ? 'USDC or SUI' : g.chain === 'Aptos' ? 'USDC or APT' : g.chain === 'TON' ? 'USDT or TON' : 'USDC or ETH';
    const perm = g.chain === 'Solana' ? 'SPL token delegate authorities' : NON_EVM.has(g.chain) ? `${g.chain} wallet permissions` : 'ERC-20 token approvals';
    const bps = (cap / Math.max(1, p.tvl_usd)) * 10000, share = bps < 0.001 ? `${(bps * 1000).toFixed(2)} ppb` : `${bps.toFixed(4)} bps`;
    const cat = (p.category || '').toLowerCase();

    const mk = (phase, action, cost, time, risk) => ({ phase, action, cost, time, risk });
    const core = cat.includes('risk curator') || cat.includes('allocator')
      ? mk('Deploy Principal', `Deposit $${cap} ${asset} into ${p.name}'s deepest curated vault on ${g.chain} (${share} of ${fmtShortUsd(p.tvl_usd)} TVL) and hold receipt tokens.`, `$${cap} principal + ${g.note}`, '15 min setup', 'Underlying lending bad debt & curator fee drag')
      : cat.includes('dex') || cat.includes('liquidity')
      ? mk('Provide Liquidity', `Seed $${cap} into a correlated stable/blue-chip LP pair on ${p.name} (${g.chain}) and execute 2 organic swaps to log both LP and trader volume.`, `$${cap} principal + ~0.15% swap fee + ${g.note}`, '20 min setup', 'Impermanent loss if range drifts; stick to correlated pairs')
      : cat.includes('lend') || cat.includes('cdp')
      ? mk('Supply & Light Borrow', `Supply $${cap} USDC or blue-chip collateral on ${p.name} (${g.chain}) and borrow <=25% LTV only if points weight borrow demand.`, `$${cap} principal + ~1–3% spread + ${g.note}`, '15 min setup', 'Keep health factor > 2.2 to avoid liquidation')
      : cat.includes('derivative') || cat.includes('perpetual') || cat.includes('basis')
      ? mk('Delta-Neutral Margin', `Deposit $${cap} USDC margin into ${p.name} (${g.chain}) and run a <=2x hedged or funding-neutral trade to build volume epochs.`, `$${cap} margin + ~0.06% fees + ${g.note}`, '20 min setup', 'Funding flips & liquidation; cap leverage <=2x')
      : cat.includes('rwa')
      ? mk('Mint Yield Asset', `Subscribe $${cap} into ${p.name}'s tokenized yield instrument on ${g.chain} (complete KYC if required) and hold in self-custody.`, `$${cap} yield-bearing + ${g.note}`, '20–30 min setup', 'Redemption settlement lag (T+1 to T+5) & KYC gating')
      : cat.includes('prediction')
      ? mk('Active Market Orders', `Fund $${cap} USDC on ${p.name} (${g.chain}) and place 3–5 liquid limit orders across distinct resolving events for authentic maker volume.`, `$${cap} capital + ~0.5–1% spread + ${g.note}`, '20 min setup', 'Outcome loss; diversify across balanced liquid markets')
      : mk('Core Onchain Position', `Deposit $${cap} ${asset} into ${p.name}'s core contract on ${g.chain} (${share} of ${fmtShortUsd(p.tvl_usd)} TVL) and keep receipt tokens in wallet.`, `$${cap} principal + ${g.note}`, '15 min setup', 'Smart-contract & withdrawal queue risk; cap single-protocol size');

    const out7 = p.change_7d !== null && p.change_7d < -10;
    return {
      chain: g.chain, capital_usd: cap, hold_days: hold, est_total_gas_usd: totalGas,
      steps: [
        p.sibling_token
          ? mk('Sibling-Token Check', `Verify ${p.name}'s docs before depositing: snapshot carries live sibling ${p.sibling_token.name} (${p.sibling_token.symbol || p.sibling_token.slug}); confirm whether points earn a new token or existing rewards.`, '$0 research check', '10 min pre-deposit', 'Opportunity cost if no separate token launches')
          : mk('Isolate & Fund Wallet', `Fund a dedicated farming wallet with $${cap} plus $${Math.max(5, Math.ceil(totalGas * 2))} gas on ${g.chain}; avoid transfers linking sibling farming addresses.`, `${g.note} to fund`, '10 min one-time', 'Sybil cluster filters flag recycled funding addresses'),
        core,
        mk('Weekly Cadence', g.tier === 'l1' ? `Batch one qualifying ${p.name} action every 2 weeks during off-peak UTC gas (<15 gwei) — top up $25, harvest, or signal.` : `Complete one organic weekly interaction on ${p.name} (${g.chain}) — swap, compound, or add $20 — across ${Math.min(8, wks)} calendar weeks.`, `~$${wkG.toFixed(2)}/wk (~$${totalGas.toFixed(2)} over ${hold}d)`, '5–10 min weekly', 'Single-tx wallets often miss active-epoch tiers'),
        mk('Multi-Snapshot Hold', `Hold the $${cap} position continuously for >=${hold} days${out7 ? ` while monitoring 7d TVL outflow (${p.change_7d.toFixed(1)}%)` : ''} to clear multiple unannounced snapshots.`, `$${cap} liquid principal`, `${hold} days elapsed`, out7 ? 'Recent TVL contraction; set a 15% TVL-drop exit trigger' : 'Early full exit before snapshot forfeits time-weighted points'),
        mk('Verify & Claim', `Track ${p.name}'s verified docs and onchain releases for TGE or season close; simulate any claim call first and never sign blind approvals.`, '$0 watch; ~$0.50–$6 TGE gas', '10 min at TGE', 'Phishing claim drainers; verify official contract address'),
        mk('Log & Unwind', `Log tx hashes, entry date, principal ($${cap}), and gas ($${totalGas.toFixed(2)}) in a farm ledger; revoke unused ${perm} on ${g.chain} after exit.`, `${g.note} to exit & revoke`, '10 min at exit', `Residual unlimited ${perm} expose dormant wallets`),
      ],
    };
  }

  /** Live browser rescoring when sandbox sliders deviate from fitted parameters. */
  function rescoreRows(rows, fit, sb) {
    const isDef = Math.abs(sb.beta - fit.tvl_elasticity) < 1e-4 && Math.abs(sb.tau - fit.eb_tau) < 1e-4 && Math.abs(sb.growthTilt) < 1e-4 && Math.abs(sb.ageTilt) < 1e-4;
    if (isDef) return rows.map((r) => ({ ...r, eff_rank: r.rank, eff_val: r.implied_value_usd, eff_low: r.low_80_usd, eff_high: r.high_80_usd, eff_ev: r.odds_weighted_usd }));
    const out = rows.map((r) => {
      const baseLog = fit.intercept_at_100m + sb.beta * Math.log(Math.max(1, r.tvl_usd) / 1e8);
      const chLog = fit.chains_kept ? fit.chains_slope * Math.log(Math.max(1, r.chains.length)) : 0;
      const ci = fit.category_offsets[r.category];
      const catLog = ci && ci.n >= fit.eb_min_comps ? (ci.log_adj * ((ci.n + fit.eb_tau) / ci.n)) * (ci.n / (ci.n + sb.tau)) : 0;
      const logV = baseLog + chLog + catLog + sb.growthTilt * (clamp(r.change_7d || 0, -60, 120) / 100) + (r.age_days !== null ? sb.ageTilt * Math.log(Math.max(14, r.age_days) / 365) : 0);
      const val = Math.max(1, Math.round(Math.exp(logV)));
      return { ...r, eff_val: val, eff_low: Math.max(1, Math.round(Math.exp(logV + fit.conformal_q10_log))), eff_high: Math.max(val, Math.round(Math.exp(logV + fit.conformal_q90_log))), eff_ev: Math.max(1, Math.round(val * r.peer_odds)) };
    });
    out.sort((a, b) => b.eff_val - a.eff_val || a.slug.localeCompare(b.slug));
    out.forEach((r, i) => { r.eff_rank = i + 1; });
    return out;
  }

  const api = {
    EB_TAU, EB_MIN, SEEDS, clamp, rN, dot, sigmoid, quantile, ageDays, isPreToken, isExcludedStructure,
    placeboNoise, huberLocation, fitHuberIRLS, fitLogisticIRLS, regMetrics, clsMetrics,
    detectSiblingTokens, fitValuationFromComps, runValuationLOOCV, evalOdds10Fold,
    selectExecutionChain, buildStructuredFarmPlan, rescoreRows,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof globalThis !== 'undefined') globalThis.RADAR_MODEL = api;
})();
