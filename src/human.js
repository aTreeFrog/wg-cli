'use strict';

const { plural } = require('./util');

/**
 * Terminal rendering of an envelope (stdout is a TTY and no --json). Plain
 * text, no colours: the JSON envelope is the contract; this is a courtesy.
 */
const MAX = 6000;

const flat = (text) => String(text || '').replace(/\s+/g, ' ').trim();

function costLine(cost) {
  if (!cost) return null;
  // what it cost, and what can still be used: of the human's yes, or on the account when that is less
  if (typeof cost.budgetLeft === 'number' && typeof cost.charged === 'number') {
    const left = typeof cost.left === 'number' && cost.left < cost.budgetLeft ? `${cost.left} left on the account` : `${cost.budgetLeft} of ${cost.budgetLimit} left`;
    return `${plural(cost.charged, 'credit')}. ${left}.`;
  }
  const parts = [];
  if (cost.free) parts.push('free (0 credits)');
  if (cost.writing) parts.push(`next to nothing (${cost.writing})`);
  for (const k of ['quoted', 'maxCredits', 'charged', 'refunded', 'left', 'balance', 'balanceAfter', 'budgetLeft', 'budgetLimit', 'tokenSpentToday', 'tokenCap']) {
    if (cost[k] !== undefined && cost[k] !== null) parts.push(`${k} ${cost[k]}`);
  }
  return parts.length ? `cost: ${parts.join(' · ')}` : null;
}

function renderHuman(e, human) {
  const lines = [];
  lines.push(`wg ${e.cmd}: ${e.ok ? 'OK' : `${e.exitName} (exit ${e.exit})`}`);
  if (typeof human === 'string' && human) {
    lines.push(human.replace(/\n+$/, ''));
  } else if (e.data && Object.keys(e.data).length) {
    let text = JSON.stringify(e.data, null, 2);
    if (text.length > MAX) text = `${text.slice(0, MAX)}\n… (use --json for everything)`;
    lines.push(text);
  }
  const c = costLine(e.cost);
  if (c) lines.push(c);
  const said = flat(human);
  for (const d of e.diagnostics || []) {
    if (d.level === 'info' && said.includes(flat(d.message))) continue; // a note that only says it again
    lines.push(`${d.level}: ${d.code}: ${d.message}${d.where ? ` @ ${d.where}` : ''}`);
  }
  for (const n of e.next || []) lines.push(`next: ${n}`);
  return `${lines.join('\n')}\n`;
}

module.exports = { renderHuman };
