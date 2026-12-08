import mariadb from 'mariadb';
import {securityConfig} from '../UserSecurity/enrollment.js';
import {createAccountEmailChannel} from '../UserSecurity/email-channel.js';
import {documentEmailSettings} from '../Server/document-email-settings.js';
import {makeSecurityStore} from '../UserSecurity/store.js';
import {makeNativeAuth,verifyNativeKey} from '../UserSecurity/native.js';

const [email,confirmed]=process.argv.slice(2);
if(process.argv.length!==4||!email||confirmed!=='INVITE '+email||
 process.env.APP_AUTH_MODE!=='native'||process.env.DB_PROVIDER!=='mariadb'||process.env.BCI_USER_SECURITY!=='required')
 throw Error('Native MariaDB deployment only. Usage: node scripts/invite-native-admin.js email@example.org "INVITE email@example.org"');
const security=securityConfig(process.env);
if(!security.owners.includes(email))throw Error('Use an exact configured BCI_ADMIN_EMAILS address.');
for(const name of ['DB_HOST','DB_USER','DB_PASSWORD','DB_NAME'])if(!process.env[name])throw Error('Missing '+name);
const pool=mariadb.createPool({host:process.env.DB_HOST,port:Number(process.env.DB_PORT||3306),user:process.env.DB_USER,
 password:process.env.DB_PASSWORD,database:process.env.DB_NAME,connectionLimit:1,connectTimeout:6000});
try{
 const store=await makeSecurityStore(pool);
 verifyNativeKey(await store.read(),security.key);
 const documentEmail=documentEmailSettings(process.env,security);
 const state=await store.read();
 if(!documentEmail.accountMailer(state))throw Error('The approved invoice mail connection is not configured for account email.');
 const mail=createAccountEmailChannel({loadMailer:async()=>documentEmail.accountMailer(await store.read())});
 const auth=makeNativeAuth({store,key:security.key,owners:security.owners,
  lookupRole:async()=>address=>security.owners.includes(address)?'admin':null,
  sendLink:(address,purpose,token)=>mail.sendAccountLink(address,purpose,process.env.PUBLIC_ORIGIN+'/login#'+token)});
 const result=await auth.issue(null,'invite',email,{consoleBootstrap:true});
 if(!result.sent)throw Error(result.error||'Account email not sent.');
 console.log('Setup email accepted by the mail provider. The link was not printed.');
}catch(error){
 console.error(error.sqlState?'MariaDB operation failed':error.message);
 process.exitCode=1;
}finally{await pool.end();}
