'use strict';

/**
 * wg explain games: the games one walks into that any world may use, each a ready record for a section's `level`
 * (lib/levels/levelRecord.js). Only what fits everybody's story is here: the sneaks have a fairy's voice in them, the swing a
 * man who leads the way.
 */

const RUN = require('./games/stone-run.json');

function gamesTopic() {
  return {
    what: 'A game one plays inside a scene, seen through the hero\'s eyes: a card with a button stands in the chat, the hero runs, and the chat goes on with how it went. It always has a Skip, falling never ends the story, and it costs nothing.',
    games: {
      run: {
        plays: 'About a minute: a stone as big as a house rolls after the hero, over a bridge and through a tunnel full of snakes. Jump, duck, step aside, and slide under a closing door. On a phone one swipes, on a computer one uses the keys.',
        fits: 'an escape: out of a tomb, a mine, a mountain, a temple that falls in. It looks like that: stone, a bridge, snakes. Do not call it something else in the words around it',
        record: RUN,
      },
    },
    put: [
      '1. Give the escape a room of its own with exactly TWO beats, each ending "DM: STOP HERE". Beat 1: what sets the stone rolling, and one word: run. Beat 2: the quiet after it, one short line.',
      '2. In the room\'s dmNotes, for a player who cannot play it: "THE RUN: over the bridge and through the tunnel, told in one message, with ONE Dexterity roll. A low roll hurts, damageAmount: 2 exact, and they get through."',
      '3. Save data.games.run.record as run.json. You may change the words: entry.title, entry.text, entry.place, each outcome\'s label and note, tells. Keep {hero} and {n}, plain words, no < or >. Leave dash, art, kit and rest as they are.',
      '4. wg set section:<world>/act1_ch1/Main-1/3#0/2 level:=@run.json --dry-run, then without --dry-run.',
      '5. wg validate <world>, then wg play scene:<world>/act1_ch1/Main-1/3: play it yourself and once with Skip. The room after it must be right for both.',
    ],
    rules: [
      'One a quest is enough. No fight in the same room, and not in the first room of a world.',
      'What the hero finds, meets or decides comes before or after it, never during it.',
      'Take it away again: wg set <section> level:=null',
    ],
    notYet: 'You cannot make a new game or a new place to walk through with wg; this is the one that is ready for every world.',
  };
}

module.exports = { gamesTopic };
