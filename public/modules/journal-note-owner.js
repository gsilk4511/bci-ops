// New entries have an authenticated author. Legacy records may only have an account email.
const emailKey=value=>typeof value==='string'?value.trim().toLowerCase():'';
export function ownsJournalNote(entry,email){
 const user=emailKey(email), author=emailKey(entry.createdBy);
 const legacy=emailKey(entry.employeeAttribution?.email)||emailKey(entry.employeeEmail)||
   (String(entry.tech||'').includes('@')?emailKey(entry.tech):'');
 return Boolean(user)&&user===(author||legacy);
}
