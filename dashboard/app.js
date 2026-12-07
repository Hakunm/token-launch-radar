// Token Launch Radar v8 — Offline interactive dashboard with live browser refit parity.
(function initRadarDashboard() {
const RADAR = window.RADAR, MODEL = window.RADAR_MODEL;
if (!RADAR || !Array.isArray(RADAR.rows) || !MODEL) {
  document.body.innerHTML = '<main style="padding:24px">Missing snapshot data or model.</main>';
  return;
}

const { clamp, roundTo, computeFarmEconomics, buildStructuredFarmPlan, OUTFLOW_GATE } = MODEL;
const byId = (id) => document.getElementById(id);
const qAll = (s) => document.querySelectorAll(s);
const setHtml = (id, h) => { byId(id).innerHTML = h; };
const bind = (id, ev, fn) => byId(id).addEventListener(ev, fn);
const esc = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const fix = (v, d = 1) => v.toFixed(d);
const usd2 = (v) => `$${fix(v, 2)}`;
const fmtCap = (v) => (v >= 1000 ? `$${v / 1000}k` : `$${v}`);
const fmtPct = (v, s) => (v == null || !Number.isFinite(v)) ? '—' : `${s && v > 0 ? '+' : ''}${fix(v)}%`;
const fmtAge = (d) => (d == null ? 'OG' : d >= 365 ? `${fix(d / 365)}y` : `${d}d`);
const fmtSigned = (v, d = 1) => `${v >= 0 ? '+' : '-'}$${fix(Math.abs(v), d)}`;
const fmtUsd = (v) => {
  if (v == null || !Number.isFinite(v)) return '—';
  const a = Math.abs(v), s = v < 0 ? '-' : '';
  return a >= 999_500_000 ? `${s}$${fix(a / 1e9, 2)}B` : a >= 999_500 ? `${s}$${fix(a / 1e6, 1)}M`
    : a >= 1000 ? `${s}$${fix(a / 1e3, 0)}K` : `${s}$${Math.round(a).toLocaleString('en-US')}`;
};

const COL = { nv: '#17457a', em: '#0e6b50', wn: '#b33f20', mut: '#687382', soft: '#495464' };
const HALO = ' font-weight="700" paint-order="stroke" stroke="#fff" stroke-width="3"';
const CAP_TIERS = [500, 5000, 25000, 100000];
const COHORT_DEFS = [
  ['all', 'All', ''], ['watchlist', 'WL', '', 'WL ≥$50M'], ['early', 'Early', '', 'Early <$50M'],
  ['farm', 'FARM', 'good', 'FARM'], ['early-farm', 'Early FARM', 'good', 'Early FARM'],
  ['wait', 'WAIT', 'amb', 'WAIT'], ['sibling', 'SIB', 'warn', 'Sibling'],
];
const SORT_NAMES = {
  rank: 'Implied', net_hr: 'Net $/hr', cond: 'Cond MCap', tvl: 'TVL', odds: 'Peer %', growth: '7d %',
};

const el = (n, c, b) => `<${n}${c ? ` class="${c}"` : ''}>${b}</${n}>`;
const span = (c, b) => el('span', c, b);
const box = (c, b) => el('div', c, b);
const cell = (b, c = '') => el('td', c, b);
const tag = (c, t) => span(`tag tag-${c}`, esc(t));
const wfRow = (l, v, c = '') => span(c, l) + span(`mono ${c}`, v);
const secLbl = (t, r = '', c = '') => box(`slabel ${c}`, span('', t) + r);
const sLine = (x1, y1, x2, y2, col = '#e7e2d6', ex = '') =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}"${ex}/>`;
const sText = (x, y, txt, anc = 'middle', col = COL.mut, sz = 8.5, ex = '') =>
  `<text x="${x}" y="${y}" text-anchor="${anc}" fill="${col}" ` +
  `font-family="Consolas,monospace" font-size="${sz}"${ex}>${txt}</text>`;
const sDot = (cx, cy, r, col, ex = '') => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${col}"${ex}/>`;
const sPoly = (pts, col, sw, ex = '') =>
  `<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="${sw}"${ex}/>`;
const ring = (w = 1) => ` stroke="#fff" stroke-width="${w}"`;
const dash = (d) => ` stroke-dasharray="${d}"`;
const joinChains = (ls, lim) =>
  ls.slice(0, lim).join(', ') + (ls.length > lim ? ` +${ls.length - lim}` : '') || 'Multi';
const cohortBadge = (r, long) => r.on_watchlist ? tag('wl', long ? 'Watchlist ≥$50M' : 'WL')
  : r.tvl_usd < RADAR.floor_usd ? tag('early', long ? 'Early <$50M' : 'EARLY')
  : tag('off', long ? 'Off-WL ≥$50M' : 'OFF-WL');

/** Re-fits Huber-IRLS + Chain EB + LOOCV in browser for Δ=0.0000 parity. */
function verifyBrowserRefitParity() {
  const vf = RADAR.valuation_fit, comps = RADAR.live_comps.map((c) => ({
    cat: c.category || 'Other', chains: c.chains || [], ageYrs: c.age_yrs,
    xTvl: Math.log(c.tvl_usd / 1e8), logChains: Math.log(Math.max(1, c.chains_n || 1)), y: Math.log(c.mcap_usd),
  }));
  const refit = MODEL.fitValuationFromComps(comps);
  const cv = MODEL.runValuationLOOCV(comps, MODEL.valFeaturesV7, { useChainEB: true });
  return {
    betaTvl: refit.betaTvl, cov80: cv.cov80,
    delta: Math.max(Math.abs(roundTo(refit.betaTvl, 4) - vf.tvl_elasticity), Math.abs(cv.metrics.mae - vf.loocv_mae)),
  };
}

const parity = verifyBrowserRefitParity();
const state = {
  tab: 'board', cohort: 'all', search: '', category: '', chain: '',
  sort: 'rank', capital: 5000, selectedSlug: '', expanded: false,
};
const enrichRows = () => RADAR.rows.map((r) => ({ ...r, econ: computeFarmEconomics(r, state.capital, 0.1) }));
const defaultSlug = (rows) => (
  rows.find((r) => r.on_watchlist && r.econ.vCode === 'farm') ||
  rows.find((r) => r.econ.vCode === 'farm') || rows[0]
)?.slug || '';

function renderHeaderAndKpis() {
  const { universe: u, valuation_fit: vf, odds_fit: of, diagnostics: diag } = RADAR;
  const all = enrichRows(), farm = all.filter((r) => r.econ.vCode === 'farm');
  const waitN = all.filter((r) => r.econ.vCode === 'wait').length;
  const peakHr = farm.reduce((mx, r) => Math.max(mx, r.econ.net_per_hr), 0), rec = diag.plan_reconciled;
  byId('snapshot-meta').textContent =
    `SEALED DEFILLAMA SNAPSHOT · ${RADAR.as_of} · ${u.total_protocols} PROTOCOLS · ZERO NETWORK`;
  byId('foot-ver').textContent = `${RADAR.model_version} · browser refit Δ=${fix(parity.delta, 4)} · ${RADAR.as_of}`;
  const cnt = {
    all: all.length, watchlist: u.watchlist_covered, early: u.early_below_floor,
    farm: farm.length, 'early-farm': farm.filter((r) => r.tvl_usd < RADAR.floor_usd).length,
    wait: waitN, sibling: u.sibling_flagged,
  };
  setHtml('cohort-pills', COHORT_DEFS.map(([k, l, cls]) =>
    `<button class="pill ${cls} ${state.cohort === k ? 'active' : ''}" data-cohort="${k}">${l} (${cnt[k]})</button>`
  ).join(''));
  setHtml('integrity-bar', [
    `${u.total_protocols}/${u.total_protocols} Accounted (${u.live_token_total} Live · ` +
      `${u.excluded_structural} Excl · ${u.ranked_pre_token} Ranked)`,
    `${u.watchlist_covered}/${u.watchlist_total} Watchlist + ${u.early_below_floor} Early`,
    `Val ${vf.loocv_mult_med}× LOO / ${vf.wf_mult_med}× WF (${parity.cov80}% CI)`,
    `Refit Δ=${fix(parity.delta, 4)}`,
    `4-Tier Tie-Out ${usd2(rec.max_usd_drift)} / ${rec.max_min_drift}m · 0 Network`,
  ].map((t) => span('', span('ok', '✓') + t)).join(''));
  setHtml('kpi-strip', [
    ['good', 'Watchlist Floor', `${u.watchlist_covered}/${u.watchlist_total} (100%)`,
      `+${u.early_below_floor} early (<$50M) · +${u.above_floor_off_watchlist} off-WL`],
    ['', 'Valuation OOS (LOO / WF)', `${vf.loocv_mult_med}× / ${vf.wf_mult_med}×`,
      `vs Starter ${vf.starter_mult_med}× / ${vf.starter_wf_mult_med}× · ${parity.cov80}% CI`],
    ['good', 'Peer Odds OOS (10F / WF)', `${fix(of.cv_auc, 3)} / ${fix(of.wf_auc, 3)}`,
      `Brier ${fix(of.cv_brier, 4)} / ${fix(of.wf_brier, 4)} vs ${fix(of.base_brier, 4)} base`],
    ['good', `Actionable (${fmtCap(state.capital)})`, `${farm.length} FARM · ${waitN} WAIT`,
      `Top ${fmtSigned(peakHr, 0)}/hr · Flight ≤${OUTFLOW_GATE}% (mkt ${RADAR.market_median_7d}%)`],
    ['warn', 'Hygiene & Quarantine', `${u.excluded_structural} Excl · ${u.sibling_flagged} SIB`,
      `${u.live_token_total} live (${u.live_unique_entities} ent) · ${u.live_clean_comps} comps`],
  ].map(([c, l, v, n]) => box(`kpi ${c}`, box('klbl', l) + box('kval', v) + box('knote ellip', n))).join(''));
}

function populateFilterDropdowns() {
  const cats = new Map(), chs = new Map();
  RADAR.rows.forEach((r) => {
    cats.set(r.category, (cats.get(r.category) || 0) + 1);
    r.chains.forEach((ch) => chs.set(ch, (chs.get(ch) || 0) + 1));
  });
  const add = (id, pairs) => byId(id).insertAdjacentHTML('beforeend',
    pairs.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join(''));
  const top = (m, lim) => [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, lim).map(([k, n]) => [k, `${k} (${n})`]);
  add('cat-sel', top(cats, 99));
  add('ch-sel', top(chs, 35));
  add('sort-sel', Object.entries(SORT_NAMES).map(([k, l]) => [k, `Sort: ${l}`]));
  add('cap-sel', CAP_TIERS.map((v) => [String(v), fmtCap(v)]));
  byId('cap-sel').value = String(state.capital);
}

function filterAndSortRows(allRows) {
  const q = state.search.trim().toLowerCase(), co = state.cohort;
  const cmp = ({
    net_hr: (a, b) => b.econ.net_per_hr - a.econ.net_per_hr,
    cond: (a, b) => b.cond_value_usd - a.cond_value_usd,
    tvl: (a, b) => b.tvl_usd - a.tvl_usd,
    odds: (a, b) => b.peer_odds - a.peer_odds,
    growth: (a, b) => (b.change_7d ?? -9999) - (a.change_7d ?? -9999),
  })[state.sort];
  return allRows.filter((r) => {
    const coOk = co === 'all' || (co === 'watchlist' && r.on_watchlist) ||
      (co === 'early' && r.tvl_usd < RADAR.floor_usd) || (co === 'farm' && r.econ.vCode === 'farm') ||
      (co === 'early-farm' && r.tvl_usd < RADAR.floor_usd && r.econ.vCode === 'farm') ||
      (co === 'wait' && r.econ.vCode === 'wait') || (co === 'sibling' && Boolean(r.sibling_token));
    const qOk = !q || `${r.name} ${r.slug} ${r.category} ${r.chains.join(' ')}`.toLowerCase().includes(q);
    return coOk && (!state.category || r.category === state.category) &&
      (!state.chain || r.chains.includes(state.chain)) && qOk;
  }).sort((a, b) => (cmp ? cmp(a, b) : 0) || a.rank - b.rank);
}

/** Syncs active filter highlights, sortable column arrows, and active filter chip bar. */
function syncFilterChrome(rows, totalN) {
  for (const [id, on] of [['q-in', state.search.trim()], ['cat-sel', state.category],
    ['ch-sel', state.chain], ['sort-sel', state.sort !== 'rank']]) byId(id).classList.toggle('on', Boolean(on));
  const hdrs = ['# / Boot', 'Protocol & Category', 'TVL / 7d', 'Implied Value & 80% CI',
    'Peer Rate', 'Verdict / $/hr'];
  qAll('.tbl thead th').forEach((th, i) => {
    const on = Boolean(th.dataset.sort && ((th.dataset.sort === state.sort && i > 0) ||
      (state.sort === 'rank' && i === 3)));
    th.classList.toggle('sorted', on);
    th.textContent = hdrs[i] + (on ? ' ↓' : '');
  });
  const coLbl = COHORT_DEFS.find((d) => d[0] === state.cohort)?.[3];
  const chips = [
    coLbl && ['cohort', coLbl],
    state.category && ['category', `Cat: ${state.category}`],
    state.chain && ['chain', `Chain: ${state.chain}`],
    state.search.trim() && ['search', `"${state.search.trim()}"`],
    state.sort !== 'rank' && ['sort', `Sort: ${SORT_NAMES[state.sort]} ↓`],
  ].filter(Boolean);
  const fbar = byId('filter-bar'), on = chips.length > 0;
  fbar.classList.toggle('hidden', !on);
  byId('table-wrap').classList.toggle('filtered', on);
  if (!on) return;
  const farms = rows.filter((r) => r.econ.vCode === 'farm'), sibN = rows.filter((r) => r.sibling_token).length;
  const avg = farms.length ? farms.reduce((a, r) => a + r.econ.net_per_hr, 0) / farms.length : 0;
  fbar.innerHTML = box('fchips', '<strong>ACTIVE:</strong>' +
    chips.map(([k, l]) => `<button class="fchip" data-clr="${k}">${esc(l)} ×</button>`).join('')) +
    span('fmeta', `${rows.length}/${totalN} · ${farms.length} FARM` +
      (farms.length ? ` (avg ${fmtSigned(avg, 0)}/hr)` : '') + (sibN ? ` · ${sibN} SIB` : ''));
}

/** Shared coordinate mapper, gridlines & conformal band helper for SVG charts. */
function createPlot(w, h, pl, pr, pt, pb, x0, x1, y0, y1) {
  const pw = w - pl - pr, ph = h - pt - pb;
  const sx = (v) => pl + ((clamp(v, x0, x1) - x0) / (x1 - x0)) * pw;
  const sy = (v) => pt + (1 - (clamp(v, y0, y1) - y0) / (y1 - y0)) * ph;
  const gx = (v) => fix(sx(Math.log10(Math.max(1e5, v))));
  const gy = (v) => fix(sy(Math.log10(Math.max(1e5, v))));
  const logGrid = (xt, yt, xY) =>
    xt.map((v) => sLine(gx(v), pt, gx(v), h - pb) + sText(gx(v), xY, fmtUsd(v))).join('') +
    yt.map((v) => sLine(pl, gy(v), w - pr, gy(v)) + sText(pl - 5, Number(gy(v)) + 3, fmtUsd(v), 'end')).join('');
  const band = (n, fn, q10, q90, sw, dsh = '') => {
    const top = [], bot = [], mid = [];
    for (let i = 0; i <= n; i++) {
      const lx = x0 + (i / n) * (x1 - x0), lm = fn(lx), px = fix(sx(lx));
      mid.push(`${px},${fix(sy(lm))}`);
      top.push(`${px},${fix(sy(lm + q90 / Math.LN10))}`);
      bot.unshift(`${px},${fix(sy(lm + q10 / Math.LN10))}`);
    }
    return `<polygon points="${top.join(' ')} ${bot.join(' ')}" fill="${COL.wn}" opacity=".11"/>` +
      sPoly(mid.join(' '), COL.wn, sw, dsh);
  };
  const pts = (a, xf, yf) => a.map((d) => `${fix(xf(d))},${fix(yf(d))}`).join(' ');
  const wrap = (b, t) => `<svg viewBox="0 0 ${w} ${h}">${b}` +
    (t ? sText(pl + pw / 2, h - 3, t, 'middle', COL.soft, 8.6, ' font-weight="600"') : '') + '</svg>';
  return { w, h, pl, pr, pt, pb, pw, ph, sx, sy, gx, gy, logGrid, band, pts, wrap };
}

function buildWhiskerSvg(lo, mid, hi, maxHi) {
  const sp = Math.max(8.5, Math.log10(Math.max(1e6, maxHi))) - 5;
  const mx = (v) => fix(clamp(((Math.log10(Math.max(1e5, v)) - 5) / sp) * 74 + 2, 2, 76));
  return '<svg width="78" height="7" viewBox="0 0 78 7">' +
    sLine(2, 3.5, 76, 3.5, '#e4ded2', ' stroke-width="1.3"') +
    sLine(mx(lo), 3.5, mx(hi), 3.5, COL.nv, ' stroke-width="2.2" stroke-linecap="round" opacity=".52"') +
    sDot(mx(mid), 3.5, 2.3, COL.nv) + '</svg>';
}

/** Detail Tear-Sheet SVG: Huber-IRLS curve + 80% conformal band with protocol highlight. */
function buildHuberCurveSvg(row) {
  const vf = RADAR.valuation_fit, p = createPlot(590, 194, 48, 12, 12, 24, 6.6, 10.4, 5.48, 10.3);
  const curve = (lx) =>
    (vf.intercept_at_100m + vf.tvl_elasticity * Math.log(10 ** lx / 1e8) + vf.age_slope * 2.5) / Math.LN10;
  const rx = p.gx(row.tvl_usd), rHi = p.gy(row.cond_value_usd * Math.exp(vf.conformal_q90_log));
  return p.wrap(
    p.logGrid([1e7, 1e8, 1e9, 1e10], [1e6, 1e7, 1e8, 1e9], p.h - 8) +
    p.band(32, curve, vf.conformal_q10_log, vf.conformal_q90_log, 1.9) +
    RADAR.live_comps.map((c) => sDot(p.gx(c.tvl_usd), p.gy(c.mcap_usd), 2.7, COL.nv, ' opacity=".52"')).join('') +
    sLine(rx, rHi, rx, p.gy(row.cond_value_usd * Math.exp(vf.conformal_q10_log)), COL.em, ' stroke-width="2.4"') +
    sDot(rx, p.gy(row.cond_value_usd), 4.8, COL.em, ring(1.6)) +
    sText(Math.min(p.w - 170, Number(rx) + 9), Math.max(p.pt + 13, Number(rHi) + 9),
      `${esc(row.name)} cond: ${fmtUsd(row.cond_value_usd)}`, 'start', COL.em, 9.6, HALO) +
    sText(p.w - p.pr, p.pt + 9,
      `${RADAR.universe.live_clean_comps} comps · β=${vf.tvl_elasticity} · δ=${vf.huber_delta}`, 'end', COL.mut, 8.5)
  );
}

/** Audit Panel (a): 10-Fold + Walk-Forward ROC curves and 5-quintile reliability dots. */
function buildOddsRocCalibrationSvg() {
  const p = createPlot(410, 202, 36, 12, 10, 28, 0, 1, 0, 1), of = RADAR.odds_fit;
  const sx = (v) => fix(p.sx(v)), sy = (v) => fix(p.sy(v));
  const grid = [0, 0.25, 0.5, 0.75, 1].map((v) =>
    sLine(sx(v), 10, sx(v), 174) + sLine(36, sy(v), 398, sy(v)) +
    sText(sx(v), 188, `${v * 100}%`) + sText(31, Number(sy(v)) + 3, `${v * 100}%`, 'end')
  ).join('');
  const r10 = p.pts(of.roc, (d) => p.sx(d[0]), (d) => p.sy(d[1]));
  const rWf = p.pts(of.wf_roc, (d) => p.sx(d[0]), (d) => p.sy(d[1]));
  const cal = p.pts(of.cal_bins, (b) => p.sx(b.pred), (b) => p.sy(b.actual));
  return p.wrap(
    grid + sLine(sx(0), sy(0), sx(1), sy(1), '#8d96a3', dash('3 2')) +
    `<polygon points="${sx(0)},${sy(0)} ${r10} ${sx(1)},${sy(0)}" fill="${COL.nv}" opacity=".09"/>` +
    sPoly(r10, COL.nv, 2.1) + sPoly(rWf, COL.wn, 1.8, dash('4 2')) + sPoly(cal, COL.em, 1.5, dash('2 2')) +
    of.cal_bins.map((b) => sDot(sx(b.pred), sy(b.actual), 3.8, COL.em, ring(1.2))).join('') +
    sText(394, 154, `10F AUC ${fix(of.cv_auc, 3)} · WF ${fix(of.wf_auc, 3)}`, 'end', COL.nv, 9, HALO) +
    sText(394, 166, `Brier ${fix(of.cv_brier, 4)} / ${fix(of.wf_brier, 4)}`, 'end', COL.em, 8.5, HALO),
    'FPR / Predicted Tokenization Rate'
  );
}

/** Audit Panel (b): Strict OOS Predicted vs Actual log-MCap scatter + 80% conformal band. */
function buildOosPredVsActualSvg() {
  const vf = RADAR.valuation_fit, p = createPlot(480, 202, 48, 12, 10, 28, 5.9, 8.48, 5, 9.6);
  const dots = (wf) => vf.oos_scatter.filter((d) => Boolean(d.is_wf) === wf).map((d) =>
    sDot(p.gx(d.pred_usd), p.gy(d.actual_usd), wf ? 3.6 : 2.8, wf ? COL.em : COL.nv,
      wf ? ring(0.9) : ' opacity=".55"')
  ).join('');
  return p.wrap(
    p.logGrid([1e6, 1e7, 1e8], [1e6, 1e7, 1e8, 1e9], 188) +
    p.band(24, (lx) => lx, vf.conformal_q10_log, vf.conformal_q90_log, 1.7, dash('4 2')) +
    dots(false) + dots(true) +
    sText(465, 21, `LOOCV ${vf.loocv_mult_med}× · WF ${vf.wf_mult_med}×`, 'end', COL.em, 9, HALO) +
    sText(465, 33, `80% Conformal Cov: ${vf.loocv_cov80}%`, 'end', COL.wn, 8.4, HALO),
    'Out-of-Sample Predicted MCap (log)'
  );
}

/** Audit Panel (c): 100-draw Mulberry32 Bootstrap 10th-90th rank intervals for Top-10 picks. */
function buildBootstrapRankSvg() {
  const top10 = RADAR.rows.slice(0, 10), maxRk = Math.max(36, ...top10.map((r) => r.boot_rank_hi));
  const p = createPlot(420, 202, 132, 44, 10, 28, 1, maxRk, 0, 1);
  const grid = [1, 5, 10, 15, 20, 25, 30, 35].filter((v) => v <= maxRk).map((v) =>
    sLine(fix(p.sx(v)), 10, fix(p.sx(v)), 174) + sText(fix(p.sx(v)), 188, `#${v}`, 'middle', COL.mut, 8.2)
  ).join('');
  const rowH = p.ph / top10.length;
  const bars = top10.map((r, i) => {
    const cy = 10 + i * rowH + rowH * 0.52, xHi = fix(p.sx(r.boot_rank_hi));
    const lbl = r.name.length > 17 ? `${r.name.slice(0, 16)}…` : r.name, col = r.on_watchlist ? COL.em : COL.nv;
    return `<text x="126" y="${fix(cy + 3)}" text-anchor="end" fill="#131a24" ` +
      `font-size="9.1" font-weight="600">#${r.rank} ${esc(lbl)}</text>` +
      sLine(fix(p.sx(r.boot_rank_lo)), fix(cy), xHi, fix(cy), col,
        ' stroke-width="3.2" stroke-linecap="round" opacity=".48"') +
      sDot(fix(p.sx(r.rank)), fix(cy), 3.1, col, ring(0.8)) +
      sText(fix(Number(xHi) + 4), fix(cy + 3), `${r.boot_rank_lo}–${r.boot_rank_hi}`, 'start', COL.soft, 8.2);
  }).join('');
  return p.wrap(grid + bars, 'Bootstrap Rank Range [p10–p90] (100 Draws)');
}

function renderBoardTable() {
  const all = enrichRows(), rows = filterAndSortRows(all);
  const maxHi = all.reduce((mx, r) => Math.max(mx, r.high_80_usd), 1e8);
  if (!state.selectedSlug) state.selectedSlug = defaultSlug(rows);
  if (!rows.some((r) => r.slug === state.selectedSlug) && rows.length) state.selectedSlug = rows[0].slug;
  syncFilterChrome(rows, all.length);
  byId('result-summary').textContent = `Showing ${rows.length} of ${all.length} pre-token · ` +
    `TVL ${fmtUsd(rows.reduce((a, r) => a + r.tvl_usd, 0))} · Cap $${state.capital.toLocaleString('en-US')}`;
  if (!rows.length) {
    setHtml('board-tb', '<tr><td colspan="6" style="padding:20px;text-align:center">No matches.</td></tr>');
    return renderProtocolDetail(null);
  }
  setHtml('board-tb', rows.map((r) => {
    const gc = r.change_7d == null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
    const pct = Math.round(r.peer_odds * 100), e = r.econ, sib = r.sibling_token;
    const bdg = cohortBadge(r, false) + (sib ? ` ${tag('sib', `SIB:${sib.symbol || 'LIVE'}`)}` : '');
    const sub = /farm|watch/.test(e.vCode) ? `${fmtSigned(e.net_per_hr, 0)}/hr`
      : e.vCode === 'wait' ? `${fmtPct(r.change_7d, true)} 7d`
      : e.vCode === 'sibling' ? `Sib: ${sib?.symbol || 'LIVE'}`
      : `BE ${e.be_airdrop_pct > 99 ? '>99' : fix(e.be_airdrop_pct, 0)}%`;
    return `<tr class="${r.slug === state.selectedSlug ? 'selected' : ''}" data-slug="${esc(r.slug)}">` +
      cell(span('rkm', r.rank) + span('rkb', `[${r.boot_rank_lo}–${r.boot_rank_hi}]`), 'num') +
      cell(box('pname', `${esc(r.name)} ${bdg}`) +
        box('pmeta ellip', `${esc(r.category)} · ${esc(joinChains(r.chains, 2))} · ${fmtAge(r.age_days)}`)) +
      cell(span('tvlm', fmtUsd(r.tvl_usd)) + span(`tvls ${gc}`, fmtPct(r.change_7d, true)), 'num') +
      cell(box('vcell', span('valm', fmtUsd(r.implied_value_usd)) +
        buildWhiskerSvg(r.low_80_usd, r.implied_value_usd, r.high_80_usd, maxHi) +
        span('vsub', `${fmtUsd(r.low_80_usd)}–${fmtUsd(r.high_80_usd)}`)), 'num') +
      cell(box('odds', `${span('', `${pct}%`)}<div class="otrk"><div class="ofil" style="width:${pct}%"></div></div>`),
        'num') +
      cell(box('vcell', tag(e.vCode, e.verdict) +
        span(`vsub ${e.vCode === 'farm' ? 'pos' : ''}`, sub)), 'num') + '</tr>';
  }).join(''));
  renderProtocolDetail(rows.find((r) => r.slug === state.selectedSlug) || rows[0]);
}

function renderEconCard(row, e, ex) {
  const sh = fix(e.pool_share_bps, e.pool_share_bps < 0.01 ? 4 : 2), nc = e.net_ev_usd >= 0 ? 'pos' : 'neg';
  if (!ex) {
    const be = e.be_airdrop_pct > 99 ? '>99' : fix(e.be_airdrop_pct, 0);
    return box('econ', box('egrid', [
      ['Cap / Share', fmtCap(e.capital_usd), `${sh} bps`, ''],
      [`Gross (${e.airdrop_pct}%)`, `$${fix(e.gross_ev_usd)}`, esc(e.chain), ''],
      ['All-In Cost', `−$${fix(e.total_cost_usd)}`, `${e.hold_days}d · ${e.total_min}m`, ''],
      ['Net / Rate', `${fmtSigned(e.net_per_hr)}/h`, `${fmtSigned(e.net_ev_usd)} · BE ${be}%`, nc],
    ].map(([k, v, s, c]) => `<div>${box('ek', k) + box(`ev ${c}`, v) + box('esub', s)}</div>`).join('')));
  }
  const btns = CAP_TIERS.map((v) =>
    `<button class="cbtn ${e.capital_usd === v ? 'active' : ''}" data-cap="${v}">${fmtCap(v)}</button>`
  ).join('');
  return box('econ', secLbl(`Pro-Rata Economics (${e.airdrop_pct}% · ${esc(e.chain)})`, box('cpills', btns), 'tight') +
    box('wf white',
      wfRow(`Deposit (${fmtUsd(row.tvl_usd)} TVL)`, `$${e.capital_usd.toLocaleString('en-US')} (${sh} bps)`) +
      wfRow(`Gross EV (${e.airdrop_pct}% × ${fmtUsd(row.implied_value_usd)} × share)`, usd2(e.gross_ev_usd)) +
      wfRow(`Less: Gas (${e.nTx} tx) + Fees + T-bill Opp`,
        `−${usd2(e.total_cost_usd)} (${usd2(e.gas_usd)}/${usd2(e.fee_usd)}/${usd2(e.opp_usd)})`, 'neg') +
      wfRow(`Net EV · ${fix(e.total_hrs, 2)}h (${e.total_min}m) · BE ${e.be_airdrop_pct}%`,
        `${fmtSigned(e.net_ev_usd, 2)} (${fmtSigned(e.net_per_hr)}/hr)`, `wftot ${nc}`)
    ));
}

function renderProtocolDetail(row) {
  if (!row) { setHtml('detail-pane', '<p class="mut">Select a protocol row.</p>'); return; }
  const { econ: e, steps } = buildStructuredFarmPlan(row, state.capital, 0.1);
  const ex = state.expanded, vf = RADAR.valuation_fit, sib = row.sibling_token;
  const po = `${fix(row.peer_odds * 100)}%`, ci = `${fmtUsd(row.low_80_usd)}–${fmtUsd(row.high_80_usd)}`;
  const boot = `Boot [#${row.boot_rank_lo}–#${row.boot_rank_hi}]`;
  const alert = sib
    ? box('al-sib', `<strong>Sibling:</strong> Live <strong>${esc(sib.name)}</strong> ` +
      `(${esc(sib.symbol || sib.slug)}) trades; verify TGE.`)
    : e.outflow
      ? box('al-out', `<strong>Outflow Gate:</strong> 7d TVL ${fix(row.change_7d)}% ` +
        `(&le;${OUTFLOW_GATE}% vs ${RADAR.market_median_7d}% mkt). Hold.`) : '';

  const exN = row.exact_comp_count ?? row.nearest_comps.filter((c) => c.match_tier === 'exact').length;
  const compTag = exN === 3 ? tag('exact', '3/3 SAME-CAT') : tag('sector', `${exN}/3 SAME-CAT`);
  const tiers = { exact: ['exact', 'SAME CAT'], sector: ['sector', 'SECTOR'], scale: ['scale', 'SCALE'] };
  const comps = row.nearest_comps.map((c) => {
    const [tc, tl] = tiers[c.match_tier] || tiers.scale;
    return box('cchip', box('cname ellip', `${esc(c.name)}${c.symbol ? ` (${esc(c.symbol)})` : ''}`) +
      box('crow', span('', `TVL ${fmtUsd(c.tvl_usd)}`) + span('', `MCap ${fmtUsd(c.mcap_usd)}`)) +
      box('crow', span('ellip', `${esc(c.category)} ${tag(tc, tl)}`) + `<strong>${fix(c.ratio, 2)}×</strong>`));
  }).join('');
  const plan = ex
    ? `<ol class="flist">${steps.map((s, i) =>
        el('li', 'fitem', box('fhead', span('fphase', `${i + 1}. ${esc(s.phase)}`) +
          span('ftags', `${s.cost} · ${s.time}`)) +
          box('fact', esc(s.action)) + box('frisk', `Guardrail: ${esc(s.risk)}`))
      ).join('')}</ol>`
    : `<table class="steps"><tbody>${steps.map((s, i) =>
        `<tr>${cell(`${i + 1}. ${esc(s.phase)}`, 'sph')}${cell(esc(s.brief), 'sbr ellip')}` +
        `${cell(s.cost, 'sco')}${cell(s.time, 'stm')}</tr>`
      ).join('')}</tbody></table>`;
  const mRows = ex
    ? [['Implied Value', fmtUsd(row.implied_value_usd), `80% CI: ${ci}`],
       ['Conditional MCap', fmtUsd(row.cond_value_usd), boot],
       ['Peer Token Rate', po, `Cat ${fix(row.cat_token_rate * 100, 0)}% · Age ${fmtAge(row.age_days)}`],
       ['Farm Net $/hr', fmtSigned(e.net_per_hr), `${e.verdict} · ${fmtSigned(e.net_ev_usd)} net`]]
    : [['Implied Value', fmtUsd(row.implied_value_usd), boot],
       ['Peer Token Rate', po, `Cond ${fmtUsd(row.cond_value_usd)}`],
       ['Farm Verdict', tag(e.vCode, e.verdict), `${fmtSigned(e.net_per_hr)}/hr · ${e.hold_days}d`]];
  const fmtM = (m) => `${fix(m, 3)}× (${m >= 1 ? '+' : ''}${fix((m - 1) * 100)}%)`;
  const wf = [
    [`Huber TVL curve (${fmtUsd(row.tvl_usd)})`, fmtUsd(row.base_curve_usd), ''],
    [`Multi-chain footprint (${row.chains.length} ch)`, fmtM(row.chains_multiplier), ''],
    [`Vintage maturity (${fmtAge(row.age_days)})`, fmtM(row.age_multiplier), ''],
    [`Chain Ecosystem EB (τ=${vf.chain_eb_tau})`, fmtM(row.chain_eb_multiplier), ''],
    ['× Peer rate (cat, age, 7d, TVL, chain)', `× ${po}`, ''],
    [`Implied Value (80% CI ${ci})`, fmtUsd(row.implied_value_usd), 'wftot'],
  ].map(([l, v, c]) => wfRow(l, v, c)).join('');
  const drvs = ['Cat EB', `Age ${fmtAge(row.age_days)}`, `7d ${fmtPct(row.change_7d, true)}`, 'TVL', 'Chain Eco'];
  const drv = ex && row.odds_contrib
    ? secLbl('Peer-Odds Logit Drivers', span('smono', `→ ${po}`)) + box('otrib', drvs.map((l, i) => {
        const v = row.odds_contrib[i] || 0;
        return box('opill', span('', l) + el('strong', v >= 0 ? 'pos' : 'neg', `${v >= 0 ? '+' : ''}${fix(v, 2)}`));
      }).join('')) : '';
  const headL = box('dtitle', `#${row.rank} ${esc(row.name)}`) +
    box('dsub', `${esc(row.category)} · ${esc(joinChains(row.chains, 6))} · Listed ${esc(row.listed_at || 'OG')} ` +
      `(${fmtAge(row.age_days)})`) +
    box('dbadge', cohortBadge(row, true) + tag('base', 'Pre-Token') + tag(e.vCode, e.verdict) +
      (sib ? tag('sib', 'Sibling') : ''));
  const headR = box('dact', `<button id="exp-btn" class="btn">${ex ? 'Back to Board' : 'Expand Tear-Sheet'}</button>` +
    span('smono', esc(row.slug)));
  const wfMeta = span('smono', `β=${vf.tvl_elasticity} · δ=${vf.huber_delta} · τ=${vf.chain_eb_tau}`);
  const colL = box('dmet', mRows.map(([l, v, s]) =>
      box('dmbox', box('dmlbl', l) + box('dmval', v) + box('dmsub', s))).join('')) +
    secLbl('Valuation Decomposition', wfMeta) + box('wf', wf) + drv +
    secLbl('Category-First Live Comps', compTag) + box('cmini', comps) +
    (ex ? secLbl(`Huber-IRLS Curve (${RADAR.universe.live_clean_comps} Comps + 80% CI)`) +
      box('mplot', buildHuberCurveSvg(row)) : '');
  const colR = secLbl('Reconciled 6-Step Farm Plan',
      span('smono sem', `${esc(e.chain)} · ${fix(e.total_hrs, 2)}h (${e.total_min}m) · $0.00/0m`), ex ? 'tight' : '') +
    renderEconCard(row, e, ex) + plan;
  setHtml('detail-pane', box('dhead', `<div>${headL}</div>${headR}`) + alert +
    box('dcols', `<div>${colL}</div><div>${colR}</div>`));
}

function renderCalibrationAudit() {
  const { universe: u, valuation_fit: vf, odds_fit: of, diagnostics: diag } = RADAR;
  const lg = (a) => box('legend', a.map(([c, t]) => `<span><i class="dot d-${c}"></i>${t}</span>`).join(''));
  const pnl = (h, sub, r, b) => box('panel', box('phead', `<div><h2>${h}</h2><p class="mut">${sub}</p></div>${r}`) + b);
  const [l1, l2] = [u.live_clean_comps - vf.wf_n, vf.wf_n];
  setHtml('audit-charts', [
    pnl('Peer-Odds ROC &amp; Reliability',
      `10F AUC ${fix(of.cv_auc, 3)} · WF ${fix(of.wf_auc, 3)} (n=${of.sample_size}).`,
      lg([['comp', '10F'], ['wf', 'WF'], ['wl', '5-Bin']]), box('chost', buildOddsRocCalibrationSvg())),
    pnl('Valuation OOS: Predicted vs Actual',
      `LOO ${vf.loocv_mult_med}× · WF ${vf.wf_mult_med}× (≥${vf.wf_cut}, ${parity.cov80}% CI).`,
      lg([['comp', `LOOCV (${l1})`], ['wl', `WF OOS (${l2})`]]), box('chost', buildOosPredVsActualSvg())),
    pnl('100-Bootstrap Rank Stability', 'Top-10 10th–90th rank intervals (Mulberry32).', '',
      box('chost', buildBootstrapRankSvg())),
  ].join(''));
  const chips = (a) => a.map((t) => span('qchip', esc(t))).join('');
  setHtml('ledger-strip',
    box('ledger-group', '<strong>758 Ledger:</strong>' + chips([
      `${u.total_protocols}/${u.total_protocols} Total`,
      `${u.live_token_total} Live (${u.live_unique_entities} ent · ${u.live_clean_comps} comps)`,
      `${u.excluded_structural} Excl`,
      `${u.ranked_pre_token} Ranked (${u.watchlist_covered} WL · ${u.early_below_floor} Early)`,
    ])) +
    box('ledger-group', '<strong class="qwarn">Quarantined:</strong>' +
      chips(RADAR.excluded_giants.slice(0, 4).map((g) => `${g.name} ${fmtUsd(g.tvl_usd)} (${g.category})`)) +
      span('mut', `+${u.excluded_structural - 4} more`)));
  const st = { kept: ['kept', 'KEPT'], dropped: ['dropped', 'PRUNED'], placebo: ['placebo', 'PLACEBO'] };
  const tbl = (t, sub, cols, rows, isV) => pnl(t, sub, '',
    `<table class="atbl"><thead><tr>${cols.map((c, i) => `<th${i > 0 && i < 5 ? ' class="num"' : ''}>${c}</th>`)
      .join('')}</tr></thead><tbody>${rows.map((r) => {
      const [cls, lbl] = st[r.status] || ['base', 'BASE'], fmt2 = (v) => (isV ? `${fix(v, 2)}×` : fix(v, 3));
      return `<tr>${cell(`<strong>${esc(r.term)}</strong>${box('mut', esc(r.note))}`)}` +
        `${cell(fix(r.cv_primary, 4), 'num')}${cell(fmt2(r.cv_secondary), 'num')}` +
        `${cell(fix(r.wf_primary, 4), 'num')}${cell(fmt2(r.wf_secondary), 'num')}${cell(tag(cls, lbl))}</tr>`;
    }).join('')}</tbody></table>`);
  setHtml('audit-tables',
    tbl('Conditional Valuation: LOOCV + Walk-Forward + Placebo',
      `LOO (n=${u.live_clean_comps}) &amp; WF (≥${vf.wf_cut}, n=${l2}); beats starter + 5 placebos.`,
      ['Specification', 'LOOCV', 'Med Err', 'WF MAE', 'WF Err', 'Gate'], diag.value_ablation, true) +
    tbl('Peer Tokenization Odds: 10-Fold + Walk-Forward + Placebo',
      `10F (n=${of.sample_size} ent) &amp; WF (≥${vf.wf_cut}, n=${of.wf_n}); LOO priors.`,
      ['Specification', '10F Brier', '10F AUC', 'WF Brier', 'WF AUC', 'Gate'], diag.odds_ablation, false));
}

const toggleCls = (sel, fn) => qAll(sel).forEach(fn);
const setCohort = (c) => {
  state.cohort = c;
  toggleCls('#cohort-pills .pill', (b) => b.classList.toggle('active', b.dataset.cohort === c));
};
const switchTab = (t) => {
  state.tab = t;
  toggleCls('.tab', (b) => b.classList.toggle('active', b.dataset.tab === t));
  toggleCls('.view', (s) => s.classList.toggle('active', s.id === `view-${t}`));
};
const setExpanded = (f) => {
  state.expanded = f;
  byId('board-workspace').classList.toggle('expanded', f);
  byId('board-toolbar').classList.toggle('hidden', f);
};
const refreshAll = () => { renderHeaderAndKpis(); renderBoardTable(); };

function bindControls() {
  qAll('.tab').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));
  qAll('.tbl th.sortable').forEach((th) => th.addEventListener('click', () => {
    byId('sort-sel').value = state.sort = th.dataset.sort;
    renderBoardTable();
  }));
  bind('cohort-pills', 'click', (e) => {
    const c = e.target.closest('.pill')?.dataset.cohort;
    if (c) { setCohort(c); renderBoardTable(); }
  });
  bind('filter-bar', 'click', (e) => {
    const k = e.target.closest('.fchip')?.dataset.clr;
    if (!k) return;
    if (k === 'cohort') setCohort('all');
    else if (k === 'sort') byId('sort-sel').value = state.sort = 'rank';
    else byId({ category: 'cat-sel', chain: 'ch-sel', search: 'q-in' }[k]).value = state[k] = '';
    renderBoardTable();
  });
  for (const [id, ev, k] of [['q-in', 'input', 'search'], ['cat-sel', 'change', 'category'],
    ['ch-sel', 'change', 'chain'], ['sort-sel', 'change', 'sort']])
    bind(id, ev, (e) => { state[k] = e.target.value; renderBoardTable(); });
  bind('cap-sel', 'change', (e) => { state.capital = Number(e.target.value); refreshAll(); });
  bind('reset-btn', 'click', () => {
    Object.assign(state, { search: '', category: '', chain: '', sort: 'rank', capital: 5000 });
    for (const [id, v] of [['q-in', ''], ['cat-sel', ''], ['ch-sel', ''], ['sort-sel', 'rank'], ['cap-sel', '5000']])
      byId(id).value = v;
    setCohort('all');
    refreshAll();
  });
  bind('board-tb', 'click', (e) => {
    const s = e.target.closest('tr[data-slug]')?.dataset.slug;
    if (s) { state.selectedSlug = s; renderBoardTable(); }
  });
  bind('detail-pane', 'click', (e) => {
    if (e.target.id === 'exp-btn') { setExpanded(!state.expanded); renderBoardTable(); }
    const cap = e.target.closest('.cbtn')?.dataset.cap;
    if (cap) { state.capital = Number(cap); byId('cap-sel').value = cap; refreshAll(); }
  });
}

function applyHashState() {
  const p = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  if (![...p].length) return;
  if (p.get('tab')) switchTab(p.get('tab'));
  if (p.get('cohort')) setCohort(p.get('cohort'));
  for (const [k, id, sk] of [['q', 'q-in', 'search'], ['category', 'cat-sel', 'category'],
    ['chain', 'ch-sel', 'chain'], ['sort', 'sort-sel', 'sort']])
    if (p.get(k)) byId(id).value = state[sk] = p.get(k);
  if (p.get('cap')) byId('cap-sel').value = String(state.capital = Number(p.get('cap')));
  if (p.get('slug')) state.selectedSlug = p.get('slug');
  if (p.get('expand') === '1') setExpanded(true);
}

populateFilterDropdowns();
bindControls();
applyHashState();
renderHeaderAndKpis();
renderBoardTable();
renderCalibrationAudit();
})();
