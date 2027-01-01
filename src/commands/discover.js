'use strict';

const BILLING = require('../snapshots/billing.json');
const { usage } = require('../exit');
const { formatAddress } = require('../address');
const { WB, addr, chapterOf, branchDoc } = require('../resolve');
const { submitBatch } = require('./author');

/**
 * wg discover: things to discover in the world's own paintings (section.examine + hotspots; the server's rules are
 * lib/gameplay/paintingExamine.js, its read lib/author/paintingDiscover.js).
 *
 *   section:…                     that painting: AI vision finds 3 to 5 things, writes each one's line, stores them
 *   quest:… | chapter:… | <camp>  the same for one painting in about every other scene
 *   section:… --things @t.json    the author's own things (a section.update, like the three below)
 *   section:… --say "<name>=<line>"  rewrite the line of one thing (repeatable)
 *   section:… --off / --on        never show them there / show them again
 *
 * No price of its own. A read never replaces things that are there unless --again.
 */

const VERY_LONG = 30 * 60 * 1000;
const SECTION_ONLY = ['things', 'say', 'off', 'on'];

const sectionTarget = (a) => ({ mapName: a.mapName, questId: a.questId, sceneNumber: a.sceneNumber, branchIndex: a.branchIndex, sectionIndex: a.sectionIndex });

function thingsFrom(ctx, spec) {
  const text = spec === '-' ? ctx.readInput('-') : /^\s*[[{]/.test(spec) ? spec : ctx.readInput(spec.replace(/^@/, ''));
  let value;
  try {
    value = JSON.parse(text);
  } catch (e) {
    throw usage(`--things is not valid JSON (${e.message})`);
  }
  const list = Array.isArray(value) ? value : value && (value.things || value.hotspots);
  if (!Array.isArray(list)) throw usage('--things takes a JSON list: [{"name":"old bell","x":0.42,"y":0.6,"tells":"…"}] (x and y: 0 to 1 across and down the painting)');
  return list;
}

/** "<name>=<line>" pairs onto the things that are there, by their exact names. */
function withLines(things, says) {
  const next = things.map((t) => ({ ...t }));
  for (const say of [].concat(says)) {
    const at = String(say).indexOf('=');
    const name = at > 0 ? String(say).slice(0, at).trim().toLowerCase() : '';
    const thing = next.find((t) => String(t.name).toLowerCase() === name);
    if (!thing) throw usage(`--say takes "<name>=<line>" with the name of a thing that is there: ${things.map((t) => t.name).join(', ') || '(none yet: run wg discover first)'}`);
    thing.tells = String(say).slice(at + 1).trim();
  }
  return next;
}

const discover = {
  name: 'discover',
  aliases: ['hotspots read', 'painting read'],
  summary: 'Things to discover in a painting. On a section: AI looks at its painting once, picks 3 to 5 things and writes a line for each; players see the painting glow, tap what catches the light, read the lines at once, and get 10 XP for all of them. On a quest, a chapter or the world: one painting in about every other scene. Your own things and lines: --things, --say. Never on more than one painting in a scene',
  cost: 'writing',
  scope: 'edit',
  args: [{ name: 'section-quest-chapter-or-campaign-address', required: true }],
  flags: [
    { name: 'quote', type: 'boolean', summary: 'show what is there and which paintings a run would look at; read nothing' },
    { name: 'again', type: 'boolean', summary: 'look at the painting anew, also where things are already placed (their lines are replaced; wg revert brings them back)' },
    { name: 'things', type: 'string', summary: 'your own things for this section: JSON, @file.json or - (stdin): 2 to 6 of { name, x, y, tells }, x and y from 0 to 1 across and down the painting' },
    { name: 'say', type: 'list', summary: 'rewrite one line: "<name>=<line>", 180 characters at most (repeatable)' },
    { name: 'off', type: 'boolean', summary: 'nothing to discover in this painting (its things are kept)' },
    { name: 'on', type: 'boolean', summary: 'show them again' },
    { name: 'dry-run', type: 'boolean', summary: 'with --things, --say, --on or --off: show the change, write nothing' },
  ],
  examples: [
    'wg discover section:ember-vale/act1_ch1/Main-1/1#0/1',
    'wg discover section:ember-vale/act1_ch1/Main-1/1#0/1 --say "old bell=Cold to the touch. It hums when you breathe on it."',
    'wg discover section:ember-vale/act1_ch1/Main-1/1#0/1 --off',
    'wg discover quest:ember-vale/act1_ch1/Main-1 --quote',
  ],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['section', 'quest', 'chapter', 'campaign']);
    const f = ctx.flags;
    const own = SECTION_ONLY.filter((name) => f[name] !== undefined);
    if (own.length && a.kind !== 'section') throw usage(`--${own[0]} needs a section address (section:…#0/1)`);
    if (f.off && own.length > 1) throw usage('--off goes alone');
    if (f.things !== undefined && f.say !== undefined) throw usage('--things already holds every line: leave out --say');

    if (own.length) {
      const data = f.off ? { examine: false } : { examine: true };
      if (f.things !== undefined) data.hotspots = thingsFrom(ctx, f.things);
      if (f.say !== undefined) {
        const section = ((await branchDoc(ctx, a)).sections || [])[a.sectionIndex];
        data.hotspots = withLines((section && section.hotspots) || [], f.say);
      }
      const r = await submitBatch(ctx, { campaign: a.campaign, ops: [{ op: 'section.update', target: sectionTarget(a), data }], note: 'wg discover', dryRun: f['dry-run'] });
      return { address: formatAddress(a), examine: data.examine, ...(data.hotspots ? { things: data.hotspots } : {}), ...r };
    }

    const mapName = a.mapName || (a.kind === 'chapter' ? (await chapterOf(ctx, a)).mapName : null);
    const body = {
      campaignName: a.campaign,
      ...(mapName ? { mapName } : {}),
      ...(a.questId ? { questId: a.questId } : {}),
      ...(a.kind === 'section' ? { sceneNumber: a.sceneNumber, branchIndex: a.branchIndex, sectionIndex: a.sectionIndex } : {}),
      ...(f.again ? { again: true } : {}),
      ...(f.quote ? { dryRun: true } : {}),
    };
    const r = await ctx.api().request('POST', `${WB}/author/hotspots`, { body, timeoutMs: VERY_LONG, retries: 0 });
    ctx.out.cost({ credits: 0, ...(f.quote || !r.written ? { free: true } : { writing: BILLING.writing }) });
    const paintings = (r.paintings || []).map(({ mapName: m, questId, sceneNumber, branchIndex, sectionIndex, ...p }) => ({
      address: formatAddress({ kind: 'section', campaign: a.campaign, mapName: m, questId, sceneNumber, branchIndex, sectionIndex }), ...p,
    }));
    const read = paintings.find((p) => p.status === 'read');
    if (read) ctx.out.next(`wg discover ${read.address} --say "${read.things[0].name}=<your own line>"`);
    return {
      address: formatAddress(a), quote: r.quote, read: r.read, written: r.written, failed: r.failed, paintings,
      ...(r.batchIds ? { batchIds: r.batchIds } : {}),
      ...(paintings.length ? {} : { note: 'no painting to look at: paint the rooms first (wg art), or name a section yourself' }),
    };
  },
};

module.exports = [discover];
