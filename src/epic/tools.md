# The epic quest: the tools, and when to leave them

One strong thing at a time. A scene that uses every tool is as dull as one that uses none. Next to nothing unless a price stands there.

## Seen
- **First picture** (2): what the players see first. The place as they meet it. `wg image scene <branch> --first --about "…"`
- **A painting for every room** (2 each): `wg image scene <section>`, or all that is missing: `wg art <world>`. Write each room's `sectionLocation` well: it is painted from that.
- **Picture moments** (2, with a sound 7): something has JUST happened, and everybody sees it. Ask about one exact thing: "Has the hero just opened the iron door?" `wg monitor add <section> --question "…" --image "…" --sound "…" --wide`
  Not for: moods, two in one message, the same thing twice.
- **A film of a moment** (11 for six seconds, 60 for half a minute): the one or two moments of a quest that deserve to stop everything. `wg monitor video`
- **A movie at the start** (10 + 45): scenes that open big: a quest's first, a new land, the last one. Everything in it is already known by the scene's first line; it ends on the place itself, and the chat goes on from there. Look at the three pictures before you film. `wg explain opening`
  Not for: every scene, or a secret.
- **Things to discover** (once it is painted): in about every other scene, three small things in one painting, each with a line worth the tap. `wg discover`
- What a picture shows comes from your scene, and only from there. Say what is there; the look comes by itself. The hero is never in it: every player has their own.

## Heard
- **Sounds** (5): real ones, one at a time, with quiet around them. *A pot falls, far above.* In a cave or at night: far away, with an echo.
- **Music** (3, or free with one you have): one track for the scene. Mystery likes one lonely instrument, a long echo and silence between the notes; a feast does not. `wg explain music`
- **Silence** is a tool too. Before the big moment, nothing plays and nobody jokes.

## Decided
- **A choice that acts at the tap**: the one moment of a scene where both ways are fun, or a thing found that deserves a big entrance. The bold way costs something and pays more; the safe way costs nothing and pays less. Both go on. Its picture can break in, rise out of a warm light, or come out of the dark. `wg explain choices`
  Not for: dice, fights, secrets, a room that has another card.
- **A monitor** watches instead of asking: what may come at any time, and what nobody may miss (`--must`). `wg explain moments`
- **Kind or cruel**: how one treats somebody who cannot fight back. `wg explain deeds`
- **Two ways through the story**: the outcomes of a scene lead to different branches of the next one. A lot of writing: once in a quest is plenty.

## Found
- **Something used once**: one clear picture in the head, one line that makes one want to try it. The room where it helps names it in its notes. `wg explain items`
- **Something to wear**: somebody had a reason to wear it here. It does one thing, and does it soon. One new piece in a scene at most. How strong: 1 armour is a lot in a first quest, and the best piece of a quest comes near its end. `wg explain wearables`
- **A weapon**: a thing that `brings` an attack is always a little better than what they have, so give one when it is a moment. It takes two records of the same name: `item:<world>/attack/Old Oar` (`icon, type: "melee", damage: "1d8", attackBonus: 3, distance: 5, xWidth: 5, yWidth: 5, minLevel: 1`) and `item:<world>/equipment/Old Oar` with `more: { "brings": "Old Oar" }`. `wg explain shops`
- **A book, a letter, a map** they really open: `pages` on the item. The story never needs them to have read it.
- Hand a thing over when the hero TAKES it ("Has the hero just taken …"), not when they see it.
- **Counters**: only where somebody would really sell something. `wg explain shops`

## Time and place
- **A room to stay a while**: once in a quest, after a long stretch and before the turn. Things to do, each with somebody of its own; nobody pushes; one quiet button goes on. `wg explain stay`
- **Rooms in any order**: a market, a harbor, a camp. A reason to look into each, and one thing that is ready when enough is done. `wg explain rooms`
- **An evening with somebody**: `evening` on the branch. What they like and what hurts them goes into the notes. `wg explain rooms`
- **A place to look around in**: `wg places pick` turns a painted room into one, never the very first room. Only where looking is the fun.
- **A road of their own**: players climb walls you did not think of. The game lets them through and brings your ending to them. Tell it what is out there, what must be in their hands at the end, and what stays shut: `ownWay` on the branch, `wg explain content`
- **Heroes who start hurt**, their own things taken and given back: strong, once. `wg explain content`, `wg explain rooms`
- **Finger games**: now and then the Game Master offers one in place of a roll. Where it does not fit (a rope bridge that is breaking): `smallGames=none` on the branch.

## Fights
Foes with a weak spot, bosses who change, clever moves, games with rules: `wg explain epic fights`.

## Leave these alone for now
- Levels one walks or fights through with a thumb, as in some of our own quests: they cannot be made with `wg` yet.
- `wg world`: a server without that service answers "coming soon". Plan nothing on it.
- `wg arena generate`, `wg enemy animate`, `wg storyboard generate`, `wg cinematics generate`: only for worlds that were made with them. Others get a no, and pay nothing.
- `wg review` (an AI reads your story): only where `wg validate` says `aiReview.available: true`.
- Battle maps with squares (`fightStyle`, `battleMap`): switched off. Fights play in the chat, with pictures.
