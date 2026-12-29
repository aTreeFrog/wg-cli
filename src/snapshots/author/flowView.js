// GENERATED from lib/author/flowView.js by packages/wg-cli/scripts/snapshots.js: do not edit here.
// Edit lib/author/flowView.js, then run: node packages/wg-cli/scripts/snapshots.js --write
/**
 * lib/author/flowView.js
 *
 * The STORY FLOW of a campaign, chapter, quest or scene, compact enough for an
 * agent (or a human) to review progression in one read: quest objective and
 * start/end context → scenes → each branch's condition, objective, setup →
 * sections in order (entry → beats → exit → bridge) → the scene's exit and
 * which next-scene branch each outcome leads to, plus where every NPC is
 * introduced and the story-flow warnings (lib/author/storyChecks.js) inline.
 *
 * Pure: the route (GET /api/world-builder/author/flow) loads the documents,
 * this builds the view. `wg plan` builds the same view from an outline.
 * Addresses are the server's (lib/author/ops.js `address`); the CLI rewrites
 * them to its own form.
 *
 * BOUNDED (FLOW_LIMITS): one request analyses at most `scenes` scenes /
 * `sections` sections (whole quests, in story order; the rest are listed in
 * `truncated.quests` with their addresses: ask for them by scope), shows at
 * most `fullScenes` scenes with their beats and `detailScenes` section by
 * section (the rest one line per branch), and returns at most `issues` issues
 * and `cast` cast entries. The view has `truncated` only when something was
 * cut. The cast of each quest is computed once and shared with the checks;
 * the NPC name index is built once per request.
 *
 * SELF-CONTAINED except for ./storyCraft and ./storyChecks (packages/wg-cli vendors them).
 */

'use strict';

const { STORY_CRAFT_VERSION, STORY_SPEC } = require('./storyCraft');
const { textStyleOf } = require('../story/textStyle');
const { checkQuestFlow, analyzeCast, castIndex, beatsOf, serverAddresses, branchesOf, sectionsOf } = require('./storyChecks');

const LIMITS = Object.freeze({ text: 240, line: 140, premise: 400 });

/** Work and size caps of one flow request. */
const FLOW_LIMITS = Object.freeze({
  scenes: 150, // scenes analysed (checks + view) per request
  sections: 2400, // sections analysed per request (a full quest is 30 scenes × 8 branches × 8 sections at most)
  fullScenes: 30, // scenes shown with their beats
  detailScenes: 60, // further scenes shown section by section; beyond: one line per branch
  issues: 500,
  cast: 300,
  beats: 12, // beat lines shown per section
  outcomes: 12,
  truncatedQuests: 50, // addresses listed in truncated.quests
});

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const arr = (v) => (Array.isArray(v) ? v : []);
const obj = (v) => (isObj(v) ? v : {});
const text = (v) => (typeof v === 'string' ? v : '');
/** A saved number (NaN when it is neither a number nor text: Number() of an object can throw). */
const num = (v) => (typeof v === 'number' || typeof v === 'string' ? Number(v) : NaN);

/** Clip a string for display; anything that is not a string or a number is shown as nothing. */
function clip(v, n = LIMITS.text) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v !== 'string') return null;
  const s = v.replace(/\s+/g, ' ').trim();
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

function sceneOfAddress(a) {
  const m = /^(?:scene|branch|section):[^/]+\/[^/]+\/(\d+)/.exec(String(a || ''));
  return m ? Number(m[1]) : null;
}

/** Which branch of the next scene each outcome leads to (conditions match outcome values; no match falls back to branch 0). */
function leadsTo(outcomes, nextScene) {
  const next = nextScene ? branchesOf(nextScene) : [];
  return arr(outcomes).filter((o) => isObj(o) && o.value).slice(0, FLOW_LIMITS.outcomes).map((o) => {
    const value = typeof o.value === 'string' ? o.value : String(o.value);
    if (!nextScene) return { value, meaning: clip(text(o.meaning), LIMITS.line) || null, next: null };
    const v = value.trim().toLowerCase();
    const hits = next.map((b, i) => (String(b.condition || '').trim().toLowerCase() === v ? i : -1)).filter((i) => i >= 0);
    return {
      value,
      meaning: clip(text(o.meaning), LIMITS.line) || null,
      next: { scene: nextScene.sceneNumber, branches: hits.length ? hits : [0], fallback: !hits.length && next.length > 1 },
    };
  });
}

function sectionView(sec, i, { addr, n, b, detail, intro }) {
  const { beats, marked, outline } = beatsOf(sec);
  const et = obj(sec.estimatedTurns);
  const t = Number.isFinite(num(et.min)) && et.min !== '' ? { min: num(et.min), max: num(et.max) } : null;
  return {
    address: addr.section(n, b, i),
    index: i,
    name: clip(text(sec.sectionName), LIMITS.line) || null,
    pillar: clip(text(sec.pillar), 40) || null,
    ...(sec.quiet === true ? { quiet: true } : {}),
    ...lootView(sec),
    // n86 Investigation: a section played as a search of its painting's hotspots
    ...(sec.mode === 'investigate' ? { mode: 'investigate' } : {}),
    intent: clip(text(sec.sectionIntent), LIMITS.line) || null,
    turns: t,
    entry: clip(text(sec.entryCondition)) || null,
    beatCount: beats.length,
    marked: outline ? null : marked,
    ...(detail === 'full' ? { beats: beats.slice(0, FLOW_LIMITS.beats).map((x) => clip(x.firstLine || x.text || x.question || '', LIMITS.line)) } : {}),
    exit: clip(text(sec.exitCondition)) || null,
    bridge: clip(text(sec.completionNarrative)) || null,
    introduces: intro || [],
    // n87 a kind-or-cruel moment: who is at the party's mercy, and who sees it
    ...(isObj(sec.deed) ? { deed: deedView(sec.deed, detail) } : {}),
    ...choiceView(sec),
    ...stayView(sec),
    ...memoryOf(sec),
    ...discoverView(sec, detail),
  };
}

/**
 * n205 A choice that acts at once: { choice: { key, prompt, after, look?, options: [{ label, line, brings: [...], words? }] } }, or {} (lib/gm/readyChoice.js).
 * brings: what the button does, in a few plain words each.
 */
function choiceView(sec) {
  const choice = obj(sec.choice);
  const options = arr(choice.options).filter(isObj).slice(0, 3);
  if (!text(choice.prompt) || !options.length) return {};
  const brings = (does) => [
    ...(text(does.uses) ? [`uses up ${clip(does.uses, 80)}`] : []),
    ...(num(does.health) < 0 ? [`-${-num(does.health)} health${text(does.hurt) ? ` (${clip(does.hurt, 20)})` : ''}`] : num(does.health) > 0 ? [`+${num(does.health)} health`] : []),
    ...arr(does.moments).map((m) => clip(text(m), 80)).filter(Boolean).slice(0, 4),
    ...(text(does.entrance) ? [`entrance: ${clip(does.entrance, 10)}`] : []),
    ...(num(does.gold) > 0 ? [`+${num(does.gold)} gold`] : []),
    ...(num(does.xp) > 0 ? [`+${num(does.xp)} XP${text(does.say) ? ` "${clip(does.say, 60)}"` : ''}`] : []),
    ...(does.stay === true ? ['they stay a while'] : text(does.then) ? [`goes on in ${clip(does.then, 60)}`] : []),
  ];
  return {
    choice: {
      key: clip(text(choice.key), 60),
      prompt: clip(text(choice.prompt), 100),
      after: num(choice.after),
      ...(choice.look === 'buttons' ? { look: 'buttons' } : {}),
      options: options.map((o) => ({ label: clip(text(o.label), 60), line: clip(text(o.line), 140), brings: brings(obj(o.does)), ...(text(o.reply) ? { words: clip(text(o.reply), LIMITS.line) } : {}) })),
    },
  };
}

/**
 * n221 A room where they have time: { stay: { key, turns, nudge?, things: [{ word, line, gives: [...] }], ends: [{ word, line?, means, then?, told?, words? }] } }, or {}
 * (lib/gm/stay.js).
 */
function stayView(sec) {
  const stay = obj(sec.stay);
  const things = arr(stay.things).filter(isObj).slice(0, 8);
  const ends = arr(stay.ends).filter(isObj).slice(0, 3);
  if (!things.length || !ends.length) return {};
  const gives = (g) => [...(num(g.health) > 0 ? [`+${num(g.health)} health`] : []), ...(num(g.gold) > 0 ? [`+${num(g.gold)} gold`] : []), ...(num(g.xp) > 0 ? [`+${num(g.xp)} XP`] : [])];
  return {
    stay: {
      key: clip(text(stay.key), 60),
      turns: num(stay.turns) || 15,
      ...(text(stay.nudge) ? { nudge: clip(text(stay.nudge), LIMITS.line) } : {}),
      things: things.map((t) => ({ word: clip(text(t.word), 30), line: clip(text(t.line), 140), gives: isObj(t.ways) ? Object.entries(t.ways).filter(([, w]) => isObj(w)).map(([word, w]) => [clip(word, 30), ...gives(w)].join(' ')) : gives(obj(t.gives)) })),
      ends: ends.map((e) => ({ word: clip(text(e.word), 30), ...(text(e.line) ? { line: clip(text(e.line), 140) } : {}), means: clip(text(e.means), 200), ...(text(e.then) ? { then: clip(text(e.then), 60) } : {}), ...(isObj(e.told) ? { told: clip(text(e.told.sectionLocation) || text(e.told.sectionName) || 'another way', 140) } : {}), ...(text(e.reply) ? { words: clip(text(e.reply), LIMITS.line) } : {}) })),
    },
  };
}

/** What the answers to a room's questions pay in XP: [{ key, answers: [{ word, xp, say?, own? }] }], only the questions that pay any. */
function asksPay(sec) {
  return arr(sec.asks).map((a) => ({
    key: clip(text(obj(a).key), 80),
    answers: Object.entries(obj(obj(a).answers)).filter(([, v]) => Number.isInteger(obj(v).xp) && v.xp > 0).slice(0, 12)
      .map(([word, v]) => ({ word: clip(word, 40), xp: v.xp, ...(text(v.say) ? { say: clip(v.say, 80) } : {}), ...(v.own === true ? { own: true } : {}) })),
  })).filter((a) => a.key && a.answers.length).slice(0, 20);
}

/** What a room asks and remembers, its counters, how it begins and what it takes (lib/author/schemas.js), by name only; and what an answer pays. */
function memoryOf(sec) {
  const names = (v, key) => arr(v).map((x) => clip(text(key ? obj(x)[key] : x), 80)).filter(Boolean).slice(0, 20);
  const out = { asks: names(sec.asks, 'key'), echoes: names(sec.echoes, 'id'), counters: names(sec.shops), lent: names(sec.lent), picks: names(sec.picks, 'say') };
  return {
    ...Object.fromEntries(Object.entries({ ...out, asksPay: asksPay(sec) }).filter(([, v]) => v.length)),
    ...(text(sec.first) ? { first: clip(sec.first, LIMITS.line) } : {}),
    ...(sec.equipment === 'taken' || sec.equipment === 'back' ? { equipment: sec.equipment } : {}),
  };
}

/** An open stretch (or an ordered one, with a place to look round in) and an evening of a branch: { roam: { rooms, then, bell?, opens?, order? } }, { evening: name }, or {}. */
function openView(br) {
  const roam = obj(br).roam;
  const who = text(obj(obj(br).evening).with);
  return {
    ...(isObj(roam) ? { roam: { rooms: arr(roam.rooms).filter((r) => typeof r === 'string').slice(0, 12), then: clip(text(roam.then), 80) || null, ...(Number.isInteger(roam.bell) ? { bell: roam.bell } : {}), ...(roam.opens === true ? { opens: true } : {}), ...(roam.order === true ? { order: true } : {}) } } : {}),
    ...(who ? { evening: clip(who, 80) } : {}),
  };
}

/** The things to discover in a section's painting (examine, hotspots: wg discover): on or off, how many (and with full detail each line), or {}. */
function discoverView(sec, detail) {
  if (sec.mode === 'investigate') return {}; // its things are its search's
  const things = arr(sec.hotspots).filter((h) => isObj(h) && text(h.name)).slice(0, 6);
  if (sec.examine === false) return { discover: { on: false, things: things.length } };
  if (!things.length && sec.examine !== true) return {};
  return {
    discover: {
      ...(sec.examine === true ? { on: true } : {}),
      things: things.length,
      ...(detail === 'full' && things.length ? { lines: things.map((h) => ({ name: clip(text(h.name), 40), tells: clip(text(h.tells)) || null })) } : {}),
    },
  };
}

/** A section's deed for the flow: its setup, its witnesses and the XP it pays where it says so itself (and with full detail both ways). */
function deedView(deed, detail) {
  const witnesses = arr(deed.witnesses).filter((w) => typeof w === 'string' && w.trim()).slice(0, 6).map((w) => clip(w, 80));
  const best = obj(deed.best);
  const pays = { ...Object.fromEntries(['kind', 'cruel'].filter((k) => Number.isInteger(obj(deed.xp)[k])).map((k) => [k, deed.xp[k]])), ...(Number.isInteger(best.xp) && text(best.item) ? { best: best.xp, bestItem: clip(best.item, 80) } : {}) };
  return {
    setup: clip(text(deed.setup), LIMITS.line) || null,
    ...(detail === 'full' ? { kind: clip(text(deed.kind), LIMITS.line) || null, cruel: clip(text(deed.cruel), LIMITS.line) || null } : {}),
    witnesses,
    ...(Object.keys(pays).length ? { pays } : {}),
  };
}

/**
 * A branch's fight style when the author set one other than the default (branch.fightStyle: auto | tactical | quick,
 * lib/tactics/policy.js): { fightStyle } to spread into the branch's view, or {} for auto (or anything else).
 */
function fightStyleView(br) {
  const s = br && br.fightStyle;
  return s === 'tactical' || s === 'quick' ? { fightStyle: s } : {};
}

/** n163 A scene that shows only the world's own pictures ({ livePictures: 'none' }), or {} (lib/gameplay/livePictures.js). */
const livePicturesView = (br) => (['none', 'fights'].includes(obj(br).livePictures) ? { livePictures: obj(br).livePictures } : {});

/** n187 Which buttons of the opening have their answer written, and what it brings ({ openingAnswers: [{ to, uses?, moments? }] }), or {} (lib/gm/openingAnswers.js). */
function openingAnswersView(br) {
  const answers = arr(obj(br).openingAnswers).filter((a) => isObj(a) && text(a.to)).slice(0, 6).map((a) => {
    const moments = arr(a.moments).map((title) => clip(text(title), 80)).filter(Boolean);
    return { to: clip(text(a.to), 100), ...(text(a.uses) ? { uses: clip(text(a.uses), 80) } : {}), ...(moments.length ? { moments } : {}) };
  });
  return answers.length ? { openingAnswers: answers } : {};
}

/** n92 The film a branch opens with ({ film: its seconds }) and the choices its opening's card gives ({ card: labels }), or {}. */
function openingView(br) {
  const film = obj(br).openingFilm;
  const card = obj(br).openingCard;
  const labels = isObj(card) ? arr(card.options).filter(isObj).map((o) => clip(text(o.label), 40)).filter(Boolean).slice(0, 3) : [];
  return {
    ...(isObj(film) && Number.isFinite(num(film.seconds)) ? { openingFilm: { seconds: num(film.seconds), shapes: ['tall', 'wide'].filter((shape) => isObj(film[shape])), ...(film.landing === 'awake' ? { landing: 'awake' } : {}), ...(Number.isFinite(num(film.wordsFrom)) ? { wordsFrom: num(film.wordsFrom) } : {}), ...(film.then === 'match' ? { then: 'match' } : {}) } } : {}),
    // n140 how the scene begins, where its author has said so (branch.landing), and the film its first picture arrives by
    ...(['film', 'lights'].includes(obj(br).landing) ? { landing: br.landing } : {}),
    ...(isObj(obj(br).arrival) && Number.isFinite(num(br.arrival.seconds)) ? { arrival: { seconds: num(br.arrival.seconds) } } : {}),
    ...(labels.length ? { openingCard: labels } : {}),
    ...openingAnswersView(br),
    firstPicture: text(obj(br).firstPicture) ? 'own' : text(obj(sectionsOf(br)[0]).sectionImageUrl) ? 'first section' : text(obj(br).locationImageUrl) ? 'scene' : 'none',
  };
}

/** What a won fight here rolls by itself, where its author says it: { loot: 'none' | 'auto' } (lib/gm/fightLoot.js). */
const lootView = (x) => (obj(x).loot === 'none' || obj(x).loot === 'auto' ? { loot: x.loot } : {});

/** How a new game's heroes begin this scene ({ heroStart: { health, without } }), or {} (lib/gameplay/heroStart.js). */
function heroStartView(br) {
  const start = obj(br).heroStart;
  if (!isObj(start)) return {};
  const health = num(start.health);
  const without = arr(start.without).map((name) => clip(text(name), 80)).filter(Boolean).slice(0, 12);
  return Number.isFinite(health) || without.length ? { heroStart: { ...(Number.isFinite(health) ? { health } : {}), ...(without.length ? { without } : {}) } } : {};
}

/** What its author says of the players' own roads here ({ ownWay: { roads, hands, holds, event, joins } }), or {} (lib/gm/ownWay.js). */
function ownWayView(br) {
  const own = obj(br).ownWay;
  if (!isObj(own)) return {};
  const out = {};
  for (const key of ['roads', 'holds', 'event', 'joins']) if (text(own[key])) out[key] = clip(text(own[key]));
  const hands = arr(own.hands).map((line) => clip(text(line))).filter(Boolean).slice(0, 8);
  if (hands.length) out.hands = hands;
  return Object.keys(out).length ? { ownWay: out } : {};
}

/** No small games in place of a roll in this scene ({ smallGames: 'none' }), or {} (lib/gameplay/smallGames.js). */
const smallGamesView = (br) => (obj(br).smallGames === 'none' ? { smallGames: 'none' } : {});

/** Where a branch tells the players what the whole story is about ({ tellsObjective: { objective, from } }), or {} (lib/gm/campaignObjective.js). */
function objectiveView(br) {
  const m = arr(obj(br).monitors).filter((x) => isObj(x) && x.functionName === 'RevealCampaignObjective').pop();
  if (!m) return {};
  const room = m.sectionTie === true && Number.isInteger(m.maxScenePart) ? sectionsOf(br)[m.maxScenePart] : null;
  return { tellsObjective: { objective: clip(text(arr(m.functionVariables)[0])) || 'the campaign\'s own', from: room ? `section ${m.maxScenePart}` : 'any section' } };
}

function branchView(br, bi, { addr, n, detail, castInfo, nextScene, unlocks }) {
  const secs = sectionsOf(br);
  if (detail === 'summary') {
    return {
      address: addr.branch(n, bi), index: bi, condition: clip(text(br.condition), LIMITS.line) || null, objectiveTitle: clip(text(br.objectiveTitle), LIMITS.line) || null,
      location: clip(text(br.locationName), LIMITS.line) || null, sectionCount: secs.length, ...fightStyleView(br), ...objectiveView(br),
    };
  }
  const outcomes = leadsTo(br.outcomes, nextScene).map((o) => {
    const u = unlocks && unlocks.get(String(o.value).toLowerCase());
    return u && u.length ? { ...o, unlocks: u } : o;
  });
  return {
    address: addr.branch(n, bi),
    index: bi,
    condition: clip(text(br.condition), LIMITS.line) || null,
    objectiveTitle: clip(text(br.objectiveTitle), LIMITS.line) || null,
    objective: clip(text(br.objective)) || null,
    location: clip(text(br.locationName), LIMITS.line) || null,
    ...fightStyleView(br),
    setup: clip(text(obj(br.sceneEntry).narrativeSetup)) || null,
    ...openingView(br),
    ...livePicturesView(br),
    ...heroStartView(br),
    ...ownWayView(br),
    ...smallGamesView(br),
    ...lootView(br),
    ...openView(br),
    ...objectiveView(br),
    ...(n === 1 && typeof br.defaultOpeningMessage === 'string' && br.defaultOpeningMessage ? { opening: clip(br.defaultOpeningMessage) } : {}),
    npcs: castInfo ? castInfo.cast : [],
    introduces: castInfo ? castInfo.branchOnly : [],
    enemies: arr(br.enemies).filter((e) => typeof e === 'string').slice(0, 12).map((e) => clip(e, 80)),
    sections: secs.map((sec, i) => sectionView(sec, i, { addr, n, b: bi, detail, intro: castInfo ? castInfo.sections[i] : [] })),
    exitLine: clip(text(obj(br.sceneExit).outputLine)) || null,
    outcomes,
  };
}

/**
 * Build the flow of one quest. `focus` (a scene number) expands that scene
 * and its neighbours fully and summarises the rest; `detail` forces a level.
 * `levelOf(sceneNumber, wanted)` (optional) may lower a scene's level (budgets).
 */
function questFlow({ chapter, quest, scenes, knownNpcs = [], focus = null, detail = 'full', addr, options = {}, questChecks = true, levelOf: budget = null, markLast = false }) {
  const q = obj(quest);
  const a = addr || serverAddresses(obj(chapter).mapName, q.id);
  const list = arr(scenes).filter(isObj).sort((x, y) => (num(x.sceneNumber) || 0) - (num(y.sceneNumber) || 0));
  // the cast once per quest, shared by the view and the checks
  const cast = analyzeCast(list, knownNpcs);
  const entries = new Map(arr(q.scenes).filter(isObj).map((e) => [num(e.sceneNumber), e]));
  const wanted = (n) => {
    if (focus === null || focus === undefined) return detail;
    return Math.abs(n - focus) <= 1 ? 'full' : 'summary';
  };
  let flowFindings;
  try {
    flowFindings = checkQuestFlow({ quest: questChecks ? q : null, scenes: list, addr: a, knownNpcs, cast, options });
  } catch (e) {
    flowFindings = [{
      code: 'FLOW_CHECK_FAILED', category: 'flow', severity: 'warning', address: a.quest(),
      message: 'The story-flow checks could not run on this quest (its saved data is malformed).', fix: 'Re-save its scenes.',
    }];
  }
  const near = flowFindings.filter((x) => {
    if (focus === null || focus === undefined) return true;
    const sn = sceneOfAddress(x.address);
    return sn === null || Math.abs(sn - focus) <= 1;
  });
  // (a hint is no warning: it stands apart, and counts as nothing)
  const issues = near.filter((x) => x.severity !== 'info');
  const hints = near.filter((x) => x.severity === 'info');
  const sceneViews = list.map((sc, si) => {
    const level = budget ? budget(sc, wanted(sc.sceneNumber)) : wanted(sc.sceneNumber);
    const entry = entries.get(num(sc.sceneNumber));
    const unlocks = new Map(arr(entry && entry.outcomes).filter(isObj).map((o) => [
      String(o.value || '').toLowerCase(),
      arr(o.unlocks).map((u) => (isObj(u) ? u.quest || u.questId : u)).filter((u) => typeof u === 'string' && u),
    ]));
    return {
      address: a.scene(sc.sceneNumber),
      sceneNumber: sc.sceneNumber,
      detail: level,
      // a saved quest's last scene: when it ends, the quest ends (its outcomes lead to no scene); or the last one so far of a
      // quest that is still being written: the story rests after it (quest.moreToCome)
      ...(markLast && si === list.length - 1 ? (q.moreToCome === true ? { lastSoFar: true } : { lastOfQuest: true }) : {}),
      branches: branchesOf(sc).map((br, bi) => branchView(br, bi, {
        addr: a, n: sc.sceneNumber, detail: level, castInfo: cast.branches.get(`${num(sc.sceneNumber)}#${bi}`), nextScene: list[si + 1] || null, unlocks,
      })),
    };
  });
  return {
    view: {
      address: a.quest(),
      id: q.id,
      name: clip(text(q.name), LIMITS.line) || null,
      type: clip(text(q.type), 40) || null,
      description: clip(text(q.description)) || null,
      objective: clip(text(q.questObjective)) || null,
      startContext: clip(text(q.questStartContext)) || null,
      endContext: clip(text(q.questEndContext)) || null,
      ...(text(q.comesNext) ? { comesNext: clip(text(q.comesNext)) } : {}),
      ...(q.moreToCome === true ? { moreToCome: true } : {}),
      sceneCount: list.length,
      scenes: sceneViews,
    },
    issues,
    hints,
    firstSeen: [...cast.firstSeen.entries()].map(([name, w]) => ({
      name, address: w.section === null ? a.branch(w.scene, w.branch) : a.section(w.scene, w.branch, w.section),
    })),
  };
}

function countOf(chapters) {
  const c = { quests: 0, scenes: 0, branches: 0, sections: 0, beats: 0 };
  for (const ch of chapters) {
    for (const q of ch.quests) {
      c.quests += 1;
      for (const s of q.scenes) {
        c.scenes += 1;
        for (const b of s.branches) {
          c.branches += 1;
          for (const sec of b.sections || []) { c.sections += 1; c.beats += sec.beatCount || 0; }
        }
      }
    }
  }
  return c;
}

const sectionCount = (sc) => branchesOf(sc).reduce((n, br) => n + sectionsOf(br).length, 0);

/**
 * @param {object} args
 * @param {object} args.campaign  { name, displayName?, campaignObjective?, campaignPrompt?, description? }
 * @param {object[]} args.chapters chapter docs ({ act, chapter, mapName, chapterObjective, quests[] })
 * @param {object[]} args.scenes   scene docs ({ mapName, questId, sceneNumber, branch[] })
 * @param {object[]} [args.npcs]   NPC records ({ name, occupation? })
 * @param {{ mapName?, questId?, sceneNumber? }} [args.scope]
 * @param {'auto'|'full'} [args.depth] auto: campaign/chapter → branch level; quest → full; scene → it and its neighbours full
 * @param {object} [args.continuity] lib/story/continuity.js: the shared checker runs as the core of the warnings (lib/author/storyChecks.js)
 * @param {object} [args.limits]   overrides of FLOW_LIMITS (tests)
 */
function buildFlowView({ campaign = {}, chapters = [], scenes = [], npcs = [], scope = {}, depth = 'auto', continuity = null, limits = {}, textStyle = null }) {
  // the world's text style sets the beat and opening lengths the checks hold it to (lib/story/textStyle.js): the server
  // passes the one it plays; without it, the campaign's own field, simple when it has none
  const style = textStyle || textStyleOf(campaign);
  const L = { ...FLOW_LIMITS, ...limits };
  const sc0 = obj(scope);
  const kind = sc0.sceneNumber ? 'scene' : sc0.questId ? 'quest' : sc0.mapName ? 'chapter' : 'campaign';
  const records = arr(npcs).filter((x) => isObj(x) && typeof x.name === 'string' && x.name.trim());
  // the NPC name index once per request (every quest reuses it)
  const knownNpcs = castIndex(records.map((x) => x.name));
  const detail = depth === 'full' || kind === 'quest' ? 'full' : 'branches';
  const focus = kind === 'scene' && depth !== 'full' ? Number(sc0.sceneNumber) : null;
  const sceneList = arr(scenes).filter(isObj);
  const chapterList = arr(chapters).filter(isObj)
    .filter((ch) => !sc0.mapName || ch.mapName === sc0.mapName)
    .sort((x, y) => ((num(x.act) || 0) - (num(y.act) || 0)) || ((num(x.chapter) || 0) - (num(y.chapter) || 0)));
  const issues = [];
  const hints = [];
  const firstSeen = new Map();
  const used = { scenes: 0, sections: 0, full: 0, detail: 0 };
  const cut = { quests: [], questCount: 0, scenesSummarised: 0, issues: 0, cast: 0 };
  // display budget: full (beats) → branches (sections) → summary (one line per branch)
  const levelOf = (sc, want) => {
    if (want === 'full' && used.full < L.fullScenes) { used.full += 1; return 'full'; }
    if ((want === 'full' || want === 'branches') && used.detail < L.detailScenes) { used.detail += 1; return 'branches'; }
    if (want !== 'summary') cut.scenesSummarised += 1;
    return 'summary';
  };
  const chapterViews = chapterList.map((ch) => {
    const quests = arr(ch.quests).filter(isObj)
      .filter((q) => !sc0.questId || q.id === sc0.questId)
      .sort((x, y) => (String(x.type || x.id).localeCompare(String(y.type || y.id))) || ((num(x.questOrder) || 0) - (num(y.questOrder) || 0)));
    return {
      address: `chapter:act${ch.act}/ch${ch.chapter}`,
      act: ch.act,
      chapter: ch.chapter,
      mapName: ch.mapName,
      objective: clip(text(ch.chapterObjective)) || null,
      quests: quests.map((q) => {
        const qs = sceneList.filter((s) => s.mapName === ch.mapName && s.questId === q.id);
        const secs = qs.reduce((n, s) => n + sectionCount(s), 0);
        // analysis budget: whole quests only (the first one always)
        if (used.scenes > 0 && (used.scenes + qs.length > L.scenes || used.sections + secs > L.sections)) {
          const address = serverAddresses(ch.mapName, q.id).quest();
          cut.questCount += 1;
          if (cut.quests.length < L.truncatedQuests) cut.quests.push(address);
          return { address, id: q.id, name: clip(text(q.name), LIMITS.line) || null, type: clip(text(q.type), 40) || null, sceneCount: qs.length, scenes: [], notAnalysed: true };
        }
        used.scenes += qs.length;
        used.sections += secs;
        const r = questFlow({ chapter: ch, quest: q, scenes: qs, knownNpcs, focus, detail, options: { continuity, textStyle: style }, levelOf, markLast: true });
        issues.push(...r.issues);
        hints.push(...r.hints);
        for (const f of r.firstSeen) if (!firstSeen.has(f.name)) firstSeen.set(f.name, f.address);
        return r.view;
      }),
    };
  });
  const scopeAddress = kind === 'scene' ? serverAddresses(sc0.mapName, sc0.questId).scene(sc0.sceneNumber)
    : kind === 'quest' ? serverAddresses(sc0.mapName, sc0.questId).quest()
      : kind === 'chapter' && chapterViews[0] ? chapterViews[0].address : 'campaign';
  const byName = new Map(records.map((x) => [x.name, x]));
  // the cast: who appears in this part of the story first, then the other records
  const names = [...new Set([...firstSeen.keys(), ...byName.keys()])];
  cut.cast = Math.max(0, names.length - L.cast);
  const cast = names.slice(0, L.cast).map((name) => {
    const r = byName.get(name) || {};
    const at = firstSeen.get(name);
    return { name, ...(typeof r.occupation === 'string' && r.occupation ? { occupation: clip(r.occupation, 80) } : {}), firstSeen: at ? { address: at } : null, record: byName.has(name) };
  });
  const issueCount = issues.length;
  cut.issues = Math.max(0, issueCount - L.issues);
  const c = obj(campaign);
  const view = {
    storyCraftVersion: STORY_CRAFT_VERSION,
    scope: { kind, address: scopeAddress, depth: depth === 'full' ? 'full' : 'auto' },
    campaign: {
      name: clip(text(c.name), LIMITS.line) || null,
      displayName: clip(text(c.displayName), LIMITS.line) || null,
      objective: clip(text(c.campaignObjective)) || null,
      premise: clip(text(c.campaignPrompt) || text(c.description), LIMITS.premise) || null,
    },
    chapters: chapterViews,
    cast,
    issues: issues.slice(0, L.issues),
    ...(hints.length ? { hints: hints.slice(0, L.issues) } : {}),
    counts: { ...countOf(chapterViews), issues: issueCount },
  };
  if (cut.questCount || cut.scenesSummarised || cut.issues || cut.cast) {
    const parts = [];
    if (cut.questCount) parts.push(`${cut.questCount} quest(s) were not analysed (over ${L.scenes} scenes / ${L.sections} sections per request): ask for each by its quest address`);
    if (cut.scenesSummarised) parts.push(`${cut.scenesSummarised} scene(s) are shown one line per branch (at most ${L.fullScenes} scenes with beats and ${L.detailScenes} more section by section per request): narrow the scope to a chapter, quest or scene to see them in full`);
    if (cut.issues) parts.push(`${cut.issues} more issue(s) not listed (counts.issues has the total)`);
    if (cut.cast) parts.push(`${cut.cast} more cast entr${cut.cast === 1 ? 'y' : 'ies'} not listed`);
    view.truncated = {
      note: `Partial view: ${parts.join('; ')}.`,
      quests: cut.quests,
      questsNotAnalysed: cut.questCount,
      scenesSummarised: cut.scenesSummarised,
      issuesNotListed: cut.issues,
      castNotListed: cut.cast,
    };
  }
  return view;
}

/**
 * Last-resort size guard for a view (the route checks the serialised size):
 * every scene one line per branch, beats and section details dropped.
 */
function summarizeView(view, note) {
  const chapters = arr(view.chapters).map((ch) => ({
    ...ch,
    quests: arr(ch.quests).map((q) => ({
      ...q,
      scenes: arr(q.scenes).map((s) => ({
        address: s.address,
        sceneNumber: s.sceneNumber,
        detail: 'summary',
        branches: arr(s.branches).map((b) => ({
          address: b.address, index: b.index, condition: b.condition || null, objectiveTitle: b.objectiveTitle || null,
          location: b.location || null, sectionCount: Array.isArray(b.sections) ? b.sections.length : (b.sectionCount || 0),
          ...fightStyleView(b),
        })),
      })),
    })),
  }));
  const issues = arr(view.issues).slice(0, 100);
  return {
    ...view,
    chapters,
    issues,
    ...(view.hints ? { hints: arr(view.hints).slice(0, 100) } : {}),
    cast: arr(view.cast).slice(0, 100),
    truncated: { ...obj(view.truncated), note: note || 'Partial view: the full view was too large; every scene is shown one line per branch. Narrow the scope (a chapter, quest or scene address) for details.', summarised: true },
  };
}

/**
 * The flow view of an OUTLINE (scenes not written yet): what `wg plan` and the
 * in-browser builder show the human before anything is saved. Same shape as
 * buildFlowView (scope.kind = "outline"); the outline's own turns are checked
 * against the server default when missing, and a bridge on a last section is
 * flagged (the schema lint does that for saved scenes).
 * @param {object} args
 * @param {object} args.quest   { id?, name?, questObjective?, questStartContext?, questEndContext? }
 * @param {object[]} args.scenes [{ sceneNumber, branches[] }] (author-op field names; sections may carry `beats` instead of content)
 * @param {object} args.addr    address builders quest() / scene(n) / branch(n,b) / section(n,b,s)
 * @param {string[]} [args.npcs] the NPCs the outline declares
 * @param {boolean} [args.questChecks] false when the quest itself is not part of the outline
 * @param {boolean} [args.questStart] false when the outline's first scene is not the quest's first (a batch that appends)
 * @param {object} [args.continuity] lib/story/continuity.js (the core of the checks)
 */
function outlineView({ campaign = {}, quest = {}, scenes = [], npcs = [], addr, questChecks = true, questStart = true, mapName = null, continuity = null, textStyle = null }) {
  const q = { id: 'Q', ...obj(quest) };
  const declaredNpcs = arr(npcs).filter((n) => typeof n === 'string' && n.trim());
  const r = questFlow({
    chapter: { mapName: mapName || 'outline' }, quest: q, scenes, knownNpcs: declaredNpcs, detail: 'full', addr, questChecks,
    options: { lastBridge: true, defaultTurns: STORY_SPEC.defaultTurns, continuity, questStart, textStyle: textStyle || textStyleOf(campaign) },
  });
  const declared = new Set(declaredNpcs);
  const seen = new Map(r.firstSeen.map((f) => [f.name, f.address]));
  const cast = [...new Set([...seen.keys(), ...declared])].map((name) => ({
    name, firstSeen: seen.has(name) ? { address: seen.get(name) } : null, record: declared.has(name),
  }));
  const chapters = [{ address: null, act: null, chapter: null, mapName, objective: null, quests: [r.view] }];
  const c = obj(campaign);
  return {
    storyCraftVersion: STORY_CRAFT_VERSION,
    scope: { kind: 'outline', address: addr.quest(), depth: 'full' },
    campaign: { name: clip(text(c.name), LIMITS.line) || null, displayName: clip(text(c.displayName), LIMITS.line) || null, objective: null, premise: clip(text(c.premise), LIMITS.premise) || null },
    chapters,
    cast,
    issues: r.issues,
    ...(r.hints.length ? { hints: r.hints } : {}),
    counts: { ...countOf(chapters), issues: r.issues.length },
  };
}

module.exports = { buildFlowView, outlineView, questFlow, leadsTo, clip, summarizeView, FLOW_LIMITS };
