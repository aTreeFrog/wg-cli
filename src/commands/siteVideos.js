'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { CliError, EXIT, usage } = require('../exit');
const { WB } = require('../resolve');
const { plural, shellQuote, sleepSeconds } = require('../util');
const { readMp4 } = require('../snapshots/siteFilms/mp4');

/**
 * wg site videos: the videos of the site's public page /media, without a deployment (n239). FREE, admins only.
 *   wg site videos | add | edit | hide | show | top | remove
 *
 * What a video is (wide or upright, how long, whether every browser plays it) is read out of the file itself before anything is
 * sent. The files go to the server in pieces (PUT site-videos-piece), and the server looks at them once more. The rules and
 * their words are the server's: lib/siteFilms/api.js.
 */
const ROUTE = `${WB}/site-videos`;
const PIECES = `${WB}/site-videos-piece`;
const PIECE_TIMEOUT_MS = 5 * 60 * 1000;
const TRIES = 3;
const MB = 1024 * 1024;
const MOST = Object.freeze({ video: 80 * MB, picture: 5 * MB });

const clock = (s) => { const n = Math.max(1, Math.round(s)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
const size = (bytes) => `${(bytes / MB).toFixed(1)} MB`;

/** Every call here: what an account without the right gets to read says how to get it. */
async function ask(ctx, method, body) {
  try {
    if (method === 'GET') return await ctx.api().get(ROUTE);
    return await ctx.api().request(method, ROUTE, { body });
  } catch (e) {
    if (e instanceof CliError && ['TOKEN_SCOPE', 'ADMIN_REQUIRED'].includes(e.code)) {
      throw new CliError(EXIT.SCOPE, e.code, 'Only an admin can change the site\'s videos, with a sign-in that has the admin scope. If you are one, sign in again and tick Admin.', {
        next: ['wg login --new --scopes read,edit,generate,admin'],
      });
    }
    throw e;
  }
}

/** The page people see. */
function pageOf(ctx, slug) {
  const u = new URL(ctx.api().api);
  if (/\.wizardsandgoblins\.ai$/.test(u.hostname)) u.hostname = 'www.wizardsandgoblins.ai';
  return `${u.origin}/media${slug ? `#${slug}` : ''}`;
}

const state = (f) => (f.hidden ? 'hidden' : f.pinned ? 'at the top' : 'on the page');
const screens = (f) => [f.wide && 'wide', f.tall && 'upright'].filter(Boolean).join(' + ');
const rowOf = (f) => `${f.slug}\n    ${f.title} · ${f.line}\n    ${clock(f.seconds)}, ${screens(f)}, ${state(f)}`;

/** The end of every change: the film, its address, and whether the page has it already. */
function changed(ctx, { film, page }, what) {
  const url = pageOf(ctx, film.slug);
  ctx.out.cost({ credits: 0, free: true });
  if (page !== 'now') ctx.out.diag('info', 'PAGE_SOON', 'The Videos page shows it within a minute.');
  ctx.out.human = `${what}\n${rowOf(film)}\n${film.hidden ? 'Not on the page: wg site videos show puts it back.' : url}`;
  return { film, url, page };
}

// ---------------------------------------------------------------------------
// the files
// ---------------------------------------------------------------------------

const PROBLEM = Object.freeze({
  mov: 'is a MOV file, and not every browser plays those: save it as an MP4',
  'not-mp4': 'is not an MP4 video',
  broken: 'is not complete, or it is damaged',
});

function statOf(ctx, name) {
  const at = path.resolve(ctx.cwd, name);
  let stat;
  try { stat = fs.statSync(at); } catch { throw usage(`There is no file ${name}`); }
  if (!stat.isFile()) throw usage(`${name} is not a file`);
  return { at, name, bytes: stat.size };
}

async function openVideo(ctx, name) {
  const file = statOf(ctx, name);
  if (file.bytes > MOST.video) throw usage(`${name} is ${size(file.bytes)}. ${MOST.video / MB} MB is the most.`);
  const fd = fs.openSync(file.at, 'r');
  let found;
  try {
    found = await readMp4(async (from, length) => {
      const b = Buffer.alloc(length);
      return b.subarray(0, fs.readSync(fd, b, 0, length, from));
    }, file.bytes);
  } finally {
    fs.closeSync(fd);
  }
  if (!found.ok) throw usage(`${name} ${PROBLEM[found.why]}.`);
  if (!found.h264) throw usage(`${name} is an MP4 many browsers cannot play (${found.codec}). Save it as H.264: ffmpeg -i ${shellQuote(name)} -c:v libx264 -pix_fmt yuv420p -c:a aac -movflags +faststart out.mp4`);
  if (!found.faststart) ctx.out.diag('info', 'STARTS_LATER', `${name} starts a little later than it could: its index is at its end. ffmpeg -i ${shellQuote(name)} -c copy -movflags +faststart out.mp4 moves it to the front.`);
  return { ...file, type: 'video/mp4', w: found.w, h: found.h, seconds: found.seconds };
}

function openPicture(ctx, name) {
  const file = statOf(ctx, name);
  if (file.bytes > MOST.picture) throw usage(`${name} is ${size(file.bytes)}. ${MOST.picture / MB} MB is the most.`);
  const head = Buffer.alloc(12);
  const fd = fs.openSync(file.at, 'r');
  try { fs.readSync(fd, head, 0, 12, 0); } finally { fs.closeSync(fd); }
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return { ...file, type: 'image/jpeg' };
  if (head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP') return { ...file, type: 'image/webp' };
  throw usage(`${name} is not a WebP or JPEG picture.`);
}

/** A frame at about one second, by ffmpeg when this computer has it; null when it has not. */
function frameOf(ctx, video, dir) {
  const run = (args) => spawnSync('ffmpeg', args, { env: ctx.env, stdio: 'ignore', windowsHide: true, timeout: 60000 });
  const out = path.join(dir, `${video.h > video.w ? 'upright' : 'wide'}.jpg`);
  const r = run(['-nostdin', '-y', '-ss', String(Math.min(1, video.seconds / 2)), '-i', video.at, '-frames:v', '1', '-vf', `scale='min(${video.h > video.w ? 1080 : 1600},iw)':-2`, '-q:v', '3', out]);
  if (r.error || r.status !== 0 || !fs.existsSync(out)) return null;
  return { at: out, name: `a frame of ${video.name}`, bytes: fs.statSync(out).size, type: 'image/jpeg', made: true };
}

/** Lines that are down, and a server that is not well: worth another try. What it refused is not. */
const passing = (e) => e instanceof CliError && (e.code === 'NO_ANSWER' || (e.exit === EXIT.SERVER && e.code !== 'NOT_AVAILABLE'));

async function send(ctx, file) {
  const { uploadId, pieceBytes, pieces } = await ask(ctx, 'POST', { action: 'upload-start', type: file.type, size: file.bytes });
  const fd = fs.openSync(file.at, 'r');
  try {
    const buffer = Buffer.alloc(Math.min(file.bytes, pieceBytes));
    for (let n = 0; n < pieces; n += 1) {
      const got = fs.readSync(fd, buffer, 0, Math.min(pieceBytes, file.bytes - n * pieceBytes), n * pieceBytes);
      for (let tried = 1; ; tried += 1) {
        try {
          await ctx.api().put(PIECES, buffer.subarray(0, got), { query: { uploadId, n: String(n) }, timeoutMs: PIECE_TIMEOUT_MS });
          break;
        } catch (e) {
          if (!passing(e)) throw e;
          if (tried >= TRIES) throw new CliError(EXIT.SERVER, 'NETWORK', `The upload of ${file.name} stopped at piece ${n + 1} of ${pieces}: the server could not be reached. Nothing is on the page. Run the same command again.`, { next: [ctx.rerun()] });
          await sleepSeconds(tried * 2, ctx.env);
        }
      }
      ctx.log(`Uploading ${file.name}: ${Math.floor(((n + 1) / pieces) * 100)}%`);
    }
    await ask(ctx, 'POST', { action: 'upload-finish', uploadId });
    return uploadId;
  } catch (e) {
    await ctx.api().del(PIECES, undefined, { query: { uploadId } }).catch(() => {});
    throw e;
  } finally {
    fs.closeSync(fd);
  }
}

// ---------------------------------------------------------------------------
// the commands
// ---------------------------------------------------------------------------

const list = {
  name: 'site videos',
  summary: 'Admins only: the videos that were added to the site\'s public page /media, in its order (the first stands large at the top), hidden ones too',
  cost: 'free',
  scope: 'admin',
  examples: ['wg site videos', 'wg site videos --json'],
  async run(ctx) {
    if (ctx.args.length) throw usage(`wg site videos has no "${ctx.args[0]}"`, { data: { commands: ['add', 'edit', 'hide', 'show', 'top', 'remove'] }, next: ['wg help site videos'] });
    const { on, films, builtIn } = await ask(ctx, 'GET');
    if (!on) ctx.out.diag('warn', 'NOT_AVAILABLE', 'Adding videos is turned off right now: the page shows only the films that came with the site.');
    ctx.out.human = `${films.length ? films.map(rowOf).join('\n') : 'No video was added yet.'}\n${plural(builtIn, 'film')} came with the site and stand below these.\n${pageOf(ctx)}`;
    if (!films.length) ctx.out.next('wg help site videos add');
    return { on, films, builtIn, url: pageOf(ctx) };
  },
};

const add = {
  name: 'site videos add',
  summary: 'Admins only: puts a video on the site\'s public page /media, without a deployment. MP4 (H.264), up to 80 MB. Give the wide one for computers and --tall for phones, or only one of them for both. It is online at once',
  cost: 'free',
  scope: 'admin',
  args: [{ name: 'wide.mp4', required: true }],
  flags: [
    { name: 'tall', type: 'string', summary: 'the same film upright, for phones (.mp4)' },
    { name: 'title', type: 'string', summary: 'its title, up to 80 letters (required); its address is made from it once' },
    { name: 'line', type: 'string', summary: 'one line under it, up to 120 letters (required)' },
    { name: 'alt', type: 'string', summary: 'what one sees, for people who cannot see the picture' },
    { name: 'poster', type: 'string', summary: 'its picture, .webp or .jpg, up to 5 MB (left out: a frame at one second, when ffmpeg is on this computer)' },
    { name: 'poster-tall', type: 'string', summary: 'a picture of its own for the upright one' },
    { name: 'pin', type: 'boolean', summary: 'keep it at the top, also when newer ones come' },
    { name: 'dry-run', type: 'boolean', summary: 'read and check the files, say what would go online; sends nothing' },
  ],
  examples: ['wg site videos add troll-wide.mp4 --tall troll-upright.mp4 --title "The snow troll stands up." --line "“You take the left half,” says Eira."', 'wg site videos add clip.mp4 --title "Roll the dice." --line "Then fall into the fight." --poster clip.webp --pin --dry-run'],
  async run(ctx) {
    const { flags } = ctx;
    if (!flags.title || !flags.title.trim()) throw usage('Give it a title: --title "…"');
    if (!flags.line || !flags.line.trim()) throw usage('Give it one line of words: --line "…"');
    const videos = { wide: await openVideo(ctx, ctx.args[0]), tall: null };
    if (flags.tall) videos.tall = await openVideo(ctx, flags.tall);
    const upright = (v) => v.h > v.w;
    // one file alone finds its own place; two in the wrong order change places
    if (!videos.tall && upright(videos.wide)) Object.assign(videos, { wide: null, tall: videos.wide });
    else if (videos.tall && upright(videos.wide) && !upright(videos.tall)) Object.assign(videos, { wide: videos.tall, tall: videos.wide });
    else if (videos.tall && upright(videos.wide) === upright(videos.tall)) throw usage(`Both videos are ${upright(videos.wide) ? 'upright' : 'wide'}. Give a wide one and an upright one, or only one.`);

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wg-site-video-'));
    try {
      const posters = { wide: null, tall: null };
      if (flags.poster) posters[videos.wide ? 'wide' : 'tall'] = openPicture(ctx, flags.poster);
      if (flags['poster-tall']) posters.tall = openPicture(ctx, flags['poster-tall']);
      for (const slot of ['wide', 'tall']) if (videos[slot] && !posters[slot]) posters[slot] = frameOf(ctx, videos[slot], dir);
      if (!posters.wide && !posters.tall) throw usage('It needs a picture: --poster <file.webp or .jpg>. (With ffmpeg on this computer, a frame of the video is taken.)');

      const { on, films } = await ask(ctx, 'GET');
      if (!on) throw new CliError(EXIT.SERVER, 'NOT_AVAILABLE', 'Adding videos is turned off right now.');
      const same = films.find((f) => f.title === flags.title.trim() && ['wide', 'tall'].every((k) => (f[k] ? f[k].bytes : 0) === (videos[k] ? videos[k].bytes : 0)));
      if (same && !flags.new) {
        ctx.out.diag('info', 'IDEMPOTENT_RERUN', 'This video is there already; not sending it again. --new adds it once more.');
        return changed(ctx, { film: same, page: 'now' }, 'There already:');
      }
      const files = Object.fromEntries([['wide', videos.wide], ['tall', videos.tall], ['posterWide', posters.wide], ['posterTall', posters.tall]].filter(([, f]) => f));
      if (flags['dry-run']) {
        const view = Object.fromEntries(Object.entries(files).map(([k, f]) => [k, { file: f.name, bytes: f.bytes, type: f.type, ...(f.w ? { w: f.w, h: f.h, seconds: Math.round(f.seconds * 10) / 10 } : {}) }]));
        ctx.out.cost({ credits: 0, free: true });
        ctx.out.human = `Would go online (nothing was sent):\n${Object.entries(view).map(([k, f]) => `  ${k.padEnd(11)} ${f.file}, ${f.w ? `${f.w}x${f.h}, ${clock(f.seconds)}, ` : ''}${size(f.bytes)}`).join('\n')}`;
        ctx.out.next(ctx.rerun([], { drop: ['dry-run'] }));
        return { dryRun: true, title: flags.title.trim(), line: flags.line.trim(), pinned: !!flags.pin, files: view };
      }
      const ids = {};
      for (const [part, file] of Object.entries(files)) ids[part] = await send(ctx, file);
      return changed(ctx, await ask(ctx, 'POST', { action: 'add', title: flags.title, line: flags.line, ...(flags.alt ? { alt: flags.alt } : {}), pinned: !!flags.pin, ...ids }), 'Online:');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  },
};

const SLUG = [{ name: 'slug', required: true }];

const edit = {
  name: 'site videos edit',
  summary: 'Admins only: other words or another file for an added video; its address stays the same',
  cost: 'free',
  scope: 'admin',
  args: SLUG,
  flags: [{ name: 'title', type: 'string', summary: 'its title' }, { name: 'line', type: 'string', summary: 'the one line under it' }, { name: 'alt', type: 'string', summary: 'what one sees, for people who cannot see the picture' },
    { name: 'wide', type: 'string', summary: 'another wide file (.mp4)' }, { name: 'tall', type: 'string', summary: 'another upright file (.mp4)' },
    { name: 'poster', type: 'string', summary: 'another picture for the wide one (.webp or .jpg)' }, { name: 'poster-tall', type: 'string', summary: 'another picture for the upright one' }],
  examples: ['wg site videos edit the-snow-troll-stands-up --line "It takes three of us."', 'wg site videos edit the-snow-troll-stands-up --tall troll-upright-2.mp4'],
  async run(ctx) {
    const words = Object.fromEntries(['title', 'line', 'alt'].filter((k) => ctx.flags[k] !== undefined).map((k) => [k, ctx.flags[k]]));
    const files = {};
    for (const slot of ['wide', 'tall']) {
      if (!ctx.flags[slot]) continue;
      files[slot] = await openVideo(ctx, ctx.flags[slot]);
      if ((files[slot].h > files[slot].w) !== (slot === 'tall')) throw usage(`${files[slot].name} is ${slot === 'tall' ? 'wide' : 'upright'}. Give it as --${slot === 'tall' ? 'wide' : 'tall'}.`);
    }
    if (ctx.flags.poster) files.posterWide = openPicture(ctx, ctx.flags.poster);
    if (ctx.flags['poster-tall']) files.posterTall = openPicture(ctx, ctx.flags['poster-tall']);
    if (!Object.keys(words).length && !Object.keys(files).length) throw usage('Say what to change: --title, --line, --alt, --wide, --tall, --poster or --poster-tall');
    const ids = {};
    if (Object.keys(files).length) {
      const { on, films } = await ask(ctx, 'GET');
      if (!on) throw new CliError(EXIT.SERVER, 'NOT_AVAILABLE', 'Adding videos is turned off right now.');
      if (!films.some((f) => f.slug === ctx.args[0])) throw new CliError(EXIT.NOT_FOUND, 'NOT_FOUND', `There is no added video "${ctx.args[0]}".`, { next: ['wg site videos'] });
      for (const [part, file] of Object.entries(files)) ids[part] = await send(ctx, file);
    }
    return changed(ctx, await ask(ctx, 'PATCH', { slug: ctx.args[0], ...words, ...ids }), 'Changed:');
  },
};

const hide = {
  name: 'site videos hide',
  summary: 'Admins only: takes an added video off the page and keeps it; show puts it back',
  cost: 'free',
  scope: 'admin',
  args: SLUG,
  examples: ['wg site videos hide the-snow-troll-stands-up'],
  run: async (ctx) => changed(ctx, await ask(ctx, 'PATCH', { slug: ctx.args[0], hidden: true }), 'Hidden:'),
};

const show = {
  name: 'site videos show',
  summary: 'Admins only: puts a hidden video back on the page',
  cost: 'free',
  scope: 'admin',
  args: SLUG,
  examples: ['wg site videos show the-snow-troll-stands-up'],
  run: async (ctx) => changed(ctx, await ask(ctx, 'PATCH', { slug: ctx.args[0], hidden: false }), 'On the page:'),
};

const top = {
  name: 'site videos top',
  summary: 'Admins only: moves an added video to the very top, large, and keeps it above newer ones; --off lets it go back to its day',
  cost: 'free',
  scope: 'admin',
  args: SLUG,
  flags: [{ name: 'off', type: 'boolean', summary: 'no longer at the top' }],
  examples: ['wg site videos top the-snow-troll-stands-up', 'wg site videos top the-snow-troll-stands-up --off'],
  run: async (ctx) => changed(ctx, await ask(ctx, 'PATCH', { slug: ctx.args[0], pinned: !ctx.flags.off }), ctx.flags.off ? 'No longer at the top:' : 'At the top:'),
};

const remove = {
  name: 'site videos remove',
  summary: 'Admins only: deletes an added video and its files for good (needs --yes; hide keeps it)',
  cost: 'free',
  scope: 'admin',
  args: SLUG,
  examples: ['wg site videos remove the-snow-troll-stands-up --yes'],
  async run(ctx) {
    const [slug] = ctx.args;
    if (!ctx.flags.yes) {
      throw new CliError(EXIT.USAGE, 'CONFIRM_DELETE', `Removing "${slug}" deletes the video and its files for good. Rerun with --yes, or hide it.`, { next: [ctx.rerun(['--yes']), `wg site videos hide ${shellQuote(slug)}`] });
    }
    const { removed, page } = await ask(ctx, 'DELETE', { slug, confirm: true });
    ctx.out.cost({ credits: 0, free: true });
    if (page !== 'now') ctx.out.diag('info', 'PAGE_SOON', 'It is gone from the Videos page within a minute.');
    ctx.out.human = `Removed: ${removed}`;
    return { removed, page };
  },
};

module.exports = [list, add, edit, hide, show, top, remove];
