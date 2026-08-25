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
`pictureQuiz`, `pairQuiz`, `tankFlow` or `tankEquation` — that wires the page's
buttons and cleans up after itself.

**Green and red are reserved.** They are the only two colours in the game that
mean something: green is a right answer and red is a wrong one, everywhere,
without exception. So nothing decorative is allowed to wear either of them. The
card accents are cyan, amber, indigo and violet (`ACCENT_COLORS` in `pages.js`,
with a hex per name in each screen's block in `style.css`); the water lab's
number pad runs through a rainbow with those two hues cut out of it; the chips
that label a tank are violet; the progress bar runs blue into violet; and the
one green thing on the sum screen is the answer itself, which turns green at the
moment it lands and not a beat before. The pictures are the exception that
proves the rule - a watermelon is red inside and green outside, and a slice of
pizza has tomato on it. Those are drawings of food, not cards, borders or
badges, and nothing about them says yes or no.

Adding a colour anywhere in the game means checking it against this first.

**Section 3's banner folds away** once the voice has finished, as section 1's
does: the sentence has been said and the board is what is left to look at.
Section 2 is the odd one out there, and for a reason — its banner is carrying
the target fraction, so it dissolves and leaves the fraction behind.

**A wrong picture in section 2 is answered, not handed back.** It goes red and
shakes, and then a pop-up opens over the board: the picture that was tapped,
the pieces it is made of — the ones that count above, all of them numbered
below — and the fraction that adds up to. That is the fraction the picture
actually shows, not the one the level asked for, and the one the level asked
for is still up in the banner behind it.

It is the last screen of section 1's counting lesson without the counting, and
that is deliberate. Section 1 counts a wrong answer out piece by piece, which
is right for one melon and one wrong option. Section 2 has four pictures and up
to two wrong ones a level, so counting each of them out in turn is a wait
rather than a lesson — by then the child has already watched it done. So
nothing here is animated beyond the pop-up arriving, and there is nothing to
work through: "Got it" is the only way out, and pressing it is what takes that
picture off the board for good. The pictures that are left keep their cells, so
nothing the child is still looking for moves.

The board is not put away while the pop-up is up — it is dimmed behind it, with
the tapped picture still wearing its red, so what is being answered is never in
doubt. `lessonPieces` in `pages.js` is the whole of what the card is built
from: how many pieces the picture has, how many of them count, and what one
piece of it looks like on its own.

**Section 3 shares no code with section 2**, so either can be reworked without
the other following along. It behaves as section 2 does — tap a set of cards,
the set is judged as one — but it is written out separately everywhere it
lives: its levels and markup sit beside the other sections' in `pages.js`, its
controller beside the other controllers in `app.js`, and every rule that draws
its board is scoped to `.screen--pair-quiz` in `style.css` section 9, with its
viewport rules in `responsive.css` section 8. The three bands around that board
are shared with every other page.

**Section 4 is one continuous four-step water lab.** The child first writes
`1/4` for the tank in front of them, then `2/4` for the second tank that joins
it. Both solved tanks stay on the board while an empty collecting tank and two
pipe branches appear. The left tap must be opened first, followed by the right;
the source tanks visibly drain while the collector fills. The tanks and pipes
are inline SVG, so the same art stays sharp and its water bands remain
independently animated at every screen size.

**The collecting tank is not read out to the child.** The water arrives and the
tank wears no fraction: what has collected in it is the fourth step, and it is
asked rather than announced. The pipes and taps fold away, the two spent sources
shrink to the top of the board, the tank that was filled comes forward, and the
same two boxes the child has already used twice arrive beside it, with the
number pad still standing wherever it was last put down.
Nothing writes `3/4` anywhere in the page — not even behind a visibility rule —
until the child has written it themselves, and only then does the tank take that
fraction as its own chip.

All three fractions are written with one number pad, and the pad is not fixed to
the board. It floats over the screen and is picked up by the grip bar along its
top — dragged with a finger or a mouse, nudged with the arrow keys — and set down
anywhere the child likes, clear of whichever tank they want to see. Where they
leave it is where it stays for the rest of the lab, and it is the only thing on
this page that is dragged.

A tile is pressed, not carried: the digit drops into the box that is waiting —
the one wearing the blue ring — and pressing again corrects it in place. Nothing
is read until it is entered. The pad's Enter key runs the full width of its
bottom row and is the one thing that submits a fraction, so a two-figure
denominator is never marked wrong halfway through being written; Enter on half a
fraction shakes the boxes and points at the empty one rather than scoring it. A
wrong pair empties the box the mistake is in and leaves it waiting there, so the
next number goes straight where it is needed. The boxes are still real inputs, so
a physical keyboard writes in them and its Enter key does what the pad's does,
but they no longer summon the device's own keyboard: on this page the keyboard is
on the board.

Its layout is two pieces. The shared blue prompt banner across the top of the
board, and the board itself standing on the same sky as every other board
rather than inside a frame of its own. The banner behaves as section 1's and
section 3's do — it arrives with the voice, fills a bar in step with the clip
and folds away once the sentence has been said. It says it once. The three
steps after the first are not written at all: each is the same question about a
different tank, and which tank it is about is said by which tank is standing in
the middle of the board with the boxes beside it.

Beyond that sentence nothing on the board is written down. No name plate over a
tank, no caption under a tap, and no band of guidance under the board: which
tank is being asked about is said once in the banner and shown by where the tank
is standing, a fraction that has been read appears as a chip on the tank it
belongs to, a fraction that has not turns the two boxes red, the tap that is
next to turn rocks while the other wears a padlock, and what the experiment came
to is the water standing in the collecting tank. The running commentary is kept
for a screen reader alone, in a live region at the foot of the board.

The pipes and the taps are drawn in the same ink-outlined style as everything
else on the board. A run of pipe is one path stroked five times over, widest
first — the ink line, then three narrowing lighter strokes that shade it into a
slim round cyan tube, then the moving water glints. It has to be concentric
strokes rather than a gradient: the stroke is a non-scaling one on a canvas
that is stretched flat, so a gradient across the path runs across the whole
band the pipe crosses instead of across the pipe, and the horizontal run comes
out one even colour. The glints
are pale enough to stay visible against the cyan pipe without becoming a broad
white stripe.

A tap is a polished steel fitting with a slim cyan enamel quarter-turn handle,
all in SVG. Turning it rotates the handle ninety degrees, so open and closed are
different silhouettes. Its disabled padlock is inline vector artwork too,
rather than a platform-dependent emoji.

Where the pipes go is the one piece of geometry that cannot be written down in
advance: the tanks are sized in pixels and placed in percentages, so where their
bases and rims land moves with the viewport. So each run is drawn from the very
top of its own canvas to the very bottom, and CSS stretches that canvas over
exactly the band the pipes have to cross — the base of the source tanks down to
a little way inside the collecting tank. The taps then hang off the same two
numbers, which is why their `top` is a `calc()` rather than a figure. Every rule
that draws the board is scoped to `.screen--tank-flow` in `style.css`
section 10, with its viewport rules in `responsive.css` section 9.

**Then the lab is written down.** The last page of the section is a `tankEquation`
board, and nothing on it is answered: everything it shows has already been read
by the child. It is the one page of the game with no banner over it, for that
reason - there is nothing here to answer, so there is nothing to ask, and a
title telling the child to add two fractions would only stand between them and
the tanks doing it. The sentence is kept in the page as a screen-reader heading,
which has no picture to read it off, and the room the banner would have taken is
spent on the tanks: they are the largest they are anywhere in the game here.

It is one grid, five columns wide and two rows deep. The top row
is the water — tank, `+`, tank, `=`, tank — and the bottom row is the same
sentence in figures, in the same five columns, so a fraction stands directly
under the tank it is a reading of and the plus in figures stands under the plus
in water. The numerator of the last column is written `1+2` rather than `3`,
because the step the page exists to show is the numerators being added over a
denominator that never changed.

The three fractions are drawn as the little cards the rest of the game is made
of - a white face, a heavy ink line round it and a stack of bright bands under
the bottom edge - and each column takes a colour of its own: violet, amber, and
blue for the tank the water arrived in. That is not only decoration. Three
fractions in identical white boxes read as one long number; three fractions in
three colours read as three fractions.

The five columns arrive one at a time — tank, plus, tank, equals, total — so the
sentence is built in front of the child rather than presented finished, and a
column that has not arrived is neither drawn nor read out. The grid is laid out
from all five at once, so nothing shifts as they land.

Then a sixth beat adds them up. The `1` and the `2` slide in towards each other
while the plus closes up between them, and where the two of them met a `3`
arrives — the box takes the green of a right answer, the chip under it turns
with it, and the tank above lights with the same green. Green is the one thing
that column was not wearing until this moment, which is what lets it mean
"this is the answer" rather than reading as a colour that was sitting there all
along. Both states of that numerator live in one grid cell of one
box, so the box is sized by the wider of them and the swap moves nothing else in
the sentence. The fraction around it is one image with one name, and that name is
swapped with the figures, so the answer is not in the page a beat before it is
shown. The tanks are the lab's
own tanks, drawn by the same rules: the block that draws a tank is scoped to
both screens, and only how big it is and where it stands belongs to one of them.
The board is `style.css` section 11, with its viewport rules in
`responsive.css` section 10.

**Every page is the same three bands.** A header holding the progress bar, the
board, and a footer holding the way on — in that order, on every page of the
game, with no exceptions:

```html
<section class="screen screen--pair-quiz">
  <header class="page-header">…the progress bar…</header>
  <div    class="page-body">…the board…</div>
  <footer class="page-footer">…Skip section, and Next or Play again…</footer>
</section>
```

All three are built by `pageMarkup()` in `pages.js`, which every markup builder
returns; a page type writes the board and nothing else. The two strips are rows
of the screen grid whose heights are tokens — `--chrome-header-h` and
`--chrome-footer-h`, measured from the button that stands in it — so they hold
their depth whether anything is showing in them or not. Nothing shifts when a
finished level puts the way on into the footer, and the board between them
starts and ends at the same height on every page. The screen fills the shell
rather than being centred in it, which is what puts the two strips at the same
depth on screen and not merely at the same size.

**The footer holds both buttons.** Skip section at the left end, quiet and
outlined; the way on centred on the strip, and centred whether Skip is beside
it or not. Which button that is follows from whether a page comes after this
one — Next while there is somewhere to go, Play again only on the last page of
the last section. Both are the same size, from the action tokens, so the strip
cannot change depth with the word on the button. Skip is mounted on every page
and starts hidden, because only the router knows what follows the page it is
mounting; `showSkip()` in `app.js` unhides it on arrival, and the click is
delegated from the shell because the button is rebuilt with every screen.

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

A card built by the kit needs nothing further for the pop-up that answers it if
it is tapped by mistake: `CARD_SHAPES` already says whether one piece of it is a
wedge or a square, and the spec says what colour that piece is. A card drawn by
hand is not readable that way, so it needs one line in `HAND_DRAWN_PIECES`
instead — the shape of one of its pieces (`wedge`, `square` or `triangle`) and
the colour it is.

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
- Sections 1 through 3 have four levels each. Section 4 has two: the guided lab,
  which has four internal steps of its own, and the sum written out. Its
  progress bar counts all five of those steps across the two screens rather than
  restarting, because they are five steps of one experiment. A finished level
  offers exactly one button, and which one follows from whether a page comes
  after it: "Next" while there is somewhere to go, and "Play again" only on the
  sum screen, the final page of the game. Where
  that answer changes between two levels of one section, the router takes the
  full screen change rather than swapping the level in place under a button
  that is now the wrong one.
- Two levels of the same section swap in place only where the controller has an
  `update()`. `sliceQuiz` does, so section 1 keeps its board and changes the
  melon; `pictureQuiz` does not, so section 2 changes the whole screen between
  levels - which is what four entirely different pictures want anyway.
