'use strict';

/**
 * The programmatic side of the wg CLI: what `require('@wizardsandgoblins/wg-cli')` gives.
 *
 * It lets another Node program run a wg command through `run()`, the same function `bin/wg.js` calls, so sign-in, the token's origin
 * binding, quotes, spending caps, the idempotency ledger and job watching are this package's own
 * code. `run()` never throws: every outcome is the JSON envelope the CLI prints.
 *
 * Only what is listed here is the package's surface (package.json "exports"); everything else
 * under src/ may change between versions.
 */

const cli = require('./cli');
const args = require('./args');

module.exports = {
  /** This CLI's version (package.json). */
  CLI_VERSION: require('./util').CLI_VERSION,
  /** run(argv, { env, cwd, stdout, stderr, stdin, signal }) -> Promise<{ exit, envelope }> */
  run: cli.run,
  /** findCommand(words) -> { cmd, used } | null */
  findCommand: cli.findCommand,
  /** registry() -> every command with its args, flags, cost ('free' | 'charged') and scope */
  registry: cli.registry,
  commandWords: args.commandWords,
  parseArgs: args.parseArgs,
  GLOBAL_FLAGS: args.GLOBAL_FLAGS,
  /** The CLI's snapshot of the server's author schemas, enums and limits. */
  SNAP: require('./schema').SNAP,
  /** The author op names (wg apply). */
  OP_NAMES: require('./ops').OP_NAMES,
  /** The story craft rules and spec (wg explain story). */
  STORY: require('./snapshots/author/storyCraft'),
  /** wg explain topics. */
  TOPICS: require('./explain').TOPICS,
};
