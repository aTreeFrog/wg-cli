# wg: build Wizards & Goblins worlds from a terminal

`wg` is the command line for the [Wizards & Goblins](https://www.wizardsandgoblins.ai) world builder. You (or an AI agent working in a shell) write a campaign: its chapters, quests, scenes, NPCs, enemies and items. `wg` checks that it plays, and gives you a link where W&G's AI Game Master plays it.

Writing costs next to nothing: about 1 credit for every 40 scenes saved. Paintings, sounds, music, movies and the server's own AI builds cost credits. You say once, when you sign in, how many credits your agent may use, and every paid command says what it cost and what is left.

Working with an AI agent? Any agent that can run a terminal (Claude Code, GitHub Copilot, Codex …) can use `wg`. Install it, sign in, then tell your agent: "Use the wg command. Start with: wg explain workflow".

## Install
You need [Node.js](https://nodejs.org) 18 or newer and a Wizards & Goblins account.

```bash
npm i -g https://github.com/aTreeFrog/wg-cli/tarball/v0.1.8
wg --version
```

Or run it without installing: `npx -y https://github.com/aTreeFrog/wg-cli/tarball/v0.1.8 <command>`.

## Sign in
```bash
wg login
```
`wg login` opens a page on the W&G site. Check the code, choose **how many credits your agent may use** (100, 500, all you have, or "Ask me first"), and press **Let my agent in**. You can buy credits right there. What the sign-in may do, its name and its end date are behind "Change what it may do".

The sign-in is saved in `~/.wg/credentials.json` and lasts 90 days. `wg whoami` says who you are and what may be used. A second `wg login` changes nothing; `wg login --new` makes a new one.

**Sign out:** `wg logout`. On the website, **Account, Connected tools** shows every sign-in: change or stop what it may use, or revoke it.

## Your first world
Every line works as written, in an empty folder:
```bash
# the starter: the world, act 1 / chapter 1, starter items
wg create lantern-hollow --prompt "A fog-bound fishing village"
# a complete, playable first quest (an NPC, quest Main-1, scene 1), saved here to edit
wg apply --example --campaign lantern-hollow --out ops.json
# checks the story against the rules; writes nothing
wg plan ops.json
# preview the writes, then write them
wg apply ops.json --dry-run
wg apply ops.json
# does it play? every problem, with its address and the fix
wg validate lantern-hollow
# a link to play it
wg play lantern-hollow
wg publish lantern-hollow   # when it is ready: 5 credits, more for a big world; an admin's one tap puts it on the play page
```

`wg create` makes the starter: the campaign, act 1 / chapter 1 with its map pin, starter items and character templates. `wg apply --example` gives you a first quest to change: edit the words in `ops.json` and keep its shape. Read `wg explain story` once to learn how the Game Master plays a scene, and `wg flow quest:lantern-hollow/act1_ch1/Main-1` shows the story as the players meet it. Then write more with `wg quest add`, `wg scene add`, `wg section add`, `wg npc add` …, or another `wg apply` batch (`wg plan --template` gives an outline format to plan it in). Every write is moderated and versioned: `wg history` and `wg revert` undo anything.

Everything has an **address**, campaign first:
`campaign:<camp>`, `chapter:<camp>/act1_ch1`, `quest:<camp>/act1_ch1/Main-1`, `scene:<camp>/act1_ch1/Main-1/1`, `branch:<camp>/act1_ch1/Main-1/1#0`, `section:<camp>/act1_ch1/Main-1/1#0/2`, `npc:<camp>/<Name>`, `enemy:<camp>/<Name>`, `item:<camp>/equipment|attack/<Name>`.

**Numbering:** scenes count from 1, but branches (`#b`) and sections (`/s`) count from 0, so `section:<camp>/act1_ch1/Main-1/1#0/2` is the **third** section of the first branch of scene 1. `wg flow` lists every one with its address.

**Beats:** every beat in a section's `content` ends with `

DM: STOP HERE` and nothing after it.

## What makes a quest epic
`wg explain epic` is the whole recipe: the story in five plain sentences, the first minute, what a scene carries, room to talk, what comes back. Its pages: `tools` (each tool of the game, what it is for, and when to leave it), `fights` (fights, bosses, dice, games), `traps`, and `prove` (how to know it is good before you show it). Principles, with examples that are marked as examples.

```bash
# one whole epic scene to read: a choice that acts, a game with rules, a boss who changes, a kind-or-cruel moment, things that come back
wg apply --example --epic --campaign lantern-hollow --out epic.json
# what a quest still lacks, scene by scene, and what is broken; each line with its next command (free, reads only)
wg check quest:lantern-hollow/act1_ch1/Main-1
```
`wg validate` says whether a world plays, and warns of everything that will not work as it is written; `wg check` counts what makes it good: rooms, pictures, sounds, things to find, fights, faces, choices. It finds a foe nobody can fight or beat, a thing without a record and a file that is gone (exit 1), and with `--strict` what is still to write fails too. How many finds, games or choices a scene has is its story's business: those are ideas. It never reads what a text means: those questions it asks you.

`wg help` lists every command; `wg help <command>` explains one; `wg explain <topic>` covers epic, story, workflow, content, style, billing, music, moments, deeds, choices, stay, opening, echoes, shops, rooms, items, showcase, acts, games, addresses, exit-codes and limits.

## Music
Scene music is chill with no drums and no harp, and only dance and fight tracks get a beat; no track has a harp or a synth, keyboard or bell sound. The server enforces this on every track, so describe the melody, instruments, mood and setting. `wg music <scene|branch> --prompt "…"` makes a scene track (the branch's `backgroundAudio`); `--kind dance` makes a dance track for the same slot; `--kind fight` makes a fight track (`combatBackgroundAudio`); `--pair` makes and sets both. `wg music list <camp>` and `wg music use <trackId|url> <address> [--fight]` reuse a track for free. See `wg explain music`.

## Kind or cruel moments
About every other scene, give one section a `deed`: someone or something at the party's mercy (a beaten foe who yields, a captive, a frightened creature). A beat stages it, the GM notes say what follows each way, and nothing says which way is right. In play the Game Master judges what the players did; the game glows, gives XP, and the witnesses (NPCs on stage, by their exact record names) remember it in later scenes. Write one with `wg set <section> deed.setup="…" deed.kind="…" deed.cruel="…"` (the three together), `wg section add … --deed-setup … --deed-kind … --deed-cruel … --deed-witness <NPC>`, or a `Deed: … · Kind: … · Cruel: …` line in a `wg plan` outline; `deed:=null` takes it off. It pays 25 XP for kind and 30 for cruel, or what you write: `xp` for the two ways, and `best` for one kind act that costs the hero a thing they really have (the last potion offered to a dying friend). `wg validate` and `wg flow` say where a quest needs one (`FLOW_NO_DEED`). See `wg explain deeds`.

## A world that remembers
A room can ask what happened (`asks`: "How did the hero win?" with one word for each answer), and any later room can be different because of it (`echoes`: "if they did X, then Y here"). The Game Master answers in his structured reply, the word is saved once, and he is never told what the players missed. An answer can pay gold or XP, once, with a few words of yours for the player ("You remembered."), and can be kept for an idea of their own (`own`). `wg echoes quest:…` shows who saves what and who reads it, and what could never be true; `wg validate` says the same. See `wg explain echoes`.

- **Counters:** `wg shop put chapter:… --data @quay.json` writes one, `wg set section:… shops:='["quay"]'` opens it in a room, `wg shop list` and `wg shop show` read them. The game takes the gold, exactly once; the Game Master only speaks for the seller. See `wg explain shops`.
- **Open rooms, an evening, gear that is taken:** `roam` and `evening` on a branch, `first`, `picks`, `notes`, `talk`, `equipment` and `lent` on a room. With `order: true` in `roam` the rooms follow each other, and the chapter's place is there to look round in meanwhile. See `wg explain rooms`.
- **A counter and dice that are always there:** a pick that opens one (`picks:='[{"say":"What do you sell?","does":"counter"}]'`, or `"sink"` for the dice) is a button under every reply of its room.

All of it is optional: a world without it plays as it always did.

## Things to wear
To a player Gear is what they wear and hold, Items are what they use. A cloak, boots or a ring is Gear: it goes on by itself when it is found and its place is free, the players see it on the figure in their Gear, and what it does counts while it is on.

- Where, and which painted piece: `wg set item:<camp>/equipment/<Name> wearable:='{"slot":"back","look":"hood","tint":"#4a3a72"}'`. `wearable:=null` takes it off.
- What it does: `wg set item:<camp>/equipment/<Name> more:='{"helps":["stealth"]}'`. One of `armour` (hits hurt less), `halves` (one kind of damage hurts half), `helps` (advantage on a skill), `health`, `warns` ("glows near demons"), `light`.
- How good it is, seen as a color everywhere: `"grade":"rare"` in its `wearable`, or `wg set item:<camp>/equipment/<Name> grade=rare` on anything that is not worn. common, fine, rare, epic, legendary; left out, the game works it out from what the thing does.
- `wg item list <camp>` shows the four groups: Wearables, To use, Story things, Weapons.

See `wg explain wearables`.

## Things to open and read
A thing in the bag can have pages: a book, a letter, a diary, a map. Its key is then "Open" instead of "Use": it lies large over the dimmed game, a finger turns its pages, and it opens again where one left off. Opening it is free, is no turn, needs no roll and never uses it up.

- `wg set item:<camp>/equipment/<Name> pages:=@pages.json`: 1 to 12 of `{ picture, words }`, one of the two or both. A picture is one that Wizards & Goblins hosts (upright, 3 to 4, is best), words are up to 240 characters. `pages:=null` takes them off.
- Hand it over like any other thing: `wg monitor event <section> give "<Name>" --question "…"`, or a room's `completionRewards`.
- The pages are read from the world each time, so a page you change is new in every game. The Game Master is told the words (not the pictures), so that he answers rightly when somebody speaks of it.

See `wg explain items`.

## A thing that changes how its hero looks
`wg set item:<camp>/equipment/<Name> look:='{"id":"demon","minutes":10}'` on a one-use thing: whoever puts it on looks like a demon for ten real minutes (1 to 60), with horns over their round portrait, for everybody at the table. `look:=null` takes it off.

See `wg explain items`.

## Things to discover in a painting
In about every other scene, one room's painting can be explored: it glows in the chat with "3 things to discover", the players tap what catches the light, read one line for each at once, and get 10 XP for reading them all. Everything is written beforehand; nothing is asked of an AI while people play.

- `wg discover section:<camp>/act1_ch1/Main-1/1#0/1` looks at that painting, picks 3 to 5 things, writes a line for each and stores them. It shows you what it wrote.
- `--say "old bell=Cold to the touch. It hums when you breathe on it."` rewrites one line. `--things @things.json` places your own: 2 to 6 of `{ name, x, y, tells }`, `x` and `y` from 0 to 1 across and down the painting. `--off` takes them away, `--on` brings them back.
- `wg discover quest:<camp>/act1_ch1/Main-1` does one painting in about every other scene. `wg flow` and `wg get` show them; `wg validate` says when a painting changed since its things were placed (`--again` looks anew).

A good line is true to the painting, short, and worth the tap. It never hands out an item, a clue or the plot.

## The world's own page
Every world has a page people look at before they play ("About this world"): its cover, its paintings, how it begins, who you meet, the chapters, the map. It picks its paintings by itself and gives nothing away. To pick them yourself, give the list in the order they hang: `wg set campaign:<camp> showcase:=@pictures.json`, up to 24 pictures the world already has, by their exact addresses. `showcase:=[]` lets the page pick again. See `wg explain showcase`.

## A movie at the start of a scene
A scene can open with a short movie, about 24 seconds, that fills the screen and then becomes the game: its last shot sinks into the dark, the scene's own painting comes up, and the game goes on over that same picture. The server makes it from your story, for phones and computers, with the scene's own music.

1. `wg movie pictures <branch>` (10 credits): its 3 pictures. `--about "…"` says what to see; `--shot 2 --change "…"` paints one again (3).
2. Look at them. `wg movie make <branch>` (45): the movie. `--shot 2` films one shot again (15).
3. Watch it. `wg movie place <branch>` puts it into the game (free); `wg movie remove` takes it out again. In a published world players see it at once.

`wg movie show <branch>` says where it stands, with the pictures, the links and the prices now. The same command again never pays twice, and a picture or shot that fails gives its credits back. After a repaint of the scene, or new music, `wg movie make` fits the movie to it for free. More: `wg explain opening`.

### How the scene begins
Every scene begins calmly: the first words, the picture, then the choices. There are two ways, and the game picks the one that fits unless you do (any time):
- **The movie goes on** (`landing=film`): the first words come over the movie's last shot; when the player picks a choice, the whole picture settles into the chat.
- **The lights go down** (`landing=lights`): the picture sinks into the dark, the words are written in the calm, and a small light brings the scene's first picture up. It also works without a movie.

`wg set <branch> landing=lights` chooses (`landing=auto`: the game picks again). `wg set <branch> openingFilm.wordsFrom=14.5` says at which second of the movie the first words start; left alone, that is about 4 seconds before its end. `wg movie show <branch>` tells both.

A movie that ends in the dark can go on with a match: `wg set <branch> openingFilm.then=match`. It is struck in the black and lights a long pipe, its smoke writes W&G, the first words come out of the smoke, and the pipe's glow brings the scene's first picture in. For the one scene that deserves it. `openingFilm.then=null` takes it off.

### The first answer
The opening ends with buttons, and what a player taps first goes to the Game Master: 5 to 15 seconds. You can write that answer yourself, for each button that deserves one: `wg set <branch> openingAnswers:=@answers.json`. It is there about a second after the tap, with what it brings (a potion that heals, a picture, a thing in the bag), and costs the player nothing. It is for one player alone, on the first move of the scene; in every other case the Game Master answers. Its form, with an example: `wg explain opening`.

### A choice that acts at once
A room can have a choice whose buttons DO something the moment the player taps: a potion is drunk, a ring is found, fire burns 3 health, XP flies. Then come your own words, at once and at no credit, or the Game Master's a few seconds later, and after the words a picture breaks in with its sound.
```bash
wg choice put section:ember-vale/act1_ch1/Main-1/2#0/1 --key well --after 2 --prompt "Something breathes down there." \
  --option "Look down | I lean over and look down. | They look into the well." --does "moments=Well_Eyes; entrance=dark; xp=20; say=You looked." \
  --option "Ring the bell | I ring the silver bell. | They ring the bell."     --does "moments=Bell_Taken; health=+5"
wg set section:ember-vale/act1_ch1/Main-1/2#0/1 choice:=@well.json    # or whole, with the words after it (choice:=null takes it off)
wg choice show section:ember-vale/act1_ch1/Main-1/2#0/1               # what each button does, with every picture and sound
```
**When to use which.** A monitor watches: "did this just happen?", asked after every reply. It is for what may come at any time and in any way, and for what nobody may miss. A choice asks, and acts at the tap: for the one moment of a scene where both ways are fun, or where a thing used or found deserves its big effect. A choice does not replace a monitor, it sets off the same one: it then counts as done, and it still catches whoever says it in their own words.

The pictures, sounds and things are ordinary moments of that room (`wg monitor add … --title Well_Eyes`, `wg monitor event … give`). Whoever says it in their own words gets the same with the Game Master's reply. One a scene is plenty. More: `wg explain choices`.

### A room to stay a while in
A tavern, a fair, a night at the camp fire: one button of the room's choice goes straight on, the other stays. Then the players have time: a list of things to do, each with somebody of its own, nobody pushes, and one quiet button takes the story on.
```bash
wg explain stay                                                       # with a whole example to start from
wg set section:ember-vale/act1_ch1/Main-1/2#0/1 choice:=@late.json    # one of its buttons does: { "stay": true }, the other { "then": "the_mill" }
wg set section:ember-vale/act1_ch1/Main-1/2#0/1 stay:=@tavern.json    # stay:=null takes it off
wg stay show section:ember-vale/act1_ch1/Main-1/2#0/1
```
What was done is remembered and pays once. The room it leads to can be told another way for those who come like this (`ends[].told`).

## The videos of the site
For the people who run Wizards & Goblins (an admin account, and a sign-in with the admin scope: `wg login --new --scopes read,edit,generate,admin`): the page [Videos](https://www.wizardsandgoblins.ai/media) takes new videos at once, without a release of the site.
```bash
wg site videos                                  # what was added, in the page's order
wg site videos add troll-wide.mp4 --tall troll-upright.mp4 --title "The snow troll stands up." --line "“You take the left half,” says Eira." --poster troll.webp
wg site videos top the-snow-troll-stands-up     # large, at the very top (--off: no longer)
wg site videos hide the-snow-troll-stands-up    # and show; edit --title --line --alt; remove --yes deletes it for good
```
MP4 (H.264), up to 80 MB. One video is enough: it is shown whole on both kinds of screens. Without `--poster` a frame at one second is taken, if ffmpeg is on your computer. `--dry-run` reads the files, says their sizes and lengths, and sends nothing.

## What costs what
Writing costs next to nothing: about 1 credit for every 40 scenes saved. What you save is looked at, that is added up, and whenever a whole credit has come together it is taken; `wg usage` shows it as "Checks of your world". With no credits left you can still write.

| Next to nothing | Free | Paid |
|---|---|---|
| `create` (the starter) and every write: `apply`, `… add`, `set`, `shop put`, `choice put`, `monitor event`, `moment tune`, `discover` | `get`, `list`, `show`, `validate`, `check`, `flow`, `plan`, `history`, `revert`, `play` (making the link), `image versions` / `use`, `music list` / `use`, `jobs list` / `watch` / `cancel`, `places pick` / `remove`, `moment show` / `remove`, `monitor list` / `remove`, `choice show` / `remove`, `stay show` / `remove`, `movie show` / `keep` / `place` / `remove`, a `monitor add` that only reuses hosted media | `art` (all the art a world is missing, one total), scene and section images, portraits, cover, map (2 credits each today), stage backdrops, chapter maps, locations, music, video, sound effects, scroller levels, ambush moments, a movie at the start of a scene (`movie pictures`: 10; `movie make`: 45), image and sound moments (`monitor add`: 2 for the image, 5 per started 10 s of sound; `monitor video`: 11 for 6 seconds, 60 for 30), fight arenas (painted 3; epic, a place one can walk in, 150 more), enemy acting, storyboards, the AI story review (where it is on), the server's AI builds (`build scene` / `quest` / `chapter`), resuming or retrying a paid job, publishing a world (`publish`: 5 at the least, with the words and about 30 pictures in it, 1 more for every 6 pictures beyond; later only for what is new) |

### What your agent may use
You say it once, when you let it in: a number for all your worlds. It is a limit, never a charge, and it has no day in it: it holds until it is used up or you stop it. Inside it nothing asks you again, and every paid command says what is left: "2 credits. 312 of 500 left." If your account holds less than you allowed, it says that instead, and you are sent to buy once, for all of it.

When it is used up, your agent asks once, for everything still to come: "Your agent has used its 500 credits. Let it use 300 more?"
```bash
wg budget --credits 300   # gives you the link (exit 8); it spends nothing
wg budget --wait          # sees your answer and goes on
```
You can choose another number, and buy credits on that same page if you are short. A build that paused goes on where it stopped; nothing is paid twice.

```bash
wg credits          # what is on your account, and what may still be used
wg credits --buy    # the page where you buy more, then: "+570 credits. You have 650."
```
- Stripe takes your card on its own page. Neither `wg` nor your agent ever sees it.
- Only you, signed in on the website, can allow credits, change the number, stop it or pay. The sign-in on your computer can only ask.
- `wg budget <world> --credits <n>` asks about one world only. That answer then decides alone for that world.
- `--quote` on any paid command only says the price. `--max-credits <n>` is a narrower limit for one command: above `n` nothing is spent, and a build pauses before the step that would pass it (`JOB_BUDGET`; `wg jobs resume <id>` goes on with the rest).

Playing a world is ordinary play on your account (about 1 credit per Game Master reply). `wg explain billing` lists today's prices.

## For scripts and AI agents
- Piped, or with `--json` (or `WG_OUTPUT=json`), every command prints one JSON envelope: `{ wg, cmd, ok, exit, exitName, data, cost, aiReview, diagnostics, next, requestId }`. `next` holds the commands to run next.
- Exit codes: 0 OK, 1 FAIL (a check found problems), 2 USAGE, 3 VALIDATION, 4 SERVER, 5 TIMEOUT, 6 NOT_FOUND, 7 CREDITS (nothing spent), 8 NEEDS_HUMAN, 9 TOKEN_CAP (what may be used is used up), 10 SCOPE, 11 CONFLICT, 12 RUNNING, 13 AUTH, 14 MODERATION, 15 RATE_LIMITED, 16 JOB_FAILED, 17 NOT_CHECKED, 18 PAID_NOT_PLACED. `wg explain exit-codes` says what to do for each.
- `wg init-agent` writes `AGENTS.md`, `SKILL.md` and `llms.txt` into the current folder: instructions for an agent that drives `wg` in a shell.
- Long jobs (images, builds) are watched until they finish; `--no-wait` returns at once and `wg jobs watch <id>` follows the job later. Repeating the same paid request re-attaches to the job already paid for; `--new` pays for another.

## Settings
| Variable / flag | What it does |
|---|---|
| `WG_API` / `--api` | The W&G site (default `https://play.wizardsandgoblins.ai`). A token is only ever sent to the site that issued it, and only over https (plain http only to `localhost`). |
| `WG_PROFILE` / `--profile` | Credentials profile (default `default`), for several accounts. |
| `WG_HOME` | Where credentials, a pending login and the idempotency ledger live (default `~/.wg`). |
| `WG_TOKEN` | Use this token instead of the saved one (CI). It is only sent to `WG_API`. |
| `WG_CAMPAIGN` / `--campaign` | Default campaign for short addresses. |
| `WG_NO_BROWSER=1` | `wg login`, `wg budget` and `wg credits --buy` print the link instead of opening a browser. |
| `WG_OUTPUT=json` | Always print the JSON envelope. |

## Troubleshooting
- **`AUTH` (exit 13):** not signed in, or the token was revoked or expired. Run `wg login`.
- **`TOKEN_CAP` (exit 9):** what your agent may use is used up (or you said no, or "Ask me first"). The first `next` asks you for more.
- **`CREDITS` (exit 7):** your account is short (`wg credits --buy`), or the price was above `--max-credits`. Nothing was spent. `CONFIRM_REQUIRED`: a sign-in from before this version; the first `next` asks you once.
- **`BUDGETS_NOT_HERE` (exit 8):** this site cannot be asked yet. Use `--quote` and `--max-credits`, and change the daily cap in Account, Connected tools.
- **`JOB_BUDGET`** (exit 7): a build job paused at its `--max-credits` (a campaign build and the chapter jobs it starts share one; a step that failed and was retried counts against it again, though its credits were refunded).
- **`NOT_FOUND` on a scene, branch or section:** branches and sections count from 0 (scenes from 1); `wg flow quest:…` lists them.
- **`CLI_TOKENS_DISABLED`:** CLI sign-in is switched off on the site for now (the website still works).
- **`TOKEN_HOST_MISMATCH` (exit 13):** the saved token belongs to another site than `WG_API`. Sign in against the site you want (`wg login --api <site>`).
- **`INSECURE_API`:** `WG_API` is plain http to a host that is not `localhost`; tokens only travel over https.
- **The sign-in page says the link is old:** a code lasts two hours and works once. Run `wg login` again.
- **`wg: command not found` after a global install:** your npm global bin folder is not on `PATH` (`npm prefix -g` shows it). `npx -y https://github.com/aTreeFrog/wg-cli/tarball/v0.1.8` works either way.
- **Anything else:** add `--verbose` to see each request; the envelope's `requestId` identifies the call if you contact us.

## Licence
Proprietary: see [LICENSE](LICENSE). Your use of Wizards & Goblins, including credits spent through `wg`, follows the [Terms of Service](https://www.wizardsandgoblins.ai/terms-of-service).
