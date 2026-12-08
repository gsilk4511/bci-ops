import {createHash,randomUUID} from 'node:crypto';
import {audit} from '../UserSecurity/enrollment.js';
import {mailAddress,workOrderMailTransport} from './work-order-mail.js';

const address=value=>mailAddress(value)?.toLowerCase()||'';
const addresses=(initial,list)=>[...new Set([initial,...String(list||'').split(',')].map(address).filter(Boolean))];

export function documentEmailSettings(env,security,transport=workOrderMailTransport){
 const managed=env.BCI_DOCUMENT_EMAIL_SETTINGS==='on'&&security.mode!=='off'&&security.owners.length>0;
 const provider=env.BCI_WORK_ORDER_EMAIL_PROVIDER||'smtp';
 const initialFrom=address(env.BCI_WORK_ORDER_EMAIL_FROM), initialOffice=address(env.BCI_OFFICE_INVOICE_EMAIL);
 const senders=addresses(initialFrom,managed&&provider==='microsoft365'?env.BCI_DOCUMENT_EMAIL_ALLOWED_SENDERS:'');
 const offices=addresses(initialOffice,managed?env.BCI_DOCUMENT_EMAIL_ALLOWED_OFFICES:'');
 const fingerprint=createHash('sha256').update(JSON.stringify([provider,initialFrom,initialOffice,senders,offices,env.BCI_WORK_ORDER_EMAIL_ENABLED])).digest('hex');
 const mailers=new Map();
 const fallback=transport(env);
 function mailerFor(from){
  if(!senders.includes(from))return null;
  if(!mailers.has(from))mailers.set(from,transport({...env,BCI_WORK_ORDER_EMAIL_ENABLED:'YES',BCI_WORK_ORDER_EMAIL_FROM:from}));
  return mailers.get(from);
 }
 // Account mail shares the approved sender and transport, not invoice delivery controls or recipients.
 function accountMailer(state){
  return mailerFor(managed?(state?.documentEmail?.from??initialFrom):initialFrom);
 }
 function view(state){
  if(!managed)return {mailer:fallback,office:mailAddress(env.BCI_OFFICE_INVOICE_EMAIL),revision:null};
  const saved=state?.documentEmail;
  const from=saved?.from??initialFrom;
  const office=saved?.office??initialOffice;
  const enabled=saved?.enabled??(env.BCI_WORK_ORDER_EMAIL_ENABLED==='YES');
  const approvedFrom=senders.includes(from);
  return {
   from:approvedFrom?from:'', office:offices.includes(office)?office:'', enabled,
   mailer:enabled&&approvedFrom?mailerFor(from):null,revision:fingerprint+':'+(saved?.revision||'default')
  };
 }
 function describe(state){
  const v=view(state);
  return {from:v.from,office:v.office,enabled:v.enabled,available:Boolean(v.mailer),revision:v.revision,provider,senders,offices};
 }
 function allowed(user,role,auth,gate){
  return managed&&gate&&role==='admin'&&security.owners.includes(user.email)&&auth.allowed&&auth.recent;
 }
 function change(state,input,user){
  if(Object.keys(input).some(key=>!['enabled','from','office','revision'].includes(key)))return {status:400,error:'Unexpected email setting.'};
  if(input.revision!==view(state).revision)return {status:409,error:'Email settings changed. Reload before saving.'};
  const {enabled,from,office}=input;
  if(typeof enabled!=='boolean'||typeof from!=='string'||typeof office!=='string'||
   (from!==''&&!senders.includes(from))||(enabled&&!senders.includes(from))||
   (office!==''&&!offices.includes(office)))return {status:400,error:'Select approved mailboxes.'};
  if(enabled){
   if(!mailerFor(from))return {status:400,error:'Configure the outbound credentials on the server before enabling email.'};
  }
  state.documentEmail={enabled,from,office,revision:randomUUID()};
  audit(state,'document-email-settings-changed',user.email,Date.now(),
   (enabled?'enabled':'disabled')+'; from '+(from||'none')+'; office '+(office||'none'));
  return {status:200,settings:describe(state)};
 }
 return {managed,view,describe,allowed,change,accountMailer};
}
