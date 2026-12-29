'use strict';

const { EXIT, usage } = require('../exit');
const { gridOn, GRID_OFF_NOTE } = require('../snapshots/tactics/pause');
const { routePrices: PRICE } = require('../snapshots/billing.json');

/** (WG_FEATURE_TACTICS=1 in the environment offers them again: the tool's own tests do) */
const GRID_PAUSED = !gridOn();
const { formatAddress } = require('../address');
const { WB, addr, chapterOf } = require('../resolve');
const { PAID_FLAGS, accountState, confirmSpend, reportBalance } = require('../paid');
const { plural } = require('../util');

/**
 * Builder passes that AI builds run by themselves, for worlds written with wg:
 *   wg places pick branch:…      FREE: Step Inside places from the branch's section paintings (the builds' place pass);
 *                                on section:… the creator's own pick for that one painting
 *   wg places remove section:…   FREE: take a section's place off
 *   wg backdrops paint quest:…   PAID: one stage backdrop per distinct place in the quest (each priced, quoted);
 *                                --repaint paints every place again, even one that has a backdrop; every
 *                                backdrop a section showed is kept
 *   wg backdrops restore quest:… FREE (POST author/backdrops-restore): puts back the backdrop the last repaint or
 *                                restore replaced (restoring again undoes it); --original the one from before the
 *                                first repaint; --to <url> any one kept (--dry-run lists them)
 *   wg battlemaps paint quest:…|chapter:…|<campaign>
 *                                PAID: a top-down battle map per place of the combat branches (each priced, quoted), also
 *                                the backfill for an older world; --repaint also paints again every map those
 *                                branches show, its old image kept as a version (wg image use
 *                                <previousVersionId> from the answer puts it back)
 *   wg battlemaps views quest:…|chapter:…|<campaign> [--map <name>] [--again]
 *                                PAID: fight views, three eye-level paintings of each battle map's place (cover, high
 *                                ground, the foes' side) the Game Master may show at a special moment of a Tactics
 *                                fight (quoted; views not painted are refunded)
 *   A repaint is never resumed: the same repaint again within 30 minutes is refused (REPAINTED_RECENTLY, with the
 *   earlier answer) unless --again.
 *   Only part of a quest: --scene 1,2 (the places, or maps, those scenes show) and/or --place "<name>" (backdrops; or
 *   --map "<map or place name>" for battle maps), repeatable; both narrow. A piece in scope changes everywhere it shows,
 *   and the answer lists the other scenes (elsewhere / alsoInScenes). wg backdrops restore takes the same scope.
 *   wg chaptermap paint chapter:…|<campaign>
 *                                PAID: the painted chapter map the quest map shows, with each quest's pin where it
 *                                begins (each priced, quoted), also the backfill
 *   wg locations generate quest:…|chapter:…|<campaign>
 *                                PAID: each quest's location and a point of interest per place its scenes go to (the
 *                                campaign page's regions and places, the GM's scene-location notes, Explore mode),
 *                                priced like the builds' process-locations / process-pois, also the backfill
 *   wg backfill <campaign>       PAID: all of the paid passes above that a world is missing, quoted together
 *
 * Every paid run sends the quote it confirmed as maxCredits: if the world changed since, the route refuses
 * (PRICE_CHANGED) instead of charging more.
 */

const LONG = 6 * 60 * 1000;

// --scene / --place / --map: only part of the quest (the server's rules: lib/author/repaintScope.js)
const SCENE_FLAG = { name: 'scene', type: 'list', split: true, summary: 'only this scene\'s places (repeatable or comma-separated: --scene 1,2). A place in scope changes everywhere it shows; the answer lists the other scenes it shows in (elsewhere)' };
const PLACE_FLAG = { name: 'place', type: 'list', summary: 'only this place, by its name as the quote lists it (repeatable; letter case and a leading "the" aside). With --scene, both narrow' };

function scopeBody(ctx, namesFlag = 'place') {
  const out = {};
  if (ctx.flags.scene !== undefined) {
    const list = [].concat(ctx.flags.scene).map((v) => String(v).trim()).filter(Boolean);
    const nums = list.map(Number);
    if (!list.length || nums.some((n) => !Number.isInteger(n) || n < 1)) throw usage('--scene takes scene numbers: --scene 1 or --scene 1,2');
    out.scenes = [...new Set(nums)];
  }
  if (ctx.flags[namesFlag] !== undefined) {
    const list = [].concat(ctx.flags[namesFlag]).map((v) => String(v).trim()).filter(Boolean);
    if (!list.length) throw usage(`--${namesFlag} takes a name`);
    out.places = [...new Set(list)];
  }
  return out;
}

/** How a scope reads in a confirmation: "scenes 1, 2 only", plus where else what it changes shows. */
function scopeWords(scope, elsewhere) {
  if (!scope) return '';
  const parts = [];
  if (scope.scenes) parts.push(`scene${scope.scenes.length > 1 ? 's' : ''} ${scope.scenes.join(', ')}`);
  if (scope.places) parts.push(scope.places.map((p) => `"${p}"`).join(', '));
  const also = (elsewhere || []).map((e) => `${e.place || e.battleMap} also shows in scene${e.scenes.length > 1 ? 's' : ''} ${e.scenes.join(', ')} and changes there too`);
  return ` (${parts.join(', ')} only${also.length ? `; ${also.join('; ')}` : ''})`;
}

const placeBody = (a, extra = {}) => ({ campaignName: a.campaign, mapName: a.mapName, questId: a.questId, sceneNumber: a.sceneNumber, branchIndex: a.branchIndex, ...extra });

const placesPick = {
  name: 'places pick',
  summary: 'FREE: the Step Inside place pass on a branch: which section paintings become Look places and what can be found in them (the same pass AI builds run). On a section address it is your own pick: that painting becomes a Look place with fresh finds, replacing its old place (3 Look places per quest). Needs section paintings first. A game never starts inside a place: the campaign\'s opening section (first chapter, first quest, scene 1, section 0) is refused on a pick and skipped on a branch',
  cost: 'free',
  scope: 'edit',
  args: [{ name: 'branch-or-section-address', required: true }],
  flags: [],
  examples: ['wg places pick branch:ember-vale/act1_ch1/Main-1/3#0', 'wg places pick section:ember-vale/act1_ch1/Main-1/3#0/1'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['branch', 'section']);
    const r = await ctx.api().request('POST', `${WB}/author/places`, {
      body: placeBody(a, a.kind === 'section' ? { sectionIndex: a.sectionIndex } : {}),
      timeoutMs: LONG,
      retries: 0,
    });
    ctx.out.cost({ charged: 0, free: true });
    // a game never starts inside a place: the route skips the opening section on a branch pass and says so
    for (const s of r.skipped || []) ctx.out.diag('warn', s.code || 'OPENING_SECTION', `section ${s.sectionIndex}${s.sectionId ? ` (${s.sectionId})` : ''} skipped: ${s.reason}`, formatAddress({ ...a, kind: 'section', sectionIndex: s.sectionIndex }));
    return { address: formatAddress(a), written: r.written, places: r.places, ...(r.skipped ? { skipped: r.skipped } : {}) };
  },
};

const placesRemove = {
  name: 'places remove',
  summary: 'FREE: take a section\'s Step Inside place off (a place that contradicts the story, or to free one of the quest\'s 3 Look places)',
  cost: 'free',
  scope: 'edit',
  args: [{ name: 'section-address', required: true }],
  flags: [],
  examples: ['wg places remove section:ember-vale/act1_ch1/Main-1/1#0/2'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['section']);
    const r = await ctx.api().request('POST', `${WB}/author/places`, {
      body: placeBody(a, { sectionIndex: a.sectionIndex, remove: true }),
      timeoutMs: LONG,
      retries: 0,
    });
    ctx.out.cost({ charged: 0, free: true });
    return { address: formatAddress(a), removed: r.removed, places: r.places };
  },
};

const backdropsPaint = {
  name: 'backdrops paint',
  summary: 'PAID: the quest\'s stage backdrops, one wide painting per distinct place (sectionLocation or the location), linked onto every section there (4 per backdrop painted, quoted; unpainted ones are refunded)',
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'quest-address', required: true }],
  flags: [
    { name: 'repaint', type: 'boolean', summary: `paint every place again in the world's current look, even one that has a backdrop (${PRICE['author/backdrops:each']} each, like a new one). Every backdrop a section showed is kept: wg backdrops restore puts back the one before, --original the first one, --to <url> any one. Not resumable: if this call loses its answer, check the backdrops instead of running it again` },
    { name: 'again', type: 'boolean', summary: 'with --repaint: repaint even though the same repaint finished in the last 30 minutes (otherwise refused, REPAINTED_RECENTLY, with that answer). Only when the human has seen it and wants another' },
    SCENE_FLAG,
    PLACE_FLAG,
    ...PAID_FLAGS,
  ],
  examples: [
    'wg backdrops paint quest:ember-vale/act1_ch1/Main-1 --quote',
    'wg backdrops paint quest:ember-vale/act1_ch1/Main-1 --repaint --quote',
    'wg backdrops paint quest:ember-vale/act1_ch1/Main-1 --repaint --scene 1,2 --quote',
    'wg backdrops paint quest:ember-vale/act1_ch1/Main-1 --repaint --place "The Owl and Ember" --quote',
  ],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['quest']);
    const repaint = !!ctx.flags.repaint;
    if (ctx.flags.again && !repaint) throw usage('--again is for --repaint');
    // Quest ids repeat per chapter: the chapter's mapName keeps this to one quest.
    const body = { campaignName: a.campaign, mapName: a.mapName, questId: a.questId, ...(repaint ? { repaint: true } : {}), ...(repaint && ctx.flags.again ? { again: true } : {}), ...scopeBody(ctx) };
    const dry = await ctx.api().request('POST', `${WB}/author/backdrops`, { body: { ...body, dryRun: true } });
    const toPaint = (dry.places || []).length;
    // repaint: the places that had a backdrop and get a new one (the rest had none)
    const again = repaint ? { repainting: dry.repainting || [] } : {};
    // a scope: what it covers, and the other scenes its places show in (they change there too)
    const scoped = dry.scope ? { scope: dry.scope, ...(dry.elsewhere ? { elsewhere: dry.elsewhere } : {}) } : {};
    if (toPaint === 0 && !dry.unlinked) {
      const note = dry.scope ? (repaint ? 'no place in that scope to paint' : 'every place in that scope already has a backdrop') : repaint ? 'the quest has no places to paint' : 'every place already has a backdrop';
      return { address: formatAddress(a), ...scoped, places: [], painted: 0, note };
    }
    if (toPaint > 0) {
      const quote = { quoted: dry.quoted || 0, ...(await accountState(ctx)) };
      const where = `${formatAddress(a)}${scopeWords(dry.scope, dry.elsewhere)}`;
      const what = `${plural(toPaint, 'stage backdrop')} for ${where}${repaint ? `, ${again.repainting.length} of them painted again` : ''}`;
      if (!confirmSpend(ctx, quote, { what })) return { address: formatAddress(a), ...scoped, places: dry.places, ...again, quote: quote.quoted, spent: false };
    }
    // Nothing to paint but sections still to link: linking is free, no confirmation.
    const r = await ctx.api().request('POST', `${WB}/author/backdrops`, { body: { ...body, maxCredits: dry.quoted || 0 }, timeoutMs: LONG, retries: 0 });
    ctx.out.cost({ charged: r.cost ? r.cost.credits : null });
    if (toPaint > 0) await reportBalance(ctx, typeof r.creditsRemaining === 'number' ? r.creditsRemaining : undefined);
    return { address: formatAddress(a), ...scoped, places: r.places, ...(repaint ? { repainting: r.repainting || again.repainting } : {}), painted: r.painted, linked: r.linked, failed: r.failed };
  },
};

const backdropsRestore = {
  name: 'backdrops restore',
  summary: 'FREE: put back stage backdrops a repaint replaced (wg backdrops paint --repaint), on every section of the quest. No backdrop a section showed is ever lost: by default each gets back the one the last repaint or restore replaced (the two swap, so restoring again undoes it); --original the one from before the first repaint; --to <url> any one it kept. --dry-run counts them and lists what each place kept (places[].kept)',
  cost: 'free',
  scope: 'edit',
  args: [{ name: 'quest-address', required: true }],
  flags: [
    { name: 'original', type: 'boolean', summary: 'put back the backdrop each section had before the first repaint' },
    { name: 'to', type: 'string', summary: 'put back this backdrop (its exact url, from --dry-run places[].kept) on the sections that kept it' },
    { name: 'dry-run', type: 'boolean', summary: 'only count the sections it would change and list what each place kept; change nothing' },
    { ...SCENE_FLAG, summary: 'only the places this scene shows (repeatable or comma-separated: --scene 1,2); a place put back changes everywhere it shows' },
    { ...PLACE_FLAG, summary: 'only this place, by its name as the dry run lists it (repeatable). With --scene, both narrow' },
  ],
  examples: [
    'wg backdrops restore quest:ember-vale/act1_ch1/Main-1 --dry-run',
    'wg backdrops restore quest:ember-vale/act1_ch1/Main-1 --scene 2',
    'wg backdrops restore quest:ember-vale/act1_ch1/Main-1',
    'wg backdrops restore quest:ember-vale/act1_ch1/Main-1 --original',
  ],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['quest']);
    const to = ctx.flags.to;
    if (to !== undefined && (typeof to !== 'string' || !to)) throw usage('--to needs a backdrop url (wg backdrops restore … --dry-run lists them)');
    if (to !== undefined && ctx.flags.original) throw usage('--original and --to cannot be combined');
    const kind = ctx.flags.original ? { original: true } : to !== undefined ? { to } : {};
    const body = { campaignName: a.campaign, mapName: a.mapName, questId: a.questId, ...kind, ...scopeBody(ctx), ...(ctx.flags['dry-run'] ? { dryRun: true } : {}) };
    const r = await ctx.api().request('POST', `${WB}/author/backdrops-restore`, { body, timeoutMs: LONG, retries: 0 });
    ctx.out.cost({ charged: 0, free: true });
    const kept = { ...(r.scope ? { scope: r.scope, ...(r.elsewhere ? { elsewhere: r.elsewhere } : {}) } : {}), ...(Array.isArray(r.places) ? { places: r.places } : {}) };
    if (!r.restorable) {
      const note = ctx.flags.original ? 'no section has a backdrop from before a repaint to put back (or it shows it already)'
        : to !== undefined ? 'every section that kept that backdrop shows it already' : 'no section has an earlier backdrop to put back';
      return { address: formatAddress(a), ...kind, restorable: 0, restored: 0, ...kept, note };
    }
    const scopeOnly = r.scope ? { scope: r.scope, ...(r.elsewhere ? { elsewhere: r.elsewhere } : {}) } : {};
    return { address: formatAddress(a), ...kind, ...scopeOnly, restorable: r.restorable, restored: r.restored || 0, ...(r.dryRun ? { dryRun: true, ...kept } : {}) };
  },
};

// A world-wide backfill paints one map after another (two text calls and an image each).
const VERY_LONG = 30 * 60 * 1000;

const battleMapsPaint = {
  name: 'battlemaps paint',
  aliases: ['battle-maps paint'],
  summary: 'PAID: battle maps for the combat branches (enemies listed, or combat hard to avoid) of a quest, a chapter or the whole world, one top-down map per place in the world\'s look, shown by the arena\'s Map face and the battle backdrop (5 per map painted, quoted; unpainted ones are refunded; branches at a place that has one are linked free). Backfills older worlds too',
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'quest-chapter-or-campaign-address', required: true }],
  flags: [
    { name: 'repaint', type: 'boolean', summary: `also paint again, in the world's current look, every map the combat branches show (${PRICE['author/battle-maps:each']} each, like a new one): the same map and name with a new image, the old one kept as a version (wg image use <previousVersionId> from this answer puts it back). A map another world uses too is left alone; one this world's other quests show too changes there as well (the quote lists them: repaint[].alsoChanges). Not resumable: if this call loses its answer, run it again without --again: it is refused and gives back the earlier answer` },
    { name: 'again', type: 'boolean', summary: 'with --repaint: repaint even though the same repaint finished in the last 30 minutes (otherwise refused, REPAINTED_RECENTLY, with that answer). Only when the human has seen it and wants another' },
    { ...SCENE_FLAG, summary: 'with --repaint on a quest: only the maps this scene\'s fights show (repeatable or comma-separated: --scene 2,3). No new map is painted in that run. A map changes everywhere it shows: repaint[].alsoInScenes and alsoChanges list the rest' },
    { name: 'map', type: 'list', summary: 'with --repaint: only this map, by its name or its place as the quote lists them (repeatable). With --scene, both narrow' },
    ...PAID_FLAGS,
  ],
  examples: [
    'wg battlemaps paint quest:ember-vale/act1_ch1/Main-1 --quote',
    'wg battlemaps paint quest:ember-vale/act1_ch1/Main-1 --repaint --scene 2 --quote',
    'wg battlemaps paint ember-vale --quote',
    'wg battlemaps paint campaign:ember-vale',
    'wg battlemaps paint chapter:ember-vale/act1_ch1 --repaint --quote',
  ],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['quest', 'chapter', 'campaign']);
    // chapter:<camp>/act1/ch2 has no mapName in it: the chapter is looked up
    const mapName = a.kind === 'quest' ? a.mapName : a.kind === 'chapter' ? (a.mapName || (await chapterOf(ctx, a)).mapName) : null;
    const repaint = !!ctx.flags.repaint;
    if (ctx.flags.again && !repaint) throw usage('--again is for --repaint');
    const scope = scopeBody(ctx, 'map');
    if ((scope.scenes || scope.places) && !repaint) throw usage('--scene and --map pick maps to paint again: add --repaint');
    if (scope.scenes && a.kind !== 'quest') throw usage('--scene needs a quest address (quest:<campaign>/<chapter>/<quest>): scene numbers are a quest\'s');
    const body = {
      ...scope,
      campaignName: a.campaign,
      ...(mapName ? { mapName } : {}),
      ...(a.kind === 'quest' ? { questId: a.questId } : {}),
      ...(repaint ? { repaint: true } : {}),
      ...(repaint && ctx.flags.again ? { again: true } : {}),
    };
    const dry = await ctx.api().request('POST', `${WB}/author/battle-maps`, { body: { ...body, dryRun: true } });
    const newMaps = (dry.places || []).length;
    const again = repaint ? (dry.repaint || []).length : 0;
    const toPaint = newMaps + again;
    const summary = { address: formatAddress(a), ...(dry.scope ? { scope: dry.scope } : {}), combatBranches: dry.combatBranches, covered: dry.covered };
    // repaint: the maps painted again, and the ones left alone (another world uses them too)
    const repaintView = (x) => (repaint ? { repaint: x.repaint || [], ...((x.repaintSkipped || []).length ? { repaintSkipped: x.repaintSkipped } : {}) } : {});
    if (toPaint === 0 && !dry.linkable) {
      const note = !dry.combatBranches ? 'no combat branches (list enemies, or set combatAvoidanceLikelihood none/low)'
        : dry.scope ? 'no battle map in that scope that this world alone uses to paint again'
          : repaint ? 'no battle map here that this world alone uses to paint again' : 'every combat branch already has a battle map';
      return { ...summary, places: [], ...repaintView(dry), painted: 0, note };
    }
    if (toPaint > 0) {
      const quote = { quoted: dry.quoted || 0, ...(await accountState(ctx)) };
      // a map is repainted in place: this world's other branches that show it change too, and the human hears so
      const also = repaint ? (dry.repaint || []).reduce((n, m) => n + (Array.isArray(m.alsoChanges) ? m.alsoChanges.length : 0), 0) : 0;
      const what = repaint
        ? `${plural(toPaint, 'battle map')} for ${formatAddress(a)}${scopeWords(dry.scope, (dry.repaint || []).filter((m) => m.alsoInScenes).map((m) => ({ battleMap: m.battleMap, scenes: m.alsoInScenes })))}, ${again} of them painted again${also ? `; they also change in ${also} other branch${also === 1 ? '' : 'es'} of this world that show them: repaint[].alsoChanges` : ''}`
        : `${plural(toPaint, 'battle map')} for ${formatAddress(a)}`;
      if (!confirmSpend(ctx, quote, { what })) return { ...summary, places: dry.places, ...repaintView(dry), linkable: dry.linkable, quote: quote.quoted, spent: false };
    }
    // Nothing to paint but branches to link to a map the world has: free, no confirmation.
    const r = await ctx.api().request('POST', `${WB}/author/battle-maps`, { body: { ...body, maxCredits: dry.quoted || 0 }, timeoutMs: body.questId ? LONG : VERY_LONG, retries: 0 });
    ctx.out.cost({ charged: r.cost ? r.cost.credits : null });
    if (toPaint > 0) await reportBalance(ctx, typeof r.creditsRemaining === 'number' ? r.creditsRemaining : undefined);
    // each repainted map's old image is a version: wg image use <previousVersionId> puts it back
    const repainted = repaint ? { repainted: r.repainted || [], ...((r.repaintSkipped || []).length ? { repaintSkipped: r.repaintSkipped } : {}) } : {};
    return { ...summary, places: r.places, painted: r.painted, linked: r.linked, failed: r.failed, ...repainted };
  },
};

const chapterMapPaint = {
  name: 'chaptermap paint',
  aliases: ['chapter-map paint', 'chaptermaps paint', 'chapter-maps paint'],
  summary: 'PAID: the painted chapter map the quest map ("The road ahead") shows, for one chapter or every chapter of the world that has none, in the world\'s look, with each quest\'s pin put where the quest begins (4 per map painted, the builds\' chapter image price, quoted; unpainted ones are refunded). Without one players see the Terra Incognita placeholder. --pins also re-places the pins on maps that exist (free). Backfills older worlds too',
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'chapter-or-campaign-address', required: true }],
  flags: [{ name: 'pins', type: 'boolean', summary: 're-place the quest pins on chapters that already have a map (free)' }, ...PAID_FLAGS],
  examples: [
    'wg chaptermap paint ember-vale --quote',
    'wg chaptermap paint chapter:ember-vale/act1_ch1',
    'wg chaptermap paint ember-vale --pins',
  ],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['chapter', 'campaign']);
    const mapName = a.kind === 'chapter' ? (a.mapName || (await chapterOf(ctx, a)).mapName) : null;
    const body = { campaignName: a.campaign, ...(mapName ? { mapName } : {}), ...(ctx.flags.pins ? { pins: true } : {}) };
    const dry = await ctx.api().request('POST', `${WB}/author/chapter-maps`, { body: { ...body, dryRun: true } });
    const toPaint = (dry.toPaint || []).length;
    const toPin = (dry.toPin || []).length;
    const toLink = (dry.toLink || []).length;
    const summary = { address: formatAddress(a), chapters: dry.chapters, covered: dry.covered };
    if (toPaint === 0 && toPin === 0 && toLink === 0) return { ...summary, toPaint: [], painted: 0, note: 'every chapter already has a map (--pins re-places its quest pins, free)' };
    if (toPaint > 0) {
      const quote = { quoted: dry.quoted || 0, ...(await accountState(ctx)) };
      if (!confirmSpend(ctx, quote, { what: `${plural(toPaint, 'chapter map')} for ${formatAddress(a)}` })) return { ...summary, toPaint: dry.toPaint, toPin: dry.toPin, quote: quote.quoted, spent: false };
    }
    // Only pins to re-place on maps that exist, or a location entry's map to link: free, no confirmation.
    const r = await ctx.api().request('POST', `${WB}/author/chapter-maps`, { body: { ...body, maxCredits: dry.quoted || 0 }, timeoutMs: mapName ? LONG : VERY_LONG, retries: 0 });
    ctx.out.cost({ charged: r.cost ? r.cost.credits : null });
    if (toPaint > 0) await reportBalance(ctx, typeof r.creditsRemaining === 'number' ? r.creditsRemaining : undefined);
    if (r.painted) ctx.out.next(`wg validate ${a.campaign}`);
    return { ...summary, toPaint: r.toPaint, painted: r.painted, failed: r.failed, linked: r.linked, pinsPlaced: r.pinsPlaced, pinsByModel: r.pinsByModel, maps: r.maps };
  },
};

const locationsGenerate = {
  name: 'locations generate',
  aliases: ['location generate', 'pois generate'],
  summary: `PAID: each quest's location and a point of interest per place its scenes go to, for a quest, a chapter or the whole world: the campaign page's regions and places, the GM's notes on the scene's location (secrets, crowd, hidden features) and the place Explore mode opens on. A location costs ${PRICE['author/locations:location']} with its painting, a point of interest ${PRICE['author/locations:poi']}, or ${PRICE['author/locations:poi-text']} when the scene painting of that place is its picture (quoted; what is not made is refunded). Branches and quests are linked to them free. Backfills older worlds too`,
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'quest-chapter-or-campaign-address', required: true }],
  flags: [...PAID_FLAGS],
  examples: [
    'wg locations generate ember-vale --quote',
    'wg locations generate quest:ember-vale/act1_ch1/Main-1',
  ],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['quest', 'chapter', 'campaign']);
    const mapName = a.kind === 'quest' ? a.mapName : a.kind === 'chapter' ? (a.mapName || (await chapterOf(ctx, a)).mapName) : null;
    const body = { campaignName: a.campaign, ...(mapName ? { mapName } : {}), ...(a.kind === 'quest' ? { questId: a.questId } : {}) };
    const dry = await ctx.api().request('POST', `${WB}/author/locations`, { body: { ...body, dryRun: true } });
    const summary = { address: formatAddress(a), locations: dry.locations, pois: dry.pois, poisToPaint: dry.poisToPaint, toLink: dry.toLink };
    if (!(dry.quests || []).length) return { ...summary, made: [], note: 'every quest already has its location and every place its point of interest' };
    if ((dry.quoted || 0) > 0) {
      const quote = { quoted: dry.quoted, ...(await accountState(ctx)) };
      if (!confirmSpend(ctx, quote, { what: `${plural(dry.locations, 'quest location')} and ${plural(dry.pois, 'other place')} for ${formatAddress(a)}` })) return { ...summary, quests: dry.quests, quote: quote.quoted, spent: false };
    }
    const r = await ctx.api().request('POST', `${WB}/author/locations`, { body: { ...body, maxCredits: dry.quoted || 0 }, timeoutMs: VERY_LONG, retries: 0 });
    ctx.out.cost({ charged: r.cost ? r.cost.credits : null });
    if ((dry.quoted || 0) > 0) await reportBalance(ctx, typeof r.creditsRemaining === 'number' ? r.creditsRemaining : undefined);
    return { ...summary, locationsCreated: r.locationsCreated, poisCreated: r.poisCreated, imagesPainted: r.imagesPainted, branchesLinked: r.branchesLinked, failed: r.failed, made: r.made };
  },
};

/**
 * wg backfill: every part above that a world is missing, quoted together (each part's own dry run), one confirmation
 * for the total, then each part through its own route (each charges what it paints and refunds the rest).
 */
// (battle maps belong to the grid battle mode, which is switched off for now: snapshots/tactics/pause.js)
const BACKFILL_PARTS = ['chaptermaps', ...(GRID_PAUSED ? [] : ['battlemaps']), 'backdrops', 'locations'];

async function questsOf(ctx, campaign) {
  const r = await ctx.api().get(`${WB}/list-quests`, { query: { campaignName: campaign } });
  return (r.quests || []).filter((q) => q.mapName && q.id).map((q) => ({ mapName: q.mapName, questId: q.id }));
}

const questLabel = (body) => (body.questId ? { quest: `${body.mapName}/${body.questId}` } : {});

const backfill = {
  name: 'backfill',
  summary: `PAID: the player-visible things the AI builds make that a world written with wg is missing, quoted together first: chapter maps with their quest pins (${PRICE['author/chapter-maps:each']} each), stage backdrops per quest (${PRICE['author/backdrops:each']} each), quest locations and points of interest (${PRICE['author/locations:location']} and ${PRICE['author/locations:poi']}, or ${PRICE['author/locations:poi-text']} with the scene painting reused). One confirmation for the total; each part runs with its own quote as its ceiling and refunds what it did not make. --only picks parts`,
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'campaign', required: true }],
  flags: [{ name: 'only', type: 'string', summary: `comma list of ${BACKFILL_PARTS.join(', ')}` }, ...PAID_FLAGS],
  examples: ['wg backfill ember-vale --quote', 'wg backfill ember-vale --only chaptermaps,backdrops'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['campaign']);
    const asked = ctx.flags.only ? String(ctx.flags.only).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean) : BACKFILL_PARTS;
    // (an older guide's "--only chaptermaps,battlemaps" still runs: the maps are left out and the reason is said)
    const only = asked.filter((p) => p !== 'battlemaps' || !GRID_PAUSED);
    if (only.length < asked.length) ctx.out.diag('warn', 'GRID_OFF', GRID_OFF_NOTE);
    const bad = only.filter((p) => !BACKFILL_PARTS.includes(p));
    if (bad.length) throw usage(`wg backfill --only takes ${BACKFILL_PARTS.join(', ')} (not ${bad.join(', ')})`);
    const campaignName = a.campaign;
    const parts = [];
    const dryRun = async (route, body) => {
      try {
        return await ctx.api().request('POST', `${WB}/${route}`, { body: { ...body, dryRun: true } });
      } catch (e) {
        if (e && e.exit === EXIT.NOT_FOUND) return null; // nothing of that kind in this world (no chapters, no scenes)
        throw e;
      }
    };
    if (only.includes('chaptermaps')) {
      const d = await dryRun('author/chapter-maps', { campaignName });
      if (d && ((d.toPaint || []).length || (d.toLink || []).length)) parts.push({ part: 'chaptermaps', route: 'author/chapter-maps', body: { campaignName }, count: d.toPaint.length, quoted: d.quoted || 0, what: d.toPaint });
    }
    if (only.includes('battlemaps')) {
      const d = await dryRun('author/battle-maps', { campaignName });
      if (d && ((d.places || []).length || d.linkable)) parts.push({ part: 'battlemaps', route: 'author/battle-maps', body: { campaignName }, count: (d.places || []).length, quoted: d.quoted || 0, what: (d.places || []).map((p) => p.place) });
    }
    if (only.includes('backdrops')) {
      for (const q of await questsOf(ctx, campaignName)) {
        const body = { campaignName, mapName: q.mapName, questId: q.questId };
        const d = await dryRun('author/backdrops', body);
        if (d && ((d.places || []).length || d.unlinked)) parts.push({ part: 'backdrops', route: 'author/backdrops', body, count: (d.places || []).length, quoted: d.quoted || 0, what: d.places || [] });
      }
    }
    if (only.includes('locations')) {
      const d = await dryRun('author/locations', { campaignName });
      if (d && (d.quests || []).length) {
        parts.push({ part: 'locations', route: 'author/locations', body: { campaignName }, count: (d.locations || 0) + (d.pois || 0), quoted: d.quoted || 0, what: (d.quests || []).flatMap((q) => [...(q.location ? [q.location] : []), ...(q.pois || []).map((p) => p.place)]) });
      }
    }
    const plan = parts.map((p) => ({ part: p.part, ...questLabel(p.body), paint: p.count, quoted: p.quoted, what: p.what }));
    const total = parts.reduce((s, p) => s + p.quoted, 0);
    if (!parts.length) return { campaign: campaignName, plan: [], painted: 0, note: 'nothing to backfill: every chapter has a map, every place a backdrop and every quest its locations' };
    if (parts.some((p) => p.count > 0)) {
      const quote = { quoted: total, ...(await accountState(ctx)) };
      if (!confirmSpend(ctx, quote, { what: `the backfill of ${campaignName} (${plan.map((p) => `${p.paint} ${p.part}`).join(', ')})` })) return { campaign: campaignName, plan, quote: total, spent: false };
    }
    const results = [];
    let charged = 0;
    for (const p of parts) {
      try {
        // Each part's own quote is its ceiling: a world that changed since the quote is refused, never charged more.
        const r = await ctx.api().request('POST', `${WB}/${p.route}`, { body: { ...p.body, maxCredits: p.quoted }, timeoutMs: VERY_LONG, retries: 0 });
        const credits = (r.cost && r.cost.credits) || 0;
        charged += credits;
        const made = p.part === 'locations' ? (r.locationsCreated || 0) + (r.poisCreated || 0) : r.painted || 0;
        results.push({
          part: p.part, ...questLabel(p.body), painted: made, failed: r.failed || 0,
          ...(r.linked !== undefined ? { linked: r.linked } : {}), ...(r.pinsPlaced !== undefined ? { pinsPlaced: r.pinsPlaced } : {}), credits,
        });
      } catch (e) {
        // One part failing (its route refunds what it did not paint) never stops the others.
        ctx.out.diag('warn', 'BACKFILL_PART_FAILED', `${p.part}${p.body.questId ? ` ${p.body.mapName}/${p.body.questId}` : ''}: ${e && e.message}`);
        results.push({ part: p.part, ...questLabel(p.body), painted: 0, error: (e && e.code) || 'FAILED' });
      }
    }
    ctx.out.cost({ charged });
    await reportBalance(ctx);
    ctx.out.next(`wg validate ${campaignName}`);
    return { campaign: campaignName, plan, results, painted: results.reduce((s, r) => s + (r.painted || 0), 0) };
  },
};

const battleMapsTactics = {
  name: 'battlemaps tactics',
  aliases: ['battle-maps tactics'],
  summary: 'FREE: Tactics boards for the battle maps a quest, a chapter or the whole world shows (only maps this world alone uses): each painting read square by square by AI vision (ground, rough, water, low cover, tall cover, walls), checked, and saved on its map, so fights there can play on the move-and-fight board. About 2 cents a map at our cost (--quote counts them). Maps painted with wg battlemaps paint get theirs automatically; this lays out older maps, or reads again with --again. --layout <file> saves a hand-made layout on the one map named with --map',
  cost: 'free',
  scope: 'edit',
  args: [{ name: 'quest-chapter-or-campaign-address', required: true }],
  flags: [
    { name: 'quote', type: 'boolean', summary: 'only list the maps to read and what it costs us; read nothing' },
    { name: 'again', type: 'boolean', summary: 'read again even maps whose layout was read from the painting they show now' },
    { name: 'map', type: 'list', summary: 'only this map, by its name (repeatable)' },
    { name: 'layout', type: 'string', summary: 'a JSON file with a hand-made layout ({ cells: [16 rows], spawns: { heroes, foes } }) for the one map named with --map; checked before it is saved' },
  ],
  examples: [
    'wg battlemaps tactics ember-vale --quote',
    'wg battlemaps tactics ember-vale',
    'wg battlemaps tactics quest:ember-vale/act1_ch1/Main-1 --map "forest ford" --again',
    'wg battlemaps tactics ember-vale --map "forest ford" --layout ford.json',
  ],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['quest', 'chapter', 'campaign']);
    const mapName = a.kind === 'quest' ? a.mapName : a.kind === 'chapter' ? (a.mapName || (await chapterOf(ctx, a)).mapName) : null;
    const maps = ctx.flags.map ? [].concat(ctx.flags.map).flatMap((m) => String(m).split(',')).map((m) => m.trim()).filter(Boolean) : null;
    let layout = null;
    if (ctx.flags.layout) {
      if (!maps || maps.length !== 1) throw usage('--layout goes on exactly one map: name it with --map');
      try {
        layout = JSON.parse(ctx.readInput(ctx.flags.layout));
      } catch (err) {
        throw usage(`--layout: not a JSON file (${err.message})`);
      }
    }
    const body = {
      campaignName: a.campaign,
      ...(mapName ? { mapName } : {}),
      ...(a.kind === 'quest' ? { questId: a.questId } : {}),
      ...(maps ? { maps } : {}),
      ...(ctx.flags.again ? { again: true } : {}),
    };
    if (layout) {
      const r = await ctx.api().request('POST', `${WB}/author/battle-map-tactics`, { body: { ...body, layout } });
      ctx.out.cost({ charged: 0, free: true });
      return { address: formatAddress(a), results: r.results };
    }
    const dry = await ctx.api().request('POST', `${WB}/author/battle-map-tactics`, { body: { ...body, dryRun: true } });
    const summary = { address: formatAddress(a), quote: dry.quote };
    if (ctx.flags.quote || !dry.quote?.maps) {
      ctx.out.cost({ charged: 0, free: true });
      return { ...summary, laidOut: 0, ...(dry.quote?.maps ? {} : { note: 'every battle map here that this world alone uses already has a board from the painting it shows' }) };
    }
    const r = await ctx.api().request('POST', `${WB}/author/battle-map-tactics`, { body, timeoutMs: VERY_LONG, retries: 0 });
    ctx.out.cost({ charged: 0, free: true });
    return { ...summary, laidOut: r.laidOut, failed: r.failed, results: r.results };
  },
};

const battleMapsViews = {
  name: 'battlemaps views',
  aliases: ['battle-maps views'],
  summary: `PAID: fight views for the battle maps a quest, a chapter or the whole world shows (only maps this world alone uses and that have a Tactics board): three eye-level paintings of each map's place, made from its own painting with nobody in them (from behind cover, from the high ground, from the foes' side). At a special moment of a Tactics fight there (a crit, the last foe, a dive into cover, a climb) the Game Master may show one for a few seconds in the board's place. ${PRICE['author/battle-map-views:per-map']} per map (3 views), quoted; views not painted are refunded. A map whose views were made from the painting it shows now is skipped unless --again. A server with fight views switched off answers NOT_AVAILABLE and charges nothing`,
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'quest-chapter-or-campaign-address', required: true }],
  flags: [
    { name: 'map', type: 'string', summary: 'only this battle map, by its name (the quote lists them)' },
    { name: 'again', type: 'boolean', summary: `paint all three views again, even for maps that have them for the painting they show now (${PRICE['author/battle-map-views:per-map']} each)` },
    ...PAID_FLAGS,
  ],
  examples: [
    'wg battlemaps views ember-vale --quote',
    'wg battlemaps views quest:ember-vale/act1_ch1/Main-1',
    'wg battlemaps views ember-vale --map "forest ford" --again --quote',
  ],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['quest', 'chapter', 'campaign']);
    const mapName = a.kind === 'quest' ? a.mapName : a.kind === 'chapter' ? (a.mapName || (await chapterOf(ctx, a)).mapName) : null;
    const one = ctx.flags.map;
    if (one !== undefined && (typeof one !== 'string' || !one.trim())) throw usage('--map takes a battle map name');
    const body = {
      campaignName: a.campaign,
      ...(mapName ? { mapName } : {}),
      ...(a.kind === 'quest' ? { questId: a.questId } : {}),
      ...(one !== undefined ? { map: one.trim() } : {}),
      ...(ctx.flags.again ? { again: true } : {}),
    };
    const dry = await ctx.api().request('POST', `${WB}/author/battle-map-views`, { body: { ...body, dryRun: true } });
    const summary = {
      address: formatAddress(a),
      maps: dry.maps || 0,
      views: dry.views || 0,
      perMap: dry.perMap,
      toPaint: dry.toPaint || [],
      done: dry.done || [],
      ...((dry.noBoard || []).length ? { noBoard: dry.noBoard } : {}),
      ...((dry.shared || []).length ? { shared: dry.shared } : {}),
      ...((dry.missing || []).length ? { missing: dry.missing } : {}),
    };
    if (!dry.views) {
      const note = (dry.noBoard || []).length
        ? `nothing to paint; ${dry.noBoard.length} battle map(s) here have no Tactics board yet (wg battlemaps tactics lays them out, free), so no Tactics fight is played there`
        : 'every battle map here that this world alone uses and that has a Tactics board already has its fight views (--again paints them again)';
      return { ...summary, painted: 0, note };
    }
    const quote = { quoted: dry.quoted || 0, ...(await accountState(ctx)) };
    if (!confirmSpend(ctx, quote, { what: `${plural(dry.views, 'fight view')} for ${plural(dry.maps, 'battle map')} of ${formatAddress(a)}` })) return { ...summary, quote: quote.quoted, spent: false };
    const r = await ctx.api().request('POST', `${WB}/author/battle-map-views`, { body: { ...body, maxCredits: dry.quoted || 0 }, timeoutMs: body.questId ? LONG : VERY_LONG, retries: 0 });
    ctx.out.cost({ charged: r.cost ? r.cost.credits : null });
    await reportBalance(ctx, typeof r.creditsRemaining === 'number' ? r.creditsRemaining : undefined);
    return { ...summary, painted: r.painted, failed: r.failed, results: r.results };
  },
};

// The grid battle mode is switched off for now (snapshots/tactics/pause.js): its commands are not offered until it is back
module.exports = [placesPick, placesRemove, backdropsPaint, backdropsRestore, chapterMapPaint, locationsGenerate, backfill, ...(GRID_PAUSED ? [] : [battleMapsPaint, battleMapsTactics, battleMapsViews])];
