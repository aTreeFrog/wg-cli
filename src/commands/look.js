'use strict';

/**
 * The pictures of a maker's own battle, one look (a place or an enemy) at a time (../looks.js; wg explain looks). What a battle file wants painted is
 * bought with wg game paint; here it is seen, gets its yes, is painted anew, chosen and taken out.
 *   wg look show <world>/<look>        what there is of it, and the sentence for the human
 *   wg look go <world>/<look> [more]   their yes to the first picture: the rest is painted (credits)
 *   wg look again <world>/<look> --piece <piece> ["what to change"]     one picture anew (credits, or once at our cost)
 *   wg look list | keep | remove
 */

const fs = require('fs');
const path = require('path');
const { CliError, EXIT, usage } = require('../exit');
const { WB, addr } = require('../resolve');
const { apiOrigin, LOCAL_HOSTNAMES } = require('../config');
const { truncate } = require('../util');
const { credits } = require('../budget');
const { PAID_FLAGS } = require('../paid');
const { gamesOpen, KNOWN } = require('../games');
const { wg, named, readLookName, human, oneLook, paintJob } = require('../looks');

const P = KNOWN.painting;
const PIECES = Object.keys(P.pieceNames);
const LOOK = { name: 'world/look', required: true };

// ---------------------------------------------------------------------------
// show
// ---------------------------------------------------------------------------

const ENDING = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
/** A picture as a file, for an agent that can look at files. It gets the ending of what it is. */
async function savePicture(ctx, url, out) {
  const to = new URL(url, ctx.auth().api);
  // (a game on this very machine keeps its pictures beside it, on another port)
  const here = (host) => LOCAL_HOSTNAMES.includes(host);
  const ours = to.protocol === 'https:' || to.origin === apiOrigin(ctx.auth().api) || (here(to.hostname) && here(new URL(ctx.auth().api).hostname));
  if (!ours) throw new CliError(EXIT.SERVER, 'BAD_RESPONSE', `The picture's address is none of ours: ${url}`);
  let res;
  try { res = await fetch(to, { signal: AbortSignal.timeout(60 * 1000) }); } catch (e) { throw new CliError(EXIT.SERVER, 'NETWORK', `The picture could not be fetched: ${e.message}. Its address is ${to}`); }
  const ending = ENDING[String(res.headers.get('content-type')).split(';')[0]];
  if (!res.ok || !ending) throw new CliError(EXIT.SERVER, 'BAD_RESPONSE', `There is no picture at ${to} just now.`);
  const file = /\.(jpe?g|png|webp)$/i.test(out) && !(ending === '.jpg' && /\.jpe?g$/i.test(out)) ? out.replace(/\.\w+$/, ending) : /\.jpe?g$/i.test(out) ? out : `${out}${ending}`;
  const at = path.resolve(ctx.cwd, file);
  if (fs.existsSync(at)) throw usage(`${file} is already here, and wg never writes over a file. Choose another name with -o, or delete it first.`);
  fs.writeFileSync(at, Buffer.from(await res.arrayBuffer()));
  return file;
}

const show = {
  name: 'look show',
  summary: 'One painted place or enemy: its picture, what is wrong with it, what the next step costs, which battles use it, and the sentence for your human. -o saves the picture, to look at it yourself',
  cost: 'free',
  scope: 'read',
  args: [LOOK],
  flags: [{ name: 'out', type: 'string', summary: 'save the picture to this file, also -o (it must not exist yet)' }],
  examples: ['wg look show candy-forest/candy-forest-bear', 'wg look show candy-forest/candy-forest-bear -o bear.jpg'],
  async run(ctx) {
    const args = [...ctx.args];
    let { out } = ctx.flags;
    const i = args.indexOf('-o');
    if (i >= 0) [out] = args.splice(i, 2).slice(1);
    if (i >= 0 && !out) throw usage('-o needs a file name, like -o bear.jpg');
    const { world, id } = readLookName(ctx, args[0]);
    const d = await oneLook(ctx, world, id).catch((e) => { if (e instanceof CliError && e.code === 'LOOK_NOT_FOUND') e.extra.next = [wg('look', 'list', world)]; throw e; });
    let saved = null;
    if (out) {
      if (!d.picture) throw new CliError(EXIT.CONFLICT, 'LOOK_NOT_READY', `There is no picture of ${d.look} yet: it ${d.state}.`, { data: d });
      saved = await savePicture(ctx, d.picture, out);
    } else if (d.picture) ctx.out.next(wg('look', 'show', d.look, '-o', `${id}.jpg`));
    if (d.jobId) ctx.out.next(wg('jobs', 'watch', d.jobId));
    if (d.toShowIt) ctx.out.next(d.toShowIt);
    ctx.out.human = [human(d), saved ? `Saved ${saved}.` : null].filter(Boolean).join('\n');
    return { ...d, ...(saved ? { saved } : {}) };
  },
};

// ---------------------------------------------------------------------------
// go, again
// ---------------------------------------------------------------------------

const go = {
  name: 'look go',
  summary: 'PAID: your human said yes to the first picture, so the rest is painted. Never run it before they have seen it and said so. Several looks of one world go together',
  cost: 'charged',
  scope: 'generate',
  args: [LOOK],
  flags: [...PAID_FLAGS],
  examples: ['wg look go candy-forest/candy-forest-bear --quote', 'wg look go candy-forest/candy-forest-place candy-forest/candy-forest-bear'],
  async run(ctx) {
    const [first, ...more] = ctx.args;
    const { world, id } = readLookName(ctx, first);
    const ids = [id];
    for (const x of more) {
      const next = readLookName(ctx, x, world);
      if (next.world !== world) throw usage(`One world at a time: ${x} is not in ${world}.`);
      if (!ids.includes(next.id)) ids.push(next.id);
    }
    ctx.world = world;
    return paintJob(ctx, { world, body: { stage: 'rest', ids }, what: `the rest of ${ids.join(', ')}`, more: { world } });
  },
};

const again = {
  name: 'look again',
  summary: `PAID: one picture of a look painted anew (${P.credits.again.picture} credits, a sheet of poses ${P.credits.again.sheet}; once at our cost when we found a fault in it). Say what to change in one sentence. A new first picture needs a new yes. Larger or smaller is no picture: "tall" in the battle file, and it takes no credits`,
  cost: 'charged',
  scope: 'generate',
  args: [LOOK, { name: 'what to change' }],
  flags: [
    { name: 'piece', type: 'string', choices: PIECES, summary: `which picture. A place: ${P.pieces.place.join(', ')}. An enemy: ${P.pieces.charger.join(', ')}; an archer: ${P.pieces.archer.join(', ')}` },
    ...PAID_FLAGS,
  ],
  examples: ['wg look again candy-forest/candy-forest-bear --piece design "his helmet is a real tin pot" --quote', 'wg look again candy-forest/candy-forest-bear --piece sheet-b'],
  async run(ctx) {
    const { world, id } = readLookName(ctx, ctx.args[0]);
    const { piece } = ctx.flags;
    if (!piece) throw usage(`Which picture of it? Add --piece: ${PIECES.map((p) => `${p} (${P.pieceNames[p]})`).join(', ')}. wg look show says which there are.`, { next: [wg('look', 'show', named(world, id))] });
    const change = ctx.args.slice(1).join(' ').replace(/\s+/g, ' ').trim();
    if (change.length > P.change) throw usage(`What to change has ${change.length} letters; at most ${P.change} are read. Say the one thing that matters most.`);
    return paintJob(ctx, { world, body: { stage: 'again', ids: [id], piece, ...(change ? { change } : {}) }, what: `${P.pieceNames[piece]} of ${id} anew`, more: { world } });
  },
};

// ---------------------------------------------------------------------------
// list, keep, remove
// ---------------------------------------------------------------------------

const list = {
  name: 'look list',
  summary: 'The places and enemies painted for a world: what each one is at, and which battles use it',
  cost: 'free',
  scope: 'read',
  args: [{ name: 'world', required: true }],
  flags: [],
  examples: ['wg look list candy-forest'],
  async run(ctx) {
    const { campaign: world } = addr(ctx, ctx.args[0], ['campaign']);
    const r = await ctx.api().get(`${WB}/author/looks`, { query: { campaignName: world } });
    const at = (l) => (l.jobId ? 'is being painted now' : l.go ? `waits for a yes (the rest: ${credits(l.go.credits)})` : l.blocked ? 'was taken out by us' : l.asked ? 'waits for one look of ours' : l.live ? 'is painted' : l.state === 'ready' ? 'is painted, and not shown' : 'has no picture yet');
    const looks = (r.looks || []).map((l) => ({ look: named(world, l.id), name: l.name, is: l.kind === 'place' ? 'place' : l.type, state: at(l), shown: l.live ? `version ${l.live}` : null, battles: l.games.map((g) => g.id), ...(l.jobId ? { jobId: l.jobId } : {}) }));
    if (looks[0]) ctx.out.next(wg('look', 'show', looks[0].look));
    else ctx.out.next('wg explain looks');
    ctx.out.human = looks.map((l) => `${l.look}  ${l.name} (${l.is}) ${l.state}${l.battles.length ? `; in ${l.battles.join(', ')}` : ''}`).join('\n') || `Nothing is painted for ${world} yet. A battle file says what to paint: wg explain looks.`;
    return { world, looks, room: r.room };
  },
};

const keep = {
  name: 'look keep',
  summary: 'This version is the one its battles show (none named: the newest finished one). Also brings back a look that was taken out. In a world strangers play we look at a new one first',
  cost: 'free',
  scope: 'edit',
  args: [LOOK],
  flags: [{ name: 'version', type: 'number', summary: 'its number, as wg look show gives it' }],
  examples: ['wg look keep candy-forest/candy-forest-bear --version 2'],
  async run(ctx) {
    const { world, id } = readLookName(ctx, ctx.args[0]);
    const { version } = ctx.flags;
    const r = await ctx.api().post(`${WB}/author/look-keep`, { campaignName: world, id, ...(version === undefined ? {} : { version }) }).catch((e) => { if (e instanceof CliError) e.extra.next = [e.code === 'LOOK_NOT_FOUND' ? wg('look', 'list', world) : wg('look', 'show', named(world, id))]; throw e; });
    ctx.out.human = r.asked ? r.says : `Its battles show version ${r.live} of ${named(world, id)} now.`;
    return { look: named(world, id), version: r.version, shown: r.live, ...(r.asked ? { waitsForUs: true, says: r.says } : {}) };
  },
};

const remove = {
  name: 'look remove',
  summary: 'Takes a look out of the world. Not while a battle shows it. wg look keep brings it back',
  cost: 'free',
  scope: 'edit',
  args: [LOOK],
  flags: [],
  examples: ['wg look remove candy-forest/candy-forest-bear'],
  async run(ctx) {
    const { world, id } = readLookName(ctx, ctx.args[0]);
    await ctx.api().post(`${WB}/author/look-remove`, { campaignName: world, id }).catch((e) => {
      if (e instanceof CliError) {
        const games = (e.extra.data && e.extra.data.games) || [];
        if (e.code === 'LOOK_IN_USE' && games.length) e.message += ` It is in: ${games.map((g) => g.id).join(', ')}.`;
        e.extra.next = [e.code === 'LOOK_IN_USE' ? wg('game', 'list', world) : wg('look', 'list', world)];
      }
      throw e;
    });
    ctx.out.next(wg('look', 'keep', named(world, id)));
    ctx.out.human = `${named(world, id)} is out of the world. Bring it back: ${wg('look', 'keep', named(world, id))}`;
    return { look: named(world, id), removed: true };
  },
};

const ALL = [show, go, again, list, keep, remove];

const overview = {
  name: 'look',
  summary: 'The places and enemies painted for your battles: see one, say yes to it, have a picture of it made anew. wg game paint buys them',
  cost: 'free',
  scope: null,
  args: [],
  flags: [],
  examples: ALL.map((c) => `${c.examples[0]}   # ${truncate(c.summary.replace(/^PAID: /, ''), 110)}`),
  async run(ctx) {
    if (ctx.args.length) throw new CliError(EXIT.USAGE, 'UNKNOWN_COMMAND', `There is no wg look ${ctx.args[0]}. There are: ${ALL.map((c) => c.name.slice(5)).join(', ')}.`, { next: ['wg help look'] });
    ctx.out.next('wg explain looks');
    ctx.out.human = ALL.map((c) => `wg ${c.name.padEnd(12)} ${c.summary}`).join('\n');
    return { commands: ALL.map((c) => ({ name: c.name, summary: c.summary, example: c.examples[0] })) };
  },
};

module.exports = gamesOpen() ? [overview, ...ALL] : [];
