'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MAX_MEMORY_BYTES = 16 * 1024 * 1024;

function fail(code) {
  const error = new Error(code);
  error.code = code;
  throw error;
}

function inspectFile(filePath) {
  let stat;
  try { stat = fs.lstatSync(filePath); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  if (stat.isSymbolicLink() || !stat.isFile()) fail('memory_path_not_regular_file');
  if (stat.size > MAX_MEMORY_BYTES) fail('memory_size_limit_exceeded');
  return stat;
}

function appendJsonlDurable(filePath, value) {
  if (typeof filePath !== 'string' || !filePath.trim()) fail('memory_path_required');
  const target = path.resolve(filePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const existing = inspectFile(target);
  const line = Buffer.from(JSON.stringify(value) + '\n', 'utf8');
  if (line.length > 65536) fail('memory_record_too_large');
  if ((existing ? existing.size : 0) + line.length > MAX_MEMORY_BYTES) fail('memory_size_limit_exceeded');
  const descriptor = fs.openSync(target, 'a', 0o600);
  try {
    let offset = 0;
    while (offset < line.length) offset += fs.writeSync(descriptor, line, offset, line.length - offset);
    fs.fsyncSync(descriptor);
  } finally {
    fs.closeSync(descriptor);
  }
  return true;
}

function readJsonlStrict(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim()) fail('memory_path_required');
  const target = path.resolve(filePath);
  const stat = inspectFile(target);
  if (!stat) return [];
  const raw = fs.readFileSync(target, 'utf8');
  if (!raw) return [];
  if (!raw.endsWith('\n')) fail('memory_log_torn_tail');
  const lines = raw.split('\n');
  lines.pop();
  const rows = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (!lines[index]) continue;
    let row;
    try { row = JSON.parse(lines[index]); }
    catch { fail('memory_log_invalid_line_' + (index + 1)); }
    if (!row || typeof row !== 'object' || Array.isArray(row)) fail('memory_log_record_invalid_' + (index + 1));
    rows.push(row);
  }
  return rows;
}

module.exports = { MAX_MEMORY_BYTES, appendJsonlDurable, readJsonlStrict };
