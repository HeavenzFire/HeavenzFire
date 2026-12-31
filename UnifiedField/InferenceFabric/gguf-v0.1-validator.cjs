'use strict';

const TENSOR_TYPES = Object.freeze({
  0: 'F32', 1: 'F16', 2: 'Q4_0', 3: 'Q4_1',
  6: 'Q5_0', 7: 'Q5_1', 8: 'Q8_0', 9: 'Q8_1',
  10: 'Q2_K', 11: 'Q3_K', 12: 'Q4_K', 13: 'Q5_K',
  14: 'Q6_K', 15: 'Q8_K', 16: 'IQ2_XXS', 17: 'IQ2_XS',
  18: 'IQ3_XXS', 19: 'IQ1_S', 20: 'IQ4_NL', 21: 'IQ3_S',
  22: 'IQ2_S', 23: 'IQ4_XS', 24: 'I8', 25: 'I16',
  26: 'I32', 27: 'I64', 28: 'F64', 29: 'IQ1_M',
  30: 'BF16', 34: 'TQ1_0', 35: 'TQ2_0', 39: 'MXFP4',
  40: 'NVFP4', 41: 'Q1_0', 42: 'Q2_0', 43: 'F8_E4M3',
  143: 'PTQ1_0'
});
const METADATA_TYPES = new Set(Array.from({ length: 13 }, (_, index) => index));
const MAX_ITEMS = 1_000_000;
const MAX_STRING_BYTES = 16 * 1024 * 1024;

function align(value, alignment) {
  return Math.ceil(value / alignment) * alignment;
}

function parseGguf(input) {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input);
  let cursor = 0;
  const need = (size, label) => {
    if (!Number.isSafeInteger(size) || size < 0 || cursor + size > buffer.length) {
      throw new Error('gguf_truncated_' + label);
    }
  };
  const u32 = label => { need(4, label); const v = buffer.readUInt32LE(cursor); cursor += 4; return v; };
  const i32 = label => { need(4, label); const v = buffer.readInt32LE(cursor); cursor += 4; return v; };
  const u64 = label => {
    need(8, label);
    const big = buffer.readBigUInt64LE(cursor); cursor += 8;
    if (big > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('gguf_integer_unsafe_' + label);
    return Number(big);
  };
  const string = label => {
    const length = u64(label + '_length');
    if (length > MAX_STRING_BYTES) throw new Error('gguf_string_too_large_' + label);
    need(length, label + '_bytes');
    const value = buffer.toString('utf8', cursor, cursor + length);
    cursor += length;
    return value;
  };
  const readScalar = (type, label) => {
    switch (type) {
      case 0: need(1, label); { const v = buffer.readUInt8(cursor); cursor += 1; return v; }
      case 1: need(1, label); { const v = buffer.readInt8(cursor); cursor += 1; return v; }
      case 2: need(2, label); { const v = buffer.readUInt16LE(cursor); cursor += 2; return v; }
      case 3: need(2, label); { const v = buffer.readInt16LE(cursor); cursor += 2; return v; }
      case 4: return u32(label);
      case 5: return i32(label);
      case 6: need(4, label); { const v = buffer.readFloatLE(cursor); cursor += 4; return v; }
      case 7: need(1, label); { const v = buffer.readUInt8(cursor); cursor += 1; if (v > 1) throw new Error('gguf_invalid_bool'); return Boolean(v); }
      case 8: return string(label);
      case 10: need(8, label); { const v = buffer.readBigUInt64LE(cursor); cursor += 8; if (v > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('gguf_integer_unsafe_' + label); return Number(v); }
      case 11: need(8, label); { const v = buffer.readBigInt64LE(cursor); cursor += 8; if (v > BigInt(Number.MAX_SAFE_INTEGER) || v < BigInt(Number.MIN_SAFE_INTEGER)) throw new Error('gguf_integer_unsafe_' + label); return Number(v); }
      case 12: need(8, label); { const v = buffer.readDoubleLE(cursor); cursor += 8; return v; }
      default: throw new Error('gguf_unknown_metadata_type_' + type);
    }
  };
  const readValue = (type, label) => {
    if (type !== 9) return readScalar(type, label);
    const elementType = u32(label + '_array_type');
    if (!METADATA_TYPES.has(elementType) || elementType === 9) throw new Error('gguf_unknown_array_type_' + elementType);
    const count = u64(label + '_array_count');
    if (count > MAX_ITEMS) throw new Error('gguf_array_too_large_' + label);
    const values = [];
    for (let index = 0; index < count; index += 1) values.push(readScalar(elementType, label + '_array_item'));
    return values;
  };

  need(4, 'magic');
  if (buffer.toString('ascii', cursor, cursor + 4) !== 'GGUF') throw new Error('gguf_bad_magic');
  cursor += 4;
  const version = u32('version');
  if (version !== 3) throw new Error('gguf_unsupported_version_' + version);
  const tensorCount = u64('tensor_count');
  const metadataCount = u64('metadata_count');
  if (tensorCount > MAX_ITEMS || metadataCount > MAX_ITEMS) throw new Error('gguf_item_count_too_large');

  const metadata = Object.create(null);
  for (let index = 0; index < metadataCount; index += 1) {
    const key = string('metadata_key');
    if (!key || key.includes('\0') || Object.hasOwn(metadata, key)) throw new Error('gguf_invalid_or_duplicate_metadata_key');
    const type = i32('metadata_type');
    if (!METADATA_TYPES.has(type)) throw new Error('gguf_unknown_metadata_type_' + type);
    metadata[key] = { type, value: readValue(type, key) };
  }

  let alignment = 32;
  if (Object.hasOwn(metadata, 'general.alignment')) {
    const item = metadata['general.alignment'];
    if (item.type !== 4 || !Number.isInteger(item.value)) throw new Error('gguf_alignment_must_be_uint32');
    alignment = item.value;
  }
  if (alignment < 8 || alignment > 65536 || alignment % 8 !== 0) throw new Error('gguf_invalid_alignment');

  const tensors = [];
  const names = new Set();
  for (let index = 0; index < tensorCount; index += 1) {
    const name = string('tensor_name');
    if (!name || name.includes('\0') || names.has(name)) throw new Error('gguf_invalid_or_duplicate_tensor_name');
    names.add(name);
    const dimensionsCount = u32('tensor_dimensions_count');
    if (dimensionsCount < 1 || dimensionsCount > 4) throw new Error('gguf_invalid_tensor_dimensions_count');
    const dimensions = [];
    for (let dimension = 0; dimension < dimensionsCount; dimension += 1) {
      const size = u64('tensor_dimension');
      if (size < 1) throw new Error('gguf_invalid_tensor_dimension');
      dimensions.push(size);
    }
    const type = u32('tensor_type');
    if (!Object.hasOwn(TENSOR_TYPES, type)) throw new Error('gguf_unknown_or_unsupported_tensor_type_' + type);
    const offset = u64('tensor_data_offset');
    if (offset % alignment !== 0) throw new Error('gguf_tensor_offset_unaligned_' + name);
    tensors.push({ name, dimensions, type, typeName: TENSOR_TYPES[type], offset });
  }

  const headerEnd = cursor;
  const tensorDataOffset = tensorCount > 0 ? align(headerEnd, alignment) : headerEnd;
  if (tensorDataOffset > buffer.length) throw new Error('gguf_tensor_data_header_out_of_bounds');
  let previousOffset = -1;
  for (const tensor of tensors) {
    if (tensor.offset <= previousOffset) throw new Error('gguf_tensor_offsets_not_strictly_increasing');
    if (tensorDataOffset + tensor.offset >= buffer.length) throw new Error('gguf_tensor_offset_out_of_bounds_' + tensor.name);
    previousOffset = tensor.offset;
  }

  return {
    schema: 'heavenzfire.gguf-structural-report.v0.1',
    version,
    tensorCount,
    metadataCount,
    alignment,
    headerEnd,
    tensorDataOffset,
    fileSize: buffer.length,
    tensors,
    metadataKeys: Object.keys(metadata).sort(),
    validationScope: 'header, metadata, known tensor type IDs, alignment, and relative tensor offsets; tensor payload sizes and numerical decoding are not validated'
  };
}

module.exports = { parseGguf, TENSOR_TYPES, align };
