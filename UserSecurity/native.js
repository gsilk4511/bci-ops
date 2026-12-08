import {createHash,randomUUID} from 'node:crypto';
import {audit} from './enrollment.js';
import {accountOffboarded,accountRevision} from './lifecycle.js';
import {hashPassword,validPassword,verifyPassword} from './password.js';
import {createTotpEnrollment,encryptTotp,decryptTotp,verifyTotp,totpQrDataUrl,createRecoveryCodes,digestRecoveryCode,issueSecurityToken,digestSecurityToken} from './mfa.js';

const minute=60_000, hour=60*minute;
const names={session:'__Host-bci-native-session',step:'__Host-bci-native-step'};
const emailOf=value=>typeof value==='string'&&value.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())?value.trim().toLowerCase():'';
const stash=state=>state.native??={accounts:{},sessions:{},steps:{},links:{},limits:{}};
const blocked=()=>({error:'Invalid or expired sign-in or setup request.'});
const unchanged=(state,email,revision)=>!accountOffboarded(state,email)&&accountRevision(state,email)===revision;
const cookie=(kind,value,maxAge=0)=>names[kind]+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+maxAge;
const cookieToken=(header,kind)=>{
 if(typeof header!=='string'||header.length>16384)return null;
 const entries=header.split(';').map(x=>x.trim()).filter(x=>x.startsWith(names[kind]+'='));
 return entries.length===1?entries[0].slice(names[kind].length+1):null;
};
const sum=(kind,token,key)=>digestSecurityToken('native-'+kind,token,key);
const mint=(data,kind,row,key,now,ttl)=>{
 const {token,digest}=issueSecurityToken('native-'+kind,key);
 data[kind==='session'?'sessions':'steps'][digest]={...row,expires:now+ttl};
 return cookie(kind,token,ttl/1000);
};
function prune(data,now){
 for(const bucket of ['sessions','steps','links','limits'])for(const [id,row] of Object.entries(data[bucket]))if(row.expires<=now)delete data[bucket][id];
}
function limit(data,id,max,now){
 const rows=data.limits;
 if(!rows[id]&&Object.keys(rows).length>=4096)return false;
 const row=rows[id]??={expires:now+10*minute,count:0};
 return ++row.count<=max;
}
function revoke(data,email){
 for(const bucket of ['sessions','steps','links'])for(const [id,row] of Object.entries(data[bucket]))if(row.email===email)delete data[bucket][id];
}
function codeFor(account,code,key,now){
 return account?.secret?verifyTotp(decryptTotp(account.secret,key,account.id),code,{now,lastCounter:account.counter??-1}):null;
}
function ready(state,owners){
 return owners.filter(email=>state.native?.accounts[email]?.secret&&!accountOffboarded(state,email)).length>=2;
}
function status(state,header,key,now,owners){
 const session=state.native?.sessions[sum('session',cookieToken(header,'session'),key)];
 const account=session&&state.native?.accounts[session.email];
 if(!session||!account?.secret||session.expires<=now||session.id!==account.id||
   !unchanged(state,session.email,session.revision)||!ready(state,owners))return null;
 return {user:{email:session.email,sub:account.id,issuer:'bci-native'},recent:session.checked+10*minute>=now,session};
}
export function invalidateNativeSessions(state,email){
 if(state.native)revoke(state.native,email);
}
export function discardNativeAccount(state,email){
 const data=state.native;if(!data)return;
 revoke(data,email);delete data.accounts[email];
}
export function verifyNativeKey(state,key){
 const record=Object.values(state.native?.accounts||{}).find(x=>x.secret);
 if(record)decryptTotp(record.secret,key,record.id);
}

export function makeNativeAuth({store,key,owners,lookupRole,sendLink,now=Date.now,renderQr=totpQrDataUrl}){
 const current=(state,header,at=now())=>status(state,header,key,at,owners);
 const session=async header=>current(await store.read(),header);
 const accountStatus=(state,email)=>Boolean(state.native?.accounts[email]?.secret);
 async function issue(header,purpose,value,{consoleBootstrap=false}={}){
  const email=emailOf(value),at=now();
  if(!email||!['invite','password','totp'].includes(purpose))return blocked();
  if(consoleBootstrap&&(purpose!=='invite'||!owners.includes(email)))return blocked();
  const roles=await lookupRole();
  if(!roles(email))return {error:'Add or enable the teammate in Team first.'};
  const row=await store.transact(state=>{
   const data=stash(state);prune(data,at);
   const actor=consoleBootstrap?{user:{email:'deployment-console'},recent:true}:current(state,header,at);
   if(!actor?.recent||!consoleBootstrap&&roles(actor.user.email)!=='admin')return {error:'An administrator must verify a fresh authenticator code.'};
   if(accountOffboarded(state,email))return blocked();
   const existing=data.accounts[email];
   if(purpose==='invite'?existing?.secret:!existing?.secret)return {error:purpose==='invite'?'Already enrolled. Use the separate reset controls.':'Not enrolled. Use Send setup invite.'};
   if(!limit(data,'issue:'+email,3,at))return {error:'Too many links issued. Try again later.'};
   const {token,digest}=issueSecurityToken('native-link',key);
   for(const [old,link] of Object.entries(data.links))if(link.email===email&&link.purpose===purpose&&!link.ready)delete data.links[old];
   data.links[digest]={email,id:existing?.id??randomUUID(),purpose,revision:accountRevision(state,email),
    expires:at+(purpose==='invite'?24*hour:30*minute),ready:false,attempts:0};
   return {token,digest,actor:actor.user.email};
  });
  if(row.error)return row;
  try{await sendLink(email,purpose,row.token);}
  catch{
   await store.transact(state=>{delete stash(state).links[row.digest];});
   return {error:'Could not send account email. Existing credentials were not changed.'};
  }
  return store.transact(state=>{
   const data=stash(state),link=data.links[row.digest];
   if(!link||!unchanged(state,email,link.revision)||link.expires<=now())return {error:'This link was superseded. Send a new one.'};
   for(const [id,other] of Object.entries(data.links))if(id!==row.digest&&other.email===email&&other.purpose===purpose)delete data.links[id];
   link.ready=true;
   audit(state,'native-'+purpose+'-sent',row.actor,at,email);
   return {sent:true};
  });
 }
 async function request(body,header,source='proxy'){
  const at=now(),op=body.operation;
  const roles=await lookupRole();
  if(op==='logout'){
   await store.transact(state=>{const data=stash(state);delete data.sessions[sum('session',cookieToken(header,'session'),key)];delete data.steps[sum('step',cookieToken(header,'step'),key)];});
   return {cookies:[cookie('session',''),cookie('step','')],signedOut:true};
  }
  if(op==='step-up'||op==='rotate-recovery')return store.transact(state=>{
   const data=stash(state);prune(data,at);
   const auth=current(state,header,at),email=auth?.user.email,role=roles(email);
   if(!email||!role||(op==='step-up'&&role!=='admin')||!limit(data,'step-up:'+email,10,at))return blocked();
   const account=data.accounts[email],counter=codeFor(account,body.code,key,at);
   if(counter===null)return blocked();
   account.counter=counter;auth.session.checked=at;
   if(op==='rotate-recovery'){
    const recovery=createRecoveryCodes(key);account.recovery=recovery.digests;
    for(const [id,step] of Object.entries(data.steps))if(step.email===email&&step.purpose==='recover')delete data.steps[id];
    audit(state,'native-recovery-codes-replaced',email,at);
    return {codes:recovery.codes};
   }
   audit(state,'native-admin-reverified',email,at);
   return {verified:true};
  });
  if(op==='password'){
   const email=emailOf(body.email), sourceKey=createHash('sha256').update(String(source).slice(0,120)).digest('hex');
   const reserved=await store.transact(state=>{
    const data=stash(state);prune(data,at);
    if(!limit(data,'source:'+sourceKey,90,at)||!limit(data,'global',240,at)||!limit(data,'password:'+email,8,at))return false;
    const account=data.accounts[email];
    if(!roles(email)||accountOffboarded(state,email)||!account?.secret)return {};
    return {id:account.id,digest:account.password,revision:accountRevision(state,email)};
   });
   if(!reserved)return blocked();
   if(!await verifyPassword(body.password,reserved.digest))return blocked();
   return store.transact(state=>{
    const data=stash(state),account=data.accounts[email];
    if(!unchanged(state,email,reserved.revision)||account?.id!==reserved.id||account?.password!==reserved.digest)return blocked();
    return {factorRequired:true,cookies:[mint(data,'step',{purpose:'login',email,id:account.id,revision:reserved.revision,attempts:0},key,at,5*minute)]};
   });
  }
  if(op==='login-code'||op==='recovery-code')return store.transact(async state=>{
   const data=stash(state);prune(data,at);
   const id=sum('step',cookieToken(header,'step'),key),step=data.steps[id];
   if(!step||step.purpose!=='login'||!roles(step.email)||!unchanged(state,step.email,step.revision)||
     ++step.attempts>6||!limit(data,'factor:'+step.email,12,at))return blocked();
   const account=data.accounts[step.email];
   if(account?.id!==step.id||!account.secret)return blocked();
   if(op==='login-code'){
    const counter=codeFor(account,body.code,key,at);
    if(counter===null||!ready(state,owners))return blocked();
    account.counter=counter;delete data.steps[id];
    audit(state,'native-signin',step.email,at);
    return {verified:true,cookies:[mint(data,'session',{email:step.email,id:step.id,revision:step.revision,checked:at},key,at,8*hour),cookie('step','')]};
   }
   const hash=digestRecoveryCode(body.code,key),index=hash?account.recovery.indexOf(hash):-1;
   if(index<0)return blocked();
   const {secret,uri}=createTotpEnrollment(step.email),qr=await renderQr(uri);
   account.recovery.splice(index,1);delete data.steps[id];
   audit(state,'native-recovery-code-used',step.email,at);
   return {qr,setupKey:secret,setupExpiresInMs:5*minute,cookies:[mint(data,'step',{...step,purpose:'recover',pending:encryptTotp(secret,key,account.id),attempts:0},key,at,5*minute)]};
  });
  if(op==='link-info'||op==='link-start'){
   const digest=sum('link',body.token,key);
   const valid=(state,link)=>link?.ready&&link.expires>at&&roles(link.email)&&unchanged(state,link.email,link.revision);
   if(op==='link-info'){
    const state=await store.read(),link=state.native?.links[digest];
    return valid(state,link)?{purpose:link.purpose}:blocked();
   }
   const reserved=await store.transact(state=>{
    const data=stash(state);prune(data,at);const link=data.links[digest];
    if(!valid(state,link)||++link.attempts>8)return blocked();
    const account=data.accounts[link.email];
    if(link.purpose==='invite'?account?.secret:account?.id!==link.id)return blocked();
    return {link:{...link},password:account?.password};
   });
   if(reserved.error)return reserved;
   const {link}=reserved;
   if(link.purpose==='totp'&&!await verifyPassword(body.password,reserved.password))return blocked();
   if(link.purpose!=='totp'&&!validPassword(body.password))return {error:'Use a passphrase of at least 15 characters.'};
   const password=link.purpose==='totp'?undefined:await hashPassword(body.password);
   return store.transact(async state=>{
    const data=stash(state),latest=data.links[digest],account=data.accounts[link.email];
    if(!valid(state,latest)||latest.id!==link.id||account?.password!==reserved.password)return blocked();
    if(link.purpose==='password'){
     const counter=codeFor(account,body.code,key,at);
     if(counter===null)return blocked();
     account.counter=counter;account.password=password;
     revoke(data,link.email);audit(state,'native-password-reset',link.email,at);
     return {changed:true,cookies:[cookie('session',''),cookie('step','')]};
    }
    const {secret,uri}=createTotpEnrollment(link.email),qr=await renderQr(uri);
    const stage={purpose:link.purpose,email:link.email,id:link.id,revision:link.revision,link:digest,password,
     pending:encryptTotp(secret,key,link.id),attempts:0};
    return {qr,setupKey:secret,setupExpiresInMs:5*minute,cookies:[mint(data,'step',stage,key,at,5*minute)]};
   });
  }
  if(op==='setup-code')return store.transact(state=>{
   const data=stash(state);prune(data,at);
   const step=data.steps[sum('step',cookieToken(header,'step'),key)];
   if(!step||!['invite','totp','recover'].includes(step.purpose)||!roles(step.email)||
    !unchanged(state,step.email,step.revision)||++step.attempts>6||!limit(data,'factor:'+step.email,12,at))return blocked();
   const old=data.accounts[step.email],link=step.link&&data.links[step.link];
   if(step.purpose!=='recover'&&(!link?.ready||link.expires<=at||link.email!==step.email||link.id!==step.id))return blocked();
   if(step.purpose==='invite'?old?.secret:old?.id!==step.id)return blocked();
   const counter=verifyTotp(decryptTotp(step.pending,key,step.id),body.code,{now:at});
   if(counter===null)return blocked();
   const codes=createRecoveryCodes(key);
   data.accounts[step.email]={id:step.id,password:step.password??old.password,secret:step.pending,counter,recovery:codes.digests};
   revoke(data,step.email);
   audit(state,'native-authenticator-'+step.purpose,step.email,at);
   return {changed:true,codes:codes.codes,cookies:[cookie('session',''),cookie('step','')]};
  });
  return blocked();
 }
 return {session,current,issue,request,accountStatus};
}
