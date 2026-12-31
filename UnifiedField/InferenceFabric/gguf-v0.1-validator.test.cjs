'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseGguf, TENSOR_TYPES } = require('./gguf-v0.1-validator.cjs');

function makeFixture({ magic = 'GGUF', version = 3, alignment = 32, type = 0, offset = 0, includeAlignment = true } = {}) {
  const chunks = [];
  const u32 = value => { const b = Buffer.alloc(4); b.writeUInt32LE(value); chunks.push(b); };
  const u64 = value => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(value)); chunks.push(b); };
  const str = value => { const b = Buffer.from(value, 'utf8'); u64(b.length); chunks.push(b); };
  chunks.push(Buffer.from(magic, 'ascii'));
  u32(version);
  u64(1);
  u64(includeAlignment ? 1 : 0);
  if (includeAlignment) {
    str('general.alignment');
    u32(4);
    u32(alignment);
  }
  str('tensor.weight');
  u32(1);
  u64(64);
  u32(type);
  u64(offset);
  const header = Buffer.concat(chunks);
  const dataOffset = Math.ceil(header.length / alignment) * alignment;
  return Buffer.concat([header, Buffer.alloc(dataOffset - header.length), Buffer.alloc(512)]);
}

test('parses GGUF v3 with default alignment and offsets relative to tensor_data', () => {
  const report = parseGguf(makeFixture({ includeAlignment: false }));
  assert.equal(report.version, 3);
  assert.equal(report.alignment, 32);
  assert.equal(report.tensorDataOffset % 32, 0);
  assert.equal(report.tensors[0].offset, 0);
  assert.equal(report.tensors[0].typeName, 'F32');
});

test('uses declared alignment when it is a multiple of eight', () => {
  const report = parseGguf(makeFixture({ alignment: 64, offset: 64, type: 12 }));
  assert.equal(report.alignment, 64);
  assert.equal(report.tensors[0].typeName, 'Q4_K');
});

test('rejects invalid magic and non-v3 files', () => {
  assert.throws(() => parseGguf(makeFixture({ magic: 'NOPE' })), /gguf_bad_magic/);
  assert.throws(() => parseGguf(makeFixture({ version: 2 })), /gguf_unsupported_version_2/);
});

test('rejects unknown and removed quantization type IDs', () => {
  assert.throws(() => parseGguf(makeFixture({ type: 999 })), /gguf_unknown_or_unsupported_tensor_type_999/);
  assert.throws(() => parseGguf(makeFixture({ type: 4 })), /gguf_unknown_or_unsupported_tensor_type_4/);
});

test('rejects misaligned and out-of-bounds tensor offsets', () => {
  assert.throws(() => parseGguf(makeFixture({ offset: 1 })), /gguf_tensor_offset_unaligned/);
  const tiny = makeFixture({ offset: 1024 }).subarray(0, 128);
  assert.throws(() => parseGguf(tiny), /gguf_tensor_offset_out_of_bounds|gguf_tensor_data_header_out_of_bounds/);
});

test('recognizes only the explicit upstream ggml type allowlist', () => {
  assert.equal(TENSOR_TYPES[143], 'PTQ1_0');
  assert.equal(Object.hasOwn(TENSOR_TYPES, 31), false);
  assert.equal(Object.hasOwn(TENSOR_TYPES, 36), false);
});
