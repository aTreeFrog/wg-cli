// GENERATED from lib/tactics/pause.js by packages/wg-cli/scripts/snapshots.js: do not edit here.
// Edit lib/tactics/pause.js, then run: node packages/wg-cli/scripts/snapshots.js --write
'use strict';
/**
 * The grid battle mode (Tactics: heroes and foes on a battle map, square by square) is switched off for now.
 *
 * Off means: no fight starts on a board, a fight that was on one goes on in the chat, no battle maps or boards are painted
 * or laid out (AI builds, the wg CLI, the World Builder), and nobody is offered it. Nothing saved is deleted: worlds keep
 * their maps, boards and branch.fightStyle, and all of it works again when it comes back.
 *
 * To bring it back: GRID_PAUSED = false here and a deploy (server, builder pages and CLI all read this file; run the CLI's
 * snapshots.js --write). WG_FEATURE_TACTICS=1 alone turns on only the server's side, which is for local play and tests: the
 * builder's forms would still quote no battle maps while the builds paint and charge them.
 *
 * Pure CommonJS, no requires: the World Builder's page and the CLI read it too.
 */
const GRID_PAUSED = true;
/** Gameplay switches that mean nothing without the grid. */
const GRID_FEATURES = Object.freeze(['tactics', 'boardSounds', 'tacticsOdds', 'tacticsStances', 'boardMinis', 'fightViews', 'tacticsEncore']);
const GRID_OFF_NOTE = 'The grid battle mode is switched off for now: fights play in the chat with pictures, and no battle maps or boards are made.';

function gridOn(env = typeof process === 'undefined' ? {} : process.env || {}) {
  if (env.WG_FEATURE_TACTICS === '1') return true;
  return !GRID_PAUSED && env.WG_FEATURE_TACTICS !== '0';
}
/** A switch no world can turn on by itself while the grid is off. */
const gridSwitchOff = (name, env) => name === 'tactics' && !gridOn(env);

module.exports = { GRID_PAUSED, GRID_FEATURES, GRID_OFF_NOTE, gridOn, gridSwitchOff };
