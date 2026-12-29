'use strict';

const { usage } = require('../exit');
const { formatAddress } = require('../address');
const { WB, addr, chapterOf } = require('../resolve');
const { PAID_FLAGS, accountState, confirmSpend, reportBalance } = require('../paid');
const { plural } = require('../util');
const BILLING = require('../snapshots/billing.json');

/**
 * wg fightpics <campaign|chapter|quest|scene|branch> [--force] [--quote]
 *   PAID (POST author/fight-pictures): a painted fight picture for each combat branch in scope: the branch's fight
 *   painting edited so its foes (up to 2 of its enemies, from their portraits, by exact name) lunge toward the viewer,
 *   in the W&G key-art look. When a quick fight starts in that branch the Game Master posts it to the chat once.
 *   priced each, quoted first; pictures not painted are refunded. A branch whose picture
 *   was made from the painting it shows now is skipped unless --force. The server paints 8 a request; wg runs again
 *   until the scope is done or the agreed price is spent.
 */

const LONG = 6 * 60 * 1000;
const MAX_RUNS = 40;
const each = () => (BILLING.routePrices && BILLING.routePrices['author/fight-pictures:each']) || 2;

/** The route's scope from an address: { campaignName, mapName?, questId?, sceneNumber?, branchIndex? }. */
async function scopeOf(ctx, a) {
  const out = { campaignName: a.campaign };
  if (a.kind === 'chapter') out.mapName = a.mapName || (await chapterOf(ctx, a)).mapName;
  if (a.kind === 'quest' || a.kind === 'scene' || a.kind === 'branch') {
    out.mapName = a.mapName;
    out.questId = a.questId;
  }
  if (a.kind === 'scene' || a.kind === 'branch') out.sceneNumber = Number(a.sceneNumber);
  if (a.kind === 'branch') out.branchIndex = Number(a.branchIndex);
  return out;
}

const fightPics = {
  name: 'fightpics',
  aliases: ['fight-pictures'],
  summary: `PAID: a painted fight picture for each combat branch of a world, chapter, quest, scene or branch: the branch's fight painting with up to 2 of its enemies (from their portraits, by exact name) lunging at the viewer, in the W&G key-art look. When a quick fight starts there the Game Master posts it to the chat once. ${each()} credits each; pictures not painted are refunded. A branch whose picture was made from the painting it shows now is skipped unless --force; a combat branch with no painting or no enemies is listed, never charged. New AI-built worlds get them automatically. A server with them switched off answers NOT_AVAILABLE and charges nothing`,
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'address', required: true }],
  flags: [
    { name: 'force', type: 'boolean', summary: `paint again even where a picture is ready for the painting the branch shows now (${each()} each)` },
    ...PAID_FLAGS,
  ],
  examples: [
    'wg fightpics ember-vale --quote',
    'wg fightpics quest:ember-vale/act1_ch1/Main-1',
    'wg fightpics branch:ember-vale/act1_ch1/Main-1/2#0 --force --quote',
  ],
  async run(ctx) {
    if (!ctx.args[0]) throw usage('wg fightpics takes a campaign, chapter, quest, scene or branch address');
    const a = addr(ctx, ctx.args[0], ['campaign', 'chapter', 'quest', 'scene', 'branch']);
    const body = { ...(await scopeOf(ctx, a)), ...(ctx.flags.force ? { force: true } : {}) };
    // No maxCredits: the route only quotes and spends nothing
    const dry = await ctx.api().request('POST', `${WB}/author/fight-pictures`, { body: { ...body, dryRun: true } });
    const summary = {
      address: formatAddress(a),
      pictures: dry.pictures || 0,
      perPicture: dry.perPicture,
      toPaint: dry.toPaint || [],
      done: dry.done || [],
      ...((dry.noPainting || []).length ? { noPainting: dry.noPainting } : {}),
      ...((dry.noEnemies || []).length ? { noEnemies: dry.noEnemies } : {}),
      ...((dry.busy || []).length ? { busy: dry.busy } : {}),
      ...((dry.boardFights || []).length ? { boardFights: dry.boardFights } : {}),
    };
    if (!dry.pictures) {
      const why = [];
      if ((dry.noPainting || []).length) why.push(`${dry.noPainting.length} combat branch(es) have no painting yet (wg image scene paints one)`);
      if ((dry.noEnemies || []).length) why.push(`${dry.noEnemies.length} combat branch(es) name no enemies`);
      if ((dry.busy || []).length) why.push(`${dry.busy.length} are being made by a cinematics job`);
      if ((dry.boardFights || []).length) why.push(`${dry.boardFights.length} combat branch(es) fight on the Tactics board (fightStyle tactical with a battle map), where no fight picture is shown`);
      return { ...summary, painted: 0, note: `nothing to paint: ${why.length ? why.join('; ') : 'every combat branch here has its fight picture (--force paints them again)'}` };
    }
    const quote = { quoted: dry.quoted || 0, ...(await accountState(ctx)) };
    if (!confirmSpend(ctx, quote, { what: `${plural(dry.pictures, 'fight picture')} for ${formatAddress(a)}` })) return { ...summary, quote: quote.quoted, spent: false };

    // The server paints a few a request: run until the scope is done, nothing more is painted, or the agreed price is spent
    // --force repaints only what was made before this quote, so the runs after the first never paint the same branch twice
    const runBody = body.force && dry.at ? { ...body, forceBefore: dry.at } : body;
    let budget = dry.quoted || 0;
    let charged = 0;
    let painted = 0;
    let failed = 0;
    let remaining = dry.pictures;
    let lastBalance;
    const results = [];
    for (let run = 0; run < MAX_RUNS && remaining > 0; run++) {
      const r = await ctx.api().request('POST', `${WB}/author/fight-pictures`, { body: { ...runBody, maxCredits: budget }, timeoutMs: LONG, retries: 0 });
      const spent = r.cost && typeof r.cost.credits === 'number' ? r.cost.credits : 0;
      charged += spent;
      budget = Math.max(0, budget - spent);
      painted += r.painted || 0;
      failed += r.failed || 0;
      results.push(...(r.results || []));
      if (typeof r.creditsRemaining === 'number') lastBalance = r.creditsRemaining;
      remaining = typeof r.remaining === 'number' ? r.remaining : 0;
      // a run that painted nothing would only repeat itself
      if (!r.painted) break;
    }
    ctx.out.cost({ charged });
    await reportBalance(ctx, lastBalance);
    return { ...summary, painted, failed, ...(remaining > 0 ? { remaining } : {}), results };
  },
};

/** wg explain fightpics */
function fightPicturesTopic() {
  return {
    what: 'A fight picture is one painted 16:9 picture of a combat branch\'s foes attacking toward the viewer in its own place (a first-person feel, the W&G key-art look, no heroes, no text). When a quick fight starts in that branch the Game Master posts it to the chat once, with the battle reveal.',
    madeFrom: 'The branch\'s fight painting (its first combat or ambush section\'s painting, else its location painting) and the portraits of up to 2 names from its enemies list, exactly as written. A combat branch without a painting or enemy names gets none.',
    price: `${each()} credits a picture, quoted before anything is spent; pictures not painted are refunded.`,
    builds: 'New AI-built worlds get one per combat branch automatically, in the build quote (the server\'s builderFightPictures switch turns that off).',
    stale: 'A repainted fight painting makes its picture stale: it is not shown, and wg fightpics paints it again. --force repaints a ready one.',
    read: 'wg get branch:<camp>/<chapter>/<quest>/<scene>#<b> --field fightPicture',
    commands: ['wg fightpics <campaign|chapter|quest|scene|branch> [--force]   (--quote only prices)'],
  };
}

module.exports = [fightPics];
module.exports.fightPicturesTopic = fightPicturesTopic;
