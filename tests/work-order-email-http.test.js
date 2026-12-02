import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {seed,applyAction} from '../Models/lib.js';
import {workOrderMailFields} from '../Server/work-order-mail.js';
import {workOrderPdfData} from '../Server/work-order-pdf.js';

const root=fileURLToPath(new URL('../',import.meta.url));
test('document projection includes live journal notes and excludes internal hours and job costs',()=>{
 const state=seed(),w=state.workorders[0];
 const bill={id:'bill',type:'labor',date:'2026-12-02',tech:'Worker',quantity:2,unit:'hr',rate:125,cost:99,
  name:'Lead tech',description:'Original customer-visible description'};
 const internal={...bill,id:'private',quantity:10,internalCostOnly:true,description:'Confidential labor'};
 w.entries=[{...bill,journalNote:'Updated note'},internal];
 w.closeout={at:'2026-12-02T13:00:00Z',originalEntries:[bill,internal]};
 const doc=workOrderPdfData(state,w.id);
 assert.equal(doc.journal.length,1);
 assert.equal(doc.journal[0].notes,'Updated note');
 assert.deepEqual(doc.totals.at(-1),['Total','$250.00']);
 assert.doesNotMatch(JSON.stringify(doc),/Confidential labor|Original customer-visible description|"cost"/);
 assert.equal(workOrderPdfData({...state,workorders:[{...w,internalTask:true}]},w.id),null);
});
test('work-order email validates exact one-address and anti-header-injection rules',()=>{
 const body={to:'client@example.invalid',subject:'Work order',message:'See attached.',confirmation:'SEND'};
 assert.equal(workOrderMailFields(body).to,body.to);
 for(const bad of ['a@b.test, c@d.test','Name <a@b.test>','a@b.test\r\nBcc:c@d.test'])
  assert.throws(()=>workOrderMailFields({...body,to:bad}),/one valid/);
 assert.throws(()=>workOrderMailFields({...body,subject:'Work\nBcc'}),/one line/);
 assert.throws(()=>workOrderMailFields({...body,confirmation:''}),/confirm/);
});
for(const provider of ['smtp','microsoft365'])test(provider+': preview and send routes use exactly the reviewed PDF; stale records, wrong origins and repeat sends are blocked', {timeout:20000},async()=>{
 const dir=await mkdtemp(join(tmpdir(),'bci-wo-email-')), file=join(dir,'state.json'),capture=join(dir,'mail.jsonl');
 const state=seed(),w=state.workorders[0];
 const actor={role:'admin',email:'local-admin@example.invalid'};
 Object.assign(w,{approvedAt:'2026-12-02',status:'released'});
 const entry=applyAction(state,'entry.add',{workorderId:w.id,type:'labor',catalogId:'cat_3',quantity:1,date:'2026-12-02',description:'Demo only.'},actor);
 state.workorders.push({...structuredClone(w),id:'private-work',internalTask:true});
 await writeFile(file,JSON.stringify(state));
 // In the isolated subprocess, replace SMTP with capture-only transport.
 const mock=`import nodemailer from 'nodemailer';
 import {appendFile} from 'node:fs/promises';
 nodemailer.createTransport=options=>({sendMail:async message=>{
  await appendFile(process.env.MAIL_CAPTURE,JSON.stringify({tls:options.requireTLS,from:message.from.address,to:message.to.address,
   subject:message.subject,pdf:message.attachments[0].content.toString('base64'),contentType:message.attachments[0].contentType})+'\\n');
  return {accepted:[message.to.address]};
 }});
 const request=globalThis.fetch;
 globalThis.fetch=async(url,options)=>{
  if(String(url).startsWith('https://login.microsoftonline.com/'))return Response.json({access_token:'test-only',expires_in:3600});
  if(String(url).startsWith('https://graph.microsoft.com/')){
   const message=JSON.parse(options.body).message;
   await appendFile(process.env.MAIL_CAPTURE,JSON.stringify({graph:true,from:decodeURIComponent(new URL(url).pathname.split('/')[3]),
    to:message.toRecipients[0].emailAddress.address,subject:message.subject,pdf:message.attachments[0].contentBytes,
    contentType:message.attachments[0].contentType})+'\\n');
   return new Response(null,{status:202});
  }
  return request(url,options);
 };
 await import('./Server/server.js');`;
 const child=spawn(process.execPath,['--input-type=module','-e',mock],{cwd:root,env:{PATH:process.env.PATH,
  APP_AUTH_MODE:'local',HOST:'127.0.0.1',PORT:'0',DB_PROVIDER:'json',DATA_FILE:file,MAIL_CAPTURE:capture,
  BCI_WORK_ORDER_EMAIL_ENABLED:'YES',BCI_WORK_ORDER_SMTP_HOST:'smtp.example.invalid',BCI_WORK_ORDER_SMTP_PORT:'587',
  BCI_WORK_ORDER_SMTP_USER:'test',BCI_WORK_ORDER_SMTP_PASSWORD:'test-only',BCI_WORK_ORDER_EMAIL_FROM:'work@example.invalid',
  BCI_WORK_ORDER_EMAIL_PROVIDER:provider,BCI_WORK_ORDER_GRAPH_TENANT_ID:'11111111-1111-1111-1111-111111111111',
  BCI_WORK_ORDER_GRAPH_CLIENT_ID:'22222222-2222-2222-2222-222222222222',BCI_WORK_ORDER_GRAPH_CLIENT_SECRET:'test-only'}});
 let output='';child.stdout.on('data',chunk=>{output+=chunk;});child.stderr.on('data',chunk=>{output+=chunk;});
 try{
  for(let i=0;i<120&&!/127\.0\.0\.1:\d+/.test(output)&&child.exitCode===null;i++)await sleep(30);
  const base='http://'+output.match(/127\.0\.0\.1:\d+/)?.[0];assert.ok(!base.endsWith('undefined'),output);
  const pdf=()=>fetch(base+'/api/work-order-pdf?id='+w.id);
  const post=(path,data,origin=base)=>fetch(base+path,{method:'POST',headers:{'content-type':'application/json',origin},body:JSON.stringify(data)});
  assert.equal((await fetch(base+'/api/work-order-pdf?id=private-work')).status,404);
  let p=await pdf();assert.equal(p.status,200);assert.match(p.headers.get('cache-control'),/no-store/);
  const body={workorderId:w.id,previewToken:p.headers.get('x-bci-mail-preview'),to:'client@example.invalid',subject:'Work order',message:'Demo only.',confirmation:'SEND'};
  assert.ok(body.previewToken);
  assert.equal((await post('/api/work-order-email',body,'https://unrelated.example.invalid')).status,403);
  assert.equal((await post('/api/work-order-email',{...body,confirmation:''})).status,400);
  const changed=await post('/api/action',{action:'entry.editNote',data:{workorderId:w.id,entryId:entry.id,revision:'',note:'Revised demo.'}});
  assert.equal(changed.status,200);
  assert.equal((await post('/api/work-order-email',body)).status,409);
  p=await pdf();body.previewToken=p.headers.get('x-bci-mail-preview');
  const reviewed=Buffer.from(await p.arrayBuffer());
  assert.match(reviewed.subarray(0,8).toString(),/^%PDF-/);
  const sent=await post('/api/work-order-email',body);
  assert.equal(sent.status,200);assert.equal((await sent.json()).accepted,true);
  assert.equal((await post('/api/work-order-email',body)).status,409);
  const captured=(await readFile(capture,'utf8')).trim().split('\n').map(JSON.parse);
  assert.equal(captured.length,1);
  assert.deepEqual(captured[0],{...(provider==='smtp'?{tls:true}:{graph:true}),from:'work@example.invalid',to:body.to,subject:body.subject,pdf:reviewed.toString('base64'),contentType:'application/pdf'});
  const stored=JSON.parse(await readFile(file,'utf8'));
  assert.ok(stored.events.some(ev=>ev.action==='workorder.emailPdf'&&ev.reference===w.id));
 }finally{child.kill();await rm(dir,{recursive:true,force:true});}
});
