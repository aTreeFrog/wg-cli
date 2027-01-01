'use strict';

const { CliError, EXIT, usage } = require('../exit');
const { formatAddress } = require('../address');
const { WB, addr, imageTarget, branchDoc, sceneDoc } = require('../resolve');
const { PAID_FLAGS, quoteRoute, confirmSpend, reportBalance, paidJob } = require('../paid');
const { submitBatch } = require('./author');
const { movieAfterRepaint } = require('./movie');
const { PAID_TIMEOUT_MS } = require('../http');
const { MONEY_CODES, plainCommand } = require('../budget');
const { plural, shellQuote } = require('../util');
const BILLING = require('../snapshots/billing.json');

/**
 * Paid media (paid.js: inside what this sign-in may use a command just runs). The server keeps the house style
 * (lib/author/sceneImage.js, quest_building/lib/image_prompts.js): you write the text the image is painted from, never
 * the prompt.
 */

/**
 * A paid request the server answers only when the work is done. It gets minutes, not the usual minute; if no
 * answer comes, the error says where to look, so nobody pays for the same piece twice.
 */
async function paidPost(ctx, path, body, lookHere) {
  try {
    return await ctx.api().post(path, body, { timeoutMs: PAID_TIMEOUT_MS });
  } catch (e) {
    if (e instanceof CliError && e.code === 'NO_ANSWER' && lookHere) e.extra.next = [lookHere];
    throw e;
  }
}

// ---------------------------------------------------------------------------
// images
// ---------------------------------------------------------------------------

/**
 * A picture that was made and paid for, but could not be put in (the scene kept changing under it): what it cost, and the
 * free command that puts it in. The same command again would pay for another one. Where somebody else's picture is in the
 * place by now, look at that first.
 */
function notPlaced(ctx, e, { address, field, quote }) {
  const { imageUrl, cost, creditsRemaining } = e.extra.data;
  ctx.out.cost({ charged: cost ? cost.credits : quote.isAdmin ? 0 : quote.quoted, ...(typeof creditsRemaining === 'number' ? { balanceAfter: creditsRemaining } : {}) });
  const taken = e.code === 'IMAGE_EXISTS';
  const look = `wg get ${address} --field ${field}`;
  const put = `wg set ${address} ${shellQuote(`${field}=${imageUrl}`)}`;
  return new CliError(EXIT.PAID_NOT_PLACED, 'IMAGE_NOT_PLACED', taken
    ? `The picture for ${address} was made and paid for, but another one is there by now. The second command puts yours in its place (free).`
    : `The picture for ${address} was made and paid for, but could not be put in: the scene kept changing. The next command puts it in (free).`, {
    data: { address, field, imageUrl, taken }, next: taken ? [look, put] : [put],
  });
}

const imageScene = {
  name: 'image scene',
  summary: 'Paint the scene image of a branch (or a section image, or with --first the scene\'s first picture) that has none yet (PAID)',
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'branch-or-section-address', required: true }],
  flags: [
    { name: 'first', type: 'boolean', summary: 'the scene\'s first picture (firstPicture): what the players see first, its first words under it' },
    { name: 'about', type: 'string', summary: 'with --first: what to see in it, in a sentence' },
    ...PAID_FLAGS,
  ],
  examples: ['wg image scene branch:ember-vale/act1_ch1/Main-1/1#0', 'wg image scene branch:ember-vale/act1_ch1/Main-1/1#0 --first --about "the harbour at dawn from the deck" --quote'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['branch', 'section']);
    // Never quote a painting of something that is not there (the human would approve spending on nothing).
    const br = await branchDoc(ctx, a);
    if (a.kind === 'section' && !(Array.isArray(br.sections) && br.sections[a.sectionIndex])) {
      throw new CliError(EXIT.NOT_FOUND, 'NOT_FOUND', `Section not found: ${formatAddress(a)} (this branch has ${(br.sections || []).length} section(s), numbered from 0)`, { data: { address: formatAddress(a) } });
    }
    const first = !!ctx.flags.first;
    if (first && a.kind !== 'branch') throw usage('--first is for a branch: a scene has one first picture', { next: ['wg help image scene'] });
    if (ctx.flags.about && !first) throw usage('--about goes with --first', { next: ['wg help image scene'] });
    const field = a.kind === 'section' ? 'sectionImageUrl' : first ? 'firstPicture' : 'locationImageUrl';
    const existing = a.kind === 'section' ? br.sections[a.sectionIndex].sectionImageUrl : br[field];
    if (existing && first) {
      throw new CliError(EXIT.CONFLICT, 'IMAGE_EXISTS', `${formatAddress(a)} already has a first picture; nothing was quoted or spent.`, {
        data: { address: formatAddress(a), imageUrl: existing },
        next: [`wg set ${formatAddress(a)} firstPicture=<the address of another picture of this world>`, `wg set ${formatAddress(a)} firstPicture=`],
      });
    }
    if (existing) {
      throw new CliError(EXIT.CONFLICT, 'IMAGE_EXISTS', `${formatAddress(a)} already has an image; nothing was quoted or spent.`, {
        data: { address: formatAddress(a), imageUrl: existing },
        next: [`wg image regen ${formatAddress(a)} --modify "<what to change>"`, `wg image versions ${formatAddress(a)}`],
      });
    }
    const quote = await quoteRoute(ctx, 'author/scene-image');
    if (!confirmSpend(ctx, quote, { what: `the image for ${formatAddress(a)}` })) return { address: formatAddress(a), quote: quote.quoted, spent: false };
    let r;
    try {
      r = await paidPost(ctx, `${WB}/author/scene-image`, {
        campaignName: a.campaign, mapName: a.mapName, questId: a.questId, sceneNumber: a.sceneNumber, branchIndex: a.branchIndex,
        ...(a.kind === 'section' ? { sectionIndex: a.sectionIndex } : {}),
        ...(first ? { first: true, ...(ctx.flags.about ? { about: ctx.flags.about } : {}) } : {}),
      }, `wg get ${formatAddress(a)} --field ${field}`);
    } catch (e) {
      const made = e instanceof CliError && e.extra.data && e.extra.data.imageUrl;
      if (made) throw notPlaced(ctx, e, { address: formatAddress(a), field, quote });
      if (e instanceof CliError && e.code === 'IMAGE_EXISTS' && !first) {
        e.extra.next = [`wg image regen ${formatAddress(a)} --modify "<what to change>"`, `wg image versions ${formatAddress(a)}`];
      }
      throw e;
    }
    ctx.out.cost({ charged: r.cost ? r.cost.credits : quote.quoted, balanceAfter: r.creditsRemaining });
    ctx.out.next(`wg get ${formatAddress(a)} --field ${field}`);
    return { address: formatAddress(a), imageUrl: r.imageUrl, path: r.path, sceneId: r.sceneId, imageProvider: r.imageProvider };
  },
};

const REGEN_FLAGS = [
  { name: 'modify', type: 'string', summary: 'what to change in the current image' },
  { name: 'surprise', type: 'boolean', summary: 'a fresh variation of the same subject' },
  { name: 'fresh', type: 'string', summary: 'paint from this new description instead' },
];

function regenConfig(ctx, a, t) {
  const f = ctx.flags;
  const modes = [f.modify !== undefined, !!f.surprise, f.fresh !== undefined].filter(Boolean).length;
  if (modes > 1) throw usage('Use one of --modify, --surprise, --fresh');
  return {
    campaignName: a.campaign,
    imageType: t.imageType,
    entityId: t.entityId,
    ...(t.path ? { path: t.path } : {}),
    ...(t.extraRef ? { extraRef: t.extraRef } : {}),
    entityName: t.entityName,
    ...(f.modify !== undefined ? { modificationText: f.modify } : {}),
    ...(f.fresh !== undefined ? { isFresh: true, modificationText: f.fresh } : {}),
    ...(f.surprise ? { surpriseMe: true } : {}),
  };
}

const CARD_FLAG = { name: 'card', type: 'boolean', summary: 'of a quest: its upright cover (cardImageUrl), which the card of a saved game shows on the play page, instead of its wide picture' };

const imageRegen = {
  name: 'image regen',
  summary: 'New version of an image (PAID): branch, section, npc, enemy, quest (its wide picture; --card: its upright cover), chapter (map), location, poi. Old versions are kept',
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'address', required: true }],
  flags: [...REGEN_FLAGS, CARD_FLAG, ...PAID_FLAGS],
  examples: [
    'wg image regen branch:ember-vale/act1_ch1/Main-1/1#0 --modify "dusk light, the bell tower in the background"',
    'wg image regen npc:ember-vale/Mayor%20Hollis --surprise',
    'wg image regen quest:ember-vale/act1_ch1/Main-1 --card --quote',
  ],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0]);
    const card = !!ctx.flags.card;
    const t = await imageTarget(ctx, a, { card });
    const config = regenConfig(ctx, a, t);
    const r = await paidJob(ctx, { jobType: 'image-regenerate', config, label: `image ${formatAddress(a)}`, what: `${card ? 'the upright cover' : 'a new image'} for ${formatAddress(a)}` });
    if (r.job && r.job.status === 'completed') {
      await movieAfterRepaint(ctx, a);
      ctx.out.next(`wg image versions ${formatAddress(a)}${card ? ' --card' : ''}`);
    }
    return { address: formatAddress(a), imageType: t.imageType, ...r };
  },
};

const portrait = {
  name: 'portrait',
  summary: 'Paint (or repaint) an NPC or enemy portrait (PAID). wg portrait pool … makes player-character portraits',
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'npc-or-enemy-address', required: true }],
  flags: [...REGEN_FLAGS, ...PAID_FLAGS],
  examples: ['wg portrait npc:ember-vale/Mayor%20Hollis'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['npc', 'enemy']);
    const t = await imageTarget(ctx, a);
    const r = await paidJob(ctx, { jobType: 'image-regenerate', config: regenConfig(ctx, a, t), label: `portrait ${formatAddress(a)}`, what: `the portrait of ${a.name}` });
    return { address: formatAddress(a), imageType: t.imageType, ...r };
  },
};

const portraitPool = {
  name: 'portrait pool',
  summary: 'Player-character portraits for the campaign\'s character creation (PAID per portrait)',
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'campaign', required: true }],
  flags: [
    { name: 'class', type: 'string' }, { name: 'race', type: 'string' }, { name: 'gender', type: 'string' },
    { name: 'count', type: 'number', default: 1, summary: '1-5' }, { name: 'prompt', type: 'string', summary: 'extra look (moderated)' },
    ...PAID_FLAGS,
  ],
  examples: ['wg portrait pool ember-vale --class Wizard --race Elf --gender female --count 2'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['campaign']);
    const f = ctx.flags;
    if (!f.class || !f.race || !f.gender) throw usage('wg portrait pool needs --class, --race and --gender (see wg themes)');
    const count = Math.max(1, Math.min(5, Math.floor(f.count)));
    const quote = await quoteRoute(ctx, 'portrait-generate:each', count);
    if (!confirmSpend(ctx, quote, { what: plural(count, 'portrait') })) return { quote: quote.quoted, spent: false };
    const r = await paidPost(ctx, `${WB}/portrait-generate`, {
      campaignName: a.campaign, targets: [{ class: f.class, race: f.race, gender: f.gender, count, ...(f.prompt ? { additionalPrompt: f.prompt } : {}) }],
    }, null);
    ctx.out.cost({ charged: (r.generated || []).length * (quote.quoted / count), refunded: (r.failed || []).length * (quote.quoted / count) });
    await reportBalance(ctx);
    return r;
  },
};

const imageVersions = {
  name: 'image versions',
  summary: 'Every version of an image (free); wg image use <versionId> switches the active one',
  cost: 'free',
  scope: 'read',
  args: [{ name: 'address', required: true }],
  flags: [CARD_FLAG],
  examples: ['wg image versions branch:ember-vale/act1_ch1/Main-1/1#0', 'wg image versions quest:ember-vale/act1_ch1/Main-1 --card'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0]);
    const t = await imageTarget(ctx, a, { card: !!ctx.flags.card });
    const r = await ctx.api().get(`${WB}/image-versions`, { query: { entityId: t.entityId, imageType: t.imageType, path: t.path } });
    const versions = r.versions || [];
    const inactive = versions.find((v) => !v.isActive);
    if (inactive) ctx.out.next(`wg image use ${inactive._id}`);
    return { address: formatAddress(a), imageType: t.imageType, ...r };
  },
};

const imageUse = {
  name: 'image use',
  summary: 'Make an image version the active one (free)',
  cost: 'free',
  scope: 'edit',
  args: [{ name: 'imageVersionId', required: true }],
  examples: ['wg image use 65f0c2…'],
  async run(ctx) {
    return ctx.api().post(`${WB}/image-set-active`, { imageVersionId: ctx.args[0] });
  },
};

const cutout = {
  name: 'cutout',
  summary: 'Transparent cut-out of an image version (free: local background removal)',
  cost: 'free',
  scope: 'edit',
  args: [{ name: 'imageVersionId-or-address', required: true }],
  flags: [{ name: 'force', type: 'boolean', summary: 'redo it even if one exists' }],
  examples: ['wg cutout enemy:ember-vale/Ashborn%20Cultist', 'wg cutout 65f0c2…'],
  async run(ctx) {
    let versionId = ctx.args[0];
    if (!/^[0-9a-f]{24}$/i.test(versionId)) {
      const a = addr(ctx, versionId);
      const t = await imageTarget(ctx, a);
      const r = await ctx.api().get(`${WB}/image-versions`, { query: { entityId: t.entityId, imageType: t.imageType, path: t.path } });
      const active = (r.versions || []).find((v) => v.isActive) || (r.versions || []).slice(-1)[0];
      if (!active) throw new CliError(EXIT.NOT_FOUND, 'NOT_FOUND', `${formatAddress(a)} has no image versions yet`, { next: [`wg image regen ${formatAddress(a)}`] });
      versionId = active._id;
    }
    ctx.out.cost({ credits: 0, free: true });
    return ctx.api().post(`${WB}/remove-background`, { imageVersionId: versionId, ...(ctx.flags.force ? { force: true } : {}) });
  },
};

// ---------------------------------------------------------------------------
// campaign art
// ---------------------------------------------------------------------------

const cover = {
  name: 'cover',
  summary: 'Campaign cover art (PAID). --modify "…" makes a changed version instead',
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'campaign', required: true }],
  flags: [{ name: 'modify', type: 'string', summary: 'what to change (campaign-images cover version)' }, ...PAID_FLAGS],
  examples: ['wg cover ember-vale'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['campaign']);
    const modify = ctx.flags.modify;
    const quote = await quoteRoute(ctx, modify ? 'campaign-images:cover' : 'generate-campaign-cover');
    if (!confirmSpend(ctx, quote, { what: 'the campaign cover' })) return { quote: quote.quoted, spent: false };
    const look = `wg get campaign:${a.campaign} --field coverImageUrl`;
    const r = modify
      ? await paidPost(ctx, `${WB}/campaign-images`, { campaignName: a.campaign, imageType: 'cover', modifyPrompt: modify }, look)
      : await paidPost(ctx, `${WB}/generate-campaign-cover`, { campaignName: a.campaign }, look);
    ctx.out.cost({ charged: quote.quoted });
    await reportBalance(ctx);
    return { campaign: a.campaign, coverImageUrl: r.coverImageUrl || r.imageUrl, ...(r._id ? { imageId: r._id } : {}) };
  },
};

const map = {
  name: 'map',
  summary: 'Campaign world map (PAID). --prompt describes the land',
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'campaign', required: true }],
  flags: [{ name: 'prompt', type: 'string', summary: 'what the map shows (required)' }, ...PAID_FLAGS],
  examples: ['wg map ember-vale --prompt "A river valley ringed by volcanoes, three villages, an old dragon road"'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['campaign']);
    if (!ctx.flags.prompt) throw usage('wg map needs --prompt "what the map shows"');
    const quote = await quoteRoute(ctx, 'campaign-images:map');
    if (!confirmSpend(ctx, quote, { what: 'the campaign map' })) return { quote: quote.quoted, spent: false };
    const r = await paidPost(ctx, `${WB}/campaign-images`, { campaignName: a.campaign, imageType: 'map', modifyPrompt: ctx.flags.prompt }, `wg get campaign:${a.campaign} --field imageUrl`);
    ctx.out.cost({ charged: quote.quoted });
    await reportBalance(ctx);
    return { campaign: a.campaign, mapImageUrl: r.imageUrl, imageId: r._id };
  },
};

// ---------------------------------------------------------------------------
// video, 3D, music, scroller, sfx
// ---------------------------------------------------------------------------

const video = {
  name: 'video',
  summary: 'Animate an image into a short video (PAID): branch, section, npc, enemy, quest …',
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'address', required: true }],
  flags: [{ name: 'prompt', type: 'string', summary: 'what moves (moderated)' }, ...PAID_FLAGS],
  examples: ['wg video branch:ember-vale/act1_ch1/Main-1/1#0 --prompt "embers drift, the crowd sways"'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0]);
    const t = await imageTarget(ctx, a);
    if (!t.imageUrl) throw usage(`${formatAddress(a)} has no image yet: paint one first`, { next: [a.kind === 'branch' || a.kind === 'section' ? `wg image scene ${formatAddress(a)}` : `wg image regen ${formatAddress(a)}`] });
    const config = {
      campaignName: a.campaign, imageType: t.imageType, entityId: t.entityId, ...(t.path ? { path: t.path } : {}),
      ...(t.extraRef ? { extraRef: t.extraRef } : {}), entityName: t.entityName, sourceImageUrl: t.imageUrl,
      ...(ctx.flags.prompt ? { videoPrompt: ctx.flags.prompt } : {}),
    };
    const r = await paidJob(ctx, { jobType: 'image-video-generate', config, label: `video ${formatAddress(a)}`, what: `a video of ${formatAddress(a)}` });
    return { address: formatAddress(a), ...r };
  },
};

const world = {
  name: 'world',
  summary: 'Walkable 3D world (World Labs Atlas) on a section of a branch, from its painting (PAID; refused with "coming soon" until the server has the 3D world service). A game never starts inside a place: on the campaign\'s opening scene the world goes on a later section, and a branch with only its opening section painted is refused (OPENING_SECTION, refunded)',
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'branch-address', required: true }],
  flags: [
    { name: 'views', type: 'number', summary: 'paint up to 1-6 more views of the place first (other camera spots, each AI-checked) so the world can be walked further; the quote reserves them all, only the views in the world are charged (none kept: the one-painting world)' },
    ...PAID_FLAGS,
  ],
  examples: ['wg world branch:ember-vale/act1_ch1/Main-1/1#0', 'wg world branch:ember-vale/act1_ch1/Main-1/1#0 --views 4 --quote'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['branch']);
    const views = ctx.flags.views;
    if (views !== undefined && !(Number.isInteger(views) && views >= 0 && views <= 6)) throw usage('--views must be a whole number from 0 to 6');
    const br = await branchDoc(ctx, a);
    if (!br.locationImageUrl) throw usage(`${formatAddress(a)} has no scene image yet`, { next: [`wg image scene ${formatAddress(a)}`] });
    const config = { campaignName: a.campaign, sceneId: br.sceneId, branchIndex: a.branchIndex, imageUrl: br.locationImageUrl, locationName: br.locationName || '', ...(views ? { walkViews: views } : {}) };
    const r = await paidJob(ctx, { jobType: 'world-3d-generate', config, label: `3D world ${formatAddress(a)}`, what: `the 3D world of ${formatAddress(a)}` });
    return { address: formatAddress(a), ...r };
  },
};

const scroller = {
  name: 'scroller',
  summary: 'Dungeon Scroller mini-game level for a branch (PAID)',
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'branch-address', required: true }],
  flags: [...PAID_FLAGS],
  examples: ['wg scroller branch:ember-vale/act1_ch1/Main-1/1#0'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['branch']);
    const br = await branchDoc(ctx, a);
    const config = { campaignName: a.campaign, sceneId: br.sceneId, branchIndex: a.branchIndex };
    const r = await paidJob(ctx, { jobType: 'scroller-generate', config, label: `scroller ${formatAddress(a)}`, what: `a scroller level for ${formatAddress(a)}` });
    return { address: formatAddress(a), ...r };
  },
};

// Music. The server keeps every generated track to the house rules (lib/saga/steps/generateMusic.js): scene music is
// chill with no drums or percussion at all, only dance and fight tracks get a beat, and no track has a harp or a
// "fantasy keyboard" sound (synths, celesta, music box, glockenspiel, chimes, bells). A branch has a scene track
// (backgroundAudio) and a fight track (combatBackgroundAudio); there is no section music.
const MUSIC_RULES = 'Scene music is chill with no drums and no harp (the server enforces it); only dance and fight tracks get a beat, and no track has a harp or synth / keyboard / bell sounds. Describe the melody, instruments, mood and setting.';
const MUSIC_KINDS = ['scene', 'dance', 'fight'];
const KIND_VARIANT = { scene: 'exploration', dance: 'dance', fight: 'battle' };
const VARIANT_KIND = { exploration: 'scene', dance: 'dance', battle: 'fight' };
const SLOT = { scene: 'backgroundAudio', fight: 'combatBackgroundAudio' };

/** The campaign's generated tracks (list-music; stock files have no id and are left out). */
async function generatedTracks(ctx, campaign, { variant, library = false } = {}) {
  const r = await ctx.api().get(`${WB}/list-music`, { query: { campaignName: campaign, variant } });
  return (r.music || [])
    .filter((m) => m.isGenerated && m.campaignMusicId && (library || !m.isGlobalLibrary))
    .map((m) => ({
      id: m.campaignMusicId,
      title: m.displayName,
      kind: VARIANT_KIND[m.variant] || 'scene',
      variant: m.variant || 'exploration',
      pairedTrackId: m.pairedTrackId || null,
      url: m.url,
      ...(m.isGlobalLibrary ? { library: true } : {}),
    }));
}

/** The ready-made songs or sounds every world may use (list-music?library=1). A server older than 0.1.7 answers without `library`. */
async function readyMade(ctx, query) {
  const r = await ctx.api().get(`${WB}/list-music`, { query: { library: '1', ...query } });
  if (!Array.isArray(r.library)) throw new CliError(EXIT.INTERNAL, 'LIBRARY_UNSUPPORTED', 'This server is older than the CLI: it has no library of ready-made songs and sounds yet');
  return r.library;
}

/** The branches an address sets: [{ index, doc }] (the branch, or every branch of the scene). */
async function targetBranches(ctx, a) {
  if (a.kind === 'branch') return [{ index: a.branchIndex, doc: await branchDoc(ctx, a) }];
  return (await sceneDoc(ctx, a)).branches.map((doc, index) => ({ index, doc }));
}

/**
 * Set fields ({ backgroundAudio, combatBackgroundAudio }) on the branch, or on every branch of the scene (free batch).
 * `branches`: the branch indexes, when the caller has them already.
 */
async function attachMusic(ctx, a, fields, note, branches) {
  if (!branches) branches = a.kind === 'branch' ? [a.branchIndex] : (await sceneDoc(ctx, a)).branches.map((_, i) => i);
  const ops = branches.map((b) => ({
    op: 'branch.update',
    target: { mapName: a.mapName, questId: a.questId, sceneNumber: a.sceneNumber, branchIndex: b },
    data: fields,
  }));
  const attached = await submitBatch(ctx, { campaign: a.campaign, ops, note });
  return { batchId: attached.batchId, branches: branches.length, fields: Object.keys(fields) };
}

/**
 * One music file however its address is written: trimmed, percent-decoded, case and query left out. The same exact
 * rule as lib/audio/sceneMusic.js trackKey (the game plays its default scene track when the scene track is the fight
 * track, and wg validate warns SCENE_MUSIC_IS_FIGHT_MUSIC).
 */
function trackKey(url) {
  if (typeof url !== 'string') return '';
  let s = url.trim();
  if (!s) return '';
  try { s = decodeURI(s); } catch { /* not percent-encoded as a URI: compare it as it is */ }
  return s.split(/[?#]/)[0].toLowerCase();
}
const sameTrack = (x, y) => !!trackKey(x) && trackKey(x) === trackKey(y);

/** The status of a music job that may still finish (stopped waiting, --no-wait, paused), from a job error; else null. */
function jobNotDone(e) {
  const job = e instanceof CliError && e.extra && e.extra.data && e.extra.data.job;
  return job && job.status !== 'completed' && job.status !== 'failed' ? job.status : null;
}

/**
 * The music job is not done, so nothing is set on the branch: only wg music sets its tracks (wg jobs watch only follows
 * the job). The same command again goes on with the job it started (the local ledger: nothing is paid twice), also with one
 * that paused for credits, waits for it and sets the tracks. A job a restart paused is resumed first.
 */
function notAttachedYet(ctx, a, status, error = null) {
  if (ctx.flags['no-attach']) return;
  const drop = ['no-wait', 'new'];
  const again = ctx.money && ctx.money.here ? plainCommand(ctx, [], { drop }) : ctx.rerun([], { drop });
  const paused = status === 'paused';
  const forCredits = paused && !!error && MONEY_CODES.includes(error.code);
  const when = forCredits ? 'Once there are credits for it, run' : paused ? 'Once the job is resumed, run' : 'Run';
  ctx.out.diag('warn', 'MUSIC_NOT_ATTACHED_YET', `Nothing is set on ${formatAddress(a)} yet: the music job is not done, and only wg music sets its tracks. ${when} the same wg music command again: it goes on with this job, pays nothing twice, and sets the tracks.`);
  if (forCredits) { Object.assign(error.extra, { again, next: ['wg credits', again] }); return; }
  // the error's own next steps (wg jobs resume …) are added after this: put them here, so the order holds
  const errorNext = (error && error.extra && error.extra.next) || [];
  const rest = [...ctx.out.e.next, ...errorNext.filter((n) => !ctx.out.e.next.includes(n))].filter((n) => n !== again);
  ctx.out.e.next = paused ? [...rest, again] : [again, ...rest];
}

/** The variant of a track the server made (list-music), or null when it cannot be told. */
async function madeVariant(ctx, campaign, campaignMusicId) {
  try {
    const t = (await generatedTracks(ctx, campaign)).find((x) => x.id === campaignMusicId);
    return t ? t.variant : null;
  } catch {
    return null;
  }
}

/**
 * The fight track of a pair. A server before 2026-12-04 dropped it from the job result (its BuildJob result schema
 * had no `battle`): then it is the battle track whose pairedTrackId is the scene track.
 */
async function pairedFightUrl(ctx, campaign, result) {
  if (result.battle && result.battle.audioUrl) return result.battle.audioUrl;
  const sceneId = (result.exploration && result.exploration.campaignMusicId) || result.campaignMusicId;
  if (!sceneId) return null;
  try {
    const fights = await generatedTracks(ctx, campaign, { variant: 'battle' });
    const m = fights.find((x) => x.pairedTrackId === sceneId);
    return m ? m.url : null;
  } catch {
    return null;
  }
}

const music = {
  name: 'music',
  summary: `Generate a music track (PAID) and set it on a branch (or every branch of a scene): --kind scene (default) or dance sets the scene track, fight the fight track, --pair makes both. ${MUSIC_RULES}`,
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'scene-or-branch-address', required: true }],
  flags: [
    { name: 'prompt', type: 'string', summary: 'the music: melody, instruments, mood and setting (required). Scene music never gets drums or a harp' },
    { name: 'kind', type: 'string', default: 'scene', choices: MUSIC_KINDS, summary: 'scene (chill, no drums: the scene track), dance (a light, steady beat: the scene track) or fight (drums allowed: the fight track)' },
    { name: 'title', type: 'string', summary: 'the track\'s title (a pair: the fight track gets "<title> (Fight)")' },
    { name: 'pair', type: 'boolean', summary: 'a scene track + a fight track, both attached (costs two tracks)' },
    { name: 'no-attach', type: 'boolean', summary: 'only generate; set nothing on the branch (wg music use attaches it later)' },
    ...PAID_FLAGS,
  ],
  examples: [
    'wg music scene:ember-vale/act1_ch1/Main-1/1 --prompt "a slow acoustic guitar and a lonely harmonica by a desert campfire at dusk"',
    'wg music branch:ember-vale/act1_ch1/Main-1/1#0 --kind dance --prompt "a playful fiddle and accordion reel on a harbor dock"',
    'wg music scene:ember-vale/act1_ch1/Main-1/1 --pair --title "Salt Road" --prompt "a lone concertina on a ship at night, low cello"',
  ],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['scene', 'branch']);
    if (!ctx.flags.prompt) throw usage('wg music needs --prompt "…" (melody, instruments, mood and setting)');
    const kind = ctx.flags.kind || 'scene';
    const pair = !!ctx.flags.pair;
    if (pair && kind !== 'scene') throw usage('--pair makes a scene track and a fight track together: leave out --kind (or make the dance track on its own)');
    const config = {
      campaignName: a.campaign, musicPrompt: ctx.flags.prompt, generatePair: pair,
      // musicKind picks the rules on this server; `variant` is sent only for a fight track (every server knows
      // "battle"), so an older server makes a dance request as a calm scene track instead of failing it (and says so
      // below: MUSIC_KIND_UNSUPPORTED). A scene track sends neither (the server's default): the same request as before
      // --kind existed, so a rerun matches the job an older CLI started (the ledger key is the whole config).
      ...(pair || kind === 'scene' ? {} : { musicKind: kind, ...(kind === 'fight' ? { variant: KIND_VARIANT.fight } : {}) }),
      ...(ctx.flags.title ? { musicTitle: ctx.flags.title } : {}),
    };
    let r;
    try {
      r = await paidJob(ctx, { jobType: 'music-generate', config, label: `music ${formatAddress(a)}`, what: pair ? 'a scene track and a fight track' : `a ${kind} track` });
    } catch (e) {
      const status = jobNotDone(e); // stopped waiting, or paused: the job may still finish
      if (status) notAttachedYet(ctx, a, status, e);
      throw e;
    }
    if (r.status === 'running') notAttachedYet(ctx, a, 'running'); // --no-wait
    const result = r.job && r.job.result;
    if (!result || !result.audioUrl) return { address: formatAddress(a), ...r };

    const tracks = {};
    if (pair) {
      tracks.scene = (result.exploration && result.exploration.audioUrl) || result.audioUrl;
      tracks.fight = await pairedFightUrl(ctx, a.campaign, result);
    } else {
      tracks[kind === 'fight' ? 'fight' : 'scene'] = result.audioUrl;
    }
    const missingFight = pair && !tracks.fight;
    const out = { address: formatAddress(a), kind: pair ? 'pair' : kind, tracks, ...r };
    if (!ctx.flags['no-attach']) {
      // Attach (free): the scene track on backgroundAudio, the fight track on combatBackgroundAudio.
      const fields = {};
      if (tracks.scene) fields[SLOT.scene] = tracks.scene;
      if (tracks.fight) fields[SLOT.fight] = tracks.fight;
      const cost = ctx.out.e.cost;
      out.attached = await attachMusic(ctx, a, fields, 'wg music: attach track');
      ctx.out.e.cost = cost; // the job's cost, not the free attach
      ctx.out.e.next = [];
    }
    if (!pair && kind === 'dance' && result.campaignMusicId) {
      // A server older than --kind dance makes a calm scene track (no beat) and charges it: say so
      const made = await madeVariant(ctx, a.campaign, result.campaignMusicId);
      if (made && made !== KIND_VARIANT.dance) {
        ctx.out.diag('warn', 'MUSIC_KIND_UNSUPPORTED', `The server made a calm scene track (variant ${made}), not a dance track: it is older than this CLI and does not know --kind dance yet. The track was charged${ctx.flags['no-attach'] ? '' : ' and set as the scene track'}. Once the server is updated, make the dance track again with --new.`);
      }
    }
    if (missingFight) {
      ctx.out.diag('warn', 'MUSIC_FIGHT_TRACK_MISSING', `The pair's fight track was paid for but is not in the job result, and it was not found in the campaign's tracks; only the scene track${ctx.flags['no-attach'] ? ' is known' : ' was attached'}. List the campaign's tracks and attach the fight track with wg music use.`);
      ctx.out.next(`wg music list ${a.campaign} --kind fight`);
      ctx.out.next(`wg music use <fight-track-id> ${formatAddress(a)} --fight`);
    }
    return out;
  },
};

const musicList = {
  name: 'music list',
  summary: 'The campaign\'s generated music tracks (free): id, title, kind (scene, dance, fight), the paired track and the url. wg music use attaches one',
  cost: 'free',
  scope: 'read',
  args: [{ name: 'campaign', required: true }],
  flags: [
    { name: 'kind', type: 'string', choices: MUSIC_KINDS, summary: 'only scene, dance or fight tracks' },
    { name: 'library', type: 'boolean', summary: 'also the shared library\'s generated tracks (marked library: true)' },
  ],
  examples: ['wg music list ember-vale', 'wg music list ember-vale --kind fight'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['campaign']);
    const kind = ctx.flags.kind;
    const tracks = await generatedTracks(ctx, a.campaign, { variant: kind ? KIND_VARIANT[kind] : undefined, library: !!ctx.flags.library });
    ctx.out.cost({ credits: 0, free: true });
    return { campaign: a.campaign, ...(kind ? { kind } : {}), count: tracks.length, tracks };
  },
};

const musicLibrary = {
  name: 'music library',
  summary: 'Ready-made songs any world may use for nothing: id, title, kind (scene, dance, fight), seconds, what it sounds like, and the url (open it to listen). Any song may go anywhere. wg music use <id> <scene> puts one on a scene, free',
  cost: 'free',
  scope: 'read',
  args: [],
  flags: [
    { name: 'kind', type: 'string', choices: MUSIC_KINDS, summary: 'only scene, dance or fight songs' },
    { name: 'search', type: 'string', summary: 'only those with these words in the title or the description' },
  ],
  examples: ['wg music library', 'wg music library --kind fight', 'wg music library --search desert'],
  async run(ctx) {
    const { kind, search } = ctx.flags;
    const songs = (await readyMade(ctx, { variant: kind ? KIND_VARIANT[kind] : undefined, search }))
      .map(({ variant, ...s }) => ({ id: s.id, title: s.title, kind: VARIANT_KIND[variant] || 'scene', seconds: s.seconds, about: s.about, url: s.url }));
    ctx.out.cost({ credits: 0, free: true });
    if (songs.length) ctx.out.next('wg music use <id> scene:<world>/act1_ch1/Main-1/1');
    return { count: songs.length, songs };
  },
};

const sfxLibrary = {
  name: 'sfx library',
  summary: 'Ready-made sounds any world may use for nothing: title, seconds, what it sounds like, and the url. wg monitor add … --sound-url <url> plays one at a moment, wg set section:… ambienceUrl=<url> lays a long one under a room',
  cost: 'free',
  scope: 'read',
  args: [],
  flags: [{ name: 'search', type: 'string', summary: 'only those with these words in the title or the description: door, wind, crowd' }],
  examples: ['wg sfx library', 'wg sfx library --search door'],
  async run(ctx) {
    const sounds = (await readyMade(ctx, { trackType: 'sfx', search: ctx.flags.search })).map(({ title, seconds, about, url }) => ({ title, seconds, about, url }));
    ctx.out.cost({ credits: 0, free: true });
    return { count: sounds.length, sounds };
  },
};

const musicUse = {
  name: 'music use',
  summary: 'Attach a track that already exists (free) to a branch or every branch of a scene: by its id (wg music library, wg music list) or its url. A fight track goes on the fight slot (combatBackgroundAudio), any other on the scene slot (backgroundAudio); --fight puts it on the fight slot',
  cost: 'free',
  scope: 'edit',
  args: [{ name: 'trackId-or-url', required: true }, { name: 'scene-or-branch-address', required: true }],
  flags: [{ name: 'fight', type: 'boolean', summary: 'set it as the fight track (combatBackgroundAudio)' }],
  examples: ['wg music use 65f0c2… branch:ember-vale/act1_ch1/Main-1/1#0', 'wg music use 65f0c2… scene:ember-vale/act1_ch1/Main-1/1 --fight'],
  async run(ctx) {
    const ref = String(ctx.args[0]);
    const a = addr(ctx, ctx.args[1], ['scene', 'branch']);
    const isId = /^([0-9a-f]{24}|song-[a-z0-9-]+)$/i.test(ref);
    if (!isId && !/^https:\/\//i.test(ref)) throw usage('Give an id from wg music library (ready-made) or wg music list (your own), or the track\'s https url', { next: [`wg music list ${a.campaign}`] });
    const tracks = await generatedTracks(ctx, a.campaign, { library: true });
    let track = tracks.find((t) => (isId ? t.id === ref.toLowerCase() || t.id === ref : t.url === ref));
    if (isId && !track) {
      const ready = (await readyMade(ctx, {}).catch(() => [])).find((t) => t.id === ref.toLowerCase());
      if (ready) track = { id: ready.id, title: ready.title, kind: VARIANT_KIND[ready.variant] || 'scene', variant: ready.variant, pairedTrackId: null, url: ready.url, library: true };
    }
    if (isId && !track) {
      throw new CliError(EXIT.NOT_FOUND, 'TRACK_NOT_FOUND', `No music track ${ref} in ${a.campaign} (or the shared library)`, { data: { trackId: ref }, next: [`wg music list ${a.campaign}`] });
    }
    const url = track ? track.url : ref;
    const as = ctx.flags.fight || (track && track.kind === 'fight') ? 'fight' : 'scene';
    // The same file on both slots leaves the scene without a track of its own (the game plays its default scene track)
    const targets = await targetBranches(ctx, a);
    const other = as === 'fight' ? SLOT.scene : SLOT.fight;
    const clash = targets.filter((t) => t.doc && sameTrack(url, t.doc[other]));
    if (clash.length) {
      const where = clash.map((t) => formatAddress({ ...a, kind: 'branch', branchIndex: t.index })).join(', ');
      throw new CliError(EXIT.USAGE, 'SCENE_MUSIC_IS_FIGHT_MUSIC',
        `Nothing was set: ${where} already ${clash.length === 1 ? 'has' : 'have'} this file as ${as === 'fight' ? 'the scene track (backgroundAudio)' : 'the fight track (combatBackgroundAudio)'}. The same file on both slots leaves the scene without a track of its own (outside a fight the game plays its default scene track). Use another track${as === 'fight' ? ', or set another scene track first' : ''}.`,
        { data: { url, slot: SLOT[as], branches: clash.map((t) => t.index) }, next: [`wg music list ${a.campaign}`] });
    }
    const attached = await attachMusic(ctx, a, { [SLOT[as]]: url }, `wg music use: ${as} track`, targets.map((t) => t.index));
    ctx.out.cost({ credits: 0, free: true });
    return { address: formatAddress(a), as, field: SLOT[as], url, ...(track ? { track } : {}), attached };
  },
};

// A section's sound bed (n86, lib/author/sectionAmbience.js): its length in seconds (ElevenLabs makes up to 22; the
// game repeats it in whole loops for about a minute, then fades). The price is flat, whatever the length.
const AMBIENCE_SECONDS = Object.freeze({ default: 20, min: 5, max: 22 });

/** wg sfx section:… --ambience: one sound bed for the section, written as its ambienceUrl (PAID). */
async function sectionAmbience(ctx) {
  const a = addr(ctx, ctx.args[0], ['section']);
  if (!ctx.flags.prompt) throw usage('wg sfx --ambience needs --prompt "what the place sounds like" (wind, water, insects, birds, fire: no music)');
  // --attack and --duration are an attack sound's: a bed's length is --seconds
  const stray = ctx.argv.map(String).find((x) => /^--(attack|duration)(=|$)/.test(x));
  if (stray) throw usage(`${stray.split('=')[0]} is for an attack sound; a sound bed takes --seconds (${AMBIENCE_SECONDS.min}-${AMBIENCE_SECONDS.max}, default ${AMBIENCE_SECONDS.default})`);
  const seconds = ctx.flags.seconds === undefined ? AMBIENCE_SECONDS.default : ctx.flags.seconds;
  if (!(typeof seconds === 'number' && seconds >= AMBIENCE_SECONDS.min && seconds <= AMBIENCE_SECONDS.max)) {
    throw usage(`--seconds must be from ${AMBIENCE_SECONDS.min} to ${AMBIENCE_SECONDS.max}`);
  }
  // Never quote a bed for a section that is not there.
  const br = await branchDoc(ctx, a);
  const section = Array.isArray(br.sections) ? br.sections[a.sectionIndex] : null;
  if (!section) {
    throw new CliError(EXIT.NOT_FOUND, 'NOT_FOUND', `Section not found: ${formatAddress(a)} (this branch has ${(br.sections || []).length} section(s), numbered from 0)`, { data: { address: formatAddress(a) } });
  }
  const quote = await quoteRoute(ctx, 'author/section-ambience');
  if (!confirmSpend(ctx, quote, { what: `a sound bed for ${formatAddress(a)}${section.ambienceUrl ? ' (it replaces the one it has)' : ''}` })) {
    return { address: formatAddress(a), quote: quote.quoted, seconds, current: section.ambienceUrl || null, spent: false };
  }
  const max = ctx.flags['max-credits'];
  let r;
  try {
    r = await paidPost(ctx, `${WB}/author/section-ambience`, {
      campaignName: a.campaign, mapName: a.mapName, questId: a.questId, sceneNumber: a.sceneNumber, branchIndex: a.branchIndex,
      sectionIndex: a.sectionIndex, prompt: ctx.flags.prompt, seconds, ...(typeof max === 'number' ? { maxCredits: max } : {}),
    }, `wg get ${formatAddress(a)} --field ambienceUrl`);
  } catch (e) {
    const d = e instanceof CliError && e.extra && e.extra.data;
    if (d && d.cost && typeof d.cost.credits === 'number') {
      ctx.out.cost({ charged: d.cost.credits, ...(typeof d.creditsRemaining === 'number' ? { balanceAfter: d.creditsRemaining } : {}) });
    }
    // Made (and paid for), not written: setting the URL places it for free. Repeating the command would pay again.
    if (d && d.ambienceUrl) {
      e.extra.next = [`wg set ${formatAddress(a)} ambienceUrl=${d.ambienceUrl}`, `wg get ${formatAddress(a)} --field ambienceUrl`];
      e.exit = EXIT.PAID_NOT_PLACED;
    }
    throw e;
  }
  ctx.out.cost({ charged: r.cost ? r.cost.credits : quote.quoted, balanceAfter: r.creditsRemaining });
  ctx.out.next(`wg get ${formatAddress(a)} --field ambienceUrl`);
  return { address: formatAddress(a), ambienceUrl: r.ambienceUrl, seconds: r.seconds || seconds, replaced: r.replaced || null, batchId: r.batchId || null };
}

const sfx = {
  name: 'sfx',
  summary: 'Sound effect for one attack of an enemy (or NPC), or with --ambience a section\'s sound bed: an ambience that plays once under the music when the section starts, about a minute, then fades (PAID)',
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'enemy-npc-or-section-address', required: true }],
  flags: [
    { name: 'attack', type: 'number', default: 0, summary: 'attack index (0 = first attack)' },
    { name: 'prompt', type: 'string', summary: 'what it sounds like (required)' },
    { name: 'duration', type: 'number', default: 2, summary: 'seconds (an attack sound)' },
    { name: 'ambience', type: 'boolean', summary: `a section's sound bed (the address is a section): an ambient recording, no music, drums, harp, keyboard or voices (the server adds the bans); ${BILLING.routePrices['author/section-ambience']} credits flat` },
    { name: 'seconds', type: 'number', summary: `with --ambience: the bed's length, ${AMBIENCE_SECONDS.min}-${AMBIENCE_SECONDS.max} (default ${AMBIENCE_SECONDS.default}); the game repeats it in whole loops for about a minute` },
    ...PAID_FLAGS,
  ],
  examples: [
    'wg sfx enemy:ember-vale/Ashborn%20Cultist --attack 0 --prompt "hissing ember knife slash"',
    'wg sfx section:ember-vale/act1_ch1/Main-1/1#0/2 --ambience --prompt "jungle at dusk: insects, distant birds, light wind" --quote',
  ],
  async run(ctx) {
    if (ctx.flags.ambience) return sectionAmbience(ctx);
    if (ctx.flags.seconds !== undefined) throw usage('--seconds is for a sound bed (--ambience); an attack sound takes --duration');
    if (/^section:/.test(String(ctx.args[0] || ''))) throw usage('A section gets a sound bed: add --ambience (wg sfx section:… --ambience --prompt "what the place sounds like")');
    const a = addr(ctx, ctx.args[0], ['enemy', 'npc']);
    if (!ctx.flags.prompt) throw usage('wg sfx needs --prompt "what it sounds like"');
    const quote = await quoteRoute(ctx, 'generate-enemy-sfx');
    if (!confirmSpend(ctx, quote, { what: `a sound effect for ${a.name}` })) return { quote: quote.quoted, spent: false };
    const r = await paidPost(ctx, `${WB}/generate-enemy-sfx`, {
      campaignName: a.campaign, entityName: a.name, attackIndex: ctx.flags.attack, sfxPrompt: ctx.flags.prompt,
      durationSeconds: ctx.flags.duration, entityType: a.kind,
    }, `wg get ${formatAddress(a)}`);
    ctx.out.cost({ charged: quote.quoted, balanceAfter: r.creditsRemaining });
    return { address: formatAddress(a), attack: ctx.flags.attack, sfxUrl: r.sfxUrl };
  },
};

module.exports = [imageScene, imageRegen, imageVersions, imageUse, portrait, portraitPool, cover, map, video, world, music, musicList, musicLibrary, musicUse, scroller, sfx, sfxLibrary, cutout];
module.exports.paidPost = paidPost;
