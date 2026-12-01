import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';

test('ordinary released work order shows the Actions import button for payroll admins only',async()=>{
 const context=vm.createContext({document:{addEventListener(){}}});
 const app=new vm.SyntheticModule(['can','data','esc','f','me','modal','practiceMode','send','wo'],function(){
  this.setExport('can',()=>true);
  this.setExport('esc',String);
  this.setExport('me',{role:'admin'});
  this.setExport('practiceMode',false);
 },{context});
 const preview=new vm.SyntheticModule(['testPermissionsView'],function(){this.setExport('testPermissionsView',()=>false);},{context});
 const mod=new vm.SourceTextModule(readFileSync(new URL('../public/modules/work-hours-import.js',import.meta.url),'utf8'),{context});
 await mod.link(name=>name==='../app.js'?app:preview);await mod.evaluate();
 const button=mod.namespace.importHoursButton;
 const ordinary={id:'wo_regular',status:'released',approvedAt:'2026-12-01'};
 assert.match(button(ordinary),/data-hours-import="wo_regular".*Import Work Hours/);
 assert.equal(button({...ordinary,closeout:{}}),'');
 assert.equal(button({...ordinary,invoice:{}}),'');
 app.setExport('me',{role:'tech'});assert.equal(button(ordinary),'');
 app.setExport('me',{role:'admin'});app.setExport('can',key=>key!=='payroll.approve');assert.equal(button(ordinary),'');
});
