'use strict';

const { CliError, EXIT, CODE_EXIT } = require('./exit');
const { WB, jobStatus } = require('./resolve');
const { watchJob, settleJob, jobView } = require('./jobwatch');
const { SITE, ASK_ONCE, moneyOf, answered, leftOf, credits, plainCommand, question, stopped } = require('./budget');
const { ledgerGet, ledgerPut } = require('./config');
const { canonicalJson, sha256 } = require('./util');
const BILLING = require('./snapshots/billing.json');

/**
 * Every paid command: its price is looked up first. Inside what the human said this sign-in may use (budget.js) it then just
 * runs, and says what it cost and what is left. Past it nothing is spent, and `next` holds the one question.
 *   --quote           only the price, spend nothing (exit 0)
 *   --max-credits N   a narrower limit for this one command: above N nothing is spent (exit 7), and a job stops there
 * A sign-in nobody has answered for (made before that question), and a site from before it, still want --max-credits N or
 * --yes for every price (exit 7 CONFIRM_REQUIRED).
 */
const PAID_FLAGS = Object.freeze([
  { name: 'quote', type: 'boolean', summary: 'only the price; spend nothing' },
]);

function routePrice(key) {
  const p = BILLING.routePrices[key];
  if (typeof p !== 'number') throw new Error(`no price for ${key}`);
  return p;
}

/** The account, and what this sign-in may use on the world the command is about (ctx.world). after: something was just paid. */
async function accountState(ctx, { after = false } = {}) {
  const me = await ctx.api().get('/api/cli/whoami');
  const token = me.token || {};
  const money = moneyOf(me, ctx.world);
  ctx.money = { ...money, after };
  return {
    money,
    balance: me.credits ? me.credits.total : null,
    tokenCap: token.dailyCreditCap === undefined ? null : token.dailyCreditCap,
    tokenSpentToday: token.spentToday === undefined ? null : token.spentToday,
    isAdmin: !!(me.user && me.user.isAdmin),
  };
}

/** Quote a build job with the server's estimator (POST estimate-cost). */
async function quoteJob(ctx, jobType, config) {
  const est = await ctx.api().post(`${WB}/estimate-cost`, { jobType, config });
  const acct = await accountState(ctx);
  return { quoted: Number(est.estimatedCost) || 0, ...acct, balance: est.userBalance !== undefined ? est.userBalance : acct.balance, breakdown: est.breakdown || null, ...(est.looks ? { looks: est.looks, later: est.later || 0, ...(est.beforePurchase ? { beforePurchase: est.beforePurchase } : {}) } : {}) };
}

/** Quote a paid route from the price snapshot (generated from the server code). */
async function quoteRoute(ctx, key, count = 1) {
  const acct = await accountState(ctx);
  return { quoted: routePrice(key) * count, ...acct };
}

const QUOTE_WARNING = { INSUFFICIENT_CREDITS: 'QUOTE_OVER_BALANCE', TOKEN_DAILY_CAP: 'QUOTE_OVER_TOKEN_CAP' };

/** An error that says itself why, and what comes next (budget.js afterRefusal leaves it alone). */
const refusal = (code, message, { data = {}, next = [] }) => new CliError(CODE_EXIT[code], code, message, { data: { ...data, spent: false }, next, told: true });

/**
 * May this command spend its price? Returns true, or false for --quote (the quote is the result), or throws: nothing spent.
 * What nobody has to pay for (0 credits) runs like anything free.
 * `then`: what a --quote says comes next, when it can be paid (default: the command itself, without --quote).
 */
function confirmSpend(ctx, quote, { what, then = null }) {
  const money = quote.money || moneyOf(null);
  const max = ctx.flags['max-credits'];
  const { quoted } = quote;
  const said = answered(money);
  ctx.out.cost({
    quoted,
    maxCredits: max === undefined ? null : max,
    balance: quote.balance,
    ...(said ? leftOf(money) : { tokenCap: quote.tokenCap, tokenSpentToday: quote.tokenSpentToday }),
  });
  if (!ctx.flags.quote && !(quoted > 0)) return true;
  if (!money.here) return confirmEachPrice(ctx, quote, { what, then });

  const again = plainCommand(ctx);
  const stop = quoted > 0 ? stopped({ ...money, balance: quote.isAdmin ? null : quote.balance }, quoted, again) : null;
  const price = `it takes ${credits(quoted)} (${what})`;
  if (ctx.flags.quote) {
    if (stop) ctx.out.diag('warn', QUOTE_WARNING[stop.code] || 'QUOTE_OVER_BUDGET', `It takes ${credits(quoted)} (${what}), and ${stop.why}. ${stop.then}`);
    for (const n of stop ? stop.next : then || [again]) ctx.out.next(n);
    return false;
  }
  const data = { quote: quoted, balance: quote.balance, ...(said ? { allowed: { limit: money.limit, left: money.left } } : {}) };
  if (max !== undefined && quoted > max) {
    throw refusal('MAX_CREDITS_EXCEEDED', `Nothing was spent: ${price}, above --max-credits ${max}.`, { data: { quote: quoted, maxCredits: max }, next: stop ? stop.next : [again] });
  }
  if (stop) throw refusal(stop.code, `Nothing was spent: ${price}, and ${stop.why}. ${stop.then}`, { data, next: stop.next });
  if (!said && max === undefined && !ctx.flags.yes) {
    throw refusal('CONFIRM_REQUIRED', `Nothing was spent: ${price}, and your human has not said yet how many credits you may use. ${ASK_ONCE}`, { data, next: question(money, quoted, again) });
  }
  return true;
}

/** A site from before that question: every price needs --max-credits (or --yes), under the sign-in's daily cap (wg 0.1.3). */
function confirmEachPrice(ctx, quote, { what, then }) {
  const max = ctx.flags['max-credits'];
  const { quoted } = quote;
  const again = plainCommand(ctx, ['--max-credits', quoted]);
  const capLeft = typeof quote.tokenCap === 'number' && typeof quote.tokenSpentToday === 'number' ? Math.max(0, quote.tokenCap - quote.tokenSpentToday) : null;
  const overCap = capLeft !== null && quoted > capLeft;
  const overBalance = !quote.isAdmin && typeof quote.balance === 'number' && quote.balance < quoted;
  // A price this sign-in cannot pay today: say so with the quote, and never suggest a rerun that is sure to fail.
  const cannotPay = () => {
    if (overCap) {
      ctx.out.diag('warn', 'QUOTE_OVER_TOKEN_CAP',
        `Quoted at ${quoted} credits (${what}), but this sign-in may spend only ${capLeft} more today (its daily cap is ${quote.tokenCap}, UTC day). Running it now would be refused: the human can raise the cap in Account, Connected tools, or make it smaller.`);
    }
    if (overBalance) {
      ctx.out.diag('warn', 'QUOTE_OVER_BALANCE',
        `Quoted at ${quoted} credits (${what}), but the account has ${quote.balance}. Running it now would be refused: the human can buy credits at ${SITE}/pricing, or make it smaller.`);
    }
    ctx.out.next('wg credits');
  };
  if (ctx.flags.quote) {
    if (overCap || overBalance) cannotPay();
    else for (const n of then || [quoted > 0 ? again : plainCommand(ctx)]) ctx.out.next(n);
    return false;
  }
  const data = { quote: quoted, balance: quote.balance };
  if (max !== undefined && quoted > max) {
    throw refusal('MAX_CREDITS_EXCEEDED', `Nothing was spent: ${what} is quoted at ${quoted} credits, above --max-credits ${max}.`, { data: { quote: quoted, maxCredits: max }, next: [again] });
  }
  if (max === undefined && !ctx.flags.yes) {
    if (overCap || overBalance) {
      cannotPay();
      throw refusal('CONFIRM_REQUIRED', `Nothing was spent: ${what} costs ${quoted} credits, more than this sign-in can pay today.`, { data });
    }
    throw refusal('CONFIRM_REQUIRED', `Nothing was spent: ${what} costs ${quoted} credits. Rerun with --max-credits ${quoted} (or --yes).`, { data, next: [again] });
  }
  if (overBalance) {
    throw refusal('INSUFFICIENT_CREDITS', `Nothing was spent: ${what} costs ${quoted} credits and the account has ${quote.balance}. The human can buy credits at ${SITE}/pricing.`, { data, next: ['wg credits'] });
  }
  if (overCap) {
    throw refusal('TOKEN_DAILY_CAP',
      `Nothing was spent: this CLI token has ${capLeft} of its ${quote.tokenCap} daily credits left (UTC day); ${what} costs ${quoted}. The human can raise the cap in Account, Connected tools.`,
      { data: { ...data, tokenCap: quote.tokenCap, tokenSpentToday: quote.tokenSpentToday }, next: ['wg credits'] });
  }
  return true;
}

/** Report the balance after a paid route. */
async function reportBalance(ctx, fallback) {
  try {
    const acct = await accountState(ctx, { after: true });
    ctx.out.cost({ balanceAfter: acct.balance, ...(answered(acct.money) ? {} : { tokenSpentToday: acct.tokenSpentToday }) });
  } catch {
    if (fallback !== undefined) ctx.out.cost({ balanceAfter: fallback });
  }
}

// keyExtra: what else makes a request new without being job config (wg monitor video --replace: the video it replaces)
const jobKey = (ctx, jobType, config, keyExtra) => `job:${sha256(`${ctx.auth().api}|${jobType}|${canonicalJson(config)}${keyExtra === undefined ? '' : `|${canonicalJson(keyExtra)}`}`)}`;

/**
 * A job this exact request already created (local ledger), unless --new.
 * @returns {Promise<object|null>} its jobs/status, or null
 */
async function knownJob(ctx, jobType, config, keyExtra) {
  if (ctx.flags.new) return null;
  const known = ledgerGet(ctx.env, jobKey(ctx, jobType, config, keyExtra));
  if (!known || !known.jobId) return null;
  try {
    const s = await jobStatus(ctx, known.jobId);
    return s.status === 'failed' ? null : s;
  } catch (e) {
    if (e instanceof CliError && e.exit === EXIT.NOT_FOUND) return null;
    throw e;
  }
}

/** What resuming or retrying a job may still charge: the rest of its own estimate (steps already charged stay charged once). */
async function quoteRest(ctx, s) {
  const b = s.billing || {};
  return { quoted: Math.max(0, (Number(b.estimatedCost) || 0) - (Number(b.actualCost) || 0)), ...(await accountState(ctx)) };
}

const pausedForCredits = (s) => s.status === 'paused' && !!(s.billing && s.billing.insufficientCredits);

/**
 * Go on with a job that is paused (wg jobs resume, and the same command again after it paused for credits): the rest of
 * its own estimate is priced like anything, then the server takes it up where it stopped. sameCommand: the --max-credits is
 * the one the whole job was started with, so only the rest of it is given to the server.
 * @returns {Promise<{ spent: false, quote: number } | { resumed: object }>} resumed: the server's answer
 */
async function resumeJob(ctx, s, { what, sameCommand = false }) {
  const quote = await quoteRest(ctx, s);
  if (!confirmSpend(ctx, quote, { what })) return { spent: false, quote: quote.quoted };
  const max = ctx.flags['max-credits'];
  // a job that stopped at a --max-credits of its own needs a new number to go on: what is left of its estimate
  const more = typeof max === 'number' ? (sameCommand ? Math.min(max, quote.quoted) : max) : s.pauseReason === 'job_budget' ? quote.quoted : null;
  return {
    resumed: await ctx.api().post(`${WB}/jobs/${pausedForCredits(s) ? 'resume-after-credits' : 'resume'}`, { jobId: s.jobId, ...(more === null ? {} : { maxCredits: more }) }),
  };
}

/**
 * The whole paid-job flow, idempotent:
 *   1. the same request already made a job (local ledger)? completed -> return
 *      its result (nothing spent); still going -> re-attach and watch; paused
 *      for credits -> price its rest and go on with it (runJob);
 *   2. otherwise its price (POST estimate-cost) -> may it be spent (confirmSpend) -> jobs/create -> jobs/start -> watch.
 * --new forces a fresh job. A server-side duplicate (409 existingJobId) re-attaches.
 */
async function paidJob(ctx, { jobType, config, label, what, keyExtra }) {
  const prior = await knownJob(ctx, jobType, config, keyExtra);
  if (prior) {
    ctx.out.diag('info', 'IDEMPOTENT_RERUN', pausedForCredits(prior)
      ? `Same request as job ${prior.jobId}, which is paused for credits: going on with the rest of it.`
      : `Same request as job ${prior.jobId} (${prior.status}); not paying again. Use --new for a fresh job.`);
    if (prior.status === 'completed') {
      ctx.out.cost({ charged: 0, alreadyPaid: (prior.billing && prior.billing.actualCost) || 0 });
      return { job: jobView(prior), reused: true };
    }
    return runJob(ctx, { jobType, config, label, what, jobId: prior.jobId, keyExtra });
  }
  const quote = await quoteJob(ctx, jobType, config);
  if (!confirmSpend(ctx, quote, { what: what || label || jobType })) {
    return { quote: quote.quoted, breakdown: quote.breakdown, jobType, config, spent: false };
  }
  return runJob(ctx, { jobType, config, label, keyExtra, free: quote.quoted === 0 });
}

/** Create (or re-attach to) + start a build job and, unless --no-wait, watch it. free: it was priced at nothing, and is held to that. */
async function runJob(ctx, { jobType, config, label, what, jobId: existing, keyExtra, free = false }) {
  const api = ctx.api();
  let jobId = existing || null;
  let reused = !!existing;
  let cursor = 0;
  if (!jobId) {
    try {
      // With --max-credits the server holds the job to it (lib/billing/jobBudget.js); without, what the sign-in may use does
      const max = free ? 0 : ctx.flags['max-credits'];
      const created = await api.post(`${WB}/jobs/create`, { ...config, jobType, ...(typeof max === 'number' ? { maxCredits: max } : {}) });
      jobId = created.jobId;
      ledgerPut(ctx.env, jobKey(ctx, jobType, config, keyExtra), { jobId, jobType, label, campaign: config.campaignName });
    } catch (e) {
      if (e instanceof CliError && e.code === 'DUPLICATE_JOB' && e.extra.data && e.extra.data.existingJobId) {
        jobId = e.extra.data.existingJobId;
        reused = true;
        ctx.out.diag('info', 'DUPLICATE_JOB', `The server already has this job running (${jobId}); watching it.`);
      } else {
        throw e;
      }
    }
  }
  const s0 = await jobStatus(ctx, jobId);
  if (pausedForCredits(s0)) {
    const on = await resumeJob(ctx, s0, { what: `the rest of ${what || label || jobType}`, sameCommand: true });
    if (!on.resumed) return { quote: on.quote, jobType, config, jobId, spent: false };
    cursor = on.resumed.eventsCursor || 0;
  } else if (s0.status === 'pending') {
    const started = await api.post(`${WB}/jobs/start`, { jobId });
    cursor = started.eventsCursor || 0;
  } else if (s0.status === 'paused' && reused) {
    ctx.out.diag('info', 'JOB_PAUSED', `Job ${jobId} is paused (${s0.pauseReason || 'paused'}).`);
  }
  ctx.out.e.data = { jobId, jobType };
  if (ctx.flags['no-wait']) {
    ctx.exit = EXIT.RUNNING;
    ctx.out.next(`wg jobs watch ${jobId}`);
    ctx.out.diag('info', 'JOB_RUNNING', `Job ${jobId} started; watch it with wg jobs watch ${jobId}.`);
    return { jobId, jobType, status: 'running', reused };
  }
  const watched = await watchJob(ctx, jobId, { cursor });
  const view = settleJob(ctx, watched);
  return { job: view, reused };
}

module.exports = { PAID_FLAGS, routePrice, accountState, quoteJob, quoteRoute, quoteRest, confirmSpend, reportBalance, runJob, paidJob, knownJob, resumeJob, pausedForCredits, BILLING };
