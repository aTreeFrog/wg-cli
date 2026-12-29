'use strict';

const { CliError, EXIT } = require('./exit');

/**
 * Stable, human-readable addresses. The campaign name always comes first.
 *
 *   campaign:<camp>
 *   chapter:<camp>/<mapName>                 (or chapter:<camp>/act<A>/ch<C>)
 *   quest:<camp>/<mapName>/<questId>         e.g. quest:my-camp/act1_ch1/Main-1
 *   scene:<camp>/<mapName>/<questId>/<n>     scene numbers start at 1
 *   branch:<camp>/<mapName>/<questId>/<n>#<b>        branch index from 0
 *   section:<camp>/<mapName>/<questId>/<n>#<b>/<s>   section index from 0
 *   npc:<camp>/<Name>   enemy:<camp>/<Name>   item:<camp>/<equipment|attack>/<Name>
 *   location:<camp>/<mapName>/<questId>      poi:<camp>/<mapName>/<questId>/<Name>
 *
 * With --campaign (or $WG_CAMPAIGN) the campaign can be left out:
 *   branch:act1_ch1/Main-1/1#0
 * A bare word where an address is expected is a campaign name.
 */
const KINDS = ['campaign', 'chapter', 'quest', 'scene', 'branch', 'section', 'npc', 'enemy', 'item', 'location', 'poi'];

// path segments after the campaign
const SEGMENTS = { campaign: 0, chapter: 1, quest: 2, scene: 3, branch: 4, section: 5, npc: 1, enemy: 1, item: 2, location: 2, poi: 3 };

function badAddress(input, why) {
  return new CliError(EXIT.USAGE, 'BAD_ADDRESS', `Bad address "${input}": ${why}`, {
    data: {
      address: input,
      forms: [
        'campaign:<camp>', 'chapter:<camp>/<mapName>', 'quest:<camp>/<mapName>/<questId>',
        'scene:<camp>/<mapName>/<questId>/<n>', 'branch:<camp>/<mapName>/<questId>/<n>#<b>',
        'section:<camp>/<mapName>/<questId>/<n>#<b>/<s>', 'npc:<camp>/<Name>', 'enemy:<camp>/<Name>',
        'item:<camp>/<equipment|attack>/<Name>', 'location:<camp>/<mapName>/<questId>', 'poi:<camp>/<mapName>/<questId>/<Name>',
      ],
    },
  });
}

function intPart(input, value, label, min) {
  if (!/^\d{1,3}$/.test(value)) throw badAddress(input, `${label} must be a number`);
  const n = Number(value);
  if (n < min) throw badAddress(input, `${label} starts at ${min}`);
  return n;
}

/**
 * Parse an address.
 * @param {string} input
 * @param {{ defaultCampaign?: string, expect?: string[] }} [o]
 * @returns {{ kind, campaign, mapName?, act?, chapter?, questId?, sceneNumber?, branchIndex?, sectionIndex?, name?, itemKind?, poiId? }}
 */
function parseAddress(input, { defaultCampaign, expect } = {}) {
  if (typeof input !== 'string' || !input.trim()) throw badAddress(String(input), 'empty');
  const s = input.trim();
  const colon = s.indexOf(':');
  let kind; let rest;
  if (colon < 0) {
    kind = 'campaign'; rest = s;
  } else {
    kind = s.slice(0, colon);
    rest = s.slice(colon + 1);
  }
  if (!KINDS.includes(kind)) throw badAddress(s, `unknown kind "${kind}" (${KINDS.join(', ')})`);
  if (expect && !expect.includes(kind)) {
    throw badAddress(s, `expected ${expect.map((k) => `${k}:…`).join(' or ')}`);
  }

  // branch/section: "#b" (or "/b" as a last resort)
  let hashTail = null;
  if (kind === 'branch' || kind === 'section') {
    const h = rest.indexOf('#');
    if (h >= 0) { hashTail = rest.slice(h + 1); rest = rest.slice(0, h); }
  }
  let parts = rest.split('/').filter((p) => p !== '');
  if (hashTail !== null) parts = [...parts, ...hashTail.split('/').filter((p) => p !== '')];

  // chapter:act1/ch2 form
  let chapterActForm = false;
  const want = SEGMENTS[kind];
  if (kind === 'chapter') {
    const n = parts.length;
    if (n >= 2 && /^act\d+$/i.test(parts[n - 2]) && /^ch\d+$/i.test(parts[n - 1])) chapterActForm = true;
  }
  const needed = chapterActForm ? 2 : want;
  // poi:<camp>/<locationId> (the server's id form) is accepted for reads
  const poiIdForm = kind === 'poi' && (parts.length === 2 || (parts.length === 1 && defaultCampaign));

  let campaign;
  if (kind === 'campaign') {
    if (parts.length !== 1) throw badAddress(s, 'campaign:<name>');
    campaign = parts[0];
  } else if (poiIdForm) {
    campaign = parts.length === 2 ? parts[0] : defaultCampaign;
    parts = parts.length === 2 ? parts.slice(1) : parts;
  } else if (parts.length === needed + 1) {
    campaign = parts[0];
    parts = parts.slice(1);
  } else if (parts.length === needed && defaultCampaign) {
    campaign = defaultCampaign;
  } else {
    throw badAddress(s, `${kind} addresses have ${needed + 1} parts after "${kind}:" (campaign first)${defaultCampaign ? '' : ', or set --campaign'}`);
  }
  if (!campaign) throw badAddress(s, 'missing campaign');

  const a = { kind, campaign };
  switch (kind) {
    case 'campaign':
      break;
    case 'chapter':
      if (chapterActForm) {
        a.act = Number(parts[0].slice(3));
        a.chapter = Number(parts[1].slice(2));
      } else {
        a.mapName = parts[0];
        const m = /^act(\d+)_ch(\d+)$/i.exec(a.mapName);
        if (m) { a.act = Number(m[1]); a.chapter = Number(m[2]); }
      }
      break;
    case 'quest':
    case 'location':
      [a.mapName, a.questId] = parts;
      break;
    case 'scene':
      [a.mapName, a.questId] = parts;
      a.sceneNumber = intPart(s, parts[2], 'scene number', 1);
      break;
    case 'branch':
      [a.mapName, a.questId] = parts;
      a.sceneNumber = intPart(s, parts[2], 'scene number', 1);
      a.branchIndex = intPart(s, parts[3], 'branch index', 0);
      break;
    case 'section':
      [a.mapName, a.questId] = parts;
      a.sceneNumber = intPart(s, parts[2], 'scene number', 1);
      a.branchIndex = intPart(s, parts[3], 'branch index', 0);
      a.sectionIndex = intPart(s, parts[4], 'section index', 0);
      break;
    case 'npc':
    case 'enemy':
      a.name = decodeURIComponent(parts[0]);
      break;
    case 'item':
      if (!['equipment', 'attack'].includes(parts[0])) throw badAddress(s, 'item kind is equipment or attack');
      a.itemKind = parts[0];
      a.name = decodeURIComponent(parts[1]);
      break;
    case 'poi':
      if (poiIdForm) a.poiId = parts[0];
      else { [a.mapName, a.questId] = parts; a.name = decodeURIComponent(parts[2]); }
      break;
    default:
      break;
  }
  return a;
}

const enc = (v) => String(v).replace(/[/#%]/g, (c) => encodeURIComponent(c));

/** Canonical string for a parsed address. */
function formatAddress(a) {
  const c = a.campaign;
  switch (a.kind) {
    case 'campaign': return `campaign:${c}`;
    case 'chapter': return a.mapName ? `chapter:${c}/${a.mapName}` : `chapter:${c}/act${a.act}/ch${a.chapter}`;
    case 'quest': return `quest:${c}/${a.mapName}/${a.questId}`;
    case 'location': return `location:${c}/${a.mapName}/${a.questId}`;
    case 'scene': return `scene:${c}/${a.mapName}/${a.questId}/${a.sceneNumber}`;
    case 'branch': return `branch:${c}/${a.mapName}/${a.questId}/${a.sceneNumber}#${a.branchIndex}`;
    case 'section': return `section:${c}/${a.mapName}/${a.questId}/${a.sceneNumber}#${a.branchIndex}/${a.sectionIndex}`;
    case 'npc': return `npc:${c}/${enc(a.name)}`;
    case 'enemy': return `enemy:${c}/${enc(a.name)}`;
    case 'item': return `item:${c}/${a.itemKind}/${enc(a.name)}`;
    case 'poi': return a.poiId ? `poi:${c}/${a.poiId}` : `poi:${c}/${a.mapName}/${a.questId}/${enc(a.name)}`;
    default: return `${a.kind}:${c}`;
  }
}

/**
 * Server addresses (lib/author/ops.js `address`) -> CLI addresses.
 *   campaign | chapter:act1/ch1 | quest:map/q | scene:map/q/n | branch:map/q/n/b |
 *   section:map/q/n/b/s | npc:N | enemy:N | item:kind/N | location:map/q | poi:id | template:cls
 */
function fromServerAddress(addr, campaign) {
  if (typeof addr !== 'string' || !addr) return addr;
  if (addr === 'campaign') return `campaign:${campaign}`;
  const colon = addr.indexOf(':');
  if (colon < 0) return addr;
  const kind = addr.slice(0, colon);
  const rest = addr.slice(colon + 1);
  const p = rest.split('/');
  switch (kind) {
    case 'chapter': return `chapter:${campaign}/${rest}`;
    case 'quest':
    case 'location':
    case 'scene': return `${kind}:${campaign}/${rest}`;
    case 'branch': return p.length === 4 ? `branch:${campaign}/${p[0]}/${p[1]}/${p[2]}#${p[3]}` : `branch:${campaign}/${rest}`;
    case 'section': return p.length === 5 ? `section:${campaign}/${p[0]}/${p[1]}/${p[2]}#${p[3]}/${p[4]}` : `section:${campaign}/${rest}`;
    case 'npc':
    case 'enemy': return `${kind}:${campaign}/${enc(rest)}`;
    case 'item': return p.length >= 2 ? `item:${campaign}/${p[0]}/${enc(p.slice(1).join('/'))}` : addr;
    case 'poi': return `poi:${campaign}/${rest}`;
    case 'template': return `template:${campaign}/${rest}`;
    default: return addr;
  }
}

/** The server address prefix of a CLI address (for filtering revision history). */
function toServerAddress(a) {
  switch (a.kind) {
    case 'campaign': return 'campaign';
    case 'chapter': return a.act ? `chapter:act${a.act}/ch${a.chapter}` : null;
    case 'quest': return `quest:${a.mapName}/${a.questId}`;
    case 'location': return `location:${a.mapName}/${a.questId}`;
    case 'scene': return `scene:${a.mapName}/${a.questId}/${a.sceneNumber}`;
    case 'branch': return `branch:${a.mapName}/${a.questId}/${a.sceneNumber}/${a.branchIndex}`;
    case 'section': return `section:${a.mapName}/${a.questId}/${a.sceneNumber}/${a.branchIndex}/${a.sectionIndex}`;
    case 'npc': return `npc:${a.name}`;
    case 'enemy': return `enemy:${a.name}`;
    case 'item': return `item:${a.itemKind}/${a.name}`;
    case 'poi': return a.poiId ? `poi:${a.poiId}` : null;
    default: return null;
  }
}

/** Rewrite every `address` field (and `where`) in a server result to CLI addresses. */
function mapAddresses(value, campaign) {
  if (Array.isArray(value)) return value.map((v) => mapAddresses(v, campaign));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = (k === 'address' && typeof v === 'string') ? fromServerAddress(v, campaign) : mapAddresses(v, campaign);
    }
    return out;
  }
  return value;
}

module.exports = { KINDS, parseAddress, formatAddress, fromServerAddress, toServerAddress, mapAddresses, badAddress };
