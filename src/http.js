'use strict';

const { CliError, EXIT, exitForCode } = require('./exit');
const { CLI_VERSION, sleepSeconds } = require('./util');
const { apiOrigin, tokenTransportProblem, tokenRefusal } = require('./config');

const DEFAULT_TIMEOUT_MS = 60 * 1000;
/** A paid request the server answers only when the work is done (a painting, a sound): it can take minutes. */
const PAID_TIMEOUT_MS = 5 * 60 * 1000;

/** Guess a code for W&G error bodies that only carry a message. */
function inferCode(status, message, body) {
  if (body && typeof body.code === 'string' && body.code) return body.code;
  const m = String(message || '');
  if (status === 400 && /flagged by moderation|inappropriate content/i.test(m)) return 'CONTENT_FLAGGED';
  if (/moderation check failed/i.test(m)) return 'MODERATION_UNAVAILABLE';
  if (status === 401) return 'UNAUTHORIZED';
  if (status === 402) return 'INSUFFICIENT_CREDITS';
  if (status === 403 && /admin access required/i.test(m)) return 'ADMIN_REQUIRED';
  if (status === 403) return 'FORBIDDEN';
  if (status === 404) return 'NOT_FOUND';
  if (status === 409 && body && body.existingJobId) return 'DUPLICATE_JOB';
  if (status === 409) return 'CONFLICT';
  if (status === 429) return 'RATE_LIMITED';
  if (status === 400) return 'BAD_REQUEST';
  if (status >= 500) return 'INTERNAL';
  return `HTTP_${status}`;
}

const NEXT_FOR_CODE = {
  TOKEN_INVALID: ['wg login'],
  UNAUTHORIZED: ['wg login'],
  SIGN_IN_REDIRECT: ['wg login'],
  TOKEN_DAILY_CAP: ['wg credits'],
  INSUFFICIENT_CREDITS: ['wg credits'],
};

function toError(status, body, headers, method, path) {
  const b = body && typeof body === 'object' ? body : {};
  const message = typeof b.error === 'string' ? b.error : typeof b.message === 'string' ? b.message : `HTTP ${status} from ${method} ${path}`;
  const code = inferCode(status, message, b);
  const fields = {};
  for (const [k, v] of Object.entries(b)) if (!['error', 'message', 'ok', 'code'].includes(k)) fields[k] = v;
  const retryAfter = headers && headers.get && headers.get('retry-after');
  if (retryAfter) fields.retryAfterSec = Number(retryAfter) || retryAfter;
  return new CliError(exitForCode(code, status), code, message, { status, data: fields, next: NEXT_FOR_CODE[code] || [] });
}

class Api {
  /**
   * @param {object} o
   * @param {string} o.api        base URL (no trailing slash)
   * @param {string|null} o.token CLI token (X-WG-Token)
   * @param {string|null} [o.tokenOrigin] the only origin the token is sent to (default: api's)
   * @param {Error|null} [o.tokenError]   why there is no usable token (thrown when one is needed)
   * @param {string} o.requestId  envelope requestId (X-Request-Id)
   * @param {(msg: string) => void} [o.log]
   * @param {object} [o.env]
   * @param {AbortSignal|null} [o.signal] the caller cancelled: nothing new is sent, a read in flight stops,
   *   a write or paid request already sent finishes (the server may have acted on it)
   */
  constructor({ api, token, tokenOrigin, tokenError = null, requestId, log = () => {}, env = process.env, signal = null }) {
    this.api = api;
    this.token = token;
    this.tokenOrigin = tokenOrigin !== undefined ? tokenOrigin : apiOrigin(api);
    this.tokenError = tokenError;
    this.requestId = requestId;
    this.log = log;
    this.env = env;
    this.signal = signal;
    this.calls = 0;
  }

  cancelled(method, path, sent) {
    return new CliError(EXIT.TIMEOUT, 'CANCELLED', `Cancelled by the caller: ${method} ${path} ${sent ? 'was stopped while waiting' : 'was not sent'}.`, {
      data: { cancelled: true }, next: [],
    });
  }

  url(path, query) {
    const u = new URL(this.api + path);
    for (const [k, v] of Object.entries(query || {})) {
      if (v === undefined || v === null || v === '') continue;
      u.searchParams.set(k, String(v));
    }
    return u.toString();
  }

  requireToken() {
    if (!this.token) {
      if (this.tokenError) throw this.tokenError;
      throw new CliError(EXIT.AUTH, 'NOT_LOGGED_IN', 'Not logged in. Run `wg login` (or set WG_TOKEN).', { next: ['wg login'] });
    }
  }

  /** Last check before the token leaves: only to its own origin, never over non-local plain http. */
  assertTokenDestination(url) {
    const problem = tokenTransportProblem(url);
    if (problem) throw tokenRefusal(problem, { api: apiOrigin(url) || url });
    if (!this.tokenOrigin || apiOrigin(url) !== this.tokenOrigin) {
      throw tokenRefusal('MISMATCH', { api: apiOrigin(url) || url, boundTo: this.tokenOrigin });
    }
  }

  /**
   * @param {string} method
   * @param {string} path      e.g. /api/world-builder/author/apply
   * @param {object} [o]
   * @param {object} [o.query]
   * @param {any}    [o.body]
   * @param {Buffer} [o.bytes]        sent as they are, instead of a JSON body (a piece of a file)
   * @param {boolean} [o.auth=true]   send the token (and require one)
   * @param {boolean} [o.raw=false]   return { status, body } instead of throwing on non-2xx
   * @param {number} [o.timeoutMs]
   * @param {number} [o.retries]      default 2 for GET, 0 otherwise
   */
  async request(method, path, { query, body, bytes, auth = true, raw = false, timeoutMs = DEFAULT_TIMEOUT_MS, retries } = {}) {
    if (auth) this.requireToken();
    const url = this.url(path, query);
    const headers = {
      Accept: 'application/json',
      'User-Agent': `wg-cli/${CLI_VERSION}`,
      'X-Request-Id': this.requestId,
    };
    if (auth && this.token) {
      this.assertTokenDestination(url);
      headers['X-WG-Token'] = this.token;
    }
    if (bytes !== undefined) headers['Content-Type'] = 'application/octet-stream';
    else if (body !== undefined) headers['Content-Type'] = 'application/json';
    const safe = method === 'GET' || method === 'HEAD';
    const tries = 1 + (retries !== undefined ? retries : safe ? 2 : 0);
    const rateWaitMax = Number(this.env.WG_RATE_WAIT_MAX_S) || 60;
    let rateWaited = 0;

    for (let attempt = 1; ; attempt++) {
      if (this.signal && this.signal.aborted) throw this.cancelled(method, path, false);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      // a cancelled caller stops a read at once; a write runs to its answer
      const stop = () => controller.abort();
      if (this.signal && safe) this.signal.addEventListener('abort', stop, { once: true });
      let res;
      this.calls += 1;
      try {
        res = await fetch(url, {
          method,
          headers,
          body: bytes !== undefined ? bytes : body === undefined ? undefined : JSON.stringify(body),
          redirect: 'manual',
          signal: controller.signal,
        });
      } catch (err) {
        clearTimeout(timer);
        if (this.signal) this.signal.removeEventListener('abort', stop);
        if (this.signal && this.signal.aborted && safe) throw this.cancelled(method, path, true);
        const timedOut = err && err.name === 'AbortError';
        if (attempt < tries) {
          this.log(`network error on ${method} ${path} (${timedOut ? 'timeout' : err.message}); retrying`);
          await sleepSeconds(Math.min(4, 0.4 * 2 ** attempt), this.env);
          continue;
        }
        if (timedOut && !safe) {
          // The server got it and may still be working: "could not reach" would invite a second, paid run.
          throw new CliError(EXIT.TIMEOUT, 'NO_ANSWER',
            `Sent ${method} ${path} but got no answer in ${Math.round(timeoutMs / 1000)}s. The server may still finish it, and charge for it: check the result before running it again.`, {
              data: { api: this.api, path, sent: true }, next: [],
            });
        }
        throw new CliError(EXIT.SERVER, 'NETWORK', `Could not reach ${this.api} (${timedOut ? 'timed out' : (err && err.message) || err})`, {
          data: { api: this.api, path }, next: [],
        });
      }
      clearTimeout(timer);
      if (this.signal) this.signal.removeEventListener('abort', stop);

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location') || '';
        if (/\/sign-in/.test(location)) {
          throw new CliError(EXIT.AUTH, 'SIGN_IN_REDIRECT',
            'The server asked for a browser sign-in: the CLI token is missing or malformed. Run `wg login`.', {
              status: res.status, data: { location }, next: ['wg login'],
            });
        }
        throw new CliError(EXIT.USAGE, 'WRONG_HOST',
          `${this.api} redirects (${res.status}) to ${location || 'another URL'}; redirects turn POSTs into GETs. Set WG_API to the final host (https://play.wizardsandgoblins.ai).`, {
            status: res.status, data: { location },
          });
      }

      const text = await res.text();
      let parsed = null;
      if (text) {
        try { parsed = JSON.parse(text); } catch { parsed = null; }
      }

      // A 429 with a code of its own is an answer ("Too many movies today"), not a "slow down": waiting would not change it
      if (res.status === 429 && !raw && (!parsed || !parsed.code || parsed.code === 'RATE_LIMITED')) {
        const ra = Number(res.headers.get('retry-after'));
        const wait = Math.min(30, Number.isFinite(ra) && ra > 0 ? ra : 2 ** Math.min(attempt, 4));
        if (rateWaited + wait <= rateWaitMax) {
          this.log(`rate limited on ${method} ${path}; waiting ${wait}s`);
          rateWaited += wait;
          await sleepSeconds(wait, this.env);
          attempt -= 1; // a 429 was not processed: does not use up a try
          continue;
        }
      }
      if (safe && [502, 503, 504].includes(res.status) && attempt < tries) {
        this.log(`${res.status} on ${method} ${path}; retrying`);
        await sleepSeconds(Math.min(4, 0.4 * 2 ** attempt), this.env);
        continue;
      }

      if (raw) return { status: res.status, body: parsed, headers: res.headers };
      if (res.status >= 200 && res.status < 300) {
        if (text && parsed === null) {
          throw new CliError(EXIT.SERVER, 'BAD_RESPONSE', `Expected JSON from ${method} ${path}`, { status: res.status });
        }
        return parsed === null ? {} : parsed;
      }
      throw toError(res.status, parsed, res.headers, method, path);
    }
  }

  get(path, o) { return this.request('GET', path, o); }
  post(path, body, o) { return this.request('POST', path, { ...o, body }); }
  put(path, bytes, o) { return this.request('PUT', path, { ...o, bytes }); }
  patch(path, body, o) { return this.request('PATCH', path, { ...o, body }); }
  del(path, body, o) { return this.request('DELETE', path, { ...o, body }); }
}

module.exports = { Api, toError, inferCode, PAID_TIMEOUT_MS };
