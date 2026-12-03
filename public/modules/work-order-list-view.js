// List-only presentation. Never change status or reorder the app's source records.
export const workOrderFilters = Object.freeze({
  active: 'Active work orders',
  all: 'All work orders',
  staged: 'Invoice Staged',
  invoiced: 'Invoiced work orders',
  closed: 'Closed / paid work orders',
});
export const workOrderSorts = Object.freeze({
  project: 'Project / work order number',
  created: 'Date created',
  job: 'Job name',
  customer: 'Customer / project',
  status: 'Status',
  entries: 'Entry count',
  bill: 'Estimated bill',
});
export const defaultWorkOrderView = Object.freeze({filter: 'active', sort: 'project', direction: 'asc'});
const numeric = new Intl.Collator('en', {numeric: true, sensitivity: 'base'});
const compare = (a, b) => numeric.compare(String(a ?? ''), String(b ?? ''));
const hasOption = (options, key) => Object.hasOwn(options, key);

export function workOrderBucket(order) {
  if (['closed', 'paid'].includes(order.status) || order.invoice?.status === 'paid' || order.invoice?.paidAt) return 'closed';
  if (order.status === 'invoiced' || order.invoice?.number) return 'invoiced';
  if (order.invoiceStaged===true) return 'staged';
  return order.status === 'released' && !order.closeout ? 'active' : null;
}
const workOrderStates=Object.freeze({
 'awaiting-signoff':'Awaiting Signoff',released:'Released','corrections-requested':'Corrections Requested',
 'ready-for-review':'Ready for Review',reviewed:'Reviewed','invoice-staged':'Invoice Staged',
 invoiced:'Invoiced',paid:'Paid',closed:'Closed',unknown:'Unknown'
});
export function workOrderState(order){
 const bucket=workOrderBucket(order);
 const key=bucket==='staged'?'invoice-staged':bucket==='invoiced'?'invoiced':
  bucket==='closed'&&(order.status==='paid'||order.invoice?.status==='paid'||order.invoice?.paidAt)?'paid':
  order.status==='released'&&order.correctionRequest?'corrections-requested':order.status;
 return Object.hasOwn(workOrderStates,key)?key:'unknown';
}
export function workOrderStatusBadge(order,mobile=false){
 const state=workOrderState(order), label=workOrderStates[state];
 return `<span class="${mobile?'wo-mobile-state ':''}wo-status wo-status-${state}" title="${label}">${label}</span>`;
}
function sequence(order) {
  const value = order.workorderNumber ?? String(order.title ?? '').match(/(?:\bWork Order\s+|\bWO)(\d+)\s*$/i)?.[1];
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : Number.MAX_SAFE_INTEGER;
}
const time = value => Date.parse(value) || 0;

export function selectWorkOrders(orders, options = {}, lookups = {}) {
  const filter = hasOption(workOrderFilters, options.filter) ? options.filter : defaultWorkOrderView.filter;
  const sort = hasOption(workOrderSorts, options.sort) ? options.sort : defaultWorkOrderView.sort;
  const sign = options.direction === 'desc' ? -1 : 1;
  const rows = orders.filter(order => filter === 'all' || workOrderBucket(order) === filter)
    .map(order => ({
      order,
      projectNumber: lookups.project?.(order.projectId)?.number || '',
      sequence: sequence(order),
      value: sort === 'job' ? order.title :
        sort === 'created' ? time(order.createdAt) :
        sort === 'customer' ? lookups.label?.(order) :
        sort === 'entries' ? order.entries?.length || 0 :
        sort === 'bill' ? lookups.bill?.(order)?.total || 0 : workOrderState(order),
    }));
  return rows.sort((a, b) => {
    if (sort !== 'project') {
      const ordered = ['created', 'entries', 'bill'].includes(sort) ? a.value - b.value : compare(a.value, b.value);
      if (ordered) return ordered * sign;
    }
    // Keep missing project numbers at the end, even when reversing project groups.
    if (Boolean(a.projectNumber) !== Boolean(b.projectNumber)) return a.projectNumber ? -1 : 1;
    const byProject = compare(a.projectNumber, b.projectNumber) || compare(a.order.projectId, b.order.projectId);
    if (byProject) return byProject * (sort === 'project' ? sign : 1);
    // Keep WO1 above WO2 inside each project, regardless of project direction.
    return a.sequence - b.sequence || compare(a.order.title, b.order.title) || compare(a.order.id, b.order.id);
  }).map(({order}) => order);
}
