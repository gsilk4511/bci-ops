import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,randomBytes} from 'node:crypto';
import {makeNativeAuth,discardNativeAccount,invalidateNativeSessions,verifyNativeKey} from '../UserSecurity/native.js';
import {revokeAccount} from '../UserSecurity/lifecycle.js';
import {createAccountEmailChannel} from '../UserSecurity/email-channel.js';
import {documentEmailSettings} from '../Server/document-email-settings.js';

const owners=['chief@example.invalid','backup@example.invalid'];
const crew='crew@example.invalid',pass='a synthetic BCI operations passphrase',newPass='a changed and long BCI passphrase';
function totp(secret,now){
 const chars='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',bits=[...secret].map(x=>chars.indexOf(x).toString(2).padStart(5,'0')).join('');
 const key=Buffer.from(bits.match(/.{8}/g).map(x=>parseInt(x,2)));
 const tick=Buffer.alloc(8);tick.writeBigUInt64BE(BigInt(Math.floor(now/30000)));
 const digest=createHmac('sha1',key).update(tick).digest();
 return String((digest.readUInt32BE(digest[19]&15)&0x7fffffff)%1000000).padStart(6,'0');
}
function harness(){
 let state={},now=1780000000000,fail=false;
 const mail=[],roles=new Map([[owners[0],'admin'],[owners[1],'admin'],[crew,'tech']]);
 const key=randomBytes(32);
 const store={read:async()=>structuredClone(state),transact:async work=>{
  const copy=structuredClone(state),result=await work(copy);state=copy;return result;
 }};
 const auth=makeNativeAuth({store,key,owners,lookupRole:async()=>email=>roles.get(email),now:()=>now,renderQr:async uri=>uri,
  sendLink:async(email,purpose,token)=>{if(fail)throw Error('smtp test');mail.push({email,purpose,token});}});
 const act=(operation,body={},cookie)=>auth.request({operation,...body},cookie,'synthetic');
 const code=secret=>totp(secret,now);
 const next=(delta=31000)=>{now+=delta;};
 const cookie=result=>result.cookies[0].split(';')[0];
 const token=()=>mail.at(-1).token;
 const enroll=async(email,password=pass)=>{
  assert.deepEqual(await act('link-info',{token:token()}),{purpose:'invite'});
  const begin=await act('link-start',{token:token(),password});
  assert.equal(begin.setupKey,new URL(begin.qr).searchParams.get('secret'));
  assert.equal(await auth.session(cookie(begin)),null);
  assert.ok(!JSON.stringify(await store.read()).includes(begin.setupKey));
  const done=await act('setup-code',{code:code(begin.setupKey)},cookie(begin));
  assert.equal(done.codes.length,10);
  assert.ok(!JSON.stringify(await store.read()).includes(done.codes[0]));
  assert.equal(await auth.session(done.cookies[0]),null);
  assert.ok((await act('link-info',{token:token()})).error);
  return {secret:begin.setupKey,codes:done.codes};
 };
 const login=async(email,secret,password=pass)=>{
  const first=await act('password',{email,password});
  assert.equal(first.factorRequired,true);
  assert.equal(await auth.session(cookie(first)),null);
  const verified=await act('login-code',{code:code(secret)},cookie(first));
  assert.equal(verified.verified,true);
  return cookie(verified);
 };
 return {auth,act,store,key,roles,mail,token,cookie,code,next,enroll,login,failMail:()=>{fail=true;}};
}

test('two protected admins, invitation, separate emailed resets, and one-time recovery enforce mandatory TOTP',async()=>{
 const h=harness();
 const {auth,act,store,token,cookie,code,next,enroll,login}=h;
 assert.ok((await auth.issue(null,'invite',crew)).error);
 assert.ok((await auth.issue(null,'invite',crew,{consoleBootstrap:true})).error);
 assert.deepEqual(await auth.issue(null,'invite',owners[0],{consoleBootstrap:true}),{sent:true});
 const first=await enroll(owners[0]);
 next();
 const passwordOnly=await act('password',{email:owners[0],password:pass});
 assert.ok((await act('login-code',{code:code(first.secret)},cookie(passwordOnly))).error);
 assert.deepEqual(await auth.issue(null,'invite',owners[1],{consoleBootstrap:true}),{sent:true});
 await enroll(owners[1]);
 let admin=await login(owners[0],first.secret);
 assert.equal((await auth.session(admin)).user.email,owners[0]);
 assert.deepEqual(await auth.issue(admin,'invite',crew),{sent:true});
 const member=await enroll(crew);
 next();
 let memberSession=await login(crew,member.secret);
 assert.ok((await auth.issue(memberSession,'password',owners[0])).error);

 assert.deepEqual(await auth.issue(admin,'password',crew),{sent:true});
 const pwdToken=token(),targetBefore=(await store.read()).native.accounts[crew];
 assert.ok((await act('link-start',{token:pwdToken,password:newPass})).error);
 assert.ok(await auth.session(memberSession));
 next();
 const reset=await act('link-start',{token:pwdToken,password:newPass,code:code(member.secret)});
 assert.equal(reset.changed,true);assert.equal(reset.codes,undefined);
 assert.equal(await auth.session(memberSession),null);
 const targetAfter=(await store.read()).native.accounts[crew];
 assert.equal(targetAfter.secret,targetBefore.secret);assert.deepEqual(targetAfter.recovery,targetBefore.recovery);
 assert.ok((await act('link-info',{token:pwdToken})).error);
 assert.ok((await act('password',{email:crew,password:pass})).error);
 next();
 memberSession=await login(crew,member.secret,newPass);
 assert.deepEqual(await auth.issue(admin,'totp',crew),{sent:true});
 const resetTotp=token();
 assert.ok((await act('link-start',{token:resetTotp,password:pass})).error);
 const replace=await act('link-start',{token:resetTotp,password:newPass});
 assert.ok(replace.setupKey&&replace.setupKey!==member.secret);
 assert.equal(await auth.session(cookie(replace)),null);
 const done=await act('setup-code',{code:code(replace.setupKey)},cookie(replace));
 assert.equal(done.codes.length,10);
 assert.equal(await auth.session(memberSession),null);
 assert.ok((await act('link-info',{token:resetTotp})).error);
 assert.ok((await act('setup-code',{code:code(replace.setupKey)},cookie(replace))).error);

 next();
 const step=await act('password',{email:crew,password:newPass});
 assert.ok((await act('recovery-code',{code:member.codes[0]},cookie(step))).error);
 const recover=await act('recovery-code',{code:done.codes[0]},cookie(step));
 assert.ok(recover.setupKey);
 assert.equal(await auth.session(cookie(recover)),null);
 assert.ok((await act('recovery-code',{code:done.codes[0]},cookie(step))).error);
 const rotated=await act('setup-code',{code:code(recover.setupKey)},cookie(recover));
 assert.equal(rotated.codes.length,10);
 next();
 memberSession=await login(crew,recover.setupKey,newPass);
 assert.ok((await act('rotate-recovery',{code:code(recover.setupKey)},memberSession)).error);
 next();
 const replacements=await act('rotate-recovery',{code:code(recover.setupKey)},memberSession);
 assert.equal(replacements.codes.length,10);
 const firstStep=await act('password',{email:crew,password:newPass});
 assert.ok((await act('recovery-code',{code:rotated.codes[0]},cookie(firstStep))).error);
 await store.transact(s=>{revokeAccount(s,crew);discardNativeAccount(s,crew);});
 assert.equal(await auth.session(memberSession),null);
 assert.ok((await act('password',{email:crew,password:newPass})).error);
 assert.doesNotThrow(()=>verifyNativeKey(Object.create(null),h.key));
 assert.throws(()=>verifyNativeKey((targetAfter.secret?{native:{accounts:{[crew]:targetAfter}}}:{}),randomBytes(32)));
});

test('email failure preserves credentials and the previous unredeemed link; old admin step-up expires',async()=>{
 const h=harness();
 for(const owner of owners){await h.auth.issue(null,'invite',owner,{consoleBootstrap:true});const result=await h.enroll(owner);if(owner===owners[0])h.secret=result.secret;}
 h.next();const admin=await h.login(owners[0],h.secret);
 await h.auth.issue(admin,'invite',crew);
 const first=h.token();
 h.failMail();
 assert.match((await h.auth.issue(admin,'invite',crew)).error,/Could not send/);
 assert.deepEqual(await h.act('link-info',{token:first}),{purpose:'invite'});
 h.next(11*60000);
 assert.match((await h.auth.issue(admin,'invite',crew)).error,/fresh authenticator/);
 assert.deepEqual(await h.act('step-up',{code:h.code(h.secret)},admin),{verified:true});
 assert.match((await h.auth.issue(admin,'invite',crew)).error,/Could not send/);
 h.next(24*60*60000);
 assert.ok((await h.act('link-info',{token:first})).error);
 await h.store.transact(s=>invalidateNativeSessions(s,owners[0]));
 assert.equal(await h.auth.session(admin),null);
});

test('account mail uses only the selected approved invoice sender and recipient',async()=>{
 const sent=[];
 const env={BCI_WORK_ORDER_EMAIL_PROVIDER:'microsoft365',BCI_WORK_ORDER_EMAIL_ENABLED:'NO',
  BCI_DOCUMENT_EMAIL_SETTINGS:'on',BCI_WORK_ORDER_EMAIL_FROM:'invoice@example.invalid',
  BCI_DOCUMENT_EMAIL_ALLOWED_SENDERS:'selected@example.invalid',
  BCI_DOCUMENT_EMAIL_ALLOWED_OFFICES:'accounting@example.invalid'};
 const transport=config=>config.BCI_WORK_ORDER_EMAIL_ENABLED==='YES'?{
  sendPacket:async(fields,attachments)=>sent.push({fields,attachments,from:config.BCI_WORK_ORDER_EMAIL_FROM})
 }:null;
 const docs=documentEmailSettings(env,{mode:'required',owners},transport);
 let state={documentEmail:{from:'selected@example.invalid',office:'accounting@example.invalid',enabled:false}};
 const account=createAccountEmailChannel({loadMailer:()=>docs.accountMailer(state)});
 const url='https://ops.example.invalid/login#'+'A'.repeat(43);
 assert.equal(docs.view(state).mailer,null,'disabling documents does not disable account recovery');
 await account.sendAccountLink(crew,'invite',url);
 assert.equal(sent[0].from,'selected@example.invalid');
 assert.deepEqual(Object.keys(sent[0].fields).sort(),['message','subject','to']);
 assert.equal(sent[0].fields.to,crew);
 assert.ok(sent[0].fields.message.includes(url));assert.ok(!sent[0].fields.subject.includes('#'));
 assert.deepEqual(sent[0].attachments,[]);
 await assert.rejects(account.sendAccountLink(crew,'totp','http://ops.example.invalid/login#'+'A'.repeat(43)));
 await assert.rejects(account.sendAccountLink('elsewhere@example.invalid\r\nBCC:a@example.invalid','password',url));
 state={documentEmail:{from:'unapproved@example.invalid'}};
 await assert.rejects(account.sendAccountLink(crew,'password',url),/approved invoice/);
 assert.equal(sent.length,1);
});
