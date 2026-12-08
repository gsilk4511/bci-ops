import {bindTheme} from '../public/modules/theme.js';
import assert from 'node:assert/strict';
import test from 'node:test';

test('operations and sign-in share the choice and the device theme fallback',()=>{
 let saved,deviceChange;
 const device={matches:true,addEventListener(type,fn){assert.equal(type,'change');deviceChange=fn;}};
 function mount(){
  const root={dataset:{}},button={setAttribute(name,text){this[name]=text;},addEventListener(type,fn){assert.equal(type,'click');this.click=fn;}};
  bindTheme({root,button,systemTheme:device,getChoice:()=>saved,setChoice:value=>{saved=value;}});
  return {root,button};
 }
 const login=mount();
 assert.deepEqual(login.root.dataset,{theme:'dark',field:'false'});
 device.matches=false;deviceChange();
 assert.equal(login.root.dataset.theme,'light');
 login.button.click();
 assert.equal(saved,'light');assert.match(login.button['aria-label'],/BCI Classic/);
 login.button.click();
 assert.equal(saved,'field');assert.equal(login.root.dataset.field,'true');
 const app=mount();
 assert.equal(app.root.dataset.field,'true');
 app.button.click();
 assert.equal(saved,'dark');assert.equal(app.root.dataset.theme,'dark');
});
