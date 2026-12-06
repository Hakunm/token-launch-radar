// Token Launch Radar — Interactive static dashboard (zero network, zero frameworks).
// Reads window.RADAR written by main.ts from /input/snapshot.json and renders
// the ranked board, protocol detail & farm plan drawer, calibration scatter, and audit ledger.

(function initRadarDashboard() {
  const RADAR = window.RADAR;
  if (!RADAR || !Array.isArray(RADAR.rows)) {
    document.body.innerHTML = '<main style="padding:24px;font-family:sans-serif">Missing ../data.js dataset. Run main.ts first.</main>';
    return;
  }

  const state = {
    tab: 'board',
    cohort: 'all',
    search: '',
    category: '',
    chain: '',
    sort: 'rank',
    selectedSlug: RADAR.rows[0] ? RADAR.rows[0].slug : '',
    detailExpanded: false,
    compsSearch: '',
    sandbox: {
      beta: RADAR.valuation_fit.tvl_elasticity,
      tau: RADAR.valuation_fit.eb_tau,
      growthTilt: 0,
      ageTilt: 0,
    },
  };

  function esc(str) {
    return String(str)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
  }

  function fmtUsd(v) {
    if (v === null || v === undefined || !Number.isFinite(v)) return '—';
    const abs = Math.abs(v);
    if (abs >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return '$' + (v / 1e6).toFixed(1) + 'M';
    if (abs >= 1e3) return '$' + (v / 1e3).toFixed(0) + 'K';
    return '$' + Math.round(v).toLocaleString('en-US');
  }

  function fmtPct(v, signed) {
    if (v === null || v === undefined || !Number.isFinite(v)) return '—';
    const p = signed && v > 0 ? '+' : '';
    return p + v.toFixed(1) + '%';
  }

  function fmtAge(days) {
    if (days === null || days === undefined) return 'Unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return days + 'd';
  }

  /** Recomputes effective implied values when sandbox sliders diverge from fitted defaults. */
  function computeEffectiveRows() {
    const fit = RADAR.valuation_fit;
    const sb = state.sandbox;
    const isDefault =
      Math.abs(sb.beta - fit.tvl_elasticity) < 1e-4 &&
      Math.abs(sb.tau - fit.eb_tau) < 1e-4 &&
      Math.abs(sb.growthTilt) < 1e-4 &&
      Math.abs(sb.ageTilt) < 1e-4;

    if (isDefault) {
      return RADAR.rows.map((r) => ({ ...r, eff_rank: r.rank, eff_val: r.implied_value_usd, eff_low: r.low_80_usd, eff_high: r.high_80_usd, eff_ev: r.odds_weighted_usd }));
    }

    const rescaled = RADAR.rows.map((r) => {
      const xTvl = Math.log(Math.max(1, r.tvl_usd) / 1e8);
      const baseLog = fit.intercept_at_100m + sb.beta * xTvl;
      const chainsLog = fit.chains_kept ? fit.chains_slope * Math.log(Math.max(1, r.chains.length)) : 0;
      const catInfo = fit.category_offsets[r.category];
      let catLog = 0;
      if (catInfo && catInfo.n >= fit.eb_min_comps) {
        const rawMean = catInfo.log_adj * ((catInfo.n + fit.eb_tau) / catInfo.n);
        catLog = rawMean * (catInfo.n / (catInfo.n + sb.tau));
      }
      const gTerm = sb.growthTilt * (Math.max(-60, Math.min(120, r.change_7d || 0)) / 100);
      const aTerm = r.age_days !== null ? sb.ageTilt * Math.log(Math.max(14, r.age_days) / 365) : 0;
      const logV = baseLog + chainsLog + catLog + gTerm + aTerm;
      const val = Math.max(1, Math.round(Math.exp(logV)));
      const low = Math.max(1, Math.round(Math.exp(logV + fit.conformal_q10_log)));
      const high = Math.max(val, Math.round(Math.exp(logV + fit.conformal_q90_log)));
      return {
        ...r,
        eff_val: val,
        eff_low: low,
        eff_high: high,
        eff_ev: Math.max(1, Math.round(val * r.peer_odds)),
      };
    });

    rescaled.sort((a, b) => b.eff_val - a.eff_val || a.slug.localeCompare(b.slug));
    rescaled.forEach((r, i) => { r.eff_rank = i + 1; });
    return rescaled;
  }

  /** Renders top header metadata and 5 institutional KPI summary tiles. */
  function renderKpiStrip() {
    const u = RADAR.universe;
    const vf = RADAR.valuation_fit;
    const of = RADAR.odds_fit;
    const maeCut = (((vf.starter_loocv_mae - vf.loocv_mae) / vf.starter_loocv_mae) * 100).toFixed(1);

    document.getElementById('snapshot-meta').textContent =
      `SEALED DEFILLAMA SNAPSHOT · AS OF ${RADAR.as_of} · ${u.total_protocols} PROTOCOLS ACCOUNTED · ZERO NETWORK`;
    document.getElementById('foot-version').textContent = `${RADAR.model_version} · snapshot ${RADAR.as_of}`;
    document.getElementById('cnt-all').textContent = String(u.ranked_pre_token);
    document.getElementById('cnt-wl').textContent = String(u.watchlist_covered);
    document.getElementById('cnt-early').textContent = String(u.early_below_floor);
    document.getElementById('cnt-sib').textContent = String(u.sibling_flagged);

    const kpis = [
      {
        cls: 'kpi-good',
        label: 'Watchlist Floor Coverage',
        val: `${u.watchlist_covered}/${u.watchlist_total} (100%)`,
        note: `+${u.early_below_floor} early (<$50M) · +${u.above_floor_off_watchlist} off-WL`,
      },
      {
        cls: '',
        label: 'Huber TVL Elasticity (β)',
        val: `β = ${vf.tvl_elasticity.toFixed(3)}`,
        note: `${fmtUsd(vf.baseline_at_100m_usd)} baseline @ $100M TVL (n=${u.live_clean_comps})`,
      },
      {
        cls: 'kpi-good',
        label: 'LOOCV Log-MAE vs Starter',
        val: `${vf.loocv_mae.toFixed(3)} (-${maeCut}%)`,
        note: `Starter ${vf.starter_loocv_mae.toFixed(3)} (${vf.starter_mult_med}×) → ${vf.loocv_mult_med}× med err`,
      },
      {
        cls: '',
        label: 'Peer Odds 10-Fold CV',
        val: `AUC ${of.cv_auc.toFixed(3)}`,
        note: `Brier ${of.cv_brier.toFixed(4)} vs ${of.base_brier.toFixed(4)} base (n=${of.sample_size})`,
      },
      {
        cls: 'kpi-warn',
        label: 'Sibling-Token Hygiene',
        val: `${u.sibling_flagged} Flagged`,
        note: `Auto-matched via slug stem (${u.live_token_total} live tokens)`,
      },
    ];

    document.getElementById('kpi-strip').innerHTML = kpis
      .map(
        (k) => `<div class="kpi ${k.cls}">
          <div class="kpi-label">${esc(k.label)}</div>
          <div class="kpi-value">${esc(k.val)}</div>
          <div class="kpi-note">${esc(k.note)}</div>
        </div>`
      )
      .join('');
  }

  /** Populates category and chain dropdowns directly from ranked board rows. */
  function populateFilterDropdowns() {
    const catCounts = new Map();
    const chainCounts = new Map();
    for (const r of RADAR.rows) {
      catCounts.set(r.category, (catCounts.get(r.category) || 0) + 1);
      for (const c of r.chains) chainCounts.set(c, (chainCounts.get(c) || 0) + 1);
    }
    const catSel = document.getElementById('cat-select');
    [...catCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .forEach(([cat, n]) => {
        const opt = document.createElement('option');
        opt.value = cat;
        opt.textContent = `${cat} (${n})`;
        catSel.appendChild(opt);
      });

    const chainSel = document.getElementById('chain-select');
    [...chainCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 35)
      .forEach(([ch, n]) => {
        const opt = document.createElement('option');
        opt.value = ch;
        opt.textContent = `${ch} (${n})`;
        chainSel.appendChild(opt);
      });
  }

  /** Applies active cohort, search, category, chain, and sort settings. */
  function getFilteredRows(allRows) {
    const q = state.search.trim().toLowerCase();
    const filtered = allRows.filter((r) => {
      if (state.cohort === 'watchlist' && !r.on_watchlist) return false;
      if (state.cohort === 'early' && r.tvl_usd >= RADAR.floor_usd) return false;
      if (state.cohort === 'high-odds' && r.peer_odds < 0.55) return false;
      if (state.cohort === 'standalone' && r.sibling_token !== null) return false;
      if (state.cohort === 'sibling' && r.sibling_token === null) return false;
      if (state.category && r.category !== state.category) return false;
      if (state.chain && !r.chains.includes(state.chain)) return false;
      if (q) {
        const hay = `${r.name} ${r.slug} ${r.category} ${r.chains.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      switch (state.sort) {
        case 'ev': return b.eff_ev - a.eff_ev || a.eff_rank - b.eff_rank;
        case 'tvl': return b.tvl_usd - a.tvl_usd || a.eff_rank - b.eff_rank;
        case 'odds': return b.peer_odds - a.peer_odds || a.eff_rank - b.eff_rank;
        case 'growth': return (b.change_7d ?? -9999) - (a.change_7d ?? -9999);
        case 'age': return (b.age_days ?? -1) - (a.age_days ?? -1);
        default: return a.eff_rank - b.eff_rank;
      }
    });
    return filtered;
  }

  /** Renders an inline SVG 80% held-out conformal interval whisker on a shared log scale. */
  function renderRangeWhiskerSvg(low, mid, high, maxHigh) {
    const loLog = Math.log10(Math.max(1e5, low));
    const hiLog = Math.log10(Math.max(1e5, high));
    const midLog = Math.log10(Math.max(1e5, mid));
    const minAxis = 5.3; // ~$200K
    const maxAxis = Math.max(8.8, Math.log10(Math.max(1e6, maxHigh)));
    const span = maxAxis - minAxis;
    const mapX = (v) => Math.max(2, Math.min(82, ((v - minAxis) / span) * 80 + 2));
    const x1 = mapX(loLog).toFixed(1);
    const xm = mapX(midLog).toFixed(1);
    const x2 = mapX(hiLog).toFixed(1);
    return `<svg width="84" height="10" viewBox="0 0 84 10" aria-hidden="true">
      <line x1="2" y1="5" x2="82" y2="5" stroke="#e5dfd2" stroke-width="1.5"/>
      <line x1="${x1}" y1="5" x2="${x2}" y2="5" stroke="#1b497d" stroke-width="2.5" stroke-linecap="round" opacity="0.5"/>
      <circle cx="${xm}" cy="5" r="2.8" fill="#1b497d"/>
    </svg>`;
  }

  /** Renders the main sortable, filterable pre-token protocol table. */
  function renderBoardTable() {
    const allRows = computeEffectiveRows();
    const rows = getFilteredRows(allRows);
    const maxHigh = allRows.reduce((m, r) => Math.max(m, r.eff_high), 1e8);

    if (!rows.some((r) => r.slug === state.selectedSlug) && rows.length > 0) {
      state.selectedSlug = rows[0].slug;
    }

    const totalTvl = rows.reduce((s, r) => s + r.tvl_usd, 0);
    document.getElementById('result-summary').textContent =
      `Showing ${rows.length} of ${allRows.length} pre-token protocols · Combined TVL ${fmtUsd(totalTvl)}`;

    const tbody = document.getElementById('board-tbody');
    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8" style="padding:20px;text-align:center;color:#76808f">No protocols match current filters.</td></tr>';
      renderDetailInspector(null);
      return;
    }

    tbody.innerHTML = rows
      .map((r) => {
        const gCls = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
        const selCls = r.slug === state.selectedSlug ? 'selected' : '';
        const wlBadge = r.on_watchlist ? '<span class="tag tag-wl">WL</span>' : r.tvl_usd < RADAR.floor_usd ? '<span class="tag tag-early">EARLY</span>' : '';
        const sibBadge = r.sibling_token ? `<span class="tag tag-sib" title="Sibling live token: ${esc(r.sibling_token.slug)}">SIB:${esc(r.sibling_token.symbol || 'LIVE')}</span>` : '';
        const oddsPct = Math.round(r.peer_odds * 100);
        const chainLine = r.chains.slice(0, 2).join(', ') + (r.chains.length > 2 ? ` +${r.chains.length - 2}` : '');

        return `<tr class="${selCls}" data-slug="${esc(r.slug)}">
          <td class="num">${r.eff_rank}</td>
          <td>
            <div class="proto-name">${esc(r.name)} ${wlBadge} ${sibBadge}</div>
            <div class="proto-meta">${esc(chainLine || 'Multi-chain')} · Age ${esc(fmtAge(r.age_days))}</div>
          </td>
          <td>${esc(r.category)}</td>
          <td class="num">${fmtUsd(r.tvl_usd)}</td>
          <td class="num ${gCls}">${fmtPct(r.change_7d, true)}</td>
          <td class="num">
            <div class="val-cell">
              <span class="val-main">${fmtUsd(r.eff_val)}</span>
              ${renderRangeWhiskerSvg(r.eff_low, r.eff_val, r.eff_high, maxHigh)}
              <span class="val-band">${fmtUsd(r.eff_low)}–${fmtUsd(r.eff_high)}</span>
            </div>
          </td>
          <td class="num">
            <div class="odds-bar-wrap">
              <span>${oddsPct}%</span>
              <div class="odds-track"><div class="odds-fill" style="width:${oddsPct}%"></div></div>
            </div>
          </td>
          <td class="num">${fmtUsd(r.eff_ev)}</td>
        </tr>`;
      })
      .join('');

    const selected = rows.find((r) => r.slug === state.selectedSlug) || rows[0];
    renderDetailInspector(selected);
  }

  /** Renders the sticky Protocol Detail Inspector with valuation waterfall, comps, and 6-step farm plan. */
  function renderDetailInspector(row) {
    const host = document.getElementById('detail-pane');
    if (!row) {
      host.innerHTML = '<p class="muted">Select a protocol row to inspect valuation breakdown, live comps, and farm plan.</p>';
      return;
    }

    const sibHtml = row.sibling_token
      ? `<div class="sibling-alert">
          <strong>Sibling-Token Hygiene Notice:</strong> Snapshot already carries live-token protocol
          <strong>${esc(row.sibling_token.name)}</strong> (${esc(row.sibling_token.symbol || row.sibling_token.slug)}${row.sibling_token.mcap_usd ? ', MCap ' + fmtUsd(row.sibling_token.mcap_usd) : ''}).
          Confirm whether incentives issue a new token or distribute the sibling asset.
        </div>`
      : '';

    const compsHtml = row.nearest_comps
      .map(
        (c) => `<div class="comp-chip">
          <div class="comp-chip-name">${esc(c.name)} ${c.symbol ? '(' + esc(c.symbol) + ')' : ''}</div>
          <div class="comp-chip-row"><span>TVL ${fmtUsd(c.tvl_usd)}</span><span>MCap ${fmtUsd(c.mcap_usd)}</span></div>
          <div class="comp-chip-row"><span>${esc(c.category || 'DeFi')}</span><strong>${c.ratio.toFixed(2)}×</strong></div>
        </div>`
      )
      .join('');

    const stepsHtml = row.farm.steps
      .map(
        (s, idx) => `<li class="farm-item">
          <div class="farm-item-head">
            <span class="farm-phase">${idx + 1}. ${esc(s.phase)}</span>
            <span class="farm-tags">${esc(s.cost)} · ${esc(s.time)}</span>
          </div>
          <div class="farm-action">${esc(s.action)}</div>
          <div class="farm-risk">Guardrail: ${esc(s.risk)}</div>
        </li>`
      )
      .join('');

    const multPct = ((row.category_multiplier - 1) * 100).toFixed(1);
    const multSign = row.category_multiplier >= 1 ? '+' : '';
    const chMult = row.chains_multiplier || 1;
    const chPct = ((chMult - 1) * 100).toFixed(1);
    const chSign = chMult >= 1 ? '+' : '';
    const expLabel = state.detailExpanded ? 'Back to Split Board' : 'Expand Tear-Sheet';

    const miniScatterHtml = state.detailExpanded
      ? `<div class="section-label"><span>Position on Huber-IRLS Calibration Curve (92 Live Comps + 80% Band)</span></div>
         <div class="mini-scatter-box">${buildMiniCalibrationSvg(row)}</div>`
      : '';

    host.innerHTML = `
      <div class="detail-header">
        <div>
          <div class="detail-title">#${row.eff_rank} ${esc(row.name)}</div>
          <div class="detail-sub">${esc(row.category)} · ${esc(row.chains.join(', ') || 'Multi-chain')} · Listed ${esc(row.listed_at || 'N/A')} (${esc(fmtAge(row.age_days))})</div>
          <div class="detail-badges">
            ${row.on_watchlist ? '<span class="tag tag-wl">Watchlist Floor ≥$50M</span>' : '<span class="tag tag-early">Early / Off-Watchlist</span>'}
            <span class="tag tag-base">Pre-Token Record</span>
            ${row.sibling_token ? '<span class="tag tag-sib">Sibling Token Flagged</span>' : ''}
          </div>
        </div>
        <div style="display:flex;flex-direction:column;align-items:flex-end;gap:5px">
          <button id="toggle-expand-btn" class="btn-ghost" type="button">${expLabel}</button>
          <span class="mono" style="font-size:10.5px;color:#76808f">${esc(row.slug)}</span>
        </div>
      </div>

      ${sibHtml}

      <div class="detail-cols">
        <div class="detail-col-left">
          <div class="detail-metrics">
            <div class="dm-box">
              <div class="dm-label">Implied Launch Value</div>
              <div class="dm-val">${fmtUsd(row.eff_val)}</div>
              <div class="dm-sub">80% CI: ${fmtUsd(row.eff_low)}–${fmtUsd(row.eff_high)}</div>
            </div>
            <div class="dm-box">
              <div class="dm-label">Peer Tokenization Rate</div>
              <div class="dm-val">${(row.peer_odds * 100).toFixed(1)}%</div>
              <div class="dm-sub">Cat peer rate ${(row.cat_token_rate * 100).toFixed(0)}%</div>
            </div>
            <div class="dm-box">
              <div class="dm-label">Odds-Weighted Value</div>
              <div class="dm-val">${fmtUsd(row.eff_ev)}</div>
              <div class="dm-sub">TVL ${fmtUsd(row.tvl_usd)} (${fmtPct(row.change_7d, true)} 7d)</div>
            </div>
          </div>

          <div class="section-label">
            <span>Valuation Model Breakdown</span>
            <span class="mono" style="font-size:10px;color:#56606e">Huber β=${RADAR.valuation_fit.tvl_elasticity} · EB τ=${RADAR.valuation_fit.eb_tau}</span>
          </div>
          <div class="waterfall">
            <span>Huber TVL power-law base (${fmtUsd(row.tvl_usd)} TVL)</span><span class="mono">${fmtUsd(row.base_curve_usd)}</span>
            <span>Multi-chain footprint (${row.chains.length} chain${row.chains.length === 1 ? '' : 's'}, CV-kept)</span><span class="mono">${chMult.toFixed(3)}× (${chSign}${chPct}%)</span>
            <span>Empirical-Bayes category adj (${esc(row.category)}, n=${row.cat_comp_count} comps)</span><span class="mono">${row.category_multiplier.toFixed(3)}× (${multSign}${multPct}%)</span>
            <span>7d growth &amp; listing age in MCap level (placebo-gated)</span><span class="mono">1.000× (applied in Peer Odds)</span>
            <span class="wf-total">Conditional Implied Launch Value</span><span class="mono wf-total">${fmtUsd(row.eff_val)}</span>
          </div>

          <div class="section-label"><span>Closest Live-Token Market Comps (in Snapshot)</span></div>
          <div class="comps-mini">${compsHtml}</div>
          ${miniScatterHtml}
        </div>

        <div class="detail-col-right">
          <div class="section-label" style="margin-top:0">
            <span>Concrete 6-Step Farm Execution Plan</span>
            <span class="mono" style="font-size:10px;color:#136b52">${esc(row.farm.chain)}</span>
          </div>
          <div class="farm-summary-bar">
            <span>Principal: $${row.farm.capital_usd}</span>
            <span>Hold: ${row.farm.hold_days}d</span>
            <span>Est. Gas: $${row.farm.est_total_gas_usd.toFixed(2)}</span>
            <span>Chain: ${esc(row.farm.chain)}</span>
          </div>
          <ol class="farm-list">${stepsHtml}</ol>
        </div>
      </div>
    `;

    const expBtn = document.getElementById('toggle-expand-btn');
    if (expBtn) {
      expBtn.addEventListener('click', () => {
        state.detailExpanded = !state.detailExpanded;
        document.getElementById('board-workspace').classList.toggle('detail-expanded', state.detailExpanded);
        renderDetailInspector(row);
      });
    }
  }

  /** Compact inline SVG showing the inspected protocol positioned on the Huber calibration curve & 80% band. */
  function buildMiniCalibrationSvg(row) {
    const w = 540, h = 132, pl = 52, pr = 14, pt = 12, pb = 22;
    const pw = w - pl - pr, ph = h - pt - pb;
    const minX = Math.log10(4e6), maxX = Math.log10(2e10), minY = Math.log10(4e5), maxY = Math.log10(2e10);
    const sx = (v) => pl + ((Math.max(minX, Math.min(maxX, v)) - minX) / (maxX - minX)) * pw;
    const sy = (v) => pt + (1 - (Math.max(minY, Math.min(maxY, v)) - minY) / (maxY - minY)) * ph;
    const vf = RADAR.valuation_fit;
    const top = [], bot = [], mid = [];
    for (let i = 0; i <= 30; i++) {
      const lx = minX + (i / 30) * (maxX - minX);
      const lm = vf.intercept_at_100m + vf.tvl_elasticity * Math.log(10 ** lx / 1e8);
      const x = sx(lx).toFixed(1);
      mid.push(`${x},${sy(lm / Math.LN10).toFixed(1)}`);
      top.push(`${x},${sy((lm + vf.conformal_q90_log) / Math.LN10).toFixed(1)}`);
      bot.unshift(`${x},${sy((lm + vf.conformal_q10_log) / Math.LN10).toFixed(1)}`);
    }
    const grid = [1e7, 1e8, 1e9, 1e10].map((v) => {
      const x = sx(Math.log10(v)).toFixed(1);
      return `<line x1="${x}" y1="${pt}" x2="${x}" y2="${h - pb}" stroke="#e7e2d6"/><text x="${x}" y="${h - 7}" text-anchor="middle" fill="#687382" font-family="Consolas,monospace" font-size="9">${fmtUsd(v)}</text>`;
    }).join('') + [1e6, 1e7, 1e8, 1e9].map((v) => {
      const y = sy(Math.log10(v)).toFixed(1);
      return `<line x1="${pl}" y1="${y}" x2="${w - pr}" y2="${y}" stroke="#e7e2d6"/><text x="${pl - 6}" y="${Number(y) + 3}" text-anchor="end" fill="#687382" font-family="Consolas,monospace" font-size="9">${fmtUsd(v)}</text>`;
    }).join('');
    const dots = RADAR.live_comps.map((c) => `<circle cx="${sx(Math.log10(c.tvl_usd)).toFixed(1)}" cy="${sy(Math.log10(c.mcap_usd)).toFixed(1)}" r="2.5" fill="#1b497d" opacity="0.55"/>`).join('');
    const rx = sx(Math.log10(row.tvl_usd)).toFixed(1);
    const ry = sy(Math.log10(row.eff_val)).toFixed(1);
    const rLo = sy(Math.log10(row.eff_low)).toFixed(1);
    const rHi = sy(Math.log10(row.eff_high)).toFixed(1);
    const lblY = Math.max(pt + 10, Number(rHi) - 4);
    return `<svg viewBox="0 0 ${w} ${h}" aria-label="Protocol calibration position">
      ${grid}
      <polygon points="${top.join(' ')} ${bot.join(' ')}" fill="#b54524" opacity="0.11"/>
      <polyline points="${mid.join(' ')}" fill="none" stroke="#b54524" stroke-width="2"/>
      ${dots}
      <line x1="${rx}" y1="${rHi}" x2="${rx}" y2="${rLo}" stroke="#136b52" stroke-width="2.5"/>
      <circle cx="${rx}" cy="${ry}" r="5.2" fill="#136b52" stroke="#ffffff" stroke-width="1.8"/>
      <text x="${Math.min(w - 115, Number(rx) + 8)}" y="${lblY}" fill="#136b52" font-family="Consolas,monospace" font-size="10" font-weight="700">${esc(row.name)}: ${fmtUsd(row.eff_val)}</text>
    </svg>`;
  }

  /** Renders inline SVG log(TVL) vs log(MCap) calibration scatter with Huber curve & 80% conformal band. */
  function renderCalibrationScatterSvg() {
    const w = 720;
    const h = 300;
    const pad = { l: 72, r: 18, t: 16, b: 36 };
    const pw = w - pad.l - pad.r;
    const ph = h - pad.t - pad.b;

    const minX = Math.log10(4e6);
    const maxX = Math.log10(4e10);
    const minY = Math.log10(3e5);
    const maxY = Math.log10(4e10);

    const sx = (log10v) => pad.l + ((Math.max(minX, Math.min(maxX, log10v)) - minX) / (maxX - minX)) * pw;
    const sy = (log10v) => pad.t + (1 - (Math.max(minY, Math.min(maxY, log10v)) - minY) / (maxY - minY)) * ph;

    const vf = RADAR.valuation_fit;
    const bandTop = [];
    const bandBot = [];
    const curvePts = [];
    for (let i = 0; i <= 40; i++) {
      const lx10 = minX + (i / 40) * (maxX - minX);
      const tvl = 10 ** lx10;
      const logM = vf.intercept_at_100m + vf.tvl_elasticity * Math.log(tvl / 1e8);
      const yMid = sy(logM / Math.LN10);
      const yHi = sy((logM + vf.conformal_q90_log) / Math.LN10);
      const yLo = sy((logM + vf.conformal_q10_log) / Math.LN10);
      const x = sx(lx10).toFixed(1);
      curvePts.push(`${x},${yMid.toFixed(1)}`);
      bandTop.push(`${x},${yHi.toFixed(1)}`);
      bandBot.unshift(`${x},${yLo.toFixed(1)}`);
    }

    const xTicks = [1e7, 1e8, 1e9, 1e10];
    const yTicks = [1e6, 1e7, 1e8, 1e9, 1e10];
    const grid = [
      ...xTicks.map((v) => {
        const x = sx(Math.log10(v)).toFixed(1);
        return `<line x1="${x}" y1="${pad.t}" x2="${x}" y2="${h - pad.b}" stroke="#e7e2d6" stroke-width="1"/>
                <text x="${x}" y="${h - 14}" text-anchor="middle" fill="#687382" font-family="Consolas,monospace" font-size="10">${fmtUsd(v)}</text>`;
      }),
      ...yTicks.map((v) => {
        const y = sy(Math.log10(v)).toFixed(1);
        return `<line x1="${pad.l}" y1="${y}" x2="${w - pad.r}" y2="${y}" stroke="#e7e2d6" stroke-width="1"/>
                <text x="${pad.l - 7}" y="${Number(y) + 3.5}" text-anchor="end" fill="#687382" font-family="Consolas,monospace" font-size="10">${fmtUsd(v)}</text>`;
      }),
    ].join('');

    const compDots = RADAR.live_comps
      .map((c) => {
        const cx = sx(Math.log10(c.tvl_usd)).toFixed(1);
        const cy = sy(Math.log10(c.mcap_usd)).toFixed(1);
        return `<circle cx="${cx}" cy="${cy}" r="3.4" fill="#1b497d" opacity="0.68"><title>${esc(c.name)} (${esc(c.symbol || '')}): TVL ${fmtUsd(c.tvl_usd)}, MCap ${fmtUsd(c.mcap_usd)}</title></circle>`;
      })
      .join('');

    const wlDots = RADAR.rows
      .filter((r) => r.on_watchlist)
      .map((r) => {
        const cx = sx(Math.log10(r.tvl_usd)).toFixed(1);
        const cy = sy(Math.log10(r.implied_value_usd)).toFixed(1);
        return `<circle cx="${cx}" cy="${cy}" r="4" fill="#136b52" stroke="#ffffff" stroke-width="1"><title>Pre-Token WL: ${esc(r.name)} — Implied ${fmtUsd(r.implied_value_usd)}</title></circle>`;
      })
      .join('');

    document.getElementById('scatter-chart').innerHTML = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Calibration scatter chart">
      ${grid}
      <polygon points="${bandTop.join(' ')} ${bandBot.join(' ')}" fill="#b54524" opacity="0.11"/>
      <polyline points="${curvePts.join(' ')}" fill="none" stroke="#b54524" stroke-width="2.4"/>
      ${compDots}
      ${wlDots}
      <text x="${pad.l + pw / 2}" y="${h - 2}" text-anchor="middle" fill="#4e5968" font-size="10.5" font-weight="600">Protocol TVL (log scale)</text>
      <text x="14" y="${pad.t + ph / 2}" text-anchor="middle" fill="#4e5968" font-size="10.5" font-weight="600" transform="rotate(-90 14 ${pad.t + ph / 2})">Market Cap / Implied Value</text>
    </svg>`;
  }

  /** Renders horizontal bar chart of Empirical-Bayes category multipliers (n >= 2). */
  function renderCategoryMultipliersSvg() {
    const entries = Object.entries(RADAR.valuation_fit.category_offsets)
      .filter(([, info]) => info.n >= RADAR.valuation_fit.eb_min_comps)
      .sort((a, b) => b[1].log_adj - a[1].log_adj)
      .slice(0, 12);

    const w = 470;
    const rowH = 23;
    const h = entries.length * rowH + 26;
    const midX = 285;
    const scale = 190;

    const bars = entries
      .map(([cat, info], i) => {
        const y = 14 + i * rowH;
        const dx = Math.max(-115, Math.min(115, info.log_adj * scale));
        const x = dx >= 0 ? midX : midX + dx;
        const bw = Math.max(2, Math.abs(dx));
        const fill = dx >= 0 ? '#136b52' : '#b54524';
        const labelX = dx >= 0 ? midX + bw + 5 : midX + dx - 5;
        const anchor = dx >= 0 ? 'start' : 'end';
        return `<text x="${midX - 122}" y="${y + 11}" text-anchor="end" fill="#131a24" font-size="11" font-weight="600">${esc(cat)} (n=${info.n})</text>
          <rect x="${x.toFixed(1)}" y="${y + 2}" width="${bw.toFixed(1)}" height="12" rx="2" fill="${fill}" opacity="0.86"/>
          <text x="${labelX.toFixed(1)}" y="${y + 11.5}" text-anchor="${anchor}" fill="#4e5968" font-family="Consolas,monospace" font-size="10.2">${info.mult.toFixed(2)}×</text>`;
      })
      .join('');

    document.getElementById('cat-mult-chart').innerHTML = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Category multipliers">
      <line x1="${midX}" y1="6" x2="${midX}" y2="${h - 14}" stroke="#8d96a3" stroke-width="1" stroke-dasharray="3 2"/>
      ${bars}
      <text x="${midX}" y="${h - 2}" text-anchor="middle" fill="#687382" font-family="Consolas,monospace" font-size="9.5">1.00× Neutral Baseline</text>
    </svg>`;
  }

  /** Renders the separate Live-Token Market Comparables table. */
  function renderLiveCompsTable() {
    const q = state.compsSearch.trim().toLowerCase();
    const list = RADAR.live_comps.filter((c) => {
      if (!q) return true;
      return `${c.name} ${c.symbol || ''} ${c.category || ''}`.toLowerCase().includes(q);
    });
    document.getElementById('comps-tbody').innerHTML = list
      .map(
        (c) => `<tr>
          <td><strong>${esc(c.name)}</strong> <span class="muted">(${esc(c.slug)})</span></td>
          <td class="mono">${esc(c.symbol || '—')}</td>
          <td>${esc(c.category || 'Other')}</td>
          <td class="num">${fmtUsd(c.tvl_usd)}</td>
          <td class="num"><strong>${fmtUsd(c.mcap_usd)}</strong></td>
          <td class="num">${c.ratio.toFixed(2)}×</td>
        </tr>`
      )
      .join('');
  }

  /** Renders Universe Reconciliation Ledger, LOOCV / 10-Fold Placebo Ablations, and Interactive Sandbox. */
  function renderAuditView() {
    const u = RADAR.universe;
    const ledger = [
      { n: u.total_protocols, t: 'Total Snapshot Protocols', d: 'All DefiLlama protocols ≥ $5M TVL' },
      { n: u.live_token_total, t: 'Live-Token Excluded', d: `${u.live_clean_comps} clean comps used to fit model` },
      { n: u.excluded_structural, t: 'Structural Excluded', d: 'Bridges, LST/LRT, CEX, wrappers, versioned' },
      { n: u.ranked_pre_token, t: 'Ranked Pre-Token Board', d: '100% clean non-wrapper pre-token set' },
      { n: `${u.watchlist_covered}/${u.watchlist_total}`, t: 'Official Watchlist Floor', d: 'All 40 floor slugs covered (≥ $50M)' },
      { n: u.early_below_floor, t: 'Early Radar (<$50M TVL)', d: `+${u.above_floor_off_watchlist} off-WL ≥$50M (${u.sibling_flagged} sibling-flagged)` },
    ];
    document.getElementById('ledger-grid').innerHTML = ledger
      .map(
        (c) => `<div class="ledger-cell">
          <div class="ledger-n">${esc(c.n)}</div>
          <div class="ledger-t">${esc(c.t)}</div>
          <div class="ledger-d">${esc(c.d)}</div>
        </div>`
      )
      .join('');

    function badgeFor(status) {
      if (status === 'kept') return '<span class="tag tag-kept">KEPT</span>';
      if (status === 'dropped') return '<span class="tag tag-dropped">PRUNED</span>';
      if (status === 'placebo') return '<span class="tag tag-placebo">PLACEBO</span>';
      return '<span class="tag tag-base">BASE</span>';
    }

    document.getElementById('val-ablation-tbody').innerHTML = RADAR.diagnostics.value_ablation
      .map(
        (r) => `<tr>
          <td><strong>${esc(r.term)}</strong><div class="muted">${esc(r.note)}</div></td>
          <td class="num">${r.metric_primary.toFixed(4)}</td>
          <td class="num">${r.status === 'placebo' ? r.metric_secondary.toFixed(4) : r.metric_secondary.toFixed(2) + '×'}</td>
          <td class="num ${r.delta_vs_base < 0 ? 'pos' : ''}">${r.delta_vs_base >= 0 ? '+' : ''}${r.delta_vs_base.toFixed(4)}</td>
          <td>${badgeFor(r.status)}</td>
        </tr>`
      )
      .join('');

    document.getElementById('odds-ablation-tbody').innerHTML = RADAR.diagnostics.odds_ablation
      .map(
        (r) => `<tr>
          <td><strong>${esc(r.term)}</strong><div class="muted">${esc(r.note)}</div></td>
          <td class="num">${r.metric_primary.toFixed(4)}</td>
          <td class="num">${r.metric_secondary.toFixed(4)}</td>
          <td class="num ${r.delta_vs_base < 0 ? 'pos' : ''}">${r.delta_vs_base >= 0 ? '+' : ''}${r.delta_vs_base.toFixed(4)}</td>
          <td>${badgeFor(r.status)}</td>
        </tr>`
      )
      .join('');

    renderSandboxControls();
  }

  function renderSandboxControls() {
    const sb = state.sandbox;
    const host = document.getElementById('sandbox-controls');
    const miniScatterHtml = state.detailExpanded
      ? `<div class="section-label"><span>Position on Huber-IRLS Calibration Curve (92 Live Comps + 80% Band)</span></div>
         <div class="mini-scatter-box">${buildMiniCalibrationSvg(row)}</div>`
      : '';

    host.innerHTML = `
      <div class="slider-group">
        <label><span>TVL Elasticity (β)</span><span class="mono" id="lbl-beta">${sb.beta.toFixed(3)}</span></label>
        <input id="sl-beta" type="range" min="0.20" max="1.00" step="0.01" value="${sb.beta.toFixed(2)}" />
      </div>
      <div class="slider-group">
        <label><span>Category EB Shrinkage (τ)</span><span class="mono" id="lbl-tau">${sb.tau.toFixed(0)}</span></label>
        <input id="sl-tau" type="range" min="2" max="40" step="1" value="${sb.tau.toFixed(0)}" />
      </div>
      <div class="slider-group">
        <label><span>Experimental 7d Growth Tilt</span><span class="mono" id="lbl-g">${sb.growthTilt.toFixed(2)}</span></label>
        <input id="sl-g" type="range" min="-0.30" max="0.50" step="0.05" value="${sb.growthTilt.toFixed(2)}" />
      </div>
      <div class="slider-group">
        <label><span>Experimental Listing Age Tilt</span><span class="mono" id="lbl-a">${sb.ageTilt.toFixed(2)}</span></label>
        <input id="sl-a" type="range" min="-0.30" max="0.30" step="0.05" value="${sb.ageTilt.toFixed(2)}" />
      </div>
    `;

    const updateStatus = () => {
      const rows = computeEffectiveRows();
      const top3 = rows.slice(0, 3).map((r) => `#${r.eff_rank} ${r.name} (${fmtUsd(r.eff_val)})`).join(' · ');
      document.getElementById('sandbox-status').textContent = `Live Top 3 under current sliders: ${top3}`;
    };
    updateStatus();

    const bind = (id, lblId, key, fmt) => {
      document.getElementById(id).addEventListener('input', (e) => {
        state.sandbox[key] = Number(e.target.value);
        document.getElementById(lblId).textContent = fmt(state.sandbox[key]);
        updateStatus();
        renderBoardTable();
      });
    };
    bind('sl-beta', 'lbl-beta', 'beta', (v) => v.toFixed(3));
    bind('sl-tau', 'lbl-tau', 'tau', (v) => v.toFixed(0));
    bind('sl-g', 'lbl-g', 'growthTilt', (v) => v.toFixed(2));
    bind('sl-a', 'lbl-a', 'ageTilt', (v) => v.toFixed(2));
  }

  function switchTab(tabName) {
    state.tab = tabName;
    document.querySelectorAll('.tab').forEach((btn) => {
      const active = btn.dataset.tab === tabName;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('.view').forEach((v) => {
      v.classList.toggle('active', v.id === `view-${tabName}`);
    });
  }

  function bindInteractiveControls() {
    document.querySelectorAll('.tab').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    document.querySelectorAll('#cohort-pills .pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        state.cohort = pill.dataset.cohort;
        document.querySelectorAll('#cohort-pills .pill').forEach((p) => p.classList.toggle('active', p === pill));
        renderBoardTable();
      });
    });

    document.getElementById('search-input').addEventListener('input', (e) => {
      state.search = e.target.value;
      renderBoardTable();
    });
    document.getElementById('cat-select').addEventListener('change', (e) => {
      state.category = e.target.value;
      renderBoardTable();
    });
    document.getElementById('chain-select').addEventListener('change', (e) => {
      state.chain = e.target.value;
      renderBoardTable();
    });
    document.getElementById('sort-select').addEventListener('change', (e) => {
      state.sort = e.target.value;
      renderBoardTable();
    });
    document.getElementById('reset-btn').addEventListener('click', () => {
      state.cohort = 'all';
      state.search = '';
      state.category = '';
      state.chain = '';
      state.sort = 'rank';
      document.getElementById('search-input').value = '';
      document.getElementById('cat-select').value = '';
      document.getElementById('chain-select').value = '';
      document.getElementById('sort-select').value = 'rank';
      document.querySelectorAll('#cohort-pills .pill').forEach((p) => p.classList.toggle('active', p.dataset.cohort === 'all'));
      renderBoardTable();
    });

    document.getElementById('board-tbody').addEventListener('click', (e) => {
      const tr = e.target.closest('tr[data-slug]');
      if (!tr) return;
      state.selectedSlug = tr.dataset.slug;
      renderBoardTable();
    });

    document.getElementById('comps-search').addEventListener('input', (e) => {
      state.compsSearch = e.target.value;
      renderLiveCompsTable();
    });

    document.getElementById('sandbox-reset').addEventListener('click', () => {
      state.sandbox = {
        beta: RADAR.valuation_fit.tvl_elasticity,
        tau: RADAR.valuation_fit.eb_tau,
        growthTilt: 0,
        ageTilt: 0,
      };
      renderSandboxControls();
      renderBoardTable();
    });
  }

  /** Allows deterministic deep-linking via URL hash (e.g. #tab=board&cohort=early&sort=ev&slug=veda). */
  function applyUrlState() {
    const hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    const params = new URLSearchParams(hash);
    if (params.get('tab')) switchTab(params.get('tab'));
    if (params.get('cohort')) {
      state.cohort = params.get('cohort');
      document.querySelectorAll('#cohort-pills .pill').forEach((p) => p.classList.toggle('active', p.dataset.cohort === state.cohort));
    }
    if (params.get('category')) {
      state.category = params.get('category');
      document.getElementById('cat-select').value = state.category;
    }
    if (params.get('chain')) {
      state.chain = params.get('chain');
      document.getElementById('chain-select').value = state.chain;
    }
    if (params.get('sort')) {
      state.sort = params.get('sort');
      document.getElementById('sort-select').value = state.sort;
    }
    if (params.get('slug')) state.selectedSlug = params.get('slug');
    if (params.get('expand') === '1') {
      state.detailExpanded = true;
      document.getElementById('board-workspace').classList.add('detail-expanded');
    }
  }

  renderKpiStrip();
  populateFilterDropdowns();
  bindInteractiveControls();
  applyUrlState();
  renderBoardTable();
  renderCalibrationScatterSvg();
  renderCategoryMultipliersSvg();
  renderLiveCompsTable();
  renderAuditView();
})();
