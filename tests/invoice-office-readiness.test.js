import test from 'node:test';
import assert from 'node:assert/strict';
import {officeEmailLabel,officeEmailPrerequisites,officeHandoffRevision} from '../public/modules/invoice-office-readiness.js';

test('an unreviewed work order shows its remaining steps, while a reviewed packet is sendable',()=>{
 const order={id:'wo'};
 assert.deepEqual(officeEmailPrerequisites({order,office:{enabled:false}}),[
  'Submit the work order for closeout.','Mark the closeout reviewed.',
  'Create a BCI invoice that includes this work order.','Configure and enable the outgoing mailbox and office recipient.']);
 order.closeout={reviewedAt:'today'};
 assert.deepEqual(officeEmailPrerequisites({order,draft:{id:'d'},office:{enabled:true}}),[]);
 assert.match(officeEmailPrerequisites({order:{...order,invoice:{number:'123'}},office:{enabled:true}})[0],/already recorded/);
 assert.match(officeEmailPrerequisites({order,allowed:false})[0],/billing access/);
 assert.match(officeEmailPrerequisites({order,practice:true})[0],/Practice Mode/);
});

test('accepted sends get a resend label; pending and uncertain attempts cannot send again',()=>{
 const order={closeout:{reviewedAt:'today'}},office={enabled:true},accepted={status:'accepted',acceptedAt:'legacy'};
 assert.equal(officeHandoffRevision(accepted),'legacy');
 assert.equal(officeEmailLabel(accepted),'Re-send to Admin');
 assert.deepEqual(officeEmailPrerequisites({order,office,draft:{handoff:accepted}}),[]);
 for(const status of ['sending','uncertain']){
  const handoff={status,previousAccepted:accepted};
  assert.equal(officeEmailLabel(handoff),'Re-send to Admin');
  assert.equal(officeEmailPrerequisites({order,office,draft:{handoff}}).length,1);
 }
});
