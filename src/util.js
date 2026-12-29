'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const CLI_VERSION = require('../package.json').version;

function randomId(prefix = '') {
  return prefix + crypto.randomBytes(9).toString('base64url');
}

/** JSON with sorted object keys (stable hashes). */
function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value === undefined ? null : value);
}

function sha256(text) {
  return crypto.createHash('sha256').update(String(text)).digest('hex');
}

function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

/** Write JSON atomically (temp + rename), owner-only when `mode` is given. */
function writeJsonAtomic(file, value, { mode } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true, ...(mode ? { mode: 0o700 } : {}) });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  const text = `${JSON.stringify(value, null, 2)}\n`;
  fs.writeFileSync(tmp, text, mode ? { mode } : undefined);
  try {
    fs.renameSync(tmp, file);
  } catch {
    // Windows can refuse to replace a file that is open elsewhere.
    fs.writeFileSync(file, text, mode ? { mode } : undefined);
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
  }
  if (mode) {
    try { fs.chmodSync(file, mode); } catch { /* not supported (Windows) */ }
  }
}

/** Test hook: WG_POLL_MS scales every wait down (e.g. "10" -> 10 ms per second). */
function sleepSeconds(seconds, env = process.env) {
  const per = Number(env.WG_POLL_MS);
  const ms = Number.isFinite(per) && per >= 0 ? seconds * per : seconds * 1000;
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function truncate(text, max) {
  const s = String(text);
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** "1 picture", "3 pictures" */
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Shell-quote one argument for `next` suggestions. */
function shellQuote(arg) {
  const s = String(arg);
  if (/^[A-Za-z0-9_\-./:=@#%+,]+$/.test(s)) return s;
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

function shellJoin(args) {
  return args.map(shellQuote).join(' ');
}

module.exports = {
  CLI_VERSION, randomId, canonicalJson, sha256, readJson, writeJsonAtomic, sleepSeconds, truncate, plural, shellQuote, shellJoin,
};
