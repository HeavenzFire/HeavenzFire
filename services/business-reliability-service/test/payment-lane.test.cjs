'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const P=require('../src/profitability.js');

test('HeavenzFire payment lane makes no third-party processor fee assumptions',()=>{
 const r=P.calculatePaymentLane();
 assert.equal(r.estimatedOperatingCost,0);
 assert.equal(r.estimatedNetPerJob,79);
 assert.equal(r.paidJobs,0);
 assert.equal(r.actualGrossReceived,0);
 assert.equal(r.actualNetReceived,0);
 assert.match(r.costFormula,/no processor percentage or fixed fee assumed/);
});
test('payment lane keeps projected and actually cleared receipts separate',()=>{
 const r=P.calculatePaymentLane({paidJobs:2,actualGrossReceived:158,transactionOperatingCost:0.25});
 assert.equal(r.projectedGrossAtPaidJobs,158);
 assert.equal(r.actualGrossReceived,158);
 assert.equal(r.estimatedActualOperatingCosts,0.50);
 assert.equal(r.actualNetReceived,157.50);
});
test('payment lane validates counts, costs, negative values and impossible refunds',()=>{
 assert.throws(()=>P.calculatePaymentLane({paidJobs:1.5}),/whole number/);
 assert.throws(()=>P.calculatePaymentLane({paidJobs:-1}),/non-negative/);
 assert.throws(()=>P.calculatePaymentLane({actualGrossReceived:10,refunds:11}),/cannot exceed/);
 assert.throws(()=>P.calculatePaymentLane({transactionOperatingCost:1}),/requires at least one paid job/);
});
