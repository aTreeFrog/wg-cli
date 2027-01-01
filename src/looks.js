'use strict';

/**
 * The pictures of a maker's own battle (n385; the server's side is lib/looks): what wg game paint and wg look have in common.
 *
 *   A look is a place or an enemy, painted by our service. Its first picture comes alone. The human sees it, and only their yes (wg look go) has the
 *   rest painted. So no answer here offers that command as a `next`, which an agent runs by itself: it stands in `data.afterTheirYes`. A price
 *   (--quote) gives the buying command as its `next`, with its limit and with the words that say when it may be run.
 *
 * Every price is the server's (POST estimate-cost, and what author/looks says about the next one). None is sent to it.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { CliError, EXIT, usage } = require('./exit');
const { WB, jobStatus } = require('./resolve');
const { shellJoin, truncate } = require('./util');
const { credits, plainCommand } = require('./budget');
const { quoteJob, confirmSpend, runJob, accountState } = require('./paid');
const { KNOWN } = require('./games');

const JOB = 'game-look';
const wg = (...words) => `wg ${shellJoin(words.filter((w) => w !== undefined && w !== null))}`;
const named = (world, id) => `${world}/${id}`;

// ---------------------------------------------------------------------------
// which look
// ---------------------------------------------------------------------------

const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** `<world>/<id>`, or the id alone for a world that was named before: { world, id }. */
function readLookName(ctx, typed, world = ctx.defaultCampaign) {
  const parts = String(typed).split('/').filter(Boolean);
  const [w, id] = parts.length === 2 ? parts : parts.length === 1 && world ? [world, parts[0]] : [];
  if (!id || !ID.test(id) || /[:#]/.test(w)) throw usage(`"${typed}" is not <world>/<look>. wg look list <world> has the name of every one.`, { next: [parts.length === 2 && !/[:#]/.test(parts[0]) ? wg('look', 'list', parts[0]) : 'wg list'] });
  ctx.world = w;
  return { world: w, id };
}

// ---------------------------------------------------------------------------
// a drawing for our painter
// ---------------------------------------------------------------------------

const MOST_MB = 10;
const HEIC = ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'];
const isHeic = (b) => b.toString('latin1', 4, 8) === 'ftyp' && HEIC.includes(b.toString('latin1', 8, 12));
const isPicture = (b) => b.toString('latin1', 1, 4) === 'PNG' || (b[0] === 0xff && b[1] === 0xd8) || (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP');
const badGuide = (name, says) => new CliError(EXIT.VALIDATION, 'GUIDE_BAD', `The drawing ${name}: ${says} Nothing was painted.`, { data: { drawing: name }, next: ['wg explain looks'] });

/** Every look of a file that wants painting: [{ path, name, look }]. */
const toPaint = (file) => [['place', 'the place', file.place], ...Object.entries(file.foes || {}).map(([k, f]) => [`foes.${k}`, (f && f.name) || k, f && f.look])]
  .filter(([, , l]) => l && typeof l === 'object' && l.paint).map(([at, name, look]) => ({ path: at, name, look }));

/**
 * The drawings a file names, sent once each: { guides: { <name in the file>: <its fingerprint> }, drawings: [...] }. Only a picture that lies beside the
 * file is ever read: a file may come from somebody else, and must not name any other place on this computer.
 */
async function sendGuides(ctx, { world, file, shown }) {
  const names = [...new Set(toPaint(file).map((p) => p.look.guide).filter((g) => typeof g === 'string' && g))];
  const guides = {};
  const drawings = [];
  for (const name of names) {
    if (/[\\/:]/.test(name) || name.startsWith('.')) throw badGuide(name, 'its name must be a file beside the battle file, with no folder in it.');
    const at = path.join(shown === '-' ? ctx.cwd : path.dirname(path.resolve(ctx.cwd, shown)), name);
    let bytes;
    try {
      if (fs.statSync(at).size > MOST_MB * 1024 * 1024) throw badGuide(name, `it is larger than ${MOST_MB} MB. Save it smaller.`);
      bytes = fs.readFileSync(at);
    } catch (e) {
      if (e instanceof CliError) throw e;
      throw badGuide(name, `it is not beside the battle file (${at}).`);
    }
    if (isHeic(bytes)) throw badGuide(name, 'it is in the iPhone\'s own format (HEIC), which we cannot read. On the iPhone: share the photo, tap Options, choose Most Compatible, and send that one.');
    if (!isPicture(bytes)) throw badGuide(name, 'it is no PNG, JPEG or WebP picture.');
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    let r = null;
    try {
      r = await ctx.api().get(`${WB}/author/guide`, { query: { campaignName: world, sha256 } });
    } catch (e) {
      if (!(e instanceof CliError) || e.exit !== EXIT.NOT_FOUND) throw e;
    }
    if (!r) {
      ctx.log(`Sending the drawing ${name} ...`);
      try {
        r = await ctx.api().request('POST', `${WB}/author/guide`, { body: { campaignName: world, drawing: bytes.toString('base64') }, timeoutMs: 3 * 60 * 1000 });
      } catch (e) {
        if (e instanceof CliError) { e.message = `The drawing ${name}: ${e.message}`; e.extra.data = { ...e.extra.data, drawing: name }; }
        throw e;
      }
    }
    guides[name] = r.sha256;
    drawings.push({ drawing: name, accepted: true, weKeep: r.features || [] });
  }
  return { guides, drawings };
}

// ---------------------------------------------------------------------------
// what a look is like
// ---------------------------------------------------------------------------

const PIECE = KNOWN.painting.pieceNames;
const NOBODY_YET = 'Our program and one AI look have checked it; no person has seen it in a battle yet.';

/** A look as author/looks tells it, for whoever cannot see it and has to show it to somebody. */
function describe(world, l) {
  const at = named(world, l.id);
  const newest = l.versions[0];
  const seen = l.versions.filter((x) => !x.refused && x.pictures.some((p) => p.url));
  // (`go` is about the newest that is not finished; else one that failed on the way to a newer one says nothing about the look)
  const v = seen.find((x) => (l.go ? x.state !== 'ready' : x.state !== 'failed')) || seen[0] || newest;
  const pictures = v.pictures.filter((p) => p.url || p.missing || p.faults.length)
    .map((p) => ({ piece: p.piece, is: p.name, at: `picture ${p.at} of ${p.of}`, url: p.url, ...(p.faults.length ? { faults: p.faults } : {}), ...(p.missing ? { missing: 'It did not come out; its credits came back.' } : {}), again: p.again }));
  const first = pictures.find((p) => p.url) || null;
  const waits = !!l.go && !l.jobId;
  const ready = v.state === 'ready';
  const again = first && first.again;
  const others = l.versions.filter((x) => x.n !== v.n).length;

  let state;
  if (l.jobId) state = 'is being painted now';
  else if (waits && v.state === 'failed') state = 'the rest of its pictures did not come out; the credits for them came back';
  else if (waits) state = 'its first picture is there and waits for a yes';
  else if (ready && l.removed) state = 'is painted, and was taken out of the world';
  else if (ready && l.live === v.n) state = 'is painted, and its battles show it';
  else if (ready && l.asked === v.n) state = `is painted and waits for one look of ours, because strangers play this world. Its battles still show ${l.live ? `version ${l.live}` : 'our own pictures'}`;
  else if (ready) state = `is painted as version ${v.n}, and its battles still show ${l.live ? `version ${l.live}` : 'our own pictures'}`;
  else state = v.error || newest.error || 'has no picture yet';

  if (l.notComing && !ready) state = 'the rest of its pictures did not come out, twice, and the credits are back. Change its words, or have its first picture painted anew';
  const unused = ready && l.live === v.n && !l.removed && !l.games.length;
  if (unused) state = 'is painted. No battle uses it yet';

  const fault = waits && first && (first.faults || [])[0];
  const anew = again ? (again.free ? 'A new one costs nothing this once.' : `A new one takes ${credits(again.credits)}.`) : '';
  let say = null;
  // (what we saw ourselves is said before anything that costs)
  if (fault && v.state !== 'failed') say = again.free
    ? `This is how "${l.name}" will look: ${first.url}  We found a fault ourselves: ${fault} I can have it painted again at no cost. Shall I? If you like it as it is, I have the rest painted for ${credits(l.go.credits)}.`
    : `This is how "${l.name}" will look: ${first.url}  We found a fault ourselves: ${fault} ${anew} Or do you like it as it is? Then I have the rest painted for ${credits(l.go.credits)}.`;
  else if (waits && first && v.state !== 'failed') say = `This is how "${l.name}" will look: ${first.url}  Do you like it? Then I have the rest painted for ${credits(l.go.credits)}. Or tell me what should be different. ${anew}`.trim();
  else if (ready) say = `"${l.name}" is painted: ${v.proof || (first && first.url)}  Tell me if something should be different.`;

  return {
    look: at, name: l.name, is: l.kind === 'place' ? 'place' : l.type, version: v.n, state, picture: v.proof || (first && first.url) || null, sayToYourHuman: say, pictures,
    ...(v.says ? { whatWeSaw: v.says } : {}), ...(v.worst ? { weakest: v.worst } : {}), ...(v.poses && v.poses.ready < v.poses.of ? { poses: `${v.poses.ready} of ${v.poses.of}: it stands in for the others itself` } : {}),
    ...(ready ? { checked: NOBODY_YET } : {}), paint: v.paint, ...(v.change ? { changed: v.change } : {}),
    ...(unused ? { toUseIt: `wg game put <section> <the battle file>, or a link straight from the file: wg game play <the battle file> --world ${world}` } : {}),
    ...(waits ? { rest: { credits: l.go.credits }, afterTheirYes: wg('look', 'go', at) } : {}),
    ...(ready && !l.removed && l.live !== v.n && l.asked !== v.n ? { toShowIt: wg('look', 'keep', at, '--version', v.n) } : {}),
    ...(l.jobId ? { jobId: l.jobId } : {}), battles: l.games.map((g) => g.id), ...(others ? { otherVersions: l.versions.filter((x) => x.n !== v.n).map((x) => ({ version: x.n, shown: x.live, paint: x.paint, ...(x.change ? { changed: x.change } : {}), picture: x.proof || (x.pictures.find((p) => p.url) || {}).url || null })) } : {}),
  };
}

const human = (d) => [
  `${d.look}  ${d.name} (${d.is}), version ${d.version}: ${d.state}.`,
  d.sayToYourHuman ? `  Say to your human: ${d.sayToYourHuman}` : d.picture ? `  ${d.picture}` : null,
  ...d.pictures.map((p) => `  ${p.at}, ${p.is} (${p.piece}): ${p.url || 'not there'}${(p.faults || []).map((f) => `\n    fault: ${f}`).join('')}`),
  d.whatWeSaw ? `  What we saw: ${d.whatWeSaw}` : null,
  d.weakest ? `  Its weakest side: ${d.weakest}` : null,
  d.checked ? `  ${d.checked}` : null,
  d.afterTheirYes ? `  After their yes, and only then: ${d.afterTheirYes}` : null,
  d.toShowIt ? `  To have its battles show it: ${d.toShowIt}` : null,
  d.toUseIt ? `  To have a battle show it: ${d.toUseIt}` : null,
].filter(Boolean).join('\n');

const oneLook = async (ctx, world, id) => describe(world, (await ctx.api().get(`${WB}/author/looks`, { query: { campaignName: world, id } })).look);

/** What became of these looks, with the next step for each. A picture that cannot be asked for now costs nobody the answer. */
async function told(ctx, world, ids) {
  const looks = [];
  for (const id of ids) {
    try { looks.push(await oneLook(ctx, world, id)); } catch (e) {
      if (!(e instanceof CliError)) throw e;
      if (e.exit !== EXIT.NOT_FOUND) ctx.out.next(wg('look', 'show', named(world, id)));
    }
  }
  for (const d of looks) for (const p of d.pictures) for (const f of p.faults || []) ctx.out.diag('warn', 'LOOK_FAULT', `${d.name}, ${p.is}: ${f} ${p.again.free ? 'Another try at it costs nothing' : `Another try takes ${credits(p.again.credits)}`}: ${wg('look', 'again', d.look, '--piece', p.piece)}`, d.look);
  const yes = looks.filter((d) => d.afterTheirYes);
  for (const d of looks) if (d.afterTheirYes || d.toShowIt) ctx.out.next(wg('look', 'show', d.look));
  // (finished: where it is to be seen. The battles of a world, or how to put one in)
  if (looks.some((d) => d.checked) && !yes.length) ctx.out.next(looks.some((d) => d.battles.length) ? wg('game', 'list', world) : wg('explain', 'battle'));
  return {
    looks,
    ...(yes.length ? { askYourHuman: 'Show them each first picture and wait. Only their yes is a wg look go.', afterTheirYes: wg('look', 'go', ...yes.map((d) => d.look)), rest: { credits: yes.reduce((n, d) => n + d.rest.credits, 0) } } : {}),
  };
}

// ---------------------------------------------------------------------------
// painting for credits
// ---------------------------------------------------------------------------

const KINDS = { place: 'place', charger: 'charger', shieldbearer: 'shield-bearer', archer: 'archer', duelist: 'duelist' };
const DOES = {
  first: 'the first picture', all: 'all its pictures', rest: 'the rest of its pictures', again: 'one picture anew', free: 'one picture anew, at our cost', nothing: 'nothing',
};
/** One line of a quote. */
const priced = (world, i) => ({
  look: named(world, i.lookId), name: i.name, is: KINDS[i.type || i.kind] || i.kind,
  paints: i.piece ? `${PIECE[i.piece]} (${i.piece})` : DOES[i.does], credits: i.credits, ...(i.later ? { afterTheirYes: i.later } : {}), ...(i.says ? { says: i.says } : {}),
});
const sumLine = (l) => `  ${l.look}  ${l.name} (${l.is}): ${l.credits ? `${l.paints}, ${credits(l.credits)}` : l.says || l.paints}${l.afterTheirYes ? `; the rest, after their yes, ${credits(l.afterTheirYes)}` : ''}`;

/** The whole sum in one sentence for the human, before anything is bought. */
function sayPrice({ quoted, later = 0, beforePurchase: b }, stage, count) {
  const s = count === 1 ? '' : 's';
  const price = !quoted ? 'A new one costs nothing this once.'
    : stage === 'rest' ? `${credits(quoted)} for the rest of the pictures.`
      : later ? `${credits(quoted)} for the ${stage === 'again' ? 'new ' : ''}first picture${s}, ${later} more once you like ${count === 1 ? 'it' : 'them'}, ${quoted + later} in all.`
        : stage === 'again' ? `${credits(quoted)} for a new one.` : `${credits(quoted)} for all the pictures.`;
  return b && b.uses ? `${price} This uses ${b.uses} of the ${b.of} looks before a first purchase${b.had ? ` (${b.had} had before)` : ''}.` : price;
}
const AFTER_YES = '   # only after your human\'s yes';
const SIZE = 'How large an enemy is stands in the battle file: "tall", in meters. Change it there and put the battle in again; that takes no credits.';

/** Refusals of the server that need one more word from here. */
async function mended(ctx, world, e) {
  const { look, existingJobId, instead, price } = (e.extra && e.extra.data) || {};
  const at = look && named(world, look);
  if (e.code === 'LOOK_BUSY' && existingJobId) {
    const paused = await jobStatus(ctx, existingJobId).then((s) => s.status === 'paused', () => false);
    e.extra.next = [wg('jobs', paused ? 'resume' : 'watch', existingJobId), ...(at ? [wg('look', 'show', at)] : [])];
  } else if (e.code === 'LOOK_CHANGED' && at) {
    e.message += ` (--replace buys the new version. The first picture alone is ${credits(price.first)}.)`;
    e.extra.next = [wg('look', 'show', at)];
  } else if (e.code === 'LOOKS_BEFORE_PURCHASE') e.extra.next = [wg('credits', '--buy')];
  else if (e.code === 'LOOK_REFUSED') e.extra.next = ['wg explain looks'];
  else if (e.code === 'LOOK_NOT_COMING' && at) e.extra.next = [wg('look', 'show', at)];
  else if (e.code === 'LOOKS_FULL' || e.code === 'LOOK_NOT_FOUND') e.extra.next = [wg('look', 'list', world)];
  if (instead) e.message += ` What we could paint: ${truncate(String(instead), 200)}.`;
  return e;
}

/**
 * One job of our painter, from its price to what it made. `body`: { stage, … } as lib/looks/jobs.js reads it. `more`: goes into every answer.
 * Nothing is remembered on this computer to save a second payment: the server never makes a picture of the same words twice.
 */
async function paintJob(ctx, { world, body, what, more = {} }) {
  const config = { campaignName: world, ...body };
  let quote;
  try {
    quote = await quoteJob(ctx, JOB, config);
  } catch (e) {
    if (!(e instanceof CliError)) throw e;
    if (e.code !== 'NOTHING_TO_GENERATE') throw await mended(ctx, world, e);
    // everything is there already, or waits for the human
    ctx.out.cost({ credits: 0, free: true });
    const items = (e.extra.data && e.extra.data.items) || [];
    const t = await told(ctx, world, items.map((i) => i.lookId));
    const says = t.afterTheirYes ? 'Nothing was bought: the first pictures are there already, and wait for your human\'s yes.' : e.message;
    ctx.out.human = [says, ...items.filter((i) => i.says).map((i) => sumLine(priced(world, i))), ...t.looks.map(human)].join('\n');
    return { ...more, painted: 0, says, ...t };
  }
  const list = (quote.looks || []).map((i) => priced(world, i));
  const { stage } = body;
  const paid = list.filter((l) => l.credits);
  const say = sayPrice(quote, stage, paid.length);
  // what a yes to a first picture buys is never a `next`, not even here
  const yes = stage === 'rest' ? plainCommand(ctx, ['--max-credits', quote.quoted]) : null;
  const then = yes ? paid.map((l) => wg('look', 'show', l.look)) : quote.quoted > 0 ? [`${plainCommand(ctx, ['--max-credits', quote.quoted])}${AFTER_YES}`] : null;
  const size = stage === 'again' && list.some((l) => l.is !== KINDS.place) ? { size: SIZE } : {};
  const sum = {
    quote: quote.quoted, ...(quote.later ? { later: quote.later, inAll: quote.quoted + quote.later } : {}), ...(quote.beforePurchase ? { beforePurchase: quote.beforePurchase } : {}),
    sayToYourHuman: say, ...(yes ? { afterTheirYes: yes } : {}), ...size, prices: list,
  };
  ctx.out.human = [`Say to your human: ${say}`, ...list.map(sumLine), ...(more.keepsOurs ? [`  ${more.keepsOurs.says}`] : []), ...(size.size ? [`  ${size.size}`] : []), ...(yes ? [`  After their yes, and only then: ${yes}`] : []), ...(more.drawings || []).map((d) => `  The drawing ${d.drawing} is accepted. We keep: ${d.weKeep.join(', ')}.`)].join('\n');
  if (!confirmSpend(ctx, quote, { what, then })) return { ...more, ...sum, spent: false };
  const ids = (quote.looks || []).filter((i) => i.does !== 'nothing').map((i) => i.lookId);
  ctx.out.e.data = { ...more };

  let job;
  try {
    // At our cost: a door of its own, open to somebody who has just spent the last credit
    if (quote.quoted === 0) {
      const { jobId } = await ctx.api().post(`${WB}/author/looks`, { campaignName: world, id: ids[0], piece: body.piece, ...(body.change ? { change: body.change } : {}) });
      ({ job } = await runJob(ctx, { jobType: JOB, config, label: what, what, jobId }));
    } else ({ job } = await runJob(ctx, { jobType: JOB, config, label: what, what }));
  } catch (e) {
    if (!(e instanceof CliError)) throw e;
    await mended(ctx, world, e);
    if (e.code === 'JOB_FAILED') {
      // What came out is there and paid, what did not is not: the same command again asks only for that
      const t = await told(ctx, world, ids);
      const bad = (((e.extra.data || {}).job || {}).result || {}).looks || [];
      const said = [...new Set(bad.filter((l) => l.error).map((l) => `${l.name}: ${l.error}`))];
      e.message = said.join(' ') || e.message;
      e.extra.data = { ...more, ...e.extra.data, ...t };
      e.extra.next = t.looks.map((d) => wg('look', 'show', d.look));
      ctx.out.human = t.looks.map(human).join('\n');
    }
    throw e;
  }
  if (!job) return { ...more, ...ctx.out.e.data }; // --no-wait
  const t = await told(ctx, world, ids);
  ctx.out.human = t.looks.map(human).join('\n\n');
  await accountState(ctx, { after: true }).then((a) => ctx.out.cost({ balanceAfter: a.balance }), () => {});
  return { ...more, painted: ids.length, jobId: job.jobId, ...t };
}

module.exports = { JOB, wg, named, readLookName, toPaint, sendGuides, describe, human, oneLook, told, paintJob };
