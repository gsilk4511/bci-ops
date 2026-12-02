import nodemailer from 'nodemailer';
import {microsoft365DocumentMail} from './m365-document-mail.js';

const domain=/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
export function mailAddress(value){
 const raw=typeof value==='string'?value.trim():'';
 const match=/^([a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*)@([a-z0-9.-]+)$/i.exec(raw);
 return raw.length<=254&&match&&match[1].length<=64&&domain.test(match[2])?match[1]+'@'+match[2].toLowerCase():null;
}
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
 if(provider!=='smtp')return null;
 const host=env.BCI_WORK_ORDER_SMTP_HOST, port=env.BCI_WORK_ORDER_SMTP_PORT, user=env.BCI_WORK_ORDER_SMTP_USER;
 const pass=env.BCI_WORK_ORDER_SMTP_PASSWORD;
 if(!domain.test(host||'')||!['465','587'].includes(port)||
  !user?.trim()||!pass?.trim()||!from)return null;
 const transport=createTransport({host,port:Number(port),secure:port==='465',requireTLS:port==='587',
  auth:{user,pass},tls:{servername:host,rejectUnauthorized:true,minVersion:'TLSv1.2'},
  connectionTimeout:5000,greetingTimeout:5000,socketTimeout:12000,dnsTimeout:5000,
  logger:false,debug:false,disableFileAccess:true,disableUrlAccess:true});
 async function sendPacket(fields,attachments){
  const result=await transport.sendMail({from:{name:'BCI ELITE',address:from},to:{address:fields.to},
   envelope:{from,to:[fields.to]},subject:fields.subject,text:fields.message,
   attachments:attachments.map(({filename,content})=>({filename,content,contentType:'application/pdf'}))});
  if(result.accepted?.length!==1||String(result.accepted[0]).toLowerCase()!==fields.to.toLowerCase())throw Error('Mailbox did not confirm acceptance.');
 }
 return {from,sendPacket,send:(fields,pdf,filename)=>sendPacket(fields,[{filename,content:pdf}])};
}
