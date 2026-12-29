'use strict';

const { CliError, EXIT, usage } = require('../exit');
const { WB, addr, chapterOf } = require('../resolve');
const { formatAddress, fromServerAddress } = require('../address');
const { PAID_FLAGS, accountState, confirmSpend, reportBalance } = require('../paid');

const SCOPES = ['bans', 'brief', 'ending', 'items', 'npcs', 'setPieces', 'setting', 'flow'];
// Above any one review on the server (it stops at about 215 s)
const REVIEW_TIMEOUT_MS = 240 * 1000;

function findingText(f) {
  const lines = [f.why];
  if (f.quote) lines.push(`"${f.quote}"`);
  if (f.lookedAt && f.lookedAt.length) lines.push(`looked at: ${f.lookedAt.slice(0, 6).join(', ')}${f.lookedAt.length > 6 ? ', …' : ''}`);
  if (f.fix) lines.push(`fix: ${f.fix}`);
  return lines.filter(Boolean).join(' ');
}

const notCheckedText = (n) => `${n.scope}${n.item ? ` "${n.item}"` : ''}: ${n.reason}`;

const review = {
  name: 'review',
  summary: 'The AI story review of saved text (PAID; unchanged text is free), only on campaigns that have it turned on (wg validate: data.aiReview.available; otherwise exit 10 AI_REVIEW_OFF, nothing charged): were banned things used, did the brief and the ending land, do the items, NPCs and set-pieces hold up, is anything out of period, does it flow. Findings quote the text; what the AI could not read is reported as not checked (exit 17), never as a pass',
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'campaign|chapter|quest|scene address', required: true }],
  flags: [
    { name: 'strict', type: 'boolean', summary: 'any finding fails the command (exit 1): use before calling a quest done' },
    { name: 'scopes', type: 'list', split: true, summary: `only these: ${SCOPES.join(',')} (default: all)` },
    ...PAID_FLAGS,
  ],
  examples: [
    'wg review quest:ember-vale/act1_ch1/Main-1 --quote',
    'wg review quest:ember-vale/act1_ch1/Main-1',
    'wg review scene:ember-vale/act1_ch1/Main-1/2 --scopes items,npcs --strict',
  ],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['campaign', 'chapter', 'quest', 'scene']);
    const scopes = ctx.flags.scopes;
    if (scopes) for (const s of scopes) if (!SCOPES.includes(s)) throw usage(`Unknown review scope "${s}" (one of ${SCOPES.join(', ')})`);
    const body = { campaignName: a.campaign };
    if (a.kind === 'chapter') body.mapName = (await chapterOf(ctx, a)).mapName;
    else if (a.mapName) body.mapName = a.mapName;
    if (a.questId) body.questId = a.questId;
    if (a.sceneNumber) body.sceneNumber = a.sceneNumber;
    if (scopes) body.scopes = scopes;

    const api = ctx.api();
    let asked;
    try {
      asked = await api.post(`${WB}/author/story-review`, { ...body, quote: true });
    } catch (e) {
      // Only campaigns with the AI story review turned on have it: nothing was priced or charged
      if (e instanceof CliError && e.code === 'AI_REVIEW_OFF') {
        e.extra = { ...e.extra, next: [`wg flow ${formatAddress(a)}`, `wg play ${a.campaign}`] };
      }
      throw e;
    }
    const credits = asked.quote.credits;
    const acct = await accountState(ctx);
    const quote = { quoted: credits, ...acct };
    const what = `the AI story review of ${formatAddress(a)}`;
    if (credits > 0 || ctx.flags.quote) {
      if (!confirmSpend(ctx, quote, { what })) {
        return { address: formatAddress(a), quote: credits, batches: asked.quote.batches, cached: asked.quote.cached, chapters: asked.chapters, spent: false };
      }
    } else {
      ctx.out.cost({ quoted: 0, balance: acct.balance });
    }

    // One chapter per request: a campaign is walked chapter by chapter
    const chapters = body.mapName ? [{ mapName: body.mapName }] : (asked.chapters || []);
    const findings = [];
    const notChecked = [];
    const notApplicable = [];
    const checked = new Map();
    const checklist = [];
    let charged = 0;
    let judge = null;
    const batches = { total: 0, cached: 0, ran: 0, failed: 0, billable: 0 };
    let left = ctx.flags['max-credits'];
    for (const ch of chapters) {
      const r = await api.post(`${WB}/author/story-review`, {
        ...body, mapName: ch.mapName, ...(left !== undefined ? { maxCredits: left } : {}),
      }, { timeoutMs: REVIEW_TIMEOUT_MS, retries: 0 });
      const spent = r.cost ? r.cost.credits : 0;
      charged += spent;
      if (left !== undefined) left -= spent;
      judge = r.judge || judge;
      for (const k of Object.keys(batches)) batches[k] += (r.batches && r.batches[k]) || 0;
      for (const s of r.checked || []) checked.set(s, (checked.get(s) || 0) + 1);
      for (const f of r.findings || []) {
        findings.push({ ...f, address: fromServerAddress(f.address, a.campaign), lookedAt: (f.lookedAt || []).map((x) => fromServerAddress(x, a.campaign)) });
      }
      for (const n of r.notChecked || []) notChecked.push(chapters.length > 1 ? { ...n, chapter: ch.mapName } : n);
      for (const n of r.notApplicable || []) if (!notApplicable.some((x) => x.scope === n.scope)) notApplicable.push(n);
      for (const c of r.checklist || []) checklist.push(c.address ? { ...c, address: fromServerAddress(c.address, a.campaign) } : c);
    }
    const allChecked = [...checked.entries()].filter(([, n]) => n === chapters.length).map(([s]) => s);
    const complete = notChecked.length === 0;

    const level = ctx.flags.strict ? 'error' : 'warn';
    for (const f of findings) ctx.out.diag(level, f.code, findingText(f), f.address);
    if (!complete) ctx.out.diag('warn', 'AI_REVIEW_NOT_CHECKED', `The AI did not read everything (not a pass, and not charged for what failed): ${[...new Set(notChecked.map(notCheckedText))].slice(0, 12).join('; ')}.`);
    for (const n of notApplicable) ctx.out.diag('info', 'AI_REVIEW_NOT_APPLICABLE', `${n.scope}: ${n.reason}`);
    ctx.out.cost({ charged });
    if (charged > 0) await reportBalance(ctx);
    ctx.out.aiReview({ run: true, complete, checked: allChecked, notChecked: notChecked.length, findings: findings.length });

    if (!complete) {
      ctx.exit = EXIT.NOT_CHECKED;
      ctx.out.next(ctx.rerun());
    } else if (ctx.flags.strict && findings.length) {
      ctx.exit = EXIT.FAIL;
    }
    if (findings.length) ctx.out.next(`wg get ${findings[0].address}`);
    ctx.out.human = [
      `AI story review of ${formatAddress(a)}: ${findings.length} finding(s)${complete ? '' : ', NOT everything was read'}`,
      `checked: ${allChecked.join(', ') || 'nothing'}`,
      ...(notChecked.length ? [`NOT checked: ${[...new Set(notChecked.map(notCheckedText))].join('; ')}`] : []),
      ...(notApplicable.length ? [`not applicable: ${notApplicable.map((n) => `${n.scope} (${n.reason})`).join('; ')}`] : []),
      ...findings.map((f) => `  ${f.severity === 'error' ? '!' : '-'} ${f.code} @ ${f.address}: ${findingText(f)}`),
      `cost: ${charged} credits${batches.cached ? ` (${batches.cached} cached)` : ''}`,
    ].join('\n');
    return { address: formatAddress(a), complete, findings, checked: allChecked, notChecked, notApplicable, checklist, batches, judge, charged };
  },
};

module.exports = [review];
