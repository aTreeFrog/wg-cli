'use strict';

/**
 * Stable exit codes. Agents branch on these (AGENTS.md "Exit codes").
 * Numbers never change once released; new codes get new numbers.
 */
const EXIT = Object.freeze({
  OK: 0,
  FAIL: 1, //          validate found errors; a job paused for a non-billing reason
  USAGE: 2, //         bad command, flag or argument (nothing was sent)
  VALIDATION: 3, //    the server rejected the content (schema / invariant): fix and retry
  SERVER: 4, //        network, 5xx, moderation service down: retry later
  TIMEOUT: 5, //       stopped waiting; the job keeps running (wg jobs watch <id>)
  NOT_FOUND: 6, //     no such campaign / chapter / quest / scene / job
  CREDITS: 7, //       credits are missing on the account, the price is over --max-credits, or nobody has confirmed it: nothing was spent
  NEEDS_HUMAN: 8, //   a person must act on the website: let you in, answer wg budget, or buy credits
  TOKEN_CAP: 9, //     what the human lets you use is used up (or their answer was no, or "ask me first")
  SCOPE: 10, //        the token lacks a scope, or the action is not allowed for this account
  CONFLICT: 11, //     concurrent edit, already exists, job state does not allow it
  RUNNING: 12, //      --no-wait: the job is running (wg jobs watch <id>)
  AUTH: 13, //         not logged in, token invalid / revoked / expired
  MODERATION: 14, //   content was flagged: rewrite it
  RATE_LIMITED: 15, // slow down
  JOB_FAILED: 16, //   a build job ended failed
  NOT_CHECKED: 17, //  the AI story review could not read everything: not a pass; run it again
  PAID_NOT_PLACED: 18, // media was made and paid for, but not placed: run next[0] (it reuses it), never the same command
});

const EXIT_NAME = Object.freeze(Object.fromEntries(Object.entries(EXIT).map(([k, v]) => [v, k])));

/** Server (and CLI) error codes -> exit. Wins over the HTTP status. */
const CODE_EXIT = Object.freeze({
  // auth
  TOKEN_INVALID: EXIT.AUTH, NOT_LOGGED_IN: EXIT.AUTH, SIGN_IN_REDIRECT: EXIT.AUTH, LOGIN_DENIED: EXIT.AUTH,
  UNAUTHORIZED: EXIT.AUTH, TOKEN_HOST_MISMATCH: EXIT.AUTH,
  // scope / permission
  TOKEN_SCOPE: EXIT.SCOPE, SESSION_REQUIRED: EXIT.SCOPE, FORBIDDEN: EXIT.SCOPE, ADMIN_REQUIRED: EXIT.SCOPE,
  AI_REVIEW_OFF: EXIT.SCOPE, // the campaign does not have the AI story review turned on
  // credits
  INSUFFICIENT_CREDITS: EXIT.CREDITS, MAX_CREDITS_EXCEEDED: EXIT.CREDITS, CONFIRM_REQUIRED: EXIT.CREDITS,
  CREDITS_PENDING: EXIT.NEEDS_HUMAN,
  // what the human lets this sign-in use (budget.js); TOKEN_DAILY_CAP: the server's word for it, and a sign-in without an answer
  BUDGET_USED_UP: EXIT.TOKEN_CAP, BUDGET_REFUSED: EXIT.TOKEN_CAP, ASK_FIRST: EXIT.TOKEN_CAP, TOKEN_DAILY_CAP: EXIT.TOKEN_CAP,
  BUDGET_PENDING: EXIT.NEEDS_HUMAN, BUDGETS_NOT_HERE: EXIT.NEEDS_HUMAN, BUDGETS_DISABLED: EXIT.NEEDS_HUMAN, TOO_MANY_WORLDS: EXIT.CONFLICT,
  // content
  VALIDATION_FAILED: EXIT.VALIDATION, INVARIANT_FAILED: EXIT.VALIDATION, BATCH_TOO_LARGE: EXIT.VALIDATION,
  BAD_REQUEST: EXIT.VALIDATION,
  MODERATION_FLAGGED: EXIT.MODERATION, PROFANITY: EXIT.MODERATION, CONTENT_FLAGGED: EXIT.MODERATION,
  // state
  CONFLICT: EXIT.CONFLICT, PRECONDITION: EXIT.CONFLICT, REVERT_CONFLICT: EXIT.CONFLICT, NOT_REVERTABLE: EXIT.CONFLICT,
  IMAGE_EXISTS: EXIT.CONFLICT, DUPLICATE_JOB: EXIT.CONFLICT, JOB_NOT_PENDING: EXIT.CONFLICT,
  JOB_ALREADY_STARTED: EXIT.CONFLICT, JOB_RUNNING_ELSEWHERE: EXIT.CONFLICT, JOB_STATE_CHANGED: EXIT.CONFLICT,
  JOB_BUSY: EXIT.CONFLICT, REVIEW_IN_PROGRESS: EXIT.CONFLICT, STEP_NOT_RETRYABLE: EXIT.CONFLICT, PAUSED_FOR_CREDITS: EXIT.CONFLICT,
  NOT_PAUSED_FOR_CREDITS: EXIT.CONFLICT, CAMPAIGN_ALREADY_BUILT: EXIT.CONFLICT, ALREADY_EXISTS: EXIT.CONFLICT,
  NOT_FOUND: EXIT.NOT_FOUND,
  // server
  MODERATION_UNAVAILABLE: EXIT.SERVER, WRITE_FAILED: EXIT.SERVER, RUNNER_UNAVAILABLE: EXIT.SERVER,
  GENERATION_FAILED: EXIT.SERVER, NETWORK: EXIT.SERVER, BAD_RESPONSE: EXIT.SERVER, INTERNAL: EXIT.SERVER,
  RATE_LIMITED: EXIT.RATE_LIMITED,
  TIMEOUT: EXIT.TIMEOUT,
  // CLI-side
  USAGE: EXIT.USAGE, UNKNOWN_COMMAND: EXIT.USAGE, BAD_ADDRESS: EXIT.USAGE, CONFIRM_DELETE: EXIT.USAGE,
  WRONG_HOST: EXIT.USAGE, INSECURE_API: EXIT.USAGE, CANCELLED: EXIT.TIMEOUT,
  LOGIN_PENDING: EXIT.NEEDS_HUMAN, LOGIN_EXPIRED: EXIT.NEEDS_HUMAN,
  AI_REVIEW_NOT_CHECKED: EXIT.NOT_CHECKED,
  // wg monitor add: the image was made and paid for, the sound could not be made (next[0] pays only for the sound)
  SOUND_FAILED: EXIT.PAID_NOT_PLACED,
  // wg image scene: the picture was made and paid for, and is in no scene yet (next[0] puts it in, free)
  IMAGE_NOT_PLACED: EXIT.PAID_NOT_PLACED,
  JOB_FAILED: EXIT.JOB_FAILED, JOB_RUNNING: EXIT.RUNNING, JOB_PAUSED: EXIT.FAIL, NOT_PLAYABLE: EXIT.FAIL,
  // cinematics (wg arena | enemy animate | storyboard | cinematics)
  NOT_A_CINEMATIC_WORLD: EXIT.SCOPE, TIER_UNAVAILABLE: EXIT.SCOPE, CINEMATICS_UNAVAILABLE: EXIT.SCOPE, TARGET_BUSY: EXIT.CONFLICT,
  NO_SCENE_IMAGE: EXIT.USAGE, NO_ENEMIES: EXIT.USAGE, NO_OPENING_TEXT: EXIT.USAGE, NO_PORTRAIT: EXIT.USAGE,
  NOTHING_TO_GENERATE: EXIT.OK,
  // a game of one's own (wg game) and its painted looks (wg look): on the numbers there are, none is new
  GAME_FILE_BAD: EXIT.VALIDATION, GAME_INVALID: EXIT.VALIDATION, GAME_NOT_PASSABLE: EXIT.VALIDATION, GAME_TOO_EASY: EXIT.VALIDATION,
  GAME_TOO_HEAVY: EXIT.VALIDATION, LOOK_WRONG_TYPE: EXIT.VALIDATION,
  GAME_KIND_UNKNOWN: EXIT.NOT_FOUND, LOOK_NOT_FOUND: EXIT.NOT_FOUND,
  GAMES_OFF: EXIT.SCOPE, LOOKS_OFF: EXIT.SCOPE,
  GAME_IS_MADE: EXIT.CONFLICT, GAME_RULES_DIFFER: EXIT.CONFLICT, LOOK_IN_USE: EXIT.CONFLICT, LOOK_CHANGED: EXIT.CONFLICT,
  LOOK_NOT_READY: EXIT.CONFLICT, LOOKS_FULL: EXIT.CONFLICT, LOOK_NOT_COMING: EXIT.CONFLICT, LOOK_BLOCKED: EXIT.SCOPE, LOOK_CHECK_DOWN: EXIT.SERVER, LOOKS_TODAY: EXIT.RATE_LIMITED,
  LOOKS_REFUSED_TODAY: EXIT.RATE_LIMITED, LOOKS_LOST_TODAY: EXIT.RATE_LIMITED, LOOKS_BEFORE_PURCHASE: EXIT.NEEDS_HUMAN,
  GUIDE_BAD: EXIT.VALIDATION, GUIDE_HEIC: EXIT.VALIDATION, GUIDES_TODAY: EXIT.RATE_LIMITED, GUIDE_NOT_CHECKED: EXIT.SERVER, GUIDE_NOT_FOUND: EXIT.NOT_FOUND,
  LOOK_BUSY: EXIT.RUNNING, LOOK_REFUSED: EXIT.MODERATION, GUIDE_REFUSED: EXIT.MODERATION, LOOKS_BUDGET: EXIT.RATE_LIMITED,
  GAME_NOT_CHECKED: EXIT.NOT_CHECKED, LOOK_NOT_PLACED: EXIT.PAID_NOT_PLACED,
});

function exitForStatus(status) {
  if (status === 401) return EXIT.AUTH;
  if (status === 402) return EXIT.CREDITS;
  if (status === 403) return EXIT.SCOPE;
  if (status === 404) return EXIT.NOT_FOUND;
  if (status === 409) return EXIT.CONFLICT;
  if (status === 400 || status === 422) return EXIT.VALIDATION;
  if (status === 429) return EXIT.RATE_LIMITED;
  if (status >= 300 && status < 400) return EXIT.AUTH;
  if (!status || status >= 500) return EXIT.SERVER;
  return EXIT.USAGE;
}

function exitForCode(code, status) {
  if (code && CODE_EXIT[code] !== undefined) return CODE_EXIT[code];
  return exitForStatus(status);
}

class CliError extends Error {
  /**
   * @param {number} exit
   * @param {string} code
   * @param {string} message
   * @param {{ data?: object, next?: string[], where?: string, status?: number, diagnostics?: object[] }} [extra]
   */
  constructor(exit, code, message, extra = {}) {
    super(message);
    this.exit = exit;
    this.code = code;
    this.extra = extra;
  }
}

const usage = (message, extra) => new CliError(EXIT.USAGE, 'USAGE', message, extra);

module.exports = { EXIT, EXIT_NAME, CODE_EXIT, exitForStatus, exitForCode, CliError, usage };
