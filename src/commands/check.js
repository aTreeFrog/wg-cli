'use strict';

const { CliError, EXIT, usage } = require('../exit');
const { formatAddress } = require('../address');
const { WB, addr, campaignDoc, sceneDoc, questFlow } = require('../resolve');
const { STORY_SPEC, storySpecFor, BEAT_MARKER } = require('../snapshots/author/storyCraft');
const BILLING = require('../snapshots/billing.json');
const { gamesOpen } = require('../games');

/**
 * wg check <quest|scene>: what an epic quest carries (wg explain epic), counted scene by scene (FREE, reads only).
 * wg validate says whether a world plays; this says what a scene still lacks to be a good one. Exact facts only: lists,
 * fields, lengths, records and files. It never reads what a text means: those questions it hands to whoever ran it
 * (data.scenes[].askYourself).
 *   broken    the players would notice: a foe nobody can fight, a thing without a record, a file that is gone (exit 1)
 *   toWrite   free: words, fields (exit 1 with --strict). Only what every good scene needs: how many finds, games or choices a
 *             scene has is its story's business, or all worlds come out alike, so those are ideas
 *   toPaint   costs credits: pictures and sounds
 *   ideas     what would make it better, never counted
 */

const PICTURE = BILLING.routePrices['author/scene-image'];
const SOUND = BILLING.routePrices['author/monitor-media:sound'];
const NEED = Object.freeze({ pictures: 2, sounds: 2 });
const FIGHT_PILLARS = new Set(['combat', 'ambush']);

const arr = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (typeof v === 'string' ? v.trim() : '');
const words = (beat) => String(beat || '').split(BEAT_MARKER)[0].trim();
const some = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** The names a room's notes hand to the fight: roleplayCombatEnemyNPCs: ['A'], enemies: ['B', 'C'] (the game's own fields, as they are written there). */
const foesInNotes = (notes) => [...notes.matchAll(/(?:roleplayCombatEnemyNPCs|\benemies):\s*\[([^\]]*)\]/g)].flatMap((m) => [...m[1].matchAll(/'((?:[^'\\]|\\.)*)'|"([^"]+)"/g)].map((n) => (n[1] || n[2]).replace(/\\'/g, '\'')));

/** Records and files, each read once. */
function reader(ctx, campaign, checkFiles) {
  const api = ctx.api();
  const seen = new Map();
  const once = (key, read) => { if (!seen.has(key)) seen.set(key, read()); return seen.get(key); };
  const record = (route, key, name) => once(`${key}:${name}`, () => api.get(`${WB}/${route}`, { query: { campaignName: campaign, name } }).then((r) => r[key] || null, (e) => { if (e && e.exit === EXIT.NOT_FOUND) return null; throw e; }));
  const base = ctx.auth().api;
  return {
    npc: (name) => record('get-npc', 'npc', name),
    enemy: (name) => record('get-enemy', 'enemy', name),
    item: (name) => record('get-item', 'item', name),
    /** Only a clear "not there" counts as gone: a line that is down says nothing about the file. */
    gone: (url) => (checkFiles ? once(`file:${url}`, async () => {
      try { return [404, 410].includes((await fetch(new URL(url, base), { method: 'HEAD', signal: AbortSignal.timeout(15000) })).status); } catch { return false; }
    }) : false),
  };
}

/** Every picture, sound and film a scene names (an address can carry its phone's shape: …#tall=…). */
function filesOf(branch) {
  const out = new Set();
  const visit = (v) => {
    if (typeof v === 'string') for (const url of v.split('#tall=')) { if (/^(https?:\/\/|\/)[^\s"]+\.(jpe?g|png|webp|svg|mp3|m4a|wav|ogg|mp4|webm)(\?|$)/i.test(url)) out.add(url); } else if (v && typeof v === 'object') Object.values(v).forEach(visit);
  };
  visit(branch);
  return [...out];
}

/** The two numbers of a foe nobody can win against, by the game's own count: about 3 health a round for one hero, who starts with 16. */
const ROUND = 3; const LONG = 45; const NEW_HERO = 16;
function tooStrong(name, { maxHealth, attacks }, write, where, newHeroes) {
  if (Number(maxHealth) > LONG) write(`"${name}" has ${maxHealth} health: about ${Math.ceil(maxHealth / ROUND)} rounds for one hero. A foe has 6 to 14, a first boss 14 to 20`, `wg set ${where} ${where.startsWith('npc:') ? 'stats.' : ''}maxHealth=…`, where);
  for (const a of newHeroes ? arr(attacks) : []) {
    const [, n, d, plus] = /^(\d+)d(\d+)([+-]\d+)?$/.exec(str(a && a.damage)) || [];
    if (n && n * d + Number(plus || 0) >= NEW_HERO) write(`One blow of "${a.name}" (${a.damage}) can take all ${NEW_HERO} health of a new hero. 1d4+1 or 1d6+1 is right for a beginner`, `wg get ${where} --field ${where.startsWith('npc:') ? 'stats.' : ''}attacks`, where);
  }
}

async function checkBranch(read, { branch, at, last, spec, campaign, faces, newHeroes }) {
  const rooms = arr(branch.sections);
  const moments = arr(branch.monitors);
  const roomAt = (i) => `section:${at.slice('branch:'.length)}/${i}`;
  const broken = []; const toWrite = []; const toPaint = []; const ideas = []; const askYourself = [];
  const put = (list) => (what, run, where = at, credits) => list.push({ what, do: run, where, ...(credits ? { credits } : {}) });
  const isBroken = put(broken); const write = put(toWrite); const paint = put(toPaint); const idea = put(ideas);

  const pictures = moments.filter((m) => m.functionName === 'ProvideImage' && str(arr(m.functionVariables)[0]));
  const sounds = moments.filter((m) => m.functionName === 'ProvideImage' && str(arr(m.functionVariables)[1]));
  const beds = rooms.filter((r) => str(r.ambienceUrl));
  const quiet = rooms.filter((r) => r.quiet === true);
  const deeds = rooms.filter((r) => r.deed);
  const choices = rooms.filter((r) => r.choice);
  const discover = rooms.filter((r) => r.examine !== false && arr(r.hotspots).length);
  const finds = new Map(); // name -> the room that hands it over (-1: any)
  for (const m of moments) if (m.functionName === 'GiveEquipment' && str(arr(m.functionVariables)[0])) finds.set(m.functionVariables[0], Number.isInteger(m.maxScenePart) ? m.maxScenePart : -1);
  rooms.forEach((r, i) => arr(r.completionRewards).forEach((w) => { if (w && w.type === 'item' && str(w.itemName)) finds.set(w.itemName, i); }));
  const cast = arr(branch.majorNPCs);
  const listed = arr(branch.enemies);
  const fights = [];
  const unused = [];
  const foes = new Set(listed);

  // --- the rooms
  if (rooms.length < spec.sectionsPerBranch.min || rooms.length > spec.sectionsPerBranch.max) write(`${some(rooms.length, 'room')}: ${spec.sectionsPerBranch.min} to ${spec.sectionsPerBranch.max} is right`, rooms.length < spec.sectionsPerBranch.min ? `wg section add ${at} --name "<place>" --entry "…" --exit "…"` : 'split it into two scenes');
  rooms.forEach((r, i) => {
    const name = r.sectionName || `room ${i}`;
    const notes = arr(r.dmInstructions).join('\n');
    const named = foesInNotes(notes);
    named.forEach((n) => foes.add(n));
    const fight = named.length || FIGHT_PILLARS.has(r.pillar);
    if (fight) fights.push(name);
    if (fight && !r.level) {
      const lost = named.filter((n) => !cast.includes(n) && !listed.includes(n));
      for (const n of lost) isBroken(`Nobody can fight "${n}" in "${name}": the name is not in this scene's majorNPCs or enemies`, `wg set ${at} majorNPCs:='${JSON.stringify([...cast, n])}'`, roomAt(i));
      if (!named.length && !listed.length) isBroken(`"${name}" is a fight, and nobody is there to fight: no name in its notes, none in the scene's enemies`, `wg set ${at} enemies:='["<Foe>"]'`, roomAt(i));
      askYourself.push(`"${name}": do its notes say what happens when the heroes lose, and does the story go on from there?`);
    }
    arr(r.content).forEach((beat, b) => {
      const n = words(beat).length;
      if (n > spec.maxBeatChars) write(`"${name}", beat ${b + 1} is ${n} characters: about ${spec.beatChars.target} reads best, ${spec.beatChars.max} at most`, `wg get ${roomAt(i)} --field content.${b}`, roomAt(i));
    });
    if (!r.level && !str(r.sectionImageUrl) && !(i === 0 && (str(branch.firstPicture) || str(branch.locationImageUrl)))) paint(`A painting of "${name}"`, `wg image scene ${roomAt(i)}`, roomAt(i), PICTURE);
  });

  // --- how it begins
  if (!str(branch.defaultOpeningMessage)) write('The first words of the scene', `wg set ${at} defaultOpeningMessage="…"`);
  // (the game shows the first two; a scene that opens with a choice of its own needs none)
  if (!branch.openingCard && arr(branch.defaultOpeningSuggestions).length < 2) write(`${STORY_SPEC.suggestions.count} things to do right away, under the first words`, `wg set ${at} defaultOpeningSuggestions:='["…","…","…"]'`);
  // (a movie ends on the place itself)
  if (!str(branch.firstPicture) && !branch.openingFilm) paint('A first picture of its own: the place as the heroes meet it', `wg image scene ${at} --first --about "…"`, at, PICTURE);

  // --- what is seen and heard
  if (pictures.length < NEED.pictures) paint(`${some(NEED.pictures - pictures.length, 'more moment')} that everybody sees`, `wg monitor add ${roomAt('<room>')} --question "Has … just …?" --image "…" --wide`, at, PICTURE * (NEED.pictures - pictures.length));
  const heard = sounds.length + beds.length;
  if (heard < NEED.sounds) paint(`${some(NEED.sounds - heard, 'more sound')} (one can come with a picture)`, `wg monitor add ${roomAt('<room>')} --question "Has … just …?" --sound "…"`, at, SOUND * (NEED.sounds - heard));
  if (!str(branch.backgroundAudio)) idea('Music of its own (now the game plays its own quiet track)', `wg music library   (free, ready-made: then wg music use <id> ${at}; a new one: wg music ${at} --prompt "…")`);
  if (!branch.openingFilm) idea('A movie at the start, for the scenes that deserve one', `wg movie pictures ${at}`);

  // --- what happens in it
  if (!last && !quiet.length) write('A quiet room to breathe in: a meal, a fire, a talk', `wg set ${roomAt('<room>')} quiet:=true`);
  for (const [i, r] of rooms.entries()) if (r.quiet === true && r.deed) write(`"${r.sectionName}" is the quiet room and has the kind-or-cruel moment too: move one of them`, 'wg explain deeds', roomAt(i));
  if (deeds.length > 1) write(`${deeds.length} kind-or-cruel moments: the game pays one a scene, keep one`, `wg set ${roomAt('<room>')} deed:=null`);
  if (!finds.size && !last) idea('Nothing to find here. What of this very place would help soon after?', `wg item add ${campaign} --kind equipment --name "…"   then   wg monitor event ${roomAt('<room>')} give "…" --question "Has the hero just taken …?"`);
  for (const [name, from] of finds) {
    // eslint-disable-next-line no-await-in-loop
    const it = await read.item(name);
    if (!it) { isBroken(`"${name}" is handed over and there is no such thing in this world`, `wg item add ${campaign} --kind equipment --name "${name}" …`); continue; }
    // eslint-disable-next-line no-await-in-loop
    if (str(it.icon) && await read.gone(it.icon)) isBroken(`The icon of "${name}" is not there: ${it.icon}`, `wg set item:${campaign}/equipment/${encodeURIComponent(name)} icon=/icons/torch_light.svg`);
    // what heals, is worn or strikes is good for something by itself; the rest wants a room that names it (looked for in the whole quest)
    if (it.property !== 'currentHealth' && !it.wearable && !(it.more && it.more.brings) && !rooms.some((r, i) => i !== from && JSON.stringify(r).includes(name))) unused.push(name);
  }

  // --- who is in it
  for (const name of new Set([...cast, ...foes])) {
    // eslint-disable-next-line no-await-in-loop
    const who = (cast.includes(name) || !listed.includes(name) ? await read.npc(name) : null) || (foes.has(name) ? await read.enemy(name) : null);
    const kind = who && !cast.includes(name) && listed.includes(name) ? 'enemy' : 'npc';
    const his = `${kind}:${campaign}/${encodeURIComponent(name)}`;
    if (!who) { isBroken(`"${name}" is in this scene and has no record`, foes.has(name) && !cast.includes(name) ? `wg enemy add ${campaign} --name "${name}" armorClass=11 maxHealth=10 attacks:='[…]'` : `wg npc add ${campaign} --name "${name}" …`); continue; }
    if (foes.has(name) && !arr(who.attacks).length && !arr((who.stats || {}).attacks).length) isBroken(`"${name}" has nothing to hit with: a foe needs armor, health and an attack`, kind === 'enemy' ? `wg set ${his} attacks:='[{"name":"…","attackBonus":3,"damage":"1d6+1","type":"melee","distance":5}]'` : `wg set ${his} stats:='{"armorClass":11,"maxHealth":12,"attacks":[{"name":"…","attackBonus":3,"damage":"1d6+1","type":"melee","distance":5}]}'`, his);
    if (foes.has(name)) tooStrong(name, kind === 'enemy' ? who : who.stats || {}, write, his, newHeroes);
    const face = str(who.userImageUrl || who.imageUrl);
    if (!face) { if (!faces.has(his)) paint(`A face for "${name}"`, `wg portrait ${his}`, his, BILLING.jobEstimates['image-regenerate']); faces.add(his); }
    // eslint-disable-next-line no-await-in-loop
    else if (await read.gone(face)) isBroken(`The portrait of "${name}" is gone: ${face}`, `wg portrait ${his}`, his);
  }

  const files = filesOf(branch);
  for (let i = 0; i < files.length; i += 8) {
    const part = files.slice(i, i + 8);
    // eslint-disable-next-line no-await-in-loop
    (await Promise.all(part.map((url) => read.gone(url)))).forEach((gone, n) => { if (gone) isBroken(`A file that is gone: ${part[n]}`, `wg get ${at}`); });
  }
  if (!last && !str((branch.ownWay || {}).holds)) idea('What holds here until a later scene? A player with good ideas can end the quest right here: say it in the notes of the first and the last room, and in ownWay', `wg set ${at} ownWay:='${JSON.stringify({ ...(branch.ownWay || {}), holds: '…' }).replace(/'/g, '’')}'`);
  if (!deeds.length) askYourself.push('No kind-or-cruel moment here (right for about every other scene): is there something to work out, trick or get past, with two ways to do it?');
  return {
    address: at, name: str(branch.objectiveTitle) || str(branch.locationName),
    has: { rooms: rooms.length, quietRooms: quiet.length, pictures: pictures.length, sounds: heard, finds: finds.size, fights: fights.length, games: rooms.filter((r) => r.level).length, choicesThatAct: choices.length, kindOrCruel: deeds.length, paintingsToDiscover: discover.length, people: cast.length, movie: !!branch.openingFilm },
    broken, toWrite, toPaint, ideas, askYourself,
    // for whoever looks at the whole quest (not in the answer)
    more: { unused, order: rooms.map((r) => r.pillar || '').join(' > '), text: JSON.stringify(rooms) },
  };
}

const ALWAYS_ASK = [
  'Does the first line say who sent the heroes, what they must do and why it matters?',
  'Does a low roll really lose something, and a success really give something?',
  'Is anybody or anything named before the players have met it, or a secret given away by a name, a picture or a note?',
  'Play it: once tapping only the buttons, once talking a lot, once on a road of your own (wg explain epic prove).',
];

/** What only the whole quest shows. */
function checkQuest(scenes, { base, planned, first }) {
  const ways = scenes.flatMap((s) => s.ways);
  const toWrite = []; const ideas = [];
  const n = scenes.length;
  const half = Math.max(1, Math.floor(n / 2));
  const withDeed = scenes.filter((s) => s.ways.some((w) => w.has.kindOrCruel)).length;
  if (withDeed < half) toWrite.push({ what: `${some(half - withDeed, 'more scene')} with a kind-or-cruel moment (about every other scene)`, do: 'wg explain deeds', where: `quest:${base}` });
  if (planned > n) ideas.push({ what: `${n} of ${planned} planned scenes are written`, do: `wg scene add quest:${base} --data @scene.json` });
  if (!ways.some((w) => w.has.choicesThatAct)) ideas.push({ what: 'A choice that acts the moment one taps, at the one place that deserves it', do: 'wg explain choices' });
  if (!ways.some((w) => w.has.paintingsToDiscover)) ideas.push({ what: 'Things to discover in a painting, in about every other scene (free, once it is painted)', do: `wg discover quest:${base}` });
  // (a game seen through the hero's eyes: one in a quest at least; only while wg has the commands for it)
  if (gamesOpen() && !ways.some((w) => w.has.games)) ideas.push({ what: "No battle seen through the hero's eyes yet: at a wall, a gate, a bridge or a ship, in the middle of a scene", do: 'wg explain games' });
  if (!first.remembers) ideas.push({ what: 'Something the heroes did that comes back in a later room', do: 'wg explain echoes' });
  // an order of rooms that repeats is felt long before anybody can say why
  const orders = scenes.map((s) => s.ways[0] && s.ways[0].more.order);
  const same = orders.findIndex((o, i) => o && orders.indexOf(o) !== i);
  if (same > 0) ideas.push({ what: `Scenes ${scenes[orders.indexOf(orders[same])].sceneNumber} and ${scenes[same].sceneNumber} run in the same order (${orders[same]}): begin one of them somewhere else`, do: 'wg explain epic' });
  if (!first.answers) ideas.push({ what: 'The first tap of the quest answered at once, in your own words', do: 'wg explain opening' });
  return { toWrite, ideas };
}

const line = (t) => `  - ${t.what}${t.credits ? ` (${t.credits} credits)` : ''}\n      ${t.do}`;

function toText(d) {
  const L = [`${d.name || d.address}${d.objective ? `: ${d.objective}` : ''}`];
  const group = (title, list) => { if (list.length) L.push(`  ${title}`, ...list.map(line)); };
  for (const s of d.scenes) {
    const h = s.has;
    L.push('', `${s.address}  ${s.name}`,
      `  ${[some(h.rooms, 'room'), `${h.quietRooms} quiet`, some(h.pictures, 'picture moment'), some(h.sounds, 'sound'), some(h.finds, 'thing', 'things') + ' to find', some(h.fights, 'fight'), h.choicesThatAct ? some(h.choicesThatAct, 'choice') + ' that act' + (h.choicesThatAct === 1 ? 's' : '') : null, h.kindOrCruel ? 'kind or cruel' : null, h.movie ? 'a movie' : null].filter(Boolean).join(' · ')}`);
    group('BROKEN, the players would notice:', s.broken);
    group('To write:', s.toWrite);
    group('To paint:', s.toPaint);
    group('Ideas:', s.ideas);
    if (s.askYourself.length) L.push('  Ask yourself:', ...s.askYourself.map((q) => `  ? ${q}`));
    if (!s.broken.length && !s.toWrite.length && !s.toPaint.length) L.push('  Everything is there.');
  }
  if (d.quest && (d.quest.toWrite.length || d.quest.ideas.length)) { L.push('', 'THE WHOLE QUEST'); group('To write:', d.quest.toWrite); group('Ideas:', d.quest.ideas); }
  L.push('', 'No program can tell, so look yourself:', ...d.askYourself.map((q) => `? ${q}`), '', d.verdict);
  return L.join('\n');
}

const check = {
  name: 'check',
  summary: 'What a quest or a scene still lacks to be an epic one (FREE, reads only; wg explain epic): counts rooms, pictures, sounds, things to find, fights, faces and choices scene by scene, finds what is broken (a foe nobody can fight, a thing without a record, a file that is gone) and a foe nobody can beat, and says the next command for each. Exact facts; what a text means it asks you. wg validate says whether it plays',
  cost: 'free',
  scope: 'read',
  args: [{ name: 'quest-or-scene-address', required: true }],
  flags: [
    { name: 'strict', type: 'boolean', summary: 'what is still to write is an error too (exit 1), not only what is broken' },
    { name: 'no-files', type: 'boolean', summary: 'do not ask whether every picture, sound and film is still there (faster)' },
  ],
  examples: ['wg check quest:ember-vale/act1_ch1/Main-1', 'wg check scene:ember-vale/act1_ch1/Main-1/2', 'wg check quest:ember-vale/act1_ch1/Main-1 --strict --no-files'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['quest', 'scene', 'branch', 'section', 'campaign', 'chapter']);
    if (!a.questId) throw usage(`wg check looks at one quest or one scene: quest:${a.campaign}/act1_ch1/Main-1`, { next: [`wg show ${a.campaign}`] });
    const base = `${a.campaign}/${a.mapName}/${a.questId}`;
    const flow = await questFlow(ctx, a);
    const quest = flow.quest || {};
    const count = Number(flow.sceneCount) || 0;
    const numbers = a.sceneNumber ? [a.sceneNumber] : Array.from({ length: count }, (_, i) => i + 1);
    if (!numbers.length) throw new CliError(EXIT.NOT_FOUND, 'NOT_FOUND', `quest:${base} has no scenes yet`, { next: [`wg apply --example --epic --campaign ${a.campaign} --out epic.json`, 'wg explain epic'] });
    const planned = Math.max(Number(quest.plannedSceneCount) || 0, count);
    // how long a beat may be is the world's text style (one it does not say is simple)
    const spec = storySpecFor((await campaignDoc(ctx, a.campaign)).textStyle);
    const read = reader(ctx, a.campaign, !ctx.flags['no-files']);
    const scenes = [];
    const first = { remembers: false, answers: false };
    const faces = new Set(); // a face is painted once, however many scenes it is in
    for (const n of numbers) {
      // eslint-disable-next-line no-await-in-loop
      const doc = await sceneDoc(ctx, { ...a, kind: 'scene', sceneNumber: n });
      const ways = [];
      for (const [b, branch] of doc.branches.entries()) {
        if (a.branchIndex !== undefined && a.branchIndex !== null && a.branchIndex !== b) continue;
        if (n === 1 && arr(branch.openingAnswers).length) first.answers = true;
        if (arr(branch.sections).some((s) => arr(s.echoes).length)) first.remembers = true;
        // eslint-disable-next-line no-await-in-loop
        ways.push(await checkBranch(read, { branch, at: `branch:${base}/${n}#${b}`, last: n >= planned && !quest.moreToCome, spec, campaign: a.campaign, faces, newHeroes: a.mapName === 'act1_ch1' }));
      }
      scenes.push({ sceneNumber: n, ways });
    }
    const all = scenes.flatMap((s) => s.ways);
    scenes.forEach((s, i) => s.ways.forEach((w) => {
      for (const name of w.more.unused) {
        if (scenes.slice(i + 1).some((l) => l.ways.some((o) => o.more.text.includes(name)))) continue;
        w.ideas.push({ what: `No later room names "${name}": say in the notes of one where it helps`, do: `wg get ${w.address} --field sections`, where: w.address });
      }
    }));
    const whole = a.sceneNumber ? null : checkQuest(scenes, { base, planned, first });
    const sum = (key) => all.reduce((t, s) => t + s[key].length, 0) + (whole && whole[key] ? whole[key].length : 0);
    const counts = { scenes: scenes.length, broken: sum('broken'), toWrite: sum('toWrite'), toPaint: sum('toPaint') };
    const credits = all.flatMap((s) => s.toPaint).reduce((t, p) => t + (p.credits || 0), 0);
    const written = !counts.broken && !counts.toWrite;
    const verdict = [
      counts.broken ? `${some(counts.broken, 'thing')} broken: fix ${counts.broken === 1 ? 'it' : 'them'} first.` : null,
      counts.toWrite ? `${some(counts.toWrite, 'thing')} still to write.` : null,
      written ? 'The story has everything. Now play it.' : null,
      counts.toPaint ? `Still to paint: about ${credits} credits (wg art ${a.campaign} makes the paintings and faces; play it first).` : null,
    ].filter(Boolean).join(' ');
    for (const s of all) {
      delete s.more;
      for (const t of s.broken) ctx.out.diag('error', 'CHECK_BROKEN', `${t.what} (${t.do})`, t.where);
      for (const t of s.toWrite) ctx.out.diag(ctx.flags.strict ? 'error' : 'warn', 'CHECK_TO_WRITE', `${t.what} (${t.do})`, t.where);
    }
    for (const t of whole ? whole.toWrite : []) ctx.out.diag(ctx.flags.strict ? 'error' : 'warn', 'CHECK_TO_WRITE', `${t.what} (${t.do})`, t.where);
    if (counts.broken || (ctx.flags.strict && counts.toWrite)) ctx.exit = EXIT.FAIL;
    const data = {
      address: a.sceneNumber ? formatAddress(a) : `quest:${base}`, name: quest.name || null, objective: quest.questObjective || null,
      written, complete: written && !counts.toPaint, counts, ...(credits ? { creditsToPaint: credits } : {}),
      scenes: all, ...(whole ? { quest: whole } : {}), askYourself: ALWAYS_ASK, verdict,
    };
    ctx.out.human = toText(data);
    ctx.out.next(`wg validate quest:${base} --strict`);
    ctx.out.next(`wg play scene:${base}/${numbers[0]}`);
    if (counts.toPaint && !counts.broken) ctx.out.next(`wg art ${a.campaign}`);
    return data;
  },
};

module.exports = [check];
