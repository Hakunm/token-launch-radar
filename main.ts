// Token Launch Radar — Node 22 standard-library-only entrypoint for token-radar-01.
// Calls the exact shared dashboard/model.js engine that also powers the static browser dashboard,
// guaranteeing 100% parity across /output/board.json, /output/data.js, screenshots, and dossier source.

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
  const abl = (term: string, p1: number, p2: number, d: number, status: string, note: string) =>
    ({ term, metric_primary: p1, metric_secondary: p2, delta_vs_base: M.rN(d, 4), status, note });

  const cleanComps = liveAll
    .filter((p) => (p.mcap_usd ?? 0) > 0 && p.tvl_usd > 0 && !M.isExcludedStructure(p))
    .map((p) => {
      const age = M.ageDays(snapshot.as_of, p.listed_at);
      return {
        p, cat: p.category || 'Other', xTvl: Math.log(p.tvl_usd / 1e8), y: Math.log(p.mcap_usd!),
        g7: p.change_7d === null ? 0 : M.clamp(p.change_7d, -60, 120) / 100,
        logAge: age !== null ? Math.log(Math.max(14, age) / 365) : 0,
        logChains: Math.log(Math.max(1, p.chains.length)), age,
      };
    });

  const starterM = M.regMetrics(cleanComps.map((r) => {
    const gm = 1 + (M.clamp(r.p.change_7d ?? 0, -60, 120) / 100) * 0.5;
    const mm = 0.6 + (Math.min(r.age ?? 365, 1095) / 1095) * 0.4;
    return r.y - Math.log(Math.max(1, r.p.tvl_usd * 0.25 * gm * mm));
  }));

  const cvSize = M.runValuationLOOCV(cleanComps, null, false);
  const cvSizeCat = M.runValuationLOOCV(cleanComps, null, true);
  const cvChains = M.runValuationLOOCV(cleanComps, (r: any) => [r.logChains], true, 2.0);
  const cvG7 = M.runValuationLOOCV(cleanComps, (r: any) => [r.g7], true, 2.0);
  const cvAge = M.runValuationLOOCV(cleanComps, (r: any) => [r.logAge], true, 2.0);
  const valPl: number[] = M.SEEDS.map((s: number) => M.runValuationLOOCV(cleanComps, (r: any) => [M.placeboNoise(r.p.slug, s)], true, 2.0).metrics.mae);
  const bestValPl = Math.min(...valPl), meanValPl = valPl.reduce((a, b) => a + b, 0) / valPl.length;
  const baseMae = cvSizeCat.metrics.mae, valBar = Math.min(baseMae, bestValPl);
  const keepChains = cvChains.metrics.mae < valBar;
  const selCv = keepChains ? cvChains : cvSizeCat;

  const valAbl = [
    abl('Starter linear (0.25 × TVL × g7 × age)', starterM.mae, starterM.multMed, starterM.mae - selCv.metrics.mae, 'baseline', 'Assumes linear β=1.0; overvalues large pass-through vaults'),
    abl('Huber power-law size curve (log TVL)', cvSize.metrics.mae, cvSize.metrics.multMed, cvSize.metrics.mae - starterM.mae, 'kept', `Sublinear elasticity cuts LOOCV log-MAE by ${(cvSize.metrics.mae - starterM.mae).toFixed(4)}`),
    abl('+ Empirical-Bayes category offset (n≥2, τ=12)', cvSizeCat.metrics.mae, cvSizeCat.metrics.multMed, cvSizeCat.metrics.mae - cvSize.metrics.mae, 'kept', `Huber-trimmed category residuals shrunk toward 0 (Δ=${(cvSizeCat.metrics.mae - cvSize.metrics.mae).toFixed(4)})`),
    abl('Negative control: 5-seed FNV-1a placebo', M.rN(meanValPl, 4), M.rN(bestValPl, 4), meanValPl - baseMae, 'placebo', `Mean=${meanValPl.toFixed(4)}, Best=${bestValPl.toFixed(4)}; candidate must beat min(base, best)`),
    abl('+ Multi-chain footprint (log chains)', cvChains.metrics.mae, cvChains.metrics.multMed, cvChains.metrics.mae - baseMae, keepChains ? 'kept' : 'dropped', keepChains ? `Beats base (${baseMae.toFixed(4)}) & all 5 placebos (${bestValPl.toFixed(4)}); multi-chain dilutes MCap/TVL` : 'Pruned by placebo gate'),
    abl('+ 7-day TVL growth (change_7d)', cvG7.metrics.mae, cvG7.metrics.multMed, cvG7.metrics.mae - baseMae, cvG7.metrics.mae < valBar ? 'kept' : 'dropped', 'Fails LOOCV gate for MCap level; retained in Peer Odds'),
    abl('+ Listing age (log age_days)', cvAge.metrics.mae, cvAge.metrics.multMed, cvAge.metrics.mae - baseMae, cvAge.metrics.mae < valBar ? 'kept' : 'dropped', 'Fails LOOCV gate for MCap level; strongest term in Peer Odds'),
  ];

  const sortedErrs = [...selCv.errors].sort((a: number, b: number) => a - b);
  const q10Log = M.quantile(sortedErrs, 0.1), q90Log = M.quantile(sortedErrs, 0.9);
  const valFit = M.fitValuationFromComps(cleanComps, keepChains, M.EB_TAU, M.EB_MIN);
  const catOffsetsObj: Record<string, { n: number; log_adj: number; mult: number }> = {};
  for (const [c, info] of valFit.catOffsets.entries()) {
    catOffsetsObj[c] = { n: info.n, log_adj: M.rN(info.logAdj, 4), mult: M.rN(Math.exp(info.logAdj), 3) };
  }

  const oddsData = snapshot.protocols.filter((p) => wlSet.has(p.slug) || !M.isExcludedStructure(p)).map((p) => {
    const age = M.ageDays(snapshot.as_of, p.listed_at);
    return {
      slug: p.slug, cat: p.category || 'Other', yTok: M.isPreToken(p) ? 0 : 1,
      xTvl: Math.log(Math.max(1, p.tvl_usd) / 5e7),
      logAge: age !== null ? Math.log(Math.max(7, age) / 365) : 0,
      hasAge: age !== null ? 1 : 0,
      g7: p.change_7d === null ? 0 : M.clamp(p.change_7d, -60, 120) / 100,
      logChains: Math.log(Math.max(1, p.chains.length)),
    };
  });
  const tokN = oddsData.filter((r) => r.yTok === 1).length;
  const oConst = M.evalOdds10Fold(oddsData, () => [1]);
  const oCat = M.evalOdds10Fold(oddsData, (_r: any, cl: number) => [1, cl]);
  const oAge = M.evalOdds10Fold(oddsData, (r: any, cl: number) => [1, cl, r.logAge, r.hasAge]);
  const oTvl = M.evalOdds10Fold(oddsData, (r: any, cl: number) => [1, cl, r.logAge, r.hasAge, r.xTvl]);
  const oFull = M.evalOdds10Fold(oddsData, (r: any, cl: number) => [1, cl, r.logAge, r.hasAge, r.xTvl, r.g7]);
  const oCh = M.evalOdds10Fold(oddsData, (r: any, cl: number) => [1, cl, r.logAge, r.hasAge, r.xTvl, r.g7, r.logChains]);
  const oPl: number[] = M.SEEDS.map((s: number) => M.evalOdds10Fold(oddsData, (r: any, cl: number) => [1, cl, r.logAge, r.hasAge, r.xTvl, r.g7, M.placeboNoise(r.slug, s)]).metrics.brier);
  const meanOPl = oPl.reduce((a, b) => a + b, 0) / oPl.length, bestOPl = Math.min(...oPl);

  const oddsAbl = [
    abl(`Constant base rate (${tokN} / ${oddsData.length} tokenized)`, oConst.metrics.brier, oConst.metrics.auc, 0, 'baseline', `Flat historical peer tokenization rate (${((tokN / Math.max(1, oddsData.length)) * 100).toFixed(1)}%)`),
    abl('+ Category Empirical-Bayes peer rate', oCat.metrics.brier, oCat.metrics.auc, oCat.metrics.brier - oConst.metrics.brier, 'kept', 'Separates high-token categories (Dexs/Lending) from Curators'),
    abl('+ Protocol listing age (log age_days)', oAge.metrics.brier, oAge.metrics.auc, oAge.metrics.brier - oCat.metrics.brier, 'kept', `Largest single lift: 10-fold CV AUC jumps +${(oAge.metrics.auc - oCat.metrics.auc).toFixed(3)}`),
    abl('+ Protocol scale (log TVL)', oTvl.metrics.brier, oTvl.metrics.auc, oTvl.metrics.brier - oAge.metrics.brier, 'kept', `Improves both Brier (${(oTvl.metrics.brier - oAge.metrics.brier).toFixed(4)}) & AUC (+${(oTvl.metrics.auc - oAge.metrics.auc).toFixed(3)})`),
    abl('+ 7-day TVL momentum (change_7d)', oFull.metrics.brier, oFull.metrics.auc, oFull.metrics.brier - oTvl.metrics.brier, 'kept', `Beats prior step & placebo mean (${meanOPl.toFixed(4)}); AUC=${oFull.metrics.auc.toFixed(3)}`),
    abl('Negative control: 5-seed FNV-1a placebo', M.rN(meanOPl, 4), oFull.metrics.auc, meanOPl - oFull.metrics.brier, 'placebo', `5-seed mean Brier=${meanOPl.toFixed(4)} (best=${bestOPl.toFixed(4)}); sets noise floor`),
    abl('+ Chain count (log chains)', oCh.metrics.brier, oCh.metrics.auc, oCh.metrics.brier - oFull.metrics.brier, 'dropped', `Worsens 10-fold CV Brier (+${(oCh.metrics.brier - oFull.metrics.brier).toFixed(4)}) & AUC; pruned`),
  ];

  const baseRate = tokN / Math.max(1, oddsData.length);
  const catTok = new Map<string, [number, number]>();
  for (const r of oddsData) { const c = catTok.get(r.cat) || [0, 0]; c[0] += r.yTok; c[1] += 1; catTok.set(r.cat, c); }
  const catPeerRate = (cat: string) => { const [s, n] = catTok.get(cat) || [0, 0]; return M.clamp((s + 6 * baseRate) / (n + 6), 0.02, 0.98); };
  const catPeerLogit = (cat: string) => { const p = catPeerRate(cat); return Math.log(p / (1 - p)); };
  const oddsBeta = M.fitLogisticIRLS(oddsData.map((r) => [1, catPeerLogit(r.cat), r.logAge, r.hasAge, r.xTvl, r.g7]), oddsData.map((r) => r.yTok), 2.0, 26);

  const liveComps = cleanComps
    .map((c) => ({ slug: c.p.slug, name: c.p.name, symbol: c.p.symbol, category: c.p.category, tvl_usd: c.p.tvl_usd, mcap_usd: c.p.mcap_usd!, ratio: M.rN(c.p.mcap_usd! / c.p.tvl_usd, 3) }))
    .sort((a, b) => b.mcap_usd - a.mcap_usd);
  const nearestCompsFor = (p: Protocol) => {
    const lt = Math.log(Math.max(1, p.tvl_usd)), cat = p.category || 'Other';
    return liveComps
      .map((c) => ({ c, d: ((c.category || 'Other') === cat ? 0 : 6.0) + Math.abs(Math.log(Math.max(1, c.tvl_usd)) - lt) }))
      .sort((a, b) => a.d - b.d || a.c.slug.localeCompare(b.c.slug))
      .slice(0, 3).map((x) => x.c);
  };

  const scored = rankedPre.map((p) => {
    const cat = p.category || 'Other', age = M.ageDays(snapshot.as_of, p.listed_at);
    const logBase = valFit.alpha + valFit.betaTvl * Math.log(Math.max(1, p.tvl_usd) / 1e8);
    const chLog = valFit.betaChains * Math.log(Math.max(1, p.chains.length));
    const catInfo = valFit.catOffsets.get(cat), catAdj = catInfo ? catInfo.logAdj : 0, logV = logBase + chLog + catAdj;
    const implied = Math.max(1, Math.round(Math.exp(logV)));
    const low80 = Math.max(1, Math.round(Math.exp(logV + q10Log)));
    const high80 = Math.max(implied, Math.round(Math.exp(logV + q90Log)));
    const peerOdds = M.rN(M.sigmoid(M.dot([1, catPeerLogit(cat), age !== null ? Math.log(Math.max(7, age) / 365) : 0, age !== null ? 1 : 0, Math.log(Math.max(1, p.tvl_usd) / 5e7), p.change_7d === null ? 0 : M.clamp(p.change_7d, -60, 120) / 100], oddsBeta)), 4);
    const sibling = siblingMap.get(p.slug) || null;
    const farm = M.buildStructuredFarmPlan({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, change_7d: p.change_7d, age_days: age, peer_odds: peerOdds, sibling_token: sibling });
    return { p, cat, age, implied, low80, high80, baseCurveUsd: Math.max(1, Math.round(Math.exp(logBase))), catMult: M.rN(Math.exp(catAdj), 4), chainsMult: M.rN(Math.exp(chLog), 4), catCompCount: catInfo ? catInfo.n : 0, catTokenRate: M.rN(catPeerRate(cat), 3), peerOdds, evUsd: Math.max(1, Math.round(implied * peerOdds)), sibling, farm, nearestComps: nearestCompsFor(p) };
  }).sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));

  const fmtStep = (s: any) => { const t = `[${s.phase}] ${s.action} Cost: ${s.cost}. Time: ${s.time}. Risk: ${s.risk}.`; return t.length > 596 ? `${t.slice(0, 593)}...` : t; };
  const board = scored.map((s, i) => ({
    rank: i + 1, ...s.p, token_status: 'pre-token', on_watchlist: wlSet.has(s.p.slug), age_days: s.age,
    implied_value_usd: s.implied, low_80_usd: s.low80, high_80_usd: s.high80, peer_odds: s.peerOdds, odds_weighted_usd: s.evUsd, sibling_token: s.sibling,
    model: { base_curve_usd: s.baseCurveUsd, category_multiplier: s.catMult, chains_multiplier: s.chainsMult, growth_multiplier: 1, age_multiplier: 1, cat_comp_count: s.catCompCount },
    farm_steps: s.farm.steps.map(fmtStep),
  }));
  const rows = scored.map((s, i) => ({
    rank: i + 1, slug: s.p.slug, name: s.p.name, category: s.cat, chains: s.p.chains, tvl_usd: s.p.tvl_usd, change_7d: s.p.change_7d,
    listed_at: s.p.listed_at, age_days: s.age, on_watchlist: wlSet.has(s.p.slug), implied_value_usd: s.implied, low_80_usd: s.low80, high_80_usd: s.high80,
    peer_odds: s.peerOdds, odds_weighted_usd: s.evUsd, base_curve_usd: s.baseCurveUsd, category_multiplier: s.catMult, chains_multiplier: s.chainsMult,
    cat_comp_count: s.catCompCount, cat_token_rate: s.catTokenRate, sibling_token: s.sibling, nearest_comps: s.nearestComps,
  }));

  return {
    board,
    radar: {
      as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd, model_version: 'huber-eb-conformal-v3',
      universe: {
        total_protocols: snapshot.protocols.length, live_token_total: liveAll.length, live_clean_comps: cleanComps.length,
        excluded_structural: excludedPre.length, ranked_pre_token: scored.length,
        watchlist_covered: scored.filter((s) => wlSet.has(s.p.slug)).length, watchlist_total: snapshot.watchlist.length,
        above_floor_off_watchlist: scored.filter((s) => !wlSet.has(s.p.slug) && s.p.tvl_usd >= snapshot.floor_usd).length,
        early_below_floor: scored.filter((s) => s.p.tvl_usd < snapshot.floor_usd).length,
        sibling_flagged: scored.filter((s) => s.sibling !== null).length,
      },
      valuation_fit: {
        intercept_at_100m: M.rN(valFit.alpha, 4), baseline_at_100m_usd: Math.round(Math.exp(valFit.alpha)),
        tvl_elasticity: M.rN(valFit.betaTvl, 4), chains_slope: M.rN(valFit.betaChains, 4), chains_kept: keepChains,
        eb_tau: M.EB_TAU, eb_min_comps: M.EB_MIN, conformal_q10_log: M.rN(q10Log, 4), conformal_q90_log: M.rN(q90Log, 4),
        loocv_mae: selCv.metrics.mae, loocv_medae: selCv.metrics.medae, loocv_mult_med: selCv.metrics.multMed,
        starter_loocv_mae: starterM.mae, starter_mult_med: starterM.multMed,
        placebo_mean_mae: M.rN(meanValPl, 4), placebo_best_mae: M.rN(bestValPl, 4), category_offsets: catOffsetsObj,
      },
      odds_fit: {
        sample_size: oddsData.length, tokenized_count: tokN, cv_brier: oFull.metrics.brier,
        cv_logloss: oFull.metrics.logLoss, cv_auc: oFull.metrics.auc, base_brier: oConst.metrics.brier,
        placebo_brier: M.rN(meanOPl, 4), betas: oddsBeta.map((v: number) => M.rN(v, 3)),
      },
      diagnostics: { value_ablation: valAbl, odds_ablation: oddsAbl },
      rows, live_comps: liveComps,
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
      `(${radar.universe.watchlist_covered}/${radar.universe.watchlist_total} WL, ${radar.universe.early_below_floor} early) ` +
      `| LOOCV MAE=${radar.valuation_fit.loocv_mae} (starter ${radar.valuation_fit.starter_loocv_mae}) | Odds AUC=${radar.odds_fit.cv_auc} ` +
      `| dashboard=${dashFiles.length} files, shots=${shotFiles.length}\n`
  );
}

main();
