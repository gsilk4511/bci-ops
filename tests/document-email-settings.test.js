import test from 'node:test';
import assert from 'node:assert/strict';
import {documentEmailSettings} from '../Server/document-email-settings.js';

const env={BCI_DOCUMENT_EMAIL_SETTINGS:'on',BCI_WORK_ORDER_EMAIL_PROVIDER:'microsoft365',BCI_WORK_ORDER_EMAIL_ENABLED:'YES',
 BCI_WORK_ORDER_EMAIL_FROM:'default@example.invalid',BCI_OFFICE_INVOICE_EMAIL:'office@example.invalid',
 BCI_DOCUMENT_EMAIL_ALLOWED_SENDERS:'alt@example.invalid',BCI_DOCUMENT_EMAIL_ALLOWED_OFFICES:'billing@example.invalid',
 BCI_WORK_ORDER_GRAPH_CLIENT_SECRET:'protected-credential'};
const owner={email:'owner@example.invalid'},security={mode:'optional',owners:[owner.email]};
const transport=e=>e.BCI_WORK_ORDER_EMAIL_ENABLED==='YES'&&e.BCI_WORK_ORDER_GRAPH_CLIENT_SECRET?{from:e.BCI_WORK_ORDER_EMAIL_FROM}:null;

test('document settings require a protected administrator with recent authenticator verification',()=>{
 const settings=documentEmailSettings(env,security,transport),recent={allowed:true,recent:true};
 assert.equal(settings.allowed(owner,'admin',recent,true),true);
 assert.equal(settings.allowed(owner,'admin',{allowed:true,recent:false},true),false);
 assert.equal(settings.allowed(owner,'admin',recent,false),false);
 assert.equal(settings.allowed(owner,'tech',recent,true),false);
 assert.equal(settings.allowed({email:'staff-admin@example.invalid'},'admin',recent,true),false);
 assert.equal(documentEmailSettings(env,{mode:'off'},transport).managed,false);
});

test('only approved mailboxes can change; secrets are not exposed or persisted; stale saves are rejected',()=>{
 const settings=documentEmailSettings(env,security,transport),state={};
 const initial=settings.describe(state);
 assert.deepEqual(initial.senders,['default@example.invalid','alt@example.invalid']);
 assert.deepEqual(initial.offices,['office@example.invalid','billing@example.invalid']);
 const edit={revision:initial.revision,enabled:true,from:'alt@example.invalid',office:'billing@example.invalid'};
 assert.equal(settings.change(state,{...edit,office:'elsewhere@example.invalid'},owner).status,400);
 assert.equal(settings.change(state,{...edit,from:'elsewhere@example.invalid'},owner).status,400);
 assert.equal(settings.change(state,{...edit,secret:'unapproved'},owner).status,400);
 const result=settings.change(state,edit,owner);
 assert.equal(result.status,200);
 assert.notEqual(result.settings.revision,initial.revision);
 assert.equal(settings.view(state).mailer.from,edit.from);
 assert.equal(settings.view(state).office,edit.office);
 assert.equal(settings.change(state,edit,owner).status,409);
 assert.equal(state.audit[0].event,'document-email-settings-changed');
 assert.equal(state.audit[0].email,owner.email);
 assert.doesNotMatch(JSON.stringify({initial,result,state}),/protected-credential/);
 const saved=structuredClone(state);
 const reopened=documentEmailSettings(env,security,transport);
 assert.equal(reopened.view(saved).office,edit.office);
 const retired=documentEmailSettings({...env,BCI_DOCUMENT_EMAIL_ALLOWED_SENDERS:'',BCI_DOCUMENT_EMAIL_ALLOWED_OFFICES:''},security,transport);
 assert.equal(retired.view(saved).mailer,null);
 assert.equal(retired.view(saved).office,'');
 assert.notEqual(retired.view(saved).revision,result.settings.revision);
 const disabled=settings.change(state,{...edit,enabled:false,office:'',revision:result.settings.revision},owner);
 assert.equal(disabled.status,200);
 assert.equal(settings.view(state).mailer,null);
 assert.equal(settings.view(state).office,'');
});

test('SMTP sender stays fixed; enabling a missing transport is rejected',()=>{
 const smtp=documentEmailSettings({...env,BCI_WORK_ORDER_EMAIL_PROVIDER:'smtp'},security,transport);
 assert.deepEqual(smtp.describe({}).senders,['default@example.invalid']);
 const missing=documentEmailSettings({...env,BCI_WORK_ORDER_GRAPH_CLIENT_SECRET:''},security,transport);
 assert.equal(missing.change({}, {revision:missing.describe({}).revision,enabled:true,from:'default@example.invalid',office:''},owner).status,400);
});

test('Microsoft 365 starts off with only approved lists and can be enabled in app without legacy defaults',()=>{
 const {BCI_WORK_ORDER_EMAIL_ENABLED,BCI_WORK_ORDER_EMAIL_FROM,BCI_OFFICE_INVOICE_EMAIL,...minimal}=env;
 const settings=documentEmailSettings(minimal,security,transport),state={};
 const initial=settings.describe(state);
 assert.equal(initial.enabled,false);
 assert.equal(initial.from,'');
 assert.equal(initial.office,'');
 assert.equal(initial.available,false);
 const result=settings.change(state,{revision:initial.revision,enabled:true,from:initial.senders[0],office:initial.offices[0]},owner);
 assert.equal(result.status,200);
 const restarted=documentEmailSettings(minimal,security,transport).view(structuredClone(state));
 assert.equal(restarted.mailer.from,'alt@example.invalid');
 assert.equal(restarted.office,'billing@example.invalid');
});
