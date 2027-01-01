'use strict';

const { CliError, EXIT, usage } = require('../exit');
const { WB, addr, campaignDoc, questList, chapterOf } = require('../resolve');
const { mapAddresses, formatAddress } = require('../address');
const { cliFix } = require('../review');
const { truncate } = require('../util');
const { PAID_TIMEOUT_MS } = require('../http');
const { PAID_FLAGS, paidJob, quoteJob, confirmSpend, runJob, knownJob, accountState, reportBalance } = require('../paid');

/** Where a campaign stands (the same names as the server's lib/publishing/campaignPublish.js publishStatusOf). */
function publishStatusOf(c) {
  if (c && c.published && c.adminApproved) return 'live';
  if (c && c.publishRequestedAt) return 'waiting';
  if (c && c.published) return 'hidden';
  return 'draft';
}

const themes = {
  name: 'themes',
  summary: 'Game themes a campaign can use (classes, races, genders)',
  cost: 'free',
  scope: 'read',
  examples: ['wg themes'],
  async run(ctx) {
    const r = await ctx.api().get(`${WB}/list-game-themes`);
    return {
      themes: (r.themes || []).map((t) => ({
        name: t.name, displayName: t.displayName || t.name,
        classes: t.availableClasses || [], races: t.availableRaces || [], genders: t.genders || [],
      })),
    };
  },
};

function oneShotConfig({ name, displayName, prompt, theme, imageProvider, scenes }) {
  return {
    campaignName: name,
    ...(displayName ? { displayName } : {}),
    campaignPrompt: prompt,
    gameTheme: theme,
    campaignScope: 'one-shot',
    chaptersPlanned: 1,
    chapters: [{
      chapter: 1, act: 1, description: '',
      quests: [{
        type: 'Main', description: '', sceneCount: scenes, branchCount: 2, sectionCount: 4, pace: 'normal', influence: 3,
        outcomeCount: 3, npcEnsure: [], npcExclude: [], combatAvoidance: 'auto', sceneOverrides: {}, questOrder: 1,
      }],
    }],
    questsPerChapter: 1,
    scenesPerQuest: scenes,
    buildMode: 'full',
    aiProvider: 'gemini',
    imageProvider,
    musicMode: 'library',
    generateScrollers: false,
    generate3DWorld: false,
    generateVideo: false,
    generateMonitorVideos: false,
    generateChapterModule: false,
  };
}

const create = {
  name: 'create',
  summary: 'Create a campaign. Default: the starter (campaign + act 1/chapter 1 + seeded items) that your agent then writes; --build runs the server\'s paid AI build instead',
  cost: 'writing',
  scope: 'edit',
  args: [{ name: 'name', required: true }],
  flags: [
    { name: 'prompt', type: 'string', summary: 'what the campaign is about (stored as campaignPrompt)' },
    { name: 'display-name', type: 'string', summary: 'title players see' },
    { name: 'description', type: 'string' },
    { name: 'objective', type: 'string', summary: 'campaign objective' },
    { name: 'theme', type: 'string', default: 'fantasy', summary: 'game theme (wg themes)' },
    { name: 'chapter-label', type: 'string', summary: 'map pin label for act 1 / chapter 1' },
    { name: 'chapter-objective', type: 'string' },
    { name: 'starter', type: 'boolean', summary: 'the starter (the default)' },
    { name: 'build', type: 'string', choices: ['one-shot', 'chapter'], summary: 'paid AI build: one-shot (whole campaign job) or chapter (starter + the 1-quest chapter build)' },
    { name: 'scenes', type: 'number', default: 3, summary: 'scenes in the one-shot quest (--build one-shot)' },
    ...PAID_FLAGS,
  ],
  examples: [
    'wg create ember-vale --prompt "A frontier valley where a dragon wakes" --display-name "Ember Vale"',
    'wg create ember-vale --prompt "…" --build chapter --quote',
  ],
  async run(ctx) {
    const { flags } = ctx;
    const [name] = ctx.args;
    if (!flags.prompt && !flags.description) throw usage('wg create needs --prompt "what the campaign is about"');
    const prompt = flags.prompt || flags.description;
    ctx.world = name;
    if (flags.build === 'one-shot') return createOneShot(ctx, name, prompt);

    // Starter. For --build chapter, quote BEFORE creating anything.
    let chapterQuote = null;
    if (flags.build === 'chapter') {
      const probe = { campaignName: name, act: 1, chapter: 1, numberOfQuests: 1, defaultSceneCount: 1, defaultBranchCount: 1, scenesPerQuest: [1], questConfig: [{ sceneCount: 1, branchCount: 1 }], musicMode: 'library', aiProvider: 'gemini' };
      chapterQuote = await quoteJob(ctx, 'chapter-full', probe);
      if (!confirmSpend(ctx, chapterQuote, { what: 'the 1-quest chapter build' })) {
        return { quote: chapterQuote.quoted, plan: 'starter + chapter-full build', spent: false };
      }
    }
    const chapter = {};
    if (flags['chapter-label']) chapter.label = flags['chapter-label'];
    if (flags['chapter-objective']) chapter.chapterObjective = flags['chapter-objective'];
    const body = {
      name,
      ...(flags['display-name'] ? { displayName: flags['display-name'] } : {}),
      ...(flags.description ? { description: flags.description } : {}),
      campaignPrompt: prompt,
      ...(flags.objective ? { campaignObjective: flags.objective } : {}),
      gameTheme: flags.theme,
      imageProvider: 'gemini',
      ...(Object.keys(chapter).length ? { chapter } : {}),
    };
    const r = await ctx.api().post(`${WB}/author/campaign`, body);
    const mapName = r.chapter && r.chapter.mapName;
    const data = {
      campaign: r.campaign,
      chapter: { ...r.chapter, address: `chapter:${name}/${mapName}` },
      seeded: r.seeded,
      batchId: r.batchId,
      warnings: mapAddresses(r.warnings || [], name),
      exampleOps: r.next && r.next.author ? r.next.author.exampleOps : undefined,
    };
    if (flags.build === 'chapter') {
      const job = await runJob(ctx, { jobType: 'chapter-full', config: r.next.uiStarter.body, label: 'starter chapter build' });
      return { ...data, build: job };
    }
    ctx.out.cost({ credits: 0, writing: BILLING.writing });
    ctx.out.next(`wg apply --example --campaign ${name} --out ops.json   # a playable first quest to edit (writes a local file)`);
    ctx.out.next('wg explain epic   # what makes a quest a great one, to read before the first scene');
    ctx.out.next(`wg validate ${name}`);
    ctx.out.next(`wg schema scene.insert`);
    const seeded = r.seeded && typeof r.seeded === 'object'
      ? Object.entries(r.seeded).filter(([, v]) => (Array.isArray(v) ? v.length : typeof v === 'number' ? v > 0 : !!v)).map(([k, v]) => `${Array.isArray(v) ? v.length : typeof v === 'number' ? v : ''} ${k}`.trim())
      : [];
    const title = (r.campaign && (r.campaign.displayName || r.campaign.name)) || name;
    ctx.out.human = [
      `Created "${title}" (campaign:${name}): act 1 / chapter 1 at chapter:${name}/${mapName}${seeded.length ? `, with ${seeded.join(', ')}` : ''}.`,
      'It has no quest yet. Write one: the first "next" line saves a playable first quest you can edit.',
      ...data.warnings.map((w) => `warning ${w.code || ''}${w.address ? ` @ ${w.address}` : ''}: ${w.message || ''}`),
    ].join('\n');
    return data;
  },
};

async function createOneShot(ctx, name, prompt) {
  const { flags } = ctx;
  const config = oneShotConfig({
    name, displayName: flags['display-name'], prompt, theme: flags.theme, imageProvider: 'gemini', scenes: Math.max(1, Math.min(10, flags.scenes)),
  });
  const prior = await knownJob(ctx, 'campaign', config);
  if (prior) return { campaign: name, build: await runJob(ctx, { jobType: 'campaign', config, label: 'one-shot build', jobId: prior.jobId }) };
  const quote = await quoteJob(ctx, 'campaign', config);
  if (!confirmSpend(ctx, quote, { what: 'the one-shot campaign build' })) return { quote: quote.quoted, breakdown: quote.breakdown, spent: false };
  await ctx.api().post(`${WB}/campaign-create`, {
    name,
    ...(flags['display-name'] ? { displayName: flags['display-name'] } : {}),
    description: String(prompt).slice(0, 500),
    gameTheme: flags.theme,
    imageProvider: 'gemini',
    campaignPrompt: prompt,
    campaignScope: 'one-shot',
    chaptersPlanned: 1,
    buildStatus: 'generating',
  });
  const job = await runJob(ctx, { jobType: 'campaign', config, label: 'one-shot build' });
  ctx.out.next(`wg validate ${name}`);
  return { campaign: name, build: job };
}

const list = {
  name: 'list',
  summary: 'Your campaigns',
  cost: 'free',
  scope: 'read',
  examples: ['wg list'],
  async run(ctx) {
    const r = await ctx.api().get(`${WB}/list-campaigns`);
    const campaigns = (r.campaigns || []).map((c) => ({
      name: c.name, displayName: c.displayName || null, buildStatus: c.buildStatus || null,
      chapterCount: c.chapterCount || 0, questCount: c.questCount || 0, publish: publishStatusOf(c), updatedAt: c.updatedAt || c.lastModified || null,
      address: `campaign:${c.name}`,
    }));
    ctx.out.human = campaigns.length ? campaigns.map((c) => `${c.name}${c.displayName ? ` (${c.displayName})` : ''} — ${c.chapterCount} ch, ${c.questCount} quests, ${c.publish}`).join('\n') : 'no campaigns yet: wg create <name> --prompt "…"';
    return { campaigns };
  },
};

const show = {
  name: 'show',
  summary: 'A campaign: settings, chapters (with map pins) and quests, with their addresses',
  cost: 'free',
  scope: 'read',
  args: [{ name: 'campaign', required: true }],
  examples: ['wg show ember-vale'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['campaign']);
    const c = await campaignDoc(ctx, a.campaign);
    const q = await questList(ctx, a.campaign);
    return {
      campaign: {
        name: c.name, displayName: c.displayName || null, description: c.description || '', campaignPrompt: c.campaignPrompt || '',
        campaignObjective: c.campaignObjective || '', imageProvider: c.imageProvider || null, buildStatus: c.buildStatus || null,
        coverImageUrl: c.coverImageUrl || '', largeMapUrl: c.largeMapUrl || '', published: !!c.published,
        publish: publishStatusOf(c),
      },
      chapters: (q.chapterMeta || []).map((m) => ({ ...m, address: `chapter:${a.campaign}/${m.mapName}` })),
      quests: (q.quests || []).map((x) => ({
        id: x.id, name: x.name, type: x.type, mapName: x.mapName, sceneCount: x.sceneCount, availableAtStart: !!x.availableAtStart,
        address: `quest:${a.campaign}/${x.mapName}/${x.id}`,
      })),
    };
  },
};

// ---------------------------------------------------------------------------
// what a campaign has: NPCs, enemies, items (names exactly as branches must spell them)
// ---------------------------------------------------------------------------

const npcList = {
  name: 'npc list',
  summary: 'A campaign\'s NPCs with their addresses (a branch\'s majorNPCs and beats use these names exactly)',
  cost: 'free',
  scope: 'read',
  args: [{ name: 'campaign', required: true }],
  examples: ['wg npc list ember-vale'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['campaign']);
    const r = await ctx.api().get(`${WB}/list-npcs`, { query: { campaignName: a.campaign } });
    const npcs = (r.npcs || []).map((n) => ({
      name: n.name,
      address: formatAddress({ kind: 'npc', campaign: a.campaign, name: n.name }),
      occupation: n.occupation || null, race: n.race || null, gender: n.gender || null, attitudeToParty: n.attitudeToParty || null,
      portrait: !!(n.userImageUrl || n.imageUrl),
      ...(n.isPrimaryNPC ? { primary: true } : {}),
      ...(n.alive === false ? { alive: false } : {}),
    }));
    ctx.out.human = npcs.map((n) => `${n.name}${n.occupation ? ` (${n.occupation})` : ''}${n.portrait ? '' : ' [no portrait]'}  ${n.address}`).join('\n') || 'no NPCs yet: wg npc add <camp> --name …';
    return { campaign: a.campaign, count: npcs.length, npcs };
  },
};

const enemyView = (campaign, e) => ({
  name: e.name,
  address: formatAddress({ kind: 'enemy', campaign, name: e.name }),
  race: e.race || null, class: e.class || null, armorClass: e.armorClass === undefined ? null : e.armorClass, maxHealth: e.maxHealth === undefined ? null : e.maxHealth,
  attacks: (Array.isArray(e.attacks) ? e.attacks : []).map((x) => x && x.name).filter(Boolean),
  ...(e.weakTo?.length ? { weakTo: e.weakTo } : {}), ...(e.resists?.length ? { resists: e.resists } : {}), ...(e.foeWeight ? { foeWeight: e.foeWeight } : {}),
  // figureIcon is the battle-map icon every enemy gets (author mode defaults it), not a portrait
  portrait: !!(e.userImageUrl || e.imageUrl),
});

const enemyList = {
  name: 'enemy list',
  summary: 'The enemies a campaign\'s branches can name: its own (editable) and the shared ones such as goblin (read-only)',
  cost: 'free',
  scope: 'read',
  args: [{ name: 'campaign', required: true }],
  examples: ['wg enemy list ember-vale'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['campaign']);
    const r = await ctx.api().get(`${WB}/list-enemies`, { query: { campaignName: a.campaign } });
    const enemies = (r.enemies || []).map((e) => enemyView(a.campaign, e));
    const shared = (r.shared || []).map((e) => ({ ...enemyView(a.campaign, e), shared: true }));
    ctx.out.human = [
      `own (${enemies.length}): ${enemies.map((e) => e.name).join(', ') || 'none yet: wg enemy add <camp> --name …'}`,
      `shared, read-only (${shared.length}): ${shared.map((e) => e.name).join(', ') || 'none'}`,
    ].join('\n');
    return { campaign: a.campaign, count: enemies.length, enemies, shared };
  },
};

/** What a thing is for the hero, by its exact fields, as the game reads them (lib/items/wearable.js, lib/items/pack.js): its group in the list. */
const HANDS = ['right hand', 'left hand'];
const HEALS = ['currenthealth', 'currenthp', 'health', 'hp', 'heal', 'healing'];
const ONE_USE = ['external', 'consumable', 'oneuse', 'singleuse'];
const plain = (v) => String(v || '').trim().toLowerCase();
function groupOf(x) {
  if (x.more?.brings || HANDS.includes(x.wearable?.slot)) return 'weapon';
  if (x.wearable?.slot || Number(x.more?.armour) > 0) return 'wearable';
  const code = plain(x.property).replace(/[\s_-]+/g, '');
  if (HEALS.includes(code)) return 'use';
  if (code === 'passive' || x.pages?.length) return 'story';
  return ['potion', 'scroll'].includes(plain(x.type)) || (ONE_USE.includes(code) && plain(x.duration) !== 'permanent') ? 'use' : 'story';
}
/** What it does while it is worn, in a few words. */
function doesOf(more) {
  const m = more || {};
  return [
    m.armour ? `hits hurt ${m.armour} less` : '', ...(m.halves || []).map((k) => `${k} hurts half`), m.helps?.length ? `helps ${m.helps.join(', ')}` : '',
    m.health ? `+${m.health} health` : '', m.warns || '', m.light ? 'light' : '',
  ].filter(Boolean).join(', ');
}
/** How good its author says it is (what nobody said is worked out by the game). */
const gradeOf = (x) => x.wearable?.grade || x.grade || null;
const GROUPS = [['wearable', 'Wearables'], ['use', 'To use'], ['story', 'Story things'], ['weapon', 'Weapons']];

const itemList = {
  name: 'item list',
  summary: 'A campaign\'s items (the starter\'s seeded ones too), in four groups: Wearables (Gear: what is worn counts), To use, Story things, Weapons; and its attacks. With their addresses (discoverableEquipment and item rewards use these names)',
  cost: 'free',
  scope: 'read',
  args: [{ name: 'campaign', required: true }],
  flags: [{ name: 'kind', type: 'string', choices: ['equipment', 'attack'], summary: 'only this kind' }],
  examples: ['wg item list ember-vale', 'wg item list ember-vale --kind equipment'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['campaign']);
    const r = await ctx.api().get(`${WB}/list-items`, { query: { campaignName: a.campaign } });
    const kind = ctx.flags.kind;
    const view = (itemKind, x) => ({
      name: x.name,
      address: formatAddress({ kind: 'item', campaign: a.campaign, itemKind, name: x.name }),
      type: x.type || null,
      ...(itemKind === 'equipment'
        ? { impact: x.impact === undefined ? null : x.impact, property: x.property || null, duration: x.duration || null, description: x.description ? truncate(x.description, 200) : null, ...(x.pages?.length ? { pages: x.pages.length } : {}), group: groupOf(x), ...(gradeOf(x) ? { grade: gradeOf(x) } : {}), ...(x.wearable ? { wearable: x.wearable } : {}), ...(doesOf(x.more) ? { does: doesOf(x.more) } : {}) }
        : { damage: x.damage || null, attackBonus: x.attackBonus === undefined ? null : x.attackBonus, distance: x.distance === undefined ? null : x.distance, minLevel: x.minLevel === undefined ? null : x.minLevel, ...(gradeOf(x) ? { grade: gradeOf(x) } : {}) }),
    });
    const equipment = kind === 'attack' ? undefined : (r.equipment || []).map((x) => view('equipment', x));
    const attacks = kind === 'equipment' ? undefined : (r.attacks || []).map((x) => view('attack', x));
    ctx.out.human = [
      ...(equipment ? [`equipment (${equipment.length})`, ...GROUPS.map(([key, title]) => {
        const rows = equipment.filter((x) => x.group === key);
        const say = (x) => `${x.name}${x.pages ? ` (${x.pages} ${x.pages === 1 ? 'page' : 'pages'})` : ''}${x.wearable ? ` [${x.wearable.slot}: ${x.wearable.look}]` : ''}${key === 'wearable' ? ` (${x.does || 'does nothing yet'})` : ''}${x.grade && x.grade !== 'common' ? ` <${x.grade}>` : ''}`;
        return `  ${title} (${rows.length}): ${rows.map(say).join(', ') || 'none'}`;
      })] : []),
      ...(attacks ? [`attacks (${attacks.length}): ${attacks.map((x) => x.name).join(', ') || 'none'}`] : []),
    ].join('\n');
    return { campaign: a.campaign, ...(equipment ? { equipment } : {}), ...(attacks ? { attacks } : {}) };
  },
};

const del = {
  name: 'delete',
  summary: 'Delete a campaign and everything in it (irreversible; needs --yes)',
  cost: 'free',
  scope: 'edit',
  args: [{ name: 'campaign', required: true }],
  examples: ['wg delete ember-vale --yes'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['campaign']);
    if (!ctx.flags.yes) {
      throw new CliError(EXIT.USAGE, 'CONFIRM_DELETE', `Deleting "${a.campaign}" removes all its chapters, scenes, NPCs and jobs for good. Rerun with --yes.`, {
        next: [ctx.rerun(['--yes'])],
      });
    }
    return ctx.api().del(`${WB}/delete-campaign`, { campaignName: a.campaign });
  },
};

// ---------------------------------------------------------------------------
// publishing: wg publish / wg unpublish (the server checks the whole world, lib/publishing/campaignPublish.js). Its maker pays for
// that, before it starts (lib/publishing/publishPrice.js): 5 credits at the least, more for a big world, later only for what is new. The site
// says the price, and 0 when nothing is due.
// ---------------------------------------------------------------------------

const BILLING = require('../snapshots/billing.json');

const PUBLISH_STATUS = Object.freeze({
  live: 'live: on the play page for every player',
  hidden: 'published, but not on the play page (an admin can list it with its play page switch)',
  waiting: "sent for publishing: waiting for an admin's one tap on their World Builder home",
  draft: 'a draft: only you can see it (wg publish sends it)',
});

/** What a price is for: ", for 86 pictures and all the words". Nothing from a site that does not say. */
function forWhat({ priceFor: f } = {}) {
  if (!f) return '';
  const pictures = f.pictures ? `${f.pictures} ${f.first ? '' : 'new '}picture${f.pictures === 1 ? '' : 's'}` : '';
  return `, for ${[pictures, f.first ? 'all the words' : f.people ? 'all the words, because its people changed' : f.characters ? 'the new words' : ''].filter(Boolean).join(' and ')}`;
}
/** The card of a player's world says who made it: told before they publish. Nothing from a site that does not say. */
const ON_CARD = "Your name and your hero's picture stand on its card.";
const priceOf = (s) => `${s.price} credit${s.price === 1 ? '' : 's'}${forWhat(s)}`;

/** The play page of the site this CLI talks to. */
function pageOf(ctx, page) {
  try { return `${new URL(ctx.api().api).origin}${page}`; } catch { return page; }
}
const playPageOf = (ctx) => pageOf(ctx, '/play');

/** The world's own page to send around, what its maker gets for new players who come by it, and how many did ({ link, offer, how, joined, credits }). Nothing from a site that does not say. */
function shareLine({ status, share } = {}) {
  if (!share || !share.link) return '';
  const n = (count, what) => `${count} ${what}${count === 1 ? '' : 's'}`;
  return [`\n${status === 'live' ? 'Share it' : 'Its link, once it is live'}: ${share.link}`,
    share.offer ? ` (${n(share.offer, 'credit')} for each new player${share.joined ? `. ${share.joined} joined${share.credits ? `, ${n(share.credits, 'credit')} earned` : ''}` : ''})` : ''].join('');
}

function flaggedText(r) {
  const flags = [...(r.flags || []).map((f) => `${f.location}: ${f.category}${f.excerpt ? ` ("${truncate(f.excerpt, 90)}")` : ''}${f.why ? `. ${f.why}` : ''}`),
    ...(r.profanityFlags || []).map((f) => `${f.location}: ${(f.words || []).join(', ')} in "${truncate(f.excerpt || '', 60)}"`)];
  return flags;
}

const publish = {
  name: 'publish',
  summary: "Publish a campaign: an admin puts it on the play page in one step; anyone else sends it for an admin's one-tap OK (PAID: 5 at the least, more when it has more than about 30 pictures; later only for what is new)",
  cost: 'charged',
  scope: 'edit',
  args: [{ name: 'campaign', required: true }],
  flags: [
    { name: 'status', type: 'boolean', summary: 'only say where it stands (live, hidden, waiting or draft); change nothing' },
    { name: 'hidden', type: 'boolean', summary: 'admins: publish it without listing it on the play page' },
    ...PAID_FLAGS,
  ],
  examples: ['wg publish ember-vale --quote', 'wg publish ember-vale', 'wg publish ember-vale --status'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['campaign']);
    const s = await ctx.api().get(`${WB}/publish`, { query: { campaignName: a.campaign } });
    const price = s.price || 0; // (a site from before it says nothing: nothing is due)
    if (ctx.flags.status) {
      ctx.out.human = `${s.displayName || a.campaign} is ${PUBLISH_STATUS[s.status] || s.status}${price ? `. Publishing it costs ${priceOf(s)}` : ''}${s.showsMaker ? `. ${ON_CARD}` : ''}${shareLine(s)}`;
      return s;
    }
    if (s.showsMaker) ctx.out.diag('info', 'NAME_ON_CARD', ON_CARD);
    if (price || ctx.flags.quote) {
      const quote = { quoted: price, ...(await accountState(ctx)) };
      if (!confirmSpend(ctx, quote, { what: `publishing ${a.campaign}${forWhat(s)}` })) return { ...s, quote: price, spent: false };
    }
    let r;
    try {
      r = await ctx.api().post(`${WB}/publish`, {
        campaignName: a.campaign, action: 'publish', ...(ctx.flags.hidden ? { showOnPlayPage: false } : {}), ...(price ? { maxCredits: price } : {}),
      }, { timeoutMs: PAID_TIMEOUT_MS });
    } catch (e) {
      if (e instanceof CliError && (e.code === 'NO_ANSWER' || e.exit === EXIT.SERVER)) {
        e.extra.next = [`wg publish ${a.campaign} --status`];
        if (price) {
          // no answer, or a broken one: the site knows whether it was paid
          const now = await ctx.api().get(`${WB}/publish`, { query: { campaignName: a.campaign }, retries: 0 }).catch(() => null);
          const paid = !!now && now.price === 0;
          e.message += paid ? ` The ${price} credits are paid: trying again costs nothing.` : ' Nothing is paid for twice, also when you try again.';
          if (paid) {
            ctx.out.cost({ charged: price });
            await reportBalance(ctx, now.creditsRemaining);
          }
        }
      }
      throw e;
    }
    if (price) {
      ctx.out.cost({ charged: r.charged || 0 });
      await reportBalance(ctx, r.creditsRemaining);
    }
    const again = price ? ' Trying again costs nothing more.' : '';
    if (r.status === 'rejected') {
      const flags = flaggedText(r);
      throw new CliError(EXIT.MODERATION, 'CONTENT_FLAGGED', `The content scan flagged ${flags.length} thing(s), so "${a.campaign}" was not published. Rewrite them, then run wg publish again${price ? ' (it costs only for what is new)' : ''}: ${flags.slice(0, 5).join('; ')}`, {
        data: { status: 'rejected', flags: r.flags || [], profanityFlags: r.profanityFlags || [] },
        next: [`wg publish ${a.campaign}`],
      });
    }
    // somebody has to look at a passage or a picture before an admin publishes it: only the World Builder page shows them
    if (r.status === 'look') {
      const list = Array.isArray(r.concerns) ? r.concerns : [];
      throw new CliError(EXIT.MODERATION, 'LOOK_FIRST', `"${a.campaign}" was not published yet: ${list.length} thing(s) to look at first, on the World Builder page (${pageOf(ctx, '/world-builder')}): ${list.slice(0, 5).map((c) => `${c.location}: ${c.category}`).join('; ')}`, {
        data: { status: 'look', concerns: list },
      });
    }
    if (r.status === 'error' || r.ok === false) {
      throw new CliError(EXIT.SERVER, 'SCAN_FAILED', `${r.error || 'The content scan failed. Please try again in a minute.'} Nothing changed.${again}`, { next: [`wg publish ${a.campaign}`] });
    }
    const where = r.status === 'live' ? `${PUBLISH_STATUS.live} (${playPageOf(ctx)})` : PUBLISH_STATUS[r.status] || r.status;
    ctx.out.human = `${r.displayName || a.campaign} is ${where}${shareLine(r)}`;
    if (r.status === 'live' || r.status === 'hidden' || r.status === 'waiting') ctx.out.next(`wg unpublish ${a.campaign}`);
    return r;
  },
};

const unpublish = {
  name: 'unpublish',
  summary: 'Take a campaign off the play page and unpublish it, or withdraw it while it waits for an admin (free)',
  cost: 'free',
  scope: 'edit',
  args: [{ name: 'campaign', required: true }],
  examples: ['wg unpublish ember-vale'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0], ['campaign']);
    const r = await ctx.api().post(`${WB}/publish`, { campaignName: a.campaign, action: 'unpublish' });
    ctx.out.human = `${r.displayName || a.campaign} is ${PUBLISH_STATUS[r.status] || r.status}`;
    ctx.out.next(`wg publish ${a.campaign}`);
    return r;
  },
};

const isFlow = (w) => !!w && (w.category === 'flow' || /^FLOW_/.test(String(w.code || '')));
/** What the world remembers, its counters, open rooms and taken gear (lib/author/echoChecks.js, through validate). */
const isMemory = (w) => !!w && w.category === 'memory';
/**
 * Non-flow warnings that are only counted without --verbose: what is not painted or filled in yet, which every new world has by
 * the dozen (wg check and wg art name each piece). Every other one is something that will not work as it is written, and is said (n233).
 */
const ONLY_COUNTED = (code) => /^ART_/.test(code) || ['FIRST_PICTURE_NONE', 'LOCATION_RECORD_MISSING', 'DESCRIPTION_MISSING', 'TEMPLATES_MISSING'].includes(code);
/** What belongs to the whole world and not to one quest: said for a quest too. */
const isWorlds = (w) => /^(campaign|npc|enemy|item):/.test(String(w.address || ''));

/** The part of a CLI address after "kind:" that everything inside it starts with (null = the whole campaign). */
function scopePrefix(a) {
  switch (a.kind) {
    case 'chapter': return a.mapName ? `${a.campaign}/${a.mapName}` : null;
    case 'quest': return `${a.campaign}/${a.mapName}/${a.questId}`;
    case 'scene': return `${a.campaign}/${a.mapName}/${a.questId}/${a.sceneNumber}`;
    case 'branch': return `${a.campaign}/${a.mapName}/${a.questId}/${a.sceneNumber}#${a.branchIndex}`;
    case 'section': return `${a.campaign}/${a.mapName}/${a.questId}/${a.sceneNumber}#${a.branchIndex}/${a.sectionIndex}`;
    default: return null;
  }
}

function inScope(address, prefix) {
  if (!prefix) return true;
  const p = String(address || '').replace(/^[a-z]+:/, '');
  return p === prefix || (p.startsWith(prefix) && ['/', '#'].includes(p[prefix.length]));
}

const fixText = (x) => {
  const fix = cliFix(x);
  return `${x.message}${fix ? ` (fix: ${fix})` : ''}`;
};

// n91 where the Decision card shows in play (validate's notes DECISION_CARD_*), one line: '' when nowhere
function decisionCardLine(notes) {
  const at = notes.filter((n) => n.code === 'DECISION_CARD_DEED' || n.code === 'DECISION_CARD_FORK');
  if (!at.length) return '';
  const deeds = at.filter((n) => n.code === 'DECISION_CARD_DEED').length;
  const forks = at.length - deeds;
  return `\nDecision card: ${at.length} section(s) show one in play (${deeds} kind-or-cruel moment(s), ${forks} final fork(s)): ${at.slice(0, 4).map((n) => n.address).join(', ')}${at.length > 4 ? ', …' : ''}`;
}

const validate = {
  name: 'validate',
  summary: 'Playability + exact story checks (free): errors block play; story-flow warnings (FLOW_*: counts, beat lengths, text after the marker, turns, blanks, cast lists, outcome routing) are errors with --strict; other warnings say what will not work as it is written, each with its fix; what is only not painted yet is counted (all of it in data.warnings, or with --verbose). data.notes says what play does with the text (info, never a problem): DECISION_CARD_DEED / DECISION_CARD_FORK where the Decision card shows (a kind-or-cruel moment; a scene\'s last section whose endings lead to different next-scene branches). data.aiReview.available says whether this campaign has the AI story review (wg review)',
  cost: 'free',
  scope: 'read',
  args: [{ name: 'campaign', required: true }],
  flags: [{ name: 'strict', type: 'boolean', summary: 'story-flow warnings are errors (exit 1): use before calling a quest done' }],
  examples: ['wg validate ember-vale', 'wg validate quest:ember-vale/act1_ch1/Main-1 --strict'],
  async run(ctx) {
    const a = addr(ctx, ctx.args[0]);
    const r = await ctx.api().get(`${WB}/author/validate`, { query: { campaignName: a.campaign } });
    const mapped = mapAddresses(r, a.campaign);
    const strict = !!ctx.flags.strict;
    const prefix = scopePrefix(a);
    const flow = (mapped.warnings || []).filter((w) => isFlow(w) && inScope(w.address, prefix));
    for (const e of mapped.errors || []) ctx.out.diag('error', e.code, fixText(e), e.address);
    for (const w of flow) ctx.out.diag(strict ? 'error' : 'warn', w.code, fixText(w), w.address);
    // what the world remembers, its counters, open rooms and taken gear (lib/author/echoChecks.js): always shown, with its fix
    const memory = (mapped.warnings || []).filter((w) => isMemory(w) && inScope(w.address, prefix));
    for (const w of memory) ctx.out.diag('warn', w.code, fixText(w), w.address);
    const other = (mapped.warnings || []).filter((w) => !isFlow(w) && !isMemory(w));
    const shownOther = other.filter((w) => !ONLY_COUNTED(String(w.code)) && (inScope(w.address, prefix) || isWorlds(w)));
    // what will not work as it is written, with its fix; what is only not painted yet with --verbose
    for (const w of other) if (shownOther.includes(w)) ctx.out.diag('warn', w.code, fixText(w), w.address); else if (ctx.verbose) ctx.out.diag('warn', w.code, w.message, w.address);
    if (flow.length) {
      const m = /^(?:scene|branch|section):([^/]+\/[^/]+\/[^/#]+\/\d+)/.exec(flow[0].address || '');
      ctx.out.next(`wg flow ${m ? `scene:${m[1]}` : flow[0].address || a.campaign}`);
    }
    // what play does with the text (info): where the Decision card shows, a fight whose foes are the major NPCs
    const notes = (mapped.notes || []).filter((n) => inScope(n.address, prefix));
    for (const n of notes) ctx.out.diag('info', n.code, n.message, n.address);
    if (mapped.aiReview) {
      ctx.out.aiReview(mapped.aiReview);
      ctx.out.diag('info', 'AI_REVIEW_NOT_RUN', mapped.aiReview.note);
    }
    // The paid AI story review is recommended only where the server says this campaign has it (aiReview.available)
    const reviewOn = !!(mapped.aiReview && mapped.aiReview.available === true);
    if (!mapped.playable) {
      ctx.exit = EXIT.FAIL;
      ctx.out.diag('error', 'NOT_PLAYABLE', `${a.campaign} is not playable yet: ${(mapped.errors || []).length} error(s).`);
    } else if (strict && flow.length) {
      ctx.exit = EXIT.FAIL;
      ctx.out.diag('error', 'STORY_FLOW', `${flow.length} story-flow problem(s)${prefix ? ` in ${formatAddress(a)}` : ''} (--strict). Fix them, or tell the human why they are intended.`);
    } else {
      ctx.out.next(`wg play ${a.campaign}`);
    }
    if (reviewOn) ctx.out.next(`wg review ${formatAddress(a)}`);
    ctx.out.human = `${mapped.playable ? 'PLAYABLE' : 'NOT PLAYABLE'} — ${JSON.stringify(mapped.summary || {})}\n`
      + `${shownOther.map((w) => `warning ${w.code} @ ${w.address}: ${fixText(w)}`).join('\n')}${shownOther.length ? '\n' : ''}`
      + `${(mapped.errors || []).map((e) => `error ${e.code} @ ${e.address}: ${e.message}`).join('\n')}${(mapped.errors || []).length ? '\n' : ''}`
      + `story flow: ${flow.length} ${strict ? 'problem' : 'warning'}(s)${prefix ? ` in ${formatAddress(a)}` : ''}\n`
      + `${flow.map((w) => `  ${w.code} @ ${w.address}: ${fixText(w)}`).join('\n')}${flow.length ? '\n' : ''}`
      + `${memory.length ? `what it remembers: ${memory.length} warning(s)\n${memory.map((w) => `  ${w.code} @ ${w.address}: ${fixText(w)}`).join('\n')}\n` : ''}`
      + `${other.length} other warning(s)${other.length ? ` (e.g. ${other[0].code} @ ${other[0].address})` : ''}`
      + `${decisionCardLine(notes)}`
      + `${mapped.aiReview ? `\n${mapped.aiReview.note}\n${reviewOn ? `Run it: wg review ${formatAddress(a)}` : `The AI story review is not turned on for this campaign: play it (wg play ${a.campaign}).`}` : ''}`;
    return { ...mapped, ...(prefix ? { scope: formatAddress(a) } : {}), storyFlow: { ...(mapped.storyFlow || {}), shown: flow.length, strict } };
  },
};

const play = {
  name: 'play',
  aliases: ['test-play'],
  summary: 'Start a test-play session (free) at a campaign, quest, scene or branch and print the play URL (a section: at its scene)',
  cost: 'free',
  scope: 'edit',
  args: [{ name: 'address', required: true }],
  flags: [{ name: 'pictures', type: 'boolean', summary: 'the game also paints new pictures in this test, 4 credits each (off in a test; in real games it does)' }],
  examples: ['wg play ember-vale', 'wg play scene:ember-vale/act1_ch1/Main-1/1', 'wg play scene:ember-vale/act1_ch1/Main-1/1 --pictures'],
  async run(ctx) {
    let a = addr(ctx, ctx.args[0], ['campaign', 'quest', 'scene', 'branch', 'section']);
    if (a.kind === 'section') {
      // a game begins with a scene: the rooms before this one are played on the way
      const n = a.sectionIndex;
      a = { ...a, kind: 'branch', sectionIndex: undefined };
      if (n > 0) ctx.out.diag('info', 'STARTS_AT_SCENE', `A game begins with a scene: this link starts at ${formatAddress(a)}, and the section you named is room ${n + 1} of that scene (${n} to play before it).`);
    }
    if (a.kind === 'campaign') {
      // start where a new party starts: the first quest available at start (act 1 / chapter 1 first)
      const q = await questList(ctx, a.campaign);
      const quests = (q.quests || []).filter((x) => !x.skeletonOnly && x.sceneCount > 0)
        .sort((x, y) => (x.act - y.act) || (x.chapter - y.chapter) || (Number(!!y.availableAtStart) - Number(!!x.availableAtStart)));
      if (quests[0]) a = { kind: 'quest', campaign: a.campaign, mapName: quests[0].mapName, questId: quests[0].id };
      // no quest with a scene: the link would open a game with nothing to play
      else {
        throw new CliError(EXIT.FAIL, 'NOT_PLAYABLE', `${a.campaign} has no scene to play yet, so no link was made. Write a quest and its first scene, then wg validate ${a.campaign}.`, {
          data: { playable: false },
          next: [`wg validate ${a.campaign}`, `wg apply --example --campaign ${a.campaign} --out ops.json`],
        });
      }
    }
    // The same check as wg validate (free): a link to a campaign that cannot be played says so.
    let playable = null;
    try {
      const v = await ctx.api().get(`${WB}/author/validate`, { query: { campaignName: a.campaign } });
      const mapped = mapAddresses(v, a.campaign);
      playable = !!mapped.playable;
      if (!playable) {
        const errs = mapped.errors || [];
        ctx.out.diag('warn', 'NOT_PLAYABLE', `${a.campaign} is not playable yet (${errs.length} error(s)${errs[0] ? `, e.g. ${errs[0].code} @ ${errs[0].address}` : ''}): the link may stop where the story is missing.`);
        ctx.out.next(`wg validate ${a.campaign}`);
      }
    } catch (e) {
      if (!(e instanceof CliError) || e.exit === EXIT.AUTH) throw e;
    }
    const body = { campaignName: a.campaign, ...(ctx.flags.pictures ? { pictures: true } : {}) };
    let act = 1; let chapter = 1; let mapName = a.mapName || '';
    if (a.kind !== 'campaign') {
      const ch = await chapterOf(ctx, { campaign: a.campaign, mapName: a.mapName });
      ({ act, chapter } = ch);
      mapName = ch.mapName;
      Object.assign(body, { targetAct: act, targetChapter: chapter, targetMapName: mapName, targetQuestId: a.questId, targetScene: a.sceneNumber || 1 });
      if (a.kind === 'branch') {
        const { branchDoc } = require('../resolve');
        const br = await branchDoc(ctx, a);
        if (br.branchId) body.targetBranchId = br.branchId;
      }
    }
    const r = await ctx.api().post(`${WB}/test-play`, body);
    const params = new URLSearchParams({
      testStart: '1', act: String(act), chapter: String(chapter), mapName, questId: a.questId || '', scene: String(a.sceneNumber || 1),
    });
    if (body.targetBranchId) params.set('branchId', body.targetBranchId);
    const url = a.kind === 'campaign'
      ? `${ctx.auth().api}/${r.gameUuid}/game`
      : `${ctx.auth().api}/${r.gameUuid}/game?${params.toString()}`;
    ctx.out.human = `gameUuid: ${r.gameUuid}\nplay: ${url}${playable === false ? '\n(not playable yet: see the warning)' : ''}`;
    return { gameUuid: r.gameUuid, playUrl: url, playable };
  },
};

module.exports = [themes, create, list, show, npcList, enemyList, itemList, del, validate, play, publish, unpublish];
