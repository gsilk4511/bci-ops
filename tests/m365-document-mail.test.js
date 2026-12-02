import test from 'node:test';
import assert from 'node:assert/strict';
import {workOrderMailTransport} from '../Server/work-order-mail.js';
import {MailNotSubmitted} from '../Server/m365-document-mail.js';

const env={BCI_WORK_ORDER_EMAIL_ENABLED:'YES',BCI_WORK_ORDER_EMAIL_PROVIDER:'microsoft365',
 BCI_WORK_ORDER_EMAIL_FROM:'outbound@example.invalid',BCI_WORK_ORDER_GRAPH_TENANT_ID:'11111111-1111-1111-1111-111111111111',
 BCI_WORK_ORDER_GRAPH_CLIENT_ID:'22222222-2222-2222-2222-222222222222',BCI_WORK_ORDER_GRAPH_CLIENT_SECRET:'test-secret'};
const fields={to:'client@example.invalid',subject:'Invoice',message:'Please see the attached documents.'};
const files=[{filename:'Invoice.pdf',content:Buffer.from('first pdf')},{filename:'WO-1.pdf',content:Buffer.from('second pdf')}];
const forbiddenSmtp=()=>{throw new Error('Unexpected SMTP fallback');};

test('Graph uses a fixed sending mailbox, saves to Sent Items by default and submits reviewed PDF bytes',async()=>{
 const requests=[];
 const mail=workOrderMailTransport(env,forbiddenSmtp,async(url,options)=>{
  requests.push([url,options]);
  return url.includes('/token')?Response.json({access_token:'test-token',expires_in:3600}):new Response(null,{status:202});
 });
 await Promise.all([mail.sendPacket({...fields,from:'spoof@example.invalid'},files),mail.send(fields,files[0].content,files[0].filename)]);
 assert.equal(requests.length,3);
 assert.equal(requests[0][0],'https://login.microsoftonline.com/'+env.BCI_WORK_ORDER_GRAPH_TENANT_ID+'/oauth2/v2.0/token');
 assert.equal(requests[0][1].body.get('grant_type'),'client_credentials');
 assert.equal(requests[0][1].body.get('scope'),'https://graph.microsoft.com/.default');
 for(const [url,options] of requests.slice(1)){
  assert.equal(url,'https://graph.microsoft.com/v1.0/users/outbound%40example.invalid/sendMail');
  assert.equal(options.redirect,'error');
  assert.equal(options.headers.Authorization,'Bearer test-token');
 }
 const payload=JSON.parse(requests[1][1].body);
 assert.equal(payload.saveToSentItems,undefined);
 assert.equal(payload.message.from,undefined);
 assert.deepEqual(payload.message.toRecipients,[{emailAddress:{address:fields.to}}]);
 assert.deepEqual(payload.message.body,{contentType:'Text',content:fields.message});
 assert.equal(payload.message.subject,fields.subject);
 assert.deepEqual(payload.message.attachments,files.map(({filename,content})=>({
  '@odata.type':'#microsoft.graph.fileAttachment',name:filename,contentType:'application/pdf',contentBytes:content.toString('base64')
 })));
});

test('disabled and incomplete Graph config never falls back to SMTP',()=>{
 for(const patch of [{BCI_WORK_ORDER_EMAIL_ENABLED:'NO'},{BCI_WORK_ORDER_GRAPH_CLIENT_SECRET:''},{BCI_WORK_ORDER_EMAIL_FROM:'wrong address'},{BCI_WORK_ORDER_EMAIL_PROVIDER:'typo'}])
  assert.equal(workOrderMailTransport({...env,...patch},forbiddenSmtp),null);
});

test('large individual PDFs and large combined Graph packets fail before any request',async()=>{
 const mail=workOrderMailTransport(env,forbiddenSmtp,()=>assert.fail('Unexpected request'));
 for(const packet of [[{filename:'big.pdf',content:Buffer.alloc(3_000_000)}],
  Array.from({length:3},()=>({filename:'big.pdf',content:Buffer.alloc(1_000_000)}))]){
  assert.match(mail.checkSize(packet),/Download/);
  await assert.rejects(mail.sendPacket(fields,packet),/Download/);
 }
});

test('only definite rejection is safe to retry; 5xx and network errors are uncertain',async()=>{
 for(const code of [403,429,503,'network']){
  let sends=0;
  const mail=workOrderMailTransport(env,forbiddenSmtp,async url=>{
   if(url.includes('/token'))return Response.json({access_token:'test-token',expires_in:3600});
   sends++;
   if(code==='network')throw Error('Network failure');
   return new Response(null,{status:code});
  });
  await assert.rejects(mail.sendPacket(fields,files),err=>(err instanceof MailNotSubmitted)===(code===403||code===429));
  assert.equal(sends,1);
 }
 let requests=0;
 const mail=workOrderMailTransport(env,forbiddenSmtp,async()=>{requests++;return new Response(null,{status:401});});
 await assert.rejects(mail.sendPacket(fields,files),MailNotSubmitted);
 assert.equal(requests,1);
});
