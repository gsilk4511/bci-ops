import {can,data,esc,me,practiceMode,render,send,show} from '../app.js';
import {cleanProfileCards,defaultProfileCards,profileCardNames,rearrangeProfileCards} from './profile-view-layout.js';

let viewer='',draft=null,gesture=null,saving=false;
function preference(){
 if(practiceMode||!can('staff.view')||!can('staff.profile'))return null;
 return data?.profileViews||null;
}
function editor(){
 const owner=preference()?String(me?.email||'')+'|'+String(me?.accessRevision||0):'';
 if(owner!==viewer){viewer=owner;draft=null;gesture=null;}
 return draft;
}
function active(pref){return pref?.views?.find(view=>view.id===pref.active);}
const button=(action,label,id='')=>`<button type="button" class="secondary small" data-profile-layout-action="${action}" data-profile-layout-id="${esc(id)}">${label}</button>`;
export function profileStudioMenu(){
 if(!can('staff.profile'))return '';
 const pref=preference();
 if(!pref)return '<button type="button" class="secondary" data-staff-action="profile">Open Profile Studio</button>';
 const current=active(pref);
 return `<details class="bci-profile-studio-menu"><summary class="secondary">Open Profile Studio <span aria-hidden="true">▾</span></summary>
  <div class="bci-profile-studio-menu-panel">
  <label for="bciSavedView">Saved view</label>
  <select id="bciSavedView" data-profile-view-select>${[['','Default'],...pref.views.map(view=>[view.id,view.name])].map(([id,name])=>
   `<option value="${esc(id)}"${id===(current?.id||'')?' selected':''}>${esc(name)}</option>`).join('')}</select>
  ${button('edit','Edit Layout')}
  <button type="button" class="secondary small" data-staff-action="profile">Edit Profile Appearance</button>
  </div>
 </details>`;
}
export function profileLayoutMarkup(content){
 const pref=preference(), pending=editor(), current=active(pref);
 if(!pending&&!current)return null;
 const cards=(pending?.cards||current.cards).filter(card=>content[card.id]);
 const bar=pending?`<section class="panel bci-profile-layout-toolbar" aria-label="Profile layout editor">
 <h2>Edit profile layout</h2><p>Drag cards by their handles to rearrange them. Drag a corner or use the size controls. Phone views stack in the same order.</p>
 <label for="bciProfileViewName">View name</label><input id="bciProfileViewName" type="text" maxlength="40" value="${esc(pending.name)}" placeholder="e.g. Big Monitor or Feeds First">
 <div class="gap">${button('save',pending.id?'Save View':'Save New View')}${pending.id?button('save-copy','Save as New View'):''}
 ${button('reset','Reset Layout')}${button('cancel','Cancel')}${pending.id?button('remove','Delete Saved View'):''}</div>
 <p class="muted bci-profile-layout-hint">Widths snap to a 12-column grid. Heights are minimums so long content never gets cut off.</p></section>`:'';
 return bar+`<div class="bci-profile-layout-grid${pending?' bci-profile-layout-editing':''}">${cards.map(({id,w,h},index)=>
  `<article class="bci-profile-layout-card" data-profile-card="${id}" style="--profile-w:${w};--profile-h:${h*96}px" aria-label="${profileCardNames[id]}">
  ${pending?`<div class="bci-profile-layout-controls" aria-label="Layout controls for ${profileCardNames[id]}">
   <button type="button" class="secondary small bci-profile-move-handle" data-profile-gesture="move" aria-label="Drag ${profileCardNames[id]}">⠿</button>
   <strong>${profileCardNames[id]}</strong>
   <button type="button" class="secondary small" data-profile-layout-action="up" data-profile-layout-id="${id}" aria-label="Move ${profileCardNames[id]} earlier"${index===0?' disabled':''}>↑</button>
   <button type="button" class="secondary small" data-profile-layout-action="down" data-profile-layout-id="${id}" aria-label="Move ${profileCardNames[id]} later"${index===cards.length-1?' disabled':''}>↓</button>
   <label>Width <select data-profile-size="w" aria-label="Width for ${profileCardNames[id]}">${Array.from({length:10},(_,i)=>i+3).map(n=>`<option value="${n}"${n===w?' selected':''}>${n}/12</option>`).join('')}</select></label>
   <label>Height <select data-profile-size="h" aria-label="Minimum height for ${profileCardNames[id]}">${[0,1,2,3,4,5,6].map(n=>`<option value="${n}"${n===h?' selected':''}>${n===0?'Auto':n*96+' px'}</option>`).join('')}</select></label>
  </div>`:''}
  <div class="bci-profile-card-body">${content[id]}</div>
  ${pending?`<button type="button" class="secondary small bci-profile-resize-handle" data-profile-gesture="size" aria-label="Drag to resize ${profileCardNames[id]}">◢</button>`:''}
  </article>`).join('')}</div>`;
}
function rerender(focus){
 render();
 if(focus)document.querySelector(focus)?.focus({preventScroll:true});
}
async function update(payload){
 const pref=preference();
 if(!pref||saving)return;
 saving=true;
 try{
  const saved=await send('staff.profileViews',{...payload,revision:pref.revision},{reloadAfter:false});
  if(data.profileViews===pref){data.profileViews=saved;draft=null;rerender('.bci-profile-studio-menu summary');show('Profile view saved');}
 }catch(error){show(error.message,true);}
 finally{saving=false;}
}
document.addEventListener('click',event=>{
 const menu=document.querySelector('.bci-profile-studio-menu[open]');
 if(menu&&(!menu.contains(event.target)||event.target.closest('[data-staff-action="profile"]')))menu.open=false;
 const control=event.target.closest('[data-profile-layout-action]');
 if(!control||!preference())return;
 const {profileLayoutAction:cmd,profileLayoutId:id}=control.dataset;
 const pending=editor(),current=active(preference());
 if(cmd==='edit'){
  if(!pending)draft={id:current?.id||'',name:current?.name||'',cards:cleanProfileCards(current?.cards||defaultProfileCards())};
  rerender('#bciProfileViewName');return;
 }
 if(!pending||saving)return;
 if(cmd==='cancel'){draft=null;rerender('.bci-profile-studio-menu summary');}
 if(cmd==='reset'){pending.cards=defaultProfileCards();rerender('#bciProfileViewName');}
 if(cmd==='save'||cmd==='save-copy')void update({mode:'save',id:cmd==='save-copy'?'':pending.id,name:pending.name,cards:pending.cards});
 if(cmd==='remove'&&pending.id&&window.confirm('Delete this saved layout? Your profile and its data will not change.'))void update({mode:'remove',id:pending.id});
 if(cmd==='up'||cmd==='down'){
  const list=[...document.querySelectorAll('.bci-profile-layout-grid [data-profile-card]')].map(el=>el.dataset.profileCard), pos=list.indexOf(id);
  pending.cards=rearrangeProfileCards(pending.cards,id,list[pos+(cmd==='up'?-1:1)],cmd==='down');
  rerender(`[data-profile-layout-action="${cmd}"][data-profile-layout-id="${id}"]:not([disabled])`);
 }
});
document.addEventListener('keydown',event=>{
 if(event.key!=='Escape')return;
 const menu=document.querySelector('.bci-profile-studio-menu[open]');
 if(menu&&menu.contains(event.target)){menu.open=false;menu.querySelector('summary')?.focus();}
});
document.addEventListener('input',event=>{
 if(event.target.id==='bciProfileViewName'&&editor())draft.name=event.target.value;
});
document.addEventListener('change',event=>{
 const el=event.target,pref=preference();
 if(!pref)return;
 if(el.matches?.('[data-profile-view-select]')){
  if(editor()&&!window.confirm('Discard unsaved layout changes and switch views?')){el.value=pref.active||'';return;}
  const id=el.value;
  el.value=pref.active||'';
  if(id!==(pref.active||''))void update({mode:'select',id});
  return;
 }
 const size=el.dataset.profileSize;
 if(!['w','h'].includes(size)||!editor())return;
 const id=el.closest('[data-profile-card]')?.dataset.profileCard;
 const card=draft.cards.find(item=>item.id===id);
 if(card){card[size]=Number(el.value);rerender(`[data-profile-card="${id}"] [data-profile-size="${size}"]`);}
});
document.addEventListener('pointerdown',event=>{
 const handle=event.target.closest('[data-profile-gesture]');
 if(!handle||!editor()||saving||event.button!==0)return;
 const card=handle.closest('[data-profile-card]'), grid=card.closest('.bci-profile-layout-grid');
 const row=draft.cards.find(item=>item.id===card.dataset.profileCard);
 if(!row)return;
 if(handle.dataset.profileGesture==='size'&&grid.clientWidth<720)return;
 event.preventDefault();
 handle.setPointerCapture?.(event.pointerId);
 gesture={pointer:event.pointerId,kind:handle.dataset.profileGesture,card:grid.contains(card)?card:null,grid,
  row,x:event.clientX,y:event.clientY,w:row.w,h:row.h,fromHeight:card.querySelector('.bci-profile-card-body').getBoundingClientRect().height};
 if(gesture.card)card.classList.add('bci-profile-dragging');
});
document.addEventListener('pointermove',event=>{
 if(!gesture?.card||gesture.pointer!==event.pointerId)return;
 const g=gesture;
 if(g.kind==='size'){
  g.w=Math.max(3,Math.min(12,g.row.w+Math.round((event.clientX-g.x)/(g.grid.clientWidth/12))));
  const dy=event.clientY-g.y;
  g.h=Math.abs(dy)<24?g.row.h:Math.max(0,Math.min(6,Math.round((g.fromHeight+dy)/96)));
  g.card.style.setProperty('--profile-w',g.w);g.card.style.setProperty('--profile-h',g.h*96+'px');
 }else{
  g.target?.classList.remove('bci-profile-drop-target');
  const target=document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-profile-card]');
  g.target=target&&target!==g.card&&g.grid.contains(target)?target:null;
  if(g.target){
   g.target.classList.add('bci-profile-drop-target');
   const rect=g.target.getBoundingClientRect();
   const sameRow=Math.abs(rect.top-g.card.getBoundingClientRect().top)<12;
   g.after=sameRow?event.clientX>rect.left+rect.width/2:event.clientY>rect.top+rect.height/2;
  }
 }
});
function finishGesture(event){
 if(!gesture||gesture.pointer!==event.pointerId)return;
 const g=gesture;gesture=null;
 if(!editor())return;
 if(event.type==='pointerup'){
  if(g.kind==='size'){g.row.w=g.w;g.row.h=g.h;}
  else if(g.target)draft.cards=rearrangeProfileCards(draft.cards,g.row.id,g.target.dataset.profileCard,g.after);
 }
 rerender(`[data-profile-card="${g.row.id}"] [data-profile-gesture="${g.kind}"]`);
}
document.addEventListener('pointerup',finishGesture);
document.addEventListener('pointercancel',finishGesture);
