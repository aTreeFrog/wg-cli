'use strict';

const { CliError, EXIT, usage } = require('../exit');
const { formatAddress } = require('../address');
const { addr, branchDoc } = require('../resolve');
const { PAID_FLAGS, paidJob } = require('../paid');
const { submitBatch } = require('./author');

/**
 * Gameplay moments: an archery / spell AMBUSH a roleplay-combat Quick Attack
 * plays instead of the dice once the branch's moment is READY.
 *   generate  PAID (quoted): depth map of the scene image + enemy cut-outs + the level
 *   show      the branch's moment (status, roster, tuning, level summary)
 *   tune      FREE author op moment.update (difficulty, enemies, allies)
 *   remove    FREE author op moment.remove
 * Tuning and removal are versioned like every author write (wg history / wg revert).
 */

const DIFFICULTIES = ['story', 'standard', 'hard'];

function ambushOf(branch) {
  return (Array.isArray(branch && branch.moments) ? branch.moments : []).find((m) => m && m.type === 'ambush') || null;
}

/** What an agent needs to see (no media URLs, no level internals). */
function momentView(m, branch) {
  if (!m) return null;
  const level = m.level || null;
  const slots = level && Array.isArray(level.covers) ? level.covers.reduce((n, c) => n + (Array.isArray(c.slots) ? c.slots.length : 0), 0) : 0;
  return {
    momentId: m.momentId,
    type: m.type,
    status: m.status,
    reason: m.reason || '',
    tuning: m.tuning || null,
    roster: {
      enemies: ((m.roster && m.roster.enemies) || []).map((a) => ({ id: a.id, name: a.name, ...(a.hp ? { hp: a.hp } : {}) })),
      allies: ((m.roster && m.roster.allies) || []).map((a) => ({ id: a.id, name: a.name, ...(a.friendly ? { friendly: true } : {}) })),
    },
    level: level ? {
      title: level.title || null,
      duration: level.duration,
      waves: Array.isArray(level.waves) ? level.waves.length : 0,
      covers: Array.isArray(level.covers) ? level.covers.length : 0,
      slots,
    } : null,
    stale: !!(m.status === 'ready' && m.assets && m.assets.plate && branch && branch.locationImageUrl && m.assets.plate !== branch.locationImageUrl),
    issues: Array.isArray(m.issues) ? m.issues : [],
    engineVersion: m.engineVersion || null,
    updatedAt: m.updatedAt || null,
  };
}

const target = (a) => ({ mapName: a.mapName, questId: a.questId, sceneNumber: a.sceneNumber, branchIndex: a.branchIndex, type: 'ambush' });

const list = (v) => (Array.isArray(v) ? v : String(v).split(',')).map((s) => s.trim()).filter(Boolean);

const generate = {
  name: 'moment generate',
  summary: 'Build the branch\'s ambush moment (depth map + enemy cut-outs + level) that replaces the Quick Attack dice (PAID)',
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'branch-address', required: true }],
  flags: [...PAID_FLAGS],
  examples: ['wg moment generate branch:ember-vale/act1_ch1/Main-1/1#0'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['branch']);
    const br = await branchDoc(ctx, a);
    if (!br.locationImageUrl) throw usage(`${formatAddress(a)} has no scene image yet`, { next: [`wg image scene ${formatAddress(a)}`] });
    if (!Array.isArray(br.enemies) || !br.enemies.length) {
      throw usage(`${formatAddress(a)} has no enemies: an ambush needs foes to shoot`, { next: [`wg set ${formatAddress(a)} enemies:='["<enemy name>"]'`] });
    }
    const config = { campaignName: a.campaign, sceneId: br.sceneId, branchIndex: a.branchIndex };
    const r = await paidJob(ctx, { jobType: 'moments-generate', config, label: `moment ${formatAddress(a)}`, what: `an ambush moment for ${formatAddress(a)}` });
    ctx.out.next(`wg moment show ${formatAddress(a)}`);
    return { address: formatAddress(a), ...r };
  },
};

const show = {
  name: 'moment show',
  summary: 'Show the branch\'s gameplay moment: status, roster, tuning and level summary',
  cost: 'free',
  scope: 'read',
  args: [{ name: 'branch-address', required: true }],
  flags: [],
  examples: ['wg moment show branch:ember-vale/act1_ch1/Main-1/1#0'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['branch']);
    const br = await branchDoc(ctx, a);
    const view = momentView(ambushOf(br), br);
    if (!view) {
      ctx.out.next(`wg moment generate ${formatAddress(a)}`);
      return { address: formatAddress(a), moment: null };
    }
    if (view.status === 'failed') ctx.out.diag('warn', 'MOMENT_FAILED', view.reason || 'The last generation failed', formatAddress(a));
    if (view.stale) ctx.out.diag('warn', 'MOMENT_STALE', 'The scene image changed since this ambush was built: regenerate it', formatAddress(a));
    if (view.status === 'ready') ctx.out.next(`wg moment tune ${formatAddress(a)} --difficulty hard`);
    else ctx.out.next(`wg moment generate ${formatAddress(a)}`);
    return { address: formatAddress(a), moment: view };
  },
};

const tune = {
  name: 'moment tune',
  summary: 'Tune the branch\'s ambush (free, versioned): difficulty, which enemies appear, which NPCs must be spared',
  cost: 'free',
  scope: 'edit',
  args: [{ name: 'branch-address', required: true }],
  flags: [
    { name: 'difficulty', type: 'string', choices: DIFFICULTIES, summary: 'story | standard | hard' },
    { name: 'enemies', type: 'string', summary: 'comma-separated enemy ids from wg moment show (1..6)' },
    { name: 'allies', type: 'string', summary: 'comma-separated ally ids to spare (0..3; "" for none)' },
    { name: 'dry-run', type: 'boolean' },
  ],
  examples: ['wg moment tune branch:ember-vale/act1_ch1/Main-1/1#0 --difficulty hard --enemies goblin_archer,ogre --allies ""'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['branch']);
    const data = {};
    if (ctx.flags.difficulty !== undefined) data.difficulty = ctx.flags.difficulty;
    if (ctx.flags.enemies !== undefined) data.enemies = list(ctx.flags.enemies);
    if (ctx.flags.allies !== undefined) data.allies = list(ctx.flags.allies);
    if (!Object.keys(data).length) throw usage('wg moment tune needs --difficulty, --enemies and/or --allies', { next: [`wg moment show ${formatAddress(a)}`] });
    const r = await submitBatch(ctx, { campaign: a.campaign, ops: [{ op: 'moment.update', target: target(a), data }], note: 'wg moment tune', dryRun: ctx.flags['dry-run'] });
    ctx.out.next(`wg moment show ${formatAddress(a)}`);
    return { address: formatAddress(a), ...r };
  },
};

const remove = {
  name: 'moment remove',
  summary: 'Remove the branch\'s ambush (free, versioned; Quick Attacks go back to the dice)',
  cost: 'free',
  scope: 'edit',
  args: [{ name: 'branch-address', required: true }],
  flags: [{ name: 'dry-run', type: 'boolean' }],
  examples: ['wg moment remove branch:ember-vale/act1_ch1/Main-1/1#0'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['branch']);
    const br = await branchDoc(ctx, a);
    if (!ambushOf(br)) throw new CliError(EXIT.NOT_FOUND, 'NOT_FOUND', `${formatAddress(a)} has no moment to remove`, { data: { address: formatAddress(a) } });
    const r = await submitBatch(ctx, { campaign: a.campaign, ops: [{ op: 'moment.remove', target: target(a) }], note: 'wg moment remove', dryRun: ctx.flags['dry-run'] });
    return { address: formatAddress(a), ...r };
  },
};

module.exports = [generate, show, tune, remove];
module.exports.momentView = momentView;
