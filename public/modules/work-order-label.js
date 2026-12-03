// A display label only: persisted titles, IDs and issued records remain intact.
export const projectAbbreviationPattern=/^[A-Z0-9][A-Z0-9-]{0,10}[A-Z0-9]$/;
export const projectAbbreviationHint='Use 2–12 letters or numbers, such as BETA. A hyphen is allowed inside the abbreviation.';

export function projectAbbreviation(value){
 const abbreviation=typeof value==='string'?value.trim().toUpperCase():'';
 if(!projectAbbreviationPattern.test(abbreviation))throw Error('Enter a project abbreviation. '+projectAbbreviationHint);
 return abbreviation;
}

export function workOrderLabel(order,project){
 const number=project?.number;
 if(typeof number!=='string'||!/^[0-9]{2}-[0-9]{3,}$/.test(number))return order?.title||'Work order';
 const title=order?.title||'';
 const separator=' · Work Order ';
 const suffix=title.startsWith(number+separator)?title.slice(number.length+separator.length):'';
 const n=order?.workorderNumber??(/^[1-9][0-9]*$/.test(suffix)?Number(suffix):null);
 if(!Number.isSafeInteger(n)||n<1)return title||'Work order';
 const abbreviation=projectAbbreviationPattern.test(project?.abbreviation||'')?project.abbreviation:'';
 return [number,abbreviation,'WO'+n].filter(Boolean).join(' : ');
}

export const workOrderTagMax=32;
export const suggestedWorkOrderTags=['Audio','Access Control','Security','Cameras','Relabel'];

export function normalizeWorkOrderTag(value){
 if(value===undefined)return '';
 if(typeof value!=='string')throw Error('Enter a work order tag as text.');
 const tag=value.trim().replace(/ +/g,' ');
 if(!tag)return '';
 if(tag.length>workOrderTagMax||!/^[\p{L}\p{M}\p{N} &+/'()._-]+$/u.test(tag))
  throw Error('Use up to '+workOrderTagMax+' characters for the work order tag, with no line breaks or markup.');
 return tag;
}

// Internal screen label only; printed and issued documents keep their original titles.
export function taggedWorkOrderLabel(order,project){
 const label=workOrderLabel(order,project);
 return order?.tag?label+' - '+order.tag:label;
}
