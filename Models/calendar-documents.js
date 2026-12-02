import {randomUUID} from 'node:crypto';

export const maxAppointmentFileBytes=2_000_000;
export const maxAppointmentFiles=5;

function parseFile(content){
 const match=typeof content==='string'&&content.length<2_667_000&&/^data:(application\/pdf|image\/(?:jpeg|png));base64,([A-Za-z0-9+/]+={0,2})$/.exec(content);
 if(!match)throw Error('Upload PDF, JPEG, or PNG files only.');
 const [ ,mime,b64]=match,bytes=Buffer.from(b64,'base64');
 const valid=mime==='application/pdf'?/^%PDF-[12]\.\d/.test(bytes.subarray(0,8).toString())&&/%%EOF\s*$/.test(bytes.subarray(-1024).toString()):
  mime==='image/jpeg'?bytes.length>=5&&bytes.subarray(0,2).toString('hex')==='ffd8'&&bytes.subarray(-2).toString('hex')==='ffd9':
  bytes.length>=24&&bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&bytes.subarray(12,16).toString()==='IHDR';
 if(bytes.length>maxAppointmentFileBytes||bytes.toString('base64')!==b64||!valid)throw Error('Invalid file or file exceeds 2 MB.');
 return {mime,bytes};
}
export function appointmentFiles(rows,existing,inputs,removed){
 if(!Array.isArray(inputs)||inputs.length>maxAppointmentFiles||!Array.isArray(removed)||removed.length>maxAppointmentFiles)throw Error('Select up to five appointment files.');
 const old=existing?.files||[];
 if(removed.some(id=>!old.some(file=>file.id===id)))throw Error('Attachment not found.');
 const files=[...old.filter(file=>!removed.includes(file.id)),...inputs.map(input=>{
  const name=typeof input?.name==='string'?input.name.trim():'';
  if(!name||name.length>160||/[\u0000-\u001f\u007f/\\]/.test(name))throw Error('Enter a valid file name up to 160 characters.');
  const {mime,bytes}=parseFile(input.content);
  const extension={'application/pdf':/\.pdf$/i,'image/png':/\.png$/i,'image/jpeg':/\.jpe?g$/i}[mime];
  if(!extension.test(name))throw Error('File extension does not match the file type.');
  return {id:randomUUID(),name,mime,size:bytes.length,content:input.content};
 })];
 if(files.length>maxAppointmentFiles||files.reduce((n,x)=>n+x.size,0)>maxAppointmentFileBytes)throw Error('Use up to five files and 2 MB total per appointment.');
 const used=rows.filter(row=>row.id!==existing?.id).flatMap(row=>row.files||[]).reduce((n,x)=>n+x.size,0);
 if(inputs.length&&used+files.reduce((n,x)=>n+x.size,0)>4_000_000)throw Error('Appointment file storage is full. Remove an outdated attachment first.');
 return files;
}
export function readAppointmentFile(row,id){
 const file=row?.files?.find(file=>file.id===id);
 return file&&{name:file.name,...parseFile(file.content)};
}
