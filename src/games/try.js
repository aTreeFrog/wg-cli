'use strict';

/**
 * wg game try: the battle played on this computer (./bots.js), by the rules the game itself plays it by. They come with this package
 * (src/snapshots/battle/, made by scripts/snapshots.js): wall.mjs is the game's own file byte for byte, so its SHA-256 is what the site names as its own;
 * another one means that the two are not of the same day, and then nothing is played.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { HANDS, tryBattle } = require('./bots');
const { volleyRules } = require('../snapshots/battle/attackRoll');

const RULES = path.join(__dirname, '..', 'snapshots', 'battle', 'wall.mjs');
const rulesHere = () => crypto.createHash('sha256').update(fs.readFileSync(RULES)).digest('hex');

/** `forTry`: what author/game-check sends for it, { rules, level, casts }. Seconds of work, and nothing leaves this computer. */
async function playHere({ forTry, rounds }) {
  const engine = await import(pathToFileURL(RULES).href);
  return tryBattle({ engine, dice: volleyRules(), level: forTry.level, casts: forTry.casts, rounds });
}

module.exports = { HANDS, rulesHere, playHere };
