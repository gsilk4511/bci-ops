import {closeSync,fstatSync,openSync,readSync,constants} from 'node:fs';
import {isAbsolute} from 'node:path';

// Resolve server deployment inputs only. Never pass an app request or stored
// setting into this function. Files can be mounted read-only by the host.
export function deploymentSecret(env,name){
 const inline=env[name],file=env[name+'_FILE'];
 if(!file)return inline;
 if(inline)throw Error('Configure only one source for '+name+'.');
 let fd;
 try{
  if(!isAbsolute(file))throw Error();
  fd=openSync(file,constants.O_RDONLY|constants.O_NONBLOCK);
  if(!fstatSync(fd).isFile())throw Error();
  const data=Buffer.alloc(4097);
  let length=0,count=0;
  do{count=readSync(fd,data,length,data.length-length,null);length+=count;}while(count&&length<data.length);
  if(!length||length>=data.length)throw Error();
  const value=data.subarray(0,length).toString('utf8').replace(/\r?\n$/,'');
  if(!value.trim()||/[\r\n\0\ufffd]/.test(value))throw Error();
  return value;
 }catch{
  throw Error('Could not read a valid secret from '+name+'_FILE.');
 }finally{if(fd!==undefined)closeSync(fd);}
}
