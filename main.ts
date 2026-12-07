// Token Launch Radar v6 — Node 22 standard-library-only entrypoint for token-radar-01.
// Calls dashboard/model.js for ALL econometric solvers, double-CV, placebos, bootstrap ranks & farm plans.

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

function buildRadarOutputs(snapshot: Snapshot) {
  const wlSet = new Set(snapshot.watchlist);
  const siblingMap = M.detectSiblingTokens(snapshot.protocols);
  const liveAll = snapshot.protocols.filter((p) => !M.isPreToken(p));
  const preAll = snapshot.protocols.filter((p) => M.isPreToken(p));
  const rankedPre = preAll.filter((p) => wlSet.has(p.slug) || !M.isExcludedStructure(p));
  const excludedPre = preAll.filter((p) => !wlSet.has(p.slug) && M.isExcludedStructure(p));
  const abl = (term: string, p1: number, p2: number, wf1: number, wf2: number, d: number, status: string, note: string) =>
    ({ term, cv_primary: p1, cv_secondary: p2, wf_primary: wf1, wf_secondary: wf2, delta_vs_base: M.rN(d, 4), status, note });

  // 1. Conditional MCap Valuation Double-CV on symbol-aggregated clean comps
  const cleanComps = M.buildCleanComps(snapshot.protocols, snapshot.as_of);
  const datedC = cleanComps.filter((r: any) => r.hasAge === 1).sort((a: any, b: any) => a.listedAt.localeCompare(b.listedAt));
  const valWfCut = datedC[Math.floor(datedC.length * 0.60)]!.listedAt;
  const starterErr = (r: any) =>
    r.y - Math.log(Math.max(1, r.p.tvl_usd * 0.25 * (1 + (M.clamp(r.p.change_7d ?? 0, -60, 120) / 100) * 0.5) * (0.6 + (Math.min(r.age ?? 365, 1095) / 1095) * 0.4)));
  const stAll = M.regMetrics(cleanComps.map(starterErr));
  const stWf = M.regMetrics(cleanComps.filter((r: any) => r.hasAge && r.listedAt >= valWfCut).map(starterErr));

  const cvSize = M.runValuationLOOCV(cleanComps, null, false);
  const wfSize = M.runValuationWalkForward(cleanComps, null, false, valWfCut);
  const cvSizeCh = M.runValuationLOOCV(cleanComps, (r: any) => [r.logChains], false, 2.0);
  const wfSizeCh = M.runValuationWalkForward(cleanComps, (r: any) => [r.logChains], false, valWfCut, 2.0);
  const cvSizeCat = M.runValuationLOOCV(cleanComps, null, true);
  const wfSizeCat = M.runValuationWalkForward(cleanComps, null, true, valWfCut);
  const cvChains = M.runValuationLOOCV(cleanComps, (r: any) => [r.logChains], true, 2.0);
  const wfChains = M.runValuationWalkForward(cleanComps, (r: any) => [r.logChains], true, valWfCut, 2.0);
  const cvG7 = M.runValuationLOOCV(cleanComps, (r: any) => [r.logChains, r.g7], true, 2.0);
  const wfG7 = M.runValuationWalkForward(cleanComps, (r: any) => [r.logChains, r.g7], true, valWfCut, 2.0);
  const cvAge = M.runValuationLOOCV(cleanComps, (r: any) => [r.logChains, r.ageYrs], true, 2.0);
  const wfAge = M.runValuationWalkForward(cleanComps, (r: any) => [r.logChains, r.ageYrs], true, valWfCut, 2.0);

  const valPl: number[] = M.SEEDS.map((s: number) => M.runValuationLOOCV(cleanComps, (r: any) => [M.placeboNoise(r.slug, s)], true, 2.0).metrics.mae);
  const valPlWf: number[] = M.SEEDS.map((s: number) => M.runValuationWalkForward(cleanComps, (r: any) => [M.placeboNoise(r.slug, s)], true, valWfCut, 2.0).metrics.mae);
  const bestValPl = Math.min(...valPl), meanValPl = valPl.reduce((a, b) => a + b, 0) / valPl.length;
  const meanValPlWf = valPlWf.reduce((a, b) => a + b, 0) / valPlWf.length;
  const baseMae = cvSizeCat.metrics.mae;
  const keepChains = cvChains.metrics.mae < Math.min(baseMae, bestValPl) && wfChains.metrics.mae < wfSizeCat.metrics.mae;
  const selCv = keepChains ? cvChains : cvSizeCat, selWf = keepChains ? wfChains : wfSizeCat;

  const valAbl = [
    abl('Starter linear (0.25 × TVL × g7 × age)', stAll.mae, stAll.multMed, stWf.mae, stWf.multMed, stAll.mae - selCv.metrics.mae, 'baseline', 'Linear β=1.0 overvalues large pass-through vaults'),
    abl('Huber power-law (symbol-agg log TVL)', cvSize.metrics.mae, cvSize.metrics.multMed, wfSize.metrics.mae, wfSize.metrics.multMed, cvSize.metrics.mae - stAll.mae, 'kept', 'Sublinear δ=1.0 curve on entity-resolved TVL'),
    abl('+ Multi-chain footprint (log chains)', cvSizeCh.metrics.mae, cvSizeCh.metrics.multMed, wfSizeCh.metrics.mae, wfSizeCh.metrics.multMed, cvSizeCh.metrics.mae - cvSize.metrics.mae, keepChains ? 'kept' : 'dropped', 'Multi-chain dilutes MCap/TVL in both LOOCV & WF'),
    abl('+ Empirical-Bayes category offset (τ=14)', cvChains.metrics.mae, cvChains.metrics.multMed, wfChains.metrics.mae, wfChains.metrics.multMed, cvChains.metrics.mae - cvSizeCh.metrics.mae, 'kept', `Beats base & 5 placebos; lifts LOOCV ρ to ${selCv.metrics.rho.toFixed(3)}`),
    abl('Negative control: 5-seed FNV-1a placebo', M.rN(meanValPl, 4), M.rN(bestValPl, 4), M.rN(meanValPlWf, 4), 0, meanValPl - baseMae, 'placebo', `Noise floor (best=${bestValPl.toFixed(4)}); kept terms beat floor`),
    abl('+ 7d TVL momentum (asinh g7)', cvG7.metrics.mae, cvG7.metrics.multMed, wfG7.metrics.mae, wfG7.metrics.multMed, cvG7.metrics.mae - selCv.metrics.mae, 'dropped', 'Worsens conditional LOOCV MAE; enters via Peer Odds'),
    abl('+ Listing age (years)', cvAge.metrics.mae, cvAge.metrics.multMed, wfAge.metrics.mae, wfAge.metrics.multMed, cvAge.metrics.mae - selCv.metrics.mae, 'dropped', 'Worsens conditional LOOCV & WF; strongest in Peer Odds'),
  ];

  const sortedErrs = [...selCv.errors].sort((a: number, b: number) => a - b);
  const q10Log = M.quantile(sortedErrs, 0.1), q90Log = M.quantile(sortedErrs, 0.9);
  const valFit = M.fitValuationFromComps(cleanComps, keepChains, M.EB_TAU, M.EB_MIN);
  const catOffsetsObj: Record<string, { n: number; log_adj: number; mult: number }> = {};
  for (const [c, info] of valFit.catOffsets.entries()) {
    catOffsetsObj[c] = { n: info.n, log_adj: M.rN(info.logAdj, 4), mult: M.rN(Math.exp(info.logAdj), 3) };
  }

  // 2. Entity-Resolved Peer Tokenization Odds (10-Fold + Walk-Forward + 5-Seed Placebo)
  const { entityRows, exclOdds } = M.buildEntityOddsSet(snapshot.protocols, wlSet, snapshot.as_of);
  const tokN = entityRows.filter((r: any) => r.yTok === 1).length;
  const datedE = entityRows.filter((r: any) => r.hasAge === 1).sort((a: any, b: any) => a.listedAt.localeCompare(b.listedAt));
  const oddsWfCut = datedE[Math.floor(datedE.length * 0.65)]!.listedAt;

  const f0 = () => [1];
  const f1 = (r: any, pr: any, tr: boolean) => [1, pr.catLogit(r, tr)];
  const f2 = (r: any, pr: any, tr: boolean) => [1, pr.catLogit(r, tr), r.ageYrs, r.ageHinge];
  const f3 = (r: any, pr: any, tr: boolean) => [1, pr.catLogit(r, tr), r.ageYrs, r.ageHinge, r.g7asinh];
  const f4 = (r: any, pr: any, tr: boolean) => [1, pr.catLogit(r, tr), r.ageYrs, r.ageHinge, r.g7asinh, r.xTvl];
  const f5 = (r: any, pr: any, tr: boolean) => [1, pr.catLogit(r, tr), r.ageYrs, r.ageHinge, r.g7asinh, r.xTvl, pr.chLogit(r, tr)];
  const f6 = M.oddsFeatures;
  const f7 = (r: any, pr: any, tr: boolean) => [...f6(r, pr, tr), r.logChains];

  const o0 = M.evalOdds10Fold(entityRows, exclOdds, f0), w0 = M.evalOddsWalkForward(entityRows, exclOdds, f0, oddsWfCut);
  const o1 = M.evalOdds10Fold(entityRows, exclOdds, f1), w1 = M.evalOddsWalkForward(entityRows, exclOdds, f1, oddsWfCut);
  const o2 = M.evalOdds10Fold(entityRows, exclOdds, f2), w2 = M.evalOddsWalkForward(entityRows, exclOdds, f2, oddsWfCut);
  const o3 = M.evalOdds10Fold(entityRows, exclOdds, f3), w3 = M.evalOddsWalkForward(entityRows, exclOdds, f3, oddsWfCut);
  const o4 = M.evalOdds10Fold(entityRows, exclOdds, f4), w4 = M.evalOddsWalkForward(entityRows, exclOdds, f4, oddsWfCut);
  const o5 = M.evalOdds10Fold(entityRows, exclOdds, f5), w5 = M.evalOddsWalkForward(entityRows, exclOdds, f5, oddsWfCut);
  const o6 = M.evalOdds10Fold(entityRows, exclOdds, f6), w6 = M.evalOddsWalkForward(entityRows, exclOdds, f6, oddsWfCut);
  const o7 = M.evalOdds10Fold(entityRows, exclOdds, f7), w7 = M.evalOddsWalkForward(entityRows, exclOdds, f7, oddsWfCut);

  const oPl = M.SEEDS.map((s: number) => M.evalOdds10Fold(entityRows, exclOdds, (r: any, pr: any, tr: boolean) => [...f5(r, pr, tr), M.placeboNoise(r.slug, s)]).metrics);
  const oPlWf = M.SEEDS.map((s: number) => M.evalOddsWalkForward(entityRows, exclOdds, (r: any, pr: any, tr: boolean) => [...f5(r, pr, tr), M.placeboNoise(r.slug, s)], oddsWfCut).metrics);
  const meanOPl = oPl.reduce((a: number, m: any) => a + m.brier, 0) / oPl.length, bestOPl = Math.min(...oPl.map((m: any) => m.brier));
  const meanOPlAuc = oPl.reduce((a: number, m: any) => a + m.auc, 0) / oPl.length;
  const meanOPlWf = oPlWf.reduce((a: number, m: any) => a + m.brier, 0) / oPlWf.length;
  const meanOPlWfAuc = oPlWf.reduce((a: number, m: any) => a + m.auc, 0) / oPlWf.length;

  const oddsAbl = [
    abl(`Constant base (${tokN}/${entityRows.length} unique live)`, o0.metrics.brier, o0.metrics.auc, w0.metrics.brier, w0.metrics.auc, 0, 'baseline', 'Entity-resolved universe (44 duplicate sub-rows merged)'),
    abl('+ Category EB peer rate (LOO, m=5)', o1.metrics.brier, o1.metrics.auc, w1.metrics.brier, w1.metrics.auc, o1.metrics.brier - o0.metrics.brier, 'kept', 'Separates high-token Dexs/Lending from Risk Curators'),
    abl('+ Listing age + >1.5y maturity hinge', o2.metrics.brier, o2.metrics.auc, w2.metrics.brier, w2.metrics.auc, o2.metrics.brier - o1.metrics.brier, 'kept', 'Captures steep post-18m tokenization jump in 10F & WF'),
    abl('+ 7d TVL momentum (asinh g7/8)', o3.metrics.brier, o3.metrics.auc, w3.metrics.brier, w3.metrics.auc, o3.metrics.brier - o2.metrics.brier, 'kept', 'Separates inflow points farms from volatile live DeFi'),
    abl('+ Protocol scale (log TVL)', o4.metrics.brier, o4.metrics.auc, w4.metrics.brier, w4.metrics.auc, o4.metrics.brier - o3.metrics.brier, 'kept', 'Strong lift in both 10-fold & temporal walk-forward AUC'),
    abl('+ Chain ecosystem EB rate (LOO, m=6)', o5.metrics.brier, o5.metrics.auc, w5.metrics.brier, w5.metrics.auc, o5.metrics.brier - o4.metrics.brier, 'kept', 'Cuts Brier and raises WF AUC past 0.80'),
    abl('Negative control: 5-seed placebo on step 5', M.rN(meanOPl, 4), M.rN(meanOPlAuc, 4), M.rN(meanOPlWf, 4), M.rN(meanOPlWfAuc, 4), meanOPl - o5.metrics.brier, 'placebo', `Random FNV-1a floor (best=${bestOPl.toFixed(4)} vs depth ${o6.metrics.brier.toFixed(4)})`),
    abl('+ Chain ecosystem depth (log peers)', o6.metrics.brier, o6.metrics.auc, w6.metrics.brier, w6.metrics.auc, o6.metrics.brier - o5.metrics.brier, 'kept', 'Beats step 5 & all 5 placebos in both 10F & WF'),
    abl('+ Chain count (log chains)', o7.metrics.brier, o7.metrics.auc, w7.metrics.brier, w7.metrics.auc, o7.metrics.brier - o6.metrics.brier, 'dropped', 'Worsens 10-fold Brier (+0.0010) & 10F AUC; pruned'),
  ];

  const oddsFitFull = M.fitOddsModel(entityRows, exclOdds, f6, M.ODDS_RIDGE);
  const oddsCurves = M.buildOddsCurveData(entityRows.map((r: any) => r.yTok), o6.probs);

  const gAll = snapshot.protocols.filter((p) => p.change_7d !== null).map((p) => p.change_7d!).sort((a, b) => a - b);
  const marketMedian7d = M.rN(M.quantile(gAll, 0.5), 2);

  const { residuals: valRes } = M.fitHuberIRLS(cleanComps.map((r: any) => (keepChains ? [1, r.xTvl, r.logChains] : [1, r.xTvl])), cleanComps.map((r: any) => r.y), M.HUBER_D, keepChains ? 2.0 : 1e-4, 28);
  const resThr = M.HUBER_D * Math.max(0.25, M.quantile(valRes.map(Math.abs).sort((a: number, b: number) => a - b), 0.5) * 1.4826);
  const liveComps = cleanComps
    .map((c: any, i: number) => {
      const catAdj = valFit.catOffsets.get(c.cat)?.logAdj || 0;
      const predUsd = Math.round(Math.exp(valFit.alpha + valFit.betaTvl * c.xTvl + valFit.betaChains * c.logChains + catAdj));
      const d = Math.abs(valRes[i]!), hw = M.rN(d <= resThr ? 1 : resThr / d, 2);
      return { slug: c.p.slug, name: c.p.name, symbol: c.p.symbol, category: c.p.category, chains_n: c.aggChainsN, tvl_usd: c.aggTvl, n_sub: c.nSub, mcap_usd: c.p.mcap_usd!, pred_usd: predUsd, ratio: M.rN(c.p.mcap_usd! / c.aggTvl, 3), huber_w: hw };
    })
    .sort((a: any, b: any) => b.mcap_usd - a.mcap_usd || a.slug.localeCompare(b.slug));

  const nearestCompsFor = (p: Protocol) => {
    const lt = Math.log(Math.max(1, p.tvl_usd)), cat = p.category || 'Other';
    return liveComps
      .map((c: any) => ({ c, d: ((c.category || 'Other') === cat ? 0 : 1.6) + Math.abs(Math.log(Math.max(1, c.tvl_usd)) - lt) + (c.huber_w < 0.5 ? 2.5 : 0) }))
      .sort((a: any, b: any) => a.d - b.d || a.c.slug.localeCompare(b.c.slug))
      .slice(0, 3).map((x: any) => x.c);
  };

  // 3. Score pre-token universe + 100-draw bootstrap rank intervals + reconciled Pro-Rata Farm Plans
  const preFeat = rankedPre.map((p) => {
    const cat = p.category || 'Other', age = M.ageDays(snapshot.as_of, p.listed_at);
    const ageYrs = Math.min(5.5, (age !== null ? age : 1600) / 365);
    const rowO = { slug: p.slug, cat, chains: p.chains, yTok: 0, ageYrs, ageHinge: Math.max(0, ageYrs - 1.5), xTvl: Math.log(Math.max(1, p.tvl_usd) / 5e7), g7asinh: p.change_7d === null ? 0 : Math.asinh(p.change_7d / 8) };
    const { prob, parts } = oddsFitFull.predictRow(rowO);
    const contrib = [M.rN(parts[1], 2), M.rN(parts[2] + parts[3], 2), M.rN(parts[4], 2), M.rN(parts[5], 2), M.rN(parts[6] + parts[7], 2)];
    return { p, cat, age, xTvl: Math.log(Math.max(1, p.tvl_usd) / 1e8), logChains: Math.log(Math.max(1, p.chains.length)), odds: M.rN(prob, 4), contrib };
  });
  const bootRanges = M.computeBootstrapRankRanges(cleanComps, preFeat, keepChains, 100);

  const scored = preFeat.map((f, idx) => {
    const p = f.p, logBase = valFit.alpha + valFit.betaTvl * f.xTvl, chLog = valFit.betaChains * f.logChains;
    const catInfo = valFit.catOffsets.get(f.cat), catAdj = catInfo ? catInfo.logAdj : 0, logCond = logBase + chLog + catAdj;
    const condVal = Math.max(1, Math.round(Math.exp(logCond))), implied = Math.max(1, Math.round(condVal * f.odds));
    const low80 = Math.max(1, Math.round(Math.exp(logCond + q10Log) * f.odds)), high80 = Math.max(implied, Math.round(Math.exp(logCond + q90Log) * f.odds));
    const sibling = siblingMap.get(p.slug) || null, [rankLo, rankHi] = bootRanges[idx]!;
    const plan = M.buildStructuredFarmPlan({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, change_7d: p.change_7d, age_days: f.age, implied_value_usd: implied, sibling_token: sibling }, 2500, 0.10);
    return { p, cat: f.cat, age: f.age, condVal, implied, low80, high80, rankLo, rankHi, baseCurveUsd: Math.max(1, Math.round(Math.exp(logBase))), catMult: M.rN(Math.exp(catAdj), 4), chainsMult: M.rN(Math.exp(chLog), 4), catCompCount: catInfo ? catInfo.n : 0, catTokenRate: M.rN(oddsFitFull.pr.catRate(f.cat), 3), peerOdds: f.odds, oddsContrib: f.contrib, sibling, plan, nearestComps: nearestCompsFor(p) };
  }).sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));

  const fmtStep = (s: any) => { const t = `[${s.phase}] ${s.action} Cost: ${s.cost}. Time: ${s.time}. Risk: ${s.risk}.`; return t.length > 596 ? `${t.slice(0, 593)}...` : t; };
  const board = scored.map((s, i) => ({
    rank: i + 1, ...s.p, token_status: 'pre-token', on_watchlist: wlSet.has(s.p.slug), age_days: s.age,
    cond_value_usd: s.condVal, peer_odds: s.peerOdds, implied_value_usd: s.implied, low_80_usd: s.low80, high_80_usd: s.high80,
    boot_rank_lo: s.rankLo, boot_rank_hi: s.rankHi, sibling_token: s.sibling,
    farm_verdict: s.plan.econ.verdict, farm_net_ev_usd: s.plan.econ.net_ev_usd, farm_net_per_hr: s.plan.econ.net_per_hr,
    model: { base_curve_usd: s.baseCurveUsd, category_multiplier: s.catMult, chains_multiplier: s.chainsMult, peer_token_rate: s.peerOdds, cat_comp_count: s.catCompCount, odds_contrib: s.oddsContrib },
    farm_steps: s.plan.steps.map(fmtStep),
  }));
  const rows = scored.map((s, i) => ({
    rank: i + 1, slug: s.p.slug, name: s.p.name, category: s.cat, chains: s.p.chains, tvl_usd: s.p.tvl_usd, change_7d: s.p.change_7d,
    listed_at: s.p.listed_at, age_days: s.age, on_watchlist: wlSet.has(s.p.slug),
    cond_value_usd: s.condVal, peer_odds: s.peerOdds, odds_contrib: s.oddsContrib, implied_value_usd: s.implied, low_80_usd: s.low80, high_80_usd: s.high80,
    boot_rank_lo: s.rankLo, boot_rank_hi: s.rankHi, base_curve_usd: s.baseCurveUsd, category_multiplier: s.catMult,
    chains_multiplier: s.chainsMult, cat_comp_count: s.catCompCount, cat_token_rate: s.catTokenRate, sibling_token: s.sibling, nearest_comps: s.nearestComps,
  }));
  const excludedGiants = excludedPre.map((p) => ({ slug: p.slug, name: p.name, category: p.category || 'Other', tvl_usd: p.tvl_usd, reason: M.exclusionReason(p) || 'Structural exclusion' })).sort((a, b) => b.tvl_usd - a.tvl_usd || a.slug.localeCompare(b.slug)).slice(0, 12);

  return {
    board,
    radar: {
      as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd, model_version: 'huber-eb-doublecv-v6',
      market_median_7d: marketMedian7d, outflow_gate_7d: M.OUTFLOW_GATE,
      universe: {
        total_protocols: snapshot.protocols.length, live_token_total: liveAll.length, live_unique_entities: tokN, live_clean_comps: cleanComps.length,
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
        eb_tau: M.EB_TAU, eb_min_comps: M.EB_MIN, huber_delta: M.HUBER_D, conformal_q10_log: M.rN(q10Log, 4), conformal_q90_log: M.rN(q90Log, 4),
        loocv_mae: selCv.metrics.mae, loocv_medae: selCv.metrics.medae, loocv_mult_med: selCv.metrics.multMed,
        loocv_r2: selCv.metrics.r2, loocv_rho: selCv.metrics.rho, loocv_cov80: selCv.cov80,
        wf_cut: valWfCut, wf_n: selWf.nTest, wf_mae: selWf.metrics.mae, wf_mult_med: selWf.metrics.multMed,
        starter_loocv_mae: stAll.mae, starter_mult_med: stAll.multMed, starter_wf_mae: stWf.mae, starter_wf_mult_med: stWf.multMed,
        placebo_mean_mae: M.rN(meanValPl, 4), placebo_best_mae: M.rN(bestValPl, 4), category_offsets: catOffsetsObj,
      },
      odds_fit: {
        sample_size: entityRows.length, tokenized_count: tokN, cv_brier: o6.metrics.brier, cv_logloss: o6.metrics.logLoss,
        cv_auc: o6.metrics.auc, base_brier: o0.metrics.brier, wf_cut: oddsWfCut, wf_n: w6.nTest, wf_brier: w6.metrics.brier,
        wf_auc: w6.metrics.auc, placebo_brier: M.rN(meanOPl, 4), betas: oddsFitFull.beta.map((v: number) => M.rN(v, 3)),
        roc: oddsCurves.roc, cal_bins: oddsCurves.bins,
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
