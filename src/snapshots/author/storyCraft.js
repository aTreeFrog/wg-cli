// GENERATED from lib/author/storyCraft.js by packages/wg-cli/scripts/snapshots.js: do not edit here.
// Edit lib/author/storyCraft.js, then run: node packages/wg-cli/scripts/snapshots.js --write
/**
 * lib/author/storyCraft.js
 *
 * STORY CRAFT: how a Wizards & Goblins story is played, and how to write one
 * that flows and reads well on a phone. One source of truth for every writer of W&G content:
 *
 *   - the `wg` CLI (`wg explain story`, AGENTS.md / SKILL.md / llms.txt, and
 *     `wg plan` / `wg flow` / `wg validate` checks): packages/wg-cli vendors a
 *     byte-for-byte copy of this file (scripts/snapshots.js; the contract
 *     tests fail when the copy is stale);
 *   - the in-browser Story Agent (the system-prompt core: storyCraftPrompt);
 *   - how to write WITH the human (WORKFLOW, CO_WRITING): at their pace, one scene at a time, nothing written
 *     before their yes, and how what they ask for becomes something the GM can play;
 *   - lib/author/storyChecks.js (the continuity lint) and flowView.js.
 *
 * THE BEAT RULES ARE THE BUILDER'S. lib/story/beatCraft.js (the builderBeatCraft flag, on in production) holds the
 * numbers and rule texts the AI builder's writer is given: a beat is one short chat message that ends on the bare
 * marker, what a thing reveals or costs lives in dmInstructions, the opening has no closing question, the answer to
 * the quest's question comes out late. This guide quotes those texts and numbers (never a copy of them), so a story
 * an agent writes through the CLI or the Story Agent is held to the same rules as one the builder writes.
 *
 * SELF-CONTAINED on purpose: pure data + pure functions. The only requires are lib/story/sectionSpec.js (THE beat
 * marker, splitter and count: the live game, the generators' checks and the CLI use the same, so they always agree on
 * how many beats a section has) and lib/story/beatCraft.js (its texts and numbers; its feature read is never called
 * here). The CLI vendors both, and beatCraft's lib/gameplay/features.js. Bump STORY_CRAFT_VERSION whenever the
 * guidance or the spec numbers change (agents and checks report the version they used).
 *
 * n91, the world's text style (lib/story/textStyle.js): this guide is written for a 'simple' world, the default
 * (2-3 short beats per section in plain everyday words), and says what a world set to 'rich' writes instead.
 * STORY_SPEC is the simple world's numbers; storySpecFor('rich') gives the rich one's (the checks pick by the world).
 */

'use strict';

const sectionSpec = require('../story/sectionSpec');
const beatCraft = require('../story/beatCraft');

const STORY_CRAFT_VERSION = '2.7.0';

/** The marker that ends a beat. The GM tells one beat, stops here, and lets the players react. */
const BEAT_MARKER = sectionSpec.STOP_MARKER;

// The guide's own texts and numbers: a simple world's (the default). RICH: what a world set to 'rich' gets instead
const CRAFT = beatCraft.craftFor('simple');
const RICH = beatCraft.craftFor('rich');
const BEAT_LIMITS = CRAFT.LIMITS;

/** The numbers the GM is built around, for one text style. Checks and guidance both read these. */
function buildStorySpec(textStyle) {
  const craft = beatCraft.craftFor(textStyle);
  const L = craft.LIMITS;
  return Object.freeze({
  textStyle: craft.textStyle,
  sectionsPerBranch: Object.freeze({ min: sectionSpec.SECTIONS_PER_BRANCH.min, max: sectionSpec.SECTIONS_PER_BRANCH.max }),
  // what plays and passes the checks, in any world
  beatsPerSection: Object.freeze({ min: sectionSpec.BEATS_PER_SECTION.min, max: sectionSpec.BEATS_PER_SECTION.max }),
  // what to write in this style (lib/story/sectionSpec.js builderBeats): simple 2-3, rich 3-5
  writeBeats: Object.freeze({ min: craft.BEATS.min, max: craft.BEATS.max }),
  beatMarker: BEAT_MARKER,
  // estimatedTurns: min ≈ beats + 1 (every beat gets a reaction, plus room to breathe), max ≈ 2 × beats
  turns: Object.freeze({ minOverBeats: 1, maxPerBeat: 2 }),
  bridgeSentences: Object.freeze({ min: 1, max: 2 }),
  // what the server stores when a section has no estimatedTurns (lib/author/ops.js)
  defaultTurns: Object.freeze({ min: 6, max: 10 }),
  // one beat is one short chat message: the characters before its marker (lib/story/beatCraft.js LIMITS)
  beatChars: Object.freeze({ target: L.beatTarget, max: L.beatMax }),
  // a beat longer than this is flagged: past it the GM's reply starts over its own cap (beatCraft OVER_LIMIT_CHARS)
  maxBeatChars: craft.OVER_LIMIT_CHARS,
  // defaultOpeningMessage in the quest's first scene and in a later scene (beatCraft LIMITS)
  openingChars: Object.freeze({ firstScene: L.firstOpeningMax, laterScene: L.laterOpeningMax }),
  // defaultOpeningSuggestions: how many, and the words of each (beatCraft SUGGESTIONS_RULE_TEXT)
  suggestions: Object.freeze({ count: 3, maxWords: L.suggestionWords }),
  // dmInstructions an author writes per section (beatCraft DM_INSTRUCTION_RULES_TEXT); the server's fixed lines are not counted
  dmInstructions: Object.freeze({ min: 4, max: 8, maxWords: 25 }),
  });
}

const STORY_SPECS = Object.freeze({ simple: buildStorySpec('simple'), rich: buildStorySpec('rich') });
/** A simple world's numbers: the default world's, and this guide's. */
const STORY_SPEC = STORY_SPECS.simple;
/** The numbers for a world's text style ('rich', or anything else for 'simple', as lib/story/textStyle.js reads it). */
function storySpecFor(textStyle) {
  return textStyle === 'rich' ? STORY_SPECS.rich : STORY_SPECS.simple;
}
const RICH_SPEC = STORY_SPECS.rich;

/** The turn range a section with `beats` beats should have (lib/story/sectionSpec.js turnsForBeats agrees). */
function expectedTurns(beats) {
  const b = Math.max(1, Math.round(Number(beats) || 0));
  return { min: b + STORY_SPEC.turns.minOverBeats, max: b * STORY_SPEC.turns.maxPerBeat };
}

/**
 * Split a section's `content` into the beats the GM tells one at a time:
 * lib/story/sectionSpec.js splitContentBeats (the live game's split), so
 * `beats.length` is THE beat count (sectionSpec.countBeats). Every non-empty
 * content block is at least one beat; a block is split at each "DM: STOP HERE"
 * (any variant: "DM - STOP HERE", "**DM: STOP HERE**" …), the rest of the
 * marker's line is the beat's `question` (text after the marker, which a beat
 * should not have), and text after the last marker of a block is one more beat.
 * @param {string[]|string} content
 * @returns {{ beats: { text: string, firstLine: string, question: string|null }[], marked: boolean }}
 *   text: the beat without its marker and what follows it; firstLine: its first non-heading line (for display)
 */
function splitBeats(content) {
  const firstLine = (t) => (String(t).split('\n').map((l) => l.trim()).find((l) => l && !/^#+\s*$/.test(l)) || '').replace(/^#+\s*/, '');
  const beats = sectionSpec.splitContentBeats(content).map((b) => ({
    text: b.text,
    firstLine: firstLine(b.raw) || b.question || '',
    question: b.question || null,
  }));
  const marked = sectionSpec.contentBlocks(content).some((c) => sectionSpec.countStopMarkers(c) > 0);
  return { beats, marked };
}

/**
 * Is this dmInstructions line one the server adds itself (lib/story/beatCraft.js addSectionLines: how to read the notes,
 * and the story's tone)? Exact strings: the notes line as written, and the tone line's own fixed opening.
 */
function isServerNoteLine(line) {
  return typeof line === 'string' && (line === beatCraft.NOTES_LINE_TEXT || line.startsWith('Tone of this story: '));
}

/** The first scene the answer to the quest's question may come out in, for a few quest lengths (beatCraft's rule). */
function revealExamples() {
  return [2, 3, 4, 6].map((n) => `scene ${beatCraft.firstRevealScene(n)} of ${n}`).join(', ');
}

const NPC_PUBLIC_RECORD = beatCraft.NPC_PUBLIC_RECORD_RULE_TEXT.replace(/^\s*-\s*/, '');

/**
 * The rules every writer must follow (ids are stable; other tools quote them by id). `rule` is the full rule
 * (AGENTS.md lists them all); `check` is its one line on the guide's review checklist.
 */
const STORY_RULES = Object.freeze([
  { id: 'sections', check: `${STORY_SPEC.sectionsPerBranch.min}-${STORY_SPEC.sectionsPerBranch.max} sections per branch; ${STORY_SPEC.writeBeats.min}-${STORY_SPEC.writeBeats.max} beats per section (${RICH_SPEC.writeBeats.min}-${RICH_SPEC.writeBeats.max} in a world set to "rich"), mixed across the scene.`, rule: `A branch has ${STORY_SPEC.sectionsPerBranch.min}-${STORY_SPEC.sectionsPerBranch.max} sections; a section has ${STORY_SPEC.writeBeats.min}-${STORY_SPEC.writeBeats.max} beats, one per real change of its situation: one obstacle, one crossing or one exchange is ${STORY_SPEC.writeBeats.min}, ${STORY_SPEC.writeBeats.max} when it turns once more. Mix them across a scene. A world set to textStyle "rich" writes ${RICH_SPEC.writeBeats.min}-${RICH_SPEC.writeBeats.max}; anything from ${STORY_SPEC.beatsPerSection.min} to ${STORY_SPEC.beatsPerSection.max} plays.` },
  { id: 'beats', check: `Every beat is one short message in plain everyday words: about ${BEAT_LIMITS.beatTarget} characters, ${BEAT_LIMITS.beatMax} at most, with no "Visual:" lines.`, rule: `A beat is what ONE short chat message carries, read on a phone: about ${BEAT_LIMITS.beatTarget} characters, ${BEAT_LIMITS.beatMax} at most, counting everything before the marker (a world set to "rich": about ${RICH_SPEC.beatChars.target}, ${RICH_SPEC.beatChars.max} at most). ${beatCraft.PLAIN_WORDS_RULE_TEXT} It starts with what just changed, gives one concrete detail, lets an NPC who is here say one short line in their own voice, and stops at the hot moment. Never an arc summary, a list of options, or "Visual:" / "Atmosphere:" lines.` },
  { id: 'labels', check: 'Section names, objectives and their titles, lore titles and openings name a place, a person or a task, never the trap, twist or who is behind it.', rule: `${beatCraft.LABELS_RULE_TEXT} A sectionName is a neutral place name for where the section happens ("The Rope Bridge", "Granny Wren's Kitchen"), never what will happen there ("The Bridge Ambush", "The Ringer Unmasked").` },
  { id: 'end', check: `Every beat ends with one bare "${BEAT_MARKER}": no closing question, no options.`, rule: beatCraft.BEAT_END_RULE_TEXT },
  { id: 'agency', check: "No beat plays the players' move for them; things the party keeps lie in view or are handed over.", rule: beatCraft.BEAT_AGENCY_RULE_TEXT },
  { id: 'notes', check: `${STORY_SPEC.dmInstructions.min}-${STORY_SPEC.dmInstructions.max} dmInstructions per section: PRIMARY GOAL, the pacing line, what each thing the beats name reveals or costs, likely approaches, what not to reveal early, "Section complete when".`, rule: `${beatCraft.DM_INSTRUCTION_RULES_TEXT} Never gate completion on a count of interactions or turns.` },
  { id: 'pacing', check: "The pacing line is in every section's dmInstructions.", rule: `In dmInstructions: "${sectionSpec.DM_BEAT_PACING_TEXT}".` },
  { id: 'intent', check: 'Every section has a sectionIntent.', rule: 'Every section has a sectionIntent: the one thing it must land, who is involved and what they want. The GM reads it on every turn of the section; without one it reads "Intent: N/A".' },
  { id: 'turns', check: 'estimatedTurns: min ≈ beats + 1, max ≈ 2 × beats.', rule: 'estimatedTurns.min ≈ beats + 1 and max ≈ 2 × beats, up to 4 × beats where people talk: the GM cannot complete a section before min turns, so a low min rushes the story, and the game moves on by itself some turns after max.' },
  { id: 'exit', check: 'Every exitCondition is a moment the players cause.', rule: 'exitCondition is the observable moment the section\'s core beat lands, caused by the players. It never happens on its own.' },
  { id: 'entry', check: 'Every entryCondition picks up where the previous exit left off.', rule: 'entryCondition picks up exactly where the previous section\'s exitCondition left off (same people, place, object).' },
  { id: 'bridge', check: 'What players must read on the way into a section stands at the head of its first beat: nobody reads completionNarrative out.', rule: 'completionNarrative is kept as a fact about how the section ended, in a sentence or two (null on the last section): the GM does not read it out, and no player sees it. What they must read on the way into the next section belongs at the head of that section\'s first beat.' },
  { id: 'resolve', check: 'Only the last section resolves the branch objective; only the last scene the quest objective.', rule: 'Only the last section resolves the branch objective; only the last scene resolves the quest objective.' },
  { id: 'lastScene', check: "The quest's last scene finishes the story; in every other scene each outcome leads into the next scene.", rule: 'When the quest\'s last scene ends, the quest ends: its outcomes lead to no scene. So the last scene resolves the quest objective, and a scene that leaves the story unfinished is never the last one: add the next scene (and raise the quest\'s plannedSceneCount) first. In every other scene, each outcome leads into the next scene: that scene has one branch, or a branch whose condition is that outcome.' },
  { id: 'handoff', check: "Each next branch's condition is an outcome of the previous scene, and its setup starts where that scene ended.", rule: 'Scene hand-off: the next branch\'s condition names an outcome of the previous scene, and its sceneEntry.narrativeSetup starts where that scene\'s exit left the party.' },
  { id: 'hook', check: `Scene 1's opening: two or three short sentences, ${BEAT_LIMITS.firstOpeningMax} characters at most, that give the players their job (who sent them, what to do, what is at stake), no question; the full hook in sceneEntry.`, rule: `Scene 1 of a quest tells the players why they are here. Its defaultOpeningMessage, the first thing they read: ${CRAFT.openingRuleText(true)} sceneEntry.narrativeSetup holds the full hook and sceneEntry.requiredContext lists it as plain facts; no beat assumes a patron, item or mission the story has not established.` },
  { id: 'opening', check: `Later openings: ${BEAT_LIMITS.laterOpeningMax} characters at most, no question; ${STORY_SPEC.suggestions.count} suggestions of ${STORY_SPEC.suggestions.maxWords} words at most.`, rule: `A later scene's defaultOpeningMessage: ${CRAFT.openingRuleText(false)} defaultOpeningSuggestions: ${beatCraft.SUGGESTIONS_RULE_TEXT}` },
  { id: 'cast', check: 'majorNPCs lists everyone who appears, by the exact name of their NPC record.', rule: 'majorNPCs names every NPC who appears in the branch, exactly as their NPC record is named: the game stages them, shows their portrait when they speak, and records which scenes they appear in. Every one of them has an NPC record.' },
  { id: 'npcRecord', check: 'NPC records show only public facts; everything hidden is in "secrets".', rule: NPC_PUBLIC_RECORD },
  { id: 'reveal', check: "The answer to the quest's question waits for the last third of its scenes.", rule: `${beatCraft.REVEAL_RULE_TEXT} The last third starts at ${revealExamples()}. Before it, no beat, dmInstructions bullet, sectionIntent, exitCondition, outcome or objective says who did it: an NPC asked outright deflects or points at the next lead.` },
  { id: 'reuse', check: "Established NPCs, places and clues come back before new ones; the climax's needs are planted early.", rule: 'Reuse established NPCs, places and clues before inventing new ones; plant anything the climax needs earlier.' },
  { id: 'earn', check: 'Secrets live in dmInstructions with how to find them.', rule: 'Exposition is earned through play: the truth lives in dmInstructions with how players can find it, never in a paragraph the GM reads out.' },
  { id: 'breathe', check: 'Beats are open moments, not menus.', rule: 'Let scenes breathe: players linger, talk and explore between beats. Beats are open moments the players react to, not menus or forced A-or-B forks: save real forks for the scene\'s outcomes.' },
  { id: 'escalate', check: 'Every beat reveals something, deepens a person or place, or raises the pressure; not every beat raises it.', rule: 'Build, with room to breathe: each beat reveals something, deepens a person or place, or raises the pressure, and not every beat raises it. Pressure builds across a scene toward its peaks (the last beat of a section, the last section of a branch), with quiet stretches between them.' },
  { id: 'quiet', check: 'Every scene but the quest\'s last has a quiet section (quiet: true) among its sections.', rule: 'Quiet moments: in every scene but the quest\'s last, mark one section quiet: true. It is a breather the story plans, after a tense stretch and never the scene\'s last section: a camp, a meal, a walk, a safe shop, a talk with a companion, a view worth stopping for. No threat or clock arrives in it; its beats are invitations (something to see, someone to talk to, a small thing to find) and its exitCondition is the players choosing to move on. Its pillar is social or exploration, never combat or ambush. The game plays it as a breather: the GM brings no new trouble and pushes no dice roll.' },
  { id: 'deed', check: 'About every other scene has a kind-or-cruel moment (a section deed, at least one per quest), in every branch of that scene and never two in one branch: staged in a beat, both ways open, no lecture, its witnesses on stage.', rule: 'Kind or cruel moments: about every other scene of a quest (at least one per quest; in a scene that has one, every branch has one, and never two in a branch) gives one section a `deed`: someone or something at the party\'s mercy that grows from the story (a beaten foe who yields, a captive, a frightened creature, a rival who needs help at a cost). `setup` says who and why it is a real choice, and a beat puts it in front of the players; `kind` and `cruel` say what each way looks like and what follows, and the GM notes carry both. Both ways stay open and the section ends either way. Never label it kind or cruel in player text, and never lecture. `witnesses` are NPCs on stage there (majorNPCs, exact names) who see it and will remember; `remember` is the line each way leaves with them. Never on a quiet section. An item the players may take or refuse there comes from a moment the Game Master answers (a give that is not mandatory), never from the section\'s completionRewards, which the game hands out whatever they chose. The GM judges what the players actually did; the game gives the glow and the XP.' },
]);

/**
 * The collaborative loop: how an agent writes WITH the human. `cli` is the wg command for the step.
 * The human sets the pace: the story is theirs, so nothing is written ahead of their yes, unless they ask for the
 * whole thing at once.
 */
const WORKFLOW = Object.freeze([
  {
    id: 'read',
    step: 'Read before you write: the campaign premise, the quest (objective, start and end context, how many scenes it plans and which one you are writing), the cast, and the neighbouring scenes: where the previous scene leaves the party and what the next one expects.',
    cli: 'wg show <camp> · wg flow quest:<camp>/<map>/<quest> · wg flow scene:<camp>/<map>/<quest>/<n>',
  },
  {
    id: 'talk',
    step: 'Talk story before you outline: say the human\'s idea back in a sentence or two, then ask a few short questions, each with the default you would pick (who the party is, the goal, the tone and look, the set pieces they want, how it ends), and offer 2-3 directions when the idea is open. Keep a short "Decided so far" list, show it as it grows, and build only on what is on it. A new wish changes the list, not just the next scene.',
    cli: 'nothing is written yet',
  },
  {
    id: 'outline',
    step: 'Propose an outline before any content: first the quest as one line per scene, with the question each scene\'s ending answers (its outcomes pick the next scene\'s branch; say which scene is the last and where the twist comes out), then the scene you are about to write: branches (condition, objective) → each section\'s intent and beats (one line each), pillar, entry → exit. Check it against the spec.',
    cli: 'write outline.md (or .json) · wg plan outline.md',
  },
  {
    id: 'confirm',
    step: 'Show the human the outline review and ASK: "Does this flow work? What should change, cut or add?" Wait for their answer. Do not write content until they confirm.',
    cli: 'paste data.review from wg plan',
  },
  {
    id: 'write',
    step: 'Write one scene at a time, at the human\'s pace. Unless they asked for the whole build in one go, show a short TL;DR of each scene and its exact text before you write it (every beat and NPC line, the GM notes, the records it adds), name the choices you made for them, write it only after their yes, and never write ahead of them. When they did ask for it all at once, their one approval of the plan covers every scene: write them in order, with the checks after each. In full: every section with its sectionIntent, short beats that end on the bare marker, 4-8 dmInstructions, an exit the players cause, turns, and in its first beat what they must read on the way in; every branch with majorNPCs, its scene entry and exit, outcomes, the opening and its suggestions; an NPC record for every new NPC; for every fight, an enemy record per foe type (attacks, armorClass, maxHealth) and the enemies list of the branch naming them, or the game cannot start battle mode. Preview every write and show the human what will change.',
    cli: 'wg apply scene.json --dry-run (show data.summary) · wg apply scene.json',
  },
  {
    id: 'check',
    step: 'Check the flow after every scene: fix each story-flow warning (or tell the human why it is intended) and show them the flow. These checks are exact facts only (counts, lengths, blanks, references, routing): they cannot tell whether the story works, so have the human play the scene just written (a test-play link can start right at it) before you call it done. The AI story review (paid) exists only on campaigns that have it turned on, and the checks say whether this one does: never offer it otherwise. It is paid like the art.',
    cli: 'wg validate <camp> · wg flow scene:<…> · wg validate <camp> --strict · wg play scene:<camp>/<map>/<quest>/<n>',
  },
  {
    id: 'iterate',
    step: 'Iterate on feedback with the smallest change: show the new text, preview it (the preview lists the fields that change), write it, and give the play link again. A note on one line is a change to that line, not a rewrite of the scene. Undo is always possible.',
    cli: 'wg set <address> field=value · wg apply fix.json --dry-run · wg history <address> · wg revert <batchId>',
  },
  {
    id: 'credits',
    step: 'Never spend credits without the human\'s OK: images, portraits, music, video, 3D, AI builds and the AI story review are paid. Quote first, say the price, and ask. Words come before art: paint when the human asks for it (a finished scene, or the whole quest at the end), from one quote for everything missing and one yes.',
    // with the wg CLI the human has said at sign-in how many credits may be used: inside that, no price and no question
    cliStep: 'Words come before art: write a scene and play it, then paint it. Inside the credits the human lets you use, just make it, and say now and then what is left. When they are used up, add up everything still to come and ask once, with the number and what it buys. Never press or pay anything for them.',
    cli: 'wg art <camp> · wg credits · used up: wg budget --credits <total> · wg budget --wait',
  },
]);

/**
 * What the human asks for, in game terms: how a wish from the conversation becomes something the AI Game Master can
 * play. Learned writing a world with a human, one scene at a time; every line is a fact of how the game plays.
 */
const CO_WRITING = Object.freeze([
  { id: 'outcomes', rule: 'How a scene decides the next one: every scene\'s ending answers one question (were they seen on the way in? which way do they go in?). Its outcomes are the possible answers. When the scene ends, the game reads the whole chat and picks the outcome whose meaning matches what happened, and the next scene plays the branch whose condition is that outcome. So what the players do in scene 1 picks which version of scene 2 they get. Agree each scene\'s question with the human when you outline it; make its last section bring the answer out in play (the players say which way they go, or the roll shows whether they were seen); and write each meaning as a plain, separate fact of play, so the pick is never a guess.' },
  { id: 'choice', rule: 'A choice the human wants the players to face (down the rum or cork it): offer it as one of the opening\'s suggestions, and write its effect as a named state in a GM note: what it gives, what it costs, and until when ("Rum-Brave until the gate: advantage on Intimidation, disadvantage on Stealth").' },
  { id: 'kindOrCruel', rule: 'A chance to be kind or cruel (spare the poacher or not, free the captive or leave them): ask the human where in the scene it fits and who sees it, offering a default from their story, about every other scene. Write it as that section\'s `deed` (in the CLI: wg explain deeds): a beat sets the table, the GM notes say what follows each way, nothing says which way is right, and either way plays.' },
  { id: 'dice', rule: 'Dice: the game spaces skill rolls a few turns apart (closer in a fight), so plan one key roll per section, with its DC. Other approaches and earlier choices give advantage or disadvantage on that roll instead of rolls of their own, and a clever idea can need no roll at all.' },
  { id: 'split', rule: 'A party split (some walk in as guests, some climb): the whole party plays one branch of each scene, so the crew splits instead. The players choose a way together, NPC companions take the other way offstage, the choice is the scene\'s outcome, and the next scene has a branch for each.' },
  { id: 'true-every-way', rule: 'Whichever way the players go, it reads true: the scene\'s objective, its exit line, the last beat of a section that has a roll, and every completionNarrative (it is kept as what happened). A beat after a roll says what happens either way ("The lantern swings away"); what failure costs goes in a GM note.' },
  { id: 'looks', rule: 'A look the human asks for (a hook for a hand, a wooden leg, a parrot on the captain\'s shoulder): put it in the NPC\'s appearance, which the portrait is painted from, and the world\'s look in the campaign description and prompt, which the paintings follow. Keep it tasteful: the game moderates every write.' },
  { id: 'plant', rule: 'Plant, don\'t spoil: the GM reads every NPC\'s secrets on every turn, so a twist planned for a later scene goes into the secrets when that scene is written. Seed it earlier with a detail nobody explains (a girl singing in a tower) and a GM note that says not to explain it.' },
  { id: 'records', rule: 'A thing the human wants the players to get is an item record, handed over in a beat or a section reward by its exact name. A fight they want is enemy records and the branch\'s enemies list. A crewmate who should come along is in majorNPCs of every scene they are in.' },
  { id: 'moments', rule: 'A moment the human wants the players to see or hear (a door groaning open, a roar in the trees, a fire crackling): a picture moment on that branch, with a sound, asked as a yes/no question about what the players do or see; it fires once. A video of it plays once over the painting. A companion joining or an item changing hands is a story event on the branch, with the exact name.' },
  { id: 'names', rule: 'The campaign\'s id (its slug) is permanent; its display name can change any time. Pick a working title and move on.' },
]);

/** The mistakes that make a W&G story rush, read badly on a phone, or stop making sense. */
const COMMON_MISTAKES = Object.freeze([
  { id: 'closing-question', mistake: 'Closing questions', fix: `"${BEAT_MARKER} — What do you do?", a question to the players at the end of every beat, or an opening that ends on one: the GM repeats it and every reply ends the same way. End each beat on the bare "${BEAT_MARKER}", after what an NPC said or did or a danger moving closer: the chat box and the suggestion buttons already tell the players it is their turn.` },
  { id: 'wall-of-text', mistake: 'Wall-of-text beats', fix: `A beat past ${BEAT_LIMITS.beatMax} characters, or "Visual:" and "Atmosphere:" lines in content: on a phone that is a page to scroll, and the GM's reply runs long. One short message per beat, about ${BEAT_LIMITS.beatTarget} characters. What a place looks like goes in locationDetails and sectionLocation, which the images are painted from (with each section's entryCondition and first beat; never its sectionIntent, so a picture never shows what has not happened yet).` },
  { id: 'self-resolving', mistake: 'Self-resolving sections', fix: 'The exit happens without the players doing anything ("the mayor explains everything"). Make the exit something the players cause: they persuade, find, win, choose.' },
  { id: 'info-dump', mistake: 'Info-dumps', fix: 'A beat that is a paragraph of lore or setting. Keep what changed and one detail in the beat; move the truth into dmInstructions with how it can be discovered (ask, search, persuade, fight).' },
  { id: 'thin-notes', mistake: 'Thin dmInstructions', fix: `Two GM notes per section, or none for the things the beats name: the GM has to invent what the lock, the letter or the stranger reveals. Write ${STORY_SPEC.dmInstructions.min}-${STORY_SPEC.dmInstructions.max} bullets: PRIMARY GOAL, the pacing line, one per thing the beats name, 1-2 likely approaches, what not to reveal early, "Section complete when: …".` },
  { id: 'missing-intent', mistake: 'Sections without an intent', fix: 'No sectionIntent: the GM plays the section blind ("Intent: N/A"). Say what the section must land, who is involved and what they want.' },
  { id: 'arc-summary', mistake: 'Arc summaries as beats', fix: '"The party investigates the village and finds the cult" is a whole section, not a beat. A beat is one moment at one place with someone or something to interact with.' },
  { id: 'forced-forks', mistake: 'Every beat a forced fork', fix: '"Do you take the left door or the right?" in every beat turns play into a menu. Beats are open moments; save real forks for the scene\'s outcomes.' },
  { id: 'empty-cast', mistake: 'Empty cast lists', fix: 'NPCs who speak in the beats but are missing from majorNPCs: nobody is staged, no portrait shows when they talk, and the game never records where they appear. List everyone who appears, by the exact name of their NPC record.' },
  { id: 'npc-churn', mistake: 'A new NPC in every section', fix: 'Bring back someone the party already met. A new NPC must earn their place (they want something from the party).' },
  { id: 'early-reveal', mistake: 'Early reveals', fix: 'The culprit named in scene 1 of 3: in a beat, a note, an objective, a section exit, or the NPC record ("Saboteur" as a class, a backstory that confesses). Keep the answer for the last third of the quest; public fields hold only what anyone meeting the NPC could know, and the rest goes in "secrets".' },
  { id: 'rushing', mistake: 'Rushing', fix: 'estimatedTurns.min below beats + 1, two sections where five beats are needed, or the branch objective resolved in section 2. Give each beat room for a reaction. Notes that order one beat a turn or write the suggested replies ahead do the same: a beat comes when the players move on, and what they try in between gets a reply of its own in which something comes of it.' },
  { id: 'ambush', mistake: 'Fights nobody could avoid', fix: 'Foes who burst in and attack at once, again and again. Let them show up, say what they want and wait for an answer: a good idea works, a doubtful one is a roll, and the fight comes when talking has failed or the players strike first. A sudden attack is for the boss.' },
  { id: 'generic-conditions', mistake: 'Generic conditions', fix: '"Previous section complete", "objective achieved" or "after 3 interactions" tell the GM nothing. Entries and exits are in-fiction moments; estimatedTurns handles the pacing.' },
  { id: 'no-hook', mistake: 'No hook, or an assumed one', fix: 'Scene 1 never says why the party is here, its opening only sets the scene and leaves the job for a later beat, or a beat mentions "your patron" / "the letter you carry" that nobody gave them. Put the job in defaultOpeningMessage itself (who sent them, what to do, what is at stake) and in sceneEntry.' },
  { id: 'dead-ends', mistake: 'Outcomes that lead nowhere', fix: 'An outcome of a middle scene that no branch of the next scene takes (the game falls back to branch A), or a last scene written as if another followed ("they slip down the stair toward the vault"): the quest ends there, unfinished. Resolve the quest objective in its last scene, or add the next scene and raise plannedSceneCount.' },
  { id: 'disconnected', mistake: 'Disconnected hand-offs', fix: 'An entry that does not follow from the previous exit, or scene 2 starting somewhere unexplained. Re-use the nouns of the exit in the next entry, and let the next first beat open on the way in ("Pell pulls you into his granny\'s kitchen.").' },
  { id: 'unread-bridge', mistake: 'Words for the players where nobody reads them', fix: 'completionNarrative is never read out: it is kept as a fact about how the section ended. A line the players must read on the way into the next section belongs at the head of its first beat.' },
  { id: 'spoiler-objective', mistake: 'Spoilers in objectives and openings', fix: 'objective / objectiveTitle / sceneEntry.narrativeSetup / defaultOpeningMessage describe only the start. Twists are discovered in play.' },
  { id: 'deed-unstaged', mistake: 'Deeds nobody meets', fix: 'A section deed whose beats never put the captive, the beaten foe or the stranger in need in front of the players: the GM has nothing to set up and the moment never comes. A beat stages the setup; the GM notes say what follows each way.' },
  { id: 'deed-sermon', mistake: 'Moral tests and sermons', fix: 'A deed in every section, a beat that asks "Will you show mercy?", a way that is closed off, or an NPC who lectures the party. At most one per branch, about every other scene; the beats set the table and stop, both ways stay open, and the witnesses show what they think later, in their own voice.' },
]);

const STOP_JSON = `\\n\\n${BEAT_MARKER}`;

/**
 * The examples as the Story Agent writes them: each beat on one line, "<text> DM: STOP HERE". A CLI agent writes JSON
 * files, where "\n" is a line break. The Story Agent writes tool calls: shown "\n", it typed the backslashes into the
 * story ("…soaked silk.\\n\\nDM: STOP HERE"), and told to write real line breaks, Gemini's calls came back
 * MALFORMED_FUNCTION_CALL. A beat needs no line break: the marker splits it either way (lib/story/sectionSpec.js).
 */
const asOneLine = (text) => text.split(`\\n\\n${BEAT_MARKER}`).join(` ${BEAT_MARKER}`).replace(/(\\n)+/g, ' ');

const MINI_EXAMPLE = `Quest "The Millbrook Bell": questObjective "Find who rang the Millbrook bell, and why"; plannedSceneCount 2.
Scene 1 of 2 (one branch, 4 sections). The answer comes out in scene 2: the last third of a 2-scene quest.
Branch objective: "Learn who climbed the bell tower before dawn."
majorNPCs: ["Elder Brana", "Pell", "Granny Wren", "Mayor Hollis"]   (each has an NPC record; Hollis's says "Mayor", never "Cultist")
sceneEntry: trigger "The party reaches Millbrook" · narrativeSetup "Millbrook's elders sent for the party: the village bell rang
  twice before dawn from a locked tower, and nobody owns up. They want the ringer found before the panic turns on someone."
  · requiredContext ["The party was sent for by Millbrook's elders.", "The party wants to find who rang the bell."]
defaultOpeningMessage (two sentences, no question):
  "Millbrook's elders sent for you to find who rang their bell twice before dawn. As you reach the square, it tolls again."
defaultOpeningSuggestions: ["Calm the shouting crowd", "Ask who rang the bell", "Study the bell tower"]

Section 0 "Ash Over Millbrook" · exploration · 3 beats · estimatedTurns 4-6
  sectionIntent: Elder Brana puts the job to the party in person; they read the panic and learn that only the mayor holds the tower key. Pell wants someone to believe him.
  entryCondition: The party arrives in Millbrook Square as the bell tolls again.
  content:
    "Elder Brana pushes through the crowd. 'Twice before dawn, and now again! That tower's been locked all night.'${STOP_JSON}"
    "Pell tugs your sleeve. 'I saw a hooded man climb it before dawn. Nobody listens to me!'${STOP_JSON}"
    "A woman spits toward the town hall. 'Hollis has the only key, and his lamp's burned all night.'${STOP_JSON}"
  dmInstructions:
    "PRIMARY GOAL: the party learns Mayor Hollis holds the only tower key."
    "${sectionSpec.DM_BEAT_PACING_TEXT}."
    "Elder Brana: pays 20 gold for the ringer's name; she fears the panic more than the bell."
    "The locked door: a new lock, freshly oiled; forcing it brings the watch running."
    "Pell: tells the truth; trusts whoever believes him and shows them the soot on the beams."
    "If players climb the beams: soot-black handprints, still wet. If they force the door: the watch blames Pell."
    "Do not name the ringer: nobody in the square knows who it is."
    "Section complete when: the party learns Mayor Hollis holds the only tower key."
  exitCondition: The party learns that Mayor Hollis holds the only tower key.
  completionNarrative: "The party knows that Mayor Hollis holds the only tower key, and Pell has taken them out of the crowd."

Section 1 "Pell's Kitchen" · social · quiet: true · 3 beats · estimatedTurns 4-6
  sectionIntent: A breather after the square: Granny Wren feeds the party, and they rest, talk and get to know Millbrook before facing the mayor.
  entryCondition: Pell leads the party out of the crowd to his grandmother's kitchen behind the mill.
  content:
    "Pell pulls you out of the crowd and into his granny's kitchen. Granny Wren sets out bread. 'Sit. You look starved.'${STOP_JSON}"
    "Pell spreads a soot-black rag on the table. 'From the tower door. Smell it.'${STOP_JSON}"
    "Through the window, the lamp in the mayor's window still burns.${STOP_JSON}"
  dmInstructions: PRIMARY GOAL · the pacing line · "A quiet section: no threat arrives here; let them eat, talk and ask about Millbrook." ·
    "Granny Wren: knows every family; Hollis was a good mayor until this winter's debts." ·
    "The rag: its soot smells of lamp oil and burnt herbs, the same ash as the ringer's gloves." ·
    "Section complete when: the party sets out for the town hall."
  exitCondition: The party chooses to set out for the town hall to ask Hollis for the key.
  completionNarrative: "The party has eaten and rested at Granny Wren's, and has set out for the town hall."

Section 2 "The Mayor's Lamp" · social · 3 beats · estimatedTurns 4-6
  sectionIntent: Pry the tower key out of Hollis, who fears whoever paid him and wants to keep his office.
  entryCondition: The party knocks at the town hall to ask Mayor Hollis for the tower key.
  content:
    "At the town hall, Hollis opens before you knock, an iron key on his belt. 'Pranks. Children. Go home.'${STOP_JSON}"
    "His eyes flick to the tower. 'I was paid to ring it once. Once! Not twice.'${STOP_JSON}"
    "Hollis presses the Iron Tower Key into your hand. 'Take it. I never gave it to you.'${STOP_JSON}"
  dmInstructions: PRIMARY GOAL · the pacing line · "Hollis: wants to keep his office; honesty or a threat to expose him gets the key." ·
    "Who paid him: a hooded stranger with ash on his gloves; Hollis never saw a face." · "Do not reveal who rang it the second time." ·
    "If they press him: boots sound on the tower stair across the square, and Hollis goes white: someone is still up there." ·
    "Hollis at their mercy: they may keep his secret or throw him to the square; never say which is right. Kept, he helps them in scene 2; exposed, he gives up the key and works against them." ·
    "Section complete when: Hollis hands over the Iron Tower Key."
  deed: setup "Hollis confesses he was paid to ring the bell: one word to the square and he is finished."
    · kind "Keep his secret, or let him make it right: he owes the party and helps them in scene 2."
    · cruel "Threaten to expose him, or drag him before the crowd: he gives up the key and never forgives them."
    · witnesses ["Mayor Hollis"] · remember: kind "kept his secret when the square wanted someone to blame",
      cruel "threatened to throw him to the angry square"
  exitCondition: Hollis hands the party the Iron Tower Key.
  completionNarrative: "The party has the Iron Tower Key from Hollis."

Section 3 "The Second Ringer" · combat · 3 beats · estimatedTurns 4-6 · completionNarrative: null
  sectionIntent: Corner the hooded ringer in the bell chamber; he breaks away, and leaves the clue that leads to scene 2.
  entryCondition: The party unlocks the tower door with the Iron Tower Key.
  content:
    "The Iron Tower Key turns. The stair is black with fresh soot, and above you the bell rope creaks.${STOP_JSON}"
    "A hooded figure drops the rope and backs to the window, knife out. 'Stay back!'${STOP_JSON}"
    "Glass shatters. The figure is gone over the rooftops, and an ash-marked token spins on the floor.${STOP_JSON}"
  dmInstructions: PRIMARY GOAL · the pacing line · "The ringer: fights only to get away; a hit or a grab tears his sleeve and shows ash-black gloves." ·
    "The token: ash-marked brass, warm to the touch; it leads to scene 2." · "Do not reveal who the ringer is." ·
    "Section complete when: the ringer is gone and the party holds the ash-marked token."
  exitCondition: The party drives the ringer from the bell chamber and picks up the ash-marked token he drops.

sceneExit: trigger "The ringer escapes the bell tower" · outputLine "The party leaves the tower with the ash-marked token and a ringer to hunt."
outcomes: ringer_wounded ("The ringer fled wounded") · ringer_unhurt ("The ringer got away clean"): scene 2 has a branch for each.

Why it flows: the opening says who sent the party and why, and ends on the bell, not a question; Elder Brana brings out
the rest of the hook in the first beat; every beat is one short message in plain words that ends on the bare marker, after an NPC's line
or a danger; each section has 3 beats, and the section names name places, never what happens there; what the lock, the beams and Hollis's payer reveal is in dmInstructions; Pell's kitchen is the scene's
quiet section, a breather after the panic in the square with no threat in it; Hollis, at the party's mercy once he
confesses, is the scene's kind-or-cruel moment (one in two scenes), staged by his own words, with both ways open; every exit is caused by the players; each entry re-uses the nouns of the exit before it (key, Hollis, tower door); the Iron Tower Key is handed over
by name; nobody names the ringer, because that answer belongs to scene 2 of 2; and every outcome leads into a branch of
scene 2. No player reads a completionNarrative: how they got into the kitchen, to the town hall and up the tower stands at the head of the first beat there.`;

function bulletList(items, map) {
  return items.map((x) => `- ${map(x)}`).join('\n');
}

/** The collaborative workflow as markdown. `cli: false` drops the wg commands (in-browser agent). */
function renderWorkflow({ cli = true } = {}) {
  return WORKFLOW.map((w, i) => `${i + 1}. ${cli ? `${w.cliStep || w.step}\n   \`${w.cli}\`` : w.step}`).join('\n');
}

/** What the human asks for, in game terms (CO_WRITING), as a markdown list. */
function renderCoWriting() {
  return bulletList(CO_WRITING, (c) => c.rule);
}

/**
 * n91: what the world's text style means, for `wg explain story` and the Story Agent (lib/story/textStyle.js). Exact
 * facts only: the numbers come from lib/gm/replyLength.js's rule as told here and from beatCraft.
 */
function textStyleGuide({ cli = true } = {}) {
  const how = cli
    ? 'Switch a world with `wg set campaign:<name> textStyle=rich` (and back with textStyle=simple); `wg get campaign:<name> --field textStyle` shows which one it plays.'
    : 'The style is a setting of the campaign (textStyle), not something you write: write for the one the world plays: simple unless you are told it is rich (the Story Agent\'s <builder_context> says text_style).';
  return `### Simple text (default)
Every world is "simple" unless it is set to "rich". Simple is how the game's demo reads: after the two opening replies the GM answers in 2-3 short, plain everyday sentences (about 250 characters, about 160 when nothing new happens), with no purple prose and no closing question. So write for it: ${STORY_SPEC.writeBeats.min}-${STORY_SPEC.writeBeats.max} beats per section, each about ${STORY_SPEC.beatChars.target} characters (${STORY_SPEC.beatChars.max} at most), openings of ${STORY_SPEC.openingChars.firstScene} characters (${STORY_SPEC.openingChars.laterScene} in a later scene), and an objective that says where to go and why. Simple means fewer words and fewer beats, never a faster story: fights, quiet sections and the GM's calm pace are the same in both.
A world set to "rich" keeps the longer style: replies up to 350-400 characters, ${RICH_SPEC.writeBeats.min}-${RICH_SPEC.writeBeats.max} beats of about ${RICH_SPEC.beatChars.target} characters (${RICH_SPEC.beatChars.max} at most), openings of ${RICH_SPEC.openingChars.firstScene} / ${RICH_SPEC.openingChars.laterScene}. ${how}`;
}
const TEXT_STYLE_GUIDE = textStyleGuide({ cli: true });

/**
 * The full guide (markdown): `wg explain story`, and the core of the
 * in-browser Story Agent's system prompt (with { cli: false }).
 */
function storyCraftGuide({ cli = true } = {}) {
  const S = STORY_SPEC;
  const L = BEAT_LIMITS;
  const ex = (text) => (cli ? text : asOneLine(text));
  const oneString = cli
    ? `(In JSON a beat is one string: "…the crowd is turning on Pell.\\n\\n${BEAT_MARKER}".)`
    : `(In apply_ops a beat is one string on one line: its text, a space, then "${BEAT_MARKER}". It needs no line breaks.)`;
  return `# W&G story craft (v${STORY_CRAFT_VERSION})

Write stories that FLOW and read well on a phone: short beats the players react to, NPCs who talk, clean hand-offs, a mystery that holds until the end. These are the AI builder's own beat rules (builderBeatCraft), so a story written here plays like one the builder writes. Write WITH the human: outline, ask, then write.

## 1. How a W&G story is played
- The AI Game Master (GM) plays ONE section at a time for a party of players who type what they do, mostly on phones, one chat message at a time.
- A section's \`content\` is an ordered list of BEATS. The GM tells at most one beat per turn, in its own words, when the player's action calls for it (a question gets an answer, not a beat), stops at "${BEAT_MARKER}" and waits for the players.
- The chat box and the suggestion buttons tell the players it is their turn: a beat never needs "What do you do?".
- \`dmInstructions\` are the GM's private notes: what each thing the beats name reveals or costs when the players look, ask or try it. The GM keeps them until then.
- A section cannot complete before \`estimatedTurns.min\` story turns, however fast the players are. It completes when its \`exitCondition\` happens in play.
- When a section ends, the GM leads the players into the next one in a short sentence of its own, by that section's \`entryCondition\`. \`completionNarrative\` is not read out, and no player sees it: it is kept as a fact about how the section ended. What players must read on the way in belongs at the head of the next section's first beat.
- The GM sees a "story so far" recap, the section's \`sectionIntent\` and the branch objective. It does not read ahead: anything a later section needs must be planted in play.
- Scenes chain through outcomes: each scene's branches share one outcome pool; the next scene plays the branch whose \`condition\` names the outcome the party reached. When the quest's last scene ends, the quest ends.

## 2. The shape (the spec)
quest → scenes → branches → sections → beats
- **Quest:** \`questObjective\` (what the whole quest is for), \`questStartContext\` (where the party is when it starts), \`questEndContext\` (what has changed when it ends), \`plannedSceneCount\` (how many scenes it has: the last one resolves the objective). Optional: \`comesNext\`, one short line players read when it ends and no next quest is open ("To be continued: the Volcano City"); and \`moreToCome: true\` while you are still writing it: after the last scene it has players read "To be continued" and under it \`comesNext\` (only what comes then: "Inside the temple"), and go on as soon as the next one is in.
- **Scene:** one place, one dramatic question. Each branch is one way into it (\`condition\` = an outcome of the previous scene).
- **Branch:** ${S.sectionsPerBranch.min}-${S.sectionsPerBranch.max} sections; \`objective\` is what the players are trying to do here, and only the LAST section resolves it; \`majorNPCs\` names everyone who appears; \`enemies\` names every foe type fought here (each with an enemy record: a fight with none listed never starts battle mode); \`sceneEntry\` (trigger, narrativeSetup, requiredContext), \`sceneExit\` (trigger, outputLine), 2-4 \`outcomes\` (value, meaning), \`defaultOpeningMessage\` and ${S.suggestions.count} \`defaultOpeningSuggestions\`.
- **Section:** a \`sectionIntent\`, ${S.writeBeats.min}-${S.writeBeats.max} beats (a world set to "rich": ${RICH_SPEC.writeBeats.min}-${RICH_SPEC.writeBeats.max}), a \`pillar\`, an \`entryCondition\` that picks up exactly where the previous exit left off, an \`exitCondition\` that is the observable moment its core beat lands, a \`completionNarrative\` (how it ended, as a fact in ${S.bridgeSentences.min}-${S.bridgeSentences.max} sentences no player reads; null on the last section), \`estimatedTurns\` with min ≈ beats + 1 and max ≈ 2 × beats (2 beats → 3-4, 3 beats → 4-6), and ${S.dmInstructions.min}-${S.dmInstructions.max} \`dmInstructions\`.
- **Beat:** one short chat message in plain everyday words: about ${L.beatTarget} characters, ${L.beatMax} at most, ending with exactly one \`${BEAT_MARKER}\` and nothing after it. One content entry per beat.

${textStyleGuide({ cli })}

## 3. Pacing: let scenes breathe (tabletop craft)
- One section is one situation, not one plot point. Give the players things to touch, people to talk to, and time to argue among themselves.
- Earn exposition: secrets come out because the players ask, search, persuade or fight for them. The truth lives in \`dmInstructions\` together with how it can be found.
- Build, with room to breathe: each beat reveals something, deepens a person or place, or raises the pressure, and not every beat raises it. The last beat of a section is its peak; the last section of a branch is the branch's peak.
- Quiet moments: in every scene but the quest's last, one section is \`quiet: true\`, a breather after a tense stretch (a camp, a meal, a walk, a safe shop, a talk with a companion). No threat or clock arrives in it, its beats invite (something to see, someone to talk to), and its exit is the players choosing to move on. The game plays it as a breather: the GM brings no new trouble and pushes no dice roll. A tabletop game feels calm because of these stretches; a scene without one feels rushed.
- Kind or cruel moments: about every other scene, one section has a \`deed\` (in every branch of that scene, never two in a branch): someone or something at the party's mercy (a beaten foe who yields, a captive, a frightened creature). A beat stages it, the GM notes say what follows each way, and nothing says which way is right. The GM judges what the players did; the game glows, gives XP, and the witnesses (\`witnesses\`, on stage) remember it in later scenes${cli ? ' (`wg explain deeds`)' : ''}.
- Things to discover: in about every other scene, one room's painting has three or so things the players can tap, each with one line worth reading, free and at once (never on two paintings of a scene). A line says what the thing is like up close; it never hands out an item, a clue or the plot${cli ? ' (`wg discover section:…`, free, once the room is painted)' : ''}.
- Vary the rhythm: alternate pillars (exploration → social → combat or puzzle); a quiet beat after a loud one; ${S.writeBeats.min} beats for one obstacle, ${S.writeBeats.max} when it turns once more.
- Beats are open moments the players react to, not A-or-B menus. Save real forks for the scene's outcomes.
- Fail forward: a missed clue or a lost fight costs something, but the story goes on.
- Three clues for anything the story needs: three ways to learn it, so one bad roll never stalls the game.

## 4. Continuity, outcomes and the last scene
- **Section hand-off:** exit (N) → entry (N+1) → the first beat of N+1, which opens with what players must read on the way in. Re-use the nouns: the same person, place or object.
- **Scene hand-off:** the previous scene's \`sceneExit.outputLine\` and the outcome taken lead into the next branch's \`sceneEntry.narrativeSetup\`; that branch's \`condition\` names the outcome.
- **Outcomes:** 2-4 per scene, shared by its branches. In a scene that is not the quest's last, every outcome leads into the next scene: that scene has one branch, or a branch whose \`condition\` is that outcome (otherwise the game falls back to branch A).
- **The last scene:** when it ends, the quest ends, whatever its outcomes say. It resolves the quest objective. If the story is not finished, add the next scene and raise \`plannedSceneCount\` first; never end the last scene on "they head down to the vault".
- **Reuse the cast:** bring back NPCs, places and clues the party already knows before inventing new ones.
- **Plant before payoff:** the key, the name, the weakness the climax needs appear earlier.
- **Resolve once, at the end:** earlier sections complicate, reveal and close in; they never achieve the objective.
- **Names are identical everywhere:** content, \`majorNPCs\`, NPC records, monitors.

## 5. Writing for the GM
### Beats
${CRAFT.BEAT_SHAPE_RULE_TEXT}
- ${beatCraft.BEAT_AGENCY_RULE_TEXT}
- ${beatCraft.BEAT_END_RULE_TEXT}
- Plain sentences only: no headings, bullets, bold names, or "Visual:" / "Atmosphere:" lines. Players see the beats; the images are painted from locationDetails, sectionLocation and sectionIntent.

${ex(CRAFT.BEAT_EXAMPLES_TEXT)}
${oneString}

### dmInstructions: where everything else lives
- ${beatCraft.DM_INSTRUCTION_RULES_TEXT}
- "If the players …" alternatives go here, never as extra beats (beats are played in order) and never as a list of options in a beat.
- Never gate completion on a count of interactions or turns ("after 3 interactions"): "Section complete when: [the exit event]".
- While builderBeatCraft is on, the server puts fixed lines at the top of the dmInstructions of every section you write, as the builder does: how to read these notes ("${beatCraft.NOTES_LINE_TEXT}") and, when the campaign has tone tags, the story's tone. They are added once, and they are not part of your ${S.dmInstructions.min}-${S.dmInstructions.max}.

### sectionIntent and sectionName
- One or two sentences: the one thing the section must land, who is involved and what they want. The GM reads it on every turn of the section ("Intent: N/A" when it is missing).
- \`sectionName\` is shown to the players as the section starts: a neutral place name for where it happens ("The Rope Bridge", "Granny Wren's Kitchen"), never what will happen there ("The Bridge Ambush", "The Ringer Unmasked"). ${beatCraft.LABELS_RULE_TEXT}

### Openings and suggestions
- **The quest's first scene:** \`defaultOpeningMessage\` is the first thing the player reads: ${CRAFT.openingRuleText(true)}
- **A later scene:** ${CRAFT.openingRuleText(false)}
- **defaultOpeningSuggestions:** ${beatCraft.SUGGESTIONS_RULE_TEXT}
- \`sceneEntry.narrativeSetup\` holds the full hook (who sent them, what they carry, what they want), and \`sceneEntry.requiredContext\` lists it as plain facts ("The party was sent by …", "The party carries …", "The party wants …"). The GM reads those; the player does not have to.
- The first beat of section 1 brings out the rest of the hook in play, through an NPC, before anything else happens.

### Objectives
- A scene's \`objective\`: ${CRAFT.objectiveRuleText(false)}
- In the quest's last scene: ${CRAFT.objectiveRuleText(true)}

### Monitors, and how a section ends
- \`monitors\`: yes/no questions the Game Master answers after every turn; a yes triggers an effect: a picture moment with a sound and a video (ProvideImage), a companion joining (AddNpcToParty), meeting an NPC (NPCEncountered), an item given or handed over (GiveEquipment, HandOverEquipment), the scene's music changing (ChangeMusic), or the players learning what the whole story is about (RevealCampaignObjective). Use them for concrete state changes, with exact NPC and item names, and one or two picture moments per branch on its biggest beats (in the CLI: wg monitor add, wg monitor event; wg explain moments).
- \`completionNarrative\`: a plain fact about how the section ended, for the GM to remember ("The party has the Iron Tower Key from Hollis."). Nobody reads it out: a line for the players goes at the head of the next section's first beat.
- Entries and exits are in-fiction moments, never "previous section complete" or "after 3 interactions": \`estimatedTurns\` already handles the pacing.

## 6. NPC voice and the cast
- \`majorNPCs\` names every NPC who appears in the branch, exactly as their NPC record is named: the game stages them, shows their portrait when they speak, and records which scenes they appear in. Give every one an NPC record.
- \`enemies\` names every foe type the party fights in the branch, exactly as its enemy record is named (\`enemy.upsert\` with attacks, armorClass and maxHealth). The Game Master can only start battle mode against foes on that list or the branch's major NPCs, so a fight with no enemies listed stays a story fight. A named villain who talks and fights is an NPC record with combat stats, listed in \`majorNPCs\`.
- ${NPC_PUBLIC_RECORD}
- Every named NPC has a want, a fear, a tell (a gesture or verbal tic) and, often, a secret. Their voice shows in the beats, one short line at a time; at least every other beat of a section with an NPC in it has someone speaking.
- NPCs react to what the party did (the GM has the story so far) and pursue their own agenda.
- Keep \`appearance\` identical everywhere: it is how portraits stay consistent.

## 7. The quest's question: reveal it late
- ${beatCraft.REVEAL_RULE_TEXT}
- The last third starts at ${revealExamples()}.
- Before it, for example in scene 1 of 3: ${beatCraft.revealRuleText({ sceneNumber: 1, totalScenes: 3 })}
- Earlier scenes offer suspects and clues: no beat, dmInstructions bullet, sectionIntent, exitCondition, outcome or objective says who did it.

### Say what it is all about
Players go on when they know what they are doing it for. Once they learn what the whole story is about, usually in the last section of the first quest, add the campaign objective moment there (RevealCampaignObjective; in the CLI: wg monitor event section:… objective): a card shows the objective and it stays on their quest sheet. One or two plain sentences: what they must do in the end, and why ("Carry the lantern to the drowned city before the tide returns, or the sea keeps your brother."). The section's own beats say it first, out loud, by somebody in the story. If the story turns later, a second one there replaces it.

## 8. Common mistakes
${bulletList(COMMON_MISTAKES, (m) => `**${m.mistake}:** ${m.fix}`)}

## 9. Worked mini example
\`\`\`
${ex(MINI_EXAMPLE)}
\`\`\`

## 10. Review checklist (before you show the human, and after every write)
${bulletList(STORY_RULES, (r) => r.check)}

## 11. Work WITH the human
${renderWorkflow({ cli })}

### What the human asks for, in game terms
${renderCoWriting()}
`;
}

/** A concise version (AGENTS.md and similar): the spec, the key rules and the workflow. */
function storyCraftSummary({ cli = true } = {}) {
  return `**The GM plays one section at a time:** it tells at most one beat of \`content\` per turn, in its own words, when the player's action calls for it, stops at "${BEAT_MARKER}", lets the players react, and cannot complete a section before \`estimatedTurns.min\` turns. On each transition it leads the players into the next \`entryCondition\` in a short sentence of its own; \`completionNarrative\` is never read out, only kept as a fact about how the section ended. Players read every reply on a phone: a beat is one short message, and what it leaves out lives in \`dmInstructions\`.

**Rules (story craft v${STORY_CRAFT_VERSION}: the AI builder's own beat rules):**
${bulletList(STORY_RULES, (r) => r.rule)}

**Avoid:** ${COMMON_MISTAKES.map((m) => m.mistake.toLowerCase()).join('; ')}.

**Work with the human:**
${renderWorkflow({ cli })}

**What the human asks for, in game terms:**
${renderCoWriting()}

Full guide with a worked example: \`wg explain story\`.`;
}

/**
 * The system-prompt core for an agent that writes W&G stories (e.g. the
 * in-browser Story Agent): the guide without CLI commands, plus the
 * version line so transcripts record which rules were in force.
 */
function storyCraftPrompt({ cli = false } = {}) {
  return `${storyCraftGuide({ cli })}\n(story craft v${STORY_CRAFT_VERSION})\n`;
}

/**
 * What an exact-facts check says about the AI story review (every free lint and offline pre-check carries it):
 * these checks never read what the text means, and nobody should take them for a verdict on the story.
 * The review itself runs only on campaigns that have it turned on: see aiReviewState.
 */
const AI_REVIEW_NOT_RUN = Object.freeze({
  run: false,
  note: 'Exact facts only (counts, lengths, ranges, references, routing, format). Whether the story works (bans, the brief, the ending, item hand-overs, NPC identity, repeated set-pieces, period language, flow) is not read here: read the flow with the human and play it.',
  how: 'The AI story review reads that, on campaigns that have it turned on: wg review <campaign|chapter|quest|scene address> (POST /api/world-builder/author/story-review; the Story Agent: request_story_review). wg validate and wg flow say whether this campaign has it (aiReview.available). Priced per chapter; unchanged text is free.',
});

/**
 * AI_REVIEW_NOT_RUN for one campaign. `available` is whether its AI story review can run (the server reads the
 * aiStoryReview flag): only then does anything recommend it.
 * @param {boolean} available
 */
function aiReviewState(available) {
  const on = available === true;
  return Object.freeze({
    ...AI_REVIEW_NOT_RUN,
    available: on,
    how: on
      ? 'The AI story review is on for this campaign: wg review <campaign|chapter|quest|scene address> (the Story Agent: request_story_review). Paid per chapter; unchanged text is free.'
      : 'The AI story review is not turned on for this campaign: do not run or offer it (it is refused). Read the flow with the human and play it (wg play) to judge the story.',
  });
}

module.exports = {
  AI_REVIEW_NOT_RUN,
  aiReviewState,
  STORY_CRAFT_VERSION,
  BEAT_MARKER,
  STORY_SPEC,
  STORY_SPECS,
  storySpecFor,
  TEXT_STYLE_GUIDE,
  textStyleGuide,
  STORY_RULES,
  WORKFLOW,
  CO_WRITING,
  COMMON_MISTAKES,
  MINI_EXAMPLE,
  expectedTurns,
  splitBeats,
  isServerNoteLine,
  // THE beat count (lib/story/sectionSpec.js): splitBeats(content).beats.length
  countBeats: sectionSpec.countBeats,
  renderWorkflow,
  renderCoWriting,
  storyCraftGuide,
  storyCraftSummary,
  storyCraftPrompt,
};
