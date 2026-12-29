// GENERATED from lib/story/structureChecks.js by packages/wg-cli/scripts/snapshots.js: do not edit here.
// Edit lib/story/structureChecks.js, then run: node packages/wg-cli/scripts/snapshots.js --write
/**
 * lib/story/structureChecks.js — the EXACT facts of a W&G story, nothing that reads meaning.
 *
 * Pure: no I/O, no LLM, no clock. Vendored into the CLI (packages/wg-cli/src/snapshots/story/), so it
 * works offline. It has the same API and issue shape as lib/story/continuity.js and reports the same
 * issues for the rules below (tests/lib/ai-review-structure.spec.js holds that parity). Everything
 * else continuity.js does reads meaning from prose by matching words: that belongs to the AI judge
 * (lib/story/aiReview.js, docs/ai-world-builder/STORY_AI_REVIEW.md).
 *
 * What it checks (counts, numeric ranges, reference integrity, mechanical format):
 *   EMPTY_CONTENT, BEAT_COUNT, BEAT_WITHOUT_STOP, BEAT_MULTIPLE_STOPS   beats and the literal stop marker
 *   TURNS_INCONSISTENT                 estimatedTurns against the beat count
 *   GENERIC_ENTRY, GENERIC_EXIT        blank, or one of the placeholder templates our own generators emit
 *   COMPLETION_MISSING, COMPLETION_ON_LAST   the bridge exists (or is null on the last section)
 *   CONDITION_UNREACHABLE              a branch condition that no outcome of the previous scene produces
 *
 * It does NOT say whether a story works: that is the AI story review (`wg review`, POST author/story-review).
 *
 * checkBranch(branch, { branchIndex, sceneNumber }) → { ok, issues }
 * checkScene(scene, { previousScene, nextScene }) → { ok, issues }
 * checkSceneTransition(previousScene, nextScene) → issue[]
 * checkQuest(scenes) → { ok, issues }
 * repairBranch(branch, { turns }) / repairScene(scene) → deterministic fixes (mutate)
 * countBeats, isGenericExit, autoFixable, summarize, jobReport, formatIssues, CODES, CONFIDENCE
 */

'use strict';

const spec = require('./sectionSpec');
const { contentTokens, clip, asSentence } = require('./text');

const CODES = Object.freeze({
  EMPTY_CONTENT: 'EMPTY_CONTENT',
  BEAT_COUNT: 'BEAT_COUNT',
  BEAT_WITHOUT_STOP: 'BEAT_WITHOUT_STOP',
  BEAT_MULTIPLE_STOPS: 'BEAT_MULTIPLE_STOPS',
  TURNS_INCONSISTENT: 'TURNS_INCONSISTENT',
  GENERIC_ENTRY: 'GENERIC_ENTRY',
  GENERIC_EXIT: 'GENERIC_EXIT',
  COMPLETION_MISSING: 'COMPLETION_MISSING',
  COMPLETION_ON_LAST: 'COMPLETION_ON_LAST',
  CONDITION_UNREACHABLE: 'CONDITION_UNREACHABLE',
});

/** Every rule here is deterministic. */
const CONFIDENCE = Object.freeze(Object.fromEntries(Object.keys(CODES).map((c) => [c, 'high'])));

const B = spec.BEATS_PER_SECTION;
const S = spec.SECTIONS_PER_BRANCH;
const STOP = spec.STOP_MARKER;

/** Surface-neutral fixes: the field to change, the value when it is known, and what to do (no CLI or op syntax). */
const FIX = {
  EMPTY_CONTENT: (x) => (x.sectionIndex == null
    ? { field: 'sections', instruction: `Give the branch ${S.min}-${S.max} sections.` }
    : { field: 'content', instruction: `Write ${B.min}-${B.max} beats, one content entry each: one short message, ending with exactly one "${STOP}" and nothing after it.` }),
  BEAT_COUNT: () => ({ field: 'content', instruction: `Write ${B.min}-${B.max} concrete moments, one content entry each, each ending with exactly one "${STOP}" and nothing after it; move extras into another section.` }),
  BEAT_WITHOUT_STOP: (x) => ({ field: 'content', instruction: `End content[${x.contentIndex}] with exactly one "${STOP}" and nothing after it (one content entry per beat).` }),
  BEAT_MULTIPLE_STOPS: (x) => ({ field: 'content', instruction: `Split content[${x.contentIndex}]: one beat per content entry, each with one "${STOP}".` }),
  TURNS_INCONSISTENT: (x) => ({ field: 'estimatedTurns', value: x.expected, instruction: `Set estimatedTurns to ${x.expected.min}-${x.expected.max} (min = beats + 1, max = 2 × beats; this section has ${x.beats} beat${x.beats === 1 ? '' : 's'}).` }),
  GENERIC_ENTRY: () => ({ field: 'entryCondition', instruction: 'Name the moment the story picks up: the same person, place or object the previous exit left the party with.' }),
  GENERIC_EXIT: () => ({ field: 'exitCondition', instruction: 'Name the in-fiction moment the players make the section\'s core beat land.' }),
  COMPLETION_MISSING: () => ({ field: 'completionNarrative', instruction: 'Write a 1-2 sentence completionNarrative that closes this exit and leans into the next entry.' }),
  COMPLETION_ON_LAST: () => ({ field: 'completionNarrative', value: null, instruction: 'Set completionNarrative to null on the last section (the scene exit takes over).' }),
  CONDITION_UNREACHABLE: () => ({ field: 'condition', instruction: 'Use an outcome value of the previous scene as this branch\'s condition.' }),
};

// The placeholder templates our own generators and fallbacks emit, as whole strings: mechanical format, not meaning.
const GENERIC_ENTRY_RE = /^\s*(previous section (is )?complete(d)?|section (begins|starts)|next section|after the previous section|continue(s)? from (the )?previous section)\s*\.?\s*$/i;
const GENERIC_EXIT_RE = /^\s*(section (activities |goal |story )?(is )?(complete(d)?|met|done|finished)|scene objective achieved|transition to (the )?next( section)?|section goal met, transition to next|objective (achieved|complete(d)?))\s*[.!]?\s*$/i;
const GENERIC_EXIT_PREFIX_RE = /^\s*(?:the\s+)?section\s+(?:activities\s+|goal\s+|story\s+)?(?:is\s+)?(?:complete(?:d)?|met|done|finished)\b[\s,:;–—-]*(?:(?:when|once|after|as soon as|if)\b)?/i;
const PLACEHOLDER_COMPLETION_RE = /^\s*(the section concludes|section complete(d)?|the scene continues|transition to next section)\.?\s*$/i;

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
/** Saved data can be anything: what a template or a regex may read of it (a String() of junk can throw). */
const plain = (v) => (typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '');

function issue(code, severity, path, message, extra = {}) {
  const x = { code, severity, confidence: 'high', path, message: `${path}: ${message}`, ...extra };
  x.fixSpec = FIX[code] ? FIX[code](x) : { field: null, instruction: '' };
  return x;
}

function asArray(v) {
  if (Array.isArray(v)) return v;
  if (v == null || v === '') return [];
  return [v];
}

/** The object entries of a list with their original index (null / non-object entries are skipped). */
function entries(v) {
  return asArray(v).map((x, i) => ({ x, i })).filter((e) => isObj(e.x));
}

/** THE beat count of a section (lib/story/sectionSpec.js countBeats: what the live game plays). */
function countBeats(section) {
  return spec.countBeats(section && section.content);
}

/** Is this exitCondition blank wording: a placeholder template, or "Section complete when" with nothing after it? */
function isGenericExit(text) {
  if (typeof text !== 'string' || !text.trim()) return false;
  if (GENERIC_EXIT_RE.test(text)) return true;
  const m = GENERIC_EXIT_PREFIX_RE.exec(text);
  return !!m && contentTokens(text.slice(m[0].length)).size < 2;
}

function autoFixable(issues) {
  return asArray(issues).filter((x) => x && x.confidence === 'high');
}

function checkBranch(branch, opts = {}) {
  const issues = [];
  const branchIndex = opts.branchIndex || 0;
  const base = `branch[${branchIndex}]`;
  const extra = { branchIndex, ...(opts.sceneNumber != null ? { sceneNumber: opts.sceneNumber } : {}) };
  const list = isObj(branch) ? entries(branch.sections) : [];
  if (list.length === 0) {
    issues.push(issue(CODES.EMPTY_CONTENT, 'error', base, 'branch has no sections', extra));
    return { ok: false, issues };
  }
  list.forEach(({ x: s, i }, k) => {
    const path = `${base}.sections[${i}]`;
    const sx = { ...extra, sectionIndex: i };
    const isLast = k === list.length - 1;
    const content = asArray(s.content).filter((c) => typeof c === 'string' && c.trim());
    if (content.length === 0) {
      issues.push(issue(CODES.EMPTY_CONTENT, 'error', path, 'section has no content beats', sx));
    } else {
      const beats = countBeats(s);
      if (beats < B.min || beats > B.max) {
        issues.push(issue(CODES.BEAT_COUNT, 'warning', path, `${beats} beats; the spec is ${B.min}-${B.max} (one "${STOP}" per beat)`, sx));
      }
      asArray(s.content).forEach((c, ci) => {
        if (typeof c !== 'string' || !c.trim()) return;
        const n = spec.countStopMarkers(c);
        if (n === 0) issues.push(issue(CODES.BEAT_WITHOUT_STOP, 'warning', path, `content[${ci}] has no "${STOP}" — the GM cannot tell where this beat ends`, { ...sx, contentIndex: ci }));
        else if (n > 1) issues.push(issue(CODES.BEAT_MULTIPLE_STOPS, 'warning', path, `content[${ci}] holds ${n} beats; put one beat per entry`, { ...sx, contentIndex: ci }));
      });
      const t = isObj(s.estimatedTurns) ? s.estimatedTurns : {};
      const min = Number(plain(t.min) || NaN);
      const max = Number(plain(t.max) || NaN);
      const want = spec.turnsForBeats(beats);
      if (!Number.isFinite(min) || !Number.isFinite(max) || min < beats || max < min || min > beats * 2 || max > beats * (s.pillar === 'social' ? spec.TALK_TURNS_PER_BEAT : 3)) {
        issues.push(issue(CODES.TURNS_INCONSISTENT, 'warning', path, `estimatedTurns ${Number.isFinite(min) ? min : '?'}-${Number.isFinite(max) ? max : '?'} does not fit ${beats} beats (expected ${want.min}-${want.max})`, { ...sx, beats, expected: want }));
      }
    }
    if (k > 0 && (!s.entryCondition || GENERIC_ENTRY_RE.test(plain(s.entryCondition)))) {
      issues.push(issue(CODES.GENERIC_ENTRY, 'warning', path, `entryCondition "${clip(s.entryCondition || '', 60)}" does not say where the story picks up`, sx));
    }
    if (!s.exitCondition || isGenericExit(s.exitCondition)) {
      issues.push(issue(CODES.GENERIC_EXIT, 'warning', path, `exitCondition "${clip(s.exitCondition || '', 60)}" names no in-fiction event`, sx));
    }
    if (isLast) {
      if (s.completionNarrative != null && plain(s.completionNarrative).trim() !== '') {
        issues.push(issue(CODES.COMPLETION_ON_LAST, 'warning', path, 'completionNarrative should be null on the last section (the scene exit takes over)', sx));
      }
    } else if (!s.completionNarrative || PLACEHOLDER_COMPLETION_RE.test(plain(s.completionNarrative))) {
      issues.push(issue(CODES.COMPLETION_MISSING, 'warning', path, 'completionNarrative is missing or a placeholder; it must bridge into the next section', sx));
    }
  });
  return { ok: !issues.some((x) => x.severity === 'error'), issues };
}

const outcomeValue = (o) => plain(o && o.value).trim().toLowerCase();

function checkSceneTransition(previousScene, nextScene) {
  const issues = [];
  const prevBranches = entries(previousScene && previousScene.branch).map((e) => e.x);
  const nextBranches = entries(nextScene && nextScene.branch);
  if (prevBranches.length === 0 || nextBranches.length === 0) return issues;
  const sceneNumber = nextScene.sceneNumber;
  const outcomeValues = new Set(prevBranches.flatMap((b) => asArray(b.outcomes).map(outcomeValue)).filter(Boolean));
  nextBranches.forEach(({ x: nb, i: bi }) => {
    const cond = plain(nb.condition).trim().toLowerCase();
    if (nextBranches.length > 1 && cond && outcomeValues.size > 0 && !outcomeValues.has(cond)) {
      issues.push(issue(CODES.CONDITION_UNREACHABLE, 'warning', `branch[${bi}]`, `condition "${plain(nb.condition)}" is not an outcome of scene ${plain(previousScene.sceneNumber)}`, { sceneNumber, branchIndex: bi }));
    }
  });
  return issues;
}

function checkScene(scene, opts = {}) {
  const issues = [];
  const sceneNumber = scene && scene.sceneNumber;
  entries(scene && scene.branch).forEach(({ x: b, i: bi }) => {
    issues.push(...checkBranch(b, { branchIndex: bi, sceneNumber }).issues);
  });
  if (opts.previousScene) issues.push(...checkSceneTransition(opts.previousScene, scene));
  if (opts.nextScene) {
    for (const x of checkSceneTransition(scene, opts.nextScene)) {
      issues.push({ ...x, path: `next-scene.${x.path}`, message: `next-scene.${x.message}` });
    }
  }
  return { ok: !issues.some((x) => x.severity === 'error'), issues };
}

function checkQuest(scenes) {
  const ordered = asArray(scenes).filter(isObj).slice().sort((a, b) => (Number(plain(a.sceneNumber)) || 0) - (Number(plain(b.sceneNumber)) || 0));
  const issues = [];
  ordered.forEach((scene, i) => {
    const r = checkScene(scene, { previousScene: ordered[i - 1] || null });
    issues.push(...r.issues.map((x) => (x.sceneNumber == null ? { ...x, sceneNumber: scene.sceneNumber } : x)));
  });
  return { ok: !issues.some((x) => x.severity === 'error'), issues };
}

function repairBranch(branch, opts = {}) {
  const fixTurns = opts.turns !== false;
  const fixes = [];
  const list = isObj(branch) ? entries(branch.sections) : [];
  list.forEach(({ x: s, i }, k) => {
    const isLast = k === list.length - 1;
    if (isLast) {
      if (s.completionNarrative != null) {
        s.completionNarrative = null;
        fixes.push(`sections[${i}].completionNarrative → null (last section)`);
      }
    } else if (!s.completionNarrative || PLACEHOLDER_COMPLETION_RE.test(plain(s.completionNarrative))) {
      const next = list[k + 1].x;
      const bridge = asSentence(plain(s.exitCondition)) || asSentence(plain(next.entryCondition));
      if (bridge && !isGenericExit(s.exitCondition)) {
        s.completionNarrative = bridge;
        fixes.push(`sections[${i}].completionNarrative ← exitCondition bridge`);
      }
    }
    const beats = fixTurns ? countBeats(s) : 0;
    if (beats > 0) {
      const want = spec.turnsForBeats(beats);
      const t = isObj(s.estimatedTurns) ? s.estimatedTurns : {};
      if (Number(plain(t.min)) !== want.min || Number(plain(t.max)) !== want.max) {
        s.estimatedTurns = want;
        fixes.push(`sections[${i}].estimatedTurns → ${want.min}-${want.max} (${beats} beats)`);
      }
    }
  });
  return { branch, fixes };
}

function repairScene(scene) {
  const fixes = [];
  entries(scene && scene.branch).forEach(({ x: b, i: bi }) => {
    for (const f of repairBranch(b).fixes) fixes.push(`branch[${bi}].${f}`);
  });
  return { scene, fixes };
}

function summarize(issues) {
  const byCode = {};
  let errors = 0;
  let warnings = 0;
  for (const x of asArray(issues)) {
    byCode[x.code] = (byCode[x.code] || 0) + 1;
    if (x.severity === 'error') errors++;
    else warnings++;
  }
  return { errors, warnings, byCode };
}

/** Compact, JSON-safe report for a build job's step output. */
function jobReport(issues, { max = 40 } = {}) {
  const list = asArray(issues);
  return {
    ...summarize(list),
    issues: list.slice(0, max).map((x) => ({
      code: x.code, severity: x.severity, ...(x.confidence ? { confidence: x.confidence } : {}), path: x.path, message: x.message,
      ...(x.sceneNumber != null ? { sceneNumber: x.sceneNumber } : {}),
    })),
    truncated: Math.max(0, list.length - max),
  };
}

function formatIssues(issues, { max = 30 } = {}) {
  const list = asArray(issues);
  const lines = list.slice(0, max).map((x) => `- [${x.code}]${x.sceneNumber != null ? ` scene ${x.sceneNumber}` : ''} ${x.message}`);
  if (list.length > max) lines.push(`- … ${list.length - max} more`);
  return lines.join('\n');
}

module.exports = {
  CODES,
  CONFIDENCE,
  checkBranch,
  checkScene,
  checkSceneTransition,
  checkQuest,
  repairBranch,
  repairScene,
  countBeats,
  isGenericExit,
  autoFixable,
  summarize,
  jobReport,
  formatIssues,
};
