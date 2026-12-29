// GENERATED from lib/gameplay/features.js by packages/wg-cli/scripts/snapshots.js: do not edit here.
// Edit lib/gameplay/features.js, then run: node packages/wg-cli/scripts/snapshots.js --write
'use strict';
/**
 * A switch that was renamed reads its old name where the new one was never set (n52: hiddenSense became sixthSense),
 * so a campaign's saved value and an app setting made under the old name keep meaning what they did. Nothing saved is
 * rewritten: the old field and the old app setting are only read.
 */
const { gridSwitchOff } = require('../tactics/pause');

const RENAMED = Object.freeze({ sixthSense: 'hiddenSense' });

/** The campaign's own saved switch (exactly true), under the old name only where the new one was never set. */
function campaignFeatureOn(name, campaign) {
  const features = campaign?.features;
  if (!features || typeof features !== 'object') return false;
  const value = features[name] === undefined && RENAMED[name] ? features[RENAMED[name]] : features[name];
  return value === true;
}

/** Per-campaign gameplay feature switches, off unless set. WG_FEATURE_<NAME>=1 turns one on everywhere. */
function gameplayFeatureOn(name, campaign) {
  if (process.env[`WG_FEATURE_${String(name).toUpperCase()}`] === '1') return true;
  // the grid battle mode is switched off for now: no world's own saved switch turns it on (lib/tactics/pause.js)
  if (gridSwitchOff(name)) return false;
  return campaignFeatureOn(name, campaign);
}
module.exports = { gameplayFeatureOn, campaignFeatureOn, RENAMED };
