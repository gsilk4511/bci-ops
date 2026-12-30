import {deploymentSecret} from '../UserSecurity/deployment-secret.js';

const graph='https://graph.microsoft.com';
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

// Only used when nothing was submitted or Graph explicitly rejected the send.
export class MailNotSubmitted extends Error{
 constructor(message,status){super(message);this.status=status;}
}

export function microsoft365DocumentMail(env,from,request=fetch){
 const tenant=env.BCI_WORK_ORDER_GRAPH_TENANT_ID;
 const client=env.BCI_WORK_ORDER_GRAPH_CLIENT_ID;
 if(!uuid.test(tenant||'')||!uuid.test(client||'')||!from)return null;
 let secret;
 try{secret=deploymentSecret(env,'BCI_WORK_ORDER_GRAPH_CLIENT_SECRET');}
 catch{return null;}
 if(!secret?.trim())return null;
 let access, pending;
 async function token(){
  if(access&&Date.now()<access.expires)return access.value;
  pending??=(async()=>{
   const result=await request('https://login.microsoftonline.com/'+tenant+'/oauth2/v2.0/token',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
    body:new URLSearchParams({client_id:client,client_secret:secret,grant_type:'client_credentials',scope:graph+'/.default'})
   });
   if(!result.ok)throw Error('Microsoft 365 authentication failed.');
   const data=await result.json();
   if(typeof data.access_token!=='string'||!data.access_token.trim())throw Error('Microsoft 365 did not return an access token.');
   access={value:data.access_token,expires:Date.now()+Math.max(0,(Number(data.expires_in)||0)-120)*1000};
   return access.value;
  })().finally(()=>{pending=undefined;});
  return pending;
 }
 function checkSize(attachments){
  const encoded=attachments.reduce((sum,{content})=>sum+4*Math.ceil(content.length/3),0);
  // Leave headroom under Graph's request limit for message text and JSON.
  if(encoded>3_900_000||attachments.some(({content})=>content.length>=3_000_000)){
   return 'The PDFs are too large to send through Microsoft 365 from BCI Ops. Download them and send through Outlook.';
  }
  return null;
 }
 async function sendPacket(fields,attachments){
  const sizeError=checkSize(attachments);
  if(sizeError)throw Error(sizeError);
  let bearer;
  try{bearer=await token();}
  catch{throw new MailNotSubmitted('Microsoft 365 authentication failed. Ask your administrator to check the outbound mailbox configuration.',503);}
  const result=await request(graph+'/v1.0/users/'+encodeURIComponent(from)+'/sendMail',{
   method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
   headers:{Authorization:'Bearer '+bearer,'Content-Type':'application/json'},
   body:JSON.stringify({message:{
    subject:fields.subject,body:fields.html?{contentType:'HTML',content:fields.html}:{contentType:'Text',content:fields.message},
    toRecipients:[{emailAddress:{address:fields.to}}],
    attachments:attachments.map(({filename,content,contentType='application/pdf',cid})=>({
     '@odata.type':'#microsoft.graph.fileAttachment',name:filename,contentType,contentBytes:content.toString('base64'),
     ...(cid?{contentId:cid,isInline:true}:{})
    }))
   }})
  });
  // 202 means Microsoft accepted the request, not that the recipient received it.
  // Do not automatically repeat a write if its outcome is uncertain.
  if(result.status!==202){
   if(result.status===401)access=undefined;
   if(result.status===401||result.status===403)throw new MailNotSubmitted('Microsoft 365 rejected the send. Ask your administrator to check the outbound mailbox and its permissions.',503);
   if(result.status===429)throw new MailNotSubmitted('Microsoft 365 is throttling email. Wait before trying again.',429);
   if(result.status===413)throw new MailNotSubmitted('Microsoft 365 rejected the packet size. Download the PDFs and send them through Outlook.',413);
   if(result.status===400||result.status===404)throw new MailNotSubmitted('Microsoft 365 rejected the message. Check the outbound mailbox configuration or send through Outlook.',502);
   throw Error('Microsoft 365 did not confirm acceptance.');
  }
 }
 return {from,checkSize,sendPacket,send:(fields,pdf,filename)=>sendPacket(fields,[{filename,content:pdf}])};
}
