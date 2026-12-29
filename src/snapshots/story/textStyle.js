// GENERATED from lib/story/textStyle.js by packages/wg-cli/scripts/snapshots.js: do not edit here.
// Edit lib/story/textStyle.js, then run: node packages/wg-cli/scripts/snapshots.js --write
/**
 * lib/story/textStyle.js: how much a world's story text says, per world (campaign.textStyle).
 *
 *  - 'simple' (the default, also when a world never chose): the GM answers in 2-3 short, plain everyday sentences,
 *    about 250 characters, after the opening replies (lib/gm/replyLength.js); the builder writes 2-3 short beats per
 *    section (lib/story/beatCraft.js craftFor, lib/story/sectionSpec.js builderBeats).
 *  - 'rich': today's longer style, with today's numbers exactly.
 *
 * Simple means FEWER WORDS and fewer beats, never faster story pressure: the calmer pace (GM_RHYTHM) and quiet
 * sections stay as they are.
 *
 * The off switch is WG_FEATURE_SIMPLETEXT=0 (lib/gameplay/defaultOn.js): every world then plays and builds 'rich',
 * whatever it chose. A world's own choice is an exact enum: nothing here reads what any text means.
 *
 * textStyleOf is pure and the wg CLI vendors this file (packages/wg-cli/scripts/snapshots.js). campaignTextStyle reads
 * the server's switch and is for the server only: the CLI never calls it.
 */

'use strict';

const { gameplayFeatureOn } = require('../gameplay/features');

const TEXT_STYLES = Object.freeze(['simple', 'rich']);
const DEFAULT_TEXT_STYLE = 'simple';
const FLAG = 'simpleText';

/** Is this one of the two styles, exactly? */
function isTextStyle(value) {
  return TEXT_STYLES.includes(value);
}

/**
 * The style a world plays and builds in: 'rich' only when it chose 'rich' (or the switch is off), else 'simple'.
 * @param {Object|string|null} campaign a campaign (its textStyle field), or a style itself
 * @param {{ on?: boolean }} [options] on: false is the off switch (every world 'rich')
 */
function textStyleOf(campaign, { on = true } = {}) {
  if (!on) return 'rich';
  const value = typeof campaign === 'string' ? campaign : campaign && campaign.textStyle;
  return value === 'rich' ? 'rich' : DEFAULT_TEXT_STYLE;
}

/** The server's reading: the off switch (WG_FEATURE_SIMPLETEXT, on by default) and then the world's own choice. */
function campaignTextStyle(campaign) {
  return textStyleOf(campaign, { on: gameplayFeatureOn(FLAG, campaign) });
}

module.exports = { TEXT_STYLES, DEFAULT_TEXT_STYLE, FLAG, isTextStyle, textStyleOf, campaignTextStyle };
