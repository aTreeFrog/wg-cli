'use strict';

/**
 * Making a write easy to show a human before it happens:
 *   - summarizeDiff: the server's per-document diff (path-level) regrouped per
 *     story address (scene / branch / section / quest …), one line each;
 *   - flowPrechecks: the exact story checks (vendored lib/author/storyChecks.js)
 *     on the branches a batch writes, before anything is saved. Nothing here reads
 *     what the text means: that is `wg review`, on the server.
 */

const { checkBranchFlow, formatFix } = require('./snapshots/author/storyChecks');
const { STORY_SPEC } = require('./snapshots/author/storyCraft');
const structure = require('./snapshots/story/structureChecks');
const { truncate } = require('./util');

const SYMBOL = { create: '+', update: '~', delete: '-' };

/**
 * A finding's fix for the terminal: rendered from its structured fixSpec with
 * its real (CLI) address when it has one ("wg set section:… estimatedTurns.min=4 …"),
 * else the server's text.
 */
function cliFix(i) {
  if (!i) return '';
  if (i.fixSpec && /^[a-z]+:/.test(String(i.address || ''))) return formatFix(i, { surface: 'cli', address: i.address });
  return typeof i.fix === 'string' ? i.fix : '';
}

function show(v) {
  if (v === undefined || v === null) return '∅';
  if (typeof v === 'string') return `"${truncate(v.replace(/\s+/g, ' '), 70)}"`;
  return truncate(JSON.stringify(v), 70);
}

/**
 * @param {object[]} diff [{ address, kind, action, changes: [{ path, before, after }] }] (CLI addresses)
 * @returns {{ lines: string[], groups: { address, action, fields: string[] }[] }}
 */
function summarizeDiff(diff) {
  const groups = new Map();
  const group = (address, action) => {
    if (!groups.has(address)) groups.set(address, { address, action, fields: [], samples: [] });
    const g = groups.get(address);
    if (action === 'create' || action === 'delete') g.action = action;
    return g;
  };
  for (const d of diff || []) {
    const docAddr = d.address || d.kind || '?';
    // branches and sections live in their scene document: paths are branch.<b>[.sections.<s>].<field>
    const scene = /^(?:scene|branch|section):([^#]+\/\d+)(?:#|$)/.exec(docAddr);
    if (d.action !== 'update' || !(d.changes || []).length) {
      group(docAddr, d.action || 'update');
      continue;
    }
    for (const c of d.changes || []) {
      const p = String(c.path || '');
      let address = docAddr;
      let field = p.split('.')[0];
      let whole = false;
      let m;
      if (scene && (m = /^branch\.(\d+)\.sections\.(\d+)(?:\.([A-Za-z]+))?/.exec(p))) {
        address = `section:${scene[1]}#${m[1]}/${m[2]}`;
        field = m[3] || null;
        whole = !m[3];
      } else if (scene && (m = /^branch\.(\d+)(?:\.([A-Za-z]+))?/.exec(p))) {
        address = `branch:${scene[1]}#${m[1]}`;
        field = m[2] || null;
        whole = !m[2];
      }
      const action = whole && (c.before === null || c.before === undefined) ? 'create' : whole && (c.after === null || c.after === undefined) ? 'delete' : 'update';
      const g = group(address, action);
      if (field && !g.fields.includes(field)) {
        g.fields.push(field);
        if (typeof c.before !== 'object' || c.before === null) g.samples.push(`${field}: ${show(c.before)} → ${show(c.after)}`);
      }
    }
  }
  const list = [...groups.values()];
  const lines = list.map((g) => {
    const what = g.action === 'create' ? 'new' : g.action === 'delete' ? 'removed' : g.fields.length ? g.fields.join(', ') : 'changed';
    return `${SYMBOL[g.action] || '~'} ${g.address}: ${what}`;
  });
  return { lines, groups: list.map(({ samples, ...g }) => ({ ...g, ...(samples.length ? { examples: samples.slice(0, 3) } : {}) })) };
}

/**
 * Exact checks on the branches a batch writes (scene.insert, branch.add):
 * the core (vendored lib/story/structureChecks.js) + storyChecks.
 * Addresses point INTO the batch (ops[i].data.branches.b.sections.s), like
 * validation errors. Hand-offs between scenes and the scene-1 hook need the
 * neighbours: wg validate / wg flow check those after the write.
 */
function flowPrechecks(ops) {
  const out = [];
  (ops || []).forEach((op, i) => {
    let branches = null;
    let base = null;
    if (op && op.op === 'scene.insert' && op.data && Array.isArray(op.data.branches)) {
      branches = op.data.branches;
      base = (b) => `ops[${i}].data.branches.${b}`;
    } else if (op && op.op === 'branch.add' && op.data && Array.isArray(op.data.sections)) {
      branches = [op.data];
      base = () => `ops[${i}].data`;
    }
    if (!branches) return;
    const addr = {
      quest: () => `ops[${i}]`,
      scene: () => `ops[${i}]`,
      branch: (n, b) => base(b),
      section: (n, b, s) => `${base(b)}.sections.${s}`,
    };
    branches.forEach((br, b) => {
      out.push(...checkBranchFlow(br, { addr, sceneNumber: 0, branchIndex: b, options: { lastBridge: true, defaultTurns: STORY_SPEC.defaultTurns, continuity: structure } }));
    });
  });
  return out;
}

module.exports = { summarizeDiff, flowPrechecks, cliFix };
