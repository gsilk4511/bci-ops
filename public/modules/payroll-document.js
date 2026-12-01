const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const key=value=>String(value??'').trim().toLowerCase();
const hours=value=>Number(value||0).toFixed(2);
const month=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const dateLabel=(value,year=true)=>{
 const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
 return m&&month[Number(m[2])-1]?`${month[Number(m[2])-1]} ${Number(m[3])}${year?', '+m[1]:''}`:value;
};
const categories={labor:'Work',travel:'Travel',shop:'Shop / office',pto:'Vacation / PTO',sick:'Sick',holiday:'Holiday'};
const cols=['regular','overtime','pto','sick','holiday'];

function jobLabel(entry){
 const project=String(entry.projectNumber??'').trim(), title=String(entry.job??'').trim();
 if(!title)return project||'—';
 const match=/^(.*?)\s*[·|–—-]\s*Work Order\s+(\d+)$/i.exec(title);
 if(match&&(!project||key(project)===key(match[1])))return `${project||match[1]} WO ${match[2]}`;
 if(!project||key(title)===key(project)||title.toLowerCase().startsWith(project.toLowerCase()+' · '))return title;
 return project+' · '+title;
}

export function payrollDocument(run, people=[]){
 const staff=new Map(people.map(({email,name})=>[key(email),name]));
 const knownName=(email,fallback)=>staff.get(key(email))||String(fallback??'').trim()||email||'—';
 const sums=Object.fromEntries(cols.map(col=>[col,0]));
 const rows=(run.rows||[]).map(row=>{
  for(const col of cols)sums[col]+=Math.round(Number(row[col]||0)*100);
  return '<tr><th scope="row">'+esc(knownName(row.key,row.employee))+'</th>'+cols.map(col=>'<td>'+hours(row[col])+'</td>').join('')+'</tr>';
 }).join('');
 const entries=[...(run.entries||[])].sort((a,b)=>String(a.date||'').localeCompare(String(b.date||'')));
 const sameYear=String(run.start).slice(0,4)===String(run.end).slice(0,4);
 const period=esc(dateLabel(run.start,!sameYear))+' to '+esc(dateLabel(run.end));
 return `<article class="payroll-sheet"><section class="payroll-summary">
 <h1>BCI ELITE · Approved payroll</h1>
 <p class="payroll-period"><strong>${period}</strong> · Pay date ${esc(dateLabel(run.payDate))} · Approved by ${esc(knownName(run.approvedBy,run.approvedBy))}</p>
 <table class="payroll-totals" aria-label="Approved employee hours by pay category"><thead><tr>
 <th scope="col">Employee</th><th scope="col">Regular</th><th scope="col">Overtime</th><th scope="col">PTO</th><th scope="col">Sick</th><th scope="col">Holiday</th></tr></thead>
 <tbody>${rows}</tbody><tfoot><tr><th scope="row">Total hours by category</th>${cols.map(col=>'<td>'+hours(sums[col]/100)+'</td>').join('')}</tr></tfoot></table>
 </section>${entries.length?`<section class="payroll-support" aria-label="Supporting time entries"><table class="payroll-entry-table">
 <colgroup><col class="payroll-entry-date"><col class="payroll-entry-name"><col><col class="payroll-entry-type"><col class="payroll-entry-hours"></colgroup>
 <thead><tr><th colspan="5" class="payroll-support-heading">Supporting time entries <small>(${entries.length})</small><small class="payroll-support-period">${period}</small></th></tr>
 <tr><th scope="col">Date</th><th scope="col">Employee</th><th scope="col">Project / WO</th><th scope="col">Category</th><th scope="col">Hours</th></tr></thead>
 <tbody>${entries.map(e=>`<tr><td>${esc(dateLabel(e.date,!sameYear))}</td><td>${esc(knownName(e.employeeEmail||(key(e.tech).includes('@')?e.tech:''),e.tech))}</td><td>${esc(jobLabel(e))}</td><td>${esc(categories[e.type]||e.type)}</td><td>${hours(e.quantity)}</td></tr>`).join('')}</tbody></table></section>`:''}</article>`;
}
