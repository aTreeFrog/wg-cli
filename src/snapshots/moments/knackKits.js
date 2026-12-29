// GENERATED from lib/moments/knackKits.js by packages/wg-cli/scripts/snapshots.js: do not edit here.
// Edit lib/moments/knackKits.js, then run: node packages/wg-cli/scripts/snapshots.js --write
/**
 * lib/moments/knackKits.js
 *
 * Which Knack Moment suits which requested skill. The Game Master decides WHEN
 * a moment plays (a `moment` director cue on a reply that requests a roll,
 * docs/ai-world-builder/GM_DIRECTOR_CUES.md); this table only says a cue is
 * valid for the roll it came with. Shared by the director cues gate on the
 * server, the moment's own server check and the game page, so it stays a small
 * constant with no dependencies (safe in a client bundle).
 *
 * Kit ids are the contract's: balance, tumblers, lanternSweep, heave. Mental
 * skills suit nothing: they are always plain dice.
 */

'use strict';

/** Cue kit -> the dice modifiers it may stand in for (compared with normalizeKnackSkill). */
const KNACK_KIT_SKILLS = Object.freeze({
  balance: Object.freeze(['acrobatics', 'dexterity']),
  tumblers: Object.freeze(['sleightofhand', 'dexterity']),
  lanternSweep: Object.freeze(['stealth', 'dexterity']),
  heave: Object.freeze(['athletics', 'strength']),
});

const KNACK_KITS = Object.freeze(Object.keys(KNACK_KIT_SKILLS));

/**
 * What each kit shows on screen, for whoever picks one (the Game Master's cue guidance). The
 * skill table says a kit MAY stand in for a roll; this says when it would make sense to the
 * player. A pickpocketing roll is Sleight of Hand, but a lock on screen would be nonsense.
 */
const KNACK_KIT_FIT = Object.freeze({
  balance: 'crossing narrow, tilting or crumbling footing right now: a beam, a ledge, a rope bridge, shifting blocks',
  tumblers: 'working a physical lock or small mechanism right now: a locked door, chest or cage, clockwork. Never pickpocketing or palming something',
  lanternSweep: 'moving unseen past someone who is watching: guards, a patrol, a lookout, a sweeping light. Never hiding from no one',
  heave: 'lifting, forcing or shoving something heavy right now: a gate, a slab, a jammed door, rubble',
});

/** 'sleightOfHand', 'Sleight of Hand', 'sleight_of_hand' -> 'sleightofhand'. */
function normalizeKnackSkill(skill) {
  return String(skill || '').toLowerCase().replace(/[^a-z]/g, '');
}

function isKnackKit(kit) {
  return typeof kit === 'string' && Object.prototype.hasOwnProperty.call(KNACK_KIT_SKILLS, kit);
}

/** True when this kit may stand in for a roll of this skill. */
function kitSuitsSkill(kit, skill) {
  return isKnackKit(kit) && KNACK_KIT_SKILLS[kit].includes(normalizeKnackSkill(skill));
}

module.exports = { KNACK_KIT_SKILLS, KNACK_KIT_FIT, KNACK_KITS, normalizeKnackSkill, isKnackKit, kitSuitsSkill };
