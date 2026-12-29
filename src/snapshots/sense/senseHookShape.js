// GENERATED from lib/sense/senseHookShape.js by packages/wg-cli/scripts/snapshots.js: do not edit here.
// Edit lib/sense/senseHookShape.js, then run: node packages/wg-cli/scripts/snapshots.js --write
/**
 * lib/sense/senseHookShape.js
 *
 * The exact shape of a sense hook (n51 sixth sense), with no dependencies, so the author schemas
 * (lib/author/schemas.js), wg validate, the hook pass (lib/sense/senseHooks.js), the budget
 * (lib/sense/senseBudget.js) and the GM field (lib/gm/sixthSense.js) all read the same enums. It also holds the text
 * the page may show, and (n87) the one test of a deed's lines that authoring, the story checks, the AI builds and play
 * share. The CLI vendors it as it is (packages/wg-cli/scripts/snapshots.js), so it never requires anything.
 * CommonJS on purpose: server.js loads lib files with require().
 */

'use strict';

/** What a hook can be: a hazard about to spring, a concealed object or way, a detail or a tell. */
const HOOK_KINDS = Object.freeze(['danger', 'hidden', 'clue']);
/** The skills a hook may name (the sheet's own modifier keys). */
const HOOK_SKILLS = Object.freeze(['perception', 'investigation', 'insight', 'survival', 'nature', 'arcana', 'medicine', 'history']);
/** Hook ids, assigned by code in order. */
const HOOK_IDS = Object.freeze(['h1', 'h2', 'h3']);
const MAX_HOOKS = HOOK_IDS.length;
/** A hook's DC is clamped to this range. */
const DC_MIN = 10;
const DC_MAX = 15;
/**
 * The hook pass's rules version: bumped when the prompt's rules change, so older answers are asked again (it is part of
 * sectionHooksHash, so an old record and an old Redis answer, "no hooks" too, no longer match: each section version is
 * read once more). 2 (n54 sense S10d): tells, telling details and secrets count as clue hooks.
 */
const HOOKS_VERSION = 2;
/** A hook's `feel` (the fallback hint), at most this long. */
const FEEL_MAX_CHARS = 140;
const FEEL_MAX_WORDS = 20;
/**
 * Text the page may not show: the same two checks the director's cue text makes (lib/gm/directorCues.js, where they
 * are not exported). Markup, controls and zero-width marks; the server's own control words.
 */
// eslint-disable-next-line no-control-regex
const NOT_DISPLAY_TEXT = /[<>{}`\u0000-\u001f\u007f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/;
const BANNED_TEXT = /end\s+of\s+scene|initiative|##--/i;

/**
 * n87 deeds: can the game play this line of a kind-or-cruel moment (section.deed's setup, kind, cruel and remember
 * lines)? In play every line goes through these same two checks, whitespace runs read as one space (lib/gm/deeds.js
 * safeLine), and a deed whose setup, kind or cruel fails is dropped without a word. So the author schema
 * (lib/author/schemas.js), the story checks (lib/author/storyChecks.js, also in the CLI) and the AI builds
 * (lib/story/deedMoments.js) refuse the same text. Exact characters and the server's own control words only: no
 * < > { } or backticks, no control or hidden (zero-width) characters, no "initiative", "end of scene" or "##--".
 */
function playableDeedText(value) {
  if (typeof value !== 'string') return false;
  const text = value.replace(/\s+/g, ' ').trim();
  return text.length > 0 && !NOT_DISPLAY_TEXT.test(text) && !BANNED_TEXT.test(text);
}
/** A deed witness's name the game can use: at most this many characters (lib/gm/deeds.js and the page keep no longer one). */
const DEED_NAME_MAX = 80;
/** n87 deeds: a witness name the game keeps (exact, trimmed): 1 to DEED_NAME_MAX characters, nothing NOT_DISPLAY_TEXT names. */
function playableDeedName(value) {
  if (typeof value !== 'string') return false;
  const name = value.trim();
  return name.length > 0 && name.length <= DEED_NAME_MAX && !NOT_DISPLAY_TEXT.test(name);
}

module.exports = { HOOK_KINDS, HOOK_SKILLS, HOOK_IDS, MAX_HOOKS, DC_MIN, DC_MAX, HOOKS_VERSION, FEEL_MAX_CHARS, FEEL_MAX_WORDS, NOT_DISPLAY_TEXT, BANNED_TEXT, DEED_NAME_MAX, playableDeedText, playableDeedName };
