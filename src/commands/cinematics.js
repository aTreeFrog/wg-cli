'use strict';

const crypto = require('crypto');
const { CliError, EXIT, usage } = require('../exit');
const { formatAddress } = require('../address');
const { WB, addr, branchDoc, chapterOf } = require('../resolve');
const { PAID_FLAGS, paidJob, quoteJob } = require('../paid');
const BILLING = require('../snapshots/billing.json');
const ART = BILLING.cinematics.prices;

/**
 * Cinematics of NEW worlds (docs/ai-world-builder/CINEMATIC_ASSETS.md §6): fight arenas, enemy acting clips and
 * opening storyboards. A world gets them when it was created while cinematics were on; older worlds keep the classic
 * battle UI (NOT_A_CINEMATIC_WORLD).
 *   arena generate      PAID: a painted arena, or --tier epic (on top of a painted one)
 *   arena show          FREE: status, tier, parts, marks, stale, last error (--stills: plate, depth, 3D thumbnail)
 *   enemy animate       PAID: the acting set (lite 8; --set full adds 6); a shared seed enemy is copied in first (free)
 *   enemy clips         FREE: set, key colour, clips with timing (--stills: base pose and contact sheets)
 *   storyboard generate PAID: 9-17 (the shot plan + 2-4 new shots, charged per shot delivered)
 *   storyboard show     FREE: the numbered opening lines and each shot
 *   cinematics plan     FREE: what a build would make, with the quote and skip reasons
 *   cinematics generate PAID: everything a quest of a new world is missing (how CLI-authored worlds get cinematics)
 */

// --- exact facts, as lib/cinematics/records.js decides them (the CLI cannot require server code) ---------------
const ARENA_PILLARS = ['combat', 'ambush'];
const isText = (v) => typeof v === 'string' && v.trim().length > 0;
function arenaSourceImage(br) {
  const sections = Array.isArray(br && br.sections) ? br.sections : [];
  for (let i = 0; i < sections.length; i++) {
    if (sections[i] && ARENA_PILLARS.includes(sections[i].pillar) && isText(sections[i].sectionImageUrl)) return { image: sections[i].sectionImageUrl, section: i };
  }
  return isText(br && br.locationImageUrl) ? { image: br.locationImageUrl, section: null } : null;
}
function openingImageOf(br) {
  const first = Array.isArray(br && br.sections) && br.sections[0] ? br.sections[0].sectionImageUrl : null;
  if (isText(first)) return first;
  return isText(br && br.locationImageUrl) ? br.locationImageUrl : null;
}
const textHash = (t) => crypto.createHash('sha256').update(String(t ?? '')).digest('hex').slice(0, 16);
const portraitOf = (e) => (isText(e && e.userImageUrl) ? e.userImageUrl : isText(e && e.imageUrl) ? e.imageUrl : null);
function openingLines(text) {
  const { splitLines } = require('../snapshots/gm/directorShape');
  return splitLines(text).map((l) => l.text).filter(Boolean);
}

const kb = (n) => (typeof n === 'number' ? `${Math.round(n / 1024)} KB` : null);

function arenaView(arena, br, { stills }) {
  if (!arena || typeof arena !== 'object') return null;
  const source = arenaSourceImage(br);
  const v = {
    status: arena.status,
    reason: arena.reason || '',
    tier: arena.tier || null,
    rev: arena.rev,
    stale: arena.status === 'ready' && (!source || (arena.source && arena.source.image) !== source.image),
    madeFrom: arena.source ? { section: arena.source.section ?? null } : null,
    parts: arena.status === 'ready' ? {
      plate: arena.plate ? { desktop: kb(arena.plate.bytes), phone: kb(arena.plate.bytesPhone), size: `${arena.plate.w}x${arena.plate.h}` } : null,
      depth: arena.depth ? { bytes: kb(arena.depth.bytes), size: `${arena.depth.w}x${arena.depth.h}` } : null,
      epic: arena.epic ? {
        model: arena.epic.model, phoneSplats: kb(arena.epic.splats && arena.epic.splats['150k'] && arena.epic.splats['150k'].bytes),
        desktopSplats: kb(arena.epic.splats && arena.epic.splats['500k'] && arena.epic.splats['500k'].bytes), scale: arena.epic.scale, foes: (arena.epic.marks && arena.epic.marks.foes || []).length,
      } : null,
    } : null,
    marks: arena.painted ? arena.painted.marks || null : null,
    check: arena.check && arena.check.plate ? arena.check.plate : null,
    ...(arena.regenerating ? { regenerating: arena.regenerating } : {}),
    ...(arena.lastError ? { lastError: arena.lastError } : {}),
    updatedAt: arena.updatedAt || null,
  };
  if (stills && arena.status === 'ready') {
    v.stills = { plate: arena.plate && arena.plate.src, plateFull: arena.plate && arena.plate.srcFull, depth: arena.depth && arena.depth.src, worldThumb: (arena.epic && arena.epic.thumb) || null };
  }
  return v;
}

function actingView(acting, enemy, { stills }) {
  if (!acting || typeof acting !== 'object' || !acting.status) return null;
  const clips = acting.clips && typeof acting.clips === 'object' ? acting.clips : {};
  const v = {
    status: acting.status,
    reason: acting.reason || '',
    set: acting.set || null,
    key: acting.key ? acting.key.color || null : null,
    guard: acting.guard || null,
    heightM: acting.heightM ?? null,
    stale: acting.status === 'ready' && (acting.source && acting.source.image) !== portraitOf(enemy),
    clips: Object.fromEntries(Object.entries(clips).map(([name, c]) => [name, {
      dur: c.dur, in: c.in, hit: c.hit, out: c.out, ...(c.loop ? { loop: true } : {}), desktop: kb(c.bytes768), phone: kb(c.bytes512),
    }])),
    ...(acting.regenerating ? { regenerating: acting.regenerating } : {}),
    ...(acting.lastError ? { lastError: acting.lastError } : {}),
    updatedAt: acting.updatedAt || null,
  };
  if (stills && acting.status === 'ready') {
    v.stills = { base: acting.base && acting.base.src, sheets: Object.fromEntries(Object.entries(clips).map(([n, c]) => [n, c.sheet])) };
  }
  return v;
}

function storyboardView(sb, br) {
  const lines = openingLines(br.defaultOpeningMessage);
  const opening = lines.map((text, i) => ({ line: i + 1, text }));
  if (!sb || typeof sb !== 'object' || !sb.status) return { storyboard: null, opening };
  const stale = sb.status === 'ready' && ((sb.source && sb.source.image) !== openingImageOf(br) || (sb.source && sb.source.text) !== textHash(br.defaultOpeningMessage));
  return {
    opening,
    storyboard: {
      status: sb.status,
      reason: sb.reason || '',
      stale,
      shots: (sb.shots || []).map((s) => ({ line: s.line, framing: s.framing || null, subject: s.subject || null, image: s.image })),
      ...(sb.lastError ? { lastError: sb.lastError } : {}),
      updatedAt: sb.updatedAt || null,
    },
  };
}

const branchScope = (a) => ({ kind: 'branch', mapName: a.mapName, questId: a.questId, sceneNumber: a.sceneNumber, branchIndex: a.branchIndex });
const OFF_WANT = { arenas: 'off', epic: 'off', acting: 'off', storyboards: 'off' };

/** A paid cinematics job: quote (the server plans it) -> NOTHING_TO_GENERATE (exit 0) or confirm -> run. */
async function cinematicsJob(ctx, { campaign, scope, want, label, what, show }) {
  const config = { campaignName: campaign, scope, want };
  let quote;
  try {
    quote = await quoteJob(ctx, 'cinematics-generate', config);
  } catch (e) {
    if (e instanceof CliError && e.code === 'NOT_A_CINEMATIC_WORLD') {
      e.extra.next = ['wg explain cinematics'];
    }
    throw e;
  }
  const plan = quote.breakdown && quote.breakdown.plan;
  if (plan && Array.isArray(plan.steps) && plan.steps.length === 0) {
    ctx.out.diag('info', 'NOTHING_TO_GENERATE', `Nothing to make for ${what}: ${(plan.skipped || []).map((s) => `${s.key} (${s.reason})`).join(', ') || 'everything is ready'}`);
    if (show) ctx.out.next(show);
    return { nothingToGenerate: true, plan };
  }
  const r = await paidJob(ctx, { jobType: 'cinematics-generate', config, label, what });
  if (show) ctx.out.next(show);
  return { ...(plan ? { plan } : {}), ...r };
}

// ---------------------------------------------------------------------------
// arena
// ---------------------------------------------------------------------------

const arenaGenerate = {
  name: 'arena generate',
  summary: `PAID: the branch's fight arena: painted (the scene painting as an empty 3D-lifted arena, ${ART.arenaPainted}) or --tier epic (a walkable World Labs Atlas world, ${ART.arenaEpic} more; desktops play the 3D world, phones the painted arena it is made from). Regenerates when one is ready`,
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'branch-address', required: true }],
  flags: [{ name: 'tier', type: 'string', choices: ['painted', 'epic'], default: 'painted', summary: `painted (${ART.arenaPainted}) | epic (${ART.arenaEpic}, plus ${ART.arenaPainted} when no painted arena is ready)` }, ...PAID_FLAGS],
  examples: ['wg arena generate branch:ember-vale/act1_ch1/Main-1/3#0 --quote', 'wg arena generate branch:ember-vale/act1_ch1/Main-1/6#0 --tier epic'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['branch']);
    const br = await branchDoc(ctx, a);
    if (!arenaSourceImage(br)) throw new CliError(EXIT.USAGE, 'NO_SCENE_IMAGE', `${formatAddress(a)} has no painting to make an arena from`, { next: [`wg image scene ${formatAddress(a)}`] });
    const epic = ctx.flags.tier === 'epic';
    const want = { ...OFF_WANT, arenas: 'painted', epic: epic ? 'branch' : 'off', regenerate: true };
    return { address: formatAddress(a), ...(await cinematicsJob(ctx, { campaign: a.campaign, scope: branchScope(a), want, label: `arena ${formatAddress(a)}`, what: `the ${epic ? 'epic' : 'painted'} arena of ${formatAddress(a)}`, show: `wg arena show ${formatAddress(a)} --stills` })) };
  },
};

const arenaShow = {
  name: 'arena show',
  summary: 'FREE: the branch\'s fight arena: status, tier, parts with sizes, marks, stale, last error (--stills: plate, depth and 3D thumbnail URLs)',
  cost: 'free',
  scope: 'read',
  args: [{ name: 'branch-address', required: true }],
  flags: [{ name: 'stills', type: 'boolean', summary: 'include image URLs to look at' }],
  examples: ['wg arena show branch:ember-vale/act1_ch1/Main-1/3#0 --stills'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['branch']);
    const br = await branchDoc(ctx, a);
    const view = arenaView(br.arena, br, { stills: !!ctx.flags.stills });
    if (!view) {
      ctx.out.next(`wg arena generate ${formatAddress(a)}`);
      return { address: formatAddress(a), arena: null };
    }
    if (view.status === 'failed') ctx.out.diag('warn', 'ARENA_FAILED', view.reason || 'The last generation failed', formatAddress(a));
    if (view.stale) ctx.out.diag('warn', 'ARENA_STALE', 'The scene painting changed since this arena was made: the fight plays the classic style until it is regenerated', formatAddress(a));
    if (view.lastError) ctx.out.diag('warn', 'ARENA_LAST_ERROR', `The last regeneration failed (${view.lastError.reason}); the ready arena is still used`, formatAddress(a));
    if (view.status !== 'ready' || view.stale) ctx.out.next(`wg arena generate ${formatAddress(a)}`);
    else if (view.tier === 'painted') ctx.out.next(`wg arena generate ${formatAddress(a)} --tier epic`);
    return { address: formatAddress(a), arena: view };
  },
};

// ---------------------------------------------------------------------------
// enemy
// ---------------------------------------------------------------------------

async function enemyDoc(ctx, a) {
  const r = await ctx.api().get(`${WB}/get-enemy`, { query: { campaignName: a.campaign, name: a.name } });
  return r.enemy;
}

const enemyAnimate = {
  name: 'enemy animate',
  summary: 'PAID: the enemy\'s acting clips for cinematic fights (lite: idle, hurt, death, 8; --set full adds attack and block, 6). A shared seed enemy is copied into the campaign first (free). Regenerates when ready',
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'enemy-address', required: true }],
  flags: [
    { name: 'set', type: 'string', choices: ['lite', 'full'], default: 'lite', summary: `lite (${ART.actingLite}) | full (${ART.actingLite + ART.actingFull})` },
    { name: 'key', type: 'string', choices: ['auto', 'green', 'magenta'], default: 'auto', summary: 'chroma key colour (auto: the AI picks; magenta for green creatures)' },
    ...PAID_FLAGS,
  ],
  examples: ['wg enemy animate enemy:ember-vale/Ashborn%20Cultist --quote', 'wg enemy animate enemy:ember-vale/goblin --set full --key magenta'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['enemy']);
    const enemy = await enemyDoc(ctx, a);
    if (!portraitOf(enemy)) throw new CliError(EXIT.USAGE, 'NO_PORTRAIT', `${formatAddress(a)} has no portrait to animate`, { next: [`wg portrait ${formatAddress(a)}`] });
    const want = { ...OFF_WANT, acting: ctx.flags.set === 'full' ? 'full' : 'lite', regenerate: true, ...(ctx.flags.key && ctx.flags.key !== 'auto' ? { key: ctx.flags.key } : {}) };
    return { address: formatAddress(a), ...(await cinematicsJob(ctx, { campaign: a.campaign, scope: { kind: 'enemy', name: enemy.name || a.name }, want, label: `animate ${formatAddress(a)}`, what: `the acting set of ${formatAddress(a)}`, show: `wg enemy clips ${formatAddress(a)} --stills` })) };
  },
};

const enemyClips = {
  name: 'enemy clips',
  summary: 'FREE: the enemy\'s acting set: set, key colour, clips with duration and in / hit / out, stale (--stills: base pose and contact sheets)',
  cost: 'free',
  scope: 'read',
  args: [{ name: 'enemy-address', required: true }],
  flags: [{ name: 'stills', type: 'boolean', summary: 'include image URLs to look at' }],
  examples: ['wg enemy clips enemy:ember-vale/Ashborn%20Cultist --stills'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['enemy']);
    const enemy = await enemyDoc(ctx, a);
    const view = actingView(enemy.acting, enemy, { stills: !!ctx.flags.stills });
    if (!view) {
      ctx.out.next(`wg enemy animate ${formatAddress(a)}`);
      return { address: formatAddress(a), acting: null };
    }
    if (view.status === 'failed') ctx.out.diag('warn', 'ACTING_FAILED', view.reason || 'The last generation failed', formatAddress(a));
    if (view.stale) ctx.out.diag('warn', 'ACTING_STALE', 'The portrait changed since these clips were made: the enemy plays as a card until they are regenerated', formatAddress(a));
    if (view.status === 'ready' && view.set === 'lite') ctx.out.next(`wg enemy animate ${formatAddress(a)} --set full`);
    return { address: formatAddress(a), acting: view };
  },
};

// ---------------------------------------------------------------------------
// storyboard
// ---------------------------------------------------------------------------

const storyboardGenerate = {
  name: 'storyboard generate',
  summary: 'PAID: the opening\'s storyboard: 3-5 shots that change as the opening text plays (9-17: the shot plan 1 + 4 per new shot delivered). Any scene\'s branch with at least 3 opening sentences; regenerates when ready',
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'branch-address', required: true }],
  flags: [...PAID_FLAGS],
  examples: ['wg storyboard generate branch:ember-vale/act1_ch1/Main-1/1#0 --quote'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['branch']);
    const br = await branchDoc(ctx, a);
    if (!openingImageOf(br)) throw new CliError(EXIT.USAGE, 'NO_SCENE_IMAGE', `${formatAddress(a)} has no opening painting`, { next: [`wg image scene ${formatAddress(a)}`] });
    if (openingLines(br.defaultOpeningMessage).length < 3) {
      throw new CliError(EXIT.USAGE, 'NO_OPENING_TEXT', `${formatAddress(a)}'s opening (defaultOpeningMessage) needs at least 3 sentences for a storyboard`, { next: [`wg set ${formatAddress(a)} defaultOpeningMessage="…"`] });
    }
    const want = { ...OFF_WANT, storyboards: 'quest', regenerate: true };
    return { address: formatAddress(a), ...(await cinematicsJob(ctx, { campaign: a.campaign, scope: branchScope(a), want, label: `storyboard ${formatAddress(a)}`, what: `the opening storyboard of ${formatAddress(a)}`, show: `wg storyboard show ${formatAddress(a)}` })) };
  },
};

const storyboardShow = {
  name: 'storyboard show',
  summary: 'FREE: the opening\'s numbered lines (as Cinema counts them) and each storyboard shot: its line, framing, subject and image',
  cost: 'free',
  scope: 'read',
  args: [{ name: 'branch-address', required: true }],
  flags: [],
  examples: ['wg storyboard show branch:ember-vale/act1_ch1/Main-1/1#0'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['branch']);
    const br = await branchDoc(ctx, a);
    const view = storyboardView(br.storyboard, br);
    if (!view.storyboard) ctx.out.next(`wg storyboard generate ${formatAddress(a)}`);
    else {
      if (view.storyboard.status === 'failed') ctx.out.diag('warn', 'STORYBOARD_FAILED', view.storyboard.reason || 'The last generation failed', formatAddress(a));
      if (view.storyboard.stale) ctx.out.diag('warn', 'STORYBOARD_STALE', 'The opening text or painting changed since this storyboard was made: the opening plays the one painting until it is regenerated', formatAddress(a));
    }
    ctx.out.human = [
      ...view.opening.map((l) => {
        const shot = view.storyboard && view.storyboard.status === 'ready' ? view.storyboard.shots.find((s) => s.line === l.line) : null;
        return `${String(l.line).padStart(2)}. ${l.text}${shot ? `\n    [shot: ${shot.framing || ''} ${shot.subject || ''}] ${shot.image}` : ''}`;
      }),
    ].join('\n');
    return { address: formatAddress(a), ...view };
  },
};

// ---------------------------------------------------------------------------
// cinematics
// ---------------------------------------------------------------------------

const KIND_FLAGS = [
  { name: 'arenas', type: 'string', choices: ['painted', 'off'], summary: 'fight arenas (default: the campaign\'s)' },
  { name: 'epic', type: 'string', choices: ['finale', 'off'], summary: 'an epic arena for each quest\'s finale fight' },
  { name: 'acting', type: 'string', choices: ['lite', 'full', 'off'], summary: 'enemy acting sets' },
  { name: 'storyboards', type: 'string', choices: ['quest', 'campaign', 'scenes', 'off'], summary: 'opening storyboards (scenes: every scene\'s opening)' },
];
const wantFromFlags = (f) => Object.fromEntries(['arenas', 'epic', 'acting', 'storyboards'].filter((k) => f[k] !== undefined).map((k) => [k, f[k]]));

async function scopeOf(ctx, a) {
  if (a.kind === 'campaign') return { kind: 'campaign' };
  if (a.kind === 'chapter') return { kind: 'chapter', mapName: (await chapterOf(ctx, a)).mapName };
  if (a.kind === 'quest') return { kind: 'quest', mapName: a.mapName, questId: a.questId };
  if (a.kind === 'scene') return { kind: 'scenes', mapName: a.mapName, questId: a.questId, sceneNumbers: [a.sceneNumber] };
  if (a.kind === 'branch') return branchScope(a);
  throw usage(`${formatAddress(a)}: expected a campaign, chapter, quest, scene or branch address`);
}

const cinematicsPlan = {
  name: 'cinematics plan',
  summary: 'FREE: what a build of this world would make (fight arenas, enemy acting, opening storyboards), with the quote and why anything is skipped',
  cost: 'free',
  scope: 'read',
  args: [{ name: 'campaign|chapter|quest-address', required: true }],
  flags: KIND_FLAGS,
  examples: ['wg cinematics plan quest:ember-vale/act1_ch1/Main-1', 'wg cinematics plan ember-vale --acting full'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['campaign', 'chapter', 'quest', 'scene', 'branch']);
    const scope = await scopeOf(ctx, a);
    const quote = await quoteJob(ctx, 'cinematics-generate', { campaignName: a.campaign, scope, want: wantFromFlags(ctx.flags) });
    const plan = (quote.breakdown && quote.breakdown.plan) || { steps: [], skipped: [] };
    ctx.out.cost({ quoted: quote.quoted, range: quote.breakdown ? { min: quote.breakdown.min, max: quote.breakdown.max } : null, balance: quote.balance });
    if (plan.steps.length) ctx.out.next(`wg cinematics generate ${a.kind === 'quest' ? formatAddress(a) : 'quest:<camp>/<map>/<quest>'}`);
    ctx.out.human = [
      `${plan.steps.length} to make, up to ${quote.quoted} credits`,
      ...plan.steps.map((s) => `  ${s.name.padEnd(40)} ${s.min !== undefined ? `${s.min}-${s.max}` : s.cost}${s.enemy ? `  (${s.enemy}${s.copiesSeedEnemy ? ', copied in' : ''})` : ''}${s.questId ? `  ${s.questId}` : ''}`),
      ...(plan.skipped.length ? ['skipped:', ...plan.skipped.map((s) => `  ${s.key}: ${s.reason}`)] : []),
      ...(plan.unavailable ? ['unavailable right now:', ...Object.entries(plan.unavailable).map(([k, why]) => `  ${k}: ${why}`)] : []),
    ].join('\n');
    return { address: formatAddress(a), plan, quote: { max: quote.quoted, min: quote.breakdown ? quote.breakdown.min : null } };
  },
};

const cinematicsGenerate = {
  name: 'cinematics generate',
  summary: 'PAID: make everything a quest of a new world is missing (arenas, acting, storyboards; defaults: the campaign\'s). How CLI-authored worlds get their cinematics',
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'quest-address', required: true }],
  flags: [...KIND_FLAGS, ...PAID_FLAGS],
  examples: ['wg cinematics generate quest:ember-vale/act1_ch1/Main-1 --quote', 'wg cinematics generate quest:ember-vale/act1_ch1/Main-1 --epic off'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['quest']);
    const scope = { kind: 'quest', mapName: a.mapName, questId: a.questId };
    return { address: formatAddress(a), ...(await cinematicsJob(ctx, { campaign: a.campaign, scope, want: wantFromFlags(ctx.flags), label: `cinematics ${formatAddress(a)}`, what: `the cinematics of ${formatAddress(a)}`, show: `wg cinematics plan ${formatAddress(a)}` })) };
  },
};

/** wg explain cinematics */
function cinematicsTopic() {
  const c = BILLING.cinematics || {};
  return {
    what: 'New worlds get cinematic fights and openings: when combat starts the scene painting becomes a 3D arena and attacks play as 2-3.5 s moments (the enemy acting in real video clips); the opening shows 3-5 pictures as its text plays.',
    newWorldsOnly: 'Only worlds created while cinematics are on (campaign.cinematics) make them. Older worlds keep the classic battle UI; nothing is ever backfilled (NOT_A_CINEMATIC_WORLD).',
    whoPays: 'The creator, at build time, in the build quote (each step billed and refunded on failure). Players pay nothing; nothing is ever made mid-fight.',
    tiers: {
      painted: `every fight: the scene painting edited into an empty arena and lifted by its depth map (${c.prices ? c.prices.arenaPainted : 3} credits)`,
      epic: `each quest's finale fight (or --tier epic): a walkable World Labs Atlas world from the same plate (${c.prices ? c.prices.arenaEpic : 150} more). Desktops play the 3D world; phones play the painted arena it is made from, with the boss wake`,
      card: 'no arena, a slow device or anything failing: today\'s painting with lighter effects (free)',
    },
    acting: `per enemy, made once and reused: lite = idle, hurt, death (${c.prices ? c.prices.actingLite : 9}); full adds attack and block (${c.prices ? c.prices.actingFull : 5} more)`,
    storyboards: `per opening with at least 3 sentences: a shot plan (${c.prices ? c.prices.storyboardPlan : 1}) + ${c.prices ? c.prices.storyboardShot : 2} per new shot delivered (2-4 new shots; shot 1 is the scene's own painting)`,
    builds: 'wg build quest|chapter|scene make them automatically after the build (--cinematics off, --acting full, --epic off change that). CLI-authored worlds: wg cinematics generate <quest>.',
    fallbacks: 'A missing, failed or stale asset never blocks play: the fight plays one tier down (epic -> painted -> card), an enemy without clips plays as a card, an opening without a storyboard plays its one painting. Failed steps are refunded (wg jobs retry <job> <step>).',
    fightPictures: `per combat branch: its foes lunging at the viewer, posted to the chat when its quick fight starts (${c.prices && c.prices.fightPicture ? c.prices.fightPicture : 2} credits; wg explain fightpics, wg fightpics <address>)`,
    commands: ['wg cinematics plan <campaign|chapter|quest>', 'wg cinematics generate <quest>', 'wg arena generate|show <branch>', 'wg enemy animate|clips <enemy>', 'wg storyboard generate|show <branch>'],
  };
}

module.exports = [arenaGenerate, arenaShow, enemyAnimate, enemyClips, storyboardGenerate, storyboardShow, cinematicsPlan, cinematicsGenerate];
module.exports.cinematicsTopic = cinematicsTopic;
module.exports.arenaView = arenaView;
module.exports.actingView = actingView;
module.exports.storyboardView = storyboardView;
