import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {applyAction,seed} from '../Models/lib.js';
import {officeHandoffRevision} from '../public/modules/invoice-office-readiness.js';
import {visibleState} from '../Models/visibility.js';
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
test('only a confirmed handoff stages a packet and a pending resend preserves its prior acceptance',()=>{
 const {state,options}=setup();
 applyAction(state,'invoice.prepare',options,actor);
 const draft=state.projectInvoiceDrafts[0];
 const grants=['invoice.group','finance.view','invoices.view','workorders.view'];
 const staged=permissions=>visibleState(state,'admin',permissions).workorders.filter(w=>w.invoiceStaged).map(w=>w.id);
 draft.handoff={status:'uncertain'};
 assert.deepEqual(staged(grants),[]);
 draft.handoff={status:'sending',previousAccepted:{acceptedAt:'2026-12-03T01:00:00Z'}};
 assert.deepEqual(staged(grants).sort(),options.workorderIds.slice().sort());
 assert.deepEqual(staged(['workorders.view']),[]);
 assert.ok(state.workorders.every(w=>!Object.hasOwn(w,'invoiceStaged')));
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
for(const provider of ['smtp','microsoft365'])test(provider+': HTTP handoff sends matching PDFs, allows only a freshly confirmed resend, and links without another email', {timeout:20000},async()=>{
 const {state,first,second,options}=setup();
 const dir=await mkdtemp(join(tmpdir(),'bci-invoice-packet-')),file=join(dir,'state.json'),capture=join(dir,'packet.jsonl');
 await writeFile(file,JSON.stringify(state));
 const mock=`import nodemailer from 'nodemailer';
 import {appendFile} from 'node:fs/promises';
 import {createHash} from 'node:crypto';
 const hash=content=>createHash('sha256').update(content).digest('hex');
 nodemailer.createTransport=()=>({sendMail:async message=>{
  await appendFile(process.env.MAIL_CAPTURE,JSON.stringify({to:message.to.address,subject:message.subject,text:message.text,
   files:message.attachments.map(file=>[file.filename,file.contentType,hash(file.content)])})+'\\n');
  return {accepted:[message.to.address]};
 }});
 let attempts=0;
 globalThis.fetch=async(url,options)=>{
  if(String(url).startsWith('https://login.microsoftonline.com/'))return Response.json({access_token:'test-only',expires_in:3600});
  if(!String(url).startsWith('https://graph.microsoft.com/'))throw Error('Unexpected external fetch');
  if(++attempts===1)return new Response(null,{status:429,headers:{'Retry-After':'1'}});
  const message=JSON.parse(options.body).message;
  if(message.subject==='Throttle resend')return new Response(null,{status:429,headers:{'Retry-After':'1'}});
  await appendFile(process.env.MAIL_CAPTURE,JSON.stringify({to:message.toRecipients[0].emailAddress.address,
   subject:message.subject,text:message.body.content,files:message.attachments.map(file=>
    [file.name,file.contentType,hash(Buffer.from(file.contentBytes,'base64'))])})+'\\n');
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
  const stateRows=async()=> (await fetch(base+'/api/state').then(r=>r.json())).workorders;
  assert.ok((await stateRows()).every(w=>!w.invoiceStaged),'Preparing a packet does not stage it');
  const previews=[];
  for(const selected of ['invoice',first.id,second.id]){
   r=await fetch(base+'/api/invoice-packet?id='+id+'&file='+encodeURIComponent(selected));
   assert.equal(r.status,200);
   const pdf=Buffer.from(await r.arrayBuffer());
   assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
   previews.push([r.headers.get('content-disposition').match(/filename="([^"]+)"/)[1],
    'application/pdf',createHash('sha256').update(pdf).digest('hex')]);
  }
  for(const [i,order] of [first,second].entries()){
   const regular=await fetch(base+'/api/work-order-pdf?id='+encodeURIComponent(order.id));
   assert.equal(regular.status,200);
   const hash=createHash('sha256').update(Buffer.from(await regular.arrayBuffer())).digest('hex');
   assert.equal(hash,previews[i+1][2],'Standalone work-order PDF and packet attachment match');
  }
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
   assert.ok((await stateRows()).every(w=>!w.invoiceStaged),'A rejected handoff does not stage work');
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
  assert.deepEqual(record.files,previews,'Office handoff sends the exact PDFs available to review and print');
  let stored=JSON.parse(await readFile(file,'utf8'));
  assert.ok(stored.workorders.every(w=>!w.invoice));assert.equal(stored.projectInvoiceDrafts[0].handoff.status,'accepted');
  const affected=(await stateRows()).filter(w=>[first.id,second.id].includes(w.id));
  assert.equal(affected.length,2);
  assert.ok(affected.every(w=>w.invoiceStaged&&!w.invoice&&w.status==='reviewed'));
  const prior=stored.projectInvoiceDrafts[0].handoff;
  const resend={id,confirmation:'RESEND',previousHandoff:officeHandoffRevision(prior)};
  assert.equal((await post('/api/invoice-office-email',{...resend,previousHandoff:'stale'})).status,409);
  if(provider==='microsoft365'){
   assert.equal((await post('/api/invoice-office-email',{...resend,subject:'Throttle resend',message:'Test'})).status,429);
   assert.deepEqual(JSON.parse(await readFile(file,'utf8')).projectInvoiceDrafts[0].handoff,prior);
  }
  const results=await Promise.all([post('/api/invoice-office-email',resend),post('/api/invoice-office-email',resend)]);
  assert.deepEqual(results.map(result=>result.status).sort(),[200,409]);
  assert.equal((await post('/api/invoice-office-email',resend)).status,409,'stale review cannot resend again');
  const sent=(await readFile(capture,'utf8')).trim().split('\n').map(JSON.parse);
  assert.equal(sent.length,2);
  assert.deepEqual(sent[1].files,previews);
  assert.match(sent[1].subject,/Copy of BCI invoice packet/);
  assert.match(sent[1].text,/do not create a duplicate/);
  const newest=JSON.parse(await readFile(file,'utf8')).projectInvoiceDrafts[0].handoff;
  assert.notEqual(newest.attemptId,prior.attemptId);
  assert.equal(newest.previousAccepted.attemptId,prior.attemptId);
  r=await act('invoice.link',{id,number:'QB-123'});assert.equal(r.status,200,await r.clone().text());
  stored=JSON.parse(await readFile(file,'utf8'));
  assert.deepEqual([first,second].map(order=>[order.id,stored.workorders.find(w=>w.id===order.id).invoice.number]),[[first.id,'QB-123'],[second.id,'QB-123']]);
  assert.equal(stored.projectInvoices[0].officeHandoff.status,'accepted');
  assert.ok((await stateRows()).every(w=>!w.invoiceStaged));
  assert.equal((await post('/api/invoice-office-email',{...resend,previousHandoff:newest.attemptId})).status,404);
 }finally{p.kill();await rm(dir,{recursive:true,force:true});}
});

for(const provider of ['smtp','microsoft365'])test(provider+': BCI invoices email a branded PDF and a reusable Helcim payment link', {timeout:20000},async()=>{
 const {state,first,second,options}=setup();
 const dir=await mkdtemp(join(tmpdir(),'bci-customer-invoice-'));
 const file=join(dir,'state.json'),capture=join(dir,'outbox.jsonl'),paid=join(dir,'paid');
 await writeFile(file,JSON.stringify(state));
 const mock=`
 import nodemailer from 'nodemailer';
 import {appendFile,access} from 'node:fs/promises';
 let invoice;
 nodemailer.createTransport=()=>({sendMail:async email=>{
  await appendFile(process.env.CAPTURE,JSON.stringify({to:email.to.address,subject:email.subject,html:email.html,
   files:email.attachments.map(file=>[file.filename,file.contentType,file.cid||null,file.content.subarray(0,5).toString()])})+'\\n');
  return {accepted:[email.to.address]};
 }});
 globalThis.fetch=async(url,options)=>{
  const target=new URL(url);
  if(target.origin==='https://login.microsoftonline.com')return Response.json({access_token:'test-only',expires_in:3600});
  if(target.origin==='https://graph.microsoft.com'){
   const email=JSON.parse(options.body).message;
   await appendFile(process.env.CAPTURE,JSON.stringify({to:email.toRecipients[0].emailAddress.address,subject:email.subject,
    html:email.body.content,type:email.body.contentType,files:email.attachments.map(file=>[
     file.name,file.contentType,file.isInline?file.contentId:null,Buffer.from(file.contentBytes,'base64').subarray(0,5).toString()
    ])})+'\\n');
   return new Response(null,{status:202});
  }
  if(target.origin!=='https://api.helcim.com'||options.headers['api-token']!=='helcim-fixture')throw Error('Unexpected API request');
  if(options.method==='POST'&&target.pathname==='/v2/invoices'){
   if(invoice)throw Error('Duplicate invoice creation');
   const data=JSON.parse(options.body);
   invoice={invoiceId:212,invoiceNumber:data.invoiceNumber,amount:data.lineItems[0].price,token:'helcimfixture',currency:'USD',status:'DUE'};
   return Response.json(invoice);
  }
  if(target.pathname==='/v2/invoices')return Response.json(invoice?[invoice]:[]);
  if(target.pathname!=='/v2/invoices/212')throw Error('Unexpected path');
  try{await access(process.env.PAID);invoice.status='PAID';}catch{}
  return Response.json(invoice);
 };
 await import('./Server/server.js');`;
 const proc=spawn(process.execPath,['--input-type=module','-e',mock],{cwd:root,env:{
  PATH:process.env.PATH,APP_AUTH_MODE:'local',HOST:'127.0.0.1',PORT:'0',DB_PROVIDER:'json',DATA_FILE:file,
  CAPTURE:capture,PAID:paid,BCI_HELCIM_API_TOKEN:'helcim-fixture',BCI_HELCIM_INVOICE_ORIGIN:'https://bci-fixture.myhelcim.com',
  BCI_WORK_ORDER_EMAIL_ENABLED:'YES',BCI_WORK_ORDER_SMTP_HOST:'smtp.example.invalid',BCI_WORK_ORDER_SMTP_PORT:'587',
  BCI_WORK_ORDER_SMTP_USER:'test',BCI_WORK_ORDER_SMTP_PASSWORD:'fixture',BCI_WORK_ORDER_EMAIL_FROM:'billing@example.invalid',
  BCI_WORK_ORDER_EMAIL_PROVIDER:provider,BCI_WORK_ORDER_GRAPH_TENANT_ID:'11111111-1111-1111-1111-111111111111',
  BCI_WORK_ORDER_GRAPH_CLIENT_ID:'22222222-2222-2222-2222-222222222222',BCI_WORK_ORDER_GRAPH_CLIENT_SECRET:'fixture'
 }});
 let log='';
 proc.stdout.on('data',output=>log+=output);
 proc.stderr.on('data',output=>log+=output);
 try{
  for(let i=0;i<120&&!/127\.0\.0\.1:\d+/.test(log)&&proc.exitCode===null;i++)await sleep(30);
  const host=log.match(/127\.0\.0\.1:\d+/)?.[0];
  assert.ok(host,log);
  const origin='http://'+host;
  const post=(path,data)=>fetch(origin+path,{method:'POST',headers:{'content-type':'application/json',origin},body:JSON.stringify(data)});
  const action=(name,data)=>post('/api/action',{action:name,data});
  const getState=()=>fetch(origin+'/api/state').then(response=>response.json());
  const draftResponse=await action('invoice.prepare',options);
  assert.equal(draftResponse.status,200,await draftResponse.clone().text());
  const draft=(await draftResponse.json()).result;
  const issued=await action('invoice.issue',{id:draft.id});
  assert.equal(issued.status,200,await issued.clone().text());
  const ready=await getState();
  assert.equal(ready.helcim.customerEmail.enabled,true);
  assert.equal(ready.workorders.find(row=>row.id===first.id).invoice.number,draft.reference);
  const amount=ready.helcim.invoices[first.id].due;
  assert.equal(amount,285);
  const data={workorderId:first.id,amount,to:'billing@client.example',confirmation:'SEND'};
  const send=values=>post('/api/helcim/email-invoice',values);
  const submitted=await send(data);
  assert.equal(submitted.status,200,await submitted.clone().text());
  assert.equal((await send(data)).status,400);
  const pending=await getState();
  const checkout=pending.helcim.invoices[first.id];
  assert.equal(checkout.email.status,'accepted');
  assert.equal(pending.helcimCheckouts,undefined);
  const resent=await send({...data,workorderId:second.id,previous:checkout.email.id});
  assert.equal(resent.status,200,await resent.clone().text());
  assert.equal((await action('invoice.pay',{workorderId:second.id,amount})).status,400);
  const emails=(await readFile(capture,'utf8')).trim().split('\n').map(JSON.parse);
  assert.equal(emails.length,2);
  assert.equal(emails[0].to,data.to);
  assert.equal(emails[0].subject,'BCI Elite invoice '+draft.reference);
  if(provider==='microsoft365')assert.equal(emails[0].type,'HTML');
  assert.deepEqual(emails[0].files,[
   [draft.reference+'-Invoice.pdf','application/pdf',null,'%PDF-'],
   ['bci-elite-logo.png','image/png','bci-elite-logo','\uFFFDPNG\r']
  ]);
  assert.match(emails[0].html,/src="cid:bci-elite-logo"/);
  assert.match(emails[0].html,/Balance due/);
  assert.ok(emails[0].html.includes('$285.00'));
  assert.match(emails[0].html,/href="https:\/\/bci-fixture\.myhelcim\.com\/order\/\?token=helcimfixture"[^>]*>Pay Invoice/);
  assert.equal(emails[0].html,emails[1].html);
  assert.equal((await post('/api/helcim/check',data).then(response=>response.json())).status,'open');
  await writeFile(paid,'');
  const results=await Promise.all([first,second].map(order=>post('/api/helcim/check',{workorderId:order.id})));
  for(const result of results)assert.equal((await result.json()).status,'paid');
  const final=await getState();
  assert.equal(final.workorders.find(row=>row.id===first.id).invoice.amountPaid,95);
  assert.equal(final.workorders.find(row=>row.id===second.id).invoice.amountPaid,190);
  assert.equal(final.helcim.invoices[first.id].status,'paid');
 }finally{
  if(proc.exitCode===null){proc.kill();await new Promise(resolve=>proc.once('close',resolve));}
  await rm(dir,{recursive:true,force:true});
 }
});
