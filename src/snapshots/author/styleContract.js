// GENERATED from lib/author/styleContract.js by packages/wg-cli/scripts/snapshots.js: do not edit here.
// Edit lib/author/styleContract.js, then run: node packages/wg-cli/scripts/snapshots.js --write
/**
 * lib/author/styleContract.js
 *
 * THE W&G visual style contract: what anything that becomes an image must
 * respect, what an author writes that the server paints from, and what the
 * server adds. One source for every writer of W&G content:
 *
 *   - the `wg` CLI (`wg explain style`): packages/wg-cli vendors a copy of this
 *     file (scripts/snapshots.js; the contract tests fail when it is stale);
 *   - the in-browser builder agent's system prompt (lib/builderAgent/storyContext.js,
 *     styleContractMarkdown({ cli: false })).
 *
 * SELF-CONTAINED on purpose: plain data + one pure renderer, no require().
 * Sources: lib/art/houseLook.js (the house look every image prompt starts from;
 * tests/lib/art-house-look.spec.js keeps the two in step), quest_building/lib/image_prompts.js
 * (the templates) and lib/saga/utils/campaignContext.js (the director's brief).
 */

'use strict';

const STYLE = Object.freeze({
  houseLook: Object.freeze([
    'Bright as a poster: richly saturated, colored light in every corner. Darkness is one shape in a picture (a cave mouth, a night sky), never the whole of it. The light comes only from what belongs to this very place.',
    'The house key art: stylised cartoon-painterly fantasy key art with crisp hand-inked outlines and clean shading; never photoreal, never a 3D game-engine render.',
    'Vivid jewel tones: electric violet, cyan and emerald, with warm amber and gold counter-light; luminous glow with soft bloom. Shadows tinted royal violet and cobalt, never muddy brown, grey or black; elevated midtones.',
    'Bold, readable silhouettes, clear depth, one clear focal point. World and quest covers pop off a dark page even when they are small. What is seen, who is there and what they do comes from your story alone: no pose, thing, creature or joke is asked for by rule, or all pictures come out alike.',
    'Scene and section images: the place as the part OPENS, environment-led and alive (weather, light, magic, ambient life); no named characters and never the outcome (the game shows its people itself).',
    'Magic is glowing energy, light and enchanted objects. Never name another game or franchise in anything you write for a picture.',
  ]),
  hardRules: Object.freeze([
    'NO text of any kind in images: no letters, numbers, signs, banners, legible runes, logos, UI, watermarks.',
    'NO books, tomes, spellbooks, scrolls or parchments held by characters (wizards included).',
    'NO frames or borders: every painting fills the image edge to edge.',
    'Never paste URLs you invented: media fields only accept URLs hosted by Wizards & Goblins (they come back from paid media commands).',
  ]),
  youWrite: Object.freeze({
    sceneImage: 'branch.locationName + branch.locationDetails (most important: what the place looks like, light, weather, time of day), objectiveTitle, objective, uniqueElements, a human-readable condition (not a snake_case key) and pace (fast = urgent mood). One image per branch, painted from THAT branch\'s own fields as the scene opens (never its later sections).',
    sectionImage: 'section.sectionLocation (what the place looks like), entryCondition, pillar (sets the mood) and the section\'s OPENING beat (its first beat, before its question): what the players see as it begins. Never its intent or later beats, so the painting spoils nothing. Beats are short chat messages the players read: never put "Visual:" or "Atmosphere:" lines in content to steer a picture.',
    portraits: 'NPC race, gender, class, occupation and appearance; enemy race, class and appearance. Keep the appearance text consistent: it is how a character looks the same in every image.',
    campaign: 'campaignPrompt, description and play-style / tone tags: the server turns them into the campaign\'s director\'s brief.',
    regenerate: 'wg image regen … --modify "what to change" (keeps the subject), --surprise (a variation), --fresh "new description".',
  }),
  serverAdds: Object.freeze([
    'The house look (lib/art/houseLook.js) and the template (quest_building/lib/image_prompts.js) around your text: style, palette, composition, the no-text, no-books and no-frame rules.',
    'The campaign\'s director\'s brief ("Campaign setting", one cached LLM call per campaign from its prompt, description and tags) so every image shares one look.',
    'The painter: Gemini (Nano Banana 3, gemini-nano-banana-3, falling back to gemini-nano-banana-2.1).',
    'Versioning: every regenerated image is a new version; wg image versions / wg image use switch between them.',
  ]),
  aspectRatios: Object.freeze({
    sceneAndSectionImages: '1:1, 2K',
    moments: 'wg monitor add … --wide paints 16:9, the shape the chat shows best',
    portraits: '1:1',
    chapterMap: '16:9',
    video: 'image-to-video clips are vertical 9:16 today (following the source image is a planned fix)',
    world3d: 'World Labs world from the branch scene image',
  }),
});

/** youWrite keys that describe CLI flags (left out for surfaces without the CLI). */
const CLI_ONLY = new Set(['regenerate']);

/**
 * The contract as compact markdown.
 * @param {{ cli?: boolean }} [o] cli: false drops the CLI-only lines (the in-browser agent)
 */
function styleContractMarkdown({ cli = true } = {}) {
  const lines = ['# Visual style contract (anything that becomes an image)'];
  const list = (title, items) => {
    if (!items.length) return;
    lines.push(`${title}:`);
    for (const i of items) lines.push(`- ${i}`);
  };
  list('House look', STYLE.houseLook);
  list('Hard rules', STYLE.hardRules);
  lines.push('What you write that the server paints from:');
  for (const [k, v] of Object.entries(STYLE.youWrite)) {
    if (!cli && CLI_ONLY.has(k)) continue;
    lines.push(`- ${k}: ${v}`);
  }
  list('The server adds', STYLE.serverAdds);
  return lines.join('\n');
}

module.exports = { STYLE, styleContractMarkdown };
