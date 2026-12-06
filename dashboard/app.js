// Token Launch Radar — Interactive static dashboard (zero network, zero frameworks).
// Uses window.RADAR (../data.js) and window.RADAR_MODEL (./model.js) to render the ranked
// pre-token board, tear-sheet & live farm plans, calibration scatter, and placebo audit.

(function initRadarDashboard() {
  const RADAR = window.RADAR, MODEL = window.RADAR_MODEL;
  if (!RADAR || !Array.isArray(RADAR.rows) || !MODEL) {
    document.body.innerHTML = '<main style="padding:24px;font-family:sans-serif">Missing ../data.js or model.js. Run main.ts first.</main>';
    return;
  }

  const $ = (id) => document.getElementById(id);
  const qa = (sel) => document.querySelectorAll(sel);
  const esc = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const fmtPct = (v, s) => (v == null || !Number.isFinite(v)) ? '—' : `${s && v > 0 ? '+' : ''}${v.toFixed(1)}%`;
  const fmtAge = (d) => d == null ? 'Unknown' : d >= 365 ? (d / 365).toFixed(1) + 'y' : d + 'd';
  const fmtUsd = (v) => {
    if (v == null || !Number.isFinite(v)) return '—';
    const a = Math.abs(v);
    return a >= 999_500_000 ? '$' + (v / 1e9).toFixed(2) + 'B' : a >= 999_500 ? '$' + (v / 1e6).toFixed(1) + 'M' : a >= 1e3 ? '$' + (v / 1e3).toFixed(0) + 'K' : '$' + Math.round(v).toLocaleString('en-US');
  };

  const state = {
    tab: 'board', cohort: 'all', search: '', category: '', chain: '', sort: 'rank',
    selectedSlug: RADAR.rows[0] ? RADAR.rows[0].slug : '', detailExpanded: false, compsSearch: '',
    sandbox: { beta: RADAR.valuation_fit.tvl_elasticity, tau: RADAR.valuation_fit.eb_tau, growthTilt: 0, ageTilt: 0 },
  };
  const effectiveRows = () => MODEL.rescoreRows(RADAR.rows, RADAR.valuation_fit, state.sandbox);

  function renderKpiStrip() {
    const u = RADAR.universe, vf = RADAR.valuation_fit, of = RADAR.odds_fit;
    const cut = (((vf.starter_loocv_mae - vf.loocv_mae) / vf.starter_loocv_mae) * 100).toFixed(1);
    const txt = (id, s) => { $(id).textContent = s; };
    txt('snapshot-meta', `SEALED DEFILLAMA SNAPSHOT · AS OF ${RADAR.as_of} · ${u.total_protocols} PROTOCOLS ACCOUNTED · ZERO NETWORK`);
    txt('foot-version', `${RADAR.model_version} · snapshot ${RADAR.as_of}`);
    txt('cnt-all', u.ranked_pre_token); txt('cnt-wl', u.watchlist_covered); txt('cnt-early', u.early_below_floor); txt('cnt-sib', u.sibling_flagged);
    txt('legend-comp-n', `n=${u.live_clean_comps}`); txt('legend-wl-n', u.watchlist_covered);
    txt('scatter-caption', `${u.live_clean_comps} clean live-token comparables fitted via Huber-IRLS with 80% LOOCV conformal band.`);
    txt('ledger-title', `${u.total_protocols}-Protocol Universe Reconciliation Ledger`);
    txt('val-audit-sub', `Evaluated out-of-sample on all ${u.live_clean_comps} clean live comps. Terms must beat both base and best placebo.`);
    txt('odds-audit-sub', `L2-regularized logistic fit on all ${of.sample_size} clean protocols (${of.tokenized_count} tokenized vs ${u.ranked_pre_token} pre-token). Historical peer rate only.`);

    $('kpi-strip').innerHTML = [
      ['kpi-good', 'Watchlist Floor Coverage', `${u.watchlist_covered}/${u.watchlist_total} (100%)`, `+${u.early_below_floor} early (<$50M) · +${u.above_floor_off_watchlist} off-WL`],
      ['', 'Huber TVL Elasticity (β)', `β = ${vf.tvl_elasticity.toFixed(3)}`, `${fmtUsd(vf.baseline_at_100m_usd)} baseline @ $100M TVL (n=${u.live_clean_comps})`],
      ['kpi-good', 'LOOCV Log-MAE vs Starter', `${vf.loocv_mae.toFixed(3)} (-${cut}%)`, `Starter ${vf.starter_loocv_mae.toFixed(3)} (${vf.starter_mult_med}×) → ${vf.loocv_mult_med}× med err`],
      ['', 'Peer Odds 10-Fold CV', `AUC ${of.cv_auc.toFixed(3)}`, `Brier ${of.cv_brier.toFixed(4)} vs ${of.base_brier.toFixed(4)} base (n=${of.sample_size})`],
      ['kpi-warn', 'Sibling-Token Hygiene', `${u.sibling_flagged} Flagged`, `Auto-matched via slug stem (${u.live_token_total} live tokens)`],
    ].map(([c, l, v, n]) => `<div class="kpi ${c}"><div class="kpi-label">${esc(l)}</div><div class="kpi-value">${esc(v)}</div><div class="kpi-note">${esc(n)}</div></div>`).join('');
  }

  function populateFilterDropdowns() {
    const cats = new Map(), chains = new Map();
    for (const r of RADAR.rows) {
      cats.set(r.category, (cats.get(r.category) || 0) + 1);
      for (const c of r.chains) chains.set(c, (chains.get(c) || 0) + 1);
    }
    const fill = (id, list) => list.forEach(([k, n]) => $(id).appendChild(Object.assign(document.createElement('option'), { value: k, textContent: `${k} (${n})` })));
    fill('cat-select', [...cats.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
    fill('chain-select', [...chains.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 35));
  }

  function getFilteredRows(all) {
    const q = state.search.trim().toLowerCase();
    return all.filter((r) => {
      if (state.cohort === 'watchlist' && !r.on_watchlist) return false;
      if (state.cohort === 'early' && r.tvl_usd >= RADAR.floor_usd) return false;
      if (state.cohort === 'high-odds' && r.peer_odds < 0.55) return false;
      if (state.cohort === 'standalone' && r.sibling_token) return false;
      if (state.cohort === 'sibling' && !r.sibling_token) return false;
      if (state.category && r.category !== state.category) return false;
      if (state.chain && !r.chains.includes(state.chain)) return false;
      return !q || `${r.name} ${r.slug} ${r.category} ${r.chains.join(' ')}`.toLowerCase().includes(q);
    }).sort((a, b) => {
      if (state.sort === 'ev') return b.eff_ev - a.eff_ev || a.eff_rank - b.eff_rank;
      if (state.sort === 'tvl') return b.tvl_usd - a.tvl_usd || a.eff_rank - b.eff_rank;
      if (state.sort === 'odds') return b.peer_odds - a.peer_odds || a.eff_rank - b.eff_rank;
      if (state.sort === 'growth') return (b.change_7d ?? -9999) - (a.change_7d ?? -9999);
      if (state.sort === 'age') return (b.age_days ?? -1) - (a.age_days ?? -1);
      return a.eff_rank - b.eff_rank;
    });
  }

  function whiskerSvg(lo, mid, hi, maxHi) {
    const minA = 5.3, span = Math.max(8.8, Math.log10(Math.max(1e6, maxHi))) - minA;
    const mx = (v) => Math.max(2, Math.min(82, ((Math.log10(Math.max(1e5, v)) - minA) / span) * 80 + 2)).toFixed(1);
    return `<svg width="84" height="10" viewBox="0 0 84 10"><line x1="2" y1="5" x2="82" y2="5" stroke="#e5dfd2" stroke-width="1.5"/><line x1="${mx(lo)}" y1="5" x2="${mx(hi)}" y2="5" stroke="#1b497d" stroke-width="2.5" stroke-linecap="round" opacity=".5"/><circle cx="${mx(mid)}" cy="5" r="2.8" fill="#1b497d"/></svg>`;
  }

  const sEl = (x1, y1, x2, y2, st = '#e7e2d6') => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${st}"/>`;
  const sTx = (x, y, t, a = 'middle', c = '#687382', sz = 10, ex = '') => `<text x="${x}" y="${y}" text-anchor="${a}" fill="${c}" font-family="Consolas,monospace" font-size="${sz}"${ex}>${t}</text>`;

  /** Unified log(TVL) vs log(MCap) calibration scatter SVG (full view & expanded tear-sheet). */
  function buildCalibrationSvg(focus) {
    const mini = Boolean(focus), w = mini ? 540 : 720, h = mini ? 136 : 300;
    const pl = mini ? 52 : 72, pr = mini ? 14 : 18, pt = mini ? 14 : 16, pb = mini ? 22 : 36, pw = w - pl - pr, ph = h - pt - pb;
    const minX = Math.log10(4e6), maxX = Math.log10(mini ? 2e10 : 4e10), minY = Math.log10(mini ? 4e5 : 3e5), maxY = Math.log10(mini ? 2e10 : 4e10);
    const sx = (v) => pl + ((Math.max(minX, Math.min(maxX, v)) - minX) / (maxX - minX)) * pw;
    const sy = (v) => pt + (1 - (Math.max(minY, Math.min(maxY, v)) - minY) / (maxY - minY)) * ph;
    const vf = RADAR.valuation_fit, top = [], bot = [], mid = [], N = mini ? 30 : 40;
    for (let i = 0; i <= N; i++) {
      const lx = minX + (i / N) * (maxX - minX), lm = vf.intercept_at_100m + vf.tvl_elasticity * Math.log(10 ** lx / 1e8), x = sx(lx).toFixed(1);
      mid.push(`${x},${sy(lm / Math.LN10).toFixed(1)}`);
      top.push(`${x},${sy((lm + vf.conformal_q90_log) / Math.LN10).toFixed(1)}`);
      bot.unshift(`${x},${sy((lm + vf.conformal_q10_log) / Math.LN10).toFixed(1)}`);
    }
    const fs = mini ? 9 : 10, yt = mini ? [1e6, 1e7, 1e8, 1e9] : [1e6, 1e7, 1e8, 1e9, 1e10];
    const grid = [1e7, 1e8, 1e9, 1e10].map((v) => { const x = sx(Math.log10(v)).toFixed(1); return sEl(x, pt, x, h - pb) + sTx(x, h - (mini ? 7 : 14), fmtUsd(v), 'middle', '#687382', fs); }).join('')
      + yt.map((v) => { const y = sy(Math.log10(v)).toFixed(1); return sEl(pl, y, w - pr, y) + sTx(pl - 6, Number(y) + 3.2, fmtUsd(v), 'end', '#687382', fs); }).join('');
    const comps = RADAR.live_comps.map((c) => `<circle cx="${sx(Math.log10(c.tvl_usd)).toFixed(1)}" cy="${sy(Math.log10(c.mcap_usd)).toFixed(1)}" r="${mini ? 2.5 : 3.4}" fill="#1b497d" opacity="${mini ? .55 : .68}"><title>${esc(c.name)}: TVL ${fmtUsd(c.tvl_usd)}, MCap ${fmtUsd(c.mcap_usd)}</title></circle>`).join('');
    let over;
    if (mini) {
      const rx = sx(Math.log10(focus.tvl_usd)).toFixed(1), ry = sy(Math.log10(focus.eff_val)).toFixed(1), rLo = sy(Math.log10(focus.eff_low)).toFixed(1), rHi = sy(Math.log10(focus.eff_high)).toFixed(1);
      over = `<line x1="${rx}" y1="${rHi}" x2="${rx}" y2="${rLo}" stroke="#136b52" stroke-width="2.5"/><circle cx="${rx}" cy="${ry}" r="5.2" fill="#136b52" stroke="#fff" stroke-width="1.8"/>${sTx(Math.min(w - 135, Number(rx) + 8), Math.max(pt + 10, Number(rHi) - 4), `${esc(focus.name)}: ${fmtUsd(focus.eff_val)}`, 'start', '#136b52', 10, ' font-weight="700"')}${sTx(w - pr, pt + 8, `Blue: ${RADAR.universe.live_clean_comps} live comps · Rust: Huber curve &amp; 80% CI`, 'end', '#687382', 8.5)}`;
    } else {
      const wl = RADAR.rows.filter((r) => r.on_watchlist).map((r) => `<circle cx="${sx(Math.log10(r.tvl_usd)).toFixed(1)}" cy="${sy(Math.log10(r.implied_value_usd)).toFixed(1)}" r="4" fill="#136b52" stroke="#fff" stroke-width="1"><title>WL: ${esc(r.name)} — ${fmtUsd(r.implied_value_usd)}</title></circle>`).join('');
      over = `${wl}<text x="${pl + pw / 2}" y="${h - 2}" text-anchor="middle" fill="#4e5968" font-size="10.5" font-weight="600">Protocol TVL (log scale)</text><text x="14" y="${pt + ph / 2}" text-anchor="middle" fill="#4e5968" font-size="10.5" font-weight="600" transform="rotate(-90 14 ${pt + ph / 2})">Market Cap / Implied Value</text>`;
    }
    return `<svg viewBox="0 0 ${w} ${h}">${grid}<polygon points="${top.join(' ')} ${bot.join(' ')}" fill="#b54524" opacity=".11"/><polyline points="${mid.join(' ')}" fill="none" stroke="#b54524" stroke-width="${mini ? 2 : 2.4}"/>${comps}${over}</svg>`;
  }

  function renderBoardTable() {
    const all = effectiveRows(), rows = getFilteredRows(all);
    const maxHi = all.reduce((m, r) => Math.max(m, r.eff_high), 1e8);
    if (!rows.some((r) => r.slug === state.selectedSlug) && rows.length) state.selectedSlug = rows[0].slug;
    const tvl = rows.reduce((s, r) => s + r.tvl_usd, 0);
    $('result-summary').textContent = `Showing ${rows.length} of ${all.length} pre-token protocols · Combined TVL ${fmtUsd(tvl)}`;
    if (!rows.length) {
      $('board-tbody').innerHTML = '<tr><td colspan="8" style="padding:20px;text-align:center;color:#76808f">No protocols match current filters.</td></tr>';
      renderDetailInspector(null); return;
    }
    $('board-tbody').innerHTML = rows.map((r) => {
      const gCls = r.change_7d == null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      const wl = r.on_watchlist ? '<span class="tag tag-wl">WL</span>' : r.tvl_usd < RADAR.floor_usd ? '<span class="tag tag-early">EARLY</span>' : '';
      const sib = r.sibling_token ? `<span class="tag tag-sib">SIB:${esc(r.sibling_token.symbol || 'LIVE')}</span>` : '';
      const pct = Math.round(r.peer_odds * 100);
      const ch = r.chains.slice(0, 2).join(', ') + (r.chains.length > 2 ? ` +${r.chains.length - 2}` : '');
      return `<tr class="${r.slug === state.selectedSlug ? 'selected' : ''}" data-slug="${esc(r.slug)}"><td class="num">${r.eff_rank}</td><td><div class="proto-name">${esc(r.name)} ${wl} ${sib}</div><div class="proto-meta">${esc(ch || 'Multi-chain')} · Age ${esc(fmtAge(r.age_days))}</div></td><td>${esc(r.category)}</td><td class="num">${fmtUsd(r.tvl_usd)}</td><td class="num ${gCls}">${fmtPct(r.change_7d, true)}</td><td class="num"><div class="val-cell"><span class="val-main">${fmtUsd(r.eff_val)}</span>${whiskerSvg(r.eff_low, r.eff_val, r.eff_high, maxHi)}<span class="val-band">${fmtUsd(r.eff_low)}–${fmtUsd(r.eff_high)}</span></div></td><td class="num"><div class="odds-bar-wrap"><span>${pct}%</span><div class="odds-track"><div class="odds-fill" style="width:${pct}%"></div></div></div></td><td class="num">${fmtUsd(r.eff_ev)}</td></tr>`;
    }).join('');
    renderDetailInspector(rows.find((r) => r.slug === state.selectedSlug) || rows[0]);
  }

  function renderDetailInspector(row) {
    const host = $('detail-pane');
    if (!row) { host.innerHTML = '<p class="muted">Select a protocol row to inspect valuation breakdown, live comps, and farm plan.</p>'; return; }
    const farm = MODEL.buildStructuredFarmPlan(row);
    const sib = row.sibling_token ? `<div class="sibling-alert"><strong>Sibling-Token Hygiene Notice:</strong> Snapshot carries live sibling <strong>${esc(row.sibling_token.name)}</strong> (${esc(row.sibling_token.symbol || row.sibling_token.slug)}${row.sibling_token.mcap_usd ? ', MCap ' + fmtUsd(row.sibling_token.mcap_usd) : ''}). Confirm whether incentives issue a new token or distribute the sibling asset.</div>` : '';
    const comps = row.nearest_comps.map((c) => `<div class="comp-chip"><div class="comp-chip-name">${esc(c.name)} ${c.symbol ? '(' + esc(c.symbol) + ')' : ''}</div><div class="comp-chip-row"><span>TVL ${fmtUsd(c.tvl_usd)}</span><span>MCap ${fmtUsd(c.mcap_usd)}</span></div><div class="comp-chip-row"><span>${esc(c.category || 'DeFi')}</span><strong>${c.ratio.toFixed(2)}×</strong></div></div>`).join('');
    const steps = farm.steps.map((s, i) => `<li class="farm-item"><div class="farm-item-head"><span class="farm-phase">${i + 1}. ${esc(s.phase)}</span><span class="farm-tags">${esc(s.cost)} · ${esc(s.time)}</span></div><div class="farm-action">${esc(s.action)}</div><div class="farm-risk">Guardrail: ${esc(s.risk)}</div></li>`).join('');
    const mPct = ((row.category_multiplier - 1) * 100).toFixed(1), mS = row.category_multiplier >= 1 ? '+' : '';
    const cM = row.chains_multiplier || 1, cPct = ((cM - 1) * 100).toFixed(1), cS = cM >= 1 ? '+' : '';
    const mini = state.detailExpanded ? `<div class="section-label"><span>Position on Huber-IRLS Calibration Curve (${RADAR.universe.live_clean_comps} Live Comps + 80% Band)</span></div><div class="mini-scatter-box">${buildCalibrationSvg(row)}</div>` : '';

const dm = (l, v, s) => `<div class="dm-box"><div class="dm-label">${l}</div><div class="dm-val">${v}</div><div class="dm-sub">${s}</div></div>`;
    host.innerHTML = `<div class="detail-header"><div><div class="detail-title">#${row.eff_rank} ${esc(row.name)}</div><div class="detail-sub">${esc(row.category)} · ${esc(row.chains.join(', ') || 'Multi-chain')} · Listed ${esc(row.listed_at || 'N/A')} (${esc(fmtAge(row.age_days))})</div><div class="detail-badges">${row.on_watchlist ? '<span class="tag tag-wl">Watchlist ≥$50M</span>' : '<span class="tag tag-early">Early / Off-WL</span>'}<span class="tag tag-base">Pre-Token</span>${row.sibling_token ? '<span class="tag tag-sib">Sibling Flagged</span>' : ''}</div></div><div class="detail-actions"><button id="toggle-expand-btn" class="btn-ghost" type="button">${state.detailExpanded ? 'Back to Split Board' : 'Expand Tear-Sheet'}</button><span class="mono" style="font-size:10.5px;color:#76808f">${esc(row.slug)}</span></div></div>${sib}<div class="detail-cols"><div><div class="detail-metrics">${dm('Implied Launch Value', fmtUsd(row.eff_val), `80% CI: ${fmtUsd(row.eff_low)}–${fmtUsd(row.eff_high)}`)}${dm('Peer Tokenization Rate', `${(row.peer_odds * 100).toFixed(1)}%`, `Cat peer rate ${(row.cat_token_rate * 100).toFixed(0)}%`)}${dm('Odds-Weighted Value', fmtUsd(row.eff_ev), `TVL ${fmtUsd(row.tvl_usd)} (${fmtPct(row.change_7d, true)} 7d)`)}</div><div class="section-label"><span>Valuation Model Breakdown</span><span class="mono" style="font-size:10px;color:#56606e">Huber β=${RADAR.valuation_fit.tvl_elasticity} · EB τ=${RADAR.valuation_fit.eb_tau}</span></div><div class="waterfall"><span>Huber TVL power-law base (${fmtUsd(row.tvl_usd)} TVL)</span><span class="mono">${fmtUsd(row.base_curve_usd)}</span><span>Multi-chain footprint (${row.chains.length} chain${row.chains.length === 1 ? '' : 's'}, CV-kept)</span><span class="mono">${cM.toFixed(3)}× (${cS}${cPct}%)</span><span>Empirical-Bayes category adj (${esc(row.category)}, n=${row.cat_comp_count} comps)</span><span class="mono">${row.category_multiplier.toFixed(3)}× (${mS}${mPct}%)</span><span>7d growth &amp; listing age in MCap level (placebo-gated)</span><span class="mono">1.000× (applied in Peer Odds)</span><span class="wf-total">Conditional Implied Launch Value</span><span class="mono wf-total">${fmtUsd(row.eff_val)}</span></div><div class="section-label"><span>Closest Live-Token Market Comps (in Snapshot)</span></div><div class="comps-mini">${comps}</div>${mini}</div><div><div class="section-label" style="margin-top:0"><span>Concrete 6-Step Farm Execution Plan</span><span class="mono" style="font-size:10px;color:#136b52">${esc(farm.chain)}</span></div><div class="farm-summary-bar"><span>Principal: $${farm.capital_usd}</span><span>Hold: ${farm.hold_days}d</span><span>Est. Gas: $${farm.est_total_gas_usd.toFixed(2)}</span><span>Chain: ${esc(farm.chain)}</span></div><ol class="farm-list">${steps}</ol></div></div>`;

    $('toggle-expand-btn').addEventListener('click', () => {
      state.detailExpanded = !state.detailExpanded;
      $('board-workspace').classList.toggle('detail-expanded', state.detailExpanded);
      renderDetailInspector(row);
    });
  }

  function renderCategoryMultipliersSvg() {
    const entries = Object.entries(RADAR.valuation_fit.category_offsets).filter(([, i]) => i.n >= RADAR.valuation_fit.eb_min_comps).sort((a, b) => b[1].log_adj - a[1].log_adj).slice(0, 12);
    const w = 470, rh = 23, h = entries.length * rh + 26, midX = 285;
    const bars = entries.map(([cat, i], idx) => {
      const y = 14 + idx * rh, dx = Math.max(-115, Math.min(115, i.log_adj * 190)), x = dx >= 0 ? midX : midX + dx, bw = Math.max(2, Math.abs(dx));
      return `<text x="${midX - 122}" y="${y + 11}" text-anchor="end" fill="#131a24" font-size="11" font-weight="600">${esc(cat)} (n=${i.n})</text><rect x="${x.toFixed(1)}" y="${y + 2}" width="${bw.toFixed(1)}" height="12" rx="2" fill="${dx >= 0 ? '#136b52' : '#b54524'}" opacity=".86"/>${sTx((dx >= 0 ? midX + bw + 5 : midX + dx - 5).toFixed(1), y + 11.5, `${i.mult.toFixed(2)}×`, dx >= 0 ? 'start' : 'end', '#4e5968', 10.2)}`;
    }).join('');
    $('cat-mult-chart').innerHTML = `<svg viewBox="0 0 ${w} ${h}"><line x1="${midX}" y1="6" x2="${midX}" y2="${h - 14}" stroke="#8d96a3" stroke-dasharray="3 2"/>${bars}${sTx(midX, h - 2, '1.00× Neutral Baseline', 'middle', '#687382', 9.5)}</svg>`;
  }

  function renderLiveCompsTable() {
    const q = state.compsSearch.trim().toLowerCase();
    $('comps-tbody').innerHTML = RADAR.live_comps
      .filter((c) => !q || `${c.name} ${c.symbol || ''} ${c.category || ''}`.toLowerCase().includes(q))
      .map((c) => `<tr><td><strong>${esc(c.name)}</strong> <span class="muted">(${esc(c.slug)})</span></td><td class="mono">${esc(c.symbol || '—')}</td><td>${esc(c.category || 'Other')}</td><td class="num">${fmtUsd(c.tvl_usd)}</td><td class="num"><strong>${fmtUsd(c.mcap_usd)}</strong></td><td class="num">${c.ratio.toFixed(2)}×</td></tr>`).join('');
  }

  function renderAuditView() {
    const u = RADAR.universe, vf = RADAR.valuation_fit;
    $('ledger-grid').innerHTML = [
      [u.total_protocols, 'Total Snapshot Protocols', 'All DefiLlama protocols ≥ $5M TVL'],
      [u.live_token_total, 'Live-Token Excluded', `${u.live_clean_comps} clean comps used to fit model`],
      [u.excluded_structural, 'Structural Excluded', 'Bridges, LST/LRT, CEX, wrappers, versioned'],
      [u.ranked_pre_token, 'Ranked Pre-Token Board', '100% clean non-wrapper pre-token set'],
      [`${u.watchlist_covered}/${u.watchlist_total}`, 'Official Watchlist Floor', 'All 40 floor slugs covered (≥ $50M)'],
      [u.early_below_floor, 'Early Radar (<$50M TVL)', `+${u.above_floor_off_watchlist} off-WL ≥$50M (${u.sibling_flagged} sibling-flagged)`],
    ].map(([n, t, d]) => `<div class="ledger-cell"><div class="ledger-n">${esc(n)}</div><div class="ledger-t">${esc(t)}</div><div class="ledger-d">${esc(d)}</div></div>`).join('');
    $('formula-bar').textContent = `Fitted Valuation: log(MCap) = ${vf.intercept_at_100m.toFixed(3)} + ${vf.tvl_elasticity.toFixed(3)}·log(TVL/$100M) ${vf.chains_slope >= 0 ? '+' : '−'} ${Math.abs(vf.chains_slope).toFixed(3)}·log(chains) + EB_cat(τ=${vf.eb_tau})  |  80% Conformal: [${vf.conformal_q10_log.toFixed(2)}, +${vf.conformal_q90_log.toFixed(2)}]`;

    const rowHtml = (r, isVal) => `<tr><td><strong>${esc(r.term)}</strong><div class="muted">${esc(r.note)}</div></td><td class="num">${r.metric_primary.toFixed(4)}</td><td class="num">${isVal && r.status !== 'placebo' ? r.metric_secondary.toFixed(2) + '×' : r.metric_secondary.toFixed(4)}</td><td class="num ${r.delta_vs_base < 0 ? 'pos' : ''}">${r.delta_vs_base >= 0 ? '+' : ''}${r.delta_vs_base.toFixed(4)}</td><td><span class="tag tag-${r.status === 'kept' ? 'kept">KEPT' : r.status === 'dropped' ? 'dropped">PRUNED' : r.status === 'placebo' ? 'placebo">PLACEBO' : 'base">BASE'}</span></td></tr>`;
    $('val-ablation-tbody').innerHTML = RADAR.diagnostics.value_ablation.map((r) => rowHtml(r, true)).join('');
    $('odds-ablation-tbody').innerHTML = RADAR.diagnostics.odds_ablation.map((r) => rowHtml(r, false)).join('');
    renderSandboxControls();
  }

  function renderSandboxControls() {
    const sb = state.sandbox;
    $('sandbox-controls').innerHTML = [
      ['sl-beta', 'lbl-beta', 'TVL Elasticity (β)', 0.2, 1.0, 0.01, sb.beta.toFixed(2), sb.beta.toFixed(3)],
      ['sl-tau', 'lbl-tau', 'Category EB Shrinkage (τ)', 2, 40, 1, sb.tau.toFixed(0), sb.tau.toFixed(0)],
      ['sl-g', 'lbl-g', 'Experimental 7d Growth Tilt', -0.3, 0.5, 0.05, sb.growthTilt.toFixed(2), sb.growthTilt.toFixed(2)],
      ['sl-a', 'lbl-a', 'Experimental Listing Age Tilt', -0.3, 0.3, 0.05, sb.ageTilt.toFixed(2), sb.ageTilt.toFixed(2)],
    ].map(([id, lb, t, mn, mx, st, v, disp]) => `<div class="slider-group"><label><span>${t}</span><span class="mono" id="${lb}">${disp}</span></label><input id="${id}" type="range" min="${mn}" max="${mx}" step="${st}" value="${v}" /></div>`).join('');
    const upd = () => { $('sandbox-status').textContent = 'Live Top 3 under current sliders: ' + effectiveRows().slice(0, 3).map((r) => `#${r.eff_rank} ${r.name} (${fmtUsd(r.eff_val)})`).join(' · '); };
    upd();
    [['sl-beta', 'lbl-beta', 'beta', 3], ['sl-tau', 'lbl-tau', 'tau', 0], ['sl-g', 'lbl-g', 'growthTilt', 2], ['sl-a', 'lbl-a', 'ageTilt', 2]].forEach(([id, lb, k, d]) => {
      $(id).addEventListener('input', (e) => { state.sandbox[k] = Number(e.target.value); $(lb).textContent = state.sandbox[k].toFixed(d); upd(); renderBoardTable(); });
    });
  }

  function switchTab(name) {
    state.tab = name;
    qa('.tab').forEach((b) => { const a = b.dataset.tab === name; b.classList.toggle('active', a); b.setAttribute('aria-selected', String(a)); });
    qa('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${name}`));
  }

  function bindControls() {
    qa('.tab').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));
    qa('#cohort-pills .pill').forEach((p) => p.addEventListener('click', () => { state.cohort = p.dataset.cohort; qa('#cohort-pills .pill').forEach((x) => x.classList.toggle('active', x === p)); renderBoardTable(); }));
    [['search-input', 'input', 'search'], ['cat-select', 'change', 'category'], ['chain-select', 'change', 'chain'], ['sort-select', 'change', 'sort']].forEach(([id, ev, k]) => $(id).addEventListener(ev, (e) => { state[k] = e.target.value; renderBoardTable(); }));
    $('reset-btn').addEventListener('click', () => {
      Object.assign(state, { cohort: 'all', search: '', category: '', chain: '', sort: 'rank' });
      ['search-input', 'cat-select', 'chain-select'].forEach((id) => { $(id).value = ''; }); $('sort-select').value = 'rank';
      qa('#cohort-pills .pill').forEach((p) => p.classList.toggle('active', p.dataset.cohort === 'all'));
      renderBoardTable();
    });
    $('board-tbody').addEventListener('click', (e) => { const tr = e.target.closest('tr[data-slug]'); if (tr) { state.selectedSlug = tr.dataset.slug; renderBoardTable(); } });
    $('comps-search').addEventListener('input', (e) => { state.compsSearch = e.target.value; renderLiveCompsTable(); });
    $('sandbox-reset').addEventListener('click', () => { state.sandbox = { beta: RADAR.valuation_fit.tvl_elasticity, tau: RADAR.valuation_fit.eb_tau, growthTilt: 0, ageTilt: 0 }; renderSandboxControls(); renderBoardTable(); });
  }

  function applyUrlState() {
    const hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    const p = new URLSearchParams(hash);
    if (p.get('tab')) switchTab(p.get('tab'));
    if (p.get('cohort')) { state.cohort = p.get('cohort'); qa('#cohort-pills .pill').forEach((x) => x.classList.toggle('active', x.dataset.cohort === state.cohort)); }
    [['category', 'cat-select'], ['chain', 'chain-select'], ['sort', 'sort-select']].forEach(([k, id]) => { if (p.get(k)) { state[k] = p.get(k); $(id).value = state[k]; } });
    if (p.get('slug')) state.selectedSlug = p.get('slug');
    if (p.get('expand') === '1') { state.detailExpanded = true; $('board-workspace').classList.add('detail-expanded'); }
  }

  renderKpiStrip(); populateFilterDropdowns(); bindControls(); applyUrlState();
  renderBoardTable(); $('scatter-chart').innerHTML = buildCalibrationSvg(null);
  renderCategoryMultipliersSvg(); renderLiveCompsTable(); renderAuditView();
})();
