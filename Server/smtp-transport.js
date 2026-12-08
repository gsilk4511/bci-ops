import nodemailer from 'nodemailer';

const domain=/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

export function mailAddress(value){
 const raw=typeof value==='string'?value.trim():'';
 const match=/^([a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*)@([a-z0-9.-]+)$/i.exec(raw);
 return raw.length<=254&&match&&match[1].length<=64&&domain.test(match[2])?match[1]+'@'+match[2].toLowerCase():null;
}

export function invoiceSmtpConnection(env=process.env,createTransport=options=>nodemailer.createTransport(options)){
 if((env.BCI_WORK_ORDER_EMAIL_PROVIDER||'smtp')!=='smtp')return null;
 const from=mailAddress(env.BCI_WORK_ORDER_EMAIL_FROM);
 const host=env.BCI_WORK_ORDER_SMTP_HOST, port=env.BCI_WORK_ORDER_SMTP_PORT;
 const user=env.BCI_WORK_ORDER_SMTP_USER,pass=env.BCI_WORK_ORDER_SMTP_PASSWORD;
 if(!domain.test(host||'')||!['465','587'].includes(port)||typeof user!=='string'||!user.trim()||
  typeof pass!=='string'||!pass.trim()||!from)return null;
 const transport=createTransport({host,port:Number(port),secure:port==='465',requireTLS:port==='587',
  auth:{user,pass},tls:{servername:host,rejectUnauthorized:true,minVersion:'TLSv1.2'},
  connectionTimeout:5000,greetingTimeout:5000,socketTimeout:12000,dnsTimeout:5000,
  logger:false,debug:false,disableFileAccess:true,disableUrlAccess:true});
 return {from,transport};
}
