import assert from 'node:assert/strict';
import {createHmac,randomBytes,randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import test from 'node:test';
import {seed} from '../Models/lib.js';
import {hashPassword} from '../UserSecurity/password.js';
import {createTotpEnrollment,encryptTotp} from '../UserSecurity/mfa.js';

function totp(secret,time){
 const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',bits=[...secret].map(x=>alphabet.indexOf(x).toString(2).padStart(5,'0')).join('');
 const bytes=Buffer.from(bits.match(/.{8}/g).map(x=>parseInt(x,2)));
 const tick=Buffer.alloc(8);tick.writeBigUInt64BE(BigInt(Math.floor(time/30000)));
 const d=createHmac('sha1',bytes).update(tick).digest();
 return String((d.readUInt32BE(d[19]&15)&0x7fffffff)%1000000).padStart(6,'0');
}

test('native HTTP serves Team invitations and protected login without relying on Cloudflare or external delivery',{timeout:18000},async()=>{
 const tmp=await mkdtemp(join(tmpdir(),'bci-native-http-'));
 const owners=['owner@example.invalid','backup@example.invalid'],crew='tech@example.invalid';
 const origin='https://bci.example.invalid',password='synthetic long owner passphrase',key=randomBytes(32);
 const business=seed();business.users=[{email:crew,role:'tech',active:true}];
 const native={accounts:{},sessions:{},steps:{},links:{},limits:{}}, secrets={};
 const hash=await hashPassword(password);
 for(const email of owners){
  const id=randomUUID(),{secret}=createTotpEnrollment(email);secrets[email]=secret;
  native.accounts[email]={id,password:hash,secret:encryptTotp(secret,key,id),counter:-1,recovery:[]};
 }
 const db=join(tmp,'state.json'),mail=join(tmp,'mail.jsonl');
 let child;
 try{
  await writeFile(db,JSON.stringify({business,security:{native}}));
  const mariadb=join(tmp,'mariadb.mjs'),smtp=join(tmp,'smtp.mjs'),loader=join(tmp,'loader.mjs');
  await writeFile(mariadb,`
    import {readFileSync} from 'node:fs';
    const state=JSON.parse(readFileSync(${JSON.stringify(db)},'utf8'));
    const query=async(sql,args)=>{
     if(sql.startsWith('SELECT id FROM bci_user_security'))return [{id:1}];
     if(sql.startsWith('SELECT state_json FROM bci_user_security'))return [{state_json:JSON.stringify(state.security)}];
     if(sql.startsWith('SELECT state_json FROM pilot_state'))return [{state_json:JSON.stringify(state.business)}];
     if(sql.startsWith('UPDATE bci_user_security')){state.security=JSON.parse(args[0]);return {affectedRows:1};}
     throw Error('Unexpected mock query');
    };
    export default {createPool:()=>({query,getConnection:async()=>({query,beginTransaction:async()=>{},commit:async()=>{},rollback:async()=>{},release(){}})})};
  `);
  await writeFile(smtp,`
    import {appendFileSync} from 'node:fs';
    export default {createTransport:()=>({sendMail:async message=>{
      appendFileSync(${JSON.stringify(mail)},JSON.stringify(message)+'\\n',{mode:0o600});return {accepted:[message.to.address]};
    }})};
  `);
  await writeFile(loader,`export async function resolve(specifier,context,next){
    if(specifier==='mariadb')return {url:${JSON.stringify(pathToFileURL(mariadb).href)},shortCircuit:true};
    if(specifier==='nodemailer')return {url:${JSON.stringify(pathToFileURL(smtp).href)},shortCircuit:true};
    return next(specifier,context);
  }`);
  child=spawn(process.execPath,['--experimental-loader',loader,fileURLToPath(new URL('../Server/server.js',import.meta.url))],{env:{
    PATH:process.env.PATH,APP_AUTH_MODE:'native',BCI_USER_SECURITY:'required',BCI_APP_SIGNIN:'off',
    BCI_ADMIN_EMAILS:owners.join(','),PUBLIC_ORIGIN:origin,BCI_MFA_ENCRYPTION_KEY:key.toString('base64url'),
    HOST:'127.0.0.1',PORT:'0',DB_PROVIDER:'mariadb',DB_HOST:'mock',DB_USER:'mock',DB_PASSWORD:'mock',DB_NAME:'mock',
    BCI_WORK_ORDER_EMAIL_PROVIDER:'smtp',BCI_WORK_ORDER_SMTP_HOST:'smtp.example.invalid',BCI_WORK_ORDER_SMTP_PORT:'587',
    BCI_WORK_ORDER_SMTP_USER:'synthetic',BCI_WORK_ORDER_SMTP_PASSWORD:'synthetic',BCI_WORK_ORDER_EMAIL_FROM:'invoice@example.invalid'
  }});
  let log='';
  child.stdout.on('data',value=>{log+=value;});child.stderr.on('data',value=>{log+=value;});
  for(let i=0;i<130&&!/127\.0\.0\.1:\d+/.test(log)&&child.exitCode===null;i++)await sleep(30);
  const address=log.match(/127\.0\.0\.1:\d+/)?.[0];
  assert.ok(address,log);
  const get=(path,cookie)=>fetch('http://'+address+path,{redirect:'manual',headers:cookie?{cookie}:{}});
  const post=(path,body,cookie,from=origin)=>fetch('http://'+address+path,{method:'POST',
   headers:{'content-type':'application/json',origin:from,...(cookie?{cookie}:{})},body:JSON.stringify(body)});
  const auth=(operation,body={},cookie)=>post('/api/native/auth',{operation,...body},cookie);
  const firstCookie=response=>response.headers.getSetCookie()[0].split(';')[0];
  assert.equal((await get('/')).headers.get('location'),'/login');
  const loginPage=await get('/login');
  assert.match(loginPage.headers.get('content-security-policy'),/script-src 'self'/);
  const html=await loginPage.text();
  assert.match(html,/BCI passphrase/);
  assert.match(html,/class="brand"/);
  assert.match(html,/href="\/app.css"/);
  for(const asset of ['/app.css','/native-login.css','/modules/theme.js','/logo.png']){
   const result=await get(asset);
   assert.equal(result.status,200,asset);
  }
  assert.equal((await get('/app.js')).status,401);
  assert.equal((await get('/index.html')).status,401);
  assert.equal((await get('/api/state')).status,401);
  assert.equal((await post('/api/native/auth',{operation:'password'},null,'https://elsewhere.example.invalid')).status,400);
  assert.equal((await post('/api/team/account-access',{email:crew,operation:'invite'})).status,401);
  const step=await auth('password',{email:owners[0],password});
  assert.equal(step.status,200);
  assert.equal((await get('/api/state',firstCookie(step))).status,401);
  const signed=await auth('login-code',{code:totp(secrets[owners[0]],Date.now())},firstCookie(step));
  assert.equal(signed.status,200,await signed.clone().text());
  assert.match(signed.headers.getSetCookie()[0],/Secure; HttpOnly; SameSite=Strict/);
  const admin=firstCookie(signed);
  const state=await (await get('/api/state',admin)).json();
  assert.equal(state.nativeLogin,true);
  assert.deepEqual(state.nativeAccounts,owners);
  assert.ok(!JSON.stringify(state).includes(secrets[owners[0]]));
  const sent=await post('/api/team/account-access',{operation:'invite',email:crew},admin);
  assert.equal(sent.status,200,await sent.clone().text());
  assert.deepEqual(await sent.json(),{sent:true});
  const delivered=JSON.parse((await readFile(mail,'utf8')).trim());
  assert.equal(delivered.to.address,crew);
  assert.equal(delivered.envelope.from,'invoice@example.invalid');
  assert.equal(delivered.attachments,undefined);
  const token=delivered.text.match(/\/login#([A-Za-z0-9_-]{43})/)[1];
  assert.deepEqual(await (await auth('link-info',{token})).json(),{purpose:'invite'});
  const setup=await auth('link-start',{token,password:'synthetic long crew passphrase'});
  assert.equal(setup.status,200,await setup.clone().text());
  assert.equal(setup.headers.get('cache-control'),'no-store');
  const enrollment=await setup.json();
  assert.equal(enrollment.setupKey.length,32);
  assert.match(enrollment.qr,/^data:image\/png;base64,/);
  assert.equal((await get('/api/state',firstCookie(setup))).status,401);
  const confirmed=await auth('setup-code',{code:totp(enrollment.setupKey,Date.now())},firstCookie(setup));
  assert.equal(confirmed.status,200,await confirmed.clone().text());
  const done=await confirmed.json();
  assert.equal(done.codes.length,10);assert.equal(done.setupKey,undefined);
  assert.equal((await auth('link-info',{token})).status,400);
  for(const operation of ['password','totp']){
   const reset=await post('/api/team/account-access',{operation,email:crew},admin);
   assert.deepEqual(await reset.json(),{sent:true});
  }
  const messages=(await readFile(mail,'utf8')).trim().split('\n').map(JSON.parse);
  assert.match(messages[1].subject,/password/);assert.match(messages[2].subject,/authenticator/);
  const logout=await post('/api/signout',{},admin);
  assert.deepEqual(await logout.json(),{redirect:'/signed-out'});
  assert.equal((await get('/api/state',admin)).status,401);
 }finally{
  if(child&&child.exitCode===null){const exited=once(child,'exit');child.kill();await exited;}
  await rm(tmp,{recursive:true,force:true});
 }
});
