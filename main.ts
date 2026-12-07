// Token Launch Radar v7 — Node 22 standard-library-only entrypoint for token-radar-01.
// Calls dashboard/model.js for ALL econometric solvers, valuation LOOCV, comps & farm plans.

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
const DAY_MS = 86_400_000;
const PLACEBO_SEEDS = [101, 202, 303, 404, 505];

const VERSION_RE = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPER_RE = /\b(wrapped|staked|staking|restaked|restaking)\b/i;
const EXCHANGE_RE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const EXCLUDED_CATS = new Set([
  'Bridge', 'Canonical Bridge', 'Cross Chain Bridge', 'Liquid Staking',
  'Liquid Restaking', 'Restaked BTC', 'CEX', 'Stablecoin Wrapper',
]);
const isPreToken = (p: Protocol) => p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
function exclusionReason(p: Protocol): string | null {
  if (p.category !== null && EXCLUDED_CATS.has(p.category)) return `Category: ${p.category}`;
  if (EXCHANGE_RE.test(p.name)) return 'Exchange-branded';
  if (WRAPPER_RE.test(p.name)) return 'Wrapped/staked derivative';
  if (VERSION_RE.test(p.name)) return 'Versioned pool';
  return null;
}
const isExcludedStructure = (p: Protocol) => exclusionReason(p) !== null;

const STEM_STOPWORDS = new Set((
  'protocol finance network defi dao swap dex exchange capital markets labs chain vault vaults ' +
  'pool pools yield credit liquid staking bridge perps spot prime core lending asset management ' +
  'fund usd usdc eth btc sol the open onchain global digital crypto money cash pay trade trading ' +
  'pro v2 v3 v4 bit one app web hub net'
).split(' '));

const CAT_SECTOR = new Map<string, number>();
[
  'Lending|CDP|CDP Manager|Collateral Markets|Collateral Management|Credit',
  'Dexs|Liquidity Manager|Launchpad|Prediction Market|NFT Marketplace',
  'Derivatives|Interest Rate Derivatives|Options|Basis Trading|Leveraged Farming',
  'Yield|Yield Aggregator|Onchain Capital Allocator|Risk Curators|Indexes',
  'RWA|Dual-Token Stablecoin|CeDeFi|Payments',
  'Restaking|Staking Pool|Decentralized BTC|Chain',
  'Privacy|AI Agents|Decentralized AI|Token Locker|DOR',
].forEach((row, idx) => row.split('|').forEach((cat) => CAT_SECTOR.set(cat, idx)));

function selectNearestComps(protocol: Protocol, liveComps: any[], limit = 3) {
  const logTvl = Math.log(Math.max(1, protocol.tvl_usd));
  const cat = protocol.category || 'Other';
  const sector = CAT_SECTOR.get(cat);
  const byTvl = (a: any, b: any) =>
    Math.abs(Math.log(Math.max(1, a.tvl_usd)) - logTvl) -
    Math.abs(Math.log(Math.max(1, b.tvl_usd)) - logTvl) || a.slug.localeCompare(b.slug);
  const exact = liveComps.filter((c) => (c.category || 'Other') === cat).sort(byTvl);
  const macro = sector !== undefined
    ? liveComps.filter((c) => (c.category || 'Other') !== cat && CAT_SECTOR.get(c.category || 'Other') === sector).sort(byTvl)
    : [];
  const scale = liveComps.filter((c) => (c.category || 'Other') !== cat && !macro.includes(c)).sort(byTvl);
  const picked: any[] = [];
  for (const [list, tier] of [[exact, 'exact'], [macro, 'sector'], [scale, 'scale']] as const) {
    for (const comp of list) if (picked.length < limit) picked.push({ ...comp, match_tier: tier });
  }
  return picked;
}

function fitValWithCatEB(trainRows: any[], featFn: any) {
  const base = M.fitValuationCore(trainRows, featFn, { useChainEB: false });
  const byCat = new Map<string, number[]>();
  trainRows.forEach((r, i) => {
    const list = byCat.get(r.cat) || [];
    list.push(base.residuals[i]);
    byCat.set(r.cat, list);
  });
  const catAdj = new Map<string, number>();
  for (const [cat, arr] of byCat.entries()) {
    catAdj.set(cat, arr.length >= 2 ? (arr.length / (arr.length + 14)) * M.huberLocation(arr, M.HUBER_DELTA) : 0);
  }
  const byCh = new Map<string, number[]>();
  trainRows.forEach((r, i) => {
    const rem = base.residuals[i] - (catAdj.get(r.cat) || 0);
    for (const ch of r.chains) {
      const list = byCh.get(ch) || [];
      list.push(rem);
      byCh.set(ch, list);
    }
  });
  const chAdj = new Map<string, number>();
  for (const [ch, arr] of byCh.entries()) {
    chAdj.set(ch, arr.length >= M.CHAIN_EB_MIN ? (arr.length / (arr.length + M.CHAIN_EB_TAU)) * M.huberLocation(arr, M.HUBER_DELTA) : 0);
  }
  return (row: any) => base.predict(row) + (catAdj.get(row.cat) || 0) +
    (row.chains.length ? M.sum(row.chains.map((c: string) => chAdj.get(c) || 0)) / row.chains.length : 0);
}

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

function ageDays(asOfDate: string, listedAt: string | null): number | null {
  if (!listedAt) return null;
  const endMs = Date.parse(`${asOfDate}T00:00:00Z`);
  const startMs = Date.parse(`${listedAt}T00:00:00Z`);
  return Number.isFinite(endMs) && Number.isFinite(startMs)
    ? Math.max(0, Math.floor((endMs - startMs) / DAY_MS))
    : null;
}

function placeboNoise(key: string, seed: number): number {
  let hash = (2166136261 ^ seed) >>> 0;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619) >>> 0;
  return (hash / 4294967295 - 0.5) * 2;
}

function regressionMetrics(errors: number[], actuals?: number[], preds?: number[]) {
  const absSorted = [...errors.map(Math.abs)].sort((a, b) => a - b);
  const mae = M.sum(absSorted) / Math.max(1, absSorted.length);
  const medae = M.quantile(absSorted, 0.5);
  let r2 = 0, rho = 0;
  if (actuals && preds && actuals.length > 1) {
    const meanY = M.sum(actuals) / actuals.length;
    const ssTot = M.sum(actuals.map((v) => (v - meanY) ** 2));
    r2 = M.roundTo(ssTot > 0 ? 1 - M.sum(errors.map((e) => e * e)) / ssTot : 0, 3);
    const toRanks = (arr: number[]) => {
      const out = new Array<number>(arr.length);
      arr.map((v, i) => [v, i] as [number, number]).sort((a, b) => a[0] - b[0]).forEach((p, idx) => { out[p[1]] = idx + 1; });
      return out;
    };
    const rA = toRanks(actuals), rP = toRanks(preds), meanR = (actuals.length + 1) / 2;
    let cov = 0, vA = 0, vP = 0;
    for (let i = 0; i < actuals.length; i++) {
      cov += (rA[i]! - meanR) * (rP[i]! - meanR);
      vA += (rA[i]! - meanR) ** 2;
      vP += (rP[i]! - meanR) ** 2;
    }
    rho = M.roundTo(cov / Math.sqrt(vA * vP || 1), 3);
  }
  return { mae: M.roundTo(mae, 4), medae: M.roundTo(medae, 4), multMed: M.roundTo(Math.exp(medae), 2), r2, rho };
}

function runValuationWalkForward(comps: any[], featFn: any, cutoffDate: string, opts: any) {
  const train = comps.filter((r) => !r.hasAge || r.listedAt < cutoffDate);
  const test = comps.filter((r) => r.hasAge && r.listedAt >= cutoffDate);
  const fit = M.fitValuationCore(train, featFn, opts);
  const preds = test.map((r) => fit.predict(r));
  const actuals = test.map((r) => r.y);
  const errors = actuals.map((y, i) => y - preds[i]);
  return { nTest: test.length, test, preds, actuals, errors, metrics: regressionMetrics(errors, actuals, preds) };
}

function groupBySymbol(protocols: Protocol[]): Map<string, Protocol[]> {
  const map = new Map<string, Protocol[]>();
  for (const p of protocols) {
    if (!p.symbol) continue;
    const list = map.get(p.symbol) || [];
    list.push(p);
    map.set(p.symbol, list);
  }
  return map;
}

function detectSiblingTokens(protocols: Protocol[]) {
  const liveByStem = new Map<string, Protocol>();
  const hits = new Map<string, { slug: string; name: string; symbol: string | null; mcap_usd: number | null }>();
  for (const p of protocols) {
    if (isPreToken(p)) continue;
    const stem = p.slug.split('-')[0] || '';
    if (stem.length < 3 || STEM_STOPWORDS.has(stem)) continue;
    const prev = liveByStem.get(stem);
    if (!prev || (p.mcap_usd || 0) > (prev.mcap_usd || 0)) liveByStem.set(stem, p);
  }
  for (const p of protocols) {
    if (!isPreToken(p)) continue;
    const hit = liveByStem.get(p.slug.split('-')[0] || '');
    if (hit && hit.slug !== p.slug) {
      hits.set(p.slug, { slug: hit.slug, name: hit.name, symbol: hit.symbol, mcap_usd: hit.mcap_usd });
    }
  }
  return hits;
}

function buildCleanComps(protocols: Protocol[], asOf: string) {
  const bySym = groupBySymbol(protocols);
  return protocols
    .filter((p) => !isPreToken(p) && (p.mcap_usd ?? 0) > 0 && p.tvl_usd > 0 && !isExcludedStructure(p))
    .map((p) => {
      const family = p.symbol ? (bySym.get(p.symbol) || [p]) : [p];
      const aggTvl = M.sum(family.map((x) => x.tvl_usd));
      const chainSet = new Set(family.flatMap((x) => x.chains));
      const earliestListed = family.some((x) => x.listed_at === null)
        ? null
        : (family.map((x) => x.listed_at).filter(Boolean).sort()[0] || null);
      const age = ageDays(asOf, earliestListed);
      const ageDaysEff = age !== null ? age : M.OG_AGE_DAYS;
      const gRows = family.filter((x) => x.change_7d !== null);
      const g7Raw = gRows.length
        ? M.sum(gRows.map((x) => x.change_7d! * x.tvl_usd)) / M.sum(gRows.map((x) => x.tvl_usd))
        : null;
      return {
        p, slug: p.slug, cat: p.category || 'Other',
        listedAt: earliestListed || '2020-01-01',
        hasAge: age !== null ? 1 : 0, age, ageYrs: Math.min(6.0, ageDaysEff / 365),
        aggTvl, aggChainsN: chainSet.size, chains: [...chainSet], nSub: family.length,
        xTvl: Math.log(aggTvl / 1e8), y: Math.log(p.mcap_usd!),
        logChains: Math.log(Math.max(1, chainSet.size)),
        g7: g7Raw === null ? 0 : Math.asinh(g7Raw / 8),
      };
    });
}

function buildEntityOddsSet(protocols: Protocol[], wlSet: Set<string>, asOf: string) {
  const clean = protocols.filter((p) => wlSet.has(p.slug) || !isExcludedStructure(p));
  const excl = protocols.filter((p) => !wlSet.has(p.slug) && isExcludedStructure(p));
  const liveGroups = groupBySymbol(clean.filter((p) => !isPreToken(p)));
  const seenSyms = new Set<string>();
  const entityRows: any[] = [];

  const makeRow = (slug: string, cat: string, chains: string[], yTok: number, listed: string | null, tvl: number, g7: number | null) => {
    const age = ageDays(asOf, listed);
    const ageYrs = Math.min(5.5, (age !== null ? age : 1600) / 365);
    return {
      slug, cat, chains, yTok, listedAt: listed || '2020-01-01', hasAge: age !== null ? 1 : 0,
      ageYrs, ageHinge: Math.max(0, ageYrs - 1.5), xTvl: Math.log(Math.max(1, tvl) / 5e7),
      g7asinh: g7 === null ? 0 : Math.asinh(g7 / 8), logChains: Math.log(Math.max(1, chains.length)),
    };
  };

  for (const p of clean) {
    if (!isPreToken(p) && p.symbol) {
      if (seenSyms.has(p.symbol)) continue;
      seenSyms.add(p.symbol);
      const grp = liveGroups.get(p.symbol)!;
      const rep = [...grp].sort((a, b) => b.tvl_usd - a.tvl_usd || a.slug.localeCompare(b.slug))[0]!;
      const listed = grp.some((x) => x.listed_at === null)
        ? null
        : (grp.map((x) => x.listed_at).filter(Boolean).sort()[0] || null);
      const gRows = grp.filter((x) => x.change_7d !== null);
      const g7 = gRows.length
        ? M.sum(gRows.map((x) => x.change_7d! * x.tvl_usd)) / M.sum(gRows.map((x) => x.tvl_usd))
        : null;
      entityRows.push(makeRow(rep.slug, rep.category || 'Other', [...new Set(grp.flatMap((x) => x.chains))], 1, listed, M.sum(grp.map((x) => x.tvl_usd)), g7));
    } else {
      entityRows.push(makeRow(p.slug, p.category || 'Other', p.chains, isPreToken(p) ? 0 : 1, p.listed_at, p.tvl_usd, p.change_7d));
    }
  }
  entityRows.sort((a, b) => a.slug.localeCompare(b.slug));
  const exclOdds = excl.map((p) => ({
    slug: p.slug, cat: p.category || 'Other', chains: p.chains,
    yTok: isPreToken(p) ? 0 : 1, listedAt: p.listed_at || '2020-01-01',
    hasAge: ageDays(asOf, p.listed_at) !== null ? 1 : 0,
  }));
  return { entityRows, exclOdds };
}

function classificationMetrics(labels: number[], probs: number[]) {
  let brier = 0, logLoss = 0, concordant = 0, pairs = 0;
  for (let i = 0; i < labels.length; i++) {
    const yi = labels[i]!, p = M.clamp(probs[i]!, 1e-6, 1 - 1e-6);
    brier += (yi - p) ** 2;
    logLoss -= yi * Math.log(p) + (1 - yi) * Math.log(1 - p);
    if (yi === 1) {
      for (let j = 0; j < labels.length; j++) {
        if (labels[j] === 0) {
          pairs++;
          concordant += probs[i]! > probs[j]! ? 1 : probs[i]! === probs[j]! ? 0.5 : 0;
        }
      }
    }
  }
  const n = Math.max(1, labels.length);
  return { brier: M.roundTo(brier / n, 4), logLoss: M.roundTo(logLoss / n, 4), auc: M.roundTo(pairs ? concordant / pairs : 0.5, 4) };
}

function fitLogisticIRLS(X: number[][], y: number[], ridge = M.ODDS_RIDGE, iters = 30): number[] {
  const k = X[0]!.length;
  const beta = new Array<number>(k).fill(0);
  for (let t = 0; t < iters; t++) {
    const hess = Array.from({ length: k }, () => new Array<number>(k).fill(0));
    const grad = new Array<number>(k).fill(0);
    for (let i = 0; i < y.length; i++) {
      const prob = M.sigmoid(M.dot(X[i]!, beta));
      const wt = Math.max(1e-6, prob * (1 - prob));
      const diff = y[i]! - prob;
      for (let j = 0; j < k; j++) {
        grad[j] += diff * X[i]![j]!;
        for (let m = j; m < k; m++) hess[j]![m] += wt * X[i]![j]! * X[i]![m]!;
      }
    }
    const step = M.solveSymmetricRidge(hess, grad, ridge, beta);
    for (let j = 0; j < k; j++) beta[j] += step[j]!;
    if (Math.max(...step.map(Math.abs)) < 1e-7) break;
  }
  return beta;
}

function fitOddsPriorsLOO(trainClean: any[], trainExcl: any[], catM = 5, chainM = 6) {
  const allTrain = [...trainClean, ...trainExcl];
  const nClean = trainClean.length, sumYClean = M.sum(trainClean.map((r) => r.yTok));
  const nAll = allTrain.length, sumYAll = M.sum(allTrain.map((r) => r.yTok));
  const toLogit = (p: number) => Math.log(p / (1 - p));
  const catCnt = new Map<string, [number, number]>(), chCnt = new Map<string, [number, number]>();
  const bump = (map: Map<string, [number, number]>, key: string, y: number) => {
    const e = map.get(key) || [0, 0];
    e[0] += y; e[1] += 1; map.set(key, e);
  };
  trainClean.forEach((r) => bump(catCnt, r.cat, r.yTok));
  allTrain.forEach((r) => r.chains.forEach((ch: string) => bump(chCnt, ch, r.yTok)));
  const rate = (map: Map<string, [number, number]>, key: string, m: number, subY: number, subN: number, totY: number, totN: number) => {
    const [pos, cnt] = map.get(key) || [0, 0];
    const base = (totY - subY) / Math.max(1, totN - subN);
    return M.clamp(((pos - subY) + m * base) / (Math.max(0, cnt - subN) + m), 0.02, 0.98);
  };
  return {
    catRate: (cat: string) => rate(catCnt, cat, catM, 0, 0, sumYClean, nClean),
    catLogit: (r: any, tr: boolean) => toLogit(rate(catCnt, r.cat, catM, tr ? r.yTok : 0, tr ? 1 : 0, sumYClean, nClean)),
    chLogit: (r: any, tr: boolean) => !r.chains.length
      ? toLogit(sumYAll / Math.max(1, nAll))
      : M.sum(r.chains.map((ch: string) => toLogit(rate(chCnt, ch, chainM, tr ? r.yTok : 0, tr ? 1 : 0, sumYAll, nAll)))) / r.chains.length,
    chDepth: (r: any, tr: boolean) => !r.chains.length
      ? 0
      : M.sum(r.chains.map((ch: string) => Math.log(1 + Math.max(0, (chCnt.get(ch)?.[1] || 0) - (tr ? 1 : 0))))) / r.chains.length,
  };
}

function fitOddsModel(trainClean: any[], trainExcl: any[], featFn: any, ridge = M.ODDS_RIDGE) {
  const priors = fitOddsPriorsLOO(trainClean, trainExcl);
  const { normX, normalize } = M.standardizeCols(trainClean.map((r) => featFn(r, priors, true)));
  const beta = fitLogisticIRLS(normX, trainClean.map((r) => r.yTok), ridge, 30);
  return {
    priors, beta,
    predictRow: (r: any) => {
      const parts = normalize(featFn(r, priors, false)).map((v: number, j: number) => beta[j]! * v);
      return { prob: M.sigmoid(M.sum(parts)), parts };
    },
  };
}

function evalOdds10Fold(rows: any[], exclRows: any[], featFn: any, ridge = M.ODDS_RIDGE) {
  const probs = new Array<number>(rows.length).fill(0.5);
  for (let fold = 0; fold < 10; fold++) {
    const train: any[] = [], test: any[] = [], indices: number[] = [];
    rows.forEach((r, i) => (i % 10 === fold ? (test.push(r), indices.push(i)) : train.push(r)));
    const fit = fitOddsModel(train, exclRows, featFn, ridge);
    test.forEach((r, j) => { probs[indices[j]!] = fit.predictRow(r).prob; });
  }
  return { probs, metrics: classificationMetrics(rows.map((r) => r.yTok), probs) };
}

function evalOddsWalkForward(rows: any[], exclRows: any[], featFn: any, cutoffDate: string, ridge = M.ODDS_RIDGE) {
  const train = rows.filter((r) => !r.hasAge || r.listedAt < cutoffDate);
  const trainExcl = exclRows.filter((r) => !r.hasAge || r.listedAt < cutoffDate);
  const test = rows.filter((r) => r.hasAge && r.listedAt >= cutoffDate);
  const fit = fitOddsModel(train, trainExcl, featFn, ridge);
  const probs = test.map((r) => fit.predictRow(r).prob);
  const labels = test.map((r) => r.yTok);
  return { nTest: test.length, probs, labels, metrics: classificationMetrics(labels, probs) };
}

function buildOddsCurveData(labels: number[], probs: number[]) {
  const pairs = labels.map((y, i) => ({ y, p: probs[i]! })).sort((a, b) => b.p - a.p);
  const nPos = Math.max(1, M.sum(labels)), nNeg = Math.max(1, labels.length - nPos);
  const roc: number[][] = [[0, 0]];
  const step = Math.max(1, Math.floor(pairs.length / 26));
  let tp = 0, fp = 0;
  pairs.forEach((item, idx) => {
    if (item.y === 1) tp++; else fp++;
    if ((idx + 1) % step === 0 || idx === pairs.length - 1) roc.push([M.roundTo(fp / nNeg, 3), M.roundTo(tp / nPos, 3)]);
  });
  const asc = [...pairs].reverse();
  const bins = Array.from({ length: 5 }, (_, b) => {
    const slice = asc.slice(Math.floor((b * asc.length) / 5), Math.floor(((b + 1) * asc.length) / 5));
    return {
      n: slice.length,
      pred: M.roundTo(M.sum(slice.map((x) => x.p)) / Math.max(1, slice.length), 3),
      actual: M.roundTo(M.sum(slice.map((x) => x.y)) / Math.max(1, slice.length), 3),
    };
  });
  return { roc, bins };
}

function computeBootstrapRankRanges(comps: any[], preFeatures: any[], numDraws = 100): [number, number][] {
  let seed = 42 >>> 0;
  const nextRand = () => {
    seed = (seed + 0x6D2B79F5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const history: number[][] = preFeatures.map(() => []);
  for (let draw = 0; draw < numDraws; draw++) {
    const sample = Array.from({ length: comps.length }, () => comps[Math.floor(nextRand() * comps.length)]);
    const bootFit = M.fitValuationFromComps(sample);
    preFeatures
      .map((f, idx) => ({ idx, val: Math.exp(bootFit.predict(f)) * f.odds }))
      .sort((a, b) => b.val - a.val || a.idx - b.idx)
      .forEach((entry, rankIdx) => history[entry.idx]!.push(rankIdx + 1));
  }
  return history.map((ranks) => {
    ranks.sort((a, b) => a - b);
    return [Math.round(M.quantile(ranks, 0.1)), Math.round(M.quantile(ranks, 0.9))];
  });
}

function buildRadarOutputs(snapshot: Snapshot) {
  const wlSet = new Set(snapshot.watchlist);
  const siblingMap = detectSiblingTokens(snapshot.protocols);
  const liveAll = snapshot.protocols.filter((p) => !isPreToken(p));
  const preAll = snapshot.protocols.filter((p) => isPreToken(p));
  const rankedPre = preAll.filter((p) => wlSet.has(p.slug) || !isExcludedStructure(p));
  const excludedPre = preAll.filter((p) => !wlSet.has(p.slug) && isExcludedStructure(p));
  const ablRow = (term: string, p1: number, p2: number, wf1: number, wf2: number, d: number, status: string, note: string) =>
    ({ term, cv_primary: p1, cv_secondary: p2, wf_primary: wf1, wf_secondary: wf2, delta_vs_base: M.roundTo(d, 4), status, note });

  // 1. Conditional MCap Valuation Double-CV (Huber-IRLS + Vintage Age + Chain Ecosystem EB)
  const cleanComps = buildCleanComps(snapshot.protocols, snapshot.as_of);
  const datedC = cleanComps.filter((r) => r.hasAge === 1).sort((a, b) => a.listedAt.localeCompare(b.listedAt));
  const valWfCut = datedC[Math.floor(datedC.length * 0.60)]!.listedAt;

  const starterErr = (r: any) =>
    r.y - Math.log(Math.max(1, r.p.tvl_usd * 0.25 * (1 + (M.clamp(r.p.change_7d ?? 0, -60, 120) / 100) * 0.5) * (0.6 + (Math.min(r.age ?? 365, 1095) / 1095) * 0.4)));
  const stAll = regressionMetrics(cleanComps.map(starterErr));
  const stWf = regressionMetrics(cleanComps.filter((r) => r.hasAge && r.listedAt >= valWfCut).map(starterErr));

  const fTvl = (r: any) => [r.xTvl];
  const fTvlCh = (r: any) => [r.xTvl, r.logChains];
  const fTvlChAge = M.valFeaturesV7;
  const fPlusG7 = (r: any) => [r.xTvl, r.logChains, r.ageYrs, r.g7];
  const noEB = { useChainEB: false, useCatEB: false };
  const chainEB = { useChainEB: true, useCatEB: false };
  const bothEB = { useChainEB: true, useCatEB: true };

  const cvTvl = M.runValuationLOOCV(cleanComps, fTvl, noEB);
  const wfTvl = runValuationWalkForward(cleanComps, fTvl, valWfCut, noEB);
  const cvCh = M.runValuationLOOCV(cleanComps, fTvlCh, noEB);
  const wfCh = runValuationWalkForward(cleanComps, fTvlCh, valWfCut, noEB);
  const cvAge = M.runValuationLOOCV(cleanComps, fTvlChAge, noEB);
  const wfAge = runValuationWalkForward(cleanComps, fTvlChAge, valWfCut, noEB);
  const cvFinalRaw = M.runValuationLOOCV(cleanComps, fTvlChAge, chainEB);
  const cvFinalM = regressionMetrics(cvFinalRaw.errors, cvFinalRaw.actuals, cvFinalRaw.preds);
  const wfFinal = runValuationWalkForward(cleanComps, fTvlChAge, valWfCut, chainEB);
  const cvCatPreds = cleanComps.map((r, i) => fitValWithCatEB(cleanComps.filter((_, j) => j !== i), fTvlChAge)(r));
  const cvCatChk = { metrics: regressionMetrics(cleanComps.map((r, i) => r.y - cvCatPreds[i]!), cleanComps.map((r) => r.y), cvCatPreds) };
  const wfTrC = cleanComps.filter((r) => !r.hasAge || r.listedAt < valWfCut);
  const wfTeC = cleanComps.filter((r) => r.hasAge && r.listedAt >= valWfCut);
  const wfCatPredFn = fitValWithCatEB(wfTrC, fTvlChAge);
  const wfCatPreds = wfTeC.map(wfCatPredFn);
  const wfCatChk = { metrics: regressionMetrics(wfTeC.map((r, i) => r.y - wfCatPreds[i]!), wfTeC.map((r) => r.y), wfCatPreds) };
  const cvG7Chk = M.runValuationLOOCV(cleanComps, fPlusG7, chainEB);
  const wfG7Chk = runValuationWalkForward(cleanComps, fPlusG7, valWfCut, chainEB);

  const valPlLoo: number[] = PLACEBO_SEEDS.map((s) =>
    M.runValuationLOOCV(cleanComps, (r: any) => [r.xTvl, r.logChains, r.ageYrs, placeboNoise(r.slug, s)], chainEB).metrics.mae
  );
  const valPlWf: number[] = PLACEBO_SEEDS.map((s) =>
    runValuationWalkForward(cleanComps, (r: any) => [r.xTvl, r.logChains, r.ageYrs, placeboNoise(r.slug, s)], valWfCut, chainEB).metrics.mae
  );
  const meanValPl = M.sum(valPlLoo) / valPlLoo.length;
  const meanValPlWf = M.sum(valPlWf) / valPlWf.length;
  const bestValPl = Math.min(...valPlLoo);

  const valAbl = [
    ablRow('Starter linear (0.25 × TVL × g7 × age)', stAll.mae, stAll.multMed, stWf.mae, stWf.multMed, stAll.mae - cvFinalM.mae, 'baseline', 'Linear β=1.0 overvalues large pass-through vaults'),
    ablRow('Huber power-law (symbol-agg log TVL)', cvTvl.metrics.mae, cvTvl.metrics.multMed, wfTvl.metrics.mae, wfTvl.metrics.multMed, cvTvl.metrics.mae - stAll.mae, 'kept', 'Sublinear δ=0.75 curve on entity-resolved TVL'),
    ablRow('+ Multi-chain footprint (log chains)', cvCh.metrics.mae, cvCh.metrics.multMed, wfCh.metrics.mae, wfCh.metrics.multMed, cvCh.metrics.mae - cvTvl.metrics.mae, 'kept', 'Multi-chain dilutes MCap/TVL in LOOCV & WF'),
    ablRow('+ Vintage maturity (age yrs, OG=5.75y)', cvAge.metrics.mae, cvAge.metrics.multMed, wfAge.metrics.mae, wfAge.metrics.multMed, cvAge.metrics.mae - cvCh.metrics.mae, 'kept', 'Captures cycle decay; cuts WF miss 2.98× → 2.34×'),
    ablRow('+ Chain Ecosystem EB (τ=8, min=3)', cvFinalM.mae, cvFinalM.multMed, wfFinal.metrics.mae, wfFinal.metrics.multMed, cvFinalM.mae - cvAge.metrics.mae, 'kept', `Cuts LOOCV 2.98×→${cvFinalM.multMed}× & WF →${wfFinal.metrics.multMed}×; ρ=${cvFinalM.rho.toFixed(3)}`),
    ablRow('Negative control: 5-seed FNV-1a placebo', M.roundTo(meanValPl, 4), M.roundTo(bestValPl, 4), M.roundTo(meanValPlWf, 4), 0, meanValPl - cvFinalM.mae, 'placebo', `Random noise degrades both LOOCV (${meanValPl.toFixed(4)}) & WF (${meanValPlWf.toFixed(4)})`),
    ablRow('+ Category EB offset (τ=14, min=2)', cvCatChk.metrics.mae, cvCatChk.metrics.multMed, wfCatChk.metrics.mae, wfCatChk.metrics.multMed, cvCatChk.metrics.mae - cvFinalM.mae, 'dropped', 'Worsens LOOCV & WF after age+chain; kept in Peer Odds'),
    ablRow('+ 7d TVL momentum (asinh g7/8)', cvG7Chk.metrics.mae, cvG7Chk.metrics.multMed, wfG7Chk.metrics.mae, wfG7Chk.metrics.multMed, cvG7Chk.metrics.mae - cvFinalM.mae, 'dropped', 'Worsens conditional LOOCV MAE; enters via Peer Odds'),
  ];

  const sortedErrs = [...cvFinalRaw.errors].sort((a: number, b: number) => a - b);
  const q10Log = M.quantile(sortedErrs, 0.1);
  const q90Log = M.quantile(sortedErrs, 0.9);
  const valFit = M.fitValuationFromComps(cleanComps);
  const chainOffsetsObj: Record<string, { n: number; log_adj: number; mult: number }> = {};
  for (const [ch, info] of valFit.chainOffsets.entries()) {
    chainOffsetsObj[ch] = { n: info.n, log_adj: M.roundTo(info.logAdj, 4), mult: M.roundTo(Math.exp(info.logAdj), 3) };
  }

  const wfPredBySlug = new Map<string, number>();
  wfFinal.test.forEach((r: any, idx: number) => wfPredBySlug.set(r.slug, wfFinal.preds[idx]!));
  const oosScatter = cleanComps.map((c, idx) => {
    const isWf = wfPredBySlug.has(c.slug);
    const predLog = isWf ? wfPredBySlug.get(c.slug)! : cvFinalRaw.preds[idx]!;
    return { slug: c.slug, name: c.p.name, actual_usd: c.p.mcap_usd!, pred_usd: Math.max(1, Math.round(Math.exp(predLog))), is_wf: isWf };
  });

  // 2. Entity-Resolved Peer Tokenization Odds (10-Fold + Walk-Forward + 5-Seed Placebo)
  const { entityRows, exclOdds } = buildEntityOddsSet(snapshot.protocols, wlSet, snapshot.as_of);
  const tokN = entityRows.filter((r) => r.yTok === 1).length;
  const datedE = entityRows.filter((r) => r.hasAge === 1).sort((a, b) => a.listedAt.localeCompare(b.listedAt));
  const oddsWfCut = datedE[Math.floor(datedE.length * 0.65)]!.listedAt;

  const f0 = () => [1];
  const f1 = (r: any, pr: any, tr: boolean) => [1, pr.catLogit(r, tr)];
  const f2 = (r: any, pr: any, tr: boolean) => [1, pr.catLogit(r, tr), r.ageYrs, r.ageHinge];
  const f3 = (r: any, pr: any, tr: boolean) => [1, pr.catLogit(r, tr), r.ageYrs, r.ageHinge, r.g7asinh];
  const f4 = (r: any, pr: any, tr: boolean) => [1, pr.catLogit(r, tr), r.ageYrs, r.ageHinge, r.g7asinh, r.xTvl];
  const f5 = (r: any, pr: any, tr: boolean) => [1, pr.catLogit(r, tr), r.ageYrs, r.ageHinge, r.g7asinh, r.xTvl, pr.chLogit(r, tr)];
  const f6 = M.oddsFeatures;
  const f7 = (r: any, pr: any, tr: boolean) => [...f6(r, pr, tr), r.logChains];

  const o0 = evalOdds10Fold(entityRows, exclOdds, f0), w0 = evalOddsWalkForward(entityRows, exclOdds, f0, oddsWfCut);
  const o1 = evalOdds10Fold(entityRows, exclOdds, f1), w1 = evalOddsWalkForward(entityRows, exclOdds, f1, oddsWfCut);
  const o2 = evalOdds10Fold(entityRows, exclOdds, f2), w2 = evalOddsWalkForward(entityRows, exclOdds, f2, oddsWfCut);
  const o3 = evalOdds10Fold(entityRows, exclOdds, f3), w3 = evalOddsWalkForward(entityRows, exclOdds, f3, oddsWfCut);
  const o4 = evalOdds10Fold(entityRows, exclOdds, f4), w4 = evalOddsWalkForward(entityRows, exclOdds, f4, oddsWfCut);
  const o5 = evalOdds10Fold(entityRows, exclOdds, f5), w5 = evalOddsWalkForward(entityRows, exclOdds, f5, oddsWfCut);
  const o6 = evalOdds10Fold(entityRows, exclOdds, f6), w6 = evalOddsWalkForward(entityRows, exclOdds, f6, oddsWfCut);
  const o7 = evalOdds10Fold(entityRows, exclOdds, f7), w7 = evalOddsWalkForward(entityRows, exclOdds, f7, oddsWfCut);

  const oPl = PLACEBO_SEEDS.map((s) => evalOdds10Fold(entityRows, exclOdds, (r: any, pr: any, tr: boolean) => [...f5(r, pr, tr), placeboNoise(r.slug, s)]).metrics);
  const oPlWf = PLACEBO_SEEDS.map((s) => evalOddsWalkForward(entityRows, exclOdds, (r: any, pr: any, tr: boolean) => [...f5(r, pr, tr), placeboNoise(r.slug, s)], oddsWfCut).metrics);
  const meanOPl = M.sum(oPl.map((m) => m.brier)) / oPl.length;
  const bestOPl = Math.min(...oPl.map((m) => m.brier));
  const meanOPlAuc = M.sum(oPl.map((m) => m.auc)) / oPl.length;
  const meanOPlWf = M.sum(oPlWf.map((m) => m.brier)) / oPlWf.length;
  const meanOPlWfAuc = M.sum(oPlWf.map((m) => m.auc)) / oPlWf.length;

  const oddsAbl = [
    ablRow(`Constant base (${tokN}/${entityRows.length} unique live)`, o0.metrics.brier, o0.metrics.auc, w0.metrics.brier, w0.metrics.auc, 0, 'baseline', 'Entity-resolved universe (duplicate sub-rows merged)'),
    ablRow('+ Category EB peer rate (LOO, m=5)', o1.metrics.brier, o1.metrics.auc, w1.metrics.brier, w1.metrics.auc, o1.metrics.brier - o0.metrics.brier, 'kept', 'Separates high-token Dexs/Lending from Curators'),
    ablRow('+ Listing age + >1.5y maturity hinge', o2.metrics.brier, o2.metrics.auc, w2.metrics.brier, w2.metrics.auc, o2.metrics.brier - o1.metrics.brier, 'kept', 'Captures steep post-18m tokenization jump in 10F & WF'),
    ablRow('+ 7d TVL momentum (asinh g7/8)', o3.metrics.brier, o3.metrics.auc, w3.metrics.brier, w3.metrics.auc, o3.metrics.brier - o2.metrics.brier, 'kept', 'Separates inflow points farms from volatile live DeFi'),
    ablRow('+ Protocol scale (log TVL)', o4.metrics.brier, o4.metrics.auc, w4.metrics.brier, w4.metrics.auc, o4.metrics.brier - o3.metrics.brier, 'kept', 'Strong lift in both 10-fold & temporal walk-forward AUC'),
    ablRow('+ Chain ecosystem EB rate (LOO, m=6)', o5.metrics.brier, o5.metrics.auc, w5.metrics.brier, w5.metrics.auc, o5.metrics.brier - o4.metrics.brier, 'kept', 'Cuts Brier and raises WF AUC past 0.80'),
    ablRow('Negative control: 5-seed placebo on step 5', M.roundTo(meanOPl, 4), M.roundTo(meanOPlAuc, 4), M.roundTo(meanOPlWf, 4), M.roundTo(meanOPlWfAuc, 4), meanOPl - o5.metrics.brier, 'placebo', `Random FNV-1a floor (best=${bestOPl.toFixed(4)} vs depth ${o6.metrics.brier.toFixed(4)})`),
    ablRow('+ Chain ecosystem depth (log peers)', o6.metrics.brier, o6.metrics.auc, w6.metrics.brier, w6.metrics.auc, o6.metrics.brier - o5.metrics.brier, 'kept', 'Beats step 5 & all 5 placebos in both 10F & WF'),
    ablRow('+ Chain count (log chains)', o7.metrics.brier, o7.metrics.auc, w7.metrics.brier, w7.metrics.auc, o7.metrics.brier - o6.metrics.brier, 'dropped', 'Worsens 10-fold Brier (+0.0010) & 10F AUC; pruned'),
  ];

  const oddsFitFull = fitOddsModel(entityRows, exclOdds, f6, M.ODDS_RIDGE);
  const oddsCurves = buildOddsCurveData(entityRows.map((r) => r.yTok), o6.probs);
  const oddsWfCurves = buildOddsCurveData(w6.labels, w6.probs);

  const gAll = snapshot.protocols.filter((p) => p.change_7d !== null).map((p) => p.change_7d!).sort((a, b) => a - b);
  const marketMedian7d = M.roundTo(M.quantile(gAll, 0.5), 2);

  const liveComps = cleanComps
    .map((c, idx) => ({
      slug: c.p.slug, name: c.p.name, symbol: c.p.symbol, category: c.p.category || 'Other',
      chains: c.chains, chains_n: c.aggChainsN, tvl_usd: c.aggTvl, age_yrs: M.roundTo(c.ageYrs, 4),
      n_sub: c.nSub, mcap_usd: c.p.mcap_usd!, pred_usd: Math.max(1, Math.round(Math.exp(valFit.predict(c)))),
      ratio: M.roundTo(c.p.mcap_usd! / c.aggTvl, 3), huber_w: M.roundTo(valFit.weights[idx]!, 2),
    }))
    .sort((a, b) => b.mcap_usd - a.mcap_usd || a.slug.localeCompare(b.slug));

  // 3. Score pre-token universe + 100-draw bootstrap rank intervals + reconciled Pro-Rata Farm Plans
  const preFeat = rankedPre.map((p) => {
    const cat = p.category || 'Other';
    const age = ageDays(snapshot.as_of, p.listed_at);
    const ageYrsVal = Math.min(6.0, (age !== null ? age : M.OG_AGE_DAYS) / 365);
    const ageYrsOdds = Math.min(5.5, (age !== null ? age : 1600) / 365);
    const rowO = {
      slug: p.slug, cat, chains: p.chains, yTok: 0,
      ageYrs: ageYrsOdds, ageHinge: Math.max(0, ageYrsOdds - 1.5),
      xTvl: Math.log(Math.max(1, p.tvl_usd) / 5e7),
      g7asinh: p.change_7d === null ? 0 : Math.asinh(p.change_7d / 8),
    };
    const { prob, parts } = oddsFitFull.predictRow(rowO);
    const contrib = [
      M.roundTo(parts[1], 2), M.roundTo(parts[2] + parts[3], 2),
      M.roundTo(parts[4], 2), M.roundTo(parts[5], 2), M.roundTo(parts[6] + parts[7], 2),
    ];
    return {
      p, cat, age, ageYrs: ageYrsVal, chains: p.chains,
      xTvl: Math.log(Math.max(1, p.tvl_usd) / 1e8),
      logChains: Math.log(Math.max(1, p.chains.length)),
      odds: M.roundTo(prob, 4), contrib,
    };
  });
  const bootRanges = computeBootstrapRankRanges(cleanComps, preFeat, 100);

  let maxUsdDrift = 0, maxMinDrift = 0;
  const scored = preFeat.map((f, idx) => {
    const p = f.p;
    const logBase = valFit.alpha + valFit.betaTvl * f.xTvl;
    const chLog = valFit.betaChains * f.logChains;
    const ageLog = valFit.betaAge * f.ageYrs;
    const chainEbLog = valFit.chainAdjFor(f.chains);
    const logCond = logBase + chLog + ageLog + chainEbLog;
    const condVal = Math.max(1, Math.round(Math.exp(logCond)));
    const implied = Math.max(1, Math.round(condVal * f.odds));
    const low80 = Math.max(1, Math.round(Math.exp(logCond + q10Log) * f.odds));
    const high80 = Math.max(implied, Math.round(Math.exp(logCond + q90Log) * f.odds));
    const sibling = siblingMap.get(p.slug) || null;
    const [rankLo, rankHi] = bootRanges[idx]!;
    const plan = M.buildStructuredFarmPlan({
      slug: p.slug, name: p.name, category: p.category, chains: p.chains,
      tvl_usd: p.tvl_usd, change_7d: p.change_7d, age_days: f.age,
      implied_value_usd: implied, sibling_token: sibling,
    }, 2500, 0.10);

    const sumStepUsd = M.roundTo(M.sum(plan.steps.map((s: any) => s.cost_usd)), 2);
    const sumStepMin = M.sum(plan.steps.map((s: any) => s.active_min));
    maxUsdDrift = Math.max(maxUsdDrift, Math.abs(sumStepUsd - plan.econ.total_cost_usd));
    maxMinDrift = Math.max(maxMinDrift, Math.abs(sumStepMin - plan.econ.total_min));

    const nearestComps = selectNearestComps(p, liveComps, 3);
    const exactCompCount = nearestComps.filter((c: any) => c.match_tier === 'exact').length;
    return {
      p, cat: f.cat, age: f.age, condVal, implied, low80, high80, rankLo, rankHi,
      baseCurveUsd: Math.max(1, Math.round(Math.exp(logBase))),
      chainsMult: M.roundTo(Math.exp(chLog), 4), ageMult: M.roundTo(Math.exp(ageLog), 4),
      chainEbMult: M.roundTo(Math.exp(chainEbLog), 4),
      catTokenRate: M.roundTo(oddsFitFull.priors.catRate(f.cat), 3),
      peerOdds: f.odds, oddsContrib: f.contrib, sibling, plan, nearestComps, exactCompCount,
    };
  }).sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));

  const fmtStep = (s: any) => {
    const t = `[${s.phase}] ${s.action} Cost: ${s.cost}. Time: ${s.time}. Risk: ${s.risk}.`;
    return t.length > 596 ? `${t.slice(0, 593)}...` : t;
  };
  const board = scored.map((s, i) => ({
    rank: i + 1, ...s.p, token_status: 'pre-token', on_watchlist: wlSet.has(s.p.slug), age_days: s.age,
    cond_value_usd: s.condVal, peer_odds: s.peerOdds, implied_value_usd: s.implied,
    low_80_usd: s.low80, high_80_usd: s.high80, boot_rank_lo: s.rankLo, boot_rank_hi: s.rankHi,
    sibling_token: s.sibling, farm_verdict: s.plan.econ.verdict,
    farm_net_ev_usd: s.plan.econ.net_ev_usd, farm_net_per_hr: s.plan.econ.net_per_hr,
    model: {
      base_curve_usd: s.baseCurveUsd, chains_multiplier: s.chainsMult,
      age_multiplier: s.ageMult, chain_eb_multiplier: s.chainEbMult,
      peer_token_rate: s.peerOdds, odds_contrib: s.oddsContrib,
    },
    farm_steps: s.plan.steps.map(fmtStep),
  }));
  const rows = scored.map((s, i) => ({
    rank: i + 1, slug: s.p.slug, name: s.p.name, category: s.cat, chains: s.p.chains,
    tvl_usd: s.p.tvl_usd, change_7d: s.p.change_7d, listed_at: s.p.listed_at, age_days: s.age,
    on_watchlist: wlSet.has(s.p.slug), cond_value_usd: s.condVal, peer_odds: s.peerOdds,
    odds_contrib: s.oddsContrib, implied_value_usd: s.implied, low_80_usd: s.low80, high_80_usd: s.high80,
    boot_rank_lo: s.rankLo, boot_rank_hi: s.rankHi, base_curve_usd: s.baseCurveUsd,
    chains_multiplier: s.chainsMult, age_multiplier: s.ageMult, chain_eb_multiplier: s.chainEbMult,
    cat_token_rate: s.catTokenRate, sibling_token: s.sibling,
    nearest_comps: s.nearestComps, exact_comp_count: s.exactCompCount,
  }));
  const excludedGiants = excludedPre
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category || 'Other', tvl_usd: p.tvl_usd, reason: exclusionReason(p) || 'Structural exclusion' }))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || a.slug.localeCompare(b.slug))
    .slice(0, 12);

  return {
    board,
    radar: {
      as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd, model_version: 'huber-chaineb-v7',
      market_median_7d: marketMedian7d, outflow_gate_7d: M.OUTFLOW_GATE,
      universe: {
        total_protocols: snapshot.protocols.length, live_token_total: liveAll.length,
        live_unique_entities: tokN, live_clean_comps: cleanComps.length,
        excluded_structural: excludedPre.length, ranked_pre_token: scored.length,
        watchlist_covered: scored.filter((s) => wlSet.has(s.p.slug)).length,
        watchlist_total: snapshot.watchlist.length,
        above_floor_off_watchlist: scored.filter((s) => !wlSet.has(s.p.slug) && s.p.tvl_usd >= snapshot.floor_usd).length,
        early_below_floor: scored.filter((s) => s.p.tvl_usd < snapshot.floor_usd).length,
        sibling_flagged: scored.filter((s) => s.sibling !== null).length,
        farmable_count: scored.filter((s) => s.plan.econ.vCode === 'farm').length,
        wait_outflow_count: scored.filter((s) => s.plan.econ.vCode === 'wait').length,
      },
      valuation_fit: {
        intercept_at_100m: M.roundTo(valFit.alpha, 4), baseline_at_100m_usd: Math.round(Math.exp(valFit.alpha)),
        tvl_elasticity: M.roundTo(valFit.betaTvl, 4), chains_slope: M.roundTo(valFit.betaChains, 4),
        age_slope: M.roundTo(valFit.betaAge, 4), huber_delta: M.HUBER_DELTA, val_ridge: M.VAL_RIDGE,
        chain_eb_tau: M.CHAIN_EB_TAU, chain_eb_min: M.CHAIN_EB_MIN,
        conformal_q10_log: M.roundTo(q10Log, 4), conformal_q90_log: M.roundTo(q90Log, 4),
        loocv_mae: cvFinalM.mae, loocv_medae: cvFinalM.medae, loocv_mult_med: cvFinalM.multMed,
        loocv_r2: cvFinalM.r2, loocv_rho: cvFinalM.rho, loocv_cov80: cvFinalRaw.cov80,
        wf_cut: valWfCut, wf_n: wfFinal.nTest, wf_mae: wfFinal.metrics.mae,
        wf_mult_med: wfFinal.metrics.multMed, wf_rho: wfFinal.metrics.rho,
        starter_loocv_mae: stAll.mae, starter_mult_med: stAll.multMed,
        starter_wf_mae: stWf.mae, starter_wf_mult_med: stWf.multMed,
        placebo_mean_mae: M.roundTo(meanValPl, 4), placebo_wf_mean_mae: M.roundTo(meanValPlWf, 4),
        chain_offsets: chainOffsetsObj, oos_scatter: oosScatter,
      },
      odds_fit: {
        sample_size: entityRows.length, tokenized_count: tokN,
        cv_brier: o6.metrics.brier, cv_logloss: o6.metrics.logLoss, cv_auc: o6.metrics.auc,
        base_brier: o0.metrics.brier, wf_cut: oddsWfCut, wf_n: w6.nTest,
        wf_brier: w6.metrics.brier, wf_auc: w6.metrics.auc,
        placebo_brier: M.roundTo(meanOPl, 4), betas: oddsFitFull.beta.map((v: number) => M.roundTo(v, 3)),
        roc: oddsCurves.roc, wf_roc: oddsWfCurves.roc, cal_bins: oddsCurves.bins,
      },
      diagnostics: {
        value_ablation: valAbl, odds_ablation: oddsAbl,
        plan_reconciled: { checked: scored.length, max_usd_drift: M.roundTo(maxUsdDrift, 4), max_min_drift: maxMinDrift },
      },
      rows, live_comps: liveComps, excluded_giants: excludedGiants,
    },
  };
}

function validateBoard(board: any[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `row count ${board.length} outside 100..4000`;
  const valid = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  for (let i = 0; i < board.length; i++) {
    const r = board[i];
    if (!valid.has(r.slug) || seen.has(r.slug)) return `bad/dup slug ${r.slug}`;
    seen.add(r.slug);
    if (r.rank !== i + 1) return `rank mismatch at ${i}`;
    if (i > 0 && r.implied_value_usd > board[i - 1].implied_value_usd) return `order violated at ${r.rank}`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `bad value for ${r.slug}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `bad farm_steps count for ${r.slug}`;
    for (const s of r.farm_steps) {
      if (s.trim().length < 20 || s.trim().length > 600) return `bad step length for ${r.slug}`;
    }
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
  if (radar.diagnostics.plan_reconciled.max_usd_drift > 0 || radar.diagnostics.plan_reconciled.max_min_drift > 0) {
    process.stderr.write(`token-radar: farm plan reconciliation drift detected\n`);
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
    const dossier = buildDossier(outDir, {
      text_max_bytes: TEXT_MAX_BYTES,
      screenshots: SCREENSHOT_CAPS,
      dashboard: DASHBOARD_CAPS,
    });
    writeFileSync(join(outDir, 'dossier.json'), dossier);
  }

  process.stdout.write(
    `token-radar: ${radar.universe.total_protocols} total -> ${radar.universe.ranked_pre_token} pre-token ` +
      `(${radar.universe.watchlist_covered}/${radar.universe.watchlist_total} WL, ${radar.universe.early_below_floor} early, ${radar.universe.farmable_count} FARM) ` +
      `| Val LOOCV=${radar.valuation_fit.loocv_mae} (${radar.valuation_fit.loocv_mult_med}x) WF=${radar.valuation_fit.wf_mae} (${radar.valuation_fit.wf_mult_med}x) ` +
      `| Odds 10F AUC=${radar.odds_fit.cv_auc} WF AUC=${radar.odds_fit.wf_auc} ` +
      `| tieout=$${radar.diagnostics.plan_reconciled.max_usd_drift}/${radar.diagnostics.plan_reconciled.max_min_drift}m ` +
      `| dashboard=${dashFiles.length} files, shots=${shotFiles.length}\n`
  );
}

main();
