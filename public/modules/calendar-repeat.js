import {dayShift,monthShift} from './calendar-time.js';

export const appointmentTypes=Object.freeze({
 business:'Business Appointment',meeting:'Internal Meeting',client:'Client Meeting',
 walkthrough:'Site Walkthrough',training:'Training',reminder:'Reminder',other:'Other'
});
export const appointmentFrequencies=Object.freeze({
 none:'Does not repeat',daily:'Daily',weekdays:'Weekdays',weekly:'Weekly',
 biweekly:'Every two weeks',monthly:'Monthly',yearly:'Yearly'
});

// Use date-only arithmetic so every occurrence keeps its Eastern wall-clock time.
export function appointmentDays(row,{start=row.date,end=row.repeat?.until||row.date}={}){
 const dates=[],frequency=row.repeat?.frequency||'none';
 const through=row.repeat?.until&&row.repeat.until<end?row.repeat.until:end;
 if(frequency==='none'||!row.repeat?.until)return row.date>=start&&row.date<=end?[row.date]:[];
 const every={daily:1,weekdays:1,weekly:7,biweekly:14}[frequency],monthStep=frequency==='yearly'?12:1;
 const months=date=>Number(date.slice(0,4))*12+Number(date.slice(5,7));
 const first=Math.max(0,Math.floor(every?(Date.parse(start)-Date.parse(row.date))/(86400000*every):(months(start)-months(row.date))/monthStep));
 for(let n=first;n<=731;n++){
  const date=every?dayShift(row.date,n*every):monthShift(row.date,n*monthStep);
  if(date>through)break;
  if(date>=start&&(frequency!=='weekdays'||![0,6].includes(new Date(date+'T00:00:00Z').getUTCDay())))dates.push(date);
 }
 return dates;
}
