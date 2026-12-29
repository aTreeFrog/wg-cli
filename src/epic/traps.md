# The epic quest: traps

Each of these has broken a real scene.

**The story**
- Nobody and nothing out of nowhere. A choice about somebody needs that person seen and heard before it, in the same room at the latest. The same for buttons: they only name what has been told.
- A name, a room's title, a picture or a note gives the secret away. Read them as a player would.
- One name for one person or thing, everywhere. Two names are two people.
- A person's record is changed by what happens in play. A secret stands in `secrets` only.
- A room that begins one step too early: "you walk down the street". End the room before it, and begin inside the next place.
- After a sad moment, nobody leaves the players alone for more than two or three messages, unless the quiet is the point.
- A new quest that does not say how we got here.

**The Game Master**
- Orders for everything. Three notes that all say "your next message is …" feel like a wall. Write what is true and what people want.
- "In your first reply of the fight" is misread. "ROUND 1" holds: the number of the round is in every turn.
- The same number in two places comes twice. Health, gold and XP that a choice, a moment or a reward gives do not stand in the notes as well.
- A moment asked too early. "Has she been freed?" is a yes when the lock breaks. Ask for what is done or said: "Has she told her name?"
- A moment written into a batch by hand needs `answerType: "boolean"`, `trigger: "true"` and `maxOccurrences: 1`, or a choice cannot set it off. `wg monitor event` writes them by itself.

**The fight**
- A foe who is in nobody's list, or has no attack: a fight with no enemy. `wg check` finds it.
- "He gives up when it gets boring": a foe falls by a blow that takes the last of his health, or by a clever plan you allowed.
- No words for losing.

**What is seen**
- One thing in a message. A picture and a card, two pictures, the end of a fight and a big choice: split them.
- A small thing that carries the story is shown big, in front, in a shape nobody can mistake.
- A person's record without hair, age and clothes: every picture guesses again. Name people in a picture with `--npc`.
- A picture of a room from another scene: it looks like another place. All rooms of a scene share one place.
- After a repaint, look again at what was placed in the painting (`wg discover … --again`).

**Things**
- What stays needs `duration: "permanent"`, or it is gone after one use.
- A second fancy name for what a thing does. One plain word, and what it does in one sentence.
- A letter for a picture: an `icon` that is no file. `wg explain items` lists the good ones (`icons`).
- A scene that needs a thing which could be missed. What the story needs has `--must`.
