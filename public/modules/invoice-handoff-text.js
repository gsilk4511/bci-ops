export function invoiceHandoffText(draft,{resend=false}={}){
 const title=[draft.snapshot.projectNumber,draft.snapshot.project].filter(Boolean).join(' · ');
 return {
  subject:(resend?'Copy of BCI invoice packet: ':'QuickBooks invoice to create: ')+draft.reference+' · '+title,
  message:'Hi,\n\n'+(resend?'This is another copy of the same packet. If the QuickBooks invoice already exists, do not create a duplicate.\n\n':'')+'Please create a QuickBooks invoice for '+draft.snapshot.customer+' using the billing details and any deposit credit shown on the attached BCI Operations invoice ('+draft.reference+').\n\n'+
   '1. Enter the invoice in QuickBooks using the attached BCI Operations invoice as your reference.\n'+
   '2. In the email section of the QuickBooks invoice, attach each of the included work-order PDFs for the customer.\n'+
   '3. After creating the invoice, open '+draft.reference+' in BCI Operations → Invoices, enter the QuickBooks invoice number, and choose Record QuickBooks Number. That applies it to every work order in this packet.\n\n'+
   'Included work orders:\n'+draft.snapshot.orders.map(order=>'- '+order.title).join('\n')+'\n\nThank you,\nBCI ELITE'
 };
}
