'use strict';

const { usage } = require('../exit');
const { WB, addr, jobStatus, chapterOf } = require('../resolve');
const { formatAddress } = require('../address');
const { watchJob, settleJob, jobView } = require('../jobwatch');
const { PAID_FLAGS, paidJob, quoteRest, confirmSpend, resumeJob } = require('../paid');
const { JOB_TYPE: MOVIE_JOB, movieAddressOf } = require('./movie');
const { JOB: LOOK_JOB, wg, named } = require('../looks');

/** Where one sees what a painting job of a battle made (../looks.js). What failed is asked for by the same command again, never step by step. */
const looksOf = (s) => (s.jobType === LOOK_JOB && s.campaignName ? ((s.result || {}).looks || []).map((l) => wg('look', 'show', named(s.campaignName, l.lookId))) : []);

/**
 * How a watched job ends here (jobwatch.js settleJob). A movie's job says neither what its pictures look like nor where its
 * links are, and is never retried step by step, so its next step is wg movie show (known on the machine that started it).
 */
function settle(ctx, watched) {
  const s = watched.status;
  const at = s.jobType === MOVIE_JOB && !['pending', 'running'].includes(s.status) ? movieAddressOf(ctx, s.jobId) : null;
  if (at) ctx.out.next(`wg movie show ${at}`);
  for (const n of looksOf(s)) ctx.out.next(n);
  try {
    return settleJob(ctx, watched);
  } catch (e) {
    // a pause that is not about credits is a restart: the server takes such a job up again by itself
    if ([MOVIE_JOB, LOOK_JOB].includes(s.jobType) && ['JOB_FAILED', 'JOB_PAUSED'].includes(e.code)) e.extra.next = [];
    throw e;
  }
}

const jobsList = {
  name: 'jobs list',
  summary: 'Build jobs of a campaign, newest first',
  cost: 'free',
  scope: 'read',
  args: [{ name: 'campaign', required: true }],
  flags: [{ name: 'type', type: 'string', summary: 'only this jobType' }],
  examples: ['wg jobs list ember-vale'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['campaign']);
    const r = await ctx.api().get(`${WB}/jobs/list`, { query: { campaignName: a.campaign, jobType: ctx.flags.type } });
    ctx.out.human = (r.jobs || []).map((j) => `${j.jobId}  ${j.jobType}  ${j.status}${j.currentStep ? `  @${j.currentStep}` : ''}${j.message ? `  ${j.message}` : ''}`).join('\n') || 'no jobs';
    return r;
  },
};

const jobsStatus = {
  name: 'jobs status',
  summary: 'One job: status, steps with their cost, billing, pause reason, result',
  cost: 'free',
  scope: 'read',
  args: [{ name: 'jobId', required: true }],
  examples: ['wg jobs status 0b6f…'],
  async run(ctx) {
    const s = await jobStatus(ctx, ctx.args[0]);
    if (s.status === 'paused') ctx.out.next(`wg jobs resume ${s.jobId}`);
    if (s.status === 'running' || s.status === 'pending') ctx.out.next(`wg jobs watch ${s.jobId}`);
    const failed = (s.steps || []).find((x) => x.status === 'failed');
    const movieAt = s.jobType === MOVIE_JOB ? movieAddressOf(ctx, s.jobId) : null;
    if (movieAt) ctx.out.next(`wg movie show ${movieAt}`);
    for (const n of looksOf(s)) ctx.out.next(n);
    if (s.status === 'failed' && failed && ![MOVIE_JOB, LOOK_JOB].includes(s.jobType)) ctx.out.next(`wg jobs retry ${s.jobId} ${failed.name}`);
    return { ...jobView(s), events: s.events || null, runningHere: s.runningHere };
  },
};

const jobsWatch = {
  name: 'jobs watch',
  summary: 'Follow a job\'s progress (long-polls jobs/events) until it completes, fails or pauses',
  cost: 'free',
  scope: 'read',
  args: [{ name: 'jobId', required: true }],
  flags: [{ name: 'after', type: 'number', default: 0, summary: 'event cursor to start after' }],
  examples: ['wg jobs watch 0b6f… --timeout 600'],
  async run(ctx) {
    const watched = await watchJob(ctx, ctx.args[0], { cursor: ctx.flags.after });
    return settle(ctx, watched);
  },
};

const jobsCancel = {
  name: 'jobs cancel',
  summary: 'Stop a job; credits held for steps that did not deliver are refunded',
  cost: 'free',
  scope: 'edit',
  args: [{ name: 'jobId', required: true }],
  examples: ['wg jobs cancel 0b6f…'],
  async run(ctx) {
    return ctx.api().post(`${WB}/jobs/cancel`, { jobId: ctx.args[0] });
  },
};

const jobsRetry = {
  name: 'jobs retry',
  summary: 'Re-run one failed step of a job and continue it (PAID: the rest of the job\'s estimate; the step is charged again only if it delivers)',
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'jobId', required: true }, { name: 'step', required: true }],
  flags: [...PAID_FLAGS],
  examples: ['wg jobs retry 0b6f… regenerate-image --quote', 'wg jobs retry 0b6f… regenerate-image'],
  async run(ctx) {
    const [jobId, stepName] = ctx.args;
    const api = ctx.api();
    const s = await jobStatus(ctx, jobId);
    const quote = await quoteRest(ctx, s);
    if (!confirmSpend(ctx, quote, { what: `retrying ${stepName} of job ${jobId} and the steps after it` })) {
      return { jobId, jobType: s.jobType, status: s.status, step: stepName, quote: quote.quoted, spent: false };
    }
    // maxCredits: the server lets the job spend at most this much more (lib/billing/jobBudget.js)
    const max = ctx.flags['max-credits'];
    const r = await api.post(`${WB}/jobs/retry-step`, { jobId, stepName, ...(typeof max === 'number' ? { maxCredits: max } : {}) });
    if (ctx.flags['no-wait']) { ctx.out.next(`wg jobs watch ${jobId}`); return r; }
    return settle(ctx, await watchJob(ctx, jobId, { cursor: r.eventsCursor || 0 }));
  },
};

const jobsResume = {
  name: 'jobs resume',
  summary: 'Resume a paused job (after a restart, or after a new yes or new credits: wg budget) (PAID: the rest of the job\'s estimate); completed steps are kept',
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'jobId', required: true }],
  flags: [...PAID_FLAGS],
  examples: ['wg jobs resume 0b6f… --quote', 'wg jobs resume 0b6f…'],
  async run(ctx) {
    const [jobId] = ctx.args;
    const s = await jobStatus(ctx, jobId);
    if (s.status === 'completed') return { ...jobView(s), alreadyCompleted: true };
    let r;
    if (s.status === 'running') {
      // a job still running only needs watching: nothing new is started or quoted
      r = await ctx.api().post(`${WB}/jobs/resume`, { jobId });
    } else {
      const on = await resumeJob(ctx, s, { what: `resuming job ${jobId}` });
      if (!on.resumed) return { jobId, jobType: s.jobType, status: s.status, pauseReason: s.pauseReason || null, quote: on.quote, spent: false };
      r = on.resumed;
    }
    if (r.status === 'completed') return { ...r, alreadyCompleted: true };
    if (ctx.flags['no-wait']) { ctx.out.next(`wg jobs watch ${jobId}`); return r; }
    return settle(ctx, await watchJob(ctx, jobId, { cursor: r.eventsCursor || 0 }));
  },
};

// ---------------------------------------------------------------------------
// AI builds (optional, charged): the server's own AI writes the content.
// ---------------------------------------------------------------------------

const PROVIDER = { name: 'provider', type: 'string', choices: ['gemini', 'claude'], default: 'gemini', summary: 'AI that writes (claude costs more)' };

// New worlds make cinematics after the build (fight arenas, enemy acting, opening storyboards, fight pictures; wg explain cinematics):
// these narrow what this build makes, or ask for full acting sets. Old worlds make none either way.
const CINEMATICS_FLAGS = [
  { name: 'cinematics', type: 'string', choices: ['off'], summary: 'make no cinematics after this build' },
  { name: 'acting', type: 'string', choices: ['full', 'lite', 'off'], summary: 'enemy acting sets: full adds attack and block' },
  { name: 'epic', type: 'string', choices: ['off'], summary: 'no epic arena for the finale fight' },
];

/** The build's cinematicsRequest from the flags (absent when none was given). */
function cinematicsRequest(f) {
  if (f.cinematics === 'off') return { cinematicsRequest: { arenas: 'off', epic: 'off', acting: 'off', storyboards: 'off', fightPictures: 'off' } };
  const r = {};
  if (f.acting) r.acting = f.acting;
  if (f.epic === 'off') r.epic = 'off';
  return Object.keys(r).length ? { cinematicsRequest: r } : {};
}

const buildScene = {
  name: 'build scene',
  summary: 'PAID AI build: the server writes a whole new scene into a quest (your own agent writes one for next to nothing: wg scene add)',
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'quest-or-scene-address', required: true }],
  flags: [
    { name: 'after', type: 'number', summary: 'insert after this scene number (default: append)' },
    { name: 'description', type: 'string', summary: 'what happens in the scene' },
    { name: 'branches', type: 'number', summary: 'number of branches (1-8)' },
    PROVIDER, ...CINEMATICS_FLAGS, ...PAID_FLAGS,
  ],
  examples: ['wg build scene quest:ember-vale/act1_ch1/Main-1 --description "An ambush at the ford" --quote'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['quest', 'scene']);
    const ch = await chapterOf(ctx, { campaign: a.campaign, mapName: a.mapName });
    let after = ctx.flags.after;
    if (after === undefined && a.kind === 'scene') after = a.sceneNumber - 1;
    if (after === undefined) {
      const { questFlow } = require('../resolve');
      after = (await questFlow(ctx, a)).sceneCount || 0;
    }
    const config = {
      campaignName: a.campaign, mapName: ch.mapName, questId: a.questId, insertAfterScene: after, act: ch.act, chapter: ch.chapter,
      aiProvider: ctx.flags.provider,
      ...(ctx.flags.description ? { sceneDescription: ctx.flags.description } : {}),
      ...(ctx.flags.branches ? { numberOfBranches: ctx.flags.branches } : {}),
      ...cinematicsRequest(ctx.flags),
    };
    return paidJob(ctx, { jobType: 'scene', config, label: `AI scene ${formatAddress(a)}`, what: 'the AI scene build' });
  },
};

const buildQuest = {
  name: 'build quest',
  summary: 'PAID AI build: the server writes a whole quest (outline, scenes, images) into a chapter',
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'chapter-address', required: true }],
  flags: [
    { name: 'id', type: 'string', summary: 'questId, e.g. Main-2' },
    { name: 'name', type: 'string' }, { name: 'description', type: 'string' },
    { name: 'scenes', type: 'number', default: 3 },
    PROVIDER, ...CINEMATICS_FLAGS, ...PAID_FLAGS,
  ],
  examples: ['wg build quest chapter:ember-vale/act1_ch1 --id Main-2 --name "The Ford" --scenes 3 --quote'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['chapter']);
    const ch = await chapterOf(ctx, a);
    const f = ctx.flags;
    if (!f.id) throw usage('wg build quest needs --id (e.g. Main-2)');
    const config = {
      campaignName: a.campaign, mapName: ch.mapName, questId: f.id, numberOfScenes: f.scenes, act: ch.act, chapter: ch.chapter,
      aiProvider: f.provider, type: f.id.split('-')[0],
      ...(f.name ? { questName: f.name } : {}), ...(f.description ? { questDescription: f.description } : {}),
      ...cinematicsRequest(f),
    };
    return paidJob(ctx, { jobType: 'quest', config, label: `AI quest ${f.id}`, what: 'the AI quest build' });
  },
};

const buildChapter = {
  name: 'build chapter',
  summary: 'PAID AI build: the server writes a whole chapter (quests, scenes, images)',
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'campaign', required: true }],
  flags: [
    { name: 'act', type: 'number', default: 1 }, { name: 'chapter', type: 'number', default: 1 },
    { name: 'quests', type: 'number', default: 1 }, { name: 'scenes', type: 'number', default: 1 }, { name: 'branches', type: 'number', default: 1 },
    { name: 'description', type: 'string', summary: 'chapterDescription' },
    PROVIDER, ...CINEMATICS_FLAGS, ...PAID_FLAGS,
  ],
  examples: ['wg build chapter ember-vale --act 1 --chapter 2 --quests 1 --scenes 2 --quote'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['campaign']);
    const f = ctx.flags;
    const quests = Math.max(1, Math.floor(f.quests));
    const config = {
      campaignName: a.campaign, act: f.act, chapter: f.chapter, numberOfQuests: quests, defaultSceneCount: f.scenes,
      defaultBranchCount: f.branches, scenesPerQuest: new Array(quests).fill(f.scenes),
      questConfig: new Array(quests).fill(null).map(() => ({ sceneCount: f.scenes, branchCount: f.branches })),
      musicMode: 'library', aiProvider: f.provider, ...(f.description ? { chapterDescription: f.description } : {}),
      ...cinematicsRequest(f),
    };
    return paidJob(ctx, { jobType: 'chapter-full', config, label: `AI chapter act${f.act}_ch${f.chapter}`, what: 'the AI chapter build' });
  },
};

module.exports = [jobsList, jobsStatus, jobsWatch, jobsCancel, jobsRetry, jobsResume, buildScene, buildQuest, buildChapter];
