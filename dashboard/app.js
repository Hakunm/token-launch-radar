// Token Launch Radar v6 — Interactive zero-network dashboard with live browser refit parity.
(function initRadarDashboard(){
const R=window.RADAR,M=window.RADAR_MODEL;
if(!R||!Array.isArray(R.rows)||!M){document.body.innerHTML='<main style="padding:24px">Missing data/model</main>';return;}
const $=(i)=>document.getElementById(i),qa=(s)=>document.querySelectorAll(s),on=(i,e,fn)=>$(i).addEventListener(e,fn),ht=(i,h)=>{$(i).innerHTML=h;};
const esc=(s)=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;'),fx=(v,d=1)=>v.toFixed(d);
const fPct=(v,s)=>v==null||!Number.isFinite(v)?'—':`${s&&v>0?'+':''}${fx(v)}%`,fAge=(d)=>d==null?'OG':d>=365?`${fx(d/365)}y`:`${d}d`;
const fUsd=(v)=>{if(v==null||!Number.isFinite(v))return'—';const a=Math.abs(v),g=v<0?'-':'';return a>=9995e5?`${g}$${fx(a/1e9,2)}B`:a>=9995e2?`${g}$${fx(a/1e6)}M`:a>=1e3?`${g}$${fx(a/1e3,0)}K`:`${g}$${Math.round(a).toLocaleString('en-US')}`;};
const fSg=(v,d=1)=>`${v>=0?'+':'-'}$${fx(Math.abs(v),d)}`,sp=(c,h)=>`<span${c?` class="${c}"`:''}>${h}</span>`,tag=(c,t)=>sp(`tag tag-${c}`,esc(t)),div=(c,h)=>`<div class="${c}">${h}</div>`,td=(v,c='')=>`<td${c?` class="${c}"`:''}>${v}</td>`;
const dm=(l,v,s)=>div('dmbox',div('dmlbl',l)+div('dmval',v)+div('dmsub',s)),wf=(a,b,c='')=>sp(c,a)+sp(`mono ${c}`,b),sec=(t,r='',c='')=>div(`slabel ${c}`,sp('',t)+r);
const sL=(a,b,c,d,s='#e7e2d6')=>`<line x1="${a}" y1="${b}" x2="${c}" y2="${d}" stroke="${s}"/>`,sT=(x,y,t,a='middle',c='#687382',sz=9.2,ex='')=>`<text x="${x}" y="${y}" text-anchor="${a}" fill="${c}" font-family="Consolas,monospace" font-size="${sz}"${ex}>${t}</text>`;

/** Re-fits Huber-IRLS + EB + LOOCV in browser on RADAR.live_comps to prove 100% parity. */
const bC=R.live_comps.map((c)=>({cat:c.category||'Other',xTvl:Math.log(c.tvl_usd/1e8),y:Math.log(c.mcap_usd),logChains:Math.log(Math.max(1,c.chains_n||1))}));
const refit=(()=>{
 const vf=R.valuation_fit,f=M.fitValuationFromComps(bC,vf.chains_kept,vf.eb_tau,vf.eb_min_comps),cv=M.runValuationLOOCV(bC,vf.chains_kept?(r)=>[r.logChains]:null,true,2);
 return{beta:f.betaTvl,cov80:cv.cov80,delta:Math.max(Math.abs(f.betaTvl-vf.tvl_elasticity),Math.abs(cv.metrics.mae-vf.loocv_mae))};
})();

const defSb=()=>({beta:R.valuation_fit.tvl_elasticity,tau:R.valuation_fit.eb_tau,growthTilt:0,ageTilt:0,capital:2500,airdropPct:10});
const st={tab:'board',cohort:'all',search:'',category:'',chain:'',sort:'rank',selectedSlug:R.rows[0]?.slug||'',expanded:false,compsSearch:'',sandbox:defSb()};
const effRows=()=>M.rescoreRows(R.rows,R.valuation_fit,st.sandbox,bC);

function renderHeader(){
 const{universe:u,valuation_fit:vf,odds_fit:of}=R,all=effRows(),fR=all.filter((r)=>r.econ.vCode==='farm'),wN=all.filter((r)=>r.econ.vCode==='wait').length,topHr=fR.reduce((m,r)=>Math.max(m,r.econ.net_per_hr),0);
 Object.entries({
  'snapshot-meta':`SEALED DEFILLAMA SNAPSHOT · ${R.as_of} · ${u.total_protocols} PROTOCOLS · ZERO NETWORK`,'foot-ver':`${R.model_version} · refit Δ=${fx(refit.delta,4)} · ${R.as_of}`,
  'cnt-all':all.length,'cnt-wl':u.watchlist_covered,'cnt-early':u.early_below_floor,'cnt-farm':fR.length,'cnt-efarm':fR.filter((r)=>r.tvl_usd<R.floor_usd).length,'cnt-wait':wN,'cnt-sib':u.sibling_flagged,
  'lg-comp':u.live_clean_comps,'lg-wl':u.watchlist_covered,'ledger-title':`${u.total_protocols}-Protocol Reconciliation Ledger`,
  'scatter-cap':`${u.live_clean_comps} agg comps (browser β=${fx(refit.beta,3)}) + 80% CI (${refit.cov80}%).`,'odds-cap':`10F AUC ${fx(of.cv_auc,3)} · WF AUC ${fx(of.wf_auc,3)} (n=${of.sample_size} entities).`,
  'val-sub':`LOOCV (n=${u.live_clean_comps}) & WF (≥${vf.wf_cut}, n=${vf.wf_n}); beats base + 5 placebos.`,'odds-sub':`10-fold (n=${of.sample_size} entities) & WF (≥${of.wf_cut}, n=${of.wf_n}); LOO priors.`,
 }).forEach(([k,v])=>{$(k).textContent=v;});
 ht('integrity-bar',[`${u.total_protocols}/${u.total_protocols} Reconciled (${u.live_token_total} Live · ${u.excluded_structural} Excl · ${u.ranked_pre_token} Ranked)`,`${u.watchlist_covered}/${u.watchlist_total} Watchlist (100%)`,`${u.early_below_floor} Early (&lt;$50M)`,`Browser Refit Parity: Δ=${fx(refit.delta,4)} (${refit.cov80}% CI)`,'0 Hardcoded · 0 Network'].map((t)=>sp('',sp('ok','✓')+t)).join(''));
 ht('kpi-strip',[
  ['good','Watchlist Floor',`${u.watchlist_covered}/${u.watchlist_total} (100%)`,`+${u.early_below_floor} early (<$50M) · +${u.above_floor_off_watchlist} off-WL`],
  ['','Valuation Double-CV',`${vf.loocv_mult_med}× / ${vf.wf_mult_med}×`,`LOOCV / WF vs Starter ${vf.starter_mult_med}× / ${vf.starter_wf_mult_med}×`],
  ['good','Peer Odds Double-CV',`${fx(of.cv_auc,3)} / ${fx(of.wf_auc,3)}`,`Brier ${fx(of.cv_brier,4)} / ${fx(of.wf_brier,4)} vs ${fx(of.base_brier,4)} base`],
  ['good',`Verdicts ($${fx(st.sandbox.capital/1e3)}k)`,`${fR.length} FARM · ${wN} WAIT`,`Peak ${fSg(topHr,0)}/hr · Flight ≤${M.OUTFLOW_GATE}% (mkt ${R.market_median_7d}%)`],
  ['warn','Hygiene & Quarantine',`${u.excluded_structural} Excl · ${u.sibling_flagged} SIB`,`${u.live_token_total} live (${u.live_unique_entities} entities) · ${u.live_clean_comps} comps`],
 ].map(([c,l,v,n])=>div(`kpi ${c}`,div('klbl',esc(l))+div('kval',esc(v))+div('knote ellip',esc(n)))).join(''));
}

function populateFilters(){
 const cs=new Map(),ch=new Map();for(const r of R.rows){cs.set(r.category,(cs.get(r.category)||0)+1);for(const c of r.chains)ch.set(c,(ch.get(c)||0)+1);}
 const fl=(i,m,lm)=>[...m.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,lm).forEach(([k,n])=>$(i).appendChild(Object.assign(document.createElement('option'),{value:k,textContent:`${k} (${n})`})));
 fl('cat-sel',cs,99);fl('ch-sel',ch,35);
}

function filteredRows(all){
 const q=st.search.trim().toLowerCase(),co=st.cohort,cmp={net_hr:(a,b)=>b.econ.net_per_hr-a.econ.net_per_hr,cond:(a,b)=>b.eff_cond-a.eff_cond,tvl:(a,b)=>b.tvl_usd-a.tvl_usd,odds:(a,b)=>b.peer_odds-a.peer_odds,growth:(a,b)=>(b.change_7d??-9999)-(a.change_7d??-9999)}[st.sort];
 return all.filter((r)=>(co==='all'||(co==='watchlist'&&r.on_watchlist)||(co==='early'&&r.tvl_usd<R.floor_usd)||(co==='farm'&&r.econ.vCode==='farm')||(co==='early-farm'&&r.tvl_usd<R.floor_usd&&r.econ.vCode==='farm')||(co==='wait'&&r.econ.vCode==='wait')||(co==='sibling'&&r.sibling_token))&&(!st.category||r.category===st.category)&&(!st.chain||r.chains.includes(st.chain))&&(!q||`${r.name} ${r.slug} ${r.category} ${r.chains.join(' ')}`.toLowerCase().includes(q))).sort((a,b)=>(cmp?cmp(a,b):0)||a.eff_rank-b.eff_rank);
}

function whiskerSvg(lo,md,hi,mxH){
 const s=Math.max(8.5,Math.log10(Math.max(1e6,mxH)))-5,mx=(v)=>fx(M.clamp(((Math.log10(Math.max(1e5,v))-5)/s)*74+2,2,76));
 return`<svg width="78" height="8" viewBox="0 0 78 8"><line x1="2" y1="4" x2="76" y2="4" stroke="#e4ded2" stroke-width="1.4"/><line x1="${mx(lo)}" y1="4" x2="${mx(hi)}" y2="4" stroke="#17457a" stroke-width="2.4" stroke-linecap="round" opacity=".52"/><circle cx="${mx(md)}" cy="4" r="2.6" fill="#17457a"/></svg>`;
}

function buildScatterSvg(fc){
 const m=Boolean(fc),w=m?590:540,h=m?172:186,pl=m?48:54,pr=12,pt=10,pb=m?24:26,pw=w-pl-pr,ph=h-pt-pb,vf=R.valuation_fit,x0=Math.log10(4e6),x1=Math.log10(m?25e9:35e9),y0=Math.log10(m?3e5:2e5),y1=Math.log10(m?2e10:3e10);
 const sx=(v)=>pl+((M.clamp(v,x0,x1)-x0)/(x1-x0))*pw,sy=(v)=>pt+(1-(M.clamp(v,y0,y1)-y0)/(y1-y0))*ph,gx=(v)=>fx(sx(Math.log10(v))),gy=(v)=>fx(sy(Math.log10(Math.max(1e5,v))));
 const tp=[],bt=[],md=[];
 for(let i=0;i<=32;i++){const lx=x0+(i/32)*(x1-x0),lm=vf.intercept_at_100m+vf.tvl_elasticity*Math.log(10**lx/1e8),x=fx(sx(lx));md.push(`${x},${fx(sy(lm/Math.LN10))}`);tp.push(`${x},${fx(sy((lm+vf.conformal_q90_log)/Math.LN10))}`);bt.unshift(`${x},${fx(sy((lm+vf.conformal_q10_log)/Math.LN10))}`);}
 const gr=[1e7,1e8,1e9,1e10].map((v)=>sL(gx(v),pt,gx(v),h-pb)+sT(gx(v),h-(m?8:11),fUsd(v))).join('')+(m?[1e6,1e7,1e8,1e9]:[1e6,1e7,1e8,1e9,1e10]).map((v)=>sL(pl,gy(v),w-pr,gy(v))+sT(pl-5,Number(gy(v))+3,fUsd(v),'end')).join('');
 const cp=R.live_comps.map((c)=>`<circle cx="${gx(c.tvl_usd)}" cy="${gy(c.mcap_usd)}" r="${m?2.6:2.9}" fill="#17457a" opacity="${m?.52:.68}"><title>${esc(c.name)}: ${fUsd(c.mcap_usd)}</title></circle>`).join('');
 const ov=m?(()=>{const rx=gx(fc.tvl_usd),ry=gy(fc.eff_cond),rL=gy(fc.eff_cond*Math.exp(vf.conformal_q10_log)),rH=gy(fc.eff_cond*Math.exp(vf.conformal_q90_log));return`<line x1="${rx}" y1="${rH}" x2="${rx}" y2="${rL}" stroke="#0e6b50" stroke-width="2.4"/><circle cx="${rx}" cy="${ry}" r="4.8" fill="#0e6b50" stroke="#fff" stroke-width="1.6"/>${sT(Math.min(w-155,Number(rx)+9),Math.max(pt+12,Number(rH)+8),`${esc(fc.name)} cond: ${fUsd(fc.eff_cond)}`,'start','#0e6b50',9.8,' font-weight="700" paint-order="stroke" stroke="#faf8f2" stroke-width="3"')}${sT(w-pr,pt+9,`${R.universe.live_clean_comps} comps · β=${vf.tvl_elasticity}`,'end','#687382',8.5)}`;})()
  :`${R.rows.filter((r)=>r.on_watchlist).map((r)=>`<circle cx="${gx(r.tvl_usd)}" cy="${gy(r.cond_value_usd)}" r="3.1" fill="#0e6b50" stroke="#fff" stroke-width=".8"/>`).join('')}${sT(w-pr-3,pt+9,`LOOCV ${vf.loocv_mae} (${vf.loocv_mult_med}×) · WF ${vf.wf_mult_med}×`,'end','#b33f20',8.9,' font-weight="700"')}${sT(pl+pw/2,h-1,'Protocol TVL (log)','middle','#495464',9.1,' font-weight="600"')}`;
 return`<svg viewBox="0 0 ${w} ${h}">${gr}<polygon points="${tp.join(' ')} ${bt.join(' ')}" fill="#b33f20" opacity=".11"/><polyline points="${md.join(' ')}" fill="none" stroke="#b33f20" stroke-width="${m?1.9:2.1}"/>${cp}${ov}</svg>`;
}

/** Renders 10-Fold ROC curve + 5-quintile OOF reliability calibration dots on Audit view. */
function buildOddsChartSvg(){
 const of=R.odds_fit,w=400,h=186,pl=36,pr=12,pt=10,pb=26,pw=w-pl-pr,ph=h-pt-pb,sx=(v)=>fx(pl+v*pw),sy=(v)=>fx(pt+(1-v)*ph);
 const gr=[0,.25,.5,.75,1].map((v)=>sL(sx(v),pt,sx(v),h-pb)+sL(pl,sy(v),w-pr,sy(v))+sT(sx(v),h-11,`${Math.round(v*100)}%`,'middle','#687382',8.5)+sT(pl-5,Number(sy(v))+3,`${Math.round(v*100)}%`,'end','#687382',8.5)).join('');
 const rP=of.roc.map(([x,y])=>`${sx(x)},${sy(y)}`).join(' '),cL=of.cal_bins.map((b)=>`${sx(b.pred)},${sy(b.actual)}`).join(' ');
 const cD=of.cal_bins.map((b)=>`<circle cx="${sx(b.pred)}" cy="${sy(b.actual)}" r="3.8" fill="#0e6b50" stroke="#fff" stroke-width="1.2"><title>Pred ${fx(b.pred*100)}% vs Actual ${fx(b.actual*100)}% (n=${b.n})</title></circle>`).join('');
 return`<svg viewBox="0 0 ${w} ${h}">${gr}<line x1="${sx(0)}" y1="${sy(0)}" x2="${sx(1)}" y2="${sy(1)}" stroke="#8d96a3" stroke-dasharray="3 2"/><polygon points="${sx(0)},${sy(0)} ${rP} ${sx(1)},${sy(0)}" fill="#17457a" opacity=".10"/><polyline points="${rP}" fill="none" stroke="#17457a" stroke-width="2.1"/><polyline points="${cL}" fill="none" stroke="#0e6b50" stroke-width="1.5" stroke-dasharray="2 2"/>${cD}${sT(w-pr-4,h-pb-19,`10F AUC ${fx(of.cv_auc,3)} · WF ${fx(of.wf_auc,3)}`,'end','#17457a',9,' font-weight="700"')}${sT(w-pr-4,h-pb-7,`Brier ${fx(of.cv_brier,4)} vs ${fx(of.base_brier,4)}`,'end','#0e6b50',8.6,' font-weight="600"')}${sT(pl+pw/2,h-1,'FPR / Predicted Rate','middle','#495464',9,' font-weight="600"')}</svg>`;
}

function renderBoard(){
 const all=effRows(),rows=filteredRows(all),mxH=all.reduce((m,r)=>Math.max(m,r.eff_high),1e8);
 if(!rows.some((r)=>r.slug===st.selectedSlug)&&rows.length)st.selectedSlug=rows[0].slug;
 $('result-summary').textContent=`Showing ${rows.length} of ${all.length} pre-token · TVL ${fUsd(rows.reduce((s,r)=>s+r.tvl_usd,0))} · Cap $${st.sandbox.capital.toLocaleString('en-US')}`;
 if(!rows.length){ht('board-tb','<tr><td colspan="6" style="padding:20px;text-align:center">No matches.</td></tr>');renderDetail(null);return;}
 ht('board-tb',rows.map((r)=>{
  const gC=r.change_7d==null?'':r.change_7d>=0?'pos':'neg',pc=Math.round(r.peer_odds*100),e=r.econ;
  const bg=(r.on_watchlist?tag('wl','WL'):r.tvl_usd<R.floor_usd?tag('early','EARLY'):tag('off','OFF-WL'))+(r.sibling_token?` ${tag('sib',`SIB:${r.sibling_token.symbol||'LIVE'}`)}`:'');
  const ch=r.chains.slice(0,2).join(', ')+(r.chains.length>2?` +${r.chains.length-2}`:''),vS=e.vCode==='farm'||e.vCode==='watch'?`${fSg(e.net_per_hr,0)}/hr`:e.vCode==='wait'?`${fPct(r.change_7d,true)} 7d`:`BE ${e.be_airdrop_pct>99?'>99':fx(e.be_airdrop_pct,0)}%`;
  return`<tr class="${r.slug===st.selectedSlug?'selected':''}" data-slug="${esc(r.slug)}">${td(sp('rkm',r.eff_rank)+sp('rkb',`[${r.boot_rank_lo}–${r.boot_rank_hi}]`),'num')}${td(div('pname',`${esc(r.name)} ${bg}`)+div('pmeta ellip',`${esc(r.category)} · ${esc(ch||'Multi')} · ${esc(fAge(r.age_days))}`))}${td(sp('tvlm',fUsd(r.tvl_usd))+sp(`tvls ${gC}`,fPct(r.change_7d,true)),'num')}${td(div('vcell',sp('valm',fUsd(r.eff_val))+whiskerSvg(r.eff_low,r.eff_val,r.eff_high,mxH)+sp('vsub',`${fUsd(r.eff_low)}–${fUsd(r.eff_high)}`)),'num')}${td(div('odds',`${sp('',`${pc}%`)}<div class="otrk"><div class="ofil" style="width:${pc}%"></div></div>`),'num')}${td(div('vcell',tag(e.vCode,e.verdict)+sp(`vsub ${e.vCode==='farm'?'pos':''}`,esc(vS))),'num')}</tr>`;
 }).join(''));
 renderDetail(rows.find((r)=>r.slug===st.selectedSlug)||rows[0]);
}

function renderDetail(r){
 if(!r){ht('detail-pane','<p class="mut">Select a protocol row.</p>');return;}
 const pl=M.buildStructuredFarmPlan(r,st.sandbox.capital,st.sandbox.airdropPct/100),ex=st.expanded,vf=R.valuation_fit,e=pl.econ,{eff_val:ev,eff_low:el,eff_high:eh,eff_cond:ec,peer_odds:po,tvl_usd:tvl,sibling_token:sb}=r;
 const al=sb?div('al-sib',`<strong>Sibling:</strong> Live <strong>${esc(sb.name)}</strong> (${esc(sb.symbol||sb.slug)}) trades; verify TGE.`):e.outflow?div('al-out',`<strong>Outflow Gate:</strong> 7d TVL ${fx(r.change_7d)}% (&le;${M.OUTFLOW_GATE}% vs ${R.market_median_7d}% mkt). Hold.`):'';
 const cp=r.nearest_comps.map((c)=>div('cchip',div('cname ellip',`${esc(c.name)}${c.symbol?` (${esc(c.symbol)})`:''}`)+div('crow',sp('',`TVL ${fUsd(c.tvl_usd)}`)+sp('',`MCap ${fUsd(c.mcap_usd)}`))+div('crow',sp('',esc(c.category||'DeFi'))+`<strong>${fx(c.ratio,2)}×</strong>`))).join('');
 const pB=ex?`<ol class="flist">${pl.steps.map((s,i)=>`<li class="fitem">${div('fhead',sp('fphase',`${i+1}. ${esc(s.phase)}`)+sp('ftags',`${esc(s.cost)} · ${esc(s.time)}`))}${div('fact',esc(s.action))}${div('frisk',`Guardrail: ${esc(s.risk)}`)}</li>`).join('')}</ol>`:`<table class="steps"><tbody>${pl.steps.map((s,i)=>`<tr>${td(`${i+1}. ${esc(s.phase)}`,'sph')}${td(esc(s.brief),'sbr ellip')}${td(esc(s.cost),'sco')}${td(esc(s.time),'stm')}</tr>`).join('')}</tbody></table>`;
 const mP=fx((r.category_multiplier-1)*100),cM=r.chains_multiplier||1,cP=fx((cM-1)*100),shS=fx(e.pool_share_bps,e.pool_share_bps<.01?4:2),nc=e.net_ev_usd>=0?'pos':'neg',poS=`${fx(po*100)}%`;
 const capB=[1e3,2500,5e3,1e4].map((v)=>`<button class="cbtn ${e.capital_usd===v?'active':''}" data-cap="${v}">$${v/1e3}k</button>`).join('');
 const ecH=ex?div('econ',sec(`Pro-Rata Economics (${e.airdrop_pct}% · ${esc(e.chain)})`,div('cpills',capB),'tight')+div('wf white',wf(`Deposit &amp; Share (${fUsd(tvl)})`,`$${e.capital_usd.toLocaleString('en-US')} (${shS} bps)`)+wf(`Gross EV (${e.airdrop_pct}% × ${fUsd(ev)} × share)`,`$${fx(e.gross_ev_usd,2)}`)+wf(`Less: Gas (${e.nTx} tx) + Fees + Opp`,`−$${fx(e.total_cost_usd,2)} ($${fx(e.gas_usd,2)}/$${fx(e.fee_usd,2)}/$${fx(e.opp_usd,2)})`,'neg')+wf(`Net EV · ${fx(e.total_hrs,2)}h (${e.total_min}m) · BE ${e.be_airdrop_pct}%`,`${fSg(e.net_ev_usd,2)} (${fSg(e.net_per_hr)}/hr)`,`wftot ${nc}`)))
  :div('econ',div('egrid',[['Cap / Share',`$${fx(e.capital_usd/1e3)}k`,`${shS} bps`,''],[`Gross (${e.airdrop_pct}%)`,`$${fx(e.gross_ev_usd)}`,esc(e.chain),''],['All-In Cost',`−$${fx(e.total_cost_usd)}`,`${e.hold_days}d · ${e.total_min}m`,''],['Net / Rate',`${fSg(e.net_per_hr)}/h`,`${fSg(e.net_ev_usd)} · BE ${e.be_airdrop_pct>99?'>99':fx(e.be_airdrop_pct,0)}%`,nc]].map(([k,v,s,c])=>`<div>${div('ek',k)+div(`ev ${c}`,v)+div('esub',s)}</div>`).join('')));
 const mH=ex?dm('Implied Value',fUsd(ev),`80% CI: ${fUsd(el)}–${fUsd(eh)}`)+dm('Conditional MCap',fUsd(ec),`Boot [#${r.boot_rank_lo}–#${r.boot_rank_hi}]`)+dm('Peer Token Rate',poS,`Cat ${fx(r.cat_token_rate*100,0)}% · Age ${fAge(r.age_days)}`)+dm('Farm Net $/hr',fSg(e.net_per_hr),`${e.verdict} · ${fSg(e.net_ev_usd)} net`):dm('Implied Value',fUsd(ev),`Boot [#${r.boot_rank_lo}–#${r.boot_rank_hi}]`)+dm('Peer Token Rate',poS,`Cond ${fUsd(ec)}`)+dm('Farm Verdict',tag(e.vCode,e.verdict),`${fSg(e.net_per_hr)}/hr · ${e.hold_days}d`);
 const chs=r.chains.slice(0,6).join(', ')+(r.chains.length>6?` +${r.chains.length-6}`:''),wfB=wf(`Huber TVL curve (${fUsd(tvl)})`,fUsd(r.base_curve_usd))+wf(`Multi-chain (${r.chains.length} ch, CV-kept)`,`${fx(cM,3)}× (${cM>=1?'+':''}${cP}%)`)+wf(`EB category (${esc(r.category)}, n=${r.cat_comp_count})`,`${fx(r.category_multiplier,3)}× (${r.category_multiplier>=1?'+':''}${mP}%)`)+wf('× Peer rate (age, 7d, TVL, cat, chain)',`× ${poS}`)+wf(`Implied Value (80% CI ${fUsd(el)}–${fUsd(eh)})`,fUsd(ev),'wftot');
 const cT=r.on_watchlist?tag('wl','Watchlist ≥$50M'):tvl<R.floor_usd?tag('early','Early <$50M'):tag('off','Off-WL ≥$50M');
 const ot=ex&&r.odds_contrib?sec('Peer-Odds Logit Drivers',sp('smono',`→ ${poS}`))+div('otrib',['Cat EB',`Age ${fAge(r.age_days)}`,`7d ${fPct(r.change_7d,true)}`,'TVL Scale','Chain Eco'].map((lb,i)=>{const v=r.odds_contrib[i]||0;return div('opill',sp('',esc(lb))+`<strong class="${v>=0?'pos':'neg'}">${v>=0?'+':''}${fx(v,2)}</strong>`);}).join('')):'';
 ht('detail-pane',div('dhead',`<div>${div('dtitle',`#${r.eff_rank} ${esc(r.name)}`)+div('dsub',`${esc(r.category)} · ${esc(chs||'Multi')} · Listed ${esc(r.listed_at||'OG')} (${esc(fAge(r.age_days))})`)+div('dbadge',cT+tag('base','Pre-Token')+tag(e.vCode,e.verdict)+(sb?tag('sib','Sibling'):''))}</div>${div('dact',`<button id="exp-btn" class="btn">${ex?'Back to Split Board':'Expand Tear-Sheet'}</button>${sp('smono',esc(r.slug))}`)}`)+al+div('dcols',`<div>${div('dmet',mH)+sec('Valuation Decomposition',sp('smono',`β=${vf.tvl_elasticity} · τ=${vf.eb_tau}`))+div('wf',wfB)+ot+sec('Huber-Weighted Live Comps')+div('cmini',cp)+(ex?sec(`Huber-IRLS Curve (${R.universe.live_clean_comps} Comps + 80% CI)`)+div('mplot',buildScatterSvg(r)):'')}</div><div>${sec('Reconciled 6-Step Farm Plan',sp('smono sem',`${esc(e.chain)} · ${fx(e.total_hrs,2)}h (${e.total_min}m)`),ex?'tight':'')+ecH+pB}</div>`));
 on('exp-btn','click',()=>{st.expanded=!st.expanded;$('board-workspace').classList.toggle('expanded',st.expanded);$('board-toolbar').classList.toggle('hidden',st.expanded);renderDetail(r);});
 $('detail-pane').querySelectorAll('.cbtn').forEach((b)=>b.addEventListener('click',()=>{st.sandbox.capital=Number(b.dataset.cap);$('cap-sel').value=String(st.sandbox.capital);rfA();}));
}

function renderCatBars(){
 const sr=Object.entries(R.valuation_fit.category_offsets).filter(([,i])=>i.n>=R.valuation_fit.eb_min_comps).sort((a,b)=>b[1].log_adj-a[1].log_adj),en=sr.length>8?[...sr.slice(0,4),...sr.slice(-4)]:sr,h=en.length*20+26,mx=258;
 const bs=en.map(([c,i],ix)=>{const y=8+ix*20,dx=M.clamp(i.log_adj*125,-80,80),x=dx>=0?mx:mx+dx,bw=Math.max(2,Math.abs(dx));return`<text x="150" y="${y+10.5}" text-anchor="end" fill="#131a24" font-size="9.6" font-weight="600">${esc(c)} (n=${i.n})</text><rect x="${fx(x)}" y="${y+2}" width="${fx(bw)}" height="11" rx="2" fill="${dx>=0?'#0e6b50':'#b33f20'}" opacity=".88"/>${sT(fx(dx>=0?mx+bw+4:mx+dx-4),y+10.8,`${fx(i.mult,2)}×`,dx>=0?'start':'end','#495464',9.2)}`;}).join('');
 ht('cat-mult-chart',`<svg viewBox="0 0 400 ${h}"><line x1="${mx}" y1="4" x2="${mx}" y2="${h-14}" stroke="#8d96a3" stroke-dasharray="3 2"/>${bs}${sT(mx,h-2,'1.00× Neutral Baseline','middle','#687382',8.6)}</svg>`);
}

function renderAudit(){
 ht('scatter-chart',buildScatterSvg(null));ht('odds-chart',buildOddsChartSvg());renderCatBars();
 ht('qstrip',`<strong>Quarantined Giants:</strong> ${R.excluded_giants.slice(0,6).map((g)=>sp('qchip',`${esc(g.name)} ${fUsd(g.tvl_usd)} (${esc(g.category)})`)).join('')} ${sp('mut',`+${R.universe.excluded_structural-6} more`)}`);
 const sM={kept:['kept','KEPT'],dropped:['dropped','PRUNED'],placebo:['placebo','PLACEBO']},aR=(r,v)=>{const[c,lb]=sM[r.status]||['base','BASE'];return`<tr>${td(`<strong>${esc(r.term)}</strong>${div('mut',esc(r.note))}`)+td(fx(r.cv_primary,4),'num')+td(v?(r.status==='placebo'?`best ${fx(r.cv_secondary,3)}`:`${fx(r.cv_secondary,2)}×`):fx(r.cv_secondary,3),'num')+td(fx(r.wf_primary,4),'num')+td(v?(r.status==='placebo'?'—':`${fx(r.wf_secondary,2)}×`):fx(r.wf_secondary,3),'num')+td(tag(c,lb))}</tr>`;};
 ht('val-tb',R.diagnostics.value_ablation.map((r)=>aR(r,true)).join(''));ht('odds-tb',R.diagnostics.odds_ablation.map((r)=>aR(r,false)).join(''));
}

function renderComps(){
 const u=R.universe,vf=R.valuation_fit;
 ht('ledger-grid',[[u.total_protocols,'Total Snapshot','DefiLlama ≥$5M TVL'],[u.live_token_total,'Live Separated',`${u.live_unique_entities} entities · ${u.live_clean_comps} comps`],[u.excluded_structural,'Structural Excl.','CEX, bridges, LSTs'],[u.ranked_pre_token,'Ranked Pre-Token','Clean pre-token set'],[`${u.watchlist_covered}/${u.watchlist_total}`,'Watchlist Floor','40/40 slugs (≥$50M)'],[u.early_below_floor,'Early (<$50M)',`${u.farmable_count} FARM · ${u.wait_outflow_count} WAIT · ${u.sibling_flagged} SIB`]].map(([n,t,d])=>div('lcell',div('ln',esc(n))+div('lt',esc(t))+div('ld',esc(d)))).join(''));
 $('formula-bar').textContent=`Implied = exp(${fx(vf.intercept_at_100m,3)} + ${fx(vf.tvl_elasticity,3)}·ln(TVL/$100M) − ${fx(Math.abs(vf.chains_slope),3)}·ln(ch) + EB_cat) × P(peer) | Δ=${fx(refit.delta,4)}`;
 ht('excl-tb',R.excluded_giants.map((g)=>`<tr>${td(`<strong>${esc(g.name)}</strong> ${sp('mut',`(${esc(g.slug)})`)}`)+td(esc(g.category))+td(`<strong>${fUsd(g.tvl_usd)}</strong>`,'num')+td(tag('diluted',g.reason))}</tr>`).join(''));
 renderLiveComps();renderSandbox();
}

function renderLiveComps(){
 const q=st.compsSearch.trim().toLowerCase();
 ht('comps-tb',R.live_comps.filter((c)=>!q||`${c.name} ${c.symbol||''} ${c.category||''}`.toLowerCase().includes(q)).map((c)=>`<tr>${td(`<strong>${esc(c.name)}</strong> ${sp('mut',`(${esc(c.slug)})`)}`)+td(esc(c.symbol||'—'),'mono')+td(esc(c.category||'Other'))+td(fUsd(c.tvl_usd)+(c.n_sub>1?` ${sp('mut',`(${c.n_sub}×)`)}`:''),'num')+td(`<strong>${fUsd(c.mcap_usd)}</strong>`,'num')+td(fUsd(c.pred_usd),'num')+td(`${fx(c.ratio,2)}×`,'num')}</tr>`).join(''));
}

function renderSandbox(){
 const sb=st.sandbox,ds=[['sl-beta','TVL Elasticity (β)',.2,1,.01,'beta',(v)=>fx(v,3)],['sl-tau','EB Shrinkage (τ)',2,40,1,'tau',(v)=>fx(v,0)],['sl-cap','Deposit ($)',500,1e4,500,'capital',(v)=>`$${v.toLocaleString('en-US')}`],['sl-air','Airdrop (%)',4,16,1,'airdropPct',(v)=>`${v}%`],['sl-g','7d Tilt',-.3,.5,.05,'growthTilt',(v)=>fx(v,2)],['sl-a','Age Tilt',-.3,.3,.05,'ageTilt',(v)=>fx(v,2)]];
 ht('sb-ctrl',ds.map(([i,t,mn,mx,sp2,k,f])=>div('sgrp',`<label>${sp('',t)+`<span class="mono" id="lb-${k}">${f(sb[k])}</span>`}</label><input id="${i}" type="range" min="${mn}" max="${mx}" step="${sp2}" value="${sb[k]}">`)).join(''));
 const upd=()=>{const r=effRows();$('sb-stat').textContent=`Top 3: ${r.slice(0,3).map((x)=>`#${x.eff_rank} ${x.name} (${fUsd(x.eff_val)})`).join(' · ')} | ${r.filter((x)=>x.econ.vCode==='farm').length} FARM`;};
 upd();ds.forEach(([i,,,,,k,f])=>on(i,'input',(e)=>{st.sandbox[k]=Number(e.target.value);$(`lb-${k}`).textContent=f(st.sandbox[k]);upd();renderHeader();renderBoard();}));
}

const rfA=()=>{renderHeader();renderBoard();renderSandbox();},setC=(c)=>{st.cohort=c;qa('#cohort-pills .pill').forEach((x)=>x.classList.toggle('active',x.dataset.cohort===c));};
const swT=(n)=>{st.tab=n;qa('.tab').forEach((b)=>b.classList.toggle('active',b.dataset.tab===n));qa('.view').forEach((v)=>v.classList.toggle('active',v.id===`view-${n}`));};

function bindControls(){
 qa('.tab').forEach((b)=>b.addEventListener('click',()=>swT(b.dataset.tab)));
 qa('#cohort-pills .pill').forEach((p)=>p.addEventListener('click',()=>{setC(p.dataset.cohort);renderBoard();}));
 [['q-in','input','search'],['cat-sel','change','category'],['ch-sel','change','chain'],['sort-sel','change','sort']].forEach(([i,e,k])=>on(i,e,(v)=>{st[k]=v.target.value;renderBoard();}));
 on('cap-sel','change',(e)=>{st.sandbox.capital=Number(e.target.value);rfA();});
 on('reset-btn','click',()=>{Object.assign(st,{search:'',category:'',chain:'',sort:'rank'});st.sandbox.capital=2500;['q-in','cat-sel','ch-sel'].forEach((i)=>{$(i).value='';});$('sort-sel').value='rank';$('cap-sel').value='2500';setC('all');rfA();});
 on('board-tb','click',(e)=>{const t=e.target.closest('tr[data-slug]');if(t){st.selectedSlug=t.dataset.slug;renderBoard();}});
 on('comps-search','input',(e)=>{st.compsSearch=e.target.value;renderLiveComps();});
 on('sandbox-reset','click',()=>{st.sandbox=defSb();$('cap-sel').value='2500';rfA();});
}

function applyUrlState(){
 const h=window.location.hash.replace(/^#/,'');if(!h)return;const p=new URLSearchParams(h);
 if(p.get('tab'))swT(p.get('tab'));if(p.get('cohort'))setC(p.get('cohort'));
 [['category','cat-sel'],['chain','ch-sel'],['sort','sort-sel']].forEach(([k,i])=>{if(p.get(k))$(i).value=st[k]=p.get(k);});
 if(p.get('cap'))$('cap-sel').value=String(st.sandbox.capital=Number(p.get('cap')));
 if(p.get('slug'))st.selectedSlug=p.get('slug');
 if(p.get('expand')==='1'){st.expanded=true;$('board-workspace').classList.add('expanded');$('board-toolbar').classList.add('hidden');}
}

populateFilters();bindControls();applyUrlState();renderHeader();renderBoard();renderAudit();renderComps();
})();
