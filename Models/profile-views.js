import {randomUUID} from 'node:crypto';
import {cleanProfileCards} from '../public/modules/profile-view-layout.js';
const key=actor=>actor?.email?.trim().toLowerCase();
const allowed=actor=>key(actor)&&['staff.view','staff.profile'].every(grant=>actor.permissions?.includes(grant));
export function profileViews(state,actor){
 if(!allowed(actor))return undefined;
 const saved=(state.profileViews||[]).find(row=>row.email===key(actor));
 return saved?{revision:saved.revision,active:saved.active,views:structuredClone(saved.views)}:{revision:0,active:'',views:[]};
}
export function saveProfileView(state,actor,data){
 const current=profileViews(state,actor);
 if(!current)throw Error('Profile customization access required.');
 if(data.revision!==current.revision)throw Error('Your profile views changed. Refresh before saving.');
 const selected=current.views.find(row=>row.id===data.id);
 if(data.mode==='select'){
  if(data.id!==''&&!selected)throw Error('Saved view not found.');
  current.active=data.id;
 }else if(data.mode==='remove'){
  if(!selected)throw Error('Saved view not found.');
  current.views=current.views.filter(row=>row.id!==selected.id);
  if(current.active===selected.id)current.active='';
 }else if(data.mode==='save'){
  if(data.id!==''&&!selected)throw Error('Saved view not found.');
  const name=typeof data.name==='string'?data.name.trim():'';
  if(!name||name.length>40||/[\p{C}]/u.test(name))throw Error('Give this view a name (up to 40 characters).');
  if(current.views.some(row=>row!==selected&&row.name.toLowerCase()===name.toLowerCase()))throw Error('A view already uses that name.');
  if(!selected&&current.views.length>=8)throw Error('You can save up to 8 profile views.');
  const row={id:selected?.id||randomUUID(),name,cards:cleanProfileCards(data.cards)};
  if(selected)Object.assign(selected,row);else current.views.push(row);
  current.active=row.id;
 }else throw Error('Choose a profile layout action.');
 current.revision++;
 const email=key(actor);
 state.profileViews=(state.profileViews||[]).filter(row=>row.email!==email);
 state.profileViews.push({email,...current});
 return structuredClone(current);
}
