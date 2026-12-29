# The epic quest: fights, bosses, dice and games

## A fight worth having
- One sees the foe FIRST, busy with something of their own. Then it is the player's move.
- One or two foes. For one hero: 6 to 10 health each, 14 to 20 for a boss; a round takes about 3. They hit for 2 to 3 in the very first fight, 4 to 6 later, a boss a little more. One attack is enough.
- It can be lost, and losing is written: who or what gets them out, what it costs, and how the story goes on. Never "a lucky accident wins it after all".
- Give them three things of the place to use. *Barrels, roots, deep water.* The game offers one clever move beside every attack, made from the place, the foe and what is in the bag: so write what lies there. A good idea gives Advantage, never the win.
- Never one forced fight after another. After a scene full of them, the next one has another way as its first button. A way around costs one hard roll (DC 15 to 17), and what they try decides.
- One thing that heals before a hard one, and a quiet room after it.
- A new hero owns one single gold piece. In a first quest losing costs something else: a button, a tooth, the good hat, a promise, time.
- What the fight leaves is handed out by the game. If your story gives something itself, set `loot=none` on the branch.

The note that starts it (names exactly as in their records):
```
REAL FIGHT: it starts in the message in which he jumps (roleplayCombatStarted: true, roleplayCombatEnemyNPCs: ['<Name>'], enemies: []). Never decide it in the telling.
```
Somebody who talks and fights is a person: `npc.upsert` with `stats` (armorClass, maxHealth, attacks), in the scene's `majorNPCs`. A creature that only fights is an `enemy.upsert`, in the scene's `enemies`. Two foes for a lone hero need a friend at their side (`roleplayCombatAlliedNPCs: ['<Name>']`).

## A boss
- They have met before the fight, or heard him, or seen what he did. Best they have laughed with him.
- HE CHANGES when half of his health is gone: one short line, something one sees, and from then on he fights in another way. *He swallows half the cellar and gets twice as round.*
- He has a weak spot: `weakTo` on his record, one or two kinds of damage (`wg explain content`). The game does the sums and tells it with the first hit. The story hints at it twice before, and never says it. *Not one candle in the room. The cook's sauce that burns on water.*
- One opening somebody clever can wait for: say in which round, and why.
- When he falls he is still a person. That is the best place for a kind-or-cruel moment, in the next room.

## Dice that are honest
- Ask for a roll only where a high one and a low one lead to different things. If both come out the same, no roll.
- A low roll loses something, and one feels it: a scratch, some gold, a promise, the prize in somebody else's hand. Then there is another way, or one that needs no dice but something of the player's own.
- A success gives something real, at once.
- A hurt stands in the notes as a number: `(damageObtained: true, damageAmount: 2)`. The game takes up to twice as much from a hero who carries something that heals; `damageAmount: 2 exact` stays 2. A new hero has about 16 health: where three rolls can go wrong one after the other, write `exact`.
- No roll between a line and the line that answers it: the words of the roll can swallow one of them. *A voice counts to twelve. Next message: "Thirteen."*
- One key roll in a room. DC 10 for what a hero can do, 12 to 13 for something bold, 17 for what hardly anybody could.

## A game inside the story
Insults, riddles, a race, a staring match, a bet: often what people remember best.
- First the rules, in one sentence: how one wins, what one wins, what losing costs. *"Three burps! Two loud ones win. Win, and I answer one question. Lose, and I bite first."*
- After every round the score: "One to you. One more."
- A low roll loses the round, always, and the other one enjoys it.
- One roll a round, and never more than three. Losing is as funny as winning, only not for free.
- Best of three is only one shape. Others: who is at the door first; the stakes go up with every throw and one may stop at any time; one question each; who laughs first; one single throw for everything. Take the one these people would really play here.
- Whoever does not want to play finds another way, and the result comes back later.
