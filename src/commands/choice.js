'use strict';

const { CliError, EXIT, usage } = require('../exit');
const { formatAddress } = require('../address');
const { addr, branchDoc } = require('../resolve');
const { SNAP } = require('../schema');
const { writeOne, DRY } = require('./author');

/**
 * A choice that acts the moment the player taps (section.choice; all FREE):
 *   wg choice put <section> --key … --after … --prompt … --option "Label | line | means" --does "moments=…; health=-3; xp=20" …
 *   wg choice show <section>      what each button does, with the address of every picture and sound
 *   wg choice remove <section>
 * The whole of it from a file: wg set <section> choice:=@choice.json. The game's side: lib/gm/readyChoice.js; its checks: wg validate.
 */

const SECTION = { name: 'section-address', required: true };
const DOES = 'moments, entrance, uses, health, hurt, gold, xp, say, stay, then';

/** "Hide her" -> "hide-her": the word a button is remembered by, unless it is given. */
const wordOf = (label) => label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '').slice(0, 24).replace(/-+$/, '');

/** --option "Look down | I lean over and look down. | They look into the well. | looked" */
function readOption(text, n) {
  const parts = String(text).split('|').map((part) => part.trim());
  const [label = '', line = '', means = '', word = ''] = parts;
  if (parts.length > 4) throw usage(`--option ${n + 1} has ${parts.length} parts, and a button has four at most: no "|" inside the words themselves`);
  if (!label || !line || !means) throw usage(`--option ${n + 1} needs three parts: "Look down | I lean over and look down. | They look into the well." (the words on the button | the hero's own words | what counts as it when somebody says it differently; a fourth is the word it is remembered by)`);
  return { word: word || wordOf(label) || `way-${n + 1}`, label, line, means };
}

/** --does "moments=Well_Eyes; entrance=dark; xp=20; say=You looked." */
function readDoes(text, n) {
  const out = {};
  for (const part of String(text).split(';').map((p) => p.trim()).filter(Boolean)) {
    const at = part.indexOf('=');
    const key = at > 0 ? part.slice(0, at).trim() : '';
    const value = at > 0 ? part.slice(at + 1).trim() : '';
    if (!key || !value || !DOES.split(', ').includes(key)) throw usage(`--does ${n + 1}: "${part}" is not one of ${DOES} (each as name=value, with ";" between them)`);
    if (key === 'moments') out.moments = value.split(',').map((v) => v.trim()).filter(Boolean);
    else if (['health', 'gold', 'xp'].includes(key)) {
      if (!/^[+-]?\d+$/.test(value)) throw usage(`--does ${n + 1}: ${key} is a whole number, e.g. ${key}=${key === 'health' ? '-3 or +5' : '20'}`);
      out[key] = Number(value);
    } else if (key === 'stay') {
      if (value !== 'true') throw usage(`--does ${n + 1}: stay=true, or leave it out (the button that begins the room's stay: wg explain stay)`);
      out.stay = true;
    } else out[key] = value;
  }
  return out;
}

const listOf = (v) => (Array.isArray(v) ? v : v === undefined ? [] : [v]);

/** The section, its branch and its choice, or a clear no. */
async function sectionOf(ctx) {
  const a = addr(ctx, ctx.args[0], ['section']);
  const branch = await branchDoc(ctx, a);
  const section = (Array.isArray(branch.sections) ? branch.sections : [])[a.sectionIndex];
  if (!section) throw new CliError(EXIT.NOT_FOUND, 'NOT_FOUND', `Section not found: ${formatAddress(a)} (this branch has ${(branch.sections || []).length} section(s), numbered from 0)`, { data: { address: formatAddress(a) } });
  return { a, branch, section };
}

const put = {
  name: 'choice put',
  summary: 'Give a room a choice that acts the moment the player taps (FREE; for what may happen at any time, a monitor: wg explain moments): your question, two or three buttons, and what each does at once: a picture with a big entrance, a sound, a thing used or found, health, gold, XP (wg explain choices)',
  cost: 'free',
  scope: 'edit',
  args: [SECTION],
  flags: [
    { name: 'key', type: 'string', summary: 'what the choice is remembered by, one meaning in the whole world, e.g. well.eyes (required)' },
    { name: 'prompt', type: 'string', summary: 'the question on the card, at most 70 characters (required)' },
    { name: 'after', type: 'number', default: 1, summary: 'the beat of the room it follows' },
    { name: 'option', type: 'list', summary: '"the words on the button | the hero\'s own words | what counts as it when somebody says it differently" (2 or 3 of them)' },
    { name: 'does', type: 'list', summary: `what happens at once, for the first button, then the second …: "moments=Well_Eyes; entrance=dark; health=-3; hurt=fire; xp=20; say=You looked." (${DOES})` },
    { name: 'buttons', type: 'boolean', summary: 'two plain buttons under the reply instead of a card, for small things' },
    DRY,
  ],
  examples: [
    'wg choice put section:ember-vale/act1_ch1/Main-1/2#0/1 --key well --after 2 --prompt "Something breathes down there." --option "Look down | I lean over and look down. | They look into the well." --does "moments=Well_Eyes; entrance=dark; xp=20; say=You looked." --option "Ring the bell | I ring the silver bell. | They ring the bell." --does "moments=Bell_Taken; health=+5"',
    'wg set section:ember-vale/act1_ch1/Main-1/2#0/1 choice:=@well.json',
  ],
  async run(ctx) {
    const f = ctx.flags;
    const { a, branch, section } = await sectionOf(ctx);
    if (!f.key || !f.prompt) throw usage('wg choice put needs --key (what it is remembered by) and --prompt (the question)');
    const options = listOf(f.option).map(readOption);
    const does = listOf(f.does).map(readDoes);
    if (options.length < 2 || options.length > 3) throw usage(`A choice has 2 or 3 buttons: give --option two or three times (you gave ${options.length})`);
    if (does.length > options.length) throw usage(`There are ${does.length} --does for ${options.length} --option: the first --does is the first button's, and so on`);
    if (section.deed) throw new CliError(EXIT.CONFLICT, 'CONFLICT', `${formatAddress(a)} has a kind-or-cruel moment (deed), and a room has one card. Nothing was written.`, { next: [`wg set ${formatAddress(a)} deed:=null`] });
    const choice = {
      key: String(f.key), prompt: String(f.prompt), after: f.after === undefined ? 1 : f.after, ...(f.buttons ? { look: 'buttons' } : {}),
      options: options.map((o, i) => ({ ...o, ...(does[i] && Object.keys(does[i]).length ? { does: does[i] } : {}) })),
    };
    const r = await writeOne(ctx, { op: 'section.update', address: a, data: { choice } });
    if (section.choice) ctx.out.diag('info', 'CHOICE_REPLACED', `This room had a choice already ("${section.choice.prompt}"): this one takes its place, whole, with the words that came after it (wg revert brings it back)`, formatAddress(a));
    for (const o of options.keys()) for (const title of does[o]?.moments || []) {
      if (momentOf(branch, title).missing) ctx.out.diag('warn', 'CHOICE_MOMENT', `The button "${options[o].label}" names the moment "${title}", and this scene has none of that name yet: until it has, nothing of it comes (wg monitor list ${formatAddress({ ...a, kind: 'branch', sectionIndex: undefined })})`, formatAddress(a));
    }
    ctx.out.next(`wg choice show ${formatAddress(a)}`);
    ctx.out.next(`wg validate ${a.campaign}`);
    return { address: formatAddress(a), choice, ...r };
  },
};

/** What a named moment is, for whoever reads it: its picture, its phone's shape, its sound, what it gives. */
function momentOf(branch, title) {
  const m = (branch.monitors || []).find((x) => x && x.questionTitle === title);
  if (!m) return { title, missing: true };
  const v = Array.isArray(m.functionVariables) ? m.functionVariables : [];
  if (m.functionName !== 'ProvideImage') return { title, does: m.functionName, ...(v[0] ? { what: v[0] } : {}) };
  const [picture, tall] = String(v[0] || '').split('#tall=');
  const video = /\.(mp4|webm|mov|m4v)$/i.test(String(v[4] || '').split(/[?#]/)[0]) ? v[4] : null;
  return { title, ...(picture ? { picture } : {}), ...(tall ? { tall } : {}), ...(v[1] ? { sound: v[1] } : {}), ...(video ? { film: video } : {}) };
}

function momentLines(m) {
  if (m.missing) return [`      ${m.title}: THIS SCENE HAS NO SUCH MOMENT`];
  return [
    `      ${m.title}${m.does ? `: ${m.does}${m.what ? ` ${m.what}` : ''}` : ''}`,
    ...['picture', 'tall', 'sound'].filter((k) => m[k]).map((k) => `        ${k.padEnd(8)} ${m[k]}`),
    ...(m.film ? [`        film     ${m.film} (comes with the words, not at the tap)`] : []),
  ];
}

const show = {
  name: 'choice show',
  summary: 'What each button of a room\'s choice does at once, with the address of every picture and sound, and the words after it (FREE)',
  cost: 'free',
  scope: 'read',
  args: [SECTION],
  examples: ['wg choice show section:ember-vale/act1_ch1/Main-1/2#0/1'],
  async run(ctx) {
    const { a, branch, section } = await sectionOf(ctx);
    const at = formatAddress(a);
    const c = section.choice;
    if (!c) {
      ctx.out.human = `${section.sectionName || at} has no choice that acts at once (wg explain choices)`;
      ctx.out.next('wg explain choices');
      return { address: at, choice: null };
    }
    const options = (c.options || []).map((o) => ({ ...o, moments: ((o.does || {}).moments || []).map((title) => momentOf(branch, title)) }));
    const L = [`${section.sectionName || at}: after beat ${c.after}${c.look === 'buttons' ? ', two plain buttons' : ', on a card'}`, `"${c.prompt}"   (remembered as ${c.key})`];
    for (const o of options) {
      const d = o.does || {};
      const now = [
        d.uses && `uses up ${d.uses}`, d.health && `${d.health > 0 ? '+' : ''}${d.health} health${d.hurt ? ` (${d.hurt})` : ''}`, d.gold && `+${d.gold} gold`,
        d.xp && `+${d.xp} XP${d.say ? ` "${d.say}"` : ''}`, d.entrance && `entrance: ${d.entrance}`,
        d.stay && 'they stay here a while (wg stay show)', d.then && `the room is over, on to ${d.then}`,
      ].filter(Boolean);
      L.push('', `  [${o.label}]  ${o.line}   (saved as "${o.word}")`, `    at once: ${now.join(', ') || (o.moments.length ? '' : 'nothing')}`, ...o.moments.flatMap(momentLines));
      L.push(o.reply ? `    then: ${o.reply.replace(/\n+/g, ' ')}` : '    then: the Game Master\'s words, some seconds later (no reply written)');
      if ((o.next || []).length) L.push(`    next: ${o.next.map((n) => `"${n}"`).join(' / ')}`);
      L.push(`    in their own words, this counts: ${o.means}`);
    }
    ctx.out.human = L.join('\n');
    for (const o of options) for (const m of o.moments) if (m.missing) ctx.out.diag('warn', 'CHOICE_MOMENT', `The button "${o.label}" names the moment "${m.title}", and this scene has none of that name`, at);
    ctx.out.next(`wg validate ${a.campaign}`);
    ctx.out.next(`wg play ${at}`);
    return { address: at, choice: c, options: options.map(({ word, label, moments }) => ({ word, label, moments })) };
  },
};

const remove = {
  name: 'choice remove',
  summary: 'Take a room\'s choice off (FREE; wg revert brings it back). Its moments stay',
  cost: 'free',
  scope: 'edit',
  args: [SECTION],
  flags: [DRY],
  examples: ['wg choice remove section:ember-vale/act1_ch1/Main-1/2#0/1'],
  async run(ctx) {
    const { a, section } = await sectionOf(ctx);
    if (!section.choice) throw new CliError(EXIT.NOT_FOUND, 'NOT_FOUND', `${formatAddress(a)} has no choice`, { data: { address: formatAddress(a) } });
    return writeOne(ctx, { op: 'section.update', address: a, data: { choice: null } });
  },
};

// ---------------------------------------------------------------------------
// wg explain choices
// ---------------------------------------------------------------------------

const S = 'section:<camp>/act1_ch1/Main-1/2#0/1';

function choicesTopic() {
  const does = ((((SNAP.entities.choice || {}).properties || {}).options || {}).items || {}).properties || {};
  const d = (does.does || {}).properties || {};
  const said = (field) => (field || {}).description || undefined;
  return {
    what: 'A choice that acts at once. You write a question and two or three buttons, and what each button DOES. The moment the player taps, it happens, before a word is said: a potion is drunk, a ring is found, fire burns 3 health, a roar is heard, XP flies. Then come your own words, at once, or the Game Master\'s a few seconds later, and after the words the picture breaks in with its sound.',
    whenToUseIt: [
      'A choice ASKS, a monitor watches (wg explain moments). A choice is for the one moment of a scene where both ways are fun: hide or run, use this or take that, reach in or wait; or where a thing used or found deserves its big effect. What may happen at any time, in any way, or must not be missed, is a monitor.',
      'It does not replace a monitor, it sets off the same one at the tap. That one then counts as done and never comes a second time. Keep it: it catches whoever says it in their own words. Ask in it for what is DONE ("Has the hero just taken the bell?"), not for what is seen, or it comes before the choice does.',
      'The bold way hurts and pays more, the safe way costs nothing and pays less. Never one that is worse in everything.',
      'Both ways go on with the story, with no dice and no fight. A way that needs a roll stays the Game Master\'s.',
      'One a scene at most, and not in every scene. Never in the room beside a kind-or-cruel moment. Small things (a mug, a key): look: "buttons".',
      'Write the words after it too (reply). A big effect with eight seconds of waiting after it feels broken.',
    ],
    shape: '{ key, prompt, after, look?, options: [{ word, label, line, means, does?, reply?, next?, beats? }] }   (wg schema choice)',
    does: Object.fromEntries(['moments', 'entrance', 'uses', 'health', 'hurt', 'gold', 'xp', 'say', 'stay', 'then'].map((k) => [k, said(d[k])])),
    option: Object.fromEntries(['word', 'label', 'line', 'means', 'reply', 'next', 'beats'].map((k) => [k, said(does[k])])),
    inPlay: [
      'The card comes by itself after the beat you name (after), by the Game Master\'s own count, with your exact words. He is told to wait: nothing after that beat happens until they have chosen.',
      'At the tap, one after the other: the thing used, the hurt or the light of a heal, a sound that has no picture, the thing found, the XP. Then the words. Then the picture, with its entrance and its own sound: one reads first and looks then.',
      'Whoever says it in their own words gets the same: the Game Master says in his own answer which way it was (means), and it all happens with his reply. A third idea of their own is "other": the story goes on by your notes, and nothing of does happens.',
      'In a party the first tap decides for the table. The picture, gold and XP are for all; health and a thing used only for the one who tapped. A thing given goes to every hero.',
      'Nothing happens twice, also after a reload or a turn that failed. A scene begun again has the choice again; XP and gold are paid once for good.',
      'Later rooms remember it: echoes: [{ "if": { "fact": "<key>", "is": "<word>" }, "then": { "note": "…" } }] (wg explain echoes).',
    ],
    yourNotes: 'Take the numbers out of the room\'s dmInstructions: a "damageAmount: 3" there and health: -3 here would come twice (CHOICE_NUMBER). Keep what each way means for the story, for whoever does it in their own words.',
    steps: [
      `1. The pictures and sounds are ordinary moments of this room: wg monitor add ${S} --title Well_Eyes --question "Has the hero just looked into the well?" --image "two green eyes far down in a black well" --sound "a slow wet breath, echoing" --wide   (PAID; hosted media you have is free)`,
      `2. A thing they find: wg monitor event ${S} give "Silver Bell" --question "Has the hero just taken the bell?" --title Bell_Taken   (FREE)`,
      `3. The choice: wg choice put ${S} --key well --after 2 --prompt "Something breathes down there." --option "Look down | I lean over and look down. | They look into the well." --does "moments=Well_Eyes; entrance=dark; xp=20; say=You looked." --option "Ring the bell | I ring the silver bell. | They ring the bell." --does "moments=Bell_Taken; health=+5"   (FREE)`,
      `   or whole, with the words after it: wg set ${S} choice:=@well.json   (FREE; choice:=null takes it off)`,
      `4. Look: wg choice show ${S}, wg validate <camp>, wg play ${S}`,
    ],
    example: {
      address: S,
      choice: {
        key: 'well', prompt: 'Something breathes down there.', after: 2,
        options: [
          {
            word: 'looked', label: 'Look down', line: 'I lean over and look down.', means: 'They look into the well.',
            does: { moments: ['Well_Eyes'], entrance: 'dark', xp: 20, say: 'You looked.' },
            reply: 'Two green eyes look back at you. Then they blink, one after the other.', next: ['"Hello down there?"', 'I step back, slowly.'], beats: 3,
          },
          {
            word: 'rang', label: 'Ring the bell', line: 'I ring the silver bell.', means: 'They ring the bell.',
            does: { moments: ['Bell_Taken'], health: 5 },
            reply: 'It rings like a glass of cold water. Down in the well, something yawns and goes back to sleep.', next: ['I put the bell away.'], beats: 3,
          },
        ],
      },
    },
    checks: {
      CHOICE_MOMENT: 'a button names a moment this scene does not have, one of another room, or one that is not yes-or-no and once only',
      CHOICE_ITEM: 'a button uses up a thing this world does not have, or one that is not used up',
      CHOICE_TWICE: 'the same thing used and given, or the same gold here and in the room\'s rewards',
      CHOICE_AFTER: 'after or beats is more than the room has',
      CHOICE_NEVER: 'a level, an open room or the card that ends the scene is here: the choice would never show',
      CHOICE_KEY: 'the key means something else elsewhere, or is a question of this room too',
      CHOICE_NUMBER: 'the room\'s notes give the same number to the Game Master (damageAmount: 3): it would come twice',
      'CHOICE_CROWDED, CHOICE_FILM, CHOICE_NO_WORDS, CHOICE_SAME, CHOICE_LOPSIDED, CHOICE_NEXT_DOOR, CHOICE_OFTEN': 'warnings: it plays, but not well (too much at once; a film waits for the words; no words after a big effect; both do the same; a thing the story needs on one button only; a card next door; too many in a scene)',
    },
    commands: [`wg choice show ${S}`, `wg choice put ${S} …`, `wg choice remove ${S}`, 'wg schema choice'],
  };
}

module.exports = [put, show, remove];
module.exports.choicesTopic = choicesTopic;
