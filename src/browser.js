'use strict';

const { spawn } = require('child_process');
const { apiOrigin } = require('./config');
const { sleepSeconds } = require('./util');
const { WAIT_S } = require('./budget');

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * May `url` (a link the API gave us) be handed to the OS opener? Only an https page (plain http only on a local host) on
 * the API's own origin, with no credentials in it. Anything else (a local exe, a UNC share, file:, another protocol
 * handler, another site) is printed for the human and never opened: rundll32 / open / xdg-open launch whatever they are
 * given, and the API that returned it may not be W&G.
 */
function safeToOpen(url, api) {
  let u;
  try { u = new URL(String(url)); } catch { return false; }
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && LOCAL_HOSTS.has(u.hostname))) return false;
  if (u.username || u.password) return false;
  const origin = apiOrigin(api);
  if (!origin || u.origin !== origin) return false;
  // the exact text we hand over must be the parsed URL: no quotes, spaces or control characters for a shell to read
  return /^[\x21-\x7e]+$/.test(String(url)) && !/["'`<>^|\\]/.test(String(url));
}

function openBrowser(url, env, api) {
  if (env.WG_NO_BROWSER || env.WG_BROWSER === 'none') return false;
  if (!safeToOpen(url, api)) return false;
  try {
    let child;
    if (process.platform === 'win32') child = spawn('rundll32', ['url.dll,FileProtocolHandler', url], { detached: true, stdio: 'ignore', windowsHide: true });
    else if (process.platform === 'darwin') child = spawn('open', [url], { detached: true, stdio: 'ignore' });
    else child = spawn('xdg-open', [url], { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

/** Is a person watching this command (it waits by itself), or a program that reads its JSON? */
const byPerson = (ctx) => !ctx.json && ctx.isTTY;

const EVERY_S = 5;

/**
 * Look every few seconds until a person has done something on the website. `look()` answers with what is there, or null for
 * not yet (or throws: that is an answer too).
 * @returns {Promise<any|null>} null: the wait is over (--timeout, else 100 s for a program and 10 minutes for a person)
 */
async function waitForPerson(ctx, look) {
  const scale = Number(ctx.env.WG_POLL_MS);
  const perSecond = ctx.env.WG_POLL_MS !== undefined && Number.isFinite(scale) ? scale : 1000;
  const seconds = ctx.flags.timeout !== undefined ? ctx.flags.timeout : byPerson(ctx) ? WAIT_S.terminal : WAIT_S.piped;
  const deadline = Date.now() + seconds * perSecond;
  for (;;) {
    const there = await look();
    if (there) return there;
    if (Date.now() + EVERY_S * perSecond > deadline) return null;
    await sleepSeconds(EVERY_S, ctx.env);
  }
}

module.exports = { safeToOpen, openBrowser, byPerson, waitForPerson };
