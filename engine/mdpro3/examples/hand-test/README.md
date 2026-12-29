# Two-seat hand test

`toon.ydk` is Trif's lesson 51 Pure Toon list and `alexander.ydk` is Alexander Martinez's Elfnote list from `data/decks.json`. Their main decks are reordered for this demonstration; card counts, Extra and Side match the source. Toon is seat 0 and Elfnote seat 1.

Open `Two Seat Demo.command` from the staged local package for this matchup. Use `Two Seat Hand Test.command` to choose two other YDK files. You can also launch the player directly:

```sh
"$PLAYER" --hand-test "$PWD/engine/mdpro3/examples/hand-test/toon.ydk" "$PWD/engine/mdpro3/examples/hand-test/alexander.ydk" --lesson-data "$PACKAGE" --ordered-hands
```

Set `PLAYER` to the absolute path to the compatible executable and `PACKAGE` to the absolute path to its runtime data directory. Run from the repository root. Ordered mode draws the first five Main entries in file order. The normal mode shuffles both decks. Play the near seat first, then the far seat. The banner identifies which seat has the turn and which seat needs to respond. Press **R** to restart.

1. Toon opens Terraforming, Effect Veiler, Ash Blossom & Joyous Spring, Infinite Impermanence and Typhoon. Activate Terraforming. Elfnote responds with Ash Blossom to negate its search. Pass to the next turn.
2. Elfnote opens Ash Blossom, Elfnote Lucina, Droll & Lock Bird, Ghost Ogre & Snow Rabbit and Infinite Impermanence. Special Summon Lucina to the center Main Monster Zone, then activate its search effect. Toon responds with Effect Veiler, targeting Lucina; the field effect is negated for the turn.

To build a Toon board instead, decline Elfnote's Ash Blossom prompt on Terraforming. Search Perfect Toon World, activate it, and search Funny Dark Rabbit. Summon Rabbit and end the turn. Continue as Elfnote and take each offered response for whichever seat the banner names.

The demo needs compatible MDPro3 card data and scripts. The local Full Deck Studio database contains all fixture IDs. Its original script archive requires compatible scripts for the seven Toon cards with IDs `7293697`, `45536531`, `72921536`, `34314989`, `8915275`, `34298391`, and `90091224`. The staged package supplements these scripts using the source documented in its `Supplement-Provenance.txt`. No game assets are included here.
