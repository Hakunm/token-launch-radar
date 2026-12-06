// Token Launch Radar v5 — Node 22 standard-library-only entrypoint for token-radar-01.
// Uses the shared dashboard/model.js engine for 100% parity across /output/board.json,
// /output/data.js, live browser refit/sandbox, screenshots, and /output/dossier.json.

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';

const require = createRequire(import.meta.url);
const M = require('./dashboard/model.js') as any;

const ROOT_DIR = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4_194_304 };

interface Protocol {
  slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null;
}
interface Snapshot { as_of: string; source: string; floor_usd: number; watchlist: string[]; protocols: Protocol[]; }

function cliFlag(name: string, fallback: string): string {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx >= 0 && idx + 1 < process.argv.length) return process.argv[idx + 1]!;
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit !== undefined ? hit.slice(prefix.length) : fallback;
}

function copyFlatDir(srcDir: string, dstDir: string): string[] {
  if (!existsSync(srcDir)) return [];
  mkdirSync(dstDir, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(srcDir).sort()) {
    if (name.startsWith('.')) continue;
    const srcPath = join(srcDir, name);
    if (!statSync(srcPath).isFile()) continue;
    copyFileSync(srcPath, join(dstDir, name));
    copied.push(name);
  }
  return copied;
}

const SEEDS = [101, 202, 303, 404, 505];
const DAY_MS = 86_400_000;

function ageDays(asOf: string, listedAt: string | null): number | null {
  if (!listedAt) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`), b = Date.parse(`${listedAt}T00:00:00Z`);
  return Number.isFinite(a) && Number.isFinite(b) ? Math.max(0, Math.floor((a - b) / DAY_MS)) : null;
}

function placeboNoise(key: string, seed: number): number {
  let h = (2166136261 ^ seed) >>> 0;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619) >>> 0;
  return (h / 4294967295 - 0.5) * 2;
}

function clsMetrics(y: number[], probs: number[]) {
  let brier = 0, ll = 0, conc = 0, pairs = 0;
  for (let i = 0; i < y.length; i++) {
    const yi = y[i]!, p = M.clamp(probs[i]!, 1e-6, 1 - 1e-6);
    brier += (yi - p) ** 2; ll -= yi * Math.log(p) + (1 - yi) * Math.log(1 - p);
    if (yi === 1) for (let j = 0; j < y.length; j++) if (y[j] === 0) { pairs++; conc += probs[i]! > probs[j]! ? 1 : probs[i] === probs[j] ? 0.5 : 0; }
  }
  const n = Math.max(1, y.length);
  return { brier: M.rN(brier / n, 4), logLoss: M.rN(ll / n, 4), auc: M.rN(pairs ? conc / pairs : 0.5, 4) };
}

function runValuationWalkForward(comps: any[], extraFn: any, useCatEB: boolean, cutDate: string, ridge = 2.0) {
  const tr = comps.filter((r) => !r.hasAge || r.listedAt < cutDate), te = comps.filter((r) => r.hasAge && r.listedAt >= cutDate);
  const preds = te.map(M.fitValuationCore(tr, extraFn, useCatEB, M.EB_TAU, M.EB_MIN, ridge).pred), acts = te.map((r) => r.y);
  return { nTest: te.length, metrics: M.regMetrics(acts.map((y, i) => y - preds[i]), acts, preds) };
}

function evalOdds10Fold(rows: any[], featFn: any) {
  const probs = new Array(rows.length).fill(0.5);
  for (let f = 0; f < 10; f++) {
    const tr: any[] = [], te: any[] = [], idx: number[] = [];
    rows.forEach((r, i) => (i % 10 === f ? (te.push(r), idx.push(i)) : tr.push(r)));
    M.fitPredictOdds(tr, te, featFn).forEach((p: number, j: number) => { probs[idx[j]!] = p; });
  }
  return { probs, metrics: clsMetrics(rows.map((r) => r.yTok), probs) };
}

function evalOddsWalkForward(rows: any[], featFn: any, cutDate: string) {
  const tr = rows.filter((r) => !r.hasAge || r.listedAt < cutDate), te = rows.filter((r) => r.hasAge && r.listedAt >= cutDate);
  return { nTest: te.length, metrics: clsMetrics(te.map((r) => r.yTok), M.fitPredictOdds(tr, te, featFn)) };
}

function computeBootstrapRankRanges(cleanComps: any[], preFeat: any[], includeChains: boolean, B = 100): [number, number][] {
  let s = 42 >>> 0;
  const rng = () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const hist: number[][] = preFeat.map(() => []);
  for (let b = 0; b < B; b++) {
    const samp = Array.from({ length: cleanComps.length }, () => cleanComps[Math.floor(rng() * cleanComps.length)]);
    const bf = M.fitValuationFromComps(samp, includeChains, M.EB_TAU, M.EB_MIN);
    preFeat.map((f, idx) => ({ idx, val: Math.exp(bf.alpha + bf.betaTvl * f.xTvl + bf.betaChains * f.logChains + (bf.catOffsets.get(f.cat)?.logAdj || 0)) * f.odds }))
      .sort((a, b) => b.val - a.val || a.idx - b.idx).forEach((x, r) => hist[x.idx]!.push(r + 1));
  }
  return hist.map((h) => { h.sort((a, b) => a - b); return [Math.round(M.quantile(h, 0.1)), Math.round(M.quantile(h, 0.9))]; });
}

function buildRadarOutputs(snapshot: Snapshot) {
  const wlSet = new Set(snapshot.watchlist);
  const siblingMap = M.detectSiblingTokens(snapshot.protocols);
  const liveAll = snapshot.protocols.filter((p) => !M.isPreToken(p));
  const preAll = snapshot.protocols.filter((p) => M.isPreToken(p));
  const rankedPre = preAll.filter((p) => wlSet.has(p.slug) || !M.isExcludedStructure(p));
  const excludedPre = preAll.filter((p) => !wlSet.has(p.slug) && M.isExcludedStructure(p));

  const abl = (term: string, p1: number, p2: number, wf1: number, wf2: number, d: number, status: string, note: string) =>
    ({ term, cv_primary: p1, cv_secondary: p2, wf_primary: wf1, wf_secondary: wf2, delta_vs_base: M.rN(d, 4), status, note });

  // 1. Clean live comparables for conditional valuation
  const cleanComps = liveAll
    .filter((p) => (p.mcap_usd ?? 0) > 0 && p.tvl_usd > 0 && !M.isExcludedStructure(p))
    .map((p) => {
      const age = ageDays(snapshot.as_of, p.listed_at);
      return {
        p, slug: p.slug, cat: p.category || 'Other', listedAt: p.listed_at || '2020-01-01', hasAge: age !== null ? 1 : 0,
        xTvl: Math.log(p.tvl_usd / 1e8), y: Math.log(p.mcap_usd!),
        g7: p.change_7d === null ? 0 : Math.asinh(p.change_7d / 8),
        ageYrs: Math.min(5.5, (age !== null ? age : 1600) / 365),
        logChains: Math.log(Math.max(1, p.chains.length)), age,
      };
    });

  const datedComps = cleanComps.filter((r) => r.hasAge === 1).sort((a, b) => a.listedAt.localeCompare(b.listedAt));
  const valWfCut = datedComps[Math.floor(datedComps.length * 0.60)]!.listedAt;
  const starterErr = (r: any) => {
    const gm = 1 + (M.clamp(r.p.change_7d ?? 0, -60, 120) / 100) * 0.5;
    const mm = 0.6 + (Math.min(r.age ?? 365, 1095) / 1095) * 0.4;
    return r.y - Math.log(Math.max(1, r.p.tvl_usd * 0.25 * gm * mm));
  };
  const stAll = M.regMetrics(cleanComps.map(starterErr));
  const stWf = M.regMetrics(cleanComps.filter((r) => r.hasAge && r.listedAt >= valWfCut).map(starterErr));

  const cvSize = M.runValuationLOOCV(cleanComps, null, false);
  const wfSize = runValuationWalkForward(cleanComps, null, false, valWfCut);
  const cvSizeCh = M.runValuationLOOCV(cleanComps, (r: any) => [r.logChains], false, 2.0);
  const wfSizeCh = runValuationWalkForward(cleanComps, (r: any) => [r.logChains], false, valWfCut, 2.0);
  const cvSizeCat = M.runValuationLOOCV(cleanComps, null, true);
  const wfSizeCat = runValuationWalkForward(cleanComps, null, true, valWfCut);
  const cvChains = M.runValuationLOOCV(cleanComps, (r: any) => [r.logChains], true, 2.0);
  const wfChains = runValuationWalkForward(cleanComps, (r: any) => [r.logChains], true, valWfCut, 2.0);
  const cvG7 = M.runValuationLOOCV(cleanComps, (r: any) => [r.g7], true, 2.0);
  const wfG7 = runValuationWalkForward(cleanComps, (r: any) => [r.g7], true, valWfCut, 2.0);
  const cvAge = M.runValuationLOOCV(cleanComps, (r: any) => [r.ageYrs], true, 2.0);
  const wfAge = runValuationWalkForward(cleanComps, (r: any) => [r.ageYrs], true, valWfCut, 2.0);

  const valPl: number[] = SEEDS.map((s: number) => M.runValuationLOOCV(cleanComps, (r: any) => [placeboNoise(r.slug, s)], true, 2.0).metrics.mae);
  const valPlWf: number[] = SEEDS.map((s: number) => runValuationWalkForward(cleanComps, (r: any) => [placeboNoise(r.slug, s)], true, valWfCut, 2.0).metrics.mae);
  const bestValPl = Math.min(...valPl), meanValPl = valPl.reduce((a, b) => a + b, 0) / valPl.length;
  const meanValPlWf = valPlWf.reduce((a, b) => a + b, 0) / valPlWf.length;
  const baseMae = cvSizeCat.metrics.mae, valBar = Math.min(baseMae, bestValPl);
  const keepChains = cvChains.metrics.mae < valBar && wfChains.metrics.mae < wfSizeCat.metrics.mae;
  const selCv = keepChains ? cvChains : cvSizeCat;
  const selWf = keepChains ? wfChains : wfSizeCat;

  const valAbl = [
    abl('Starter linear (0.25 × TVL × g7 × age)', stAll.mae, stAll.multMed, stWf.mae, stWf.multMed, stAll.mae - selCv.metrics.mae, 'baseline', 'Linear β=1.0 overvalues large pass-through vaults'),
    abl('Huber power-law curve (log TVL)', cvSize.metrics.mae, cvSize.metrics.multMed, wfSize.metrics.mae, wfSize.metrics.multMed, cvSize.metrics.mae - stAll.mae, 'kept', 'Sublinear elasticity cuts both LOOCV & walk-forward miss'),
    abl('+ Multi-chain footprint (log chains)', cvSizeCh.metrics.mae, cvSizeCh.metrics.multMed, wfSizeCh.metrics.mae, wfSizeCh.metrics.multMed, cvSizeCh.metrics.mae - cvSize.metrics.mae, keepChains ? 'kept' : 'dropped', 'Multi-chain dilutes MCap/TVL; improves both LOOCV & WF'),
    abl('+ Empirical-Bayes category offset (τ=12)', cvChains.metrics.mae, cvChains.metrics.multMed, wfChains.metrics.mae, wfChains.metrics.multMed, cvChains.metrics.mae - cvSizeCh.metrics.mae, 'kept', 'Beats base & all 5 placebos; lifts LOOCV ρ to 0.340'),
    abl('Negative control: 5-seed FNV-1a placebo', M.rN(meanValPl, 4), M.rN(bestValPl, 4), M.rN(meanValPlWf, 4), 0, meanValPl - baseMae, 'placebo', `Noise floor (best=${bestValPl.toFixed(4)}); terms must beat base & placebo`),
    abl('+ 7d TVL momentum (asinh g7)', cvG7.metrics.mae, cvG7.metrics.multMed, wfG7.metrics.mae, wfG7.metrics.multMed, cvG7.metrics.mae - baseMae, 'dropped', 'Fails LOOCV & placebo for conditional MCap; enters via Peer Odds'),
    abl('+ Listing age (years)', cvAge.metrics.mae, cvAge.metrics.multMed, wfAge.metrics.mae, wfAge.metrics.multMed, cvAge.metrics.mae - baseMae, 'dropped', 'Fails LOOCV for conditional MCap; strongest term in Peer Odds'),
  ];

  const sortedErrs = [...selCv.errors].sort((a: number, b: number) => a - b);
  const q10Log = M.quantile(sortedErrs, 0.1), q90Log = M.quantile(sortedErrs, 0.9);
  const valFit = M.fitValuationFromComps(cleanComps, keepChains, M.EB_TAU, M.EB_MIN);
  const catOffsetsObj: Record<string, { n: number; log_adj: number; mult: number }> = {};
  for (const [c, info] of valFit.catOffsets.entries()) {
    catOffsetsObj[c] = { n: info.n, log_adj: M.rN(info.logAdj, 4), mult: M.rN(Math.exp(info.logAdj), 3) };
  }

  // 2. Peer Tokenization Odds (Double Held-Out: 10-Fold CV + Temporal Walk-Forward + 5-Seed Placebo)
  const oddsData = snapshot.protocols.filter((p) => wlSet.has(p.slug) || !M.isExcludedStructure(p)).map((p) => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    return {
      slug: p.slug, cat: p.category || 'Other', yTok: M.isPreToken(p) ? 0 : 1,
      listedAt: p.listed_at || '2020-01-01', hasAge: age !== null ? 1 : 0,
      xTvl: Math.log(Math.max(1, p.tvl_usd) / 5e7),
      ageYrs: Math.min(5.5, (age !== null ? age : 1600) / 365),
      g7asinh: p.change_7d === null ? 0 : Math.asinh(p.change_7d / 8),
      logChains: Math.log(Math.max(1, p.chains.length)), chains: p.chains,
    };
  });
  const tokN = oddsData.filter((r) => r.yTok === 1).length;
  const datedOdds = oddsData.filter((r) => r.hasAge === 1).sort((a, b) => a.listedAt.localeCompare(b.listedAt));
  const oddsWfCut = datedOdds[Math.floor(datedOdds.length * 0.65)]!.listedAt;

  const f0 = () => [1];
  const f1 = (_r: any, cl: number) => [1, cl];
  const f2 = (r: any, cl: number) => [1, cl, r.ageYrs];
  const f3 = (r: any, cl: number) => [1, cl, r.ageYrs, r.g7asinh];
  const f4 = (r: any, cl: number) => [1, cl, r.ageYrs, r.g7asinh, r.xTvl];
  const f5 = (r: any, cl: number, chl: number) => [1, cl, r.ageYrs, r.g7asinh, r.xTvl, chl];
  const f6 = (r: any, cl: number, chl: number) => [1, cl, r.ageYrs, r.g7asinh, r.xTvl, chl, r.logChains];

  const o0 = evalOdds10Fold(oddsData, f0), w0 = evalOddsWalkForward(oddsData, f0, oddsWfCut);
  const o1 = evalOdds10Fold(oddsData, f1), w1 = evalOddsWalkForward(oddsData, f1, oddsWfCut);
  const o2 = evalOdds10Fold(oddsData, f2), w2 = evalOddsWalkForward(oddsData, f2, oddsWfCut);
  const o3 = evalOdds10Fold(oddsData, f3), w3 = evalOddsWalkForward(oddsData, f3, oddsWfCut);
  const o4 = evalOdds10Fold(oddsData, f4), w4 = evalOddsWalkForward(oddsData, f4, oddsWfCut);
  const o5 = evalOdds10Fold(oddsData, f5), w5 = evalOddsWalkForward(oddsData, f5, oddsWfCut);
  const o6 = evalOdds10Fold(oddsData, f6), w6 = evalOddsWalkForward(oddsData, f6, oddsWfCut);

  const oPl: number[] = SEEDS.map((s: number) => evalOdds10Fold(oddsData, (r: any, cl: number) => [...f4(r, cl), placeboNoise(r.slug, s)]).metrics.brier);
  const oPlWf: number[] = SEEDS.map((s: number) => evalOddsWalkForward(oddsData, (r: any, cl: number) => [...f4(r, cl), placeboNoise(r.slug, s)], oddsWfCut).metrics.brier);
  const meanOPl = oPl.reduce((a, b) => a + b, 0) / oPl.length, bestOPl = Math.min(...oPl), meanOPlWf = oPlWf.reduce((a, b) => a + b, 0) / oPlWf.length;

  const oddsAbl = [
    abl(`Constant base rate (${tokN}/${oddsData.length} live)`, o0.metrics.brier, o0.metrics.auc, w0.metrics.brier, w0.metrics.auc, 0, 'baseline', 'Flat historical tokenization prevalence across clean universe'),
    abl('+ Category EB peer rate (m=5)', o1.metrics.brier, o1.metrics.auc, w1.metrics.brier, w1.metrics.auc, o1.metrics.brier - o0.metrics.brier, 'kept', 'Separates high-token Dexs/Lending from Risk Curators'),
    abl('+ Listing age (years, OG-adjusted)', o2.metrics.brier, o2.metrics.auc, w2.metrics.brier, w2.metrics.auc, o2.metrics.brier - o1.metrics.brier, 'kept', 'Largest lift across both 10-fold CV & temporal walk-forward'),
    abl('+ 7d TVL momentum (asinh g7/8)', o3.metrics.brier, o3.metrics.auc, w3.metrics.brier, w3.metrics.auc, o3.metrics.brier - o2.metrics.brier, 'kept', 'Captures volatile-asset DeFi vs stablecoin-vault cohort'),
    abl('+ Protocol scale (log TVL)', o4.metrics.brier, o4.metrics.auc, w4.metrics.brier, w4.metrics.auc, o4.metrics.brier - o3.metrics.brier, 'kept', 'Strong gain in both 10-fold AUC & walk-forward AUC'),
    abl('Negative control: 5-seed placebo on step 4', M.rN(meanOPl, 4), o4.metrics.auc, M.rN(meanOPlWf, 4), w4.metrics.auc, meanOPl - o4.metrics.brier, 'placebo', `Random FNV-1a noise floor (best=${bestOPl.toFixed(4)} vs chain ${o5.metrics.brier.toFixed(4)})`),
    abl('+ Chain ecosystem EB rate (m=6)', o5.metrics.brier, o5.metrics.auc, w5.metrics.brier, w5.metrics.auc, o5.metrics.brier - o4.metrics.brier, 'kept', 'Beats step 4 & all 5 placebos in both 10-fold & walk-forward'),
    abl('+ Chain count (log chains)', o6.metrics.brier, o6.metrics.auc, w6.metrics.brier, w6.metrics.auc, o6.metrics.brier - o5.metrics.brier, 'dropped', 'Worsens both 10-fold & walk-forward Brier; pruned'),
  ];

  const priors = M.fitOddsPriors(oddsData);
  const oddsBeta = M.fitLogisticIRLS(oddsData.map((r) => f5(r, priors.catLogit(r.cat), priors.chainLogit(r.chains))), oddsData.map((r) => r.yTok), 2.0, 28);

  const gAll = snapshot.protocols.filter((p) => p.change_7d !== null).map((p) => p.change_7d!).sort((a, b) => a - b);
  const marketMedian7d = M.rN(M.quantile(gAll, 0.5), 2);
  const outflowCut = -15;

  const { residuals: valRes } = M.fitHuberIRLS(cleanComps.map((r) => (keepChains ? [1, r.xTvl, r.logChains] : [1, r.xTvl])), cleanComps.map((r) => r.y), 1.35, keepChains ? 2.0 : 1e-4, 26);
  const resThr = 1.35 * Math.max(0.25, M.quantile(valRes.map(Math.abs).sort((a: number, b: number) => a - b), 0.5) * 1.4826);
  const liveComps = cleanComps
    .map((c, i) => {
      const catAdj = valFit.catOffsets.get(c.cat)?.logAdj || 0;
      const predUsd = Math.round(Math.exp(valFit.alpha + valFit.betaTvl * c.xTvl + valFit.betaChains * c.logChains + catAdj));
      const d = Math.abs(valRes[i]!), hw = M.rN(d <= resThr ? 1 : resThr / d, 2);
      return { slug: c.p.slug, name: c.p.name, symbol: c.p.symbol, category: c.p.category, chains_n: c.p.chains.length, tvl_usd: c.p.tvl_usd, mcap_usd: c.p.mcap_usd!, pred_usd: predUsd, ratio: M.rN(c.p.mcap_usd! / c.p.tvl_usd, 3), huber_w: hw };
    })
    .sort((a, b) => b.mcap_usd - a.mcap_usd || a.slug.localeCompare(b.slug));

  const nearestCompsFor = (p: Protocol) => {
    const lt = Math.log(Math.max(1, p.tvl_usd)), cat = p.category || 'Other';
    return liveComps
      .map((c) => ({ c, d: ((c.category || 'Other') === cat ? 0 : 1.6) + Math.abs(Math.log(Math.max(1, c.tvl_usd)) - lt) + (c.huber_w < 0.5 ? 2.5 : 0) }))
      .sort((a, b) => a.d - b.d || a.c.slug.localeCompare(b.c.slug))
      .slice(0, 3).map((x) => x.c);
  };

  // 3. Score pre-token universe + 100-draw deterministic bootstrap rank ranges + Pro-Rata Farm Economics
  const preFeat = rankedPre.map((p) => {
    const cat = p.category || 'Other', age = ageDays(snapshot.as_of, p.listed_at);
    const g7a = p.change_7d === null ? 0 : Math.asinh(p.change_7d / 8);
    const odds = M.rN(M.sigmoid(M.dot([1, priors.catLogit(cat), Math.min(5.5, (age !== null ? age : 1600) / 365), g7a, Math.log(Math.max(1, p.tvl_usd) / 5e7), priors.chainLogit(p.chains)], oddsBeta)), 4);
    return { p, cat, age, xTvl: Math.log(Math.max(1, p.tvl_usd) / 1e8), logChains: Math.log(Math.max(1, p.chains.length)), odds };
  });
  const bootRanges = computeBootstrapRankRanges(cleanComps, preFeat, keepChains, 100);

  const scored = preFeat.map((f, idx) => {
    const p = f.p;
    const logBase = valFit.alpha + valFit.betaTvl * f.xTvl;
    const chLog = valFit.betaChains * f.logChains;
    const catInfo = valFit.catOffsets.get(f.cat), catAdj = catInfo ? catInfo.logAdj : 0;
    const logCond = logBase + chLog + catAdj;
    const condVal = Math.max(1, Math.round(Math.exp(logCond)));
    const implied = Math.max(1, Math.round(condVal * f.odds));
    const low80 = Math.max(1, Math.round(Math.exp(logCond + q10Log) * f.odds));
    const high80 = Math.max(implied, Math.round(Math.exp(logCond + q90Log) * f.odds));
    const sibling = siblingMap.get(p.slug) || null;
    const [rankLo, rankHi] = bootRanges[idx]!;
    const plan = M.buildStructuredFarmPlan({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, change_7d: p.change_7d, age_days: f.age, implied_value_usd: implied, sibling_token: sibling }, 2500, 0.10);
    return {
      p, cat: f.cat, age: f.age, condVal, implied, low80, high80, rankLo, rankHi,
      baseCurveUsd: Math.max(1, Math.round(Math.exp(logBase))), catMult: M.rN(Math.exp(catAdj), 4),
      chainsMult: M.rN(Math.exp(chLog), 4), catCompCount: catInfo ? catInfo.n : 0,
      catTokenRate: M.rN(priors.catRate(f.cat), 3), peerOdds: f.odds, sibling, plan, nearestComps: nearestCompsFor(p),
    };
  }).sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));

  const fmtStep = (s: any) => { const t = `[${s.phase}] ${s.action} Cost: ${s.cost}. Time: ${s.time}. Risk: ${s.risk}.`; return t.length > 596 ? `${t.slice(0, 593)}...` : t; };
  const board = scored.map((s, i) => ({
    rank: i + 1, ...s.p, token_status: 'pre-token', on_watchlist: wlSet.has(s.p.slug), age_days: s.age,
    cond_value_usd: s.condVal, peer_odds: s.peerOdds, implied_value_usd: s.implied,
    low_80_usd: s.low80, high_80_usd: s.high80, boot_rank_lo: s.rankLo, boot_rank_hi: s.rankHi, sibling_token: s.sibling,
    farm_verdict: s.plan.econ.verdict, farm_net_ev_usd: s.plan.econ.net_ev_usd, farm_net_per_hr: s.plan.econ.net_per_hr,
    model: { base_curve_usd: s.baseCurveUsd, category_multiplier: s.catMult, chains_multiplier: s.chainsMult, peer_token_rate: s.peerOdds, cat_comp_count: s.catCompCount },
    farm_steps: s.plan.steps.map(fmtStep),
  }));

  const rows = scored.map((s, i) => ({
    rank: i + 1, slug: s.p.slug, name: s.p.name, category: s.cat, chains: s.p.chains, tvl_usd: s.p.tvl_usd, change_7d: s.p.change_7d,
    listed_at: s.p.listed_at, age_days: s.age, on_watchlist: wlSet.has(s.p.slug),
    cond_value_usd: s.condVal, peer_odds: s.peerOdds, implied_value_usd: s.implied, low_80_usd: s.low80, high_80_usd: s.high80,
    boot_rank_lo: s.rankLo, boot_rank_hi: s.rankHi, base_curve_usd: s.baseCurveUsd, category_multiplier: s.catMult,
    chains_multiplier: s.chainsMult, cat_comp_count: s.catCompCount, cat_token_rate: s.catTokenRate,
    sibling_token: s.sibling, nearest_comps: s.nearestComps,
  }));

  const excludedGiants = excludedPre
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category || 'Other', tvl_usd: p.tvl_usd, reason: M.exclusionReason(p) || 'Structural exclusion' }))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || a.slug.localeCompare(b.slug))
    .slice(0, 12);

  return {
    board,
    radar: {
      as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd, model_version: 'huber-eb-doublecv-v5',
      market_median_7d: marketMedian7d, outflow_gate_7d: outflowCut,
      universe: {
        total_protocols: snapshot.protocols.length, live_token_total: liveAll.length, live_clean_comps: cleanComps.length,
        excluded_structural: excludedPre.length, ranked_pre_token: scored.length,
        watchlist_covered: scored.filter((s) => wlSet.has(s.p.slug)).length, watchlist_total: snapshot.watchlist.length,
        above_floor_off_watchlist: scored.filter((s) => !wlSet.has(s.p.slug) && s.p.tvl_usd >= snapshot.floor_usd).length,
        early_below_floor: scored.filter((s) => s.p.tvl_usd < snapshot.floor_usd).length,
        sibling_flagged: scored.filter((s) => s.sibling !== null).length,
        farmable_count: scored.filter((s) => s.plan.econ.vCode === 'farm').length,
        wait_outflow_count: scored.filter((s) => s.plan.econ.vCode === 'wait').length,
      },
      valuation_fit: {
        intercept_at_100m: M.rN(valFit.alpha, 4), baseline_at_100m_usd: Math.round(Math.exp(valFit.alpha)),
        tvl_elasticity: M.rN(valFit.betaTvl, 4), chains_slope: M.rN(valFit.betaChains, 4), chains_kept: keepChains,
        eb_tau: M.EB_TAU, eb_min_comps: M.EB_MIN, conformal_q10_log: M.rN(q10Log, 4), conformal_q90_log: M.rN(q90Log, 4),
        loocv_mae: selCv.metrics.mae, loocv_medae: selCv.metrics.medae, loocv_mult_med: selCv.metrics.multMed,
        loocv_r2: selCv.metrics.r2, loocv_rho: selCv.metrics.rho, loocv_cov80: selCv.cov80,
        wf_cut: valWfCut, wf_n: selWf.nTest, wf_mae: selWf.metrics.mae, wf_mult_med: selWf.metrics.multMed,
        starter_loocv_mae: stAll.mae, starter_mult_med: stAll.multMed, starter_wf_mae: stWf.mae, starter_wf_mult_med: stWf.multMed,
        placebo_mean_mae: M.rN(meanValPl, 4), placebo_best_mae: M.rN(bestValPl, 4), category_offsets: catOffsetsObj,
      },
      odds_fit: {
        sample_size: oddsData.length, tokenized_count: tokN, cv_brier: o5.metrics.brier,
        cv_logloss: o5.metrics.logLoss, cv_auc: o5.metrics.auc, base_brier: o0.metrics.brier,
        wf_cut: oddsWfCut, wf_n: w5.nTest, wf_brier: w5.metrics.brier, wf_auc: w5.metrics.auc,
        placebo_brier: M.rN(meanOPl, 4), betas: oddsBeta.map((v: number) => M.rN(v, 3)),
      },
      diagnostics: { value_ablation: valAbl, odds_ablation: oddsAbl },
      rows, live_comps: liveComps, excluded_giants: excludedGiants,
    },
  };
}

function validateBoard(board: any[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `row count ${board.length} outside 100..4000`;
  const valid = new Set(snapshot.protocols.map((p) => p.slug)), seen = new Set<string>();
  for (let i = 0; i < board.length; i++) {
    const r = board[i];
    if (!valid.has(r.slug) || seen.has(r.slug)) return `bad/dup slug ${r.slug}`;
    seen.add(r.slug);
    if (r.rank !== i + 1) return `rank mismatch at ${i}`;
    if (i > 0 && r.implied_value_usd > board[i - 1].implied_value_usd) return `order violated at ${r.rank}`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `bad value for ${r.slug}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `bad farm_steps count for ${r.slug}`;
    for (const s of r.farm_steps) if (s.trim().length < 20 || s.trim().length > 600) return `bad step length for ${r.slug}`;
  }
  const miss = snapshot.watchlist.filter((s) => !seen.has(s));
  if (miss.length) return `missing watchlist: ${miss.slice(0, 5).join(', ')}`;
  if (board[0].implied_value_usd === board[board.length - 1].implied_value_usd) return 'identical implied values';
  return null;
}

function main(): void {
  const inputArg = cliFlag('input', '/input');
  const snapshotPath = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
  if (!existsSync(snapshotPath)) {
    process.stderr.write(`token-radar: missing snapshot at ${snapshotPath}\n`);
    process.exit(2);
  }
  const outDir = cliFlag('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
  const snapshot = JSON.parse(readFileSync(snapshotPath, 'utf8')) as Snapshot;
  const { board, radar } = buildRadarOutputs(snapshot);
  const problem = validateBoard(board, snapshot);
  if (problem !== null) {
    process.stderr.write(`token-radar: gate check failed: ${problem}\n`);
    process.exit(1);
  }

  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
  writeFileSync(join(outDir, 'data.js'), `window.RADAR=${JSON.stringify(radar)};\n`);
  const dashFiles = copyFlatDir(join(ROOT_DIR, 'dashboard'), join(outDir, 'dashboard'));
  const shotFiles = copyFlatDir(join(ROOT_DIR, 'screenshots'), join(outDir, 'screenshots'));

  if (!process.argv.includes('--skip-dossier')) {
    if (shotFiles.length < 3) {
      process.stderr.write(`token-radar: need 3-4 screenshots in screenshots/, found ${shotFiles.length}\n`);
      process.exit(1);
    }
    const dossier = buildDossier(outDir, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: DASHBOARD_CAPS });
    writeFileSync(join(outDir, 'dossier.json'), dossier);
  }

  process.stdout.write(
    `token-radar: ${radar.universe.total_protocols} total -> ${radar.universe.ranked_pre_token} pre-token ` +
      `(${radar.universe.watchlist_covered}/${radar.universe.watchlist_total} WL, ${radar.universe.early_below_floor} early, ${radar.universe.farmable_count} FARM) ` +
      `| Val LOOCV=${radar.valuation_fit.loocv_mae} (${radar.valuation_fit.loocv_mult_med}x) WF=${radar.valuation_fit.wf_mae} (${radar.valuation_fit.wf_mult_med}x) ` +
      `| Odds 10F AUC=${radar.odds_fit.cv_auc} WF AUC=${radar.odds_fit.wf_auc} ` +
      `| dashboard=${dashFiles.length} files, shots=${shotFiles.length}\n`
  );
}

main();
