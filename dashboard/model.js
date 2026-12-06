// Token Launch Radar v4 — Shared Econometric, Double-CV, Bootstrap & Pro-Rata Farm Engine.
(function defineRadarModel(){
const DAY_MS=86_400_000,EB_TAU=12,EB_MIN=2,SEEDS=[101,202,303,404,505];
const VER_RE=/\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/,WRAP_RE=/\b(wrapped|staked|staking|restaked|restaking)\b/i;
const CEX_RE=/^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const EX_CATS=new Set(['Bridge','Canonical Bridge','Cross Chain Bridge','Liquid Staking','Liquid Restaking','Restaked BTC','CEX','Stablecoin Wrapper']);
const STEM_STOP=new Set('protocol finance network defi dao swap dex exchange capital markets labs chain vault vaults pool pools yield credit liquid staking bridge perps spot prime core lending asset management fund usd usdc eth btc sol the open onchain global digital crypto money cash pay trade trading pro v2 v3 v4 bit one app web hub net'.split(' '));
const PREF_CH='Arbitrum|Base|Optimism|Solana|Hyperliquid L1|Hyperliquid|Polygon|Binance|BSC|Sui|Aptos|Avalanche|Linea|Scroll|Sonic|Berachain|Mantle|zkSync Era|ZKSync Era'.split('|');
const ULTRA_CH=new Set('Solana|Sui|Aptos|Hyperliquid|Hyperliquid L1|TON|Tron|Sei|Near|Starknet|Stellar|Cardano|Algorand|XRPL|Ripple|Movement|Plasma|Bittensor|Noble|Qubic'.split('|'));
const NON_EVM=new Set('Solana|Sui|Aptos|TON|Tron|Near|Starknet|Stellar|Cardano|Algorand|XRPL|Ripple|Bitcoin|Movement|Bittensor|Noble|Stacks|Qubic'.split('|'));

const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const rN=(v,d=4)=>{const f=10**d;return Math.round(v*f)/f;};
const dot=(a,b)=>{let s=0;for(let i=0;i<a.length;i++)s+=a[i]*b[i];return s;};
const sigmoid=(z)=>1/(1+Math.exp(-clamp(z,-30,30)));
const isPreToken=(p)=>p.mcap_usd===null&&p.gecko_id===null&&p.symbol===null;
const exclusionReason=(p)=>(p.category!==null&&EX_CATS.has(p.category))?`Category: ${p.category}`:CEX_RE.test(p.name)?'Exchange-branded':WRAP_RE.test(p.name)?'Wrapped/staked derivative':VER_RE.test(p.name)?'Versioned pool':null;
const isExcludedStructure=(p)=>exclusionReason(p)!==null;

function quantile(sorted,p){
 if(!sorted.length)return 0;
 const i=clamp(p,0,1)*(sorted.length-1),lo=Math.floor(i),hi=Math.ceil(i);
 return lo===hi?sorted[lo]:sorted[lo]+(sorted[hi]-sorted[lo])*(i-lo);
}

function placeboNoise(key,seed){
 let h=(2166136261^seed)>>>0;
 for(let i=0;i<key.length;i++){h^=key.charCodeAt(i);h=Math.imul(h,16777619)>>>0;}
 return(h/4294967295-0.5)*2;
}

function huberLocation(vals,delta=1.35){
 if(!vals.length)return 0;
 const s=[...vals].sort((a,b)=>a-b);let mu=quantile(s,0.5);
 const thr=delta*Math.max(0.3,quantile(s.map((v)=>Math.abs(v-mu)).sort((a,b)=>a-b),0.5)*1.4826);
 for(let it=0;it<18;it++){let sw=0,swx=0;for(const v of vals){const d=Math.abs(v-mu),w=d<=thr?1:thr/d;sw+=w;swx+=w*v;}if(sw>0)mu=swx/sw;}
 return mu;
}

function solveLinear(A,b){
 const k=b.length,aug=A.map((r,i)=>[...r,b[i]]);
 for(let c=0;c<k;c++){
  let piv=c;for(let r=c+1;r<k;r++)if(Math.abs(aug[r][c])>Math.abs(aug[piv][c]))piv=r;
  [aug[c],aug[piv]]=[aug[piv],aug[c]];
  const d=Math.abs(aug[c][c])<1e-12?1e-12:aug[c][c];
  for(let j=c;j<=k;j++)aug[c][j]/=d;
  for(let r=0;r<k;r++)if(r!==c){const f=aug[r][c];for(let j=c;j<=k;j++)aug[r][j]-=f*aug[c][j];}
 }
 return aug.map((r)=>r[k]);
}

function fitWeightedRidge(X,y,w,ridge=1e-4){
 const k=X[0].length,A=Array.from({length:k},()=>new Array(k).fill(0)),b=new Array(k).fill(0);
 for(let i=0;i<X.length;i++){const wi=w[i],xi=X[i],yi=y[i];for(let j=0;j<k;j++){b[j]+=wi*xi[j]*yi;for(let m=j;m<k;m++)A[j][m]+=wi*xi[j]*xi[m];}}
 for(let j=0;j<k;j++){for(let m=0;m<j;m++)A[j][m]=A[m][j];if(j>0)A[j][j]+=ridge;}
 return solveLinear(A,b);
}

function fitHuberIRLS(X,y,delta=1.35,ridge=1e-4,iters=26){
 const n=y.length,w=new Array(n).fill(1);let beta=fitWeightedRidge(X,y,w,ridge);
 for(let it=0;it<iters;it++){
  const res=y.map((yi,i)=>yi-dot(X[i],beta)),thr=delta*Math.max(0.25,quantile(res.map(Math.abs).sort((a,b)=>a-b),0.5)*1.4826);
  for(let i=0;i<n;i++){const d=Math.abs(res[i]);w[i]=d<=thr?1:thr/d;}
  beta=fitWeightedRidge(X,y,w,ridge);
 }
 return{beta,residuals:y.map((yi,i)=>yi-dot(X[i],beta))};
}

function fitLogisticIRLS(X,y,ridge=2.0,iters=26){
 const n=y.length,k=X[0].length,beta=new Array(k).fill(0);
 for(let it=0;it<iters;it++){
  const H=Array.from({length:k},()=>new Array(k).fill(0)),g=new Array(k).fill(0);
  for(let i=0;i<n;i++){const xi=X[i],p=sigmoid(dot(xi,beta)),wi=Math.max(1e-6,p*(1-p)),df=y[i]-p;for(let j=0;j<k;j++){g[j]+=df*xi[j];for(let m=j;m<k;m++)H[j][m]+=wi*xi[j]*xi[m];}}
  for(let j=0;j<k;j++){for(let m=0;m<j;m++)H[j][m]=H[m][j];if(j>0){H[j][j]+=ridge;g[j]-=ridge*beta[j];}}
  const step=solveLinear(H,g);let mx=0;for(let j=0;j<k;j++){beta[j]+=step[j];mx=Math.max(mx,Math.abs(step[j]));}
  if(mx<1e-7)break;
 }
 return beta;
}

function regMetrics(errs,acts,preds){
 const abs=errs.map(Math.abs).sort((a,b)=>a-b),mae=abs.reduce((s,v)=>s+v,0)/Math.max(1,abs.length),medae=quantile(abs,0.5);
 let r2=0,rho=0;
 if(acts&&preds&&acts.length>1){
  const n=acts.length,my=acts.reduce((s,v)=>s+v,0)/n,sst=acts.reduce((s,v)=>s+(v-my)**2,0),sse=errs.reduce((s,v)=>s+v*v,0);
  r2=rN(sst>0?1-sse/sst:0,3);
  const rk=(arr)=>{const idx=arr.map((v,i)=>[v,i]).sort((x,y)=>x[0]-y[0]),r=new Array(n);for(let i=0;i<n;i++)r[idx[i][1]]=i+1;return r;};
  const ra=rk(acts),rb=rk(preds),m=(n+1)/2;let num=0,da=0,db=0;
  for(let i=0;i<n;i++){const xa=ra[i]-m,xb=rb[i]-m;num+=xa*xb;da+=xa*xa;db+=xb*xb;}
  rho=rN(num/Math.sqrt(da*db||1),3);
 }
 return{mae:rN(mae,4),medae:rN(medae,4),multMed:rN(Math.exp(medae),2),r2,rho};
}

function clsMetrics(y,probs){
 let brier=0,ll=0,conc=0,pairs=0;
 for(let i=0;i<y.length;i++){
  const yi=y[i],p=clamp(probs[i],1e-6,1-1e-6);brier+=(yi-p)**2;ll-=yi*Math.log(p)+(1-yi)*Math.log(1-p);
  if(yi===1)for(let j=0;j<y.length;j++)if(y[j]===0){pairs++;conc+=probs[i]>probs[j]?1:probs[i]===probs[j]?0.5:0;}
 }
 return{brier:rN(brier/Math.max(1,y.length),4),logLoss:rN(ll/Math.max(1,y.length),4),auc:rN(pairs?conc/pairs:0.5,4)};
}

function ageDays(asOf,listedAt){
 if(!listedAt)return null;
 const a=Date.parse(`${asOf}T00:00:00Z`),b=Date.parse(`${listedAt}T00:00:00Z`);
 return Number.isFinite(a)&&Number.isFinite(b)?Math.max(0,Math.floor((a-b)/DAY_MS)):null;
}

function detectSiblingTokens(protocols){
 const live=new Map(),hits=new Map();
 for(const p of protocols){if(isPreToken(p))continue;const st=p.slug.split('-')[0]||'';if(st.length<3||STEM_STOP.has(st))continue;const pr=live.get(st);if(!pr||(p.mcap_usd||0)>(pr.mcap_usd||0))live.set(st,p);}
 for(const p of protocols){if(!isPreToken(p))continue;const m=live.get(p.slug.split('-')[0]||'');if(m&&m.slug!==p.slug)hits.set(p.slug,{slug:m.slug,name:m.name,symbol:m.symbol,mcap_usd:m.mcap_usd});}
 return hits;
}

function fitValuationCore(tr,extraFn,useCatEB,tau=EB_TAU,minC=EB_MIN,ridge=2.0){
 const X=tr.map((r)=>(extraFn?[1,r.xTvl,...extraFn(r)]:[1,r.xTvl])),y=tr.map((r)=>r.y);
 const{beta}=fitHuberIRLS(X,y,1.35,extraFn?ridge:1e-4,24),catRes=new Map(),catOffsets=new Map();
 if(useCatEB){
  for(let j=0;j<tr.length;j++){const res=y[j]-dot(X[j],beta);(catRes.get(tr[j].cat)||(catRes.set(tr[j].cat,[]),catRes.get(tr[j].cat))).push(res);}
  for(const[cat,arr]of catRes.entries())catOffsets.set(cat,{n:arr.length,logAdj:arr.length>=minC?(arr.length/(arr.length+tau))*huberLocation(arr,1.35):0});
 }
 return{beta,catOffsets,pred:(te)=>dot(extraFn?[1,te.xTvl,...extraFn(te)]:[1,te.xTvl],beta)+(useCatEB?(catOffsets.get(te.cat)?.logAdj||0):0)};
}

function fitValuationFromComps(train,includeChains,tau=EB_TAU,minC=EB_MIN){
 const f=fitValuationCore(train,includeChains?(r)=>[r.logChains]:null,true,tau,minC,2.0);
 return{alpha:f.beta[0],betaTvl:f.beta[1],betaChains:includeChains?f.beta[2]:0,catOffsets:f.catOffsets};
}

function runValuationLOOCV(comps,extraFn,useCatEB,ridge=2.0){
 const errs=[],preds=[],acts=[];
 for(let i=0;i<comps.length;i++){const p=fitValuationCore(comps.filter((_,j)=>j!==i),extraFn,useCatEB,EB_TAU,EB_MIN,ridge).pred(comps[i]);preds.push(p);acts.push(comps[i].y);errs.push(comps[i].y-p);}
 let cov=0;for(let i=0;i<errs.length;i++){const oos=errs.filter((_,j)=>j!==i).sort((a,b)=>a-b);if(errs[i]>=quantile(oos,0.1)&&errs[i]<=quantile(oos,0.9))cov++;}
 return{errors:errs,preds,metrics:regMetrics(errs,acts,preds),cov80:rN((cov/Math.max(1,errs.length))*100,1)};
}

function runValuationWalkForward(comps,extraFn,useCatEB,cutDate,ridge=2.0){
 const tr=comps.filter((r)=>!r.hasAge||r.listedAt<cutDate),te=comps.filter((r)=>r.hasAge&&r.listedAt>=cutDate);
 const f=fitValuationCore(tr,extraFn,useCatEB,EB_TAU,EB_MIN,ridge),preds=te.map(f.pred),acts=te.map((r)=>r.y);
 return{nTest:te.length,metrics:regMetrics(acts.map((y,i)=>y-preds[i]),acts,preds)};
}

function fitOddsPriors(tr,catM=5,chM=6){
 const base=tr.reduce((s,r)=>s+r.yTok,0)/Math.max(1,tr.length),catC=new Map(),chC=new Map(),lg=(p)=>Math.log(p/(1-p));
 for(const r of tr){const c=catC.get(r.cat)||[0,0];c[0]+=r.yTok;c[1]++;catC.set(r.cat,c);for(const ch of r.chains){const x=chC.get(ch)||[0,0];x[0]+=r.yTok;x[1]++;chC.set(ch,x);}}
 const catRate=(cat)=>{const[s,n]=catC.get(cat)||[0,0];return clamp((s+catM*base)/(n+catM),0.02,0.98);};
 const chainLogit=(chs)=>{if(!chs||!chs.length)return lg(clamp(base,0.02,0.98));let s0=0;for(const ch of chs){const[s,n]=chC.get(ch)||[0,0];s0+=lg(clamp((s+chM*base)/(n+chM),0.02,0.98));}return s0/chs.length;};
 return{base,catRate,catLogit:(c)=>lg(catRate(c)),chainLogit};
}

function fitPredictOdds(tr,te,featFn){
 const pr=fitOddsPriors(tr),beta=fitLogisticIRLS(tr.map((r)=>featFn(r,pr.catLogit(r.cat),pr.chainLogit(r.chains))),tr.map((r)=>r.yTok),2.0,24);
 return te.map((r)=>sigmoid(dot(featFn(r,pr.catLogit(r.cat),pr.chainLogit(r.chains)),beta)));
}

function evalOdds10Fold(rows,featFn){
 const K=10,probs=new Array(rows.length).fill(0.5);
 for(let f=0;f<K;f++){const tr=[],te=[],idx=[];for(let i=0;i<rows.length;i++)if(i%K===f){te.push(rows[i]);idx.push(i);}else tr.push(rows[i]);fitPredictOdds(tr,te,featFn).forEach((p,j)=>{probs[idx[j]]=p;});}
 return{probs,metrics:clsMetrics(rows.map((r)=>r.yTok),probs)};
}

function evalOddsWalkForward(rows,featFn,cutDate){
 const tr=rows.filter((r)=>!r.hasAge||r.listedAt<cutDate),te=rows.filter((r)=>r.hasAge&&r.listedAt>=cutDate);
 return{nTest:te.length,metrics:clsMetrics(te.map((r)=>r.yTok),fitPredictOdds(tr,te,featFn))};
}

function computeBootstrapRankRanges(cleanComps,preFeat,includeChains,B=100){
 let s=42>>>0;const rng=()=>{s=(s+0x6D2B79F5)>>>0;let t=Math.imul(s^(s>>>15),1|s);t=(t+Math.imul(t^(t>>>7),61|t))^t;return((t^(t>>>14))>>>0)/4294967296;};
 const hist=preFeat.map(()=>[]);
 for(let b=0;b<B;b++){
  const samp=[];for(let i=0;i<cleanComps.length;i++)samp.push(cleanComps[Math.floor(rng()*cleanComps.length)]);
  const bf=fitValuationFromComps(samp,includeChains,EB_TAU,EB_MIN);
  const sc=preFeat.map((f,idx)=>({idx,val:Math.exp(bf.alpha+bf.betaTvl*f.xTvl+bf.betaChains*f.logChains+(bf.catOffsets.get(f.cat)?.logAdj||0))*f.odds})).sort((a,b)=>b.val-a.val||a.idx-b.idx);
  for(let r=0;r<sc.length;r++)hist[sc[r].idx].push(r+1);
 }
 return hist.map((h)=>{h.sort((a,b)=>a-b);return[Math.round(quantile(h,0.1)),Math.round(quantile(h,0.9))];});
}

function selectExecutionChain(chains){
 const ch=(chains&&chains.length)?(PREF_CH.find((c)=>chains.includes(c))||chains.find((c)=>ULTRA_CH.has(c))||chains.find((c)=>c!=='Ethereum'&&c!=='Bitcoin')||chains[0]):'primary';
 if(ULTRA_CH.has(ch))return{chain:ch,tier:'ultra-low',setupGas:0.05,wkGas:0.02,claimGas:0.05,note:`<$0.05 on ${ch}`};
 if(ch==='Bitcoin')return{chain:'Bitcoin',tier:'btc',setupGas:3.5,wkGas:1.8,claimGas:3.5,note:'~$3.50 BTC fee'};
 if(ch==='Ethereum')return{chain:'Ethereum',tier:'l1',setupGas:14,wkGas:6,claimGas:6,note:'~$14 L1 gas'};
 return{chain:ch,tier:'l2',setupGas:0.45,wkGas:0.2,claimGas:0.5,note:`~$0.45 on ${ch}`};
}

const chainAsset=(ch)=>/^(Bitcoin|BSquared|RSK|CORE|Stacks)$/.test(ch)?'BTC':({Bittensor:'TAO',Solana:'USDC/SOL',Algorand:'USDC/ALGO',Tron:'USDT/TRX',Sui:'USDC/SUI',Aptos:'USDC/APT',TON:'USDT/TON',Ripple:'XRP/RLUSD',XRPL:'XRP/RLUSD',Stellar:'USDC/XLM'}[ch]||'USDC/ETH');
const fmtShortUsd=(n)=>n>=999_500_000?`$${(n/1e9).toFixed(2)}B`:n>=999_500?`$${(n/1e6).toFixed(1)}M`:`$${Math.round(n).toLocaleString('en-US')}`;

function computeFarmEconomics(p,capitalUsd=2500,airdropShare=0.10){
 const g=selectExecutionChain(p.chains),age=p.age_days,hold=age===null?45:age<120?75:age<300?60:age<600?45:30;
 const wks=Math.max(4,Math.round(hold/7)),cap=Math.max(100,Number(capitalUsd)||2500),wkG=g.tier==='l1'||g.tier==='btc'?g.wkGas*0.5:g.wkGas;
 const gasUsd=rN(g.setupGas*2+wkG*wks+g.claimGas,2),cat=(p.category||'').toLowerCase();
 const feeUsd=rN(cap*(cat.includes('prediction')?0.0025:/dex|liquidity/.test(cat)?0.002:/derivative|perp/.test(cat)?0.001:0.0005),2);
 const oppUsd=rN(cap*(/rwa|yield|curator|allocator|lend|basis|staking/.test(cat)?0.015:0.04)*(hold/365),2);
 const totalCostUsd=rN(gasUsd+feeUsd+oppUsd,2),totalHrs=rN((20+wks*6+15)/60,2),valUsd=p.eff_val??p.implied_value_usd,share=cap/Math.max(cap,p.tvl_usd);
 const grossEvUsd=rN(valUsd*airdropShare*share,2),netEvUsd=rN(grossEvUsd-totalCostUsd,2),netPerHr=rN(netEvUsd/Math.max(0.25,totalHrs),2);
 const beAirdropPct=valUsd*share>0?rN((totalCostUsd/(valUsd*share))*100,1):999,outflow=p.change_7d!==null&&p.change_7d<=-10;
 const[verdict,vCode]=p.sibling_token?['CHECK SIBLING','sibling']:outflow?['WAIT · OUTFLOW','wait']:(netEvUsd>=10&&netPerHr>=10)?['FARM','farm']:netEvUsd>0?['WATCH','watch']:['DILUTED','diluted'];
 return{chain:g.chain,tier:g.tier,gasNote:g.note,capital_usd:cap,airdrop_pct:Math.round(airdropShare*100),hold_days:hold,weeks:wks,pool_share_bps:rN(share*10000,4),gas_usd:gasUsd,fee_usd:feeUsd,opp_usd:oppUsd,total_cost_usd:totalCostUsd,total_hrs:totalHrs,gross_ev_usd:grossEvUsd,net_ev_usd:netEvUsd,net_per_hr:netPerHr,be_airdrop_pct:beAirdropPct,outflow,verdict,vCode,wkGas:wkG};
}

const CAT_TPL=[
 [/curator|allocator/,'Vault Deposit',(p,e,a,sh)=>`Deposit $${e.capital_usd} ${a} into ${p.name}'s deepest ${e.chain} vault (${sh} TVL).`,'fee','15m setup','Underlying bad debt & curator drag'],
 [/dex|liquidity/,'Core Liquidity',(p,e,_a,sh)=>`Seed $${e.capital_usd} in correlated pair on ${p.name} (${e.chain}, ${sh} TVL) + 2 swaps.`,'swap','20m setup','Impermanent loss; use correlated pairs'],
 [/lend|cdp|collateral/,'Supply & Borrow',(p,e,a,sh)=>`Supply $${e.capital_usd} ${a} on ${p.name} (${e.chain}, ${sh} TVL); <=25% LTV if boosted.`,'spread','15m setup','Keep health factor > 2.2'],
 [/derivative|perp|basis/,'Hedged Margin',(p,e)=>`Deposit $${e.capital_usd} margin on ${p.name} (${e.chain}); hold <=2x funding-neutral position.`,'fees','20m setup','Funding flips; cap leverage <=2x'],
 [/rwa/,'RWA Subscribe',(p,e,_a,sh)=>`Subscribe $${e.capital_usd} in ${p.name}'s ${e.chain} yield asset (${sh} TVL; KYC if gated).`,'gas','20m setup','T+1..T+5 settlement lag & KYC'],
 [/prediction/,'Maker Orders',(p,e)=>`Fund $${e.capital_usd} USDC on ${p.name} (${e.chain}); place 3–5 balanced limit orders.`,'spread','20m setup','Binary outcome risk; hedge markets'],
];

function buildStructuredFarmPlan(p,capitalUsd=2500,airdropShare=0.10){
 const e=computeFarmEconomics(p,capitalUsd,airdropShare),asset=chainAsset(e.chain),cat=(p.category||'').toLowerCase();
 const perm=e.chain==='Solana'?'SPL delegates':e.chain==='Algorand'?'ASA opt-ins':NON_EVM.has(e.chain)?`${e.chain} permissions`:'ERC-20 approvals';
 const sh=e.pool_share_bps<0.001?`${(e.pool_share_bps*1000).toFixed(2)} ppb`:`${e.pool_share_bps.toFixed(3)} bps`,mk=(phase,action,cost,time,risk)=>({phase,action,cost,time,risk});
 const s1=p.sibling_token?mk('Sibling Audit',`Check ${p.name} docs: live sibling ${p.sibling_token.name} (${p.sibling_token.symbol||p.sibling_token.slug}) trades; confirm new-token eligibility.`,'$0 gate','10m check','No new TGE if sibling absorbs points')
  :e.outflow?mk('Outflow Gate',`WAIT on $${e.capital_usd}: 7d TVL fell ${p.change_7d.toFixed(1)}% (<-10% rule); require 7 stable TVL days first.`,'$0 hold','10m check','Active TVL flight risks liquidity crunch')
  :mk('Fund Wallet',`Fund isolated ${e.chain} wallet with $${e.capital_usd} ${asset} + $${Math.max(5,Math.ceil(e.gas_usd*2))} gas; avoid sibling wallet links.`,e.gasNote,'10m setup','Sybil filters flag recycled clusters');
 const m=CAT_TPL.find(([re])=>re.test(cat));
 const s2=m?mk(m[1],m[2](p,e,asset,sh),m[3]==='gas'?`$${e.capital_usd} + ${e.gasNote}`:`$${e.capital_usd} + $${e.fee_usd.toFixed(2)} ${m[3]}`,m[4],m[5])
  :mk('Core Deposit',`Deposit $${e.capital_usd} ${asset} in ${p.name}'s ${e.chain} contract (${sh} of ${fmtShortUsd(p.tvl_usd)} TVL).`,`$${e.capital_usd} + ${e.gasNote}`,'15m setup','Smart-contract & withdrawal risk');
 const sg=e.net_ev_usd>=0?'+':'';
 return{econ:e,steps:[
  s1,s2,
  mk('Weekly Cadence',e.tier==='l1'||e.tier==='btc'?`Batch 1 ${p.name} tx biweekly off-peak UTC (top up $25 or harvest).`:`Run 1 organic weekly tx on ${p.name} (${e.chain}) for ${Math.min(8,e.weeks)} weeks.`,`~$${e.wkGas.toFixed(2)}/wk ($${e.gas_usd.toFixed(2)} gas)`,`${Math.min(8,e.weeks)}×6m (${e.total_hrs.toFixed(1)}h)`,'Single-tx wallets miss epoch tiers'),
  mk('Snapshot Hold',`Hold $${e.capital_usd} >=${e.hold_days}d (opp cost $${e.opp_usd.toFixed(2)}) with a -15% 7d TVL exit stop-loss.`,`$${e.opp_usd.toFixed(2)} opp cost`,`${e.hold_days}d hold`,'Early exit forfeits accrued points'),
  mk('EV & Claim Gate',`Pro-rata EV (${e.airdrop_pct}%) = $${e.gross_ev_usd.toFixed(2)} vs $${e.total_cost_usd.toFixed(2)} cost (${sg}$${e.net_ev_usd.toFixed(2)}, ${sg}$${e.net_per_hr.toFixed(1)}/h; BE ${e.be_airdrop_pct}%). Simulate claim.`,`$${e.total_cost_usd.toFixed(2)} total; ${e.verdict}`,'10m at TGE','Verify official claim contract first'),
  mk('Log & Revoke',`Log tx hashes, $${e.capital_usd} principal & $${e.gas_usd.toFixed(2)} gas; revoke unused ${perm} on ${e.chain}.`,`${e.gasNote} exit`,'10m unwind',`Residual ${perm} expose dormant wallets`),
 ]};
}

function rescoreRows(rows,fit,sb){
 const isDef=Math.abs(sb.beta-fit.tvl_elasticity)<1e-4&&Math.abs(sb.tau-fit.eb_tau)<1e-4&&Math.abs(sb.growthTilt)<1e-4&&Math.abs(sb.ageTilt)<1e-4;
 const out=rows.map((r)=>{
  let condVal=r.cond_value_usd,val=r.implied_value_usd,lo=r.low_80_usd,hi=r.high_80_usd;
  if(!isDef){
   const bLog=fit.intercept_at_100m+sb.beta*Math.log(Math.max(1,r.tvl_usd)/1e8),chLog=fit.chains_kept?fit.chains_slope*Math.log(Math.max(1,r.chains.length)):0;
   const ci=fit.category_offsets[r.category],cLog=ci&&ci.n>=fit.eb_min_comps?(ci.log_adj*((ci.n+fit.eb_tau)/ci.n))*(ci.n/(ci.n+sb.tau)):0;
   const logC=bLog+chLog+cLog+sb.growthTilt*(clamp(r.change_7d||0,-60,120)/100)+(r.age_days!==null?sb.ageTilt*Math.log(Math.max(14,r.age_days)/365):0);
   condVal=Math.max(1,Math.round(Math.exp(logC)));val=Math.max(1,Math.round(condVal*r.peer_odds));
   lo=Math.max(1,Math.round(Math.exp(logC+fit.conformal_q10_log)*r.peer_odds));hi=Math.max(val,Math.round(Math.exp(logC+fit.conformal_q90_log)*r.peer_odds));
  }
  const x={...r,eff_cond:condVal,eff_val:val,eff_low:lo,eff_high:hi};x.econ=computeFarmEconomics(x,sb.capital,sb.airdropPct/100);return x;
 });
 if(isDef)out.forEach((r)=>{r.eff_rank=r.rank;});else{out.sort((a,b)=>b.eff_val-a.eff_val||a.slug.localeCompare(b.slug));out.forEach((r,i)=>{r.eff_rank=i+1;});}
 return out;
}

const api={EB_TAU,EB_MIN,SEEDS,clamp,rN,dot,sigmoid,quantile,ageDays,isPreToken,exclusionReason,isExcludedStructure,placeboNoise,huberLocation,fitHuberIRLS,fitLogisticIRLS,regMetrics,clsMetrics,detectSiblingTokens,fitValuationFromComps,runValuationLOOCV,runValuationWalkForward,fitOddsPriors,evalOdds10Fold,evalOddsWalkForward,computeBootstrapRankRanges,selectExecutionChain,computeFarmEconomics,buildStructuredFarmPlan,rescoreRows};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
if(typeof globalThis!=='undefined')globalThis.RADAR_MODEL=api;
})();
