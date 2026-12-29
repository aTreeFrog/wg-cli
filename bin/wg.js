#!/usr/bin/env node
'use strict';

const major = Number(String(process.versions.node).split('.')[0]);
if (!(major >= 18)) {
  process.stderr.write(`wg needs Node 18 or newer (this is ${process.versions.node}).\n`);
  process.exit(2);
}

const argv = process.argv.slice(2);

// `wg --version` / `wg -v`: just the number, like other tools (`wg version` has the details)
if (argv.length === 1 && ['--version', '-v', '-V'].includes(argv[0])) {
  process.stdout.write(`${require('../package.json').version}\n`);
  process.exit(0);
}

const { run } = require('../src/cli');

run(argv).then(
  ({ exit }) => { process.stdout.write('', () => process.exit(exit)); },
  (err) => {
    process.stderr.write(`[wg] internal error: ${(err && err.stack) || err}\n`);
    process.exit(4);
  },
);
