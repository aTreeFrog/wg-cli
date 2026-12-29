'use strict';

const { CliError, EXIT, usage } = require('../exit');
const { formatAddress, mapAddresses } = require('../address');
const { WB, addr, chapterOf } = require('../resolve');
const { writeOne, writerData, DRY, DATA } = require('./author');

/**
 * What a world remembers and its counters (all FREE):
 *   wg echoes <address>            who saves which fact, who reads it, open rooms, gear, evenings, and what could never be
 *                                  true (GET author/flow?depth=memory, the server's own checks: lib/author/echoChecks.js)
 *   wg shop list <campaign|chapter>
 *   wg shop show <chapter> <id>
 *   wg shop put <chapter> --data @counter.json      one counter by its id (author op shop.put): the others stay as they are
 *   wg shop remove <chapter> <id>                   (author op shop.remove)
 */

/** What the server says this world, chapter or quest remembers, with CLI addresses. */
async function memoryOf(ctx, a) {
  const query = { campaignName: a.campaign, depth: 'memory' };
  if (a.kind === 'chapter') query.mapName = (await chapterOf(ctx, a)).mapName;
  else if (a.mapName) query.mapName = a.mapName;
  if (a.questId) query.questId = a.questId;
  const r = await ctx.api().get(`${WB}/author/flow`, { query });
  if (!Array.isArray(r.quests) || !Array.isArray(r.counters)) {
    throw new CliError(EXIT.SERVER, 'NOT_SUPPORTED', 'This server does not know what a world remembers yet (it is older than this CLI).');
  }
  return mapAddresses(r, a.campaign);
}

const LEVEL = { error: 'error', warning: 'warn', hint: 'info' };
const pad = (s, n) => String(s).padEnd(n);
const said = (i) => `${i.message}${i.fix ? ` (fix: ${i.fix})` : ''}`;

/** Is an address inside the scene, branch or section asked for? */
function insideOf(a) {
  if (!a.sceneNumber) return () => true;
  const at = formatAddress(a);
  const path = at.slice(at.indexOf(':') + 1);
  return (address) => {
    const s = String(address || '');
    const p = s.slice(s.indexOf(':') + 1);
    return p === path || p.startsWith(`${path}${a.kind === 'scene' ? '#' : '/'}`);
  };
}

function factLines(f) {
  return [
    `  ${pad(f.key, 18)} ${f.words.join(' | ')}`,
    ...(f.ask ? [`      asked: ${f.ask}`] : []),
    `      saved: ${f.savedIn.join(', ')}`,
    `      read:  ${f.readIn.length ? f.readIn.map((r) => r.where).join('; ') : 'nowhere yet'}`,
  ];
}

const echoes = {
  name: 'echoes',
  aliases: ['remembers'],
  summary: 'What a quest remembers (FREE): who saves which answer, who reads it, its open rooms, evenings and taken gear, and what could never be true. Exit 1 when something is wrong (wg explain echoes)',
  cost: 'free',
  scope: 'read',
  args: [{ name: 'address', required: true }],
  examples: ['wg echoes quest:ember-vale/act1_ch1/Main-1', 'wg echoes section:ember-vale/act1_ch1/Main-1/1#0/1', 'wg echoes ember-vale'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['campaign', 'chapter', 'quest', 'scene', 'branch', 'section']);
    const memory = await memoryOf(ctx, a);
    const inside = insideOf(a);
    const narrow = !!a.sceneNumber;
    const here = (rows) => rows.filter((r) => inside(r.address));
    const quests = memory.quests.map((q) => ({
      ...q,
      facts: q.facts.filter((f) => !narrow || here(f.savedAt).length || here(f.readIn).length),
      open: here(q.open),
      evenings: here(q.evenings),
      gear: here(q.gear),
    }));
    const issues = here(memory.issues);
    for (const i of issues) ctx.out.diag(LEVEL[i.level], i.code, `${i.where}: ${said(i)}`, i.address);

    const L = [];
    for (const q of quests) {
      L.push(`${q.name}  ${q.address}`);
      if (!q.facts.length) L.push(narrow ? '  nothing is saved or read here' : '  nothing is saved yet (wg explain echoes)');
      for (const f of q.facts) L.push(...factLines(f));
      for (const o of q.open) L.push(`  open rooms: ${o.rooms.join(', ')} → then ${o.then}  ${o.address}`);
      for (const e of q.evenings) L.push(`  an evening with ${e.with}  ${e.address}`);
      for (const g of q.gear) L.push(`  ${g.equipment === 'taken' ? 'their things are taken' : g.equipment === 'back' ? 'their things are back' : 'lent'}: ${g.room}${(g.lent || []).length ? ` (lent: ${g.lent.join(', ')})` : ''}`);
      L.push('');
    }
    if (!quests.length) L.push('Nothing here remembers anything yet: wg explain echoes, wg explain rooms, wg explain shops.', '');
    if (memory.counters.length && !narrow) L.push(`counters: ${memory.counters.map((c) => c.shop.id).join(', ')}  (wg shop list ${a.campaign})`, '');
    // (the findings themselves are printed with every command's diagnostics)
    const many = (level, word) => { const n = issues.filter((i) => i.level === level).length; return n ? [`${n} ${word}${n === 1 ? '' : 's'}`] : []; };
    L.push(issues.length ? `${[...many('error', 'error'), ...many('warning', 'warning'), ...many('hint', 'hint')].join(', ')}:` : 'Nothing is wrong with it.');
    ctx.out.human = L.join('\n');
    const wrong = issues.filter((i) => i.level === 'error');
    if (wrong.length) {
      ctx.exit = EXIT.FAIL;
      ctx.out.next(`wg get ${wrong[0].address}`);
    } else ctx.out.next(quests.length ? `wg validate ${a.campaign}` : 'wg explain echoes');
    return { address: formatAddress(a), quests, counters: memory.counters.map((c) => ({ id: c.shop.id, name: c.shop.name, address: c.address, openIn: c.openIn })), issues };
  },
};

// ---------------------------------------------------------------------------
// counters
// ---------------------------------------------------------------------------

const CHAPTER = { name: 'chapter', required: true };
const priceRange = (stock) => {
  const p = (stock || []).map((s) => s.price);
  return p.length ? `${Math.min(...p)}-${Math.max(...p)} gold` : 'nothing';
};
const openText = (openIn) => (openIn.length ? `open in ${openIn.map((o) => o.name).join(', ')}` : 'open nowhere yet');
/** The findings about one counter, said. */
function tellCounter(ctx, memory, id) {
  const issues = memory.issues.filter((i) => i.at && i.at.shop === id);
  for (const i of issues) ctx.out.diag(LEVEL[i.level], i.code, said(i), i.address);
  return issues;
}

const shopList = {
  name: 'shop list',
  summary: 'The counters of a campaign or chapter (FREE): who keeps each, what it sells, in which rooms it is open',
  cost: 'free',
  scope: 'read',
  args: [{ name: 'campaign|chapter', required: true }],
  examples: ['wg shop list ember-vale', 'wg shop list chapter:ember-vale/act1_ch1'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['campaign', 'chapter']);
    const { counters } = await memoryOf(ctx, a);
    const rows = counters.map((c) => ({
      address: `chapter:${a.campaign}/${c.mapName}`, id: c.shop.id, name: c.shop.name, keeper: c.shop.keeper,
      goods: (c.shop.stock || []).length, prices: priceRange(c.shop.stock), openIn: c.openIn,
    }));
    ctx.out.human = rows.length
      ? rows.map((r) => `${pad(r.id, 14)} ${r.name} (${r.keeper}) · ${r.goods} thing(s), ${r.prices} · ${openText(r.openIn)}  ${r.address}`).join('\n')
      : 'No counters yet: wg explain shops';
    ctx.out.next(rows[0] ? `wg shop show ${rows[0].address} ${rows[0].id}` : 'wg explain shops');
    return { campaign: a.campaign, counters: rows };
  },
};

const shopShow = {
  name: 'shop show',
  summary: 'One counter, whole (FREE): the JSON wg shop put takes back, where it is open, and what each thing does',
  cost: 'free',
  scope: 'read',
  args: [CHAPTER, { name: 'id', required: true }],
  examples: ['wg shop show chapter:ember-vale/act1_ch1 quay'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['chapter']);
    const [, id] = ctx.args;
    if (!id) throw usage('Which counter? wg shop show <chapter> <id>');
    const memory = await memoryOf(ctx, a);
    const c = memory.counters.find((x) => x.shop.id === id);
    if (!c) {
      const ids = memory.counters.map((x) => x.shop.id);
      throw new CliError(EXIT.NOT_FOUND, 'NOT_FOUND', `This chapter has no counter "${id}"${ids.length ? ` (it has ${ids.join(', ')})` : ''}`, { data: { id, counters: ids }, next: [`wg shop list ${formatAddress(a)}`] });
    }
    const more = new Map(memory.things.items.map((i) => [i.name, i.more]));
    const stock = c.shop.stock || [];
    const does = Object.fromEntries(stock.filter((s) => more.get(s.item)).map((s) => [s.item, more.get(s.item)]));
    const issues = tellCounter(ctx, memory, id);
    ctx.out.human = [
      `${c.shop.name} (${c.shop.keeper}) · ${openText(c.openIn)}`,
      ...stock.map((s) => `  ${pad(s.item, 26)} ${pad(`${s.price} gold`, 11)} ${s.each} each${s.if ? ' · only sometimes' : ''}${s.word ? `  "${s.word}"` : ''}`),
      `buys: ${c.shop.sellsBack ? `${Math.round(c.shop.sellsBack * 100)} % of a thing's worth` : 'nothing'} · haggle: ${c.shop.haggle || 13}${c.shop.likes ? ` · likes the ${c.shop.likes}` : ''}`,
    ].join('\n');
    ctx.out.next(c.openIn.length ? `wg shop put ${formatAddress(a)} --data @${id}.json` : `wg set <section> shops:='["${id}"]'`);
    return { address: formatAddress(a), counter: c.shop, openIn: c.openIn, does, issues };
  },
};

const shopPut = {
  name: 'shop put',
  summary: 'Write one counter of a chapter (FREE): new, or in place of the one with the same id; the others stay as they are (wg explain shops; wg schema shop)',
  cost: 'free',
  scope: 'edit',
  args: [CHAPTER, { name: 'field=value…', required: false }],
  flags: [DATA, DRY],
  examples: ['wg shop put chapter:ember-vale/act1_ch1 --data @quay.json', 'wg shop put chapter:ember-vale/act1_ch1 --data @quay.json haggle=15 --dry-run'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['chapter']);
    const data = writerData(ctx, 'shop', {}, ctx.args.slice(1));
    if (!Object.keys(data).length) throw usage('What is on the counter? wg shop put <chapter> --data @counter.json (wg explain shops has one to start from)', { next: ['wg explain shops'] });
    const r = await writeOne(ctx, { op: 'shop.put', address: a, data });
    if (!ctx.flags['dry-run'] && r.batchId) {
      const memory = await memoryOf(ctx, a);
      const c = memory.counters.find((x) => x.shop.id === data.id);
      tellCounter(ctx, memory, data.id);
      if (c && !c.openIn.length) ctx.out.next(`wg set <section> shops:='["${data.id}"]'`);
      ctx.out.next(`wg shop show ${formatAddress(a)} ${data.id}`);
    }
    return r;
  },
};

const shopRemove = {
  name: 'shop remove',
  summary: 'Take one counter out of a chapter (FREE; wg revert brings it back)',
  cost: 'free',
  scope: 'edit',
  args: [CHAPTER, { name: 'id', required: true }],
  flags: [DRY],
  examples: ['wg shop remove chapter:ember-vale/act1_ch1 quay'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['chapter']);
    const [, id] = ctx.args;
    if (!id) throw usage('Which counter? wg shop remove <chapter> <id>');
    return writeOne(ctx, { op: 'shop.remove', address: a, target: { id } });
  },
};

module.exports = [echoes, shopList, shopShow, shopPut, shopRemove];
