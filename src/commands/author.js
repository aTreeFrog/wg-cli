'use strict';

const fs = require('fs');
const path = require('path');
const { CliError, EXIT, usage } = require('../exit');
const { splitAssignments } = require('../args');
const { formatAddress, mapAddresses, toServerAddress } = require('../address');
const { OP_DATA_ENTITY, SET_OP_FOR_KIND, targetFor, normaliseBatch } = require('../ops');
const { entitySchema, buildData } = require('../schema');
const { WB, addr, chapterOf, branchDoc, sceneDoc, questFlow, questList, campaignDoc } = require('../resolve');
const { ledgerGet, ledgerPut } = require('../config');
const { canonicalJson, sha256, truncate } = require('../util');
const { summarizeDiff, flowPrechecks } = require('../review');
const { AI_REVIEW_NOT_RUN, STORY_SPEC: SPEC, BEAT_MARKER } = require('../snapshots/author/storyCraft');
const { exampleBatch } = require('../example');
const BILLING = require('../snapshots/billing.json');
const { epicExampleBatch } = require('../exampleEpic');

const DRY = { name: 'dry-run', type: 'boolean', summary: 'validate and show the diff; write nothing' };
const DATA = { name: 'data', type: 'string', summary: 'JSON object, @file.json, or - (stdin); merged under key=value pairs' };

const CREATE_OPS = new Set(['scene.insert', 'branch.add', 'section.add', 'lore.add', 'monitor.add']);

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

/** --data: inline JSON, @file, - (stdin) or a path to a .json file. */
function readData(ctx, spec) {
  if (spec === undefined) return undefined;
  let text = spec;
  if (spec === '-') text = ctx.readInput('-');
  else if (spec.startsWith('@')) text = ctx.readInput(spec.slice(1));
  else if (!/^\s*[[{]/.test(spec) && fs.existsSync(path.resolve(ctx.cwd, spec))) text = ctx.readInput(spec);
  try {
    return JSON.parse(text);
  } catch (e) {
    throw usage(`--data is not valid JSON (${e.message})`);
  }
}

function mergeDeep(a, b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return b === undefined ? a : b;
  const out = { ...(a && typeof a === 'object' && !Array.isArray(a) ? a : {}) };
  for (const [k, v] of Object.entries(b)) out[k] = (v && typeof v === 'object' && !Array.isArray(v)) ? mergeDeep(out[k], v) : v;
  return out;
}

function prune(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const inner = prune(v);
      if (Object.keys(inner).length) out[k] = inner;
    } else out[k] = v;
  }
  return out;
}

// What a new or removed thing of the diff is called: an item or a spot by its name, a moment by its title, a room, a path.
const CALLED = ['name', 'questionTitle', 'sectionName', 'objectiveTitle'];

/** A value of the diff in words: a thing by its name, several by theirs, one without a name by what it says ("act 1, scene 2"). */
function inWords(v) {
  if (v === undefined) return '∅';
  if (v === null || typeof v !== 'object') return String(v);
  if (Array.isArray(v)) return v.map(inWords).join(', ') || '[]';
  const called = CALLED.map((k) => v[k]).find((x) => typeof x === 'string' && x.trim());
  return called || Object.entries(v).filter(([, x]) => x !== undefined && x !== null && x !== '').map(([k, x]) => `${k} ${inWords(x)}`).join(', ') || '{}';
}

function renderDiff(campaign, r) {
  const lines = [];
  const diff = r.diff || [];
  lines.push(r.dryRun ? `DRY RUN: nothing was written. ${diff.length} document(s) would change:` : `applied batch ${r.batchId || '-'}: ${diff.length} document(s) changed:`);
  for (const s of r.summary || []) lines.push(`  ${s}`);
  if ((r.storyFlow || {}).warnings) lines.push(`story flow: ${r.storyFlow.warnings} warning(s) in what this batch writes (see diagnostics; wg plan <file> reviews it)`);
  lines.push('', 'details:');
  for (const d of diff) {
    lines.push(`${d.action === 'create' ? '+' : d.action === 'delete' ? '-' : '~'} ${d.address} (${d.kind})`);
    for (const c of (d.changes || []).slice(0, 12)) {
      lines.push(`    ${c.path}: ${truncate(inWords(c.before), 60)} -> ${truncate(inWords(c.after), 60)}`);
    }
    if ((d.changes || []).length > 12) lines.push(`    … ${(d.changes || []).length - 12} more`);
  }
  for (const res of r.results || []) lines.push(`${res.action} ${res.address}${res.questId ? ` (${res.questId})` : ''}`);
  return lines.join('\n');
}

/** Whether an op brings any text: that is looked at, and added up. Taking something away is not. */
const hasWords = ({ op, target, ...rest }) => { const any = (v) => (typeof v === 'string' ? !!v.trim() : !!v && typeof v === 'object' && Object.values(v).some(any)); return any(rest); };

/**
 * POST author/apply (no price of its own, atomic). Batches that CREATE content are recorded
 * in the local ledger: re-running the identical batch is skipped (exit 0,
 * ALREADY_APPLIED) instead of inserting the content twice; --new overrides.
 * `gone`: the caller has just read that what it creates is not there (any more), so an earlier identical batch does not count.
 */
async function submitBatch(ctx, { campaign, ops, note, dryRun, gone = false }) {
  const env = ctx.env;
  const api = ctx.api();
  const creates = ops.some((o) => CREATE_OPS.has(o.op) || (o.op === 'quest.upsert' && !(o.target && o.target.questId)));
  const key = `apply:${sha256(`${ctx.auth().api}|${campaign}|${canonicalJson(ops)}`)}`;
  ctx.out.cost({ credits: 0, ...(ops.some(hasWords) ? { writing: BILLING.writing } : { free: true }) });
  if (!dryRun && creates && !gone && !ctx.flags.new) {
    const prior = ledgerGet(env, key);
    if (prior && prior.batchId && !prior.reverted) {
      ctx.out.diag('info', 'ALREADY_APPLIED', `This exact batch was already applied as ${prior.batchId}; skipped so nothing is created twice. Use --new to apply it again.`);
      ctx.out.next(`wg history campaign:${campaign}`);
      return { skipped: true, batchId: prior.batchId, campaign };
    }
  }
  // exact story checks on the branches this batch writes (local, free; warnings only). They do not read what the text means.
  const found = flowPrechecks(ops);
  for (const i of found) ctx.out.diag(i.severity === 'info' ? 'info' : 'warn', i.code, `${i.message}${i.fix ? ` (fix: ${i.fix})` : ''}`, i.address);
  const flowIssues = found.filter((i) => i.severity !== 'info');
  ctx.out.aiReview(AI_REVIEW_NOT_RUN);
  let r;
  try {
    r = await api.post(`${WB}/author/apply`, { campaignName: campaign, ops, dryRun: !!dryRun, ...(note ? { note } : {}) });
  } catch (e) {
    if (e instanceof CliError && e.extra && e.extra.data && Array.isArray(e.extra.data.errors)) {
      e.extra.diagnostics = e.extra.data.errors.map((x) => ({
        level: 'error', code: e.code, message: x.message,
        where: x.index === null || x.index === undefined ? (x.path || null) : `ops[${x.index}]${x.path ? `.${x.path}` : ''}`,
      }));
      e.extra.data = mapAddresses(e.extra.data, campaign);
      e.extra.next = [...(e.extra.next || []), ...(e.code === 'VALIDATION_FAILED' ? ['wg schema <op>   # e.g. wg schema branch.update'] : [])];
    }
    throw e;
  }
  const data = mapAddresses({
    campaign, dryRun: !!r.dryRun, batchId: r.batchId || null, results: r.results || [], diff: r.diff || [], warnings: r.warnings || [],
  }, campaign);
  // one line per story address, ready to show the human ("+ scene:… new", "~ section:…#0/2: content, exitCondition")
  const summary = summarizeDiff(data.diff);
  data.summary = summary.lines;
  data.changes = summary.groups;
  if (flowIssues.length) data.storyFlow = { warnings: flowIssues.length, issues: flowIssues };
  for (const w of data.warnings) ctx.out.diag('warn', w.code, w.message, w.address);
  if (!dryRun && r.batchId) {
    if (creates) ledgerPut(env, key, { batchId: r.batchId, campaign, kind: 'apply' });
    ledgerPut(env, `batch:${r.batchId}`, { batchId: r.batchId, campaign, applyKey: creates ? key : null });
  }
  if (dryRun) ctx.out.next(ctx.rerun().replace(/ --dry-run(=\S+)?/, ''));
  else ctx.out.next(`wg validate ${campaign}`);
  ctx.out.human = renderDiff(campaign, data);
  return data;
}

async function chapterResolver(ctx) {
  return (a) => chapterOf(ctx, a);
}

/** One-op writer: parent address + flags/data/assignments -> author/apply. */
async function writeOne(ctx, { op, address, data, target }) {
  const resolvedTarget = await targetFor(op, address, { chapterOf: await chapterResolver(ctx) });
  const finalTarget = resolvedTarget === undefined && !target ? undefined : { ...(resolvedTarget || {}), ...(target || {}) };
  const one = { op, ...(finalTarget ? { target: finalTarget } : {}), ...(data !== undefined ? { data } : {}) };
  return submitBatch(ctx, { campaign: address.campaign, ops: [one], dryRun: ctx.flags['dry-run'] });
}

/** Data for a writer: --data, then quick flags, then key=value pairs (validated against the schema). */
function writerData(ctx, entity, quick, extraArgs) {
  const { assignments, rest } = splitAssignments(extraArgs);
  if (rest.length) throw usage(`Unexpected argument "${rest[0]}" (fields are key=value or key:=json)`);
  const base = readData(ctx, ctx.flags.data);
  const schema = entity ? entitySchema(entity) : null;
  return mergeDeep(mergeDeep(base || {}, prune(quick)), buildData(assignments, schema, ctx.readInput));
}

const BRANCH_QUICK = [
  { name: 'objective', type: 'string', summary: 'player-facing objective' },
  { name: 'objective-title', type: 'string' },
  { name: 'location', type: 'string', summary: 'locationName' },
  { name: 'location-details', type: 'string', summary: 'what the place looks like (drives the scene image)' },
  { name: 'condition', type: 'string', summary: 'which previous outcome leads here (needed when a scene has 2+ branches)' },
  { name: 'setup', type: 'string', summary: 'sceneEntry.narrativeSetup' },
  { name: 'exit-line', type: 'string', summary: 'sceneExit.outputLine' },
  { name: 'opening', type: 'string', summary: `defaultOpeningMessage: the first message the player reads (scene 1: two sentences, ${SPEC.openingChars.firstScene} characters at most; later: ${SPEC.openingChars.laterScene}); no closing question` },
  { name: 'outcome', type: 'list', summary: 'value:meaning (repeatable): the outcome pool the next scene branches on' },
];

/** n87 a kind-or-cruel moment from flags (section.deed: setup, kind and cruel go together; the server checks the rest). */
const DEED_FLAGS = [
  { name: 'deed-setup', type: 'string', summary: 'deed.setup: who or what is at the party\'s mercy here, and why it is a real choice (a beat stages it too)' },
  { name: 'deed-kind', type: 'string', summary: 'deed.kind: what a kind choice looks like here, and what follows' },
  { name: 'deed-cruel', type: 'string', summary: 'deed.cruel: what a cruel choice looks like here, and what follows' },
  { name: 'deed-witness', type: 'list', summary: 'deed.witnesses: an NPC on stage who sees it and will remember, by the exact name of their NPC record (repeatable)' },
  { name: 'deed-remember-kind', type: 'string', summary: 'deed.remember.kind: the line a kind choice leaves with the witnesses, e.g. "spared the poacher who begged for his life"' },
  { name: 'deed-remember-cruel', type: 'string', summary: 'deed.remember.cruel: the line a cruel choice leaves with the witnesses' },
];

function deedQuick(f) {
  const any = DEED_FLAGS.some((d) => f[d.name] !== undefined);
  if (!any) return undefined;
  if (!f['deed-setup'] || !f['deed-kind'] || !f['deed-cruel']) throw usage('A deed needs --deed-setup, --deed-kind and --deed-cruel together (wg explain deeds)');
  return {
    setup: f['deed-setup'], kind: f['deed-kind'], cruel: f['deed-cruel'],
    witnesses: f['deed-witness'] && f['deed-witness'].length ? f['deed-witness'] : undefined,
    remember: { kind: f['deed-remember-kind'], cruel: f['deed-remember-cruel'] },
  };
}

function branchQuick(f) {
  const outcomes = (f.outcome || []).map((o) => {
    const i = o.indexOf(':');
    return i > 0 ? { value: o.slice(0, i).trim(), meaning: o.slice(i + 1).trim() } : { value: o.trim() };
  });
  return {
    objective: f.objective,
    objectiveTitle: f['objective-title'],
    locationName: f.location,
    locationDetails: f['location-details'],
    condition: f.condition,
    sceneEntry: { narrativeSetup: f.setup },
    sceneExit: { outputLine: f['exit-line'] },
    defaultOpeningMessage: f.opening,
    ...(outcomes.length ? { outcomes } : {}),
  };
}

// ---------------------------------------------------------------------------
// apply
// ---------------------------------------------------------------------------

/** wg apply --example [--campaign X] [--out ops.json]: a playable first quest to edit (writes nothing to the server). */
async function exampleRun(ctx, spec) {
  if (spec) throw usage('wg apply --example takes no file; use --out <file> to save the batch');
  const campaign = ctx.defaultCampaign;
  if (!campaign) {
    throw usage('wg apply --example needs the campaign it is for: --campaign <name> (the name you gave wg create)', {
      next: ['wg list', 'wg apply --example --campaign <name> --out ops.json'],
    });
  }
  const epic = !!ctx.flags.epic;
  const batch = epic ? epicExampleBatch(campaign) : exampleBatch(campaign);
  await normaliseBatch(batch, { defaultCampaign: campaign }); // the addresses parse (a bad campaign name fails here)
  const text = `${JSON.stringify(batch, null, 2)}\n`;
  const out = ctx.flags.out;
  let file = null;
  if (out !== undefined) {
    if (!out || out === '-') throw usage('--out needs a file name, e.g. --out ops.json');
    file = path.resolve(ctx.cwd, out);
    if (fs.existsSync(file)) throw usage(`${out} already exists; choose another --out name or delete it first`);
    fs.writeFileSync(file, text);
  }
  const shown = out || (epic ? 'epic.json' : 'ops.json');
  const steps = [
    `wg plan ${shown}`,
    `wg apply ${shown} --dry-run`,
    `wg apply ${shown}`,
    `wg validate ${campaign}`,
    ...(epic ? [`wg check quest:${campaign}/act1_ch1/Main-1`] : []),
    `wg play ${campaign}`,
  ];
  if (!out) ctx.out.next(`wg apply --example ${epic ? '--epic ' : ''}--campaign ${campaign} --out ${shown}`);
  for (const s of steps) ctx.out.next(s);
  ctx.out.cost({ credits: 0, free: true });
  ctx.out.human = [
    out
      ? `Saved ${out}: ${batch.ops.filter((o) => o.op === 'npc.upsert').length} people, quest Main-1 "${batch.ops.find((o) => o.op === 'quest.upsert').data.name}" and scene 1 (one branch, ${batch.ops.find((o) => o.op === 'scene.insert').data.branches[0].sections.length} sections) for ${campaign}.`
      : text.replace(/\n$/, ''),
    out ? 'Nothing is written to the server until you apply it. Edit the words, keep the shape, then:' : '',
    ...(out ? steps.map((s) => `  ${s}`) : []),
  ].filter(Boolean).join('\n');
  return { campaign, file: out || null, ops: batch.ops.length, batch };
}

const apply = {
  name: 'apply',
  summary: 'Apply a batch of author ops atomically (all or nothing). --dry-run shows the diff',
  cost: 'writing',
  scope: 'edit',
  args: [{ name: 'file|-', required: false }],
  flags: [
    DRY, { name: 'note', type: 'string', summary: 'revision note (max 300)' },
    { name: 'example', type: 'boolean', summary: 'write nothing to the server: give a complete, playable first quest (NPC, quest Main-1, scene 1) as a batch for --campaign, to edit and apply' },
    { name: 'epic', type: 'boolean', summary: 'with --example: one whole scene with everything wg explain epic asks for (a choice that acts, a game, a boss who changes, a kind-or-cruel moment, things that come back). An example to learn from, not a form to fill in' },
    { name: 'out', type: 'string', summary: 'with --example: save the batch to this file (it must not exist yet)' },
  ],
  examples: [
    'wg apply --example --campaign ember-vale --out ops.json   # a playable first quest to edit',
    'wg apply --example --epic --campaign ember-vale --out epic.json   # an epic scene, whole, to learn from',
    'wg apply ops.json --dry-run',
    'wg apply ops.json',
    'cat ops.json | wg apply - --campaign ember-vale',
  ],
  async run(ctx) {
    const [spec] = ctx.args;
    if (ctx.flags.example) return exampleRun(ctx, spec);
    if (ctx.flags.epic) throw usage('--epic goes with --example (wg apply --example --epic --campaign <name> --out epic.json)');
    if (ctx.flags.out !== undefined) throw usage('--out goes with --example (wg apply --example --campaign <name> --out ops.json)');
    if (!spec) throw usage('wg apply needs a batch file (or - for stdin)', { next: ['wg apply --example --campaign <name> --out ops.json'] });
    let doc;
    try {
      doc = JSON.parse(ctx.readInput(spec));
    } catch (e) {
      if (e && e.code === 'ENOENT') throw usage(`No such file: ${spec}`, { next: [`wg apply --example --campaign ${ctx.defaultCampaign || '<name>'} --out ${spec === '-' ? 'ops.json' : spec}`] });
      throw usage(`${spec} is not valid JSON (${e.message})`);
    }
    const batch = await normaliseBatch(doc, { defaultCampaign: ctx.defaultCampaign, chapterOf: await chapterResolver(ctx) });
    return submitBatch(ctx, { campaign: batch.campaign, ops: batch.ops, note: ctx.flags.note || batch.note, dryRun: ctx.flags['dry-run'] });
  },
};

// ---------------------------------------------------------------------------
// convenience writers (each = one op through author/apply)
// ---------------------------------------------------------------------------

const chapterAdd = {
  name: 'chapter add',
  summary: 'Add (or update) a chapter and its map pin',
  cost: 'writing',
  scope: 'edit',
  args: [{ name: 'campaign', required: true }, { name: 'key=value…', required: false }],
  flags: [
    { name: 'act', type: 'number', default: 1 }, { name: 'chapter', type: 'number', default: 1 },
    { name: 'map-name', type: 'string', summary: 'default act<A>_ch<C>' },
    { name: 'objective', type: 'string', summary: 'chapterObjective' },
    { name: 'label', type: 'string', summary: 'map pin label' }, { name: 'description', type: 'string', summary: 'map pin description' },
    { name: 'x', type: 'string', summary: 'pin x, e.g. "35%"' }, { name: 'y', type: 'string', summary: 'pin y, e.g. "20%"' },
    DATA, DRY,
  ],
  examples: ['wg chapter add ember-vale --act 1 --chapter 2 --objective "Cross the ash fields" --label "Ash Fields"'],
  async run(ctx) {
    const [campaignArg, ...rest] = ctx.args;
    const a = addr(ctx, campaignArg, ['campaign', 'chapter']);
    const f = ctx.flags;
    const data = writerData(ctx, 'chapter', {
      chapterObjective: f.objective, pin: { label: f.label, description: f.description, x: f.x, y: f.y },
    }, rest);
    const address = a.kind === 'chapter' ? a : { kind: 'chapter', campaign: a.campaign, act: f.act, chapter: f.chapter, ...(f['map-name'] ? { mapName: f['map-name'] } : {}) };
    return writeOne(ctx, { op: 'chapter.upsert', address, data });
  },
};

const questAdd = {
  name: 'quest add',
  summary: 'Add a quest to a chapter. New quest ids follow Main-<n> / Side-<n>',
  cost: 'writing',
  scope: 'edit',
  args: [{ name: 'chapter-address', required: true }, { name: 'key=value…', required: false }],
  flags: [
    { name: 'id', type: 'string', summary: 'questId, e.g. Main-1 (default: next free)' },
    { name: 'type', type: 'string', choices: ['Main', 'Side'] },
    { name: 'name', type: 'string' }, { name: 'description', type: 'string', summary: 'one line for the quest list' },
    { name: 'objective', type: 'string', summary: 'questObjective' },
    { name: 'start-context', type: 'string' }, { name: 'end-context', type: 'string' },
    { name: 'comes-next', type: 'string', summary: 'comesNext: what players read on the victory card while no next quest is open, e.g. "To be continued: the Volcano City" (80 letters)' },
    { name: 'scenes', type: 'number', summary: 'plannedSceneCount' },
    DATA, DRY,
  ],
  examples: ['wg quest add chapter:ember-vale/act1_ch1 --id Main-1 --name "The Waking" --description "Find out why the valley burns"'],
  async run(ctx) {
    const [chArg, ...rest] = ctx.args;
    const ch = addr(ctx, chArg, ['chapter', 'quest']);
    const f = ctx.flags;
    const data = writerData(ctx, 'quest', {
      type: f.type, name: f.name, description: f.description, questObjective: f.objective,
      questStartContext: f['start-context'], questEndContext: f['end-context'], comesNext: f['comes-next'], plannedSceneCount: f.scenes,
    }, rest);
    let address = ch;
    if (ch.kind === 'chapter') {
      const meta = await chapterOf(ctx, ch);
      address = f.id ? { kind: 'quest', campaign: ch.campaign, mapName: meta.mapName, questId: f.id } : { ...ch, mapName: meta.mapName };
    }
    return writeOne(ctx, { op: 'quest.upsert', address, data });
  },
};

function asBranches(data) {
  if (Array.isArray(data)) return { branches: data };
  if (data && Array.isArray(data.branches)) return data;
  return { branches: [data] };
}

const sceneAdd = {
  name: 'scene add',
  summary: 'Insert a scene into a quest: quest:… appends, scene:…/<n> makes it scene n (later scenes renumber)',
  cost: 'writing',
  scope: 'edit',
  args: [{ name: 'quest-or-scene-address', required: true }, { name: 'key=value…', required: false }],
  flags: [{ name: 'after', type: 'number', summary: 'insert after this scene number (0 = first)' }, ...BRANCH_QUICK, DATA, DRY],
  examples: [
    'wg scene add quest:ember-vale/act1_ch1/Main-1 --data @scene1.json',
    'wg scene add quest:ember-vale/act1_ch1/Main-1 --location "Millbrook Square" --objective "Calm the crowd" --opening "Smoke rises over Millbrook…"',
  ],
  async run(ctx) {
    const [aArg, ...rest] = ctx.args;
    const a = addr(ctx, aArg, ['quest', 'scene']);
    const { assignments, rest: extra } = splitAssignments(rest);
    if (extra.length) throw usage(`Unexpected argument "${extra[0]}"`);
    const base = ctx.flags.data !== undefined ? asBranches(readData(ctx, ctx.flags.data)) : { branches: [{}] };
    if (base.branches.length === 1) {
      base.branches[0] = mergeDeep(mergeDeep(base.branches[0], prune(branchQuick(ctx.flags))), buildData(assignments, entitySchema('branch'), ctx.readInput));
    } else if (assignments.length) {
      throw usage('key=value fields apply to a single branch; with several branches put everything in --data');
    }
    const target = ctx.flags.after !== undefined ? { afterScene: ctx.flags.after } : undefined;
    return writeOne(ctx, { op: 'scene.insert', address: a, data: base, target });
  },
};

const branchAdd = {
  name: 'branch add',
  summary: 'Add a branch to a scene. Every branch of a multi-branch scene needs a condition',
  cost: 'writing',
  scope: 'edit',
  args: [{ name: 'scene-or-branch-address', required: true }, { name: 'key=value…', required: false }],
  flags: [...BRANCH_QUICK, DATA, DRY],
  examples: ['wg branch add scene:ember-vale/act1_ch1/Main-1/2 --condition "sided_with_the_mayor" --objective "…" --data @branch.json'],
  async run(ctx) {
    const [aArg, ...rest] = ctx.args;
    const a = addr(ctx, aArg, ['scene', 'branch']);
    const data = writerData(ctx, 'branch', branchQuick(ctx.flags), rest);
    return writeOne(ctx, { op: 'branch.add', address: a, data });
  },
};

const sectionAdd = {
  name: 'section add',
  summary: 'Add a section (one situation the GM plays, 2-3 short beats; 3-5 in a rich world) to a branch: branch:… appends, section:…/<s> inserts at s',
  cost: 'writing',
  scope: 'edit',
  args: [{ name: 'branch-or-section-address', required: true }, { name: 'key=value…', required: false }],
  flags: [
    { name: 'name', type: 'string', summary: 'sectionName' }, { name: 'intent', type: 'string', summary: 'sectionIntent: what this section is for' },
    { name: 'pillar', type: 'string', summary: 'combat|exploration|social|intrigue|infiltration|survival|puzzle|trap|adventure|ambush' },
    { name: 'location', type: 'string', summary: 'sectionLocation' },
    { name: 'entry', type: 'string', summary: 'entryCondition: picks up where the previous exit left off' }, { name: 'exit', type: 'string', summary: 'exitCondition: the observable moment the players make it land' },
    { name: 'content', type: 'list', summary: `one beat per block: one short message (about ${SPEC.beatChars.target} characters, ${SPEC.beatChars.max} at most) ending with "${BEAT_MARKER}" and nothing after it (repeatable; ${SPEC.beatsPerSection.min}-${SPEC.beatsPerSection.max})` }, { name: 'gm', type: 'list', summary: `GM-only dmInstructions bullet (repeatable; ${SPEC.dmInstructions.min}-${SPEC.dmInstructions.max}: PRIMARY GOAL, what each thing the beats name reveals or costs, …)` },
    { name: 'completion', type: 'string', summary: 'completionNarrative: how the section ended, as a fact in 1-2 sentences; players never read it (omit on the last section)' },
    { name: 'turns', type: 'string', summary: 'estimated turns min-max: beats+1 to 2×beats, e.g. 4-6 for 3 beats' },
    // n87 a kind-or-cruel moment (section.deed; wg explain deeds)
    ...DEED_FLAGS,
    DATA, DRY,
  ],
  examples: [
    'wg section add branch:ember-vale/act1_ch1/Main-1/1#0 --name "The Bell" --pillar social --entry "The crowd gathers" --exit "The mayor agrees to talk" --content "…" --gm "…"',
    'wg section add branch:ember-vale/act1_ch1/Main-1/1#0 --name "The Mayor\'s Lamp" --pillar social --deed-setup "Hollis confesses he was paid to ring the bell" --deed-kind "Keep his secret: he helps them later" --deed-cruel "Throw him to the square: he never forgives them" --deed-witness "Mayor Hollis" --content "…" --gm "…"',
  ],
  async run(ctx) {
    const [aArg, ...rest] = ctx.args;
    const a = addr(ctx, aArg, ['branch', 'section']);
    const f = ctx.flags;
    let turns;
    if (f.turns) {
      const m = /^(\d+)-(\d+)$/.exec(f.turns);
      if (!m) throw usage('--turns looks like 4-8');
      turns = { min: Number(m[1]), max: Number(m[2]) };
    }
    const data = writerData(ctx, 'section', {
      sectionName: f.name, sectionIntent: f.intent, pillar: f.pillar, sectionLocation: f.location, entryCondition: f.entry,
      exitCondition: f.exit, content: f.content, dmInstructions: f.gm, completionNarrative: f.completion, estimatedTurns: turns,
      deed: deedQuick(f),
    }, rest);
    return writeOne(ctx, { op: 'section.add', address: a, data });
  },
};

function namedWriter({ name, kind, op, entity, summary, example, extraFlags = [] }) {
  return {
    name,
    summary,
    cost: 'writing',
    scope: 'edit',
    args: [{ name: 'campaign-or-address', required: true }, { name: 'key=value…', required: false }],
    flags: [{ name: 'name', type: 'string' }, ...extraFlags, DATA, DRY],
    examples: [example],
    async run(ctx) {
      const [aArg, ...rest] = ctx.args;
      const a = addr(ctx, aArg, ['campaign', kind]);
      const f = ctx.flags;
      let address = a;
      if (a.kind === 'campaign') {
        if (!f.name) throw usage(`wg ${name} needs --name (or a ${kind}:<camp>/<Name> address)`);
        address = { kind, campaign: a.campaign, name: f.name, ...(kind === 'item' ? { itemKind: f.kind } : {}) };
      }
      if (kind === 'item' && !address.itemKind) throw usage('wg item add needs --kind equipment|attack');
      const ent = kind === 'item' ? address.itemKind : entity;
      const data = writerData(ctx, ent, {}, rest);
      return writeOne(ctx, { op, address, data });
    },
  };
}

const npcAdd = namedWriter({
  name: 'npc add', kind: 'npc', op: 'npc.upsert', entity: 'npc',
  summary: 'Add or update an NPC. Give their numbers in stats.modifiers (the six abilities and the skills: stealth, perception, insight, …), or a 5e class (class=Rogue, Bard, Wizard, … or an SRD NPC: Noble, Guard, Scout, …, or Commoner; with race and level) and the 5e rules give them, free. Any other class without stats.modifiers has every ability and skill at 0 and an empty Stats tab (NPC_STATS_MISSING; wg npc stats gives fitting ones by AI, paid). AC, HP and attacks default. The portrait is paid: wg portrait npc:…',
  example: 'wg npc add ember-vale --name "Mayor Hollis" race=Human occupation=Mayor attitudeToParty=wary appearance="Grey beard, soot-stained robe" --data \'{"stats":{"modifiers":{"strength":0,"dexterity":0,"constitution":1,"intelligence":1,"wisdom":2,"charisma":3,"insight":4,"persuasion":5,"deception":3,"perception":2,"stealth":0,"history":3}}}\'',
});
const enemyAdd = namedWriter({
  name: 'enemy add', kind: 'enemy', op: 'enemy.upsert', entity: 'enemy',
  summary: 'Add or update an enemy of this campaign. Shared seed enemies (e.g. goblin) are read-only: reference them by name',
  example: 'wg enemy add ember-vale --name "Ashborn Cultist" armorClass=13 maxHealth=22 attacks:=\'[{"name":"Ember Knife","attackBonus":4,"damage":"1d6+2","type":"melee","distance":5}]\'',
});
const itemAdd = namedWriter({
  name: 'item add', kind: 'item', op: 'item.upsert', entity: null,
  summary: 'Add or update a campaign item (the starter seeds the items list first)',
  example: 'wg item add ember-vale --kind equipment --name "Cinder Charm" type=accessory description="Warm to the touch" impact=+1 property=fire',
  extraFlags: [{ name: 'kind', type: 'string', choices: ['equipment', 'attack'] }],
});

const loreAdd = {
  name: 'lore add',
  summary: 'Add a lore reward to a section: the party learns it when the section completes',
  cost: 'writing',
  scope: 'edit',
  args: [{ name: 'section-address', required: true }],
  flags: [
    { name: 'category', type: 'string', choices: require('../schema').SNAP.enums.loreCategory },
    { name: 'title', type: 'string' }, { name: 'description', type: 'string' }, { name: 'flavor', type: 'string' },
    { name: 'target', type: 'string', choices: ['all', 'leader'] }, DATA, DRY,
  ],
  examples: ['wg lore add section:ember-vale/act1_ch1/Main-1/1#0/2 --category secret --title "The Bell Was Rung Twice" --description "…"'],
  async run(ctx) {
    const [aArg, ...rest] = ctx.args;
    const a = addr(ctx, aArg, ['section']);
    const f = ctx.flags;
    const data = writerData(ctx, 'lore', { loreCategory: f.category, loreTitle: f.title, loreDescription: f.description, flavorText: f.flavor, target: f.target }, rest);
    return writeOne(ctx, { op: 'lore.add', address: a, data });
  },
};

// ---------------------------------------------------------------------------
// get / set / revert / history
// ---------------------------------------------------------------------------

function pickField(value, field) {
  if (!field) return value;
  let v = value;
  for (const p of field.split('.')) {
    if (v === null || v === undefined) return undefined;
    v = Array.isArray(v) && /^\d+$/.test(p) ? v[Number(p)] : v[p];
  }
  return v;
}

const get = {
  name: 'get',
  summary: 'Read anything by address: campaign, chapter, quest, scene, branch, section, npc, enemy, item, location, poi',
  cost: 'free',
  scope: 'read',
  args: [{ name: 'address', required: true }],
  flags: [{ name: 'field', type: 'string', summary: 'only this (dotted) field, e.g. sections.0.content' }],
  examples: ['wg get branch:ember-vale/act1_ch1/Main-1/1#0', 'wg get section:ember-vale/act1_ch1/Main-1/1#0/1 --field dmInstructions', 'wg get campaign:ember-vale --field textStyle'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0]);
    const api = ctx.api();
    const address = formatAddress(a);
    let value;
    switch (a.kind) {
      case 'campaign': {
        const c = await campaignDoc(ctx, a.campaign);
        const q = await questList(ctx, a.campaign);
        value = { ...c, chapters: q.chapterMeta || [], quests: (q.quests || []).map((x) => ({ ...x, address: `quest:${a.campaign}/${x.mapName}/${x.id}` })) };
        break;
      }
      case 'chapter': {
        const ch = await chapterOf(ctx, a);
        const flow = await api.get(`${WB}/get-chapter-flow`, { query: { campaignName: a.campaign, act: ch.act, chapter: ch.chapter, ignoreLayout: 'true' } });
        value = {
          act: ch.act, chapter: ch.chapter, mapName: ch.mapName, chapterId: flow.chapterId || null, mapImageUrl: flow.mapImageUrl || '',
          quests: (flow.quests || []).map((x) => ({ ...x, address: `quest:${a.campaign}/${ch.mapName}/${x.id}` })),
        };
        break;
      }
      case 'quest': {
        const flow = await questFlow(ctx, a);
        const scenes = (flow.flowData && flow.flowData.nodes || []).filter((n) => n.type === 'sceneNode')
          .map((n) => (n.data && n.data.scene) || {}).map((s) => ({ sceneNumber: s.sceneNumber, address: `scene:${a.campaign}/${a.mapName}/${a.questId}/${s.sceneNumber}` }))
          .filter((s) => s.sceneNumber);
        value = { quest: flow.quest, sceneCount: flow.sceneCount, scenes, questLocation: flow.questLocation || null };
        break;
      }
      case 'scene': {
        const s = await sceneDoc(ctx, a);
        value = { ...s, branches: s.branches.map((b, i) => ({ address: `branch:${a.campaign}/${a.mapName}/${a.questId}/${a.sceneNumber}#${i}`, ...b })) };
        break;
      }
      case 'branch': {
        const b = await branchDoc(ctx, a);
        value = { ...b, sections: (b.sections || []).map((s, i) => ({ address: `section:${a.campaign}/${a.mapName}/${a.questId}/${a.sceneNumber}#${a.branchIndex}/${i}`, ...s })) };
        break;
      }
      case 'section': {
        const b = await branchDoc(ctx, a);
        const s = (b.sections || [])[a.sectionIndex];
        if (!s) throw new CliError(EXIT.NOT_FOUND, 'NOT_FOUND', `Section not found: ${address}`);
        value = s;
        break;
      }
      case 'npc': value = (await api.get(`${WB}/get-npc`, { query: { campaignName: a.campaign, name: a.name } })).npc; break;
      case 'enemy': value = (await api.get(`${WB}/get-enemy`, { query: { campaignName: a.campaign, name: a.name } })).enemy; break;
      case 'item': value = (await api.get(`${WB}/get-item`, { query: { campaignName: a.campaign, name: a.name } })).item; break;
      case 'location': value = (await questFlow(ctx, a)).questLocation || null; break;
      case 'poi': {
        const flow = await questFlow(ctx, a.poiId ? { ...a, mapName: undefined } : a);
        value = (flow.allPois || []).find((p) => (a.poiId ? p.locationId === a.poiId : p.name === a.name)) || null;
        break;
      }
      default: break;
    }
    if (value === null || value === undefined) throw new CliError(EXIT.NOT_FOUND, 'NOT_FOUND', `Nothing at ${address}`);
    const setOp = SET_OP_FOR_KIND[a.kind];
    if (setOp) ctx.out.next(`wg set ${address} <field>=<value>`);
    return { address, kind: a.kind, value: pickField(value, ctx.flags.field), ...(ctx.flags.field ? { field: ctx.flags.field } : {}) };
  },
};

/**
 * The server keeps these of a branch as one whole, so a field inside one (openingFilm.wordsFrom=12) is laid into the one that is
 * there now. A whole one (:=@file.json, or with its own seconds or prompt) goes as it is.
 */
const WHOLE = Object.freeze({ openingFilm: 'seconds', arrival: 'seconds', openingCard: 'prompt' });
const without = (v) => (Array.isArray(v) ? v.map(without) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k, x]) => x !== null && x !== undefined && k !== '_id').map(([k, x]) => [k, without(x)])) : v);
async function layInto(ctx, a, data) {
  const parts = Object.keys(WHOLE).filter((key) => data[key] && typeof data[key] === 'object' && data[key][WHOLE[key]] === undefined);
  if (!parts.length) return data;
  const now = await branchDoc(ctx, a);
  const out = { ...data };
  for (const key of parts) {
    if (!now[key]) throw usage(`This scene has no ${key} yet: give the whole of it (${key}:=@${key}.json, wg explain opening)`);
    out[key] = mergeDeep(without(now[key]), data[key]);
  }
  return out;
}

const set = {
  name: 'set',
  summary: 'Change fields by address (moderated, versioned): field=value (typed by the schema), field:=json (or field:=@file.json), dotted paths for nested objects',
  cost: 'writing',
  scope: 'edit',
  // field=value pairs or --data (or both): run() refuses when there is neither
  args: [{ name: 'address', required: true }, { name: 'field=value…', required: false }],
  flags: [DATA, DRY],
  examples: [
    'wg set branch:ember-vale/act1_ch1/Main-1/1#0 objective="Ring the bell before dusk" pace=fast',
    'wg set section:ember-vale/act1_ch1/Main-1/1#0/1 dmInstructions:=\'["Let them bargain","The bell tower is locked"]\'',
    'wg set npc:ember-vale/Mayor%20Hollis stats.maxHealth=30',
    'wg set branch:ember-vale/act1_ch1/Main-1/3#0 landing=lights openingFilm.wordsFrom=14.5',
    'wg set campaign:ember-vale textStyle=rich',
  ],
  async run(ctx) {
    const [aArg, ...rest] = ctx.args;
    const a = addr(ctx, aArg);
    const op = SET_OP_FOR_KIND[a.kind];
    if (!op) throw usage(`${formatAddress(a)} has no fields of its own: set a branch:… or section:… instead`);
    const entity = a.kind === 'item' ? a.itemKind : OP_DATA_ENTITY[op];
    const { assignments, rest: extra } = splitAssignments(rest);
    if (extra.length) throw usage(`Unexpected argument "${extra[0]}" (use field=value)`);
    if (!assignments.length && ctx.flags.data === undefined) throw usage('Nothing to set: give field=value pairs or --data');
    const data = mergeDeep(readData(ctx, ctx.flags.data) || {}, buildData(assignments, entitySchema(entity), ctx.readInput));
    if (op === 'chapter.upsert' && data && Object.keys(data).length === 0) throw usage('Nothing to set');
    return writeOne(ctx, { op, address: a, data: a.kind === 'branch' ? await layInto(ctx, a, data) : data });
  },
};

const revert = {
  name: 'revert',
  summary: 'Undo an author batch (or a static-update save) by its batchId (FREE). Refused when the content changed since, unless --force',
  cost: 'free',
  scope: 'edit',
  args: [{ name: 'batchId', required: true }],
  flags: [{ name: 'force', type: 'boolean', summary: 'revert even if the content changed since (409 REVERT_CONFLICT otherwise)' }, DRY],
  examples: ['wg revert 3f1c… --campaign ember-vale', 'wg revert 3f1c… --dry-run'],
  async run(ctx) {
    const [batchId] = ctx.args;
    const known = ledgerGet(ctx.env, `batch:${batchId}`);
    const campaign = ctx.defaultCampaign || (known && known.campaign);
    if (!campaign) throw usage('Which campaign? Add --campaign <name> (this batch is not in the local ledger).');
    const r = await ctx.api().post(`${WB}/author/revert`, {
      campaignName: campaign, batchId, ...(ctx.flags.force ? { force: true } : {}), ...(ctx.flags['dry-run'] ? { dryRun: true } : {}),
    });
    if (!ctx.flags['dry-run'] && known && known.applyKey) {
      const entry = ledgerGet(ctx.env, known.applyKey);
      if (entry) ledgerPut(ctx.env, known.applyKey, { ...entry, reverted: true });
    }
    if (!ctx.flags['dry-run'] && r.batchId) ledgerPut(ctx.env, `batch:${r.batchId}`, { batchId: r.batchId, campaign, applyKey: null });
    ctx.out.cost({ credits: 0, free: true });
    ctx.out.next(`wg validate ${campaign}`);
    return mapAddresses({ campaign, ...r }, campaign);
  },
};

const history = {
  name: 'history',
  summary: 'Revision history (author batches, saves, reverts) for a campaign or one address, newest first',
  cost: 'free',
  scope: 'read',
  args: [{ name: 'address', required: true }],
  flags: [{ name: 'limit', type: 'number', default: 20, summary: '1-100' }],
  examples: ['wg history ember-vale', 'wg history branch:ember-vale/act1_ch1/Main-1/1#0'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0]);
    const r = await ctx.api().get(`${WB}/author/versions`, { query: { campaignName: a.campaign, limit: a.kind === 'campaign' ? ctx.flags.limit : 100 } });
    let revisions = r.revisions || [];
    if (a.kind !== 'campaign') {
      const prefix = toServerAddress(a);
      if (!prefix) throw usage(`History by ${a.kind} needs a full address`);
      revisions = revisions.filter((rev) => (rev.changes || []).some((c) => c.address === prefix || String(c.address || '').startsWith(`${prefix}/`)
        // a branch/section lives inside its scene document
        || (['branch', 'section'].includes(a.kind) && c.address === `scene:${a.mapName}/${a.questId}/${a.sceneNumber}`)));
      revisions = revisions.slice(0, ctx.flags.limit);
    }
    const mapped = mapAddresses(revisions, a.campaign);
    ctx.out.human = mapped.map((v) => `${v.batchId}  ${v.createdAt || ''}  ${v.source || ''} ${v.status || ''}  ${(v.ops || []).join(',')}${v.note ? `  "${v.note}"` : ''}`).join('\n') || 'no revisions';
    if (mapped[0]) ctx.out.next(`wg revert ${mapped[0].batchId} --campaign ${a.campaign} --dry-run`);
    return { address: formatAddress(a), revisions: mapped };
  },
};

module.exports = [apply, chapterAdd, questAdd, sceneAdd, branchAdd, sectionAdd, npcAdd, enemyAdd, itemAdd, loreAdd, get, set, revert, history];
Object.assign(module.exports, { submitBatch, writeOne, writerData, DRY, DATA });
