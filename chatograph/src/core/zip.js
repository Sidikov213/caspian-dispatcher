// Minimal ZIP reader: lists entries and inflates the ones you ask for.
// Reads through Blob.slice, so a multi-gigabyte export with media is never
// loaded whole — only the central directory and the entries actually opened.

import { ParseError } from './model.js';

const SIG_EOCD = 0x06054b50;
const SIG_CEN = 0x02014b50;
const SIG_LOC = 0x04034b50;

async function bytes(blob, start, end) {
  return new Uint8Array(await blob.slice(start, end).arrayBuffer());
}

function decodeName(raw, utf8Flag) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(raw);
  } catch {
    if (utf8Flag) return new TextDecoder('utf-8').decode(raw);
    let s = '';
    for (const b of raw) s += String.fromCharCode(b);
    return s;
  }
}

/** True if the blob starts with a ZIP local-file signature. */
export async function looksLikeZip(blob) {
  if (blob.size < 22) return false;
  const b = await bytes(blob, 0, 4);
  return b[0] === 0x50 && b[1] === 0x4b && (b[2] === 0x03 || b[2] === 0x05) && (b[3] === 0x04 || b[3] === 0x06);
}

/**
 * @param {Blob} blob
 * @returns {Promise<Array<{name: string, size: number, bytes: () => Promise<Uint8Array>, text: () => Promise<string>}>>}
 */
export async function readZip(blob) {
  const tailLen = Math.min(blob.size, 65557);
  const tail = await bytes(blob, blob.size - tailLen, blob.size);
  const tv = new DataView(tail.buffer);
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tv.getUint32(i, true) === SIG_EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ParseError('zip_broken');
  const total = tv.getUint16(eocd + 10, true);
  const cdSize = tv.getUint32(eocd + 12, true);
  const cdOffset = tv.getUint32(eocd + 16, true);
  if (total === 0xffff || cdOffset === 0xffffffff || cdSize === 0xffffffff) throw new ParseError('zip64');

  const cd = await bytes(blob, cdOffset, cdOffset + cdSize);
  const cv = new DataView(cd.buffer);
  const entries = [];
  let p = 0;
  for (let n = 0; n < total && p + 46 <= cd.length; n++) {
    if (cv.getUint32(p, true) !== SIG_CEN) break;
    const flags = cv.getUint16(p + 8, true);
    const method = cv.getUint16(p + 10, true);
    const compSize = cv.getUint32(p + 20, true);
    const size = cv.getUint32(p + 24, true);
    const nameLen = cv.getUint16(p + 28, true);
    const extraLen = cv.getUint16(p + 30, true);
    const commentLen = cv.getUint16(p + 32, true);
    const localOffset = cv.getUint32(p + 42, true);
    const name = decodeName(cd.subarray(p + 46, p + 46 + nameLen), Boolean(flags & 0x800));
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;

    const read = async () => {
      if (flags & 1) throw new ParseError('zip_encrypted');
      const head = await bytes(blob, localOffset, localOffset + 30);
      const hv = new DataView(head.buffer);
      if (hv.getUint32(0, true) !== SIG_LOC) throw new ParseError('zip_broken');
      const start = localOffset + 30 + hv.getUint16(26, true) + hv.getUint16(28, true);
      const data = blob.slice(start, start + compSize);
      if (method === 0) return new Uint8Array(await data.arrayBuffer());
      if (method !== 8) throw new ParseError('zip_method', String(method));
      if (typeof DecompressionStream === 'undefined') throw new ParseError('zip_unsupported');
      const stream = data.stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    };

    entries.push({
      name,
      size,
      bytes: read,
      text: async () => new TextDecoder('utf-8').decode(await read()),
    });
  }
  return entries;
}

// ---- writer (stored, no compression) — used to bundle share cards -----------

let crcTable = null;
function crc32(data) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = crcTable[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Build a ZIP archive (method "stored") from in-memory files.
 * @param {Array<{name: string, data: Uint8Array}>} files
 * @returns {Uint8Array}
 */
export function writeZip(files) {
  const enc = new TextEncoder();
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, SIG_LOC, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x800, true); // UTF-8 names
    lv.setUint16(8, 0, true); // stored
    lv.setUint32(10, 0x00210000, true); // 1980-01-01 00:00
    lv.setUint32(14, crc, true);
    lv.setUint32(18, f.data.length, true);
    lv.setUint32(22, f.data.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    chunks.push(local, f.data);

    const cen = new Uint8Array(46 + name.length);
    const cv = new DataView(cen.buffer);
    cv.setUint32(0, SIG_CEN, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x800, true);
    cv.setUint16(10, 0, true);
    cv.setUint32(12, 0x00210000, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, f.data.length, true);
    cv.setUint32(24, f.data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    cen.set(name, 46);
    central.push(cen);
    offset += local.length + f.data.length;
  }
  const cdSize = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, SIG_EOCD, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  const out = new Uint8Array(offset + cdSize + 22);
  let p = 0;
  for (const c of [...chunks, ...central, end]) {
    out.set(c, p);
    p += c.length;
  }
  return out;
}
