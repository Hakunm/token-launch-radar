// Token Launch Radar v6 — Shared Econometric, Double-CV, Placebo, Bootstrap & Reconciled Farm Engine.
(function defineRadarModel(){
const DAY_MS=864e5,EB_TAU=14,EB_MIN=2,HUBER_D=1,ODDS_RIDGE=6,OUTFLOW_GATE=-15,SEEDS=[101,202,303,404,505];
const VER_RE=/\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/,WRAP_RE=/\b(wrapped|staked|staking|restaked|restaking)\b/i;
const CEX_RE=/^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const EX_CATS=new Set(['Bridge','Canonical Bridge','Cross Chain Bridge','Liquid Staking','Liquid Restaking','Restaked BTC','CEX','Stablecoin Wrapper']);
const STEM_STOP=new Set('protocol finance network defi dao swap dex exchange capital markets labs chain vault vaults pool pools yield credit liquid staking bridge perps spot prime core lending asset management fund usd usdc eth btc sol the open onchain global digital crypto money cash pay trade trading pro v2 v3 v4 bit one app web hub net'.split(' '));
const PREF_CH='Arbitrum|Base|Optimism|Solana|Hyperliquid L1|Hyperliquid|Polygon|Binance|BSC|Sui|Aptos|Avalanche|Linea|Scroll|Sonic|Berachain|Mantle|zkSync Era|ZKSync Era'.split('|');
const ULTRA_CH=new Set('Solana|Sui|Aptos|Hyperliquid|Hyperliquid L1|TON|Tron|Sei|Near|Starknet|Stellar|Cardano|Algorand|XRPL|Ripple|Movement|Plasma|Bittensor|Noble|Qubic'.split('|'));
const NON_EVM=new Set('Solana|Sui|Aptos|TON|Tron|Near|Starknet|Stellar|Cardano|Algorand|XRPL|Ripple|Bitcoin|Movement|Bittensor|Noble|Stacks|Qubic'.split('|'));

const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),rN=(v,d=4)=>Math.round(v*10**d)/10**d,sum=(a)=>a.reduce((s,v)=>s+v,0);
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),sigmoid=(z)=>1/(1+Math.exp(-clamp(z,-30,30))),sortN=(a)=>[...a].sort((x,y)=>x-y),zeros=(k)=>Array.from({length:k},()=>new Array(k).fill(0)),f2=(v)=>v.toFixed(2);
const isPreToken=(p)=>p.mcap_usd===null&&p.gecko_id===null&&p.symbol===null;
const exclusionReason=(p)=>(p.category!==null&&EX_CATS.has(p.category))?`Category: ${p.category}`:CEX_RE.test(p.name)?'Exchange-branded':WRAP_RE.test(p.name)?'Wrapped/staked derivative':VER_RE.test(p.name)?'Versioned pool':null;
const isExcludedStructure=(p)=>exclusionReason(p)!==null;
const ageDays=(asOf,d)=>{if(!d)return null;const a=Date.parse(`${asOf}T00:00:00Z`),b=Date.parse(`${d}T00:00:00Z`);return Number.isFinite(a)&&Number.isFinite(b)?Math.max(0,Math.floor((a-b)/DAY_MS)):null;};
const quantile=(s,p)=>{if(!s.length)return 0;const i=clamp(p,0,1)*(s.length-1),lo=Math.floor(i),hi=Math.ceil(i);return lo===hi?s[lo]:s[lo]+(s[hi]-s[lo])*(i-lo);};
const groupBySym=(ps)=>{const m=new Map();for(const p of ps)if(p.symbol){const a=m.get(p.symbol)||[];a.push(p);m.set(p.symbol,a);}return m;};

/** Deterministic FNV-1a placebo noise in [-1, 1] for 5-seed negative controls. */
function placeboNoise(k,sd){let h=(2166136261^sd)>>>0;for(let i=0;i<k.length;i++)h=Math.imul(h^k.charCodeAt(i),16777619)>>>0;return(h/4294967295-.5)*2;}

/** Robust Huber M-estimator of location scaled by MAD. */
function huberLocation(vs,d=HUBER_D){
 if(!vs.length)return 0;
 let mu=quantile(sortN(vs),.5),th=d*Math.max(.3,quantile(sortN(vs.map((v)=>Math.abs(v-mu))),.5)*1.4826);
 for(let t=0;t<18;t++){let sw=0,sx=0;for(const v of vs){const a=Math.abs(v-mu),w=a<=th?1:th/a;sw+=w;sx+=w*v;}if(sw>0)mu=sx/sw;}
 return mu;
}

function solveLinear(A,b){
 const k=b.length,g=A.map((r,i)=>[...r,b[i]]);
 for(let c=0;c<k;c++){
  let p=c;for(let r=c+1;r<k;r++)if(Math.abs(g[r][c])>Math.abs(g[p][c]))p=r;
  [g[c],g[p]]=[g[p],g[c]];const d=Math.abs(g[c][c])<1e-12?1e-12:g[c][c];
  for(let j=c;j<=k;j++)g[c][j]/=d;
  for(let r=0;r<k;r++)if(r!==c){const f=g[r][c];for(let j=c;j<=k;j++)g[r][j]-=f*g[c][j];}
 }
 return g.map((r)=>r[k]);
}

function symRidge(A,b,rd,bt){for(let j=0;j<b.length;j++){for(let m=0;m<j;m++)A[j][m]=A[m][j];if(j>0){A[j][j]+=rd;if(bt)b[j]-=rd*bt[j];}}return solveLinear(A,b);}
function fitWeightedRidge(X,y,w,rd=1e-4){const k=X[0].length,A=zeros(k),b=new Array(k).fill(0);for(let i=0;i<X.length;i++)for(let j=0;j<k;j++){b[j]+=w[i]*X[i][j]*y[i];for(let m=j;m<k;m++)A[j][m]+=w[i]*X[i][j]*X[i][m];}return symRidge(A,b,rd);}

/** Huber-IRLS regression with MAD scale (delta=1.0) and L2 slope ridge. */
function fitHuberIRLS(X,y,d=HUBER_D,rd=1e-4,it=28){
 const w=new Array(y.length).fill(1);let b=fitWeightedRidge(X,y,w,rd);
 for(let t=0;t<it;t++){const rs=y.map((yi,i)=>yi-dot(X[i],b)),th=d*Math.max(.25,quantile(sortN(rs.map(Math.abs)),.5)*1.4826);rs.forEach((r,i)=>{const a=Math.abs(r);w[i]=a<=th?1:th/a;});b=fitWeightedRidge(X,y,w,rd);}
 return{beta:b,residuals:y.map((yi,i)=>yi-dot(X[i],b))};
}

/** L2-regularized Logistic Regression via Newton-Raphson IRLS. */
function fitLogisticIRLS(X,y,rd=ODDS_RIDGE,it=30){
 const k=X[0].length,b=new Array(k).fill(0);
 for(let t=0;t<it;t++){
  const H=zeros(k),g=new Array(k).fill(0);
  for(let i=0;i<y.length;i++){const p=sigmoid(dot(X[i],b)),w=Math.max(1e-6,p*(1-p)),df=y[i]-p;for(let j=0;j<k;j++){g[j]+=df*X[i][j];for(let m=j;m<k;m++)H[j][m]+=w*X[i][j]*X[i][m];}}
  const st=symRidge(H,g,rd,b);for(let j=0;j<k;j++)b[j]+=st[j];if(Math.max(...st.map(Math.abs))<1e-7)break;
 }
 return b;
}

function regMetrics(er,ac,pr){
 const ab=sortN(er.map(Math.abs)),n=Math.max(1,ab.length),mae=sum(ab)/n,md=quantile(ab,.5);let r2=0,rho=0;
 if(ac&&pr&&ac.length>1){
  const m=sum(ac)/ac.length,st=sum(ac.map((v)=>(v-m)**2));r2=rN(st>0?1-sum(er.map((v)=>v*v))/st:0,3);
  const rk=(a)=>{const r=[];a.map((v,i)=>[v,i]).sort((x,y)=>x[0]-y[0]).forEach((p,i)=>{r[p[1]]=i+1;});return r;},ra=rk(ac),rb=rk(pr),rm=(ac.length+1)/2;
  let nm=0,da=0,db=0;for(let i=0;i<ac.length;i++){nm+=(ra[i]-rm)*(rb[i]-rm);da+=(ra[i]-rm)**2;db+=(rb[i]-rm)**2;}rho=rN(nm/Math.sqrt(da*db||1),3);
 }
 return{mae:rN(mae,4),medae:rN(md,4),multMed:rN(Math.exp(md),2),r2,rho};
}

function clsMetrics(y,ps){
 let br=0,ll=0,co=0,pa=0;
 for(let i=0;i<y.length;i++){const yi=y[i],p=clamp(ps[i],1e-6,1-1e-6);br+=(yi-p)**2;ll-=yi*Math.log(p)+(1-yi)*Math.log(1-p);if(yi===1)for(let j=0;j<y.length;j++)if(y[j]===0){pa++;co+=ps[i]>ps[j]?1:ps[i]===ps[j]?.5:0;}}
 const n=Math.max(1,y.length);return{brier:rN(br/n,4),logLoss:rN(ll/n,4),auc:rN(pa?co/pa:.5,4)};
}

function detectSiblingTokens(ps){
 const lv=new Map(),ht=new Map();
 for(const p of ps){if(isPreToken(p))continue;const st=p.slug.split('-')[0]||'';if(st.length<3||STEM_STOP.has(st))continue;const pr=lv.get(st);if(!pr||(p.mcap_usd||0)>(pr.mcap_usd||0))lv.set(st,p);}
 for(const p of ps){if(!isPreToken(p))continue;const m=lv.get(p.slug.split('-')[0]||'');if(m&&m.slug!==p.slug)ht.set(p.slug,{slug:m.slug,name:m.name,symbol:m.symbol,mcap_usd:m.mcap_usd});}
 return ht;
}

/** Symbol-aggregated clean live comps (pairs token MCap with full multi-product TVL). */
function buildCleanComps(ps,asOf){
 const byS=groupBySym(ps);
 return ps.filter((p)=>!isPreToken(p)&&(p.mcap_usd??0)>0&&p.tvl_usd>0&&!isExcludedStructure(p)).map((p)=>{
  const age=ageDays(asOf,p.listed_at),sr=p.symbol?(byS.get(p.symbol)||[p]):[p],aggTvl=sum(sr.map((x)=>x.tvl_usd)),cs=new Set(sr.flatMap((x)=>x.chains));
  return{p,slug:p.slug,cat:p.category||'Other',listedAt:p.listed_at||'2020-01-01',hasAge:age!==null?1:0,aggTvl,aggChainsN:cs.size,nSub:sr.length,xTvl:Math.log(aggTvl/1e8),y:Math.log(p.mcap_usd),g7:p.change_7d===null?0:Math.asinh(p.change_7d/8),ageYrs:Math.min(5.5,(age!==null?age:1600)/365),logChains:Math.log(Math.max(1,cs.size)),age};
 });
}

/** Entity-resolved Peer-Odds universe: 1 flagship per live symbol + 195 clean pre-token. */
function buildEntityOddsSet(ps,wl,asOf){
 const cl=ps.filter((p)=>wl.has(p.slug)||!isExcludedStructure(p)),ex=ps.filter((p)=>!wl.has(p.slug)&&isExcludedStructure(p)),gr=groupBySym(cl.filter((p)=>!isPreToken(p))),sn=new Set(),entityRows=[];
 const mk=(slug,cat,chains,yTok,ld,tvl,g7)=>{const a=ageDays(asOf,ld),ay=Math.min(5.5,(a!==null?a:1600)/365);return{slug,cat,chains,yTok,listedAt:ld||'2020-01-01',hasAge:a!==null?1:0,ageYrs:ay,ageHinge:Math.max(0,ay-1.5),xTvl:Math.log(Math.max(1,tvl)/5e7),g7asinh:g7===null?0:Math.asinh(g7/8),logChains:Math.log(Math.max(1,chains.length))};};
 for(const p of cl){
  if(!isPreToken(p)&&p.symbol){
   if(sn.has(p.symbol))continue;sn.add(p.symbol);
   const g=gr.get(p.symbol),rp=[...g].sort((a,b)=>b.tvl_usd-a.tvl_usd||a.slug.localeCompare(b.slug))[0],ld=g.some((x)=>x.listed_at===null)?null:(g.map((x)=>x.listed_at).filter(Boolean).sort()[0]||null);
   const gR=g.filter((x)=>x.change_7d!==null),g7=gR.length?sum(gR.map((x)=>x.change_7d*x.tvl_usd))/sum(gR.map((x)=>x.tvl_usd)):null;
   entityRows.push(mk(rp.slug,rp.category||'Other',[...new Set(g.flatMap((x)=>x.chains))],1,ld,sum(g.map((x)=>x.tvl_usd)),g7));
  }else entityRows.push(mk(p.slug,p.category||'Other',p.chains,isPreToken(p)?0:1,p.listed_at,p.tvl_usd,p.change_7d));
 }
 entityRows.sort((a,b)=>a.slug.localeCompare(b.slug));
 return{entityRows,exclOdds:ex.map((p)=>({slug:p.slug,cat:p.category||'Other',chains:p.chains,yTok:isPreToken(p)?0:1,listedAt:p.listed_at||'2020-01-01',hasAge:ageDays(asOf,p.listed_at)!==null?1:0}))};
}

function fitValuationCore(tr,exF,eb,tau=EB_TAU,minC=EB_MIN,rd=2){
 const rX=(r)=>(exF?[1,r.xTvl,...exF(r)]:[1,r.xTvl]),X=tr.map(rX),y=tr.map((r)=>r.y),{beta}=fitHuberIRLS(X,y,HUBER_D,exF?rd:1e-4,28),cR=new Map(),catOffsets=new Map();
 if(eb){tr.forEach((r,j)=>{const a=cR.get(r.cat)||[];a.push(y[j]-dot(X[j],beta));cR.set(r.cat,a);});for(const[c,a]of cR.entries())catOffsets.set(c,{n:a.length,logAdj:a.length>=minC?(a.length/(a.length+tau))*huberLocation(a,HUBER_D):0});}
 return{beta,catOffsets,pred:(te)=>dot(rX(te),beta)+(eb?(catOffsets.get(te.cat)?.logAdj||0):0)};
}

/** Fits Huber power-law + multi-chain slope + EB category offsets (Node + Browser refit). */
function fitValuationFromComps(tr,incCh,tau=EB_TAU,minC=EB_MIN){const f=fitValuationCore(tr,incCh?(r)=>[r.logChains]:null,true,tau,minC,2);return{alpha:f.beta[0],betaTvl:f.beta[1],betaChains:incCh?f.beta[2]:0,catOffsets:f.catOffsets};}

/** Strict Leave-One-Out CV + nested 80% conformal coverage (Node + Browser self-check). */
function runValuationLOOCV(cs,exF,eb,rd=2){
 const ps=cs.map((c,i)=>fitValuationCore(cs.filter((_,j)=>j!==i),exF,eb,EB_TAU,EB_MIN,rd).pred(c)),ac=cs.map((c)=>c.y),er=ac.map((y,i)=>y-ps[i]);
 const cv=er.filter((e,i)=>{const o=sortN(er.filter((_,j)=>j!==i));return e>=quantile(o,.1)&&e<=quantile(o,.9);}).length;
 return{errors:er,preds:ps,metrics:regMetrics(er,ac,ps),cov80:rN((cv/Math.max(1,er.length))*100,1)};
}

/** Strict temporal walk-forward validation for Conditional MCap valuation. */
function runValuationWalkForward(cs,exF,eb,cut,rd=2){
 const tr=cs.filter((r)=>!r.hasAge||r.listedAt<cut),te=cs.filter((r)=>r.hasAge&&r.listedAt>=cut),ps=te.map(fitValuationCore(tr,exF,eb,EB_TAU,EB_MIN,rd).pred),ac=te.map((r)=>r.y);
 return{nTest:te.length,metrics:regMetrics(ac.map((y,i)=>y-ps[i]),ac,ps)};
}

/** Leak-free Empirical-Bayes odds priors with Leave-One-Out encoding inside training folds. */
function fitOddsPriorsLOO(trC,trE,cM=5,hM=6){
 const tA=[...trC,...trE],N=trC.length,sY=sum(trC.map((r)=>r.yTok)),Nc=tA.length,sYc=sum(tA.map((r)=>r.yTok)),lg=(p)=>Math.log(p/(1-p)),cC=new Map(),hC=new Map();
 for(const r of trC){const c=cC.get(r.cat)||[0,0];c[0]+=r.yTok;c[1]++;cC.set(r.cat,c);}
 for(const r of tA)for(const ch of r.chains){const x=hC.get(ch)||[0,0];x[0]+=r.yTok;x[1]++;hC.set(ch,x);}
 const rt=(m,k,p,s,sn,tY,tN)=>{const[a,n]=m.get(k)||[0,0];return clamp(((a-s)+p*((tY-s)/Math.max(1,tN-sn)))/(Math.max(0,n-sn)+p),.02,.98);};
 return{catRate:(c)=>rt(cC,c,cM,0,0,sY,N),catLogit:(r,t)=>lg(rt(cC,r.cat,cM,t?r.yTok:0,t?1:0,sY,N)),chLogit:(r,t)=>!r.chains.length?lg(sYc/Math.max(1,Nc)):sum(r.chains.map((c)=>lg(rt(hC,c,hM,t?r.yTok:0,t?1:0,sYc,Nc))))/r.chains.length,chDepth:(r,t)=>!r.chains.length?0:sum(r.chains.map((c)=>Math.log(1+Math.max(0,(hC.get(c)?.[1]||0)-(t?1:0)))))/r.chains.length};
}

/** Peer-Odds features: Category EB, Age + >1.5y Hinge, 7d Growth, log TVL, Chain EB & Depth. */
const oddsFeatures=(r,pr,t)=>[1,pr.catLogit(r,t),r.ageYrs,r.ageHinge,r.g7asinh,r.xTvl,pr.chLogit(r,t),pr.chDepth(r,t)];

/** Fits L2-standardized logistic regression inside each fold (zero target/scale leakage). */
function fitOddsModel(trC,trE,fF,rd=ODDS_RIDGE){
 const pr=fitOddsPriorsLOO(trC,trE),X=trC.map((r)=>fF(r,pr,true)),k=X[0].length,mu=new Array(k).fill(0),sd=new Array(k).fill(1);
 for(let j=1;j<k;j++){mu[j]=sum(X.map((x)=>x[j]))/Math.max(1,X.length);sd[j]=Math.sqrt(sum(X.map((x)=>(x[j]-mu[j])**2))/Math.max(1,X.length))||1;}
 const nm=(row)=>row.map((v,j)=>(j===0?1:(v-mu[j])/sd[j])),beta=fitLogisticIRLS(X.map(nm),trC.map((r)=>r.yTok),rd,30);
 return{pr,beta,predictRow:(r)=>{const parts=nm(fF(r,pr,false)).map((v,j)=>beta[j]*v);return{prob:sigmoid(sum(parts)),parts};}};
}

function evalOdds10Fold(rows,ex,fF,rd=ODDS_RIDGE){
 const ps=new Array(rows.length).fill(.5);
 for(let f=0;f<10;f++){const tr=[],te=[],ix=[];rows.forEach((r,i)=>(i%10===f?(te.push(r),ix.push(i)):tr.push(r)));const fit=fitOddsModel(tr,ex,fF,rd);te.forEach((r,j)=>{ps[ix[j]]=fit.predictRow(r).prob;});}
 return{probs:ps,metrics:clsMetrics(rows.map((r)=>r.yTok),ps)};
}

function evalOddsWalkForward(rows,ex,fF,cut,rd=ODDS_RIDGE){
 const tr=rows.filter((r)=>!r.hasAge||r.listedAt<cut),te=rows.filter((r)=>r.hasAge&&r.listedAt>=cut),fit=fitOddsModel(tr,ex.filter((r)=>!r.hasAge||r.listedAt<cut),fF,rd),ps=te.map((r)=>fit.predictRow(r).prob);
 return{nTest:te.length,probs:ps,metrics:clsMetrics(te.map((r)=>r.yTok),ps)};
}

function buildOddsCurveData(y,ps){
 const pr=y.map((yi,i)=>({y:yi,p:ps[i]})).sort((a,b)=>b.p-a.p),po=Math.max(1,sum(y)),ng=Math.max(1,y.length-po),roc=[[0,0]],st=Math.max(1,Math.floor(pr.length/26));
 let tp=0,fp=0;pr.forEach((o,i)=>{if(o.y===1)tp++;else fp++;if((i+1)%st===0||i===pr.length-1)roc.push([rN(fp/ng,3),rN(tp/po,3)]);});
 const a=[...pr].reverse(),bins=Array.from({length:5},(_,b)=>{const s=a.slice(Math.floor((b*a.length)/5),Math.floor(((b+1)*a.length)/5));return{n:s.length,pred:rN(sum(s.map((x)=>x.p))/s.length,3),actual:rN(sum(s.map((x)=>x.y))/s.length,3)};});
 return{roc,bins};
}

/** 100-draw deterministic Mulberry32 bootstrap for 10th-90th percentile rank intervals. */
function computeBootstrapRankRanges(cs,pf,incCh,B=100){
 let s=42>>>0;const rng=()=>{s=(s+0x6D2B79F5)>>>0;let t=Math.imul(s^(s>>>15),1|s);t=(t+Math.imul(t^(t>>>7),61|t))^t;return((t^(t>>>14))>>>0)/4294967296;},h=pf.map(()=>[]);
 for(let b=0;b<B;b++){
  const sp=Array.from({length:cs.length},()=>cs[Math.floor(rng()*cs.length)]),bf=fitValuationFromComps(sp,incCh,EB_TAU,EB_MIN);
  pf.map((f,i)=>({i,v:Math.exp(bf.alpha+bf.betaTvl*f.xTvl+bf.betaChains*f.logChains+(bf.catOffsets.get(f.cat)?.logAdj||0))*f.odds})).sort((a,b)=>b.v-a.v||a.i-b.i).forEach((x,r)=>h[x.i].push(r+1));
 }
 return h.map((a)=>{a.sort((x,y)=>x-y);return[Math.round(quantile(a,.1)),Math.round(quantile(a,.9))];});
}

function selectExecutionChain(chs){
 const ch=chs?.length?(PREF_CH.find((c)=>chs.includes(c))||chs.find((c)=>ULTRA_CH.has(c))||chs.find((c)=>c!=='Ethereum'&&c!=='Bitcoin')||chs[0]):'primary';
 const[tier,setupGas,wkGas,claimGas,note]=ULTRA_CH.has(ch)?['ultra-low',.05,.02,.05,`<$0.05 ${ch}`]:ch==='Bitcoin'?['btc',3.5,1.8,3.5,'~$3.50 BTC']:ch==='Ethereum'?['l1',14,6,6,'~$14 L1']:['l2',.45,.2,.5,`~$0.45 ${ch}`];
 return{chain:ch,tier,setupGas,wkGas,claimGas,exitGas:setupGas,note};
}

const chAsset=(c)=>/^(Bitcoin|BSquared|RSK|CORE|Stacks)$/.test(c)?'BTC':({Bittensor:'TAO',Solana:'USDC/SOL',Algorand:'USDC/ALGO',Tron:'USDT/TRX',Sui:'USDC/SUI',Aptos:'USDC/APT',TON:'USDT/TON',Ripple:'XRP/RLUSD',XRPL:'XRP/RLUSD',Stellar:'USDC/XLM'}[c]||'USDC/ETH');
const fUsd=(n)=>n>=9995e5?`$${f2(n/1e9)}B`:n>=9995e2?`$${(n/1e6).toFixed(1)}M`:`$${Math.round(n).toLocaleString('en-US')}`;
const CAT_TPL=[[/curator|allocator/,'Vault Deposit','Deposit in deepest curated vault','fee',15,'Underlying bad debt & curator fee drag'],[/dex|liquidity/,'Core Liquidity','Seed correlated LP + 2 organic swaps','swap',20,'Impermanent loss; prefer correlated pairs'],[/lend|cdp|collateral/,'Supply & Borrow','Supply collateral (<=25% LTV opt)','spread',15,'Keep health factor > 2.2 on borrows'],[/derivative|perp|basis|otc/,'Hedged Margin','Post margin; <=2x funding-neutral','fees',20,'Funding flips; cap leverage <=2x'],[/rwa|stablecoin/,'RWA Subscribe','Subscribe yield asset (KYC if gated)','fee',20,'T+1..T+5 settlement lag & KYC gate'],[/prediction/,'Maker Orders','Place 3-5 balanced limit orders','spread',20,'Binary outcome risk; hedge markets'],[/yield|farm/,'Epoch Stake','Stake principal in non-leveraged pool','fee',15,'Vault strategy & withdrawal lockup risk'],[/payment|chain|card/,'Organic Routing','Bridge & route recurring chain txs','fee',15,'Channel liquidity & bridge fee drag']];

/** Penny- and minute-reconciled pro-rata farm economics with -15% outflow gate. */
function computeFarmEconomics(p,capUsd=2500,air=.1){
 const g=selectExecutionChain(p.chains),a=p.age_days,hold=a===null?45:a<120?75:a<300?60:a<600?45:30,weeks=Math.max(4,Math.round(hold/7)),slow=g.tier==='l1'||g.tier==='btc',nTx=slow?Math.max(2,Math.round(weeks/2)):Math.min(8,weeks);
 const cap=Math.max(100,Number(capUsd)||2500),cat=(p.category||'').toLowerCase(),tpl=CAT_TPL.find(([re])=>re.test(cat)),cadGas=rN(nTx*g.wkGas,2),gas_usd=rN(g.setupGas*2+cadGas+g.claimGas+g.exitGas,2);
 const fee_usd=rN(cap*(cat.includes('prediction')?.0025:/dex|liquidity/.test(cat)?.002:/derivative|perp/.test(cat)?.001:.0005),2),opp_usd=rN(cap*(/rwa|yield|curator|allocator|lend|basis|staking|stablecoin/.test(cat)?.015:.04)*(hold/365),2);
 const total_cost_usd=rN(gas_usd+fee_usd+opp_usd,2),cadMin=nTx*6,total_min=30+(tpl?tpl[4]:15)+cadMin,total_hrs=rN(total_min/60,2),val=p.eff_val??p.implied_value_usd,sh=cap/Math.max(cap,p.tvl_usd);
 const gross_ev_usd=rN(val*air*sh,2),net_ev_usd=rN(gross_ev_usd-total_cost_usd,2),net_per_hr=rN(net_ev_usd/Math.max(.25,total_hrs),2);
 const be_airdrop_pct=val*sh>0?rN((total_cost_usd/(val*sh))*100,1):999,outflow=p.change_7d!==null&&p.change_7d<=OUTFLOW_GATE;
 const[verdict,vCode]=p.sibling_token?['CHECK SIBLING','sibling']:outflow?['WAIT · OUTFLOW','wait']:(net_ev_usd>=10&&net_per_hr>=10)?['FARM','farm']:net_ev_usd>0?['WATCH','watch']:['DILUTED','diluted'];
 return{...g,cadGas,nTx,slow,cadMin,total_min,capital_usd:cap,airdrop_pct:Math.round(air*100),hold_days:hold,weeks,pool_share_bps:rN(sh*1e4,4),gas_usd,fee_usd,opp_usd,total_cost_usd,total_hrs,gross_ev_usd,net_ev_usd,net_per_hr,be_airdrop_pct,outflow,verdict,vCode};
}

/** 6 concrete steps whose costs & active times sum exactly to total_cost_usd & total_hrs. */
function buildStructuredFarmPlan(p,capUsd=2500,air=.1){
 const e=computeFarmEconomics(p,capUsd,air),as=chAsset(e.chain),cat=(p.category||'').toLowerCase(),C=`$${e.capital_usd}`,pm=e.chain==='Solana'?'SPL delegates':e.chain==='Algorand'?'ASA opt-ins':NON_EVM.has(e.chain)?`${e.chain} perms`:'ERC-20 approvals',sh=e.pool_share_bps<.001?`${f2(e.pool_share_bps*1e3)} ppb`:`${e.pool_share_bps.toFixed(3)} bps`,sg=e.net_ev_usd>=0?'+':'',mk=(phase,brief,action,cost,time,risk)=>({phase,brief,action,cost,time,risk});
 const s1=p.sibling_token?mk('Sibling Audit',`Verify vs ${p.sibling_token.symbol||'sib'}`,`Verify ${p.name}: live sibling ${p.sibling_token.name} (${p.sibling_token.symbol||p.sibling_token.slug}) trades; confirm new TGE.`,`$0 (+$${f2(e.setupGas)})`,'10m','Sibling may absorb points')
  :e.outflow?mk('Outflow Gate',`Hold (${p.change_7d.toFixed(1)}% flight)`,`WAIT on ${C}: 7d TVL fell ${p.change_7d.toFixed(1)}% (<=${OUTFLOW_GATE}% rule); require 7 stable days.`,`$0 (+$${f2(e.setupGas)})`,'10m','Active TVL flight risk')
  :mk('Fund Wallet',`Isolated ${e.chain} (${C})`,`Fund isolated ${e.chain} wallet with ${C} ${as} + $${Math.max(5,Math.ceil(e.gas_usd*2))} gas.`,`$${f2(e.setupGas)} gas`,'10m','Sybil filters flag clusters');
 const m=CAT_TPL.find(([re])=>re.test(cat)),s2C=f2(rN(e.setupGas+e.fee_usd,2)),loc=`on ${p.name} (${e.chain}, ${C} ${as}, ${sh} of ${fUsd(p.tvl_usd)} TVL).`;
 const s2=m?mk(m[1],m[2],`${m[2]} ${loc}`,`$${s2C} ${m[3]}`,`${m[4]}m`,m[5]):mk('Core Deposit',`Deposit ${C} ${as}`,`Deposit ${C} ${as} ${loc}`,`$${s2C} dep`,'15m','Smart-contract risk');
 return{econ:e,steps:[s1,s2,
  mk('Epoch Cadence',e.slow?`${e.nTx} biweekly txs`:`1 tx/wk × ${e.nTx} wks`,e.slow?`Batch ${e.nTx} organic ${p.name} txs biweekly off-peak UTC.`:`Run 1 weekly tx on ${p.name} (${e.chain}) for ${e.nTx} weeks.`,`$${f2(e.cadGas)} (${e.nTx}×$${f2(e.wkGas)})`,`${e.cadMin}m`,'Single-tx misses epochs'),
  mk('Snapshot Hold',`Hold >=${e.hold_days}d (-15% stop)`,`Hold ${C} >=${e.hold_days}d (opp $${f2(e.opp_usd)}) with -15% 7d TVL stop-loss.`,`$${f2(e.opp_usd)} opp`,`${e.hold_days}d`,'Early exit forfeits points'),
  mk('EV & Claim Gate',`Net ${sg}$${e.net_ev_usd.toFixed(1)} (BE ${e.be_airdrop_pct}%)`,`EV (${e.airdrop_pct}%) = $${f2(e.gross_ev_usd)} vs $${f2(e.total_cost_usd)} (${sg}$${f2(e.net_ev_usd)}, ${sg}$${e.net_per_hr.toFixed(1)}/h).`,`$${f2(e.claimGas)} claim`,'10m','Simulate claim on official site'),
  mk('Log & Revoke',`Log txs; revoke ${pm}`,`Log hashes, ${C} & $${f2(e.gas_usd)} gas; revoke unused ${pm}.`,`$${f2(e.exitGas)} exit`,'10m',`Unused ${pm} expose wallets`),
 ]};
}

function rescoreRows(rows,ft,sb,lC){
 const df=Math.abs(sb.beta-ft.tvl_elasticity)<1e-4&&Math.abs(sb.tau-ft.eb_tau)<1e-4&&Math.abs(sb.growthTilt)<1e-4&&Math.abs(sb.ageTilt)<1e-4,rf=(!df&&lC)?fitValuationFromComps(lC,ft.chains_kept,sb.tau,ft.eb_min_comps):null;
 const out=rows.map((r)=>{
  let c=r.cond_value_usd,v=r.implied_value_usd,lo=r.low_80_usd,hi=r.high_80_usd;
  if(!df){const lg=(rf?rf.alpha:ft.intercept_at_100m)+sb.beta*Math.log(Math.max(1,r.tvl_usd)/1e8)+(ft.chains_kept?(rf?rf.betaChains:ft.chains_slope)*Math.log(Math.max(1,r.chains.length)):0)+(rf?(rf.catOffsets.get(r.category)?.logAdj||0):0)+sb.growthTilt*(clamp(r.change_7d||0,-60,120)/100)+(r.age_days!==null?sb.ageTilt*Math.log(Math.max(14,r.age_days)/365):0);c=Math.max(1,Math.round(Math.exp(lg)));v=Math.max(1,Math.round(c*r.peer_odds));lo=Math.max(1,Math.round(Math.exp(lg+ft.conformal_q10_log)*r.peer_odds));hi=Math.max(v,Math.round(Math.exp(lg+ft.conformal_q90_log)*r.peer_odds));}
  const x={...r,eff_cond:c,eff_val:v,eff_low:lo,eff_high:hi};x.econ=computeFarmEconomics(x,sb.capital,sb.airdropPct/100);return x;
 });
 if(df)out.forEach((r)=>{r.eff_rank=r.rank;});else out.sort((a,b)=>b.eff_val-a.eff_val||a.slug.localeCompare(b.slug)).forEach((r,i)=>{r.eff_rank=i+1;});
 return out;
}

const api={EB_TAU,EB_MIN,HUBER_D,ODDS_RIDGE,OUTFLOW_GATE,SEEDS,clamp,rN,dot,sigmoid,quantile,ageDays,placeboNoise,isPreToken,exclusionReason,isExcludedStructure,huberLocation,fitHuberIRLS,fitLogisticIRLS,regMetrics,clsMetrics,detectSiblingTokens,buildCleanComps,buildEntityOddsSet,fitValuationCore,fitValuationFromComps,runValuationLOOCV,runValuationWalkForward,fitOddsPriorsLOO,oddsFeatures,fitOddsModel,evalOdds10Fold,evalOddsWalkForward,buildOddsCurveData,computeBootstrapRankRanges,selectExecutionChain,computeFarmEconomics,buildStructuredFarmPlan,rescoreRows};
if(typeof module!=='undefined'&&module.exports)module.exports=api;if(typeof globalThis!=='undefined')globalThis.RADAR_MODEL=api;
})();
