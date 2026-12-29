'use strict';

/**
 * Outlines for `wg plan`: what an agent proposes to the human BEFORE writing
 * anything. Three inputs, one normalised shape (the author-op field names, so
 * the vendored story checks and flow view run on it unchanged):
 *
 *   - a markdown outline (outline.md): # quest, ## scene, ### branch, #### section,
 *     "Key: value" lines and "- beat" bullets (see OUTLINE_MARKDOWN_HELP);
 *   - a JSON outline: { quest, npcs, scenes: [{ branches: [{ …, sections: [{ name, pillar, entry, beats, exit, bridge, turns }] }] }] }
 *     (short keys or the real field names);
 *   - a `wg apply` batch: its scene.insert / quest.upsert / npc.upsert ops.
 *
 * Normalised: { format, premise, quest, questAddress, npcs: [names], scenes: [{ sceneNumber, title, branches: [branch] }], notes: [] }
 */

const PILLARS = ['combat', 'exploration', 'social', 'intrigue', 'infiltration', 'survival', 'puzzle', 'trap', 'adventure', 'ambush'];

const OUTLINE_MARKDOWN_HELP = `# <Quest name>
Address: quest:<camp>/act1_ch1/Main-1     (optional: gives real addresses)
Objective: … · Start: … · End: … · Premise: … · NPCs: Name, Name

## Scene 1: <title>                       (say which scene is the quest's last: when it ends, the quest ends)
### Branch: <title>                       (optional when a scene has one branch)
Condition: <outcome of the previous scene> · Objective: … · Location: … · Setup: … · Opening: <two sentences, no question>
Outcomes: value: meaning; value: meaning  · Exit line: … · NPCs: everyone who appears
Enemies: every foe type the party fights here, each an enemy record (a fight with none never starts battle mode)

#### Section 1: <name> [pillar] (turns 4-6)
Intent: what it must land, who is involved, what they want · Entry: …
- beat 1: what changes, one detail, an NPC's short line (one short message; from section 2 on it opens with the way in)
- beat 2
- beat 3
GM: what a thing the beats name reveals or costs (one GM: line per note)
Exit: … · Bridge: how it ended, as a fact (players never read it)
#### Section 2: <name> [social] [quiet] (turns 4-6)   ([quiet]: the scene's breather after a tense section: no threat, its exit is the players moving on)
#### Section 3: <name> [social] (turns 4-6)   (a kind-or-cruel moment, about every other scene: one per branch of that scene, never on a quiet section; wg explain deeds)
Deed: who or what is at the party's mercy, and why it is a real choice · Kind: what kindness looks like, what follows · Cruel: what cruelty looks like, what follows · Witnesses: NPCs on stage who will remember`;

const str = (v) => (typeof v === 'string' ? v.trim() : v === undefined || v === null ? '' : String(v).trim());

function parseTurns(v) {
  if (!v) return undefined;
  if (typeof v === 'object' && Number.isFinite(Number(v.min))) return { min: Number(v.min), max: Number(v.max === undefined ? v.min : v.max) };
  const m = /(\d+)\s*(?:-|–|to)\s*(\d+)/.exec(String(v));
  if (m) return { min: Number(m[1]), max: Number(m[2]) };
  const one = /(\d+)/.exec(String(v));
  return one ? { min: Number(one[1]), max: Number(one[1]) } : undefined;
}

function parseOutcome(o) {
  if (o && typeof o === 'object') return { value: str(o.value), ...(str(o.meaning) ? { meaning: str(o.meaning) } : {}) };
  const s = str(o);
  const m = /^([^:—–]+?)\s*(?::|—|–| - )\s*(.+)$/.exec(s);
  return m ? { value: m[1].trim(), meaning: m[2].trim() } : { value: s };
}

function nameList(v) {
  if (Array.isArray(v)) return v.map((x) => (x && typeof x === 'object' ? str(x.name) : str(x))).filter(Boolean);
  return str(v).split(/[,;]/).map((x) => x.trim()).filter(Boolean);
}

const DEED_FLAT = ['deedSetup', 'deedKind', 'deedCruel', 'deedWitnesses', 'deedRememberKind', 'deedRememberCruel'];

/**
 * A section's kind-or-cruel moment (section.deed): the object as it is written (JSON outline or batch; its witnesses
 * may be a "A, B" string in an outline), or the flat "Deed: / Kind: / Cruel: / Witnesses:" keys of a markdown outline
 * nested into it. undefined when there is none; null (taken off) stays null. Syntax only.
 */
function normDeed(x) {
  if (x.deed === null) return null;
  const d = x.deed && typeof x.deed === 'object' && !Array.isArray(x.deed) ? x.deed : { setup: x.deed };
  const setup = str(d.setup !== undefined ? d.setup : x.deedSetup);
  const kind = str(d.kind !== undefined ? d.kind : x.deedKind);
  const cruel = str(d.cruel !== undefined ? d.cruel : x.deedCruel);
  const witnesses = nameList(d.witnesses !== undefined ? d.witnesses : x.deedWitnesses || []);
  const remember = d.remember && typeof d.remember === 'object' ? d.remember : { kind: x.deedRememberKind, cruel: x.deedRememberCruel };
  const rem = Object.fromEntries(['kind', 'cruel'].map((k) => [k, str(remember[k])]).filter(([, v]) => v));
  if (!setup && !kind && !cruel && !witnesses.length && !Object.keys(rem).length) return undefined;
  const more = Object.fromEntries(['even', 'xp', 'best'].filter((k) => d[k] !== undefined).map((k) => [k, d[k]]));
  return { setup, kind, cruel, ...(witnesses.length ? { witnesses } : {}), ...(Object.keys(rem).length ? { remember: rem } : {}), ...more };
}

/** Outline shorthand -> author-op field names. Fields already in the full shape are kept as they are. */
function normSection(s) {
  const x = s || {};
  const out = {
    ...x,
    sectionName: str(x.sectionName || x.name || x.title) || undefined,
    pillar: str(x.pillar).toLowerCase() || undefined,
    sectionIntent: str(x.sectionIntent || x.intent) || undefined,
    entryCondition: str(x.entryCondition || x.entry) || undefined,
    exitCondition: str(x.exitCondition || x.exit) || undefined,
    // "Bridge: null" in a markdown outline is the null the last section takes, not a bridge that reads "null"
    completionNarrative: x.completionNarrative !== undefined ? x.completionNarrative : (/^null$/i.test(str(x.bridge || x.completion)) ? null : str(x.bridge || x.completion) || null),
    estimatedTurns: parseTurns(x.estimatedTurns || x.turns),
    dmInstructions: Array.isArray(x.dmInstructions) ? x.dmInstructions : x.gm ? [].concat(x.gm) : [],
    npcs: nameList(x.npcs || []),
  };
  if (Array.isArray(x.content) && x.content.length) out.content = x.content;
  else out.beats = (Array.isArray(x.beats) ? x.beats : []).map(str).filter(Boolean);
  const deed = normDeed(x);
  for (const k of DEED_FLAT) delete out[k];
  if (deed !== undefined) out.deed = deed;
  else delete out.deed;
  return out;
}

function normBranch(b) {
  const x = b || {};
  return {
    ...x,
    condition: str(x.condition) || undefined,
    objectiveTitle: str(x.objectiveTitle || x.title) || undefined,
    objective: str(x.objective) || undefined,
    locationName: str(x.locationName || x.location) || undefined,
    sceneEntry: { ...(x.sceneEntry || {}), narrativeSetup: str((x.sceneEntry && x.sceneEntry.narrativeSetup) || x.setup) || undefined },
    sceneExit: { ...(x.sceneExit || {}), outputLine: str((x.sceneExit && x.sceneExit.outputLine) || x.exitLine || x.sceneExitLine) || undefined },
    defaultOpeningMessage: str(x.defaultOpeningMessage || x.opening) || undefined,
    outcomes: (Array.isArray(x.outcomes) ? x.outcomes : x.outcomes ? String(x.outcomes).split(';') : []).map(parseOutcome).filter((o) => o.value),
    majorNPCs: nameList(x.majorNPCs || x.npcs || []),
    // "Enemies: A, B" in a markdown outline is a string: read it as a list like the NPCs
    enemies: nameList(x.enemies || []),
    // "Fight: Tactical" in a markdown outline: branch.fightStyle, an exact enum (auto | tactical | quick) whatever its case
    ...(x.fightStyle !== undefined ? { fightStyle: typeof x.fightStyle === 'string' ? x.fightStyle.trim().toLowerCase() : x.fightStyle } : {}),
    sections: (Array.isArray(x.sections) ? x.sections : []).map(normSection),
  };
}

function normQuest(q = {}) {
  return {
    id: str(q.id || q.questId) || 'Q',
    name: str(q.name) || undefined,
    type: str(q.type) || undefined,
    description: str(q.description) || undefined,
    questObjective: str(q.questObjective || q.objective) || undefined,
    questStartContext: str(q.questStartContext || q.startContext || q.start) || undefined,
    questEndContext: str(q.questEndContext || q.endContext || q.end) || undefined,
  };
}

// ---------------------------------------------------------------------------
// JSON outline / apply batch
// ---------------------------------------------------------------------------

function fromJson(doc) {
  if (doc && Array.isArray(doc.ops)) return fromOps(doc);
  const d = Array.isArray(doc) ? { scenes: doc } : (doc || {});
  let scenes = d.scenes;
  if (!scenes && (d.branches || d.sections)) scenes = [d];
  const out = {
    format: 'outline',
    premise: str(d.premise) || undefined,
    quest: normQuest(d.quest || {}),
    questAddress: str((d.quest && d.quest.address) || d.address) || undefined,
    campaign: str(d.campaign) || undefined,
    npcs: nameList(d.npcs || []),
    scenes: (scenes || []).map((s, i) => {
      const branches = Array.isArray(s.branches) ? s.branches : Array.isArray(s.branch) ? s.branch : [s];
      return { sceneNumber: Number(s.sceneNumber || s.scene) || i + 1, title: str(s.title || s.name) || undefined, branches: branches.map(normBranch) };
    }),
    notes: [],
  };
  return out;
}

function fromOps(doc) {
  const out = { format: 'ops', premise: undefined, quest: normQuest({}), questAddress: undefined, campaign: str(doc.campaign) || undefined, npcs: [], scenes: [], notes: [] };
  let n = 0;
  for (const [i, op] of doc.ops.entries()) {
    if (!op || typeof op !== 'object') continue;
    if (op.op === 'quest.upsert') {
      out.quest = { ...out.quest, ...Object.fromEntries(Object.entries(normQuest({ ...(op.data || {}), id: (op.target && op.target.questId) || undefined })).filter(([, v]) => v !== undefined && v !== 'Q')) };
      if (op.address) out.questAddress = op.address;
    } else if (op.op === 'npc.upsert') {
      const name = (op.target && op.target.name) || (/^npc:(?:[^/]+\/)?(.+)$/.exec(String(op.address || '')) || [])[1];
      if (name) out.npcs.push(decodeURIComponent(name));
    } else if (op.op === 'scene.insert') {
      const t = op.target || {};
      const m = /^scene:(?:[^/]+\/)?[^/]+\/[^/]+\/(\d+)$/.exec(String(op.address || ''));
      const num = m ? Number(m[1]) : t.afterScene !== undefined ? Number(t.afterScene) + 1 : (n += 1);
      if (!out.questAddress && op.address) out.questAddress = String(op.address).replace(/^scene:/, 'quest:').replace(/\/\d+$/, '');
      const branches = Array.isArray(op.data && op.data.branches) ? op.data.branches : [];
      out.scenes.push({ sceneNumber: num, title: undefined, branches: branches.map(normBranch), opIndex: i });
    }
  }
  out.scenes.sort((a, b) => a.sceneNumber - b.sceneNumber);
  if (!out.scenes.length) out.notes.push('The batch has no scene.insert op: nothing to review (wg plan reviews the scenes a batch writes).');
  return out;
}

// ---------------------------------------------------------------------------
// markdown outline
// ---------------------------------------------------------------------------

const QUEST_KEYS = { address: 'address', quest: 'address', objective: 'objective', 'quest objective': 'objective', start: 'start', 'start context': 'start', end: 'end', 'end context': 'end', premise: 'premise', npcs: 'npcs', cast: 'npcs', name: 'name', id: 'id', type: 'type', description: 'description' };
const BRANCH_KEYS = { condition: 'condition', when: 'condition', objective: 'objective', title: 'title', 'objective title': 'title', location: 'location', setup: 'setup', 'narrative setup': 'setup', opening: 'opening', outcomes: 'outcomes', 'exit line': 'exitLine', 'scene exit': 'exitLine', exit: 'exitLine', npcs: 'npcs', cast: 'npcs', enemies: 'enemies', fight: 'fightStyle', 'fight style': 'fightStyle' };
const SECTION_KEYS = { name: 'name', pillar: 'pillar', intent: 'intent', purpose: 'intent', entry: 'entry', 'entry condition': 'entry', exit: 'exit', 'exit condition': 'exit', bridge: 'bridge', completion: 'bridge', 'completion narrative': 'bridge', turns: 'turns', 'estimated turns': 'turns', beats: 'beats', npcs: 'npcs', gm: 'gm', 'dm instructions': 'gm', secret: 'gm',
  // n87 a kind-or-cruel moment: "Deed: … · Kind: … · Cruel: … · Witnesses: A, B" (normDeed nests them into section.deed)
  deed: 'deedSetup', 'deed setup': 'deedSetup', kind: 'deedKind', cruel: 'deedCruel', witnesses: 'deedWitnesses', 'remember kind': 'deedRememberKind', 'remember cruel': 'deedRememberCruel' };

function headingKind(level, text) {
  if (/^(quest)\b/i.test(text)) return 'quest';
  if (/^scene\b/i.test(text)) return 'scene';
  if (/^branch\b/i.test(text)) return 'branch';
  if (/^(section|beat group)\b/i.test(text)) return 'section';
  return ['quest', 'quest', 'scene', 'branch', 'section'][Math.min(level, 4)] || 'section';
}

const KEY_VALUE = /^\s*\*{0,2}([A-Za-z][A-Za-z ]{0,24}?)\*{0,2}\s*:\s*(.*)$/;

/** Is this key one the current heading level takes ("Exit line:" also goes to the branch from inside a section)? */
function knownKey(keyName, table, inSection) {
  return !!(table[keyName] || (inSection && BRANCH_KEYS[keyName] === 'exitLine' && keyName !== 'exit'));
}

/**
 * The "Key: value" pairs of one outline line, or null when it is not one. The template puts several on one
 * line, separated by " · " ("Intent: … · Entry: …", "Exit: … · Bridge: …"): a part starts a new pair only
 * when it opens with a key this level takes, so a " · " inside a value stays part of that value. Syntax only.
 * @returns {{ keyName: string, value: string }[] | null}
 */
function keyValuePairs(line, table, inSection) {
  const first = KEY_VALUE.exec(line);
  if (!first || !knownKey(first[1].toLowerCase().trim(), table, inSection)) return null;
  const pairs = [];
  for (const part of line.split(/\s+·\s+/)) {
    const kv = KEY_VALUE.exec(part);
    const keyName = kv ? kv[1].toLowerCase().trim() : null;
    if (kv && knownKey(keyName, table, inSection)) pairs.push({ keyName, value: kv[2].trim() });
    else pairs[pairs.length - 1].value = `${pairs[pairs.length - 1].value} · ${part.trim()}`.trim();
  }
  return pairs;
}

function stripLabel(text, word) {
  return text.replace(new RegExp(`^${word}\\s*(#?\\d+)?\\s*[:.\\-—–]?\\s*`, 'i'), '').trim();
}

function fromMarkdown(text) {
  const notes = [];
  const quest = {};
  const scenes = [];
  let scene = null;
  let branch = null;
  let section = null;
  let list = null; // the array bullets go to
  let lastSet = null; // (value) => void, for continuation lines

  const newBranch = (title) => {
    if (!scene) { scene = { sceneNumber: scenes.length + 1, title: undefined, branches: [] }; scenes.push(scene); }
    branch = { title: title || undefined, sections: [], outcomes: [] };
    scene.branches.push(branch);
    section = null;
    list = null;
    return branch;
  };

  text.replace(/\r\n/g, '\n').split('\n').forEach((raw, ln) => {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) { lastSet = null; return; }
    const h = /^(#{1,6})\s+(.*)$/.exec(line.trim());
    if (h) {
      const level = h[1].length;
      const body = h[2].replace(/\*\*/g, '').trim();
      const kind = headingKind(level, body);
      lastSet = null;
      list = null;
      if (kind === 'quest') {
        quest.name = stripLabel(body, 'quest') || quest.name;
      } else if (kind === 'scene') {
        const m = /^scene\s*#?(\d+)/i.exec(body);
        scene = { sceneNumber: m ? Number(m[1]) : scenes.length + 1, title: stripLabel(body, 'scene') || undefined, branches: [] };
        scenes.push(scene);
        branch = null; section = null;
      } else if (kind === 'branch') {
        newBranch(stripLabel(body, 'branch') || undefined);
      } else {
        if (!branch) newBranch();
        let name = stripLabel(body, 'section');
        // [pillar] and [quiet] tags, in any order: the first known pillar is the pillar
        const tags = [...name.matchAll(/\[([a-z]+)\]/gi)].map((m) => m[1].toLowerCase());
        const turns = /\((?:turns?\s*)?(\d+\s*(?:-|–|to)\s*\d+)(?:\s*turns?)?\)/i.exec(name);
        name = name.replace(/\[[^\]]*\]/g, '').replace(/\([^)]*\)/g, '').replace(/\s*[·|]\s*$/, '').trim();
        section = { name, beats: [], pillar: tags.find((t) => PILLARS.includes(t)), turns: turns ? turns[1] : undefined, ...(tags.includes('quiet') ? { quiet: true } : {}) };
        branch.sections.push(section);
        list = section.beats;
      }
      return;
    }
    const bullet = /^\s*(?:[-*+•]|\d+[.)])\s+(.*)$/.exec(line);
    if (bullet) {
      const item = bullet[1].trim();
      if (list) {
        list.push(item);
        const idx = list.length - 1;
        const target = list;
        lastSet = (more) => { target[idx] = `${target[idx]} ${more}`; };
      } else {
        notes.push(`line ${ln + 1}: a bullet outside a section (beats go under a #### section heading)`);
      }
      return;
    }
    const table = section ? SECTION_KEYS : branch ? BRANCH_KEYS : scene ? BRANCH_KEYS : QUEST_KEYS;
    const pairs = keyValuePairs(line, table, !!section);
    if (pairs) {
      for (const { keyName, value } of pairs) {
        let field = table[keyName];
        let obj;
        if (section && !field) { obj = branch; field = 'exitLine'; } // "Exit line:" after sections belongs to the branch
        else if (section) obj = section;
        else if (branch || scene) obj = branch || newBranch();
        else obj = quest;
        if (field === 'beats' || field === 'outcomes') {
          obj[field] = obj[field] || [];
          if (value) obj[field].push(...(field === 'outcomes' ? value.split(';') : [value]).map((v) => v.trim()).filter(Boolean));
          list = obj[field];
          lastSet = null;
        } else if (field === 'gm') {
          obj.gm = [...(obj.gm || []), value];
          const idx = obj.gm.length - 1;
          lastSet = (more) => { obj.gm[idx] = `${obj.gm[idx]} ${more}`; };
        } else {
          obj[field] = value;
          lastSet = (more) => { obj[field] = `${obj[field]} ${more}`.trim(); };
        }
      }
      return;
    }
    if (lastSet) { lastSet(line.trim()); return; }
    if (section) {
      section.beats.push(line.trim());
      const idx = section.beats.length - 1;
      lastSet = (more) => { section.beats[idx] = `${section.beats[idx]} ${more}`; };
      return;
    }
    notes.push(`line ${ln + 1}: ignored ("${line.trim().slice(0, 50)}")`);
  });

  return {
    format: 'markdown',
    premise: str(quest.premise) || undefined,
    quest: normQuest(quest),
    questAddress: str(quest.address) || undefined,
    campaign: undefined,
    npcs: nameList(quest.npcs || []),
    scenes: scenes.map((s) => ({ sceneNumber: s.sceneNumber, title: s.title, branches: s.branches.map(normBranch) })),
    notes,
  };
}

/**
 * Parse an outline file's text.
 * @param {string} text
 * @param {{ name?: string }} [o] file name (decides markdown vs JSON when ambiguous)
 */
function parseOutline(text, { name = '' } = {}) {
  const t = String(text || '');
  const looksJson = /^\s*[[{]/.test(t);
  if (looksJson || /\.json$/i.test(name)) {
    let doc;
    try { doc = JSON.parse(t); } catch (e) { const err = new Error(`not valid JSON (${e.message})`); err.code = 'BAD_OUTLINE'; throw err; }
    return fromJson(doc);
  }
  return fromMarkdown(t);
}

module.exports = { parseOutline, fromJson, fromMarkdown, fromOps, normBranch, normSection, parseTurns, OUTLINE_MARKDOWN_HELP };
