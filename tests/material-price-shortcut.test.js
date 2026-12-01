import test from 'node:test';
import assert from 'node:assert/strict';
import {seed,applyAction} from '../Models/lib.js';
import {visibleState} from '../Models/visibility.js';

test('Log Materials reports profile price availability without exposing prices, rules or receipt costs',()=>{
 const state=seed(),[cable,jack]=state.catalog;
 Object.assign(state.workorders[0],{pricingProfileId:'p'});
 state.pricingProfiles=[{id:'p',name:'Site profile',rules:{[cable.id]:{fixed:0}},markup:20},{id:'other',rules:{},markup:40}];
 const fieldGrants=['workorders.view','entry.add'];
 let result=visibleState(state,'tech',fieldGrants);
 assert.deepEqual(result.materialPriceAvailability,{p:[jack.id]});
 assert.equal(result.pricingProfiles,undefined);
 assert.equal(result.catalog[0].cost,undefined);
 state.purchases.push({catalogId:jack.id,unitCost:0});
 result=visibleState(state,'tech',fieldGrants);
 assert.deepEqual(result.materialPriceAvailability,{p:[]},'A zero-cost purchase is a configured price basis');
 assert.equal(result.purchases.length,0);
 assert.equal(visibleState(state,'tech',['workorders.view']).materialPriceAvailability,undefined);
 state.workorders[0].pricingProfileId='other';
 assert.deepEqual(visibleState(state,'tech',fieldGrants).materialPriceAvailability,{other:[cable.id]});
});

test('Material catalog shortcut updates only future defaults, without changing other prices or recorded work',()=>{
 const state=seed(),[cable,jack]=state.catalog,order=state.workorders[0];
 const actor={role:'admin',email:'owner@example.invalid',permissions:['pricing.view','catalog.update']};
 const entry={type:'material',catalogId:cable.id,rate:33,cost:4};
 order.entries.push(entry);
 cable.needsPricing=true;
 assert.throws(()=>applyAction(state,'catalog.update',{catalogId:cable.id,price:10,changePrice:0,futureOnly:true},actor),/positive prices/);
 assert.throws(()=>applyAction(state,'catalog.update',{catalogId:cable.id,price:10,changePrice:12,futureOnly:true,cost:999},actor),/default prices/);
 const result=applyAction(state,'catalog.update',{catalogId:cable.id,price:'12.99',changePrice:'15.00',futureOnly:true},actor);
 assert.equal(result.price,12.99);
 assert.equal(result.changePrice,15);
 assert.equal(result.needsPricing,false);
 assert.equal(result.cost,.29);
 assert.equal(jack.price,19);
 assert.deepEqual(order.entries[0],entry);
 assert.equal(order.entries[0].rate,33);
});
