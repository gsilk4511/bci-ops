// Built only into the isolated work-order print preview, not invoices or payroll.
export function addWorkOrderEmail(preview,toolbar,{id,title,from,enabled,request=fetch}){
 const doc=preview.document;
 const el=(tag,props={})=>Object.assign(doc.createElement(tag),props);
 const launcher=el('button',{type:'button',className:'secondary',textContent:'Email PDF','ariaExpanded':'false'});
 const form=el('form',{className:'print-email-panel',hidden:true});
 const status=el('p',{role:'status'});
 const links=el('div',{className:'print-email-links'});
 const fields=el('div',{hidden:true});
 const sender=el('p',{textContent:enabled?'From: '+from:''});
 const label=(name,control)=>{
  const l=el('label');l.append(el('span',{textContent:name}),control);return l;
 };
 const to=el('input',{type:'email',required:true,maxLength:254,autocomplete:'email',placeholder:'name@company.com'});
 const subject=el('input',{type:'text',required:true,maxLength:180,value:('Work order: '+title).slice(0,180)});
 const message=el('textarea',{required:true,rows:4,maxLength:5000,value:'Hi,\n\nAttached is the work order PDF for '+title+'.\n\nThank you,\nBCI ELITE'});
 const confirmation=el('input',{type:'checkbox',required:true});
 const consent=label('I reviewed the PDF and confirm this recipient.',confirmation);
 consent.className='print-email-confirm';
 const send=el('button',{type:'submit',className:'primary',textContent:'Send email with PDF'});
 fields.append(sender,label('To',to),label('Subject',subject),label('Message',message),consent,send);
 form.append(status,links,fields);toolbar.append(launcher,form);
 let url,token,working=false,finished=false;
 launcher.onclick=async()=>{
  if(form.hidden===false){
   if(working)return;
   form.hidden=true;launcher.ariaExpanded='false';launcher.focus();return;
  }
  form.hidden=false;launcher.ariaExpanded='true';
  if(url){if(enabled&&!finished)to.focus();return;}
  launcher.disabled=true;status.textContent='Preparing the work order PDF…';
  try{
   const r=await request('/api/work-order-pdf?id='+encodeURIComponent(id),{credentials:'same-origin',cache:'no-store'});
   if(!r.ok||!r.headers.get('content-type')?.startsWith('application/pdf')){
    const body=await r.json().catch(()=>({}));throw Error(body.error||'Could not prepare the PDF. Reopen the print preview and try again.');
   }
   const filename=/filename="([A-Za-z0-9_.-]+)"/.exec(r.headers.get('content-disposition')||'')?.[1]||'BCI-Work-Order.pdf';
   token=r.headers.get('x-bci-mail-preview');
   if(token)sender.textContent='From: '+(r.headers.get('x-bci-mail-from')||from);
   url=URL.createObjectURL(await r.blob());
   const open=el('a',{textContent:'View PDF',href:url,target:'_blank',rel:'noopener noreferrer'});
   const download=el('a',{textContent:'Download PDF',href:url,download:filename});
   links.append(open,download);
   fields.hidden=!(enabled&&token);
   status.textContent=fields.hidden?'Direct email isn’t configured. Download this PDF and attach it in your email app.':
    'Review the attachment, enter a recipient, and confirm before sending.';
   if(fields.hidden)download.focus();else to.focus();
  }catch(error){status.textContent=error.message;}
  finally{launcher.disabled=false;}
 };
 preview.addEventListener?.('pagehide',()=>{if(url)URL.revokeObjectURL(url);},{once:true});
 form.onsubmit=async event=>{
  event.preventDefault();
  if(!enabled||!token||working||finished||!confirmation.checked||!form.reportValidity())return;
  working=true;send.disabled=true;status.textContent='Sending…';
  try{
   const r=await request('/api/work-order-email',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({workorderId:id,previewToken:token,to:to.value,subject:subject.value,message:message.value,confirmation:'SEND'})});
   const body=await r.json();
   if(!r.ok||!body.accepted){
    if([409,502].includes(r.status))finished=true;
    status.textContent=body.error||'The email server did not confirm acceptance.';return;
   }
   status.textContent='Mail service accepted the email for '+body.to+'. Delivery is not confirmed.';finished=true;
  }catch{
   status.textContent='Could not confirm the send. Check your mail server before retrying.';finished=true;
  }finally{working=false;send.disabled=finished;}
 };
}
