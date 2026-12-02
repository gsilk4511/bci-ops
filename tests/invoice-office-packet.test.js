import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {applyAction,seed} from '../Models/lib.js';
import {deposits} from '../Models/project-workflow.js';
import {recordPrincipal,scopeState,authorizeRecordAction} from '../Models/record-scope.js';

const root=fileURLToPath(new URL('../',import.meta.url));
const actor={role:'admin',email:'local-admin@example.invalid'};
function setup(){
 const state=seed(),first=state.workorders[0],p=state.projects[0];
 const second=applyAction(state,'workorder.create',{projectId:p.id,description:'Demo scope 2'},actor);
 for(const [i,w] of [first,second].entries()){
  Object.assign(w,{approvedAt:'2026-12-02',status:'released'});
  applyAction(state,'entry.add',{workorderId:w.id,type:'labor',catalogId:'cat_3',quantity:1+i,date:'2026-12-02',description:'Demo scope '+(i+1)},actor);
  applyAction(state,'workorder.close',{workorderId:w.id},actor);
  applyAction(state,'workorder.review',{workorderId:w.id},actor);
 }
 return {state,first,second,p,options:{workorderIds:[first.id,second.id],layout:'itemized'}};
}
test('prepare reserves only the packet; recheck and record one QuickBooks number on all orders',()=>{
 const {state,first,second,p,options}=setup();
 const go=(action,data)=>applyAction(state,action,data,actor);
 go('billing.deposit',{projectId:p.id,amount:30,kind:'received',reference:'DEP-CHECK'});
 const draft=go('invoice.prepare',{...options,depositCredit:20});
 assert.match(draft.reference,/^BCI-/);
 assert.equal(first.invoice,null);assert.equal(second.invoice,null);
 assert.equal(first.status,'reviewed');assert.equal(deposits(p).remaining,30);
 assert.throws(()=>go('invoice.record',{workorderId:first.id,number:'QB-01'}),/existing BCI invoice/);
 assert.throws(()=>go('invoice.group',{...options,number:'QB-01'}),/existing BCI invoice/);
 const done=go('invoice.link',{id:draft.id,number:'QB-671'});
 assert.equal(done.bciReference,draft.reference);
 assert.equal(first.invoice.number,'QB-671');assert.equal(second.invoice.number,'QB-671');
 assert.equal(first.invoice.groupId,second.invoice.groupId);
 assert.equal(deposits(p).remaining,10);
 assert.equal(state.projectInvoiceDrafts.length,0);
});
test('scoped users cannot see or use another office packet or stale work order totals',()=>{
 const {state,first,options}=setup();
 const draft=applyAction(state,'invoice.prepare',options,actor);
 const permissions=['invoice.group','finance.view','invoices.view','workorders.view'];
 const office=recordPrincipal(state,{email:'office@example.invalid'},'office',permissions,{workorders:'own'});
 assert.equal(scopeState(state,office).projectInvoiceDrafts.length,0);
 assert.throws(()=>authorizeRecordAction(state,office,'invoice.link',{id:draft.id}),/outside/);
 first.entries[0].quantity=2;
 assert.throws(()=>applyAction(state,'invoice.link',{id:draft.id,number:'QB-1'},actor),/changed/);
 assert.equal(first.invoice,null);
 applyAction(state,'invoice.discard',{id:draft.id,confirmation:'DISCARD'},actor);
 assert.equal(state.projectInvoiceDrafts.length,0);
});
for(const provider of ['smtp','microsoft365'])test(provider+': HTTP handoff emails one invoice and both work-order PDFs, then links without a second email', {timeout:20000},async()=>{
 const {state,first,second,options}=setup();
 const dir=await mkdtemp(join(tmpdir(),'bci-invoice-packet-')),file=join(dir,'state.json'),capture=join(dir,'packet.jsonl');
 await writeFile(file,JSON.stringify(state));
 const mock=`import nodemailer from 'nodemailer';
 import {appendFile} from 'node:fs/promises';
 nodemailer.createTransport=()=>({sendMail:async message=>{
  await appendFile(process.env.MAIL_CAPTURE,JSON.stringify({to:message.to.address,subject:message.subject,text:message.text,
   files:message.attachments.map(file=>[file.filename,file.contentType,file.content.subarray(0,5).toString()])})+'\\n');
  return {accepted:[message.to.address]};
 }});
 let attempts=0;
 globalThis.fetch=async(url,options)=>{
  if(String(url).startsWith('https://login.microsoftonline.com/'))return Response.json({access_token:'test-only',expires_in:3600});
  if(!String(url).startsWith('https://graph.microsoft.com/'))throw Error('Unexpected external fetch');
  if(++attempts===1)return new Response(null,{status:429,headers:{'Retry-After':'1'}});
  const message=JSON.parse(options.body).message;
  await appendFile(process.env.MAIL_CAPTURE,JSON.stringify({to:message.toRecipients[0].emailAddress.address,
   subject:message.subject,text:message.body.content,files:message.attachments.map(file=>
    [file.name,file.contentType,Buffer.from(file.contentBytes,'base64').subarray(0,5).toString()])})+'\\n');
  return new Response(null,{status:202});
 };
 await import('./Server/server.js');`;
 const p=spawn(process.execPath,['--input-type=module','-e',mock],{cwd:root,env:{PATH:process.env.PATH,APP_AUTH_MODE:'local',
  HOST:'127.0.0.1',PORT:'0',DB_PROVIDER:'json',DATA_FILE:file,MAIL_CAPTURE:capture,
  BCI_WORK_ORDER_EMAIL_ENABLED:'YES',BCI_WORK_ORDER_SMTP_HOST:'smtp.example.invalid',BCI_WORK_ORDER_SMTP_PORT:'587',
  BCI_WORK_ORDER_SMTP_USER:'test',BCI_WORK_ORDER_SMTP_PASSWORD:'test-only',BCI_WORK_ORDER_EMAIL_FROM:'work@example.invalid',
  BCI_OFFICE_INVOICE_EMAIL:'office@example.invalid',BCI_WORK_ORDER_EMAIL_PROVIDER:provider,
  BCI_WORK_ORDER_GRAPH_TENANT_ID:'11111111-1111-1111-1111-111111111111',BCI_WORK_ORDER_GRAPH_CLIENT_ID:'22222222-2222-2222-2222-222222222222',
  BCI_WORK_ORDER_GRAPH_CLIENT_SECRET:'test-only'}});
 let log='';p.stdout.on('data',b=>log+=b);p.stderr.on('data',b=>log+=b);
 try{
  for(let i=0;i<120&&!/127\.0\.0\.1:\d+/.test(log)&&p.exitCode===null;i++)await sleep(30);
  const base='http://'+log.match(/127\.0\.0\.1:\d+/)?.[0];assert.ok(!base.endsWith('undefined'),log);
  const post=(path,body,origin=base)=>fetch(base+path,{method:'POST',headers:{'content-type':'application/json',origin},body:JSON.stringify(body)});
  const act=(action,data)=>post('/api/action',{action,data});
  let r=await act('invoice.prepare',options);assert.equal(r.status,200,await r.clone().text());
  const {id,reference}=(await r.json()).result;
  r=await fetch(base+'/api/invoice-packet?id='+id+'&file='+second.id);
  assert.equal(r.status,200);assert.equal(Buffer.from(await r.arrayBuffer()).subarray(0,5).toString(),'%PDF-');
  assert.equal((await fetch(base+'/api/invoice-packet?id='+id+'&file=wrong')).status,404);
  const edited=provider==='microsoft365'?{subject:'Reviewed invoice '+reference,message:'Please process this reviewed packet.'}:{};
  const payload={id,confirmation:'SEND',to:'override@example.invalid',...edited};
  assert.equal((await post('/api/invoice-office-email',payload,'https://other.example.invalid')).status,403);
  assert.equal((await post('/api/invoice-office-email',{id,confirmation:'no'})).status,400);
  if(provider==='microsoft365'){
   assert.equal((await post('/api/invoice-office-email',{...payload,subject:'Invalid\nsubject'})).status,400);
   const rejected=await post('/api/invoice-office-email',payload);
   assert.equal(rejected.status,429,await rejected.clone().text());
   assert.equal(JSON.parse(await readFile(file,'utf8')).projectInvoiceDrafts[0].handoff,undefined);
  }
  r=await post('/api/invoice-office-email',payload);assert.equal(r.status,200,await r.clone().text());
  assert.equal((await post('/api/invoice-office-email',payload)).status,409);
  const [record]=JSON.parse('['+(await readFile(capture,'utf8')).trim().split('\n').join(',')+']');
  assert.equal(record.to,'office@example.invalid');assert.ok(record.subject.includes(reference));
  if(provider==='microsoft365'){
   assert.equal(record.subject,edited.subject);
   assert.equal(record.text,edited.message);
  }else assert.match(record.text,/email section[\s\S]*QuickBooks invoice number/);
  assert.equal(record.files.length,3);
  assert.ok(record.files.every(row=>row[1]==='application/pdf'&&row[2]==='%PDF-'));
  let stored=JSON.parse(await readFile(file,'utf8'));
  assert.ok(stored.workorders.every(w=>!w.invoice));assert.equal(stored.projectInvoiceDrafts[0].handoff.status,'accepted');
  r=await act('invoice.link',{id,number:'QB-123'});assert.equal(r.status,200,await r.clone().text());
  stored=JSON.parse(await readFile(file,'utf8'));
  assert.deepEqual([first,second].map(order=>[order.id,stored.workorders.find(w=>w.id===order.id).invoice.number]),[[first.id,'QB-123'],[second.id,'QB-123']]);
  assert.equal(stored.projectInvoices[0].officeHandoff.status,'accepted');
 }finally{p.kill();await rm(dir,{recursive:true,force:true});}
});
