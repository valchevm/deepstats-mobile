/* DeepStats · OA бот и Тестер на стратегии. Uses helpers from app.js ($, esc, fmt, signed, color, state, section, empty, summaryCard). */
(function(){
const OA_STRATS=['home 1','home 2','away 1','away 2'];
const MKT_LABELS={ft_result_home:'1 (победа домакин)',ft_result_draw:'X (равен)',ft_result_away:'2 (победа гост)',double_chance_home_draw:'1X (двоен шанс)',double_chance_home_away:'12 (двоен шанс)',double_chance_draw_away:'X2 (двоен шанс)',
 o2_goals_over_25:'Над 2.5 гола',o2_goals_under_25:'Под 2.5 гола',btts_yes:'И двата отбора вкарват – Да',btts_no:'И двата отбора вкарват – Не',
 o8_corners_over_85:'Ъгли над 8.5',o8_corners_under_85:'Ъгли под 8.5',o9_corners_over_95:'Ъгли над 9.5',o9_corners_under_95:'Ъгли под 9.5',o10_corners_over_105:'Ъгли над 10.5'};
const PRESETS={
 'under 1':{mkt:'o2_goals_under_25',probMin:55,valMin:40},
 'under 1.8':{mkt:'o2_goals_under_25',probMin:45,valMin:40,pin:'ok'},
 'under 2':{mkt:'o2_goals_under_25',probMin:45,valMin:25,oddsMin:2.2,predict:'high,good',ctype:'League',pin:'ok'},
 'over 1':{mkt:'o2_goals_over_25',probMin:60,valMin:15,oddsMin:1.8,oddsMax:2.6,predict:'high,good',ctype:'League',pin:'ok'}
};
const LS=(k,d)=>{try{return JSON.parse(localStorage.getItem(k)||'null')??d}catch{return d}};
const SS=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{}};
const isoToday=()=>{const p=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Sofia',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());return p};
const addDays=(s,n)=>{const d=new Date(s+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
const bgd=s=>s?s.slice(8,10)+'.'+s.slice(5,7)+'.'+s.slice(0,4):'';
const pct=v=>v===null||v===undefined||isNaN(v)?'—':(v>0?'+':'')+(v*100).toFixed(1)+'%';
const n2=v=>v===null||v===undefined||isNaN(v)?'—':Number(v).toFixed(2);
const toNum=v=>{if(v===null||v===undefined||v==='')return null;const s=String(v).trim().replace(/\s/g,'');if(s.endsWith('%')){const n=Number(s.slice(0,-1).replace(',','.'));return isNaN(n)?null:n/100}const n=Number(s.replace(',','.'));return isNaN(n)?null:n};
async function oaFetch(q){const r=await fetch('/api/oracle-archive?'+q,{headers:{Authorization:'Bearer '+state.token},cache:'no-store'});const d=await r.json().catch(()=>({error:'Невалиден отговор'}));if(r.status===401){state.token='';sessionStorage.removeItem('ds-token');$('#login').showModal()}if(!r.ok)throw Error(d.error||('Грешка '+r.status));return d}
function presetRange(v){const t=isoToday();if(v==='all')return ['',''];if(v==='y2026')return ['2026-01-01','2026-12-31'];if(v==='y2025')return ['2025-01-01','2025-12-31'];const n=+v;return n?[addDays(t,-(n-1)),t]:null}
function periodControls(f,prefix){return `<div class="oa-row"><label class="oa-field">Период<select id="${prefix}-preset"><option value="all">Целият период</option><option value="7">Последните 7 дни</option><option value="30">Последните 30 дни</option><option value="90">Последните 90 дни</option><option value="180">Последните 6 месеца</option><option value="365">Последната година</option><option value="y2026">2026 г.</option><option value="y2025">2025 г.</option><option value="custom">Избран от мен</option></select></label><label class="oa-field">От<input type="date" id="${prefix}-from" value="${esc(f.from||'')}"></label><label class="oa-field">До<input type="date" id="${prefix}-to" value="${esc(f.to||'')}"></label></div>`}
function bindPeriod(f,prefix,onchange){const sel=$('#'+prefix+'-preset');sel.value=f.preset||'all';sel.onchange=()=>{const r=presetRange(sel.value);f.preset=sel.value;if(r){f.from=r[0];f.to=r[1]}onchange()};
 ['from','to'].forEach(k=>{const el=$('#'+prefix+'-'+k);el.onchange=()=>{f[k]=el.value||'';f.preset='custom';onchange()}})}
const inRange=(d,f)=>{d=String(d||'').slice(0,10);return !!d&&(!f.from||d>=f.from)&&(!f.to||d<=f.to)};

/* ---------- smooth cumulative chart (weekly, a dot at each month end) ---------- */
function weekly(days,from,to){ // days: [[YYYY-MM-DD, pl, plc?]] -> weeks ending Sunday
 if(!days.length)return {labels:[],series:[]};
 const wk=d=>{const x=new Date(d+'T12:00:00Z');const add=(7-x.getUTCDay())%7;x.setUTCDate(x.getUTCDate()+add);return x.toISOString().slice(0,10)};
 const first=wk(from||days[0][0]),last=wk(to&&to<isoToday()?to:days[days.length-1][0]);const map=new Map();
 for(const r of days){const k=wk(r[0]);const o=map.get(k)||[0,0];o[0]+=r[1];o[1]+=(r[2]??r[1]);map.set(k,o)}
 const labels=[];for(let d=first;d<=last;d=addDays(d,7))labels.push(d);
 let a=0,b=0;const s1=[],s2=[];for(const l of labels){const o=map.get(l)||[0,0];a+=o[0];b+=o[1];s1.push(+a.toFixed(2));s2.push(+b.toFixed(2))}
 return {labels,s1,s2};
}
function smoothChart(labels,series,opts={}){
 if(!labels.length)return '<div class="ds12-chart-empty"><b>Няма данни за избраните филтри</b><span>Промени филтрите или периода.</span></div>';
 const w=720,h=270,l=50,r=16,t=16,bt=40,all=series.flatMap(s=>s.values);const lo=Math.min(0,...all),hi=Math.max(0,...all),pad=Math.max((hi-lo)*.1,1),min=lo-pad,max=hi+pad;
 const X=i=>l+(w-l-r)*(labels.length<2?0.5:i/(labels.length-1)),Y=v=>t+(h-t-bt)*(max-v)/(max-min||1);
 const path=vals=>{const p=vals.map((v,i)=>[X(i),Y(v)]);if(p.length<3)return p.map((q,i)=>(i?'L':'M')+q[0].toFixed(1)+' '+q[1].toFixed(1)).join(' ');let d='M'+p[0][0].toFixed(1)+' '+p[0][1].toFixed(1);for(let i=0;i<p.length-1;i++){const p0=p[i-1]||p[i],p1=p[i],p2=p[i+1],p3=p[i+2]||p2;const c1=[p1[0]+(p2[0]-p0[0])/6,p1[1]+(p2[1]-p0[1])/6],c2=[p2[0]-(p3[0]-p1[0])/6,p2[1]-(p3[1]-p1[1])/6];d+=' C'+c1[0].toFixed(1)+' '+c1[1].toFixed(1)+' '+c2[0].toFixed(1)+' '+c2[1].toFixed(1)+' '+p2[0].toFixed(1)+' '+p2[1].toFixed(1)}return d};
 const ticks=Array.from({length:5},(_,i)=>min+(max-min)*i/4);
 const grid=ticks.map(v=>`<line x1="${l}" y1="${Y(v).toFixed(1)}" x2="${w-r}" y2="${Y(v).toFixed(1)}" class="oa-grid"/><text x="${l-8}" y="${(Y(v)+4).toFixed(1)}" text-anchor="end" class="oa-tick">${esc(fmt(Math.round(v)))}</text>`).join('');
 const monthEnd=labels.map((d,i)=>i===labels.length-1||labels[i+1].slice(0,7)!==d.slice(0,7));
 let xl='';let k=0;labels.forEach((d,i)=>{if(monthEnd[i]){if(k%Math.max(1,Math.ceil(labels.length/52/1.0*2))===0)xl+=`<text x="${X(i).toFixed(1)}" y="${h-bt+16}" text-anchor="middle" class="oa-tick">${d.slice(5,7)}.${d.slice(2,4)}</text>`;k++}});
 const lines=series.map(s=>`<path d="${path(s.values)}" fill="none" stroke="${s.color}" stroke-width="${s.width||3}" ${s.dash?'stroke-dasharray="'+s.dash+'"':''} stroke-linecap="round" stroke-linejoin="round"/>`+s.values.map((v,i)=>monthEnd[i]?`<circle cx="${X(i).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="${s.dot===false?0:3.5}" fill="${s.color}" class="oa-dot"><title>${esc(s.name)} · ${bgd(labels[i])}: ${signed(v)} u</title></circle>`:'').join('')).join('');
 const legend=series.map(s=>`<span><i style="background:${s.color}"></i>${esc(s.name)}: <b class="${color(s.values[s.values.length-1])}">${signed(s.values[s.values.length-1])} u</b></span>`).join('');
 return `<div class="ds12-chart oa-chart"><div class="oa-legend">${legend}</div><svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${esc(opts.aria||'Натрупани единици')}">${grid}<line x1="${l}" y1="${Y(0).toFixed(1)}" x2="${w-r}" y2="${Y(0).toFixed(1)}" class="oa-zero"/>${lines}${xl}</svg><div class="ds12-chart-foot"><span>седмично · точка = край на месеца</span><span>единици (u)</span></div></div>`;
}
function monthBars(days){if(!days.length)return '';const m=new Map();for(const r of days){const k=r[0].slice(0,7);m.set(k,(m.get(k)||0)+r[1])}const rows=[...m];const mx=Math.max(1,...rows.map(r=>Math.abs(r[1])));
 return '<div class="oa-months">'+rows.map(([k,v])=>`<div class="oa-mbar"><span>${k.slice(5,7)}.${k.slice(2,4)}</span><div class="oa-mtrack"><i class="${v>=0?'pos':'neg'}" style="width:${(Math.abs(v)/mx*100).toFixed(1)}%"></i></div><b class="${color(v)}">${signed(+v.toFixed(1))}</b></div>`).join('')+'</div>'}
function drawdown(days){let c=0,pk=0,dd=0;for(const r of days){c+=r[1];pk=Math.max(pk,c);dd=Math.max(dd,pk-c)}return +dd.toFixed(1)}
function monthsPN(days){const m=new Map();for(const r of days){const k=r[0].slice(0,7);m.set(k,(m.get(k)||0)+r[1])}let p=0,n=0;for(const v of m.values()){if(v>0)p++;else if(v<0)n++}return [p,n]}
function table(rows,cols,opts={}){if(!rows.length)return empty(opts.empty||'Няма данни.');return `<div class="oa-table-wrap"><table class="oa-table"><thead><tr>${cols.map(c=>`<th class="${c.l?'l':''}">${esc(c.h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${cols.map(c=>{const v=c.f(r);const cl=c.c?color(c.c(r)):'';return `<td class="${c.l?'l':''} ${cl}">${v}</td>`}).join('')}</tr>`).join('')}</tbody></table></div>`}

/* ---------------------------------- OA бот ---------------------------------- */
function sheetObjects(vals){if(!vals||!vals.length)return [];const h=vals[0].map(String);return vals.slice(1).filter(r=>r.some(v=>v!==''&&v!=null)).map(r=>Object.fromEntries(h.map((k,i)=>[k,r[i]??''])))}
function liveStats(rs){const done=rs.filter(r=>r['Резултат']==='W'||r['Резултат']==='L');const real=done.filter(r=>toNum(r['Залог (ед.)'])>0);const units=real.reduce((a,r)=>a+(toNum(r['П/З (ед.)'])||0),0),staked=real.reduce((a,r)=>a+(toNum(r['Залог (ед.)'])||0),0);
 const clv=real.map(r=>toNum(r['CLV %'])).filter(v=>v!==null);const lag=rs.map(r=>toNum(r['Закъснение (мин)'])).filter(v=>v!==null);
 return {signals:rs.length,bets:real.length,units,roi:staked?units/staked:null,clv:clv.length?clv.reduce((a,b)=>a+b,0)/clv.length:null,watch:done.filter(r=>!(toNum(r['Залог (ед.)'])>0)).reduce((a,r)=>a+(toNum(r['П/З при 1 ед.'])||0),0),lag:lag.length?lag.sort((a,b)=>a-b)[Math.floor(lag.length/2)]:null}}
function histStats(rs){const bets=rs.filter(r=>r[7]>0);const units=bets.reduce((a,r)=>a+(r[8]||0),0),staked=bets.reduce((a,r)=>a+(r[7]||0),0);return {signals:rs.length,bets:bets.length,units,roi:staked?units/staked:null,win:bets.length?bets.filter(r=>r[8]>0).length/bets.length:null,all1:rs.reduce((a,r)=>a+(r[9]||0),0)}}
async function dashboard(){
 const f=LS('ds-oa-dash',{preset:'all',from:'',to:'',strats:[]});
 const d=await oaFetch('kind=oa-dashboard');
 const signals=sheetObjects(d.signals),statusC=new Map(sheetObjects(d.countries).map(r=>[r['Държава'],r['Статус']||'играе се'])),statusL=new Map(sheetObjects(d.leagues).map(r=>[r['Държава']+'|'+r['Първенство'],r['Статус']||'играе се']));
 const hist=d.history||[];
 const draw=()=>{
  const sOK=s=>!f.strats.length||f.strats.includes(String(s||'').trim().toLowerCase());
  const L=signals.filter(r=>inRange(r['Начало на мача'],f)&&sOK(r['Стратегия'])),H=hist.filter(r=>inRange(r[0],f)&&sOK(r[4]));
  const ls=liveStats(L),hs=histStats(H);
  const settledLive=L.filter(r=>r['Резултат']==='W'||r['Резултат']==='L');
  let curve,curveNote;
  if(settledLive.length){const days=[...settledLive.reduce((m,r)=>{const k=String(r['Начало на мача']).slice(0,10);const o=m.get(k)||[0,0];o[0]+=toNum(r['П/З (ед.)'])||0;o[1]+=toNum(r['П/З при 1 ед.'])||0;m.set(k,o);return m},new Map())].sort().map(([k,o])=>[k,o[0],o[1]]);
   const wk=weekly(days,f.from,f.to);curve=smoothChart(wk.labels,[{name:'Реални залози',values:wk.s1,color:'#31efaa'},{name:'Всички сигнали при 1 ед.',values:wk.s2,color:'#8fa6bd',dash:'6 5',width:2}]);curveNote='Живи сигнали на бота.'}
  else{const days=[...H.reduce((m,r)=>{const o=m.get(r[0])||[0,0];o[0]+=r[8]||0;o[1]+=r[9]||0;m.set(r[0],o);return m},new Map())].sort().map(([k,o])=>[k,o[0],o[1]]);
   const wk=weekly(days,f.from,f.to);curve=smoothChart(wk.labels,[{name:'По правилата за Pinnacle',values:wk.s1,color:'#31efaa'},{name:'Всички сигнали при 1 ед.',values:wk.s2,color:'#8fa6bd',dash:'6 5',width:2}]);curveNote='Още няма приключили живи сигнали в периода – показана е историята. Живите сигнали ще заменят историята автоматично.'}
  const byStrat=OA_STRATS.filter(s=>!f.strats.length||f.strats.includes(s)).map(s=>{const l=liveStats(L.filter(r=>String(r['Стратегия']).toLowerCase()===s)),h=histStats(H.filter(r=>r[4]===s));return {s,l,h}});
  const group=(keyL,keyH,status)=>{const m=new Map();for(const r of L){const k=keyL(r);(m.get(k)||m.set(k,{L:[],H:[]}).get(k)).L.push(r)}for(const r of H){const k=keyH(r);(m.get(k)||m.set(k,{L:[],H:[]}).get(k)).H.push(r)}return [...m].map(([k,v])=>({k,st:status(k),l:liveStats(v.L),h:histStats(v.H)}))};
  const ctry=group(r=>r['Държава']||'—',r=>r[1]||'—',k=>statusC.get(k)||'играе се').sort((a,b)=>(b.l.units||b.h.units)-(a.l.units||a.h.units));
  const lgs=group(r=>(r['Държава']||'—')+'|'+(r['Първенство']||'—'),r=>(r[1]||'—')+'|'+(r[2]||'—'),k=>statusL.get(k)||'играе се').filter(x=>x.h.bets>=3||x.l.signals>=1).sort((a,b)=>(b.l.units||b.h.units)-(a.l.units||a.h.units));
  const recent=[...L].sort((a,b)=>String(b['Сигнал (час)']).localeCompare(String(a['Сигнал (час)']))).slice(0,40);
  $('#content').innerHTML=`${d.errors&&d.errors.length?`<p class="helper oa-warn">${d.errors.map(esc).join(' · ')}</p>`:''}
  <section class="filter-panel oa-filters">${periodControls(f,'oad')}<div class="oa-row oa-chips">${OA_STRATS.map(s=>`<label class="check-chip ${!f.strats.length||f.strats.includes(s)?'chosen':''}"><input type="checkbox" data-oa-strat="${s}" ${!f.strats.length||f.strats.includes(s)?'checked':''}><span class="check-symbol">${!f.strats.length||f.strats.includes(s)?'✓':'+'}</span>${s}</label>`).join('')}<button class="text-link" id="oad-all">Всички стратегии</button></div>
  <p class="helper">Показва: <b>${f.from||f.to?(f.from?bgd(f.from):'началото')+' – '+(f.to?bgd(f.to):'днес'):'целият период'} · ${f.strats.length?esc(f.strats.join(', ')):'всички стратегии'}</b></p></section>
  ${section('Живи сигнали на бота')}<div class="metrics">${summaryCard('Сигнали',fmt(ls.signals),'◎')}${summaryCard('P/L',signed(+ls.units.toFixed(2))+' u','↗',color(ls.units))}${summaryCard('Yield',pct(ls.roi),'%',color(ls.roi))}${summaryCard('Среден CLV',pct(ls.clv),'⇡',color(ls.clv))}${summaryCard('Наблюдение (1 ед.)',signed(+ls.watch.toFixed(2))+' u','👀',color(ls.watch))}${summaryCard('Закъснение (медиана)',ls.lag===null?'—':fmt(ls.lag)+' мин','⏱')}</div>
  ${section('История – тест на стратегиите')}<div class="metrics">${summaryCard('Bets',fmt(hs.bets),'▦')}${summaryCard('P/L',signed(+hs.units.toFixed(2))+' u','↗',color(hs.units))}${summaryCard('Yield',pct(hs.roi),'%',color(hs.roi))}${summaryCard('Печеливши',hs.win===null?'—':(hs.win*100).toFixed(0)+'%','✓')}${summaryCard('Всички сигнали (1 ед.)',signed(+hs.all1.toFixed(2))+' u','Σ',color(hs.all1))}</div>
  ${section('Натрупани единици')}<p class="helper">${esc(curveNote)}</p>${curve}
  ${section('По стратегии')}${table(byStrat,[{h:'Стратегия',l:1,f:x=>esc(x.s)},{h:'Сигнали',f:x=>fmt(x.l.signals)},{h:'P/L',f:x=>x.l.bets?signed(+x.l.units.toFixed(2)):'—',c:x=>x.l.units},{h:'Yield',f:x=>pct(x.l.roi),c:x=>x.l.roi},{h:'CLV',f:x=>pct(x.l.clv),c:x=>x.l.clv},{h:'Ист. bets',f:x=>fmt(x.h.bets)},{h:'Ист. P/L',f:x=>signed(+x.h.units.toFixed(2)),c:x=>x.h.units},{h:'Ист. yield',f:x=>pct(x.h.roi),c:x=>x.h.roi}])}
  ${section('Държави')}${table(ctry,[{h:'Държава',l:1,f:x=>esc(x.k)},{h:'Статус',l:1,f:x=>`<span class="oa-pill ${x.st==='наблюдение'?'watch':''}">${esc(x.st)}</span>`},{h:'Сигн.',f:x=>fmt(x.l.signals)},{h:'P/L',f:x=>x.l.bets?signed(+x.l.units.toFixed(2)):'—',c:x=>x.l.units},{h:'Ист. bets',f:x=>fmt(x.h.bets)},{h:'Ист. P/L',f:x=>signed(+x.h.units.toFixed(2)),c:x=>x.h.units},{h:'Ист. yield',f:x=>pct(x.h.roi),c:x=>x.h.roi}])}
  ${section('Първенства')}${table(lgs,[{h:'Първенство',l:1,f:x=>esc(x.k.replace('|',' · '))},{h:'Статус',l:1,f:x=>`<span class="oa-pill ${x.st==='наблюдение'?'watch':''}">${esc(x.st)}</span>`},{h:'Сигн.',f:x=>fmt(x.l.signals)},{h:'P/L',f:x=>x.l.bets?signed(+x.l.units.toFixed(2)):'—',c:x=>x.l.units},{h:'Ист. bets',f:x=>fmt(x.h.bets)},{h:'Ист. P/L',f:x=>signed(+x.h.units.toFixed(2)),c:x=>x.h.units},{h:'Ист. yield',f:x=>pct(x.h.roi),c:x=>x.h.roi}])}
  ${section('Последни сигнали')}${table(recent,[{h:'Начало',l:1,f:r=>esc(r['Начало на мача'])},{h:'Мач',l:1,f:r=>esc(r['Мач'])},{h:'Стратегия',l:1,f:r=>esc(r['Стратегия'])},{h:'Bet365',f:r=>n2(toNum(r['Bet365 при сигнала']))},{h:'Pinnacle',f:r=>n2(toNum(r['Pinnacle справедлив']))},{h:'Залог',f:r=>toNum(r['Залог (ед.)'])>0?esc(r['Залог (ед.)']):'👀'},{h:'Рез.',l:1,f:r=>esc(r['Резултат']||'чака')},{h:'P/L',f:r=>r['П/З (ед.)']===''?'—':signed(toNum(r['П/З (ед.)'])),c:r=>toNum(r['П/З (ед.)'])},{h:'CLV',f:r=>pct(toNum(r['CLV %'])),c:r=>toNum(r['CLV %'])},{h:'Закъсн.',f:r=>r['Закъснение (мин)']===''?'—':esc(r['Закъснение (мин)'])+' мин'}],{empty:'Няма сигнали в избрания период. Ботът ще ги записва тук.'})}`;
  bindPeriod(f,'oad',()=>{SS('ds-oa-dash',f);draw()});
  document.querySelectorAll('[data-oa-strat]').forEach(cb=>cb.onchange=()=>{const sel=[...document.querySelectorAll('[data-oa-strat]')].filter(c=>c.checked).map(c=>c.dataset.oaStrat);f.strats=sel.length===OA_STRATS.length||!sel.length?[]:sel;SS('ds-oa-dash',f);draw()});
  $('#oad-all').onclick=()=>{f.strats=[];SS('ds-oa-dash',f);draw()};
 };
 draw();
}

/* ---------------------------------- Тестер ---------------------------------- */
const DEF={mkt:'o2_goals_under_25',probMin:'',probMax:'',valMin:'',valMax:'',oddsMin:'',oddsMax:'',progMin:'',predict:'',ctype:'',friendly:'',pin:'any',country:'',preset:'all',from:'',to:''};
function query(f){const p=new URLSearchParams({kind:'oa-tester'});for(const k of ['mkt','probMin','probMax','valMin','valMax','oddsMin','oddsMax','progMin','predict','ctype','friendly','pin','country','from','to'])if(f[k]!==''&&f[k]!==undefined&&f[k]!==null)p.set(k,f[k]);return p.toString()}
function chipGroup(id,opts,value){const sel=String(value||'').split(',').filter(Boolean);return opts.map(([k,l])=>`<label class="check-chip ${!sel.length||sel.includes(k)?'chosen':''}"><input type="checkbox" data-group="${id}" value="${k}" ${!sel.length||sel.includes(k)?'checked':''}><span class="check-symbol">${!sel.length||sel.includes(k)?'✓':'+'}</span>${esc(l)}</label>`).join('')}
async function tester(){
 const f={...DEF,...LS('ds-oa-tester',{})};const saved=LS('ds-oa-saved',{});
 const num=(id,label,step)=>`<label class="oa-field">${label}<input type="number" inputmode="decimal" step="${step||'any'}" id="t-${id}" value="${esc(f[id])}"></label>`;
 $('#content').innerHTML=`<section class="filter-panel oa-filters">
  <div class="oa-row"><label class="oa-field oa-wide">Пазар (Bet365, opening коефициент)<select id="t-mkt">${Object.entries(MKT_LABELS).map(([k,v])=>`<option value="${k}" ${f.mkt===k?'selected':''}>${esc(v)}</option>`).join('')}</select></label></div>
  <div class="oa-row">${num('probMin','Вероятност OA от %')}${num('probMax','до %')}</div>
  <div class="oa-row">${num('valMin','Value % от')}${num('valMax','до')}</div>
  <div class="oa-row">${num('oddsMin','Коефициент от','0.01')}${num('oddsMax','до','0.01')}</div>
  <div class="oa-row">${num('progMin','Прогрес на сезона ≥ %')}<label class="oa-field">Pinnacle<select id="t-pin"><option value="any">Без значение</option><option value="ok">Съгласен или още без цена</option><option value="agree">Само съгласен (вече с цена)</option><option value="later">Затварящата цена потвърждава</option></select></label></div>
  <div class="oa-row oa-chips"><span class="oa-label">Predictability</span>${chipGroup('predict',[['high','high'],['good','good'],['medium','medium'],['poor','poor']],f.predict)}</div>
  <div class="oa-row oa-chips"><span class="oa-label">Тип</span>${chipGroup('ctype',[['League','Първенство'],['Cup','Купа'],['Other','Друго']],f.ctype)}<label class="check-chip ${f.friendly==='0'?'chosen':''}"><input type="checkbox" id="t-friendly" ${f.friendly==='0'?'checked':''}><span class="check-symbol">${f.friendly==='0'?'✓':'+'}</span>Без приятелски</label></div>
  <div class="oa-row"><label class="oa-field oa-wide">Само държави (по избор, разделени с |)<input type="text" id="t-country" value="${esc(f.country)}" placeholder="напр. Australia|Japan"></label></div>
  ${periodControls(f,'tp')}
  <div class="oa-row"><button class="btn blue" id="t-run">Покажи резултатите</button><button class="btn outline" id="t-reset">Изчисти</button></div>
  <div class="oa-row oa-chips"><span class="oa-label">Готови</span>${Object.keys(PRESETS).map(k=>`<button class="text-link" data-preset="${esc(k)}">${esc(k)}</button>`).join('')}</div>
  <div class="saved-panel"><select id="t-saved"><option value="">Моите стратегии…</option>${Object.keys(saved).map(k=>`<option value="${esc(k)}">${esc(k)}</option>`).join('')}</select><button id="t-save" class="btn blue">+ Запази</button><button id="t-del" class="btn outline">Изтрий</button></div>
  ${Object.keys(saved).length>1?`<div class="oa-row oa-chips"><span class="oa-label">Сравни</span>${Object.keys(saved).map(k=>`<label class="check-chip"><input type="checkbox" data-compare="${esc(k)}"><span class="check-symbol">+</span>${esc(k)}</label>`).join('')}<button class="btn outline" id="t-compare">Сравни избраните</button></div>`:''}
 </section><div id="t-out"><p class="helper">Избери пазар и филтри и натисни „Покажи резултатите“. Резултатите са при 1 единица на залог, по opening коефициента на Bet365; продължения и дузпи при голове/ъгли не се броят.</p></div>`;
 $('#t-pin').value=f.pin||'any';
 const read=()=>{f.mkt=$('#t-mkt').value;for(const k of ['probMin','probMax','valMin','valMax','oddsMin','oddsMax','progMin'])f[k]=$('#t-'+k).value;f.pin=$('#t-pin').value;f.country=$('#t-country').value.trim();f.friendly=$('#t-friendly').checked?'0':'';
  for(const g of ['predict','ctype']){const all=[...document.querySelectorAll(`[data-group="${g}"]`)],on=all.filter(c=>c.checked).map(c=>c.value);f[g]=on.length===all.length||!on.length?'':on.join(',')}SS('ds-oa-tester',f)};
 bindPeriod(f,'tp',()=>{read()});
 document.querySelectorAll('.oa-filters input[type=checkbox]').forEach(c=>c.addEventListener('change',()=>{const ch=c.closest('.check-chip');if(ch){ch.classList.toggle('chosen',c.checked);ch.querySelector('.check-symbol').textContent=c.checked?'✓':'+'}}));
 $('#t-run').onclick=()=>{read();run(f)};
 $('#t-reset').onclick=()=>{SS('ds-oa-tester',{...DEF,mkt:f.mkt});tester()};
 document.querySelectorAll('[data-preset]').forEach(b=>b.onclick=()=>{SS('ds-oa-tester',{...DEF,...PRESETS[b.dataset.preset]});tester().then(()=>run({...DEF,...PRESETS[b.dataset.preset]}))});
 $('#t-save').onclick=()=>{read();const name=prompt('Име на стратегията:');if(!name||!name.trim())return;saved[name.trim()]={...f};SS('ds-oa-saved',saved);tester()};
 $('#t-saved').onchange=e=>{const s=saved[e.target.value];if(s){SS('ds-oa-tester',{...DEF,...s});tester().then(()=>run({...DEF,...s}))}};
 $('#t-del').onclick=()=>{const k=$('#t-saved').value;if(!k)return;delete saved[k];SS('ds-oa-saved',saved);tester()};
 const cmp=$('#t-compare');if(cmp)cmp.onclick=()=>compare([...document.querySelectorAll('[data-compare]')].filter(c=>c.checked).map(c=>c.dataset.compare),saved);
}
async function run(f){
 const out=$('#t-out');out.innerHTML='<div class="loading"><span class="spinner"></span>Смятам…</div>';
 try{
  const d=await oaFetch(query(f));const t=d.total;d.days=d.days.map(r=>[r[0],r[2],r[3]]);
  if(!t.n){out.innerHTML=empty('Няма залози с тези филтри.');return}
  const wk=weekly(d.days,f.from,f.to);const dd=drawdown(d.days),ddc=drawdown(d.days.map(r=>[r[0],r[2]]));const [mp,mn]=monthsPN(d.days);
  const yr=d.years;
  out.innerHTML=`${section('Резултат · '+esc(MKT_LABELS[f.mkt]||f.mkt))}<div class="metrics">${summaryCard('Залози',fmt(t.n),'▦')}${summaryCard('Печеливши',(t.wins/t.n*100).toFixed(1)+'%','✓')}${summaryCard('Единици (opening)',signed(t.units)+' u','↗',color(t.units))}${summaryCard('ROI (opening)',pct(t.roi),'%',color(t.roi))}${summaryCard('Единици (closing)',signed(t.unitsClose)+' u','↘',color(t.unitsClose))}${summaryCard('ROI (closing)',pct(t.roiClose),'%',color(t.roiClose))}${summaryCard('Среден CLV',pct(t.clv)+(t.clvPos===null?'':' · '+Math.round(t.clvPos*100)+'% на плюс'),'⇡',color(t.clv))}${summaryCard('Среден коеф.',n2(t.avgOdds),'◎')}${summaryCard('Най-голям спад',fmt(dd)+' u'+' · closing '+fmt(ddc),'⇣')}${summaryCard('Месеци + / −',mp+' / '+mn,'▤')}</div>
  ${t.clv!==null&&t.clv<0.02&&t.roi>0?'<p class="helper oa-warn">CLV е близо до нула или отрицателен – печалбата вероятно е късмет, а не предимство в цената.</p>':''}
  ${section('По години')}${table(yr,[{h:'Година',l:1,f:x=>esc(x.key)},{h:'Залози',f:x=>fmt(x.n)},{h:'Ед.',f:x=>signed(x.units),c:x=>x.units},{h:'ROI',f:x=>pct(x.roi),c:x=>x.roi},{h:'ROI closing',f:x=>pct(x.roiClose),c:x=>x.roiClose},{h:'CLV',f:x=>pct(x.clv),c:x=>x.clv}])}
  ${section('Натрупани единици')}${smoothChart(wk.labels,[{name:'По opening',values:wk.s1,color:'#31efaa'},{name:'По closing',values:wk.s2,color:'#f4a340',dash:'3 5',width:2.4}])}
  ${section('По месеци')}${monthBars(d.days)}
  ${section('Държави (поне 5 залога)')}${table(d.countries.filter(x=>x.n>=5).sort((a,b)=>b.units-a.units),[{h:'Държава',l:1,f:x=>esc(x.key)},{h:'Залози',f:x=>fmt(x.n)},{h:'Ед.',f:x=>signed(x.units),c:x=>x.units},{h:'ROI',f:x=>pct(x.roi),c:x=>x.roi},{h:'CLV',f:x=>pct(x.clv),c:x=>x.clv}])}
  ${section('Първенства (поне 5 залога)')}${table(d.leagues.filter(x=>x.n>=5).sort((a,b)=>b.units-a.units),[{h:'Първенство',l:1,f:x=>esc(x.key)},{h:'Залози',f:x=>fmt(x.n)},{h:'Ед.',f:x=>signed(x.units),c:x=>x.units},{h:'ROI',f:x=>pct(x.roi),c:x=>x.roi},{h:'CLV',f:x=>pct(x.clv),c:x=>x.clv}])}`;
 }catch(e){out.innerHTML=`<div class="error"><b>Не успяхме да изчислим</b><p>${esc(e.message)}</p></div>`}
}
async function compare(names,saved){
 const out=$('#t-out');if(names.length<2){alert('Избери поне 2 стратегии.');return}names=names.slice(0,5);out.innerHTML='<div class="loading"><span class="spinner"></span>Смятам…</div>';
 try{const res=(await Promise.all(names.map(n=>oaFetch(query({...DEF,...saved[n]}))))).map(r=>({...r,days:r.days.map(x=>[x[0],x[2],x[3]])}));
  const from=res.flatMap(r=>r.days.map(x=>x[0])).sort()[0]||'';const cols=['#31efaa','#5aa7ff','#f4a340','#c58bff','#ff6b8b'];
  const all=res.map(r=>weekly(r.days,from,''));const labels=all.reduce((a,b)=>b.labels.length>a.length?b.labels:a,[]);
  const align=w=>labels.map(l=>{const i=w.labels.indexOf(l);if(i>=0)return w.s1[i];return l<(w.labels[0]||'')?0:(w.s1[w.s1.length-1]||0)});
  out.innerHTML=section('Сравнение')+smoothChart(labels,all.map((w,i)=>({name:names[i],values:align(w),color:cols[i],width:2.6,dash:i?['','8 4','3 5','10 4 2 4','2 3'][i]:''})))+table(res.map((r,i)=>({name:names[i],...r.total,dd:drawdown(r.days)})),[{h:'Стратегия',l:1,f:x=>esc(x.name)},{h:'Залози',f:x=>fmt(x.n)},{h:'Ед.',f:x=>signed(x.units),c:x=>x.units},{h:'ROI',f:x=>pct(x.roi),c:x=>x.roi},{h:'ROI closing',f:x=>pct(x.roiClose),c:x=>x.roiClose},{h:'CLV',f:x=>pct(x.clv),c:x=>x.clv},{h:'Спад',f:x=>fmt(x.dd)}]);
 }catch(e){out.innerHTML=`<div class="error"><b>Не успяхме да изчислим</b><p>${esc(e.message)}</p></div>`}
}
window.dsOA={dashboard,tester};
})();
