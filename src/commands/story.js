'use strict';

const path = require('path');
const { CliError, EXIT, usage } = require('../exit');
const { WB, addr, chapterOf, campaignDoc } = require('../resolve');
const { formatAddress, mapAddresses, parseAddress, fromServerAddress } = require('../address');
const { renderFlowText } = require('../flowText');
const { parseOutline, OUTLINE_MARKDOWN_HELP } = require('../outline');
const SC = require('../snapshots/author/storyCraft');
const { outlineView } = require('../snapshots/author/flowView');
const { cliFix } = require('../review');
const continuity = require('../snapshots/story/structureChecks');
const { TEXT_STYLES, DEFAULT_TEXT_STYLE, isTextStyle } = require('../snapshots/story/textStyle');
const SCHEMAS = require('../snapshots/schemas.json');

/** branch.fightStyle's values (lib/author/constants.js FIGHT_STYLES, through the schema snapshot). */
const FIGHT_STYLES = SCHEMAS.enums.fightStyle || ['auto', 'tactical', 'quick'];

const STRICT = { name: 'strict', type: 'boolean', summary: 'story-flow warnings are errors (exit 1)' };

/**
 * Every exact-facts command says so: these checks never read what the text means. `state` is the server's
 * aiReview (with `available`: whether this campaign has the AI story review); offline it is unknown.
 */
function noteReviewNotRun(ctx, state = SC.AI_REVIEW_NOT_RUN) {
  ctx.out.aiReview(state);
  ctx.out.diag('info', 'AI_REVIEW_NOT_RUN', state.note);
}

/** Recommend the paid AI story review only where the server said this campaign has it. */
const reviewAvailable = (state) => !!(state && state.available === true);

function fixed(i) {
  const fix = cliFix(i);
  return `${i.message}${fix ? ` (fix: ${fix})` : ''}`;
}

// ---------------------------------------------------------------------------
// wg flow
// ---------------------------------------------------------------------------

const flow = {
  name: 'flow',
  summary: 'The story flow of a campaign, chapter, quest or scene, for review (FREE): objective → scenes → branches → sections (entry → beats → exit → bridge) → hand-offs, where NPCs are introduced, exact-fact warnings; data.aiReview.available says whether this campaign has the AI story review, which reads what the text means',
  cost: 'free',
  scope: 'read',
  args: [{ name: 'address', required: true }],
  flags: [{ name: 'full', type: 'boolean', summary: 'expand everything (default: a campaign or chapter to branch level; a scene with its neighbours, the rest summarised)' }],
  examples: [
    'wg flow quest:ember-vale/act1_ch1/Main-1',
    'wg flow scene:ember-vale/act1_ch1/Main-1/2',
    'wg flow ember-vale --full',
  ],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['campaign', 'chapter', 'quest', 'scene', 'branch', 'section']);
    const query = { campaignName: a.campaign };
    if (a.kind === 'chapter') query.mapName = (await chapterOf(ctx, a)).mapName;
    else if (a.mapName) query.mapName = a.mapName;
    if (a.questId) query.questId = a.questId;
    if (a.sceneNumber) query.sceneNumber = a.sceneNumber;
    if (ctx.flags.full) query.depth = 'full';
    const r = await ctx.api().get(`${WB}/author/flow`, { query });
    const { ok, cost, campaignName, aiReview, ...rest } = r; // eslint-disable-line no-unused-vars
    const review = aiReview && typeof aiReview === 'object' ? aiReview : SC.AI_REVIEW_NOT_RUN;
    const view = mapAddresses(rest, a.campaign);
    if (view.truncated && Array.isArray(view.truncated.quests)) view.truncated.quests = view.truncated.quests.map((q) => fromServerAddress(q, a.campaign));
    const issues = (view.issues || []).map((i) => (i.fixSpec ? { ...i, fix: cliFix(i) } : i));
    view.issues = issues;
    for (const i of issues) ctx.out.diag('warn', i.code, fixed(i), i.address);
    // (hints: nothing to fix)
    for (const i of view.hints || []) ctx.out.diag('info', i.code, fixed(i), i.address);
    if (view.truncated) {
      ctx.out.diag('warn', 'FLOW_TRUNCATED', view.truncated.note);
      for (const q of (view.truncated.quests || []).slice(0, 3)) ctx.out.next(`wg flow ${q}`);
    }
    const text = renderFlowText(view);
    const reviewOn = reviewAvailable(review);
    ctx.out.human = `${text}\n\n${review.note}\n${reviewOn ? `Run it: wg review ${formatAddress(a)}` : `The AI story review is not turned on for this campaign: play it (wg play ${a.campaign}).`}`;
    noteReviewNotRun(ctx, review);
    if (issues.length) {
      ctx.out.next(`wg get ${issues[0].address}`);
      ctx.out.next(`wg validate ${a.campaign} --strict`);
    } else if (a.kind === 'campaign' || a.kind === 'chapter') {
      ctx.out.next(`wg flow ${formatAddress(a)} --full`);
    }
    if (reviewOn) ctx.out.next(`wg review ${formatAddress(a)}`);
    else ctx.out.next(`wg play ${a.campaign}`);
    return { address: formatAddress(a), scope: view.scope, storyCraftVersion: view.storyCraftVersion, counts: view.counts, issues, ...(view.truncated ? { truncated: view.truncated } : {}), text, view };
  },
};

// ---------------------------------------------------------------------------
// wg plan
// ---------------------------------------------------------------------------

function outlineAddresses() {
  return {
    quest: () => 'outline',
    scene: (n) => `scene ${n}`,
    branch: (n, b) => `scene ${n} #${b}`,
    section: (n, b, s) => `scene ${n} #${b} [${s}]`,
  };
}

/** A batch's scenes are addressed INTO the batch (ops[i].data.branches.b…), like wg apply's checks: an appended scene has no number yet. */
function opsAddresses(scenes, quest) {
  const opOf = (n) => (scenes.find((s) => s.sceneNumber === n) || {}).opIndex;
  return {
    quest: () => quest || 'ops',
    scene: (n) => `ops[${opOf(n)}]`,
    branch: (n, b) => `ops[${opOf(n)}].data.branches.${b}`,
    section: (n, b, s) => `ops[${opOf(n)}].data.branches.${b}.sections.${s}`,
  };
}

function cliAddresses(q) {
  const base = `${q.campaign}/${q.mapName}/${q.questId}`;
  return {
    quest: () => `quest:${base}`,
    scene: (n) => `scene:${base}/${n}`,
    branch: (n, b) => `branch:${base}/${n}#${b}`,
    section: (n, b, s) => `section:${base}/${n}#${b}/${s}`,
  };
}

/** Errors the server would refuse (or the game could not play), found before any write. */
function planErrors(o, at) {
  const out = [];
  for (const s of o.scenes) {
    if (!s.branches.length) out.push({ code: 'PLAN_NO_BRANCHES', address: at.scene(s.sceneNumber), message: `Scene ${s.sceneNumber} has no branch.`, fix: 'Give it one branch (objective, location, sections).' });
    s.branches.forEach((b, bi) => {
      if (s.branches.length > 1 && !b.condition) {
        out.push({ code: 'PLAN_CONDITION_REQUIRED', address: at.branch(s.sceneNumber, bi), message: 'Every branch of a multi-branch scene needs a condition (the server refuses it).', fix: 'Set condition to the previous scene\'s outcome value that leads here.' });
      }
      if (b.sections.length > 8) out.push({ code: 'PLAN_TOO_MANY_SECTIONS', address: at.branch(s.sceneNumber, bi), message: `${b.sections.length} sections; the server allows at most 8 (the spec is 3-5).`, fix: 'Split the branch across two scenes.' });
      // branch.fightStyle is an exact enum the server checks (Tactics mode: wg explain content)
      if (b.fightStyle !== undefined && !FIGHT_STYLES.includes(b.fightStyle)) {
        out.push({ code: 'PLAN_FIGHT_STYLE', address: at.branch(s.sceneNumber, bi), message: `Fight "${b.fightStyle}" is not one of ${FIGHT_STYLES.join(', ')} (the server refuses it).`, fix: 'Take the line out: fights play in the chat, with pictures.' });
      }
      // n87 a kind-or-cruel moment the server would refuse: setup, kind and cruel are all required (exact blanks)
      (b.sections || []).forEach((sec, si) => {
        const d = sec && sec.deed;
        if (!d || typeof d !== 'object') return;
        const missing = ['setup', 'kind', 'cruel'].filter((k) => !(typeof d[k] === 'string' && d[k].trim()));
        if (missing.length) {
          out.push({ code: 'PLAN_DEED_INCOMPLETE', address: at.section(s.sceneNumber, bi, si), message: `The section's deed has no ${missing.join(', ')} (the server refuses a deed without setup, kind and cruel).`, fix: 'Write "Deed: <who is at the party\'s mercy> · Kind: <…> · Cruel: <…>" under the section, or take the Deed line out.' });
        }
      });
    });
  }
  return out;
}

// A fight needs foes the game can stage: the Game Master starts battle mode only against the branch's enemies list
// or its major NPCs. Exact facts: a section's pillar and two lists. The server's validate says the same
// (COMBAT_NO_ENEMIES): a warning when nobody is on either list, a hint when its foes can only be the branch's own NPCs.
const FIGHT_PILLARS = new Set(['combat', 'ambush']);
function planWarnings(o, at) {
  const out = [];
  for (const s of o.scenes) {
    s.branches.forEach((b, bi) => {
      const fight = (b.sections || []).find((x) => FIGHT_PILLARS.has(String(x.pillar || '').toLowerCase()));
      if (fight && !(b.enemies || []).length && (b.majorNPCs || []).length) {
        out.push({ code: 'PLAN_FIGHT_NO_ENEMIES', severity: 'info', address: at.branch(s.sceneNumber, bi), message: `A ${String(fight.pillar).toLowerCase()} section ("${fight.sectionName || 'unnamed'}") with no enemies listed: its foes can only be NPCs of this branch (${b.majorNPCs.join(', ')}), and no reinforcements come.` });
      } else if (fight && !(b.enemies || []).length) {
        out.push({ code: 'PLAN_FIGHT_NO_ENEMIES', severity: 'warning', address: at.branch(s.sceneNumber, bi), message: `A ${String(fight.pillar).toLowerCase()} section ("${fight.sectionName || 'unnamed'}"), but the branch lists no enemies (and no NPCs who could be the foes), so the game cannot start battle mode for that fight.`, fix: 'Add an "Enemies: <foe types>" line to the branch, and an enemy.upsert (attacks, armorClass, maxHealth) for each when you write it.' });
      }
    });
  }
  return out;
}

/**
 * n91 fixes: the text style whose limits the outline is checked against (beats per section, beat and opening lengths).
 * --text-style wins; else the campaign's own style when the outline names its campaign (one free read: wg list's
 * textStyle, the style the world plays); else simple, the default style. An exact enum: nothing reads meaning.
 * One quick try: the plan is a local check, and never waits minutes on a server that does not answer.
 */
const PLAN_STYLE_READ = { retries: 0, timeoutMs: 8000 };

async function planTextStyle(ctx, campaign) {
  const asked = ctx.flags['text-style'];
  if (asked) return { textStyle: asked, from: 'flag' };
  if (!campaign) return { textStyle: DEFAULT_TEXT_STYLE, from: 'default' };
  try {
    const doc = await campaignDoc(ctx, campaign, PLAN_STYLE_READ);
    if (isTextStyle(doc && doc.textStyle)) return { textStyle: doc.textStyle, from: 'campaign', campaign };
    ctx.out.diag('info', 'PLAN_TEXT_STYLE_DEFAULT', `Campaign "${campaign}" did not say its text style: checking against the ${DEFAULT_TEXT_STYLE} limits. Pass --text-style rich for a rich world.`);
  } catch (e) {
    ctx.out.diag('info', 'PLAN_TEXT_STYLE_DEFAULT', `Could not read campaign "${campaign}"'s text style (${(e && e.code) || (e && e.message) || 'error'}): checking against the ${DEFAULT_TEXT_STYLE} limits. Pass --text-style simple|rich to choose.`);
  }
  return { textStyle: DEFAULT_TEXT_STYLE, from: 'default', campaign };
}

const QUESTIONS = (what) => [
  'Questions for you:',
  '- Does each scene follow from the last? Does any part feel rushed, slow or confusing?',
  '- Anything to change, cut or add: scenes, people, places, the ending?',
  '- Is the last scene here the quest\'s last? When it ends the quest ends, so it must resolve the quest objective.',
  `- OK to write ${what} now?`,
];

const plan = {
  name: 'plan',
  summary: 'Check a story outline (outline.md, outline.json or a wg apply batch) against the story spec BEFORE writing (FREE, local; when the outline names its campaign it reads that world\'s text style, one free read, unless --text-style says it): exact facts only (counts, beats, beat lengths for the world\'s text style, text after the marker, blanks, routing), and a review to show the human. It does not read what the outline means: that is for the human, who reads the review and answers its questions',
  cost: 'free',
  scope: null,
  args: [{ name: 'outline.md|outline.json|ops.json|-', required: false }],
  flags: [
    STRICT,
    { name: 'template', type: 'boolean', summary: 'print a markdown outline template' },
    { name: 'text-style', type: 'string', choices: TEXT_STYLES, summary: 'the world\'s text style for the limits: simple | rich (default: the campaign\'s own style when the outline names its campaign, else simple)' },
  ],
  examples: [
    'wg plan outline.md',
    'wg plan ops.json --strict',
    'wg plan outline.md --text-style rich',
    'wg plan --template > outline.md',
  ],
  async run(ctx) {
    if (ctx.flags.template) {
      ctx.out.human = OUTLINE_MARKDOWN_HELP;
      return { template: OUTLINE_MARKDOWN_HELP, storyCraftVersion: SC.STORY_CRAFT_VERSION, spec: SC.STORY_SPEC };
    }
    const [spec] = ctx.args;
    if (!spec) throw usage('wg plan needs an outline file (outline.md, outline.json, ops.json or -)', { next: ['wg plan --template'] });
    let text;
    try {
      text = ctx.readInput(spec);
    } catch (e) {
      if (e && e.code === 'ENOENT') throw usage(`No such file: ${spec}`, { next: ['wg plan --template'] });
      throw e;
    }
    let o;
    try {
      o = parseOutline(text, { name: spec });
    } catch (e) {
      throw usage(`${spec} is ${e.message}`, { next: ['wg plan --template'] });
    }
    if (!o.scenes.length) {
      throw new CliError(EXIT.USAGE, 'EMPTY_OUTLINE', `${spec} has no scenes to review${o.notes.length ? ` (${o.notes[0]})` : ''}`, {
        data: { format: o.format, notes: o.notes, template: OUTLINE_MARKDOWN_HELP }, next: ['wg plan --template'],
      });
    }
    let q = null;
    if (o.questAddress) {
      try {
        q = parseAddress(o.questAddress.replace(/^(?!quest:)/, 'quest:'), { defaultCampaign: ctx.defaultCampaign || o.campaign, expect: ['quest'] });
      } catch (e) {
        o.notes.push(`quest address "${o.questAddress}" ignored: ${e.message}`);
      }
    }
    const at = o.format === 'ops' ? opsAddresses(o.scenes, q ? formatAddress(q) : null) : q ? cliAddresses(q) : outlineAddresses();
    const style = await planTextStyle(ctx, q ? q.campaign : (o.campaign || null));
    const view = outlineView({
      campaign: { name: q ? q.campaign : (o.campaign || null), premise: o.premise },
      textStyle: style.textStyle,
      quest: { ...o.quest, ...(q ? { id: q.questId } : {}) },
      scenes: o.scenes,
      npcs: o.npcs,
      addr: at,
      mapName: q ? q.mapName : null,
      // a batch that does not write the quest is appended to an existing one
      questChecks: o.format !== 'ops' || !!(o.quest.questObjective || o.quest.name),
      // an ops batch appends: its first scene is not the quest's first (no scene-1 hook check)
      questStart: o.format !== 'ops',
      continuity,
    });
    // the core's errors (an empty section or branch) block like the server's refusals
    const errors = [...planErrors(o, at), ...view.issues.filter((i) => i.severity === 'error')];
    const rest = [...planWarnings(o, at), ...view.issues.filter((i) => i.severity !== 'error'), ...(view.hints || [])];
    const warnings = rest.filter((i) => i.severity !== 'info');
    const level = ctx.flags.strict ? 'error' : 'warn';
    for (const e of errors) ctx.out.diag('error', e.code, fixed(e), e.address);
    for (const i of warnings) ctx.out.diag(level, i.code, fixed(i), i.address);
    // (a hint: nothing to fix, and never counted, whatever --strict says)
    for (const i of rest) if (i.severity === 'info') ctx.out.diag('info', i.code, fixed(i), i.address);
    for (const n of o.notes) ctx.out.diag('info', 'PLAN_NOTE', n);
    noteReviewNotRun(ctx);
    const blocking = errors.length + (ctx.flags.strict ? warnings.length : 0);
    const first = o.format === 'ops' ? `the ${o.scenes.length === 1 ? 'scene' : 'scenes'} in this batch` : `scene ${o.scenes[0].sceneNumber}`;
    const title = `OUTLINE REVIEW: ${o.quest.name ? `"${o.quest.name}" ` : ''}${path.basename(spec === '-' ? 'stdin' : spec)} (story craft v${SC.STORY_CRAFT_VERSION}, ${style.textStyle} text)`;
    const review = [
      renderFlowText(view, { addresses: false, title }),
      ...(errors.length ? ['', 'MUST FIX BEFORE WRITING', ...errors.map((e) => `  ! ${e.code}: ${fixed(e)}${e.address ? ` @ ${e.address}` : ''}`)] : []),
      '',
      ...QUESTIONS(first),
    ].join('\n');
    ctx.out.human = review;
    if (blocking) {
      ctx.exit = EXIT.FAIL;
      ctx.out.diag('error', 'PLAN_NOT_READY', `${blocking} problem(s) to fix before writing${ctx.flags.strict && warnings.length ? ' (--strict: story-flow warnings count)' : ''}.`);
      ctx.out.next(ctx.rerun());
    } else if (o.format === 'ops') {
      ctx.out.next(`wg apply ${spec} --dry-run`);
    } else {
      ctx.out.next('wg schema scene.insert');
    }
    return {
      file: spec,
      format: o.format,
      storyCraftVersion: SC.STORY_CRAFT_VERSION,
      // the limits it was checked against, and where that style came from (flag | campaign | default)
      textStyle: style.textStyle,
      textStyleFrom: style.from,
      ready: !blocking,
      // the collaborative step this review is for (see wg explain workflow)
      ask: blocking
        ? 'Fix the problems above (or discuss them with the human), then run wg plan again.'
        : 'Show data.review to the human and ask whether the flow works. Write nothing until they agree.',
      quest: Object.fromEntries(Object.entries({ ...(q ? { address: formatAddress(q) } : {}), ...o.quest }).filter(([, v]) => v !== undefined)),
      counts: view.counts,
      errors,
      issues: warnings,
      notes: o.notes,
      review,
      view,
    };
  },
};

module.exports = [flow, plan];
