'use strict';

const fs = require('fs');
const { Envelope } = require('./envelope');
const { EXIT, CliError } = require('./exit');
const { commandWords, parseArgs, GLOBAL_FLAGS } = require('./args');
const { resolveAuth } = require('./config');
const { Api } = require('./http');
const { renderHuman } = require('./human');
const { shellJoin } = require('./util');
const { closest } = require('./schema');
const { MONEY_CODES, answered, leftOf, afterRefusal } = require('./budget');

let REGISTRY = null;
function registry() {
  if (!REGISTRY) REGISTRY = require('./commands').COMMANDS;
  return REGISTRY;
}

function findCommand(words) {
  const cmds = registry();
  for (let n = Math.min(3, words.length); n >= 1; n--) {
    const name = words.slice(0, n).join(' ');
    const c = cmds.find((x) => x.name === name || (x.aliases || []).includes(name));
    if (c) return { cmd: c, used: n };
  }
  return null;
}

/**
 * A NOT_FOUND for a scene, branch or section address: say how they are numbered (scenes from 1, branches and
 * sections from 0) and point at the quest's flow, which lists every one with its address.
 */
function numberingHint(out, argv, env) {
  const { parseAddress } = require('./address');
  const camp = (() => { const i = argv.indexOf('--campaign'); return i >= 0 ? argv[i + 1] : env.WG_CAMPAIGN; })();
  for (const tok of argv) {
    if (typeof tok !== 'string' || tok.startsWith('-') || !/[/#]/.test(tok)) continue;
    let a;
    try { a = parseAddress(tok, { defaultCampaign: camp || undefined }); } catch { continue; }
    if (!['scene', 'branch', 'section'].includes(a.kind) || !a.questId) continue;
    out.diag('info', 'ADDRESS_NUMBERING', 'Scenes count from 1, but branches (#b) and sections (/s) count from 0: section:<camp>/act1_ch1/Main-1/1#0/2 is the THIRD section of the first branch of scene 1. wg flow lists every one with its address.');
    out.next(`wg flow quest:${a.campaign}/${a.mapName}/${a.questId}`);
    return;
  }
}

/** Something was paid for: the answer says what is left of what may be used (read again: others spend too). */
async function sayWhatIsLeft(ctx) {
  const cost = ctx && ctx.out.e.cost;
  if (!cost || !(cost.charged > 0)) return;
  try {
    if (!ctx.money || (ctx.money.here && !ctx.money.after)) await require('./paid').accountState(ctx, { after: true });
  } catch { return; } // the work is done and paid for: a number less is no reason to fail
  const m = ctx.money;
  if (answered(m)) ctx.out.cost({ ...leftOf(m), ...(m.balance === null ? {} : { balanceAfter: m.balance }) });
}

function redactArgv(argv) {
  return argv.map((a) => (/^wg_[A-Za-z0-9_-]{20,}$/.test(String(a)) ? 'wg_***' : a));
}

/**
 * Run one wg command. Never throws: every outcome is an envelope.
 * @param {string[]} argv
 * @param {{ env?, cwd?, stdout?, stderr?, stdin?, signal? }} [io]  signal: the caller cancelled; see Api
 * @returns {Promise<{ exit: number, envelope: object }>}
 */
async function run(argv, io = {}) {
  const env = io.env || process.env;
  const cwd = io.cwd || process.cwd();
  const stdout = io.stdout || process.stdout;
  const stderr = io.stderr || process.stderr;

  const words = commandWords(argv);
  const found = words.length ? findCommand(words) : findCommand(['help']);
  const cmdName = found ? found.cmd.name : words.join(' ');
  const out = new Envelope(cmdName || 'help');
  let jsonMode = !stdout.isTTY || env.WG_OUTPUT === 'json';
  let exit = EXIT.OK;
  let quiet = false;
  let verbose = false;

  let ctx = null;

  const log = (msg) => { if (!quiet) stderr.write(`[wg] ${msg}\n`); };

  try {
    if (!found) {
      const all = registry().map((c) => c.name);
      const near = closest(words.join(' '), all);
      const firstNear = closest(words[0] || '', [...new Set(all.map((n) => n.split(' ')[0]))]);
      throw new CliError(EXIT.USAGE, 'UNKNOWN_COMMAND', `Unknown command "${words.join(' ')}"`, {
        data: { didYouMean: near.length ? near : firstNear },
        next: [near.length ? `wg help ${near[0]}` : 'wg help'],
      });
    }
    const { cmd, used } = found;
    const { flags, args } = parseArgs(argv, cmd.flags || [], used);
    if (flags.json) jsonMode = true;
    quiet = !!flags.quiet;
    verbose = !!flags.verbose;

    if (flags.help) {
      const { describe } = require('./commands/meta');
      out.e.cmd = 'help';
      out.e.data = describe(cmd);
      out.human = require('./commands/meta').helpText(cmd);
    } else {
      for (const [i, a] of (cmd.args || []).entries()) {
        if (a.required && (args[i] === undefined || args[i] === '')) {
          throw new CliError(EXIT.USAGE, 'USAGE', `wg ${cmd.name}: missing <${a.name}>`, { next: [`wg help ${cmd.name}`] });
        }
      }
      let authCache = null;
      let apiCache = null;
      ctx = {
        argv,
        cmd,
        flags,
        args,
        env,
        cwd,
        out,
        log,
        verbose,
        quiet,
        json: jsonMode,
        isTTY: !!stdout.isTTY,
        stderr,
        exit: EXIT.OK,
        world: null, //  the campaign this command is about (resolve.js addr, jobStatus)
        money: null, //  what may be used on it (paid.js accountState, budget.js moneyOf)
        defaultCampaign: flags.campaign || env.WG_CAMPAIGN || undefined,
        auth() {
          if (!authCache) authCache = resolveAuth({ flags, env });
          return authCache;
        },
        api() {
          if (!apiCache) {
            const a = ctx.auth();
            apiCache = new Api({
              api: a.api, token: a.token, tokenOrigin: a.tokenOrigin, tokenError: a.tokenError,
              requestId: out.requestId, log: verbose ? log : () => {}, env, signal: io.signal || null,
            });
          }
          return apiCache;
        },
        readInput(spec) {
          if (spec === '-') return io.stdin !== undefined ? String(io.stdin) : fs.readFileSync(0, 'utf8');
          return fs.readFileSync(require('path').resolve(cwd, spec), 'utf8');
        },
        /** This command line again, plus `extraArgs`, without the `drop` flags (e.g. ['no-wait', 'new']). */
        rerun(extraArgs = [], { drop = [] } = {}) {
          const dropped = (a) => drop.some((f) => a === `--${f}` || a.startsWith(`--${f}=`));
          return `wg ${shellJoin(redactArgv([...argv.map(String).filter((a) => !dropped(a)), ...extraArgs]))}`;
        },
      };
      const data = await cmd.run(ctx);
      if (data !== undefined) out.e.data = data;
      exit = ctx.exit;
    }
  } catch (e) {
    if (e instanceof CliError) {
      if (ctx && MONEY_CODES.includes(e.code)) await afterRefusal(ctx, e);
      exit = e.exit;
      out.diag('error', e.code, e.message, e.extra && e.extra.where);
      const main = out.e.diagnostics[out.e.diagnostics.length - 1];
      if (e.extra && e.extra.data) out.e.data = { ...(out.e.data || {}), ...e.extra.data };
      for (const d of (e.extra && e.extra.diagnostics) || []) {
        // the same error again (a one-op batch): keep one, with its place
        if (main.code === d.code && main.message === d.message) { if (!main.where && d.where) main.where = d.where; continue; }
        out.diag(d.level || 'error', d.code, d.message, d.where);
      }
      for (const n of (e.extra && e.extra.next) || []) out.next(n);
      if (e.code === 'NOT_FOUND') numberingHint(out, argv, env);
    } else {
      exit = EXIT.SERVER;
      out.diag('error', 'INTERNAL', `${(e && e.message) || e}${verbose && e && e.stack ? `\n${e.stack}` : ''}`);
    }
  }
  await sayWhatIsLeft(ctx);
  const envelope = out.finish(exit);
  stdout.write(jsonMode ? `${JSON.stringify(envelope)}\n` : renderHuman(envelope, out.human));
  return { exit, envelope };
}

module.exports = { run, findCommand, registry, GLOBAL_FLAGS };
