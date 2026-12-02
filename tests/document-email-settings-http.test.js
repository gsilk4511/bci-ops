import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomBytes,sign} from 'node:crypto';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {identityId} from '../UserSecurity/enrollment.js';
import {issueSecurityToken} from '../UserSecurity/mfa.js';
import {seed} from '../Models/lib.js';

const root=fileURLToPath(new URL('../',import.meta.url));
test('User Security manages approved outbound settings without sending; recovery sessions are read/write denied', {timeout:18000},async()=>{
 const team='https://bci-test.cloudflareaccess.com',origin='https://bci.example.invalid',aud='document-email-test';
 const owner='owner@example.invalid', tech='tech@example.invalid', key=randomBytes(32);
 const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 const jwt=email=>{
  const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
  const input=encode({alg:'RS256',kid:'test'})+'.'+encode({email,sub:email,iss:team,aud,exp:Math.floor(Date.now()/1000)+120});
  return input+'.'+sign('RSA-SHA256',Buffer.from(input),privateKey).toString('base64url');
 };
 const business=seed();
 business.users=[{email:tech,role:'tech',active:true}];
 const id=identityId({email:owner,sub:owner,issuer:team});
 const recent=issueSecurityToken('session',key), recovery=issueSecurityToken('session',key), stale=issueSecurityToken('session',key);
 const now=Date.now(), session=(method,checked)=>({id,email:owner,method,checked,expires:now+3600000});
 const state={accounts:{[id]:{id,email:owner,enabled:true}},sessions:{
  [recent.digest]:session('totp',now),[recovery.digest]:session('recovery',now),[stale.digest]:session('totp',now-610000)
 }};
 const mock=`import mariadb from 'mariadb';
 let security=${JSON.stringify(state)};
 const business=${JSON.stringify(business)};
 const query=async(sql,params)=>{
  if(sql.startsWith('SELECT id FROM bci_user_security'))return [{id:1}];
  if(sql.startsWith('SELECT state_json FROM bci_user_security'))return [{state_json:JSON.stringify(security)}];
  if(sql.startsWith('SELECT state_json FROM pilot_state'))return [{state_json:JSON.stringify(business)}];
  if(sql.startsWith('UPDATE bci_user_security')){security=JSON.parse(params[0]);return {affectedRows:1};}
  throw Error('Unexpected SQL: '+sql);
 };
 const conn={query,release(){},async beginTransaction(){},async commit(){},async rollback(){}};
 mariadb.createPool=()=>({getConnection:async()=>conn,query});
 globalThis.fetch=async url=>{
  if(String(url)===${JSON.stringify(team+'/cdn-cgi/access/certs')})return Response.json({keys:[${JSON.stringify({...publicKey.export({format:'jwk'}),kid:'test'})}]});
  throw Error('Unexpected external request');
 };
 await import('./Server/server.js');`;
 const child=spawn(process.execPath,['--input-type=module','-e',mock],{cwd:root,env:{PATH:process.env.PATH,HOST:'127.0.0.1',PORT:'0',
  DB_PROVIDER:'mariadb',DB_HOST:'mock',DB_USER:'mock',DB_PASSWORD:'mock',DB_NAME:'mock',
  APP_AUTH_MODE:'cloudflare',PUBLIC_ORIGIN:origin,CF_ACCESS_TEAM_DOMAIN:team,CF_ACCESS_AUD:aud,BCI_ADMIN_EMAILS:owner,
  BCI_USER_SECURITY:'optional',BCI_MFA_ENCRYPTION_KEY:key.toString('base64url'),BCI_DOCUMENT_EMAIL_SETTINGS:'on',
  BCI_WORK_ORDER_EMAIL_ENABLED:'YES',BCI_WORK_ORDER_EMAIL_PROVIDER:'microsoft365',
  BCI_WORK_ORDER_EMAIL_FROM:'send@example.invalid',BCI_OFFICE_INVOICE_EMAIL:'office@example.invalid',BCI_DOCUMENT_EMAIL_ALLOWED_OFFICES:'billing@example.invalid',
  BCI_WORK_ORDER_GRAPH_TENANT_ID:'11111111-1111-1111-1111-111111111111',BCI_WORK_ORDER_GRAPH_CLIENT_ID:'22222222-2222-2222-2222-222222222222',
  BCI_WORK_ORDER_GRAPH_CLIENT_SECRET:'synthetic-server-secret'}});
 let output='';child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b);
 try{
  for(let n=0;n<120&&!/127\.0\.0\.1:\d+/.test(output)&&child.exitCode===null;n++)await sleep(30);
  const host=output.match(/127\.0\.0\.1:\d+/)?.[0];assert.ok(host,output);
  const get=(path,{email=owner,session,body,source=origin}={})=>fetch('http://'+host+path,{
   method:body?'POST':'GET',
   headers:{'cf-access-jwt-assertion':jwt(email),...(session?{cookie:'__Host-bci-mfa='+session.token}:{}),
    ...(body?{origin:source,'content-type':'application/json'}:{})},
   ...(body?{body:JSON.stringify(body)}:{})
  });
  const route='/api/security/document-email';
  assert.equal((await get(route)).status,403);
  assert.equal((await get(route,{email:tech})).status,403);
  assert.equal((await get(route,{session:recovery})).status,403);
  assert.equal((await get(route,{session:stale})).status,403);
  const ui=await get('/security',{session:recent});assert.match(await ui.text(),/Document email settings/);
  assert.equal((await (await get('/api/security/session',{session:recent})).json()).documentEmailAdmin,true);
  const initial=await get(route,{session:recent});assert.equal(initial.status,200,await initial.clone().text());
  assert.equal(initial.headers.get('cache-control'),'no-store');
  const data=await initial.json();
  assert.doesNotMatch(JSON.stringify(data),/synthetic-server-secret/);
  const body={revision:data.revision,enabled:true,from:data.from,office:'billing@example.invalid'};
  assert.equal((await get(route,{session:recent,body,source:'https://other.example.invalid'})).status,403);
  assert.equal((await get(route,{session:recovery,body})).status,403);
  assert.equal((await get(route,{session:recent,body:{...body,office:'outside@example.invalid'}})).status,400);
  const saved=await get(route,{session:recent,body});assert.equal(saved.status,200,await saved.clone().text());
  const settings=await saved.json();assert.equal(settings.office,body.office);
  assert.equal((await get(route,{session:recent,body})).status,409);
  const app=await get('/api/state',{session:recent});assert.equal(app.status,200,await app.clone().text());
  const projection=await app.json();
  assert.equal(projection.invoiceOfficeEmail.to,body.office);
  assert.equal(projection.invoiceOfficeEmail.revision,settings.revision);
  const stalePacket=await get('/api/invoice-office-email',{session:recent,body:{id:'draft',confirmation:'SEND',mailRevision:data.revision}});
  assert.equal(stalePacket.status,409);
  assert.match((await stalePacket.json()).error,/Email settings changed/);
  assert.doesNotMatch(JSON.stringify(projection),/synthetic-server-secret|allowedSenders|document-email-settings-changed/);
 }finally{child.kill();}
});
