# Yugioh Meta Tools

## Overview and Goals

The purpose of this repo is to expedite the arduous process of learning all the complexities and information in a current yugioh meta. By combining a combination of content creator deck profiles and gameplay, tournament statistics and analytics, and card databases, it should be possible to generate cheatsheets and content to better deck build and play the meta in less time.

## Requirements

Generally speaking, agents should be capable of mining information out of youtube transcripts. Most of professional yugioh content and lessons are in the format of youtube videos.

### Counter Guides and Matrices
- whatever we come up with needs to not be overfit to a specific archtype or deck. We need to modularize our design so when we ask for statistics and meta-cheatsheets, we do not have to redo a bunch of work and lookups
- The ability to generate a meta counter-guide. The anchor point for a meta will be the date of the previous banlist. The meta cheatsheet should include:
    - Some sort of chart that shows the top 10 decks by usage and tournament success
    - a hand-trap matrix: shows what hand-traps and side deck cards to be used against the top 10 meta decks. An example is provided in: `samples/meta_counter_guide_sample.png
- On a similar note to the above, lets also design a siding pattern matrix. See `samples/siding_patterns_1.png`

### Combo Guides

- For any given deck, we need to list deck combos to go with the deck. Deck combos should be produced in two forms:
    1. a spreadsheet
    2. a visual flow chart with branches for different fork points in the combo (using the spreadsheet as a basis)

- A valid combo guide is shown at: `samples/combo_flow_chart_sample.png`.
- if a spreadsheet is already provided, we dont need to generate one, just generate the graphic from the spreadsheet, matching the sample.

### Deck Building

- We should come up with a system, for any given deck or archtype, we produce 3 sample decks, based on top tournament results and the probability usage of each card. Tournament decks can be located on ygoprodeck.com. Card usage statistics may be found at yugiohmeta (see ##Sources-of-Information)
- The result should contain market price (at time of creation) for each card in a separate deck cost breakdown section. Use tcgplayer.com for pricing.
- must support YDK format
- must support YDKE format

### Pulling it all together

- The following website is an excellent way to design a site that pulls everything together, all resources, in one place: https://theendboard.com/guides/artmage-power-patron-field-guide/#match-helper.

- Furthermore, we should design some sort of site, per deck archtype, that is very similar to the reference above. Variants of an archtype should be included. Yugioh deck archtypes have lots of variants.

## Sources of Information

- https://www.yugiohmeta.com/top-decks
- https://ygoprodeck.com/tournaments/
- https://www.tcgplayer.com
- youtube transcripts

## Accessing Card Artwork

- The installed application: YGOmega, has a rich database of all cards and their artwork, using and sqlite database.
- The local content root is: `/Applications/YGO Omega/YGO Omega.app/Contents/Files/`
  - card database relative to root: `Bundles/db`
  - built-in card artwork relative to root: `Bundles/arts0` - `Bundles/arts71` 

## External References

- extern/ygo-advanced-probability-calculator-web
  - this project is useful for deck building optimization. However, I also want to use it as a reference, namely how the author uses card artwork and integrates into their frontend. I like the interface they have designed for being able to search and select cards, as well as their integration of card artwork 

## Coding Standards

- make your code sustainable by not implementing spaghetti code. I do not care about standards that say you have to limit the lines of code in your functions. Only implement a function when the logic is used in more than one place, following the Do Not Repeat Yourself principle. DO NOT add a function for the purpose of modularity, strictly follow my guideline
- Try to limit the number of private python functions if you can (i.e., functions starting with _)
- Do not guard imports with try blocks. If the code cannot be imported, then we need to better manage our dependencies with uv. The same applies to object or API methods. If they are not available, we need to re-evaluate our dependency management of packages, or design our own.
- Use UV for dependency and environement management for all python code
- Use NPM for management of all javascript code.
- All Python code for function and class signatures, as well as local variables, MUST have a type hint
- Prefer pydantic for any APIs that need validation. Config files are a prime candidate.
