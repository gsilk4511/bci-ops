import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {calendarAction} from '../Models/calendar.js';
import {calendarSyncProjection,calendarSyncRemoval,calendarSyncWrite} from '../Models/calendar-sync.js';
import {calendarSyncConfig,calendarSyncServer} from '../Server/calendar-sync.js';

const crew='tech@example.invalid', email='dispatch@example.invalid';
const actor={email,role:'admin',permissions:['workorders.view','workorder.update','dashboard.view']};
const scope={orders:new Set(['job1']),appointments:new Set()};
const first={date:'2026-12-08',start:'10:00',end:'11:00'};
const times={start:'2026-12-10T16:00:00Z',end:'2026-12-10T17:00:00Z'};
const marker='1'.repeat(32);
const setup=()=>{
 const state={workorders:[{id:'job1',number:'1'},{id:'job2',number:'2'}],users:[{email:crew,name:'Sample Technician'}]};
 calendarAction(state,'workorder.schedule',{workorderId:'job1',revision:0,due:'2026-12-29',crew:[crew],visits:[first]},actor);
 return state;
};
const read=(s)=>[...calendarSyncProjection(s,actor,scope).out.values()];

test('work-order reschedule retains visit identity and keeps due date and crew',()=>{
 const state=setup(), [old]=read(state);
 assert.deepEqual(old.crew,['Sample Technician']);
 assert.throws(()=>calendarSyncWrite(state,actor,scope,'PATCH',{version:'stale',value:times},old.id),/changed/);
 const next=calendarSyncWrite(state,actor,scope,'PATCH',{version:old.version,value:times},old.id);
 assert.equal(next.id,old.id);
 assert.equal(next.value.start,times.start);
 assert.deepEqual(state.calendarWorkspace.orders[0].crew,[crew]);
 assert.equal(state.calendarWorkspace.orders[0].due,'2026-12-29');
 assert.equal(calendarSyncRemoval(state,actor,scope,old.id),false);
 calendarSyncWrite(state,actor,scope,'DELETE',{version:next.version},next.id);
 assert.equal(state.workorders.length,2);
 assert.deepEqual(read(state),[]);
 assert.equal(calendarSyncRemoval(state,actor,scope,old.id),true);
 assert.equal(calendarSyncRemoval(state,actor,{...scope,orders:new Set()},old.id),false);
});
test('new standalone appointments are retryable and not shared with everybody',()=>{
 const state=setup(), value={...times,title:'Planning',location:'Private office'};
 const job={marker,value};
 const event=calendarSyncWrite(state,actor,scope,'POST',job);
 assert.equal(calendarSyncWrite(state,actor,scope,'POST',job).id,event.id);
 assert.equal(state.calendarWorkspace.appointments[0].shared,false);
 assert.throws(()=>calendarSyncWrite(state,actor,scope,'POST',{...job,value:{...value,title:'Different'}}),/already used/);
 const raw=state.calendarWorkspace.appointments[0];
 calendarAction(state,'calendar.appointment',{...raw,title:'Updated in BCI'},actor);
 const updated=read(state).find(item=>item.id===event.id);
 assert.equal(updated.marker,marker);
 assert.equal(updated.value.title,'Updated in BCI');
});
test('an explicit work order can add a visit, but unavailable orders and crew conflicts are rejected',()=>{
 const state=setup();
 calendarAction(state,'workorder.schedule',{workorderId:'job2',revision:0,crew:[crew],
  visits:[{date:'2026-12-10',start:'11:00',end:'13:00'}]},actor);
 assert.throws(()=>calendarSyncWrite(state,actor,scope,'POST',{marker,orderId:'job2',value:times}),/unavailable/);
 assert.throws(()=>calendarSyncWrite(state,actor,scope,'POST',{marker,orderId:'job1',value:times}),/Confirmed crew conflict/);
 const event=calendarSyncWrite(state,actor,scope,'POST',{marker,orderId:'job1',
  value:{...times,start:'2026-12-11T16:00:00Z',end:'2026-12-11T17:00:00Z'}});
 assert.equal(event.kind,'visit');
 assert.equal(event.orderId,'job1');
 assert.equal(read(state).length,2);
});
test('moving to a date with approved leave is rejected without changing the visit',()=>{
 const state=setup(),[existing]=read(state);
 state.staffLeave=[{status:'Approved',employeeEmail:crew,date:'2026-12-10',reason:'Not part of the API'}];
 assert.throws(()=>calendarSyncWrite(state,actor,scope,'PATCH',{version:existing.version,value:times},existing.id),/marked away/);
 assert.deepEqual(read(state),[existing]);
});
test('private HTTP route requires its own token and confirmation of deletion',async(t)=>{
 const token='x'.repeat(43), config=calendarSyncConfig({BCI_CALENDAR_SYNC:'on',BCI_CALENDAR_SYNC_ID:'demo',
  BCI_CALENDAR_SYNC_TOKEN_SHA256:createHash('sha256').update(token).digest('hex'),BCI_CALENDAR_SYNC_ACTOR:email,
  BCI_CALENDAR_SYNC_ORDERS:'job1'});
 let state=setup();
 const listener=calendarSyncServer(config,{load:()=>state,principal:()=>actor,transact:write=>{
  const clone=structuredClone(state),result=write(clone);state=clone;return result;
 }});
 await new Promise(resolve=>listener.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>listener.close(resolve)));
 const base='http://127.0.0.1:'+listener.address().port+'/api/calendar-sync/v1';
 const headers={Authorization:'Bearer '+token,'X-BCI-Calendar-ID':'demo','Content-Type':'application/json'};
 assert.equal((await fetch(base+'/status')).status,401);
 assert.equal((await fetch(base+'/status',{headers:{...headers,'X-Forwarded-For':'example.invalid'}})).status,403);
 assert.equal((await fetch(base+'/status',{headers})).status,200);
 const [event]=read(state);
 const target=base+'/events/'+encodeURIComponent(event.id);
 assert.equal((await fetch(target,{headers,method:'DELETE',body:JSON.stringify({version:'stale'})})).status,409);
 assert.equal((await fetch(target,{headers,method:'DELETE',body:JSON.stringify({version:event.version})})).status,200);
 assert.equal((await fetch(target,{headers})).status,410);
 assert.equal((await fetch(base+'/events/visit:unknown',{headers})).status,404);
});
