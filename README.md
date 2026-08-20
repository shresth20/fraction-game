# Fractions

A browser game that teaches fractions one slice at a time. A child is shown a
shape divided into equal parts and asked to read the fraction; a wrong answer
turns into a guided count of the pieces rather than a red cross.

There is no build step, no package manager and no framework. Open the file and
it runs.

## Running it

Open `index.html` in a browser — double-clicking works, because everything
loads over `file://`.

Everything it needs is local — the two fonts, the audio, the animation library,
all the art — so it never reaches the network. One `file://` caveat: Chrome
treats a font file opened that way as cross-origin and refuses it, so the text
falls back to Trebuchet MS until the folder is served. Firefox loads them.

If you would rather serve it (recommended while editing, so the browser stops
caching aggressively):

```sh
python -m http.server 8000
# then open http://localhost:8000
```

## Structure

```
Fraction/
├── index.html              Browser entry point and the static DOM shell
├── game.config.json        Empty placeholder for future game metadata
├── README.md               This file
├── css/
│   ├── style.css           Design tokens, shell, chrome, and one block per page
│   ├── animations.css      Shared keyframes and the reduced-motion fallback
│   └── responsive.css      Everything that changes with the viewport
├── js/
│   ├── pages.js            Levels, sections, and all screen markup
│   ├── audio.js            Theme music, answer clips, synthesised tones
│   ├── animations.js       Screen transitions, flying pieces, confetti
│   ├── app.js              The orchestrator: start screen, router, controllers
│   └── anime.min.js        anime.js v3.2.2, vendored for offline use
└── assets/
    ├── fonts/
    ├── images/
    └── audio/
```

Load order in `index.html` is the dependency order. `style.css` first, then
`animations.css` and `responsive.css`, which are allowed to override it.
`pages.js` first, then the two services that read from it, then `app.js`.

## How it fits together

**One page is on screen at a time.** `index.html` holds only the shell: the
start screen, the two clouds, the reward layers and the audio elements. The
page itself is built by `app.js` from markup in `pages.js` and mounted into the
shell.

**`pages.js` is the content layer.** It holds the section list, the level
records and the functions that turn one record into markup. It has no game
logic and never touches a live element. This is the file you edit to change
what the game teaches.

**`app.js` is the only file that knows about state.** It runs the start screen,
walks the pages in order, and hands each one to a controller — `sliceQuiz`,
`pictureQuiz` or `pairQuiz` — that wires the page's buttons and cleans up after
itself.

**Section 3's banner folds away** once the voice has finished, as section 1's
does: the sentence has been said and the board is what is left to look at.
Section 2 is the odd one out there, and for a reason — its banner is carrying
the target fraction, so it dissolves and leaves the fraction behind.

**Section 3 shares no code with section 2**, so either can be reworked without
the other following along. It behaves as section 2 does — tap a set of cards,
the set is judged as one — but it is written out separately everywhere it
lives: its levels and markup sit beside the other sections' in `pages.js`, its
controller beside the other controllers in `app.js`, and every rule that draws
it is scoped to `.screen--pair-quiz` in `style.css` section 9, with its
viewport rules in `responsive.css` section 8.

**The header and footer strips are one size across the whole game.** Their
heights are tokens in `style.css` section 1 (`--chrome-header-h`,
`--chrome-gap`, and a `--chrome-footer-h` measured from the button that stands
in it), and one set of rules in section 6 reads them, so the progress bar and
the way-on button sit at the same depth on every page. Both strips are held
open whether their contents are showing or not, so nothing shifts when a level
is answered. Section 1 is the one page with no `.game-meta` or `.page-actions`
element — in landscape its board is a two-column grid, and a header in the flow
would become a column of it — so it reserves the same two strips with padding
and places its bar and its button inside them.

**`audio.js` and `animations.js` are services.** They own volumes, ramps,
easings and timer bookkeeping. Neither knows what a level is.

Timing is deliberate throughout, and the comments say why: the melon card
arrives before the question, the question is read aloud before the options
become tappable, and a wrong answer holds on screen for two seconds before
anything moves, so the child registers what they picked.

## Adding to the game

**A new level of an existing type** — add a record to that section's `levels`
array in `pages.js`. Nothing else changes; the progress bar, the "Next" label
and the running order all follow from the data.

```js
{
  id: "s01-l05",
  type: "sliceQuiz",
  prompt: TAP_THE_FRACTION,
  total: 6,
  filled: 5,
  options: ["5/6*", "6/5", "1/6", "5/9"],   // "*" marks the correct answer
}
```

A picture level of section 2 also needs its four pictures. Every one of them is
listed in `CARD_SHAPES` as either `square` (a tray or a bar) or `round` (a pie,
a tart, a wheel, a fruit) - one list, read by the kit that draws the card and
by the dealer that places it. The first four pictures were drawn by hand and
live in `ART`; everything since is built by the picture kit, so a new card only
states how many parts it has, how many of them are counted, and its colours:

```js
"cheese-wheel": {
  total: 6,
  filled: 5,             // the rest are left blank, and this is the fraction
  skin: "#8d6414",
  crust: "#e8850f",      // omit for a shape with no rind
  flesh: ["#ffe98f", "#f9cf4a"],
  shadow: "#8d6a14",
  toppings: [{ radius: 0.44, offset: -0.34, rx: 8, fill: "#e5ac2c" }],
}
```

A topping is repeated once inside every counted part, so it can never stray
onto a blank one, and the same list reads the same on three parts or nine.

The order the cards are listed in is not the order they appear in. `dealtCards`
lays the shapes around the two-column grid - top left, top right, bottom right,
bottom left - taking a different shape each time, so no row and no column is
ever all circles or all trays, and shuffles inside that: each mount of a level
puts different pictures in different corners, wearing different accent colours.

**A new level of section 3** — add a record to the `section-03` entry in
`pages.js`, the same as for any other section.
A card is a fraction and nothing else, `correct: true` marks the members of the
like pair, and how many of them there are is what the level waits for before it
judges anything:

```js
{
  id: "s03-l02",
  type: TYPE,
  prompt: TAP_LIKE_PAIRS,
  cards: [
    { id: "two-sixths", fraction: "2/6", correct: true },
    { id: "three-sevenths", fraction: "3/7" },
    { id: "five-sixths", fraction: "5/6", correct: true },
    { id: "one-third", fraction: "1/3" },
  ],
}
```

The order the cards are listed in is not the order they appear in: the four are
shuffled around the grid on every mount, so which corner holds the pair — and
with it which accent colour — changes each time.

**A new section** — add an entry to `SECTIONS`. Levels within a section swap
their contents in place; crossing into a new section animates the whole screen
out and the next one in.

**A new page type** — three additions, one per layer:

1. a markup builder in `pages.js`, registered in `MARKUP`;
2. a controller in `app.js`, registered in `CONTROLLERS`, returning
   `{ enter(), destroy() }` and optionally `update(page)`;
3. a `.screen--your-type` block in `style.css`.

A controller gets `(screenElement, page, api)` and calls `api.advance()` when
the child is ready to move on.

## Conventions worth keeping

**Per-page CSS is scoped to the screen class.** Every rule for a page sits
under `.screen--slice-quiz` or `.screen--picture-quiz`. That is what lets both
pages have a `.progress` and a `.prompt-banner` of their own without either
reaching into the other. Genuinely shared chrome lives in the "shared chrome"
section of `style.css`, and the travelling slice is unscoped on purpose — it is
appended to `<body>` while it flies.

**JavaScript finds elements by `data-` attribute, CSS styles by class.** So
renaming a class cannot break behaviour, and rewiring behaviour cannot break
the design.

**Reduced motion shortens movement, it never removes it.** `animations.css`
collapses durations and `animations.js` shortens the matching JavaScript
timings, so a child who has asked for less motion gets the same game rather
than a broken one.

## Notes on the current state

- `anime.min.js` is vendored and loaded but not yet used; the motion currently
  runs on CSS animations and the Web Animations API.
- `game.config.json` is an empty object, waiting for whatever metadata the game
  ends up needing.
- Sections 1 and 2 have four levels each; section 3 has one so far. A finished
  set-of-cards level offers exactly one button, and which one follows from
  whether a page comes after it: "Next" while there is somewhere to go, and
  "Play again" only on the last level of the last section — which is now
  section 3's, so section 2's fourth level hands the child forward instead.
- Two levels of the same section swap in place only where the controller has an
  `update()`. `sliceQuiz` does, so section 1 keeps its board and changes the
  melon; `pictureQuiz` does not, so section 2 changes the whole screen between
  levels - which is what four entirely different pictures want anyway.
