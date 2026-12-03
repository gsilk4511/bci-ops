import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

test('Profile Studio opens the grid editor, moves and resizes a card, saves and switches views',async()=>{
 const callbacks={}, saved=[];
 const data={profileViews:{revision:5,active:'',views:[]}}, content={feeds:'<section>Weather and market feeds</section>',profile:'<section>My profile card</section>'};
 function target(cmd,id=''){return {dataset:{profileLayoutAction:cmd,profileLayoutId:id}};}
 const cards=[{dataset:{profileCard:'profile'}},{dataset:{profileCard:'feeds'}}];
 const document={addEventListener:(key,fn)=>{callbacks[key]=fn;},querySelector:()=>null,querySelectorAll:()=>cards};
 let renders=0;
 const context=vm.createContext({document,window:{confirm:()=>true}});
 const exports={can:()=>true,data,esc:v=>String(v??'').replaceAll('<','&lt;'),me:{email:'owner@example.invalid'},practiceMode:false,
  render:()=>{renders++;},show:()=>{},async send(action,payload,options){
   assert.equal(action,'staff.profileViews');assert.equal(options.reloadAfter,false);
   saved.push(JSON.parse(JSON.stringify(payload)));
   const pref=data.profileViews;
   const views=payload.mode==='save'?[{id:'desk',name:payload.name,cards:payload.cards}]:pref.views;
   return {revision:pref.revision+1,active:payload.mode==='save'?'desk':payload.id,views};
  }};
 const stub=new vm.SyntheticModule(Object.keys(exports),function(){
  for(const [k,v] of Object.entries(exports))this.setExport(k,v);
 },{context});
 const load=name=>new vm.SourceTextModule(readFileSync(new URL('../public/modules/'+name,import.meta.url),'utf8'),{context});
 const ui=load('profile-studio-layout.js');
 await ui.link(name=>name==='../app.js'?stub:load('profile-view-layout.js'));
 await ui.evaluate();
 const {profileLayoutMarkup,profileStudioMenu}=ui.namespace;
 const click=(cmd,id)=>callbacks.click({target:{closest:()=>target(cmd,id)}});
 assert.equal(profileLayoutMarkup(content),null);
 assert.match(profileStudioMenu(),/Open Profile Studio[\s\S]*Edit Layout[\s\S]*Edit Profile Appearance/);
 click('edit');
 assert.match(profileLayoutMarkup(content),/bci-profile-layout-editing[\s\S]*Drag Weather & feeds[\s\S]*minimum height/i);
 click('up','feeds');
 callbacks.change({target:{matches:()=>false,dataset:{profileSize:'w'},value:'6',closest:()=>({dataset:{profileCard:'feeds'}})}});
 callbacks.change({target:{matches:()=>false,dataset:{profileSize:'h'},value:'2',closest:()=>({dataset:{profileCard:'feeds'}})}});
 const styles={}, classList={add(){},remove(){}};
 const grid={clientWidth:1200,contains:()=>true}, card={dataset:{profileCard:'feeds'},classList,
  closest:()=>grid,querySelector:()=>({getBoundingClientRect:()=>({height:192})}),
  style:{setProperty:(key,value)=>{styles[key]=value;}}};
 const grip={dataset:{profileGesture:'size'},closest:()=>card,setPointerCapture(){}};
 callbacks.pointerdown({target:{closest:()=>grip},button:0,clientX:500,clientY:300,pointerId:4,preventDefault(){}});
 callbacks.pointermove({clientX:600,clientY:300,pointerId:4});
 assert.equal(styles['--profile-w'],7);
 callbacks.pointerup({pointerId:4,type:'pointerup'});
 callbacks.input({target:{id:'bciProfileViewName',value:'Big Monitor'}});
 assert.match(profileLayoutMarkup(content),/data-profile-card="feeds" style="--profile-w:7;--profile-h:192px"[\s\S]*data-profile-card="profile"/);
 click('save');await new Promise(setImmediate);
 assert.equal(saved[0].revision,5);assert.equal(saved[0].name,'Big Monitor');assert.equal(saved[0].cards[0].id,'feeds');
 assert.match(profileStudioMenu(),/value="desk" selected>Big Monitor/);
 assert.doesNotMatch(profileLayoutMarkup(content),/bci-profile-layout-controls/);
 callbacks.change({target:{matches:()=>true,value:'',dataset:{}}});
 await new Promise(setImmediate);
 assert.deepEqual(saved[1],{mode:'select',id:'',revision:6});
 assert.equal(profileLayoutMarkup(content),null);
 assert.ok(renders>=6);
});

test('phone CSS stacks preset cards without rewriting saved widths or minimum heights',()=>{
 const css=readFileSync(new URL('../public/app.css',import.meta.url),'utf8');
 assert.match(css,/@media\(max-width:760px\)\{\s*\.bci-profile-layout-grid\{grid-template-columns:minmax\(0,1fr\)\}/);
 assert.match(css,/\.bci-profile-layout-card \.bci-profile-card-body\{--profile-h:0px\}/);
});
