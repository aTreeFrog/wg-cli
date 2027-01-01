'use strict';

const { CliError, EXIT } = require('./exit');
const { WB, jobStatus } = require('./resolve');
const { SITE } = require('./budget');

const DONE = ['completed', 'failed', 'paused'];

/** A step as a person reads it. A look's says which one it is of and which go (lib/looks/contract.js stepName); every other is its own name. */
const GOES = { first: 'the first picture', rest: 'the rest of its pictures', again: 'one picture anew', free: 'one picture anew, at our cost' };
function stepWords(step) {
  const m = /^look-(first|rest|again|free)-[a-z-]+@([a-z0-9-]+)$/.exec(String(step));
  return m ? `${m[2]}: ${GOES[m[1]]}` : step;
}

function describeEvent(ev) {
  const d = ev.data || {};
  switch (ev.event) {
    case 'build-job-started': return 'started';
    case 'build-step-started': return `> ${stepWords(d.step)}`;
    case 'build-job-progress': return d.message ? `  ${d.message}${d.detail ? ` (${d.detail})` : ''}` : null;
    case 'build-step-charged': return `  charged ${d.cost} credit(s) for ${stepWords(d.step)}${d.actualCost !== undefined ? ` (job total ${d.actualCost})` : ''}`;
    case 'build-job-step-complete': return `ok ${stepWords(d.step)}`;
    case 'build-job-step-failed': return `x ${stepWords(d.step)}: ${d.error || 'failed'}`;
    case 'build-job-paused': {
      if (d.worldBudget) return `paused: ${d.worldBudget.left} of the ${d.worldBudget.limit} credits you may use are left`;
      return `paused${d.reason ? `: ${d.reason}` : ''}${d.cap !== undefined ? ` (${d.spentToday}/${d.cap} credits today)` : ''}`;
    }
    case 'build-job-completed': return 'completed';
    case 'build-job-failed': return `failed: ${d.error || 'unknown error'}`;
    case 'build-job-error': return `error: ${d.error || 'unknown error'}`;
    default: return null;
  }
}

/**
 * Long-poll GET jobs/events until the job stops (completed / failed / paused)
 * or `timeoutSec` passes. Progress goes to stderr.
 * @returns {Promise<{ status: object, events: number, cursor: number, timedOut: boolean }>}
 */
async function watchJob(ctx, jobId, { cursor = 0, timeoutSec } = {}) {
  const api = ctx.api();
  const timeout = timeoutSec !== undefined ? timeoutSec : ctx.flags.timeout !== undefined ? ctx.flags.timeout : 1800;
  const waitParam = ctx.env.WG_EVENTS_WAIT !== undefined ? Number(ctx.env.WG_EVENTS_WAIT) : 20;
  const scale = Number(ctx.env.WG_POLL_MS);
  const perSecond = Number.isFinite(scale) && scale >= 0 ? scale : 1000;
  const deadline = Date.now() + timeout * perSecond;
  let after = cursor;
  let count = 0;
  let timedOut = false;
  for (;;) {
    // a page is held open at most until the deadline, so --timeout is what the caller waits
    // (an agent's own shell may stop a command that outlasts its limit)
    const left = perSecond > 0 ? Math.ceil((deadline - Date.now()) / perSecond) : 0;
    const wait = Math.max(0, Math.min(waitParam, left));
    let page;
    try {
      page = await api.get(`${WB}/jobs/events`, { query: { jobId, after, wait }, timeoutMs: (wait + 30) * 1000 });
    } catch (err) {
      // the line broke, or the server is starting anew: what was paid for goes on without us, so the next step is to look again, not to buy again
      if (err instanceof CliError && err.exit === EXIT.SERVER && !(err.extra.next || []).length) err.extra.next = [`wg jobs watch ${jobId}`];
      throw err;
    }
    for (const ev of page.events || []) {
      count += 1;
      const line = describeEvent(ev);
      if (line) ctx.log(`[${jobId.slice(0, 8)}] ${line}`);
    }
    after = typeof page.cursor === 'number' ? page.cursor : after;
    if (page.done || (DONE.includes(page.status) && !(page.events || []).length)) break;
    if (Date.now() > deadline) { timedOut = true; break; }
  }
  const status = await jobStatus(ctx, jobId);
  return { status, events: count, cursor: after, timedOut };
}

/** Compact job view for envelopes. */
function jobView(s) {
  return {
    jobId: s.jobId,
    jobType: s.jobType,
    status: s.status,
    pauseReason: s.pauseReason || null,
    currentStep: s.currentStep || null,
    steps: (s.steps || []).map((x) => ({ name: x.name, status: x.status, cost: x.cost || 0, ...(x.error ? { error: x.error } : {}) })),
    billing: s.billing || null,
    result: s.result || null,
    error: s.error || null,
  };
}

/**
 * Turn a finished watch into the command outcome (exit, diagnostics, next).
 * completed -> OK; failed -> JOB_FAILED; paused at a limit of the human's, or for credits -> budget.js afterRefusal says why
 * and what comes next; other pauses (server restart) -> FAIL.
 */
function settleJob(ctx, { status, timedOut }) {
  const s = status;
  const id = s.jobId;
  ctx.out.cost({ charged: (s.billing && s.billing.actualCost) || 0 });
  if (timedOut && !DONE.includes(s.status)) {
    ctx.out.next(`wg jobs watch ${id}`);
    throw new CliError(EXIT.TIMEOUT, 'TIMEOUT', `Stopped waiting for job ${id} (still ${s.status}); it keeps running.`, { data: { job: jobView(s) }, next: [`wg jobs watch ${id}`] });
  }
  if (s.status === 'completed') return jobView(s);
  if (s.status === 'failed') {
    const failed = (s.steps || []).find((x) => x.status === 'failed');
    throw new CliError(EXIT.JOB_FAILED, 'JOB_FAILED', `Job ${id} failed${failed ? ` at ${failed.name}: ${failed.error || ''}` : ''}${s.error ? ` (${s.error})` : ''}`, {
      data: { job: jobView(s) },
      next: failed ? [`wg jobs retry ${id} ${failed.name}`] : [],
    });
  }
  if (s.status === 'paused') {
    const reason = s.pauseReason || 'paused';
    if (reason === 'token_daily_cap') {
      throw new CliError(EXIT.TOKEN_CAP, 'TOKEN_DAILY_CAP',
        `Job ${id} paused: it reached the limit your human set. Nothing is lost.`,
        { data: { job: jobView(s) }, next: ['wg credits', `wg jobs resume ${id}`], oldWay: 'Ask them to raise the daily cap in Account, Connected tools (or to resume it in the browser), then resume it.' });
    }
    if (reason === 'job_budget') {
      throw new CliError(EXIT.CREDITS, 'JOB_BUDGET',
        `Job ${id} paused before going past the --max-credits it was given; nothing above that was spent. A step that failed and was tried again counts twice against it (its credits came back). What is done is kept: resume it for the rest.`,
        { data: { job: jobView(s) }, next: [`wg jobs resume ${id}`] });
    }
    if (reason === 'insufficient_credits') {
      throw new CliError(EXIT.CREDITS, 'INSUFFICIENT_CREDITS', `Job ${id} paused: not enough credits. Nothing is lost.`, {
        data: { job: jobView(s) }, next: ['wg credits', `wg jobs resume ${id}`], oldWay: `The human can buy credits at ${SITE}/pricing, then resume it.`,
      });
    }
    throw new CliError(EXIT.FAIL, 'JOB_PAUSED', `Job ${id} is paused (${reason}).`, { data: { job: jobView(s) }, next: [`wg jobs resume ${id}`] });
  }
  ctx.out.next(`wg jobs watch ${id}`);
  throw new CliError(EXIT.RUNNING, 'JOB_RUNNING', `Job ${id} is ${s.status}.`, { data: { job: jobView(s) }, next: [`wg jobs watch ${id}`] });
}

module.exports = { watchJob, settleJob, jobView, describeEvent };
