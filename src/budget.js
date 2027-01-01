'use strict';

/**
 * How many credits this sign-in may use. Its owner says it once, when they let it in (wg login), and it counts for every
 * world until it is used up or stopped. A world can have an answer of its own, which then decides alone for that world.
 * Inside it a paid command just runs. Past it there is ONE question for more (wg budget), or credits to buy (wg credits).
 *
 * The numbers are the server's (GET /api/cli/whoami: token.budgets, world '*' = every world); the CLI can only ask. A site
 * from before them sends no `budgets`: there everything works as in wg 0.1.3 (a daily cap, --max-credits for every price).
 */

const { CODE_EXIT } = require('./exit');
const { plural, shellJoin, shellQuote } = require('./util');

const SITE = 'https://play.wizardsandgoblins.ai';
const ALL = '*';
const MAX_CREDITS = 100000;
/** An agent's shell stops a command that takes too long, so a piped wait ends before that; a person can wait. */
const WAIT_S = Object.freeze({ piped: 100, terminal: 600 });

/** Only the agent knows what is still to come, so it puts the number in: a ready one was asked for piece by piece, four times a quest. */
const TOTAL = '<total>';
const ASK_ONCE = `Add up everything still to come, put it in for ${TOTAL}, and ask once.`;
const ADD_UP = 'Add up everything still to come, plus a tenth for retries: about 35 credits paint a scene, 60 with sounds and music, 280 make a quest of three scenes with two movies.';
const NOT_AGAIN = 'don\'t ask again unless they bring it up';
/** Every way work can stop over money: the server's two words for it, and this CLI's own. */
const MONEY_CODES = Object.freeze(['TOKEN_DAILY_CAP', 'INSUFFICIENT_CREDITS', 'BUDGET_USED_UP', 'BUDGET_REFUSED', 'ASK_FIRST']);

const num = (v) => (typeof v === 'number' ? v : null);
const credits = (n) => plural(n, 'credit');

/**
 * What may be used on `world` (null: on anything), and whom the next question is about.
 * @param {{ own?: boolean }} [o]  own: the question is about this world, whatever holds for the others (wg budget <world>)
 * @returns {{ here: boolean, spends: boolean, world: string|null, title: string, limit: number|null, left: number|null, askFirst: boolean,
 *   buying: boolean, ask: { credits, answer: 'yes'|'no'|null, url? }|null, balance: number|null, buyUrl: string|null, cap: number|null, spentToday: number }}
 *   here        this site has it; false: a site from before it
 *   spends      this sign-in may make paid things at all (its "generate" scope)
 *   world       the one world the answer and the question are about, or null: every world
 *   limit left  what they said yes to and what is left of it; null: nobody has said, and the sign-in's daily cap holds
 *   buying      they said yes and are at the checkout: it counts as soon as it is paid
 *   buyUrl      the page where a person buys more (null: a site from before it)
 */
function moneyOf(me, world = null, { own = false } = {}) {
  const token = (me && me.token) || {};
  const rows = Array.isArray(token.budgets) ? token.budgets : null;
  const find = (w) => (rows && rows.find((b) => b.world === w)) || null;
  const said = (b) => !!b && typeof b.limit === 'number';
  const all = find(ALL);
  const mine = world && world !== ALL ? find(world) : null;
  const pays = said(mine) ? mine : said(all) ? all : null;
  const aboutWorld = own || said(mine) || !!(mine && mine.ask && !mine.ask.answer);
  const about = aboutWorld ? mine : all;
  return {
    here: !!rows,
    spends: !Array.isArray(token.scopes) || token.scopes.includes('generate'),
    world: aboutWorld ? world : null,
    title: aboutWorld ? (mine && mine.title) || world : '',
    limit: pays ? pays.limit : null,
    left: pays ? Number(pays.left) || 0 : null,
    askFirst: !!pays && !!pays.askFirst,
    buying: !!about && !!about.buying,
    ask: (about && about.ask) || null,
    balance: me && me.credits ? num(me.credits.total) : null,
    buyUrl: (me && me.buyUrl) || null,
    cap: pays ? null : num(token.dailyCreditCap),
    spentToday: Number(token.spentToday) || 0,
  };
}

const answered = (m) => !!m && typeof m.limit === 'number';
/**
 * What an answer of a paid command says about the money that is left. `left` is the one number to tell the human: what can
 * really be used now, so what is on the account when that is less than what they allowed. The other two are where it
 * comes from. {} while nobody has said how many.
 */
const leftOf = (m) => (answered(m) ? { left: m.balance === null ? m.left : Math.min(m.left, m.balance), budgetLeft: m.left, budgetLimit: m.limit } : {});
const isOpen = (m) => !!m && !!m.ask && !m.ask.answer;
/** Their last word was no (also: they pressed Stop). "Ask me first" is no such no. */
const saidNo = (m) => !!m && !isOpen(m) && ((m.limit === 0 && !m.askFirst) || (!!m.ask && m.ask.answer === 'no'));
/** They said yes to less than was asked for. That is their number, not the start of a haggle. */
const saidLess = (m) => answered(m) && !isOpen(m) && !!m.ask && m.ask.answer === 'yes' && m.limit < m.ask.credits;

const on = (m) => (m.world ? ` on ${m.title}` : '');

/** "320 of 500 left", or why there is no number (people and agents read this one). */
function allowed(m) {
  if (!m.spends) return 'none, this sign-in can\'t use credits';
  if (!answered(m)) return m.cap === null ? 'nobody has said how many' : `up to ${m.cap} a day (${m.spentToday} used today)`;
  if (m.askFirst) return 'none yet, ask first';
  return m.limit > 0 ? `${m.left} of ${m.limit} left` : 'none, the answer was no';
}

/** What people and agents read about the money of this sign-in, a line each (wg credits, wg whoami). */
function moneyLines(me) {
  const m = moneyOf(me);
  const rows = (me.token && me.token.budgets) || [];
  return [
    `Credits: ${m.balance === null ? '?' : m.balance} on the account.`,
    ...(me.token ? [`Allowed: ${allowed(m)}.`] : []),
    ...rows.filter((b) => b.world !== ALL && typeof b.limit === 'number').map((b) => { const w = moneyOf(me, b.world); return `${w.title}: ${allowed(w)}.`; }),
    ...rows.filter((b) => b.ask && !b.ask.answer).map((b) => `Asked${b.world === ALL ? '' : ` for ${b.title || b.world}`}: ${credits(b.ask.credits)}, no answer yet${b.ask.url ? `: ${b.ask.url}` : ''}`),
  ];
}

/** This command line without its own money flags (what may be used is the server's to say), and without the switches in `drop`. */
function plainCommand(ctx, extra = [], { drop = [] } = {}) {
  const out = [];
  for (let i = 0; i < ctx.argv.length; i++) {
    const a = String(ctx.argv[i]);
    if (a === '--max-credits') { i += 1; continue; }
    if (a.startsWith('--max-credits=') || ['quote', 'yes', ...drop].some((f) => a === `--${f}`)) continue;
    out.push(a);
  }
  return `wg ${shellJoin([...out, ...extra])}`;
}

const about = (m) => (m.world ? ` ${shellQuote(m.world)}` : '');
const askCommand = (m, n = TOTAL) => `wg budget${about(m)} --credits ${n}`;
const waitCommand = (m) => `wg budget${about(m)} --wait`;
/** need: credits for everything still to come; the page works out what is missing and offers one pack for all of it. */
const buyCommand = (need) => `wg credits --buy --need ${need}`;

/** The one question for more (or the wait for the one that is open, when it is about enough), then the work again. */
const question = (m, needed, again) => [isOpen(m) && m.ask.credits >= needed ? waitCommand(m) : askCommand(m), again];

/**
 * What stands in the way of work that still takes `needed` credits, and the way past it; null when nothing does.
 * @param {string} again  the command that goes on with it
 * @returns {{ code: string, why: string, then: string, next: string[] } | null}
 */
function stopped(m, needed, again) {
  if (!m.spends) return { code: 'TOKEN_SCOPE', why: 'this sign-in can\'t use credits', then: 'Only a new one can, and only if your human wants it.', next: ['wg login --new'] };
  if (answered(m) && m.left < needed) {
    const rest = m.left > 0
      ? `${m.left} of the ${m.limit} you may use${on(m)} ${m.left === 1 ? 'is' : 'are'} left`
      : `the ${credits(m.limit)} you may use${on(m)} are used up`;
    if (saidNo(m)) {
      return { code: 'BUDGET_REFUSED', why: m.left > 0 ? `${rest}: your human said no to more` : `your human said no to credits${on(m)}`, then: `Keep writing, it costs next to nothing, and ${NOT_AGAIN}.`, next: [] };
    }
    if (m.askFirst) return { code: 'ASK_FIRST', why: 'your human wants to be asked before you use any', then: ASK_ONCE, next: question(m, needed, again) };
    if (saidLess(m)) {
      return { code: 'BUDGET_USED_UP', why: rest, then: `Your human chose ${m.limit} when you asked for ${m.ask.credits}: say what is still missing, keep writing, and ${NOT_AGAIN}.`, next: [] };
    }
    return { code: 'BUDGET_USED_UP', why: rest, then: ASK_ONCE, next: question(m, needed, again) };
  }
  // a sign-in from before that question
  if (!answered(m) && m.cap !== null && m.spentToday + needed > m.cap) {
    return { code: 'TOKEN_DAILY_CAP', why: `this sign-in may use ${Math.max(0, m.cap - m.spentToday)} more today`, then: `${ASK_ONCE} A yes has no day in it.`, next: question(m, needed, again) };
  }
  if (m.balance !== null && m.balance < needed) {
    // one purchase, for all they have let it use: piece by piece they were sent to pay four times
    const all = Math.max(needed, m.left || 0);
    const once = all > needed ? `, once for all ${all} you may still use` : '';
    return { code: 'INSUFFICIENT_CREDITS', why: `the account has ${m.balance}`, then: `Your human can buy more${once}: the next command gives you the link for them.`, next: [buyCommand(all), again] };
  }
  return null;
}

/**
 * The one place that says what comes after the server's TOKEN_DAILY_CAP or INSUFFICIENT_CREDITS, from a route or a paused
 * job: the error gets its reason in plain words and its next commands. extra.lead: what happened, before that; extra.needed:
 * what the work still takes; extra.again: the command that goes on with it, where the caller knows better. On a site from
 * before all this the error keeps its own next, plus what a person can do there (extra.oldWay).
 */
async function afterRefusal(ctx, e) {
  const data = e.extra.data || {};
  if (data.tokenRevoked) { e.extra.next = ['wg login']; return; }
  if (e.extra.told) return; // said before the server was asked (paid.js confirmSpend)
  let m = null;
  try { ({ money: m } = await require('./paid').accountState(ctx)); } catch { /* the server's own words stand */ }
  if (!m || !m.here) {
    if (e.extra.oldWay) e.message = `${e.message.replace(/[.\s]*$/, '.')} ${e.extra.oldWay}`;
    return;
  }
  const job = data.job || null;
  const rest = job && job.billing ? (Number(job.billing.estimatedCost) || 0) - (Number(job.billing.actualCost) || 0) : 0;
  const needed = Math.max(1, Math.ceil(e.extra.needed || (rest > 0 ? rest : 0) || data.creditsNeeded || (ctx.out.e.cost || {}).quoted || 1));
  const again = e.extra.again || (job ? `wg jobs resume ${job.jobId}` : plainCommand(ctx));
  const own = (e.extra.next || []).filter((n) => !/^wg (balance|credits|jobs resume)\b/.test(n));
  const stop = stopped(m, needed, again);
  if (ctx.out.e.cost) ctx.out.cost(leftOf(m));
  // a yes, or credits, came in the meantime
  if (!stop) { e.extra.next = [again, ...own.filter((n) => n !== again)]; return; }
  const lead = e.extra.lead || (job ? `Job ${job.jobId} is paused, nothing is lost.` : '');
  e.code = stop.code;
  e.exit = CODE_EXIT[stop.code];
  e.message = `${lead ? `${lead} ` : ''}${job || e.extra.lead ? 'The rest' : 'It'} takes ${credits(needed)}, and ${stop.why}. ${stop.then}`;
  e.extra.next = [...stop.next, ...own.filter((n) => !stop.next.includes(n))];
  if (answered(m)) e.extra.data = { ...data, allowed: { limit: m.limit, left: m.left } };
}

module.exports = {
  SITE, ALL, MAX_CREDITS, WAIT_S, ASK_ONCE, ADD_UP, NOT_AGAIN, MONEY_CODES,
  moneyOf, answered, leftOf, isOpen, saidNo, saidLess, on, allowed, moneyLines, credits, plainCommand, askCommand, waitCommand, buyCommand, question, stopped, afterRefusal,
};
