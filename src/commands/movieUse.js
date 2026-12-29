'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { CliError, EXIT, usage } = require('../exit');
const { formatAddress } = require('../address');
const { WB, addr } = require('../resolve');
const { ledgerGet, ledgerPut } = require('../config');
const { sleepSeconds } = require('../util');

/**
 * wg movie use <address> <file.mp4> --i-may-use-it     FREE, only admins for now
 *   A video of your own as the movie at the start of a scene. The file goes to the server in pieces (PUT
 *   author/scene-movie-piece), which makes it ready for phones and computers, lets it sink into the dark at its end and
 *   brings the scene's picture up out of it. Like a made movie it waits beside the scene until wg movie place.
 *
 * Whether you may is asked before the file is opened, and what it is before anything of it is sent. The same command again
 * follows the job that is at work, and does not send the same file twice (--new does).
 */
const ROUTE = `${WB}/author/scene-movie`;
const PIECES = `${WB}/author/scene-movie-piece`;
const PIECE_TIMEOUT_MS = 5 * 60 * 1000;
const TRIES = 3;
/** The states with a job at work: it is followed, nothing is sent. */
const WORKING = Object.freeze(['painting', 'filming', 'cutting', 'paused', 'preparing']);

/** An MP4 or MOV by what is in it: "ftyp" at byte 4. The server's own rule (lib/sceneMovie/uploadFile.js; a test compares). */
function looksLikeVideo(bytes) {
  return !!bytes && bytes.length >= 12 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
}

/** The file, opened: { fd, size, print }. Only a real file, never a link to one. */
function openVideo(ctx, name) {
  const at = path.resolve(ctx.cwd, name);
  if (!/\.(mp4|mov)$/i.test(at)) throw usage('wg movie use takes a .mp4 or .mov file');
  let stat;
  try { stat = fs.lstatSync(at); } catch { throw usage(`There is no file ${name}`); }
  if (!stat.isFile()) throw usage(`${name} is not a file`);
  const fd = fs.openSync(at, 'r');
  try {
    const { size } = fs.fstatSync(fd);
    const head = Buffer.alloc(12);
    fs.readSync(fd, head, 0, 12, 0);
    if (size < 12 || !looksLikeVideo(head)) throw usage('This file is not an MP4 or MOV video.');
    const hash = crypto.createHash('sha256');
    const part = Buffer.alloc(1 << 20);
    for (let from = 0; from < size;) {
      const got = fs.readSync(fd, part, 0, part.length, from);
      if (!got) break;
      hash.update(part.subarray(0, got));
      from += got;
    }
    return { fd, size, print: hash.digest('hex') };
  } catch (e) {
    fs.closeSync(fd);
    throw e;
  }
}

/** Lines that are down, and a server that is not well: worth another try. What it refused is not. */
const passing = (e) => e instanceof CliError && (e.code === 'NO_ANSWER' || (e.exit === EXIT.SERVER && e.code !== 'NOT_AVAILABLE'));

async function sendPieces(ctx, { fd, size }, { campaignName, movieId, pieceBytes, pieces }) {
  const buffer = Buffer.alloc(Math.min(size, pieceBytes));
  for (let n = 0; n < pieces; n++) {
    const got = fs.readSync(fd, buffer, 0, Math.min(pieceBytes, size - n * pieceBytes), n * pieceBytes);
    for (let tried = 1; ; tried++) {
      try {
        await ctx.api().put(PIECES, buffer.subarray(0, got), { query: { campaignName, movieId, n: String(n) }, timeoutMs: PIECE_TIMEOUT_MS });
        break;
      } catch (e) {
        if (!passing(e)) throw e;
        if (tried >= TRIES) {
          throw new CliError(EXIT.SERVER, 'NETWORK', `The upload stopped at piece ${n + 1} of ${pieces}: the server could not be reached. Nothing was charged. Run the same command again.`, { next: [ctx.rerun()] });
        }
        await sleepSeconds(tried * 2, ctx.env);
      }
    }
    ctx.log(`Uploading… ${Math.floor(((n + 1) / pieces) * 100)}%`);
  }
}

const movieUse = {
  name: 'movie use',
  summary: 'FREE, only admins for now: a video of your own as the movie at the start of a scene (MP4 or MOV, 3 to 60 seconds, up to 200 MB; upright is best for phones). At its end the scene\'s picture comes up out of the dark, and the game starts there. It is not in the game until wg movie place',
  cost: 'free',
  scope: 'edit',
  args: [{ name: 'scene-or-branch-address', required: true }, { name: 'file.mp4', required: true }],
  flags: [{ name: 'i-may-use-it', type: 'boolean', summary: 'you made this video, or you may use it (required)' }],
  examples: ['wg movie use branch:ember-vale/act1_ch1/Main-1/3#0 opening.mp4 --i-may-use-it'],
  // `parts`: for tests; the app's own are movie.js
  async run(ctx, parts = {}) {
    const { followMovieJob, printShow } = parts.movie || require('./movie');
    if (!ctx.flags['i-may-use-it']) throw usage('Say that you made this video, or may use it: add --i-may-use-it');
    const a = addr(ctx, ctx.args[0], ['branch', 'scene']);
    const address = { campaignName: a.campaign, mapName: a.mapName, questId: a.questId, sceneNumber: Number(a.sceneNumber), branchIndex: Number(a.branchIndex) || 0 };
    const post = (body) => ctx.api().post(ROUTE, { ...address, ...body });
    const load = () => ctx.api().get(ROUTE, { query: address });
    const wait = async (jobId) => {
      if (!ctx.flags['no-wait']) return printShow(ctx, await followMovieJob(ctx, { address, jobId }));
      ctx.exit = EXIT.RUNNING;
      ctx.out.next(`wg jobs watch ${jobId}`);
      return { ...printShow(ctx, await load()), jobId };
    };

    const show = await load();
    if (!show.available) throw new CliError(EXIT.SERVER, 'NOT_AVAILABLE', 'Movies are turned off right now.');
    if (!show.mayUpload) {
      throw new CliError(EXIT.SCOPE, 'UPLOADS_NOT_ALLOWED',
        'Only admins can use their own video for now. If you are one: sign in again with wg login and tick Admin, or upload it in the builder.', { next: ['wg login'] });
    }
    ctx.out.cost({ credits: 0, free: true });
    if (show.job && WORKING.includes(show.state)) {
      ctx.out.diag('info', 'DUPLICATE_JOB', `This scene's movie is already being made (job ${show.job.jobId}): watching it, nothing was sent.`);
      return wait(show.job.jobId);
    }

    const file = openVideo(ctx, ctx.args[1]);
    try {
      const key = `movie-use:${crypto.createHash('sha256').update(`${ctx.auth().api}|${formatAddress(a)}|${file.print}`).digest('hex')}`;
      const known = ctx.flags.new ? null : ledgerGet(ctx.env, key);
      if (known && show.movie && show.movie.id === known.movieId) {
        ctx.out.diag('info', 'IDEMPOTENT_RERUN', 'This video is this scene\'s movie already; not sending it again. --new sends it once more.');
        return printShow(ctx, show);
      }
      const { movieId, pieceBytes, pieces } = await post({ action: 'upload-start', size: file.size, mayUse: true });
      let jobId;
      try {
        await sendPieces(ctx, file, { campaignName: address.campaignName, movieId, pieceBytes, pieces });
        ({ jobId } = await post({ action: 'upload-finish', movieId }));
      } catch (e) {
        // the scene's card would go on saying "Uploading" for ten minutes
        await ctx.api().del(PIECES, undefined, { query: { campaignName: address.campaignName, movieId } }).catch(() => {});
        throw e;
      }
      ledgerPut(ctx.env, key, { movieId, jobId });
      return await wait(jobId);
    } finally {
      fs.closeSync(file.fd);
    }
  },
};

module.exports = [movieUse];
module.exports.looksLikeVideo = looksLikeVideo;
