import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {deploymentSecret} from '../UserSecurity/deployment-secret.js';
import {securityConfig} from '../UserSecurity/enrollment.js';
import {microsoft365DocumentMail} from '../Server/m365-document-mail.js';

test('mounted MFA key preserves bytes; invalid or conflicting file inputs fail closed',()=>{
 const dir=mkdtempSync(join(tmpdir(),'bci-test-secret-'));
 try{
  const file=join(dir,'key'),key=randomBytes(32);
  writeFileSync(file,key.toString('base64url')+'\n',{mode:0o600});
  const env={BCI_USER_SECURITY:'optional',PUBLIC_ORIGIN:'https://bci.example.invalid',BCI_MFA_ENCRYPTION_KEY_FILE:file};
  assert.deepEqual(securityConfig(env).key,key);
  assert.throws(()=>securityConfig({...env,BCI_MFA_ENCRYPTION_KEY:key.toString('base64url')}),/only one source/);
  for(const bad of ['relative',dir,join(dir,'missing')])
   assert.throws(()=>securityConfig({...env,BCI_MFA_ENCRYPTION_KEY_FILE:bad}),/valid secret/);
  for(const value of ['', 'line\nline', 'xx'.repeat(2100)]){
   writeFileSync(file,value);
   assert.throws(()=>deploymentSecret(env,'BCI_MFA_ENCRYPTION_KEY'),/valid secret/);
  }
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('document transport authenticates with the mounted secret without putting it into message data',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'bci-test-graph-secret-'));
 try{
  const file=join(dir,'graph'),value='synthetic-credential-only';
  writeFileSync(file,value+'\r\n',{mode:0o600});
  const env={BCI_WORK_ORDER_GRAPH_TENANT_ID:'11111111-1111-1111-1111-111111111111',
   BCI_WORK_ORDER_GRAPH_CLIENT_ID:'22222222-2222-2222-2222-222222222222',BCI_WORK_ORDER_GRAPH_CLIENT_SECRET_FILE:file};
  const captured=[];
  const request=async(url,options)=>{
   captured.push(options.body);
   return url.includes('/token')?Response.json({access_token:'mock',expires_in:3600}):new Response(null,{status:202});
  };
  const from='send@example.invalid';
  assert.equal(microsoft365DocumentMail({...env,BCI_WORK_ORDER_GRAPH_CLIENT_SECRET:value},from,request),null);
  assert.equal(microsoft365DocumentMail({...env,BCI_WORK_ORDER_GRAPH_CLIENT_SECRET_FILE:join(dir,'missing')},from,request),null);
  await microsoft365DocumentMail(env,from,request).send({to:'billing@example.invalid',subject:'Test',message:'Synthetic test.'},Buffer.from('pdf'),'Invoice.pdf');
  assert.equal(captured[0].get('client_secret'),value);
  assert.ok(!captured[1].includes(value));
 }finally{rmSync(dir,{recursive:true,force:true});}
});
