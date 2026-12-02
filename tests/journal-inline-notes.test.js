import assert from 'node:assert/strict';
import test from 'node:test';
import {applyAction,seed} from '../Models/lib.js';
import {ownsJournalNote} from '../public/modules/journal-note-owner.js';
import {wireJournalNoteEditor} from '../public/modules/journal-note-editor.js';

test('note editing is restricted to authenticated authors, with a legacy account fallback',()=>{
 const state=seed(),order=state.workorders[0];
 const author={email:'tech@example.invalid',role:'tech'};
 const other={email:'office@example.invalid',role:'admin'};
 Object.assign(order,{status:'released',approvedAt:'2026-11-20T12:00:00Z'});
 const entry=applyAction(state,'entry.add',{workorderId:order.id,type:'labor',catalogId:'cat_3',date:'2026-11-20',quantity:2,description:'Work note'},author);
 assert.equal(ownsJournalNote(entry,'TECH@example.invalid'),true);
 assert.equal(ownsJournalNote({...entry,employeeEmail:other.email},other.email),false);
 assert.equal(ownsJournalNote({tech:author.email},author.email),true);
 const payload={workorderId:order.id,entryId:entry.id,note:'New note',revision:''};
 assert.throws(()=>applyAction(state,'entry.editNote',payload,other),/your own notes/);
 const saved=applyAction(state,'entry.editNote',payload,author);
 assert.equal(saved.journalNote,'New note');
 assert.equal(saved.journalNoteRevision,entry.journalNoteRevision);
 assert.equal(entry.description,'Work note');
 assert.throws(()=>applyAction(state,'entry.editNote',payload,author),/note changed/);
});

const node=(properties={})=>({
 ...properties,
 events:{},
 addEventListener(name,cb){this.events[name]=cb;},
 setAttribute(name,value){this[name]=value;},
 focus(){this.focused=true;},
});
function editorRow(entry){
 const input=node(),save=node({hidden:true}),error=node({hidden:true}),display=node();
 const row=node({querySelector:()=>display,closest:()=>({hidden:false})});
 const form=node({hidden:true,dataset:{journalNoteEditor:entry.id},closest:()=>row,
  querySelector:selector=>({'textarea':input,'button':save,'[data-journal-note-error]':error})[selector]});
 return {form,input,save,error,display,entry};
}
test('inline editor saves only changed rows, preserves other drafts and handles an error without discarding changes',async()=>{
 const toggle=node({textContent:'Edit Time'}),hint=node({hidden:true});
 const a=editorRow({id:'one',description:'Original 1'});
 const b=editorRow({id:'two',description:'Original 2'});
 const root={querySelector:selector=>selector==='[data-journal-note-mode]'?toggle:hint,querySelectorAll:selector=>selector==='[data-journal-note-editor]'?[a.form,b.form]:[]};
 const calls=[];
 const editor=wireJournalNoteEditor(root,{id:'workorder',entries:[a.entry,b.entry]},async payload=>{
  calls.push(payload);
  if(payload.entryId==='two')throw Error('This note changed. Refresh the work order and try again');
  return {journalNote:payload.note,journalNoteRevision:'newRevision'};
 });
 const click=()=>toggle.events.click();
 const edit=(row,value)=>{row.input.value=value;row.input.events.input();};
 const submit=row=>row.form.events.submit({preventDefault(){}});
 assert.equal(a.form.hidden,true);
 click();
 assert.equal(toggle.textContent,'Done Editing Time');
 assert.equal(a.form.hidden,false);
 assert.equal(a.save.hidden,true);
 edit(a,'  Original 1  ');
 assert.equal(a.save.hidden,true);
 edit(a,'Corrected 1');
 edit(b,'Corrected 2');
 assert.equal(editor.pending(),true);
 assert.equal(a.save.hidden,false);
 click();
 assert.equal(toggle.textContent,'Done Editing Time');
 assert.match(hint.textContent,/Save your changed notes/);
 await submit(a);
 assert.deepEqual(calls,[{workorderId:'workorder',entryId:'one',revision:'',note:'Corrected 1'}]);
 assert.equal(a.display.textContent,'Corrected 1');
 assert.equal(a.entry.journalNoteRevision,'newRevision');
 assert.equal(a.save.hidden,true);
 assert.equal(b.input.value,'Corrected 2');
 await submit(b);
 assert.equal(b.error.hidden,false);
 assert.equal(b.input.value,'Corrected 2');
 edit(b,'Original 2');
 assert.equal(editor.pending(),false);
 click();
 assert.equal(toggle.textContent,'Edit Time');
 assert.equal(a.form.hidden,true);
});
