// GENERATED from lib/author/storyChecks.js by packages/wg-cli/scripts/snapshots.js: do not edit here.
// Edit lib/author/storyChecks.js, then run: node packages/wg-cli/scripts/snapshots.js --write
/**
 * lib/author/storyChecks.js
 *
 * Story-FLOW lint for a quest: does the story progress and hand off the way
 * the GM plays it (lib/author/storyCraft.js)? Pure and synchronous; works on
 * plain scene documents (the DB shape: scene.branch[]) or outlines (the
 * author-op shape: scene.branches[]), so the server (`wg validate`), the CLI
 * (`wg plan`, `wg apply` pre-checks) and the in-browser builder all run the
 * same checks. Every finding has an address and a fix, and is a warning
 * (severity "warning") except an empty section/branch from the continuity core
 * (severity "error"); callers decide whether to escalate (`--strict`). A hint
 * (severity "info": what is said of completionNarrative) is no warning: callers
 * show it apart, and never count or escalate it.
 *
 * DEFENSIVE: saved data and agent batches can be malformed (a string where a
 * list belongs, null entries, content as an object). Nothing here throws on
 * that: non-lists count as empty, null branches / sections as empty objects
 * (so the core reports them as empty), non-strings as missing text.
 *
 * BOUNDED: cast tracking (analyzeCast) tokenises each section once and only
 * considers the NPC names whose words occur in the quest (castIndex, built once
 * per request), at most CAST_LIMITS.names per quest (FLOW_CAST_TRUNCATED says
 * when more were mentioned). Compute the cast once per quest and pass it to
 * checkQuestFlow ({ cast }) when the caller needs it too (flowView does).
 *
 * FIXES: every finding but a hint carries `fix` (text for the CLI: "wg set <section> …")
 * and `fixSpec` (surface-neutral: { address, kind, field, value?, instruction,
 * op? }); formatFix(finding, { surface: 'cli' | 'agent', address }) renders it
 * for a surface (the CLI with real addresses, the in-browser agent as ops).
 *
 * EXACT FACTS ONLY: counts, ranges, blanks and exact names. Whether a section picks up from
 * the last, an objective lands or a story works reads meaning, so it is the AI story review's
 * (lib/story/aiReview.js, `wg review`): nothing here matches words to guess it.
 *
 * THE CORE: pass lib/story/structureChecks.js as options.continuity and its rules run as
 * the core (codes FLOW_<its code>, e.g. FLOW_BEAT_COUNT, FLOW_TURNS_INCONSISTENT;
 * rule = its code, source = "lib/story/structureChecks"), and only the checks below that it
 * does not cover are added. It is injected, not required, so this file stays self-contained
 * (the CLI vendors lib/story/structureChecks too and passes its copy).
 * Without it, the checks below run alone (marked * = replaced by the core).
 * Beats are counted by THE count (lib/story/sectionSpec.js) either way.
 *
 * Checks (codes are stable):
 *   FLOW_SECTION_COUNT        a branch has fewer than 3 or more than 5 sections
 *   FLOW_PILLAR_REPEAT        3+ sections in a row share a pillar
 *   FLOW_BEAT_COUNT *         a section has fewer than 2 or more than 5 beats
 *   FLOW_BEATS_UNMARKED *     beats are not separated by "DM: STOP HERE"
 *   FLOW_TEXT_AFTER_MARKER    a beat has text after its "DM: STOP HERE" (a closing question, by position only)
 *   FLOW_BEAT_TOO_LONG        a beat is longer than the builder's over-the-limit mark for the world's text style
 *                             (lib/story/beatCraft.js: simple 220, rich 280; options.textStyle, simple when absent)
 *   FLOW_INTENT_MISSING       a written section has no sectionIntent (the GM reads "Intent: N/A")
 *   FLOW_DM_NOTES_FEW         a written section has fewer than 4 dmInstructions of its own
 *   FLOW_LINES_READY          a section's notes write more than READY_LINES suggested replies ahead (suggestedResponseOne = …)
 *   FLOW_OPENING_LONG         defaultOpeningMessage is over the builder's opening limit for its scene
 *   FLOW_SUGGESTIONS_MISSING  a written branch has an opening but no defaultOpeningSuggestions
 *   FLOW_NPCS_UNLISTED        NPCs appear in a written branch whose majorNPCs is empty
 *   FLOW_OUTCOME_UNROUTED     an outcome no branch of the next scene takes (the game falls back to branch 0)
 *   FLOW_QUEST_SCENES_MISSING the quest plans more scenes than it has (it ends after its last one). Not while its author says that
 *                             more is to come (quest.moreToCome): the story rests after the last one it has
 *   FLOW_QUEST_STILL_OPEN     every scene the quest plans is there, and it still says that more is to come: nobody finishes it
 *   FLOW_QUEST_REST_LINE      more is to come, and no comesNext says what: players read "To be continued" alone
 *   FLOW_TURNS_RUSHED *       estimatedTurns.min < beats + 1 (the section can end before its beats play)
 *   FLOW_TURNS_DRAG *         estimatedTurns.min > 2 × beats (players idle after the last beat)
 *   FLOW_CONDITION_MISSING *  no entryCondition / exitCondition
 *   FLOW_BRIDGE_MISSING *     (hint) no completionNarrative on a section that is not the last
 *   FLOW_BRIDGE_LONG          (hint) completionNarrative is more than 2 sentences
 *   FLOW_LAST_BRIDGE *        the last section has a bridge (options.lastBridge; the schema lint covers it on the server)
 *   FLOW_HANDOFF_MISSING      a scene has no exit line / the next scene has no narrativeSetup
 *   FLOW_NPC_CHURN            a new NPC in every section, or a new cast that reuses nobody
 *   FLOW_QUEST_OBJECTIVE_MISSING  the quest has no questObjective to build toward
 *   FLOW_CAST_TRUNCATED       more NPC names are mentioned than cast tracking considers
 *   FLOW_NO_DEED              a quest of 2+ scenes has fewer kind-or-cruel moments than deedCountFor(scenes), or a
 *                             branch of a scene that carries one has none (players walk only one branch)
 *   FLOW_DEED_CROWDED         more than one deed in a branch
 *   FLOW_DEED_WITNESS_OFFSTAGE a deed's witness is not in that branch's majorNPCs (exact names)
 *   FLOW_DEED_QUIET           a deed on a quiet section (a breather has no one at the party's mercy)
 *   FLOW_DEED_UNPLAYABLE      a deed the game cannot play: a setup, kind or cruel line (or a remember line, a witness
 *                             name) that play drops (../sense/senseHookShape playableDeedText / playableDeedName);
 *                             such a deed counts as none
 *   FLOW_DEED_ITEM_REWARD     a section with a deed also gives items through completionRewards: the game gives them
 *                             when the section completes, whatever the players chose (exact: type "item" rewards)
 *   (the deed checks: options.deeds === false or WG_FEATURE_BUILDERDEEDS=0 turns them off)
 *
 * SELF-CONTAINED except for ./storyCraft, ../story/sectionSpec and ../sense/senseHookShape (packages/wg-cli vendors them).
 */

'use strict';

const { STORY_SPEC, storySpecFor, splitBeats, expectedTurns, isServerNoteLine } = require('./storyCraft');
const { countStopMarkers } = require('../story/sectionSpec');
const { playableDeedText, playableDeedName, DEED_NAME_MAX } = require('../sense/senseHookShape');

/** Work caps of cast tracking (per quest). */
// So many suggested replies a section's notes may write ahead (three pairs): a real fork needs its own words, the rest is the GM's
const READY_LINES = 6;
const CAST_LIMITS = Object.freeze({ names: 150, nameLength: 120 });

// ---------------------------------------------------------------------------
// addresses (the same strings as lib/author/ops.js `address`)
// ---------------------------------------------------------------------------

function serverAddresses(mapName, questId) {
  // (junk saved data: an object in a template can throw)
  const at = (n) => (typeof n === 'number' || typeof n === 'string' ? n : '?');
  return {
    quest: () => `quest:${mapName}/${at(questId)}`,
    scene: (n) => `scene:${mapName}/${at(questId)}/${at(n)}`,
    branch: (n, b) => `branch:${mapName}/${at(questId)}/${at(n)}/${b}`,
    section: (n, b, s) => `section:${mapName}/${at(questId)}/${at(n)}/${b}/${s}`,
  };
}

// ---------------------------------------------------------------------------
// defensive accessors: malformed data never throws
// ---------------------------------------------------------------------------

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const arr = (v) => (Array.isArray(v) ? v : []);
const obj = (v) => (isObj(v) ? v : {});
const str = (v) => (typeof v === 'string' ? v.trim() : '');
const texts = (v) => arr(v).filter((x) => typeof x === 'string');
/** A saved number (NaN when it is neither a number nor text: Number() of an object can throw). */
const num = (v) => (typeof v === 'number' || typeof v === 'string' ? Number(v) : NaN);

/** A scene's branches (outline `branches[]` or DB `branch[]`); a null / non-object entry is an empty branch. */
const branchesOf = (scene) => {
  const s = obj(scene);
  return (Array.isArray(s.branches) ? s.branches : arr(s.branch)).map(obj);
};
/** A branch's sections; a null / non-object entry is an empty section. */
const sectionsOf = (branch) => arr(obj(branch).sections).map(obj);
/** The names a branch declares (majorNPCs, or an outline's npcs). */
const declaredNames = (br) => texts(Array.isArray(br.majorNPCs) ? br.majorNPCs : br.npcs).map((n) => n.trim()).filter(Boolean);

// ---------------------------------------------------------------------------
// text helpers
// ---------------------------------------------------------------------------

/** "Mrs. Crumb" is not the end of a sentence (a beginner's agent was warned about its bridge, 2026-12-22). */
const SHORT_TITLES = /\b(Mr|Mrs|Ms|Dr|St|Prof|Capt|Sgt|Lt|Jr|Sr)\./g;

function sentences(text) {
  return String(typeof text === 'string' ? text : '').replace(SHORT_TITLES, '$1').split(/[.!?]+["'”’)\]]*(?:\s+|$)/).map((s) => s.trim()).filter(Boolean).length;
}

/** Outline beats (one string each) are written as content: each ends at a beat marker (added when missing). */
function withMarker(beat) {
  return countStopMarkers(beat) > 0 ? beat : `${beat} ${STORY_SPEC.beatMarker}`;
}

const isOutlineSection = (sec) => Array.isArray(sec.beats) && !(Array.isArray(sec.content) && sec.content.length);

/**
 * Beats of a section, by THE count (lib/story/sectionSpec.js): content split
 * the way the game plays it, or an outline's `beats` (one string each, read
 * as marked content exactly like the core reads them).
 */
function beatsOf(section) {
  const sec = obj(section);
  if (!isOutlineSection(sec)) return { ...splitBeats(sec.content), outline: false };
  const raw = texts(sec.beats).map((b) => b.trim()).filter(Boolean);
  const { beats } = splitBeats(raw.map(withMarker));
  if (beats.length === raw.length) {
    // one beat per outline line (the usual case): show the line as written
    beats.forEach((b, i) => { b.text = raw[i]; b.firstLine = raw[i].split('\n')[0].trim(); });
  }
  return { beats, marked: true, outline: true };
}

// ---------------------------------------------------------------------------
// cast: who appears where (bounded work)
// ---------------------------------------------------------------------------

const TITLES = new Set(['mayor', 'captain', 'lord', 'lady', 'king', 'queen', 'prince', 'princess', 'sir', 'dame', 'brother', 'sister',
  'father', 'mother', 'old', 'young', 'the', 'master', 'mistress', 'elder', 'chief', 'sergeant', 'commander', 'doctor', 'professor', 'saint']);

const WORD_RE = /[A-Za-z]+/g;
const wordsOf = (s) => s.match(WORD_RE) || [];
const CAST_INDEX = Symbol.for('wg.storyChecks.castIndex');

function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/**
 * One NPC name: the full name matches in any case, a distinctive part of it
 * (4+ letters, capitalised, not a title) as a proper noun. `words` (lowercase)
 * and the parts' words must all occur in a text before a regex is tried.
 */
function nameEntry(name, order) {
  const parts = name.split(/\s+/).filter((p) => p.length >= 4 && !TITLES.has(p.toLowerCase()) && /^[A-Z]/.test(p));
  const usable = parts.length > 1 || (parts.length === 1 && parts[0] !== name) ? parts : [];
  return {
    name,
    key: name.toLowerCase(),
    order,
    words: wordsOf(name).map((w) => w.toLowerCase()),
    parts: usable.map((p) => ({ p, words: wordsOf(p), re: null })),
    re: null,
  };
}

/**
 * An index of NPC record names for analyzeCast. Build it ONCE per request
 * (a campaign can have thousands of NPCs) and pass it as knownNpcs to every
 * quest: each name is filed under its first word, so a quest only looks at the
 * names whose words it contains. A plain array of names works too (indexed on
 * the spot).
 * @param {string[]|object} names
 */
function castIndex(names) {
  if (names && names[CAST_INDEX]) return names;
  const byKey = new Map();
  const byWord = new Map();
  const file = (w, e) => {
    if (!w) return;
    const list = byWord.get(w);
    if (list) { if (list[list.length - 1] !== e) list.push(e); } else byWord.set(w, [e]);
  };
  for (const n of arr(names)) {
    const s = str(n);
    if (!s || s.length > CAST_LIMITS.nameLength || byKey.has(s.toLowerCase())) continue;
    const e = nameEntry(s, byKey.size);
    byKey.set(e.key, e);
    file(e.words[0], e);
    for (const p of e.parts) file((p.words[0] || '').toLowerCase(), e);
  }
  return { [CAST_INDEX]: true, byKey, byWord, size: byKey.size };
}

function sectionText(sec) {
  return [sec.sectionName, sec.entryCondition, sec.exitCondition, sec.completionNarrative, ...texts(sec.content), ...texts(sec.beats), ...texts(sec.dmInstructions), ...texts(sec.npcs)]
    .filter((x) => typeof x === 'string').join('\n');
}

/** Does this section text (with its word sets) mention the name? Token sets first; a regex only to confirm. */
function mentions(e, t) {
  if (!e.words.length || e.words.every((w) => t.lower.has(w))) {
    if (!e.re) e.re = new RegExp(`(^|[^A-Za-z])${escapeRe(e.name)}([^A-Za-z]|$)`, 'i');
    if (e.re.test(t.text)) return true;
  }
  for (const p of e.parts) {
    if (!p.words.length || !p.words.every((w) => t.exact.has(w))) continue;
    if (!p.re) p.re = new RegExp(`(^|[^A-Za-z])${escapeRe(p.p)}([^A-Za-z]|$)`);
    if (p.re.test(t.text)) return true;
  }
  return false;
}

/**
 * Who appears where. Branches of one scene are ALTERNATIVES, so "established"
 * means met in an earlier scene (any branch) or earlier in this branch.
 * Bounded: one tokenisation pass per section; only names whose words occur in
 * the quest are considered (declared majorNPCs first, then NPC records), at
 * most CAST_LIMITS.names of them (`truncated` says how many were left out).
 * @param {object[]} scenes
 * @param {string[]|object} [knownNpcs] NPC record names, or castIndex(names) built once per request
 * @returns {{ branches: Map<string, { cast: string[], sections: string[][], branchOnly: string[], reused: string[] }>,
 *            firstSeen: Map<string, {scene, branch, section}>, truncated: null | { mentioned: number, considered: number } }}
 */
function analyzeCast(scenes, knownNpcs = [], { maxNames = CAST_LIMITS.names } = {}) {
  const index = castIndex(knownNpcs);
  const list = arr(scenes).filter(isObj);
  // one pass: every section's text and word sets; the quest's words
  const questWords = new Set();
  const textOf = new Map();
  for (const sc of list) {
    for (const br of branchesOf(sc)) {
      for (const sec of sectionsOf(br)) {
        const text = sectionText(sec);
        const exact = new Set(wordsOf(text));
        const lower = new Set();
        for (const w of exact) { const l = w.toLowerCase(); lower.add(l); questWords.add(l); }
        textOf.set(sec, { text, exact, lower });
      }
    }
  }
  // candidates: the quest's declared cast, then the records its words point at
  const local = new Map(); // lower name -> entry (declared names that are not records)
  const canon = (n) => {
    const k = n.toLowerCase();
    let e = index.byKey.get(k) || local.get(k);
    if (!e && n.length <= CAST_LIMITS.nameLength) { e = nameEntry(n, Infinity); local.set(k, e); }
    return e || null;
  };
  const candidates = [];
  const picked = new Set();
  let mentioned = 0;
  const offer = (e) => {
    if (!e || picked.has(e.key)) return;
    picked.add(e.key);
    mentioned += 1;
    if (candidates.length < maxNames) candidates.push(e);
  };
  for (const sc of list) for (const br of branchesOf(sc)) for (const n of declaredNames(br)) offer(canon(n));
  const fromRecords = [];
  const looked = new Set();
  for (const w of questWords) {
    for (const e of index.byWord.get(w) || []) {
      if (looked.has(e)) continue;
      looked.add(e);
      if (picked.has(e.key)) continue;
      const full = e.words.length && e.words.every((x) => questWords.has(x));
      const part = e.parts.some((p) => p.words.length && p.words.every((x) => questWords.has(x.toLowerCase())));
      if (full || part) fromRecords.push(e);
    }
  }
  fromRecords.sort((a, b) => a.order - b.order).forEach(offer);

  const branches = new Map();
  const firstSeen = new Map();
  let established = new Set();
  for (const sc of list) {
    const metThisScene = new Set();
    branchesOf(sc).forEach((br, bi) => {
      const seen = new Set(established);
      const cast = new Set();
      const sections = sectionsOf(br).map((sec, si) => {
        const t = textOf.get(sec);
        const intro = [];
        if (!t || !t.text) return intro;
        for (const e of candidates) {
          if (!mentions(e, t)) continue;
          cast.add(e.name);
          if (!seen.has(e.name)) {
            seen.add(e.name);
            intro.push(e.name);
            if (!firstSeen.has(e.name)) firstSeen.set(e.name, { scene: sc.sceneNumber, branch: bi, section: si });
          }
        }
        return intro;
      });
      const branchOnly = [];
      for (const n of declaredNames(br)) {
        const e = canon(n);
        if (!e || !picked.has(e.key) || !candidates.includes(e)) continue;
        cast.add(e.name);
        if (!seen.has(e.name)) {
          seen.add(e.name);
          branchOnly.push(e.name);
          if (!firstSeen.has(e.name)) firstSeen.set(e.name, { scene: sc.sceneNumber, branch: bi, section: null });
        }
      }
      const reused = [...cast].filter((n) => established.has(n));
      branches.set(`${num(sc.sceneNumber)}#${bi}`, { cast: [...cast], sections, branchOnly, reused });
      for (const n of cast) metThisScene.add(n);
    });
    established = new Set([...established, ...metThisScene]);
  }
  return { branches, firstSeen, truncated: mentioned > candidates.length ? { mentioned, considered: candidates.length } : null };
}

// ---------------------------------------------------------------------------
// fixes: surface-neutral, rendered per surface
// ---------------------------------------------------------------------------

const KIND_RE = /^(quest|scene|branch|section|chapter|campaign):/;
const UPDATE_OP = { section: 'section.update', branch: 'branch.update', quest: 'quest.upsert', scene: 'branch.update', chapter: 'chapter.upsert' };

function cliValue(field, value) {
  if (value === null) return `${field}:=null`;
  if (Array.isArray(value)) return `${field}:='${JSON.stringify(value).replace(/'/g, '\'\\\'\'')}'`;
  if (isObj(value)) return Object.entries(value).map(([k, v]) => cliValue(`${field}.${k}`, v)).join(' ');
  if (typeof value === 'string') return `${field}=${JSON.stringify(value)}`;
  return `${field}=${value}`;
}

/**
 * Render a finding's fix for a surface.
 * @param {{ fix?: string, fixSpec?: object, address?: string }} finding
 * @param {object} [o]
 * @param {'cli'|'agent'} [o.surface='cli']  cli: "<instruction> (wg set <address> field=value)", where a fix that
 *   needs another command says it in spec.cliInstruction (its {address}: the CLI address); agent: plain language + the author op to use (no CLI syntax)
 * @param {string} [o.address] the address to print (default: the finding's, or "<section>"-style placeholders for the CLI)
 */
function formatFix(finding, { surface = 'cli', address } = {}) {
  const f = finding || {};
  const spec = f.fixSpec;
  if (!isObj(spec)) return typeof f.fix === 'string' ? f.fix : '';
  const kind = spec.kind || (KIND_RE.exec(String(spec.address || f.address || '')) || [])[1] || 'address';
  const instruction = (surface !== 'agent' && spec.cliInstruction) || spec.instruction || '';
  const hasValue = Object.prototype.hasOwnProperty.call(spec, 'value') && spec.value !== undefined;
  if (surface === 'agent') {
    const at = address || spec.address || f.address || '';
    const op = UPDATE_OP[kind];
    if (spec.field && hasValue && op) return `${instruction} (apply_ops: ${op} at ${at} with ${JSON.stringify({ [spec.field]: spec.value })})`;
    if (spec.op === 'section.add') return `${instruction} (apply_ops: section.add at ${at})`;
    if (spec.field) return `${instruction} (field ${spec.field} at ${at})`;
    return at ? `${instruction} (at ${at})` : instruction;
  }
  const at = address || `<${kind}>`;
  // a cliInstruction's {address} is the finding's own address as the CLI writes it (or the <kind> placeholder)
  const said = instruction.split('{address}').join(at);
  let cmd = null;
  if (spec.field && hasValue) cmd = `wg set ${at} ${cliValue(spec.field, spec.value)}`;
  else if (spec.field && spec.placeholder) cmd = `wg set ${at} ${spec.field}=<${spec.placeholder}>`;
  else if (spec.op === 'section.add') cmd = `wg section add ${at} …`;
  return cmd ? `${said} (${cmd})` : said;
}

/** The findings with `fix` rendered for a surface (fixSpec unchanged). */
function renderFixes(findings, { surface = 'cli', addressOf } = {}) {
  return arr(findings).map((f) => (f && isObj(f.fixSpec) ? { ...f, fix: formatFix(f, { surface, address: addressOf ? addressOf(f) : undefined }) } : f));
}

// ---------------------------------------------------------------------------
// checks
// ---------------------------------------------------------------------------


/** spec: { field, value?, placeholder?, op?, instruction, cliInstruction? } (kind = the address kind; cliInstruction: the
 * same instruction for the wg CLI when it names a wg command, never shown to the in-app agent). */
function issue(out, code, address, message, kind, spec) {
  const fixSpec = { address, kind, field: null, ...spec };
  const x = { code, category: 'flow', severity: 'warning', address, message, fixSpec };
  x.fix = formatFix(x);
  out.push(x);
}

/** A hint: nothing is wrong and there is nothing to fix. */
const hint = (code, address, message) => ({ code, category: 'flow', severity: 'info', address, message });

/**
 * completionNarrative, the line a section ends on: nobody reads it out, it is kept as a fact about how the section ended
 * (lib/gm/pacingState.js). So a missing or a long one takes nothing from the players. What an author may not know is where
 * the words belong that they were meant to read.
 */
const FOR_THE_PLAYERS = 'What they must read on the way into the next section belongs at the head of its first beat.';
const NO_ENDING_LINE = `No completionNarrative. That is fine: it is only kept as a fact about how the section ended, and no player reads it. ${FOR_THE_PLAYERS}`;

// ---------------------------------------------------------------------------
// the continuity core (lib/story/continuity.js, injected)
// ---------------------------------------------------------------------------

/** Own checks the core replaces when it is present. */
const REPLACED_BY_CORE = new Set([
  'FLOW_BEAT_COUNT', 'FLOW_BEATS_UNMARKED', 'FLOW_TURNS_RUSHED', 'FLOW_TURNS_DRAG', 'FLOW_CONDITION_MISSING',
  'FLOW_BRIDGE_MISSING', 'FLOW_LAST_BRIDGE',
]);

/** A section as the core reads it: outline `beats` become marked content; missing turns get the server default. */
function coreSection(section, options) {
  const s = { ...obj(section) };
  if (isOutlineSection(s)) s.content = texts(s.beats).filter((x) => x.trim()).map((x) => withMarker(x.trim()));
  if (!isObj(s.estimatedTurns) && options.defaultTurns) s.estimatedTurns = { ...options.defaultTurns };
  return s;
}

function coreBranch(br, options) {
  return { ...obj(br), sections: sectionsOf(br).map((s) => coreSection(s, options)) };
}

function fromCore(x, { addr }) {
  const n = x.sceneNumber;
  const b = x.branchIndex;
  const s = x.sectionIndex;
  const kind = s !== undefined && s !== null ? 'section' : b !== undefined && b !== null ? 'branch' : n !== undefined && n !== null ? 'scene' : 'quest';
  const address = kind === 'section' ? addr.section(n, b, s) : kind === 'branch' ? addr.branch(n, b) : kind === 'scene' ? addr.scene(n) : addr.quest();
  // (the core's words about that line are for the AI builder, which writes it; an author reads what it is for)
  if (x.code === 'COMPLETION_MISSING') return { ...hint(`FLOW_${x.code}`, address, NO_ENDING_LINE), rule: x.code, source: x.source || 'lib/story/structureChecks' };
  // the core counted the beats (THE count) and knows the turn range: its fix is used as is
  const core = isObj(x.fixSpec) ? x.fixSpec : null;
  let spec = core ? { field: core.field || null, instruction: core.instruction || '' } : { field: null, instruction: 'See wg explain story.' };
  if (core && Object.prototype.hasOwnProperty.call(core, 'value')) spec.value = core.value;
  if (x.code === 'TURNS_INCONSISTENT' && !(spec.value && Number.isFinite(spec.value.min))) {
    const e = expectedTurns(Number.isInteger(x.beats) && x.beats > 0 ? x.beats : STORY_SPEC.beatsPerSection.min);
    spec = { field: 'estimatedTurns', value: e, instruction: `Set estimatedTurns to ${e.min}-${e.max} (min = beats + 1, max = 2 × beats).` };
  }
  const prefix = `${x.path}: `;
  const out = {
    code: `FLOW_${x.code}`,
    category: 'flow',
    severity: x.severity === 'error' ? 'error' : 'warning',
    address,
    message: typeof x.message === 'string' && x.message.startsWith(prefix) ? x.message.slice(prefix.length) : String(x.message || ''),
    fixSpec: { address, kind, ...spec },
    rule: x.code,
    source: x.source || 'lib/story/structureChecks',
  };
  out.fix = formatFix(out) || 'See wg explain story.';
  return out;
}

/** Merge own findings into the core's: drop the replaced ones, and an own finding the core already reported there. */
function mergeOwn(core, own) {
  const at = new Set(core.map((x) => `${x.code}@${x.address}`));
  return [...core, ...own.filter((x) => !REPLACED_BY_CORE.has(x.code) && !at.has(`${x.code}@${x.address}`))];
}

/**
 * Checks for one branch (sections, beats, turns, chaining, bridges, objective).
 * With options.continuity the core's checkBranch runs first (isFirstScene from options).
 * @param {object} branch
 * @param {{ addr, sceneNumber, branchIndex, options? }} ctx
 */
function checkBranchFlow(branch, ctx) {
  const br = obj(branch);
  const own = ownBranchChecks(br, ctx);
  if (deedChecksOn(ctx.options || {})) own.push(...deedBranchChecks(br, ctx.branchIndex, ctx.sceneNumber, ctx.addr));
  const { options = {}, addr, sceneNumber, branchIndex } = ctx;
  const c = options.continuity;
  if (!c || typeof c.checkBranch !== 'function') return own;
  const drop = dropped(options);
  const core = c.checkBranch(coreBranch(br, options), { branchIndex, sceneNumber, isFirstScene: !!options.isFirstScene }).issues
    .filter((x) => !drop.has(x.code))
    .map((x) => fromCore({ ...x, sceneNumber }, { addr }));
  return mergeOwn(core, own);
}

function dropped(options) {
  const drop = new Set(options.dropRules || []);
  if (options.lastBridge === false) drop.add('COMPLETION_ON_LAST');
  return drop;
}

function ownBranchChecks(branch, { addr, sceneNumber: n, branchIndex: b, options = {} }) {
  const out = [];
  // the world's text style (lib/story/textStyle.js) sets the beat and opening lengths; the counts are the same in both
  const S = storySpecFor(options.textStyle);
  const secs = sectionsOf(branch);
  const bAddr = addr.branch(n, b);
  if (secs.length && (secs.length < S.sectionsPerBranch.min || secs.length > S.sectionsPerBranch.max)) {
    const few = secs.length < S.sectionsPerBranch.min;
    issue(out, 'FLOW_SECTION_COUNT', bAddr,
      `Branch has ${secs.length} section(s); the GM plays ${S.sectionsPerBranch.min}-${S.sectionsPerBranch.max} per branch, so this ${few ? 'rushes to the objective' : 'drags'}.`,
      'branch', few ? { field: 'sections', op: 'section.add', instruction: 'Add a section that complicates or reveals before the climax.' }
        : { field: 'sections', instruction: 'Merge sections that share one situation, or move the excess into the next scene.' });
  }
  // pillar runs
  let run = 1;
  for (let i = 1; i < secs.length; i++) {
    run = secs[i].pillar && secs[i].pillar === secs[i - 1].pillar ? run + 1 : 1;
    if (run === 3) {
      issue(out, 'FLOW_PILLAR_REPEAT', addr.section(n, b, i),
        `Three sections in a row are "${secs[i].pillar}"; the rhythm goes flat.`,
        'section', { field: 'pillar', placeholder: 'pillar', instruction: 'Vary the pillar (e.g. exploration → social → combat or puzzle).' });
    }
  }
  secs.forEach((sec, i) => {
    const sAddr = addr.section(n, b, i);
    const last = i === secs.length - 1;
    const { beats, marked, outline } = beatsOf(sec);
    const count = beats.length;
    // (n221: a room where they stay a while is as long as they like: its beat is the question before it)
    if ((count < S.beatsPerSection.min && !(sec.stay && count > 0)) || count > S.beatsPerSection.max) {
      const few = count < S.beatsPerSection.min;
      issue(out, 'FLOW_BEAT_COUNT', sAddr,
        count === 0 ? 'Section has no beats.' : `Section has ${count} beat(s); write ${S.beatsPerSection.min}-${S.beatsPerSection.max} so the players get to act between reveals.`,
        'section', { field: 'content', instruction: few ? `Split the content into ${S.beatsPerSection.min}-${S.beatsPerSection.max} concrete moments, one content entry each: one short message, ending with exactly one "${S.beatMarker}" and nothing after it.`
          : 'Move the extra beats into their own section or cut the weakest.' });
    }
    if (!outline && count >= 2 && !marked) {
      issue(out, 'FLOW_BEATS_UNMARKED', sAddr,
        `No "${S.beatMarker}" in the content: the GM cannot tell where one beat ends, so it may reveal several at once.`,
        'section', { field: 'content', instruction: `End each beat's content entry with exactly one "${S.beatMarker}" and nothing after it.` });
    }
    // Text after a marker: an exact fact of where the marker sits, whatever the words say
    const asked = beats.map((x, k) => (x.question ? k : -1)).filter((k) => k >= 0);
    if (asked.length) {
      const first = beats[asked[0]].question;
      issue(out, 'FLOW_TEXT_AFTER_MARKER', sAddr,
        `${asked.length} of ${count} beat(s) have text after "${S.beatMarker}" (beat ${asked[0] + 1}: "${first.length > 60 ? `${first.slice(0, 59)}…` : first}"): the GM reads it as part of the beat and ends its reply on it, so its replies end on a question to the players instead of on the story.`,
        'section', { field: 'content', instruction: `End every beat with exactly one "${S.beatMarker}" and nothing after it: cut the closing question, and end on what an NPC said or did or on a danger moving closer.` });
    }
    const long = beats.map((x, k) => (x.text.length > S.maxBeatChars ? k : -1)).filter((k) => k >= 0);
    if (long.length) {
      issue(out, 'FLOW_BEAT_TOO_LONG', sAddr,
        `${long.length === 1 ? `Beat ${long[0] + 1} is` : `${long.length} beats are over ${S.maxBeatChars} characters, beat ${long[0] + 1}:`} ${beats[long[0]].text.length} characters. A beat is one short message (about ${S.beatChars.target}, ${S.beatChars.max} at most); past ${S.maxBeatChars} the GM's reply runs over its own cap and the player scrolls.`,
        'section', { field: 'content', instruction: 'Keep what just changed, one concrete detail and an NPC\'s line in the beat; move what a thing reveals or costs, and the lore, into dmInstructions.' });
    }
    if (!outline) {
      if (!str(sec.sectionIntent)) {
        issue(out, 'FLOW_INTENT_MISSING', sAddr,
          'No sectionIntent: the GM reads "Intent: N/A" for this section on every turn of it.',
          'section', { field: 'sectionIntent', placeholder: 'what this section must land, who is involved and what they want', instruction: 'Write the sectionIntent: the one thing this section must land, who is involved and what they want.' });
      }
      const notes = texts(sec.dmInstructions).map((x) => x.trim()).filter((x) => x && !isServerNoteLine(x));
      const ready = notes.reduce((n, note) => n + (note.match(/suggestedResponse(?:One|Two|Three)\s*=/g) || []).length, 0);
      if (ready > READY_LINES) {
        issue(out, 'FLOW_LINES_READY', sAddr,
          `The notes write ${ready} suggested replies ahead (${READY_LINES} at most): every tap then brings the next beat, and what the players try themselves leads nowhere.`,
          'section', { field: 'dmInstructions', instruction: 'Keep the ready suggested replies of a real fork only. The GM writes the others from what has just happened.' });
      }
      if (notes.length < S.dmInstructions.min) {
        issue(out, 'FLOW_DM_NOTES_FEW', sAddr,
          `${notes.length} dmInstructions bullet(s); write ${S.dmInstructions.min}-${S.dmInstructions.max}. The beats stay short because the GM finds the rest here: without it the GM invents what the things the beats name reveal or cost.`,
          'section', { field: 'dmInstructions', instruction: `Write ${S.dmInstructions.min}-${S.dmInstructions.max} bullets of up to ${S.dmInstructions.maxWords} words: "PRIMARY GOAL: …", the pacing line, one per thing the beats name ("[the thing]: what looking at it, asking about it or trying it reveals or costs"), 1-2 likely approaches, what not to reveal early, "Section complete when: [the exit event]".` });
      }
    }
    const t = obj(sec.estimatedTurns);
    const turns = Number.isFinite(num(t.min)) && t.min !== '' ? t : (options.defaultTurns || null);
    if (turns && count > 0) {
      const exp = expectedTurns(count);
      const min = num(turns.min);
      if (min < count + 1) {
        issue(out, 'FLOW_TURNS_RUSHED', sAddr,
          `estimatedTurns.min is ${min} for ${count} beat(s): the section can complete before every beat gets a reaction.`,
          'section', { field: 'estimatedTurns', value: exp, instruction: `Set estimatedTurns to ${exp.min}-${exp.max}.` });
      } else if (min > count * 2 && count >= S.beatsPerSection.min) {
        issue(out, 'FLOW_TURNS_DRAG', sAddr,
          `estimatedTurns.min is ${min} for ${count} beat(s): players run out of story before the section may end.`,
          'section', { field: 'estimatedTurns', value: exp, instruction: `Add beats, or set estimatedTurns to ${exp.min}-${exp.max}.` });
      }
    }
    const entry = str(sec.entryCondition);
    const exit = str(sec.exitCondition);
    if (!entry || !exit) {
      issue(out, 'FLOW_CONDITION_MISSING', sAddr,
        `Section has no ${!entry && !exit ? 'entryCondition or exitCondition' : !entry ? 'entryCondition' : 'exitCondition'}: the GM cannot tell when it ${!exit ? 'is done' : 'starts'}.`,
        'section', { field: !exit ? 'exitCondition' : 'entryCondition', instruction: 'Set an observable exitCondition the players cause, and an entryCondition that picks up from the previous exit.' });
    }
    const bridge = str(sec.completionNarrative);
    if (!last && !bridge) out.push(hint('FLOW_BRIDGE_MISSING', sAddr, NO_ENDING_LINE));
    if (bridge && sentences(bridge) > S.bridgeSentences.max) {
      out.push(hint('FLOW_BRIDGE_LONG', sAddr,
        `completionNarrative is ${sentences(bridge)} sentences. It is only kept as a fact about how the section ended, for which one or two do, and no player reads it. ${FOR_THE_PLAYERS}`));
    }
    if (last && bridge && options.lastBridge) {
      issue(out, 'FLOW_LAST_BRIDGE', sAddr,
        'The last section has a completionNarrative; the scene exit (sceneExit.outputLine) closes the branch instead.',
        'section', { field: 'completionNarrative', value: null, instruction: 'Set completionNarrative to null on the last section.' });
    }
  });
  // The opening is the first message the player reads: its length is an exact fact (the scene number must be known)
  const opening = str(branch.defaultOpeningMessage);
  if (opening && num(n) > 0) {
    const first = num(n) === 1;
    const max = first ? S.openingChars.firstScene : S.openingChars.laterScene;
    if (opening.length > max) {
      issue(out, 'FLOW_OPENING_LONG', bAddr,
        `defaultOpeningMessage is ${opening.length} characters; ${first ? 'the quest\'s first opening' : 'a later scene\'s opening'} is ${max} at most. It is the first message the player reads, on a phone.`,
        'branch', { field: 'defaultOpeningMessage', instruction: first
          ? `Two sentences, ${max} characters at most: who sent them and what they want, then what is happening right now or what an NPC says to them. No closing question; the full hook goes in sceneEntry.narrativeSetup.`
          : `One or two sentences, ${max} characters at most: what is happening right now, picking up from the previous scene. No closing question.` });
    }
  }
  if (opening && secs.some((s) => !isOutlineSection(s)) && !texts(branch.defaultOpeningSuggestions).some((x) => x.trim())) {
    issue(out, 'FLOW_SUGGESTIONS_MISSING', bAddr,
      'The branch has a defaultOpeningMessage but no defaultOpeningSuggestions: the first message shows the player no suggestion buttons, and the opening has no question to answer.',
      'branch', { field: 'defaultOpeningSuggestions', instruction: `Write exactly ${S.suggestions.count} things the player could do right now, ${S.suggestions.maxWords} words at most each, each a different kind of action, naming what the opening shows.` });
  }
  return out;
}

/**
 * Story-flow checks for a quest (its scenes in order).
 * @param {object} args
 * @param {object} [args.quest]  { questObjective, … } (quest-level checks run when given)
 * @param {object[]} args.scenes [{ sceneNumber, branch[] | branches[] }]
 * @param {object} args.addr     address builders: quest(), scene(n), branch(n,b), section(n,b,s)
 * @param {string[]|object} [args.knownNpcs] NPC record names, or castIndex(names) (build it once per request)
 * @param {object} [args.cast]   analyzeCast(scenes, knownNpcs) already computed for these scenes (flowView shares it)
 * @param {object} [args.options] {
 *   continuity?: lib/story/structureChecks.js (the core; see the header),
 *   questStart?: false when the first scene given is not the quest's first (a batch that appends),
 *   dropRules?: core rule codes to leave out (e.g. CONDITION_UNREACHABLE when the caller reports it),
 *   lastBridge?: boolean, defaultTurns?: {min,max} }
 * @returns {{ code, category: 'flow', severity, address, message, fix, fixSpec, rule?, source? }[]}
 */
function checkQuestFlow({ quest, scenes, addr, knownNpcs = [], cast = null, options = {} }) {
  const list = arr(scenes).filter(isObj).sort((a, b) => (num(a.sceneNumber) || 0) - (num(b.sceneNumber) || 0));
  const own = [];
  const q = isObj(quest) ? quest : null;
  if (q && !str(q.questObjective) && list.length) {
    issue(own, 'FLOW_QUEST_OBJECTIVE_MISSING', addr.quest(),
      'The quest has no questObjective: scenes have nothing to build toward and the last scene nothing to resolve.',
      'quest', { field: 'questObjective', placeholder: '…', instruction: 'Write the questObjective (and questStartContext / questEndContext).' });
  }
  // A quest planned for more scenes than it has ends after its last one: that scene's outcomes lead to no scene.
  // Exact numbers only; checked when the scenes given start at scene 1 (the whole quest, not a batch that appends).
  const planned = q ? num(q.plannedSceneCount) : NaN;
  const lastNumber = list.length ? num(list[list.length - 1].sceneNumber) : NaN;
  const whole = options.questStart !== false && list.length > 0 && num(list[0].sceneNumber) === 1;
  // (n177: true: its author is still writing it, and the last scene here is not the quest's last)
  const stillWritten = !!q && q.moreToCome === true;
  if (stillWritten && whole && Number.isInteger(planned) && planned <= lastNumber) {
    issue(own, 'FLOW_QUEST_STILL_OPEN', addr.quest(),
      `The quest has all ${planned} scenes it plans, and moreToCome still says that more is to come: whoever plays it to its end reads "To be continued" and never finishes it.`,
      'quest', { field: 'moreToCome', value: false, instruction: `Set moreToCome to false: scene ${lastNumber} is the last one and resolves the quest objective. Or raise plannedSceneCount, if more scenes follow.` });
  }
  if (stillWritten && whole && !str(q.comesNext)) {
    issue(own, 'FLOW_QUEST_REST_LINE', addr.quest(),
      `After scene ${lastNumber} players read "To be continued" and not a word about what comes: the quest has no comesNext.`,
      'quest', { field: 'comesNext', placeholder: '…', instruction: 'Write one short line about what comes next ("Inside the temple"), 80 letters at most.' });
  }
  if (Number.isInteger(planned) && !stillWritten && whole && planned > lastNumber) {
    issue(own, 'FLOW_QUEST_SCENES_MISSING', addr.quest(),
      `The quest plans ${planned} scenes and has ${lastNumber}: playing it ends after scene ${lastNumber}, whose outcomes lead to no scene.`,
      'quest', { field: 'plannedSceneCount', placeholder: 'scenes', instruction: `Write scene ${lastNumber + 1} (scene.insert after scene ${lastNumber}), or set plannedSceneCount to ${lastNumber} if scene ${lastNumber} finishes the story and resolves the quest objective. While you are still writing it: moreToCome true (the story rests after scene ${lastNumber}).` });
  }
  const who = cast || analyzeCast(list, knownNpcs);
  if (who.truncated) {
    issue(own, 'FLOW_CAST_TRUNCATED', addr.quest(),
      `${who.truncated.mentioned} NPC names occur in this quest; cast tracking (who is introduced where, NPC churn) considered the first ${who.truncated.considered}.`,
      'quest', { field: null, instruction: 'Fewer distinct named NPCs per quest keeps the cast followable; reuse established ones.' });
  }
  list.forEach((scene, si) => {
    const n = scene.sceneNumber;
    const lastScene = si === list.length - 1 && !stillWritten;
    branchesOf(scene).forEach((br, bi) => {
      own.push(...ownBranchChecks(br, { addr, sceneNumber: n, branchIndex: bi, options }));
      own.push(...quietChecks(br, bi, n, addr, { lastScene }));
      if (deedChecksOn(options)) own.push(...deedBranchChecks(br, bi, n, addr));
      if (!lastScene && !str(obj(br.sceneExit).outputLine)) {
        issue(own, 'FLOW_HANDOFF_MISSING', addr.branch(n, bi),
          `No sceneExit.outputLine: the GM has nothing to hand scene ${num(n) + 1} from.`,
          'branch', { field: 'sceneExit.outputLine', instruction: 'Write the line that closes the scene where the party stands at the end of the last section.' });
      }
      if (si > 0) own.push(...handoffChecks(br, bi, list[si - 1], n, addr));
      own.push(...castChecks(br, bi, si, n, who, addr));
    });
    if (si < list.length - 1) own.push(...routingChecks(scene, list[si + 1], addr));
  });
  if (deedChecksOn(options)) own.push(...deedQuestChecks(list, addr, options));
  const c = options.continuity && typeof options.continuity.checkQuest === 'function' ? options.continuity : null;
  if (!c) return own;
  // the core runs over the whole quest (branch conditions against the previous scene's outcomes)
  const db = list.map((sc) => ({ sceneNumber: sc.sceneNumber, branch: branchesOf(sc).map((br) => coreBranch(br, options)) }));
  const ctx = { questStartContext: q && typeof q.questStartContext === 'string' ? q.questStartContext : undefined };
  const raw = options.questStart === false
    ? db.flatMap((sc, i) => c.checkScene(sc, { ...ctx, previousScene: db[i - 1] || null, isFirstScene: false }).issues
      .map((x) => (x.sceneNumber === undefined || x.sceneNumber === null ? { ...x, sceneNumber: sc.sceneNumber } : x)))
    : c.checkQuest(db, ctx).issues;
  const drop = dropped(options);
  const core = raw.filter((x) => !drop.has(x.code)).map((x) => fromCore(x, { addr }));
  return mergeOwn(core, own);
}

// A quiet section is a breather (n66): it never fights. Exact pillar values, not a reading of the text
const LOUD_PILLARS = Object.freeze(['combat', 'ambush']);

/**
 * Quiet moments (storyCraft rule "quiet", a breather). Every scene but the quest's
 * last gets a quiet section once it has three or more; a quiet section is never a fight or the scene's last section.
 * Exact facts only: the quiet flag, the pillar, the section's place in the list.
 */
function quietChecks(br, bi, n, addr, { lastScene = false } = {}) {
  const out = [];
  const secs = sectionsOf(br);
  secs.forEach((sec, i) => {
    if (sec.quiet !== true) return;
    if (LOUD_PILLARS.includes(sec.pillar)) {
      issue(out, 'FLOW_QUIET_FIGHT', addr.section(n, bi, i),
        `Section is marked quiet but its pillar is "${sec.pillar}": the GM plays a quiet section as a breather, with no threat.`,
        'section', { field: 'pillar', placeholder: 'pillar', instruction: 'Make it a breather (pillar social or exploration), or take quiet off this section.' });
    }
    if (i === secs.length - 1 && secs.length > 1) {
      issue(out, 'FLOW_QUIET_LAST', addr.section(n, bi, i),
        'The scene\'s last section is marked quiet: the scene ends on a breather, and its last section is where its objective resolves.',
        'section', { field: 'quiet', value: false, instruction: 'Move the quiet section earlier, after a tense one.' });
    }
  });
  if (!lastScene && secs.length >= 3 && !secs.some((sec) => sec.quiet === true)) {
    issue(out, 'FLOW_NO_QUIET', addr.branch(n, bi),
      `No quiet section in ${secs.length} sections: the players never get a breather, so the scene feels rushed.`,
      'branch', { field: null, instruction: 'Mark one section after a tense stretch quiet: true and write it as a breather (a camp, a meal, a walk, a talk with a companion: no threat, beats that invite, an exit the players choose), or add one.' });
  }
  return out;
}

// ---------------------------------------------------------------------------
// kind-or-cruel moments (n87 deeds: section.deed, storyCraft rule "deed")
// ---------------------------------------------------------------------------

/**
 * How many scenes of a quest carry a kind-or-cruel moment: about every other scene, at least one. Exact arithmetic: max(1, floor(scenes / 2)).
 */
function deedCountFor(sceneCount) {
  const n = Math.floor(num(sceneCount));
  return Math.max(1, Number.isFinite(n) ? Math.floor(n / 2) : 0);
}

/** A section's deed (an object), or null (absent, or null = taken off). The schema checks its shape. */
const deedOf = (sec) => (isObj(obj(sec).deed) ? sec.deed : null);
/** The deed's setup, kind and cruel lines the game cannot play (it drops such a deed in play), in that order. */
const unplayableDeedLines = (deed) => ['setup', 'kind', 'cruel'].filter((k) => !playableDeedText(obj(deed)[k]));
/** A section carries a deed the game plays: one whose setup, kind and cruel all play. One that does not counts as none. */
const hasDeed = (sec) => !!deedOf(sec) && unplayableDeedLines(sec.deed).length === 0;

/** The deed checks run unless the caller turns them off, or the builder's switch is off (WG_FEATURE_BUILDERDEEDS=0). */
function deedChecksOn(options) {
  if (obj(options).deeds === false) return false;
  try {
    return !(typeof process === 'object' && process && process.env && process.env.WG_FEATURE_BUILDERDEEDS === '0');
  } catch (e) {
    return true;
  }
}

/**
 * A fix's new deed: "<placeholder>" lines the author writes over. The schema refuses them as they are (the game could not
 * play a line with < or >), and so does hasDeed, so a fix applied unchanged never silences FLOW_NO_DEED.
 */
const DEED_TEMPLATE = Object.freeze({
  setup: '<who or what is at the party\'s mercy here, and why it is a real choice>',
  kind: '<what a kind choice looks like here, and what follows>',
  cruel: '<what a cruel choice looks like here, and what follows>',
});

/** A deed's own fields (a fix that rewrites it keeps them; nothing else). */
function deedFields(deed) {
  const d = obj(deed);
  const out = {};
  for (const k of ['setup', 'kind', 'cruel']) if (typeof d[k] === 'string') out[k] = d[k];
  if (Array.isArray(d.witnesses)) out.witnesses = texts(d.witnesses);
  if (isObj(d.remember)) {
    const r = {};
    for (const k of ['kind', 'cruel']) if (typeof d.remember[k] === 'string') r[k] = d.remember[k];
    if (Object.keys(r).length) out.remember = r;
  }
  for (const k of ['even', 'xp', 'best']) if (d[k] !== undefined) out[k] = d[k];
  return out;
}

/**
 * The section of a branch a new deed suits: the index a sibling branch uses when it is not quiet there, else the first
 * section after the opening one that is not quiet, else the first that is not quiet (exact facts: index and quiet flag).
 */
function deedSiteIndex(secs, prefer = null) {
  if (!secs.length) return 0;
  const ok = (i) => Number.isInteger(i) && i >= 0 && i < secs.length && secs[i].quiet !== true;
  if (ok(prefer)) return prefer;
  for (let i = 1; i < secs.length; i++) if (ok(i)) return i;
  return 0;
}

/**
 * FLOW_DEED_UNPLAYABLE: the lines of a deed the game cannot play (exact characters and the game's own control words:
 * ../sense/senseHookShape). Its setup, kind or cruel failing drops the whole deed in play; a remember line failing is
 * never said (the GM's memory line is used); a witness name failing is never remembered. The fix puts the template's
 * placeholder where a line must be rewritten (the schema refuses it until it is) and leaves out the rest.
 */
function deedPlayableCheck(out, deed, where) {
  const lines = unplayableDeedLines(deed);
  const remember = isObj(deed.remember) ? ['kind', 'cruel'].filter((k) => typeof deed.remember[k] === 'string' && deed.remember[k].trim() && !playableDeedText(deed.remember[k])) : [];
  const names = texts(deed.witnesses).filter((w) => w.trim() && !playableDeedName(w));
  if (!lines.length && !remember.length && !names.length) return;
  const parts = [
    ...lines.map((k) => `deed.${k}`),
    ...remember.map((k) => `deed.remember.${k}`),
    ...(names.length ? [`witness ${names.map((w) => `"${w.length > 40 ? `${w.slice(0, 40)}…` : w}"`).join(', ')}`] : []),
  ];
  const value = deedFields(deed);
  for (const k of lines) value[k] = DEED_TEMPLATE[k];
  if (value.remember) {
    for (const k of remember) delete value.remember[k];
    if (!Object.keys(value.remember).length) delete value.remember;
  }
  if (value.witnesses) {
    value.witnesses = value.witnesses.filter((w) => !names.includes(w));
    if (!value.witnesses.length) delete value.witnesses;
  }
  const effects = [
    ...(lines.length ? ['the game drops this whole kind-or-cruel moment in play, without a word, so the players never get the choice'] : []),
    ...(remember.length ? ['the game never says that remember line (it uses the GM\'s own memory line instead)'] : []),
    ...(names.length ? ['the game ignores that witness, so they remember nothing'] : []),
  ];
  const todo = [
    ...(lines.length ? [`rewrite ${lines.map((k) => `deed.${k}`).join(', ')} in plain words over the "<placeholder>" (the schema refuses it as it is)`] : []),
    ...(remember.length ? [`rewrite ${remember.map((k) => `deed.remember.${k}`).join(', ')} in plain words, or leave it out as the fix does`] : []),
    ...(names.length ? [`name each witness exactly as their NPC record does, in at most ${DEED_NAME_MAX} plain characters, or leave them out as the fix does`] : []),
  ];
  issue(out, 'FLOW_DEED_UNPLAYABLE', where,
    `The game cannot play ${parts.join(', ')}: ${effects.join('; ')}. A line must not use < > { } or backticks (a "<placeholder>" still unwritten), hidden zero-width characters, or the words "initiative", "end of scene" or "##--" (the game's own control words); a witness name has at most ${DEED_NAME_MAX} characters and none of those characters.`,
    'section', { field: 'deed', value, instruction: `${todo.join('; ')}.`.replace(/^./, (c) => c.toUpperCase()) });
}

/** The section of a branch that holds a deed the game cannot play (FLOW_NO_DEED points there, with FLOW_DEED_UNPLAYABLE), or null. */
function brokenDeedIndex(secs) {
  const i = secs.findIndex((sec) => deedOf(sec) && !hasDeed(sec));
  return i >= 0 ? i : null;
}

/**
 * One branch's deeds: at most one (FLOW_DEED_CROWDED), never on a quiet section (FLOW_DEED_QUIET), its witnesses on
 * stage in this branch (FLOW_DEED_WITNESS_OFFSTAGE: majorNPCs, exact names; a name that differs only in case is
 * reported at the section with the deed rewritten, one that is missing at the branch with majorNPCs completed), and no
 * item handed out by the section's completionRewards (FLOW_DEED_ITEM_REWARD: the game gives those when the section
 * completes, to everyone or the leader, whatever the players chose; a refusable item is a non-mandatory GiveEquipment
 * moment instead).
 */
function deedBranchChecks(br, bi, n, addr) {
  const out = [];
  const secs = sectionsOf(br);
  secs.forEach((sec, i) => {
    const deed = deedOf(sec);
    if (deed) deedPlayableCheck(out, deed, addr.section(n, bi, i));
  });
  const at = secs.map((sec, i) => (hasDeed(sec) ? i : -1)).filter((i) => i >= 0);
  if (!at.length) return out;
  at.slice(1).forEach((i) => {
    issue(out, 'FLOW_DEED_CROWDED', addr.section(n, bi, i),
      `This branch has ${at.length} kind-or-cruel moments (sections ${at.join(', ')}): one per branch keeps it a moment the players remember, not a test in every room.`,
      'section', { field: 'deed', value: null, instruction: `Keep the one in section ${at[0]} and take this one off, or move it to a scene that has none.` });
  });
  const declared = declaredNames(br);
  const exact = new Set(declared);
  const byLower = new Map(declared.map((x) => [x.toLowerCase(), x]));
  at.forEach((i) => {
    const sec = secs[i];
    const deed = deedOf(sec);
    const rewards = Array.isArray(sec.completionRewards) ? sec.completionRewards : [];
    const items = rewards.filter((r) => isObj(r) && r.type === 'item' && typeof r.itemName === 'string' && r.itemName.trim());
    if (items.length) {
      const names = items.map((r) => `"${r.itemName.trim()}"`).join(', ');
      const where = addr.section(n, bi, i);
      const what = items.length === 1 ? 'it' : 'each';
      const theItem = items.length === 1 ? `the ${items[0].itemName.trim()}` : 'the <item>';
      issue(out, 'FLOW_DEED_ITEM_REWARD', where,
        `This section has a kind-or-cruel moment, and its completionRewards give ${names} when it completes, whatever the players chose: an item they may refuse, or one that should follow their choice, is handed over anyway.`,
        'section', {
          field: 'completionRewards',
          value: rewards.filter((r) => !items.includes(r)),
          // plain words for every surface (the in-app agent adds the moment with the monitor.add author op) ...
          instruction: `Give ${what} instead through a GiveEquipment moment the Game Master answers, not mandatory (a monitor on this section asking "Did the party take ${theItem}?"), so it comes only when they take it; then take it out of completionRewards as the fix does.`,
          // ... and the wg command for the CLI
          cliInstruction: `Give ${what} instead through a moment the Game Master answers, not mandatory: wg monitor event {address} give ${items.length === 1 ? names : '"<item>"'} --question "Did the party take ${theItem}?" (without --must, so it comes only when they take it), then take the item out of completionRewards as the fix does.`,
        });
    }
    if (sec.quiet === true) {
      issue(out, 'FLOW_DEED_QUIET', addr.section(n, bi, i),
        'This section is quiet (a breather, no threat) but carries a kind-or-cruel moment: someone at the party\'s mercy is not a breather.',
        'section', { field: 'quiet', value: false, instruction: 'Move the deed to a tense or social section of this branch (deed:=null here), or take quiet off this section and write it as the moment it is.' });
    }
    const witnesses = texts(deed.witnesses).map((w) => w.trim()).filter(Boolean);
    const offstage = witnesses.filter((w) => !exact.has(w));
    const misspelt = offstage.filter((w) => byLower.has(w.toLowerCase()));
    const missing = offstage.filter((w) => !byLower.has(w.toLowerCase()));
    if (misspelt.length) {
      issue(out, 'FLOW_DEED_WITNESS_OFFSTAGE', addr.section(n, bi, i),
        `Witness ${misspelt.map((w) => `"${w}"`).join(', ')} is written differently in this branch's majorNPCs (${misspelt.map((w) => `"${byLower.get(w.toLowerCase())}"`).join(', ')}): the game finds witnesses by their exact name, so no one would remember.`,
        'section', { field: 'deed', value: { ...deedFields(deed), witnesses: witnesses.map((w) => (exact.has(w) ? w : byLower.get(w.toLowerCase()) || w)) }, instruction: 'Write each witness exactly as the branch\'s majorNPCs and their NPC record write it.' });
    }
    if (missing.length) {
      const names = missing.map((w) => `"${w}"`).join(', ');
      issue(out, 'FLOW_DEED_WITNESS_OFFSTAGE', addr.branch(n, bi),
        `The kind-or-cruel moment in section ${i} names ${names} as ${missing.length === 1 ? 'a witness' : 'witnesses'}, but this branch's majorNPCs does not: they are not on stage here, so ${missing.length === 1 ? 'they cannot' : 'none of them can'} see it or remember it.`,
        'branch', { field: 'majorNPCs', value: [...declared, ...missing], instruction: `Put ${missing.join(', ')} on stage in this branch (majorNPCs, the exact names of their NPC records), or take ${missing.length === 1 ? 'them' : 'those names'} out of the deed's witnesses.` });
    }
  });
  return out;
}

/**
 * A quest's deeds: in a scene that carries one, every branch has one (players walk only one branch); and the whole
 * quest (its scenes from scene 1, at least 2) has at least deedCountFor(scenes) scenes with one. A shortfall is reported
 * at a section of the scene that suits it best: spaced from the scenes that already have one, even scene numbers
 * first, then the earliest. Exact facts only: whether a deed is set, counts, scene numbers and the quiet flag.
 */
function deedQuestChecks(list, addr, options = {}) {
  const out = [];
  if (!list.length) return out;
  const scenes = list.map((sc) => {
    const brs = branchesOf(sc);
    return { n: sc.sceneNumber, brs, with: brs.map((br) => sectionsOf(br).some(hasDeed)), broken: brs.map((br) => brokenDeedIndex(sectionsOf(br)) !== null) };
  });
  const newDeed = (instruction) => ({ field: 'deed', value: { ...DEED_TEMPLATE }, instruction });
  scenes.forEach((s) => {
    const first = s.with.indexOf(true);
    if (s.brs.length < 2 || first < 0) return;
    const sibling = sectionsOf(s.brs[first]).findIndex(hasDeed);
    s.brs.forEach((br, bi) => {
      const secs = sectionsOf(br);
      if (s.with[bi] || !secs.length) return;
      issue(out, 'FLOW_NO_DEED', addr.section(s.n, bi, brokenDeedIndex(secs) ?? deedSiteIndex(secs, sibling)),
        `Scene ${s.n} has a kind-or-cruel moment in branch #${first} but none in this branch (#${bi}): players walk only one branch, so those who come this way never get the choice.`,
        'section', newDeed('Give one section of this branch a deed of its own: who is at the party\'s mercy, what kindness and cruelty look like there, and who sees it (a beat stages it).'));
    });
  });
  if (options.questStart === false || list.length < 2 || num(list[0].sceneNumber) !== 1) return out;
  const want = deedCountFor(list.length);
  const have = scenes.filter((s) => s.with.some(Boolean)).length;
  if (have >= want) return out;
  const taken = new Set(scenes.filter((s) => s.with.some(Boolean)).map((s) => num(s.n)));
  const free = scenes.filter((s) => !s.with.some(Boolean) && s.brs.some((br) => sectionsOf(br).length));
  // a scene whose deed the game cannot play (FLOW_DEED_UNPLAYABLE) first: rewriting it is the shortest way to the count
  const score = (s) => {
    const m = num(s.n);
    return [s.broken.some(Boolean) ? 0 : 1, taken.has(m - 1) || taken.has(m + 1) ? 1 : 0, m % 2 === 0 ? 0 : 1, m];
  };
  const byScore = (a, b) => {
    const x = score(a);
    const y = score(b);
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || x[3] - y[3];
  };
  for (let k = have; k < want && free.length; k++) {
    free.sort(byScore);
    const s = free.shift();
    taken.add(num(s.n));
    const bi = s.broken.some(Boolean) ? s.broken.indexOf(true) : s.brs.findIndex((br) => sectionsOf(br).length);
    const many = s.brs.length > 1 ? ` (and one in each of its other ${s.brs.length - 1} branch${s.brs.length === 2 ? '' : 'es'})` : '';
    issue(out, 'FLOW_NO_DEED', addr.section(s.n, bi, brokenDeedIndex(sectionsOf(s.brs[bi])) ?? deedSiteIndex(sectionsOf(s.brs[bi]))),
      `The quest has ${list.length} scenes and ${have} kind-or-cruel moment${have === 1 ? '' : 's'}: about one every other scene (${want} here) lets the players show who they are, and the people who see it remember. Scene ${s.n} has none.`,
      'section', newDeed(`Give scene ${s.n} a deed${many}: someone or something at the party's mercy that grows from the story, a beat that stages it, what kindness and cruelty look like and what follows each, and the NPCs on stage who see it.`));
  }
  return out;
}

/**
 * Witnesses of a deed with no NPC record of that exact name: [{ name, near }] (near = the record's name when it differs
 * only in case). Exact names: the game finds witnesses by name (wg validate DEED_WITNESS_UNKNOWN).
 */
function unknownDeedWitnesses(deed, recordNames) {
  const names = texts(recordNames);
  const exact = new Set(names);
  const byLower = new Map(names.map((x) => [x.toLowerCase(), x]));
  return texts(obj(deed).witnesses).map((w) => w.trim()).filter((w) => w && !exact.has(w))
    .map((w) => ({ name: w, near: byLower.get(w.toLowerCase()) || null }));
}

/** Scene N-1 → N: the setup exists. (Whether it picks up from how the previous scene ended is the judge's.) */
function handoffChecks(br, bi, prevScene, n, addr) {
  const out = [];
  const setup = str(obj(br.sceneEntry).narrativeSetup);
  if (!setup) {
    issue(out, 'FLOW_HANDOFF_MISSING', addr.branch(n, bi),
      `No sceneEntry.narrativeSetup: the GM cannot pick up from where scene ${prevScene.sceneNumber} left the party.`,
      'branch', { field: 'sceneEntry.narrativeSetup', instruction: 'Describe the starting moment of section 1, picking up from the previous scene\'s exit.' });
    return out;
  }
  return out;
}

/**
 * Scene N → N+1, the way the game routes (server.js: a next-scene branch whose condition equals the outcome, trimmed
 * and lower-cased, else branch 0): every outcome of scene N leads into a branch of scene N+1. Exact strings only.
 * The other direction (a condition no outcome produces) is the core's CONDITION_UNREACHABLE.
 */
function routingChecks(scene, next, addr) {
  const out = [];
  const n = num(scene.sceneNumber);
  if (!isObj(next) || num(next.sceneNumber) !== n + 1) return out;
  const nextBranches = branchesOf(next);
  if (nextBranches.length < 2) return out; // one branch takes every outcome
  const conditions = new Set(nextBranches.map((b) => str(b.condition).toLowerCase()).filter(Boolean));
  const seen = new Set();
  branchesOf(scene).forEach((br, bi) => {
    for (const o of arr(br.outcomes)) {
      const value = typeof obj(o).value === 'string' ? o.value.trim() : '';
      const key = value.toLowerCase();
      if (!value || seen.has(key)) continue;
      seen.add(key);
      if (conditions.has(key)) continue;
      issue(out, 'FLOW_OUTCOME_UNROUTED', addr.branch(scene.sceneNumber, bi),
        `Outcome "${value}" leads nowhere: none of the ${nextBranches.length} branches of scene ${n + 1} takes it as its condition, so the game falls back to branch A there.`,
        'branch', { field: 'outcomes', instruction: `Give a branch of scene ${n + 1} the condition "${value}", or use the outcome values the branches of scene ${n + 1} take.` });
    }
  });
  return out;
}

/**
 * A new NPC in every section, or a later branch whose cast reuses nobody; and NPCs who appear in written beats
 * while majorNPCs is empty (exact NPC names, matched as the cast tracking matches them).
 */
function castChecks(br, bi, si, n, cast, addr) {
  const out = [];
  const c = cast.branches.get(`${num(n)}#${bi}`);
  if (!c) return out;
  const secs = sectionsOf(br);
  if (!declaredNames(br).length && c.cast.length && secs.some((s) => !isOutlineSection(s))) {
    const names = c.cast.slice(0, 8);
    issue(out, 'FLOW_NPCS_UNLISTED', addr.branch(n, bi),
      `${names.join(', ')} appear${names.length === 1 ? 's' : ''} in this branch, but its majorNPCs is empty: the game stages nobody here, shows no portrait when they speak, and records no appearance for them in this scene.`,
      'branch', { field: 'majorNPCs', value: names, instruction: 'List everyone who appears in this branch in majorNPCs, by the exact name of their NPC record.' });
  }
  const introducing = c.sections.filter((x) => x.length).length;
  const newCast = [...c.sections.flat(), ...c.branchOnly];
  const establishedBefore = si > 0 && [...cast.branches.entries()].some(([k, v]) => Number(k.split('#')[0]) < num(n) && v.cast.length);
  // scene 1 meets its cast; later (or longer) branches should mostly reuse it
  if (secs.length >= 3 && introducing === secs.length && (si > 0 || secs.length >= 4)) {
    issue(out, 'FLOW_NPC_CHURN', addr.branch(n, bi),
      `Every section introduces a new NPC (${newCast.slice(0, 5).join(', ')}): the party never gets to know anyone.`,
      'branch', { field: null, instruction: 'Bring back someone already met instead of inventing a new face for each section.' });
  } else if (establishedBefore && newCast.length && !c.reused.length) {
    issue(out, 'FLOW_NPC_CHURN', addr.branch(n, bi),
      `Introduces ${newCast.slice(0, 4).join(', ')} but reuses nobody from earlier scenes.`,
      'branch', { field: null, instruction: 'Give an established NPC a role here (an ally, a rival, a witness) so the story feels connected.' });
  }
  return out;
}

module.exports = {
  checkQuestFlow,
  checkBranchFlow,
  analyzeCast,
  castIndex,
  beatsOf,
  sentences,
  serverAddresses,
  branchesOf,
  sectionsOf,
  formatFix,
  renderFixes,
  CAST_LIMITS,
  // n87 kind-or-cruel moments
  deedCountFor,
  hasDeed,
  unknownDeedWitnesses,
  DEED_TEMPLATE,
};
