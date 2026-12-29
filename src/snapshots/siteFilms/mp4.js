// GENERATED from lib/siteFilms/mp4.js by packages/wg-cli/scripts/snapshots.js: do not edit here.
// Edit lib/siteFilms/mp4.js, then run: node packages/wg-cli/scripts/snapshots.js --write
'use strict';
/**
 * lib/siteFilms/mp4.js: what an MP4 says about itself, read out of the file without ffmpeg (n239, videos on /media without a
 * deployment). The server reads it from storage, the admin's page from the chosen file and the wg CLI from the disk, so all
 * three say the same about one video (the CLI ships a copy: packages/wg-cli/scripts/snapshots.js).
 *
 *   looksLikeMp4(bytes)        the file's first 12 bytes or more: true for an MP4, by what is in it, never by its name
 *   readMp4(read, size)        read(offset, length) -> the bytes there (a promise)
 *     -> { ok: true, w, h, seconds, codec, h264, faststart }     w and h as it is seen: a phone's turned video is turned here too
 *     -> { ok: false, why: 'not-mp4' | 'mov' | 'broken' }
 *
 * Only the boxes' heads and the index (moov) are read, so an 80 MB video costs a few small reads. Pure, no imports.
 */

/** An index larger than this is not one of a short film. */
const MOST_INDEX_BYTES = 16 * 1024 * 1024;
const MOST_BOXES = 4000;

const viewOf = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const four = (b, at) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);

const isIsoFile = (b) => !!b && b.length >= 12 && four(b, 4) === 'ftyp';
/** QuickTime's own kind (.mov): the same boxes, but not every browser plays it. */
const isMov = (b) => isIsoFile(b) && four(b, 8) === 'qt  ';
const looksLikeMp4 = (b) => isIsoFile(b) && !isMov(b);

/** The boxes inside b[from..to): [{ type, from, to }], from: where the box's content begins. Stops at the first that does not fit. */
function boxesIn(b, from, to) {
  const v = viewOf(b);
  const out = [];
  let at = from;
  while (at + 8 <= to && out.length < MOST_BOXES) {
    let size = v.getUint32(at);
    let head = 8;
    if (size === 1) {
      if (at + 16 > to) break;
      size = v.getUint32(at + 8) * 4294967296 + v.getUint32(at + 12);
      head = 16;
    } else if (size === 0) size = to - at;
    if (size < head || at + size > to) break;
    out.push({ type: four(b, at + 4), from: at + head, to: at + size });
    at += size;
  }
  return out;
}

/** The first box down a path of names, or null. */
function find(b, box, ...path) {
  let here = box;
  for (const type of path) {
    here = here && boxesIn(b, here.from, here.to).find((x) => x.type === type);
    if (!here) return null;
  }
  return here;
}

function lengthOf(b, mvhd) {
  if (!mvhd) return 0;
  const v = viewOf(b);
  const long = b[mvhd.from] === 1;
  if (mvhd.to - mvhd.from < (long ? 32 : 20)) return 0;
  const scale = v.getUint32(mvhd.from + (long ? 20 : 12));
  const time = long ? v.getUint32(mvhd.from + 24) * 4294967296 + v.getUint32(mvhd.from + 28) : v.getUint32(mvhd.from + 16);
  return scale ? time / scale : 0;
}

/** Width and height as they are shown: the track's own, turned when its matrix turns it (a phone held upright). */
function sizeOf(b, tkhd) {
  const long = b[tkhd.from] === 1;
  const matrix = tkhd.from + (long ? 52 : 40);
  if (matrix + 44 > tkhd.to) return null;
  const v = viewOf(b);
  const w = Math.round(v.getUint32(matrix + 36) / 65536);
  const h = Math.round(v.getUint32(matrix + 40) / 65536);
  const turned = v.getInt32(matrix) === 0 && v.getInt32(matrix + 16) === 0;
  return turned ? { w: h, h: w } : { w, h };
}

function readIndex(b) {
  const moov = { from: 0, to: b.length };
  const seconds = lengthOf(b, find(b, moov, 'mvhd'));
  for (const trak of boxesIn(b, 0, b.length).filter((x) => x.type === 'trak')) {
    const hdlr = find(b, trak, 'mdia', 'hdlr');
    const tkhd = find(b, trak, 'tkhd');
    if (!hdlr || !tkhd || hdlr.from + 12 > hdlr.to || four(b, hdlr.from + 8) !== 'vide') continue;
    const size = sizeOf(b, tkhd);
    const stsd = find(b, trak, 'mdia', 'minf', 'stbl', 'stsd');
    if (!size || !size.w || !size.h || !stsd || stsd.from + 16 > stsd.to) continue;
    return { ...size, seconds, codec: four(b, stsd.from + 12) };
  }
  return null;
}

async function readMp4(read, size) {
  const start = size >= 12 ? await read(0, 12) : null;
  if (isMov(start)) return { ok: false, why: 'mov' };
  if (!looksLikeMp4(start)) return { ok: false, why: 'not-mp4' };
  let at = 0;
  let pictures = false; // the film itself was passed already: the index comes after it
  for (let n = 0; n < 200 && at + 8 <= size; n += 1) {
    const b = await read(at, Math.min(16, size - at));
    if (!b || b.length < 8) break;
    const v = viewOf(b);
    let length = v.getUint32(0);
    let head = 8;
    if (length === 1 && b.length >= 16) {
      length = v.getUint32(8) * 4294967296 + v.getUint32(12);
      head = 16;
    } else if (length === 0) length = size - at;
    // (a box that runs past the end: only half of the file is here)
    if (length < head || at + length > size) break;
    const type = four(b, 4);
    if (type === 'moov') {
      if (length - head > MOST_INDEX_BYTES) break;
      const found = readIndex(await read(at + head, length - head));
      if (!found || !(found.seconds > 0)) break;
      return { ok: true, ...found, h264: found.codec === 'avc1' || found.codec === 'avc3', faststart: !pictures };
    }
    if (type === 'mdat') pictures = true;
    at += length;
  }
  return { ok: false, why: 'broken' };
}

module.exports = { looksLikeMp4, isMov, readMp4 };
