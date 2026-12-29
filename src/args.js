'use strict';

const { usage } = require('./exit');

/**
 * Flags every command accepts. Types: string | number | boolean | list (repeatable). hint (number): how to find the number,
 * for whoever sends "<total>" as it stands.
 */
const GLOBAL_FLAGS = Object.freeze([
  { name: 'json', type: 'boolean', summary: 'print the JSON envelope even on a terminal (automatic when piped)' },
  { name: 'api', type: 'string', summary: 'API base URL (default $WG_API or https://play.wizardsandgoblins.ai)' },
  { name: 'profile', type: 'string', default: 'default', summary: 'credentials profile in ~/.wg/credentials.json' },
  { name: 'campaign', type: 'string', summary: 'default campaign for short addresses (or $WG_CAMPAIGN)' },
  { name: 'yes', type: 'boolean', summary: 'confirm a paid or destructive action (paid: still quoted and capped)' },
  { name: 'max-credits', type: 'number', summary: 'refuse a paid action quoted above this many credits (nothing is spent)' },
  { name: 'no-wait', type: 'boolean', summary: 'start a job and return at once (exit 12; then wg jobs watch <id>)' },
  { name: 'timeout', type: 'number', summary: 'seconds to wait for a job or login before exit 5 (the job continues)' },
  { name: 'new', type: 'boolean', summary: 'ignore the local idempotency ledger (deliberately do it again)' },
  { name: 'quiet', type: 'boolean', summary: 'no progress logs on stderr' },
  { name: 'verbose', type: 'boolean', summary: 'more logs on stderr' },
  { name: 'help', type: 'boolean', summary: 'help for this command' },
]);

const GLOBAL_BY_NAME = new Map(GLOBAL_FLAGS.map((f) => [f.name, f]));

/** Up to `max` leading words (after leading global flags) that name the command. */
function commandWords(argv, max = 3) {
  const words = [];
  let i = 0;
  while (i < argv.length && words.length < max) {
    const a = String(argv[i]);
    if (a === '--') break;
    if (a.startsWith('-')) {
      if (words.length) break;
      // a leading global flag (and its value)
      const name = a.replace(/^--?/, '').split('=')[0];
      const spec = GLOBAL_BY_NAME.get(name === 'h' ? 'help' : name);
      i += spec && spec.type !== 'boolean' && !a.includes('=') ? 2 : 1;
      continue;
    }
    words.push(a);
    i += 1;
  }
  return words;
}

function coerce(spec, raw, flagName) {
  if (spec.type === 'number') {
    const n = Number(raw);
    if (raw === '' || raw === undefined || !Number.isFinite(n)) throw usage(`--${flagName} must be a number${spec.hint ? `. ${spec.hint}` : ''}`, { data: { flag: flagName } });
    return n;
  }
  if (spec.type === 'boolean') {
    if (raw === undefined || raw === true) return true;
    if (/^(true|1|yes)$/i.test(raw)) return true;
    if (/^(false|0|no)$/i.test(raw)) return false;
    throw usage(`--${flagName} is a switch (true/false)`, { data: { flag: flagName } });
  }
  if (raw === undefined) throw usage(`--${flagName} needs a value`, { data: { flag: flagName } });
  if (spec.choices && !spec.choices.includes(raw)) {
    throw usage(`--${flagName} must be one of: ${spec.choices.join(', ')}`, { data: { flag: flagName, choices: spec.choices } });
  }
  return raw;
}

/**
 * Parse argv for one command. `skip` = number of command words to drop.
 * @returns {{ flags: object, args: string[] }}
 */
function parseArgs(argv, cmdFlags = [], skip = 0) {
  const specs = new Map();
  for (const f of [...GLOBAL_FLAGS, ...cmdFlags]) {
    specs.set(f.name, f);
    for (const a of f.aliases || []) specs.set(a, f);
  }
  const flags = {};
  const args = [];
  let skipped = 0;
  let onlyArgs = false;
  for (let i = 0; i < argv.length; i++) {
    const a = String(argv[i]);
    if (onlyArgs) { args.push(a); continue; }
    if (a === '--') { onlyArgs = true; continue; }
    if (a === '-h') { flags.help = true; continue; }
    if (a.startsWith('--') && a.length > 2) {
      const eq = a.indexOf('=');
      const name = eq > 0 ? a.slice(2, eq) : a.slice(2);
      const spec = specs.get(name);
      if (!spec) throw usage(`unknown flag --${name}`, { data: { flag: name } });
      let raw;
      if (eq > 0) raw = a.slice(eq + 1);
      else if (spec.type !== 'boolean') {
        if (i + 1 >= argv.length) throw usage(`--${name} needs a value`, { data: { flag: name } });
        raw = String(argv[++i]);
      }
      const value = coerce(spec, raw, spec.name);
      if (spec.type === 'list') {
        const parts = spec.split ? value.split(',').map((s) => s.trim()).filter(Boolean) : [value];
        flags[spec.name] = [...(flags[spec.name] || []), ...parts];
      } else {
        flags[spec.name] = value;
      }
      continue;
    }
    if (skipped < skip) { skipped += 1; continue; }
    args.push(a);
  }
  for (const f of [...GLOBAL_FLAGS, ...cmdFlags]) {
    if (flags[f.name] === undefined && f.default !== undefined) flags[f.name] = f.default;
  }
  return { flags, args };
}

/** Split `field=value` / `field:=json` assignments from other positional args. */
function splitAssignments(args) {
  const assignments = [];
  const rest = [];
  for (const a of args) {
    const m = /^([A-Za-z_][A-Za-z0-9_.\[\]]*)(:?)=([\s\S]*)$/.exec(a);
    if (m) assignments.push({ path: m[1], json: m[2] === ':', raw: m[3] });
    else rest.push(a);
  }
  return { assignments, rest };
}

module.exports = { GLOBAL_FLAGS, commandWords, parseArgs, splitAssignments };
