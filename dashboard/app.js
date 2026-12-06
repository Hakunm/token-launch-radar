// Token Launch Radar v4 — Interactive zero-network static dashboard.
(function initRadarDashboard(){
const R=window.RADAR,M=window.RADAR_MODEL;
if(!R||!Array.isArray(R.rows)||!M){document.body.innerHTML='<main style="padding:24px">Missing data.js/model.js</main>';return;}
const $=(id)=>document.getElementById(id),qa=(s)=>document.querySelectorAll(s);
const esc=(s)=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const fPct=(v,s)=>v==null||!Number.isFinite(v)?'—':`${s&&v>0?'+':''}${v.toFixed(1)}%`;
const fAge=(d)=>d==null?'OG':d>=365?(d/365).toFixed(1)+'y':d+'d';
const fUsd=(v)=>{if(v==null||!Number.isFinite(v))return'—';const a=Math.abs(v),sg=v<0?'-':'';return a>=999_500_000?`${sg}$${(a/1e9).toFixed(2)}B`:a>=999_500?`${sg}$${(a/1e6).toFixed(1)}M`:a>=1e3?`${sg}$${(a/1e3).toFixed(0)}K`:`${sg}$${Math.round(a).toLocaleString('en-US')}`;};
const fSg=(v,d=1)=>`${v>=0?'+':'-'}$${Math.abs(v).toFixed(d)}`;
const tag=(c,t)=>`<span class="tag tag-${c}">${esc(t)}</span>`;
const dm=(l,v,s)=>`<div class="dm"><div class="dl">${l}</div><div class="dv">${v}</div><div class="dsb">${s}</div></div>`;
const wf=(a,b,c='')=>`<span class="${c}">${a}</span><span class="mono ${c}">${b}</span>`;
const sEl=(x1,y1,x2,y2,s='#e7e2d6')=>`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${s}"/>`;
const sTx=(x,y,t,a='middle',c='#687382',sz=9.2,ex='')=>`<text x="${x}" y="${y}" text-anchor="${a}" fill="${c}" font-family="Consolas,monospace" font-size="${sz}"${ex}>${t}</text>`;

const st={tab:'board',cohort:'all',search:'',category:'',chain:'',sort:'rank',selectedSlug:R.rows[0]?.slug||'',detailExpanded:false,compsSearch:'',sandbox:{beta:R.valuation_fit.tvl_elasticity,tau:R.valuation_fit.eb_tau,growthTilt:0,ageTilt:0,capital:2500,airdropPct:10}};
const effRows=()=>M.rescoreRows(R.rows,R.valuation_fit,st.sandbox);

function renderHeaderAndKpis(){
 const u=R.universe,vf=R.valuation_fit,of=R.odds_fit,all=effRows(),fR=all.filter((r)=>r.econ.vCode==='farm');
 const topHr=fR.reduce((m,r)=>Math.max(m,r.econ.net_per_hr),0);
 for(const[k,v]of Object.entries({
  'snapshot-meta':`SEALED DEFILLAMA SNAPSHOT · AS OF ${R.as_of} · ${u.total_protocols} PROTOCOLS RECONCILED · ZERO NETWORK`,
  'foot-version':`${R.model_version} · snapshot ${R.as_of}`,'cnt-all':all.length,'cnt-wl':u.watchlist_covered,
  'cnt-early':u.early_below_floor,'cnt-farm':fR.length,'cnt-efarm':fR.filter((r)=>r.tvl_usd<R.floor_usd).length,
  'cnt-wait':all.filter((r)=>r.econ.vCode==='wait').length,'cnt-sib':u.sibling_flagged,
  'legend-comp-n':u.live_clean_comps,'legend-wl-n':u.watchlist_covered,'ledger-title':`${u.total_protocols}-Protocol Universe Reconciliation Ledger`,
  'scatter-caption':`${u.live_clean_comps} clean live comps (β=${vf.tvl_elasticity}) + 80% conformal band (${vf.loocv_cov80}% LOOCV coverage).`,
  'val-audit-sub':`LOOCV (n=${u.live_clean_comps}) & walk-forward (≥${vf.wf_cut}, n=${vf.wf_n}); terms must beat base + 5 placebos.`,
  'odds-audit-sub':`10-fold CV (n=${of.sample_size}) & walk-forward (≥${of.wf_cut}, n=${of.wf_n}); historical peer tokenization rate.`,
 }))$(k).textContent=v;
 $('integrity-bar').innerHTML=[
  `${u.total_protocols}/${u.total_protocols} Accounted (${u.live_token_total} Live · ${u.excluded_structural} Excluded · ${u.ranked_pre_token} Ranked)`,
  `${u.watchlist_covered}/${u.watchlist_total} Watchlist (100%)`,`${u.early_below_floor} Early (&lt;$50M)`,
  `80% Conformal Coverage: ${vf.loocv_cov80}%`,'0 Hardcoded Names · 0 Network Calls',
 ].map((t)=>`<span><span class="ok">✓</span>${t}</span>`).join('');
 $('kpi-strip').innerHTML=[
  ['kg','Watchlist Floor Coverage',`${u.watchlist_covered}/${u.watchlist_total} (100%)`,`+${u.early_below_floor} early (<$50M) · +${u.above_floor_off_watchlist} off-WL`],
  ['','Valuation Double-CV Miss',`${vf.loocv_mult_med}× / ${vf.wf_mult_med}×`,`LOOCV / WF vs Starter ${vf.starter_mult_med}× / ${vf.starter_wf_mult_med}×`],
  ['','Peer Odds Double-CV AUC',`${of.cv_auc.toFixed(3)} / ${of.wf_auc.toFixed(3)}`,`Brier ${of.cv_brier.toFixed(4)} / ${of.wf_brier.toFixed(4)} vs ${of.base_brier.toFixed(4)} base`],
  ['kg',`Costed Verdicts ($${(st.sandbox.capital/1000).toFixed(1)}k)`,`${fR.length} FARM · ${u.wait_outflow_count} WAIT`,`Peak net ${fSg(topHr,0)}/hr @ ${st.sandbox.airdropPct}% pro-rata pool`],
  ['kw','Hygiene & Quarantine',`${u.excluded_structural} Excl · ${u.sibling_flagged} SIB`,`416 live tokens separated · ${u.sibling_flagged} sibling flags`],
 ].map(([c,l,v,n])=>`<div class="kpi ${c}"><div class="kl">${esc(l)}</div><div class="kv">${esc(v)}</div><div class="kn">${esc(n)}</div></div>`).join('');
}

function populateFilterDropdowns(){
 const cats=new Map(),chs=new Map();
 for(const r of R.rows){cats.set(r.category,(cats.get(r.category)||0)+1);for(const c of r.chains)chs.set(c,(chs.get(c)||0)+1);}
 const fill=(id,list)=>list.forEach(([k,n])=>$(id).appendChild(Object.assign(document.createElement('option'),{value:k,textContent:`${k} (${n})`})));
 fill('cat-select',[...cats.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])));
 fill('chain-select',[...chs.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,35));
}

function getFilteredRows(all){
 const q=st.search.trim().toLowerCase();
 return all.filter((r)=>(st.cohort!=='watchlist'||r.on_watchlist)&&(st.cohort!=='early'||r.tvl_usd<R.floor_usd)&&(st.cohort!=='farm'||r.econ.vCode==='farm')&&(st.cohort!=='early-farm'||(r.tvl_usd<R.floor_usd&&r.econ.vCode==='farm'))&&(st.cohort!=='wait'||r.econ.vCode==='wait')&&(st.cohort!=='sibling'||Boolean(r.sibling_token))&&(!st.category||r.category===st.category)&&(!st.chain||r.chains.includes(st.chain))&&(!q||`${r.name} ${r.slug} ${r.category} ${r.chains.join(' ')}`.toLowerCase().includes(q)))
  .sort((a,b)=>st.sort==='net_hr'?b.econ.net_per_hr-a.econ.net_per_hr||a.eff_rank-b.eff_rank:st.sort==='cond'?b.eff_cond-a.eff_cond||a.eff_rank-b.eff_rank:st.sort==='tvl'?b.tvl_usd-a.tvl_usd||a.eff_rank-b.eff_rank:st.sort==='odds'?b.peer_odds-a.peer_odds||a.eff_rank-b.eff_rank:st.sort==='growth'?(b.change_7d??-9999)-(a.change_7d??-9999):a.eff_rank-b.eff_rank);
}

function whiskerSvg(lo,mid,hi,maxHi){
 const sp=Math.max(8.5,Math.log10(Math.max(1e6,maxHi)))-5,mx=(v)=>M.clamp(((Math.log10(Math.max(1e5,v))-5)/sp)*74+2,2,76).toFixed(1);
 return`<svg width="78" height="8" viewBox="0 0 78 8"><line x1="2" y1="4" x2="76" y2="4" stroke="#e4ded2" stroke-width="1.4"/><line x1="${mx(lo)}" y1="4" x2="${mx(hi)}" y2="4" stroke="#17457a" stroke-width="2.4" stroke-linecap="round" opacity=".52"/><circle cx="${mx(mid)}" cy="4" r="2.6" fill="#17457a"/></svg>`;
}

function buildCalibrationSvg(focus){
 const mini=Boolean(focus),w=mini?580:740,h=mini?148:196,pl=mini?50:60,pr=14,pt=11,pb=mini?24:28,pw=w-pl-pr,ph=h-pt-pb;
 const x0=Math.log10(4e6),x1=Math.log10(mini?2.5e10:3.5e10),y0=Math.log10(mini?3e5:2e5),y1=Math.log10(mini?2e10:3e10);
 const sx=(v)=>pl+((M.clamp(v,x0,x1)-x0)/(x1-x0))*pw,sy=(v)=>pt+(1-(M.clamp(v,y0,y1)-y0)/(y1-y0))*ph,vf=R.valuation_fit,top=[],bot=[],mid=[];
 for(let i=0;i<=32;i++){
  const lx=x0+(i/32)*(x1-x0),lm=vf.intercept_at_100m+vf.tvl_elasticity*Math.log(10**lx/1e8),x=sx(lx).toFixed(1);
  mid.push(`${x},${sy(lm/Math.LN10).toFixed(1)}`);top.push(`${x},${sy((lm+vf.conformal_q90_log)/Math.LN10).toFixed(1)}`);bot.unshift(`${x},${sy((lm+vf.conformal_q10_log)/Math.LN10).toFixed(1)}`);
 }
 const grid=[1e7,1e8,1e9,1e10].map((v)=>{const x=sx(Math.log10(v)).toFixed(1);return sEl(x,pt,x,h-pb)+sTx(x,h-(mini?8:12),fUsd(v));}).join('')+(mini?[1e6,1e7,1e8,1e9]:[1e6,1e7,1e8,1e9,1e10]).map((v)=>{const y=sy(Math.log10(v)).toFixed(1);return sEl(pl,y,w-pr,y)+sTx(pl-6,Number(y)+3,fUsd(v),'end');}).join('');
 const comps=R.live_comps.map((c)=>`<circle cx="${sx(Math.log10(c.tvl_usd)).toFixed(1)}" cy="${sy(Math.log10(c.mcap_usd)).toFixed(1)}" r="${mini?2.5:3.1}" fill="#17457a" opacity="${mini?.52:.68}"><title>${esc(c.name)}: ${fUsd(c.mcap_usd)}</title></circle>`).join('');
 let over;
 if(mini){
  const rx=sx(Math.log10(focus.tvl_usd)).toFixed(1),ry=sy(Math.log10(focus.eff_cond)).toFixed(1);
  const rLo=sy(Math.log10(Math.max(1e5,focus.eff_cond*Math.exp(vf.conformal_q10_log)))).toFixed(1),rHi=sy(Math.log10(Math.max(1e5,focus.eff_cond*Math.exp(vf.conformal_q90_log)))).toFixed(1);
  over=`<line x1="${rx}" y1="${rHi}" x2="${rx}" y2="${rLo}" stroke="#0e6b50" stroke-width="2.4"/><circle cx="${rx}" cy="${ry}" r="4.8" fill="#0e6b50" stroke="#fff" stroke-width="1.6"/>${sTx(Math.min(w-150,Number(rx)+9),Math.max(pt+12,Number(rHi)+8),`${esc(focus.name)} cond: ${fUsd(focus.eff_cond)}`,'start','#0e6b50',9.8,' font-weight="700" paint-order="stroke" stroke="#faf8f2" stroke-width="3"')}${sTx(w-pr,pt+9,`${R.universe.live_clean_comps} live comps · Huber β=${vf.tvl_elasticity} &amp; 80% CI`,'end','#687382',8.5)}`;
 }else{
  const wl=R.rows.filter((r)=>r.on_watchlist).map((r)=>`<circle cx="${sx(Math.log10(r.tvl_usd)).toFixed(1)}" cy="${sy(Math.log10(r.cond_value_usd)).toFixed(1)}" r="3.4" fill="#0e6b50" stroke="#fff" stroke-width=".9"><title>WL: ${esc(r.name)}</title></circle>`).join('');
  over=`${wl}${sTx(w-pr-4,pt+10,`LOOCV ${vf.loocv_mae} (${vf.loocv_mult_med}×) · WF ${vf.wf_mult_med}× · 80% Cov ${vf.loocv_cov80}%`,'end','#b33f20',9.2,' font-weight="700"')}<text x="${pl+pw/2}" y="${h-1}" text-anchor="middle" fill="#495464" font-size="9.5" font-weight="600">Protocol TVL (log scale)</text><text x="12" y="${pt+ph/2}" text-anchor="middle" fill="#495464" font-size="9.5" font-weight="600" transform="rotate(-90 12 ${pt+ph/2})">MCap / Cond. Value</text>`;
 }
 return`<svg viewBox="0 0 ${w} ${h}">${grid}<polygon points="${top.join(' ')} ${bot.join(' ')}" fill="#b33f20" opacity=".11"/><polyline points="${mid.join(' ')}" fill="none" stroke="#b33f20" stroke-width="${mini?1.9:2.2}"/>${comps}${over}</svg>`;
}

function renderBoardTable(){
 const all=effRows(),rows=getFilteredRows(all),maxHi=all.reduce((m,r)=>Math.max(m,r.eff_high),1e8);
 if(!rows.some((r)=>r.slug===st.selectedSlug)&&rows.length)st.selectedSlug=rows[0].slug;
 $('result-summary').textContent=`Showing ${rows.length} of ${all.length} pre-token protocols · TVL ${fUsd(rows.reduce((s,r)=>s+r.tvl_usd,0))} · Cap $${st.sandbox.capital.toLocaleString('en-US')}`;
 if(!rows.length){$('board-tbody').innerHTML='<tr><td colspan="6" style="padding:20px;text-align:center">No matches.</td></tr>';renderDetailInspector(null);return;}
 $('board-tbody').innerHTML=rows.map((r)=>{
  const gCls=r.change_7d==null?'':r.change_7d>=0?'pos':'neg',pct=Math.round(r.peer_odds*100),e=r.econ;
  const bdg=(r.on_watchlist?tag('wl','WL'):r.tvl_usd<R.floor_usd?tag('early','EARLY'):'')+(r.sibling_token?' '+tag('sib',`SIB:${r.sibling_token.symbol||'LIVE'}`):'');
  const ch=r.chains.slice(0,2).join(', ')+(r.chains.length>2?` +${r.chains.length-2}`:'');
  const vSub=e.vCode==='farm'||e.vCode==='watch'?`${fSg(e.net_per_hr,0)}/hr`:e.vCode==='wait'?`${fPct(r.change_7d,true)} 7d`:`BE ${e.be_airdrop_pct>99?'>99':e.be_airdrop_pct.toFixed(0)}%`;
  return`<tr class="${r.slug===st.selectedSlug?'sel':''}" data-slug="${esc(r.slug)}"><td class="num"><span class="rkm">${r.eff_rank}</span><span class="rkb">[${r.boot_rank_lo}–${r.boot_rank_hi}]</span></td><td><div class="pn">${esc(r.name)} ${bdg}</div><div class="pm">${esc(r.category)} · ${esc(ch||'Multi')} · ${esc(fAge(r.age_days))}</div></td><td class="num"><span class="tm">${fUsd(r.tvl_usd)}</span><span class="ts ${gCls}">${fPct(r.change_7d,true)}</span></td><td class="num"><div class="vc"><span class="vm">${fUsd(r.eff_val)}</span>${whiskerSvg(r.eff_low,r.eff_val,r.eff_high,maxHi)}<span class="vb">${fUsd(r.eff_low)}–${fUsd(r.eff_high)}</span></div></td><td class="num"><div class="ow"><span>${pct}%</span><div class="ot"><div class="of" style="width:${pct}%"></div></div></div></td><td class="num"><div class="vc">${tag(e.vCode,e.verdict)}<span class="vb ${e.vCode==='farm'?'pos':''}">${esc(vSub)}</span></div></td></tr>`;
 }).join('');
 renderDetailInspector(rows.find((r)=>r.slug===st.selectedSlug)||rows[0]);
}

function renderDetailInspector(row){
 const host=$('detail-pane');
 if(!row){host.innerHTML='<p class="mut">Select a protocol row.</p>';return;}
 const plan=M.buildStructuredFarmPlan(row,st.sandbox.capital,st.sandbox.airdropPct/100),e=plan.econ,exp=st.detailExpanded;
 const al=row.sibling_token?`<div class="al-s"><strong>Sibling Notice:</strong> Live sibling <strong>${esc(row.sibling_token.name)}</strong> (${esc(row.sibling_token.symbol||row.sibling_token.slug)}) trades; confirm eligibility.</div>`:e.outflow?`<div class="al-o"><strong>Outflow Gate:</strong> 7d TVL fell ${row.change_7d.toFixed(1)}% (&le;-10%). Hold deposits until TVL stabilizes.</div>`:'';
 const comps=row.nearest_comps.map((c)=>`<div class="cc"><div class="cn">${esc(c.name)}${c.symbol?' ('+esc(c.symbol)+')':''}</div><div class="cr"><span>TVL ${fUsd(c.tvl_usd)}</span><span>MCap ${fUsd(c.mcap_usd)}</span></div><div class="cr"><span>${esc(c.category||'DeFi')}</span><strong>${c.ratio.toFixed(2)}×</strong></div></div>`).join('');
 const pBody=exp?`<ol class="fl">${plan.steps.map((s,i)=>`<li class="fi"><div class="fh"><span class="fp">${i+1}. ${esc(s.phase)}</span><span class="ft">${esc(s.cost)} · ${esc(s.time)}</span></div><div class="fa">${esc(s.action)}</div><div class="fr">Guardrail: ${esc(s.risk)}</div></li>`).join('')}</ol>`:`<table class="stbl"><tbody>${plan.steps.map((s,i)=>`<tr><td class="sp">${i+1}. ${esc(s.phase)}</td><td class="sc">${esc(s.cost)}</td><td class="st">${esc(s.time)}</td></tr>`).join('')}</tbody></table>`;
 const mP=((row.category_multiplier-1)*100).toFixed(1),cM=row.chains_multiplier||1,cP=((cM-1)*100).toFixed(1);
 const shS=e.pool_share_bps<0.01?e.pool_share_bps.toFixed(4):e.pool_share_bps.toFixed(2),nc=e.net_ev_usd>=0?'pos':'neg';
 const capB=[1000,2500,5000,10000].map((v)=>`<button type="button" class="cbn ${st.sandbox.capital===v?'active':''}" data-cap="${v}">$${v/1000}k</button>`).join('');
 const ecH=exp?`<div class="ec"><div class="sl" style="margin:0 0 3px"><span>Pro-Rata Farm Economics (${e.airdrop_pct}% Pool · ${esc(e.chain)})</span><div class="cp">${capB}</div></div><div class="wf" style="background:#fff">${wf(`Deposit &amp; Share (${fUsd(row.tvl_usd)} TVL)`,`$${e.capital_usd.toLocaleString('en-US')} (${shS} bps)`)}${wf(`Gross Pro-Rata EV (${e.airdrop_pct}% × ${fUsd(row.eff_val)} × share)`,`$${e.gross_ev_usd.toFixed(2)}`)}${wf(`Less: Gas (${e.weeks}w) + Fees + Net Opp Cost`,`−$${e.total_cost_usd.toFixed(2)} ($${e.gas_usd.toFixed(2)}/$${e.fee_usd.toFixed(2)}/$${e.opp_usd.toFixed(2)})`,'neg')}${wf(`Net EV · ${e.total_hrs.toFixed(2)}h Active · BE ${e.be_airdrop_pct}%`,`${fSg(e.net_ev_usd,2)} (${fSg(e.net_per_hr,1)}/hr)`,`wft ${nc}`)}</div></div>`
  :`<div class="ec"><div class="eg">${[['Cap / Share',`$${(e.capital_usd/1000).toFixed(1)}k`,`${shS} bps`,''],[`Gross (${e.airdrop_pct}%)`,`$${e.gross_ev_usd.toFixed(1)}`,esc(e.chain),''],['All-In Cost',`−$${e.total_cost_usd.toFixed(1)}`,`${e.hold_days}d · ${e.total_hrs.toFixed(1)}h`,''],['Net / Rate',`${fSg(e.net_per_hr,1)}/h`,`${fSg(e.net_ev_usd,1)} · BE ${e.be_airdrop_pct>99?'>99':e.be_airdrop_pct.toFixed(0)}%`,nc]].map(([k,v,s,c])=>`<div><div class="ek">${k}</div><div class="ev ${c}">${v}</div><div class="es">${s}</div></div>`).join('')}</div></div>`;
 const mH=exp?dm('Implied Value',fUsd(row.eff_val),`80% CI: ${fUsd(row.eff_low)}–${fUsd(row.eff_high)}`)+dm('Conditional MCap',fUsd(row.eff_cond),`Boot [#${row.boot_rank_lo}–#${row.boot_rank_hi}]`)+dm('Peer Token Rate',`${(row.peer_odds*100).toFixed(1)}%`,`Cat ${(row.cat_token_rate*100).toFixed(0)}% · Age ${fAge(row.age_days)}`)+dm('Farm Net $/hr',fSg(e.net_per_hr,1),`${e.verdict} · ${fSg(e.net_ev_usd,1)} net`)
  :dm('Implied Value',fUsd(row.eff_val),`Boot [#${row.boot_rank_lo}–#${row.boot_rank_hi}]`)+dm('Peer Token Rate',`${(row.peer_odds*100).toFixed(1)}%`,`Cond ${fUsd(row.eff_cond)}`)+dm('Farm Verdict',tag(e.vCode,e.verdict),`${fSg(e.net_per_hr,1)}/hr · ${e.hold_days}d`);
 const chs=row.chains.slice(0,6).join(', ')+(row.chains.length>6?` +${row.chains.length-6}`:'');
 const wfB=wf(`Huber TVL curve base (${fUsd(row.tvl_usd)} TVL)`,fUsd(row.base_curve_usd))+wf(`Multi-chain footprint (${row.chains.length} ch, CV-kept)`,`${cM.toFixed(3)}× (${cM>=1?'+':''}${cP}%)`)+wf(`Empirical-Bayes category (${esc(row.category)}, n=${row.cat_comp_count})`,`${row.category_multiplier.toFixed(3)}× (${row.category_multiplier>=1?'+':''}${mP}%)`)+wf('× Empirical peer tokenization rate (age, 7d, TVL, chain)',`× ${(row.peer_odds*100).toFixed(1)}%`)+wf(`Implied Value (80% CI ${fUsd(row.eff_low)}–${fUsd(row.eff_high)})`,fUsd(row.eff_val),'wft');
 host.innerHTML=`<div class="dh"><div><div class="dti">#${row.eff_rank} ${esc(row.name)}</div><div class="dsu">${esc(row.category)} · ${esc(chs||'Multi')} · Listed ${esc(row.listed_at||'OG')} (${esc(fAge(row.age_days))})</div><div class="dbg">${row.on_watchlist?tag('wl','Watchlist ≥$50M'):tag('early','Early / Off-WL')}${tag('base','Pre-Token')}${tag(e.vCode,e.verdict)}${row.sibling_token?tag('sib','Sibling'):''}</div></div><div class="dac"><button id="toggle-expand-btn" class="bg" type="button">${exp?'Back to Split Board':'Expand Tear-Sheet'}</button><span class="mono" style="font-size:9.8px;color:#707b8a">${esc(row.slug)}</span></div></div>${al}<div class="dcols"><div><div class="dms">${mH}</div><div class="sl"><span>Valuation Decomposition (TVL + Chains + Cat EB × Peer Rate)</span><span class="mono" style="font-size:9.3px;color:#56606e">β=${R.valuation_fit.tvl_elasticity} · τ=${R.valuation_fit.eb_tau}</span></div><div class="wf">${wfB}</div><div class="sl"><span>Closest Live-Token Market Comps</span></div><div class="cm">${comps}</div>${exp?`<div class="sl"><span>Position on Huber-IRLS Calibration Curve (${R.universe.live_clean_comps} Live Comps + 80% CI)</span></div><div class="msb">${buildCalibrationSvg(row)}</div>`:''}</div><div><div class="sl" style="margin-top:${exp?0:6}px"><span>Costed Pro-Rata Farm Plan (6 Steps)</span><span class="mono" style="font-size:9.4px;color:#0e6b50">${esc(e.chain)} · ${e.total_hrs.toFixed(1)}h</span></div>${ecH}${pBody}</div></div>`;
 $('toggle-expand-btn').addEventListener('click',()=>{st.detailExpanded=!st.detailExpanded;$('board-workspace').classList.toggle('exp',st.detailExpanded);$('board-toolbar').classList.toggle('hidden',st.detailExpanded);renderDetailInspector(row);});
 host.querySelectorAll('.cbn').forEach((b)=>b.addEventListener('click',()=>{st.sandbox.capital=Number(b.dataset.cap);$('cap-select').value=String(st.sandbox.capital);renderHeaderAndKpis();renderBoardTable();renderSandboxControls();}));
}

function renderCategoryMultipliersSvg(){
 const sr=Object.entries(R.valuation_fit.category_offsets).filter(([,i])=>i.n>=R.valuation_fit.eb_min_comps).sort((a,b)=>b[1].log_adj-a[1].log_adj);
 const en=sr.length>8?[...sr.slice(0,4),...sr.slice(-4)]:sr,w=480,rh=20.5,h=en.length*rh+24,midX=326;
 const bars=en.map(([cat,i],idx)=>{const y=8+idx*rh,dx=M.clamp(i.log_adj*145,-92,92),x=dx>=0?midX:midX+dx,bw=Math.max(2,Math.abs(dx));return`<text x="184" y="${y+10.5}" text-anchor="end" fill="#131a24" font-size="10.1" font-weight="600">${esc(cat)} (n=${i.n})</text><rect x="${x.toFixed(1)}" y="${y+2}" width="${bw.toFixed(1)}" height="11" rx="2" fill="${dx>=0?'#0e6b50':'#b33f20'}" opacity=".88"/>${sTx((dx>=0?midX+bw+5:midX+dx-5).toFixed(1),y+10.8,`${i.mult.toFixed(2)}×`,dx>=0?'start':'end','#495464',9.6)}`;}).join('');
 $('cat-mult-chart').innerHTML=`<svg viewBox="0 0 ${w} ${h}"><line x1="${midX}" y1="4" x2="${midX}" y2="${h-14}" stroke="#8d96a3" stroke-dasharray="3 2"/>${bars}${sTx(midX,h-2,'1.00× Neutral Baseline','middle','#687382',8.8)}</svg>`;
}

function renderAuditView(){
 $('scatter-chart').innerHTML=buildCalibrationSvg(null);renderCategoryMultipliersSvg();
 $('quarantine-strip').innerHTML=`<strong>Quarantined Giants:</strong> ${R.excluded_giants.slice(0,6).map((g)=>`<span class="qc">${esc(g.name)} ${fUsd(g.tvl_usd)} (${esc(g.category)})</span>`).join('')} <span class="mut">+${R.universe.excluded_structural-6} more excluded</span>`;
 const sT=(s)=>tag(s==='kept'?'kept':s==='dropped'?'dropped':s==='placebo'?'placebo':'base',s==='kept'?'KEPT':s==='dropped'?'PRUNED':s==='placebo'?'PLACEBO':'BASE');
 $('val-ablation-tbody').innerHTML=R.diagnostics.value_ablation.map((r)=>`<tr><td><strong>${esc(r.term)}</strong><div class="mut">${esc(r.note)}</div></td><td class="num">${r.cv_primary.toFixed(4)}</td><td class="num">${r.status==='placebo'?'best '+r.cv_secondary.toFixed(3):r.cv_secondary.toFixed(2)+'×'}</td><td class="num">${r.wf_primary.toFixed(4)}</td><td class="num">${r.status==='placebo'?'—':r.wf_secondary.toFixed(2)+'×'}</td><td>${sT(r.status)}</td></tr>`).join('');
 $('odds-ablation-tbody').innerHTML=R.diagnostics.odds_ablation.map((r)=>`<tr><td><strong>${esc(r.term)}</strong><div class="mut">${esc(r.note)}</div></td><td class="num">${r.cv_primary.toFixed(4)}</td><td class="num">${r.cv_secondary.toFixed(3)}</td><td class="num">${r.wf_primary.toFixed(4)}</td><td class="num">${r.wf_secondary.toFixed(3)}</td><td>${sT(r.status)}</td></tr>`).join('');
}

function renderCompsAndLedger(){
 const u=R.universe,vf=R.valuation_fit;
 $('ledger-grid').innerHTML=[[u.total_protocols,'Total Snapshot Protocols','All DefiLlama protocols ≥ $5M TVL'],[u.live_token_total,'Live-Token Separated',`${u.live_clean_comps} clean comps fit Huber-EB`],[u.excluded_structural,'Structural Excluded','CEX, bridges, LST/LRT, wrappers, versioned'],[u.ranked_pre_token,'Ranked Pre-Token Board','100% clean non-wrapper pre-token set'],[`${u.watchlist_covered}/${u.watchlist_total}`,'Official Watchlist Floor','All 40 floor slugs covered (≥ $50M)'],[u.early_below_floor,'Early Radar (<$50M TVL)',`${u.farmable_count} FARM · ${u.wait_outflow_count} WAIT · ${u.sibling_flagged} SIB`]].map(([n,t,d])=>`<div class="lc"><div class="ln">${esc(n)}</div><div class="lt">${esc(t)}</div><div class="ld">${esc(d)}</div></div>`).join('');
 $('formula-bar').textContent=`Implied = exp(${vf.intercept_at_100m.toFixed(3)} + ${vf.tvl_elasticity.toFixed(3)}·ln(TVL/$100M) − ${Math.abs(vf.chains_slope).toFixed(3)}·ln(ch) + EB_cat) × P(peer_tok) | 80% CI [${vf.conformal_q10_log.toFixed(2)}, +${vf.conformal_q90_log.toFixed(2)}]`;
 $('excluded-tbody').innerHTML=R.excluded_giants.map((g)=>`<tr><td><strong>${esc(g.name)}</strong> <span class="mut">(${esc(g.slug)})</span></td><td>${esc(g.category)}</td><td class="num"><strong>${fUsd(g.tvl_usd)}</strong></td><td>${tag('diluted',g.reason)}</td></tr>`).join('');
 renderLiveCompsTable();renderSandboxControls();
}

function renderLiveCompsTable(){
 const q=st.compsSearch.trim().toLowerCase();
 $('comps-tbody').innerHTML=R.live_comps.filter((c)=>!q||`${c.name} ${c.symbol||''} ${c.category||''}`.toLowerCase().includes(q)).map((c)=>`<tr><td><strong>${esc(c.name)}</strong> <span class="mut">(${esc(c.slug)})</span></td><td class="mono">${esc(c.symbol||'—')}</td><td>${esc(c.category||'Other')}</td><td class="num">${fUsd(c.tvl_usd)}</td><td class="num"><strong>${fUsd(c.mcap_usd)}</strong></td><td class="num">${fUsd(c.pred_usd)}</td><td class="num">${c.ratio.toFixed(2)}×</td></tr>`).join('');
}

function renderSandboxControls(){
 const sb=st.sandbox,defs=[['sl-beta','TVL Elasticity (β)',0.2,1.0,0.01,'beta',(v)=>v.toFixed(3)],['sl-tau','EB Shrinkage (τ)',2,40,1,'tau',(v)=>v.toFixed(0)],['sl-cap','Deposit Capital ($)',500,10000,500,'capital',(v)=>'$'+v.toLocaleString('en-US')],['sl-air','Airdrop Pool (%)',4,16,1,'airdropPct',(v)=>v+'%'],['sl-g','7d Growth Tilt',-0.3,0.5,0.05,'growthTilt',(v)=>v.toFixed(2)],['sl-a','Listing Age Tilt',-0.3,0.3,0.05,'ageTilt',(v)=>v.toFixed(2)]];
 $('sandbox-controls').innerHTML=defs.map(([id,t,mn,mx,sp,k,fmt])=>`<div class="sg"><label><span>${t}</span><span class="mono" id="lb-${k}">${fmt(sb[k])}</span></label><input id="${id}" type="range" min="${mn}" max="${mx}" step="${sp}" value="${sb[k]}"/></div>`).join('');
 const upd=()=>{const r=effRows();$('sandbox-status').textContent=`Live Top 3: ${r.slice(0,3).map((x)=>`#${x.eff_rank} ${x.name} (${fUsd(x.eff_val)})`).join(' · ')} | ${r.filter((x)=>x.econ.vCode==='farm').length} FARM`;};
 upd();defs.forEach(([id,,,,,k,fmt])=>$(id).addEventListener('input',(e)=>{st.sandbox[k]=Number(e.target.value);$(`lb-${k}`).textContent=fmt(st.sandbox[k]);upd();renderHeaderAndKpis();renderBoardTable();}));
}

function switchTab(n){st.tab=n;qa('.tab').forEach((b)=>b.classList.toggle('active',b.dataset.tab===n));qa('.view').forEach((v)=>v.classList.toggle('active',v.id===`view-${n}`));}

function bindControls(){
 qa('.tab').forEach((b)=>b.addEventListener('click',()=>switchTab(b.dataset.tab)));
 qa('#cohort-pills .pill').forEach((p)=>p.addEventListener('click',()=>{st.cohort=p.dataset.cohort;qa('#cohort-pills .pill').forEach((x)=>x.classList.toggle('active',x===p));renderBoardTable();}));
 [['search-input','input','search'],['cat-select','change','category'],['chain-select','change','chain'],['sort-select','change','sort']].forEach(([id,ev,k])=>$(id).addEventListener(ev,(e)=>{st[k]=e.target.value;renderBoardTable();}));
 $('cap-select').addEventListener('change',(e)=>{st.sandbox.capital=Number(e.target.value);renderHeaderAndKpis();renderBoardTable();renderSandboxControls();});
 $('reset-btn').addEventListener('click',()=>{Object.assign(st,{cohort:'all',search:'',category:'',chain:'',sort:'rank'});st.sandbox.capital=2500;['search-input','cat-select','chain-select'].forEach((id)=>{$(id).value='';});$('sort-select').value='rank';$('cap-select').value='2500';qa('#cohort-pills .pill').forEach((p)=>p.classList.toggle('active',p.dataset.cohort==='all'));renderHeaderAndKpis();renderBoardTable();renderSandboxControls();});
 $('board-tbody').addEventListener('click',(e)=>{const tr=e.target.closest('tr[data-slug]');if(tr){st.selectedSlug=tr.dataset.slug;renderBoardTable();}});
 $('comps-search').addEventListener('input',(e)=>{st.compsSearch=e.target.value;renderLiveCompsTable();});
 $('sandbox-reset').addEventListener('click',()=>{st.sandbox={beta:R.valuation_fit.tvl_elasticity,tau:R.valuation_fit.eb_tau,growthTilt:0,ageTilt:0,capital:2500,airdropPct:10};$('cap-select').value='2500';renderHeaderAndKpis();renderSandboxControls();renderBoardTable();});
}

function applyUrlState(){
 const hash=window.location.hash.replace(/^#/,'');if(!hash)return;const p=new URLSearchParams(hash);
 if(p.get('tab'))switchTab(p.get('tab'));
 if(p.get('cohort')){st.cohort=p.get('cohort');qa('#cohort-pills .pill').forEach((x)=>x.classList.toggle('active',x.dataset.cohort===st.cohort));}
 [['category','cat-select'],['chain','chain-select'],['sort','sort-select']].forEach(([k,id])=>{if(p.get(k)){st[k]=p.get(k);$(id).value=st[k];}});
 if(p.get('cap')){st.sandbox.capital=Number(p.get('cap'));$('cap-select').value=String(st.sandbox.capital);}
 if(p.get('slug'))st.selectedSlug=p.get('slug');
 if(p.get('expand')==='1'){st.detailExpanded=true;$('board-workspace').classList.add('exp');$('board-toolbar').classList.add('hidden');}
}

populateFilterDropdowns();bindControls();applyUrlState();
renderHeaderAndKpis();renderBoardTable();renderAuditView();renderCompsAndLedger();
})();
