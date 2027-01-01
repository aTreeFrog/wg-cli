// GENERATED from lib/story/beatCraft.js by packages/wg-cli/scripts/snapshots.js: do not edit here.
// Edit lib/story/beatCraft.js, then run: node packages/wg-cli/scripts/snapshots.js --write
/**
 * lib/story/beatCraft.js — the builderBeatCraft flag: beats a phone player can read.
 *
 * Long beats are hard to get into:
 *  - a beat is asked to hold the situation, the people, a line of dialogue, 1-2 hook bullets with what each reveals,
 *    what changes, and a closing question, in "max ~120 words", against a GM reply of at most 400 characters;
 *  - the closing question is written into every beat, so GM replies end on one.
 *
 * With the flag on the writer is told something else, in its prompt, system instruction and JSON schema:
 *  - a beat is ONE short message: what changed, one detail, an NPC's words, and it stops;
 *  - what a thing reveals or costs goes in dmInstructions, where the GM keeps it until the player looks or asks;
 *  - a beat ends on the bare marker, and the opening has no closing question.
 *
 * n91, the world's text style (lib/story/textStyle.js). craftFor(textStyle) gives the
 * texts and numbers for one style. 'simple' (every world that has not chosen 'rich') asks for 2-3 beats per section of
 * about 110 characters (160 at most), openings of 140 / 110, plain everyday words, and objectives that say where and
 * why. 'rich' is the texts and numbers from before, word for word (only the labels rule below is new, in every style),
 * and they are also this module's own exports, so a caller that passes no style changes nothing.
 *
 * Nothing here reads what the text means. The writer is told; characters are counted (an exact fact); whether the
 * hooks and stakes survived is for the judge (lib/story/aiReview.js) and for people reading the result.
 *
 * Off by default, per campaign, through lib/gameplay/features.js. With the flag off nothing here is used, and
 * tests/lib/builder-beat-craft-flag-off.spec.js holds that what the builder sends and saves does not change.
 *
 * Pure apart from the feature read: no I/O, no LLM.
 */

'use strict';

const { gameplayFeatureOn } = require('../gameplay/features');
const spec = require('./sectionSpec');

const FLAG = 'builderBeatCraft';

/** The numbers the writer is given. A beat's text is what stands before its marker. */
const LIMITS = Object.freeze({
  beatTarget: 150,
  beatMax: 200,
  firstOpeningMax: 180,
  laterOpeningMax: 140,
  suggestionWords: 6,
});

/** What counts as over the limit on the job report: past this the GM's reply starts over its own cap. */
const OVER_LIMIT_CHARS = 280;

/** A simple world's numbers (n91): shorter beats and openings, so a GM reply of about 250 characters holds one. */
const SIMPLE_LIMITS = Object.freeze({
  beatTarget: 110,
  beatMax: 160,
  firstOpeningMax: 140,
  laterOpeningMax: 110,
  suggestionWords: 6,
});
const SIMPLE_OVER_LIMIT_CHARS = 220;

function beatCraftOn(campaign) {
  return gameplayFeatureOn(FLAG, campaign);
}

const STOP = spec.STOP_MARKER;

/**
 * The agency rule, without the closing question it leans on, and without the base rule's "'You step out into the bazaar'
 * is fine once the player chose to go there": a pre-written beat cannot know what the player chose, and the QA builds of
 * 2026-11-18 still wrote "You pry up the heavy grate" and "you slip past the overseer's gaze".
 */
const BEAT_AGENCY_RULE_TEXT = `Beats are what the world shows and does; they NEVER play the players' move. No beat says what the player characters do, decide or say, not even the move they are most likely to make: not "You pry up the heavy grate", "You slip past the guard's gaze", "You step out into the night", "You descend the ladder", "Crossing the gap, you…". The GM narrates the players' own moves in its reply; the beat starts from what is there once they act ("Under the grate, in the muck, a brass pendant hums blood-red"). What they see, hear or feel is fine ("you hear boots on the stair"), and so is what is done to them ("the floor pitches you into the shaft"). A thing the party can keep lies where they can see it ("the key lies on the desk"), or an NPC hands it over ("Mira presses the key into your hand").`;

/** How a beat ends. */
const BEAT_END_RULE_TEXT = `Each beat ends with exactly one "${STOP}" and NOTHING after it. Never write a closing question ("What do you do?", "How do you…?", "What is your next move?") or a list of options: the chat box is open and the game shows suggestion buttons, so the players know it is their turn. End on what an NPC just said or did, or on a danger moving closer. An NPC may ask something in their own words when they really want an answer.`;

/** n91: a simple world's words. The demo's lines are the model: short sentences anyone reads at a glance. */
const PLAIN_WORDS_RULE_TEXT = 'Plain everyday words, the way the game\'s demo talks: one or two short sentences, no purple prose, no stacked adjectives, no archaic or flowery phrasing. Say what happens.';

/**
 * The NPC record is on a screen the player can open (QuestsSheet: "class • race" under the name, then occupation, personality,
 * backstory), and only secrets is not. Every mystery build read so far wrote "Merchant / Saboteur" there and the crime into the
 * backstory, whatever the beats kept back. The Greymarsh build of 2026-11-17 (rule without class) still wrote the culprit as
 * class "Shadow Mage" 4 times out of 4, occupation "Lord / Mastermind" once, and his henchman's backstory "Works for Lord
 * Blackwood" 3 times out of 3, on an NPC met in scene 2 of 3.
 */
const NPC_PUBLIC_RECORD_RULE_TEXT = `
- Players read an NPC's class (the line under their name), occupation, personality, appearance and backstory on screen as soon as they meet them. Those fields hold only what someone meeting this NPC could know: their public job, reputation and manner. Everything hidden goes in "secrets": what they did, who they secretly work for, a false identity, a plan, a betrayal, a trap, a hidden power or magic. So a saboteur whose guilt is hidden has the class and occupation "Merchant", not "Saboteur" or "Merchant / Saboteur"; a lord secretly behind the crimes is a "Noble", not a "Mastermind" or a "Shadow Mage"; a henchman's backstory never names the boss he secretly serves; and no backstory or personality hints at the crime, the trap or the betrayal.`;

/** The class line of the NPC record under the flag: what they are in public (the example list has no secret-sounding class). */
const NPC_PUBLIC_CLASS_TEXT = '1-3 words only, what they are in public: Fighter, Merchant, Noble, Tribal Elder, Bard, Guard Captain, etc.';

/** The first scene the answer to the quest's question may come out in: the last third. An exact fact of the scene count. */
function firstRevealScene(totalScenes) {
  const total = Number(totalScenes) > 0 ? Number(totalScenes) : 1;
  return total <= 1 ? 1 : Math.min(total, Math.max(2, Math.ceil((total * 2) / 3) + 1));
}

/** May the answer come out in this scene? Unknown scene numbers leave it open rather than guess. */
function revealAllowed(sceneNumber, totalScenes) {
  const scene = Number(sceneNumber);
  if (!(scene > 0) || !(Number(totalScenes) > 0)) return true;
  return scene >= firstRevealScene(totalScenes);
}

/** What this scene may do with the quest's question. Told to the writer and the planner; nothing matches words. */
function revealRuleText({ sceneNumber, totalScenes } = {}) {
  const asks = 'If the quest asks who did it, where something is or what it really is';
  const brief = "The only exception is a culprit the creator's brief itself reveals from the start.";
  if (revealAllowed(sceneNumber, totalScenes)) {
    return `${asks}, the answer may come out in this scene (scene ${Number(sceneNumber) || '?'} of ${Number(totalScenes) || '?'}), if an earlier scene has not already given it. ${LABELS_RULE_TEXT}`;
  }
  return `${asks}, the answer must NOT come out in this scene (scene ${Number(sceneNumber)} of ${Number(totalScenes)}); it can come out from scene ${firstRevealScene(totalScenes)}. A suspect can be on stage acting suspicious, but nobody here says they did it, and no note tells the GM to name them. ${PLAYER_TEXTS_RULE_TEXT} An NPC asked outright deflects or points at the next lead. What a "do not reveal" bullet keeps, no other bullet gives away. ${brief} ${LABELS_RULE_TEXT}`;
}

/**
 * Where the answer leaks besides a beat. The Greymarsh build of 2026-11-18 kept its scene-2 beats mostly vague and still
 * named the culprit in a lore reward's title, the scene exit and one NPC line.
 */
const PLAYER_TEXTS_RULE_TEXT = 'That holds for every text the players see or the next scene is built from: the objective and its title, section names, the opening, the scene exit and its outcomes, and lore rewards (a lore title "Duke Varn\'s Smuggling Ring" names the culprit; "The Noble\'s Seal" does not). No NPC line names them as the one behind it either ("when Duke Varn finds out").';

/**
 * n91, every scene: the labels players read before anything happens never give away what is coming. A section named for
 * its trap spoils the trap. The AI story review flags one with quoted evidence (lib/story/aiReview.js LABEL_SPOILS_TWIST);
 * no code matches the words.
 */
const LABELS_RULE_TEXT = 'LABELS NEVER SPOIL: players read section names, the objective and its title, lore titles and the opening before anything happens. Each names the place, the person or the task, never the trap, ambush, betrayal, twist or who is behind it, even in a scene where the answer comes out: "The Rope Bridge", not "The Bridge Ambush"; "Mira\'s Stall", not "Mira\'s Betrayal".';

/** Planner: what "several suspects" means, so one named suspect is never planned as several. */
const SUSPECTS_RULE_TEXT = 'SUSPECTS: when the brief asks for several suspects, red herrings or false leads, the plan names each suspect and brings each one on screen before the answer comes out, with something that points at them. "Gather clues about several suspects" with one suspect named is one suspect.';

/**
 * Planner: a scene's own objective. The Kharak Dun plan of 2026-11-18 gave scene 1 of 3 the quest's objective word for
 * word, the writer reworded it, and the game showed it under "Objective Complete" when scene 1 ended.
 */
const SCENE_OBJECTIVE_RULE_TEXT = 'SCENE OBJECTIVE: "objective" is what THIS scene achieves, one step toward the quest objective, never the quest objective itself or a rewording of it. The game shows it under "Objective Complete" when this scene ends, so the players would think the quest is done.';

/** The same rule where the scene is not known yet (the schema's static description). */
const REVEAL_RULE_TEXT = 'The answer to the question the quest asks (who did it, where it is, what it really is) stays out of the beats and notes until the last third of the quest\'s scenes. A suspect can be on stage, but nobody says they did it.';

/** The beat-format rules every writer prompt adds to the section spec. */
const BEAT_FORMAT_RULES_TEXT = `=== BEAT FORMAT ===
- Every content entry is a PLAYED beat, in plain sentences: no headings, bullets or bold names in content ("### EXPLORATION HOOKS", "- **The Winch:**"). Players see them on screen.
- Player choices live in the fiction and in dmInstructions: "If the players …" alternatives go in that section's dmInstructions, never as separate content beats (beats are played in sequence), and never as a list of options in a beat.
- dmInstructions never gate completion on a count of interactions or turns ("after N interactions"): "Section complete when: [the exitCondition event, as one sentence]".
- The pillar hook TYPES (Trust Signal, Hidden Agenda, Persuasion Path, Political Tension, Terrain Advantage …) are for you only: never write a type as a name.
- Each outcome is a real fork: the final section offers the choice that leads to it, and each playthrough reaches ONE outcome (never every path in sequence).`;

/**
 * Notes and the plot. The Greymarsh build's scene-1 note said "Do not reveal Blackwood's true innocence", and scene 3 made
 * him the villain: a note must agree with the story, and misdirection is written down as misdirection.
 */
const NOTES_TRUTH_RULE_TEXT = 'A note never calls anyone innocent or guilty against the plan (THE CASE, when there is one); misdirection is written as misdirection: "Players may suspect [name] because …; [name] did not do it: …".';

/** What every section's dmInstructions hold: the place for everything the beats no longer say. */
const DM_INSTRUCTION_RULES_TEXT = `"dmInstructions" = 4-8 short DM-only bullets, up to 25 words each. This is where the clues, secrets and consequences live, so nothing the story needs is lost by keeping beats short: "PRIMARY GOAL: [the core beat this section must land]"; "${spec.DM_BEAT_PACING_TEXT}"; one bullet per thing the beats name: "[The thing]: what looking at it, asking about it or trying it reveals or costs"; how to handle 1-2 likely player approaches (story-wise); what NOT to reveal early; "Section complete when: [the exitCondition event, as one sentence]". ${NOTES_TRUTH_RULE_TEXT}`;

const SUGGESTIONS_RULE_TEXT = `Exactly 3 things the player could do right now, ${LIMITS.suggestionWords} words at most each, each a different kind of action, naming what the opening shows ("Ask Ash when she vanished"). The game shows the first two as buttons, so the first one moves the players toward their goal ("Take Ash's job"). The options live here, not in the opening.`;

const DM_INSTRUCTIONS_EXAMPLE_JSON = [
  '"PRIMARY GOAL: [the core beat this section must land]"',
  `"${spec.DM_BEAT_PACING_TEXT}."`,
  '"[A thing a beat names]: [what looking at it, asking about it or trying it reveals or costs]."',
  '"[Another thing a beat names]: [what it reveals or costs]."',
  '"If players [likely approach A]: [story response]. If they [approach B]: [story response]."',
  '"Do not reveal [the later secret] before [the condition that earns it]."',
  '"Section complete when: [the exitCondition event, as one sentence]."',
].join(',\n        ');

/** The pillar hook block's opening. */
const PILLAR_BLOCK_INTRO_TEXT = `Each beat names 1-2 concrete things the players can act on right now, inside the moment and in plain sentences. What engaging with each reveals or changes goes in dmInstructions. Draw them from the section's pillar types below and spread them across the beats.
The hook TYPES below are your checklist, NOT names: name the thing itself ("the rusted winch", "Mira's trembling hands") — never "Trust Signal", "Hidden Agenda" or any other type.`;

const DM_INSTRUCTIONS_DESCRIPTION =
  "Array of 4-8 short DM-only bullets, up to 25 words each. The clues, secrets and consequences live here: 'PRIMARY GOAL: [the core beat this section must land]'; "
  + `'${spec.DM_BEAT_PACING_TEXT}'; one bullet per thing the beats name: '[The thing]: what looking at it, asking about it or trying it reveals or costs'; how to handle 1-2 likely player approaches (story-wise); `
  + `what NOT to reveal early; 'Section complete when: [the exitCondition event, as one sentence]'. Never require a count of interactions. ${NOTES_TRUTH_RULE_TEXT}`;

const SUGGESTIONS_DESCRIPTION = SUGGESTIONS_RULE_TEXT;

/** The first section's line on what its first beat does. */
function openingSectionLine(isFirstScene) {
  return `- This is the OPENING section — its first beat ${isFirstScene ? 'puts an NPC or an event in front of the players and brings out the PLAYER HOOK in play' : 'shows the direct consequence of the previous scene'} before anything else happens`;
}

/**
 * Lines the build itself adds to a section's dmInstructions, so they reach the GM whatever the writer did. They are fixed
 * text and an exact copy of the campaign's tags, and the only way a builder campaign's tone reaches the GM: nothing in
 * the game's prompts reads Campaign.toneTags. Reply and scene shape stay in the GM lanes' hands; this only says how to read
 * notes written this way.
 */
const NOTES_LINE_TEXT = 'These notes are yours, not a script: say one beat in one short message, in your own words, and keep the rest until the players look or ask. End on what an NPC said or did, or on what is coming, not on a question to the players.';

function toneLine(campaign) {
  const tags = (Array.isArray(campaign && campaign.toneTags) ? campaign.toneTags : [])
    .filter((t) => typeof t === 'string' && t.trim())
    .map((t) => t.trim());
  return tags.length ? `Tone of this story: ${tags.join(', ')}.` : '';
}

/**
 * The fixed lines, on each section of a written branch. Runs once on a new branch: exact strings are not added twice.
 * @returns {Object} the same branch
 */
function addSectionLines(branch, campaign) {
  const sections = branch && Array.isArray(branch.sections) ? branch.sections : [];
  const tone = toneLine(campaign);
  for (const section of sections) {
    if (!section || typeof section !== 'object') continue;
    const list = Array.isArray(section.dmInstructions) ? section.dmInstructions : [];
    section.dmInstructions = [...[tone, NOTES_LINE_TEXT].filter((line) => line && !list.includes(line)), ...list];
  }
  return branch;
}

const round = (n) => Math.round(n);

/** One line for the job's log. */
function formatStats(stats) {
  return `${stats.beats} beats, ${stats.beatChars} chars average, ${stats.beatMaxChars} longest, ${stats.overLimit} over ${stats.limit}, ${stats.beatsWithTextAfterMarker} with text after the marker; opening ${stats.openingChars} chars; dmInstructions ${stats.dmCharsPerSection} chars per section`;
}

/**
 * Everything that depends on the world's text style: its numbers, and the texts that quote them. 'rich' builds the
 * texts as they were before n91, word for word.
 * @param {'simple'|'rich'} textStyle
 */
function buildCraft(textStyle) {
  const simple = textStyle === 'simple';
  const L = simple ? SIMPLE_LIMITS : LIMITS;
  const overLimit = simple ? SIMPLE_OVER_LIMIT_CHARS : OVER_LIMIT_CHARS;
  const BEATS = spec.builderBeats(simple ? 'simple' : 'rich');

  /** How long a beat is, and what it holds. */
  const BEAT_SHAPE_RULE_TEXT = `Players read this on a phone, one chat message at a time, and the GM also has to answer what they just did. So a beat is what ONE short message carries: about ${L.beatTarget} characters, ${L.beatMax} at most, counting everything before the marker.
${simple ? `- ${PLAIN_WORDS_RULE_TEXT}\n` : ''}- Start with what just changed. Give one concrete detail instead of three adjectives, and stop at the hot moment.
- If an NPC is here, they carry the beat: one short line in their own voice that shows what they want. In a section with an NPC in it, at least every other beat has someone speaking.
- Every beat changes the situation: a new obstacle, a cost, a reveal or someone's move. Two beats of the same obstacle are one beat.
- If the danger or the deadline moved, say so in a few words. The stakes stay in the beat.
- Short is not thin. Cut setting description, stacked adjectives, repeated facts and lists of options. Keep the hook, the stakes and the voices.
- What the players can act on is named inside the moment ("the brass sigils", "her locked ledger"), never as a bullet or a bold name. What it reveals or costs when they try it does NOT go in the beat: it goes in dmInstructions.
- An object the party receives is shown or handed over in a beat by its exact name, in the same sentence as the hand-over ("Mira presses the Iron Key into your hand"), and only once in the quest. Never only in dmInstructions.
- A section's last beat lands its exit as what the world does once the players have acted ("The steps snap into a solid ramp"), never as their move ("You strike the fork against the railing").`;

  const BEAT_EXAMPLES_TEXT = `GOOD beats (about ${simple ? '80-140' : '100-160'} characters, each its own message):
- "Pell tugs your sleeve. 'I saw him climb the tower before dawn. Nobody listens to me!'\\n\\n${STOP}"
- "The bell rings a third time. Soot-black handprints climb the beam, still wet, and the crowd is turning on Pell.\\n\\n${STOP}"
BAD beat (a menu with a closing question, and everything at once):
- "The square is crowded with villagers and thick with drifting ash that smells of burnt tallow.\\n\\n- **The Locked Door:** Its lock is new. Forcing it wakes the mayor's guard.\\n- **Pell:** He saw the ringer but fears the crowd.\\n\\n${STOP} — Do you climb, force the lock, or question Pell?"
BAD beat (it plays the players' move): "You pry up the grate and lift out a glowing pendant.\\n\\n${STOP}"
GOOD instead (the world, once they act): "Under the grate, in the muck, a brass pendant hums blood-red.\\n\\n${STOP}"`;

  /**
   * The objective. The game prints it under "Objective Complete" when the scene ends, so a scene that only starts the job
   * must not be worded as the whole job. n91, simple: it says where to go (or what to deal with) and why, in plain words.
   */
  function objectiveRuleText(isFinalScene) {
    const lead = simple
      ? '1 short sentence in plain words, max 15 words: WHERE the players go or what they deal with in THIS scene, and WHY ("Reach the old mill before dark to find the missing miller"), and nothing more. Never name a suspect or culprit the story has not revealed yet, and never the trap or twist waiting there.'
      : '1 short sentence, max 15 words: what THIS scene achieves and nothing more. Hint at the goal without details or outcomes, and never name a suspect or culprit the story has not revealed yet.';
    return `${lead} Never ask for what an earlier scene already settled. The game shows these words under "Objective Complete" when the scene ends, so it must really be done by then.${isFinalScene ? '' : " Never the quest's objective or a rewording of it: this scene is one step toward it."}`;
  }

  /** The planner's own number per section. It replaces estimatedTurns in the schema, so there is no default to copy: turns follow from it. */
  const SECTION_BEATS_DESCRIPTION = `How many times the situation really changes in this section, from ${BEATS.min} to ${BEATS.max}. One obstacle, one crossing or one exchange is ${BEATS.min}. Use ${BEATS.max} only for a set piece that keeps changing. A scene mixes them: do not give every section the same number.`;

  /**
   * What the planner is told. The writer cannot keep a secret the plan's own section exit gives away, and its beat count
   * comes from the plan's estimatedTurns (lib/story/sectionSpec.js beatsForPlan), so both are decided here.
   */
  function planRulesText({ sceneNumber, totalScenes } = {}) {
    const here = revealRuleText({ sceneNumber, totalScenes });
    const planning = revealAllowed(sceneNumber, totalScenes) ? '' : ' Sections here offer suspects and clues: no sectionIntent, exitCondition, outcome or objective says who did it.';
    // (the final scene's objective may be the quest's goal; an unknown scene count keeps the rule)
    const finalScene = Number(sceneNumber) > 0 && Number(totalScenes) > 0 && Number(sceneNumber) >= Number(totalScenes);
    return [
      `- THE QUEST'S QUESTION: ${here}${planning}`,
      `- ${SUSPECTS_RULE_TEXT}`,
      ...(finalScene ? [] : [`- ${SCENE_OBJECTIVE_RULE_TEXT}`]),
      `- SECTION LENGTH: every section declares "beats": ${SECTION_BEATS_DESCRIPTION}`,
    ].join('\n');
  }

  /** The text every writer prompt gets in place of the section spec's beat lines. */
  function sectionSpecText(sectionCount, { sceneNumber, totalScenes } = {}) {
    const { min, max } = BEATS;
    return `=== SECTION SPEC (one spec — follow it exactly) ===
- This branch has ${sectionCount ? `${sectionCount} sections` : `${spec.SECTIONS_PER_BRANCH.min}-${spec.SECTIONS_PER_BRANCH.max} sections`}. Sections are ACTS OF ONE SCENE: they escalate one situation and hand off to each other. They are NOT separate mini-adventures.
- "content" = ${min}-${max} BEATS, one array entry per beat, in play order. The GM reveals at most one beat per turn, when the player's action calls for it, and the players react in between. Do not label beats ("Beat 1"), and never summarise the section's arc in a beat.
- ${BEAT_SHAPE_RULE_TEXT}
- ${BEAT_AGENCY_RULE_TEXT}
- ${BEAT_END_RULE_TEXT}
- ${revealRuleText({ sceneNumber, totalScenes })}
- ${spec.turnRuleText(simple ? 'simple' : 'rich')}.
- exitCondition = the specific in-fiction event that lands this section's core beat (e.g. "The party learns the harbormaster forged the manifest"). Never a count of player interactions.
- entryCondition (sections 2+) picks up EXACTLY where the previous section's exitCondition left off: same place, same people, the consequence of what just happened.
- completionNarrative = 1-2 sentences bridging this section's exit into the next section's entryCondition. null ONLY on the last section.
- Only the LAST section resolves the branch objective. Earlier sections set up, complicate and reveal; their final beat lands their core beat and points at the next section.

${BEAT_EXAMPLES_TEXT}`;
  }

  /**
   * The opening: a hook, not a setting. The first scene's opening gives the players their job in its own words: a scene
   * that set the mood and left the job to a later beat read as "not clear what we need to do". Two or three short sentences: Cinema plays one shot per sentence and a storyboard needs three.
   */
  function openingRuleText(isFirstScene) {
    return isFirstScene
      ? `two or three short sentences, ${L.firstOpeningMax} characters at most, that give the players their job: who sent or hired them (or why they came), what they must do or find, and what is at stake or on offer; then what is happening right now or what an NPC says to them. Scenery alone is not an opening ("Dusk falls on the camp. A woman is waiting for you." leaves the players asking what to do): the job is in these words, never left for a later beat. Stop there, with no closing question. Example: "Widow Ash hired you to find her daughter before the snows close the pass. She grips your arm. 'You're late.'"`
      : `one or two sentences, ${L.laterOpeningMax} characters at most, picking up from the previous scene's outcome that leads here: what is happening right now. Mention only events from the hand-off, skip nothing ahead, and stop there, with no closing question.`;
  }

  /**
   * Player-hook rule. The first scene has to tell the players why they are here, in the fewest words.
   * @param {boolean} isFirstScene
   */
  function playerHookText(isFirstScene) {
    const always = `- If ANY beat assumes the characters already know, carry or want something (a patron who sent them, an item they were given, a mission, a debt, a deal), that fact MUST be established up front in sceneEntry.requiredContext and sceneEntry.narrativeSetup (or come from the previous scene hand-off). Never assume it.`;
    if (!isFirstScene) {
      return `=== PLAYER KNOWLEDGE ===\n${always}`;
    }
    return `=== PLAYER HOOK (REQUIRED — this is the quest's FIRST scene) ===
The players know nothing yet. Tell them, in the fiction, what their characters know:
- defaultOpeningMessage is the first thing the player reads: ${openingRuleText(true)}
- sceneEntry.narrativeSetup holds the full hook (who sent them, what they carry, what they want), and sceneEntry.requiredContext lists it as plain facts ("The party was sent by …", "The party carries …", "The party wants …"). The GM reads those; the player does not have to.
- The first beat of section 1 lets the GM bring out the rest of the hook in play, through an NPC, before anything else happens.
${always}`;
  }

  /** The JSON example's beats. */
  const CONTENT_EXAMPLE_JSON = [
    `"[What is here right now, who is here and what they want, in one short message.]\\n\\n${STOP}"`,
    `"[What changes because of what the players did; an NPC reacts, \\"with a line of dialogue\\".]\\n\\n${STOP}"`,
    ...(simple ? [] : [`"[A complication or reveal earned through play that raises the stakes of the SAME problem.]\\n\\n${STOP}"`]),
    `"[The core beat lands: exactly the exitCondition event, pointing at the next section.]\\n\\n${STOP}"`,
  ].join(',\n        ');

  /** Requirement lines of the writer prompt, by their number there. */
  const REQUIREMENT_TEXT = Object.freeze({
    beats: `**Beats**: each section's content has its planned number of beats (${BEATS.min}-${BEATS.max}), ONE beat per entry, each ONE short message of about ${L.beatTarget} characters and ${L.beatMax} at most${simple ? ', in plain everyday words' : ''}, ending with exactly one "${STOP}" and nothing after it`,
    hooks: `**Hooks**: each beat names 1-2 concrete things the players can act on, inside the moment, in the section's pillar style (see PILLAR HOOK TYPES below). What each reveals or costs goes in dmInstructions`,
    dmInstructions: `**dmInstructions**: 4-8 bullets per section: a world, not a script (PRIMARY GOAL; what is true here; who wants what, and how one sees it at once; four to six things one can try here, one bullet per thing the beats name, with what comes of each: a good idea nobody thought of works too, a bad roll brings trouble, never a wall and never a fight by itself; at most one beat per turn and only when the player's action calls for it, then WAIT; what not to reveal early; "Section complete when: [exit event]"). Never a count of interactions, never the suggested replies, and at most one line to be said word for word`,
  });

  /** The schema's descriptions. */
  const CONTENT_DESCRIPTION =
    `Array of ${BEATS.min}-${BEATS.max} BEATS, one array entry per beat, in play order (the GM reveals at most one beat per turn, when the player's action calls for it; players react in between). `
    + `Each beat is ONE short message for a phone screen: about ${L.beatTarget} characters, ${L.beatMax} at most, before the marker. ${simple ? `${PLAIN_WORDS_RULE_TEXT} ` : ''}Start with what just changed, give one concrete detail, let an NPC here speak one short line in their own voice, name what the players can act on inside the moment, and stop at the hot moment. Plain sentences: no bullets, bold names or headings. `
    + `What a thing reveals or costs goes in dmInstructions, not here. Every beat changes the situation: two beats of the same obstacle are one beat. ${REVEAL_RULE_TEXT} Each beat ends with exactly one '${STOP}' and nothing after it: never a closing question or a list of options. Do not label beats. `
    + `${BEAT_AGENCY_RULE_TEXT} `
    + "Earlier beats set up; the final beat lands the section's core beat (its exitCondition) and points at the next section.";

  const OPENING_DESCRIPTION = `The first thing the player reads. In a quest's first scene: ${openingRuleText(true)} In a later scene: ${openingRuleText(false)}`;

  const OBJECTIVE_DESCRIPTION = `In a scene before the quest's last: ${objectiveRuleText(false)} In the quest's last scene: ${objectiveRuleText(true)}`;

  /**
   * Where the writer's section-plan line asks for beats.
   * @param {number} beats
   */
  function sectionBeatsLine(beats, turns) {
    return `- **Beats**: ${beats} → content has ${beats} entries, each ONE short message of about ${L.beatTarget} characters, ending with one "${STOP}" and nothing after it; estimatedTurns { "min": ${turns.min}, "max": ${turns.max} }`;
  }

  /**
   * Exact counts for the job report and for checks: characters per beat, openings, how many are over the limit.
   * A beat's characters are what stands before its marker. `question` counts what stands after it.
   * @param {Object[]} branches
   */
  function beatStats(branches) {
    const beats = [];
    const openings = [];
    let afterMarker = 0;
    let dmChars = 0;
    let sections = 0;
    for (const branch of Array.isArray(branches) ? branches : []) {
      if (!branch || typeof branch !== 'object') continue;
      if (typeof branch.defaultOpeningMessage === 'string' && branch.defaultOpeningMessage) openings.push(branch.defaultOpeningMessage.length);
      for (const section of Array.isArray(branch.sections) ? branch.sections : []) {
        if (!section || typeof section !== 'object') continue;
        sections += 1;
        for (const beat of spec.splitContentBeats(section.content)) {
          beats.push(beat.text.length);
          if (beat.question) afterMarker += 1;
        }
        for (const line of Array.isArray(section.dmInstructions) ? section.dmInstructions : []) {
          if (typeof line === 'string') dmChars += line.length;
        }
      }
    }
    const avg = (list) => (list.length ? round(list.reduce((a, b) => a + b, 0) / list.length) : 0);
    return {
      beats: beats.length,
      beatChars: avg(beats),
      beatMaxChars: beats.length ? Math.max(...beats) : 0,
      overLimit: beats.filter((n) => n > overLimit).length,
      limit: overLimit,
      beatsWithTextAfterMarker: afterMarker,
      openingChars: avg(openings),
      dmCharsPerSection: sections ? round(dmChars / sections) : 0,
    };
  }

  return Object.freeze({
    textStyle: simple ? 'simple' : 'rich',
    LIMITS: L,
    OVER_LIMIT_CHARS: overLimit,
    BEATS,
    BEAT_SHAPE_RULE_TEXT,
    BEAT_EXAMPLES_TEXT,
    objectiveRuleText,
    SECTION_BEATS_DESCRIPTION,
    planRulesText,
    sectionSpecText,
    openingRuleText,
    playerHookText,
    CONTENT_EXAMPLE_JSON,
    REQUIREMENT_TEXT,
    CONTENT_DESCRIPTION,
    OPENING_DESCRIPTION,
    OBJECTIVE_DESCRIPTION,
    sectionBeatsLine,
    beatStats,
  });
}

const RICH = buildCraft('rich');
const SIMPLE = buildCraft('simple');

/** The texts and numbers that do not depend on the style. */
const SHARED = Object.freeze({
  FLAG,
  beatCraftOn,
  openingSectionLine,
  addSectionLines,
  toneLine,
  formatStats,
  BEAT_AGENCY_RULE_TEXT,
  BEAT_END_RULE_TEXT,
  PLAIN_WORDS_RULE_TEXT,
  REVEAL_RULE_TEXT,
  PLAYER_TEXTS_RULE_TEXT,
  LABELS_RULE_TEXT,
  SUSPECTS_RULE_TEXT,
  SCENE_OBJECTIVE_RULE_TEXT,
  NOTES_TRUTH_RULE_TEXT,
  NPC_PUBLIC_RECORD_RULE_TEXT,
  NPC_PUBLIC_CLASS_TEXT,
  firstRevealScene,
  revealAllowed,
  revealRuleText,
  BEAT_FORMAT_RULES_TEXT,
  // the CLI's and the Story Agent's guide quotes these (lib/author/storyCraft.js)
  DM_INSTRUCTION_RULES_TEXT,
  SUGGESTIONS_RULE_TEXT,
  DM_INSTRUCTIONS_EXAMPLE_JSON,
  PILLAR_BLOCK_INTRO_TEXT,
  DM_INSTRUCTIONS_DESCRIPTION,
  SUGGESTIONS_DESCRIPTION,
  NOTES_LINE_TEXT,
});

const CRAFT = Object.freeze({ rich: Object.freeze({ ...SHARED, ...RICH }), simple: Object.freeze({ ...SHARED, ...SIMPLE }) });

/**
 * Every text and number of this module for one text style (lib/story/textStyle.js): 'simple', or anything else for
 * 'rich' (the texts from before n91).
 */
function craftFor(textStyle) {
  return textStyle === 'simple' ? CRAFT.simple : CRAFT.rich;
}

module.exports = {
  ...CRAFT.rich,
  SIMPLE_LIMITS,
  SIMPLE_OVER_LIMIT_CHARS,
  craftFor,
};
