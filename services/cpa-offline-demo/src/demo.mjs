import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DEFAULT_DOCS = path.join(ROOT, 'fixtures', 'documents');
const DEFAULT_FIXTURE = path.join(ROOT, 'fixtures', 'extracted.json');
const DEFAULT_REPORT = path.join(ROOT, 'reports', 'offline-demo-report.json');
const LOOPBACK_URL = 'http://127.0.0.1:11434/api/generate';

export function toCents(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (Math.abs(value) > 1e9) throw new TypeError('amount out of range');
    return Math.round((value + Number.EPSILON) * 100);
  }
  if (typeof value !== 'string' || !/^\d{1,9}(?:\.\d{1,2})?$/.test(value.trim())) {
    throw new TypeError('amount must be a non-negative decimal with at most two places');
  }
  const [whole, fraction = ''] = value.trim().split('.');
  return Number(whole) * 100 + Number((fraction + '00').slice(0, 2));
}

function normalizeRequired(record) {
  const fields = ['vendor', 'invoice_number', 'invoice_date', 'currency', 'subtotal', 'tax', 'declared_total'];
  const missing = fields.filter((field) => record?.[field] === undefined || record?.[field] === null || String(record[field]).trim() === '');
  if (missing.length) return { missing };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(record.invoice_date))) return { missing: ['invoice_date_invalid'] };
  if (record.currency !== 'USD') return { missing: ['unsupported_currency'] };
  try {
    return {
      normalized: {
        source: String(record.source || 'unspecified'),
        vendor: String(record.vendor).trim(),
        invoice_number: String(record.invoice_number).trim().toUpperCase(),
        invoice_date: String(record.invoice_date),
        currency: 'USD',
        subtotal_cents: toCents(record.subtotal),
        tax_cents: toCents(record.tax),
        declared_total_cents: toCents(record.declared_total)
      }
    };
  } catch (error) {
    return { missing: [error.message] };
  }
}

export function validateInvoices(extracted) {
  if (!Array.isArray(extracted)) throw new TypeError('extracted invoices must be an array');
  const rows = extracted.map((record, index) => {
    const result = normalizeRequired(record);
    if (result.missing) return { index, source: String(record?.source || `record-${index + 1}`), gate: 0, status: 'UNKNOWN', reasons: result.missing };
    const invoice = result.normalized;
    const expected = invoice.subtotal_cents + invoice.tax_cents;
    const arithmeticPass = expected === invoice.declared_total_cents;
    return {
      index,
      ...invoice,
      expected_total_cents: expected,
      difference_cents: invoice.declared_total_cents - expected,
      arithmetic_pass: arithmeticPass,
      gate: arithmeticPass ? 1 : -1,
      status: arithmeticPass ? 'ARITHMETIC_PASS_PENDING_DUPLICATE_CHECK' : 'REVIEW_REQUIRED',
      reasons: arithmeticPass ? [] : ['TOTAL_MISMATCH']
    };
  });

  const groups = new Map();
  for (const row of rows) {
    if (!row.invoice_number || !row.vendor) continue;
    const key = `${row.vendor.toLocaleLowerCase('en-US')}::${row.invoice_number}`;
    groups.set(key, [...(groups.get(key) || []), row]);
  }
  let duplicateGroups = 0;
  for (const group of groups.values()) {
    if (group.length > 1) {
      duplicateGroups += 1;
      for (const row of group) {
        row.duplicate = true;
        row.gate = -1;
        row.status = 'REVIEW_REQUIRED';
        row.reasons = [...new Set([...row.reasons, 'DUPLICATE_VENDOR_INVOICE_KEY'])];
      }
    }
  }
  for (const row of rows) {
    if (row.gate === 1) row.status = 'VERIFIED_FOR_HUMAN_REVIEW';
  }
  const counts = {
    records: rows.length,
    unique_invoice_keys: groups.size,
    duplicate_groups: duplicateGroups,
    duplicate_records: rows.filter((r) => r.duplicate).length,
    arithmetic_pass_records: rows.filter((r) => r.arithmetic_pass === true).length,
    arithmetic_exception_records: rows.filter((r) => r.arithmetic_pass === false).length,
    unknown_records: rows.filter((r) => r.gate === 0).length,
    verified_records: rows.filter((r) => r.gate === 1).length,
    blocked_records: rows.filter((r) => r.gate === -1).length
  };
  return { label: 'SYNTHETIC_ONLY_NOT_ACCOUNTING_ADVICE', counts, rows, human_approval: 'PENDING', harness_network_policy: 'LOOPBACK_ONLY', host_wide_external_transmission: 'NOT_MEASURED' };
}

export async function extractWithOllama({ text, model, fetchImpl = fetch, timeoutMs = 60000 }) {
  if (!model || typeof model !== 'string' || model.trim().length > 120) throw new TypeError('an explicit local model name is required');
  const endpoint = new URL(LOOPBACK_URL);
  if (endpoint.hostname !== '127.0.0.1' || endpoint.protocol !== 'http:') throw new Error('local endpoint policy violation');
  const prompt = [
    'Extract invoice fields from the supplied synthetic document.',
    'Return ONLY JSON with keys vendor, invoice_number, invoice_date, currency, subtotal, tax, declared_total.',
    'Represent monetary amounts as decimal strings with exactly two decimal places.',
    'Use null for fields not present. Do not infer missing values.',
    'This is extraction only, not tax advice or an accounting decision.',
    'DOCUMENT:', text
  ].join('\n');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: model.trim(), prompt, stream: false, format: 'json', options: { temperature: 0 } }),
      signal: controller.signal
    });
    if (!response.ok) throw new Error(`local Ollama returned HTTP ${response.status}`);
    const payload = await response.json();
    if (typeof payload.response !== 'string') throw new Error('local model response field missing');
    let parsed;
    try { parsed = JSON.parse(payload.response); } catch { throw new Error('local model returned malformed JSON'); }
    return parsed;
  } finally {
    clearTimeout(timer);
  }
}

async function readDocuments(dir) {
  const files = (await fs.readdir(dir)).filter((name) => name.endsWith('.txt')).sort();
  return Promise.all(files.map(async (name) => ({ source: name, text: await fs.readFile(path.join(dir, name), 'utf8') })));
}

export async function runDemo({ fixtureOnly = false, model, docsDir = DEFAULT_DOCS, fixturePath = DEFAULT_FIXTURE, reportPath = DEFAULT_REPORT, fetchImpl = fetch } = {}) {
  const docs = await readDocuments(docsDir);
  let extracted;
  let mode;
  if (fixtureOnly) {
    extracted = JSON.parse(await fs.readFile(fixturePath, 'utf8'));
    mode = 'FIXTURE_EXTRACTION_NO_MODEL_INFERENCE';
  } else {
    if (!model) throw new Error('Use --model MODEL_NAME for local Ollama inference, or --fixture-only for deterministic fixture mode.');
    extracted = [];
    for (const doc of docs) {
      const fields = await extractWithOllama({ text: doc.text, model, fetchImpl });
      extracted.push({ source: doc.source, ...fields });
    }
    mode = 'LOCAL_OLLAMA_INFERENCE_LOOPBACK_ONLY';
  }
  const result = validateInvoices(extracted);
  result.mode = mode;
  result.model = fixtureOnly ? null : model;
  result.document_count = docs.length;
  result.source_documents = docs.map((doc) => doc.source);
  result.notes = [
    'Synthetic records only; not a customer assessment.',
    'A +1 result means only that required fields are present, arithmetic reconciles, and no duplicate key was found.',
    'A +1 result is not proof of invoice authenticity, tax correctness, business purpose, authorization, or payment eligibility.',
    'Every result requires human review; no ledger posting, payment, tax classification, or external transmission occurs.'
  ];
  await fs.mkdir(path.dirname(reportPath), { recursive: true });
  await fs.writeFile(reportPath, JSON.stringify(result, null, 2) + '\n', 'utf8');
  return result;
}

function parseArgs(argv) {
  const args = { fixtureOnly: false, model: undefined };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--fixture-only') args.fixtureOnly = true;
    else if (argv[i] === '--model') args.model = argv[++i];
    else throw new Error(`Unknown argument: ${argv[i]}`);
  }
  return args;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = await runDemo(parseArgs(process.argv.slice(2)));
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } catch (error) {
    process.stderr.write(`${error.name}: ${error.message}\n`);
    process.exitCode = 1;
  }
}
