'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function writeJsonAtomic(filePath, value) {
  if (typeof filePath !== 'string' || !filePath.trim()) throw new TypeError('state_path_required');
  const directory = path.dirname(filePath);
  fs.mkdirSync(directory, { recursive: true });
  const temporary = path.join(directory, '.' + path.basename(filePath) + '.' + process.pid + '.' + crypto.randomUUID() + '.tmp');
  let descriptor = null;
  try {
    descriptor = fs.openSync(temporary, 'wx', 0o600);
    fs.writeFileSync(descriptor, JSON.stringify(value, null, 2), 'utf8');
    fs.fsyncSync(descriptor);
    fs.closeSync(descriptor);
    descriptor = null;
    fs.renameSync(temporary, filePath);
    return true;
  } catch (error) {
    if (descriptor !== null) {
      try { fs.closeSync(descriptor); } catch {}
    }
    try { fs.unlinkSync(temporary); } catch {}
    throw error;
  }
}

function readJsonState(filePath) {
  const value = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('state_root_must_be_object');
  return value;
}

module.exports = { writeJsonAtomic, readJsonState };
