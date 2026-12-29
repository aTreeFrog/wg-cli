// GENERATED from lib/story/sectionSpec.js by packages/wg-cli/scripts/snapshots.js: do not edit here.
// Edit lib/story/sectionSpec.js, then run: node packages/wg-cli/scripts/snapshots.js --write
/**
 * lib/story/sectionSpec.js
 *
 * THE section spec for every W&G story generator (skeleton, quest breakdown,
 * branch writer, add-branch, edit tools, schemas). One set of numbers, one set
 * of rule texts — change them here and every prompt follows.
 *
 * How the GM plays a section (the model this content is written for):
 *  - the GM plays ONE section at a time;
 *  - a section's `content` is an ordered list of BEATS, one per array entry,
 *    each ending with exactly one "DM: STOP HERE — [question]"; the GM reveals
 *    at most one beat per turn, when the player's action calls for it (a turn
 *    that only asks a question gets an answer, not a beat), and the players
 *    react in between;
 *  - a section cannot complete before `estimatedTurns.min` story turns;
 *  - on transition the GM leads into the next section's `entryCondition` in a
 *    short sentence of its own. `completionNarrative` is not read out: it is
 *    kept as a fact about how the section ended (lib/gm/pacingState.js).
 *
 * The numbers:
 *  - 3-5 sections per branch (default 4); a user-configured count always wins;
 *  - 2-5 beats per section play and pass the checks (default 4; pace fast = 2, normal = 4, slow = 5). n91: a
 *    2-beat section is a whole section (the guest demo's shape; Moonfall Warren's sections are 2 beats);
 *  - what the AI builder writes depends on the world's text style (lib/story/textStyle.js, builderBeats):
 *    'simple' (the default) 2-3 beats, 'rich' 3-5 as before;
 *  - estimatedTurns = { min: beats + 1, max: 2 × beats }
 *      2 beats → 3-4 turns, 3 beats → 4-6, 4 beats → 5-8, 5 beats → 6-10;
 *  - a scene runs the sum of its sections: 4 sections × 4 beats ≈ 20-32 turns.
 *
 * Pure module (no I/O, no LLM). Exports numbers, helpers and prompt texts.
 */

'use strict';

const STOP_MARKER = 'DM: STOP HERE';

const SECTIONS_PER_BRANCH = Object.freeze({ min: 3, max: 5, default: 4 });
// What a section may hold, in any world: the checks (structureChecks BEAT_COUNT, storyChecks FLOW_BEAT_COUNT) read this
const BEATS_PER_SECTION = Object.freeze({ min: 2, max: 5, default: 4 });
const PACE_BEATS = Object.freeze({ fast: 2, normal: 4, slow: 5 });

/**
 * What the AI builder's planner and writer are asked for, by the world's text style (lib/story/textStyle.js). Both
 * ranges sit inside BEATS_PER_SECTION. 'rich' is the range the builder always used; 'simple' is the demo's shape.
 * Simple is fewer beats, not a faster story: quiet sections and GM_RHYTHM's room per section stay as they are.
 */
const BUILDER_BEATS = Object.freeze({
  rich: Object.freeze({ min: 3, max: 5, default: 4 }),
  simple: Object.freeze({ min: 2, max: 3, default: 3 }),
});
const SIMPLE_PACE_BEATS = Object.freeze({ fast: 2, normal: 3, slow: 3 });

/** The builder's beat range for a text style; anything but 'simple' is the range it always used. */
function builderBeats(textStyle) {
  return textStyle === 'simple' ? BUILDER_BEATS.simple : BUILDER_BEATS.rich;
}

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

// The most turns a beat may have where people talk: past estimatedTurns.max the game moves on by itself
const TALK_TURNS_PER_BEAT = 4;

/** estimatedTurns for a section with `beats` beats: min = beats + 1, max = 2 × beats. */
function turnsForBeats(beats) {
  const b = Math.max(1, Math.round(Number(beats) || BEATS_PER_SECTION.default));
  return { min: b + 1, max: 2 * b };
}

/** Beats for a pace ('fast' | 'normal' | 'slow'); unknown / 'auto' → default. A simple world's paces stay within 2-3. */
function beatsForPace(pace, { textStyle } = {}) {
  if (textStyle === 'simple') return SIMPLE_PACE_BEATS[pace] || BUILDER_BEATS.simple.default;
  return PACE_BEATS[pace] || BEATS_PER_SECTION.default;
}

/** estimatedTurns for a pace. */
function turnsForPace(pace) {
  return turnsForBeats(beatsForPace(pace));
}

/**
 * Planned beats for a section plan: explicit `beats`, else derived from an
 * estimatedTurns range (old 6-12 plans → 5, new 5-8 → 4, 3-4 → 2). With a text
 * style, clamped to what the builder writes in that style (builderBeats: simple 2-3,
 * rich 3-5); without one, to what plays (2-5), so a fast section of 2 beats (3-4
 * turns) reads back as 2.
 */
function beatsForPlan(plan, { textStyle } = {}) {
  const { min, max, default: fallback } = textStyle ? builderBeats(textStyle) : BEATS_PER_SECTION;
  if (plan && Number.isFinite(Number(plan.beats)) && Number(plan.beats) > 0) {
    return clamp(Math.round(Number(plan.beats)), min, max);
  }
  const t = plan && plan.estimatedTurns;
  if (t && Number(t.max) > 0) {
    return clamp(Math.round(Number(t.max) / 2), min, max);
  }
  return fallback;
}

/** Player-turn budget of a scene with `sectionCount` sections of `beats` beats each. */
function sceneTurnBudget(sectionCount, beats = BEATS_PER_SECTION.default) {
  const n = Math.max(1, Number(sectionCount) || SECTIONS_PER_BRANCH.default);
  const t = turnsForBeats(beats);
  return { min: n * t.min, max: n * t.max };
}

/**
 * The dramatic role of section `index` of `count` — sections are acts of ONE
 * scene: set up → complicate → reveal → climax. Only the last one resolves.
 */
function sectionRole(index, count) {
  if (count <= 1) {
    return { key: 'complete', label: 'COMPLETE ARC', text: 'Set up the situation, complicate it once, then resolve the branch objective.' };
  }
  if (index === 0) {
    return { key: 'setup', label: 'SET-UP', text: 'Hook the party into the situation: where they are, who is here, what those people want, and the first clue or pressure. Do NOT resolve anything yet.' };
  }
  if (index === count - 1) {
    return { key: 'climax', label: 'CLIMAX', text: 'The peak of the scene: the problem built up in the earlier sections comes to a head, the branch objective is resolved, and the final choice leads into the scene outcomes.' };
  }
  if (index === 1) {
    return { key: 'complication', label: 'COMPLICATION', text: 'The SAME problem escalates as a consequence of the set-up: a new obstacle, a cost, a rival move, or a twist. Do NOT resolve the branch objective.' };
  }
  return { key: 'reveal', label: 'REVEAL / REVERSAL', text: 'Something hidden comes to light (earned through play, not dumped) and raises the stakes for the climax. Do NOT resolve the branch objective.' };
}

// ---------------------------------------------------------------------------
// Beats: THE marker, THE splitter, THE count. The live game (lib/gm/beats.js),
// the generators' checks (./continuity.js), the world builder's story checks
// and flow view (lib/author/storyCraft.js, storyChecks.js, flowView.js) and the
// wg CLI (a vendored copy) all use these, so they always agree on how many
// beats a section has (and so on its estimatedTurns).
// ---------------------------------------------------------------------------

/** "DM: STOP HERE", "**DM: STOP HERE**", "[DM: STOP HERE]", "DM - STOP HERE", "dm — stop here", … */
const STOP_MARKER_RE = /[*_[(]*\s*DM\s*[:\-–—]\s*STOP\s+HERE\s*[*_\])]*/i;

function stopMarkerGlobal() {
  return new RegExp(STOP_MARKER_RE.source, 'gi');
}

/** Stop markers in a string (any accepted variant). */
function countStopMarkers(text) {
  if (typeof text !== 'string') return 0;
  const m = text.match(stopMarkerGlobal());
  return m ? m.length : 0;
}

/** The non-empty string blocks of a section's `content` (a string is one block; anything else is skipped). */
function contentBlocks(content) {
  return (Array.isArray(content) ? content : [content]).filter((b) => typeof b === 'string' && b.trim().length > 0);
}

const squash = (t) => String(t || '').replace(/\s+/g, ' ').trim();

/** One content block -> its beats: split at every marker; the text after the last marker is one more beat; never zero beats. */
function splitBlock(block) {
  const out = [];
  const re = stopMarkerGlobal();
  let rest = block;
  let guard = 0;
  while (rest.length > 0 && guard++ < 200) {
    re.lastIndex = 0;
    const m = re.exec(rest);
    if (!m) {
      if (squash(rest)) out.push({ text: squash(rest), question: '', raw: rest.trim() });
      break;
    }
    const before = rest.slice(0, m.index);
    const after = rest.slice(m.index + m[0].length);
    // The question runs to the end of its line, or to the end of its sentence
    // when another marker follows on the same line.
    const lineEnd = after.indexOf('\n');
    const line = lineEnd === -1 ? after : after.slice(0, lineEnd);
    const qm = STOP_MARKER_RE.test(line)
      ? after.match(/^[ \t:\-–—]*([^?.!\n]*[?.!]?)/)
      : after.match(/^[ \t:\-–—]*([^\n]*)/);
    const question = squash(qm ? qm[1] : '').replace(/^[\s:\-–—]+/, '').trim();
    const text = squash(before);
    if (text || question) out.push({ text, question, raw: before.trim() });
    rest = after.slice(qm ? qm[0].length : 0);
  }
  if (!out.length) {
    // a block that is only a marker is still one beat (the GM pauses there)
    const bare = block.replace(stopMarkerGlobal(), ' ');
    out.push({ text: squash(bare), question: '', raw: bare.trim() });
  }
  return out;
}

/**
 * THE beat splitter. A section's `content` is an ordered list of beats the GM
 * reveals one at a time: every non-empty content entry is at least one beat;
 * an entry with stop markers is split at each marker (the rest of the
 * marker's line is that beat's question) and text after its last marker is
 * one more beat. Older content with a single marker at the end of the section
 * therefore still counts one beat per entry.
 * @param {string[]|string} content
 * @returns {{ index: number, text: string, question: string, raw: string }[]}
 *   text: the beat without its marker and question, whitespace collapsed; raw: the same, line breaks kept
 */
function splitContentBeats(content) {
  const beats = [];
  for (const block of contentBlocks(content)) beats.push(...splitBlock(block));
  return beats.map((b, i) => ({ index: i + 1, ...b }));
}

/** THE beat count of a section's `content` (= splitContentBeats(content).length): at least one per non-empty entry, one per marker. */
function countBeats(content) {
  return splitContentBeats(content).length;
}

/** Turn budget phrase for the builder's prompts, e.g. "4 sections × 3-5 beats ≈ 16-40 player turns" (the style's range). */
function sceneBudgetText(sectionCount, { textStyle } = {}) {
  const { min, max } = builderBeats(textStyle);
  const lo = sceneTurnBudget(sectionCount, min);
  const hi = sceneTurnBudget(sectionCount, max);
  return `${sectionCount} section${sectionCount === 1 ? '' : 's'} × ${min}-${max} beats ≈ ${lo.min}-${hi.max} player turns`;
}

const turnExample = (beats) => `${turnsForBeats(beats).min}-${turnsForBeats(beats).max}`;
/**
 * The turn rule with its examples, for the builder's prompts: from the style's smallest section (n91: a simple world's
 * starts at 2 beats; a rich one, and TURN_RULE_TEXT, at 3 as always).
 */
function turnRuleText(textStyle) {
  const from = builderBeats(textStyle).min;
  const examples = [];
  for (let b = from; b <= BEATS_PER_SECTION.max; b += 1) examples.push(b === from ? `${b} beats → ${turnExample(b)} turns` : `${b} beats → ${turnExample(b)}`);
  return `estimatedTurns: min = beats + 1, max = 2 × beats (${examples.join(', ')})`;
}
const TURN_RULE_TEXT = turnRuleText('rich');

/** How the GM paces beats: the line every writer puts in dmInstructions (authored content: new builds only). */
// The waiting clause up to n66; campaigns built before it still carry it (lib/gm/legacyContent.js reads it the new way)
const OLD_WAIT_CLAUSE = 'if the player waits or does nothing, the world moves: reveal the next beat';
// With GM_RHYTHM on, the GM reads OLD_WAIT_CLAUSE as this (lib/gm/legacyContent.js
// calmWaitClause), in every campaign, old and new; the builders keep writing the line as it was, so GM_RHYTHM alone
// switches the gentle wait on and off
const WAIT_CLAUSE = 'if the player waits or does nothing, nudge gently first (a small detail, someone here speaks up) and reveal the next beat if they wait again';
const DM_BEAT_PACING_TEXT = `Reveal at most one beat per turn, in order, and only when the player's action calls for it; if the player only asked a question, answer it and WAIT; ${OLD_WAIT_CLAUSE}; after a beat, STOP and WAIT for the players`;

/** The player acts, the beat answers: a beat never plays the player's move for them. */
const BEAT_AGENCY_RULE_TEXT = `Beats describe the world's response and what the players see; they NEVER state what the player decides or does. "You step out into the bazaar" is fine once the player chose to go there; "You turn the key and push open the door", "You attack", "You pick up the map", "You leap the gap" are not: stop before the move and let the question ask for it. A thing the party can keep lies where they can see it ("the key lies on the desk"), or an NPC hands it over ("Mira presses the key into your hand").`;

/**
 * Canonical section rules for the branch WRITER (the call that writes beats).
 * @param {number} [sectionCount]
 */
function sectionSpecText(sectionCount, { textStyle } = {}) {
  const beats = builderBeats(textStyle);
  return `=== SECTION SPEC (one spec — follow it exactly) ===
- This branch has ${sectionCount ? `${sectionCount} sections` : `${SECTIONS_PER_BRANCH.min}-${SECTIONS_PER_BRANCH.max} sections`}. Sections are ACTS OF ONE SCENE: they escalate one situation and hand off to each other. They are NOT separate mini-adventures.
- "content" = ${beats.min}-${beats.max} BEATS, one array entry per beat, in play order. The GM reveals at most one beat per turn, when the player's action calls for it, and the players react in between.
- Each beat is ONE concrete, playable moment (max ~120 words): what is here, who is here and what they want (with a line of dialogue when an NPC speaks), what the players can do (1-2 concrete hooks), and what changes when they act. It is NOT a summary of the section's arc.
- ${BEAT_AGENCY_RULE_TEXT}
- Each beat ends with exactly one "${STOP_MARKER} — [one specific question to the players]". No other "${STOP_MARKER}" inside a beat. Do not label beats ("Beat 1").
- ${turnRuleText(textStyle)}.
- exitCondition = the specific in-fiction event that lands this section's core beat (e.g. "The party learns the harbormaster forged the manifest"). Never a count of player interactions.
- entryCondition (sections 2+) picks up EXACTLY where the previous section's exitCondition left off: same place, same people, the consequence of what just happened.
- completionNarrative = 1-2 sentences bridging this section's exit into the next section's entryCondition. null ONLY on the last section.
- Only the LAST section resolves the branch objective. Earlier sections set up, complicate and reveal; their final beat lands their core beat and points at the next section.`;
}

/** Continuity-over-variety rules (writer + skeleton). */
const FLOW_RULES_TEXT = `=== STORY FLOW (continuity beats variety) ===
- Run the scene like a good tabletop session: one situation that develops, not a string of unrelated encounters.
- Reuse the NPCs, places, objects and clues already introduced (in earlier sections or the previous scene) before inventing new ones. Introduce at most one new named NPC per section, and only when the story needs one.
- Exposition is EARNED: secrets and backstory come out through what the players do (a question asked, an object examined, a deal struck), never as a lecture in the first beat.
- Escalate: each section raises the stakes of the SAME problem. Pacing may breathe (a quiet beat after a tense one), but every beat follows from the one before.
- Variety of activity (combat / social / exploration ...) is a SOFT preference. Never break the logic of the story to force a different pillar or tone.`;

/** dmInstructions rules (writer). */
const DM_INSTRUCTION_RULES_TEXT = `"dmInstructions" = 3-5 short DM-only bullets: "PRIMARY GOAL: [the core beat this section must land]"; "${DM_BEAT_PACING_TEXT}"; how to handle 1-2 likely player approaches (story-wise); what NOT to reveal early; "Section complete when: [the exitCondition event, as one sentence]".`;

/**
 * Player-hook rule: the quest's first scene (and any scene that assumes prior
 * knowledge) must tell the players what their characters know.
 * @param {boolean} isFirstScene
 */
function playerHookText(isFirstScene) {
  const always = `- If ANY beat assumes the characters already know, carry or want something (a patron who sent them, an item they were given, a mission, a debt, a deal), that fact MUST be established up front in sceneEntry.requiredContext and sceneEntry.narrativeSetup (or come from the previous scene hand-off). Never assume it.`;
  if (!isFirstScene) {
    return `=== PLAYER KNOWLEDGE ===\n${always}`;
  }
  return `=== PLAYER HOOK (REQUIRED — this is the quest's FIRST scene) ===
The players know nothing yet. Tell them, in the fiction, what their characters know:
- WHO sent or hired them (or why they came on their own), WHAT they carry for this job (a letter, a token, a map, a payment), and WHAT they want here.
- defaultOpeningMessage: 2-3 sentences — where they are AND why they are here (who sent them / what they carry / what they want) — then "What do you do?".
- sceneEntry.narrativeSetup weaves the same hook into the opening, and sceneEntry.requiredContext lists it as plain facts ("The party was sent by …", "The party carries …", "The party wants …").
- The first beat of section 1 lets the GM establish the hook in play before anything else happens.
${always}`;
}

/**
 * Section rules for SKELETON / quest-breakdown prompts (they plan sections,
 * they don't write beats).
 * @param {number|string} sectionCountLabel - e.g. 4 or "3-5"
 */
function skeletonSectionRulesText(sectionCountLabel, { textStyle } = {}) {
  const n = Number(sectionCountLabel);
  const budget = Number.isFinite(n) && n > 0 ? ` (${sceneBudgetText(n, { textStyle })})` : '';
  const beats = builderBeats(textStyle);
  return `- ${sectionCountLabel} sections per branch${budget}. Each section will be played as ${beats.min}-${beats.max} beats (one GM turn each); ${turnRuleText(textStyle)}. Default: ${beats.default} beats → estimatedTurns { "min": ${turnsForBeats(beats.default).min}, "max": ${turnsForBeats(beats.default).max} }.
- Sections are ACTS OF ONE SCENE: section 1 SETS UP (hook, situation, people, what they want); middle sections COMPLICATE and REVEAL (the same problem escalates); the LAST section is the CLIMAX and is the ONLY one that resolves the scene objective.
- sectionIntent names the section's core beat (the one thing that must happen), the NPCs involved and what they want, and the players' choices.
- exitCondition = the specific in-fiction event that lands that core beat (never "section complete" or a count of interactions); the next section's entryCondition picks up exactly there (same place, same people, the consequence).
- Reuse NPCs, places and clues from earlier sections and scenes before inventing new ones.
- Vary what players DO across sections when it fits the story — but story logic always wins over variety.`;
}

// Quiet moments (n66). The AI build plans one breather section per scene
// (quiet: true) and writes it as one; the GM plays it as one (lib/gm/rhythm.js). BUILDER_QUIET_SECTIONS=0 turns the
// planning off (the GM side has its own switch, GM_RHYTHM).
const QUIET_PLAN_RULE_TEXT = '- QUIET MOMENT: mark exactly one section per branch "quiet": true: a breather the story plans, placed after a tense section and never the last one (a camp, a meal, a walk, a safe shop, a talk with a companion, a view worth stopping for). No threat, ambush or ticking clock arrives in it; its intent invites (something to see, someone to talk to, a small thing to find) and its exit is the players choosing to move on. Its pillar is social or exploration, never combat or ambush. Leave "quiet" out of every other section.';
const QUIET_WRITER_TEXT = 'QUIET SECTION (a breather the story planned): no threat, ambush or ticking clock arrives here. Beats are invitations (a detail worth a look, someone who wants to talk, a small thing to find), never dangers; the exit is the players choosing to move on. Let it be calm.';

/** Whether the AI build plans quiet sections (on unless BUILDER_QUIET_SECTIONS is "0"/"false"). */
function quietPlanningOn(env = process.env) {
  const v = String((env && env.BUILDER_QUIET_SECTIONS) || '').trim().toLowerCase();
  return v !== '0' && v !== 'false';
}

module.exports = {
  QUIET_PLAN_RULE_TEXT,
  QUIET_WRITER_TEXT,
  quietPlanningOn,
  STOP_MARKER,
  SECTIONS_PER_BRANCH,
  BEATS_PER_SECTION,
  PACE_BEATS,
  BUILDER_BEATS,
  SIMPLE_PACE_BEATS,
  builderBeats,
  turnRuleText,
  turnsForBeats,
  TALK_TURNS_PER_BEAT,
  beatsForPace,
  turnsForPace,
  beatsForPlan,
  sceneTurnBudget,
  sceneBudgetText,
  sectionRole,
  STOP_MARKER_RE,
  countStopMarkers,
  contentBlocks,
  splitContentBeats,
  countBeats,
  sectionSpecText,
  skeletonSectionRulesText,
  playerHookText,
  FLOW_RULES_TEXT,
  DM_INSTRUCTION_RULES_TEXT,
  DM_BEAT_PACING_TEXT,
  OLD_WAIT_CLAUSE,
  WAIT_CLAUSE,
  BEAT_AGENCY_RULE_TEXT,
  TURN_RULE_TEXT,
};
