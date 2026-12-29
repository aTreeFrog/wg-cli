'use strict';

/**
 * `wg apply --example`: a complete, playable first quest as one `wg apply` batch: three people, a foe with an attack, an
 * item, quest Main-1 and its one scene with four rooms (a job, a quiet moment, a real fight, a kind-or-cruel choice).
 * It passes `wg plan` with no warnings and `wg validate` says the campaign is playable once it is applied to a fresh
 * `wg create` starter. It is the CLI's "first world" (README, /developers, SKILL.md): edit the words, keep the shape.
 * It shows everything an agent needs the shape of (a beginner's agent got stuck on foes, items and icons, 2026-12-22).
 */

const STOP = '\n\nDM: STOP HERE';
const PACE = 'Reveal at most one beat per turn, in order, and only when the player\'s action calls for it; after a beat, STOP and WAIT.';

function exampleBatch(campaign) {
  const quest = `quest:${campaign}/act1_ch1/Main-1`;
  return {
    campaign,
    note: 'First quest from wg apply --example',
    ops: [
      {
        op: 'npc.upsert',
        address: `npc:${campaign}/Harbourmaster Wren`,
        data: {
          race: 'Human', gender: 'female', class: 'Guard', occupation: 'Harbourmaster of the village',
          appearance: 'Weathered, about fifty, a salt-grey braid, an oilskin coat, a brass spyglass at her hip',
          personality: 'Blunt and tired, with a soft spot she hides badly',
          secrets: ['Osk, the keeper, is her little brother'],
          attitudeToParty: 'wary',
        },
      },
      {
        op: 'npc.upsert',
        address: `npc:${campaign}/Tam`,
        data: {
          race: 'Human', gender: 'male', class: 'Commoner', occupation: 'A fisher boy',
          appearance: 'Eleven years old, freckles, a wool cap too big for him, bare feet, half a loaf of bread in his hand',
          personality: 'Cheerful, always hungry, tells everything he should not',
          secrets: ['He was in the tower when the beast came, and he ran'],
          attitudeToParty: 'friendly',
        },
      },
      {
        op: 'npc.upsert',
        address: `npc:${campaign}/Keeper Osk`,
        data: {
          race: 'Human', gender: 'male', class: 'Commoner', occupation: 'Keeper of the lighthouse',
          appearance: 'Thin, about forty, a singed beard, a patched blue coat grey with dust',
          personality: 'Gentle, scared of his own shadow, braver than he thinks',
          secrets: ['He let the lamp go out because he could not hurt the beast'],
          attitudeToParty: 'friendly',
        },
      },
      {
        op: 'enemy.upsert',
        address: `enemy:${campaign}/Fog Crawler`,
        data: {
          race: 'Beast', class: 'Sea beast', appearance: 'As big as a cow, pale and wet, six long crab legs, one large blind eye that hates light',
          armorClass: 11, maxHealth: 10,
          attacks: [{ name: 'Snapping Claw', attackBonus: 3, damage: '1d4+1', type: 'melee', distance: 5 }],
        },
      },
      {
        op: 'item.upsert',
        address: `item:${campaign}/equipment/Storm Lantern`,
        data: { icon: '/icons/torch_light.svg', type: 'accessory', duration: 'permanent', impact: '+1', property: 'perception', description: 'A small brass lantern that burns in any fog. Things that live in the dark do not like it.' },
      },
      {
        op: 'quest.upsert',
        address: quest,
        data: {
          type: 'Main', name: 'The Dark Lamp', description: 'The lighthouse is dark, the keeper is gone, and a ship is coming in tonight.',
          questObjective: 'Find the keeper and light the lamp before the ship comes in.', plannedSceneCount: 1,
        },
      },
      {
        op: 'scene.insert',
        address: quest,
        data: {
          branches: [{
            objectiveTitle: 'The Dark Lighthouse',
            objective: 'Find the lighthouse keeper and light the lamp.',
            locationName: 'The Old Lighthouse',
            locationDetails: 'A tall crooked lighthouse on black rocks at night, thick fog all around it, a narrow stone causeway leading to its open door, one small lantern light far away.',
            sceneEntry: {
              narrativeSetup: 'Harbourmaster Wren hired the party this evening. The lamp has been dark for three nights, Keeper Osk has not come down, and a ship with two hundred people is due tonight.',
              requiredContext: ['Wren hired the party to find Keeper Osk and light the lamp', 'A ship with two hundred people comes in tonight'],
            },
            sceneExit: { outputLine: 'The great lamp burns over the water, and the ship turns away from the rocks.' },
            outcomes: [
              { value: 'beast_spared', meaning: 'The lamp is lit and the beast went back to the sea with its eggs' },
              { value: 'beast_killed', meaning: 'The lamp is lit and the beast is dead' },
            ],
            defaultOpeningMessage: 'Wren hired you to find the lighthouse keeper. A ship comes in tonight, and the lamp is dark. "Hurry," she says.',
            defaultOpeningSuggestions: ['Ask Wren who the keeper is', 'Go to the lighthouse now', 'Listen to the fog'],
            majorNPCs: ['Harbourmaster Wren', 'Tam', 'Keeper Osk'],
            enemies: ['Fog Crawler'],
            sections: [
              {
                sectionName: 'The Quay', sectionIntent: 'Wren gives the job and her lantern; she wants the lamp lit before the ship comes', pillar: 'social', estimatedTurns: { min: 3, max: 4 },
                entryCondition: 'Harbourmaster Wren stops the party on the foggy quay',
                content: [
                  `Wren holds out a small brass lantern. "The fog eats every other light. Not this one."${STOP}`,
                  `A ship's horn, far out. Wren goes pale. "That's them. Two hundred people. Run!"${STOP}`,
                ],
                dmInstructions: [
                  'PRIMARY GOAL: the party takes the Storm Lantern and leaves for the lighthouse.',
                  PACE,
                  'The lantern: the Storm Lantern, by its exact name; it burns in any fog.',
                  'Wren: asked why her hands shake, she says Osk is her little brother.',
                  'Do not say what is in the tower.',
                  'Section complete when: the party leaves the quay with the lantern',
                ],
                exitCondition: 'The party leaves the quay for the lighthouse with the lantern',
                completionRewards: [{ type: 'item', itemName: 'Storm Lantern', target: 'leader', flavorText: 'The little flame does not even flicker.' }],
                completionNarrative: 'The party has the Storm Lantern and has left the quay for the lighthouse.',
              },
              {
                sectionName: 'The Causeway', sectionIntent: 'A breath before the tower: Tam is funny, and he knows more than he should', pillar: 'social', quiet: true, estimatedTurns: { min: 3, max: 4 },
                entryCondition: 'The party walks the causeway toward the lighthouse',
                content: [
                  `Fog, and wet stones. A boy sits on the wall and chews. "I'm Tam. Want some bread? It's only a bit wet."${STOP}`,
                  `Tam looks up at the tower. "It hates light, you know. The thing. Don't tell anyone I ran."${STOP}`,
                ],
                dmInstructions: [
                  'PRIMARY GOAL: the party likes Tam and learns that the thing in the tower hates light.',
                  PACE,
                  'A quiet moment: no danger, no clock, no roll. Let them eat, joke and ask.',
                  'Tam: he will not come along, but he waits right here for them.',
                  'The light: showing the lantern to the beast later gives advantage on the first attack.',
                  'Section complete when: the party goes on to the lighthouse door',
                ],
                exitCondition: 'The party says goodbye to Tam and goes on to the lighthouse door',
                completionNarrative: 'The party has met Tam on the causeway and has gone on to the lighthouse door.',
              },
              {
                sectionName: 'The Lamp Room', sectionIntent: 'A short, scary fight with the beast that keeps the lamp dark', pillar: 'combat', estimatedTurns: { min: 3, max: 4 },
                entryCondition: 'The party goes through the open door and up to the lamp room',
                content: [
                  `The door creaks. Claws scrape over glass. A voice under the stairs whispers: "It's right above you!"${STOP}`,
                  `The Fog Crawler drops from the ceiling, hisses at the lantern and jumps.${STOP}`,
                ],
                dmInstructions: [
                  'PRIMARY GOAL: a real fight against the Fog Crawler, won or lost by the dice.',
                  PACE,
                  'REAL FIGHT: when the Fog Crawler jumps, start it (roleplayCombatStarted: true, roleplayCombatEnemyNPCs: [\'Fog Crawler\']). Never decide it in the telling.',
                  'The voice under the stairs is Keeper Osk; he stays hidden until it is over.',
                  'If the players lose: Osk drags them behind the stairs, they wake with 1 HP, and the beast is worn out.',
                  'Section complete when: the Fog Crawler cannot fight any more',
                ],
                exitCondition: 'The Fog Crawler is beaten and cannot fight any more',
                completionNarrative: 'The Fog Crawler is beaten and cannot fight any more.',
              },
              {
                sectionName: 'Under the Lamp', sectionIntent: 'The beast has eggs: the party decides what happens to it, and lights the lamp', pillar: 'social', estimatedTurns: { min: 3, max: 4 },
                entryCondition: 'The beast lies beaten in front of something that squeaks',
                content: [
                  `Something small squeaks behind the beast. Keeper Osk crawls out. "It has eggs. I couldn't hurt it. What do we do?"${STOP}`,
                  `The horn again, very close. Osk grabs your sleeve. "The lamp! They'll hit the rocks!"${STOP}`,
                ],
                dmInstructions: [
                  'PRIMARY GOAL: the party decides about the beast, then lights the great lamp in time.',
                  PACE,
                  'The beast: spared, it carries its eggs down to the sea and the fog thins; killed, the fog stays.',
                  'The lamp: oil is there, the wick is wet; the Storm Lantern lights it at once.',
                  'Let either way play: never say which one is right.',
                  'Section complete when: the great lamp burns and the ship turns away from the rocks',
                ],
                deed: {
                  setup: 'The beaten Fog Crawler lies in front of its three eggs and cannot fight any more. Osk asks the party what to do with it.',
                  kind: 'They let it carry its eggs back to the sea: it goes quietly, and the fog grows thin.',
                  cruel: 'They kill it or break the eggs: the fog stays, and Osk cannot look at them.',
                  witnesses: ['Keeper Osk'],
                  remember: { kind: 'let a beaten beast carry its eggs home', cruel: 'killed a mother on her nest' },
                },
                exitCondition: 'The party lights the great lamp and the ship turns away from the rocks',
                completionNarrative: null,
              },
            ],
          }],
        },
      },
    ],
  };
}

module.exports = { exampleBatch };
