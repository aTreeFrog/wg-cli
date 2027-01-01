'use strict';

/**
 * How a battle plays, found out by playing it: hands without eyes play the level some fifty times on Easy, Normal and Hard. This runs on a maker's own
 * computer and nowhere else (wg game try). The server never plays a battle: it
 * reads the file and holds it to its limits. Our own tools play with these hands too (scripts/levels/prove-battles.cjs, recheck-made.cjs).
 *
 * Pure: the caller brings the rules (snapshots/wall.mjs, the very file the game plays by), the dice (snapshots/rules/attackRoll.js), the level and the heroes.
 */

const HZ = 30;
const SEEDS = 3;
const NAMES = Object.freeze({ story: 'Easy', standard: 'Normal', hard: 'Hard' });
/** What we would tell a maker about: how often a steady player is struck at, how long the boss stands (seconds), how much more Hard has to do than Normal. */
const GOOD = Object.freeze({ struck: 3, boss: [10, 40], harder: 1.3 });

/** The hands, as whoever reads their table has to know them. */
const HANDS = Object.freeze({
  steady: 'knows the game, waits for the right moment and sometimes misses it',
  newcomer: 'swings at the nearest one and trusts the HOLD sign, two thirds of a second late. Holding every time is safe while there is time for it, so on Easy and Normal it falls less than the steady one; on Hard it is too slow',
  presser: 'never looks at anybody: it swings at the same spots and holds the moment the screen says HOLD',
  shield: 'only holds the shield, and should not win',
  idle: 'does nothing, and should not win',
});

/**
 * A hand of our own beside the engine's: it swings at the same three spots without looking at anybody, and holds the shield when the screen says HOLD,
 * 0.4 seconds later. Nobody else here plays so, and so nobody had seen that it gets through Hard.
 */
function presser({ react = 12, every = 14 } = {}) {
  let held = false;
  let since = -1;
  let last = 0;
  let n = 0;
  return (sim) => {
    const s = sim.step;
    const hud = sim.hud();
    if (hud.status === 'ended') return [];
    if (hud.fail) {
      held = false;
      since = -1;
      return s % 20 ? [] : [{ s, k: hud.fail.fails > 6 && hud.fail.offers.accept ? 'accept' : 'retry' }];
    }
    const asks = (hud.shield.asks && hud.shield.has && !hud.shield.spent) || (hud.lesson?.is === 'shield' && hud.lesson.phase === 'ask');
    since = asks ? (since < 0 ? s : since) : -1;
    if (held) {
      if (asks) return [];
      held = false;
      last = s;
      return [{ s, k: 'guard', v: 0 }];
    }
    if (asks && s - since >= react) {
      held = true;
      return [{ s, k: 'guard', v: 1 }];
    }
    if (s - last < every || hud.body !== 'pad') return [];
    last = s;
    n += 1;
    const a = hud.arm === 'bow' ? 1 : 2;
    return n % 2 ? [{ s, k: 'cut', x: -1100, z: -300, u: 1100, w: -300, a }] : [{ s, k: 'tap', id: -1, x: [0, -600, 600][n % 3], z: -300, a }];
  };
}

const mean = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0);
const tenth = (n) => Math.round(n * 10) / 10;

/**
 * Hands that play one level.
 * @param {{ engine: object, dice: object, level: object, casts: Record<string, object> }} o   `casts`: the level's heroes with everybody in it (fighter, wizard, strong)
 */
function player({ engine, dice, level, casts }) {
  const boss = Object.values(level.foes).some((f) => f.boss);
  const kept = new Map();
  let runs = 0;

  function once(hand, hero, difficulty, seed) {
    const rounds = [];
    let first = 0;
    let last = 0;
    const { result: r } = engine.runWall({
      level, cast: casts[hero], seed: seed * 7919, difficulty, rules: dice, bot: hand === 'presser' ? presser() : engine.wallBot(hand, seed),
      watch: (sim) => {
        if (sim.step % 10) return;
        const { id } = sim.hud().stand;
        if (rounds[rounds.length - 1]?.id !== id) { const s = sim.result(); rounds.push({ id, step: s.playSteps, strikes: s.stats.foeStrikes, fails: s.stats.fails }); }
        if (boss && sim.figures().some((f) => f.kind === 'blade' && f.hp > 0)) { first ||= sim.step; last = sim.step; }
      },
    });
    runs += 1;
    const down = !boss || r.boss?.downed === true;
    const total = { step: r.playSteps, strikes: r.stats.foeStrikes, fails: r.stats.fails };
    return {
      end: r.ended !== 'cleared' ? 'lost' : down && r.outcome === 'won' ? 'won' : 'held',
      seconds: r.playSteps / HZ, strikes: total.strikes, falls: total.fails, boss: boss ? (last - first) / HZ : null,
      rounds: rounds.map((q, i) => { const next = rounds[i + 1] || total; return { id: q.id, seconds: (next.step - q.step) / HZ, strikes: next.strikes - q.strikes }; }),
    };
  }
  /** Three runs of one hand, one hero, one setting (played once, however often they are asked for). */
  function plays(hand, hero, difficulty) {
    const key = `${hand} ${hero} ${difficulty}`;
    if (!kept.has(key)) kept.set(key, Array.from({ length: SEEDS }, (_, i) => once(hand, hero, difficulty, i + 1)));
    return kept.get(key);
  }
  const table = () => [...kept].map(([key, l]) => {
    const [hand, hero, difficulty] = key.split(' ');
    const n = (end) => l.filter((x) => x.end === end).length;
    return { setting: NAMES[difficulty], hand, hero, runs: l.length, won: n('won'), held: n('held'), lost: n('lost'), seconds: Math.round(mean(l.map((x) => x.seconds))), strikesAtHim: Math.round(mean(l.map((x) => x.strikes))), falls: tenth(mean(l.map((x) => x.falls))), ...(boss ? { bossStood: Math.round(mean(l.map((x) => x.boss))) } : {}) };
  });
  return { plays, table, boss, runs: () => runs };
}

const won = (l) => l.filter((x) => x.end === 'won').length;
const all = (l) => won(l) === l.length;
const span = (l) => { const [a, b] = [Math.min(...l), Math.max(...l)]; return a === b ? String(a) : `${a} to ${b}`; };
const knowing = (p, d) => [...p.plays('steady', 'fighter', d), ...p.plays('steady', 'wizard', d)];
/** Whoever only hides gets to the end of a setting where he should not. (Easy forgives that, and Normal somebody behind his shield, as long as there is no boss to be answered.) */
const hiding = (p, d) => (d !== 'story' && p.plays('idle', 'fighter', d).some((x) => x.end !== 'lost'))
  || ((d === 'hard' || p.boss) && p.plays('shield', 'fighter', d).some((x) => x.end === 'won'));

const CHILD = 'We cannot say how a small child does. Let them try it on Easy; Skip is always there. Easy, Normal or Hard is chosen on the card in the chat, before the battle begins.';
/** One sentence or two for each setting and one for all of them, for whoever cannot see the battle and shall tell somebody how it plays. (A fall is no end: he gets up where he fell.) */
function inWords(p) {
  return [...Object.keys(NAMES).map((d) => {
    const knows = knowing(p, d);
    const fresh = p.plays('newcomer', 'fighter', d);
    const everybody = all(knows) && all(fresh);
    const l = everybody ? [...knows, ...fresh] : knows;
    const falls = l.map((x) => x.falls);
    const how = `in ${span(l.map((x) => Math.round(x.seconds)))} seconds, ${Math.max(...falls) ? `falling ${span(falls)} times` : 'without a fall'}`;
    const out = [
      everybody ? `${NAMES[d]}: a practiced player and a newcomer both got through, ${how}.`
        : all(knows) ? `${NAMES[d]}: a practiced player got through, ${how}; a newcomer has to try it more than once.`
          : `${NAMES[d]}: even a practiced player got through only ${won(knows)} times out of ${knows.length}.`,
    ];
    if (hiding(p, d)) out.push('But whoever only hides gets to the end too: it is too easy.');
    else if (d === 'hard' && p.plays('presser', 'fighter', d).filter((x) => x.end === 'won' && x.falls === 0).length * 2 > SEEDS) out.push('Quick thumbs that hold whenever the screen says HOLD get through Hard too, without looking at anybody: it asks for speed, not for skill.');
    return out.join(' ');
  }), CHILD];
}

/** Seconds played and blows struck at him in each round, by a steady fighter on Normal. */
function roundsOf(p, rounds) {
  const l = p.plays('steady', 'fighter', 'standard');
  const of = (x, id, k) => x.rounds.filter((q) => q.id === id).reduce((n, q) => n + q[k], 0);
  return rounds.map(({ waves, ...q }) => ({ ...q, played: Math.round(mean(l.map((x) => of(x, `r${q.round}`, 'seconds')))), strikesAtHim: Math.round(mean(l.map((x) => of(x, `r${q.round}`, 'strikes')))) }));
}

/** What a maker may want to change, the most important first: { level: 'warning', code, path, message, why, fix }. Nothing waits for it. */
function tips(p, rounds) {
  const out = [];
  const say = (path, message, why, fix) => out.push({ level: 'warning', code: 'GAME_TRIED', path, message, why, fix });
  const usual = p.plays('steady', 'fighter', 'standard');
  const strikes = mean(usual.map((x) => x.strikes));
  const easy = Object.keys(NAMES).filter((d) => hiding(p, d)).map((d) => NAMES[d]);
  if (easy.length) say('rounds', `Whoever only hides gets to the end on ${easy.join(' and ')}.`, 'Then nothing has to be learned.', 'One round more, "strength": "hard" in a round, or an archer in every round.');
  else if (strikes < GOOD.struck) say('rounds', `A steady player is struck at only ${tenth(strikes)} times in the whole battle.`, 'He never needs the shield.', 'An archer or a shield-bearer in more rounds, or "strength": "hard" in one.');
  for (const q of rounds) if (!q.strikesAtHim) say(`rounds.${q.round - 1}`, `Nobody strikes at a steady player in round ${q.round} ("${q.name}").`, 'He walks through that round.', 'Add an archer or a shield-bearer to it, or make it harder.');
  if (p.plays('idle', 'strong', 'standard').some((x) => x.end === 'won')) say('rounds', 'A strong hero gets to the end on Normal without doing anything.', 'Players who come with a hero of a later level will find it easy.', 'Put it early in the story, or make a round harder.');
  if (!easy.length && mean(p.plays('steady', 'fighter', 'hard').map((x) => x.strikes)) < GOOD.harder * strikes) say('rounds', 'Hard is hardly harder than Normal.', 'Whoever chooses Hard wants more to do.', '"strength": "hard" in one of the rounds.');
  if (p.boss) {
    const stood = Math.round(mean(usual.map((x) => x.boss)));
    if (stood < GOOD.boss[0]) say('rounds', `The boss stands only ${stood} seconds.`, 'Nobody notices that he was the boss.', 'Fewer others in the last round, so that they are alone with him.');
    if (stood > GOOD.boss[1]) say('rounds', `The boss stands ${stood} seconds.`, 'It becomes work.', 'Fewer others in the last round.');
  }
  return out;
}

/**
 * Plays it and says how it was.
 * @param {{ engine: object, dice: object, level: object, casts: object, rounds?: { round: number, name: string, written: number }[] }} o
 * @returns {{ inWords: string[], rounds: object[], tips: object[], table: object[], runs: number, fair: boolean, longest: number }}
 *   `fair`: whoever knows the game wins on every setting, and somebody new on Easy and Normal · `longest`: seconds, of any run of those
 */
function tryBattle({ rounds = [], ...o }) {
  const p = player(o);
  const words = inWords(p);
  const played = roundsOf(p, rounds);
  const said = tips(p, played);
  const must = [...Object.keys(NAMES).flatMap((d) => knowing(p, d)), ...['story', 'standard'].flatMap((d) => p.plays('newcomer', 'fighter', d))];
  return { inWords: words, rounds: played, tips: said, table: p.table(), runs: p.runs(), fair: all(must), longest: Math.round(Math.max(...must.map((x) => x.seconds))) };
}

module.exports = { HANDS, NAMES, player, tryBattle };
