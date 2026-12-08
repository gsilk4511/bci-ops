import {setupKeyControl,setupKeyMarkup} from './signin.js';
import {bindTheme} from './modules/theme.js';
const $=id=>document.getElementById(id);
bindTheme({root:document.documentElement,button:$('login-theme'),systemTheme:matchMedia('(prefers-color-scheme: dark)'),
 getChoice:()=>localStorage.getItem('bci-theme'),setChoice:value=>localStorage.setItem('bci-theme',value)});
const inform=message=>{const notice=$('message');notice.textContent=message;notice.hidden=!message;};
const sections=['password','factor','link','setup','complete'];
const show=id=>{for(const section of sections)$(section).hidden=section!==id;};
$('manual').innerHTML=setupKeyMarkup;
const setupKey=setupKeyControl($('manual'),inform,()=>{
 clearSetup();show(linkToken?'link':'password');inform('Setup expired. Start again. If you used a recovery code, it has already been consumed.');
});
let linkToken=location.hash.slice(1);
history.replaceState(null,'',location.pathname);
const hadLink=Boolean(linkToken);
if(!/^[A-Za-z0-9_-]{43}$/.test(linkToken))linkToken='';
function clearSetup(){setupKey.clear();$('qr').removeAttribute('src');}
function clearCodes(){$('recovery-list').querySelector('ul').replaceChildren();$('recovery-list').hidden=true;}
window.addEventListener('pagehide',()=>{clearSetup();clearCodes();linkToken='';});
window.addEventListener('pageshow',event=>{if(event.persisted)location.replace('/login');});
async function request(operation,fields={}){
 const response=await fetch('/api/native/auth',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',
  body:JSON.stringify({operation,...fields})});
 let body;
 try{body=await response.json();}catch{throw Error('Sign-in service is unavailable. Try again.');}
 if(!response.ok)throw Error(body.error||'Sign-in request failed.');
 return body;
}
function startSetup(result){
 clearSetup();$('qr').src=result.qr;setupKey.show(result.setupKey,result.setupExpiresInMs);
 show('setup');$('setup').querySelector('input').focus();
}
function complete(result){
 clearSetup();clearCodes();linkToken='';
 if(result.codes){
  const list=$('recovery-list');
  list.querySelector('ul').replaceChildren(...result.codes.map(code=>{const li=document.createElement('li');li.textContent=code;return li;}));
  list.hidden=false;
 }
 show('complete');
}
function bind(form,task){
 form.addEventListener('submit',async event=>{
  event.preventDefault();const button=form.querySelector('button');
  if(button.disabled)return;
  button.disabled=true;inform('');
  const fields=Object.fromEntries(new FormData(form));form.reset();
  try{await task(fields);}
  catch(error){inform(error.message);}
  finally{button.disabled=false;}
 });
}
bind($('password').querySelector('form'),async fields=>{
 await request('password',fields);show('factor');$('login-code').querySelector('input').focus();
});
bind($('login-code'),async fields=>{await request('login-code',fields);location.replace('/');});
bind($('recovery-code'),async fields=>startSetup(await request('recovery-code',fields)));
bind($('link').querySelector('form'),async fields=>{
 const result=await request('link-start',{...fields,token:linkToken});
 if(result.changed)complete(result);else startSetup(result);
});
bind($('setup').querySelector('form'),async fields=>complete(await request('setup-code',fields)));
if(linkToken){
 try{
  const {purpose}=await request('link-info',{token:linkToken});
  $('link-title').textContent={invite:'Set up your account',password:'Reset your password',totp:'Reset your authenticator'}[purpose];
  $('link-intro').textContent={invite:'Choose a BCI passphrase. You’ll then set up your authenticator.',password:'Choose a new passphrase and verify your current authenticator.',totp:'Enter your current BCI passphrase before pairing the new authenticator.'}[purpose];
  const password=$('link-password-label');
  password.querySelector('span').textContent=purpose==='totp'?'Current BCI passphrase':'New BCI passphrase';
  password.querySelector('input').autocomplete=purpose==='totp'?'current-password':'new-password';
  $('old-code').hidden=purpose!=='password';$('old-code').querySelector('input').required=purpose==='password';
  show('link');password.querySelector('input').focus();
 }catch(error){linkToken='';show('password');inform(error.message);}
}else{
 show('password');
 if(hadLink)inform('Invalid setup link. Ask your administrator to send a new one.');
}
