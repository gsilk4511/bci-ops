import test from 'node:test';
import assert from 'node:assert/strict';
import {rememberRefresh,consumeRefresh} from '../public/modules/full-refresh.js';
const storage=()=>{const entries=new Map();return {setItem:(k,v)=>entries.set(k,v),getItem:k=>entries.get(k),removeItem:k=>entries.delete(k)}};
test('full-page reload selection is short-lived, one-time and bound to the same view context and account',()=>{
 const st=storage(), key={email:'r@example.invalid',path:'/'};
 const selection={...key,view:'workorders',selectedWO:'wo_demo',practice:false};
 rememberRefresh(st,selection,1000);
 assert.deepEqual(consumeRefresh(st,{...key,now:1100}),{...selection,savedAt:1000});
 assert.equal(consumeRefresh(st,{...key,now:1100}),null);
 rememberRefresh(st,selection,1000);
 assert.equal(consumeRefresh(st,{...key,path:'/permission-preview',now:1100}),null);
 rememberRefresh(st,selection,1000);
 assert.equal(consumeRefresh(st,{...key,now:121001}),null);
});
