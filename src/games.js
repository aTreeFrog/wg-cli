'use strict';

/**
 * The games of a world, for wg game … and wg explain games | battle:
 *   the run      the one one walks into that any world may use, a ready record for a section's `level` (lib/levels/levelRecord.js). Only what fits
 *                everybody's story is here: the sneaks have a fairy's voice in them, the swing a man who leads the way
 *   the battle   a maker's own, out of a file (lib/games; n385). What can be in it is snapshots/games.json, made from the server's own list
 *
 * THE SWITCH: while snapshots/games.json says `open: false` (lib/games/kinds.js GAMES_OPEN) nothing here offers a game of one's own, and wg has
 * no wg game. WG_FEATURE_GAMES=1 in the environment opens it for its own tests and for a server that has it on.
 */

const RUN = require('./games/stone-run.json');
const CANDY = require('./games/candy.battle.json');
const KNOWN = require('./snapshots/games.json');
const { HANDS } = require('./games/bots');

const gamesOpen = (env = process.env) => KNOWN.open || env.WG_FEATURE_GAMES === '1';

/** The finished looks that fit `what` ('place' or an enemy's type) and every world may use: { <what one writes>: <what one sees> }. */
function looksFor(what) {
  const B = KNOWN.battle;
  const ours = what === 'place' ? B.places : Object.fromEntries(Object.entries(B.enemies).filter(([, type]) => type === what).map(([k]) => [k, OURS[k] || 'one of our own']));
  return { ...ours, ...Object.fromEntries(Object.entries(KNOWN.looks || {}).filter(([, l]) => l.for === what).map(([k, l]) => [k, l.is])) };
}
const OURS = Object.freeze({
  'ours:goblin': 'a small green goblin with a knife', 'ours:goblin-archer': 'a goblin with a bow, far off', 'ours:goblin-shield': 'a goblin behind a wooden shield', 'ours:goblin-king': 'the big goblin king with his sword',
});

const clone = (v) => JSON.parse(JSON.stringify(v));

// ---------------------------------------------------------------------------
// a new battle
// ---------------------------------------------------------------------------

/** A name for a world, a battle or a file, out of a title: "The Candy Forest!" → "the-candy-forest". `or`: when no letter of it can be kept. */
function slugOf(title, { max = KNOWN.limits.id, or = 'my-battle' } = {}) {
  const s = String(title).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['\u2019]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max).replace(/-+$/, '');
  return s.length > 1 ? s : or;
}

/** Under so many rounds a battle is over before it has begun, and the check says no: { plain, boss }. */
const FEWEST = Object.freeze({ ...KNOWN.limits.fewest });

/**
 * A battle with our own enemies that passes the check as it is: the shape of the candy example, with names that fit our pictures.
 * @param {{ title?: string, boss?: boolean, rounds?: number }} [o]   `rounds`: 2 to 5 with a boss, 3 to 5 without
 */
function newBattle({ title = 'My Battle', boss = false, rounds = 3 } = {}) {
  const middle = [
    { name: 'Here They Come', foes: ['runner', 'archer'] },
    { name: 'Shields', foes: ['runner', 'shield', 'archer'] },
    { name: 'Arrows Again', foes: ['runner', 'archer', 'shield'], strength: 'hard' },
    { name: 'All at Once', foes: ['runner', 'shield', 'archer'], strength: 'hard' },
    { name: 'The Last of Them', foes: ['runner', 'archer', 'shield'], strength: 'hard' },
  ];
  const plain = boss ? middle.slice(rounds === 2 ? 1 : 0, rounds === 2 ? 2 : rounds - 1) : middle.slice(0, rounds);
  return {
    game: CANDY.game, v: CANDY.v, id: slugOf(title), title,
    place: 'ours:field',
    foes: {
      runner: { type: 'charger', name: 'Goblin', look: 'ours:goblin' },
      shield: { type: 'shieldbearer', name: 'Goblin Shield', look: 'ours:goblin-shield' },
      archer: { type: 'archer', name: 'Goblin Archer', look: 'ours:goblin-archer' },
      ...(boss ? { king: { type: 'duelist', name: 'The Goblin King', is: 'he', look: 'ours:goblin-king' } } : {}),
    },
    rounds: [...clone(plain), ...(boss ? [{ name: 'The King', foes: ['runner', 'king'] }] : [])],
    words: {
      card: { text: 'They come running over the open field, and nobody else is here to stop them.' },
      won: { label: 'You held your ground', note: boss ? '{hero} beat the Goblin King, and the others ran.' : '{hero} beat them all back. The way is free.' },
      lost: { label: 'They ran you over', note: 'They ran {hero} over and moved on. {hero} wakes up in the snow, sore and alone.' },
    },
  };
}

// ---------------------------------------------------------------------------
// wg explain games
// ---------------------------------------------------------------------------

const run = () => ({
  plays: 'About a minute: a stone as big as a house rolls after the hero, over a bridge and through a tunnel full of snakes. Jump, duck, step aside, and slide under a closing door. On a phone one swipes, on a computer one uses the keys.',
  fits: 'an escape: out of a tomb, a mine, a mountain, a temple that falls in. It looks like that: stone, a bridge, snakes. Do not call it something else in the words around it',
  record: RUN,
});
const PUT_RUN = [
  '1. Give the escape a room of its own with exactly TWO beats, each ending "DM: STOP HERE". Beat 1: what sets the stone rolling, and one word: run. Beat 2: the quiet after it, one short line.',
  '2. In the room\'s dmNotes, for a player who cannot play it: "THE RUN: over the bridge and through the tunnel, told in one message, with ONE Dexterity roll. A low roll hurts, damageAmount: 2 exact, and they get through."',
  '3. Save data.games.run.record as run.json. You may change the words: entry.title, entry.text, entry.place, each outcome\'s label and note, tells. Keep {hero} and {n}, plain words, no < or >. Leave dash, art, kit and rest as they are.',
  '4. wg set section:<world>/act1_ch1/Main-1/3#0/2 level:=@run.json --dry-run, then without --dry-run.',
  '5. wg validate <world>, then wg play scene:<world>/act1_ch1/Main-1/3: play it yourself and once with Skip. The room after it must be right for both.',
];
const RULES = [
  'One a quest is enough. No fight in the same room, and not in the first room of a world.',
  'What the hero finds, meets or decides comes before or after it, never during it.',
];

function closedTopic() {
  return {
    what: 'A game one plays inside a scene, seen through the hero\'s eyes: a card with a button stands in the chat, the hero runs, and the chat goes on with how it went. It always has a Skip, falling never ends the story, and it costs nothing.',
    games: { run: run() },
    put: PUT_RUN,
    rules: [...RULES, 'Take it away again: wg set <section> level:=null'],
    notYet: 'You cannot make a new game or a new place to walk through with wg; this is the one that is ready for every world.',
  };
}

function openTopic() {
  return {
    what: 'A game one plays inside a scene, seen through the hero\'s eyes: a card with a button stands in the chat, the player plays for a minute or three, and the chat goes on with how it went. It always has a Skip, and losing never ends the story.',
    whichOne: {
      battle: KNOWN.kinds.battle.fits,
      run: 'an escape from something that rolls after the hero, exactly as it is',
      somethingElse: 'Say so, and ask before you make something else. data.notPossible has the sentence for your human.',
    },
    battle: {
      what: KNOWN.kinds.battle.is,
      youWrite: 'One small file: who comes, in which rounds, and the words. Our program places every wave, and checks the file before it may go into a world.',
      steps: [
        '1. wg game start "Candy Forest"   a new private world with a battle in it, and a link: your human can play at once. (In a world you have: wg game new battle -o candy.battle.json --boss)',
        '2. Change the file: names, rounds, words. wg explain battle has every field.',
        '3. wg game check candy.battle.json --world <world>. Mend the FIRST finding (it says what, why and the fix; `change` is the exact edit), then check again. (How hard is it? wg game try plays it on your computer and says so in plain words. Nobody has to, and nothing waits for it.)',
        `4. Choose the pictures. What is finished costs nothing: our goblins on snow, and a ship frozen in the ice with walrus pirates (${Object.keys(KNOWN.looks || {}).join(', ')}). wg explain battle says which fits where. Something of your human's own is painted by our service for credits: write { "paint": "what one sees" }, tell them the price (wg game paint … --quote), paint after their yes, show them each first picture and wait for the next yes (wg explain looks).`,
        '5. wg game put section:<world>/act1_ch1/Main-1/1#0/0 candy.battle.json. That room is the battle\'s own: one beat before it, one after.',
        '6. wg game play <the same section>: a link for your human. You cannot see it: say so, and ask them how it was.',
      ],
      rules: ['Never write a section\'s "level" by hand for a battle: the file is the source. Change it, and put it in again.', ...RULES, 'The world that wg game start makes is the one exception: its battle is in the first room, to be played at once. It is a test, and no story yet.'],
      undo: 'wg revert <batchId> undoes a put; wg game remove <section> takes the battle out.',
    },
    notPossible: KNOWN.notThere,
    games: { run: run() },
    putTheRun: [...PUT_RUN, 'Take it away again: wg set <section> level:=null'],
    nextPages: ['wg explain battle', 'wg explain looks'],
  };
}

function gamesTopic({ open = gamesOpen() } = {}) {
  return open ? openTopic() : closedTopic();
}

/** wg explain battle: the file. */
function battleTopic() {
  const { battle: B, limits: L, pace: P } = KNOWN;
  return {
    what: `${KNOWN.kinds.battle.is} The whole battle is one JSON file.`,
    example: clone(CANDY),
    fields: {
      'game, v': '"battle" and 1',
      id: `small letters, digits and dashes, at most ${L.id}: the battle's name in the world`,
      title: `1 to ${L.title} letters: on the card and on the screen`,
      place: { is: 'where it happens (left out: ours:field). { "paint": "…" } has it painted for credits (wg explain looks). Finished, exactly these names:', oneOf: looksFor('place') },
      'foes.<key>': {
        is: `1 to ${L.foes} enemies, each under a short key. At most ${L.bodies} chargers and shield-bearers together, ${L.archers} archer, ${L.bosses} duelist`,
        type: Object.fromEntries(Object.entries(B.types).map(([k, t]) => [k, t.is])),
        name: `1 to ${L.name} letters, as one of them is called: "Gummy Bear"`,
        look: {
          is: 'the pictures it has: a finished one of its own type, exactly this name (left out: our goblin of that type, whatever its name is; so give everybody a look who should not be a goblin). Or { "paint": "what one sees", "guide"?: "bear.png" }: our service paints it for credits (wg explain looks), and our goblin stands in until then',
          ...Object.fromEntries(Object.keys(B.types).map((k) => [k, looksFor(k)])),
        },
        health: `${B.health.join(', ')}: how much a charger or a shield-bearer takes. It does nothing for an archer (one hit takes them out) or a duelist (his duel is a number of right answers)`,
        tall: `meters, only for one that is painted: ${Object.entries(B.types).map(([k, t]) => `${k} ${t.tall[0]} to ${t.tall[1]} (left out: ${t.usualTall})`).join(', ')}. It may be changed after the painting too, and takes no credits`,
        'is, sounds, strike': `${B.is.join(', ')} · ${B.sounds.join(', ')} · what its blow is called`,
      },
      'rounds[]': {
        is: `1 to ${L.rounds}, at most ${L.seconds} seconds together. With a boss two or more, without one three or more: anything shorter is won by hiding`,
        name: `1 to ${L.roundName} letters: shown when the round begins`,
        foes: 'keys of who comes. The duelist only in the last round; archers never alone',
        length: `short (${P.length.short} seconds), normal (${P.length.normal}), long (${P.length.long}): how long they keep coming. The boss's round lasts ${P.boss}`,
        strength: `easy (${P.strength.easy} at once), usual (${P.strength.usual}), hard (${P.strength.hard}). It belongs to this round. Easy, Normal and Hard with a capital letter are the player's own setting, and change every battle`,
        'waves, seconds': 'Leave them out: our program places the waves. By hand: wg explain battle, data.byHand',
      },
      helper: '{ "name": "Pip" }: a friend who is heard and helps with arrows, never seen',
      music: '"fight" (ours), or the id of a song from wg music list',
      words: {
        card: `{ "text": at most ${L.cardText} letters, "title"?, "place"? }: what stands in the chat before it`,
        lines: `[{ "at": "start" | "boss" | "round:2", "who": "Pip", "text": at most ${L.line} letters }], one for each moment`,
        'won, lost': `{ "label": "The king melts", "note": "…" }. The note is how the story goes on (at most ${L.note} letters, {hero} is the player). Losing is not the end: say what happens then`,
        'held, skip': 'the boss still stands when the time is over; the player pressed Skip. Left out: ours, and the words of "won"',
      },
      gives: `after winning: [{ "item": "Healing Potion", "count": 1 }], at most ${L.gives}, items of the world`,
    },
    byHand: {
      is: `A round with "seconds" (${L.roundSeconds[0]} to ${L.roundSeconds[1]}) and "waves": [{ "at": 0.3, "foe": "bear", "count": 4, "how": "rush", "from": "left" }]. At most one wave in ${L.waveEvery} seconds of the round, the duelist at least ${L.bossBefore} seconds before its end, and all such rounds together at most ${L.handSeconds} seconds. Only when your human wants exactly that.`,
      from: B.from,
      how: Object.fromEntries(Object.entries(B.types).map(([k, t]) => [k, Object.fromEntries(Object.entries(t.how).map(([h, x]) => [h, `${x.is}, at most ${x.most}`]))])),
      volleys: `at least ${L.volleysApart} seconds apart; "fire": so many of the arrows burn`,
    },
    theCheck: 'wg game check reads the file and answers at once: a battle that passes can be won on Easy, Normal and Hard, and is over in some three minutes. data.map shows every wave.',
    howHardIsIt: {
      is: 'wg game try <file> plays it some fifty times on your computer, by the game\'s own rules, and says how hard it is. Nobody has to run it. Use it when your human asks, or when waves were placed by hand.',
      inWords: 'How it plays on each setting, in a sentence or two each: say these to your human. A fall is no end: the hero gets up where he fell.',
      rounds: 'written: how long the file says that they keep coming. played: how long a steady player took. Shorter is normal: when hardly anybody is left, the next ones set out at once',
      tips: 'what you may want to change. None of it has to be',
      table: 'three runs of each hand on each setting. won: the boss fell, or everybody. held: still standing when the time was over. lost: gave up after seven falls. seconds and falls are the averages of the three',
      hands: HANDS,
    },
    typicalFindings: [
      { code: 'GAME_FILE_BAD', says: '"cbu" is no enemy, a field nobody knows, a word too long', do: 'make the edit in `change`, or the one in `fix`' },
      { code: 'LOOK_NOT_FOUND', says: 'there is no look of that name', do: 'one of the names under look or place, letter by letter' },
      { code: 'GAME_TOO_EASY', says: 'so few rounds that whoever only hides behind the shield wins', do: 'the round in `change`, or another one' },
      { code: 'GAME_TOO_EASY', says: 'only a warning: short and without a boss, so hiding may be enough', do: 'ask wg game try, or make it longer' },
      { code: 'GAME_FILE_BAD', says: 'waves by hand: too many, the boss too late, too long together', do: 'the edit in `change`, or take "waves" and "seconds" out' },
      { code: 'GAME_INVALID', says: 'the rules of the battle refuse the waves', do: 'let our program place them: "length" and "strength" instead of "waves"' },
    ],
    words: 'The player reads every word: short and plain, no < or >, no web address. The battle is one minute of the story, so the card says why it happens and the notes say what it changed.',
  };
}

/** wg explain looks: a maker's own places and enemies, painted by our service. */
function looksTopic() {
  const { painting: P, limits: L } = KNOWN;
  const two = (c) => `${c.first} credits for the first picture, then ${c.rest} for the rest (${c.whole} together)`;
  return {
    what: 'A battle can have a place and enemies of its own. You describe each in the battle file, in one sentence, and our service paints it for credits. Every picture in a battle is painted by us; nothing from outside is ever shown.',
    write: {
      place: { paint: 'a wide village street of gingerbread houses, sugar snow on the ground, a pink evening sky' },
      'foes.bear.look': { paint: 'a fat red gummy bear in a tin helmet, a candy cane in its paw', guide: 'bear.png' },
      paint: `${L.paint[0]} to ${L.paint[1]} letters. It is the only thing our painter reads, so it names what one sees, not who it is in the story`,
      name: '<battle id>-place and <battle id>-<enemy key> are their names in the world',
    },
    goodWords: {
      place: 'the ground, what stands far away, the light, the weather. The ground is as wide as a street. No people and no writing in it.',
      enemy: 'ONE creature: what it is, what it wears, what it holds, two colors. No pose: we paint all its poses.',
      look: 'It comes out in the game\'s own look. Name another one (paper, clay, ink) only when your human wants it.',
    },
    whatWeMake: {
      place: P.pieces.place.map((p) => `${p}: ${P.pieceNames[p]}`),
      enemy: P.pieces.charger.map((p) => `${p}: ${P.pieceNames[p]}`),
      archer: P.pieces.archer.map((p) => `${p}: ${P.pieceNames[p]}`),
    },
    steps: [
      '1. wg game check candy.battle.json --world <world>, until it passes.',
      '2. wg game paint candy.battle.json --world <world> --quote: one sum, a line for each place and enemy, and the sentence for your human (sayToYourHuman: the first pictures, the rest, and both together).',
      '3. After their yes: wg game paint candy.battle.json --world <world> --max-credits <that sum>. It paints only the FIRST picture of each.',
      '4. Show your human each first picture: the answer has its address and the sentence to say (sayToYourHuman). Then wait.',
      '5. Only their yes is a wg look go <world>/<look>: the rest is painted. If something is wrong: wg look again <world>/<look> --piece design "his helmet is a real tin pot".',
      '6. wg game put, then wg game play: the link for your human. No person has seen the finished pictures in a battle before them, so ask how it looked.',
    ],
    prices: {
      place: two(P.credits.place), enemy: two(P.credits.enemy), archer: two(P.credits.archer),
      again: `one picture anew ${P.credits.again.picture} credits, a sheet of poses ${P.credits.again.sheet}. Once at our cost where we found a fault ourselves`,
      beforePurchase: `Before an account's first purchase we paint ${P.beforePurchase} looks: a place is one, each enemy is one. Another picture of the same look is not counted again. --quote says how many a battle uses. After it: ${P.looksADay} new looks a day.`,
      size: 'Larger or smaller is not a picture and takes no credits: "tall" in the battle file, in meters, also when the enemy is painted already. Change it and put the battle in again.',
      exact: '--quote asks for the exact price. The same words are never paid twice: run the same command again as often as you like.',
      back: 'What does not come out is not paid: its credits come back by themselves.',
    },
    drawings: 'Your human has a drawing? Put the file beside the battle file and name it in "guide". It is only a guide: our painter paints it anew, and nobody ever sees the drawing itself. PNG, JPEG or WebP, at most 10 MB. An iPhone photo that is not taken: share the photo, tap Options, choose Most Compatible. No photos of people.',
    weDoNotPaint: ['children as enemies, or anybody who looks like a child (as friends in a story they are welcome)', 'anything sexual, hate, or wounds dwelt on', 'real people', 'figures and signs that belong to somebody else: films, games, books, brands'],
    refused: 'Exit 14: nothing was bought. The answer says why, and often what we could paint instead. Ask your human, change the sentence, and try again.',
    changedWords: `Other words are another picture: exit 11 LOOK_CHANGED says so and buys nothing. Put the old words back, or add --replace. A look keeps at most ${P.versions} versions; wg look keep <world>/<look> --version 1 goes back to one.`,
    publicWorld: 'In a world strangers play, a new picture waits for one look of ours; until then its battles stay as they are. You need not do anything for it. When a private world asks to be public, we look at its pictures then.',
    commands: 'wg look --help',
  };
}

module.exports = { gamesOpen, gamesTopic, battleTopic, looksTopic, newBattle, looksFor, slugOf, FEWEST, KNOWN };
