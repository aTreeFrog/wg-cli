'use strict';

const fs = require('fs');
const path = require('path');
const { CliError, EXIT, usage } = require('../exit');
const { GLOBAL_FLAGS } = require('../args');
const { CLI_VERSION } = require('../util');
const BILLING = require('../snapshots/billing.json');
const { SNAP, entitySchema, opSchema, describeFields, closest } = require('../schema');
const { topic, TOPICS } = require('../explain');
const { EPIC_PAGES } = require('../epic');

function flagRow(f) {
  return {
    name: f.name, type: f.type, default: f.default === undefined ? null : f.default,
    ...(f.choices ? { choices: f.choices } : {}), ...(f.summary ? { summary: f.summary } : {}),
  };
}

function describe(c) {
  return {
    name: c.name,
    ...(c.aliases ? { aliases: c.aliases } : {}),
    summary: c.summary,
    cost: c.cost || 'free',
    scope: c.scope || null,
    args: (c.args || []).map((a) => ({ name: a.name, required: !!a.required })),
    flags: (c.flags || []).map(flagRow),
    examples: c.examples || [],
  };
}

function helpText(c) {
  const lines = [`wg ${c.name}${(c.args || []).map((a) => (a.required ? ` <${a.name}>` : ` [${a.name}]`)).join('')}`, `  ${c.summary}`, `  cost: ${c.cost === 'writing' ? `next to nothing (${BILLING.writing})` : c.cost || 'free'}${c.scope ? ` · token scope: ${c.scope}` : ''}`];
  for (const f of c.flags || []) lines.push(`  --${f.name}${f.type === 'boolean' ? '' : ` <${f.type}>`}${f.summary ? `  ${f.summary}` : ''}${f.default !== undefined ? ` (default ${f.default})` : ''}`);
  for (const e of c.examples || []) lines.push(`  e.g. ${e}`);
  return lines.join('\n');
}

const GROUPS = [
  ['Account (free)', ['login', 'whoami', 'credits', 'budget', 'usage', 'estimate', 'logout']],
  ['Campaign', ['themes', 'create', 'list', 'show', 'npc list', 'enemy list', 'item list', 'validate', 'play', 'publish', 'unpublish', 'delete']],
  ['Story flow (free, exact facts)', ['flow', 'plan', 'check']],
  ['AI story review (paid)', ['review']],
  ['Author', ['apply', 'chapter add', 'quest add', 'scene add', 'branch add', 'section add', 'npc add', 'enemy add', 'item add', 'lore add', 'get', 'set', 'revert', 'history']],
  ['A world that remembers, its counters', ['echoes', 'shop list', 'shop show', 'shop put', 'shop remove']],
  ['Media (paid)', ['art', 'image scene', 'image regen', 'image versions', 'image use', 'portrait', 'portrait pool', 'cover', 'map', 'video', 'world', 'music', 'music library', 'music list', 'music use', 'scroller', 'sfx', 'sfx library', 'cutout', 'fightpics', 'npc stats']],
  ['Places, maps and things to find', ['discover', 'places pick', 'places remove', 'backdrops paint', 'backdrops restore', 'chaptermap paint', 'locations generate', 'backfill']],
  ['Choices that act at once', ['choice put', 'choice show', 'choice remove']],
  ['A room to stay a while in', ['stay show', 'stay remove']],
  ...(require('../games').gamesOpen() ? [['A battle of your own', ['game', 'game start', 'game new', 'game check', 'game try', 'game put', 'game play', 'game kinds', 'game list', 'game show', 'game remove']], ['Its own pictures (paid)', ['game paint', 'look', 'look show', 'look go', 'look again', 'look list', 'look keep', 'look remove']]] : []),
  ['Gameplay moments', ['moment generate', 'moment show', 'moment tune', 'moment remove', 'monitor add', 'monitor event', 'monitor video', 'monitor list', 'monitor remove']],
  ['Cinematics of new worlds', ['cinematics plan', 'cinematics generate', 'arena generate', 'arena show', 'enemy animate', 'enemy clips', 'storyboard generate', 'storyboard show']],
  ['A movie at the start of a scene', ['movie show', 'movie pictures', 'movie make', 'movie keep', 'movie place', 'movie remove', 'movie use']],
  ['Jobs', ['jobs list', 'jobs status', 'jobs watch', 'jobs cancel', 'jobs retry', 'jobs resume']],
  ['AI builds (paid)', ['build scene', 'build quest', 'build chapter']],
  ['The site\'s own videos (/media; admins only, free)', ['site videos', 'site videos add', 'site videos edit', 'site videos hide', 'site videos show', 'site videos top', 'site videos remove']],
  ['Self-describing', ['help', 'schema', 'explain', 'init-agent', 'version']],
];

const help = {
  name: 'help',
  summary: 'Every command, flag and exit code (wg help --json for machines; wg help <command> for one)',
  cost: 'free',
  scope: null,
  args: [{ name: 'command', required: false }],
  examples: ['wg help --json', 'wg help apply'],
  async run(ctx) {
    const { registry } = require('../cli');
    const cmds = registry();
    if (ctx.args.length) {
      const name = ctx.args.join(' ');
      const c = cmds.find((x) => x.name === name || (x.aliases || []).includes(name));
      if (c) { ctx.out.human = helpText(c); return describe(c); }
      const group = cmds.filter((x) => x.name.startsWith(`${name} `));
      if (group.length) { ctx.out.human = group.map(helpText).join('\n\n'); return { commands: group.map(describe) }; }
      throw new CliError(EXIT.USAGE, 'UNKNOWN_COMMAND', `No command "${name}"`, { data: { didYouMean: closest(name, cmds.map((x) => x.name)) } });
    }
    ctx.out.human = [
      `wg ${CLI_VERSION} — agent-first CLI for the Wizards & Goblins world builder`,
      `JSON envelope on stdout when piped or with --json; logs on stderr. Writing costs next to nothing: ${BILLING.writing}. Pictures, sounds, music and movies cost credits: your human says at wg login how many it may use.`,
      ...GROUPS.map(([g, names]) => `\n${g}\n${names.map((n) => {
        const c = cmds.find((x) => x.name === n);
        return c ? `  ${n.padEnd(16)} ${c.summary}` : null;
      }).filter(Boolean).join('\n')}`),
      '\nwg explain epic (what makes a quest a great one) | story | workflow | loop | content | style | billing | music | moments | deeds | choices | stay | opening | echoes | shops | rooms | addresses | exit-codes' + (require('../games').gamesOpen() ? ' | games | battle | looks' : ''),
    ].join('\n');
    return {
      wg: CLI_VERSION,
      usage: 'wg <command> [args] [flags]  (JSON envelope on stdout when piped or with --json)',
      envelope: ['wg', 'cmd', 'ok', 'exit', 'exitName', 'data', 'cost', 'aiReview', 'diagnostics', 'next', 'requestId'],
      globalFlags: GLOBAL_FLAGS.map(flagRow),
      groups: GROUPS.map(([g, names]) => ({ group: g, commands: names })),
      commands: cmds.map(describe),
      exitCodes: EXIT,
      explain: TOPICS,
    };
  },
};

const schema = {
  name: 'schema',
  summary: 'JSON Schema of an entity (branch, section, npc …) or an author op (branch.update …), generated from the server\'s own schemas',
  cost: 'free',
  scope: null,
  args: [{ name: 'entity-or-op', required: false }],
  flags: [{ name: 'fields', type: 'boolean', summary: 'a flat field list instead of the full JSON Schema' }],
  examples: ['wg schema', 'wg schema section', 'wg schema branch.update', 'wg schema npc --fields'],
  async run(ctx) {
    const [name] = ctx.args;
    if (!name) {
      ctx.out.human = `entities: ${Object.keys(SNAP.entities).join(', ')}\nops: ${SNAP.opNames.join(', ')}\nwg schema <name> [--fields]`;
      return { entities: Object.keys(SNAP.entities), ops: SNAP.opNames, enums: SNAP.enums, limits: SNAP.limits, generatedFrom: SNAP.generatedFrom };
    }
    const isOp = !!opSchema(name);
    const s = isOp ? opSchema(name) : entitySchema(name);
    if (!s) {
      throw usage(`No schema "${name}"`, { data: { didYouMean: closest(name, [...Object.keys(SNAP.entities), ...SNAP.opNames]), entities: Object.keys(SNAP.entities), ops: SNAP.opNames } });
    }
    const out = { name, kind: isOp ? 'op' : 'entity', generatedFrom: SNAP.generatedFrom[0] };
    if (ctx.flags.fields) {
      out.fields = describeFields(isOp ? (s.properties && s.properties.data) || s : s);
      ctx.out.human = out.fields.map((f) => `${f.field}${f.required ? '*' : ''}: ${f.type}${f.maxLength ? ` (≤${f.maxLength})` : ''}`).join('\n');
    } else {
      out.schema = s;
    }
    return out;
  },
};

const explain = {
  name: 'explain',
  summary: 'What an agent must know: epic (the whole recipe for a great quest; pages: wg explain epic tools|fights|traps|prove), story (how stories are played, paced and written with the human), workflow, loop, content, style (the art contract), billing, music, moments, deeds (kind-or-cruel moments), choices (a choice that acts the moment the player taps), stay (a room where the players have time: things to do, no push), opening (a scene that opens with a movie and a choice), echoes ("if they did X, then Y here"), shops (counters), rooms (open rooms, an evening with somebody, gear that is taken), addresses, exit-codes, limits',
  cost: 'free',
  scope: null,
  args: [{ name: 'topic', required: true }, { name: 'page', required: false }],
  examples: ['wg explain epic', 'wg explain epic tools', 'wg explain story', 'wg explain workflow', 'wg explain style', 'wg explain billing', 'wg explain content'],
  async run(ctx) {
    const [name, page] = ctx.args;
    if (page && name !== 'epic' && !(name === 'games' && ['battle', 'looks'].includes(page) && topic(name, page))) throw usage(`wg explain ${name} has no pages`, { next: [`wg explain ${name}`] });
    const t = topic(name, page);
    if (!t && name === 'epic') throw usage(`wg explain epic has no page "${page}" (${EPIC_PAGES.join(', ')})`, { data: { pages: EPIC_PAGES }, next: ['wg explain epic'] });
    if (!t) throw usage(`No topic "${name}" (${TOPICS.join(', ')})`, { data: { topics: TOPICS } });
    // story / workflow are markdown guides: print them as they are on a terminal
    if (typeof t.guide === 'string') ctx.out.human = t.guide;
    for (const n of t.nextPages || []) ctx.out.next(n);
    return { topic: name, ...t };
  },
};

const TEMPLATE_DIR = path.join(__dirname, '..', '..', 'templates');
const AGENT_FILES = ['AGENTS.md', 'SKILL.md', 'llms.txt'];

/** The lines about battles of one's own are there once wg has the commands for them (games.js, THE SWITCH). */
const agentText = (text) => (require('../games').gamesOpen()
  ? text.replace(/<!-- \/?wg:games -->\n/g, '')
  : text.replace(/<!-- wg:games -->\n[\s\S]*?<!-- \/wg:games -->\n\n?/g, ''));

const initAgent = {
  name: 'init-agent',
  summary: 'Write AGENTS.md, SKILL.md and llms.txt (how to drive wg) into the current folder',
  cost: 'free',
  scope: null,
  flags: [
    { name: 'force', type: 'boolean', summary: 'overwrite existing files' },
    { name: 'dir', type: 'string', summary: 'target folder (default: current folder)' },
  ],
  examples: ['wg init-agent', 'wg init-agent --dir my-campaign --campaign ember-vale'],
  async run(ctx) {
    const dir = path.resolve(ctx.cwd, ctx.flags.dir || '.');
    fs.mkdirSync(dir, { recursive: true });
    const vars = {
      '{{version}}': CLI_VERSION,
      '{{campaign}}': ctx.defaultCampaign || '<camp>',
      '{{cli}}': `node ${path.resolve(__dirname, '..', '..', 'bin', 'wg.js').replace(/\\/g, '/')}`,
    };
    const written = [];
    const skipped = [];
    for (const f of AGENT_FILES) {
      const target = path.join(dir, f);
      if (fs.existsSync(target) && !ctx.flags.force) { skipped.push(target); continue; }
      // LF everywhere (a Windows checkout may have CRLF templates; SKILL.md front matter must stay parseable)
      let text = agentText(fs.readFileSync(path.join(TEMPLATE_DIR, f), 'utf8').replace(/\r\n/g, '\n'));
      for (const [k, v] of Object.entries(vars)) text = text.split(k).join(v);
      fs.writeFileSync(target, text);
      written.push(target);
    }
    if (skipped.length) ctx.out.diag('warn', 'EXISTS', `Kept ${skipped.length} existing file(s); use --force to overwrite.`);
    ctx.out.next('wg explain loop');
    return { dir, written, skipped };
  },
};

const version = {
  name: 'version',
  summary: 'CLI version, API base and where credentials live',
  cost: 'free',
  scope: null,
  examples: ['wg version'],
  async run(ctx) {
    const a = ctx.auth();
    return {
      wg: CLI_VERSION, node: process.versions.node, api: a.api, apiSource: a.apiSource, profile: a.profileName,
      loggedIn: !!a.token, tokenSource: a.tokenSource, credentials: a.credentialsFile,
      // a token exists but may not be sent to this API (other origin / plain http)
      ...(a.tokenError ? { tokenRefused: { code: a.tokenError.code, message: a.tokenError.message } } : {}),
    };
  },
};

module.exports = [help, schema, explain, initAgent, version];
module.exports.describe = describe;
module.exports.helpText = helpText;
