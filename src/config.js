'use strict';

const os = require('os');
const path = require('path');
const fs = require('fs');
const { readJson, writeJsonAtomic } = require('./util');
const { CliError, EXIT } = require('./exit');

/**
 * Credentials and local state live in ~/.wg (or $WG_HOME):
 *   credentials.json   { profiles: { <name>: { api, apiOrigin, token, tokenId, name, scopes, dailyCreditCap, expiresAt, savedAt } } }  (0600)
 *   pending-login.json a device login waiting for browser approval (0600)
 *   ledger.json        idempotency ledger: author batches and paid jobs already done
 * The token is never printed (only its prefix).
 *
 * API base: --api > $WG_API > profile.api > https://play.wizardsandgoblins.ai
 *   (the bare domain 301-redirects, which turns POSTs into GETs: use play.)
 * Token:    $WG_TOKEN > profile.token
 *
 * Where a token may go (so a stray --api / WG_API cannot exfiltrate it):
 *   - a saved token only to the API origin that issued it (apiOrigin, stored
 *     at `wg login`); another origin -> TOKEN_HOST_MISMATCH: `wg login --api <host>`;
 *   - WG_TOKEN only to $WG_API's origin (or the default API when unset);
 *   - never over plain http, except to localhost / 127.0.0.1 / [::1].
 */
const DEFAULT_API = 'https://play.wizardsandgoblins.ai';
const LOCAL_HOSTNAMES = Object.freeze(['localhost', '127.0.0.1', '[::1]']);

function wgHome(env = process.env) {
  return env.WG_HOME ? path.resolve(env.WG_HOME) : path.join(os.homedir(), '.wg');
}

const files = (env) => {
  const home = wgHome(env);
  return {
    home,
    credentials: path.join(home, 'credentials.json'),
    pendingLogin: path.join(home, 'pending-login.json'),
    ledger: path.join(home, 'ledger.json'),
  };
};

function normalizeApi(api) {
  return String(api || '').trim().replace(/\/+$/, '');
}

function parseApi(api) {
  try {
    const u = new URL(normalizeApi(api));
    return u.protocol === 'https:' || u.protocol === 'http:' ? u : null;
  } catch {
    return null;
  }
}

/** "https://play.wizardsandgoblins.ai/x" -> "https://play.wizardsandgoblins.ai"; null when not an http(s) URL. */
function apiOrigin(api) {
  const u = parseApi(api);
  return u ? u.origin : null;
}

/**
 * Why a token must not be sent to `api` (null when it may):
 * BAD_API (not an http(s) URL) or INSECURE_API (plain http to a non-local host).
 */
function tokenTransportProblem(api) {
  const u = parseApi(api);
  if (!u) return 'BAD_API';
  if (u.protocol === 'http:' && !LOCAL_HOSTNAMES.includes(u.hostname)) return 'INSECURE_API';
  return null;
}

/** The error for a token that may not be sent to `api` (see the header). */
function tokenRefusal(problem, { api, tokenSource, boundTo, profileName }) {
  if (problem === 'INSECURE_API' || problem === 'BAD_API') {
    return new CliError(EXIT.USAGE, problem === 'BAD_API' ? 'USAGE' : 'INSECURE_API',
      problem === 'BAD_API'
        ? `"${api}" is not an http(s) API URL.`
        : `Refusing to send the CLI token to ${api} over plain http. Use https (plain http only to localhost, 127.0.0.1 or [::1]).`,
      { data: { api } });
  }
  const saved = typeof tokenSource === 'string' && tokenSource.startsWith('profile:');
  let message;
  if (tokenSource === 'WG_TOKEN') {
    message = `WG_TOKEN is only sent to ${boundTo} (WG_API, or the default API when WG_API is unset), not to ${api}. Set WG_API=${api} to use WG_TOKEN there.`;
  } else if (saved) {
    message = `The saved token of profile "${profileName}" was issued by ${boundTo || 'an unknown API'} and is only sent there, not to ${api}. To use ${api}, sign in to it: wg login --api ${api}`;
  } else {
    message = `The CLI token is only sent to ${boundTo || 'the API that issued it'}, not to ${api}.`;
  }
  return new CliError(EXIT.AUTH, 'TOKEN_HOST_MISMATCH', message, {
    data: { api, tokenIssuedFor: boundTo || null, ...(tokenSource ? { tokenSource } : {}) },
    next: saved ? [`wg login --api ${api}`] : [],
  });
}

function loadCredentials(env) {
  const c = readJson(files(env).credentials, null);
  return c && typeof c === 'object' && c.profiles && typeof c.profiles === 'object' ? c : { profiles: {} };
}

function saveProfile(env, profileName, profile) {
  const c = loadCredentials(env);
  c.profiles[profileName] = { ...profile, savedAt: new Date().toISOString() };
  writeJsonAtomic(files(env).credentials, c, { mode: 0o600 });
}

function removeProfileToken(env, profileName) {
  const c = loadCredentials(env);
  const p = c.profiles[profileName];
  if (!p) return false;
  const { api } = p;
  c.profiles[profileName] = api ? { api } : {};
  writeJsonAtomic(files(env).credentials, c, { mode: 0o600 });
  return true;
}

/**
 * `token` is null when there is none OR it may not go to `api`; then
 * `tokenError` (a CliError) says why, and requests that need auth throw it.
 * @returns {{ api, apiSource, token, tokenSource, tokenOrigin, tokenError, profileName, profile, credentialsFile }}
 */
function resolveAuth({ flags = {}, env = process.env } = {}) {
  const profileName = flags.profile || env.WG_PROFILE || 'default';
  const profile = loadCredentials(env).profiles[profileName] || null;
  let api; let apiSource;
  if (flags.api) { api = flags.api; apiSource = '--api'; }
  else if (env.WG_API) { api = env.WG_API; apiSource = 'WG_API'; }
  else if (profile && profile.api) { api = profile.api; apiSource = `profile:${profileName}`; }
  else { api = DEFAULT_API; apiSource = 'default'; }
  api = normalizeApi(api);

  // The token, and the one API origin it may be sent to.
  let candidate = null; let tokenSource = null; let boundTo = null;
  if (env.WG_TOKEN) {
    candidate = String(env.WG_TOKEN).trim();
    tokenSource = 'WG_TOKEN';
    boundTo = apiOrigin(env.WG_API || DEFAULT_API);
  } else if (profile && profile.token) {
    candidate = profile.token;
    tokenSource = `profile:${profileName}`;
    boundTo = apiOrigin(profile.apiOrigin || profile.api);
  }
  let token = null; let tokenOrigin = null; let tokenError = null;
  if (candidate) {
    const problem = tokenTransportProblem(api) || (boundTo && boundTo === apiOrigin(api) ? null : 'MISMATCH');
    if (problem) tokenError = tokenRefusal(problem, { api, tokenSource, boundTo, profileName });
    else { token = candidate; tokenOrigin = boundTo; }
  }
  return { api, apiSource, token, tokenSource, tokenOrigin, tokenError, profileName, profile, credentialsFile: files(env).credentials };
}

function tokenPrefix(token) {
  return token ? `${String(token).slice(0, 10)}…` : null;
}

// ---- pending device login ---------------------------------------------------

function loadPendingLogin(env) {
  return readJson(files(env).pendingLogin, null);
}
function savePendingLogin(env, value) {
  writeJsonAtomic(files(env).pendingLogin, value, { mode: 0o600 });
}
function clearPendingLogin(env) {
  try { fs.unlinkSync(files(env).pendingLogin); } catch { /* none */ }
}

// ---- idempotency ledger -----------------------------------------------------

const LEDGER_MAX = 500;

function ledgerGet(env, key) {
  const l = readJson(files(env).ledger, {});
  return (l.entries && l.entries[key]) || null;
}

function ledgerPut(env, key, value) {
  const l = readJson(files(env).ledger, {});
  const entries = l.entries && typeof l.entries === 'object' ? l.entries : {};
  entries[key] = { ...value, at: new Date().toISOString() };
  const keys = Object.keys(entries);
  if (keys.length > LEDGER_MAX) {
    keys.sort((a, b) => String(entries[a].at).localeCompare(String(entries[b].at)));
    for (const k of keys.slice(0, keys.length - LEDGER_MAX)) delete entries[k];
  }
  writeJsonAtomic(files(env).ledger, { entries });
}

function ledgerFind(env, predicate) {
  const l = readJson(files(env).ledger, {});
  return Object.values((l && l.entries) || {}).find(predicate) || null;
}

module.exports = {
  DEFAULT_API, LOCAL_HOSTNAMES, wgHome, files, normalizeApi, apiOrigin, tokenTransportProblem, tokenRefusal,
  loadCredentials, saveProfile, removeProfileToken, resolveAuth, tokenPrefix,
  loadPendingLogin, savePendingLogin, clearPendingLogin, ledgerGet, ledgerPut, ledgerFind,
};
