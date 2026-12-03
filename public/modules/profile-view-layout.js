// Shared allowlist: only layout metadata ever reaches persisted preferences.
export const profileCardNames=Object.freeze({
 profile:'My profile',feeds:'Weather & feeds',intake:'Email intake',manager:'Business Manager',
 projects:'My work orders & projects',contribution:'Technician contribution',weekly:'My last five weeks',
 payPeriod:'My pay period',history:'Time history',leave:'Time off',directory:'Team directory',
 teamProfiles:'Staff profiles',requests:'Pending time off'
});
export function defaultProfileCards(){
 return Object.keys(profileCardNames).map(id=>({id,w:id==='profile'?8:id==='feeds'?4:12,h:0}));
}
export function cleanProfileCards(cards){
 if(!Array.isArray(cards)||cards.length>Object.keys(profileCardNames).length)throw Error('Invalid profile layout.');
 const seen=new Set();
 const saved=cards.map(card=>{
  if(!card||typeof card!=='object'||typeof card.id!=='string'||!Object.hasOwn(profileCardNames,card.id)||seen.has(card.id)||
    !Number.isInteger(card.w)||card.w<3||card.w>12||!Number.isInteger(card.h)||card.h<0||card.h>6)
   throw Error('Invalid profile card size or order.');
  seen.add(card.id);
  return {id:card.id,w:card.w,h:card.h};
 });
 return saved.concat(defaultProfileCards().filter(row=>!seen.has(row.id)));
}
export function rearrangeProfileCards(cards,from,to,after=false){
 if(from===to||!cards.some(card=>card.id===to))return cards;
 const row=cards.find(card=>card.id===from);
 if(!row)return cards;
 const result=cards.filter(card=>card.id!==from);
 result.splice(result.findIndex(card=>card.id===to)+(after?1:0),0,row);
 return result;
}
