/** Narrow calendar projection and writes. This interface does not edit work orders,
 * crew, attachments, due dates, or recurrence, and never performs external I/O. */
import {createHash} from 'node:crypto';
import {calendarAction,calendarView} from './calendar.js';
import {scopeState} from './record-scope.js';
import {easternInstant,calendarToday} from '../public/modules/calendar-time.js';

const hex=/^[0-9a-f]{32}$/;
const plain=value=>value&&typeof value==='object'&&!Array.isArray(value);
const has=(actor,permission)=>actor.permissions.includes(permission);
const instant=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const timeFormat=new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export class CalendarSyncError extends Error{
 constructor(status,message){super(message);this.status=status;}
}
const reject=(status,message)=>{throw new CalendarSyncError(status,message);};

function slot(payload){
 if(!plain(payload)||!instant.test(payload.start)||!instant.test(payload.end))reject(400,'Expected UTC start and end.');
 const a=new Date(payload.start),b=new Date(payload.end);
 if(!Number.isFinite(+a)||!Number.isFinite(+b)||a>=b||a.getUTCSeconds()||b.getUTCSeconds()||a.getUTCMilliseconds()||b.getUTCMilliseconds())reject(400,'Expected valid minute-aligned booking times.');
 const date=calendarToday(a),start=timeFormat.format(a),end=timeFormat.format(b);
 if(date!==calendarToday(b))reject(400,'Bookings must begin and end on the same Eastern calendar date.');
 try{
  if(Date.parse(easternInstant(date,start))!==+a||Date.parse(easternInstant(date,end))!==+b)throw Error();
 }catch{reject(400,'Booking time is ambiguous in Eastern time.');}
 return {date,start,end};
}

function projection(kind,row,{title,location,crew,revision,marker,orderId}){
 const value={title,location,start:easternInstant(row.date,row.start).replace('.000',''),
  end:easternInstant(row.date,row.end).replace('.000',''),all_day:false};
 const id=kind+':'+row.id;
 const event={id,value,kind,crew:crew.map(member=>member.name),blocks_time:true,marker:marker||'',...(orderId?{orderId}:{})};
 return {...event,version:hash([revision,event])};
}

export function calendarSyncProjection(state,actor,scope){
 const workspace=state.calendarWorkspace||{};
 const board=calendarView(state,scopeState(state,actor),actor,null);
 if(!board)reject(403,'Calendar access required.');
 const out=new Map(), workorders=[];
 if(has(actor,'workorder.update'))for(const order of board.orders){
  if(!scope.all&&!scope.orders.has(order.id))continue;
  workorders.push({id:order.id,title:order.title,scheduledCrew:order.crew.length});
  const stored=workspace.orders?.find(item=>item.id===order.id);
  for(const visit of order.visits){
   const row=stored?.visits?.find(v=>v.id===visit.id);
   const event=projection('visit',visit,{title:order.title,location:order.site,crew:order.crew,
    revision:order.revision,marker:row?.syncMarker,orderId:order.id});
   out.set(event.id,event);
  }
 }
 if(actor.role==='admin')for(const item of board.appointments){
  const row=workspace.appointments?.find(x=>x.id===item.id);
  if(!row||(!scope.appointments.has(row.id)&&!row.syncMarker&&!scope.all)||item.repeat?.frequency!=='none')continue;
  const event=projection('appointment',item,{title:item.title,location:item.location,crew:item.crew,
   revision:item.revision,marker:row.syncMarker});
  out.set(event.id,event);
 }
 return {out,workorders};
}

export function calendarSyncRemoval(state,actor,scope,id){
 const row=state.calendarWorkspace?.syncRemovals?.find(item=>item.key===id);
 // A revoked scope or disappearance alone must not look like a deletion.
 if(!row)return false;
 if(row.orderId)return (scope.all||scope.orders.has(row.orderId))&&has(actor,'workorder.update')&&
  Boolean(scopeState(state,actor).workorders?.some(x=>x.id===row.orderId));
 return actor.role==='admin'&&(scope.appointments.has(id.slice('appointment:'.length))||hex.test(row.marker)||scope.all===true);
}

function checkLeave(state,crew,date){
 const people=new Set(crew.map(email=>email.trim().toLowerCase()));
 const match=row=>row.date===date&&people.has(String(row.employeeEmail||'').trim().toLowerCase());
 if((state.staffLeave||[]).some(row=>row.status==='Approved'&&match(row))||
    (state.payrollOther||[]).some(row=>row.type==='holiday'&&match(row)))
  reject(409,'A crew member is marked away on the selected date.');
}

export function calendarSyncWrite(state,actor,scope,method,body,id){
 if(!plain(body))reject(400,'Expected a JSON object.');
 const current=calendarSyncProjection(state,actor,scope);
 const creating=method==='POST',removing=method==='DELETE';
 const event=creating?null:current.out.get(id);
 if(!creating&&!event)reject(404,'Calendar record unavailable.');
 if(event&&body.version!==event.version)reject(409,'The calendar record changed. Review it again.');
 const marker=creating?body.marker:undefined;
 if(creating&&!hex.test(marker))reject(400,'A unique sync marker is required.');
 const kind=creating?(body.orderId?'visit':'appointment'):event.kind;
 const dates=removing?null:slot(body.value);
 if(creating){
  const previous=[...current.out.values()].find(item=>item.marker===marker);
  if(previous){
   if(previous.kind!==kind||previous.orderId!==body.orderId||
      previous.value.start!==easternInstant(dates.date,dates.start).replace('.000','')||
      previous.value.end!==easternInstant(dates.date,dates.end).replace('.000','')||
      (kind==='appointment'&&(previous.value.title!==body.value.title||previous.value.location!==(body.value.location||''))))
    reject(409,'A prior request already used this marker for another booking.');
   return previous;
  }
  if(state.calendarWorkspace?.syncRemovals?.some(item=>item.marker===marker))reject(409,'This sync marker was used for a deleted booking.');
 }
 let nextId;
 if(kind==='appointment'){
  if(actor.role!=='admin')reject(403,'Appointment edit access required.');
  const target=event&&state.calendarWorkspace.appointments.find(row=>'appointment:'+row.id===id);
  if(removing){
   calendarAction(state,'calendar.appointment',{id:target.id,revision:target.revision,remove:true},actor);
   return null;
  }
  checkLeave(state,target?.crew??[],dates.date);
  const {title,location}=body.value;
  if(typeof title!=='string'||typeof location!=='string')reject(400,'Expected title and location text.');
  const saved=calendarAction(state,'calendar.appointment',{...dates,id:target?.id,revision:target?.revision??0,
   title,location,crew:target?.crew??[],eventType:target?.eventType||'business',notes:target?.notes||'',
   frequency:'none',shared:target?.shared===true},actor);
  const row=state.calendarWorkspace.appointments.find(item=>item.id===saved.id);
  if(marker)row.syncMarker=marker;
  nextId='appointment:'+saved.id;
 }else{
  const workorderId=event?.orderId??body.orderId;
  const order=current.workorders.find(x=>x.id===workorderId);
  if(!order)reject(404,'Work order unavailable in this connection.');
  const saved=state.calendarWorkspace?.orders?.find(x=>x.id===workorderId);
  if(!saved?.crew?.length&&!removing)reject(409,'Assign a crew in BCI Ops before adding a visit.');
  if(dates)checkLeave(state,saved.crew,dates.date);
  let target;
  const visits=(saved?.visits||[]).flatMap(row=>{
   if('visit:'+row.id!==id)return [{id:row.id,date:row.date,start:row.start,end:row.end}];
   target=row;
   return removing?[]:[{id:row.id,...dates}];
  });
  if(creating)visits.push(dates);
  calendarAction(state,'workorder.schedule',{workorderId,revision:saved?.revision||0,due:saved?.due,crew:saved?.crew||[],visits},actor);
  if(removing)return null;
  const row=state.calendarWorkspace.orders.find(x=>x.id===workorderId).visits
   .find(r=>target?r.id===target.id:r.date===dates.date);
  if(marker)row.syncMarker=marker;
  nextId='visit:'+row.id;
 }
 return calendarSyncProjection(state,actor,scope).out.get(nextId);
}
