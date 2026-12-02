import {can,esc,practiceMode,send} from '../app.js';

export function openMaterialDefaultPrice(item,{onReturn}={}){
 if(!item||item.type!=='material'||practiceMode||!can('pricing.view')||!can('catalog.update'))return;
 const dialog=document.createElement('dialog');
 dialog.className='bci-release-dialog';
 dialog.setAttribute('aria-label','Edit catalog default price');
 dialog.innerHTML=`<div class="bci-release-dialog-shell"><div class="bci-release-dialog-bar">
  <h2>Catalog default price</h2><button type="button" class="secondary small" data-close-default-price>Back to materials</button></div>
  <div class="bci-release-dialog-body"><p><strong>${esc(item.name)}</strong>${item.sku?' · '+esc(item.sku):''}</p>
  <p class="muted">This updates the catalog defaults for future entries. Existing work-order charges and approved change orders stay as recorded.</p>
  <form><div class="field"><label for="materialDefaultBase">Base selling price</label>
   <input id="materialDefaultBase" name="price" type="number" min="0.01" step="0.01" required value="${Number(item.price)>0?esc(item.price):''}"></div>
   <div class="field"><label for="materialDefaultChange">Change-order price</label>
   <input id="materialDefaultChange" name="changePrice" type="number" min="0" step="0.01" required value="${item.changePrice!=null?esc(item.changePrice):''}"></div>
   <p class="form-error" role="alert" hidden></p><button class="primary" type="submit">Save default price</button>
  </form></div></div>`;
 const form=dialog.querySelector('form'), close=dialog.querySelector('[data-close-default-price]'),submit=form.querySelector('[type=submit]');
 const errorBox=form.querySelector('.form-error');
 let busy=false,saved=false;
 close.addEventListener('click',()=>dialog.close());
 dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
 dialog.addEventListener('close',()=>{dialog.remove();onReturn?.({saved});},{once:true});
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(busy)return;
  errorBox.hidden=true;
  busy=close.disabled=submit.disabled=true;
  try{
   const values=Object.fromEntries(new FormData(form));
   await send('catalog.update',{catalogId:item.id,price:values.price,changePrice:values.changePrice,futureOnly:true});
   saved=true;dialog.close();
  }catch(error){errorBox.hidden=false;errorBox.textContent=error.message;}
  finally{busy=close.disabled=submit.disabled=false;}
 });
 document.body.append(dialog);dialog.showModal();
}
