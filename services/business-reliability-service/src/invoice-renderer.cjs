'use strict';
const fs = require('node:fs');
const path = require('node:path');

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[ch]);
}
function loadPaymentInstructions(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new TypeError('payment instructions must be a JSON object');
  const allowed = new Set(['payeeName', 'paymentInstructions', 'contact', 'dueDate']);
  for (const key of Object.keys(parsed)) if (!allowed.has(key)) throw new TypeError(`unsupported payment instruction field: ${key}`);
  for (const key of ['payeeName', 'paymentInstructions', 'contact', 'dueDate']) {
    if (parsed[key] != null && (typeof parsed[key] !== 'string' || parsed[key].length > 1000)) {
      throw new TypeError(`${key} must be a string of at most 1000 characters`);
    }
  }
  return parsed;
}
function renderInvoiceHtml(invoice, instructions = null) {
  if (!invoice || typeof invoice !== 'object') throw new TypeError('invoice is required');
  const amount = Number(invoice.amount);
  const balance = Number(invoice.balanceDue);
  if (!Number.isFinite(amount) || !Number.isFinite(balance)) throw new TypeError('invoice amounts must be finite numbers');
  const status = String(invoice.status || 'ISSUED');
  const statusLabel = status === 'PAID' ? 'PAID' : status === 'PARTIALLY_REFUNDED' ? 'PARTIALLY REFUNDED' : status === 'REFUNDED' ? 'REFUNDED' : status === 'PAYMENT_PENDING' ? 'PAYMENT PENDING' : status === 'VOID' ? 'VOID' : 'UNPAID';
  const currency = escapeHtml(invoice.currency || 'USD');
  const money = n => new Intl.NumberFormat('en-US', { style: 'currency', currency: invoice.currency || 'USD' }).format(n);
  const dueDate = instructions?.dueDate ? `<p><strong>Due date:</strong> ${escapeHtml(instructions.dueDate)}</p>` : '';
  const payee = instructions?.payeeName ? `<p><strong>Pay to:</strong> ${escapeHtml(instructions.payeeName)}</p>` : '';
  const paymentText = instructions?.paymentInstructions
    ? `<p class="instructions">${escapeHtml(instructions.paymentInstructions).replace(/\r?\n/g, '<br>')}</p>`
    : '<p class="instructions">Contact the issuer for verified payment instructions. No account details are configured in this invoice.</p>';
  const contact = instructions?.contact ? `<p><strong>Questions:</strong> ${escapeHtml(instructions.contact)}</p>` : '';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Invoice ${escapeHtml(invoice.invoiceId)}</title>
<style>
:root{color-scheme:light}*{box-sizing:border-box}body{margin:0;padding:32px;background:#f3f5f7;color:#18212b;font:15px/1.5 system-ui,Segoe UI,sans-serif}.sheet{max-width:760px;margin:auto;padding:42px;background:white;border:1px solid #dce2e8}.top{display:flex;justify-content:space-between;gap:24px;align-items:flex-start}h1{font-size:30px;margin:0}h2{font-size:15px;margin:30px 0 8px}.muted{color:#586777}.status{display:inline-block;padding:5px 10px;border:1px solid #aab5c0;border-radius:20px;font-size:12px;font-weight:700;letter-spacing:.04em}.meta{margin-top:22px}.line{display:flex;justify-content:space-between;gap:20px;padding:14px 0;border-bottom:1px solid #dce2e8}.total{font-size:22px;font-weight:700}.instructions{white-space:normal;padding:14px;background:#f3f5f7;border-radius:6px}.foot{margin-top:34px;color:#586777;font-size:12px}@media print{body{padding:0;background:white}.sheet{border:0;padding:0;max-width:none}@page{margin:18mm}}
</style></head><body><main class="sheet">
<div class="top"><div><h1>INVOICE</h1><p class="muted">HeavenzFire</p></div><div style="text-align:right"><div class="status">${escapeHtml(statusLabel)}</div><p><strong>${escapeHtml(invoice.invoiceId)}</strong></p></div></div>
<div class="meta"><p><strong>Issued:</strong> ${escapeHtml(invoice.createdAt || 'Date not recorded')}</p>${dueDate}<p><strong>Customer reference:</strong> ${escapeHtml(invoice.customerRef || 'Not supplied')}</p>${payee}${contact}</div>
<h2>Description</h2><div class="line"><span>${escapeHtml(invoice.description)}</span><strong>${money(amount)}</strong></div>
<div class="line"><span>Amount</span><strong>${money(amount)}</strong></div>
<div class="line"><span>Amount received</span><strong>${money(Number(invoice.paidAmount || 0))}</strong></div>
<div class="line total"><span>Balance due</span><span>${money(balance)}</span></div>
<h2>Payment instructions</h2>${paymentText}
<p class="foot">This invoice is a request for payment, not proof of settlement. A receipt is issued only after the issuer independently verifies cleared funds. Currency: ${currency}. Keep this document and payment evidence for your records.</p>
</main><script>window.addEventListener('load',()=>{if(new URLSearchParams(location.search).has('print'))window.print();});</script></body></html>`;
}
function writeInvoiceHtml(invoice, outputPath, instructions = null) {
  const target = path.resolve(outputPath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, renderInvoiceHtml(invoice, instructions), { flag: 'wx' });
  return target;
}
module.exports = Object.freeze({ escapeHtml, loadPaymentInstructions, renderInvoiceHtml, writeInvoiceHtml });
