'use strict';

/** Every command, in help order. Each: { name, aliases?, summary, cost, scope, args, flags, examples, run(ctx) }. */
const COMMANDS = [
  ...require('./account'),
  ...require('./budget'),
  ...require('./campaign'),
  ...require('./author'),
  ...require('./memory'),
  ...require('./choice'),
  ...require('./stay'),
  ...require('./game'),
  ...require('./look'),
  ...require('./story'),
  ...require('./check'),
  ...require('./storyReview'),
  ...require('./npcStats'),
  ...require('./media'),
  ...require('./art'),
  ...require('./moment'),
  ...require('./monitor'),
  ...require('./cinematics'),
  ...require('./movie'),
  ...require('./movieUse'),
  ...require('./fightPictures'),
  ...require('./stage'),
  ...require('./discover'),
  ...require('./jobs'),
  ...require('./siteVideos'),
  ...require('./meta'),
];

const seen = new Set();
for (const c of COMMANDS) {
  for (const n of [c.name, ...(c.aliases || [])]) {
    if (seen.has(n)) throw new Error(`duplicate command name: ${n}`);
    seen.add(n);
  }
}

module.exports = { COMMANDS };
