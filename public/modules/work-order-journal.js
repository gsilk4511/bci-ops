import {isInternalCostOnly} from './work-entry-charge.js';
import {byJournalDate} from './journal-date-order.js';

export function printJournalEntries(order){
 const current=new Map((order.entries||[]).map(entry=>[entry.id,entry]));
 return byJournalDate(order.closeout?.originalEntries||order.entries||[]).filter(entry=>!isInternalCostOnly(entry)&&!(current.has(entry.id)&&isInternalCostOnly(current.get(entry.id)))).map(entry=>{
  const live=current.get(entry.id);
  return {...entry,description:live?.journalNote??live?.description??entry.journalNote??entry.description};
 });
}
