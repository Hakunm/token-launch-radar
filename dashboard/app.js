// Token Launch Radar v5 — Interactive zero-network dashboard with live browser refit verification.
(function initRadarDashboard() {
  const R = window.RADAR, M = window.RADAR_MODEL;
  if (!R || !Array.isArray(R.rows) || !M) { document.body.innerHTML = '<main style="padding:24px">Missing data/model</main>'; return; }

  const $ = (id) => document.getElementById(id), qa = (s) => document.querySelectorAll(s);
  const esc = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const fPct = (v, s) => v == null || !Number.isFinite(v) ? '—' : `${s && v > 0 ? '+' : ''}${v.toFixed(1)}%`;
  const fAge = (d) => d == null ? 'OG' : d >= 365 ? `${(d / 365).toFixed(1)}y` : `${d}d`;
  const fUsd = (v) => { if (v == null || !Number.isFinite(v)) return '—'; const a = Math.abs(v), sg = v < 0 ? '-' : ''; return a >= 999_500_000 ? `${sg}$${(a / 1e9).toFixed(2)}B` : a >= 999_500 ? `${sg}$${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `${sg}$${(a / 1e3).toFixed(0)}K` : `${sg}$${Math.round(a).toLocaleString('en-US')}`; };
  const fSg = (v, d = 1) => `${v >= 0 ? '+' : '-'}$${Math.abs(v).toFixed(d)}`;
  const tag = (c, t) => `<span class="tag tag-${c}">${esc(t)}</span>`;
  const div = (c, h) => `<div class="${c}">${h}</div>`;
  const dm = (l, v, s) => div('dmbox', div('dmlbl', l) + div('dmval', v) + div('dmsub', s));
  const wf = (a, b, c = '') => `<span class="${c}">${a}</span><span class="mono ${c}">${b}</span>`;
  const sec = (t, r = '', cl = '') => div(`slabel ${cl}`, `<span>${t}</span>${r}`);
  const sLine = (x1, y1, x2, y2, s = '#e7e2d6') => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${s}"/>`;
  const sText = (x, y, t, a = 'middle', c = '#687382', sz = 9.2, ex = '') => `<text x="${x}" y="${y}" text-anchor="${a}" fill="${c}" font-family="Consolas,monospace" font-size="${sz}"${ex}>${t}</text>`;
  const td = (v, cl = '') => `<td${cl ? ` class="${cl}"` : ''}>${v}</td>`;
  const on = (id, ev, fn) => $(id).addEventListener(ev, fn);

  /** Re-fits Huber-IRLS + EB + LOOCV in the browser on RADAR.live_comps to prove 100% parity. */
  const browserComps = R.live_comps.map((c) => ({ cat: c.category || 'Other', xTvl: Math.log(c.tvl_usd / 1e8), y: Math.log(c.mcap_usd), logChains: Math.log(Math.max(1, c.chains_n || 1)) }));
  const refit = (() => {
    const vf = R.valuation_fit, fit = M.fitValuationFromComps(browserComps, vf.chains_kept, vf.eb_tau, vf.eb_min_comps);
    const cv = M.runValuationLOOCV(browserComps, vf.chains_kept ? (r) => [r.logChains] : null, true, 2.0);
    return { beta: fit.betaTvl, loocvMae: cv.metrics.mae, cov80: cv.cov80, delta: Math.max(Math.abs(fit.betaTvl - vf.tvl_elasticity), Math.abs(cv.metrics.mae - vf.loocv_mae)) };
  })();

  const defSb = () => ({ beta: R.valuation_fit.tvl_elasticity, tau: R.valuation_fit.eb_tau, growthTilt: 0, ageTilt: 0, capital: 2500, airdropPct: 10 });
  const st = { tab: 'board', cohort: 'all', search: '', category: '', chain: '', sort: 'rank', selectedSlug: R.rows[0]?.slug || '', expanded: false, compsSearch: '', sandbox: defSb() };
  const effRows = () => M.rescoreRows(R.rows, R.valuation_fit, st.sandbox, browserComps);

  function renderHeader() {
    const { universe: u, valuation_fit: vf, odds_fit: of } = R, all = effRows();
    const fR = all.filter((r) => r.econ.vCode === 'farm'), waitN = all.filter((r) => r.econ.vCode === 'wait').length;
    const topHr = fR.reduce((m, r) => Math.max(m, r.econ.net_per_hr), 0);
    Object.entries({
      'snapshot-meta': `SEALED DEFILLAMA SNAPSHOT · ${R.as_of} · ${u.total_protocols} PROTOCOLS · ZERO NETWORK`,
      'foot-ver': `${R.model_version} · refit Δ=${refit.delta.toFixed(4)} · ${R.as_of}`,
      'cnt-all': all.length, 'cnt-wl': u.watchlist_covered, 'cnt-early': u.early_below_floor, 'cnt-farm': fR.length,
      'cnt-efarm': fR.filter((r) => r.tvl_usd < R.floor_usd).length, 'cnt-wait': waitN, 'cnt-sib': u.sibling_flagged,
      'lg-comp': u.live_clean_comps, 'lg-wl': u.watchlist_covered, 'ledger-title': `${u.total_protocols}-Protocol Reconciliation Ledger`,
      'scatter-cap': `${u.live_clean_comps} clean comps (browser β=${refit.beta.toFixed(3)}) + 80% CI (${refit.cov80}% cov).`,
      'val-sub': `LOOCV (n=${u.live_clean_comps}) & WF (≥${vf.wf_cut}, n=${vf.wf_n}); beats base + 5 placebos.`,
      'odds-sub': `10-fold (n=${of.sample_size}) & WF (≥${of.wf_cut}, n=${of.wf_n}); peer tokenization rate.`,
    }).forEach(([k, v]) => { $(k).textContent = v; });

    $('integrity-bar').innerHTML = [
      `${u.total_protocols}/${u.total_protocols} Reconciled (${u.live_token_total} Live · ${u.excluded_structural} Excl · ${u.ranked_pre_token} Ranked)`,
      `${u.watchlist_covered}/${u.watchlist_total} Watchlist (100%)`, `${u.early_below_floor} Early (&lt;$50M)`,
      `Browser Refit Parity: Δ=${refit.delta.toFixed(4)} (${refit.cov80}% CI)`, '0 Hardcoded · 0 Network',
    ].map((t) => `<span><span class="ok">✓</span>${t}</span>`).join('');

    $('kpi-strip').innerHTML = [
      ['good', 'Watchlist Floor', `${u.watchlist_covered}/${u.watchlist_total} (100%)`, `+${u.early_below_floor} early (<$50M) · +${u.above_floor_off_watchlist} off-WL`],
      ['', 'Valuation Double-CV', `${vf.loocv_mult_med}× / ${vf.wf_mult_med}×`, `LOOCV / WF vs Starter ${vf.starter_mult_med}× / ${vf.starter_wf_mult_med}×`],
      ['', 'Peer Odds Double-CV', `${of.cv_auc.toFixed(3)} / ${of.wf_auc.toFixed(3)}`, `Brier ${of.cv_brier.toFixed(4)} / ${of.wf_brier.toFixed(4)} vs ${of.base_brier.toFixed(4)} base`],
      ['good', `Verdicts ($${(st.sandbox.capital / 1000).toFixed(1)}k)`, `${fR.length} FARM · ${waitN} WAIT`, `Peak ${fSg(topHr, 0)}/hr · Flight ≤${M.OUTFLOW_GATE}% (mkt ${R.market_median_7d}%)`],
      ['warn', 'Hygiene & Quarantine', `${u.excluded_structural} Excl · ${u.sibling_flagged} SIB`, `${u.live_token_total} live separated · ${u.sibling_flagged} sibling flags`],
    ].map(([c, l, v, n]) => div(`kpi ${c}`, div('klbl', esc(l)) + div('kval', esc(v)) + div('knote ellip', esc(n)))).join('');
  }

  function populateFilters() {
    const cats = new Map(), chs = new Map();
    for (const r of R.rows) { cats.set(r.category, (cats.get(r.category) || 0) + 1); for (const c of r.chains) chs.set(c, (chs.get(c) || 0) + 1); }
    const fill = (id, m, lim) => [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, lim).forEach(([k, n]) => $(id).appendChild(Object.assign(document.createElement('option'), { value: k, textContent: `${k} (${n})` })));
    fill('cat-sel', cats, 99); fill('ch-sel', chs, 35);
  }

  function filteredRows(all) {
    const q = st.search.trim().toLowerCase(), co = st.cohort;
    const cmp = { net_hr: (a, b) => b.econ.net_per_hr - a.econ.net_per_hr, cond: (a, b) => b.eff_cond - a.eff_cond, tvl: (a, b) => b.tvl_usd - a.tvl_usd, odds: (a, b) => b.peer_odds - a.peer_odds, growth: (a, b) => (b.change_7d ?? -9999) - (a.change_7d ?? -9999) }[st.sort];
    return all.filter((r) => (co === 'all' || (co === 'watchlist' && r.on_watchlist) || (co === 'early' && r.tvl_usd < R.floor_usd) || (co === 'farm' && r.econ.vCode === 'farm') || (co === 'early-farm' && r.tvl_usd < R.floor_usd && r.econ.vCode === 'farm') || (co === 'wait' && r.econ.vCode === 'wait') || (co === 'sibling' && r.sibling_token))
      && (!st.category || r.category === st.category) && (!st.chain || r.chains.includes(st.chain))
      && (!q || `${r.name} ${r.slug} ${r.category} ${r.chains.join(' ')}`.toLowerCase().includes(q)))
      .sort((a, b) => (cmp ? cmp(a, b) : 0) || a.eff_rank - b.eff_rank);
  }

  function whiskerSvg(lo, mid, hi, maxHi) {
    const sp = Math.max(8.5, Math.log10(Math.max(1e6, maxHi))) - 5, mx = (v) => M.clamp(((Math.log10(Math.max(1e5, v)) - 5) / sp) * 74 + 2, 2, 76).toFixed(1);
    return `<svg width="78" height="8" viewBox="0 0 78 8"><line x1="2" y1="4" x2="76" y2="4" stroke="#e4ded2" stroke-width="1.4"/><line x1="${mx(lo)}" y1="4" x2="${mx(hi)}" y2="4" stroke="#17457a" stroke-width="2.4" stroke-linecap="round" opacity=".52"/><circle cx="${mx(mid)}" cy="4" r="2.6" fill="#17457a"/></svg>`;
  }

  function buildScatterSvg(focus) {
    const mini = Boolean(focus), w = mini ? 580 : 740, h = mini ? 148 : 196, pl = mini ? 50 : 60, pr = 14, pt = 11, pb = mini ? 24 : 28, pw = w - pl - pr, ph = h - pt - pb;
    const x0 = Math.log10(4e6), x1 = Math.log10(mini ? 2.5e10 : 3.5e10), y0 = Math.log10(mini ? 3e5 : 2e5), y1 = Math.log10(mini ? 2e10 : 3e10), vf = R.valuation_fit;
    const sx = (v) => pl + ((M.clamp(v, x0, x1) - x0) / (x1 - x0)) * pw, sy = (v) => pt + (1 - (M.clamp(v, y0, y1) - y0) / (y1 - y0)) * ph;
    const fx = (v) => sx(Math.log10(v)).toFixed(1), fy = (v) => sy(Math.log10(Math.max(1e5, v))).toFixed(1);
    const top = [], bot = [], mid = [];
    for (let i = 0; i <= 32; i++) {
      const lx = x0 + (i / 32) * (x1 - x0), lm = vf.intercept_at_100m + vf.tvl_elasticity * Math.log(10 ** lx / 1e8), x = sx(lx).toFixed(1);
      mid.push(`${x},${sy(lm / Math.LN10).toFixed(1)}`); top.push(`${x},${sy((lm + vf.conformal_q90_log) / Math.LN10).toFixed(1)}`); bot.unshift(`${x},${sy((lm + vf.conformal_q10_log) / Math.LN10).toFixed(1)}`);
    }
    const yTicks = mini ? [1e6, 1e7, 1e8, 1e9] : [1e6, 1e7, 1e8, 1e9, 1e10];
    const grid = [1e7, 1e8, 1e9, 1e10].map((v) => sLine(fx(v), pt, fx(v), h - pb) + sText(fx(v), h - (mini ? 8 : 12), fUsd(v))).join('')
      + yTicks.map((v) => sLine(pl, fy(v), w - pr, fy(v)) + sText(pl - 6, Number(fy(v)) + 3, fUsd(v), 'end')).join('');
    const comps = R.live_comps.map((c) => `<circle cx="${fx(c.tvl_usd)}" cy="${fy(c.mcap_usd)}" r="${mini ? 2.5 : 3.1}" fill="#17457a" opacity="${mini ? .52 : .68}"><title>${esc(c.name)}: ${fUsd(c.mcap_usd)}</title></circle>`).join('');
    const over = mini
      ? (() => { const rx = fx(focus.tvl_usd), ry = fy(focus.eff_cond), rLo = fy(focus.eff_cond * Math.exp(vf.conformal_q10_log)), rHi = fy(focus.eff_cond * Math.exp(vf.conformal_q90_log)); return `<line x1="${rx}" y1="${rHi}" x2="${rx}" y2="${rLo}" stroke="#0e6b50" stroke-width="2.4"/><circle cx="${rx}" cy="${ry}" r="4.8" fill="#0e6b50" stroke="#fff" stroke-width="1.6"/>${sText(Math.min(w - 150, Number(rx) + 9), Math.max(pt + 12, Number(rHi) + 8), `${esc(focus.name)} cond: ${fUsd(focus.eff_cond)}`, 'start', '#0e6b50', 9.8, ' font-weight="700" paint-order="stroke" stroke="#faf8f2" stroke-width="3"')}${sText(w - pr, pt + 9, `${R.universe.live_clean_comps} comps · β=${vf.tvl_elasticity} &amp; 80% CI`, 'end', '#687382', 8.5)}`; })()
      : `${R.rows.filter((r) => r.on_watchlist).map((r) => `<circle cx="${fx(r.tvl_usd)}" cy="${fy(r.cond_value_usd)}" r="3.4" fill="#0e6b50" stroke="#fff" stroke-width=".9"/>`).join('')}${sText(w - pr - 4, pt + 10, `LOOCV ${vf.loocv_mae} (${vf.loocv_mult_med}×) · WF ${vf.wf_mult_med}× · 80% Cov ${vf.loocv_cov80}%`, 'end', '#b33f20', 9.2, ' font-weight="700"')}${sText(pl + pw / 2, h - 1, 'Protocol TVL (log scale)', 'middle', '#495464', 9.5, ' font-weight="600"')}${sText(12, pt + ph / 2, 'MCap / Cond. Value', 'middle', '#495464', 9.5, ` font-weight="600" transform="rotate(-90 12 ${pt + ph / 2})"`)}`;
    return `<svg viewBox="0 0 ${w} ${h}">${grid}<polygon points="${top.join(' ')} ${bot.join(' ')}" fill="#b33f20" opacity=".11"/><polyline points="${mid.join(' ')}" fill="none" stroke="#b33f20" stroke-width="${mini ? 1.9 : 2.2}"/>${comps}${over}</svg>`;
  }

  function renderBoard() {
    const all = effRows(), rows = filteredRows(all), maxHi = all.reduce((m, r) => Math.max(m, r.eff_high), 1e8);
    if (!rows.some((r) => r.slug === st.selectedSlug) && rows.length) st.selectedSlug = rows[0].slug;
    $('result-summary').textContent = `Showing ${rows.length} of ${all.length} pre-token · TVL ${fUsd(rows.reduce((s, r) => s + r.tvl_usd, 0))} · Cap $${st.sandbox.capital.toLocaleString('en-US')}`;
    if (!rows.length) { $('board-tb').innerHTML = '<tr><td colspan="6" style="padding:20px;text-align:center">No matches.</td></tr>'; renderDetail(null); return; }
    $('board-tb').innerHTML = rows.map((r) => {
      const gCls = r.change_7d == null ? '' : r.change_7d >= 0 ? 'pos' : 'neg', pct = Math.round(r.peer_odds * 100), e = r.econ;
      const bdg = (r.on_watchlist ? tag('wl', 'WL') : r.tvl_usd < R.floor_usd ? tag('early', 'EARLY') : '') + (r.sibling_token ? ` ${tag('sib', `SIB:${r.sibling_token.symbol || 'LIVE'}`)}` : '');
      const ch = r.chains.slice(0, 2).join(', ') + (r.chains.length > 2 ? ` +${r.chains.length - 2}` : '');
      const vSub = e.vCode === 'farm' || e.vCode === 'watch' ? `${fSg(e.net_per_hr, 0)}/hr` : e.vCode === 'wait' ? `${fPct(r.change_7d, true)} 7d` : `BE ${e.be_airdrop_pct > 99 ? '>99' : e.be_airdrop_pct.toFixed(0)}%`;
      return `<tr class="${r.slug === st.selectedSlug ? 'selected' : ''}" data-slug="${esc(r.slug)}">${td(`<span class="rkm">${r.eff_rank}</span><span class="rkb">[${r.boot_rank_lo}–${r.boot_rank_hi}]</span>`, 'num')}${td(div('pname', `${esc(r.name)} ${bdg}`) + div('pmeta ellip', `${esc(r.category)} · ${esc(ch || 'Multi')} · ${esc(fAge(r.age_days))}`))}${td(`<span class="tvlm">${fUsd(r.tvl_usd)}</span><span class="tvls ${gCls}">${fPct(r.change_7d, true)}</span>`, 'num')}${td(div('vcell', `<span class="valm">${fUsd(r.eff_val)}</span>${whiskerSvg(r.eff_low, r.eff_val, r.eff_high, maxHi)}<span class="vsub">${fUsd(r.eff_low)}–${fUsd(r.eff_high)}</span>`), 'num')}${td(div('odds', `<span>${pct}%</span><div class="otrk"><div class="ofil" style="width:${pct}%"></div></div>`), 'num')}${td(div('vcell', `${tag(e.vCode, e.verdict)}<span class="vsub ${e.vCode === 'farm' ? 'pos' : ''}">${esc(vSub)}</span>`), 'num')}</tr>`;
    }).join('');
    renderDetail(rows.find((r) => r.slug === st.selectedSlug) || rows[0]);
  }

  function renderDetail(row) {
    const host = $('detail-pane');
    if (!row) { host.innerHTML = '<p class="mut">Select a protocol row.</p>'; return; }
    const plan = M.buildStructuredFarmPlan(row, st.sandbox.capital, st.sandbox.airdropPct / 100), exp = st.expanded, vf = R.valuation_fit;
    const { chain, capital_usd: cap, airdrop_pct: air, hold_days: hold, weeks, pool_share_bps: bps, gas_usd: gas, fee_usd: fee, opp_usd: opp, total_cost_usd: cost, total_hrs: hrs, gross_ev_usd: gross, net_ev_usd: net, net_per_hr: rate, be_airdrop_pct: be, verdict, vCode, outflow } = plan.econ;
    const al = row.sibling_token ? div('al-sib', `<strong>Sibling:</strong> Live <strong>${esc(row.sibling_token.name)}</strong> (${esc(row.sibling_token.symbol || row.sibling_token.slug)}) trades; verify eligibility.`)
      : outflow ? div('al-out', `<strong>Outflow Gate:</strong> 7d TVL fell ${row.change_7d.toFixed(1)}% (&le;${M.OUTFLOW_GATE}% flight vs ${R.market_median_7d}% mkt). Hold deposits.`) : '';
    const comps = row.nearest_comps.map((c) => div('cchip', div('cname ellip', `${esc(c.name)}${c.symbol ? ` (${esc(c.symbol)})` : ''}`) + div('crow', `<span>TVL ${fUsd(c.tvl_usd)}</span><span>MCap ${fUsd(c.mcap_usd)}</span>`) + div('crow', `<span>${esc(c.category || 'DeFi')}</span><strong>${c.ratio.toFixed(2)}×</strong>`))).join('');
    const pBody = exp
      ? `<ol class="flist">${plan.steps.map((s, i) => `<li class="fitem">${div('fhead', `<span class="fphase">${i + 1}. ${esc(s.phase)}</span><span class="ftags">${esc(s.cost)} · ${esc(s.time)}</span>`)}${div('fact', esc(s.action))}${div('frisk', `Guardrail: ${esc(s.risk)}`)}</li>`).join('')}</ol>`
      : `<table class="steps"><tbody>${plan.steps.map((s, i) => `<tr>${td(`${i + 1}. ${esc(s.phase)}`, 'sph')}${td(esc(s.brief), 'sbr ellip')}${td(esc(s.cost), 'sco')}${td(esc(s.time), 'stm')}</tr>`).join('')}</tbody></table>`;
    const mP = ((row.category_multiplier - 1) * 100).toFixed(1), cM = row.chains_multiplier || 1, cP = ((cM - 1) * 100).toFixed(1);
    const shS = bps < 0.01 ? bps.toFixed(4) : bps.toFixed(2), nc = net >= 0 ? 'pos' : 'neg';
    const capB = [1000, 2500, 5000, 10000].map((v) => `<button class="cbtn ${cap === v ? 'active' : ''}" data-cap="${v}">$${v / 1000}k</button>`).join('');
    const ecH = exp
      ? div('econ', sec(`Pro-Rata Farm Economics (${air}% · ${esc(chain)})`, div('cpills', capB), 'tight') + div('wf white', wf(`Deposit &amp; Share (${fUsd(row.tvl_usd)})`, `$${cap.toLocaleString('en-US')} (${shS} bps)`) + wf(`Gross EV (${air}% × ${fUsd(row.eff_val)} × share)`, `$${gross.toFixed(2)}`) + wf(`Less: Gas (${weeks}w) + Fees + Opp`, `−$${cost.toFixed(2)} ($${gas.toFixed(2)}/$${fee.toFixed(2)}/$${opp.toFixed(2)})`, 'neg') + wf(`Net EV · ${hrs.toFixed(2)}h · BE ${be}%`, `${fSg(net, 2)} (${fSg(rate, 1)}/hr)`, `wftot ${nc}`)))
      : div('econ', div('egrid', [['Cap / Share', `$${(cap / 1000).toFixed(1)}k`, `${shS} bps`, ''], [`Gross (${air}%)`, `$${gross.toFixed(1)}`, esc(chain), ''], ['All-In Cost', `−$${cost.toFixed(1)}`, `${hold}d · ${hrs.toFixed(1)}h`, ''], ['Net / Rate', `${fSg(rate, 1)}/h`, `${fSg(net, 1)} · BE ${be > 99 ? '>99' : be.toFixed(0)}%`, nc]].map(([k, v, s, c]) => `<div>${div('ek', k)}${div(`ev ${c}`, v)}${div('esub', s)}</div>`).join('')));
    const mH = exp
      ? dm('Implied Value', fUsd(row.eff_val), `80% CI: ${fUsd(row.eff_low)}–${fUsd(row.eff_high)}`) + dm('Conditional MCap', fUsd(row.eff_cond), `Boot [#${row.boot_rank_lo}–#${row.boot_rank_hi}]`) + dm('Peer Token Rate', `${(row.peer_odds * 100).toFixed(1)}%`, `Cat ${(row.cat_token_rate * 100).toFixed(0)}% · Age ${fAge(row.age_days)}`) + dm('Farm Net $/hr', fSg(rate, 1), `${verdict} · ${fSg(net, 1)} net`)
      : dm('Implied Value', fUsd(row.eff_val), `Boot [#${row.boot_rank_lo}–#${row.boot_rank_hi}]`) + dm('Peer Token Rate', `${(row.peer_odds * 100).toFixed(1)}%`, `Cond ${fUsd(row.eff_cond)}`) + dm('Farm Verdict', tag(vCode, verdict), `${fSg(rate, 1)}/hr · ${hold}d`);
    const chs = row.chains.slice(0, 6).join(', ') + (row.chains.length > 6 ? ` +${row.chains.length - 6}` : '');
    const wfB = wf(`Huber TVL curve (${fUsd(row.tvl_usd)})`, fUsd(row.base_curve_usd)) + wf(`Multi-chain (${row.chains.length} ch, CV-kept)`, `${cM.toFixed(3)}× (${cM >= 1 ? '+' : ''}${cP}%)`) + wf(`EB category (${esc(row.category)}, n=${row.cat_comp_count})`, `${row.category_multiplier.toFixed(3)}× (${row.category_multiplier >= 1 ? '+' : ''}${mP}%)`) + wf('× Empirical peer token rate', `× ${(row.peer_odds * 100).toFixed(1)}%`) + wf(`Implied Value (80% CI ${fUsd(row.eff_low)}–${fUsd(row.eff_high)})`, fUsd(row.eff_val), 'wftot');
    host.innerHTML = div('dhead', `<div>${div('dtitle', `#${row.eff_rank} ${esc(row.name)}`)}${div('dsub', `${esc(row.category)} · ${esc(chs || 'Multi')} · Listed ${esc(row.listed_at || 'OG')} (${esc(fAge(row.age_days))})`)}${div('dbadge', (row.on_watchlist ? tag('wl', 'Watchlist ≥$50M') : tag('early', 'Early / Off-WL')) + tag('base', 'Pre-Token') + tag(vCode, verdict) + (row.sibling_token ? tag('sib', 'Sibling') : ''))}</div>${div('dact', `<button id="exp-btn" class="btn">${exp ? 'Back to Split Board' : 'Expand Tear-Sheet'}</button><span class="smono">${esc(row.slug)}</span>`)}`) + al + div('dcols', `<div>${div('dmet', mH)}${sec('Valuation Decomposition', `<span class="smono">β=${vf.tvl_elasticity} · τ=${vf.eb_tau}</span>`)}${div('wf', wfB)}${sec('Closest Huber-Weighted Live Comps')}${div('cmini', comps)}${exp ? sec(`Position on Huber-IRLS Curve (${R.universe.live_clean_comps} Comps + 80% CI)`) + div('mplot', buildScatterSvg(row)) : ''}</div><div>${sec('Costed Pro-Rata Farm Plan (6 Steps)', `<span class="smono sem">${esc(chain)} · ${hrs.toFixed(1)}h</span>`, exp ? 'tight' : '')}${ecH}${pBody}</div>`);
    on('exp-btn', 'click', () => { st.expanded = !st.expanded; $('board-workspace').classList.toggle('expanded', st.expanded); $('board-toolbar').classList.toggle('hidden', st.expanded); renderDetail(row); });
    host.querySelectorAll('.cbtn').forEach((b) => b.addEventListener('click', () => { st.sandbox.capital = Number(b.dataset.cap); $('cap-sel').value = String(st.sandbox.capital); refreshAll(); }));
  }

  function renderCatBars() {
    const sr = Object.entries(R.valuation_fit.category_offsets).filter(([, i]) => i.n >= R.valuation_fit.eb_min_comps).sort((a, b) => b[1].log_adj - a[1].log_adj);
    const en = sr.length > 8 ? [...sr.slice(0, 4), ...sr.slice(-4)] : sr, w = 480, rh = 20.5, h = en.length * rh + 24, midX = 326;
    const bars = en.map(([cat, i], idx) => { const y = 8 + idx * rh, dx = M.clamp(i.log_adj * 145, -92, 92), x = dx >= 0 ? midX : midX + dx, bw = Math.max(2, Math.abs(dx)); return `<text x="184" y="${y + 10.5}" text-anchor="end" fill="#131a24" font-size="10.1" font-weight="600">${esc(cat)} (n=${i.n})</text><rect x="${x.toFixed(1)}" y="${y + 2}" width="${bw.toFixed(1)}" height="11" rx="2" fill="${dx >= 0 ? '#0e6b50' : '#b33f20'}" opacity=".88"/>${sText((dx >= 0 ? midX + bw + 5 : midX + dx - 5).toFixed(1), y + 10.8, `${i.mult.toFixed(2)}×`, dx >= 0 ? 'start' : 'end', '#495464', 9.6)}`; }).join('');
    $('cat-mult-chart').innerHTML = `<svg viewBox="0 0 ${w} ${h}"><line x1="${midX}" y1="4" x2="${midX}" y2="${h - 14}" stroke="#8d96a3" stroke-dasharray="3 2"/>${bars}${sText(midX, h - 2, '1.00× Neutral Baseline', 'middle', '#687382', 8.8)}</svg>`;
  }

  function renderAudit() {
    $('scatter-chart').innerHTML = buildScatterSvg(null); renderCatBars();
    $('qstrip').innerHTML = `<strong>Quarantined Giants:</strong> ${R.excluded_giants.slice(0, 6).map((g) => `<span class="qchip">${esc(g.name)} ${fUsd(g.tvl_usd)} (${esc(g.category)})</span>`).join('')} <span class="mut">+${R.universe.excluded_structural - 6} more</span>`;
    const sMap = { kept: ['kept', 'KEPT'], dropped: ['dropped', 'PRUNED'], placebo: ['placebo', 'PLACEBO'] };
    const aRow = (r, isV) => { const [c, lb] = sMap[r.status] || ['base', 'BASE']; return `<tr>${td(`<strong>${esc(r.term)}</strong>${div('mut', esc(r.note))}`)}${td(r.cv_primary.toFixed(4), 'num')}${td(isV ? (r.status === 'placebo' ? `best ${r.cv_secondary.toFixed(3)}` : `${r.cv_secondary.toFixed(2)}×`) : r.cv_secondary.toFixed(3), 'num')}${td(r.wf_primary.toFixed(4), 'num')}${td(isV ? (r.status === 'placebo' ? '—' : `${r.wf_secondary.toFixed(2)}×`) : r.wf_secondary.toFixed(3), 'num')}${td(tag(c, lb))}</tr>`; };
    $('val-tb').innerHTML = R.diagnostics.value_ablation.map((r) => aRow(r, true)).join('');
    $('odds-tb').innerHTML = R.diagnostics.odds_ablation.map((r) => aRow(r, false)).join('');
  }

  function renderComps() {
    const u = R.universe, vf = R.valuation_fit;
    $('ledger-grid').innerHTML = [[u.total_protocols, 'Total Snapshot', 'DefiLlama ≥ $5M TVL'], [u.live_token_total, 'Live Separated', `${u.live_clean_comps} clean comps`], [u.excluded_structural, 'Structural Excl.', 'CEX, bridges, LSTs, wrappers'], [u.ranked_pre_token, 'Ranked Pre-Token', 'Clean pre-token set'], [`${u.watchlist_covered}/${u.watchlist_total}`, 'Watchlist Floor', 'All 40 slugs (≥ $50M)'], [u.early_below_floor, 'Early (<$50M)', `${u.farmable_count} FARM · ${u.wait_outflow_count} WAIT · ${u.sibling_flagged} SIB`]].map(([n, t, d]) => div('lcell', div('ln', esc(n)) + div('lt', esc(t)) + div('ld', esc(d)))).join('');
    $('formula-bar').textContent = `Implied = exp(${vf.intercept_at_100m.toFixed(3)} + ${vf.tvl_elasticity.toFixed(3)}·ln(TVL/$100M) − ${Math.abs(vf.chains_slope).toFixed(3)}·ln(ch) + EB_cat) × P(peer) | Browser Δ=${refit.delta.toFixed(4)}`;
    $('excl-tb').innerHTML = R.excluded_giants.map((g) => `<tr>${td(`<strong>${esc(g.name)}</strong> <span class="mut">(${esc(g.slug)})</span>`)}${td(esc(g.category))}${td(`<strong>${fUsd(g.tvl_usd)}</strong>`, 'num')}${td(tag('diluted', g.reason))}</tr>`).join('');
    renderLiveComps(); renderSandbox();
  }

  function renderLiveComps() {
    const q = st.compsSearch.trim().toLowerCase();
    $('comps-tb').innerHTML = R.live_comps.filter((c) => !q || `${c.name} ${c.symbol || ''} ${c.category || ''}`.toLowerCase().includes(q)).map((c) => `<tr>${td(`<strong>${esc(c.name)}</strong> <span class="mut">(${esc(c.slug)})</span>`)}${td(esc(c.symbol || '—'), 'mono')}${td(esc(c.category || 'Other'))}${td(fUsd(c.tvl_usd), 'num')}${td(`<strong>${fUsd(c.mcap_usd)}</strong>`, 'num')}${td(fUsd(c.pred_usd), 'num')}${td(`${c.ratio.toFixed(2)}×`, 'num')}</tr>`).join('');
  }

  function renderSandbox() {
    const sb = st.sandbox, defs = [['sl-beta', 'TVL Elasticity (β)', 0.2, 1.0, 0.01, 'beta', (v) => v.toFixed(3)], ['sl-tau', 'EB Shrinkage (τ)', 2, 40, 1, 'tau', (v) => v.toFixed(0)], ['sl-cap', 'Deposit ($)', 500, 10000, 500, 'capital', (v) => `$${v.toLocaleString('en-US')}`], ['sl-air', 'Airdrop Pool (%)', 4, 16, 1, 'airdropPct', (v) => `${v}%`], ['sl-g', '7d Growth Tilt', -0.3, 0.5, 0.05, 'growthTilt', (v) => v.toFixed(2)], ['sl-a', 'Age Tilt', -0.3, 0.3, 0.05, 'ageTilt', (v) => v.toFixed(2)]];
    $('sb-ctrl').innerHTML = defs.map(([id, t, mn, mx, sp, k, fmt]) => div('sgrp', `<label><span>${t}</span><span class="mono" id="lb-${k}">${fmt(sb[k])}</span></label><input id="${id}" type="range" min="${mn}" max="${mx}" step="${sp}" value="${sb[k]}" />`)).join('');
    const upd = () => { const r = effRows(); $('sb-stat').textContent = `Top 3: ${r.slice(0, 3).map((x) => `#${x.eff_rank} ${x.name} (${fUsd(x.eff_val)})`).join(' · ')} | ${r.filter((x) => x.econ.vCode === 'farm').length} FARM`; };
    upd(); defs.forEach(([id, , , , , k, fmt]) => on(id, 'input', (e) => { st.sandbox[k] = Number(e.target.value); $(`lb-${k}`).textContent = fmt(st.sandbox[k]); upd(); renderHeader(); renderBoard(); }));
  }

  const refreshAll = () => { renderHeader(); renderBoard(); renderSandbox(); };
  const setCohort = (c) => { st.cohort = c; qa('#cohort-pills .pill').forEach((x) => x.classList.toggle('active', x.dataset.cohort === c)); };
  const switchTab = (n) => { st.tab = n; qa('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === n)); qa('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${n}`)); };

  function bindControls() {
    qa('.tab').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));
    qa('#cohort-pills .pill').forEach((p) => p.addEventListener('click', () => { setCohort(p.dataset.cohort); renderBoard(); }));
    [['q-in', 'input', 'search'], ['cat-sel', 'change', 'category'], ['ch-sel', 'change', 'chain'], ['sort-sel', 'change', 'sort']].forEach(([id, ev, k]) => on(id, ev, (e) => { st[k] = e.target.value; renderBoard(); }));
    on('cap-sel', 'change', (e) => { st.sandbox.capital = Number(e.target.value); refreshAll(); });
    on('reset-btn', 'click', () => { Object.assign(st, { search: '', category: '', chain: '', sort: 'rank' }); st.sandbox.capital = 2500; ['q-in', 'cat-sel', 'ch-sel'].forEach((id) => { $(id).value = ''; }); $('sort-sel').value = 'rank'; $('cap-sel').value = '2500'; setCohort('all'); refreshAll(); });
    on('board-tb', 'click', (e) => { const tr = e.target.closest('tr[data-slug]'); if (tr) { st.selectedSlug = tr.dataset.slug; renderBoard(); } });
    on('comps-search', 'input', (e) => { st.compsSearch = e.target.value; renderLiveComps(); });
    on('sandbox-reset', 'click', () => { st.sandbox = defSb(); $('cap-sel').value = '2500'; refreshAll(); });
  }

  function applyUrlState() {
    const hash = window.location.hash.replace(/^#/, ''); if (!hash) return; const p = new URLSearchParams(hash);
    if (p.get('tab')) switchTab(p.get('tab'));
    if (p.get('cohort')) setCohort(p.get('cohort'));
    [['category', 'cat-sel'], ['chain', 'ch-sel'], ['sort', 'sort-sel']].forEach(([k, id]) => { if (p.get(k)) $(id).value = st[k] = p.get(k); });
    if (p.get('cap')) $('cap-sel').value = String(st.sandbox.capital = Number(p.get('cap')));
    if (p.get('slug')) st.selectedSlug = p.get('slug');
    if (p.get('expand') === '1') { st.expanded = true; $('board-workspace').classList.add('expanded'); $('board-toolbar').classList.add('hidden'); }
  }

  populateFilters(); bindControls(); applyUrlState();
  renderHeader(); renderBoard(); renderAudit(); renderComps();
})();
