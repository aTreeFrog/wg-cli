'use strict';

const { EXIT, EXIT_NAME } = require('./exit');
const { CLI_VERSION, randomId, truncate } = require('./util');

/**
 * The one JSON object `wg` prints on stdout (piped or --json):
 *   { wg, cmd, ok, exit, exitName, data, cost, aiReview, diagnostics, next, requestId }
 * - diagnostics: [{ level: error|warn|info, code, message, where }]
 * - next: ready-to-run shell commands; the first is the usual next step
 * - aiReview: null when the command has nothing to do with story checks; { run: false, note, how } from the exact
 *   checks (wg plan, wg flow, wg validate, wg apply): they do not read what the text means; { run: true, complete,
 *   checked, notChecked, findings } from wg review
 * - cost: null for free reads; { credits: 0, writing: 'about 1 credit for every 40 scenes saved' } for a write (no price of its own, added up by the
 *   server); { credits: 0, free: true } for what costs nothing at all;
 *   { quoted, maxCredits, charged, refunded, left, balance, balanceAfter, budgetLeft, budgetLimit } for paid work: `left` is
 *   what can still be used now, the smaller of budgetLeft (of the budgetLimit the human allowed) and what is on the account
 *   (tokenCap, tokenSpentToday for a sign-in nobody has answered for)
 */
class Envelope {
  constructor(cmd) {
    this.e = {
      wg: CLI_VERSION,
      cmd,
      ok: true,
      exit: EXIT.OK,
      exitName: 'OK',
      data: {},
      cost: null,
      aiReview: null,
      diagnostics: [],
      next: [],
      requestId: randomId('req_'),
    };
    this.human = null;
  }

  get requestId() { return this.e.requestId; }

  diag(level, code, message, where = null) {
    this.e.diagnostics.push({ level, code, message: truncate(message, 2000), where: where || null });
  }

  next(cmd) {
    if (cmd && !this.e.next.includes(cmd)) this.e.next.push(cmd);
  }

  cost(c) {
    this.e.cost = { ...(this.e.cost || {}), ...c };
  }

  aiReview(state) {
    this.e.aiReview = state;
  }

  finish(exit = EXIT.OK) {
    this.e.exit = exit;
    this.e.exitName = EXIT_NAME[exit] || 'FAIL';
    this.e.ok = exit === EXIT.OK;
    return this.e;
  }
}

module.exports = { Envelope };
