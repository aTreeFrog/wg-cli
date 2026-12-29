'use strict';

const { CliError, EXIT, usage } = require('../exit');
const { addr } = require('../resolve');
const { PAID_FLAGS, accountState, confirmSpend, reportBalance } = require('../paid');
const { MONEY_CODES, answered, credits } = require('../budget');
const { plural } = require('../util');

/**
 * wg art: every piece of art a world is missing, priced as one total, then each piece through its own command. What is
 * missing comes from wg validate (the ART_* warnings and notes, and the places backfill makes) and wg enemy list (enemies without a
 * portrait). When the credits do not reach for everything, what players see first is painted, and the one question for more
 * comes at the end: what is painted stays, and the same command paints the rest later.
 */
// In the order they are painted; the backfill comes last because it makes battle maps and places from the paintings.
// 'sections': every section with no painting of its own, not only the ones validate flags (a section with its own
// location). Every section should have a painting, so it is part of the default set.
const PARTS = ['cover', 'paintings', 'portraits', 'sections', 'map', 'quests', 'cards', 'backfill'];
const POOL = 4;

const pieces = (n) => plural(n, 'piece');

/** Run another wg command in this process and return its JSON envelope (output is not printed). */
async function sub(ctx, argv) {
  const { run } = require('../cli');
  const sink = { isTTY: false, write() { return true; } };
  const pass = [];
  if (ctx.flags.api) pass.push('--api', String(ctx.flags.api));
  if (ctx.flags.profile) pass.push('--profile', String(ctx.flags.profile));
  const { envelope } = await run([...argv, ...pass, '--json', '--quiet'], { env: ctx.env, cwd: ctx.cwd, stdout: sink, stderr: sink });
  return envelope;
}

const firstError = (env) => ((env.diagnostics || []).find((d) => d.level === 'error') || {});

/** A CLI address whose name part may hold spaces (server addresses do): encode the name so it is one argument. */
function encodedName(address) {
  const m = /^([a-z]+):([^/]+)\/(.+)$/.exec(String(address || ''));
  if (!m) return address;
  let name = m[3];
  try { name = decodeURIComponent(name); } catch { /* already plain */ }
  return `${m[1]}:${m[2]}/${encodeURIComponent(name)}`;
}

/**
 * The pieces to paint, from validate's warnings (CLI addresses), the enemy list and, for the sections part, each
 * branch's sections ([{ address: 'branch:…', sections: [{ sectionImageUrl }] }]). `only` (the parts asked for) is
 * applied before two parts' same command is merged, so `--only sections` keeps a section validate also flagged.
 */
function piecesFrom({ campaign, warnings, enemies, mapPrompt, branches, only = PARTS }) {
  const found = [];
  const seen = new Set();
  const add = (p) => {
    if (!only.includes(p.part)) return;
    const key = p.argv.join(' ');
    if (!seen.has(key)) { seen.add(key); found.push(p); }
  };
  let backfill = false;
  for (const w of warnings || []) {
    const at = w.address;
    switch (w.code) {
      case 'ART_COVER_MISSING': add({ part: 'cover', label: 'campaign cover', argv: ['cover', campaign] }); break;
      case 'ART_MAP_MISSING':
        add(mapPrompt
          ? { part: 'map', label: 'world map', argv: ['map', campaign, '--prompt', mapPrompt] }
          : { part: 'map', label: 'world map', argv: ['map', campaign], skip: 'nothing to paint the map from: pass --map-prompt "what the map shows"' });
        break;
      case 'ART_NPC_PORTRAIT_MISSING': add({ part: 'portraits', label: `portrait ${at}`, argv: ['portrait', encodedName(at)] }); break;
      case 'ART_QUEST_MISSING': add({ part: 'quests', label: `quest cover ${at}`, argv: ['image', 'regen', at] }); break;
      // (a note, not a warning: without one the card shows the quest's wide picture)
      case 'ART_QUEST_CARD_MISSING': add({ part: 'cards', label: `upright quest cover ${at}`, argv: ['image', 'regen', at, '--card'] }); break;
      case 'ART_SCENE_IMAGE_MISSING':
      case 'ART_SECTION_IMAGE_MISSING': add({ part: 'paintings', label: `painting ${at}`, argv: ['image', 'scene', at] }); break;
      case 'ART_CHAPTER_MISSING':
      case 'ART_BATTLE_MAP_MISSING':
      case 'LOCATION_RECORD_MISSING': backfill = true; break;
      default: break;
    }
  }
  for (const b of branches || []) {
    const base = String(b.address || '').replace(/^branch:/, 'section:');
    (Array.isArray(b.sections) ? b.sections : []).forEach((sec, i) => {
      // A section validate already flagged keeps its 'paintings' piece (same command: added once)
      if (sec && !sec.sectionImageUrl) add({ part: 'sections', label: `painting ${base}/${i}`, argv: ['image', 'scene', `${base}/${i}`] });
    });
  }
  for (const e of enemies || []) {
    if (!e.portrait && e.address) add({ part: 'portraits', label: `portrait ${e.address}`, argv: ['portrait', e.address] });
  }
  if (backfill) add({ part: 'backfill', label: 'chapter maps, stage backdrops and places', argv: ['backfill', campaign], last: true });
  return found.sort((a, b) => PARTS.indexOf(a.part) - PARTS.indexOf(b.part));
}

/** The first pieces that `room` credits pay for. */
function whatFits(ready, room) {
  let sum = 0;
  let n = 0;
  while (n < ready.length && sum + ready[n].quoted <= room) { sum += ready[n].quoted; n += 1; }
  return ready.slice(0, n);
}

async function pool(items, size, fn) {
  const out = new Array(items.length);
  let i = 0;
  const worker = async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
  return out;
}

const art = {
  name: 'art',
  summary: 'PAID: all the art a world is missing, in the order players see it: the cover, scene paintings, NPC and enemy portraits, a painting for every section, the world map, quest covers (the wide picture, and the upright one on the card of a saved game: part cards), then the backfill (chapter maps, stage backdrops, places). When the credits do not reach for all of it, it paints what fits and says what the rest costs; the same command paints the rest later. --only picks parts',
  cost: 'charged',
  scope: 'generate',
  args: [{ name: 'campaign', required: true }],
  flags: [
    { name: 'only', type: 'string', summary: `comma list of ${PARTS.join(', ')}` },
    { name: 'map-prompt', type: 'string', summary: 'what the world map shows (default: the campaign description)' },
    ...PAID_FLAGS,
  ],
  examples: ['wg art ember-vale', 'wg art ember-vale --only cover,paintings', 'wg art ember-vale --quote'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['campaign']);
    const campaign = a.campaign;
    const only = ctx.flags.only ? String(ctx.flags.only).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean) : PARTS;
    const bad = only.filter((p) => !PARTS.includes(p));
    if (bad.length) throw usage(`wg art --only takes ${PARTS.join(', ')} (not ${bad.join(', ')})`);

    const v = await sub(ctx, ['validate', campaign]);
    if (!(v.data && Array.isArray(v.data.warnings))) {
      const e = firstError(v);
      throw usage(`wg art could not read ${campaign}: ${e.code || v.exitName}: ${e.message || ''}`);
    }
    const el = only.includes('portraits') ? await sub(ctx, ['enemy', 'list', campaign]) : { data: {} };
    const g = await sub(ctx, ['get', `campaign:${campaign}`]);
    const doc = (g.data && (g.data.value || g.data.campaign || g.data)) || {};
    const title = doc.displayName || campaign;
    const mapPrompt = ctx.flags['map-prompt'] || (only.includes('map') ? doc.description || doc.campaignPrompt || null : null);
    let branches = [];
    if (only.includes('sections')) {
      // Every branch from the story flow, then each branch's own record for its sections' paintings
      const f = await sub(ctx, ['flow', `campaign:${campaign}`, '--full']);
      const view = (f.data && f.data.view) || {};
      const addrs = [];
      for (const ch of view.chapters || []) for (const q of ch.quests || []) for (const s of q.scenes || []) for (const b of s.branches || []) if (b.address) addrs.push(b.address);
      branches = (await pool(addrs, POOL, async (address) => {
        const g = await sub(ctx, ['get', address]);
        const d = (g.data && (g.data.value || g.data)) || {};
        const br = d.branch || d;
        return g.ok ? { address, sections: br.sections || [] } : null;
      })).filter(Boolean);
    }
    const missing = piecesFrom({ campaign, warnings: [...v.data.warnings, ...(v.data.notes || [])], enemies: (el.data && el.data.enemies) || [], mapPrompt, branches, only });

    // Price every piece (free), then one total.
    const quoted = await pool(missing, POOL, async (p) => {
      if (p.skip) return { ...p, quoted: null, status: 'SKIPPED', detail: p.skip };
      const q = await sub(ctx, [...p.argv, '--quote']);
      const n = q.cost && typeof q.cost.quoted === 'number' ? q.cost.quoted : null;
      if (!q.ok || n === null) {
        const e = firstError(q);
        return { ...p, quoted: null, status: 'NOT_QUOTED', detail: `${e.code || q.exitName}: ${e.message || 'no quote'}` };
      }
      return { ...p, quoted: n };
    });
    const ready = quoted.filter((p) => typeof p.quoted === 'number' && p.quoted > 0);
    const total = ready.reduce((s, p) => s + p.quoted, 0);
    const view = (p) => ({
      part: p.part, label: p.label, command: `wg ${p.argv.join(' ')}`, quoted: p.quoted,
      ...(p.status ? { status: p.status } : {}), ...(p.detail ? { detail: p.detail } : {}), ...(p.charged !== undefined ? { charged: p.charged } : {}),
    });
    const notReady = quoted.filter((p) => p.status);
    for (const p of notReady) ctx.out.diag('warn', p.status === 'SKIPPED' ? 'ART_SKIPPED' : 'ART_NOT_QUOTED', `${p.label}: ${p.detail}`);

    const humanPlan = (rows) => rows.map((p) => `  ${String(p.quoted ?? '-').padStart(3)}  ${p.label}${p.status && p.status !== 'OK' ? `  [${p.status}${p.detail ? `: ${p.detail}` : ''}]` : ''}`).join('\n');
    if (!ready.length) {
      ctx.out.cost({ charged: 0, free: true });
      ctx.out.human = notReady.length ? `Nothing to paint that has a price:\n${humanPlan(notReady)}` : `${title} is missing no art.`;
      return { campaign, pieces: quoted.map(view), quoted: 0, note: notReady.length ? 'nothing to paint that has a price' : 'no art is missing' };
    }

    // Not enough for everything: what fits is painted, and the question for the rest comes once, at the end.
    const quote = { quoted: total, ...(await accountState(ctx)) };
    const room = answered(quote.money) ? Math.min(quote.money.left, quote.isAdmin || quote.balance === null ? Infinity : quote.balance) : Infinity;
    const free = !ctx.flags.quote && ctx.flags['max-credits'] === undefined;
    const now = free && room < total ? whatFits(ready, room) : ready;
    if (now.length && now.length < ready.length) {
      ctx.out.cost({ quoted: total, maxCredits: null, balance: quote.balance });
    } else if (!confirmSpend(ctx, quote, { what: `the art ${title} is missing (${pieces(ready.length)})` })) {
      ctx.out.human = `${pieces(ready.length)}, ${credits(total)} in all:\n${humanPlan(quoted)}`;
      return { campaign, pieces: quoted.map(view), quoted: total, spent: false };
    }

    // Paint: everything but the backfill first (it reuses the paintings).
    let stop = null; // the first refusal over money: nothing more is tried
    let painted = 0;
    let least = Infinity; // answers come back in any order: the smallest number is the newest
    const paintOne = async (p) => {
      if (stop || !now.includes(p)) return { ...p, status: 'NOT_PAINTED', charged: 0, detail: 'the credits did not reach for it' };
      // a site from before what a sign-in may use wants a ceiling with every price
      const r = await sub(ctx, [...p.argv, ...(quote.money.here ? [] : ['--max-credits', String(p.quoted)]), '--timeout', '900']);
      const e = firstError(r);
      // made and paid for, but in no scene (others changed it under it): put in now, for free
      const put = e.code === 'IMAGE_NOT_PLACED' && !r.data.taken ? await sub(ctx, ['set', r.data.address, `${r.data.field}=${r.data.imageUrl}`]) : null;
      const ok = r.ok || !!(put && put.ok);
      const status = ok ? 'OK' : e.code || r.exitName;
      if (MONEY_CODES.includes(status) && !stop) stop = { exit: r.exit, code: status, data: r.data || {} };
      const charged = r.cost && typeof r.cost.charged === 'number' ? r.cost.charged : ok ? p.quoted : 0;
      const detail = ok ? undefined
        : status === 'NO_ANSWER' ? `sent, but no answer yet: it may still finish (check with ${(r.next || [])[0] || 'wg validate'})`
          : status === 'IMAGE_NOT_PLACED' ? `made and paid for, but not in the scene yet. Put it in with: ${r.next[r.next.length - 1]} (free)` : e.message;
      if (ok) {
        painted += 1;
        const { left, balanceAfter } = r.cost || {};
        least = Math.min(least, ...[left, balanceAfter].filter((n) => typeof n === 'number'));
        ctx.log(`${painted} of ${ready.length} painted.${Number.isFinite(least) ? ` ${credits(least)} left.` : ''} (${p.label})`);
      }
      return { ...p, status, charged, ...(detail ? { detail } : {}) };
    };
    const first = await pool(ready.filter((p) => !p.last), POOL, paintOne);
    const last = [];
    for (const p of ready.filter((x) => x.last)) last.push(await paintOne(p));
    const done = [...first, ...last];
    const charged = done.reduce((s, p) => s + (p.charged || 0), 0);
    const unpaid = done.filter((p) => p.status === 'NOT_PAINTED' || MONEY_CODES.includes(p.status));
    for (const p of done) if (p.status !== 'OK' && !unpaid.includes(p)) ctx.out.diag('warn', 'ART_PIECE_FAILED', `${p.label}: ${p.detail || p.status}`);
    ctx.out.cost({ charged });
    await reportBalance(ctx);
    const lead = `Painted ${painted} of ${pieces(done.length)} for ${title}.`;
    ctx.out.human = `${lead}\n${humanPlan(done)}`;
    const answer = { campaign, title, pieces: [...done, ...notReady].map(view), quoted: total, charged, painted };
    if (unpaid.length) {
      const rest = unpaid.reduce((s, p) => s + p.quoted, 0);
      const { exit, code, data } = stop || { exit: EXIT.TOKEN_CAP, code: 'BUDGET_USED_UP', data: {} };
      throw new CliError(exit, code, `${lead} Then the credits ran out. What is painted stays, and the same command paints the rest.`, {
        data: { ...answer, creditsNeeded: rest, ...(data.tokenRevoked ? { tokenRevoked: true } : {}) }, next: ['wg credits'], lead, needed: rest,
      });
    }
    ctx.out.next(`wg validate ${campaign}`);
    return answer;
  },
};

module.exports = [art];
module.exports.piecesFrom = piecesFrom;
module.exports.PARTS = PARTS;
