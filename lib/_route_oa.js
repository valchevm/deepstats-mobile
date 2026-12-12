// OA bot section for DeepStats: live signals from the "OA Бот – контролен панел" Google Sheet,
// the strategy history and the manual strategy tester backed by the OddAlerts archive in Oracle.
// Mounted in api/oracle-archive.js (kind=oa-*) to keep the deployment within the Vercel Hobby function limit.
//   GET  /api/oracle-archive?kind=oa-dashboard          – signals/countries/leagues (Sheet) + strategy history (Oracle)
//   GET  /api/oracle-archive?kind=oa-tester&mkt=...     – aggregated results for the chosen market and filters
//   GET  /api/oracle-archive?kind=oa-markets            – markets available in the archive with row counts
//   POST /api/oracle-archive?kind=oa-setup              – admin: create the Oracle tables if missing
//   POST /api/oracle-archive?kind=oa-import             – admin: upsert a batch of rows {table:'test'|'hist', rows:[...]}
import {access,sheets,readFrom} from './_sheets.js';
import {timingSafeEqual} from 'node:crypto';
import oracledb from 'oracledb';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const OA_SHEET=process.env.OA_SPREADSHEET_ID||'1THe1hGx9rG5_t1To5YHYCugWJn3yKN7pklqg87lyras';
const T_TEST='ADMIN.OA_TEST',T_HIST='ADMIN.OA_HIST';
const MARKETS=['ft_result_home','ft_result_draw','ft_result_away','double_chance_home_draw','double_chance_home_away','double_chance_draw_away',
 'o2_goals_over_25','o2_goals_under_25','btts_yes','btts_no','o8_corners_over_85','o8_corners_under_85','o9_corners_over_95','o9_corners_under_95','o10_corners_over_105'];
const PREDICT=['high','good','medium','poor'];
const CTYPES=['League','Cup','Other'];

function admin(req){const e=process.env.ADMIN_ACCESS_TOKEN||'';const s=String(req.headers.authorization||'').replace(/^Bearer /,'');const a=Buffer.from(s),b=Buffer.from(e);return !!e&&!!s&&a.length===b.length&&timingSafeEqual(a,b)}
async function connect(){
 const dir=await mkdtemp(join(tmpdir(),'deepstats-wallet-'));
 await writeFile(join(dir,'ewallet.pem'),process.env.ORACLE_WALLET_PEM||'',{mode:0o600});
 const c=await oracledb.getConnection({user:process.env.ORACLE_USER,password:process.env.ORACLE_PASSWORD,connectString:process.env.ORACLE_CONNECT_STRING,walletLocation:dir,walletPassword:process.env.ORACLE_WALLET_PASSWORD});
 return {c,dir};
}
async function close(x){try{if(x?.c)await x.c.close()}catch{}try{if(x?.dir)await rm(x.dir,{recursive:true,force:true})}catch{}}
const O={outFormat:oracledb.OUT_FORMAT_OBJECT};
const num=(v,d=null)=>{if(v===undefined||v===null||v==='')return d;const n=Number(String(v).replace(',','.'));return Number.isFinite(n)?n:d};
const day=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''))?String(v):null;
const r2=v=>v===null||v===undefined?null:Math.round(Number(v)*1000)/1000;

async function setup(res){
 const ddl=[
  `CREATE TABLE ${T_TEST}(MKT VARCHAR2(32) NOT NULL,FID NUMBER NOT NULL,KO DATE NOT NULL,COUNTRY VARCHAR2(80),COMP VARCHAR2(160),CTYPE VARCHAR2(20),PREDICT VARCHAR2(12),FRIENDLY NUMBER(1),PROGRESS NUMBER,PROB NUMBER,ODDS NUMBER,ODDS_CLOSE NUMBER,PIN_OPEN NUMBER,PIN_CLOSE NUMBER,PIN_LATE NUMBER(1),WIN NUMBER(1),CONSTRAINT OA_TEST_PK PRIMARY KEY(MKT,FID))`,
  `CREATE INDEX ADMIN.OA_TEST_MKT_KO ON ${T_TEST}(MKT,KO)`,
  `CREATE TABLE ${T_HIST}(KO DATE NOT NULL,COUNTRY VARCHAR2(80),COMP VARCHAR2(160),MATCH_LABEL VARCHAR2(240) NOT NULL,STRATEGY VARCHAR2(20) NOT NULL,BET_TYPE VARCHAR2(40),ODDS NUMBER,STAKE NUMBER,PL NUMBER,PL1 NUMBER,CONSTRAINT OA_HIST_PK PRIMARY KEY(KO,MATCH_LABEL,STRATEGY))`
 ];
 let x;const done=[];
 try{x=await connect();for(const s of ddl){try{await x.c.execute(s);done.push('created')}catch(e){if(/ORA-00955|ORA-01408/.test(e.message))done.push('exists');else throw e}}
  return res.json({ok:true,steps:done})}
 finally{await close(x)}
}

async function importRows(req,res){
 const body=typeof req.body==='string'?JSON.parse(req.body||'{}'):(req.body||{});
 const rows=Array.isArray(body.rows)?body.rows:[];
 if(!rows.length)return res.json({ok:true,rows:0});
 if(rows.length>5000)return res.status(400).json({error:'Max 5000 rows per batch'});
 let x;
 try{
  x=await connect();
  if(body.table==='test'){
   const binds=rows.map(r=>({mkt:String(r[0]),fid:num(r[1]),ko:String(r[2]),country:r[3]||null,comp:r[4]||null,ctype:r[5]||null,predict:r[6]||null,friendly:num(r[7],0),progress:num(r[8]),
    prob:num(r[9]),odds:num(r[10]),oddsClose:num(r[11]),pinOpen:num(r[12]),pinClose:num(r[13]),pinLate:num(r[14],1),win:num(r[15])}));
   if(binds.some(b=>!MARKETS.includes(b.mkt)||!b.fid||!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(b.ko)))return res.status(400).json({error:'Invalid row'});
   await x.c.executeMany(`MERGE INTO ${T_TEST} t USING (SELECT :mkt MKT,:fid FID FROM dual) s ON (t.MKT=s.MKT AND t.FID=s.FID)
    WHEN MATCHED THEN UPDATE SET KO=TO_DATE(:ko,'YYYY-MM-DD HH24:MI'),COUNTRY=:country,COMP=:comp,CTYPE=:ctype,PREDICT=:predict,FRIENDLY=:friendly,PROGRESS=:progress,PROB=:prob,ODDS=:odds,ODDS_CLOSE=:oddsClose,PIN_OPEN=:pinOpen,PIN_CLOSE=:pinClose,PIN_LATE=:pinLate,WIN=:win
    WHEN NOT MATCHED THEN INSERT(MKT,FID,KO,COUNTRY,COMP,CTYPE,PREDICT,FRIENDLY,PROGRESS,PROB,ODDS,ODDS_CLOSE,PIN_OPEN,PIN_CLOSE,PIN_LATE,WIN)
    VALUES(:mkt,:fid,TO_DATE(:ko,'YYYY-MM-DD HH24:MI'),:country,:comp,:ctype,:predict,:friendly,:progress,:prob,:odds,:oddsClose,:pinOpen,:pinClose,:pinLate,:win)`,binds,{autoCommit:true,bindDefs:{
     mkt:{type:oracledb.STRING,maxSize:32},fid:{type:oracledb.NUMBER},ko:{type:oracledb.STRING,maxSize:16},country:{type:oracledb.STRING,maxSize:80},comp:{type:oracledb.STRING,maxSize:160},ctype:{type:oracledb.STRING,maxSize:20},
     predict:{type:oracledb.STRING,maxSize:12},friendly:{type:oracledb.NUMBER},progress:{type:oracledb.NUMBER},prob:{type:oracledb.NUMBER},odds:{type:oracledb.NUMBER},oddsClose:{type:oracledb.NUMBER},
     pinOpen:{type:oracledb.NUMBER},pinClose:{type:oracledb.NUMBER},pinLate:{type:oracledb.NUMBER},win:{type:oracledb.NUMBER}}});
  }else if(body.table==='hist'){
   const binds=rows.map(r=>({ko:String(r[0]),country:r[1]||null,comp:r[2]||null,match:String(r[3]||''),strategy:String(r[4]||''),type:r[5]||null,odds:num(r[6]),stake:num(r[7],0),pl:num(r[8],0),pl1:num(r[9],0)}));
   if(binds.some(b=>!day(b.ko)||!b.match||!b.strategy))return res.status(400).json({error:'Invalid row'});
   await x.c.executeMany(`MERGE INTO ${T_HIST} t USING (SELECT TO_DATE(:ko,'YYYY-MM-DD') KO,:match MATCH_LABEL,:strategy STRATEGY FROM dual) s ON (t.KO=s.KO AND t.MATCH_LABEL=s.MATCH_LABEL AND t.STRATEGY=s.STRATEGY)
    WHEN MATCHED THEN UPDATE SET COUNTRY=:country,COMP=:comp,BET_TYPE=:type,ODDS=:odds,STAKE=:stake,PL=:pl,PL1=:pl1
    WHEN NOT MATCHED THEN INSERT(KO,COUNTRY,COMP,MATCH_LABEL,STRATEGY,BET_TYPE,ODDS,STAKE,PL,PL1) VALUES(TO_DATE(:ko,'YYYY-MM-DD'),:country,:comp,:match,:strategy,:type,:odds,:stake,:pl,:pl1)`,binds,{autoCommit:true,bindDefs:{
     ko:{type:oracledb.STRING,maxSize:10},country:{type:oracledb.STRING,maxSize:80},comp:{type:oracledb.STRING,maxSize:160},match:{type:oracledb.STRING,maxSize:240},strategy:{type:oracledb.STRING,maxSize:20},
     type:{type:oracledb.STRING,maxSize:40},odds:{type:oracledb.NUMBER},stake:{type:oracledb.NUMBER},pl:{type:oracledb.NUMBER},pl1:{type:oracledb.NUMBER}}});
  }else return res.status(400).json({error:'Unknown table'});
  return res.json({ok:true,rows:rows.length});
 }finally{await close(x)}
}

async function dashboard(res){
 const out={signals:null,countries:null,leagues:null,history:[],errors:[]};
 try{const s=await sheets();const [sig,ctry,lg]=await Promise.all([readFrom(s,OA_SHEET,"'Сигнали'!A1:X20000"),readFrom(s,OA_SHEET,"'Държави'!A1:K1000"),readFrom(s,OA_SHEET,"'Първенства'!A1:L3000")]);out.signals=sig;out.countries=ctry;out.leagues=lg}
 catch(e){out.errors.push('sheet: '+(e.response?.status===403||e.code===403?'таблицата не е споделена с service account-а':e.message))}
 let x;
 try{x=await connect();const r=await x.c.execute(`SELECT TO_CHAR(KO,'YYYY-MM-DD') D,COUNTRY,COMP,MATCH_LABEL,STRATEGY,BET_TYPE,ODDS,STAKE,PL,PL1 FROM ${T_HIST} ORDER BY KO`,[],{...O,maxRows:50000});
  out.history=r.rows.map(o=>[o.D,o.COUNTRY,o.COMP,o.MATCH_LABEL,o.STRATEGY,o.BET_TYPE,o.ODDS,o.STAKE,o.PL,o.PL1])}
 catch(e){out.errors.push('oracle: '+e.message)}
 finally{await close(x)}
 return res.json(out);
}

function testerWhere(q){
 const mkt=String(q.mkt||'');if(!MARKETS.includes(mkt))throw Object.assign(new Error('Невалиден пазар'),{status:400});
 const w=['MKT=:mkt','WIN IS NOT NULL'],b={mkt};
 const range=(col,lo,hi,name)=>{const a=num(lo),z=num(hi);if(a!==null){w.push(`${col}>=:${name}Lo`);b[name+'Lo']=a}if(z!==null){w.push(`${col}<=:${name}Hi`);b[name+'Hi']=z}};
 range('PROB',q.probMin,q.probMax,'prob');
 range('(PROB/100*ODDS-1)*100',q.valMin,q.valMax,'val');
 range('ODDS',q.oddsMin,q.oddsMax,'odds');
 range('PROGRESS',q.progMin,q.progMax,'prog');
 if(day(q.from)){w.push("KO>=TO_DATE(:fromD,'YYYY-MM-DD')");b.fromD=q.from}
 if(day(q.to)){w.push("KO<TO_DATE(:toD,'YYYY-MM-DD')+1");b.toD=q.to}
 const list=(col,val,allowed,name)=>{const v=String(val||'').split(',').map(s=>s.trim()).filter(s=>allowed.includes(s));if(v.length&&v.length<allowed.length){w.push(`${col} IN (${v.map((_,i)=>':'+name+i).join(',')})`);v.forEach((s,i)=>b[name+i]=s)}};
 list('PREDICT',q.predict,PREDICT,'pr');
 const ct=String(q.ctype||'').split(',').filter(Boolean);
 if(ct.length&&ct.length<3){const parts=[];if(ct.includes('League'))parts.push("CTYPE='League'");if(ct.includes('Cup'))parts.push("CTYPE='Cup'");if(ct.includes('Other'))parts.push("(CTYPE IS NULL OR CTYPE NOT IN ('League','Cup'))");if(parts.length)w.push('('+parts.join(' OR ')+')')}
 if(q.friendly==='0')w.push('NVL(FRIENDLY,0)=0');
 const countries=String(q.country||'').split('|').map(s=>s.trim()).filter(Boolean).slice(0,40);
 if(countries.length){w.push(`COUNTRY IN (${countries.map((_,i)=>':c'+i).join(',')})`);countries.forEach((s,i)=>b['c'+i]=s)}
 if(q.pin==='ok')w.push('(PIN_LATE=1 OR PIN_OPEN IS NULL OR ODDS>=PIN_OPEN)');
 if(q.pin==='agree')w.push('(PIN_LATE=0 AND PIN_OPEN IS NOT NULL AND ODDS>=PIN_OPEN)');
 if(q.pin==='later')w.push('(PIN_CLOSE IS NOT NULL AND ODDS>=PIN_CLOSE)');
 return {where:w.join(' AND '),binds:b};
}
const AGG=`COUNT(*) N,SUM(WIN) W,SUM(CASE WHEN WIN=1 THEN ODDS-1 ELSE -1 END) U,SUM(CASE WHEN WIN=1 THEN NVL(ODDS_CLOSE,ODDS)-1 ELSE -1 END) UC,AVG(ODDS) AO,
 AVG(CASE WHEN PIN_CLOSE>1 THEN ODDS/PIN_CLOSE-1 END) CLV,AVG(CASE WHEN PIN_CLOSE>1 THEN CASE WHEN ODDS>PIN_CLOSE THEN 1 ELSE 0 END END) CLVP,AVG(CASE WHEN ODDS_CLOSE>1 THEN ODDS_CLOSE/ODDS-1 END) MOVE`;
const pack=o=>({n:o.N||0,wins:o.W||0,units:r2(o.U||0),unitsClose:r2(o.UC||0),roi:o.N?r2((o.U||0)/o.N):null,roiClose:o.N?r2((o.UC||0)/o.N):null,avgOdds:r2(o.AO),clv:r2(o.CLV),clvPos:r2(o.CLVP),move:r2(o.MOVE)});

async function tester(req,res){
 const {where,binds}=testerWhere(req.query);
 let x;
 try{
  x=await connect();
  const q=(sql)=>x.c.execute(sql,binds,{...O,maxRows:5000});
  const [tot,yr,days,ctry,comp]=await Promise.all([
   q(`SELECT ${AGG} FROM ${T_TEST} WHERE ${where}`),
   q(`SELECT TO_CHAR(KO,'YYYY') K,${AGG} FROM ${T_TEST} WHERE ${where} GROUP BY TO_CHAR(KO,'YYYY') ORDER BY 1`),
   q(`SELECT TO_CHAR(KO,'YYYY-MM-DD') D,COUNT(*) N,SUM(CASE WHEN WIN=1 THEN ODDS-1 ELSE -1 END) U,SUM(CASE WHEN WIN=1 THEN NVL(ODDS_CLOSE,ODDS)-1 ELSE -1 END) UC FROM ${T_TEST} WHERE ${where} GROUP BY TO_CHAR(KO,'YYYY-MM-DD') ORDER BY 1`),
   q(`SELECT COUNTRY K,${AGG} FROM ${T_TEST} WHERE ${where} GROUP BY COUNTRY ORDER BY COUNT(*) DESC FETCH FIRST 300 ROWS ONLY`),
   q(`SELECT COUNTRY||' · '||COMP K,${AGG} FROM ${T_TEST} WHERE ${where} GROUP BY COUNTRY,COMP ORDER BY COUNT(*) DESC FETCH FIRST 400 ROWS ONLY`)
  ]);
  return res.json({total:pack(tot.rows[0]||{}),years:yr.rows.map(o=>({key:o.K,...pack(o)})),days:days.rows.map(o=>[o.D,o.N,r2(o.U),r2(o.UC)]),
   countries:ctry.rows.map(o=>({key:o.K||'—',...pack(o)})),leagues:comp.rows.map(o=>({key:o.K||'—',...pack(o)}))});
 }finally{await close(x)}
}

async function markets(res){
 let x;
 try{x=await connect();const r=await x.c.execute(`SELECT MKT,COUNT(*) N,TO_CHAR(MIN(KO),'YYYY-MM-DD') A,TO_CHAR(MAX(KO),'YYYY-MM-DD') Z FROM ${T_TEST} GROUP BY MKT`,[],O);
  const c=await x.c.execute(`SELECT DISTINCT COUNTRY FROM ${T_TEST} WHERE COUNTRY IS NOT NULL ORDER BY 1`,[],{...O,maxRows:1000});
  return res.json({markets:r.rows.map(o=>({mkt:o.MKT,n:o.N,from:o.A,to:o.Z})),countries:c.rows.map(o=>o.COUNTRY)})}
 finally{await close(x)}
}

export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');
 const kind=String(req.query.kind||'oa-dashboard').replace(/^oa-/,'');
 try{
  if(req.method==='POST'){
   if(!admin(req))return res.status(403).json({error:'Forbidden'});
   if(kind==='setup')return await setup(res);
   if(kind==='import')return await importRows(req,res);
   return res.status(400).json({error:'Invalid kind'});
  }
  if(req.method!=='GET')return res.status(405).json({error:'Method not allowed'});
  if(!admin(req)&&!access(req,res))return;
  if(kind==='dashboard')return await dashboard(res);
  if(kind==='tester')return await tester(req,res);
  if(kind==='markets')return await markets(res);
  return res.status(400).json({error:'Invalid kind'});
 }catch(e){
  const status=e.status||500;
  if(status>=500)console.error('oa api',kind,e.message);
  return res.status(status).json({error:status>=500?(/ORA-00942/.test(e.message)?'Таблиците на OA още не са създадени (kind=setup).':'Грешка при заявката към базата.'):e.message});
 }
}
