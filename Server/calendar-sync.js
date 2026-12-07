import http from 'node:http';
import {createHash,randomUUID,timingSafeEqual} from 'node:crypto';
import {CalendarSyncError,calendarSyncProjection,calendarSyncRemoval,calendarSyncWrite} from '../Models/calendar-sync.js';

const SAFE_ID=/^[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/;
const EVENT_ID=/^(?:appointment|visit):[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/;
const HEX=/^[a-f0-9]{64}$/;
const TOKEN=/^[A-Za-z0-9_-]{32,160}$/;
const digest=value=>createHash('sha256').update(value).digest();
const headers={'content-type':'application/json; charset=utf-8','cache-control':'private, no-store','x-content-type-options':'nosniff'};
function send(res,status,data){
 res.writeHead(status,headers);
 res.end(JSON.stringify(data));
}
function ids(value=''){
 const values=value.split(',').map(x=>x.trim()).filter(Boolean);
 if(values.length>150||values.some(x=>!SAFE_ID.test(x)))throw Error('Invalid calendar scope.');
 return new Set(values);
}
export function calendarSyncConfig(env){
 if(env.BCI_CALENDAR_SYNC!=='on')return null;
 const port=Number(env.BCI_CALENDAR_SYNC_PORT||3110);
 if(!Number.isInteger(port)||port<1024||port>65535||port===Number(env.PORT||3100))throw Error('Invalid private calendar port.');
 if(!HEX.test(env.BCI_CALENDAR_SYNC_TOKEN_SHA256||''))throw Error('Missing or invalid BCI_CALENDAR_SYNC_TOKEN_SHA256.');
 if(!SAFE_ID.test(env.BCI_CALENDAR_SYNC_ID||''))throw Error('Set an explicit BCI_CALENDAR_SYNC_ID.');
 const email=(env.BCI_CALENDAR_SYNC_ACTOR||'').trim().toLowerCase();
 if(!/^[^\s@]+@[^\s@]+$/.test(email))throw Error('Set an active BCI calendar sync operator.');
 const scopeMode=env.BCI_CALENDAR_SYNC_SCOPE||'all';
 if(!['allowlist','all'].includes(scopeMode))throw Error('Use allowlist or all for BCI_CALENDAR_SYNC_SCOPE.');
 return {email,port,host:env.BCI_CALENDAR_SYNC_HOST||'127.0.0.1',id:env.BCI_CALENDAR_SYNC_ID,
  secret:Buffer.from(env.BCI_CALENDAR_SYNC_TOKEN_SHA256,'hex'),
  allowAll:scopeMode==='all',
  scope:{orders:ids(env.BCI_CALENDAR_SYNC_ORDERS),appointments:ids(env.BCI_CALENDAR_SYNC_APPOINTMENTS)}};
}

async function json(req){
 if(String(req.headers['content-type']||'').split(';')[0].toLowerCase()!=='application/json')throw new CalendarSyncError(415,'Expected JSON.');
 const parts=[];
 let size=0;
 for await(const chunk of req){
  size+=chunk.length;
  if(size>8192)throw new CalendarSyncError(413,'Request too large.');
  parts.push(chunk);
 }
 try{return JSON.parse(Buffer.concat(parts).toString('utf8'));}
 catch{throw new CalendarSyncError(400,'Invalid JSON.');}
}

export function calendarSyncServer(config,{load,transact,principal}){
 return http.createServer({requestTimeout:10000,headersTimeout:8000,maxHeaderSize:8192},async(req,res)=>{
  try{
   if(req.headers.origin||req.headers.cookie||Object.keys(req.headers).some(k=>k==='forwarded'||k.startsWith('x-forwarded-')||k.startsWith('cf-')))
    return send(res,403,{error:'This is a private service endpoint.'});
   const auth=req.headers.authorization;
   const token=typeof auth==='string'&&auth.startsWith('Bearer ')?auth.slice(7):'';
   if(req.headersDistinct.authorization?.length!==1||!TOKEN.test(token)||!timingSafeEqual(digest(token),config.secret))
    return send(res,401,{error:'Calendar service authentication required.'});
   if(req.headers['x-bci-calendar-id']!==config.id)return send(res,403,{error:'Wrong calendar connection.'});
   const url=new URL(req.url,'http://calendar.invalid');
   if(url.origin!=='http://calendar.invalid'||url.searchParams.size>2)return send(res,400,{error:'Invalid request.'});
   const base='/api/calendar-sync/v1';
   const path=url.pathname.slice(base.length);
   const expanded=req.headers['x-bci-calendar-scope']==='all';
   const scope={...config.scope,all:expanded&&config.allowAll};
   if(!url.pathname.startsWith(base+'/'))return send(res,404,{error:'Not found.'});
   const context=state=>{
    const actor=principal(state,config.email);
    if(!actor)throw new CalendarSyncError(403,'Calendar service operator is no longer authorized.');
    return actor;
   };
   if(req.method==='GET'&&path==='/status'){
    context(await load());
    return send(res,200,{id:config.id,version:1,...(expanded?{scope:scope.all?'all':'allowlist'}:{})});
   }
   if(req.method==='GET'&&path==='/workorders'){
    const state=await load();
    return send(res,200,{workorders:calendarSyncProjection(state,context(state),scope).workorders});
   }
   if(req.method==='GET'&&path==='/events'){
    const from=Date.parse(url.searchParams.get('start')),to=Date.parse(url.searchParams.get('end'));
    if(!Number.isFinite(from)||!Number.isFinite(to)||to<=from||to-from>458*86400000)
     return send(res,400,{error:'Choose a bounded date window.'});
    const state=await load();
    const {out}=calendarSyncProjection(state,context(state),scope);
    const events=[...out.values()].filter(item=>Date.parse(item.value.start)<to&&Date.parse(item.value.end)>from);
    if(events.length>3000)return send(res,422,{error:'Too many events. Shorten the sync window.'});
    return send(res,200,{events});
   }
   const id=path.startsWith('/events/')?decodeURIComponent(path.slice('/events/'.length)):null;
   if(id&&!EVENT_ID.test(id))return send(res,404,{error:'Not found.'});
   if(req.method==='GET'&&id){
    const state=await load(),actor=context(state);
    const item=calendarSyncProjection(state,actor,scope).out.get(id);
    if(item)return send(res,200,item);
    if(calendarSyncRemoval(state,actor,scope,id))return send(res,410,{deleted:true});
    return send(res,404,{error:'Calendar record unavailable.'});
   }
   const create=req.method==='POST'&&path==='/events';
   if(!create&&!(id&&['PATCH','DELETE'].includes(req.method)))return send(res,404,{error:'Not found.'});
   const body=await json(req);
   const event=await transact(state=>{
    const actor=context(state);
    let result;
    try{result=calendarSyncWrite(state,actor,scope,req.method,body,id);}
    catch(error){
     if(error instanceof CalendarSyncError)throw error;
     if(/conflict|schedule changed|one booking per day|unavailable|active Team/.test(error.message))
      throw new CalendarSyncError(409,'BCI rejected the booking change. Check the visit, crew and time in BCI Ops.');
     throw new CalendarSyncError(422,'BCI could not validate the booking change.');
    }
    (state.events??=[]).unshift({id:'calendar_sync_'+randomUUID(),at:new Date().toISOString(),
     action:'calendar.sync.'+req.method.toLowerCase(),actor:actor.email,reference:result?.id||id,detail:'Calendar Sync'});
    state.events=state.events.slice(0,2500);
    return result;
   });
   return send(res,create?201:200,event??{deleted:true});
  }catch(error){
   return send(res,error instanceof CalendarSyncError?error.status:500,
    {error:error instanceof CalendarSyncError?error.message:'Calendar service could not process the request.'});
  }
 });
}
