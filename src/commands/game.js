'use strict';

const BILLING = require('../snapshots/billing.json');

/**
 * A game of a maker's own: one small file, which our program makes into a battle and checks before it may go into a world (lib/games, n385).
 *   wg game start "Candy Forest"        a new private world with a battle in it, and a link: playable at once
 *   wg game new battle -o f.json        a file that passes
 *   wg game check f.json [--world w]    what is wrong, why and the fix; the battle as a map of text
 *   wg game try f.json [--world w]      plays it on this computer and says how hard it is; nobody has to
 *   wg game paint f.json --world w      its own pictures, painted by our service: the first of each, and the rest after their yes (wg look). Credits
 *   wg game put <section> f.json        into a room (author op game.put: checked again, one batch, wg revert undoes it)
 *   wg game play <section> | f.json     a link for the human: a day, signed in, writes nothing
 *   wg game kinds | list | show | remove
 *
 * A file is named as every shell takes it: f.json, @f.json, or - for stdin (PowerShell keeps "@f.json" for itself). Only paint takes credits.
 *
 * While making games is not open (games.js gamesOpen) none of these commands is there, as with the grid battles' (stage.js). A site that has it off
 * answers GAMES_OFF (exit 10) to whoever has them.
 */

const fs = require('fs');
const path = require('path');
const { CliError, EXIT, usage } = require('../exit');
const { formatAddress, mapAddresses } = require('../address');
const { WB, addr } = require('../resolve');
const { ledgerPut } = require('../config');
const { shellJoin, truncate } = require('../util');
const { PAID_FLAGS } = require('../paid');
const { gamesOpen, looksFor, newBattle, slugOf, FEWEST, KNOWN } = require('../games');
const { toPaint, sendGuides, paintJob } = require('../looks');

/** A check takes the site well under a second; a put is a write with every word of it read. */
const CHECK_MS = 60 * 1000;
const WORLD = { name: 'world', type: 'string', summary: 'the world it is for (or --campaign, or $WG_CAMPAIGN): its songs and items are looked up there' };
const DRY = { name: 'dry-run', type: 'boolean', summary: 'check it and show what would change; write nothing' };
const OUT = (what) => ({ name: 'out', type: 'string', summary: `save ${what} to this file, also -o (it must not exist yet)` });

const wg = (...words) => `wg ${shellJoin(words.filter((w) => w !== undefined && w !== null))}`;

// ---------------------------------------------------------------------------
// what is typed
// ---------------------------------------------------------------------------

/** The arguments without `-o <file>`, and that file ({ args, out }). */
function typed(ctx) {
  const args = [...ctx.args];
  let { out } = ctx.flags;
  const i = args.indexOf('-o');
  if (i >= 0) {
    [out] = args.splice(i, 2).slice(1);
    if (!out) throw usage('-o needs a file name, like -o candy.battle.json');
  }
  if (out === '' || out === '-') throw usage('-o needs a file name, like -o candy.battle.json');
  return { args, out };
}

const isFile = (arg) => typeof arg === 'string' && (arg === '-' || arg.startsWith('@') || /\.json$/i.test(arg));

/** A game file as typed: { shown, file } (parsed here, so a comma that is missing is said at once and nothing is sent). */
function readGame(ctx, arg) {
  if (!isFile(arg)) throw usage(`"${arg}" is no game file.${/^[a-z]+:/.test(arg) ? '' : ' Its name ends in .json.'}`, { next: ['wg game new battle -o my.battle.json'] });
  const shown = arg.startsWith('@') ? arg.slice(1) : arg;
  let text;
  try {
    text = ctx.readInput(shown);
  } catch (e) {
    if (e && ['ENOENT', 'EISDIR'].includes(e.code)) throw usage(`There is no file ${shown} here (${ctx.cwd}).`, { next: [wg('game', 'new', 'battle', '-o', shown)] });
    throw e;
  }
  let file;
  try {
    file = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (e) {
    throw new CliError(EXIT.VALIDATION, 'GAME_FILE_BAD', `${shown} is not JSON: ${e.message}. Nothing in it can be read. Fix: mend that place (names in "double quotes", a comma between fields, none after the last one).`, {
      where: shown, data: { file: shown }, next: ['wg explain battle'],
    });
  }
  // (measured here as the server does: a long one is never sent)
  const bytes = Buffer.byteLength(JSON.stringify(file));
  if (bytes > KNOWN.limits.bytes) {
    throw new CliError(EXIT.VALIDATION, 'GAME_FILE_BAD', `${shown} is ${Math.ceil(bytes / 1024)} KB; at most ${KNOWN.limits.bytes / 1024} KB are read. A battle has at most ${KNOWN.limits.rounds} rounds and a few words, so a file this long holds something else. Fix: keep only the battle, and let our program place the waves ("length" and "strength" instead of "waves").`, {
      where: shown, data: { file: shown, bytes }, next: ['wg explain battle'],
    });
  }
  return { shown, file };
}

function save(ctx, out, value) {
  const at = path.resolve(ctx.cwd, out);
  if (fs.existsSync(at)) throw taken(out);
  fs.writeFileSync(at, `${JSON.stringify(value, null, 2)}\n`);
}
const taken = (out) => usage(`${out} is already here, and wg never writes over a file. Choose another name with -o, or delete it first.`);

/** The world a file is for. A check that looks nothing up is content with any world of theirs. */
async function worldFor(ctx, { file, shown, any = false }) {
  const named = ctx.flags.world || ctx.defaultCampaign;
  if (named) return addr(ctx, named, ['campaign']).campaign;
  const lookedUp = [file && Array.isArray(file.gives) && file.gives.length ? 'items ("gives")' : null, file && file.music !== undefined && file.music !== 'fight' ? 'a song ("music")' : null].filter(Boolean);
  if (any && !lookedUp.length) {
    const r = await ctx.api().get(`${WB}/list-campaigns`);
    const first = (r.campaigns || [])[0];
    if (first) { ctx.world = first.name; return first.name; }
    throw usage('You have no world yet, and a battle is checked for one. wg game start makes one with a battle in it.', { next: ['wg game start "Candy Forest"'] });
  }
  throw usage(`Which world is it for? Add --world <name>.${lookedUp.length ? ` The file names ${lookedUp.join(' and ')}, and those are looked up there.` : ''}`, { data: { file: shown }, next: ['wg list'] });
}

// ---------------------------------------------------------------------------
// what the server answers
// ---------------------------------------------------------------------------

const sentence = (f) => [f.message, f.why, f.fix && `Fix: ${f.fix}`].filter(Boolean).join(' ');
const asDiag = (f) => ({ level: f.level === 'error' ? 'error' : 'warn', code: f.code, message: sentence(f), where: f.path || null });

/**
 * A call that checks a file. A refusal comes back with every finding as a line of its own (`data.findings` has them with their exact edits)
 * and the map; `again`: the command to run when it is mended, or when nobody could look at it. `onTheWay`: the
 * command goes on to something that has a price. `saves`: it is written into the world, so its words are looked at (added up, n394).
 */
async function checked(ctx, call, { again, first = null, onTheWay = false, saves = false }) {
  let r;
  try {
    r = await call();
  } catch (e) {
    throw refusal(ctx, e, { again, first });
  }
  for (const f of r.findings || []) { const d = asDiag(f); ctx.out.diag(d.level, d.code, d.message, d.where); }
  if (!onTheWay) ctx.out.cost({ credits: 0, ...(saves ? { writing: BILLING.writing } : { free: true }) });
  return r;
}

/** What the server says no to, with every finding of the file. */
function refusal(ctx, e, { again, first = null }) {
  if (!(e instanceof CliError)) return e;
  if (e.code === 'NO_ANSWER') {
    return new CliError(EXIT.NOT_CHECKED, 'GAME_NOT_CHECKED', 'The check gave no answer in a minute, so nobody knows whether this battle is right. Run it again.', { data: e.extra.data, next: [first, again].filter(Boolean) });
  }
  const { findings, ...rest } = (e.extra && e.extra.data) || {};
  if (!Array.isArray(findings) || !findings.length) {
    if (e.code === 'GAME_NOT_CHECKED') e.extra.next = [first, again].filter(Boolean);
    return e;
  }
  ctx.out.human = [verdict({ ok: false, findings, ...rest }), details(rest)].filter(Boolean).join('\n\n');
  const [main, ...more] = [...findings].sort((a, b) => Number(b.level === 'error') - Number(a.level === 'error')).map(asDiag);
  return new CliError(e.exit, e.code, main.message, { where: main.where, data: { ok: false, findings, ...rest }, diagnostics: more, next: [e.code === 'GAME_KIND_UNKNOWN' ? 'wg game kinds' : null, again, 'wg explain battle'].filter(Boolean) });
}

const verdict = (r) => (r.ok
  ? `${r.game ? `"${r.game.title}" passes` : 'It passes'}: it can be played, on Easy, Normal and Hard.`
  : ['It does not pass yet. Mend the first one, then check again:', ...(r.findings || []).map((f, i) => `  ${i + 1}. ${f.path ? `${f.path}: ` : ''}${sentence(f)}${f.change ? `\n     change: ${JSON.stringify(f.change)}` : ''}`)].join('\n'));

function details({ rounds = [], table = [], map = null }) {
  const out = [];
  const tried = rounds.some((q) => q.played !== undefined);
  if (rounds.length) out.push([tried ? 'Rounds (a steady player on Normal)' : 'Rounds', ...rounds.map((q) => `  ${q.round}. ${q.name}: ${q.written} seconds written${tried ? `, ${q.played} played, struck at ${q.strikesAtHim} times` : ''}`)].join('\n'));
  if (table.length) out.push(['Every run (three of each)', ...table.map((t) => `  ${t.setting.padEnd(6)} ${t.hand.padEnd(8)} ${t.hero.padEnd(7)} won ${t.won}, held out ${t.held}, lost ${t.lost}; ${t.seconds} seconds, fell ${t.falls} times`)].join('\n'));
  if (map) out.push(map);
  return out.join('\n\n');
}

/** Looks a file wants painted: until they are, ours are shown, and nobody may be surprised by that. */
async function sayUnpainted(ctx, file, { shown, world }) {
  let paints = toPaint(file);
  if (!paints.length) return;
  const said = (list, code, more) => { if (list.length) ctx.out.diag('info', code, `${list.map((p) => p.name).join(', ')}: ${more}`, list[0].path); };
  try {
    const { looks = [] } = await ctx.api().get(`${WB}/author/looks`, { query: { campaignName: world } });
    const of = (p) => looks.find((l) => l.id === `${file.id}-${p.path.replace(/^foes\./, '')}`) || {};
    paints = paints.filter((p) => !of(p).live);
    const list = wg('look', 'list', world);
    said(paints.filter((p) => of(p).jobId), 'LOOKS_BEING_PAINTED', `being painted now, so our own pictures stand in: ${list}`);
    said(paints.filter((p) => !of(p).jobId && of(p).go), 'LOOKS_WAIT_FOR_YES', `the first pictures are there and wait for your human's yes, so our own pictures stand in: ${list}`);
    said(paints.filter((p) => !of(p).jobId && !of(p).go && of(p).asked), 'LOOKS_WAIT_FOR_US', `painted, and waiting for one look of ours, because strangers play this world. Our own pictures stand in until then: ${list}`);
    paints = paints.filter((p) => !of(p).jobId && !of(p).go && !of(p).asked);
  } catch (e) { if (!(e instanceof CliError)) throw e; } // (then all of them are named)
  if (!paints.length) return;
  ctx.out.diag('info', 'LOOKS_TO_PAINT', `${paints.map((p) => p.name).join(', ')}: not painted yet, so our own pictures stand in. Tell your human before they play. The price: ${wg('game', 'paint', shown, '--world', world)} --quote`, paints[0].path);
}

/** Who keeps our own pictures while others are painted: named with the price, so that nobody wonders at a goblin among the bears. */
function keepsOurs(file) {
  const ours = (look) => look === undefined || (typeof look === 'string' && look.startsWith('ours:'));
  const names = [...(ours(file.place) ? ['the place'] : []), ...Object.entries(file.foes || {}).filter(([, f]) => f && ours(f.look)).map(([k, f]) => f.name || k)];
  return names.length ? { names, says: `${names.join(', ')}: nothing to paint in the file, so our own picture stays. Give it a "paint" line to have it painted too.` } : null;
}

const targetOf = (a) => ({ mapName: a.mapName, questId: a.questId, sceneNumber: a.sceneNumber, branchIndex: a.branchIndex, sectionIndex: a.sectionIndex });

/** One op of a game in author/apply; the batch is remembered, so that wg revert <batchId> knows its world. `quiet`: warnings that are no news here. */
async function applyGame(ctx, a, op, { dryRun, note, quiet = [] }) {
  const r = await ctx.api().request('POST', `${WB}/author/apply`, { body: { campaignName: a.campaign, ops: [{ ...op, target: targetOf(a) }], dryRun: !!dryRun, note }, timeoutMs: CHECK_MS });
  if (!dryRun && r.batchId) ledgerPut(ctx.env, `batch:${r.batchId}`, { batchId: r.batchId, campaign: a.campaign, applyKey: null });
  const said = mapAddresses({ warnings: r.warnings || [] }, a.campaign);
  for (const w of said.warnings.filter((x) => !quiet.includes(x.code))) ctx.out.diag('warn', w.code, w.message, w.address);
  return r;
}

async function linkFor(ctx, campaign, body) {
  const r = await ctx.api().request('POST', `${WB}/author/game-play`, { body: { campaignName: campaign, ...body }, timeoutMs: CHECK_MS });
  return { playUrl: `${ctx.auth().api}${r.path}`, expiresAt: r.expiresAt, game: r.game || null, findings: r.findings || [] };
}
const FOR_HUMAN = 'For your human: sign in with this account; the link works for 24 hours and changes nothing in the story. You cannot see the battle yourself: ask them how it was.';

// ---------------------------------------------------------------------------
// wg game start
// ---------------------------------------------------------------------------

/** A first quest around the battle: one scene of one room. Plain, and there to be written over. */
function firstScene(mapName, title) {
  const stop = '\n\nDM: STOP HERE';
  return [
    { op: 'quest.upsert', target: { mapName, questId: 'Main-1' }, data: { type: 'Main', name: title, description: 'Somebody has to stop them, and nobody else is here.', questObjective: 'Hold your ground until they are beaten.', plannedSceneCount: 1 } },
    {
      op: 'scene.insert', target: { mapName, questId: 'Main-1' },
      data: {
        branches: [{
          objectiveTitle: title, objective: 'Hold your ground until they are beaten.', locationName: title,
          locationDetails: 'A wide open field with woods all around it, a clear evening sky, a trodden path through the middle.',
          sceneEntry: { narrativeSetup: 'The party came here to stop an attack, and it begins at once.' },
          sceneExit: { outputLine: 'The field is quiet again.' },
          outcomes: [{ value: 'attack_over', meaning: 'The attack is over, won or lost' }],
          defaultOpeningMessage: 'You came to stop them, and here they are. Dozens of them, running straight at you.',
          defaultOpeningSuggestions: ['Get ready', 'Look for a way out', 'Shout at them'],
          sections: [{
            sectionName: 'The Attack', sectionIntent: 'The battle, and one quiet line after it', pillar: 'combat', estimatedTurns: { min: 2, max: 3 },
            entryCondition: 'The attackers come running at the party',
            content: [`They are close now. You can hear them laugh.${stop}`, `It is quiet. Only your own breath is loud.${stop}`],
            dmInstructions: [
              'PRIMARY GOAL: the battle on the card in the chat is played, won, lost or skipped.',
              'Reveal at most one beat per turn, in order: the first before the battle, the second after it.',
              'THE BATTLE is the card in the chat. How it ended is told to you: never decide it, and never fight it again in the telling.',
              'For a player who cannot play it: told in one message, with ONE roll. A low roll hurts, and they get through.',
              'Section complete when: the battle is over',
            ],
            exitCondition: 'The battle is over', completionNarrative: null,
          }],
        }],
      },
    },
  ];
}

const start = {
  name: 'game start',
  summary: 'A new private world with one scene, one room and a battle in it, its file here to change, and a link your human can play at once',
  cost: 'writing',
  scope: 'edit',
  args: [{ name: 'title', required: true }],
  flags: [
    { name: 'world', type: 'string', summary: 'the name of the new world (default: made of the title, "Candy Forest" is candy-forest)' },
    { name: 'no-boss', type: 'boolean', summary: 'without a boss at the end' },
    OUT('the battle'),
  ],
  examples: ['wg game start "Candy Forest"', 'wg game start "Candy Forest" --world candy-2 -o candy.battle.json'],
  async run(ctx) {
    const { args, out } = typed(ctx);
    const title = args.join(' ').replace(/\s+/g, ' ').trim();
    if (!title || title.length > KNOWN.limits.title || /[<>{}]/.test(title)) throw usage(`A title has 1 to ${KNOWN.limits.title} letters, and none of < > { }: the player reads it on the card.`, { next: ['wg game start "Candy Forest"'] });
    const world = ctx.flags.world || slugOf(title, { max: 40 });
    if (!/^[a-z0-9][a-z0-9-]{1,59}$/i.test(world)) throw usage(`"${world}" cannot be the name of a world: 2 to 60 letters, digits and dashes, like candy-forest.`, { next: [wg('game', 'start', title, '--world', slugOf(world, { max: 40 }))] });
    const file = newBattle({ title, boss: !ctx.flags['no-boss'], rounds: 3 });
    const shown = out || `${file.id}.battle.json`;
    if (fs.existsSync(path.resolve(ctx.cwd, shown))) throw taken(shown);
    ctx.world = world;

    let made;
    try {
      made = await ctx.api().post(`${WB}/author/campaign`, {
        name: world, displayName: title, campaignPrompt: `${title}: a short adventure around one battle.`, gameTheme: 'fantasy', imageProvider: 'gemini', chapter: { label: title },
      });
    } catch (e) {
      if (!(e instanceof CliError) || e.exit !== EXIT.CONFLICT) throw e;
      throw new CliError(EXIT.CONFLICT, e.code, `There is a world called "${world}" already, and this command only makes new ones. Nothing was changed. Fix: another name with --world, or put a battle into the world you have (wg game new, then wg game put).`, {
        data: { world }, next: [wg('game', 'start', title, '--world', `${world}-2`, ...(out ? ['-o', out] : [])), wg('game', 'new', 'battle', '--title', title, '--boss', '-o', shown)],
      });
    }
    save(ctx, shown, file);
    const { mapName } = made.chapter;
    const a = { kind: 'section', campaign: world, mapName, questId: 'Main-1', sceneNumber: 1, branchIndex: 0, sectionIndex: 0 };
    const section = formatAddress(a);
    const put = wg('game', 'put', section, shown);
    const so = { world, file: shown, section };
    try {
      await ctx.api().post(`${WB}/author/apply`, { campaignName: world, ops: firstScene(mapName, title), dryRun: false, note: 'wg game start: the room' });
    } catch (e) {
      if (e instanceof CliError) { e.message = `The world "${world}" and ${shown} are there, but the scene for the battle could not be written: ${e.message}`; e.extra.data = { ...e.extra.data, world, file: shown }; e.extra.next = [`wg validate ${world}`]; }
      throw e;
    }
    let r;
    try {
      r = await checked(ctx, () => applyGame(ctx, a, { op: 'game.put', data: { file } }, { note: `wg game start: ${file.id}`, quiet: ['GAME_ROOM_FIRST'] }), { again: put, saves: true });
    } catch (e) {
      if (e instanceof CliError) { e.message = `The world "${world}" and its room are there, but the battle is not in it yet: ${e.message}`; e.extra.data = { ...e.extra.data, ...so }; }
      throw e;
    }
    let link = null;
    try {
      link = await linkFor(ctx, world, { target: targetOf(a) });
    } catch (e) {
      if (!(e instanceof CliError)) throw e;
      ctx.out.diag('warn', e.code, `The battle is in the world, but there is no link to play it yet: ${e.message}`);
    }
    if (!link) ctx.out.next(wg('game', 'play', section));
    ctx.out.next(wg('game', 'check', shown, '--world', world));
    ctx.out.next(put);
    ctx.out.next('wg explain battle');
    ctx.out.human = [
      `"${title}" is a world now (campaign:${world}, only you can see it), with a battle in its first room.`,
      ...(link ? [`Play it: ${link.playUrl}`, FOR_HUMAN] : []),
      `The battle is in ${shown}, with our own goblins for now. Change the names, the rounds and the words (wg explain battle), check it, and put it in again:`,
      `  ${wg('game', 'check', shown, '--world', world)}`, `  ${put}`,
    ].join('\n');
    return { ...so, batchId: r.batchId || null, game: r.game || null, playUrl: link && link.playUrl, expiresAt: link && link.expiresAt, forYourHuman: link ? FOR_HUMAN : null };
  },
};

// ---------------------------------------------------------------------------
// new, check, put, play
// ---------------------------------------------------------------------------

/** `wg game new race`: no such kind. What there is not has its own sentence for the human. */
function kindOf(kind) {
  if (kind !== undefined && Object.prototype.hasOwnProperty.call(KNOWN.kinds, kind)) return kind;
  const all = Object.keys(KNOWN.kinds);
  const ready = KNOWN.ready && Object.prototype.hasOwnProperty.call(KNOWN.ready, String(kind)) ? KNOWN.ready[kind] : null;
  if (ready) throw new CliError(EXIT.NOT_FOUND, 'GAME_KIND_UNKNOWN', `"${kind}" needs no file: it stands ready as it is. ${ready.is} How it goes into a room: ${ready.how}.`, { data: { ready: { [kind]: ready } }, next: ['wg explain games'] });
  throw new CliError(EXIT.NOT_FOUND, 'GAME_KIND_UNKNOWN', `A game "${kind}" is not possible yet. What can be made is: ${all.join(', ')}. Tell your human, and ask before you make something else than they wished for (data.notThere has the sentence for it).`, {
    data: { kinds: KNOWN.kinds, notThere: KNOWN.notThere }, next: ['wg game kinds'],
  });
}

const fresh = {
  name: 'game new',
  summary: 'The file of a new battle with our own enemies; it passes the check as it is. Works without a network',
  cost: 'free',
  scope: null,
  args: [{ name: 'kind', required: true }],
  flags: [
    { name: 'title', type: 'string', default: 'My Battle', summary: 'what it is called' },
    { name: 'boss', type: 'boolean', summary: 'a boss in the last round' },
    { name: 'rounds', type: 'number', default: 3, summary: `rounds, the boss's included: ${FEWEST.boss} to ${KNOWN.limits.rounds} with a boss, ${FEWEST.plain} to ${KNOWN.limits.rounds} without` },
    OUT('it'),
  ],
  examples: ['wg game new battle --title "Candy Forest" --boss -o candy.battle.json', 'wg game new battle --rounds 4'],
  async run(ctx) {
    const { args, out } = typed(ctx);
    kindOf(args[0]);
    const { title, boss, rounds } = ctx.flags;
    const fewest = boss ? FEWEST.boss : FEWEST.plain;
    if (!Number.isInteger(rounds) || rounds < fewest || rounds > KNOWN.limits.rounds) {
      throw usage(`--rounds is ${rounds}; ${boss ? 'with a boss' : 'without a boss'} a battle has ${fewest} to ${KNOWN.limits.rounds}. ${rounds < fewest ? 'A shorter one is over before anybody is in danger, and the check refuses it.' : 'More is too long for a phone.'}`, {
        next: [wg('game', 'new', 'battle', '--title', title, ...(boss ? ['--boss'] : []), '--rounds', rounds < fewest ? fewest : KNOWN.limits.rounds, ...(out ? ['-o', out] : []))],
      });
    }
    if (!title.trim() || title.length > KNOWN.limits.title || /[<>{}]/.test(title)) throw usage(`--title has 1 to ${KNOWN.limits.title} letters, and none of < > { }: the player reads it on the card.`);
    const file = newBattle({ title: title.trim(), boss, rounds });
    ctx.out.cost({ credits: 0, free: true });
    if (out) {
      save(ctx, out, file);
      ctx.out.next(wg('game', 'check', out, ...(ctx.defaultCampaign ? ['--world', ctx.defaultCampaign] : [])));
    } else ctx.out.next(wg('game', 'new', 'battle', '--title', title, ...(boss ? ['--boss'] : []), '--rounds', rounds, '-o', `${file.id}.battle.json`));
    ctx.out.next('wg explain battle');
    ctx.out.human = out ? `Saved ${out}: ${file.rounds.length} rounds with our own enemies. Change the names, the rounds and the words (wg explain battle), then check it.` : JSON.stringify(file, null, 2);
    return { kind: 'battle', file: out || null, game: file };
  },
};

const check = {
  name: 'game check',
  summary: 'Is the file right? What is wrong in it, why, and the exact fix, and the battle as a map of text. An answer at once; keeps nothing',
  cost: 'free',
  scope: 'edit',
  args: [{ name: 'file', required: true }],
  flags: [WORLD],
  examples: ['wg game check candy.battle.json --world candy-forest', 'cat candy.battle.json | wg game check - --world candy-forest'],
  async run(ctx) {
    const { shown, file } = readGame(ctx, ctx.args[0]);
    const world = await worldFor(ctx, { file, shown, any: true });
    const self = wg('game', 'check', shown, '--world', world);
    const { ok, game, findings, map, rounds } = await checked(ctx, () => ctx.api().request('POST', `${WB}/author/game-check`, { body: { campaignName: world, file }, timeoutMs: CHECK_MS }), { again: self });
    await sayUnpainted(ctx, file, { shown, world });
    ctx.out.next(wg('game', 'play', shown, '--world', world));
    ctx.out.next(`${wg('game', 'try', shown, '--world', world)}   # ${NOBODY_HAS_TO}`);
    ctx.out.human = [verdict({ ok, game, findings }), details({ rounds, map }), `How hard is it? ${wg('game', 'try', shown, '--world', world)}: ${NOBODY_HAS_TO}.`].filter(Boolean).join('\n\n');
    return { ok, world, file: shown, game, findings, rounds, map };
  },
};
const NOBODY_HAS_TO = 'plays it on your computer and says how hard it is; nobody has to';

const tryOut = {
  name: 'game try',
  summary: 'How hard is it? Plays the battle some fifty times on this computer, by the game\'s own rules, and says in plain words how Easy, Normal and Hard play. Nobody has to run it, and nothing waits for it',
  cost: 'free',
  scope: 'edit',
  args: [{ name: 'file', required: true }],
  flags: [WORLD],
  examples: ['wg game try candy.battle.json --world candy-forest'],
  async run(ctx) {
    const { shown, file } = readGame(ctx, ctx.args[0]);
    const world = await worldFor(ctx, { file, shown, any: true });
    const self = wg('game', 'try', shown, '--world', world);
    const r = await checked(ctx, () => ctx.api().request('POST', `${WB}/author/game-check`, { body: { campaignName: world, file, forTry: true }, timeoutMs: CHECK_MS }), { again: self });
    const { HANDS, rulesHere, playHere } = require('../games/try');
    if (!r.forTry || r.forTry.rules !== rulesHere()) {
      throw new CliError(EXIT.CONFLICT, 'GAME_RULES_DIFFER', 'This wg brings other battle rules than the game plays by now, so what it says about this battle could be wrong. Nothing was played, and the battle itself is fine: it passes the check. Fix: install the newest wg (npm i -g, as its page says), then try again. Or let your human play it.', {
        data: { world, file: shown, ok: true }, next: [wg('game', 'play', shown, '--world', world)],
      });
    }
    ctx.log('Playing it on this computer ...');
    const { fair, longest, ...said } = await playHere({ forTry: r.forTry, rounds: r.rounds });
    for (const t of said.tips) ctx.out.diag('info', t.code, sentence(t), t.path);
    ctx.out.next(wg('game', 'play', shown, '--world', world));
    ctx.out.human = [
      `"${r.game.title}", played ${said.runs} times on this computer. How it plays (tell your human this):`, ...said.inWords.map((s) => `  ${s}`),
      ...(said.tips.length ? ['', 'What you may want to change:', ...said.tips.map((t) => `  ${sentence(t)}`)] : []),
      '', details(said),
      '', 'Who played:', ...Object.entries(HANDS).map(([k, is]) => `  ${k}: ${is}`),
    ].join('\n');
    return { world, file: shown, game: r.game, inWords: said.inWords, tips: said.tips, rounds: said.rounds, runs: said.runs, table: said.table, hands: HANDS };
  },
};

const paint = {
  name: 'game paint',
  summary: 'PAID: our service paints what the file describes with "paint". Only the first picture of each place and enemy; show it to your human, and after their yes wg look go has the rest painted. What is painted already is never paid twice',
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'file', required: true }],
  flags: [
    { ...WORLD, summary: 'the world the pictures are for (or --campaign, or $WG_CAMPAIGN)' },
    { name: 'no-stop', type: 'boolean', summary: 'all pictures at once, without a yes to the first. Only when your human asked for exactly that' },
    { name: 'replace', type: 'boolean', summary: 'the words have changed: buy a new version' },
    ...PAID_FLAGS,
  ],
  examples: ['wg game paint candy.battle.json --world candy-forest --quote', 'wg game paint candy.battle.json --world candy-forest'],
  async run(ctx) {
    const { shown, file } = readGame(ctx, ctx.args[0]);
    const world = await worldFor(ctx, { file, shown });
    const self = wg('game', 'paint', shown, '--world', world);
    // a battle that cannot be put anywhere is not worth a picture
    await checked(ctx, () => ctx.api().request('POST', `${WB}/author/game-check`, { body: { campaignName: world, file }, timeoutMs: CHECK_MS }), { again: self, onTheWay: true });
    const wanted = toPaint(file);
    if (!wanted.length) {
      ctx.out.next('wg explain looks');
      ctx.out.human = 'This file wants nothing painted. A look that is to be painted is { "paint": "what one sees" } (wg explain looks).';
      return { world, file: shown, painted: 0, looks: [] };
    }
    const { guides, drawings } = await sendGuides(ctx, { world, file, shown });
    const keeps = keepsOurs(file);
    const said = await paintJob(ctx, {
      world, what: `${wanted.map((w) => w.name).join(', ')}`,
      body: { stage: 'first', file, ...(drawings.length ? { guides } : {}), ...(ctx.flags.replace ? { replace: true } : {}), ...(ctx.flags['no-stop'] ? { noStop: true } : {}) },
      more: { world, file: shown, ...(drawings.length ? { drawings } : {}), ...(keeps ? { keepsOurs: keeps } : {}) },
    }).catch((e) => { throw e.extra && e.extra.data && e.extra.data.findings ? refusal(ctx, e, { again: self }) : e; });
    if (said.looks && said.looks.length && !said.afterTheirYes) ctx.out.next(wg('game', 'play', shown, '--world', world));
    return said;
  },
};

const put = {
  name: 'game put',
  summary: 'The battle goes into a room (it is checked again first). The room is its own: one beat before it, one after. wg revert undoes it',
  cost: 'writing',
  scope: 'edit',
  args: [{ name: 'section-address', required: true }, { name: 'file', required: true }],
  flags: [DRY],
  examples: ['wg game put section:candy-forest/act1_ch1/Main-1/1#0/0 candy.battle.json --dry-run', 'wg game put section:candy-forest/act1_ch1/Main-1/1#0/0 candy.battle.json'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['section']);
    const section = formatAddress(a);
    const { shown, file } = readGame(ctx, ctx.args[1]);
    const dryRun = !!ctx.flags['dry-run'];
    const self = wg('game', 'put', section, shown, ...(dryRun ? ['--dry-run'] : []));
    const r = await checked(ctx, () => applyGame(ctx, a, { op: 'game.put', data: { file } }, { dryRun, note: `wg game put: ${file && file.id}`.slice(0, 300) }), { again: self, saves: true });
    await sayUnpainted(ctx, file, { shown, world: a.campaign });
    if (dryRun) ctx.out.next(wg('game', 'put', section, shown));
    else {
      ctx.out.next(wg('game', 'play', section));
      ctx.out.next(wg('validate', a.campaign));
      if (r.batchId) ctx.out.next(wg('revert', r.batchId, '--campaign', a.campaign));
    }
    const title = (r.game && r.game.title) || file.title;
    ctx.out.human = [
      dryRun ? `"${title}" passes and would go into ${section}. Nothing was written.` : `"${title}" is in ${section} now (batch ${r.batchId}). Undo: ${wg('revert', r.batchId, '--campaign', a.campaign)}`,
      insteadOf(r.instead, dryRun),
    ].filter(Boolean).join('\n\n');
    return { section, world: a.campaign, file: shown, dryRun, batchId: r.batchId || null, game: r.game || null, instead: r.instead || null, findings: r.findings || [], rounds: r.rounds || [] };
  },
};

/** What stood in the room before, and what is not the same in the new file. */
function insteadOf(was, dryRun) {
  if (!was) return dryRun ? 'There is no game in this room yet.' : null;
  if (!was.game) return null; // (a level that is no battle of theirs: a warning of its own says so)
  const lines = (was.changes || []).map((c) => `  ${c.path}: ${c.was === undefined ? '(not there)' : JSON.stringify(c.was)} -> ${c.now === undefined ? '(taken out)' : JSON.stringify(c.now)}`);
  if (!lines.length) return `The same battle stands there already ("${was.title}"): nothing in the file is different.`;
  return [`${dryRun ? 'It would take' : 'It took'} the place of "${was.title}". What is different:`, ...lines, ...(was.more ? [`  and ${was.more} more`] : [])].join('\n');
}

const play = {
  name: 'game play',
  summary: 'A link to the battle by itself, for your human: 24 hours, signed in with this account, writes nothing into the story. Of a room, or straight from a file',
  cost: 'free',
  scope: 'edit',
  args: [{ name: 'section-address-or-file', required: true }],
  flags: [WORLD],
  examples: ['wg game play section:candy-forest/act1_ch1/Main-1/1#0/0', 'wg game play candy.battle.json --world candy-forest'],
  async run(ctx) {
    const [what] = ctx.args;
    let link;
    let of;
    if (isFile(what)) {
      const { shown, file } = readGame(ctx, what);
      const world = await worldFor(ctx, { file, shown, any: true });
      const self = wg('game', 'play', shown, '--world', world);
      link = await checked(ctx, () => linkFor(ctx, world, { file }), { again: self });
      await sayUnpainted(ctx, file, { shown, world });
      of = { world, file: shown };
    } else {
      const a = addr(ctx, what, ['section']);
      try {
        link = await linkFor(ctx, a.campaign, { target: targetOf(a) });
      } catch (e) {
        if (e instanceof CliError && e.code === 'NOT_FOUND') e.extra.next = [wg('game', 'list', a.campaign)];
        throw e;
      }
      of = { world: a.campaign, section: formatAddress(a) };
    }
    ctx.out.cost({ credits: 0, free: true });
    ctx.out.human = `Play: ${link.playUrl}\n${FOR_HUMAN}`;
    return { ...of, game: link.game, playUrl: link.playUrl, expiresAt: link.expiresAt, forYourHuman: FOR_HUMAN };
  },
};

// ---------------------------------------------------------------------------
// kinds, list, show, remove
// ---------------------------------------------------------------------------

const kinds = {
  name: 'game kinds',
  summary: 'What can be made (battles), what fits it, and what is not there yet, each with the sentence for your human. Works without a network',
  cost: 'free',
  scope: null,
  args: [],
  flags: [],
  examples: ['wg game kinds'],
  async run(ctx) {
    ctx.out.next('wg explain battle');
    ctx.out.next('wg game new battle --boss');
    const ready = KNOWN.ready || {};
    ctx.out.human = [
      ...Object.entries(KNOWN.kinds).map(([k, x]) => `${k}: ${x.is}\n  fits: ${x.fits}`),
      ...Object.entries(ready).map(([k, x]) => `${k}: ${x.is}\n  how: ${x.how}`),
      '\nFinished pictures, there for every world (wg explain battle says how):',
      ...['place', ...Object.keys(KNOWN.battle.types)].map((t) => `  ${t}: ${Object.entries(looksFor(t)).map(([k, is]) => `${k} (${is})`).join('; ')}`),
      '\nNot there yet. Ask your human before you make something else:',
      ...KNOWN.notThere.map((n) => `  ${n.wish}: "${n.say}"`),
    ].join('\n');
    return { kinds: KNOWN.kinds, ready, looks: Object.fromEntries(['place', ...Object.keys(KNOWN.battle.types)].map((t) => [t, looksFor(t)])), notThere: KNOWN.notThere };
  },
};

const list = {
  name: 'game list',
  summary: 'The battles of a world: name, room, rounds',
  cost: 'free',
  scope: 'read',
  args: [{ name: 'world', required: true }],
  flags: [],
  examples: ['wg game list candy-forest'],
  async run(ctx) {
    const { campaign } = addr(ctx, ctx.args[0], ['campaign']);
    const r = await ctx.api().get(`${WB}/author/games`, { query: { campaignName: campaign } });
    const { games } = mapAddresses({ games: r.games || [] }, campaign);
    const rows = games.map(({ target, ...g }) => g);
    if (rows[0]) ctx.out.next(wg('game', 'show', `${campaign}/${rows[0].id}`));
    else ctx.out.next('wg game new battle --boss');
    ctx.out.human = rows.length ? rows.map((g) => `${g.id}  "${g.title}"  ${g.rounds} rounds  ${g.address}`).join('\n') : `There is no game in ${campaign}.`;
    return { world: campaign, games: rows };
  },
};

/** The battle in a room, by the room's address: { world, id, at: the server's own address of it }. */
async function gameInRoom(ctx, typedAddress) {
  const a = addr(ctx, typedAddress, ['section']);
  const { games = [] } = await ctx.api().get(`${WB}/author/games`, { query: { campaignName: a.campaign } });
  const want = targetOf(a);
  const g = games.find((x) => Object.keys(want).every((k) => x.target && x.target[k] === want[k]));
  if (!g) throw new CliError(EXIT.NOT_FOUND, 'NOT_FOUND', `There is no game in ${formatAddress(a)}.`, { next: [wg('game', 'list', a.campaign)] });
  return { world: a.campaign, id: g.id, at: g.address };
}

const show = {
  name: 'game show',
  summary: 'The file of a battle as it was put into the world, to change it and put it in again (-o saves it)',
  cost: 'free',
  scope: 'read',
  args: [{ name: 'world/id-or-section-address', required: true }],
  flags: [OUT('the file')],
  examples: ['wg game show candy-forest/candy-forest', 'wg game show section:candy-forest/act1_ch1/Main-1/1#0/0', 'wg game show candy-forest/candy-forest -o candy.battle.json'],
  async run(ctx) {
    const { args, out } = typed(ctx);
    const room = String(args[0]).startsWith('section:') ? await gameInRoom(ctx, args[0]) : null;
    const parts = room ? [room.world, room.id] : String(args[0]).split('/').filter(Boolean);
    const [world, id] = parts.length === 2 ? parts : parts.length === 1 && ctx.defaultCampaign ? [ctx.defaultCampaign, parts[0]] : [];
    if (!id || (!room && /[:#]/.test(args[0]))) throw usage(`"${args[0]}" is not <world>/<id>. The id is the battle's own name in its file; wg game list <world> has them all.`, { next: [parts[0] && !/[:#]/.test(args[0]) ? wg('game', 'list', parts[0]) : 'wg list'] });
    ctx.world = world;
    if (out && fs.existsSync(path.resolve(ctx.cwd, out))) throw taken(out);
    let r;
    try {
      r = await ctx.api().get(`${WB}/author/games`, { query: { campaignName: world, id, ...(room ? { at: room.at } : {}) } });
    } catch (e) {
      if (e instanceof CliError && e.code === 'NOT_FOUND') e.extra.next = [wg('game', 'list', world)];
      throw e;
    }
    const { address: section } = mapAddresses({ game: { address: r.game.address } }, world).game;
    if (out) save(ctx, out, r.file);
    const shown = out || `${id}.battle.json`;
    if (!out) ctx.out.next(wg('game', 'show', `${world}/${id}`, '-o', shown));
    else ctx.out.next(wg('game', 'check', shown, '--world', world));
    ctx.out.next(wg('game', 'play', section));
    ctx.out.human = out ? `Saved ${out}. It stands in ${section}; put it in again there when it is changed.` : JSON.stringify(r.file, null, 2);
    return { world, id, section, ...(r.also ? { alsoIn: mapAddresses({ l: r.also.map((address) => ({ address })) }, world).l.map((x) => x.address) } : {}), file: out || null, game: r.file };
  },
};

const remove = {
  name: 'game remove',
  summary: 'Takes the battle out of a room; the room and its words stay. wg revert brings it back',
  cost: 'free',
  scope: 'edit',
  args: [{ name: 'section-address', required: true }],
  flags: [{ name: 'dry-run', type: 'boolean', summary: 'say what would change; write nothing' }],
  examples: ['wg game remove section:candy-forest/act1_ch1/Main-1/1#0/0'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['section']);
    const section = formatAddress(a);
    const dryRun = !!ctx.flags['dry-run'];
    let r;
    try {
      r = await applyGame(ctx, a, { op: 'game.remove' }, { dryRun, note: 'wg game remove' });
    } catch (e) {
      if (e instanceof CliError && e.code === 'NOT_FOUND') e.extra.next = [wg('game', 'list', a.campaign)];
      throw e;
    }
    ctx.out.cost({ credits: 0, free: true });
    if (dryRun) ctx.out.next(wg('game', 'remove', section));
    else if (r.batchId) ctx.out.next(wg('revert', r.batchId, '--campaign', a.campaign));
    ctx.out.human = dryRun ? `The battle in ${section} would be taken out. Nothing was written.` : `The battle is out of ${section}. Bring it back: ${wg('revert', r.batchId, '--campaign', a.campaign)}`;
    return { section, world: a.campaign, dryRun, batchId: r.batchId || null };
  },
};

// ---------------------------------------------------------------------------
// wg game
// ---------------------------------------------------------------------------

const ALL = [start, fresh, check, tryOut, paint, put, play, kinds, list, show, remove];

const overview = {
  name: 'game',
  summary: 'A battle of your own inside a world: write a small file, check it, put it into a room. Begin with wg game start',
  cost: 'free',
  scope: null,
  args: [],
  flags: [],
  examples: ALL.map((c) => `${c.examples[0]}   # ${truncate(c.summary, 110)}`),
  async run(ctx) {
    if (ctx.args.length) throw new CliError(EXIT.USAGE, 'UNKNOWN_COMMAND', `There is no wg game ${ctx.args[0]}. There are: ${ALL.map((c) => c.name.slice(5)).join(', ')}.`, { next: ['wg help game'] });
    ctx.out.next('wg explain games');
    ctx.out.next('wg game start "Candy Forest"');
    ctx.out.human = ALL.map((c) => `wg ${c.name.padEnd(12)} ${c.summary}`).join('\n');
    return { commands: ALL.map((c) => ({ name: c.name, summary: c.summary, example: c.examples[0] })) };
  },
};

module.exports = gamesOpen() ? [overview, ...ALL] : [];
