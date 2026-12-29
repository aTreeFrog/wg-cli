'use strict';

/**
 * Compact text of a story-flow view (lib/author/flowView.js, vendored as
 * src/snapshots/author/flowView.js): what `wg flow` prints on a terminal and in
 * data.text, and the body of `wg plan`'s review. One line per thing, issues
 * inline under the scene / branch / section they are about, so an agent (or a
 * human) can read the whole progression top to bottom.
 */

const ind = (n) => '  '.repeat(n);

function issueLines(list, depth, { fixes = true } = {}) {
  return (list || []).map((i) => `${ind(depth)}! ${i.code}: ${i.message}${fixes && i.fix ? ` (fix: ${i.fix})` : ''}`);
}

function turnsText(t) {
  return t ? `${t.min}-${t.max} turns` : 'turns: default';
}

/** A section's kind-or-cruel moment (flowView deedView): what is at stake, who sees it, and with full detail both ways. */
function deedLines(d, pad) {
  const who = (d.witnesses || []).length ? ` (witnesses: ${d.witnesses.join(', ')})` : ' (no witnesses: the GM remembers)';
  const L = [`${pad}deed: ${d.setup || '(no setup)'}${who}`];
  if (d.kind) L.push(`${pad}  kind: ${d.kind}`);
  if (d.cruel) L.push(`${pad}  cruel: ${d.cruel}`);
  // its own XP; what it does not say is the game's own (25 and 30)
  const p = d.pays;
  if (p) L.push(`${pad}  XP: ${[...['kind', 'cruel'].filter((k) => p[k] !== undefined).map((k) => `${k} ${p[k]}`), ...(p.best ? [`best ${p.best} (offers "${p.bestItem}")`] : [])].join(', ')}`);
  return L;
}

/** A choice that acts the moment one taps (flowView choiceView): the question, and for each button what it does at once and the words after it. */
function choiceLines(c, pad) {
  const L = [`${pad}choice after beat ${c.after}${c.look === 'buttons' ? ' (two plain buttons)' : ''}: ${c.prompt}`];
  for (const o of c.options || []) {
    L.push(`${pad}  [${o.label}] ${o.line}  →  ${(o.brings || []).join(', ') || 'nothing at once'}`);
    if (o.words) L.push(`${pad}    then: ${o.words}`);
  }
  return L;
}

/** A room where the players have time (flowView stayView): what one can do there, and what takes the story on. */
function stayLines(s, pad) {
  const L = [`${pad}they can stay a while: ${s.turns} replies and nobody pushes${s.nudge ? `, then: ${s.nudge}` : ''}`];
  for (const t of s.things || []) L.push(`${pad}  · ${t.line}${(t.gives || []).length ? `  →  ${t.gives.join(', ')}` : ''}`);
  for (const e of s.ends || []) {
    L.push(`${pad}  on: ${e.line ? `[${e.line}]` : e.means}  →  ${e.then || 'the next room'}${e.told ? `, told in another place: ${e.told}` : ''}`);
    if (e.words) L.push(`${pad}    then: ${e.words}`);
  }
  return L;
}

/** What a won fight rolls by itself, where the author says it (flowView lootView). */
const lootText = (loot) => (loot === 'none' ? 'fights leave nothing by themselves (loot: none)' : 'fights roll gold and a potion (loot: auto)');

/** An open stretch, and an evening with somebody (flowView openView). */
function openLines(b, pad) {
  const L = [];
  if (b.roam && b.roam.order) L.push(`${pad}the rooms follow each other; the place beside them can be looked round in until ${b.roam.then}`);
  else if (b.roam) L.push(`${pad}open rooms, in any order: ${b.roam.rooms.join(', ')} → then ${b.roam.then}${b.roam.bell ? ` (the bell after ${b.roam.bell} different things)` : ''}${b.roam.opens ? ' · opens on the place\'s own screen' : ''}`);
  if (b.evening) L.push(`${pad}an evening with ${b.evening} (saved as date.close: warm or cold)`);
  return L;
}
/** What a room asks, what comes back in it, its counters, its gear (flowView memoryOf). */
function memoryLines(sec, pad) {
  const L = [];
  if (sec.first) L.push(`${pad}begins calm: ${sec.first}${(sec.picks || []).length ? ` [${sec.picks.join(' | ')}]` : ''}`);
  const parts = [
    ...((sec.asks || []).length ? [`asks: ${sec.asks.join(', ')}`] : []),
    ...((sec.echoes || []).length ? [`comes back here: ${sec.echoes.join(', ')}`] : []),
    ...((sec.counters || []).length ? [`counter: ${sec.counters.join(', ')}`] : []),
    ...(sec.equipment ? [sec.equipment === 'taken' ? 'their things are taken' : 'their things are back'] : []),
    ...((sec.lent || []).length ? [`lent: ${sec.lent.join(', ')}`] : []),
  ];
  if (parts.length) L.push(`${pad}${parts.join(' · ')}`);
  // what an answer pays, and the words the player reads with it
  for (const a of sec.asksPay || []) L.push(`${pad}  XP for ${a.key}: ${a.answers.map((x) => `${x.word} ${x.xp}${x.say ? ` "${x.say}"` : ''}${x.own ? ' (only their own idea)' : ''}`).join(', ')}`);
  return L;
}
/** The things to discover in a section's painting (flowView discoverView). */
const discoverTag = (d) => (!d ? '' : d.on === false ? ' · nothing to discover (off)' : ` · ${d.things} to discover${d.on ? '' : ' (not marked)'}`);
const discoverLines = (d, pad) => ((d && d.lines) || []).map((l) => `${pad}${l.name}: ${l.tells || '(no line: a tap asks the Game Master)'}`);

function outcomeText(o, outline = false) {
  // an outline may be part of a quest: no next scene in it is not the quest's end
  if (!o.next && outline) return `${o.value} → (next scene: not in this outline)`;
  if (!o.next) return `${o.value}${o.unlocks && o.unlocks.length ? ` → unlocks ${o.unlocks.join(', ')}` : ' → (quest end)'}`;
  const to = `scene ${o.next.scene} #${o.next.branches.join('/#')}`;
  return `${o.value} → ${to}${o.next.fallback ? ' (no branch takes it: falls back to #0)' : ''}`;
}

/**
 * @param {object} view       a flow view (addresses already in CLI form)
 * @param {object} [o]
 * @param {boolean} [o.addresses=true]  print addresses (false for a human-facing review)
 * @param {boolean} [o.fixes=true]      print the fix of each issue
 * @param {(n: number) => string} [o.sceneLabel]
 */
function renderFlowText(view, o = {}) {
  const showAddr = o.addresses !== false;
  const at = (a) => (showAddr && a ? `  ${a}` : '');
  const byAddr = new Map();
  for (const i of view.issues || []) {
    const k = i.address || '';
    if (!byAddr.has(k)) byAddr.set(k, []);
    byAddr.get(k).push(i);
  }
  const used = new Set();
  const take = (a) => { used.add(a); return byAddr.get(a) || []; };
  const L = [];
  const c = view.campaign || {};
  if (o.title) L.push(o.title);
  else L.push(`STORY FLOW ${view.scope ? view.scope.address : ''}  (story craft v${view.storyCraftVersion})`);
  if (c.displayName || c.name || c.premise) L.push(`campaign: ${c.displayName || c.name || ''}${c.premise ? ` — ${c.premise}` : ''}`);
  if (c.objective) L.push(`campaign objective: ${c.objective}`);
  for (const ch of view.chapters || []) {
    if ((view.chapters || []).length > 1 || (view.scope && ['campaign', 'chapter'].includes(view.scope.kind))) {
      L.push('', `CHAPTER act ${ch.act} / ch ${ch.chapter} (${ch.mapName})${ch.objective ? `: ${ch.objective}` : ''}${at(ch.address)}`);
    }
    for (const q of ch.quests || []) {
      L.push('', `QUEST ${q.id}${q.name ? ` "${q.name}"` : ''}${q.type ? ` [${q.type}]` : ''} · ${q.sceneCount} scene(s)${at(q.address)}`);
      if (q.notAnalysed) { L.push(`${ind(1)}(not analysed in this request: wg flow ${q.address || 'quest:…'})`); continue; }
      if (q.objective) L.push(`${ind(1)}objective: ${q.objective}`);
      if (q.startContext) L.push(`${ind(1)}starts: ${q.startContext}`);
      if (q.endContext) L.push(`${ind(1)}ends: ${q.endContext}`);
      if (q.moreToCome) L.push(`${ind(1)}still being written (moreToCome): after the last scene so far players read "To be continued", and go on once the next one is in`);
      if (q.comesNext) L.push(`${ind(1)}players read at the end: ${q.comesNext}`);
      L.push(...issueLines(take(q.address), 1, o));
      for (const s of q.scenes || []) {
        L.push(`${ind(1)}SCENE ${s.sceneNumber}${s.lastOfQuest ? ' (the quest\'s last: when it ends, the quest ends)' : s.lastSoFar ? ' (the last so far: the story rests after it until the next one is in)' : ''}${s.detail === 'summary' ? ' (summary)' : ''}${at(s.address)}`);
        L.push(...issueLines(take(s.address), 2, o));
        for (const b of s.branches || []) {
          const many = (s.branches || []).length > 1;
          // the author's fight style (branch.fightStyle) only when it is not auto
          const fight = b.fightStyle === 'tactical' ? ' · fight: tactical (plays in the chat: the grid battle mode is off for now)' : b.fightStyle === 'quick' ? ' · fight: quick' : '';
          const head = `${ind(2)}#${b.index}${b.objectiveTitle ? ` "${b.objectiveTitle}"` : ''}${b.location ? ` @ ${b.location}` : ''}${fight}${b.condition ? `  when: ${b.condition}` : many ? '  when: (no condition: the fallback)' : ''}`;
          if (s.detail === 'summary') { L.push(`${head} · ${b.sectionCount} section(s)`); continue; }
          L.push(`${head}${at(b.address)}`);
          if (b.objective) L.push(`${ind(3)}objective: ${b.objective}`);
          if (b.setup) L.push(`${ind(3)}setup: ${b.setup}`);
          if (b.openingFilm) L.push(`${ind(3)}opens with a film: ${b.openingFilm.seconds} s (${b.openingFilm.shapes.join(' and ')})${b.openingFilm.landing === 'awake' ? ', and wakes into the game (landing: awake)' : ''}${b.openingFilm.wordsFrom !== undefined ? `, first words at ${b.openingFilm.wordsFrom} s` : ''}${b.openingFilm.then === 'match' ? ', then a match is struck in the dark: W&G in its smoke, the first words out of it, and a pipe\'s glow brings in the first picture (then: match)' : ''}`);
          if (b.landing) L.push(`${ind(3)}begins: ${b.landing === 'film' ? 'the movie goes on (landing: film)' : 'the lights go down (landing: lights)'}`);
          if (b.arrival) L.push(`${ind(3)}its first picture arrives by a film of its own: ${b.arrival.seconds} s`);
          L.push(...openLines(b, ind(3)));
          if (b.heroStart) L.push(`${ind(3)}the heroes begin${b.heroStart.health === undefined ? '' : ` at ${Math.round(b.heroStart.health * 100)}% health`}${b.heroStart.without ? ` without ${b.heroStart.without.join(', ')}` : ''}`);
          if (b.ownWay) L.push(`${ind(3)}on a road of their own: ${[b.ownWay.joins ? `the story has them again ${b.ownWay.joins === 'scene_end' ? 'with the scene\'s last moment' : `in "${b.ownWay.joins}" at the latest`}` : null, b.ownWay.event ? `what comes: ${b.ownWay.event}` : null, b.ownWay.hands ? `they must have or know: ${b.ownWay.hands.join('; ')}` : null, b.ownWay.holds ? `what holds: ${b.ownWay.holds}` : null, b.ownWay.roads ? `there: ${b.ownWay.roads}` : null].filter(Boolean).join(' · ')}`);
          if (b.smallGames === 'none') L.push(`${ind(3)}no small games here: a roll is simply a roll`);
          if (b.loot) L.push(`${ind(3)}${lootText(b.loot)}`);
          if (b.opening) L.push(`${ind(3)}opening: ${b.opening}`);
          if (b.firstPicture === 'own') L.push(`${ind(3)}first picture: its own`);
          else if (b.firstPicture === 'none') L.push(`${ind(3)}first picture: NONE (${['none', 'fights'].includes(b.livePictures) ? 'and none is painted in play' : 'one is painted in play'}; give it one: firstPicture)`);
          if (b.livePictures === 'none') L.push(`${ind(3)}pictures: only this world's own (livePictures: none)`);
          if (b.livePictures === 'fights') L.push(`${ind(3)}pictures: only this world's own, and in long fights some of the game's (livePictures: fights)`);
          if ((b.openingCard || []).length) L.push(`${ind(3)}first choice: ${b.openingCard.join(' / ')}`);
          for (const a of b.openingAnswers || []) L.push(`${ind(3)}answered at once: "${a.to}"${a.uses ? ` (uses up ${a.uses})` : ''}${a.moments ? ` with ${a.moments.join(', ')}` : ''}`);
          if ((b.npcs || []).length) {
            const intro = new Set([...(b.introduces || []), ...(b.sections || []).flatMap((x) => x.introduces || [])]);
            L.push(`${ind(3)}cast: ${b.npcs.map((n) => (intro.has(n) ? `${n} (new)` : n)).join(', ')}`);
          }
          if (b.tellsObjective) L.push(`${ind(3)}campaign objective discovered (${b.tellsObjective.from}): ${b.tellsObjective.objective}`);
          L.push(...issueLines(take(b.address), 3, o));
          for (const sec of b.sections || []) {
            const beats = `${sec.beatCount} beat${sec.beatCount === 1 ? '' : 's'}${sec.marked === false && sec.beatCount > 1 ? ' (no DM: STOP HERE)' : ''}`;
            L.push(`${ind(3)}[${sec.index}] ${sec.name || '(unnamed)'} · ${sec.pillar || 'no pillar'}${sec.quiet ? ' · quiet' : ''}${sec.loot ? ` · ${lootText(sec.loot)}` : ''}${sec.deed ? ' · deed' : ''}${sec.choice ? ' · choice' : ''}${sec.stay ? ' · stay' : ''}${discoverTag(sec.discover)} · ${turnsText(sec.turns)} · ${beats}${at(sec.address)}`);
            if (sec.entry) L.push(`${ind(4)}entry: ${sec.entry}`);
            if (sec.deed) L.push(...deedLines(sec.deed, ind(4)));
            if (sec.choice) L.push(...choiceLines(sec.choice, ind(4)));
            if (sec.stay) L.push(...stayLines(sec.stay, ind(4)));
            L.push(...memoryLines(sec, ind(4)));
            L.push(...discoverLines(sec.discover, `${ind(4)}discover · `));
            for (const [i, line] of (sec.beats || []).entries()) L.push(`${ind(4)}${i + 1}. ${line}`);
            if (sec.exit) L.push(`${ind(4)}exit: ${sec.exit}`);
            if (sec.bridge) L.push(`${ind(4)}bridge: ${sec.bridge}`);
            if ((sec.introduces || []).length) L.push(`${ind(4)}introduces: ${sec.introduces.join(', ')}`);
            L.push(...issueLines(take(sec.address), 4, o));
          }
          if (b.exitLine) L.push(`${ind(3)}scene exit: ${b.exitLine}`);
          if ((b.outcomes || []).length) L.push(`${ind(3)}outcomes: ${b.outcomes.map((x) => outcomeText(x, !!view.scope && view.scope.kind === 'outline')).join(' · ')}`);
        }
      }
    }
  }
  const cast = view.cast || [];
  if (cast.length) {
    L.push('', 'CAST');
    for (const n of cast) {
      const where = n.firstSeen ? `first seen ${showAddr ? n.firstSeen.address : 'in the story'}` : 'never appears in this part of the story';
      L.push(`${ind(1)}${n.name}${n.occupation ? ` (${n.occupation})` : ''}: ${where}${n.record === false ? ' · no NPC record yet' : ''}`);
    }
  }
  const rest = (view.issues || []).filter((i) => !used.has(i.address || ''));
  if (rest.length) L.push('', 'OTHER', ...issueLines(rest, 1, o));
  if (view.truncated && view.truncated.note) L.push('', `PARTIAL VIEW: ${view.truncated.note}`);
  const k = view.counts || {};
  L.push('', `${k.quests || 0} quest(s) · ${k.scenes || 0} scene(s) · ${k.branches || 0} branch(es) · ${k.sections || 0} section(s) · ${k.beats || 0} beat(s) · ${(view.issues || []).length} story-flow warning(s)`);
  return L.join('\n');
}

module.exports = { renderFlowText };
