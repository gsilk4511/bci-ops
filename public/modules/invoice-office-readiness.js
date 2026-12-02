export const officeHandoffRevision=handoff=>handoff?.attemptId||handoff?.acceptedAt||handoff?.at||'legacy-accepted';

export function officeEmailLabel(handoff){
 return handoff?.status==='accepted'||handoff?.previousAccepted?'Re-send to Admin':'Email to Office Admin';
}

export function officeEmailPrerequisites({order,draft,office,allowed=true,practice=false,projectAvailable=true,internal=order?.internalTask}){
 if(practice)return ['Exit Practice Mode to email a real invoice.'];
 if(!allowed||order?.billingHidden)return ['Ask an administrator for project billing access.'];
 if(internal)return ['Internal work orders cannot be emailed as client invoice packets.'];
 if(order?.invoice)return ['A QuickBooks invoice is already recorded. Print the existing invoice instead of sending another invoice-creation request.'];
 const steps=[];
 if(!projectAvailable)steps.push('Link the work order to an available project and billing client.');
 if(order&&!order.closeout)steps.push('Submit the work order for closeout.');
 if(order&&!order.closeout?.reviewedAt)steps.push('Mark the closeout reviewed.');
 if(!draft)steps.push('Create a BCI invoice that includes this work order.');
 if((draft?.workorderIds?.length||0)>24)steps.push('This packet has too many work orders for one email. Download the PDFs and send them separately.');
 if(!office?.enabled)steps.push('Configure and enable the outgoing mailbox and office recipient.');
 if(draft?.handoff?.status==='sending')steps.push('Wait for the current send to finish, then refresh.');
 else if(draft?.handoff&&draft.handoff.status!=='accepted')steps.push('Check with the office: the last send could not be confirmed. Resending is blocked to prevent a duplicate.');
 return steps;
}
