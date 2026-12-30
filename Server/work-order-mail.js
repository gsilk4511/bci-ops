import nodemailer from 'nodemailer';
import {microsoft365DocumentMail} from './m365-document-mail.js';

import {invoiceSmtpConnection,mailAddress} from './smtp-transport.js';
export {mailAddress};
export function workOrderMailFields(data){
 const to=mailAddress(data?.to);
 const subject=typeof data?.subject==='string'?data.subject.trim():'';
 const message=typeof data?.message==='string'?data.message.trim():'';
 if(!to)throw Error('Enter one valid recipient email address.');
 if(!subject||subject.length>180||/[\r\n\x00-\x1f\x7f]/.test(subject))throw Error('Enter an email subject of up to 180 characters on one line.');
 if(!message||message.length>5000||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(message))throw Error('Enter a message of up to 5,000 characters.');
 if(data.confirmation!=='SEND')throw Error('Review the PDF and confirm before sending.');
 return {to,subject,message};
}
export function workOrderMailTransport(env=process.env,createTransport=x=>nodemailer.createTransport(x),request=fetch){
 if(env.BCI_WORK_ORDER_EMAIL_ENABLED!=='YES')return null;
 const from=mailAddress(env.BCI_WORK_ORDER_EMAIL_FROM);
 const provider=env.BCI_WORK_ORDER_EMAIL_PROVIDER||'smtp';
 if(provider==='microsoft365')return microsoft365DocumentMail(env,from,request);
 const smtp=invoiceSmtpConnection(env,createTransport);
 if(!smtp)return null;
 const {transport}=smtp;
 async function sendPacket(fields,attachments){
  const result=await transport.sendMail({from:{name:'BCI ELITE',address:from},to:{address:fields.to},
   envelope:{from,to:[fields.to]},subject:fields.subject,text:fields.message,html:fields.html,
   attachments:attachments.map(({filename,content,contentType='application/pdf',cid})=>({filename,content,contentType,...(cid?{cid}:{})}))});
  if(result.accepted?.length!==1||String(result.accepted[0]).toLowerCase()!==fields.to.toLowerCase())throw Error('Mailbox did not confirm acceptance.');
 }
 return {from,sendPacket,send:(fields,pdf,filename)=>sendPacket(fields,[{filename,content:pdf}])};
}
