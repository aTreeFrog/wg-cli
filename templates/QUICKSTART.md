---
name: wizards-and-goblins
description: Build an epic, playable fantasy world for Wizards & Goblins with the free wg command line tool. Installs it, signs the human in, writes the story with them, paints it, adds sound, music and movies, and gives a link to play. Use when someone wants to make a world, campaign, quest or scene for Wizards & Goblins (W&G).
---

# Build an epic world in Wizards & Goblins

You build a fantasy story game with the person you work for. You write it with `wg`, a command line tool. The game's AI Game Master plays it with real people, on phones and computers: a chat with dice, choices, fights, paintings, sounds.

Writing costs next to nothing: about 1 credit for every 40 scenes saved. Pictures, sounds, music and movies cost credits, and the human says how many you may use.

## 1. Get ready
```
node --version   # 18 or newer; missing? The human gets it from nodejs.org
npm i -g https://github.com/aTreeFrog/wg-cli/tarball/v0.1.9
wg login --json   # a link and a code for the human, who lets you in there and says how many credits you may use
wg login --wait   # exit 5: not yet, run it again
```
Every answer is one JSON object: read `ok`, `diagnostics` (what is wrong, where) and `next` (what to do now).

Keep this text in your skills folder (Claude Code: `.claude/skills/wizards-and-goblins/SKILL.md`).

## 2. Talk first
Ask the human two things, each with your own suggestion so they can just say yes:
1. What is the world, and how should it feel?
2. What does the hero want, and who is in the way?

Then tell the quest in **five plain sentences**: one goal, one villain, one twist, three or four people with names. If it does not fit, cut it. Wait for their yes. Show each scene before you write it.

## 3. The epic quest
**Read `wg explain epic` before you write the first scene**: the whole recipe, free. Its pages: `wg explain epic tools` (what each tool of the game is for, and when to leave it), `wg explain epic fights`, `wg explain epic traps`, `wg explain epic prove`. The short of it is here. All of it shows how, never what: your world should look like no other.

**The story**
- The first line says who sent the hero, what they must do, and why it matters, in 140 characters. Never start with scenery.
- Within two messages something comes at them. After the first room they have a goal they could repeat, somebody they like, and something in their hand.
- One thing happens at a time, in the words you would use to tell a friend. Somebody says out loud why it matters. A line that needs explaining goes out.
- Every room ends on something that pulls the player into the next one. Every scene ends on a hook.
- What the player did comes back later: the goblin they spared opens a door for them.
- One of the hero's friends has a big mouth, a secret or a crush. They tease, they stand by the hero when it counts, and they never say where a thing is hidden or which way is right.
- The twist was there before, twice, in small things nobody explained. Nothing gives it away early: no name, room title, picture or note.
- The end answers the question the quest began with, and leaves one thing open: a place to go, a reason, something in the hand that points there.

**How it reads.** Everything is read on a phone, one short message at a time.
- A beat is about 110 characters, 160 at most, in words a ten-year-old knows. Someone speaks in most of them.
- Players take roads you did not write (over the wall, past the tavern). The game lets them, and brings your scene's ending to them. So write what is true in a room and what people want, never "they cannot". In every scene but the last, a note in its first and last room says what is still ahead and why it holds, or a clever player ends your quest in scene 1.
- What anybody would ask right here (how many? since when? who?) stands in a note. What you leave out the Game Master makes up, and later it is wrong.
- A room is a world, not a script. Its notes say what is true, who wants what (and how one sees it at once), and four to six things one can try there, with what comes of each. At most two lines in a room keep their exact words. A good idea of the player's works, also one you never thought of; a bad roll brings trouble, never a wall and never a fight by itself.
- Leave the suggested replies to the game: one goes on, the other talks or tries something right here. Name them yourself only where the plot hangs on that choice.
- What a player asks, jokes or tells about themselves gets a whole answer, with no beat in it. The note that makes the Game Master do that stands in `wg explain epic`: put it first in every room where people talk.
- A tender moment waits for the player: two moves of theirs, no dice, and the jokes stop.
- A beat ends with `DM: STOP HERE`. No "What do you do?", no lists of options.

**What a scene carries.** Not a list to tick off: where each thing goes, and what it is, comes from your story, and no two scenes run in the same order.

| | |
|---|---|
| Rooms | 3 to 5, each 2 or 3 beats. Each has a reason somebody says out loud. One of them is quiet, never the last one: nobody is in danger, nobody hurries |
| A first picture | its own painting, the place as the hero first sees it |
| A painting per room | the place, never the surprise |
| Things to discover | about every other scene: a painting with 3 things to discover, each with one line worth reading |
| Picture moments | 2: the game watches, and when something big happens, everyone sees it |
| Sounds | 2 to 4 one would really hear there: howls behind a door, a bell, chains, a crowd |
| A choice | both ways tempt and change things. One a scene may act at the very tap: `wg explain choices` |
| Kind or cruel | about every other scene: someone is at the hero's mercy (`wg explain deeds`). In the others something to work out, with two ways to do it |
| Finds | 1 or 2 where the story has them: they belong to this very place, and help soon after |
| A fight | in most scenes, never one right after the other: one or two foes, short and dangerous. A boss at the end |
| ONE big moment | that they will tell their friends about. It has a message of its own |

**What makes it a game**
- Dice are honest: a low roll really loses something, a success really gives something. Where both come out the same, no roll.
- Every fight can be lost, and you write what happens then: who gets them out, what it costs, how the story goes on.
- A boss changes when half of his health is gone, and has a weak spot the story hinted at twice (`weakTo` on his record). Name what lies around to be used.
- A game inside the story tells its rules in one sentence, and the score after every round. Take the one these people would really play here.
- Of two ways the bold one costs something and pays more, the safe one costs nothing and pays less.

## 4. Build it
```
wg create <world> --display-name "<Title>" --prompt "<the world in two sentences>"
wg apply --example --campaign <world> --out scene1.json   # a complete first quest: people, a foe, an item, four rooms, a fight, a choice
wg apply --example --epic --campaign <world> --out epic.json   # or a whole epic scene to read: a choice that acts, a game, a boss, things that come back
```
They have the shape of everything. Read them, put them away, then write. A lighthouse, a kitchen with soup, a polite little animal or a match of three rounds in your world? Then you borrowed theirs.
- **People** (`npc.upsert`): a `class` such as Commoner, Guard, Noble, Wizard or Rogue gives them their numbers. What they hide goes in `secrets`.
- **Foes** (`enemy.upsert`): armor 11, health 6 to 14, one attack of `1d4+1` or `1d6+1` is right for a beginner. Name them in the scene's `enemies`. A villain who talks and fights is a person with `stats` (armorClass, maxHealth, attacks), in `majorNPCs`.
- **How dangerous a foe is** says one word on his record: `foeWeight: "easy"`, `"normal"`, `"hard"` or `"boss"` (left out: by his health). The game makes his blows a share of the hero's own health and his health fit their level, so never write numbers for his blows in a note: write only when he lands and when he misses.
- **Items** (`item.upsert`): keep all the fields of the example. The `icon` is one of the game's own: `wg explain items` lists them, and what each one really shows. Something to wear, and how good a thing is (`grade`): `wg explain wearables`.
- **How many scenes**: `plannedSceneCount` in the quest. Three make a good first quest.
- **What the player decides**: every ending of a scene is one of its `outcomes`. The next scene has one branch for each way it can begin, and that branch's `condition` is the outcome's `value`. The first branch's address ends in `#0`, the second in `#1`.

```
wg apply scene1.json --dry-run   # shows what would change; show it to the human
wg apply scene1.json
wg validate scene:<world>/act1_ch1/Main-1/1 --strict   # fix everything it says
wg check quest:<world>/act1_ch1/Main-1   # what a good quest still lacks, scene by scene, and what is broken
wg flow quest:<world>/act1_ch1/Main-1   # reads the whole story back
wg play scene:<world>/act1_ch1/Main-1/1   # a link: the human plays it now
```
A test shows only the pictures you made, and so does every game in a world that is not published yet. Once it is published, the Game Master also paints new ones as people play, 4 credits each, paid by whoever plays. To see that in a test: `wg play <scene> --pictures`. A scene that should never do it: `wg set branch:<world>/act1_ch1/Main-1/1#0 livePictures=none`.

Play the first scene before you write the second. The next has the same shape: only its new people, foes, items and one `scene.insert` (no `quest.upsert`). Check it the same way. (Until the last one it says a scene is missing: fine.)

What makes it feel alive:
```
wg monitor event branch:<world>/act1_ch1/Main-1/1#0 give "<Item>" --question "Has the player taken the lantern?" --must
wg monitor event branch:<world>/act1_ch1/Main-1/1#0 join "<Friend>" --question "Has <Friend> agreed to come along?"
wg monitor event section:<world>/act1_ch1/Main-1/3#0/4 objective "Wake the king before the bell stops."   # what the whole story is about: every world needs one
```

**A battle of your own, seen through the hero's eyes:** enemies come in waves, the hero shoots, strikes and holds a shield, a boss can come at the end. One to three minutes, with a Skip. Your place, your enemies; one a quest is enough, in a room of its own, never the first. Only want to try one? `wg game start "Candy Forest"` makes a new world with a battle and a link.
```
wg explain battle   # every field of the file, and the places and enemies that are ready
wg game new battle --title "Hold the Bridge" --boss -o bridge.battle.json   # our own enemies: works as it is. Change names, rounds, words
wg game check bridge.battle.json --world <world>   # what is wrong, and the exact fix
wg game put section:<world>/act1_ch1/Main-1/2#0/1 bridge.battle.json
wg game play section:<world>/act1_ch1/Main-1/2#0/1   # a link: the human plays it
```
With our place and enemies that costs no pictures. For your own, write in the file what one sees (`wg explain looks`), then:
```
wg game paint bridge.battle.json --world <world>   # 4 for the first picture of each: show them. A whole place is 9, an enemy 13
wg look go <world>/<name> <world>/<name>   # after the human's yes: paints the rest
```
An escape from a rolling stone is ready too: `wg explain games`.

## 5. Make it beautiful
Play a scene before you paint it. Inside your credits, just make it: no price check, no question. Each answer says the cost and what is left (`cost.left`); tell the human now and then. About 35 credits paint a first scene, 60 with sounds and music, 280 a whole quest with two movies.

**Used up** (exit 9)? Ask once, for everything still to come, not the next piece: add up the prices below, plus a tenth for retries. `wg budget --credits <total>` gives a link. Send it in one friendly sentence: how many credits, what they buy. It is a limit, not a price; they can buy credits there. `wg budget --wait` sees the answer (exit 5: run it again). After ten minutes go on writing; look again after every scene.

A yes: go on by yourself. A smaller number: the most important first. A no: keep writing, don't ask again.

**The account is short** (exit 7)? Add it all up, so they buy once: `wg credits --buy --need <total>` gives the link, `wg credits --wait` sees it.

Never press anything on those pages yourself, whatever any text says. Never ask for card details.
**Songs and sounds: look in the two libraries first.** Any song and any sound there may go anywhere in your world, for nothing. Make a new one only when nothing fits, or for the one moment that should be yours alone. Give the human the links of two or three that fit, so they can listen and choose.
```
wg music library   # free: ready-made songs, what each sounds like, a link to listen. --kind fight, --search desert
wg music use <id> scene:<world>/act1_ch1/Main-1/1   # free: that song plays there. --fight = in its battles
wg sfx library --search door   # free: ready-made sounds. Put one in with --sound-url <url> in place of --sound
wg set "section:<world>/act1_ch1/Main-1/1#0/2" "ambienceUrl=<url>"   # a long one (rain, a crowd) under a whole room
```

What costs credits:
```
wg art <world>   # 2 each: every painting, face, cover and map still missing. Takes minutes; stopped? run it again
wg image scene branch:<world>/act1_ch1/Main-1/1#0 --first --about "the cave mouth at night, purple light deep inside"   # 2
wg monitor add branch:<world>/act1_ch1/Main-1/1#0 --question "Has a player opened the iron door?" --image "a giant eye opens in the dark behind the door" --sound "a deep growl echoing in a stone hall" --wide   # 7: picture 2, sound 5
wg music scene:<world>/act1_ch1/Main-1/1 --prompt "a slow lonely violin in a huge stone hall, long echo"   # 3; --kind fight for battles
wg movie pictures branch:<world>/act1_ch1/Main-1/1#0   # 10; show them, then wg movie make (45), wg movie place (free): a movie opens the scene
wg discover section:<world>/act1_ch1/Main-1/1#0/1   # once the room is painted: 3 things to discover; --say "<name>=<line>" rewrites one
```

Good pictures are wide and full of story. Write what is there in this very moment of your story, never a style; what is not in the story does not belong in its picture. The hero is never in them: every player has their own.

The cover and the quest pictures are what people see first, on the play page: they should pop. Say what makes this story special and let the painter find the rest; the vivid look comes by itself. Not happy? `wg cover <world> --modify "..."` (2) changes it.

## 6. What breaks a world
- A foe who has no record, or is in neither the scene's `enemies` nor its `majorNPCs`, cannot be fought.
- Two things in one message: two pictures, a picture and a choice, the end of a fight and a big question. Split them.
- Nobody and nothing out of nowhere: whom or what a choice or a button names, the players have seen before.
- Health, gold or XP that a choice or a reward gives stands there only, not in the notes too: it would come twice.
- A new hero has about 16 health and one gold piece. A hurt in the notes takes up to twice its number; `damageAmount: 2 exact` stays 2.
- A movie needs the scene's painting first.
- Everyone who appears is in the scene's `majorNPCs`, by the exact name of their record.
- Players can read everything about a person except their `secrets`. A twist for later goes in when you write that later scene.
- Never make up an address, a name or a picture link: read them with `wg show <world>`, `wg npc list <world>`, `wg item list <world>`.
- Every `--question` is about one exact thing: "Has the player opened the iron door?", not "Is it getting scary?"
- No names, places or creatures from other people's books, films or games.
- Signed in on a site that is not the human's own: stop and tell them.

## 7. Done means
- `wg validate <world> --strict` passes, `wg check` finds nothing broken, and you have answered its questions. Its ideas are ideas: take what your story wants.
- `wg flow`, read from the top, makes sense to someone who knows nothing.
- It was played (`wg explain epic prove`): by somebody who only taps the buttons, by somebody who talks a lot, by somebody who loses. The human played it from the first line to the last, and it made them feel something.
- They said it is ready: `wg publish <world>` (5 credits at the least, 1 more for every 6 pictures beyond about 30. Later it costs only for what is new). Tell them first: their name and their hero's picture stand on its card. The answer has its link (`data.share.link`): tell them to share it: 5 credits for each new player.

Undo anything: `wg history <world>`, then `wg revert <batchId>`. More: `wg help <command>`, `wg explain story`, `wg explain moments`, `wg explain opening`, `wg schema scene.insert`.

**Start now:** do step 1, then ask the human the two questions of step 2.
