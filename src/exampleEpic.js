'use strict';

/**
 * `wg apply --example --epic`: one whole scene that carries what wg explain epic asks for, as one `wg apply` batch: four
 * people (one of them talks and fights), three things to find, quest Main-1 and its one scene with five rooms. It is an
 * EXAMPLE of how the parts work together, never a form to fill in: a world with its own story looks different.
 * Written for this file, in no world of ours. tests/lib/epic-example.spec.js plays it through the server's own engine and
 * wg validate; test/check.test.js through wg check. (The small first quest: example.js.)
 */

const STOP = '\n\nDM: STOP HERE';
const beats = (...lines) => lines.map((l) => `${l}${STOP}`);

const PACE = 'Reveal at most one beat per turn, in order, and only when the player\'s action calls for it; if they only ask, answer and WAIT; if they wait, the world moves: the next beat. After a beat, STOP and WAIT.';

/** The note that makes a Game Master listen (measured in whole games): the first one of every room where people talk. */
const TALK = 'IF THE HERO ASKS OR JOKES, TRIES SOMETHING SILLY OR KIND, OR TELLS SOMETHING ABOUT THEMSELVES, that whole message is theirs: whoever is there really answers or reacts to it, and there is NO beat in it. The next beat comes with your message after that. Anything else the hero says gets a few words back first, then the beat.';

function epicExampleBatch(campaign) {
  const quest = `quest:${campaign}/act1_ch1/Main-1`;
  const npc = (name, data) => ({ op: 'npc.upsert', address: `npc:${campaign}/${name}`, data });
  const item = (name, data) => ({ op: 'item.upsert', address: `item:${campaign}/equipment/${name}`, data });
  const moment = (room, questionTitle, functionName, value, question, more = {}) => ({
    questionTitle, question, answerType: 'boolean', trigger: 'true', maxOccurrences: 1, functionName, functionVariables: [value], maxScenePart: room, sectionTie: true, ...more,
  });
  return {
    campaign,
    note: 'An epic scene from wg apply --example --epic',
    ops: [
      npc('Odda', {
        race: 'Human', gender: 'female', class: 'Commoner', occupation: 'Innkeeper of the Crooked Heron', intro: 'She was born in this inn, and she will not leave it.',
        appearance: 'About sixty, broad and strong, gray hair in a knot with a wooden spoon through it, a green apron, sleeves rolled up',
        personality: 'Loud, warm, laughs when she is scared', attitudeToParty: 'friendly',
      }),
      npc('Pim', {
        race: 'Mouse', gender: 'male', class: 'Rogue', level: 1, occupation: 'Night porter', intro: 'He knows every house rule, and makes up the rest.',
        appearance: 'A gray mouse as tall as a candle, very straight whiskers, a red porter\'s jacket with one gold button missing, a ring of tiny keys',
        personality: 'Strict, proud, teases everybody. Has a house rule for everything',
        secrets: ['He sleeps in a drawer. He would love to lie in a real guest bed once, and would never say so.'], attitudeToParty: 'friendly',
      }),
      npc('Bram', {
        race: 'Human', gender: 'male', class: 'Commoner', occupation: 'Cook', intro: 'When he is worried he cooks. Tonight he cooks a lot.',
        appearance: 'About forty, round, red cheeks, flour in his black beard, a white apron with deep pockets, big careful hands',
        personality: 'Kind, talks about food, looks away when one asks about the key',
        secrets: ['Three weeks ago he lost the house key to the Toad King at dice. He has told nobody.'], attitudeToParty: 'friendly',
      }),
      // somebody who talks AND fights is a person with a fighter's numbers, listed in majorNPCs
      npc('The Toad King', {
        race: 'Toad', gender: 'male', class: 'Swamp king', occupation: 'King of the swamp', intro: 'What sinks into his swamp is his.',
        appearance: 'A green toad as big as a cart, a crown of bent silver spoons, small gold eyes, a huge pale belly, an iron house key on a chain round his neck',
        personality: 'Greedy, polite, a terrible loser. Loves games more than food',
        secrets: ['He is lonely: nobody has played with him for a hundred years.', 'He is afraid of fire: one candle once burned his belly.'], attitudeToParty: 'hostile',
        weakTo: ['fire'],
        stats: {
          armorClass: 12, maxHealth: 18,
          attacks: [
            { name: 'Tongue Lash', attackBonus: 4, damage: '1d6+1', type: 'melee', distance: 10 },
            { name: 'Belly Flop', attackBonus: 3, damage: '1d8+1', type: 'melee', distance: 5 },
          ],
          modifiers: { strength: 4, dexterity: 0, constitution: 3, intelligence: 1, wisdom: 0, charisma: 3, athletics: 5, deception: 3, performance: 4, intimidation: 4, perception: 2, insight: 1 },
        },
      }),
      // each thing belongs to the place it is found in, and each helps soon
      item('Pepper Sauce', {
        icon: '/icons/fire.svg', type: 'accessory', duration: '1 use', impact: '2d6 fire', property: 'external', more: { verb: 'throw', kind: 'thing' },
        description: 'Bram\'s own, in a small red bottle. It burns even on water. Throw it, or be very brave and drink it.',
      }),
      item('Dry Boots', {
        icon: '/icons/run.svg', type: 'accessory', duration: 'permanent', impact: 'Swimming', property: 'passive', wearable: { slot: 'feet', look: 'boots', tint: '#3d5a4a' }, more: { helps: ['athletics'] },
        description: 'No water ever gets in: advantage when you swim, climb or jump. A guest left them here ninety years ago.',
      }),
      item('Flask of Hot Soup', {
        icon: '/icons/hot_soup.svg', type: 'potion', duration: 'instant', impact: '+8', property: 'currentHealth', more: { verb: 'drink', kind: 'food' },
        description: 'Onions, butter and something Bram will not talk about. It heals 8.',
      }),
      {
        op: 'quest.upsert', address: quest,
        data: {
          type: 'Main', name: 'The Sinking Inn', description: 'An old inn goes down into the swamp, one floor every night. Tonight it is the last one.',
          questObjective: 'Get the house key back and save the inn before it sinks.', plannedSceneCount: 1,
          questStartContext: 'Odda hired the hero this afternoon. The Crooked Heron has lost a floor every night since its house key disappeared.',
          questEndContext: 'The inn stands on two long heron legs and walks north by itself: somebody up there is calling it.',
        },
      },
      {
        op: 'scene.insert', address: quest,
        data: {
          branches: [{
            objectiveTitle: 'The Crooked Heron', objective: 'Get the house key back before the inn sinks.',
            locationName: 'The Crooked Heron', locationDetails: 'A tall crooked wooden inn, sunk up to its top floor in a swamp at night. Warm yellow windows shine under the green water, fireflies over the reeds, an innkeeper on the roof with a lantern.',
            sceneEntry: {
              narrativeSetup: 'Odda hired the hero this afternoon to save her inn. It sinks one floor every night, ever since the house key disappeared, and tonight only the top floor is left. The hero lay down for a minute in Room Seven.',
              requiredContext: ['Odda hired the hero to save her inn', 'The inn sinks one floor every night, and tonight the last one goes'],
            },
            sceneExit: { outputLine: 'The Crooked Heron walks north through the swamp on two long legs, with every window lit.' },
            outcomes: [
              { value: 'king_stays', meaning: 'The inn is saved and the Toad King stays in it as a guest' },
              { value: 'king_gone', meaning: 'The inn is saved and the Toad King was thrown out into the swamp' },
            ],
            defaultOpeningMessage: 'Odda hired you to save her sinking inn tonight. You only closed your eyes for a minute. Now your bed is floating.',
            defaultOpeningSuggestions: ['Jump out of bed', 'Shout for Odda', 'Look over the edge'],
            // the first tap is answered at once, in words written here
            openingAnswers: [
              { to: 'Jump out of bed', reply: 'Cold water, up to your knees! A mouse in a red porter\'s jacket runs up your sleeve.\n\n"Pim, night porter. House rule nine: no drowning in the rooms!"', suggestions: ['"Where is Odda?"', 'I look for a way out.'], beats: 1 },
              { to: 'Shout for Odda', reply: '"On the roof!" Odda shouts from above. A mouse in a red porter\'s jacket climbs onto your pillow.\n\n"Pim, night porter. House rule nine: no drowning in the rooms!"', suggestions: ['"Why is it sinking so fast?"', 'I look for a way out.'], beats: 1 },
            ],
            majorNPCs: ['Odda', 'Pim', 'Bram', 'The Toad King'],
            enemies: [],
            loot: 'none', // what the fight leaves is what the story hands out
            // for whoever takes another road: true things, and what stays shut
            ownWay: {
              roads: 'Outside is black water up to the top floor. An old rowing boat is tied to the balcony. Deep down, the cellar window is broken: a good swimmer fits through.',
              holds: 'One keyhole in the cellar wall wakes the inn, and it wants the house key. The key hangs round the Toad King\'s neck.',
              event: 'The inn drops with a bang. The Toad King comes up through the floor, hungry.',
              joins: 'cellar',
            },
            monitors: [
              moment(0, 'Dry_Boots', 'GiveEquipment', 'Dry Boots', 'Has the hero just put on the dry boots, or shaken out what slept in them?', { mandatory: true, onlyIfNotHeld: true }),
              moment(1, 'Pepper_Sauce', 'GiveEquipment', 'Pepper Sauce', 'Has Bram just pressed his small red bottle into the hero\'s hand?', { mandatory: true, onlyIfNotHeld: true }),
              moment(1, 'Pim_Comes_Along', 'AddNpcToParty', 'Pim', 'Has Pim said that he comes along down the chimney?', { mandatory: true }),
              moment(4, 'The_Call', 'RevealCampaignObjective', 'Somebody in the north is calling the old houses of the land, and they walk. Find out who it is before the last one is gone.', 'Has the inn just started to walk north by itself?'),
            ],
            sections: [
              {
                sectionId: 'room_seven', sectionName: 'Room Seven', pillar: 'survival', estimatedTurns: { min: 4, max: 6 },
                sectionLocation: 'A small crooked bedroom under the roof, green swamp water over the floor, a bed that floats, one warm lamp, a round window with reeds behind it',
                sectionIntent: 'The hero wakes in the water, meets Pim, sees what pulls the house down, and learns the goal: the king has the key.',
                entryCondition: 'The hero wakes on a floating bed in Room Seven',
                content: beats(
                  'A mouse in a red porter\'s jacket climbs onto your pillow. "Pim, night porter. House rule nine: no drowning in the rooms!"',
                  'A green tongue as thick as a tree shoots up through the floor, grabs the wardrobe, and is gone. "The Toad King," whispers Pim.',
                  'A pair of boots floats up out of the hole, dry as bread. Something in the left one snores. "Lost property," says Pim. "Yours now."',
                ),
                // the one choice of the scene that acts at the tap; both ways give the boots, and each comes back later in its own way
                choice: {
                  key: 'boots.crab', prompt: 'Something snores in the left boot.', after: 3,
                  options: [
                    { word: 'foot', label: 'Foot in', line: 'I stick my foot straight in.', means: 'They put the boot on without looking, or grab into it.', does: { moments: ['Dry_Boots'], health: -3, hurt: 'piercing', xp: 25, say: 'Brave toe.' }, reply: 'A crab! It pinches your toe and will not let go. "He likes you," says Pim. "Now up, to the kitchen. The king has our house key. Whoever has the key has the house."', next: ['I climb the stairs with my crab.', '"How did he get the key?"'], beats: 3 },
                    { word: 'shook', label: 'Shake it out', line: 'I turn it over and shake it.', means: 'They look first, shake it out, or wake it kindly.', does: { moments: ['Dry_Boots'], xp: 10, say: 'Good manners.' }, reply: 'A small crab falls out, bows, and walks off sideways. "Polite," says Pim. "Now up, to the kitchen. The king has our house key. Whoever has the key has the house."', next: ['I run up the stairs.', '"How did he get the key?"'], beats: 3 },
                  ],
                },
                dmInstructions: [
                  TALK,
                  'PRIMARY GOAL: the hero knows the goal in one sentence: the Toad King has the house key, and whoever has the key has the house.',
                  PACE,
                  'Pim: has a house rule for everything, with a number, never the same twice. Not in every reply. He is quick to tease and never mean.',
                  'The hole in the floor: black water, a cold light far down, somebody laughing. Whoever jumps in is washed back up, wet and without harm.',
                  'The boots: the game itself puts the choice before them and gives the boots. Then Pim says the goal, if nobody has said it yet.',
                  'How did he get the key: Pim does not know, and it annoys him. "It hung in the kitchen. Then it did not."',
                  'Section complete when: the hero has the boots, knows the goal, and climbs up to the kitchen',
                ],
                exitCondition: 'The hero climbs the stairs to the kitchen under the roof',
                completionNarrative: 'The hero has the Dry Boots, knows that the Toad King has the house key, and has gone up to the kitchen.',
              },
              {
                sectionId: 'kitchen', sectionName: 'The Kitchen under the Roof', pillar: 'social', quiet: true, estimatedTurns: { min: 4, max: 6 },
                sectionLocation: 'An attic turned into a kitchen, copper pots on the roof beams, a big fire under a wide stone chimney, steam, onions, a cook standing on a table',
                sectionIntent: 'A warm breath before the danger. Bram feeds the hero and gives his sauce, and hides something with his foot.',
                entryCondition: 'The hero comes up the stairs into the kitchen under the roof',
                content: beats(
                  'The kitchen has moved to the attic. Bram the cook stands on his table and stirs. "Eat! Nobody saves an inn on an empty stomach."',
                  'Bram presses a small red bottle into your hand. "My pepper sauce. It burns even on water. The toad can\'t stand the smell."',
                  'Three dice fall out of Bram\'s apron. He puts his foot on them, fast. "The chimney," he says. "It\'s the only dry way down."',
                ),
                dmInstructions: [
                  TALK,
                  'PRIMARY GOAL: warmth. The hero likes these people before it gets dangerous, and leaves with the sauce.',
                  PACE,
                  'QUIET ROOM: no danger, no clock, no roll. The water waits. Let them eat, joke, flirt with the soup and ask.',
                  'Bram: talks about onions when one asks about the key. The dice: "For the soup." Pressed kindly he goes red and says no more. Do not tell what he did.',
                  'The sauce: it is Bram\'s pride. Whoever tastes it breathes a small flame and has hiccups. That does not use up the bottle.',
                  'Pim: asked where he sleeps: "In the drawer. House rule two: staff sleeps in the drawer." He looks at the big beds a little too long.',
                  'Section complete when: the hero climbs into the chimney',
                ],
                exitCondition: 'The hero climbs into the wide chimney to go down',
                completionRewards: [{ type: 'item', itemName: 'Flask of Hot Soup', target: 'all', flavorText: 'For the way. Still hot.' }],
                completionNarrative: 'The hero has eaten with Bram, has the Pepper Sauce and a Flask of Hot Soup, and has climbed into the chimney with Pim.',
              },
              {
                sectionId: 'dining_room', sectionName: 'The Old Dining Room', pillar: 'intrigue', estimatedTurns: { min: 4, max: 6 },
                sectionLocation: 'A grand old dining room deep under water and still dry, fish swimming past tall windows, a very long table, glowing snails where the candles should be',
                sectionIntent: 'The king plays for an answer: a silly game with clear rules and a real price. Then he says how he got the key.',
                entryCondition: 'The hero drops out of the fireplace into the old dining room',
                content: beats(
                  'You drop out of the fireplace into the old dining room. Fish look in at the windows. At the table sits a toad as big as a cart.',
                  '"A guest!" The house key hangs round his neck. "Three burps! Two loud ones win. Win, and I answer one question. Lose, and I bite first."',
                  'The Toad King swings the key on its chain. "Stolen? Me? Your cook lost it to me. At dice." Far above, a pot falls on the floor.',
                ),
                asks: [{
                  key: 'king.game', ask: 'How did the burping match with the Toad King end?',
                  answers: { won: { means: 'The hero won two rounds.', xp: 25, say: 'Louder than a king.' }, lost: 'The king won two rounds.', trick: { means: 'They got the better of him another way.', xp: 25, say: 'He never saw it coming.' } },
                }],
                echoes: [{ id: 'crab-drums', if: { fact: 'boots.crab', is: 'shook' }, then: { note: 'The polite little crab sits under the table and drums with its claws: the hero\'s first roll here has Advantage.' } }],
                dmInstructions: [
                  TALK,
                  'PRIMARY GOAL: a funny game that counts, then the truth about the key.',
                  PACE,
                  'THE GAME (beat 2): each round is one roll, Performance or Constitution, DC 10. Say the score after every round: "One to you. One more." A low roll loses the round, always, and the king enjoys it.',
                  'TWO WON: he owes them one true answer to anything. Asked what he is afraid of, he whispers: "Fire. Tell nobody." TWO LOST: no answer. He wipes his mouth and looks at them like a snack.',
                  'NO GAME: a theft, a trick or another bet is one roll, DC 13. A success gives something real: the key in their hand, or the answer. He notices, and beat 3 comes angry.',
                  'The candles: there are none, only glowing snails. Whoever asks why sees him pull in his belly.',
                  'BEAT 3 comes when the game is over, won or lost. He enjoys it. Pim: "Oh, Bram." He is sad, not angry.',
                  'Section complete when: the king has said who lost the key',
                ],
                exitCondition: 'The Toad King has said that Bram lost him the key at dice',
                completionNarrative: 'The match is over, and the hero knows that Bram lost the house key at dice.',
              },
              {
                sectionId: 'cellar', sectionName: 'The Cellar', pillar: 'combat', estimatedTurns: { min: 3, max: 4 },
                sectionLocation: 'A deep round cellar half full of green water, floating barrels, roots through the walls, one old iron keyhole in the stone that glows gold',
                sectionIntent: 'The one real fight: a boss who changes when he is half beaten, and who can be read by whoever looked closely.',
                entryCondition: 'The Toad King jumps, and everybody falls through the floor into the cellar',
                content: beats(
                  '"Now I\'m hungry," says the Toad King, and jumps. The floor breaks. You all crash down into the cellar.',
                  'The Toad King lies on his back and can\'t get up. The key slides off his neck. "Not the belly!" he wails. "Nobody looks at the belly!"',
                ),
                echoes: [
                  { id: 'crab-pinches', if: { fact: 'boots.crab', is: 'foot' }, then: { note: 'The crab still hangs on the hero\'s boot. In round 2 it lets go and pinches the king\'s toe: his blow of that round misses.' } },
                  { id: 'out-of-breath', if: { fact: 'king.game', is: ['won', 'trick'] }, then: { note: 'The king is still out of breath: in round 1 he misses.' } },
                  { id: 'bites-first', if: { fact: 'king.game', is: 'lost' }, then: { note: 'He bites first, as he said: his first blow lands before the hero\'s.' } },
                ],
                dmInstructions: [
                  'PRIMARY GOAL: a real fight that can be lost, against somebody they have laughed with.',
                  PACE,
                  'REAL FIGHT (beat 1): it always starts, in that same message (roleplayCombatStarted: true, roleplayCombatEnemyNPCs: [\'The Toad King\'], enemies: []). Never decide it in the telling. He cannot be talked down now.',
                  'WHEN HALF OF HIS HEALTH IS GONE he swallows half the cellar in one gulp and gets twice as round. From then on he fights with the Belly Flop, and every blow shakes the barrels.',
                  'WHAT HE FEARS: fire. The Pepper Sauce burns on the water and hurts him most. Barrels, roots and the deep water (in the Dry Boots one swims well) are there to be used: a good idea gives Advantage, never the win.',
                  'Pim: stands on a barrel and shouts house rules at the king. He does not fight.',
                  'IF THE HERO LOSES: Bram comes down the chimney with his biggest pan and hits the king on the head. The hero wakes with 1 health in Bram\'s arms, and beat 2 comes. It cost something real: the king has licked them, and they smell of toad for the rest of the story. Everybody notices.',
                  'BEAT 2 comes in the message in which he falls, never before.',
                  'Section complete when: the Toad King lies on his back and cannot fight any more',
                ],
                exitCondition: 'The Toad King is beaten and the key lies in the water',
                completionNarrative: 'The Toad King is beaten and cannot fight any more. The house key is free.',
              },
              {
                sectionId: 'keyhole', sectionName: 'The Golden Keyhole', pillar: 'social', estimatedTurns: { min: 4, max: 6 },
                sectionLocation: 'The cellar wall with a glowing golden keyhole, ripples of gold light over the water and the wet stones',
                sectionIntent: 'What happens to a lonely king, then the biggest moment of the story: the inn stands up and walks.',
                entryCondition: 'The hero has the key in front of the golden keyhole, and the beaten king at their feet',
                content: beats(
                  'A keyhole glows in the wall. "Don\'t throw me out," croaks the king. "It\'s cold out there. And nobody plays with me."',
                  'The key turns. The whole inn groans, shakes off the mud, and stands up. On legs. Two long, thin heron legs.',
                  'On the roof, Odda hangs on to the chimney and laughs. The inn starts to walk north by itself. "It never did that," she says. "Who\'s calling it?"',
                ),
                deed: {
                  setup: 'The beaten Toad King lies on his back and begs to stay. He nearly drowned the whole house, and he is lonely.',
                  kind: 'They give him a room, a game or a kind word: he cries, and pays his first night with his crown of spoons.',
                  cruel: 'They throw him out into the cold swamp, or take what he has and laugh: he goes without a word, and the frogs outside fall silent.',
                  witnesses: ['Pim', 'The Toad King'],
                  remember: { kind: 'gave a beaten king a room for the night', cruel: 'threw a beaten king out into the cold' },
                },
                dmInstructions: [
                  TALK,
                  'PRIMARY GOAL: the hero decides about the king, then turns the key. The inn rises.',
                  PACE,
                  'Both ways are open, and nobody says which one is right. If they turn the key first, he asks again afterward, upside down.',
                  'BEAT 2 is the big moment and has a message of its own: slow, short, nothing else in it. No roll.',
                  'BRAM comes down, his hat in his hands, if they call him or go up. He tells Odda himself. She throws a wet towel at him, and then she holds him. Give it time.',
                  'PIM, near the end, quietly: "House rule one: heroes sleep for free." Offered the other half of a real bed, he takes three replies to say yes.',
                  'BEAT 3: whoever stays below hears Odda through the chimney. Nobody knows who is calling, she neither. Leave it open.',
                  'Section complete when: the inn walks north and Odda has asked who is calling it',
                ],
                exitCondition: 'The inn walks north, and the hero has heard Odda ask who is calling it',
                completionNarrative: null,
              },
            ],
          }],
        },
      },
    ],
  };
}

module.exports = { epicExampleBatch, TALK };
