'use strict';

const { CliError, EXIT, usage } = require('./exit');
const { parseAddress, formatAddress } = require('./address');

/**
 * Author ops (POST /api/world-builder/author/apply) addressed with CLI
 * addresses. An op may carry `address` instead of (or as well as) `target`:
 *   { "op": "branch.update", "address": "branch:my-camp/act1_ch1/Main-1/1#0", "data": { ... } }
 * Create ops take the PARENT (or the position to create at):
 *   scene.insert  quest:…  (append; target.afterScene to place it)  or scene:…/<n> (becomes scene n)
 *   branch.add    scene:…  (append)  or branch:…#<b> (inserted at b)
 *   section.add   branch:… (append)  or section:…/<s> (inserted at s)
 *   lore.add      section:…
 *   quest.upsert  chapter:… (new quest, next free id) or quest:…/<questId>
 *   shop.put       chapter:… (one counter, by the id in its data; wg shop put)
 *   shop.remove    chapter:… with target { id } (wg shop remove)
 *   monitor.add    branch:… (append one monitor; wg monitor event)
 *   monitor.remove branch:… with target { monitorIndex, questionTitle? } (wg monitor list)
 */
const OP_ADDRESS_KINDS = Object.freeze({
  'campaign.update': ['campaign'],
  'campaign.seed': ['campaign'],
  'chapter.upsert': ['chapter'],
  'shop.put': ['chapter'],
  'shop.remove': ['chapter'],
  'quest.upsert': ['quest', 'chapter'],
  'scene.insert': ['quest', 'scene'],
  'branch.add': ['scene', 'branch'],
  'branch.update': ['branch'],
  'branch.delete': ['branch'],
  'section.add': ['branch', 'section'],
  'section.update': ['section'],
  'section.delete': ['section'],
  'lore.add': ['section'],
  'npc.upsert': ['npc'],
  'enemy.upsert': ['enemy'],
  'location.upsert': ['location'],
  'poi.upsert': ['poi'],
  'item.upsert': ['item'],
  'moment.update': ['branch'],
  'moment.remove': ['branch'],
  'monitor.add': ['branch'],
  'monitor.remove': ['branch'],
});

const OP_NAMES = Object.freeze(Object.keys(OP_ADDRESS_KINDS));

/** Which data schema (src/snapshots/schemas.json entities) an op's data follows. */
const OP_DATA_ENTITY = Object.freeze({
  'campaign.update': 'campaign',
  'campaign.seed': 'seed',
  'chapter.upsert': 'chapter',
  'shop.put': 'shop',
  'quest.upsert': 'quest',
  'scene.insert': 'scene',
  'branch.add': 'branch',
  'branch.update': 'branch',
  'section.add': 'section',
  'section.update': 'section',
  'lore.add': 'lore',
  'npc.upsert': 'npc',
  'enemy.upsert': 'enemy',
  'location.upsert': 'location',
  'poi.upsert': 'poi',
  'item.upsert': 'item',
  'moment.update': 'momentTuning',
  'monitor.add': 'monitor',
});

/** For `wg set <address>`: the update op for an address kind. */
const SET_OP_FOR_KIND = Object.freeze({
  campaign: 'campaign.update',
  chapter: 'chapter.upsert',
  quest: 'quest.upsert',
  branch: 'branch.update',
  section: 'section.update',
  npc: 'npc.upsert',
  enemy: 'enemy.upsert',
  item: 'item.upsert',
  location: 'location.upsert',
  poi: 'poi.upsert',
});

const sceneRef = (a) => ({ mapName: a.mapName, questId: a.questId, sceneNumber: a.sceneNumber });

/**
 * Server `target` for an op from a parsed address. `chapterOf(a)` resolves a
 * chapter address that only has a custom mapName to { act, chapter }.
 */
async function targetFor(opName, a, { chapterOf } = {}) {
  switch (opName) {
    case 'campaign.update':
    case 'campaign.seed':
      return undefined;
    case 'chapter.upsert':
    case 'shop.put':
    case 'shop.remove': {
      let { act, chapter } = a;
      if (!act || !chapter) {
        if (!chapterOf) throw usage(`Cannot tell the act/chapter of ${formatAddress(a)}; use chapter:<camp>/act<A>/ch<C>`);
        ({ act, chapter } = await chapterOf(a));
      }
      return { act, chapter, ...(a.mapName ? { mapName: a.mapName } : {}) };
    }
    case 'quest.upsert':
      return a.kind === 'quest' ? { mapName: a.mapName, questId: a.questId } : { mapName: a.mapName || (await mapNameOf(a, chapterOf)) };
    case 'scene.insert':
      return a.kind === 'scene'
        ? { mapName: a.mapName, questId: a.questId, afterScene: a.sceneNumber - 1 }
        : { mapName: a.mapName, questId: a.questId };
    case 'branch.add':
      return a.kind === 'branch' ? { ...sceneRef(a), index: a.branchIndex } : sceneRef(a);
    case 'branch.update':
    case 'branch.delete':
      return { ...sceneRef(a), branchIndex: a.branchIndex };
    case 'section.add':
      return a.kind === 'section'
        ? { ...sceneRef(a), branchIndex: a.branchIndex, index: a.sectionIndex }
        : { ...sceneRef(a), branchIndex: a.branchIndex };
    case 'section.update':
    case 'section.delete':
    case 'lore.add':
      return { ...sceneRef(a), branchIndex: a.branchIndex, sectionIndex: a.sectionIndex };
    case 'npc.upsert':
    case 'enemy.upsert':
      return { name: a.name };
    case 'item.upsert':
      return { kind: a.itemKind, name: a.name };
    case 'location.upsert':
      return { mapName: a.mapName, questId: a.questId };
    case 'moment.update':
    case 'moment.remove':
      return { ...sceneRef(a), branchIndex: a.branchIndex, type: 'ambush' };
    case 'monitor.add':
    case 'monitor.remove':
      // monitorIndex (and the questionTitle seen there) come from the op's own target
      return { ...sceneRef(a), branchIndex: a.branchIndex };
    case 'poi.upsert':
      if (a.poiId) throw usage('poi.upsert needs poi:<camp>/<mapName>/<questId>/<Name>');
      return { mapName: a.mapName, questId: a.questId, name: a.name };
    default:
      throw usage(`Unknown op "${opName}"`, { data: { ops: OP_NAMES } });
  }
}

async function mapNameOf(a, chapterOf) {
  if (a.mapName) return a.mapName;
  if (!chapterOf) throw usage(`Cannot tell the mapName of ${formatAddress(a)}`);
  const r = await chapterOf(a);
  return r.mapName;
}

/**
 * Normalise an apply document into { campaign, note, ops } with server targets.
 * Accepts [op...] or { campaign?, note?, ops: [...] }. Every op must belong to
 * the same campaign (one atomic batch per campaign).
 */
async function normaliseBatch(doc, { defaultCampaign, chapterOf } = {}) {
  const raw = Array.isArray(doc) ? { ops: doc } : doc;
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.ops)) {
    throw new CliError(EXIT.USAGE, 'USAGE', 'apply expects a JSON array of ops, or { "campaign": "…", "ops": [ … ] }');
  }
  let campaign = typeof raw.campaign === 'string' && raw.campaign ? raw.campaign : null;
  const fallback = campaign || defaultCampaign || null;
  const ops = [];
  for (let i = 0; i < raw.ops.length; i++) {
    const op = raw.ops[i];
    if (!op || typeof op !== 'object' || Array.isArray(op)) throw usage(`ops[${i}] must be an object`, { where: `ops[${i}]` });
    if (!OP_ADDRESS_KINDS[op.op]) {
      throw new CliError(EXIT.USAGE, 'USAGE', `ops[${i}]: unknown op "${op.op}"`, { data: { ops: OP_NAMES }, where: `ops[${i}].op` });
    }
    const out = { op: op.op };
    if (op.id !== undefined) out.id = op.id;
    let target = op.target && typeof op.target === 'object' ? { ...op.target } : undefined;
    if (op.address !== undefined) {
      const a = parseAddress(String(op.address), { defaultCampaign: fallback, expect: OP_ADDRESS_KINDS[op.op] });
      if (campaign && a.campaign !== campaign) {
        throw usage(`ops[${i}]: address is in campaign "${a.campaign}", the batch is "${campaign}" (one campaign per batch)`, { where: `ops[${i}].address` });
      }
      campaign = a.campaign;
      const fromAddress = await targetFor(op.op, a, { chapterOf });
      target = fromAddress === undefined ? target : { ...fromAddress, ...(target || {}) };
    }
    if (target !== undefined) out.target = target;
    if (op.data !== undefined) out.data = op.data;
    for (const k of Object.keys(op)) {
      if (!['op', 'id', 'target', 'address', 'data'].includes(k)) {
        throw usage(`ops[${i}]: unknown key "${k}" (op, id, address, target, data)`, { where: `ops[${i}].${k}` });
      }
    }
    ops.push(out);
  }
  campaign = campaign || fallback;
  if (!campaign) throw usage('Which campaign? Give addresses with the campaign, "campaign" in the file, or --campaign <name>.');
  return { campaign, note: typeof raw.note === 'string' ? raw.note : undefined, ops };
}

module.exports = { OP_ADDRESS_KINDS, OP_NAMES, OP_DATA_ENTITY, SET_OP_FOR_KIND, targetFor, normaliseBatch };
