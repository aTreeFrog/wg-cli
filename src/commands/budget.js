'use strict';

const { CliError, EXIT, usage } = require('../exit');
const { addr } = require('../resolve');
const { apiOrigin, ledgerGet, ledgerPut } = require('../config');

const {
  SITE, ALL, WAIT_S, MAX_CREDITS, ASK_ONCE, ADD_UP, NOT_AGAIN, moneyOf, answered, leftOf, isOpen, saidNo, on, allowed, moneyLines, credits, askCommand, waitCommand, buyCommand,
} = require('../budget');
const { safeToOpen, openBrowser, byPerson, waitForPerson } = require('../browser');

const NO_OPEN = { name: 'no-open', type: 'boolean', summary: 'do not open the page in a browser' };
const WAIT = { name: 'wait', type: 'boolean', summary: `wait for them (piped: ${WAIT_S.piped} s, then exit 5: run it again)` };

const wholeNumber = (n, name) => {
  if (!Number.isInteger(n) || n < 1 || n > MAX_CREDITS) throw usage(`--${name} is a whole number from 1 to ${MAX_CREDITS}. ${ADD_UP}`);
  return n;
};
const site = (ctx) => apiOrigin(ctx.auth().api) || SITE;

// ---------------------------------------------------------------------------
// wg budget: more credits for this sign-in
// ---------------------------------------------------------------------------

/** { world, title, ask, allowed, left, balance, short }: what every answer of wg budget holds. world null: every world. */
function view(m, { url } = {}) {
  const open = isOpen(m);
  return {
    world: m.world,
    title: m.title || null,
    ask: m.ask ? { credits: m.ask.credits, state: m.ask.answer || (m.buying ? 'buying' : 'waiting'), ...(open ? { url: url || m.ask.url } : {}) } : null,
    allowed: answered(m) ? { limit: m.limit, left: m.left, ...(m.askFirst ? { askFirst: true } : {}) } : null,
    ...(answered(m) ? { left: leftOf(m).left } : {}),
    balance: m.balance,
    short: open ? Math.max(0, m.ask.credits - (m.balance || 0)) : 0,
  };
}

const notHere = (ctx, m) => new CliError(EXIT.NEEDS_HUMAN, 'BUDGETS_NOT_HERE',
  `This site cannot be asked yet. Tell your human each price (--quote) and wait for their yes. They can raise the daily cap in Account, Connected tools, and buy credits at ${site(ctx)}/pricing.`,
  { data: { world: m.world, ask: null, allowed: null, balance: m.balance }, next: ['wg credits'] });

/** Their answer, or null while there is none. */
function settled(ctx, m, asked) {
  // enough was allowed in another way meanwhile (Account, Connected tools)
  if (isOpen(m) && !(asked && answered(m) && m.left >= asked)) return null;
  if (saidNo(m)) {
    throw new CliError(EXIT.TOKEN_CAP, 'BUDGET_REFUSED', m.left > 0
      ? `They said no to more. You may still use the ${m.left} that ${m.left === 1 ? 'is' : 'are'} left. After that keep writing, and ${NOT_AGAIN}.`
      : `They said no. Keep writing, it costs next to nothing, and ${NOT_AGAIN}.`, { data: view(m), next: [], told: true });
  }
  if (!(m.left > 0)) {
    throw new CliError(EXIT.TOKEN_CAP, 'BUDGET_USED_UP', `Nothing is asked right now, and the ${m.limit} you may use${on(m)} are used up. ${ASK_ONCE}`, { data: view(m), next: [askCommand(m)], told: true });
  }
  const smaller = !isOpen(m) && asked && m.limit < asked;
  const line = smaller ? `Yes, but ${m.limit}, not ${asked}. Make what matters most, and ${NOT_AGAIN}.` : `Yes: up to ${credits(m.left)}${on(m)}. Go on.`;
  ctx.out.human = `${line} You have ${m.balance}.`;
  ctx.out.diag('info', smaller ? 'BUDGET_SMALLER' : 'BUDGET_YES', line);
  return view(m);
}

const budget = {
  name: 'budget',
  summary: 'FREE: how many credits this sign-in may still use, and with --credits N the one question for more. Your human answers it on the website, and can buy credits there. It is a limit, never a charge. Normally they have said it at wg login; ask when it is used up. With a world: only for that world',
  cost: 'free',
  scope: 'read',
  args: [{ name: 'world', required: false }],
  flags: [
    { name: 'credits', type: 'number', summary: `ask for this many, 1 to ${MAX_CREDITS}: everything still to come, plus a tenth for retries`, hint: ADD_UP },
    WAIT,
    NO_OPEN,
  ],
  examples: ['wg budget', 'wg budget --credits 300', 'wg budget --wait'],
  async run(ctx) {
    const { flags } = ctx;
    const world = ctx.args[0] === undefined ? null : addr(ctx, ctx.args[0]).campaign;
    const read = async () => {
      const me = await ctx.api().get('/api/cli/whoami');
      return moneyOf(me, world, { own: !!world });
    };
    let m = await read();
    if (!m.here) throw notHere(ctx, m);
    let asked = m.ask ? m.ask.credits : null;

    if (flags.credits !== undefined) {
      asked = wholeNumber(flags.credits, 'credits');
      let r;
      try {
        r = await ctx.api().post('/api/cli/budget', { ...(world ? { world } : {}), credits: asked });
      } catch (e) {
        if (e instanceof CliError && e.code === 'BUDGETS_DISABLED') throw notHere(ctx, m);
        throw e;
      }
      m = { ...m, title: r.title || m.title, balance: r.balance };
      if (r.covered) {
        const short = Math.max(0, asked - r.balance);
        const say = `You may use that much already: ${r.budget.left} of ${r.budget.limit} left. ${short ? `The account has only ${r.balance}: they can buy more.` : 'Go on.'}`;
        ctx.out.diag('info', 'BUDGET_COVERED', say);
        ctx.out.human = say;
        if (short) ctx.out.next(buyCommand(asked));
        return { ...view({ ...m, limit: r.budget.limit, left: r.budget.left, askFirst: false, ask: null }), short };
      }
      m = { ...m, ask: { credits: asked, answer: null, url: r.ask.url } };
      const link = r.ask.url;
      const linkOk = safeToOpen(link, ctx.auth().api);
      // the same question again keeps its page: it is not opened twice
      const opened = r.ask.isNew && linkOk && !flags['no-open'] ? openBrowser(link, ctx.env, ctx.auth().api) : false;
      if (!(flags.wait || byPerson(ctx))) {
        ctx.exit = EXIT.NEEDS_HUMAN;
        ctx.out.diag('info', 'BUDGET_PENDING', `Give your human this link: ${link}. Only they can answer. It asks for ${credits(asked)}${on(m)}; they have ${r.balance}${r.balance < asked ? ' and can buy more there' : ''}.`);
        ctx.out.next(waitCommand(m));
        return { ...view(m), browserOpened: opened };
      }
      ctx.log(byPerson(ctx) ? `Answer here: ${link}` : `Your human answers here: ${link}`);
    } else if (!flags.wait) {
      ctx.out.human = [`Allowed${on(m)}: ${allowed(m)}. You have ${credits(m.balance)}.`, ...(isOpen(m) ? [`Asked for ${credits(m.ask.credits)}, no answer yet: ${m.ask.url}`] : [])].join('\n');
      if (isOpen(m)) ctx.out.next(waitCommand(m));
      return view(m);
    } else if (!m.ask && !(m.left > 0)) {
      // (with credits to use the answer is there: nobody has to be asked, or they allowed it in Account)
      throw usage('Nothing has been asked yet', { next: [askCommand({ world })] });
    }

    const done = await waitForPerson(ctx, async () => {
      m = await read();
      if (!m.here) throw notHere(ctx, m); // switched off meanwhile
      return settled(ctx, m, asked);
    });
    if (done) return done;
    throw new CliError(EXIT.TIMEOUT, 'TIMEOUT', `${m.buying ? 'They said yes and are buying credits' : 'No answer yet'}. The link still works: ${m.ask.url}`, { data: view(m), next: [waitCommand(m)] });
  },
};

// ---------------------------------------------------------------------------
// wg credits: what is there, and buying more
// ---------------------------------------------------------------------------

/** What `wg credits --wait` compares with: the account when the page to buy was given out. */
const buyKey = (ctx) => `buy:${site(ctx)}`;
/** The page is not opened again when it was asked for a moment ago. */
const SAME_PAGE_MS = 10 * 60 * 1000;

/** The page with the packs. A site from before it has them on its pricing page. */
function buyPage(ctx, me, need) {
  const { buyUrl: url } = moneyOf(me);
  if (!url) return `${site(ctx)}/pricing`;
  return need ? `${url}${url.includes('?') ? '&' : '?'}need=${need}` : url;
}

/** { credits, balance } of what was bought since `from`, or null. A site from before `lastBought` only shows the total. */
function boughtSince(me, from) {
  const c = me.credits || {};
  const last = c.lastBought;
  if (last) return last.at !== from.last ? last.credits : null;
  return c.lastBought === undefined && c.total > from.total ? c.total - from.total : null;
}

const accountCredits = {
  name: 'credits',
  aliases: ['balance'],
  summary: 'Credits on the account and how many of them this sign-in may still use. --buy gives the page where your human buys more (Stripe takes the card there, never the CLI) and waits until they are there',
  cost: 'free',
  scope: 'read',
  flags: [
    { name: 'buy', type: 'boolean', summary: 'the page with the credit packs' },
    { name: 'need', type: 'number', summary: 'with --buy: the credits for everything still to come, so that the page offers one pack for all of it', hint: ADD_UP },
    WAIT,
    NO_OPEN,
  ],
  examples: ['wg credits', 'wg credits --buy', 'wg credits --wait'],
  async run(ctx) {
    const { flags } = ctx;
    const need = flags.need === undefined ? null : wholeNumber(flags.need, 'need');
    const read = () => ctx.api().get('/api/cli/whoami');
    const me = await read();
    const total = me.credits ? me.credits.total : 0;
    const page = buyPage(ctx, me, need);
    if (!flags.buy && !flags.wait) return overview(ctx, me, page);

    let from = ledgerGet(ctx.env, buyKey(ctx));
    const again = !!from && Date.now() - new Date(from.at).getTime() < SAME_PAGE_MS;
    if (flags.buy || !from) {
      from = { last: (me.credits && me.credits.lastBought && me.credits.lastBought.at) || null, total };
      ledgerPut(ctx.env, buyKey(ctx), from);
    }
    const linkOk = safeToOpen(page, ctx.auth().api);
    const opened = flags.buy && linkOk && !flags['no-open'] && (byPerson(ctx) || !again) ? openBrowser(page, ctx.env, ctx.auth().api) : false;
    if (flags.buy && !(flags.wait || byPerson(ctx))) {
      ctx.exit = EXIT.NEEDS_HUMAN;
      const missing = need === null ? 0 : Math.max(0, need - total);
      ctx.out.diag('info', 'CREDITS_PENDING', `Give your human this link: ${page}. They choose a pack and pay there; you never see the card. The account has ${total}${missing ? `, and ${missing} ${missing === 1 ? 'is' : 'are'} missing` : ''}.`);
      ctx.out.next('wg credits --wait');
      return { url: page, credits: me.credits, browserOpened: opened };
    }
    if (flags.buy) ctx.log(byPerson(ctx) ? `Choose a pack here: ${page}` : `Your human buys here: ${page}`);

    const bought = await waitForPerson(ctx, async () => {
      const now = await read();
      const n = boughtSince(now, from);
      return n === null ? null : { me: now, credits: n };
    });
    if (!bought) throw new CliError(EXIT.TIMEOUT, 'TIMEOUT', `Nothing bought yet. The link still works: ${page}`, { data: { url: page, credits: me.credits }, next: ['wg credits --wait'] });
    const m = moneyOf(bought.me);
    const line = `+${credits(bought.credits)}. You have ${m.balance}.`;
    ctx.out.diag('info', 'CREDITS_ADDED', `${line}${m.here ? ` Allowed: ${allowed(m)}.` : ''}`);
    ctx.out.human = `${line}${m.here ? `\nAllowed: ${allowed(m)}.` : ''}`;
    return { ...overview(ctx, bought.me, buyPage(ctx, bought.me, null), { human: false }), bought: bought.credits };
  },
};

/** wg credits without a flag. */
function overview(ctx, me, page, { human = true } = {}) {
  const t = me.token || null;
  const m = moneyOf(me);
  const total = me.credits ? me.credits.total : 0;
  const leftToday = m.cap === null ? null : Math.max(0, m.cap - m.spentToday);
  const may = answered(m) ? m.left : leftToday;
  const now = !m.spends ? 0 : may === null ? total : Math.min(total, may);
  if (human) ctx.out.human = [...moneyLines(me), `Buy more: ${page}`].join('\n');
  return {
    credits: me.credits,
    ...(m.here ? {
      allowed: answered(m) ? { limit: m.limit, left: m.left, ...(m.askFirst ? { askFirst: true } : {}) } : null,
      left: now,
      // a world with an answer of its own: `left` is for the others
      worlds: t.budgets.filter((b) => b.world !== ALL && typeof b.limit === 'number').map((b) => ({ world: b.world, title: b.title, limit: b.limit, left: b.left })),
    } : {}),
    // nobody has said how many: the sign-in's daily cap holds
    token: t ? { id: t.id, name: t.name, ...(answered(m) ? {} : { dailyCreditCap: m.cap, spentToday: m.spentToday, leftToday }) } : null,
    canSpendNow: now, // what 0.1.3 calls it
    url: page,
  };
}

module.exports = [budget, accountCredits];
