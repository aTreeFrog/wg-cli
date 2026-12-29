'use strict';

/**
 * wg explain epic [tools|fights|traps|prove]: what makes a quest a great one, for everybody who builds a world. The words
 * are in src/epic/*.md (story.md is the first page). Principles and marked examples, never a form that makes all worlds
 * alike; how pictures LOOK may be said, never what must be in them. The one whole scene it talks
 * about: exampleEpic.js. What of it can be counted: commands/check.js. The short of it stands in the skill files.
 */

const fs = require('fs');
const path = require('path');

const EPIC_PAGES = Object.freeze(['tools', 'fights', 'traps', 'prove']);

function epicTopic(page) {
  const name = page || 'story';
  if (name !== 'story' && !EPIC_PAGES.includes(name)) return null;
  const guide = fs.readFileSync(path.join(__dirname, 'epic', `${name}.md`), 'utf8').replace(/\r\n/g, '\n');
  const at = EPIC_PAGES.indexOf(name);
  return { page: name, pages: ['story', ...EPIC_PAGES], guide, nextPages: EPIC_PAGES.slice(at + 1).map((p) => `wg explain epic ${p}`) };
}

module.exports = { epicTopic, EPIC_PAGES };
