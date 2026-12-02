export function wireJournalNoteEditor(root,order,saveNote){
 const toggle=root.querySelector('[data-journal-note-mode]');
 if(!toggle)return null;
 const hint=root.querySelector('[data-journal-note-hint]');
 const controls=[...root.querySelectorAll('[data-journal-note-editor]')].map(form=>({
  form,
  input:form.querySelector('textarea'),
  save:form.querySelector('button'),
  error:form.querySelector('[data-journal-note-error]'),
  row:form.closest('[data-journal-note-row]'),
  entry:order.entries.find(entry=>entry.id===form.dataset.journalNoteEditor),
 }));
 const timeControls=[...root.querySelectorAll('[data-own-time-wrap]')];
 let editing=false;
 const original=entry=>(entry.journalNote??entry.description??'').replace(/\r\n?/g,'\n');
 const dirty=row=>row.input.value.trim()!==original(row.entry).trim();
 const pending=()=>controls.some(row=>row.saving||dirty(row));
 const announce=message=>{hint.textContent=message;hint.hidden=!message;};
 toggle.addEventListener('click',()=>{
  if(editing&&pending()){
   announce('Save your changed notes or undo your edits before choosing Done Editing.');
   return;
  }
  editing=!editing;
  toggle.textContent=editing?'Done Editing Time':'Edit Time';
  toggle.setAttribute('aria-pressed',String(editing));
  for(const wrapper of timeControls)wrapper.hidden=!editing;
  for(const row of controls){
   row.form.hidden=!editing;
   if(!editing){row.error.hidden=true;row.input.value=original(row.entry);}
  }
  announce(editing?'Edit your own unlocked hours or save a note inline. Choose Actions → Done Editing Time when done.':'');
  if(editing){
   hint.scrollIntoView?.({block:'nearest'});
   const visible=controls.find(row=>!row.row.hidden&&!row.row.closest('[data-journal-panel]')?.hidden);
   visible?.input.focus({preventScroll:true});
  }
 });
 for(const row of controls){
  const {form,input,save,error,entry}=row;
  // Assign text as a value, not markup, preserving even a leading newline.
  input.value=original(entry);
  input.addEventListener('input',()=>{
   save.hidden=!dirty(row);
   error.hidden=true;
  });
  form.addEventListener('submit',async event=>{
   event.preventDefault();
   if(!editing||row.saving||!dirty(row))return;
   const note=input.value.trim();
   if(!note){error.textContent='Enter a note, or undo your change.';error.hidden=false;return;}
   row.saving=true;input.readOnly=true;save.disabled=true;error.hidden=true;
   try{
    const saved=await saveNote({workorderId:order.id,entryId:entry.id,revision:entry.journalNoteRevision||'',note});
    entry.journalNote=saved.journalNote;
    entry.journalNoteRevision=saved.journalNoteRevision;
    input.value=original(entry);
    const display=row.row.querySelector('[data-journal-note-text]');
    display.textContent=entry.journalNote;
    display.hidden=!entry.journalNote;
    input.focus({preventScroll:true});
    announce('Note saved. Keep editing, or choose Actions → Done Editing.');
   }catch(problem){
    error.textContent=problem?.message||'Could not save this note. Please try again.';
    error.hidden=false;
   }finally{
    row.saving=false;input.readOnly=false;save.disabled=false;save.hidden=!dirty(row);
   }
  });
 }
 return {pending};
}
