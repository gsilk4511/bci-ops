import test from 'node:test';
import assert from 'node:assert/strict';
import {wireWorkorderActions} from '../public/modules/work-order-actions.js';

test('Billing and Actions open independently, never together, and Escape restores focus',()=>{
 const listeners={};
 const panels={billing:{hidden:true},actions:{hidden:true}};
 const make=id=>({expanded:'false',getAttribute(k){return k==='aria-controls'?id:this.expanded;},
  setAttribute(k,v){assert.equal(k,'aria-expanded');this.expanded=v;},focus(){this.focused=true;}});
 const billing=make('billing'),actions=make('actions');
 const doc={
  querySelector:selector=>selector==='#modal'?{hidden:true}:[billing,actions].find(node=>node.expanded==='true'),
  getElementById:id=>panels[id],
  addEventListener:(name,fn)=>listeners[name]=fn
 };
 const click=trigger=>listeners.click({target:{closest:()=>trigger}});
 wireWorkorderActions(doc);
 click(billing);
 assert.equal(billing.expanded,'true');assert.equal(panels.billing.hidden,false);
 click(actions);
 assert.equal(billing.expanded,'false');assert.equal(panels.billing.hidden,true);
 assert.equal(actions.expanded,'true');assert.equal(panels.actions.hidden,false);
 listeners.keydown({key:'Escape'});
 assert.equal(actions.expanded,'false');assert.equal(panels.actions.hidden,true);assert.equal(actions.focused,true);
});

import {wireFieldJournal} from '../public/modules/field-journal.js';
test('Billing summary behaves like a journal tab and is not filtered by My entries',()=>{
 const listeners={};
 const fake=(dataset,attrs={})=>({dataset,attrs,hidden:false,getAttribute(k){return this.attrs[k];},setAttribute(k,v){this.attrs[k]=v;},focus(){}});
 const tabs=['labor','billing'].map(key=>fake({journalTab:key},{'aria-selected':String(key==='labor')}));
 const filter=fake({journalFilter:'mine'});
 const own=fake({journalOwned:'true'}),other=fake({journalOwned:'false'});
 const billing=fake({journalPanel:'billing'});billing.hidden=true;
 billing.querySelectorAll=()=>{throw Error('Billing summary must not be filtered like a journal row');};
 const labor=fake({journalPanel:'labor'});
 const blocks=Object.fromEntries(['[data-journal-rows]','[data-journal-empty]','[data-journal-more]'].map(key=>[key,{}]));
 labor.querySelectorAll=()=>[own,other];labor.querySelector=key=>blocks[key];
 tabs[0].querySelector=()=>({});
 const map={'[data-journal-tab]':tabs,'[data-journal-panel]':[labor,billing],'[data-journal-filter]':[filter]};
 wireFieldJournal({querySelectorAll:key=>map[key],addEventListener:(key,fn)=>listeners[key]=fn});
 const click=(selector,target)=>listeners.click({target:{closest:key=>key===selector?target:null}});
 click('[data-journal-tab]',tabs[1]);
 assert.equal(billing.hidden,false);assert.equal(labor.hidden,true);
 click('[data-journal-filter]',filter);
 assert.equal(billing.hidden,false);assert.equal(filter.attrs['aria-pressed'],'true');
 click('[data-journal-tab]',tabs[0]);
 assert.equal(labor.hidden,false);assert.equal(billing.hidden,true);
 assert.equal(own.hidden,false);assert.equal(other.hidden,true);
});
