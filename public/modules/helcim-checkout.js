const origin='https://secure.helcim.app';
let script;
let active=false;

function loadCheckout(){
 if(!script)script=new Promise((resolve,reject)=>{
  const element=document.createElement('script');
  element.src=origin+'/helcim-pay/services/start.js';
  element.onload=resolve;
  element.onerror=()=>{
   element.remove();
   script=undefined;
   reject(Error('Helcim checkout could not load. Refresh the page and try again.'));
  };
  document.head.append(element);
 });
 return script;
}

async function request(operation,workorderId,details={}){
 const response=await fetch('/api/helcim/'+operation,{
  method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({workorderId,...details})
 });
 const result=await response.json().catch(()=>({}));
 if(!response.ok)throw Error(result.error||'Could not reach BCI Operations. Refresh and check the Helcim payment.');
 return result;
}

export function checkHelcim(workorderId){
 return request('check',workorderId);
}

export function emailHelcimInvoice(workorderId,details){
 return request('email-invoice',workorderId,details);
}

export async function openHelcim(workorderId,amount,onUpdate){
 if(active)return;
 active=true;
 try{
  await loadCheckout();
  const result=await request('checkout',workorderId,{amount});
  if(result.status==='paid'){
   active=false;
   return await onUpdate(result);
  }
  const frame=window.appendHelcimPayIframe(result.checkoutToken);
  if(!frame)throw Error('Helcim checkout could not open. Check the payment before retrying.');
  frame.title='Helcim card checkout';
  const source=frame.contentWindow;
  const identifier='helcim-pay-js-'+result.checkoutToken;
  async function receive(event){
   if(event.origin!==origin||event.source!==source||event.data?.eventName!==identifier)return;
   const status=event.data.eventStatus;
   if(status!=='SUCCESS'&&status!=='HIDE')return;
   window.removeEventListener('message',receive);
   window.removeHelcimPayIframe();
   try{
    let payment=await checkHelcim(workorderId);
    if(status==='SUCCESS')for(const delay of [800,1800]){
     if(payment.status!=='open')break;
     await new Promise(resolve=>setTimeout(resolve,delay));
     payment=await checkHelcim(workorderId);
    }
    await onUpdate(payment,status==='SUCCESS');
   }catch(error){
    await onUpdate(null,status==='SUCCESS',error);
   }finally{active=false;}
  }
  // Register before the iframe can post a message back to this page.
  window.addEventListener('message',receive);
 }catch(error){
  active=false;
  throw error;
 }
}
