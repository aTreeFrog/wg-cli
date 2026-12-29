'use strict';

/**
 * wg explain echoes | shops | rooms: a world that remembers ("if you did X, then Y here"), its counters, and rooms the
 * players visit as they like, an evening with somebody, gear that is taken. The fields are the server's
 * (lib/author/schemas.js, through snapshots/schemas.json), the checks lib/author/echoChecks.js.
 */
const SCHEMAS = require('./snapshots/schemas.json');

const L = SCHEMAS.limits || {};
const S = 'section:<camp>/act1_ch1/Main-1/1#0/1';
const B = 'branch:<camp>/act1_ch1/Main-1/1#0';
const Q = 'quest:<camp>/act1_ch1/Main-1';
const CH = 'chapter:<camp>/act1_ch1';

const CONDITIONS = {
  '{ "fact": "tavern.how" }': 'it was answered, whatever the answer',
  '{ "fact": "tavern.how", "is": "nice" }': 'it was answered with this word (or a list: ["nice", "insult"])',
  '{ "fact": "room.1#0/quay" }': 'that room was finished (scene 1, path #0, the room with sectionId "quay")',
  '{ "has": "Champion\'s Tooth" }': 'a hero has it in the pack ("min": 2 for at least two)',
  '{ "all": [ … ] }  { "any": [ … ] }': 'every one of them, or one of them',
  '{ "atLeast": 2, "of": [ … ] }': 'two of them, whichever',
  '{ "not": { … } }': 'it is not so. Careful: never let a note give away what the players missed',
};

/** wg explain echoes */
function echoesTopic() {
  return {
    what: 'A world that remembers. A room asks one small question about what happened. The answer is one exact word, saved once. Any later room, reward, counter, book, level or ending can look at that word: "if they did X, then Y here". No extra paths are needed.',
    howItWorks: [
      'You write the question and its possible answers on the room where it happens (section.asks). The Game Master answers it in his own structured reply, once it has really happened. The players never see it.',
      'You write what is different on the later room (section.echoes): a condition, and what is there because of it. Only additions: write the room whole first, as if nobody had done anything.',
      'The Game Master is told only what is true. He is never told what the players missed, so he cannot give it away.',
      'A question that is still open when they leave the room is asked once more in the next reply. A scene that ends without an answer saves its "else", if you gave one.',
      'Restarting a scene forgets what that scene saved. Gold and things that were paid stay paid, and are never paid twice.',
    ],
    ask: {
      where: 'section.asks, up to 8 in a room',
      shape: '{ key, ask, answers: { word: "what it means" }, else?, each?, changes? }   or   { key, ask, text: 60 }',
      key: 'small letters, digits, "-" and ".", e.g. "tavern.how". One key means one thing in the whole world. The same question may stand in several rooms, written the same.',
      ask: 'about what HAS HAPPENED: "How did the hero win against Mudge?", never "Will they …?"',
      answers: '1 to 6 words, each with what it means. An answer can pay gold once ({ "means": "…", "gold": 15 }) or be a present that leaves the pack ({ "means": "…", "item": "Ember Rose" }).',
      xp: 'an answer can pay XP, 1 to 100, once for good, with a few words the player reads with it (at most 40 letters): { "means": "…", "xp": 50, "say": "You remembered." }. Two answers may pay differently: 50 for the hero\'s own idea, 20 after a hint.',
      own: 'on an answer, "own": true: only an idea of their own is this answer. The Game Master cannot give it while all they did in that room was to tap lines the game had offered them; once they said something themselves, he is shown those very words, and says whether the idea was in them.',
      worth: 'What the game pays by itself: a finished room 25 XP, a discovery 20, a thing 15, gold 10, a natural 16 to 19 on a roll 10 and a natural 20 twice that, a kind-or-cruel moment 25 or 30, a finished quest 50. A fight pays nothing for winning, only for its attack rolls: about 3 XP each, 10 to 15 for a short one. A way round it has a roll of its own, so 10 XP for it makes both ways worth about the same.',
      text: 'instead of answers: the players\' own words, at most this many letters. A later note quotes them: {tavern.line}.',
      else: 'the word that is saved when the scene ends without an answer. Nobody is paid for it, gold or XP.',
      each: 'true: one answer for each hero of a party',
      changes: 'true: the answer may change while the room asks. Otherwise the first one stays.',
    },
    echo: {
      where: 'section.echoes, up to 16 in a room',
      shape: '{ id, if: <condition>, then: { note?, person?, picture?, sound? } }',
      note: 'for the Game Master, as something that is simply so: "Mudge is there with his wife. He shouts: \'{tavern.line}\'". Never what did not happen.',
      person: 'who is here because of it: the exact name of an NPC record',
      'picture, sound': 'shown or played once in the scene',
    },
    conditions: CONDITIONS,
    otherPlaces: {
      'completionRewards[].if': 'a reward only for the heroes it is true of. A room with one is paid by the game alone: your notes must not hand over the same gold or thing as well',
      'outcomes[].if': 'how the scene ends is then exact: the first outcome that is true. Leave the last one without a condition.',
      'section.start': 'switches of a level from what was done: { "mother": { "if": { "has": "Old Warm Scroll" } }, "beetles": { "count": "Frost Beetle", "max": 2, "takes": true } }',
      'a counter\'s stock[].if, a book\'s pages[].if': 'only there when it is true (wg explain shops)',
    },
    savedByTheGame: {
      'room.<scene>#<path>/<sectionId>': 'a room that was finished',
      'date.close': 'how an evening went: warm or cold (wg explain rooms)',
      bell: 'the bell of an open stretch has rung',
      '<the item\'s more.book>': 'that book was read to its last page',
    },
    example: {
      theRoomWhereItHappens: {
        address: S,
        asks: [
          { key: 'tavern.how', ask: 'How did the hero win against Mudge?', answers: { insult: 'With insults.', nice: { means: 'With a kind word, said out loud.', xp: 20, say: 'Nobody saw that coming.' } } },
          { key: 'tavern.line', ask: 'What was the hero\'s best line, word for word?', text: 60 },
        ],
      },
      aLaterRoom: {
        address: 'section:<camp>/act1_ch1/Main-1/3#0/0',
        echoes: [{ id: 'mudge-is-there', if: { fact: 'tavern.how' }, then: { note: 'Mudge stands in the crowd with his wife and shouts: "{tavern.line}"', person: 'Mudge' } }],
      },
    },
    commands: [
      `wg set ${S} asks:=@asks.json                      (FREE; asks:='[]' takes them off)`,
      'wg set section:<camp>/act1_ch1/Main-1/3#0/0 echoes:=@echoes.json   (FREE)',
      `wg echoes ${Q}      (FREE: who saves what, who reads it, and what could never be true)`,
      'wg validate <camp>                                  (FREE: the same checks for the whole world)',
    ],
    checks: {
      ECHO_NEVER_SET: 'something asks for a word that nothing ever saves',
      ECHO_VALUE: 'something asks for an answer that is not one of the question\'s words',
      ECHO_TOO_EARLY: 'a room asks for a word that is only saved later, or on another path',
      ECHO_KEY_TWICE: 'one key, two different questions',
      'ECHO_ITEM, ECHO_ROOM, ECHO_PERSON': 'an item, a room or a person that is not in this world',
      ECHO_LINE: 'a note quotes {a.key} that is not a line in the players\' own words',
      ECHO_TELLS_MISSED: 'a note under a "not": read it once for a hint of what was missed, then mark the echo "quiet": true',
      ECHO_NEVER_READ: 'saved, and nothing looks at it yet (only a hint)',
    },
    rules: [
      'Small things come back best: a line, a face in the crowd, a chimney that smokes. One or two in a room.',
      'Every room must be good for a hero who did none of it.',
      'Nobody ever says "because you did …". It is simply so.',
    ],
  };
}

/** wg explain shops */
function shopsTopic() {
  return {
    what: 'A counter: somebody who sells things. You write the goods, the prices and what the seller says. The game takes the gold and hands things over, exactly once. The Game Master only speaks for the seller, so he can never give a wrong price or a free sword.',
    steps: [
      'Make the things first: wg item add item:<camp>/equipment/<Name> … (an item of this world).',
      `Put the counter on the chapter: wg shop put ${CH} --data @quay.json`,
      `Open it in a room: wg set ${S} shops:='["quay"]'   (up to 4 in a room; in an open stretch it is open to everybody in all of its rooms)`,
      `Look: wg shop show ${CH} quay`,
    ],
    counter: {
      shape: '{ id, name, keeper, stock: [ … ], says?, sellsBack?, haggle?, likes? }',
      id: 'small letters, digits and "-", e.g. "quay"',
      keeper: 'the exact name of an NPC record',
      stock: `1 to ${L.shopStock}: { item, price, each, word?, if? }. each: how many ONE hero may buy. word: what the seller says when it is touched. if: only on the shelf when it is true (wg explain echoes).`,
      sellsBack: 'what part of a thing\'s worth the counter pays for it, up to 0.5. Left out: it buys nothing.',
      haggle: 'what a hero has to roll to haggle, once a counter (default 13). Won: 15 % off, a natural 20: 25 %, a natural 1: 10 % dearer.',
      likes: '"kind" or "cruel": a party known for that pays a tenth less',
      says: 'one line each: hello, again, evening, buy, poor, empty, sellHello, sell, story (not for sale), haggle, won, lost, one, twenty, bye',
    },
    things: {
      where: 'the item\'s own `more`: wg set item:<camp>/equipment/<Name> more:=\'{ … }\'',
      worth: 'what it is worth where a counter buys. A lasting thing without a worth can never be sold.',
      armour: '1 to 5: every blow hurts this much less while it is worn. What else a thing to wear can do: wg explain wearables',
      brings: 'the exact name of an attack of this world (give both the same name): the hero has it while they hold the thing, bought, found or given, always one better than their own best of its kind',
      'a weapon made for somebody': 'an attack with against: { races: ["Demon"], times: 2 } counts its dice twice against that race (the exact race of the foe\'s record). It keeps its own damage and stands after the hero\'s own attacks: wg set item:<camp>/attack/<Name> against:=\'{"races":["Demon"]}\'. damageType gives an attack its one kind of damage; weapon: "dagger" shows a dagger in the hand as it strikes, not a longsword; material: "silver" for a foe who is weak to silver (wg explain content, weakTo)',
      helps: 'up to 4 skills: advantage on those rolls, while it is worn, or from the bag where it has no place on the body',
      'gift, oneUse, noSale': 'a present · used up · a keepsake no counter takes',
      'book, pages': 'what can be read in it, page by page, words only and some of them only for whom a condition is true, and the fact that is saved at the end. With pictures, in any world: the item\'s own pages (wg explain items)',
      nothing: 'more:=null takes it all off',
    },
    example: {
      command: `wg shop put ${CH} --data @quay.json`,
      'quay.json': {
        id: 'quay', name: 'The Violet Awning', keeper: 'Sorrel', sellsBack: 0.4, likes: 'kind',
        says: { hello: 'You again.', buy: 'Good choice. My only one.', poor: 'Looking is free.', won: 'Fine. Don\'t tell anybody.' },
        stock: [
          { item: 'Red Soup', price: 10, each: 5, word: 'It bites back.' },
          { item: 'Ember Rose', price: 15, each: 1, word: 'It burns for a week. Longer if you mean it.' },
        ],
      },
    },
    commands: [
      'wg shop list <camp>                      (FREE: every counter, who keeps it, what it sells, where it is open)',
      `wg shop show ${CH} quay    (FREE: one counter, whole)`,
      `wg shop put ${CH} --data @quay.json   (FREE: adds it, or replaces the one with that id; the others stay)`,
      `wg shop remove ${CH} quay  (FREE)`,
    ],
    checks: {
      SHOP_ITEM: 'it sells something this world has no item of',
      SHOP_KEEPER: 'its keeper has no NPC record of that name',
      SHOP_NONE: 'a room opens a counter the chapter does not have',
      SHOP_NEVER_OPEN: 'no room opens it',
      SHOP_LOOP: 'a thing can be bought and sold again for as much or more: gold for nothing',
      SHOP_ATTACK: 'a thing brings an attack this world does not have',
      WEAPON_BRINGS_NOTHING: 'a thing brings an attack that no attack of this world is named like: whoever finds it has nothing to strike with',
      WEAPON_NOT_BROUGHT: 'a thing has the name of an attack and does not bring it: whoever finds it has nothing to strike with',
      AGAINST_NOBODY: 'an attack is made against a race no NPC or enemy here has',
    },
    rules: ['Prices are gold of the game, never real money.', 'A hero who comes with 100 to 150 gold should be able to have one good thing and a few small ones.', 'The story must never need a purchase.'],
    limits: { countersInAChapter: L.shopsPerChapter, goods: L.shopStock, countersInARoom: 4 },
  };
}

/** wg explain rooms */
function roomsTopic() {
  return {
    what: 'Three things a branch and its rooms can do: rooms the players visit in any order (roam), an evening with somebody (evening), and gear that is taken and comes back (equipment, lent). Without them everything plays as it always did.',
    openRooms: {
      what: 'branch.roam: a place to stroll through. The players go where they like, as often as they like. Nothing pushes them: no turn limit, no "you must go on". Finishing a room pays it once and they may stay.',
      shape: '{ rooms: [sectionId, …], then: sectionId, ready?, bell?, opens? }',
      rooms: `2 to ${L.roamRooms} rooms of this branch, by their sectionIds. They begin in the first.`,
      then: 'the room that closes the stretch. Put it after the open rooms: what comes after it follows as ever.',
      ready: 'a condition (wg explain echoes): what has to be so before they can go there, e.g. { "atLeast": 2, "of": [{ "has": "Champion\'s Tooth" }, { "has": "Trader\'s Tooth" }] }. Left out: whenever they like.',
      bell: `1 to ${L.roamBell}: after this many different things (a room entered, a counter used, a game of dice) a bell says the time has come. Whoever asks need not wait.`,
      opens: 'true: the place\'s own screen opens by itself when the scene begins (a chapter with a place of its own: chapter.place, the whole record as the build wrote it, wg set chapter:<camp>/act1_ch1 place:=@place.json; its spots are these rooms)',
      order: 'true: the rooms follow each other as in any scene, and the place is an extra beside them: { order: true, rooms, then }. A quiet button under the replies opens it ("Look around the harbor"); there one looks round, hears people, goes to the counters and the dice of the rooms the party has been in, and closes it again. Nothing in it moves the story. Leave out opens, ready and bell.',
    },
    aCalmRoom: {
      what: 'Every open room begins calm: a look around, and the story of the room waits until the players take it up.',
      first: `what they read the moment they walk in, ready and free (up to ${L.roomFirst} letters). No pull.`,
      picks: `up to ${L.roomPicks} things to begin with, in the player's own voice: { say, does }. does: story (the room's story begins), talk, counter (opens the counter), sink (the dice game). In a room that is not open only counter and sink count: each is a button under every reply written there, before and after the room's own story ("What do you sell?", "Dice with the old lady"), and the story goes on where it was.`,
      notes: `up to ${L.roomNotes} lines on what the place is like while nothing happens. Who comes back in reads the next one.`,
      talk: `up to ${L.roomTalk} lines people say in here. A player who taps Listen hears the next one, free. Never a secret.`,
    },
    evening: {
      what: 'branch.evening { with: "Sorrel" }: while the scene runs, the Game Master says after each reply whether she feels closer, the same or further away. The game counts. The players see one small line now and then ("Sorrel liked that."), never a number.',
      with: 'the exact name of an NPC record, in this branch\'s majorNPCs',
      after: 'How it went is saved as "date.close": warm or cold. A later room can look at it: { "fact": "date.close", "is": "warm" }.',
      note: 'What she likes and what hurts her belongs into the rooms\' dmInstructions.',
    },
    gear: {
      what: 'section.equipment "taken": from this room on the heroes have none of their own things. "back": from this room on they have everything again. Nothing ever leaves a pack, so nothing can be lost. Until then attacks, armour, potions and the Game Master know only what is lent.',
      lent: `up to ${L.lentItems} exact names. A weapon is an attack of this world with that name; a shield is an item with more.armour. It goes when their things come back.`,
      hidden: 'A story item in the list is not lent: a hero who has it kept it, hidden ("Nobody ever looks in there").',
      careful: 'Write the "back" as well, on every way through the quest. wg validate finds a way that forgets it.',
    },
    example: {
      theBranch: {
        address: B,
        roam: { opens: true, rooms: ['gate', 'tavern', 'stall', 'cages'], then: 'evening', ready: { atLeast: 2, of: [{ has: 'Champion\'s Tooth' }, { has: 'Trader\'s Tooth' }] }, bell: 4 },
      },
      aRoom: {
        address: S,
        sectionId: 'tavern',
        first: 'Everybody in here is shouting insults, and loving it. A dragon tooth hangs over the long table.',
        picks: [{ say: 'Sit down across from Mudge', does: 'story' }, { say: 'A seat at the bar', does: 'talk' }, { say: 'Dice with the old lady', does: 'sink' }],
        notes: ['The jaw creaks when the wind turns. Everybody looks up. Nobody says anything.'],
        talk: ['Don\'t blink at the auction. People have lost houses.'],
      },
      theCell: { address: 'section:<camp>/act1_ch1/Main-1/3#0/1', equipment: 'taken', lent: ['Arena Sword', 'Arena Shield', 'Old Warm Scroll'] },
      later: { address: 'section:<camp>/act1_ch1/Main-1/4#0/0', equipment: 'back' },
    },
    commands: [
      `wg set ${B} roam:=@roam.json        (FREE; roam:=null takes it off)`,
      `wg set ${B} evening.with="Sorrel"   (FREE; evening:=null)`,
      `wg set ${S} first="…" picks:=@picks.json notes:=@notes.json talk:=@talk.json   (FREE)`,
      `wg set ${S} equipment=taken lent:='["Arena Sword"]'   (FREE; equipment:=null)`,
      `wg flow ${Q}   and   wg echoes ${Q}   (FREE: see all of it)`,
    ],
    checks: {
      ROAM_ROOM: 'the stretch names a room that is not there',
      ROAM_LEFT_OUT: 'a room before "then" that is not in rooms: nobody can ever walk in',
      ROAM_NEVER_READY: '"ready" waits for a thing nothing in the quest gives',
      ROAM_ORDER: '"then" stands before an open room',
      ROAM_NO_PLACE: 'order: true, and the chapter has no place to look round in',
      ROOM_NO_FIRST: 'an open room that says nothing when they walk in',
      PICK_NO_COUNTER: 'a pick opens a counter, and none is open here',
      EVENING_NOT_THERE: 'the evening is with somebody who is not in this branch\'s majorNPCs, or has no record',
      GEAR_NEVER_BACK: 'the things are taken and never come back on one of the ways',
      'GEAR_LENT_ITEM, GEAR_LENT_EARLY': 'it lends something that does not exist, or before anything was taken',
      GEAR_OPEN_ROOM: 'an open room takes or gives back: players walk in and out of it',
      GEAR_BARE_HANDS: 'nothing lent is a weapon (only a hint)',
    },
    limits: { rooms: L.roamRooms, bell: L.roamBell, first: L.roomFirst, picks: L.roomPicks, pickSay: L.roomPickSay, notes: L.roomNotes, note: L.roomNote, talk: L.roomTalk, talkLine: L.roomTalkLine, lent: L.lentItems },
  };
}

module.exports = { echoesTopic, shopsTopic, roomsTopic };
