'use strict';

const { CliError, EXIT, usage } = require('./exit');
const { parseAddress, formatAddress } = require('./address');

const WB = '/api/world-builder';

/** Parse an address argument (a bare word = campaign name). Its campaign is the world this command spends on (budget.js). */
function addr(ctx, input, expect) {
  const a = parseAddress(String(input), { defaultCampaign: ctx.defaultCampaign, expect });
  ctx.world = a.campaign;
  return a;
}

/** jobs/status of one job, which also says the world it spends on. */
async function jobStatus(ctx, jobId) {
  const s = await ctx.api().get(`${WB}/jobs/status`, { query: { jobId } });
  if (typeof s.campaignName === 'string' && s.campaignName) ctx.world = s.campaignName;
  return s;
}

function notFound(what, a) {
  return new CliError(EXIT.NOT_FOUND, 'NOT_FOUND', `${what} not found: ${formatAddress(a)}`, { data: { address: formatAddress(a) } });
}

/** `request`: http.js request options (a quick read says so: { retries: 0, timeoutMs }). */
async function campaignDoc(ctx, name, request) {
  const r = await ctx.api().get(`${WB}/list-campaigns`, request);
  const c = (r.campaigns || []).find((x) => x.name === name);
  if (!c) throw new CliError(EXIT.NOT_FOUND, 'NOT_FOUND', `Campaign "${name}" not found (or not yours)`, { next: ['wg list'] });
  return c;
}

async function questList(ctx, campaign) {
  return ctx.api().get(`${WB}/list-quests`, { query: { campaignName: campaign } });
}

/** { act, chapter, mapName } of a chapter address (custom mapNames are looked up). */
async function chapterOf(ctx, a) {
  if (a.act && a.chapter && a.mapName) return { act: a.act, chapter: a.chapter, mapName: a.mapName };
  const r = await questList(ctx, a.campaign);
  const meta = (r.chapterMeta || []).find((m) => (a.mapName ? m.mapName === a.mapName : m.act === a.act && m.chapter === a.chapter));
  if (meta) return { act: meta.act, chapter: meta.chapter, mapName: meta.mapName };
  if (a.act && a.chapter) return { act: a.act, chapter: a.chapter, mapName: a.mapName || `act${a.act}_ch${a.chapter}` };
  throw notFound('Chapter', a);
}

async function branchDoc(ctx, a) {
  const r = await ctx.api().get(`${WB}/get-scene-branch`, {
    query: { campaignName: a.campaign, mapName: a.mapName, questId: a.questId, sceneNumber: a.sceneNumber, branchIndex: a.branchIndex },
  });
  return r.branch;
}

async function sceneDoc(ctx, a) {
  const branches = [];
  let sceneId = null;
  for (let b = 0; b < 8; b++) {
    try {
      const br = await branchDoc(ctx, { ...a, branchIndex: b });
      sceneId = br.sceneId || sceneId;
      branches.push(br);
    } catch (e) {
      if (e instanceof CliError && e.exit === EXIT.NOT_FOUND) {
        if (b === 0) throw notFound('Scene', a);
        break;
      }
      throw e;
    }
  }
  return { sceneId, sceneNumber: a.sceneNumber, mapName: a.mapName, questId: a.questId, branches };
}

async function questFlow(ctx, a) {
  return ctx.api().get(`${WB}/get-quest-flow`, { query: { campaignName: a.campaign, questId: a.questId, mapName: a.mapName, ignoreLayout: 'true' } });
}

/**
 * Where a media command points: { imageType, entityId, path?, extraRef?, entityName, imageUrl }.
 * Works for branch, section, npc, enemy, quest (logo), chapter (map), location and poi addresses.
 * `card`: of a quest its upright cover (cardImageUrl, the card of a saved game on the play page), not its wide picture.
 */
async function imageTarget(ctx, a, { card = false } = {}) {
  if (card && a.kind !== 'quest') throw usage(`--card is a quest's upright cover: it takes a quest address, not ${formatAddress(a)}`);
  const api = ctx.api();
  switch (a.kind) {
    case 'branch': {
      const br = await branchDoc(ctx, a);
      return {
        imageType: 'scene-location', entityId: br.sceneId, path: `branch.${a.branchIndex}.locationImageUrl`,
        entityName: br.locationName || br.objectiveTitle || formatAddress(a), imageUrl: br.locationImageUrl || '', branch: br,
      };
    }
    case 'section': {
      const br = await branchDoc(ctx, a);
      const sec = (br.sections || [])[a.sectionIndex];
      if (!sec) throw notFound('Section', a);
      return {
        imageType: 'section', entityId: br.sceneId, path: `branch.${a.branchIndex}.sections.${a.sectionIndex}.sectionImageUrl`,
        entityName: sec.sectionName || formatAddress(a), imageUrl: sec.sectionImageUrl || '', branch: br, section: sec,
      };
    }
    case 'npc': {
      const r = await api.get(`${WB}/get-npc`, { query: { campaignName: a.campaign, name: a.name } });
      return { imageType: 'npc-portrait', entityId: String(r.npc._id), entityName: r.npc.name, imageUrl: r.npc.userImageUrl || r.npc.imageUrl || '' };
    }
    case 'enemy': {
      const r = await api.get(`${WB}/get-enemy`, { query: { campaignName: a.campaign, name: a.name } });
      return { imageType: 'enemy-portrait', entityId: String(r.enemy._id), entityName: r.enemy.name, imageUrl: r.enemy.userImageUrl || r.enemy.imageUrl || '' };
    }
    case 'quest': {
      const ch = await chapterOf(ctx, { campaign: a.campaign, mapName: a.mapName });
      const flow = await api.get(`${WB}/get-chapter-flow`, { query: { campaignName: a.campaign, act: ch.act, chapter: ch.chapter, ignoreLayout: 'true' } });
      if (!flow.chapterId) throw notFound('Chapter', { ...a, kind: 'chapter' });
      const q = (flow.quests || []).find((x) => x.id === a.questId);
      if (!q) throw notFound('Quest', a);
      return {
        imageType: card ? 'quest-card' : 'quest-logo', entityId: String(flow.chapterId), path: a.questId, extraRef: { questId: a.questId, mapName: a.mapName },
        entityName: q.name || a.questId, imageUrl: (card ? q.cardImageUrl : q.imageUrl) || '',
      };
    }
    case 'chapter': {
      const ch = await chapterOf(ctx, a);
      const flow = await api.get(`${WB}/get-chapter-flow`, { query: { campaignName: a.campaign, act: ch.act, chapter: ch.chapter, ignoreLayout: 'true' } });
      if (!flow.chapterId) throw notFound('Chapter', a);
      return { imageType: 'chapter-map', entityId: String(flow.chapterId), entityName: ch.mapName, imageUrl: flow.mapImageUrl || '' };
    }
    case 'location': {
      const flow = await questFlow(ctx, a);
      if (!flow.questLocation) throw notFound('Quest location', a);
      return { imageType: 'quest-location', entityId: String(flow.questLocation._id), entityName: flow.questLocation.name, imageUrl: flow.questLocation.imageUrl || '' };
    }
    case 'poi': {
      const flow = await questFlow(ctx, a.poiId ? { ...a, mapName: undefined } : a);
      const poi = (flow.allPois || []).find((p) => (a.poiId ? p.locationId === a.poiId : p.name === a.name));
      if (!poi) throw notFound('Point of interest', a);
      return { imageType: 'poi', entityId: String(poi._id), entityName: poi.name, imageUrl: poi.imageUrl || '' };
    }
    default:
      throw usage(`${formatAddress(a)} has no image (use branch, section, npc, enemy, quest, chapter, location or poi)`);
  }
}

module.exports = { WB, addr, jobStatus, campaignDoc, questList, chapterOf, branchDoc, sceneDoc, questFlow, imageTarget, notFound };
