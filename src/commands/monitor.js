'use strict';

const { CliError, EXIT, usage } = require('../exit');
const { formatAddress } = require('../address');
const { WB, addr, branchDoc } = require('../resolve');
const { PAID_FLAGS, routePrice, accountState, confirmSpend, paidJob, knownJob } = require('../paid');
const { submitBatch } = require('./author');
const { paidPost } = require('./media');
const SNAP = require('../snapshots/schemas.json');
const BILLING = require('../snapshots/billing.json');

/** A moment's 5th variable is a video when its file is one (the game's own test: lib/gm/momentMedia.js isVideoFile); otherwise it is an older world's second sound. */
const isVideoFile = (url) => typeof url === 'string' && /\.(mp4|webm|mov|m4v)$/i.test(url.split(/[?#]/)[0]);

/**
 * Monitors: questions the Game Master answers after every turn of a branch ("Has Bram dived into the sea?").
 *   add     PAID (quoted): a moment. When the answer is yes every player sees an image, with a sound effect if you
 *           give one; or, with only a sound (no --image), a sound moment: the sound plays alone (a campfire, a howl). The server paints the image and makes the sound the way the AI builder does and appends one
 *           ProvideImage monitor (POST author/monitor-media). A section address ties it to that section: it is
 *           asked while the story is there. A hosted image or sound you already have is free.
 *   event   FREE author op monitor.add: a story event. When the answer is yes a companion joins the party, the party
 *           meets someone, every player gets an item or hands one over, the scene's music changes, or the players learn what
 *           the whole story is about ("objective": a card and their quest sheet; also wg monitor add … --objective); "note" only
 *           records the answer (with --must the Game Master is told it
 *           must happen in this scene, and it fires at the scene's end if it never did).
 *   video   PAID (quoted, a job): a video for a picture moment, from its picture. It plays once over the painting
 *           when the moment happens (functionVariables 4). One clip of 3-15 s (its price goes by its length), or --seconds 30: a 10 s
 *           clip continued twice, each part with its own words (--prompt, then --then twice), and only
 *           the parts the video gets are paid for.
 *   list    the branch's monitors
 *   remove  FREE author op monitor.remove: by index, checked against the title seen there (--title, or the one read
 *           just before), on the branch as the server has it (a moment added meanwhile stays)
 * Every change is one revision (wg history / wg revert).
 * A moment that was made and paid for but not placed (the sound failed after the image, or the branch changed while
 * it was made) ends with exit PAID_NOT_PLACED, cost.charged, and next[0]: the same moment with the media it made
 * (free, or only what is still missing). Never the same command again: it would pay for the image twice.
 */

const MAX_MONITORS = SNAP.limits.monitorsPerBranch;
const ALL_SECTIONS = 100;
/** The moment that tells what the whole story is about (the game's lib/gm/campaignObjective.js). */
const OBJECTIVE = 'RevealCampaignObjective';
/** Its card holds one or two sentences (the server refuses more). */
const OBJECTIVE_MAX = 320;
/** The most a change's note may be (the server's own limit is 300). */
const NOTE_MAX = 200;

const branchOf = (a) => ({ ...a, kind: 'branch', sectionIndex: undefined });
const branchAddress = (a) => formatAddress(branchOf(a));

/** What an agent needs to see of one monitor. */
function monitorView(m, index) {
  const v = Array.isArray(m && m.functionVariables) ? m.functionVariables : [];
  const image = m && m.functionName === 'ProvideImage';
  const objective = m && m.functionName === OBJECTIVE;
  // only a moment tied to its section (sectionTie, set by wg monitor add section:…) is held to its maxScenePart
  const last = m && m.sectionTie === true && typeof m.maxScenePart === 'number' ? m.maxScenePart : null;
  return {
    index,
    title: (m && m.questionTitle) || '',
    question: (m && m.question) || '',
    answerType: (m && m.answerType) || null,
    trigger: (m && m.trigger) || null,
    functionName: (m && m.functionName) || '',
    ...(image
      ? { imageUrl: v[0] || null, soundUrl: v[1] || null, plays: Number(v[2]) || 1, ...(v[4] && !isVideoFile(v[4]) ? { sound2Url: v[4], plays2: Number(v[5]) || 1 } : { videoUrl: v[4] || null }) }
      : objective ? { objective: v[0] || null, soundUrl: v[1] || null } : { functionVariables: v }),
    maxOccurrences: m && m.maxOccurrences !== undefined ? m.maxOccurrences : null,
    // the section (from 0) it belongs to, whose turns ask it: "all" = every section. The campaign objective is told in its section and is
    // asked from there on: fromSection
    [objective ? 'fromSection' : 'untilSection']: last === null || last >= ALL_SECTIONS ? 'all' : last,
  };
}

const shellWord = (a) => (/^[A-Za-z0-9_\-./:=@#%+,]+$/.test(a) ? a : `'${String(a).replace(/'/g, `'\\''`)}'`);

/** The same command with hosted media instead of a description (nothing painted or made again). */
function reuseCommand(ctx, { imageUrl, soundUrl }) {
  const drop = new Set(); // flags with a value
  const swap = {};
  if (imageUrl) { drop.add('--image'); swap['--image-url'] = imageUrl; }
  if (soundUrl) { drop.add('--sound'); drop.add('--seconds'); swap['--sound-url'] = soundUrl; }
  const out = [];
  for (let i = 0; i < ctx.argv.length; i++) {
    const a = String(ctx.argv[i]);
    const name = a.startsWith('--') ? a.split('=')[0] : null;
    if (name === '--quote') continue;
    if (name && (drop.has(name) || swap[name])) {
      if (!a.includes('=')) i += 1;
      continue;
    }
    out.push(a);
  }
  for (const [flag, url] of Object.entries(swap)) out.push(flag, url);
  return `wg ${out.map(shellWord).join(' ')}`;
}

function readFlags(ctx) {
  const f = ctx.flags;
  const has = (k) => f[k] !== undefined;
  if (!has('question') || !String(f.question).trim()) throw usage('wg monitor add needs --question "the yes/no question the Game Master answers after each turn"');
  if (has('image') && has('image-url')) throw usage('Give --image "what the picture shows" (painted, paid) or --image-url <hosted url> (free), not both');
  if (!has('image') && !has('image-url') && !has('sound') && !has('sound-url')) {
    throw usage('Give a picture (--image "what it shows" or --image-url <hosted url>), a sound (--sound "what it sounds like" or --sound-url <hosted url>: a sound moment), or both');
  }
  if (has('sound') && has('sound-url')) throw usage('Give --sound "what it sounds like" or --sound-url <hosted url>, not both');
  if (has('seconds') && !has('sound')) throw usage('--seconds is the length of a sound made with --sound');
  if ((f.loop || has('plays')) && !has('sound') && !has('sound-url')) throw usage('--loop and --plays need a sound (--sound or --sound-url)');
  if (f.swell && !has('sound')) throw usage('--swell is how a sound made with --sound is made: it needs --sound');
  if (f.swell && (f.loop || has('plays'))) throw usage('A --swell plays once and never loops: leave out --loop and --plays');
  if (f.wide && !has('image')) throw usage('--wide is how the picture is painted: it needs --image');
  const npcs = (Array.isArray(f.npc) ? f.npc : (has('npc') ? [f.npc] : [])).map((n) => String(n).trim()).filter(Boolean);
  if (npcs.length && !has('image') && !has('image-url')) throw usage('--npc names a character the picture shows: it needs a picture (--image or --image-url)');
  if (npcs.length > 4) throw usage('A picture shows at most 4 named characters (--npc)');
  return {
    question: String(f.question).trim(),
    ...(has('title') ? { title: String(f.title).trim() } : {}),
    ...(has('image') ? { imageDescription: String(f.image) } : {}),
    ...(f.wide ? { wide: true } : {}),
    ...(has('image-url') ? { imageUrl: String(f['image-url']) } : {}),
    ...(has('sound') ? { soundDescription: String(f.sound) } : {}),
    ...(has('sound-url') ? { soundUrl: String(f['sound-url']) } : {}),
    ...(has('seconds') ? { soundSeconds: f.seconds } : {}),
    ...(f.loop ? { loop: true } : {}),
    ...(has('plays') ? { plays: f.plays } : {}),
    ...(f.swell ? { swell: true } : {}),
    ...(npcs.length ? { npcs } : {}),
  };
}

const add = {
  name: 'monitor add',
  summary: 'Add a moment to a branch (or section): when the Game Master answers your question yes, every player sees an image with a sound, or hears a sound alone (PAID; hosted media you reuse is free). With --objective: the players learn what the whole story is about (free)',
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'branch-or-section-address', required: true }],
  flags: [
    { name: 'question', type: 'string', summary: 'the yes/no question the Game Master answers after each turn (required; --objective has one of its own)' },
    { name: 'objective', type: 'string', summary: 'instead of a picture: the campaign objective is discovered. One or two plain sentences: what the whole story is about ("" for the campaign\'s own objective). A card shows it and it stays on the quest sheet; free' },
    { name: 'title', type: 'string', summary: 'its name, for a choice or an answer that names it: a capital letter first, then letters, digits, _ (default Author_Image_<branch>_<n>)' },
    { name: 'image', type: 'string', summary: 'what the picture shows (painted, paid)' },
    { name: 'image-url', type: 'string', summary: 'reuse an image Wizards & Goblins already hosts (free)' },
    { name: 'wide', type: 'boolean', summary: 'paint the picture wide (16:9): for a moment that gets a film (wg monitor video), which then starts from the whole painting' },
    { name: 'npc', type: 'list', summary: 'a story character the picture shows, by the exact name of their NPC record (repeatable, at most 4): their stored look, size included, is painted in and kept on a repaint' },
    { name: 'sound', type: 'string', summary: 'what the sound effect sounds like (made, paid)' },
    { name: 'sound-url', type: 'string', summary: 'reuse a sound Wizards & Goblins already hosts (free)' },
    { name: 'seconds', type: 'number', summary: `length of the sound, 0.5-20 (default 8; ${BILLING.routePrices['author/monitor-media:sound']} credits per started 10 s)` },
    { name: 'loop', type: 'boolean', summary: 'a seamless loop that plays 3 times' },
    { name: 'plays', type: 'number', summary: 'how many times the sound plays, 1-10' },
    { name: 'swell', type: 'boolean', summary: 'make the sound a short musical swell (15-20 s, played once: low strings, horn, fiddle; never harp, keys, vocals or drums) instead of a sound effect' },
    ...PAID_FLAGS,
  ],
  examples: [
    'wg monitor add branch:ember-vale/act1_ch1/Main-1/1#0 --question "Has a player opened the bell tower door?" --image "a dusty bell tower door creaking open onto moonlight" --sound "old iron hinges groaning"',
    'wg monitor add section:ember-vale/act1_ch1/Main-1/1#0/1 --question "Has Wren the pixie shown herself?" --image "a tiny pixie stepping out of a lantern\'s glow to wave at the party" --npc Wren',
    'wg monitor add section:ember-vale/act1_ch1/Main-1/1#0/2 --question "Has Bram dived into the sea?" --image-url https://wizardsandgoblins.blob.core.windows.net/gameplay-images/monitor_1.jpg',
    'wg monitor add section:ember-vale/act1_ch1/Main-1/3#0/4 --objective "Carry the ember to the frozen mountain before midwinter, or the valley never wakes."',
    'wg monitor add section:ember-vale/act1_ch1/Main-1/1#0/3 --question "Has the party lit a campfire for the night?" --sound "a small campfire crackling, wood popping, night insects" --seconds 20 --loop',
  ],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['branch', 'section']);
    if (ctx.flags.objective !== undefined) {
      const media = ['image', 'image-url', 'wide', 'npc', 'sound', 'seconds', 'loop', 'plays', 'swell'].filter((k) => ctx.flags[k] !== undefined);
      if (media.length) throw usage(`--objective is a moment of its own: leave out ${media.map((k) => `--${k}`).join(', ')} (a hosted --sound-url is fine), and add the picture as another moment`);
      return addEvent(ctx, a, 'objective', String(ctx.flags.objective).trim());
    }
    const media = readFlags(ctx);
    // Never quote a moment for something that is not there, or that the branch has no room for.
    const br = await branchDoc(ctx, a);
    if (a.kind === 'section' && !(Array.isArray(br.sections) && br.sections[a.sectionIndex])) {
      throw new CliError(EXIT.NOT_FOUND, 'NOT_FOUND', `Section not found: ${formatAddress(a)} (this branch has ${(br.sections || []).length} section(s), numbered from 0)`, { data: { address: formatAddress(a) } });
    }
    const count = Array.isArray(br.monitors) ? br.monitors.length : 0;
    if (count >= MAX_MONITORS) {
      throw new CliError(EXIT.CONFLICT, 'MONITORS_FULL', `${branchAddress(a)} already has ${count} monitors, the most a branch holds; nothing was quoted or spent.`, {
        data: { address: branchAddress(a), monitors: count }, next: [`wg monitor list ${branchAddress(a)}`],
      });
    }
    const image = media.imageDescription !== undefined ? routePrice('author/monitor-media:image') : 0;
    // a sound is priced per started 10 seconds (lib/author/monitorMedia.js priceFor; the default length is 8). A swell
    // is 15-20 s whatever --seconds says (16 by default; lib/audio/momentAudio.js), and is priced at that length.
    const soundSeconds = media.swell ? Math.min(20, Math.max(15, Number(media.soundSeconds) || 16)) : (Number(media.soundSeconds) || 8);
    const soundTens = Math.max(1, Math.ceil(soundSeconds / 10));
    const sound = media.soundDescription !== undefined ? routePrice('author/monitor-media:sound') * soundTens : 0;
    const quote = { quoted: image + sound, ...(await accountState(ctx)) };
    const pictured = media.imageDescription !== undefined || media.imageUrl !== undefined;
    const what = `a ${pictured ? '' : 'sound '}moment for ${formatAddress(a)} (${[pictured ? (image ? `image ${image}` : 'reused image') : 'no picture', media.soundDescription !== undefined ? `sound ${sound}` : (media.soundUrl ? 'reused sound' : 'no sound')].join(', ')})`;
    if ((quote.quoted > 0 || ctx.flags.quote) && !confirmSpend(ctx, quote, { what })) {
      return { address: formatAddress(a), quote: quote.quoted, image, sound, spent: false };
    }
    const max = ctx.flags['max-credits'];
    const body = {
      campaignName: a.campaign, mapName: a.mapName, questId: a.questId, sceneNumber: a.sceneNumber, branchIndex: a.branchIndex,
      ...(a.kind === 'section' ? { sectionIndex: a.sectionIndex } : {}),
      ...media,
      ...(typeof max === 'number' ? { maxCredits: max } : {}),
    };
    let r;
    try {
      r = await paidPost(ctx, `${WB}/author/monitor-media`, body, `wg monitor list ${branchAddress(a)}`);
    } catch (e) {
      const d = e instanceof CliError && e.extra && e.extra.data;
      // What the server kept for media it made (the answer's cost), reported like any other charge.
      if (d && d.cost && typeof d.cost.credits === 'number') {
        ctx.out.cost({ charged: d.cost.credits, ...(typeof d.creditsRemaining === 'number' ? { balanceAfter: d.creditsRemaining } : {}) });
      }
      // Made (and paid for), not placed: the same moment with the hosted media places it for free, or pays only for
      // what is still missing. Repeating the command would make (and charge) the image again.
      const madeImage = !!(d && d.imageUrl && media.imageDescription !== undefined);
      const madeSound = !!(d && d.soundUrl && media.soundDescription !== undefined);
      if (madeImage || madeSound) {
        e.extra.next = [reuseCommand(ctx, { imageUrl: madeImage ? d.imageUrl : null, soundUrl: madeSound ? d.soundUrl : null }), `wg monitor list ${branchAddress(a)}`];
        e.exit = EXIT.PAID_NOT_PLACED;
      }
      throw e;
    }
    ctx.out.cost({ charged: r.cost ? r.cost.credits : quote.quoted, balanceAfter: r.creditsRemaining });
    ctx.out.next(`wg monitor list ${branchAddress(a)}`);
    return {
      address: formatAddress(a),
      monitorIndex: r.monitorIndex,
      monitor: monitorView(r.monitor, r.monitorIndex),
      imageUrl: r.imageUrl,
      soundUrl: r.soundUrl || null,
      batchId: r.batchId,
    };
  },
};

/** wg monitor event kinds: the monitor function each runs, and what it acts on. */
const EVENT_KINDS = Object.freeze({
  join: { fn: 'AddNpcToParty', value: 'npc', does: 'the NPC joins the party (a companion card)' },
  meet: { fn: 'NPCEncountered', value: 'npc', does: 'the party meets the NPC (a "You encountered" card with the portrait)' },
  give: { fn: 'GiveEquipment', value: 'item', does: 'every player gets the item (an "equipment found" card)' },
  take: { fn: 'HandOverEquipment', value: 'item', does: 'the item leaves every player\'s pack' },
  music: { fn: 'ChangeMusic', value: 'track', does: 'the scene\'s music changes to the hosted track until the scene ends' },
  objective: { fn: OBJECTIVE, value: 'text', does: 'the players discover the campaign objective: a card shows it, and it stays on their quest sheet. If the moment passes unnoticed, it comes as the scene ends' },
  note: { fn: '', value: null, does: 'only the answer is recorded; with --must the Game Master is told it must happen in this scene' },
});
const KIND_LIST = Object.keys(EVENT_KINDS).join(', ');
const VALUE_WORD = { npc: 'the NPC\'s name (wg npc list)', item: 'the item\'s name (wg item list)', track: 'a music URL Wizards & Goblins hosts (wg music list)' };
/** What an event needs to be asked about, unless it has a question of its own. */
const OWN_QUESTION = new Set(['objective']);

const event = {
  name: 'monitor event',
  summary: `Add a story event to a branch (or section): when the Game Master answers your question yes, ${KIND_LIST} (free, versioned)`,
  cost: 'free',
  scope: 'edit',
  args: [{ name: 'branch-or-section-address', required: true }, { name: 'kind', required: true }, { name: 'name-or-url' }],
  flags: [
    { name: 'question', type: 'string', summary: 'the yes/no question the Game Master answers after each turn (required; objective has one of its own)' },
    { name: 'sound-url', type: 'string', summary: 'objective: a sound Wizards & Goblins hosts (default: the game\'s own soft one)' },
    { name: 'must', type: 'boolean', summary: 'it must happen in this scene: the Game Master is told so, and it fires at the scene\'s end if it never did' },
    { name: 'times', type: 'number', summary: 'how many times it may fire in the scene, 1-1000 (default 1)' },
    { name: 'title', type: 'string', summary: 'its title: a capital letter first, then letters, digits, _ (default Author_<Kind>_<branch>_<n>)' },
    { name: 'only-if-not-held', type: 'boolean', summary: 'give: only to a player who does not hold the item yet' },
    { name: 'dry-run', type: 'boolean' },
  ],
  examples: [
    'wg monitor event branch:ember-vale/act1_ch1/Main-1/1#0 join "Liora" --question "Has Liora agreed to travel with the party?"',
    'wg monitor event section:ember-vale/act1_ch1/Main-1/1#0/2 give "Iron Key" --question "Has the party found the iron key?" --must',
    'wg monitor event section:ember-vale/act1_ch1/Main-1/3#0/4 objective "Carry the ember to the frozen mountain before midwinter, or the valley never wakes."',
    'wg monitor event branch:ember-vale/act1_ch1/Main-1/1#0 music https://wizardsandgoblins.blob.core.windows.net/music/generated/ember-vale/storm.mp3 --question "Has the storm broken over the harbour?"',
  ],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['branch', 'section']);
    const kind = String(ctx.args[1] || '').toLowerCase();
    const spec = EVENT_KINDS[kind];
    if (!spec) throw usage(`Unknown event "${ctx.args[1] || ''}": use one of ${KIND_LIST}`, { data: { kinds: Object.fromEntries(Object.entries(EVENT_KINDS).map(([k, v]) => [k, v.does])) } });
    if (ctx.args.length > 3) throw usage(`Put the ${kind === 'objective' ? 'objective' : 'name'} in quotes: "${ctx.args.slice(2).join(' ')}"`);
    return addEvent(ctx, a, kind, ctx.args[2] !== undefined ? String(ctx.args[2]).trim() : '');
  },
};

/** One story event added to a branch, or tied to a section of it (author op monitor.add; free). */
async function addEvent(ctx, a, kind, value) {
  const spec = EVENT_KINDS[kind];
  // (an objective without words shows the campaign's own: the server says so when there is none either)
  if (spec.value && !value && kind !== 'objective') throw usage(`wg monitor event ${kind} needs ${VALUE_WORD[spec.value]} after the address and the kind`);
  if (!spec.value && value) throw usage('A note takes no name: only --question (and --must)');
  if (kind === 'objective') {
    if (/^--[a-z]/.test(value)) throw usage(`The objective is missing: "${value}" is a flag. Put its words right after it, in quotes`);
    if (value.length > OBJECTIVE_MAX) throw usage(`The objective is ${value.length} characters: say it in one or two sentences, at most ${OBJECTIVE_MAX}`);
  }
  const f = ctx.flags;
  const question = f.question !== undefined ? String(f.question).trim() : '';
  if (!question && !OWN_QUESTION.has(kind)) throw usage('wg monitor event needs --question "the yes/no question the Game Master answers after each turn"');
  if (f['only-if-not-held'] && kind !== 'give') throw usage('--only-if-not-held is for give');
  if (f['sound-url'] !== undefined && kind !== 'objective') throw usage('--sound-url is for objective');
  if (f.times !== undefined && kind === 'objective') throw usage('The campaign objective is discovered once: leave out --times');
  if (f.times !== undefined && !(Number.isInteger(f.times) && f.times >= 1 && f.times <= 1000)) throw usage('--times is a whole number from 1 to 1000');
  const br = await branchDoc(ctx, a);
  const sections = Array.isArray(br.sections) ? br.sections : [];
  if (a.kind === 'section' && !sections[a.sectionIndex]) {
    throw new CliError(EXIT.NOT_FOUND, 'NOT_FOUND', `Section not found: ${formatAddress(a)} (this branch has ${sections.length} section(s), numbered from 0)`, { data: { address: formatAddress(a) } });
  }
  const count = Array.isArray(br.monitors) ? br.monitors.length : 0;
  if (count >= MAX_MONITORS) {
    throw new CliError(EXIT.CONFLICT, 'MONITORS_FULL', `${branchAddress(a)} already has ${count} monitors, the most a branch holds; nothing was written.`, {
      data: { address: branchAddress(a), monitors: count }, next: [`wg monitor list ${branchAddress(a)}`],
    });
  }
  const data = {
    ...(question ? { question } : {}),
    functionName: spec.fn,
    functionVariables: kind === 'objective' ? [value, String(f['sound-url'] || '').trim()] : spec.value ? [value] : [],
    ...(f.must ? { mandatory: true } : {}),
    ...(f.times !== undefined ? { maxOccurrences: f.times } : {}),
    ...(f.title !== undefined ? { questionTitle: String(f.title) } : {}),
    ...(a.kind === 'section' ? { maxScenePart: a.sectionIndex, sectionTie: true } : {}),
    ...(f['only-if-not-held'] ? { onlyIfNotHeld: true } : {}),
  };
  const r = await submitBatch(ctx, {
    campaign: a.campaign,
    ops: [{ op: 'monitor.add', target: { mapName: a.mapName, questId: a.questId, sceneNumber: a.sceneNumber, branchIndex: a.branchIndex }, data }],
    note: `wg monitor event: ${kind}${value ? ` ${value}` : ''}`.slice(0, NOTE_MAX),
    dryRun: f['dry-run'],
    // (taken off and added again: the ledger still knew the first one and wrote nothing)
    gone: !(br.monitors || []).some((m) => m && m.functionName === spec.fn && String((m.functionVariables || [])[0] || '') === value),
  });
  ctx.out.next(`wg monitor list ${branchAddress(a)}`);
  ctx.out.next(`wg validate ${a.campaign}`);
  return { address: formatAddress(a), kind, does: spec.does, functionName: spec.fn, ...(kind === 'objective' ? { objective: value || 'the campaign\'s own' } : spec.value ? { [spec.value]: value } : {}), ...r };
}

const momentVideo = {
  name: 'monitor video',
  summary: 'Make a video for a picture moment from its picture (PAID): it plays once over the painting when the moment happens. One clip of 3-15 s, or --seconds 30 in three parts',
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'branch-address', required: true }, { name: 'index', required: true }],
  flags: [
    { name: 'prompt', type: 'string', summary: 'what moves (moderated); with --seconds 30, the first 10 s, used as written; default: written from the moment\'s question and place' },
    { name: 'seconds', type: 'number', summary: `the video's length: 3-15 (one clip, default 6: ${BILLING.jobEstimates['image-video-generate']} credits, 15: ${BILLING.jobEstimates['image-video-generate:moment-15s']}) or 30 (three 10 s parts, ${BILLING.jobEstimates['image-video-generate:moment-30s']} credits)` },
    { name: 'then', type: 'list', summary: 'with --seconds 30: what happens in the next 10 s (repeatable, at most 2: seconds 10-20, then 20-30; moderated)' },
    { name: 'title', type: 'string', summary: 'the moment\'s title from wg monitor list: refused if the monitor at index has another one' },
    { name: 'replace', type: 'boolean', summary: 'make a new video when the moment already has one' },
    ...PAID_FLAGS,
  ],
  examples: [
    'wg monitor video branch:ember-vale/act1_ch1/Main-1/1#0 2 --prompt "the bell tower door swings open, dust and moonlight pour in" --quote',
    'wg monitor video branch:ember-vale/act1_ch1/Main-1/1#0 2 --seconds 30 --prompt "the door bursts open, dust pours in" --then "the bell swings and its ringing shakes the stones" --then "the bell stills as moonlight floods the tower" --quote',
  ],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['branch']);
    const index = Number(ctx.args[1]);
    const br = await branchDoc(ctx, a);
    const monitors = Array.isArray(br.monitors) ? br.monitors : [];
    const m = monitors[index];
    if (!Number.isInteger(index) || !m) {
      throw new CliError(EXIT.NOT_FOUND, 'NOT_FOUND', `${formatAddress(a)} has no monitor ${ctx.args[1]} (it has ${monitors.length}, numbered from 0)`, {
        data: { address: formatAddress(a), monitors: monitors.length }, next: [`wg monitor list ${formatAddress(a)}`],
      });
    }
    if (ctx.flags.title !== undefined && m.questionTitle !== String(ctx.flags.title)) {
      throw new CliError(EXIT.CONFLICT, 'CONFLICT', `Monitor ${index} of ${formatAddress(a)} is ${m.questionTitle ? `"${m.questionTitle}"` : 'untitled'}, not "${ctx.flags.title}"; nothing was quoted or spent.`, {
        data: { address: formatAddress(a), index }, next: [`wg monitor list ${formatAddress(a)}`],
      });
    }
    const v = Array.isArray(m.functionVariables) ? m.functionVariables : [];
    if (m.functionName !== 'ProvideImage' || !String(v[0] || '').trim()) {
      throw usage(`Monitor ${index} of ${formatAddress(a)} is not a picture moment with a picture (a video is made from its picture)`, { next: [`wg monitor list ${formatAddress(a)}`] });
    }
    const seconds = ctx.flags.seconds === undefined ? null : Number(ctx.flags.seconds);
    if (seconds !== null && !(Number.isInteger(seconds) && ((seconds >= 3 && seconds <= 15) || seconds === 30))) {
      throw usage('--seconds is a whole number from 3 to 15 (one clip) or 30 (three 10-second parts)');
    }
    const then = (Array.isArray(ctx.flags.then) ? ctx.flags.then : ctx.flags.then === undefined ? [] : [ctx.flags.then]).map(String).filter((t) => t.trim());
    if (then.length && seconds !== 30) throw usage('--then goes with --seconds 30 (what happens in the next 10-second parts)');
    if (then.length > 2) throw usage('--then at most twice: seconds 10-20, then 20-30');
    const held = String(v[4] || '').trim();
    const config = {
      campaignName: a.campaign, imageType: 'monitor', entityId: br.sceneId,
      path: `branch.${a.branchIndex}.monitors.${index}.functionVariables.4`,
      entityName: m.questionTitle || `moment ${index}`, sourceImageUrl: v[0],
      // the moment is its title as well as its picture (two moments may share one): the job writes only to it
      ...(m.questionTitle ? { monitorTitle: m.questionTitle } : {}),
      ...(ctx.flags.prompt ? { videoPrompt: String(ctx.flags.prompt) } : {}),
      ...(seconds !== null ? { videoSeconds: seconds } : {}),
      ...(then.length ? { videoThen: then } : {}),
    };
    // the video this exact request already made (an agent waiting on, or asking again): that job, never a conflict
    const ownJob = held && !ctx.flags.replace ? await knownJob(ctx, 'image-video-generate', config) : null;
    if (held && !ctx.flags.replace && !ownJob) {
      const video = isVideoFile(held);
      throw new CliError(EXIT.CONFLICT, video ? 'HAS_VIDEO' : 'HAS_SECOND_SOUND', video
        ? `Monitor ${index} of ${formatAddress(a)} already has a video; add --replace to make a new one (and --new if it was made by --replace). Nothing was quoted or spent.`
        : `Monitor ${index} of ${formatAddress(a)} plays a second sound where its video would go (${held}); the video would replace it. Add --replace to do that. Nothing was quoted or spent.`, {
        data: { address: formatAddress(a), index, [video ? 'videoUrl' : 'sound2Url']: held },
      });
    }
    // --replace is its own request (not the job that made the video it replaces): the same --replace command again
    // re-attaches to the job it paid for, running or done, as every paid job does; --new pays for yet another
    const keyExtra = ctx.flags.replace ? { replace: true } : undefined;
    const r = await paidJob(ctx, { jobType: 'image-video-generate', config, keyExtra, label: `moment video ${formatAddress(a)} ${index}`, what: `a video for moment ${index} (${m.questionTitle || 'untitled'}) of ${formatAddress(a)}` });
    const made = r && r.job && r.job.result;
    if (made && made.partial) {
      ctx.out.diag('warn', 'PARTIAL_VIDEO', `The video is ${made.seconds} s of 30 (${made.failure || 'a part failed'}); only its ${made.clips} part(s) were charged. --replace makes it again.`);
    }
    ctx.out.next(`wg monitor list ${formatAddress(a)}`);
    return { address: formatAddress(a), index, title: m.questionTitle || null, ...r };
  },
};

const list = {
  name: 'monitor list',
  summary: 'List a branch\'s monitors: each question the Game Master answers after a turn, what it does, until which section',
  cost: 'free',
  scope: 'read',
  args: [{ name: 'branch-address', required: true }],
  flags: [],
  examples: ['wg monitor list branch:ember-vale/act1_ch1/Main-1/1#0'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['branch', 'section']);
    const br = await branchDoc(ctx, a);
    const monitors = (Array.isArray(br.monitors) ? br.monitors : []).map(monitorView);
    ctx.out.human = monitors.length
      ? monitors.map((m) => `${m.index}  ${m.title}  ${m.functionName || '-'}  ${m.fromSection !== undefined ? 'from' : 'until'} section ${m.fromSection !== undefined ? m.fromSection : m.untilSection}\n   ${m.question}${m.functionName === OBJECTIVE ? `\n   objective ${m.objective || '(the campaign\'s own)'}${m.soundUrl ? `\n   sound ${m.soundUrl}` : ''}` : ''}${m.imageUrl ? `\n   image ${m.imageUrl}${m.soundUrl ? `\n   sound ${m.soundUrl} x${m.plays}` : ''}` : ''}`).join('\n')
      : `${branchAddress(a)} has no monitors`;
    if (monitors.length < MAX_MONITORS) ctx.out.next(`wg monitor add ${branchAddress(a)} --question "<yes/no question>" --image "<what the picture shows>"`);
    return { address: branchAddress(a), count: monitors.length, max: MAX_MONITORS, monitors };
  },
};

const remove = {
  name: 'monitor remove',
  summary: 'Remove one monitor of a branch by its index from wg monitor list; --title <its title> makes sure it is the one you saw (free, versioned)',
  cost: 'free',
  scope: 'edit',
  args: [{ name: 'branch-address', required: true }, { name: 'index', required: true }],
  flags: [
    { name: 'title', type: 'string', summary: 'the monitor\'s title from wg monitor list: refused if the monitor at index has another one' },
    { name: 'dry-run', type: 'boolean' },
  ],
  examples: ['wg monitor remove branch:ember-vale/act1_ch1/Main-1/1#0 0 --title Author_Image_0_1'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['branch']);
    const index = Number(ctx.args[1]);
    const title = ctx.flags.title !== undefined ? String(ctx.flags.title) : undefined;
    const br = await branchDoc(ctx, a);
    const monitors = Array.isArray(br.monitors) ? br.monitors : [];
    if (!Number.isInteger(index) || index < 0 || index >= monitors.length) {
      throw new CliError(EXIT.NOT_FOUND, 'NOT_FOUND', `${formatAddress(a)} has no monitor ${ctx.args[1]} (it has ${monitors.length}, numbered from 0)`, {
        data: { address: formatAddress(a), monitors: monitors.length }, next: [`wg monitor list ${formatAddress(a)}`],
      });
    }
    const gone = monitors[index];
    const seen = title !== undefined ? title : (gone && gone.questionTitle) || undefined;
    if (title !== undefined && (gone && gone.questionTitle) !== title) {
      const now = monitors.findIndex((m) => m && m.questionTitle === title);
      throw new CliError(EXIT.CONFLICT, 'CONFLICT', `Monitor ${index} of ${formatAddress(a)} is ${gone && gone.questionTitle ? `"${gone.questionTitle}"` : 'untitled'}, not "${title}"${now >= 0 ? ` (that one is monitor ${now} now)` : ' (no monitor has that title now)'}; nothing was removed.`, {
        data: { address: formatAddress(a), index, title, at: index, titleAt: now >= 0 ? now : null },
        next: [...(now >= 0 ? [`wg monitor remove ${formatAddress(a)} ${now} --title ${shellWord(title)}`] : []), `wg monitor list ${formatAddress(a)}`],
      });
    }
    // Removed by the server on the branch as it is when the batch runs (author op monitor.remove): a moment added
    // meanwhile stays, and a list that changed under the index (another one removed first) is refused.
    const r = await submitBatch(ctx, {
      campaign: a.campaign,
      ops: [{
        op: 'monitor.remove',
        target: { mapName: a.mapName, questId: a.questId, sceneNumber: a.sceneNumber, branchIndex: a.branchIndex, monitorIndex: index, ...(seen !== undefined ? { questionTitle: seen } : {}) },
      }],
      note: `wg monitor remove: ${(gone && gone.questionTitle) || index}`,
      dryRun: ctx.flags['dry-run'],
    });
    ctx.out.next(`wg monitor list ${formatAddress(a)}`);
    return { address: formatAddress(a), removed: monitorView(gone, index), left: monitors.length - 1, ...r };
  },
};

module.exports = [add, event, momentVideo, list, remove];
module.exports.monitorView = monitorView;
