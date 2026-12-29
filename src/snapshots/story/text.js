// GENERATED from lib/story/text.js by packages/wg-cli/scripts/snapshots.js: do not edit here.
// Edit lib/story/text.js, then run: node packages/wg-cli/scripts/snapshots.js --write
/**
 * lib/story/text.js
 *
 * Tiny pure text helpers shared by lib/story/* (continuity checks and
 * hand-off digests). No I/O.
 */

'use strict';

const { STOP_MARKER_RE } = require('./sectionSpec');

const MARKER_TAIL_RE = new RegExp(`\\s*(?:${STOP_MARKER_RE.source})[\\s\\S]*$`, 'i');
const MARKER_ALL_RE = new RegExp(STOP_MARKER_RE.source, 'gi');

const STOPWORDS = new Set((
  'a an and are as at be been before being but by can could did do does for from had has have he her hers him his how i if in into is it its ' +
  'just may me might more most must my no nor not now of off on once only or other our out over own same she should so some such than that the their ' +
  'theirs them then there these they this those through to too under until up very was we were what when where which while who whom why will with ' +
  'would you your yours yourself yourselves also any each every few here many much new next one onto upon via about after again against all am ' +
  // generic section/game vocabulary that carries no story signal
  'party players player section sections scene scenes branch begins begin ends end complete completed completes objective achieved goal ' +
  'previous transition moves move continue continues trigger triggered turn turns players\' character characters group heroes adventurers ' +
  'dm stop question finally then now once'
).split(/\s+/).filter(Boolean));

function stem(word) {
  let w = word;
  if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  else if (w.length > 4 && w.endsWith('es')) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  return w;
}

/** Content-word stems of a text (lowercased, stopwords dropped, ≥ 4 chars). */
function contentTokens(text) {
  if (!text || typeof text !== 'string') return new Set();
  const out = new Set();
  for (const raw of text.replace(MARKER_ALL_RE, ' ').toLowerCase().split(/[^a-z0-9']+/)) {
    const w = raw.replace(/^'+|'+$/g, '').replace(/'s$/, '');
    if (w.length < 4 || STOPWORDS.has(w)) continue;
    out.add(stem(w));
  }
  return out;
}

/** Number of shared content-word stems between two texts. */
function overlapCount(a, b) {
  const ta = a instanceof Set ? a : contentTokens(a);
  const tb = b instanceof Set ? b : contentTokens(b);
  let n = 0;
  for (const t of ta) if (tb.has(t)) n++;
  return n;
}

/** Share of `a`'s content words that also appear in `b` (0..1). */
function overlapRatio(a, b) {
  const ta = a instanceof Set ? a : contentTokens(a);
  if (ta.size === 0) return 0;
  return overlapCount(ta, b) / ta.size;
}

/** Collapse whitespace and cut to `max` chars on a word boundary. */
function clip(text, max = 240) {
  if (text == null) return '';
  let raw;
  try {
    raw = String(text);
  } catch {
    return ''; // junk saved data: an object String() cannot print
  }
  const s = raw.replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const sp = cut.lastIndexOf(' ');
  return `${(sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[,;:\s]+$/, '')}…`;
}

/** Remove "DM: STOP HERE — question" tails (any marker variant, ./sectionSpec.js) from a beat for read-aloud digests. */
function stripStopMarker(text) {
  if (typeof text !== 'string') return '';
  return text.replace(MARKER_TAIL_RE, '').trim();
}

/** Make a single sentence out of a condition ("players choose" → "Players choose."). */
function asSentence(text) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  const cap = s.charAt(0).toUpperCase() + s.slice(1);
  return /[.!?…]$/.test(cap) ? cap : `${cap}.`;
}

module.exports = { contentTokens, overlapCount, overlapRatio, clip, stripStopMarker, asSentence, STOPWORDS };
