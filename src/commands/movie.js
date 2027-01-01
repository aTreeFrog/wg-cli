'use strict';

const { CliError, EXIT, usage } = require('../exit');
const { formatAddress } = require('../address');
const { WB, addr, jobStatus } = require('../resolve');
const { PAID_FLAGS, paidJob, confirmSpend, quoteRest, resumeJob, pausedForCredits } = require('../paid');
const { watchJob, settleJob, jobView } = require('../jobwatch');
const { ledgerGet, ledgerPut } = require('../config');
const { sleepSeconds } = require('../util');
const { MONEY_CODES } = require('../budget');
const BILLING = require('../snapshots/billing.json');

/**
 * wg movie: a scene can open with a short movie that becomes the game (n96).
 *   movie show      FREE: where it stands, the pictures, the prices now, the links, how the scene begins
 *   movie pictures  PAID: its 3 pictures, or one of them again
 *   movie make      PAID: films the shots that are not filmed yet, then puts it together; only putting it
 *                   together again is free
 *   movie keep | place | remove   FREE
 *
 * The server works out everything there is to say: the state, its words and the prices all come from GET author/scene-movie
 * (lib/sceneMovie/contract.js showOf). Every command reads that first and ends with it (printShow).
 *
 * The same command again never pays twice, because an agent whose wait ran out repeats its call:
 *   1. a job that is already going is followed, never started again;
 *   2. what is there already is printed, not bought;
 *   3. only then the ordinary paid job (paid.js), whose ledger knows this request by what it was for.
 */
const ROUTE = `${WB}/author/scene-movie`;
const JOB_TYPE = 'scene-movie';
const MOVIES = BILLING.movies;
const WORDS_MAX = 300;

/** The states with a job at work (the contract's WORKING_STATES; an upload that is still being sent has no job). */
const WORKING = Object.freeze(['painting', 'filming', 'cutting', 'paused', 'preparing']);
/** Every shot is filmed, only the cut is missing or old: free. */
const TO_FIT = Object.freeze(['cut-failed', 'old-ending', 'old-music']);
/** A pause that is not about credits: a restart. The server takes the job up again by itself, at the price already agreed. */
const RESTS = Object.freeze(['server_restart', 'orphaned', 'paused']);
/** So long in a row nobody has to answer while a job is followed: a server that restarts is away for a moment. */
const AWAY_TRIES = 18;
const AWAY_WAIT_S = 5;

const credits = (n) => `${n} credit${n === 1 ? '' : 's'}`;
const oneLine = (v) => String(v).replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------------------
// the address, the answer, the job
// ---------------------------------------------------------------------------

/** The path a movie is about, from its text, as addr() reads it (a scene means its first path) or as the server takes it. */
function pathFrom(ctx, address = ctx.args[0]) {
  if (address && address.campaignName) {
    const { campaignName, mapName, questId, sceneNumber, branchIndex = 0 } = address;
    return { kind: 'branch', campaign: campaignName, mapName, questId, sceneNumber: Number(sceneNumber), branchIndex: Number(branchIndex) };
  }
  const a = typeof address === 'string' ? addr(ctx, address, ['branch', 'scene']) : address;
  return { kind: 'branch', campaign: a.campaign, mapName: a.mapName, questId: a.questId, sceneNumber: a.sceneNumber, branchIndex: a.branchIndex || 0 };
}

const onServer = (a) => ({ campaignName: a.campaign, mapName: a.mapName, questId: a.questId, sceneNumber: a.sceneNumber, branchIndex: a.branchIndex });
const loadShow = (ctx, a, request) => ctx.api().get(ROUTE, { ...request, query: onServer(a) });
const act = (ctx, a, body) => ctx.api().post(ROUTE, { ...onServer(a), ...body });

/** jobs/status does not say which scene a job is for, so wg jobs watch finds it here (movieAddressOf). */
const remember = (ctx, jobId, a) => { if (jobId) ledgerPut(ctx.env, `movie:${jobId}`, { jobId, address: formatAddress(a) }); };
function movieAddressOf(ctx, jobId) {
  const known = ledgerGet(ctx.env, `movie:${jobId}`);
  return known ? known.address : null;
}

const isWorking = (show) => !!show.job && WORKING.includes(show.state);
const shotIn = (show, n) => ((show.movie && show.movie.shots) || []).find((s) => String(s.n) === String(n)) || null;

/** How long this command may wait, counted like watchJob does (WG_POLL_MS). */
function clock(ctx) {
  const ms = Number(ctx.env.WG_POLL_MS);
  const perSecond = Number.isFinite(ms) && ms >= 0 ? ms : 1000;
  const end = Date.now() + (ctx.flags.timeout !== undefined ? ctx.flags.timeout : 1800) * perSecond;
  return { left: () => (perSecond ? Math.max(0, (end - Date.now()) / perSecond) : 0) };
}

// ---------------------------------------------------------------------------
// what every command ends with
// ---------------------------------------------------------------------------

/** The app's own files (/films/…) as links a person can open. */
const linkOf = (ctx, url) => (typeof url === 'string' && url.startsWith('/') ? `${ctx.auth().api}${url}` : url || null);

/** The finished movie to watch: today's, else the one made by hand that is in the game. */
function linksOf(ctx, show) {
  const film = (show.movie && show.movie.film) || (show.state === 'placed' ? show.current : null);
  if (!film) return null;
  return {
    phones: linkOf(ctx, film.tall && film.tall.video),
    computers: linkOf(ctx, film.wide && film.wide.video),
    stills: linkOf(ctx, show.movie && show.movie.strip),
  };
}

/** The three pictures and the End, one line each, with what our check doubted. */
function pictureLines(ctx, show) {
  const m = show.movie;
  if (!m || m.kind !== 'made' || !m.shots.length) return [];
  const finished = !!m.film;
  const rows = m.shots.map((s) => {
    const notes = [];
    if (s.picture && s.note && !s.filmed) notes.push(`check this one: ${s.note}${s.freePicture ? ' (one free repaint)' : ''}`);
    if (s.clipNote) notes.push(`check this shot: ${s.clipNote}${s.freeClip ? ' (one free new take)' : ''}`);
    if (s.error) notes.push(s.error);
    if (s.changeFirst) notes.push('change its picture or its words first');
    if (s.filmed && !finished) notes.push('filmed');
    return { at: ` ${s.n}.  ${Math.round(s.seconds)} s  ${String(s.framing || '').padEnd(6)}  `, what: s.action, url: linkOf(ctx, s.picture), notes };
  });
  const { end } = m;
  const endNotes = [];
  if (end.note) endNotes.push(`check this one: ${end.note}${end.free ? ' (one free repaint)' : ''}`);
  if (end.error) endNotes.push(end.error.text);
  rows.push({
    at: ' End'.padEnd(rows[0].at.length),
    what: end.tall ? 'The scene\'s own picture, made taller for phones.' : 'The scene\'s own picture, as a phone cuts it.',
    url: linkOf(ctx, end.tall || end.phoneCut || end.painting),
    notes: endNotes,
  });
  const width = Math.max(...rows.map((r) => r.what.length));
  return rows.map((r) => `${r.at}${r.what.padEnd(width)}  ${[r.url, ...r.notes].filter(Boolean).join('   ')}`);
}

/** What can be bought now. Nothing while a job is at work. */
function priceLine(show) {
  if (isWorking(show) || !show.available) return null;
  const p = show.prices;
  const have = typeof show.balance === 'number' ? ` You have ${credits(show.balance)}.` : '';
  const m = show.movie && show.movie.kind === 'made' && show.movie.shots.length ? show.movie : null;
  if (p.pictures) return `${m ? 'What is missing' : '3 pictures now'}: ${credits(p.pictures)}. The movie, if you like them: ${p.make} more.${have}`;
  if (p.make) return `The movie: ${credits(p.make)}. One picture again: ${p.picture}.${have}`;
  if (TO_FIT.includes(show.state)) return `Putting it together again is free.${have}`;
  return `One shot again: ${credits(p.shot)}. One new picture: ${p.picture}.${have}`;
}

const WHY = Object.freeze({
  chosen: 'your choice',
  'no-movie': 'you chose film, but no movie is in the game',
  'no-picture': 'you chose lights, but the scene has no first picture',
  'only-picture': 'auto: it has no movie',
  'only-movie': 'auto: it has no first picture',
  'last-frame': 'auto: its first picture is the movie\'s last frame',
  'own-picture': 'auto: it has a first picture of its own',
});

/** How the scene begins (n140, branch.landing), said where a movie is in the game or its author has chosen; else nothing. */
function beginsLines(ctx, show) {
  const b = show.begins; // a server from before n140 does not say it
  if (!b || !b.landing || !b.plays || (!show.current && b.choice === 'auto')) return [];
  const how = b.landing === 'film' ? 'the movie goes on, with the first words over its last shot'
    : b.match ? 'the movie ends in the dark and a match is struck there: W&G in its smoke, the first words out of it, and a pipe\'s glow brings in the first picture (openingFilm.then: match)'
    : `the lights go down, and the first picture comes up${b.arrival ? ` by its own film (${b.arrival.seconds} seconds${b.arrival.says ? ', and somebody speaks in it' : ''})` : ''}`;
  const w = b.match && b.landing === 'lights' ? null : b.words; // (the words come by the match, after the movie)
  const tenth = (n) => Math.round(n * 10) / 10;
  const words = w ? ` The first words start at ${tenth(w.from)} of ${tenth(w.seconds)} seconds (${w.own ? 'your choice' : 'auto'}).` : '';
  return [`How it begins: ${how} (${WHY[b.why] || b.why}).${words}`, ` other ways:  wg set ${formatAddress(pathFrom(ctx))} landing=film|lights|auto${w ? ' openingFilm.wordsFrom=<second>' : ''}`];
}

function textOf(ctx, show, { head, tail } = {}) {
  const lines = head ? [head] : [];
  const m = show.movie;
  const card = show.card ? show.card.text : 'Movies are turned off right now.';
  const film = (m && m.film) || (show.state === 'placed' ? show.current : null);
  // "Your movie is ready: 24 seconds. It is not in the game yet."
  lines.push(film && ['ready', 'placed'].includes(show.state) ? card.replace('.', `: ${Math.round(film.seconds)} seconds.`) : card);
  const links = linksOf(ctx, show);
  if (links) {
    if (links.phones) lines.push(` phones:    ${links.phones}`);
    if (links.computers) lines.push(` computers: ${links.computers}`);
    if (links.stills) lines.push(` stills:    ${links.stills}`);
  }
  lines.push(...beginsLines(ctx, show));
  if (m && m.idea) lines.push(`Idea: ${m.idea}`);
  lines.push(...pictureLines(ctx, show));
  const failed = show.job && !m ? (show.job.steps || []).find((s) => s.status === 'failed' && s.error) : null;
  if (failed) lines.push(failed.error);
  if (film && show.replacesStoryboard) lines.push('It plays instead of this scene\'s storyboard.');
  if (show.state === 'ready' && show.published) lines.push('This world is published: players see it as soon as it is in the game.');
  if (!m && show.available && takesOwnVideo()) lines.push(`Your own video instead: ${show.mayUpload ? 'wg movie use <address> <file.mp4> --i-may-use-it (free).' : 'only admins for now.'}`);
  const prices = priceLine(show);
  if (prices) lines.push(prices);
  const last = [];
  if (waitsForNewer(show) && show.earlier) lines.push(`The movie you had in the game before can go back meanwhile: wg movie place ${formatAddress(pathFrom(ctx))} --movie ${show.earlier.id}`);
  if (show.state === 'look') last.push('Look at the pictures first.');
  if (show.state === 'ready') last.push('Watch it.');
  if (tail) last.push(tail);
  if (last.length) lines.push(last.join(' '));
  return lines.join('\n');
}

/** Using a video of one's own is a command of its own (movieUse.js): nothing is said about it while this CLI does not have it. */
const takesOwnVideo = () => require('../cli').registry().some((c) => c.name === 'movie use');

/** Something newer waits to be looked at or finished: the older movie is then no next step. */
const waitsForNewer = (show) => ['look', 'picture-failed', 'shot-failed', 'cut-failed'].includes(show.state);

/** Back into the game with the one that was there last; its id is needed only where the plain command means another cut. */
function putBack(at, show) {
  const plain = !show.movie || (show.movie.id === show.earlier.id && ['ready', 'taken-out'].includes(show.state));
  return `wg movie place ${at}${plain ? '' : ` --movie ${show.earlier.id}`}`;
}

/** The commands that fit where the movie stands; the first is the usual next step. */
function nextFor(a, show) {
  const at = formatAddress(a);
  const m = show.movie;
  if (isWorking(show)) {
    if (show.state !== 'paused') return [...(show.job.open ? [`wg jobs watch ${show.job.jobId}`] : []), `wg movie show ${at}`];
    return RESTS.includes(show.job.pauseReason) ? [`wg movie show ${at}`] : [`wg jobs resume ${show.job.jobId}`];
  }
  const inGame = !!show.current && !show.olderInGame;
  if (!show.available) return inGame ? [`wg play ${at}`] : [];
  const out = [];
  if (show.state === 'uploading') out.push(`wg movie show ${at}`);
  if (show.state === 'no-painting') out.push(`wg image scene ${at}`);
  if (['none', 'picture-failed'].includes(show.state)) out.push(`wg movie pictures ${at}`);
  if (['look', 'shot-failed'].includes(show.state)) {
    // a shot the video service gave back twice is refused until it changes
    const stuck = m.shots.find((s) => s.changeFirst && !s.filmed);
    out.push(stuck ? `wg movie pictures ${at} --shot ${stuck.n}` : `wg movie make ${at}`);
  }
  if (TO_FIT.includes(show.state)) out.push(`wg movie make ${at}`);
  if (['ready', 'taken-out'].includes(show.state)) out.push(`wg movie place ${at}`);
  if (show.state === 'placed') out.push(`wg play ${at}`);
  for (const s of (m && m.kind === 'made' && m.shots) || []) {
    if (s.freePicture && !s.filmed) out.push(`wg movie pictures ${at} --shot ${s.n}`);
    if (s.freeClip && s.filmed) out.push(`wg movie make ${at} --shot ${s.n}`);
  }
  if (m && m.end.free) out.push(`wg movie pictures ${at} --shot end`);
  if (show.earlier && !waitsForNewer(show)) out.push(putBack(at, show));
  if (show.sibling && !waitsForNewer(show)) out.push(`wg movie place ${at} --movie ${show.sibling.movieId}`);
  if (show.current) out.push(`wg movie remove ${at}`);
  return [...new Set(out)];
}

/**
 * The full answer, which every movie command ends with: the print, the next commands, and the data ({ address, text, links,
 * and the server's whole answer }). `head` and `tail`: a first and a last sentence of the command's own.
 */
function printShow(ctx, show, { head, tail, next = [] } = {}) {
  const a = pathFrom(ctx);
  const cost = ctx.out.e.cost || {};
  const spent = tail || (cost.charged > 0 ? `Charged ${cost.charged}.` : cost.charged === 0 ? 'Nothing was charged.' : null);
  if (ctx.out.e.cost && !cost.free && typeof show.balance === 'number') ctx.out.cost({ balanceAfter: show.balance });
  if (show.current || (show.movie && show.movie.film)) {
    if (!show.hasOpeningLine) ctx.out.diag('warn', 'OPENING_FILM_NO_LINE', 'Your scene has no first line yet, so players would wait here.', formatAddress(a));
  }
  const text = textOf(ctx, show, { head, tail: spent });
  ctx.out.human = text;
  for (const n of [...next, ...nextFor(a, show)]) ctx.out.next(n);
  return { address: formatAddress(a), text, links: linksOf(ctx, show), ...show };
}

// ---------------------------------------------------------------------------
// jobs
// ---------------------------------------------------------------------------

const NEXT_AFTER = Object.freeze({
  NO_PAINTING: (at) => `wg image scene ${at}`,
  PICTURES_MISSING: (at) => `wg movie pictures ${at}`,
  PAINTING_CHANGED: (at) => `wg movie make ${at}`,
  SOUND_CHANGED: (at) => `wg movie make ${at}`,
});

/** A job (or a request) that did not work: what is there now, in the server's words, and the movie's own way on. */
async function told(ctx, a, e) {
  if (!(e instanceof CliError)) return e;
  const at = formatAddress(a);
  const job = e.extra.data && e.extra.data.job;
  if (!job) {
    if (e.code === 'COULD_NOT_CHECK') e.extra.next = [ctx.rerun()];
    else if (NEXT_AFTER[e.code]) e.extra.next = [NEXT_AFTER[e.code](at)];
    else if ([400, 404, 422].includes(e.extra.status) && !(e.extra.next || []).length) e.extra.next = [`wg movie show ${at}`];
    return e;
  }
  const show = await loadShow(ctx, a, { retries: 0 }).catch(() => null);
  if (!show) return e;
  ctx.out.e.data = printShow(ctx, show);
  // the error's own next steps come first; but a failed movie job is never retried step by step: its command pays only
  // for what is missing
  e.extra.next = [...(e.code === 'JOB_FAILED' ? [] : e.extra.next || []), ...ctx.out.e.next];
  ctx.out.e.next = [];
  if (e.code === 'JOB_FAILED') {
    if (isWorking(show) && !show.job.open) e.message = `Job ${job.jobId} was cancelled. Its last step is still at work and keeps its credits.`;
    else if (/-failed$/.test(show.state)) e.message = `${e.message.replace(/[.:\s]*$/, '.')} ${show.card.text}`;
  }
  return e;
}

/**
 * Follow a movie job to its end, then read the answer again. `address`: any form pathFrom takes. A restart does not end it: the
 * server takes the job up again within a minute.
 */
async function followMovieJob(ctx, { address, jobId, until = clock(ctx) }) {
  const a = pathFrom(ctx, address);
  remember(ctx, jobId, a);
  let watched;
  let cursor = 0;
  let away = 0;
  for (;;) {
    try {
      watched = await watchJob(ctx, jobId, { cursor, timeoutSec: until.left() });
      away = 0;
    } catch (e) {
      // the job goes on without us, so a server that is restarting is asked again; after that the same command follows it
      if (!(e instanceof CliError) || e.exit !== EXIT.SERVER || !until.left() || away >= AWAY_TRIES) {
        if (e instanceof CliError && e.exit === EXIT.SERVER) e.extra.next = [...new Set([`wg movie show ${formatAddress(a)}`, ...(e.extra.next || [])])];
        throw e;
      }
      if (!away) ctx.log(`[${jobId.slice(0, 8)}] the server does not answer; asking again`);
      away += 1;
      await sleepSeconds(Math.min(AWAY_WAIT_S, until.left()), ctx.env);
      continue;
    }
    cursor = watched.cursor;
    if (watched.status.status !== 'paused' || !RESTS.includes(watched.status.pauseReason || 'paused') || !until.left()) break;
    ctx.log(`[${jobId.slice(0, 8)}] the server restarted; it goes on by itself`);
    await sleepSeconds(Math.min(5, until.left()), ctx.env);
  }
  try {
    if (watched.status.status === 'paused' && RESTS.includes(watched.status.pauseReason || 'paused')) {
      throw new CliError(EXIT.TIMEOUT, 'TIMEOUT', `Stopped waiting for job ${jobId}: the server restarted, and it takes the job up again by itself. Nothing is lost.`, { data: { job: jobView(watched.status) } });
    }
    settleJob(ctx, watched);
  } catch (e) {
    // a cancelled job's last step may still deliver, and keeps its credits then: nothing can be started before it is done
    if (e.code === 'JOB_FAILED') {
      for (let show = await loadShow(ctx, a); isWorking(show) && !show.job.open && until.left(); show = await loadShow(ctx, a)) {
        await sleepSeconds(Math.min(5, until.left()), ctx.env);
      }
    }
    throw await told(ctx, a, e);
  }
  return loadShow(ctx, a);
}

/** --no-wait: the job goes on, this command does not. */
async function leaveRunning(ctx, a, jobId) {
  remember(ctx, jobId, a);
  ctx.exit = EXIT.RUNNING;
  const show = await loadShow(ctx, a);
  return { ...printShow(ctx, show, { next: show.job && show.job.open ? [`wg jobs watch ${jobId}`] : [] }), jobId };
}

/** A job is already at work for this movie: it is followed, whatever was asked. Nothing new is started or paid for. */
async function followOpenJob(ctx, a, show) {
  const { jobId, status } = show.job;
  const forCredits = status === 'paused' && !RESTS.includes(show.job.pauseReason || 'paused');
  ctx.out.diag('info', 'DUPLICATE_JOB', status === 'pending'
    ? `This scene already has a movie job, and it was never started (job ${jobId}).`
    : forCredits ? `This scene's movie is paused for credits (job ${jobId}): going on with the rest of it.`
      : `This scene's movie is already being made (job ${jobId}): nothing new was started or paid for.`);
  if (ctx.flags.quote) return printShow(ctx, show);
  if (forCredits) {
    const s = await jobStatus(ctx, jobId);
    try {
      if (pausedForCredits(s)) await resumeJob(ctx, s, { what: `the rest of the movie at the start of ${formatAddress(a)}`, sameCommand: true });
    } catch (e) {
      // not enough yet: it stays paused, and the way on is the same as after any pause (budget.js afterRefusal)
      if (e instanceof CliError && MONEY_CODES.includes(e.code)) e.extra = { ...e.extra, data: { ...e.extra.data, job: jobView(s) } };
      throw await told(ctx, a, e);
    }
  }
  if (status === 'pending') {
    // made, but never started (its caller went away): starting it spends
    confirmSpend(ctx, await quoteRest(ctx, await jobStatus(ctx, jobId)), { what: `starting job ${jobId}` });
    try {
      await ctx.api().post(`${WB}/jobs/start`, { jobId });
    } catch (e) {
      if (!(e instanceof CliError) || e.exit !== EXIT.CONFLICT) throw e; // a conflict: somebody has just started it
    }
  }
  if (ctx.flags['no-wait']) return leaveRunning(ctx, a, jobId);
  const after = await followMovieJob(ctx, { address: a, jobId });
  const { charged } = ctx.out.e.cost || {};
  return { ...printShow(ctx, after, { tail: charged ? `That job charged ${charged} in all.` : undefined }), followed: true };
}

/** The server's 409: somebody was quicker than we were. */
async function followWhatIsThere(ctx, a) {
  const show = await loadShow(ctx, a);
  return isWorking(show) ? followOpenJob(ctx, a, show) : printShow(ctx, show);
}

const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** The price and nothing else. */
function quoted(ctx, a, show, { price, what, after }) {
  const { balance } = ctx.out.e.cost || {};
  const text = [
    `${capital(what)}: ${credits(price)}${typeof balance === 'number' ? ` (you have ${balance})` : ''}. Nothing was spent.`,
    ...(after || []),
  ].join('\n');
  ctx.out.human = text;
  return { address: formatAddress(a), text, links: linksOf(ctx, show), ...show, quote: price, spent: false };
}

/** The ordinary paid job (quote, yes, start, wait) and the answer after it. `after`: what a quote says besides the price. */
async function payFor(ctx, a, { show, config, keyExtra, what, after }) {
  const until = clock(ctx);
  let r;
  try {
    r = await paidJob(ctx, { jobType: JOB_TYPE, config, label: `movie ${formatAddress(a)}`, what, keyExtra });
  } catch (e) {
    const data = (e instanceof CliError && e.extra.data) || {};
    if (data.spent === false) quoted(ctx, a, show, { price: data.quote, what, after });
    const jobId = data.job ? data.job.jobId : (ctx.out.e.data || {}).jobId;
    remember(ctx, jobId, a);
    // the quote was refused because somebody has just started one, or a restart paused ours: both are followed
    if (e.code === 'DUPLICATE_JOB') return followWhatIsThere(ctx, a);
    // the job was started, and then nobody answered: the same
    if (e.code === 'JOB_PAUSED' || (jobId && e.exit === EXIT.SERVER)) return printShow(ctx, await followMovieJob(ctx, { address: a, jobId, until }));
    throw await told(ctx, a, e);
  }
  if (r.spent === false) return quoted(ctx, a, show, { price: r.quote, what, after });
  if (r.status === 'running') return leaveRunning(ctx, a, r.jobId);
  remember(ctx, r.job.jobId, a);
  return { ...printShow(ctx, await loadShow(ctx, a)), ...(r.reused ? { reused: true } : {}) };
}

/**
 * The free go our check's doubt gives, for an account with nothing left: jobs/create turns that one away, and our own free
 * route does not. Only then: with credits the ordinary way remembers the request, so the same command never pays for another.
 */
const freeAtZero = (ctx, show, free) => !!free && show.balance === 0 && !ctx.flags.quote;
async function redo(ctx, a, show, { shot, what, change }) {
  let jobId;
  try {
    ({ jobId } = await act(ctx, a, { action: 'redo', movieId: show.movie.id, shot: shot === 'end' ? shot : Number(shot), what, ...(change !== undefined ? { change } : {}) }));
  } catch (e) {
    if (e.code === 'DUPLICATE_JOB') return followWhatIsThere(ctx, a);
    throw await told(ctx, a, e);
  }
  if (ctx.flags['no-wait']) return leaveRunning(ctx, a, jobId);
  return printShow(ctx, await followMovieJob(ctx, { address: a, jobId }));
}

/** Only putting it together is missing: our own free route, no quote, also for an account that has just spent everything. */
async function fit(ctx, a, show) {
  if (ctx.flags.quote) {
    ctx.out.cost({ quoted: 0, balance: show.balance });
    ctx.out.next(`wg movie make ${formatAddress(a)}`);
    return quoted(ctx, a, show, { price: 0, what: `putting the movie at the start of ${formatAddress(a)} together`, after: [show.card.text] });
  }
  let jobId;
  try {
    ({ jobId } = await act(ctx, a, { action: 'fit', movieId: show.movie.id }));
  } catch (e) {
    if (e.code === 'DUPLICATE_JOB') return followWhatIsThere(ctx, a);
    throw await told(ctx, a, e);
  }
  if (ctx.flags['no-wait']) return leaveRunning(ctx, a, jobId);
  return printShow(ctx, await followMovieJob(ctx, { address: a, jobId }));
}

/**
 * The last job was this very request, and what it was paid for is there, although the job itself ended failed (it was
 * cancelled, or putting the movie together did not work). The ledger keeps no failed job, so this is asked here.
 */
function delivered(show, stage, shot) {
  const job = show.job;
  if (!job || job.status !== 'failed' || job.stage !== stage || String(job.shot) !== String(shot)) return false;
  return (job.steps || []).some((s) => s.status === 'completed' && s.name !== 'movie-cut');
}

/** Words for the server, as it will keep them. */
function wordsFlag(ctx, name) {
  const v = ctx.flags[name];
  if (v === undefined) return undefined;
  const words = oneLine(v);
  if (words.length > WORDS_MAX) throw usage(`--${name} is at most ${WORDS_MAX} characters (this is ${words.length})`);
  return words;
}

// ---------------------------------------------------------------------------
// the commands
// ---------------------------------------------------------------------------

const ADDRESS = Object.freeze([{ name: 'scene-or-branch-address', required: true }]);

const movieShow = {
  name: 'movie show',
  summary: 'FREE: the movie at the start of a scene: where it stands, its idea, its 3 pictures with what our check doubted, the End as a phone cuts it, the prices now, and for a finished movie its links (phones, computers, stills) and how the scene begins (which of the two ways, and the second its first words start)',
  cost: 'free',
  scope: 'read',
  args: ADDRESS,
  flags: [],
  examples: ['wg movie show branch:ember-vale/act1_ch1/Main-1/3#0'],
  async run(ctx) {
    return printShow(ctx, await loadShow(ctx, pathFrom(ctx)));
  },
};

const moviePictures = {
  name: 'movie pictures',
  summary: `PAID: the 3 pictures of a movie for the start of a scene (${MOVIES.pictures}; ${MOVIES.prices.picture} for each one still missing). --shot paints one of them again (${MOVIES.prices.picture}); --shot end paints the scene's own picture taller for phones (${MOVIES.prices.end}). You look at them, then wg movie make films them. --new starts over with new ones`,
  cost: 'charged',
  scope: 'generate',
  args: ADDRESS,
  flags: [
    { name: 'about', type: 'string', summary: `what we should see, in a sentence (at most ${WORDS_MAX} characters; left out: taken from your story)` },
    { name: 'shot', type: 'string', choices: ['1', '2', '3', 'end'], summary: 'paint only this one again' },
    { name: 'change', type: 'string', summary: 'with --shot: what should be different' },
    ...PAID_FLAGS,
  ],
  examples: [
    'wg movie pictures branch:ember-vale/act1_ch1/Main-1/3#0 --quote',
    `wg movie pictures branch:ember-vale/act1_ch1/Main-1/3#0 --about "goblins drag you through the snow to the castle"`,
    `wg movie pictures branch:ember-vale/act1_ch1/Main-1/3#0 --shot 2 --change "no letters on the gate"`,
  ],
  async run(ctx) {
    const { shot } = ctx.flags;
    const about = wordsFlag(ctx, 'about');
    const change = wordsFlag(ctx, 'change');
    if (change !== undefined && !shot) throw usage('--change is about one picture: add --shot 1, 2, 3 or end');
    if (about !== undefined && shot) throw usage('--about is the idea of a whole movie; for one picture use --change');
    const a = pathFrom(ctx);
    const at = formatAddress(a);
    const show = await loadShow(ctx, a);
    if (isWorking(show)) return followOpenJob(ctx, a, show);
    const base = { campaignName: a.campaign, sceneId: show.sceneId, branchIndex: a.branchIndex, stage: 'pictures' };
    const movie = show.movie && show.movie.kind === 'made' && show.movie.shots.length ? show.movie : null;

    if (shot) {
      if (!ctx.flags.new && delivered(show, 'pictures', shot)) {
        ctx.out.diag('info', 'IDEMPOTENT_RERUN', 'This picture is there and paid for; not paying again. Use --new for another one.');
        ctx.out.cost({ charged: 0 });
        return printShow(ctx, show);
      }
      const one = shotIn(show, shot);
      const free = one ? one.freePicture : movie && movie.end.free;
      if (freeAtZero(ctx, show, free)) return redo(ctx, a, show, { shot, what: 'picture', change });
      return payFor(ctx, a, {
        show,
        config: { ...base, shot: shot === 'end' ? shot : Number(shot), ...(movie ? { movieId: movie.id } : {}), ...(change !== undefined ? { change } : {}) },
        // a taller picture is of one painting: after a repaint the same words ask for a new one
        keyExtra: shot === 'end' && movie ? { painting: movie.end.painting } : undefined,
        what: shot === 'end' ? `the scene's picture made taller for phones, for the movie at the start of ${at}` : `picture ${shot} of the movie at the start of ${at}`,
        after: free ? ['Free once, because our check doubted it.'] : [],
      });
    }

    const fresh = !!ctx.flags.new;
    if (movie && !fresh) {
      if (!show.prices.pictures) {
        ctx.out.diag('info', 'HAS_PICTURES', 'This scene already has 3 pictures. --new makes new ones.');
        ctx.out.cost({ charged: 0 });
        return printShow(ctx, show);
      }
      // a missing picture belongs to the idea it was planned with: other words would be paid for and not used
      if (about && about !== movie.about) throw usage(`This movie has its idea already. Leave --about out to paint what is missing (${credits(show.prices.pictures)}), or add --new to start over with yours (${show.prices.fresh}).`);
    }
    const missing = movie && !fresh ? movie.shots.filter((s) => !s.picture).length : 3;
    const now = fresh ? show.prices.fresh : show.prices.pictures;
    const film = fresh ? MOVIES.movie : show.prices.make;
    const short = typeof show.balance === 'number' && show.balance >= now && show.balance < now + film;
    return payFor(ctx, a, {
      show,
      config: { ...base, ...(about && !(movie && !fresh) ? { about } : {}), ...(fresh ? { fresh: true } : {}) },
      // the path itself (its number can come to mean another one), and the video of their own, or the one made by hand,
      // that this one comes after: neither may find the job of an earlier movie
      keyExtra: { path: show.branchId, after: !movie && show.movie ? show.movie.id : null },
      what: `${missing} picture${missing === 1 ? '' : 's'} for a movie at the start of ${at}`,
      after: [
        `The movie itself is ${film} more. You decide after you have seen the pictures.`,
        ...(short ? [`You have ${show.balance}. That is enough for the pictures, not for the movie.`] : []),
      ],
    });
  },
};

const movieMake = {
  name: 'movie make',
  summary: `PAID: film the movie from its pictures (${MOVIES.movie}; ${MOVIES.prices.clip} for each shot not filmed yet) and put it together, about 24 seconds, for phones and computers. --shot films one shot again (${MOVIES.prices.clip}). When only putting it together is missing (a repainted scene, new music, or it did not work) it is free and runs at once. It is not in the game until wg movie place`,
  cost: 'charged',
  scope: 'generate',
  args: ADDRESS,
  flags: [
    { name: 'shot', type: 'string', choices: ['1', '2', '3'], summary: 'film only this one again (from its picture as it is now)' },
    { name: 'change', type: 'string', summary: 'with --shot: what should be different' },
    ...PAID_FLAGS,
  ],
  examples: [
    'wg movie make branch:ember-vale/act1_ch1/Main-1/3#0 --quote',
    `wg movie make branch:ember-vale/act1_ch1/Main-1/3#0`,
    `wg movie make branch:ember-vale/act1_ch1/Main-1/3#0 --shot 2 --change "the torches pass slower"`,
  ],
  async run(ctx) {
    const { shot } = ctx.flags;
    const change = wordsFlag(ctx, 'change');
    if (change !== undefined && !shot) throw usage('--change is about one shot: add --shot 1, 2 or 3');
    const a = pathFrom(ctx);
    const at = formatAddress(a);
    const show = await loadShow(ctx, a);
    if (isWorking(show)) return followOpenJob(ctx, a, show);
    const movie = show.movie && show.movie.kind !== 'hand' ? show.movie : null;
    const one = shot ? shotIn(show, shot) : null;
    const base = { campaignName: a.campaign, sceneId: show.sceneId, branchIndex: a.branchIndex, stage: 'movie', ...(movie ? { movieId: movie.id } : {}) };

    const again = one && !ctx.flags.new && delivered(show, 'movie', shot) && (change === undefined || change === one.change);
    if (movie && (again || !shot)) {
      if (TO_FIT.includes(show.state)) return fit(ctx, a, show);
      if (again || ['ready', 'taken-out', 'placed'].includes(show.state)) {
        ctx.out.diag('info', 'NOTHING_TO_MAKE', again ? 'This shot is filmed and paid for; not paying again. Use --new to film it once more.' : 'This movie is already made. --shot 1, 2 or 3 films one shot again.');
        ctx.out.cost({ charged: 0 });
        return printShow(ctx, show);
      }
    }
    if (shot) {
      if (freeAtZero(ctx, show, one && one.freeClip)) return redo(ctx, a, show, { shot, what: 'clip', change });
      return payFor(ctx, a, {
        show,
        config: { ...base, shot: Number(shot), ...(change !== undefined ? { change } : {}) },
        keyExtra: { picture: one ? one.pictureId : null }, // a new picture is a new shot to film
        what: `shot ${shot} of the movie at the start of ${at}`,
        after: one && one.freeClip ? ['Free once, because our check doubted it.'] : [],
      });
    }
    return payFor(ctx, a, { show, config: base, keyExtra: { makeKey: movie ? movie.makeKey : null }, what: `the movie at the start of ${at}` });
  },
};

const movieKeep = {
  name: 'movie keep',
  summary: 'FREE: back to the picture or the shot that was there before the last change (--shot 1, 2, 3 or end). Nothing is thrown away: --newer takes up the new one again',
  cost: 'free',
  scope: 'edit',
  args: ADDRESS,
  flags: [{ name: 'shot', type: 'string', choices: ['1', '2', '3', 'end'], summary: 'which one (required)' }, { name: 'newer', type: 'boolean', summary: 'the other way: back to the new one that keep put aside' }],
  examples: ['wg movie keep branch:ember-vale/act1_ch1/Main-1/3#0 --shot 2'],
  async run(ctx) {
    const { shot } = ctx.flags;
    if (!shot) throw usage('wg movie keep needs --shot 1, 2, 3 or end');
    const a = pathFrom(ctx);
    const show = await loadShow(ctx, a);
    if (!show.movie) throw noMovie(a, show);
    try {
      await act(ctx, a, { action: 'keep', movieId: show.movie.id, shot: shot === 'end' ? shot : Number(shot), ...(ctx.flags.newer ? { newer: true } : {}) });
    } catch (e) { throw await told(ctx, a, e); }
    ctx.out.cost({ credits: 0, free: true });
    return printShow(ctx, await loadShow(ctx, a));
  },
};

const noMovie = (a, show) => new CliError(EXIT.VALIDATION, 'NOT_READY', 'This scene has no finished movie yet.', { data: { address: formatAddress(a), state: show.state }, next: nextFor(a, show) });

/** What `place` puts into the game, { movieId, cutId? }, or null when there is nothing. Without a cutId the server takes today's. */
function toPlace(show, id) {
  const { movie, earlier, sibling } = show;
  if (id && !(movie && movie.id === id)) {
    if (earlier && earlier.id === id) return { movieId: id, cutId: earlier.cutId };
    if (sibling && sibling.movieId === id) return { movieId: id, cutId: sibling.cutId };
    return { movieId: id };
  }
  if (movie) return movie.cutId || id ? { movieId: movie.id } : null;
  return earlier ? { movieId: earlier.id, cutId: earlier.cutId } : null;
}

const moviePlace = {
  name: 'movie place',
  summary: 'FREE: put the finished movie into the game (or put back the one that was taken out). In a published world players see it now. Undo: wg movie remove, or wg revert <batchId>',
  cost: 'free',
  scope: 'edit',
  args: ADDRESS,
  flags: [{ name: 'movie', type: 'string', summary: 'another movie of this scene, by its id from wg movie show (an earlier one, or another path\'s)' }],
  examples: ['wg movie place branch:ember-vale/act1_ch1/Main-1/3#0'],
  async run(ctx) {
    const a = pathFrom(ctx);
    const { movie: id } = ctx.flags;
    const show = await loadShow(ctx, a);
    ctx.out.cost({ credits: 0, free: true });
    if (show.current && !show.olderInGame && (!id || (show.movie && show.movie.id === id))) {
      ctx.out.diag('info', 'ALREADY_PLACED', 'This movie is in the game already: nothing was changed.');
      return printShow(ctx, show);
    }
    const what = toPlace(show, id);
    if (!what) throw noMovie(a, show);
    let r;
    try {
      r = await act(ctx, a, { action: 'place', ...what });
    } catch (e) { throw await told(ctx, a, e); }
    return { ...printShow(ctx, await loadShow(ctx, a), { head: 'Done. The scene now opens with your movie.' }), batchId: r.batchId || null };
  },
};

const movieRemove = {
  name: 'movie remove',
  summary: 'FREE: take the movie out of the game. The scene opens the normal way again, and wg movie place puts it back',
  cost: 'free',
  scope: 'edit',
  args: ADDRESS,
  flags: [],
  examples: ['wg movie remove branch:ember-vale/act1_ch1/Main-1/3#0'],
  async run(ctx) {
    const a = pathFrom(ctx);
    const show = await loadShow(ctx, a);
    ctx.out.cost({ credits: 0, free: true });
    if (!show.current) {
      ctx.out.diag('info', 'NOT_IN_THE_GAME', 'No movie is in the game here: nothing was changed.');
      return printShow(ctx, show);
    }
    let r;
    try {
      r = await act(ctx, a, { action: 'remove' });
    } catch (e) { throw await told(ctx, a, e); }
    const after = await loadShow(ctx, a);
    const back = after.earlier ? [putBack(formatAddress(a), after)] : [];
    return { ...printShow(ctx, after, { head: 'The scene opens the normal way again. You can put it back.', next: back }), batchId: r.batchId || null };
  },
};

/**
 * A place was just repainted: whether its movie still ends on the old picture (media.js, after wg image regen). A free look on
 * the side of a paid command: a server without movies, or one that does not answer, never fails that command.
 */
async function movieAfterRepaint(ctx, a) {
  if (a.kind !== 'branch' && !(a.kind === 'section' && a.sectionIndex === 0)) return;
  const show = await loadShow(ctx, a, { retries: 0 }).catch(() => null);
  if (!show || show.state !== 'old-ending') return;
  const at = formatAddress({ ...a, kind: 'branch' });
  ctx.out.diag('info', 'MOVIE_OLD_ENDING', 'Your movie still ends on the old picture.', at);
  ctx.out.next(`wg movie make ${at}`);
}

module.exports = [movieShow, moviePictures, movieMake, movieKeep, moviePlace, movieRemove];
Object.assign(module.exports, { JOB_TYPE, WORKING, printShow, followMovieJob, loadShow, pathFrom, movieAddressOf, movieAfterRepaint });
