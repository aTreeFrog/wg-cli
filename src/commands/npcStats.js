'use strict';

const { WB, addr } = require('../resolve');
const { formatAddress } = require('../address');
const { PAID_FLAGS, accountState, confirmSpend, reportBalance } = require('../paid');
const { CliError } = require('../exit');
const { MONEY_CODES } = require('../budget');
const { plural } = require('../util');

// A spend the user did not confirm (or cannot pay) stops only the AI part when some NPCs are free by the 5e rules
const FREE_PART_STILL_RUNS = new Set(['CONFIRM_REQUIRED', 'MAX_CREDITS_EXCEEDED', 'TOKEN_SCOPE', ...MONEY_CODES]);

// Above one request on the server (four small AI calls)
const STATS_TIMEOUT_MS = 180 * 1000;

const SHOWN = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];
const sign = (n) => (n >= 0 ? `+${n}` : String(n));
const statLine = (m) => `${SHOWN.map((k) => `${k.slice(0, 3).toUpperCase()} ${sign(m[k])}`).join(' ')} | stealth ${sign(m.stealth)}, perception ${sign(m.perception)}, insight ${sign(m.insight)}, persuasion ${sign(m.persuasion)}`;

/**
 * wg npc stats: stats for NPCs that have none (POST author/npc-stats, lib/author/npcStatsRoute.js). An NPC whose class
 * is a 5e class, SRD NPC or Commoner gets them by the 5e rules (free); only the others by AI (paid). The free part runs
 * even when the AI part cannot be paid. The free way for any NPC is to give the numbers in the batch
 * (npc.upsert data.stats.modifiers).
 */
const npcStats = {
  name: 'npc stats',
  summary: 'Give NPCs that have no stats (every ability and skill at 0: wg validate NPC_STATS_MISSING) their abilities and skills (Stealth, Perception, ...). FREE by the 5e rules when their class is a 5e class (Bard, Rogue, Wizard, ...), an SRD NPC (Noble, Guard, Scout, ...) or Commoner; only other classes (Innkeeper, Unknown, beasts) by AI from who each NPC is (PAID: 1 credit per AI call of up to 12 NPCs). When the AI part cannot be paid, the free ones are still given and the AI ones skipped. Never changes an NPC that has numbers; one revision (wg revert undoes it). Free for any NPC: give data.stats.modifiers in wg npc add',
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'campaign|npc address', required: true }],
  flags: [
    { name: 'name', type: 'list', summary: 'only this NPC (repeatable; default every NPC with no stats)' },
    ...PAID_FLAGS,
  ],
  examples: [
    'wg npc stats ember-vale --quote',
    'wg npc stats ember-vale',
    'wg npc stats "npc:ember-vale/Mayor Hollis"',
  ],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['campaign', 'npc']);
    const names = [...(a.kind === 'npc' ? [a.name] : []), ...(ctx.flags.name || [])];
    const body = { campaignName: a.campaign, ...(names.length ? { names } : {}) };
    const api = ctx.api();
    const asked = await api.post(`${WB}/author/npc-stats`, { ...body, quote: true });
    const q = asked.quote;
    const acct = await accountState(ctx);
    const byRules = q.byRules ? q.byRules.npcs : 0;
    const byAi = q.byAi ? q.byAi.npcs : q.npcs;
    const what = `stats for ${plural(q.npcs, 'NPC')} of ${a.campaign}: ${byRules} by the 5e rules (free), ${byAi} by AI`;
    if (!q.npcs) {
      ctx.out.cost({ quoted: 0, balance: acct.balance });
      ctx.out.human = `Every NPC asked for already has stats${q.alreadyHaveStats.length ? ` (${q.alreadyHaveStats.join(', ')})` : ''}. Nothing to do, nothing spent.`;
      return { campaign: a.campaign, given: [], alreadyHaveStats: q.alreadyHaveStats, charged: 0 };
    }
    // The AI part cannot be paid (what may be used, the balance, --max-credits): the free part still runs (maxCredits 0:
    // the server gives the 5e rules' NPCs their stats and skips the AI's, nothing spent)
    let aiDeclined = null;
    if (q.credits > 0 || ctx.flags.quote) {
      let ok = false;
      try {
        ok = confirmSpend(ctx, { quoted: q.credits, ...acct }, { what });
      } catch (err) {
        if (!(err instanceof CliError) || !FREE_PART_STILL_RUNS.has(err.code) || !byRules) throw err;
        aiDeclined = err;
      }
      if (!ok && !aiDeclined) {
        return {
          campaign: a.campaign, quote: q.credits, calls: q.calls, names: q.names, more: q.more, spent: false,
          byRules: q.byRules ? q.byRules.names : [], byAi: q.byAi ? q.byAi.names : q.names, why: q.byAi ? q.byAi.why : [],
        };
      }
    } else {
      ctx.out.cost({ quoted: 0, balance: acct.balance });
    }
    const max = aiDeclined ? 0 : ctx.flags['max-credits'];
    const r = await api.post(`${WB}/author/npc-stats`, { ...body, ...(max !== undefined ? { maxCredits: max } : {}) }, { timeoutMs: STATS_TIMEOUT_MS, retries: 0 });
    const charged = r.cost ? r.cost.credits : 0;
    ctx.out.cost({ charged });
    if (charged > 0) await reportBalance(ctx);
    if (r.aiNotPaid) {
      ctx.out.diag('warn', 'NPC_STATS_AI_NOT_PAID', `${r.aiNotPaid.names.length} NPC(s) need the AI (${r.aiNotPaid.credits} credits) and were left without stats: ${aiDeclined ? aiDeclined.message : r.aiNotPaid.error}`);
      for (const n of (aiDeclined && aiDeclined.extra && aiDeclined.extra.next) || []) ctx.out.next(n);
    }
    for (const s of r.skipped || []) ctx.out.diag('warn', 'NPC_STATS_SKIPPED', `${s.name}: ${s.reason}`, formatAddress({ kind: 'npc', campaign: a.campaign, name: s.name }));
    if (r.more) ctx.out.next(ctx.rerun());
    if (r.given && r.given.length) ctx.out.next(`wg get ${formatAddress({ kind: 'npc', campaign: a.campaign, name: r.given[0].name })}`);
    const from = (g) => (g.source === '5e-rules' ? '5e rules' : g.source === 'ai' ? 'AI' : '');
    ctx.out.human = [
      `NPC stats for ${a.campaign}: ${(r.given || []).length} given${typeof r.byRules === 'number' ? ` (${r.byRules} by the 5e rules, free; ${r.byAi} by AI)` : ''}${(r.skipped || []).length ? `, ${r.skipped.length} skipped` : ''}${r.more ? ' (more NPCs without stats: run it again)' : ''}`,
      ...(r.given || []).map((g) => `  ${g.name}${from(g) ? ` [${from(g)}]` : ''}: ${statLine(g.modifiers)}`),
      ...(r.skipped || []).map((s) => `  - ${s.name}: ${s.reason}`),
      `cost: ${charged} credits${r.batchId ? ` (undo: wg revert ${r.batchId} --campaign ${a.campaign})` : ''}`,
    ].join('\n');
    return {
      campaign: a.campaign, given: r.given || [], skipped: r.skipped || [], more: !!r.more, batchId: r.batchId || null, charged,
      byRules: typeof r.byRules === 'number' ? r.byRules : null, byAi: typeof r.byAi === 'number' ? r.byAi : null,
      ...(r.aiNotPaid ? { aiNotPaid: { names: r.aiNotPaid.names, credits: r.aiNotPaid.credits, code: aiDeclined ? aiDeclined.code : r.aiNotPaid.code } } : {}),
    };
  },
};

module.exports = [npcStats];
