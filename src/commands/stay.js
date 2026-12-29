'use strict';

const { CliError, EXIT } = require('../exit');
const { formatAddress } = require('../address');
const { addr, branchDoc } = require('../resolve');
const { SNAP } = require('../schema');
const { writeOne, DRY } = require('./author');

/**
 * A room where the players have time (section.stay; all FREE):
 *   wg set <section> stay:=@tavern.json     the whole of it, from a file (wg explain stay has one to start from)
 *   wg stay show <section>                  how it begins, what one can do, how it ends and where that leads
 *   wg stay remove <section>
 * The game's side: lib/gm/stay.js; its checks: wg validate.
 */

const SECTION = { name: 'section-address', required: true };
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const arr = (v) => (Array.isArray(v) ? v : []);

async function sectionOf(ctx) {
  const a = addr(ctx, ctx.args[0], ['section']);
  const branch = await branchDoc(ctx, a);
  const sections = arr(branch.sections);
  const section = sections[a.sectionIndex];
  if (!section) throw new CliError(EXIT.NOT_FOUND, 'NOT_FOUND', `Section not found: ${formatAddress(a)} (this branch has ${sections.length} section(s), numbered from 0)`, { data: { address: formatAddress(a) } });
  return { a, sections, section };
}

const givesText = (g) => [g.health && `+${g.health} health`, g.gold && `+${g.gold} gold`, g.xp && `+${g.xp} XP${g.say ? ` "${g.say}"` : ''}`].filter(Boolean).join(', ');

const show = {
  name: 'stay show',
  summary: 'A room where the players have time: which button begins it, what one can do there and what that gives, what ends it and where the story goes on (FREE)',
  cost: 'free',
  scope: 'read',
  args: [SECTION],
  examples: ['wg stay show section:ember-vale/act1_ch1/Main-1/2#0/1'],
  async run(ctx) {
    const { a, sections, section } = await sectionOf(ctx);
    const at = formatAddress(a);
    const s = section.stay;
    if (!s) {
      ctx.out.human = `${section.sectionName || at} is no room to stay a while in (wg explain stay)`;
      ctx.out.next('wg explain stay');
      return { address: at, stay: null };
    }
    const begins = arr(obj(section.choice).options).filter((o) => obj(o.does).stay === true);
    const leads = (then) => { const to = then ? sections.findIndex((x) => x.sectionId === then) : a.sectionIndex + 1; return { to, name: sections[to] ? sections[to].sectionName || sections[to].sectionId : null }; };
    const L = [
      `${section.sectionName || at}: "${s.sign || section.sectionName || ''} · no hurry"   (remembered as ${s.key})`,
      begins.length ? `begins with: ${begins.map((o) => `[${o.label}]`).join(' or ')}` : 'NOTHING BEGINS IT: no button of this room\'s choice has does.stay',
      `after ${s.turns || 15} replies: ${s.nudge || '(no word about the hour)'}`,
      '', 'what one can do:',
    ];
    for (const t of arr(s.things)) {
      const ways = Object.entries(obj(t.ways));
      L.push(`  ${t.line}   (${t.word}${t.once === false ? ', again and again' : ''}${t.hidden === true ? ', hidden' : ''})${!ways.length && givesText(obj(t.gives)) ? `   ${givesText(t.gives)}` : ''}`);
      for (const [word, w] of ways) L.push(`      ${word}: ${w.means}${givesText(w) ? `   ${givesText(w)}` : ''}`);
    }
    L.push('', 'what takes the story on:');
    for (const e of arr(s.ends)) {
      const { to, name } = leads(e.then);
      L.push(`  ${e.line ? `[${e.line}]` : '(no button)'}   ${e.means}`, `      ${name && to > a.sectionIndex ? `on to ${to}: ${name}${e.told ? `, told another way (${obj(e.told).sectionLocation || obj(e.told).sectionName || 'its own words'})` : ''}` : 'LEADS NOWHERE'}`);
      if (e.reply) L.push(`      then: ${e.reply.replace(/\n+/g, ' ')}`);
    }
    ctx.out.human = L.join('\n');
    ctx.out.next(`wg validate ${a.campaign}`);
    ctx.out.next(`wg play ${at}`);
    return { address: at, stay: s, begins: begins.map((o) => o.label), ends: arr(s.ends).map((e) => ({ word: e.word, line: e.line || null, ...leads(e.then) })) };
  },
};

const remove = {
  name: 'stay remove',
  summary: 'Take a room\'s stay off (FREE; wg revert brings it back). The button that begins it goes on with the story then: take its does.stay off too',
  cost: 'free',
  scope: 'edit',
  args: [SECTION],
  flags: [DRY],
  examples: ['wg stay remove section:ember-vale/act1_ch1/Main-1/2#0/1'],
  async run(ctx) {
    const { a, section } = await sectionOf(ctx);
    if (!section.stay) throw new CliError(EXIT.NOT_FOUND, 'NOT_FOUND', `${formatAddress(a)} has no stay`, { data: { address: formatAddress(a) } });
    return writeOne(ctx, { op: 'section.update', address: a, data: { stay: null } });
  },
};

// ---------------------------------------------------------------------------
// wg explain stay
// ---------------------------------------------------------------------------

const S = 'section:<camp>/act1_ch1/Main-1/2#0/1';

function stayTopic() {
  const p = obj(obj(SNAP.entities.stay).properties);
  const said = (field) => obj(field).description || undefined;
  const inner = (field) => Object.fromEntries(Object.entries(obj(obj(obj(field).items).properties)).map(([k, v]) => [k, said(v)]));
  return {
    what: 'A room where the players have time: a tavern, a fair, a night at the camp fire. For fifteen replies nobody pushes. There are things to do, each with somebody of its own; two of them are always on the buttons, freshly worded; and under them, small and quiet, the way on: "I go up to bed." The story waits, and goes on the moment they take it up.',
    whenToUseIt: [
      'After a long stretch, before a turn of the story, where nothing burns. One in a quest is plenty.',
      'A choice of the same room begins it: one button goes straight on, the other stays (does: { "stay": true }). Whoever stays misses nothing, and whoever goes on misses only fun: nothing the story needs may be in here alone.',
      'Four to seven things. Different ones: something to win with a roll, somebody to flirt or sing with, something warm that heals, a story somebody tells, something silly. Each person talks in their own way.',
      'Not for a place one shops in and comes back to: that is an open room (wg explain rooms).',
    ],
    shape: '{ key, sign?, turns?, nudge?, notes?, things: [{ word, name, line, notes?, once?, hidden?, gives? | ways? }], ends: [{ word, line?, means, then?, reply?, next?, told? }] }   (wg schema stay)',
    fields: Object.fromEntries(['key', 'sign', 'turns', 'nudge', 'notes'].map((k) => [k, said(p[k])])),
    things: inner(p.things),
    ends: inner(p.ends),
    inPlay: [
      'While it lasts the Game Master does not have the room\'s beats and notes, only the stay: its notes, the things, and that nobody pushes and nobody brings up the quest. Asked about it, people answer, and the evening goes on.',
      'He says in his own answer which thing came to its end, and whether what the players do takes the story up. A side remark never ends it; the button does at once, and so does "good night" in anybody\'s own words.',
      'What was done is remembered: not offered again, and the people there know it. Later rooms can look at it: echoes: [{ "if": { "fact": "<key>.dice", "is": "won" }, "then": { "note": "…" } }].',
      'What a thing gives (health, gold, XP) comes once, from the game. A thing to keep comes by a moment of this room, as anywhere (wg monitor event … give).',
      'Nothing there is a real fight. A roll for a game is fine.',
      'In a party the first tap on the way on decides for the table.',
      'It is still there after a reload or a week. The scene begun again has it again; gold and XP are paid once for good.',
    ],
    where: 'An end goes on in the next room, or in the later one you name (then). The same room can be told another way for those who come like this (told): at the bed with one candle, instead of in the back room. Its moments, its questions and what it pays are the same. A button of a choice can lead to a later room too (does: { "then": "<sectionId>" }).',
    yourNotes: 'The room itself: one beat that ends on the question, the choice after it, and notes for it only. Everything about the evening is in stay.notes and in the things.',
    steps: [
      `1. The question, with a button that stays: wg set ${S} choice:=@late.json   (wg explain choices)`,
      `2. The stay: wg set ${S} stay:=@tavern.json   (FREE; stay:=null takes it off)`,
      `3. Look: wg stay show ${S}, wg validate <camp>, wg flow quest:<camp>/act1_ch1/Main-1, wg play ${S}`,
    ],
    example: {
      address: S,
      choice: {
        key: 'inn.late', prompt: 'It is late. What now?', after: 1,
        options: [
          { word: 'now', label: 'On to the mill', line: 'We go on to the mill, now.', means: 'They want to go on tonight.', does: { then: 'the_mill' }, reply: 'You pull up your hood. Outside, the mill wheel groans in the dark.' },
          { word: 'stay', label: 'One evening off', line: 'Tomorrow. Tonight I want some fun.', means: 'They stay, sit down, order something or look around.', does: { stay: true }, reply: '"That\'s the spirit!" Berta slams a mug down in front of you. Behind her, somebody is losing his boots at dice.' },
        ],
      },
      stay: {
        key: 'inn.evening', sign: 'The Red Goose', turns: 15,
        nudge: 'Berta puts the chairs up on the tables, all but theirs, and says that this one can stay down.',
        notes: ['Berta, the innkeeper: loud, warm, calls everybody "my duck". Asked about the mill: "Not tonight, my duck."', 'Old Tam, a fisherman: speaks in half sentences and lies about the size of everything.'],
        things: [
          { word: 'dice', name: 'Tam and his dice', line: 'I sit down to the dice.', notes: 'One roll, Deception or Insight, DC 12. The loser has to sing.', ways: { won: { means: 'The hero wins.', gold: 5, xp: 10, say: 'Nobody beats Tam.' }, lost: { means: 'Tam wins, and the hero has to sing.', xp: 5 } } },
          { word: 'soup', name: 'Berta\'s onion soup', line: 'I ask for something hot.', notes: 'It is the best soup in the world, and she knows it.', gives: { health: 5 } },
          { word: 'fish', name: 'Tam\'s story of the fish that talked', line: 'I ask Tam about the big fish.', notes: 'Three short parts, each more of a lie. The end: the fish still writes to him.', gives: { xp: 10 } },
        ],
        ends: [{ word: 'bed', line: 'I go up to bed.', means: 'They go up to bed, or say good night.', then: 'the_mill', reply: 'The bed is short, and it is yours. You sleep like a stone, until somebody knocks.', next: ['I open the door.', '"Who is there?"'] }],
      },
    },
    checks: {
      STAY_NO_WAY_OUT: 'no end has a button (line): the players could never go on',
      STAY_THEN: 'an end, or a button of a choice, leads to a room this scene does not have, or to one before it',
      STAY_NEVER: 'nothing begins it (no button with does.stay), or the room is a level or an open room, or the game cannot play it as it is',
      STAY_MISSING: 'a button begins a stay, and the room has none',
      STAY_KEY: 'a key means something else elsewhere, or is a question of this room too',
      'STAY_SKIPS_MUST, STAY_NO_WORDS, STAY_PICTURE, STAY_THING, STAY_THIN, STAY_NO_NUDGE': 'warnings: it plays, but not well (a room with something the story needs is passed over; no words after the button; told in another place with the old picture; a thing that cannot be played; little to do; nobody ever says that it is late)',
    },
    commands: [`wg stay show ${S}`, `wg stay remove ${S}`, 'wg schema stay'],
  };
}

module.exports = [show, remove];
module.exports.stayTopic = stayTopic;
