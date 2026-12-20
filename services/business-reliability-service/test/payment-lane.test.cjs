'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const P=require('../src/profitability.js');
test('79 dollar PayPal estimate rounds fee to 2.85 and net to 76.15',()=>{
 const r=P.calculatePaymentLane();
 assert.equal(r.estimatedFee,2.85);
 assert.equal(r.estimatedNetPerJob,76.15);
 assert.equal(r.paidJobs,0);
 assert.equal(r.actualGrossReceived,0);
 assert.equal(r.actualNetReceived,0);
 assert.equal(r.feeFormula,'(79.00 × 2.99%) + 0.49');
});
test('payment lane keeps projected and actual receipts separate',()=>{
 const r=P.calculatePaymentLane({paidJobs:2,actualGrossReceived:158});
 assert.equal(r.projectedGrossAtPaidJobs,158);
 assert.equal(r.actualGrossReceived,158);
 assert.equal(r.actualNetReceived,152.30);
});
test('payment lane validates percentages, negative values and impossible refunds',()=>{
 assert.throws(()=>P.calculatePaymentLane({feePct:101}),/between 0 and 100/);
 assert.throws(()=>P.calculatePaymentLane({paidJobs:-1}),/non-negative/);
 assert.throws(()=>P.calculatePaymentLane({actualGrossReceived:10,refunds:11}),/cannot exceed/);
});
