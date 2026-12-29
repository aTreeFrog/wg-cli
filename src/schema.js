'use strict';

const { usage } = require('./exit');

/** JSON Schemas generated from lib/author/schemas.js (scripts/snapshots.js). */
const SNAP = require('./snapshots/schemas.json');

function entitySchema(name) {
  return SNAP.entities[name] || null;
}

function opSchema(name) {
  return SNAP.ops[name] || null;
}

/** Schema to use for a non-null value (unwraps anyOf [X, null]). */
function nonNull(schema) {
  if (!schema) return null;
  if (Array.isArray(schema.anyOf)) {
    const real = schema.anyOf.filter((s) => s.type !== 'null');
    if (real.length === 1) return real[0];
  }
  return schema;
}

function allowsNull(schema) {
  if (!schema) return false;
  return Array.isArray(schema.type) ? schema.type.includes('null') : Array.isArray(schema.anyOf) && schema.anyOf.some((s) => s.type === 'null');
}

function propertiesOf(schema) {
  const s = nonNull(schema);
  if (!s) return null;
  if (s.properties) return s.properties;
  if (Array.isArray(s.anyOf)) {
    // union of objects (item data): merge their properties
    const merged = {};
    for (const v of s.anyOf) Object.assign(merged, v.properties || {});
    return Object.keys(merged).length ? merged : null;
  }
  return null;
}

function closest(word, options) {
  const dist = (a, b) => {
    const m = a.length; const n = b.length;
    const d = Array.from({ length: m + 1 }, (_, i) => [i, ...new Array(n).fill(0)]);
    for (let j = 1; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1].toLowerCase() === b[j - 1].toLowerCase() ? 0 : 1));
      }
    }
    return d[m][n];
  };
  return options
    .map((o) => ({ o, d: dist(word, o) }))
    .filter((x) => x.d <= Math.max(2, Math.floor(word.length / 3)))
    .sort((a, b) => a.d - b.d)
    .slice(0, 3)
    .map((x) => x.o);
}

/** Walk a dotted path through the schema. */
function schemaAt(schema, pathParts, fullPath) {
  let s = schema;
  for (const part of pathParts) {
    const props = propertiesOf(s);
    if (!props) throw usage(`"${fullPath}": cannot go inside a ${nonNull(s) && nonNull(s).type} field`);
    if (!props[part]) {
      const options = Object.keys(props);
      const near = closest(part, options);
      throw usage(`Unknown field "${fullPath}"${near.length ? ` (did you mean ${near.join(', ')}?)` : ''}`, {
        data: { field: fullPath, fields: options, didYouMean: near },
      });
    }
    s = props[part];
  }
  return s;
}

function coerceValue(raw, schema, fullPath) {
  if (raw === 'null' && allowsNull(schema)) return null;
  const s = nonNull(schema) || {};
  const type = Array.isArray(s.type) ? s.type[0] : s.type;
  if (type === 'integer' || type === 'number') {
    const n = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(n) || (type === 'integer' && !Number.isInteger(n))) {
      throw usage(`"${fullPath}" must be ${type === 'integer' ? 'a whole number' : 'a number'}`);
    }
    return n;
  }
  if (type === 'boolean') {
    if (/^(true|yes|1)$/i.test(raw)) return true;
    if (/^(false|no|0)$/i.test(raw)) return false;
    throw usage(`"${fullPath}" must be true or false`);
  }
  if (type === 'array') {
    // a plain value becomes a one-item list (arrays replace on update); use := for JSON
    const item = coerceValue(raw, s.items || {}, `${fullPath}[0]`);
    return [item];
  }
  if (type === 'object') {
    throw usage(`"${fullPath}" is an object: use ${fullPath}:='{"…": …}' or set its fields with ${fullPath}.<field>=…`);
  }
  if (Array.isArray(s.enum) && !s.enum.includes(raw)) {
    throw usage(`"${fullPath}" must be one of: ${s.enum.join(', ')}`, { data: { field: fullPath, choices: s.enum } });
  }
  return raw;
}

function setPath(obj, parts, value) {
  let o = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (!o[parts[i]] || typeof o[parts[i]] !== 'object' || Array.isArray(o[parts[i]])) o[parts[i]] = {};
    o = o[parts[i]];
  }
  o[parts[parts.length - 1]] = value;
}

/**
 * field=value (typed by the schema) / field:=json (raw JSON, or @file.json) -> data object.
 * Dotted paths build nested objects (objects merge on update; arrays replace).
 * `readFile`: how "@file.json" is read (ctx.readInput).
 */
function buildData(assignments, schema, readFile = null) {
  const data = {};
  for (const { path, json, raw } of assignments) {
    const parts = path.split('.').filter(Boolean);
    if (!parts.length) throw usage(`Bad assignment "${path}"`);
    const fieldSchema = schema ? schemaAt(schema, parts, path) : null;
    let value;
    if (json) {
      const text = readFile && raw.startsWith('@') ? readFile(raw.slice(1)) : raw;
      try { value = JSON.parse(text); } catch (e) { throw usage(`"${path}:=" needs valid JSON (${e.message})`); }
    } else {
      value = fieldSchema ? coerceValue(raw, fieldSchema, path) : raw;
    }
    setPath(data, parts, value);
  }
  return data;
}

/** One-line field list for help ("name: type"). */
function describeFields(schema) {
  const props = propertiesOf(schema) || {};
  const req = new Set((nonNull(schema) || {}).required || []);
  return Object.entries(props).map(([k, v]) => {
    const s = nonNull(v) || {};
    let type = s.type || (s.anyOf ? 'one of several shapes' : 'any');
    if (type === 'array') type = `array of ${(nonNull(s.items) || {}).type || 'objects'}`;
    if (s.enum) type = `enum(${s.enum.join('|')})`;
    return { field: k, type, required: req.has(k), ...(s.maxLength ? { maxLength: s.maxLength } : {}), ...(s.description || v.description ? { note: s.description || v.description } : {}) };
  });
}

module.exports = { SNAP, entitySchema, opSchema, buildData, describeFields, schemaAt, coerceValue, closest };
