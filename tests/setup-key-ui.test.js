import test from 'node:test';
import assert from 'node:assert/strict';
import {setupKeyControl,setupKeyMarkup} from '../public/signin.js';

test('manual setup key is hidden by default, copies exactly, and is erased on clear',async t=>{
 const key='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
 const values=[],feedback=[];
 const field={value:'',focus(){},select(){this.selected=true;}},button={};
 const row={hidden:true,querySelector(selector){return selector==='input'?field:button;}};
 const container={querySelector(selector){assert.equal(selector,'[data-manual-key]');return row;}};
 const saved=Object.getOwnPropertyDescriptor(navigator,'clipboard');
 Object.defineProperty(navigator,'clipboard',{configurable:true,value:{async writeText(value){values.push(value);}}});
 t.after(()=>saved?Object.defineProperty(navigator,'clipboard',saved):delete navigator.clipboard);
 const control=setupKeyControl(container,message=>feedback.push(message));
 assert.match(setupKeyMarkup,/data-manual-key hidden/);
 await button.onclick();
 assert.deepEqual(values,[]);
 control.show(key);
 assert.equal(row.hidden,false);assert.equal(field.value,key);
 await button.onclick();assert.deepEqual(values,[key]);
 Object.defineProperty(navigator,'clipboard',{configurable:true,value:{async writeText(){throw Error('denied');}}});
 await button.onclick();assert.equal(field.selected,true);
 assert.match(feedback.at(-1),/selected/);
 control.clear();assert.equal(field.value,'');assert.equal(row.hidden,true);
 control.show('<invalid>');assert.equal(field.value,'');assert.equal(row.hidden,true);
 control.clear();
});

test('setup key clears itself when the enrollment window closes',async()=>{
 const field={value:''},button={};
 const row={hidden:true,querySelector(selector){return selector==='input'?field:button;}};
 const container={querySelector(){return row;}};
 await new Promise(resolve=>{
  const control=setupKeyControl(container,()=>{},()=>{
   assert.equal(row.hidden,true);
   assert.equal(field.value,'');
   resolve();
  });
  control.show('ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',0);
  assert.equal(row.hidden,false);
 });
});
