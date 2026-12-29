// GENERATED from lib/gm/directorShape.js by packages/wg-cli/scripts/snapshots.js: do not edit here.
// Edit lib/gm/directorShape.js, then run: node packages/wg-cli/scripts/snapshots.js --write
/**
 * GM_DIRECTOR: the enums and caps, and what "line:N" means (docs/ai-world-builder/GM_DIRECTOR_CUES.md).
 * No server imports, so a page can read the enums.
 *
 * splitLines is the one sentence splitter. The server uses it to turn each cue's "at" into an offset,
 * the character of the reply it lands on, and every client reads that offset. No client counts
 * sentences, so they can't disagree.
 *
 * lib/moments/knackKits.js, which says which kit suits which roll, is shared with Knack Moments.
 */
const { KNACK_KIT_SKILLS, KNACK_KIT_FIT, KNACK_KITS, kitSuitsSkill } = require('../moments/knackKits');

const CUE_TYPES = Object.freeze(['moment', 'move', 'mood', 'speaker', 'takeover', 'interact']);

const TONES = Object.freeze(['calm', 'tense', 'dread', 'wonder', 'triumph', 'battle']);
const WEATHERS = Object.freeze(['none', 'snow', 'rain', 'dust', 'ash', 'fog']);
const EMOTIONS = Object.freeze(['neutral', 'afraid', 'angry', 'pleased', 'hurt', 'sly']);
const EFFECTS = Object.freeze(['darkness', 'shake', 'letterbox', 'titleCard', 'pushIn', 'redPulse']);
const ITEM_KINDS = Object.freeze(['thing', 'place', 'npc', 'item']);

const MAX_CUES = 3;
const MAX_ITEMS = 4;
const MAX_ACTIONS = 3;

// A cue type is offered to the GM when any of its features is on for the campaign. Each feature
// still ignores a cue unless its own flag is on, so adding a consumer here is one word.
const CUE_FEATURES = Object.freeze({
  moment: Object.freeze(['knackMoments']),
  move: Object.freeze(['trail']),
  mood: Object.freeze(['livingStage']),
  speaker: Object.freeze(['stageNpcs', 'speakerPortraits']),
  takeover: Object.freeze(['uiTakeovers', 'cinematicPlayback']),
  interact: Object.freeze(['livingWords', 'touchPainting']),
});

const ENDERS = '.!?…';
const CLOSERS = '.!?…"\'”’)]*_';
const ABBREVIATIONS = new Set(['Mr', 'Mrs', 'Ms', 'Dr', 'St', 'Mt', 'Capt', 'Sgt', 'Lt', 'Col', 'Gen', 'Prof', 'Rev']);
const MAX_ABBREVIATION_CHARS = 4;

const isSpace = (char) => /\s/.test(char);
const isLetter = (char) => char.toLowerCase() !== char.toUpperCase();
const isLowerCase = (char) => isLetter(char) && char === char.toLowerCase();

/** Does the full stop at this index close "Mr." or an initial like "J."? "So did I." and "Plan A." do end. */
function closesAbbreviation(text, dot) {
  let start = dot;
  while (start > 0 && dot - start <= MAX_ABBREVIATION_CHARS && isLetter(text[start - 1])) start -= 1;
  if (start > 0 && isLetter(text[start - 1])) return false;
  const word = text.slice(start, dot);
  if (ABBREVIATIONS.has(word)) return true;
  return word.length === 1 && word !== 'I' && word !== 'A' && isLetter(word) && word === word.toUpperCase();
}

/**
 * Where each sentence starts, as character offsets. A sentence starts at the first non-space character
 * after the previous one ended. It ends at a newline, or at a run of . ! ? or … plus any closing mark
 * (" ' ” ’ ) ] * _) followed by whitespace or the end of the text, unless the next word starts in lower
 * case or the full stop closes "Mr." or an initial. So "Mr. Vane nods." and "\"Run!\" she cried." are one
 * sentence each, as the GM would count them, and "2.5 gold" doesn't break.
 *
 * Linear, on purpose: this runs on every flagged reply on the server's one thread, and a long run of
 * dots must not cost more than a short one.
 */
function lineStarts(text) {
  const starts = [];
  let sentenceOpen = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (!sentenceOpen && !isSpace(char)) {
      starts.push(i);
      sentenceOpen = true;
    }
    if (char === '\n') {
      sentenceOpen = false;
    } else if (ENDERS.includes(char)) {
      const runStart = i;
      let end = i + 1;
      while (end < text.length && CLOSERS.includes(text[end])) end += 1;
      // Whatever this run decides, no shorter part of it decides differently, so never scan it twice
      i = end - 1;
      if (end < text.length && !isSpace(text[end])) continue;
      let next = end;
      while (next < text.length && text[next] !== '\n' && isSpace(text[next])) next += 1;
      const midLine = next < text.length && text[next] !== '\n';
      if (midLine && isLowerCase(text[next])) continue;
      if (midLine && char === '.' && end === runStart + 1 && closesAbbreviation(text, runStart)) continue;
      sentenceOpen = false;
    }
  }
  return starts;
}

/** The reply's sentences in order, as { text, start }, where start is its first character in the text. */
function splitLines(text) {
  const source = String(text ?? '');
  const starts = lineStarts(source);
  return starts.map((start, index) => ({ text: source.slice(start, starts[index + 1] ?? source.length).trim(), start }));
}

/** "start", "end" or "line:N" as { kind, line }, or null for anything else. */
function parseAt(at) {
  if (typeof at !== 'string') return null;
  const value = at.trim().toLowerCase();
  if (value === 'start' || value === 'end') return { kind: value, line: 0 };
  const match = /^line:\s*([1-9]\d?)$/.exec(value);
  return match ? { kind: 'line', line: Number(match[1]) } : null;
}

/** The character of the reply a cue lands on, the one number clients read. A line past the last sentence lands at the end. */
function cueOffset(at, text) {
  const parsed = parseAt(at);
  const source = String(text ?? '');
  if (!parsed || parsed.kind === 'end') return source.length;
  if (parsed.kind === 'start') return 0;
  const line = splitLines(source)[parsed.line - 1];
  return line ? line.start : source.length;
}

module.exports = {
  CUE_TYPES,
  CUE_FEATURES,
  KNACK_KIT_SKILLS,
  KNACK_KIT_FIT,
  KITS: KNACK_KITS,
  kitSuitsSkill,
  TONES,
  WEATHERS,
  EMOTIONS,
  EFFECTS,
  ITEM_KINDS,
  MAX_CUES,
  MAX_ITEMS,
  MAX_ACTIONS,
  splitLines,
  parseAt,
  cueOffset,
};
