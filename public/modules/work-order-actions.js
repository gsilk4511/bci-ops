// Native buttons with an accessible disclosure. Only one menu stays open.
export function wireWorkorderActions(doc){
 const selector='[data-workorder-menu-trigger]';
 const openTrigger=()=>doc.querySelector(selector+'[aria-expanded="true"]');
 const panelFor=trigger=>doc.getElementById(trigger.getAttribute('aria-controls'));
 const close=(trigger,restoreFocus=false)=>{
  if(!trigger)return;
  trigger.setAttribute('aria-expanded','false');
  const panel=panelFor(trigger);if(panel)panel.hidden=true;
  if(restoreFocus)trigger.focus();
 };
 doc.addEventListener('click',event=>{
  const trigger=event.target.closest(selector),open=openTrigger();
  if(trigger){
   if(trigger===open){close(open);return;}
   close(open);
   const panel=panelFor(trigger);if(!panel)return;
   panel.hidden=false;
   trigger.setAttribute('aria-expanded','true');
   return;
  }
  if(!open)return;
  const panel=panelFor(open),action=event.target.closest('button');
  if(!panel?.contains(event.target)||action)close(open,Boolean(action&&panel?.contains(action)&&doc.activeElement===action));
 });
 doc.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&doc.querySelector('#modal')?.hidden!==false)close(openTrigger(),true);
 });
}
