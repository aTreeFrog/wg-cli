// GENERATED from lib/rules/attackRoll.js by packages/wg-cli/scripts/snapshots.js: do not edit here.
'use strict';
/**
 * lib/rules/attackRoll.js — THE attack rule of Wizards & Goblins, in one place.
 *
 * Pulled out of server.js (the Quick Attack's "D20 Dice Roll Complete" resolution and its parseDamageValue) and
 * lib/gameplay/quickAttackDamage.js, so one copy of the rule runs in every place an attack is resolved:
 *   - the chat game's Quick Attack (server.js): resolveAttackRoll + parseDamageValue + rollDamageParts, through
 *     lib/gameplay/quickAttackDamage.js (which rolls a die the tray has no face for on the server);
 *   - a quest level on the page (the engine quest kit's rules plug, questAttackRules());
 *   - the server's replay of that level's run log (the same questAttackRules(), lib/levels/levelPlay.js);
 *   - the wall battle (the engine volley kit), on the page and in the server's replay: volleyRules(), the same rule with
 *     what a battle played by hand needs (below). rulesForKit(kit) is the one place that says which kit rolls by which.
 *
 * The rule, exactly as the chat game plays it:
 *   - d20 + the attack's bonus against the target's AC (a missing bonus is 0, a missing AC 12);
 *   - a natural 20 always hits and is a crit; a natural 1 is NOT an automatic miss (1 + bonus may still hit);
 *   - damage is the weapon's dice plus its fixed bonus (parseDamageValue: "1d8", "2d6+3", "1d6+1d4"), crits do not
 *     double it; a weapon whose damage text does not parse deals 0 (as in chat).
 * Only in a quest level (the chat game has no such cap on its Quick Attack): one foe hit on the hero is capped at 40 %
 * of his max HP, the cap the chat game's combat writer uses (lib/moments/combatantSchemas.js maxDmgOngoing).
 *
 * Pure: no Node built-ins, no randomness of its own (every die comes from the rollDie / draw it is handed), so the page
 * bundles it and the quest sim stays deterministic. CommonJS, like the rest of lib/.
 */

const healRollOf = () => null; // (wg game try: nobody has a potion)

// The caps the ambush moments use for weapon dice (lib/moments/attack.js damageRangeOf)
const MAX_DICE = 20;
const MAX_SIDES = 100;
const MAX_BONUS = 100;
/** A missing target AC (the Quick Attack's own default). */
const DEFAULT_AC = 12;
/** Quest levels: a single foe hit on the hero is at most this share of his max HP (percent). */
const HERO_HIT_CAP_PCT = 40;
/** The quest rules' id: it goes into every run log, and a replay with another id is refused. */
const QUEST_RULES_ID = 'wg-attack/1';
/** The wall battle's rules' id (the volley kit). */
const VOLLEY_RULES_ID = 'wg-attack/1:volley/1';

const wholeNumber = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
};
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

/**
 * A weapon's damage text as dice parts: "1d8" → [{ a: 1, b: 8 }], "2d6+3" → [{ a: 2, b: 6 }, { c: 3 }],
 * "1d6 + 1d4" → [{ a: 1, b: 6 }, { a: 1, b: 4 }]; null when it has no dice. (server.js's parseDamageValue, unchanged
 * apart from its debug logging.)
 */
function parseDamageValue(damageValue) {
  // optional spaces around both 'd' and '+'
  const regex = /(\d+)\s*d\s*(\d+)\s*(\+\s*((\d+)\s*d\s*(\d+)|\d+))?/;
  const match = damageValue.match(regex); // (a value that is not text throws, as it always did)
  if (!match) return null;
  const a = parseInt(match[1], 10); // number of primary dice
  const b = parseInt(match[2], 10); // sides of the primary dice
  const diceData = [{ a, b }];
  if (match[3]) {
    const bonus = match[3].trim();
    if (bonus.includes('d')) {
      diceData.push({ a: parseInt(match[5], 10), b: parseInt(match[6], 10) }); // a second dice roll
    } else {
      diceData.push({ c: parseInt(match[4], 10) }); // a fixed bonus
    }
  }
  return diceData;
}

/**
 * Does this d20 hit? { d20, attackBonus, total, targetAC, hit, crit } — the Quick Attack's own arithmetic: a missing
 * bonus is 0, a missing AC is 12, a natural 20 always hits and crits, and anything else hits when d20 + bonus ≥ AC.
 */
function resolveAttackRoll({ d20, attackBonus, targetAC }) {
  const bonus = attackBonus || 0;
  const total = d20 + bonus;
  const ac = targetAC || DEFAULT_AC;
  const crit = d20 === 20;
  const hit = crit || total >= ac;
  return { d20, attackBonus: bonus, total, targetAC: ac, hit, crit };
}

/**
 * The damage dice of a hit (lib/gameplay/quickAttackDamage.js's rule). Dice the player's tray rolled come from their
 * roll (`breakdown`, per die); any other die (a d12 the tray has no face for, a die the roll left out) is rolled with
 * `rollDie`. The d20 is the attack roll, never damage. With an empty tray every die is rolled with `rollDie`, in order:
 * that is how a quest level rolls (its rollDie is the sim's seeded stream).
 *
 * @param {object} args
 * @param {Array<object>|null} args.parts      parseDamageValue's output
 * @param {Record<string, number[]>} [args.breakdown]  the player's roll, per die: { d20: [14], d8: [5] }
 * @param {string[]} [args.trayDice]           the dice the tray can roll ("d20", "d10", ...)
 * @param {(sides: number) => number} args.rollDie  rolls one die (1..sides)
 * @returns {{ damageFromDice: number, fixedBonus: number, rolledHere: Record<string, number[]> }}
 */
function rollDamageParts({ parts, breakdown, trayDice, rollDie }) {
  const tray = new Set(Array.isArray(trayDice) ? trayDice : []);
  const roll = breakdown && typeof breakdown === 'object' ? breakdown : {};
  const used = {}; // per die: how many of the roll's values are taken (two parts can name the same die)
  const rolledHere = {};
  let damageFromDice = 0;
  let fixedBonus = 0;

  for (const part of Array.isArray(parts) ? parts : []) {
    if (!part || typeof part !== 'object') continue;
    if ('c' in part) {
      fixedBonus += clamp(wholeNumber(part.c), 0, MAX_BONUS);
      continue;
    }
    if (!('a' in part) || !('b' in part)) continue;
    const count = clamp(wholeNumber(part.a), 0, MAX_DICE);
    const sides = clamp(wholeNumber(part.b), 0, MAX_SIDES);
    if (count < 1 || sides < 1) continue;
    const die = `d${sides}`;
    const fromTray = die !== 'd20' && tray.has(die) && Array.isArray(roll[die]) ? roll[die] : [];
    for (let i = 0; i < count; i += 1) {
      const at = used[die] || 0;
      let value = NaN;
      if (at < fromTray.length) {
        value = Number(fromTray[at]);
        used[die] = at + 1;
      }
      if (Number.isInteger(value) && value >= 1 && value <= sides) {
        damageFromDice += value;
      } else {
        // No such die in the tray, or the roll left it out: rolled here, so a hit never lands for nothing
        const rolled = rollDie(sides);
        (rolledHere[die] = rolledHere[die] || []).push(rolled);
        damageFromDice += rolled;
      }
    }
  }
  return { damageFromDice, fixedBonus, rolledHere };
}

/** The d20 the player rolled for the attack, or null when the roll has none (a stand-in total, never resolved on). */
function rolledAttackD20(breakdown) {
  const value = Number(Array.isArray(breakdown?.d20) ? breakdown.d20[0] : NaN);
  return Number.isInteger(value) && value >= 1 && value <= 20 ? value : null;
}

/** The most one foe hit may take off the hero in a quest level: 40 % of max HP, rounded up, at least 1 (integers only). */
function heroHitCap(hpMax) {
  const max = Math.max(0, wholeNumber(hpMax));
  return Math.max(1, Math.floor((max * HERO_HIT_CAP_PCT + 99) / 100));
}

/** The kept d20 of a roll with advantage (1: two dice, the higher), disadvantage (-1: the lower) or neither (0). */
function keptD20(draw, advantage) {
  const a = draw.d(20);
  if (advantage !== 1 && advantage !== -1) return a;
  const b = draw.d(20);
  return advantage === 1 ? (a > b ? a : b) : (a < b ? a : b);
}

/**
 * A heal's dice (a potion's impact: "2d4+2", "+10", "1d8") rolled from `draw`, never below 0; 0 when it is not dice.
 * The notation is the pack's (lib/items/pack.js healRollOf), the one the chat game heals with.
 */
function rollHeal(impact, draw) {
  const roll = healRollOf(impact);
  if (!roll) return 0;
  let total = roll.flat;
  for (const die of roll.dice) {
    for (let i = 0; i < die.count; i += 1) total += die.sign * draw.d(die.sides);
  }
  return Math.max(0, total);
}

/**
 * The quest kit's rules plug (engine docs/QUEST.md §4): { id, attack(call, draw), heal(call, draw) }. Every die comes
 * from `draw` (the sim's seeded stream) in a fixed order: the d20 (two with advantage or disadvantage), then the
 * damage dice in the order the damage text names them. The sim decides when a swing lands, whether a Defend parried it
 * and who has advantage; this decides the roll, by the chat game's rule above.
 */
function questAttackRules() {
  return Object.freeze({
    id: QUEST_RULES_ID,
    attack(call, draw) {
      const d20 = keptD20(draw, call.advantage);
      const bonus = wholeNumber(call.attack && call.attack.bonus) + wholeNumber(call.toHit);
      const { total, hit, crit } = resolveAttackRoll({ d20, attackBonus: bonus, targetAC: call.target && call.target.ac });
      let damage = 0;
      if (hit) {
        const parts = parseDamageValue(String((call.attack && call.attack.damage) || '1d6'));
        const { damageFromDice, fixedBonus } = rollDamageParts({ parts, breakdown: {}, trayDice: [], rollDie: (sides) => draw.d(sides) });
        damage = damageFromDice + fixedBonus;
        if (call.target && call.target.side === 'hero') damage = Math.min(damage, heroHitCap(call.target.hpMax));
      }
      return { d20, total, hit, crit, damage };
    },
    heal(call, draw) {
      return rollHeal(call && call.potion && call.potion.heal, draw);
    },
  });
}

/** The damage a dice text rolls from `draw`: its dice in the order it names them, plus its fixed bonus (0: no dice). */
function rollDamageText(text, draw) {
  const { damageFromDice, fixedBonus } = rollDamageParts({ parts: parseDamageValue(String(text || '')), breakdown: {}, trayDice: [], rollDie: (sides) => draw.d(sides) });
  return damageFromDice + fixedBonus;
}

/**
 * The volley kit's rules plug (engine docs/VOLLEY.md §4): { id, strike(call, draw), attack(call, draw), heal(call, draw) },
 * for the wall battle on the page and in the server's replay. The rule above, with what a battle played by hand needs:
 *
 *   strike  the hero's shot or cut has reached a foe (his finger did the aiming), so it always hurts: a roll that beats the
 *           armor deals the full dice, one that does not is a glance, half of them (at least 1). The damage dice are rolled
 *           either way, so every strike that reaches a foe draws the same number of dice. THE CHAT GAME HAS NO SUCH RULE:
 *           its Quick Attack still misses.
 *   attack  a foe's blow or arrow at the hero: the quest level's own roll and cap. `extra` is a burning arrow's dice,
 *           rolled after the weapon's own and counted before the cap; then the stand's `hurtPct` (a softer first battle), to
 *           the nearest whole point and at least 1.
 *   heal    a potion, as everywhere.
 */
function volleyRules() {
  return Object.freeze({
    id: VOLLEY_RULES_ID,
    strike(call, draw) {
      const d20 = keptD20(draw, call.advantage);
      const bonus = wholeNumber(call.attack && call.attack.bonus) + wholeNumber(call.toHit);
      const { total, hit, crit } = resolveAttackRoll({ d20, attackBonus: bonus, targetAC: call.target && call.target.ac });
      const full = rollDamageText((call.attack && call.attack.damage) || '1d6', draw);
      return { d20, total, hit, crit, glance: !hit, damage: Math.max(1, hit ? full : Math.floor(full / 2)) };
    },
    attack(call, draw) {
      const d20 = keptD20(draw, call.advantage);
      const bonus = wholeNumber(call.attack && call.attack.bonus) + wholeNumber(call.toHit);
      const { total, hit, crit } = resolveAttackRoll({ d20, attackBonus: bonus, targetAC: call.target && call.target.ac });
      if (!hit) return { d20, total, hit, crit, damage: 0 };
      let damage = rollDamageText((call.attack && call.attack.damage) || '1d6', draw);
      if (call.extra) damage += rollDamageText(call.extra, draw);
      if (call.target && call.target.side === 'hero') damage = Math.min(damage, heroHitCap(call.target.hpMax));
      const pct = call.hurtPct === undefined ? 100 : wholeNumber(call.hurtPct);
      return { d20, total, hit, crit, damage: Math.max(1, Math.floor((damage * pct + 50) / 100)) };
    },
    heal(call, draw) {
      return rollHeal(call && call.potion && call.potion.heal, draw);
    },
  });
}

/** The rules a level kit rolls by, on the page and in the server's replay: the battles their own, every other the quest's. */
function rulesForKit(kit) {
  return ['volley', 'pit', 'wall', 'sneak', 'dash', 'ride', 'stalk'].includes(kit) ? volleyRules() : questAttackRules();
}

module.exports = {
  MAX_DICE,
  MAX_SIDES,
  MAX_BONUS,
  DEFAULT_AC,
  HERO_HIT_CAP_PCT,
  QUEST_RULES_ID,
  VOLLEY_RULES_ID,
  parseDamageValue,
  resolveAttackRoll,
  rollDamageParts,
  rolledAttackD20,
  heroHitCap,
  rollHeal,
  questAttackRules,
  volleyRules,
  rulesForKit,
};
