'use strict';

const os = require('os');
const { CliError, EXIT, usage } = require('../exit');
const {
  saveProfile, removeProfileToken, tokenPrefix, loadPendingLogin, savePendingLogin, clearPendingLogin,
  apiOrigin, tokenTransportProblem, tokenRefusal, DEFAULT_API,
} = require('../config');
const { sleepSeconds } = require('../util');
const { splitAssignments } = require('../args');
const { WB } = require('../resolve');
const { Api } = require('../http');
const { WAIT_S, moneyOf, answered, allowed, moneyLines } = require('../budget');
const { safeToOpen, openBrowser, byPerson } = require('../browser');

const nameOf = (me) => { const u = me.user || {}; return u.displayName || u.username || u.userId || 'you'; };

function moneyFacts(me) {
  const m = moneyOf(me);
  return { here: m.here, balance: m.balance, allowed: answered(m) ? { limit: m.limit, left: m.left, ...(m.askFirst ? { askFirst: true } : {}) } : null };
}

/** What a sign-in may use, after its first sentence ('' on a site that does not say). */
function mayUseNow(me) {
  const m = moneyOf(me);
  return m.here ? ` Allowed: ${allowed(m)}. The account has ${m.balance}.` : '';
}

/** whoami of the sign-in this computer has, or null when it has ended or lacks one of `scopes`: then only a new one helps. */
async function goodSignIn(ctx, scopes) {
  let me;
  try {
    me = await ctx.api().get('/api/cli/whoami');
  } catch (e) {
    if (e instanceof CliError && e.exit === EXIT.AUTH) return null;
    throw e;
  }
  const has = (me.token && me.token.scopes) || [];
  return me.token && (scopes || []).every((s) => has.includes(s)) ? me : null;
}

/** `wg login` with a good sign-in: who it is and what it may use. The answer their human gave stays. */
function signedInAlready(ctx, me) {
  const auth = ctx.auth();
  const { allowed: may, balance, here } = moneyFacts(me);
  const line = `Signed in already as ${nameOf(me)}.${mayUseNow(me)} (wg login --new makes a new sign-in.)`;
  ctx.out.diag('info', 'ALREADY_SIGNED_IN', line);
  ctx.out.human = line;
  return { loggedIn: true, already: true, profile: auth.profileName, api: auth.api, tokenId: me.token.id || null, scopes: me.token.scopes || [], ...(here ? { allowed: may, balance } : {}), expiresAt: me.token.expiresAt || null };
}

const login = {
  name: 'login',
  summary: 'Sign in: your human gets a link with a code, says there how many credits you may use, and lets you in. Signed in already: says so and changes nothing',
  cost: 'free',
  scope: null,
  flags: [
    { name: 'wait', type: 'boolean', summary: `wait until they have let you in (default on a terminal; piped: ${WAIT_S.piped} s, then exit 5: run it again)` },
    { name: 'no-open', type: 'boolean', summary: 'do not open the browser' },
    { name: 'new', type: 'boolean', summary: 'a new sign-in although there is a good one (which then ends)' },
    { name: 'scopes', type: 'list', split: true, summary: 'read,edit,generate (default: all three)' },
    { name: 'name', type: 'string', summary: 'name shown in Account, Connected tools' },
  ],
  examples: ['wg login', 'wg login --wait'],
  async run(ctx) {
    const { env, flags } = ctx;
    const now = Date.now();
    let pending = loadPendingLogin(env);
    let auth = ctx.auth();
    // `wg login --api X` then `wg login --wait` (what `next` says): finish the login that is waiting on X. With no
    // --api, WG_API or saved profile the default API would otherwise get a brand-new login and the code the human is
    // approving on X would be thrown away.
    const resumes = auth.apiSource === 'default' && pending && pending.api && pending.api !== auth.api
      && pending.profile === auth.profileName && pending.expiresAt > now + 5000;
    if (resumes) auth = { ...auth, api: pending.api, apiSource: 'pending login' };
    // The token would come back (and later be sent) over this connection.
    const insecure = tokenTransportProblem(auth.api);
    if (insecure) throw tokenRefusal(insecure, { api: auth.api });
    const api = resumes ? new Api({ api: auth.api, token: null, requestId: ctx.out.requestId, log: ctx.verbose ? ctx.log : () => {}, env }) : ctx.api();
    // The command to finish this login: it names the API when only --api chose it (WG_API or a saved profile chooses it again).
    const namesApi = auth.api !== DEFAULT_API && (auth.apiSource === '--api' || auth.apiSource === 'pending login');
    const waitCmd = `wg login --wait${namesApi ? ` --api ${auth.api}` : ''}`;
    const waiting = !!pending && pending.api === auth.api && pending.expiresAt > now + 5000 && pending.profile === auth.profileName;
    if (!waiting && !flags.new && auth.token) {
      const me = await goodSignIn(ctx, flags.scopes);
      if (me) return signedInAlready(ctx, me);
    }
    let fresh = false;
    if (!waiting) {
      const body = { client_name: flags.name || `wg CLI (${os.hostname()})` };
      if (flags.scopes) body.scopes = flags.scopes;
      const r = await api.request('POST', '/api/cli/device/start', { body, auth: false });
      pending = {
        api: auth.api,
        profile: auth.profileName,
        device_code: r.device_code,
        user_code: r.user_code,
        verification_uri: r.verification_uri,
        verification_uri_complete: r.verification_uri_complete,
        interval: r.interval || 5,
        expiresAt: now + (r.expires_in || 600) * 1000,
      };
      savePendingLogin(env, pending);
      fresh = true;
    }
    const info = {
      user_code: pending.user_code,
      verification_uri: pending.verification_uri,
      verification_uri_complete: pending.verification_uri_complete,
      expires_in: Math.max(0, Math.round((pending.expiresAt - now) / 1000)),
      api: auth.api,
    };
    const link = pending.verification_uri_complete || pending.verification_uri;
    const linkOk = safeToOpen(link, auth.api);
    if (!linkOk) {
      ctx.out.diag('warn', 'LOGIN_LINK_NOT_OPENED', `The sign-in link is not an https page on ${apiOrigin(auth.api) || auth.api}, so it was not opened. Check that this is the Wizards & Goblins site you meant before you open anything: ${link}`);
    }
    const opened = fresh && linkOk && !flags['no-open'] ? openBrowser(link, env, auth.api) : false;
    // Asked again without --wait: has the link been answered since? Then they are in now; and a link that is used up or has run out is not
    // handed out a second time.
    const look = !(flags.wait || byPerson(ctx));
    const handOver = () => {
      ctx.exit = EXIT.NEEDS_HUMAN;
      ctx.out.diag('info', 'LOGIN_PENDING', `Give your human this link: ${link}. They check the code ${info.user_code}, say how many credits you may use, and let you in. Then run: ${waitCmd}`);
      ctx.out.next(waitCmd);
      return { ...info, browserOpened: opened };
    };
    if (look && fresh) return handOver();

    if (!look) {
      ctx.log(`${byPerson(ctx) ? 'Let your agent in here' : 'Your human lets you in here'}: ${link}${opened ? ' (opened in the browser)' : ''}`);
      ctx.log(`The code is ${info.user_code}. Waiting…`);
    }
    let interval = Number(pending.interval) || 5;
    const timeout = flags.timeout !== undefined ? flags.timeout : byPerson(ctx) ? WAIT_S.terminal : WAIT_S.piped;
    const scale = Number(env.WG_POLL_MS);
    const perSecond = Number.isFinite(scale) && scale >= 0 ? scale : 1000;
    // A person in front of it: as long as the code lasts. Making an account takes a while, and a command that has given up by then collects
    // nothing: the page says "Your agent is in", and it is not.
    const deadline = byPerson(ctx) && flags.timeout === undefined ? pending.expiresAt : Math.min(pending.expiresAt, Date.now() + timeout * perSecond);
    let polls = 0;
    for (;;) {
      if (!look) await sleepSeconds(interval, env);
      if (!look && Date.now() > deadline) {
        if (Date.now() >= pending.expiresAt) {
          clearPendingLogin(env);
          throw new CliError(EXIT.NEEDS_HUMAN, 'LOGIN_EXPIRED', 'The code ran out before anybody let you in. Run `wg login` for a new one.', { next: ['wg login'] });
        }
        throw new CliError(EXIT.TIMEOUT, 'TIMEOUT', `Not let in yet. The link still works: ${link}`, { data: info, next: [waitCmd] });
      }
      polls += 1;
      let r;
      try {
        r = await api.request('POST', '/api/cli/device/token', { body: { device_code: pending.device_code }, auth: false, raw: true });
      } catch (e) {
        if (e instanceof CliError && e.code === 'NETWORK' && !look) continue;
        throw e;
      }
      if (r.status === 200 && r.body && r.body.access_token) {
        const t = r.body;
        const before = !resumes && String(auth.tokenSource || '').startsWith('profile:') ? auth.token : null;
        saveProfile(env, auth.profileName, {
          api: auth.api,
          apiOrigin: apiOrigin(auth.api), // the token is only ever sent back here
          token: t.access_token,
          tokenId: t.token_id || null,
          name: t.name || null,
          scopes: t.scopes || [],
          dailyCreditCap: t.daily_credit_cap === undefined ? null : t.daily_credit_cap,
          expiresAt: t.expires_at || null,
        });
        clearPendingLogin(env);
        const as = (token) => new Api({ api: auth.api, token, requestId: ctx.out.requestId, env });
        // this computer no longer knows the sign-in from before: it ends, and what it could still use ends with it
        if (before && before !== t.access_token) await as(before).del('/api/cli/tokens', { id: 'self' }).catch(() => {});
        const me = await as(t.access_token).get('/api/cli/whoami').catch(() => null); // only to say it: they are in
        const { allowed: may, balance, here } = moneyFacts(me);
        const line = me ? `Signed in as ${nameOf(me)}.${mayUseNow(me)}` : 'Signed in.';
        ctx.out.diag('info', 'SIGNED_IN', line);
        ctx.out.human = line;
        ctx.out.next('wg explain workflow');
        ctx.out.next('wg init-agent');
        return {
          loggedIn: true, profile: auth.profileName, api: auth.api, tokenPrefix: tokenPrefix(t.access_token), tokenId: t.token_id || null, scopes: t.scopes || [],
          ...(here ? { allowed: may, balance } : { dailyCreditCap: t.daily_credit_cap === undefined ? null : t.daily_credit_cap }),
          expiresAt: t.expires_at || null, polls,
        };
      }
      const err = r.body && r.body.error;
      if (r.body && r.body.code === 'CLI_TOKENS_DISABLED') {
        throw new CliError(EXIT.SERVER, 'CLI_TOKENS_DISABLED', String(err || 'CLI sign-in is switched off on this site for now.'), { next: [] });
      }
      if (look && (r.status === 429 || r.status >= 500 || ['authorization_pending', 'temporarily_unavailable', 'slow_down'].includes(err))) return handOver();
      if (r.status === 429 || r.status >= 500 || err === 'authorization_pending' || err === 'temporarily_unavailable') continue;
      if (err === 'slow_down') {
        interval = Number(r.body.interval) || interval + 5;
        ctx.log(`polling too fast; now every ${interval}s`);
        continue;
      }
      clearPendingLogin(env);
      if (err === 'denied') throw new CliError(EXIT.AUTH, 'LOGIN_DENIED', 'They did not let you in. Ask them before you try again.', { next: [] });
      if (err === 'expired' && look) return login.run(ctx); // (nothing waits any more: a new link)
      if (err === 'expired') throw new CliError(EXIT.NEEDS_HUMAN, 'LOGIN_EXPIRED', 'The code ran out. Run `wg login` for a new one.', { next: ['wg login'] });
      throw new CliError(EXIT.AUTH, 'LOGIN_FAILED', `Login failed (${r.status} ${err || ''}).`, { next: ['wg login'] });
    }
  },
};

const logout = {
  name: 'logout',
  summary: 'Revoke this CLI token on the server and forget it locally',
  cost: 'free',
  scope: null,
  examples: ['wg logout'],
  async run(ctx) {
    const auth = ctx.auth();
    if (!auth.token) {
      if (auth.tokenError) throw auth.tokenError; // a token exists, but not for this API: keep it
      throw new CliError(EXIT.AUTH, 'NOT_LOGGED_IN', 'Not logged in.', { next: ['wg login'] });
    }
    let revoked = false;
    try {
      const r = await ctx.api().del('/api/cli/tokens', { id: 'self' });
      revoked = !!r.revoked;
    } catch (e) {
      // an already revoked / expired token: still forget it locally
      if (!(e instanceof CliError && e.exit === EXIT.AUTH)) throw e;
      ctx.out.diag('warn', e.code, `The server did not accept the token (${e.message}); removed it locally.`);
    }
    const removed = auth.tokenSource && auth.tokenSource.startsWith('profile:') ? removeProfileToken(ctx.env, auth.profileName) : false;
    if (auth.tokenSource === 'WG_TOKEN') ctx.out.diag('info', 'ENV_TOKEN', 'The token came from WG_TOKEN: unset it too.');
    return { revoked, removedFromProfile: removed, profile: auth.profileName };
  },
};

const whoami = {
  name: 'whoami',
  summary: 'Whom you are signed in as, what this sign-in may do and how many credits it may use',
  cost: 'free',
  scope: 'read',
  examples: ['wg whoami'],
  async run(ctx) {
    const me = await ctx.api().get('/api/cli/whoami');
    const auth = ctx.auth();
    const u = me.user || {};
    const t = me.token || null;
    ctx.out.human = [
      `Signed in as ${nameOf(me)}${u.username && u.displayName && u.username !== u.displayName ? ` (${u.username})` : ''} on ${auth.api}`,
      ...moneyLines(me),
      ...(t ? [
        `This sign-in: ${t.name || 'CLI token'}${t.prefix ? ` (${t.prefix})` : ''}, may ${(t.scopes || []).join(', ') || 'nothing'}`,
        ...(t.expiresAt ? [`Ends: ${String(t.expiresAt).slice(0, 10)}`] : []),
      ] : [`Signed in through ${me.authVia || auth.tokenSource || 'the website'}`]),
      ...(auth.profileName && auth.profileName !== 'default' ? [`Profile: ${auth.profileName}`] : []),
    ].join('\n');
    const out = { ...me, api: auth.api, profile: auth.profileName, tokenSource: auth.tokenSource };
    // with an answer there is no day in it: the server sends these two only for wg 0.1.3
    if (t && answered(moneyOf(me))) { const { dailyCreditCap, spentToday, ...rest } = t; out.token = rest; }
    return out;
  },
};

const usageCmd = {
  name: 'usage',
  summary: 'Credit ledger: what this token (or --account: the whole account) spent and got refunded; "Checks of your world" is what your writing added up to',
  cost: 'free',
  scope: 'read',
  flags: [
    { name: 'days', type: 'number', default: 1, summary: '1-30 days back (UTC days)' },
    { name: 'limit', type: 'number', default: 50, summary: '1-100 rows' },
    { name: 'account', type: 'boolean', summary: 'the whole account, not just this token' },
  ],
  examples: ['wg usage', 'wg usage --days 7 --account'],
  async run(ctx) {
    const r = await ctx.api().get('/api/cli/usage', {
      query: { days: ctx.flags.days, limit: ctx.flags.limit, scope: ctx.flags.account ? 'account' : undefined },
    });
    if (r.checks && r.checks.waiting) ctx.out.diag('info', 'CHECKS_WAITING', `Checks of your world: ${r.checks.waiting} credit${r.checks.waiting === 1 ? '' : 's'} not taken yet, because the account had none. Nothing is stopped: they are taken when it has some again.`);
    return r;
  },
};

const estimate = {
  name: 'estimate',
  summary: 'Quote a build job type with the server\'s estimator (config as key=value / key:=json or --config)',
  cost: 'free',
  scope: 'read',
  args: [{ name: 'jobType', required: true }, { name: 'key=value…', required: false }],
  flags: [{ name: 'config', type: 'string', summary: 'job config as JSON (merged with key=value pairs)' }],
  examples: ['wg estimate image-regenerate', 'wg estimate quest numberOfScenes:=3', 'wg estimate chapter-full --config \'{"numberOfQuests":1,"defaultSceneCount":1}\''],
  async run(ctx) {
    const [jobType, ...rest] = ctx.args;
    let config = {};
    if (ctx.flags.config) {
      try { config = JSON.parse(ctx.flags.config); } catch (e) { throw usage(`--config must be JSON (${e.message})`); }
    }
    const { assignments, rest: extra } = splitAssignments(rest);
    if (extra.length) throw usage(`Unexpected argument "${extra[0]}" (use key=value)`);
    for (const a of assignments) {
      let v = a.raw;
      if (a.json) { try { v = JSON.parse(a.raw); } catch (e) { throw usage(`${a.path}:= needs JSON (${e.message})`); } }
      else if (/^-?\d+(\.\d+)?$/.test(a.raw)) v = Number(a.raw);
      else if (/^(true|false)$/.test(a.raw)) v = a.raw === 'true';
      config[a.path] = v;
    }
    const r = await ctx.api().post(`${WB}/estimate-cost`, { jobType, config });
    ctx.out.cost({ quoted: r.estimatedCost, balance: r.userBalance });
    return { jobType, config, ...r };
  },
};

module.exports = [login, logout, whoami, usageCmd, estimate];
