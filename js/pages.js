/* ===========================================================================
   pages.js - every page of the game, and the markup each one is built from.

   This file is the content layer. It holds no game logic and touches no live
   DOM: it exports level records and functions that return markup, so adding a
   level means adding a record here rather than editing the orchestrator.

   A page is one screen the child works through. `type` picks the controller in
   app.js that knows how to run it:

     sliceQuiz    - a watermelon cut into equal slices, four fraction options.
     pictureQuiz  - a grid of pictures; tap the ones showing the target fraction.
     pairQuiz     - a grid of fractions; tap the ones that are like fractions.
     tankFlow     - identify two tank fractions, then combine them with taps.

   Sections are ordered, their levels are ordered, and PAGES is all of them
   flattened into the single running order the game follows.
   ======================================================================== */

window.GamePages = (function buildPages() {
  "use strict";

  /* --------------------------------------------------------------- words --
     Spoken-form numbers, used for the screen-reader labels that sit beside
     every fraction. Nothing here is shown on screen.
     ---------------------------------------------------------------------- */

  // Up to fifteen, because section 4 runs to fifteenths.
  const NUMBER_WORDS = [
    "zero", "one", "two", "three", "four", "five", "six", "seven",
    "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen",
  ];
  const DENOMINATOR_WORDS = {
    2: "halves",
    3: "thirds",
    4: "fourths",
    5: "fifths",
    6: "sixths",
    7: "sevenths",
    8: "eighths",
    9: "ninths",
    10: "tenths",
    11: "elevenths",
    12: "twelfths",
    13: "thirteenths",
    14: "fourteenths",
    15: "fifteenths",
  };

  /* The four card accents, in the order options and pictures are laid out.

     Red and green are not in this list and never will be: those two colours
     are the game's verdict, and a card that is already wearing one of them
     cannot be marked with it. So the decorative accents are drawn from the
     rest of the wheel - cyan, amber, indigo, violet - and a right or a wrong
     answer is the only thing on a board that ever turns green or red. */
  const ACCENT_COLORS = ["cyan", "amber", "indigo", "violet"];

  // Section 3's boards run to six cards, so they carry a list of their own -
  // taken modulo its length, so a six-card board gets a colour each rather
  // than running off the end of the four above. Same rule: no verdict colours.
  const PAIR_ACCENT_COLORS = ["cyan", "amber", "indigo", "violet", "orange", "blue"];

  function numberWord(value) {
    return NUMBER_WORDS[value] || String(value);
  }

  // One of them is a fourth; two of them are fourths. Halves is the only name
  // that does not simply lose its "s", and "over 7" is already singular.
  const SINGULAR_DENOMINATORS = { 2: "half" };

  function fractionWords(top, bottom) {
    const name = DENOMINATOR_WORDS[bottom] || `over ${bottom}`;
    if (top !== 1) return `${numberWord(top)} ${name}`;
    return `one ${SINGULAR_DENOMINATORS[bottom] || name.replace(/s$/, "")}`;
  }

  /* ------------------------------------------------------ melon geometry --
     The melon is a circle at (210, 210). Slice 0 points straight up and the
     rest follow clockwise, so slice i spans the wedge centred on
     -90 + i * 360/total. Every path below is derived from that one rule, which
     is why a level only has to say how many slices it wants.
     ---------------------------------------------------------------------- */

  const CX = 210;
  const CY = 210;
  const RIND_RADIUS = 177;
  const CUT_RADIUS = 172;
  const COVER_RADIUS = 183;

  function round(value) {
    return Math.round(value * 10) / 10;
  }

  function polar(radius, degrees) {
    const radians = (degrees * Math.PI) / 180;
    return [CX + radius * Math.cos(radians), CY + radius * Math.sin(radians)];
  }

  function sliceStep(total) {
    return 360 / total;
  }

  function sliceCenterAngle(total, index) {
    return -90 + index * sliceStep(total);
  }

  function sliceEdgeAngle(total, index) {
    return -90 - sliceStep(total) / 2 + index * sliceStep(total);
  }

  function sectorPath(total, index, radius) {
    const [x1, y1] = polar(radius, sliceEdgeAngle(total, index));
    const [x2, y2] = polar(radius, sliceEdgeAngle(total, index + 1));
    return `M${CX} ${CY} L${round(x1)} ${round(y1)} A${radius} ${radius} 0 0 1 ${round(x2)} ${round(y2)} Z`;
  }

  // Seeds are only scattered across the slices that still have flesh, so a
  // blank wedge stays properly blank. Fixed offsets keep the pattern stable
  // per level rather than reshuffling on every rebuild.
  const SEED_LAYOUT = {
    4: [[0.44, -0.34], [0.58, 0.3], [0.72, -0.26], [0.84, 0.32]],
    3: [[0.46, -0.3], [0.63, 0.3], [0.79, -0.24]],
  };

  function seedMarkup(total, filledIndexes) {
    const layout = SEED_LAYOUT[total <= 5 ? 4 : 3];
    const halfWidth = sliceStep(total) / 2;

    return filledIndexes
      .map((index) => {
        const center = sliceCenterAngle(total, index);
        return layout
          .map(([radiusFactor, angleFactor]) => {
            const angle = center + angleFactor * halfWidth;
            const [x, y] = polar(RIND_RADIUS * radiusFactor, angle);
            return `<ellipse cx="${round(x)}" cy="${round(y)}" rx="5" ry="10" transform="rotate(${round(angle + 90)} ${round(x)} ${round(y)})" />`;
          })
          .join("");
      })
      .join("");
  }

  /* Which slices are coloured, which are blank, and the order pieces leave the
     melon in during the counting lesson: coloured first, which is exactly the
     order the covers, the erasers and the tray slots are numbered in. */
  function melonLayout(level) {
    const { total, filled } = level;
    const blankIndexes = level.blanks
      ? [...level.blanks].sort((a, b) => a - b)
      : Array.from({ length: total - filled }, (unused, offset) => filled + offset);
    const filledIndexes = Array.from({ length: total }, (unused, slice) => slice).filter(
      (slice) => !blankIndexes.includes(slice),
    );
    const sliceOrder = [...filledIndexes, ...blankIndexes];

    // Where each travelling piece starts from, in the melon's own viewBox
    // coordinates. app.js maps these to screen pixels when a flight begins.
    const sliceOrigins = sliceOrder.map((slice) => {
      const angle = sliceCenterAngle(total, slice);
      const [x, y] = polar(RIND_RADIUS * 0.53, angle);
      return { x, y, rotation: angle - 90 };
    });

    return { total, filled, blankIndexes, filledIndexes, sliceOrder, sliceOrigins };
  }

  function melonMarkup(layout) {
    const { total, filledIndexes, blankIndexes, sliceOrder } = layout;

    const blankWedges = blankIndexes
      .map(
        (index) =>
          `<path d="${sectorPath(total, index, CUT_RADIUS)}" fill="#fffdf9" stroke="#111820" stroke-width="8" stroke-linejoin="round" clip-path="url(#melonClip)" />`,
      )
      .join("");

    const covers = [
      ...filledIndexes.map(
        (index, slot) => `<path data-extraction-cover="${slot}" d="${sectorPath(total, index, COVER_RADIUS)}" />`,
      ),
      ...blankIndexes.map((index) => `<path data-blank-cover d="${sectorPath(total, index, COVER_RADIUS)}" />`),
    ].join("");

    const cuts = Array.from({ length: total }, (unused, index) => {
      const [x, y] = polar(CUT_RADIUS, sliceEdgeAngle(total, index));
      return `<path d="M${CX} ${CY} L${round(x)} ${round(y)}" />`;
    }).join("");

    const erasers = sliceOrder
      .map((index, slot) => `<path data-slice-eraser="${slot}" d="${sectorPath(total, index, COVER_RADIUS)}" />`)
      .join("");

    return `
      <circle cx="${CX}" cy="${CY}" r="${RIND_RADIUS}" fill="url(#melonRind)" stroke="#111820" stroke-width="8" />
      <circle cx="${CX}" cy="${CY}" r="153" fill="#a8e749" />
      <circle cx="${CX}" cy="${CY}" r="136" fill="url(#melonFlesh)" />
      ${blankWedges}
      <g fill="#101317">${seedMarkup(total, filledIndexes)}</g>
      <g class="extraction-covers" aria-hidden="true">${covers}</g>
      <g fill="none" stroke="#111820" stroke-width="8" stroke-linecap="round">${cuts}</g>
      <circle cx="${CX}" cy="${CY}" r="${RIND_RADIUS}" fill="none" stroke="#111820" stroke-width="8" />
      <g class="slice-erasers" aria-hidden="true">${erasers}</g>
    `;
  }

  /* ------------------------------------------------------- lesson pieces --
     The little slices that fill the two counting trays, and the free-flying
     copy that travels between the melon and a tray.
     ---------------------------------------------------------------------- */

  const SEED_PATH = "M31 41q5-8 9 0-4 7-9 0m17 8q5-8 9 0-4 7-9 0";
  const FLESH_PATH = "M40 5 74 66Q40 78 6 66Z";
  const RIND_PATH = "M6 66Q40 78 74 66L70 59Q40 70 10 59Z";

  function miniSliceMarkup(number) {
    const detail = number
      ? `<text class="lesson-slice__number" x="40" y="57">${number}</text>`
      : `<path class="mini-slice__seed" d="${SEED_PATH}" />`;

    return `
      <path class="mini-slice__flesh" d="${FLESH_PATH}" />
      <path class="mini-slice__rind" d="${RIND_PATH}" />
      ${detail}
    `;
  }

  function trayMarkup(count, outline) {
    return Array.from({ length: count }, (unused, index) => {
      const slotAttribute = outline ? "data-denominator-slot" : "data-numerator-slot";
      const variant = outline ? "lesson-slice--outline" : "lesson-slice--filled";
      return `<svg class="lesson-slice ${variant}" ${slotAttribute}="${index}" viewBox="0 0 80 76" aria-hidden="true">${miniSliceMarkup(outline ? index + 1 : 0)}</svg>`;
    }).join("");
  }

  // A real element rather than a markup string: the flight animates this node
  // directly, so animations.js needs something it can append and transform.
  function sliceGraphic(filled) {
    const namespace = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(namespace, "svg");
    svg.setAttribute("viewBox", "0 0 80 76");
    svg.setAttribute("aria-hidden", "true");

    const flesh = document.createElementNS(namespace, "path");
    flesh.setAttribute("class", "mini-slice__flesh");
    flesh.setAttribute("d", FLESH_PATH);

    const rind = document.createElementNS(namespace, "path");
    rind.setAttribute("class", "mini-slice__rind");
    rind.setAttribute("d", RIND_PATH);

    svg.append(flesh, rind);

    if (filled) {
      const seeds = document.createElementNS(namespace, "path");
      seeds.setAttribute("class", "mini-slice__seed");
      seeds.setAttribute("d", SEED_PATH);
      svg.append(seeds);
    }

    return svg;
  }

  /* ---------------------------------------------------------- answer row --
     Options are written "3/4", with a trailing "*" marking the correct one, so
     a level record stays readable at a glance.
     ---------------------------------------------------------------------- */

  function answersMarkup(options) {
    return options
      .map((option, index) => {
        const isCorrect = option.endsWith("*");
        const value = isCorrect ? option.slice(0, -1) : option;
        const [top, bottom] = value.split("/");
        return `
          <button class="answer answer--${ACCENT_COLORS[index]}" type="button" style="--i: ${index}" data-value="${value}"${isCorrect ? ' data-correct="true"' : ""}>
            <span class="sr-only">${fractionWords(Number(top), Number(bottom))}</span>
            <span class="fraction" aria-hidden="true">
              <span class="fraction__top">${top}</span>
              <span class="fraction__bottom">${bottom}</span>
            </span>
            <span class="answer__icon" aria-hidden="true"></span>
          </button>
        `;
      })
      .join("");
  }

  /* ------------------------------------------------------- screen markup --
     One builder per page type. Each returns the inside of the screen element;
     app.js owns the element itself, so a page never has to know how it is
     mounted or torn down.
     ---------------------------------------------------------------------- */

  const MELON_DEFS = `
    <defs>
      <radialGradient id="melonFlesh" cx="45%" cy="40%" r="70%">
        <stop offset="0" stop-color="#ff6571" />
        <stop offset="1" stop-color="#ff344d" />
      </radialGradient>
      <linearGradient id="melonRind" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#61d45a" />
        <stop offset="1" stop-color="#24a84c" />
      </linearGradient>
      <filter id="softShadow" x="-30%" y="-30%" width="160%" height="170%">
        <feDropShadow dx="0" dy="12" stdDeviation="8" flood-color="#126489" flood-opacity=".2" />
      </filter>
      <clipPath id="melonClip">
        <circle cx="210" cy="210" r="172" />
      </clipPath>
    </defs>
  `;

  /* -------------------------------------------------------- page structure --
     Every page of the game is the same three bands, in the same order, built
     by the same three functions below. Nothing is duplicated per page type and
     nothing is faked with padding, so a page cannot quietly grow a header of
     its own shape or put its button somewhere the last page did not.

       page-header   the progress bar, and nothing else
       page-body     the board - the only part a page type writes for itself
       page-footer   the way on, centred

     The two chrome bands are held open whether their contents are showing or
     not - their heights are the tokens in style.css section 1 - so the board
     between them starts and ends at the same place on every page, in every
     state of a page, and nothing shifts when a level is answered.
     ---------------------------------------------------------------------- */

  function progressMarkup(page) {
    return `
      <div class="progress" data-progress aria-label="Level ${page.levelNumber} of ${page.levelCount}">
        <span class="progress__label" data-progress-label>${page.levelNumber} of ${page.levelCount}</span>
        <span class="progress__track" aria-hidden="true">
          <span class="progress__fill" data-progress-fill style="width: ${(page.levelNumber / page.levelCount) * 100}%"></span>
        </span>
      </div>
    `;
  }

  function headerMarkup(page) {
    return `<header class="page-header">${progressMarkup(page)}</header>`;
  }

  /* One way on, and only one. While a page still follows, a finished level
     hands the child forward; only the last one, with nowhere to go, offers the
     board over again. Both buttons are the same size - see the action tokens -
     so which one a level ends at cannot change the depth of the strip. */
  function footerMarkup(page) {
    const wayOn = page.isLastPage
      ? `<button class="replay-button" type="button" data-replay disabled>Play again</button>`
      : `<button class="lesson-next" type="button" data-lesson-next disabled>
           <span>Next</span>
           <span class="lesson-next__arrow" aria-hidden="true">&rarr;</span>
         </button>`;

    return `
      <footer class="page-footer">
        ${wayOn}
      </footer>
    `;
  }

  function promptRowMarkup(promptInner) {
    if (!promptInner) return "";
    return `
      <div class="page-prompt">
        <div class="prompt-banner" data-prompt-banner>
          <span class="prompt-rays" aria-hidden="true">&#10022;</span>
          <h1 class="prompt-title">${promptInner}</h1>
          <span class="prompt-rays" aria-hidden="true">&#10022;</span>
        </div>
      </div>
    `;
  }

  // Every playable page uses the same prompt row so its panel keeps one size
  // and position throughout the game.
  function pageMarkup(page, body, promptInner) {
    return `
      ${headerMarkup(page)}
      ${promptRowMarkup(promptInner)}
      <div class="page-body">${body}</div>
      ${footerMarkup(page)}
    `;
  }

  function sliceQuizMarkup(page) {
    const layout = melonLayout(page);

    return pageMarkup(
      page,
      `
      <div class="picture-card" data-picture-card>
        <div class="drop-board">
          <span class="spark spark--one" aria-hidden="true">&#10022;</span>
          <span class="spark spark--two" aria-hidden="true">&#10022;</span>
          <svg
            class="watermelon"
            viewBox="0 0 420 420"
            role="img"
            aria-labelledby="watermelon-title watermelon-description"
          >
            <title id="watermelon-title" data-melon-title>A watermelon divided into ${numberWord(page.total)} slices</title>
            <desc id="watermelon-description" data-melon-desc>${numberWord(page.filled)} of the ${numberWord(page.total)} equal slices are colored.</desc>
            ${MELON_DEFS}
            <g data-melon-body filter="url(#softShadow)">${melonMarkup(layout)}</g>
          </svg>
        </div>
      </div>

      <div class="quiz-content" data-quiz-content>
        <div class="answers" data-answers aria-label="Choose an answer">${answersMarkup(page.options)}</div>

        <p class="feedback" data-feedback aria-live="polite"></p>
      </div>

      <section class="fraction-lesson" data-fraction-lesson aria-hidden="true" aria-labelledby="lesson-title">
        <header class="lesson-heading">
          <h2 id="lesson-title">Count the watermelon pieces</h2>
        </header>

        <div class="lesson-step lesson-step--numerator">
          <div class="piece-tray piece-tray--filled" data-numerator-tray style="--count: ${page.filled}"
               aria-label="${numberWord(page.filled)} colored pieces">${trayMarkup(page.filled, false)}</div>
        </div>

        <div class="lesson-divider" aria-hidden="true"></div>

        <div class="lesson-step lesson-step--denominator">
          <div class="piece-tray piece-tray--all" data-denominator-tray style="--count: ${page.total}"
               aria-label="${numberWord(page.total)} pieces altogether">${trayMarkup(page.total, true)}</div>
        </div>

        <div class="lesson-fraction-card" data-lesson-card aria-label="${fractionWords(page.filled, page.total)}">
          <span class="lesson-fraction-card__top" data-lesson-card-top>${page.filled}</span>
          <span class="lesson-fraction-card__line" aria-hidden="true"></span>
          <span class="lesson-fraction-card__bottom" data-lesson-card-bottom>${page.total}</span>
        </div>
      </section>
    `,
      page.prompt.text
    );
  }

  /* ------------------------------------------------------- picture shapes --
     What each section 2 picture is, as a shape, and the only place that is
     written down - so the drawing and the board can never disagree about it.

       square  a tray or a bar, cut into straight-edged pieces
       round   a pie, a tart, a wheel, a fruit, cut into wedges

     The picture kit further down reads this to pick the builder that draws a
     card; dealtCards below reads it to lay the four of them out.
     ---------------------------------------------------------------------- */

  const CARD_SHAPES = {
    "chocolate-bar": "square",
    sandwich: "square",
    pizza: "round",
    cookie: "round",

    "layer-cake": "square",
    "wafer-bar": "square",
    orange: "round",
    "jelly-tart": "round",

    "brownie-tray": "square",
    "granola-bar": "square",
    "apple-pie": "round",
    "cheese-wheel": "round",

    "candy-pack": "square",
    "fudge-tray": "square",
    "jam-tart": "round",
    "berry-pie": "round",
  };

  /* --------------------------------------------------------- dealing them --
     The cards sit in a two-column grid, so a card's neighbours are the one
     beside it and the one below it. Dealt in the order the level lists them,
     every level came out sorted - trays along the top, circles along the
     bottom - and a board that is sorted is a pattern to learn instead of a
     fraction to read.

     So the shapes are dealt around the ring instead: top left, top right,
     bottom right, bottom left, taking a different shape each time for as long
     as the level's mix allows. On the usual two and two that lands the shapes
     diagonally, which is the only way neither row nor column comes out all
     circles or all trays. Inside that everything is shuffled - which shape
     opens the deal, which picture of that shape comes first, and which way
     round the ring is walked - so which picture holds which corner, and with
     it which accent colour and which corners the answers are in, changes every
     time the level is dealt.

     The levels themselves do the rest of the work: each one has a different
     mix of shapes among its answers - one of each, one tray and two circles,
     two trays, two trays and a circle - so there is no arrangement left for a
     child to learn instead of learning the fraction. How many answers a level
     has is no clue either, because nothing on screen counts them: every card
     is judged on its own tap and no card waits for another.
     ---------------------------------------------------------------------- */

  function shuffled(items) {
    const copy = [...items];
    for (let index = copy.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(Math.random() * (index + 1));
      [copy[index], copy[swap]] = [copy[swap], copy[index]];
    }
    return copy;
  }

  // The positions of a two-column grid walked round the outside: the top left
  // corner, down the right column, then back up the left. Walked the other way
  // half the time, so the corner the deal opens on is not the only thing that
  // moves between one run of a level and the next.
  function ringOrder(count) {
    const positions = Array.from({ length: count }, (unused, index) => index);
    const left = positions.filter((index) => index % 2 === 0);
    const right = positions.filter((index) => index % 2 === 1);
    const ring = [left[0], ...right, ...left.slice(1).reverse()];
    return Math.random() < 0.5 ? ring : [ring[0], ...ring.slice(1).reverse()];
  }

  function dealtCards(cards) {
    // Grouped by shape, each group shuffled, and the groups themselves left in
    // a shuffled order - so which shape takes the first corner is not fixed
    // either.
    const groups = [];
    shuffled(cards).forEach((card) => {
      const shape = CARD_SHAPES[card.id];
      const group = groups.find((entry) => entry.shape === shape);
      if (group) group.cards.push(card);
      else groups.push({ shape, cards: [card] });
    });

    const order = [];
    let previous = null;
    while (order.length < cards.length) {
      const waiting = groups
        .filter((group) => group.cards.length)
        .sort((one, other) => other.cards.length - one.cards.length);
      // The fullest shape that is not the one just dealt. When the only cards
      // left are that shape's, the alternation has run out and they follow on:
      // a level of three trays and one pie spreads them as far as it can.
      const group = waiting.find((entry) => entry !== previous) || waiting[0];
      order.push(group.cards.shift());
      previous = group;
    }

    const ring = ringOrder(cards.length);
    const dealt = [];
    order.forEach((card, index) => {
      dealt[ring[index]] = card;
    });
    return dealt;
  }

  /* The picture cards for section 2. Art lives in ART below, keyed by card id,
     so a level record stays a short list of what each picture represents. */
  function pictureCardMarkup(card, index) {
    return `
      <button
        class="object-card object-card--${ACCENT_COLORS[index]}"
        type="button"
        style="--card-index: ${index}"
        data-object-card
        data-card-id="${card.id}"${card.correct ? ' data-correct="true"' : ""}
        data-fraction="${card.fraction}"
        data-object-name="${card.name}"
        aria-pressed="false"
        aria-label="${card.label}"
      >
        <span class="object-card__art">${ART[card.id]}</span>
        <span class="object-card__status" aria-hidden="true"></span>
      </button>
    `;
  }

  /* The card a wrong picture is answered with, and it is empty: which picture
     was tapped is not known until one is, so the board is built with the frame
     and app.js fills it in. See the answer card block below for what goes in
     the trays.

     A pop-up over the board rather than a page of its own. It says one thing -
     this is the picture, these are its pieces, this is the fraction - and there
     is nothing to work through, so it does not need the screen and the board
     does not need putting away: it stands over it, and the board is still there
     behind it, one picture lighter, when it goes. */
  function pictureLessonMarkup() {
    return `
      <div class="picture-lesson" data-picture-lesson aria-hidden="true">
        <div
          class="picture-lesson__panel"
          role="dialog"
          aria-modal="true"
          aria-labelledby="picture-lesson-title"
          data-lesson-panel
        >
          <h2 class="picture-lesson__title" id="picture-lesson-title" data-lesson-title>The pieces</h2>

          <div class="picture-lesson__stage">
            <div class="picture-lesson__art" data-lesson-art aria-hidden="true"></div>

            <div class="picture-lesson__count">
              <div class="piece-tray piece-tray--filled" data-numerator-tray></div>
              <div class="lesson-divider" aria-hidden="true"></div>
              <div class="piece-tray piece-tray--all" data-denominator-tray></div>
            </div>

            <div class="lesson-fraction-card" data-lesson-card>
              <span class="lesson-fraction-card__top" data-lesson-card-top></span>
              <span class="lesson-fraction-card__line" aria-hidden="true"></span>
              <span class="lesson-fraction-card__bottom" data-lesson-card-bottom></span>
            </div>
          </div>

          <button class="lesson-done" type="button" data-lesson-done disabled>Got it</button>
        </div>
      </div>
    `;
  }

  function pictureQuizMarkup(page) {
    const [top, bottom] = page.target.split("/");

    return pageMarkup(
      page,
      `
      <div class="object-grid" data-object-grid role="group" aria-label="Picture fraction choices">
        ${dealtCards(page.cards).map(pictureCardMarkup).join("")}
      </div>

      <div class="feedback-panel" data-feedback-panel aria-live="polite" aria-atomic="true">
        <span class="feedback-panel__icon" data-feedback-icon aria-hidden="true"></span>
        <p data-feedback></p>
      </div>

      ${pictureLessonMarkup()}
    `,
      `<span class="prompt-sentence">${page.prompt.text}</span>
       <span class="target-fraction" aria-label="${fractionWords(Number(top), Number(bottom))}">
         <span>${top}</span><span aria-hidden="true"></span><span>${bottom}</span>
       </span>`
    );
  }

  /* ------------------------------------------------------ pair quiz cards --
     Section 3's cards are fractions and nothing else, so the fraction is drawn
     rather than written out with a slash: a numerator over a rule over a
     denominator, the same three-row glyph the rest of the game uses, so the
     bottom number the child is comparing is unmistakably the bottom number.

     The board is shuffled on every mount. A child who has learnt that the pair
     is on the right has learnt nothing about fractions, and unlike section 2
     there are no shapes to spread out here - every card is the same kind of
     object - so a plain shuffle is the whole of it. The accents are keyed to
     the position rather than to the card, so the board wears a different
     arrangement of colour each time as well.
     ---------------------------------------------------------------------- */

  function pairCardMarkup(card, index) {
    const [top, bottom] = card.fraction.split("/");

    return `
      <button
        class="pair-card pair-card--${PAIR_ACCENT_COLORS[index % PAIR_ACCENT_COLORS.length]}"
        type="button"
        style="--card-index: ${index}"
        data-pair-card
        data-card-id="${card.id}"${card.pair ? ` data-pair="${card.pair}"` : ""}
        data-fraction="${card.fraction}"
        aria-pressed="false"
        aria-label="${fractionWords(Number(top), Number(bottom))}"
      >
        <span class="pair-card__fraction" aria-hidden="true">
          <span class="pair-card__top">${top}</span>
          <span class="pair-card__line"></span>
          <span class="pair-card__bottom">${bottom}</span>
        </span>
        <span class="pair-card__status" aria-hidden="true"></span>
      </button>
    `;
  }

  function pairQuizMarkup(page) {
    return pageMarkup(
      page,
      `
      <div
        class="pair-grid${page.cards.length > 4 ? " pair-grid--six" : ""}"
        data-pair-grid
        role="group"
        aria-label="Fraction choices"
      >
        ${shuffled(page.cards).map(pairCardMarkup).join("")}
      </div>

      <div class="feedback-panel" data-feedback-panel aria-live="polite" aria-atomic="true">
        <span class="feedback-panel__icon" data-feedback-icon aria-hidden="true"></span>
        <p data-feedback></p>
      </div>
    `,
      page.prompt.text
    );
  }

  /* -------------------------------------------------------- tank lab art --
     Section 4 needs one jar that can be shown at many different juice levels.
     The glass is a photograph and the juice is SVG drawn onto it, so the level
     stays crisp as the board rearranges itself while the juice bands remain
     separate DOM nodes for the controller to drain and fill one equal part at
     a time.

     The tank carries no writing at all - no name plate above it, no state chip
     beside it, and no fraction under it. Which tank is being asked about is
     said by the prompt panel and shown by where the tank is standing; what is
     in it is read off the dotted lines across the glass, by counting how many
     of the equal parts the water has reached. That is the whole exercise, so
     printing the answer beside it would be printing the answer.
     ---------------------------------------------------------------------- */

  /* The juice column, in its own coordinates: the transparent cavity inside
     JAR.png and nothing else. Measured off that file (1024 x 1536) - the safe
     interior runs x 205..819 and y 240..1400 - so the SVG below is 614 x 1160
     and the stylesheet lays it behind the glass walls and rim.

       .tank-unit__art   the whole jar, 1024 x 1536
       .tank-visual      the juice, 614 x 1160, placed inside the jar

     Everything the child counts is drawn in here, which is what keeps the juice
     and the equal parts it is divided into from ever disagreeing. */
  const TANK_COLUMN_W = 614;
  const TANK_COLUMN_H = 1160;

  /* One band per equal part, bottom-most first. Band 1 rests on the floor of
     the glass and every boundary between two bands falls on a division line. */
  function tankWaterBands(tank) {
    const bandHeight = TANK_COLUMN_H / tank.total;

    return Array.from({ length: tank.total }, (unused, offset) => {
      const band = offset + 1;
      const y = TANK_COLUMN_H - band * bandHeight;
      const filledClass = band <= tank.filled ? " is-filled" : "";
      const topClass = band === tank.filled && tank.filled > 0 ? " is-top" : "";
      const w = TANK_COLUMN_W;
      const bubbles = band % 2
        ? `<circle cx="${round(w * 0.26)}" cy="${round(y + bandHeight * 0.6)}" r="14" />
           <circle cx="${round(w * 0.68)}" cy="${round(y + bandHeight * 0.4)}" r="10" />`
        : `<circle cx="${round(w * 0.42)}" cy="${round(y + bandHeight * 0.54)}" r="12" />
           <circle cx="${round(w * 0.76)}" cy="${round(y + bandHeight * 0.72)}" r="9" />`;

      return `
        <g class="tank-water-band tank-water-band--${band}${filledClass}${topClass}" data-water-band="${band}">
          <rect class="tank-water-band__body" x="0" y="${round(y)}" width="${w}" height="${round(bandHeight) + 1}" />
          <path
            class="tank-water-band__wave"
            d="M0 ${round(y + 14)} Q${round(w * 0.25)} ${round(y - 10)} ${round(w * 0.5)} ${round(y + 14)} T${w} ${round(y + 14)} V${round(y + 52)} H0Z"
          />
          <g class="tank-water-band__bubbles">${bubbles}</g>
        </g>
      `;
    }).join("");
  }

  /* The equal parts, as a dotted rule on every boundary between two bands. This
     is what the fraction is read off - four sections with one filled is a
     quarter, and it is there to be counted whether the tank is empty or full,
     which is why the lines are drawn over the water rather than under it. */
  function tankDivisionLines(tank) {
    const bandHeight = TANK_COLUMN_H / tank.total;

    /* A line on every level from 1 up to the top of the measured column, so a
       five-part tank is marked 1 2 3 4 5 and each has a badge to match.

       The top line matters as much as the ones between: it says where the
       measured capacity ends, so the sliver of glass above it is plainly not
       one of the parts being counted. The floor of the tank is level 0 and gets
       no line - the tank's own base already draws it. */
    return Array.from({ length: tank.total }, (unused, offset) => {
      const y = round(TANK_COLUMN_H - (offset + 1) * bandHeight);
      return `<path d="M18 ${y}H${TANK_COLUMN_W - 18}" />`;
    }).join("");
  }

  function compactFractionMarkup(top, bottom, className = "tank-fraction") {
    return `
      <span class="${className}" aria-label="${fractionWords(top, bottom)}">
        <span>${top}</span>
        <span class="${className}__line" aria-hidden="true"></span>
        <span>${bottom}</span>
      </span>
    `;
  }

  function tankChipMarkup(tank, role) {
    if (role === "still") return "";
    if (role === "collector") {
      return `
        <div class="tank-collector-reading" data-collector-reading aria-hidden="true">
          ${compactFractionMarkup(tank.filled, tank.total, "tank-chip-fraction")}
        </div>
      `;
    }
    return `
      <div class="tank-answer-chip" data-answer-chip="${tank.id}" aria-hidden="true">
        ${compactFractionMarkup(tank.filled, tank.total, "tank-chip-fraction")}
      </div>
    `;
  }

  function tankMarkup(tank, role) {
    const titleId = `${tank.id}-tank-title`;
    const descriptionId = `${tank.id}-tank-description`;
    const filledWords = tank.filled
      ? `${numberWord(tank.filled)} of its ${numberWord(tank.total)} equal sections ${tank.filled === 1 ? "is" : "are"} filled with juice`
      : `all ${numberWord(tank.total)} equal sections are empty`;

    return `
      <article
        class="tank-unit tank-unit--${role} tank-unit--${tank.id}"
        data-tank-unit="${tank.id}"
        data-fill="${tank.filled}"
      >
        <div class="tank-unit__art" role="img" aria-labelledby="${titleId} ${descriptionId}">
          <span class="sr-only" id="${titleId}">${tank.label}</span>
          <span class="sr-only" id="${descriptionId}" data-tank-description="${tank.id}">A glass jar divided into ${numberWord(tank.total)} equal sections; ${filledWords}.</span>

          <svg class="tank-visual" viewBox="0 0 ${TANK_COLUMN_W} ${TANK_COLUMN_H}" aria-hidden="true">
            <defs>
              <linearGradient id="${tank.id}-water" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stop-color="#ffd85a" />
                <stop offset=".48" stop-color="#ff9f1c" />
                <stop offset="1" stop-color="#ef6411" />
              </linearGradient>
              <!-- The juice is clipped to the inside of the jar, so the
                   bottom band takes the curve of the jar's own corners. -->
              <clipPath id="${tank.id}-water-clip">
                <rect x="0" y="0" width="${TANK_COLUMN_W}" height="${TANK_COLUMN_H}" rx="70" />
              </clipPath>
            </defs>

            <g class="tank-water" clip-path="url(#${tank.id}-water-clip)" fill="url(#${tank.id}-water)">
              ${tankWaterBands(tank)}
            </g>

            <!-- Over the juice, not under it: the sections have to stay
                 countable at every level the tank is filled to. -->
            <g class="tank-ribs">${tankDivisionLines(tank)}</g>
          </svg>
        </div>
        ${tankChipMarkup(tank, role)}
      </article>
    `;
  }

  /* The answer, and only the answer: two boxes with a rule between them. There
     is no panel around them and no hint under them, and the pad the numbers
     come out of is no longer in here either - it floats over the whole board,
     one pad for all three questions, and goes wherever it is put. The sentence
     to answer is in the banner above the board, and what came of answering it
     is the colour of these two boxes and the fraction chip on the tank.

     Nothing is read until it is entered. The digits of a number gather in the
     box they are pressed into - up to three of them, so a tank cut into twelve
     or into a hundred can be written - and the pad's Enter key is the only
     thing that submits a fraction. So a denominator of more than one figure is
     never marked wrong halfway through being written.

     The boxes stay real inputs, so a physical keyboard still writes in them
     and a screen reader still calls them a numerator and a denominator. What
     they no longer do is summon the device's own keyboard - inputmode="none" -
     because on this page the keyboard is on the board.
     ---------------------------------------------------------------------- */

  const KEYPAD_DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];

  const KEY_SPRITES = {
    1: [702, 41, 180, 181],
    2: [895, 41, 178, 180],
    3: [1086, 41, 179, 181],
    4: [702, 232, 180, 180],
    5: [895, 232, 178, 180],
    6: [1086, 232, 179, 180],
    7: [702, 423, 180, 180],
    8: [895, 423, 178, 180],
    9: [1086, 423, 179, 180],
    0: [895, 614, 178, 176],
    erase: [1287, 137, 232, 230],
    confirm: [1287, 393, 232, 228],
  };

  function spriteVars(name) {
    const [x, y, width, height] = KEY_SPRITES[name];
    return `--sx:${x}; --sy:${y}; --sw:${width}; --sh:${height}`;
  }

  function fractionSlotMarkup(part, label) {
    return `
      <label class="tank-slot" data-slot="${part}">
        <span class="sr-only">${label}</span>
        <input
          type="text"
          inputmode="none"
          autocomplete="off"
          maxlength="3"
          pattern="[0-9]*"
          data-fraction-part="${part}"
          aria-label="${label}"
        />
      </label>
    `;
  }

  /* One pad for the whole lab, and it is not fixed to the question it answers:
     it floats over the board on its own, and it can be picked up by its grip
     and set down wherever the child wants it - over the sky, beside the tank,
     under the boxes. That is the only drag on this page. The tiles themselves
     are no longer carried anywhere; a tile is pressed, and the digit lands in
     whichever box is waiting.

     The pad is built once and lives beside the scene rather than inside any one
     entry, because there is one of it and three questions: whichever question
     is open is the one it writes into. See createTankFlow in app.js.

     Drawn as the cards of the sections before it are drawn - ink border, card
     radius, one bar of shadow - so the pad reads as one of this game's own
     pieces, and the grip along its top says which part of it to hold. */
  function keypadMarkup() {
    const keys = KEYPAD_DIGITS.map(
      (digit) => `
        <button
          class="tank-key tank-key--digit"
          type="button"
          style="${spriteVars(digit)}"
          data-key-digit="${digit}"
          aria-label="Write ${digit}"
        ></button>
      `,
    ).join("");

    return `
      <div
        class="tank-keypad is-idle"
        data-keypad
        role="group"
        aria-label="Number pad. Press numbers to write them in the highlighted box - up to three figures - then press Enter to move to the other box, and Enter again to check the fraction. Hold the grip at the top to move the pad anywhere on the screen."
      >
        <button
          class="tank-keypad__grip"
          type="button"
          data-keypad-grip
          title="Drag to move the number pad"
          aria-label="Move the number pad. Drag it, or use the arrow keys."
        >
          <span class="tank-keypad__grip-bars" aria-hidden="true"></span>
        </button>
        ${keys}
        <button
          class="tank-key tank-key--erase"
          type="button"
          style="${spriteVars("erase")}"
          data-key-erase
          aria-label="Erase the highlighted box"
        ></button>
        <!-- The answer is no longer read the moment both boxes are full: the
             child writes the fraction and then says it is finished, and this is
             what they say it with. It runs the width of the pad, so it is the
             one key that cannot be mistaken for a digit. -->
        <button
          class="tank-key tank-key--enter tank-key--confirm"
          type="button"
          style="${spriteVars("confirm")}"
          data-key-enter
          aria-label="Enter the fraction"
        ></button>
      </div>
    `;
  }

  function tankEntryMarkup(tank) {
    return `
      <form class="tank-entry" data-tank-entry="${tank.id}" novalidate>
        <div class="tank-entry__row">
          <div class="tank-fraction-input" role="group" aria-label="Fraction for ${tank.label}">
            ${fractionSlotMarkup("top", "Numerator, filled sections")}
            <span class="tank-fraction-input__line" aria-hidden="true"></span>
            ${fractionSlotMarkup("bottom", "Denominator, all equal sections")}
          </div>
        </div>
      </form>
    `;
  }

  /* The board is the blue prompt banner sections 2 and 3 open with, and then
     the scene the three tanks move around inside - a bare scene, not a panel
     in a frame, so the tanks stand on the sky the way the cards of the sections
     before them do.

     Nothing on this page is written out in words except the one sentence the
     banner opens with, which is spoken once and then folded away for good -
     the steps after it are not written at all. There is no panel of guidance
     under the board and no card of explanation at the end of it: what a right
     answer looks like is the fraction chip that appears beside the tank, what a
     wrong one looks like is the two boxes turning red, and what the experiment
     came to is the water standing in the collecting tank with its fraction
     beside it. The running commentary is kept, but only for a screen reader -
     see the live region at the foot of the board. */
  /* ------------------------------------------------------------- pipework --
     One run of pipe per source tank, drawn on a canvas 1000 by 620 that is
     stretched with `preserveAspectRatio="none"`, so a path written once fits
     whatever band of the board the pipes have been given.

     Both start at the very top of that canvas and end at the very bottom, and
     they are drawn on x = 178 and x = 822 - which are the middles of the two
     source tanks, as fractions of the scene. So wherever CSS puts the top and
     the bottom edges of the canvas, the run leaves the tanks it belongs to and
     arrives inside the collecting tank: see the pipework block in style.css
     section 10, which sets those two edges from the stage the lab is on.
     ---------------------------------------------------------------------- */

  const PIPE_A = "M178 0V250Q178 310 238 310H412Q462 310 462 372V620";
  const PIPE_B = "M822 0V250Q822 310 762 310H588Q538 310 538 372V620";

  /* One branch of pipe: the same path stroked five times over, widest first.

     A gradient is no use for shading this. The stroke is a non-scaling one on
     a canvas that is stretched flat, so a gradient across the path's box runs
     across the whole band the pipe crosses rather than across the pipe itself,
     and the horizontal run - which is most of what is seen - comes out one
     even colour. Concentric strokes do work: dark at the rim, lighter inside
     it, lighter again down the middle, which is a tube. And the widest of them
     is the ink line every other thing on this board is drawn with.

     The `d` is written once above and handed to all five, so they cannot drift
     apart. */
  function pipeBranchMarkup(id, path) {
    return `
      <g class="pipe-branch pipe-branch--${id}" data-pipe="${id}">
        <path class="pipe-branch__casing" d="${path}" />
        <path class="pipe-branch__body" d="${path}" />
        <path class="pipe-branch__sheen" d="${path}" />
        <path class="pipe-branch__gloss" d="${path}" />
        <path class="pipe-branch__flow" data-pipe-flow="${id}" d="${path}" />
      </g>
    `;
  }

  /* ------------------------------------------------------------- the taps --
     A compact quarter-turn tap: a polished metal fitting around the pipe, a
     slim stem and a rounded enamel handle. The handle has a deliberately long
     axis, so its ninety-degree turn reads immediately as open rather than as
     decorative movement.

     Every visible part, including the disabled padlock, is SVG. That keeps the
     hardware crisp, avoids platform-dependent emoji, and lets the same large
     transparent button remain a comfortable touch target. Gradients are per
     tap because two inline SVGs in one document cannot share their ids.
     ---------------------------------------------------------------------- */

  function valveMarkup(id) {
    return `
      <svg class="tank-valve__art" viewBox="0 0 110 170" aria-hidden="true">
        <defs>
          <linearGradient id="valve-steel-${id}" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stop-color="#55788e" />
            <stop offset=".18" stop-color="#b9d3e0" />
            <stop offset=".4" stop-color="#f8fdff" />
            <stop offset=".66" stop-color="#9bbdcd" />
            <stop offset="1" stop-color="#466b82" />
          </linearGradient>
          <linearGradient id="valve-steel-dark-${id}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#aac7d5" />
            <stop offset=".5" stop-color="#6c91a6" />
            <stop offset="1" stop-color="#355d75" />
          </linearGradient>
          <linearGradient id="valve-handle-${id}" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#075581" />
            <stop offset=".2" stop-color="#21b9df" />
            <stop offset=".44" stop-color="#4ce1ef" />
            <stop offset=".72" stop-color="#108dbb" />
            <stop offset="1" stop-color="#06486f" />
          </linearGradient>
          <radialGradient id="valve-hub-${id}" cx="35%" cy="28%" r="78%">
            <stop offset="0" stop-color="#ffffff" />
            <stop offset=".34" stop-color="#d9eaf2" />
            <stop offset=".72" stop-color="#789caf" />
            <stop offset="1" stop-color="#365f77" />
          </radialGradient>
        </defs>

        <!-- The fixed hardware stays centred on y=132, the same visual centre
             used by the original fitting and by the CSS pipe alignment. -->
        <g class="tank-valve__body">
          <ellipse class="tank-valve__soft-shadow" cx="55" cy="156" rx="39" ry="6" />
          <rect class="tank-valve__coupling" x="7" y="113" width="23" height="38" rx="7" fill="url(#valve-steel-dark-${id})" />
          <rect class="tank-valve__coupling" x="80" y="113" width="23" height="38" rx="7" fill="url(#valve-steel-dark-${id})" />
          <path class="tank-valve__coupling-lines" d="M14 118V146M22 118V146M88 118V146M96 118V146" />
          <rect class="tank-valve__housing" x="24" y="107" width="62" height="50" rx="17" fill="url(#valve-steel-${id})" />
          <path class="tank-valve__housing-shade" d="M28 139Q55 151 82 139V151Q82 154 78 154H32Q28 154 28 150Z" />
          <path class="tank-valve__housing-gloss" d="M34 115Q55 108 76 115" />
          <path class="tank-valve__bonnet" d="M39 108 42 89Q43 84 49 84H61Q67 84 68 89L71 108Z" fill="url(#valve-steel-dark-${id})" />
          <rect class="tank-valve__stem" x="47" y="39" width="16" height="54" rx="7" fill="url(#valve-steel-${id})" />
          <path class="tank-valve__stem-gloss" d="M52 44V82" />
        </g>

        <!-- A long, asymmetric handle makes the quarter turn unambiguous. -->
        <g class="tank-valve__wheel">
          <rect class="tank-valve__handle" x="50" y="21" width="53" height="24" rx="12" fill="url(#valve-handle-${id})" />
          <path class="tank-valve__handle-gloss" d="M63 27H91" />
          <circle class="tank-valve__handle-marker" cx="93" cy="33" r="3.4" />
          <circle class="tank-valve__hub" cx="55" cy="33" r="14" fill="url(#valve-hub-${id})" />
          <circle class="tank-valve__hub-core" cx="55" cy="33" r="5.5" fill="#315e76" />
          <path class="tank-valve__hub-glint" d="M49 29Q53 25 58 27" />
        </g>

        <!-- The lock is vector artwork too, so it looks the same on every
             browser and disappears cleanly when the control is enabled. -->
        <g class="tank-valve__lock" aria-hidden="true">
          <circle class="tank-valve__lock-badge" cx="55" cy="33" r="17" />
          <path class="tank-valve__lock-shackle" d="M49 31V27Q49 21 55 21T61 27V31" />
          <rect class="tank-valve__lock-body" x="46" y="30" width="18" height="14" rx="4" />
          <circle class="tank-valve__lock-key" cx="55" cy="36" r="1.7" />
          <path class="tank-valve__lock-key" d="M55 37V40" />
        </g>
      </svg>
    `;
  }

  function tankFlowMarkup(page) {
    const [left, right] = page.sources;
    const collector = {
      id: "collector",
      label: "Collecting jar",
      filled: 0,
      total: left.total,
    };

    return pageMarkup(
      page,
      `
      <div class="tank-lab" data-tank-lab data-stage="tank-a">
        <div class="tank-scene" data-tank-scene>
          <svg class="pipe-network" viewBox="0 0 1000 620" preserveAspectRatio="none" aria-hidden="true">
            ${pipeBranchMarkup("a", PIPE_A)}
            ${pipeBranchMarkup("b", PIPE_B)}
          </svg>

          <div class="tank-station tank-station--a" data-tank-station="a">
            ${tankMarkup(left, "source")}
          </div>
          <div class="tank-station tank-station--b" data-tank-station="b">
            ${tankMarkup(right, "source")}
          </div>
          <div class="tank-station tank-station--collector" data-tank-station="collector">
            ${tankMarkup(collector, "collector")}
          </div>

          <div class="tank-entry-wrap tank-entry-wrap--a">${tankEntryMarkup(left)}</div>
          <div class="tank-entry-wrap tank-entry-wrap--b">${tankEntryMarkup(right)}</div>
          <!-- The last question of the lab, and the reason the collecting tank
               wears no reading of its own until it is answered: the water that
               has arrived in it is the fraction to be written. -->
          <div class="tank-entry-wrap tank-entry-wrap--collector">${tankEntryMarkup(collector)}</div>

          <!-- A tap and nothing else. The pipe it stands on says which tank
               it empties, and the banner says which one to turn, so a caption
               under each would be a third telling of the same thing; the name
               it needs for a screen reader is on the button itself. -->
          <button
            class="tank-valve tank-valve--a"
            type="button"
            data-tank-tap="a"
            title="Open the left tap"
            aria-label="Open Jar A's tap"
            disabled
          >
            ${valveMarkup("a")}
          </button>
          <button
            class="tank-valve tank-valve--b"
            type="button"
            data-tank-tap="b"
            title="Open the right tap"
            aria-label="Open Jar B's tap"
            disabled
          >
            ${valveMarkup("b")}
          </button>
        </div>

        <!-- Outside the scene on purpose. The pad is pinned to the viewport and
             set down wherever the child leaves it, so it must not inherit the
             scale and the dimming the scene takes while the voice is speaking,
             nor be positioned against a box that moves. -->
        ${keypadMarkup()}

        <p class="sr-only" data-tank-live aria-live="polite" aria-atomic="true"></p>
      </div>
    `,
      page.prompt.text
    );
  }

  /* ------------------------------------------------- the sum, written out --
     The screen the lab hands the child on to: the two tanks they answered and
     the tank the water arrived in, standing side by side with the sum written
     under them.

     It is one grid of five columns and two rows, and the two rows are the
     whole idea of the screen. The top row is the water - three tanks, a plus
     between the first two and an equals before the last. The bottom row is the
     same sentence in figures, in the same five columns, so a fraction stands
     directly under the tank it is a reading of and the plus in figures stands
     directly under the plus in water. Nothing has to be explained: what is
     above a number is what the number says.

     The columns arrive one at a time - tank, plus, tank, equals, total - so
     the sentence is built in front of the child rather than presented finished.
     See createTankEquation in app.js for the order and the timing.

     The numerator of the last column is written `1+2` rather than `3`, because
     the step this screen exists to show is the adding of the two numerators
     over a denominator that never changed.
     ---------------------------------------------------------------------- */

  /* One number of the sum, drawn as a box the size of the boxes the child
     typed into on the lab screen - so a fraction they wrote and a fraction
     written for them are plainly the same kind of thing. */
  function equationBoxMarkup(text, extra = "") {
    return `<span class="equation-box${extra}">${text}</span>`;
  }

  /* The numerator of the last column, and the one thing on this screen that
     changes after it has arrived. It holds two states at once - `1+2`, and the
     `3` those add up to - stacked in the same grid cell so that both are the
     same box in the same place at the same width, and the swap between them
     moves nothing else on the board.

     The two terms and the plus between them are separate elements because they
     have to travel separately: the 1 and the 2 slide together into the middle
     while the plus closes up between them, and the 3 arrives where the two of
     them met. See the merge block in style.css section 11.

     Both states are always in the box, so neither is read from the box itself:
     the fraction around it is one image with one name, and the controller
     rewrites that name as the merge lands - see mergeSum in app.js. */
  function equationSumMarkup(left, right, sum) {
    return `
      <span class="equation-box equation-box--sum" data-equation-sum>
        <span class="equation-sum__terms">
          <span class="equation-sum__term">${left}</span>
          <span class="equation-sum__plus">+</span>
          <span class="equation-sum__term">${right}</span>
        </span>
        <span class="equation-sum__result">${sum}</span>
      </span>
    `;
  }

  /* A fraction of the sentence: one image with one name, so it is read as
     "two fourths" rather than as the three things it is drawn from. The
     numerator is passed in already drawn, because the last column's is not a
     figure but the two-state box above. */
  function equationFractionMarkup(numerator, bottom, label, extra = "") {
    return `
      <span class="equation-fraction" role="img" aria-label="${label}"${extra}>
        ${numerator}
        <span class="equation-fraction__line" aria-hidden="true"></span>
        ${equationBoxMarkup(bottom)}
      </span>
    `;
  }

  /* A column of the sentence: a cell in the water row and a cell in the figures
     row, both carrying the same `data-reveal` name, so the controller brings a
     whole column forward with one class.

     Every cell starts hidden from a screen reader as well as from the eye, and
     the controller hands them over one beat at a time - so the sentence is read
     out in the order it is drawn rather than all at once before it is built.

     `data-mute` is the exception, and there is one of it per operator: the sign
     in the figures row is the same sign as the one in the row above, and a
     screen reader that read both would put two pluses in the middle of the
     sum. It is drawn and never spoken. */
  function equationColumnCells(name, tank, fraction) {
    return {
      top: `
        <div class="equation-cell equation-cell--tank equation-cell--${name}" data-reveal="${name}" aria-hidden="true">
          <div class="equation-tank">${tankMarkup(tank, "still")}</div>
        </div>
      `,
      bottom: `
        <div class="equation-cell equation-cell--figure equation-cell--${name}" data-reveal="${name}" aria-hidden="true">
          ${fraction}
        </div>
      `,
    };
  }

  function equationOperatorCells(name, glyph, word) {
    return {
      top: `
        <div class="equation-cell equation-cell--op" data-reveal="${name}" aria-hidden="true">
          <span class="equation-sign" role="img" aria-label="${word}">${glyph}</span>
        </div>
      `,
      bottom: `
        <div class="equation-cell equation-cell--op equation-cell--op-figure" data-reveal="${name}" data-mute="true" aria-hidden="true">
          <span class="equation-sign" aria-hidden="true">${glyph}</span>
        </div>
      `,
    };
  }

  function tankEquationMarkup(page) {
    const [left, right] = page.terms;
    const total = left.total;
    const sum = left.filled + right.filled;

    const columns = [
      equationColumnCells(
        "a",
        { id: "eq-a", label: "Jar A", filled: left.filled, total },
        equationFractionMarkup(
          equationBoxMarkup(left.filled),
          total,
          fractionWords(left.filled, total),
        ),
      ),
      equationOperatorCells("plus", "+", "plus"),
      equationColumnCells(
        "b",
        { id: "eq-b", label: "Jar B", filled: right.filled, total },
        equationFractionMarkup(
          equationBoxMarkup(right.filled),
          total,
          fractionWords(right.filled, total),
        ),
      ),
      equationOperatorCells("equals", "=", "equals"),
      equationColumnCells(
        "total",
        { id: "eq-sum", label: "The collecting jar", filled: sum, total },
        // Named for what it says now, not for what it will say: the answer is
        // not in this page until the merge puts it there.
        equationFractionMarkup(
          equationSumMarkup(left.filled, right.filled, sum),
          total,
          `${numberWord(left.filled)} plus ${fractionWords(right.filled, total)}`,
          " data-total-fraction",
        ),
      ),
    ];

    return pageMarkup(
      page,
      `
      <div class="equation-board" data-equation-board>
        <div class="equation-grid" data-equation-grid>
          ${columns.map((column) => column.top).join("")}
          ${columns.map((column) => column.bottom).join("")}
        </div>

        <p class="sr-only" data-equation-live aria-live="polite" aria-atomic="true"></p>
      </div>
    `,
      page.prompt.text
    );
  }

  /* -------------------------------------------------------------- content --
     Sections in running order. Levels inside a section run in order too, and
     the last level of the last section ends the game.
     ---------------------------------------------------------------------- */

  const TAP_THE_FRACTION = {
    text: "Tap on the fraction shown.",
    audio: "assets/audio/Tap on the fraction shown.mp3",
  };

  const TAP_THE_BLOCKS = {
    text: "Tap on the blocks that represent",
    audio: "assets/audio/Tap on the blocks that represent this fraction.mp3",
  };

  const TAP_LIKE_PAIRS = {
    text: "Tap on all pairs of like fractions.",
    audio: "assets/audio/Tap on all pairs of like fractions.mp3",
  };

  /* The opening line of the banner section 4 rewrites as it goes, and the only
     one of the three steps that has a voice behind it. It is also the line the
     last step of the lab asks again, of the collecting tank. */
  const TANK_FRACTION_PROMPT = {
    text: "What fraction of this jar is filled with juice?",
    audio: "assets/audio/What fraction of the tank is filled.mp3",
  };

  /* The sum screen. No clip behind it - there is no recording of this sentence
     - so the banner simply stands there and is read, which is what the shared
     banner does on a page whose prompt has no voice. */
  const TANK_SUM_PROMPT = {
    text: "Now add the two fractions.",
  };

  /* One run of the water lab, as the two pages it is played over. Written from
     the three numbers a run actually differs by, so a run cannot be given a
     lab screen and a sum screen that disagree about what is in the tanks.

     A run is rejected outright rather than drawn wrong: two like fractions
     that overflow the tank they are poured into is not a harder level, it is a
     level whose collecting tank has no answer. */
  function waterLabLevels(runs) {
    return runs.flatMap((run, index) => {
      const { total, left, right } = run;
      const labLevel = index + 1;
      const id = `s04-l${String(labLevel).padStart(2, "0")}`;

      if (left < 1 || right < 1 || left + right > total) {
        throw new Error(`${id}: ${left}/${total} + ${right}/${total} does not fit one tank.`);
      }

      return [
        {
          id: `${id}-lab`,
          labLevel,
          type: "tankFlow",
          prompt: TANK_FRACTION_PROMPT,
          sources: [
            { id: "a", label: "Jar A", filled: left, total },
            { id: "b", label: "Jar B", filled: right, total },
          ],
        },
        // The same experiment written down: the two tanks that were poured,
        // the tank the water arrived in, and the sum under them.
        {
          id: `${id}-sum`,
          labLevel,
          type: "tankEquation",
          prompt: TANK_SUM_PROMPT,
          terms: [
            { id: "a", filled: left, total },
            { id: "b", filled: right, total },
          ],
        },
      ];
    });
  }

  const SECTIONS = [
    {
      id: "section-01",
      title: "Section 1",
      name: "Read the fraction",
      levels: [
        {
          id: "s01-l01",
          type: "sliceQuiz",
          prompt: TAP_THE_FRACTION,
          total: 5,
          filled: 4,
          // Which geometric slices are left blank (0 = the slice pointing
          // straight up, then clockwise). Level 1 keeps its original
          // upper-right gap; later levels take the default trailing run.
          blanks: [1],
          options: ["3/4", "4/5*", "2/3", "2/5"],
        },
        {
          id: "s01-l02",
          type: "sliceQuiz",
          prompt: TAP_THE_FRACTION,
          total: 7,
          filled: 2,
          options: ["7/2", "5/7", "2/7*", "2/5"],
        },
        {
          id: "s01-l03",
          type: "sliceQuiz",
          prompt: TAP_THE_FRACTION,
          total: 8,
          filled: 3,
          options: ["3/8*", "5/8", "3/5", "8/3"],
        },
        {
          id: "s01-l04",
          type: "sliceQuiz",
          prompt: TAP_THE_FRACTION,
          total: 9,
          filled: 4,
          options: ["5/9", "4/5", "9/4", "4/9*"],
        },
      ],
    },
    {
      id: "section-02",
      title: "Section 2",
      name: "Find the fraction in a picture",
      levels: [
        {
          id: "s02-l01",
          type: "pictureQuiz",
          prompt: TAP_THE_BLOCKS,
          target: "3/4",
          cards: [
            {
              id: "chocolate-bar",
              name: "Chocolate bar",
              fraction: "3/4",
              correct: true,
              label: "Chocolate bar divided into four equal pieces, with three pieces shown",
            },
            {
              id: "sandwich",
              name: "Sandwich",
              fraction: "1/2",
              label: "Sandwich divided into two equal triangular pieces, with one piece shown",
            },
            {
              id: "pizza",
              name: "Pizza",
              fraction: "5/6",
              label: "Pizza divided into six equal slices, with five slices shown",
            },
            {
              id: "cookie",
              name: "Cookie",
              fraction: "3/4",
              correct: true,
              label: "Cookie divided into four equal pieces, with three pieces shown",
            },
          ],
        },
        {
          id: "s02-l02",
          type: "pictureQuiz",
          prompt: TAP_THE_BLOCKS,
          target: "4/5",
          // Three of the four, and the odd one out is a tray: level 1 answered
          // with one tray and one circle, so a child who read that as the rule
          // has to put it down again here.
          cards: [
            {
              id: "layer-cake",
              name: "Layer cake",
              fraction: "4/5",
              correct: true,
              label: "Layer cake divided into five equal layers, with four layers shown",
            },
            {
              id: "wafer-bar",
              name: "Wafer bar",
              fraction: "3/5",
              label: "Wafer bar divided into five equal sticks, with three sticks shown",
            },
            {
              id: "orange",
              name: "Orange",
              fraction: "4/5",
              correct: true,
              label: "Orange divided into five equal segments, with four segments shown",
            },
            {
              id: "jelly-tart",
              name: "Jelly tart",
              fraction: "4/5",
              correct: true,
              label: "Jelly tart divided into five equal slices, with four slices shown",
            },
          ],
        },
        {
          id: "s02-l03",
          type: "pictureQuiz",
          prompt: TAP_THE_BLOCKS,
          target: "5/8",
          // Two answers, and both of them trays - so the circles are the near
          // misses this time, which is the other way round from level 2.
          cards: [
            {
              id: "brownie-tray",
              name: "Brownie tray",
              fraction: "5/8",
              correct: true,
              label: "Tray of brownies divided into eight equal pieces, with five pieces shown",
            },
            {
              id: "granola-bar",
              name: "Granola bar",
              fraction: "5/8",
              correct: true,
              label: "Granola bar divided into eight equal sticks, with five sticks shown",
            },
            {
              id: "apple-pie",
              name: "Apple pie",
              fraction: "3/8",
              label: "Apple pie divided into eight equal slices, with three slices shown",
            },
            {
              id: "cheese-wheel",
              name: "Cheese wheel",
              fraction: "5/6",
              label: "Cheese wheel divided into six equal wedges, with five wedges shown",
            },
          ],
        },
        {
          id: "s02-l04",
          type: "pictureQuiz",
          prompt: TAP_THE_BLOCKS,
          target: "4/9",
          // Three again, and a fourth mix of shapes: two trays and a circle,
          // with a circle left over. Section 2 ends on the hardest read of the
          // four - ninths against sixths - and on the shower of confetti that
          // carries the child into section 3.
          cards: [
            {
              id: "candy-pack",
              name: "Candy pack",
              fraction: "4/9",
              correct: true,
              label: "Candy pack divided into nine equal sticks, with four sticks shown",
            },
            {
              id: "fudge-tray",
              name: "Fudge tray",
              fraction: "4/9",
              correct: true,
              label: "Tray of fudge divided into nine equal squares, with four squares shown",
            },
            {
              id: "jam-tart",
              name: "Jam tart",
              fraction: "4/6",
              label: "Jam tart divided into six equal slices, with four slices shown",
            },
            {
              id: "berry-pie",
              name: "Berry pie",
              fraction: "4/9",
              correct: true,
              label: "Berry pie divided into nine equal slices, with four slices shown",
            },
          ],
        },
      ],
    },
    {
      id: "section-03",
      title: "Section 3",
      name: "Find the like fractions",
      /* A card is a fraction and nothing else. `pair` names the group a card
         belongs to - the cards that share a bottom number - and a card without
         one is a distractor that matches nothing on the board.

         A pair is judged the moment two cards are up, so a level is not one
         answer of however many cards but one small answer per pair: the
         six-card boards ask for two of them, found in either order, and the
         first pair stays green on the board while the second is being looked
         for.

         Every board is written so the top numbers lead nowhere - each
         numerator that appears inside a pair appears outside one as well -
         because the bottom number is the whole of the lesson. */
      levels: [
        {
          id: "s03-l01",
          type: "pairQuiz",
          prompt: TAP_LIKE_PAIRS,
          // Fourths, against a third and a fifth: the two answers do not share a
          // top number, and neither distractor shares a bottom with anything else
          // on the board, so the only thing here that can be read off is the
          // denominator - which is the lesson.
          cards: [
            { id: "three-fourths", fraction: "3/4", pair: "fourths" },
            { id: "two-thirds", fraction: "2/3" },
            { id: "three-fifths", fraction: "3/5" },
            { id: "one-fourth", fraction: "1/4", pair: "fourths" },
          ],
        },
        {
          id: "s03-l02",
          type: "pairQuiz",
          prompt: TAP_LIKE_PAIRS,
          // Level 1's board over again with the numbers moved on: sixths, against
          // a ninth and a third. This time the top numbers repeat across the
          // board - 5 and 2 each appear twice, once inside the pair and once
          // outside it - so a child who read the numerators last time is walked
          // off that habit here.
          cards: [
            { id: "five-sixths", fraction: "5/6", pair: "sixths" },
            { id: "five-ninths", fraction: "5/9" },
            { id: "two-sixths", fraction: "2/6", pair: "sixths" },
            { id: "two-thirds-b", fraction: "2/3" },
          ],
        },
        {
          id: "s03-l03",
          type: "pairQuiz",
          prompt: TAP_LIKE_PAIRS,
          // Six cards, two pairs and two distractors. Sevenths and fifths are the
          // answers; the eighth and the ninth match nothing, including each other.
          cards: [
            { id: "three-sevenths", fraction: "3/7", pair: "sevenths" },
            { id: "two-fifths", fraction: "2/5", pair: "fifths" },
            { id: "three-eighths", fraction: "3/8" },
            { id: "six-sevenths", fraction: "6/7", pair: "sevenths" },
            { id: "four-ninths", fraction: "4/9" },
            { id: "four-fifths", fraction: "4/5", pair: "fifths" },
          ],
        },
        {
          id: "s03-l04",
          type: "pairQuiz",
          prompt: TAP_LIKE_PAIRS,
          // The last board, and the closest reading of it: eighths and ninths are
          // the two pairs, one apart on the bottom and sharing the top number 5
          // across them, so the answers have to be told apart rather than merely
          // spotted.
          cards: [
            { id: "five-eighths", fraction: "5/8", pair: "eighths" },
            { id: "two-sevenths", fraction: "2/7" },
            { id: "five-ninths-b", fraction: "5/9", pair: "ninths" },
            { id: "two-eighths", fraction: "2/8", pair: "eighths" },
            { id: "four-fifths-b", fraction: "4/5" },
            { id: "seven-ninths", fraction: "7/9", pair: "ninths" },
          ],
        },
      ],
    },
    {
      id: "section-04",
      title: "Section 4",
      name: "Combine fractions with juice",
      /* Five runs of one experiment, and each run is five steps: read Tank A,
         read Tank B, pour the two of them into the collecting tank, read what
         arrived in it - and then the same thing written out in figures.

         The first four steps are one screen and the fifth is another, so a run
         is a pair of pages here. `labLevel` is what the pair is called: both
         pages of a run carry the same number, because to the child they are
         one level, and the progress bar on both of them counts the five steps
         of the run rather than the ten pages of the section.

         Both tanks of a run are cut the same way. That is the whole condition
         the experiment rests on - like fractions add band for band, so the
         water can be poured and counted - and it is why every run names its
         denominator twice rather than once for the pair: the sum screen is a
         reading of the lab screen, and the two must never be able to disagree.
         ------------------------------------------------------------------ */
      levels: waterLabLevels([
        // 1/4 + 2/4 = 3/4
        { total: 4, left: 1, right: 2 },
        // 2/7 + 3/7 = 5/7
        { total: 7, left: 2, right: 3 },
        // 2/9 + 5/9 = 7/9
        { total: 9, left: 2, right: 5 },
        // 5/12 + 4/12 = 9/12
        { total: 12, left: 5, right: 4 },
        // 4/15 + 7/15 = 11/15
        { total: 15, left: 4, right: 7 },
      ]),
    },
  ];

  /* Sections flattened into the order the game runs them, each level carrying
     the where-am-I facts the screens and the router need. */
  const PAGES = SECTIONS.flatMap((section, sectionIndex) =>
    section.levels.map((level, levelIndex) => ({
      ...level,
      sectionId: section.id,
      sectionTitle: section.title,
      sectionIndex,
      levelIndex,
      levelNumber: levelIndex + 1,
      levelCount: section.levels.length,
      isLastInSection: levelIndex === section.levels.length - 1,
      isLastPage: sectionIndex === SECTIONS.length - 1 && levelIndex === section.levels.length - 1,
    })),
  ).map((page, pageIndex, all) => ({ ...page, pageIndex, pageCount: all.length }));

  const MARKUP = {
    sliceQuiz: sliceQuizMarkup,
    pictureQuiz: pictureQuizMarkup,
    pairQuiz: pairQuizMarkup,
    tankFlow: tankFlowMarkup,
    tankEquation: tankEquationMarkup,
  };

  /* ------------------------------------------------------------------ art --
     The section 2 pictures. Each is a self-contained SVG: the fraction it
     represents is drawn, never labelled, so the child has to read the parts.
     ---------------------------------------------------------------------- */

  /* --------------------------------------------------------- picture kit --
     A section 2 picture is a drawing of a fraction: one shape cut into equal
     parts, with the parts that are not counted left blank. The four pictures
     of level 1 were placed by hand. Everything after them is built from the
     two shapes below, because eight and nine equal wedges are not something
     to place by eye, and because a card that only has to name its colours
     stays as short to read as the level record that uses it.

       roundArt  a pie, a tart, a wheel, a fruit. `total` wedges, the first
                 starting at the top and the rest running clockwise, with the
                 blank ones leading.
       gridArt   a tray or a bar. `cols` x `rows` pieces read left to right
                 and top to bottom, with the blank ones trailing.

     Both take a palette and a list of toppings, and the toppings are repeated
     once per counted part - so the decoration follows the cuts instead of
     being laid over them, and nothing ever strays onto a blank part.
     ---------------------------------------------------------------------- */

  const CUT_INK = "#202b31";
  const BLANK_FILL = "#fffdf9";
  const BLANK_EDGE = "#8b766b";
  const BLANK_INNER = "#d8d0ca";

  const ART_CX = 160;
  const ART_CY = 125;
  const ART_R = 96;

  // SVG ids are document-wide and four pictures share the screen, so every
  // gradient and filter below is prefixed with the id of the card that owns
  // it. Two cards can then never end up painted from the same gradient.
  function artId(cardId) {
    return cardId.replace(/-(\w)/g, (unused, letter) => letter.toUpperCase());
  }

  function range(from, to) {
    return Array.from({ length: to - from }, (unused, offset) => from + offset);
  }

  function artPoint(radius, degrees) {
    const radians = (degrees * Math.PI) / 180;
    return [round(ART_CX + radius * Math.cos(radians)), round(ART_CY + radius * Math.sin(radians))];
  }

  function wedgeStep(total) {
    return 360 / total;
  }

  function wedgeStart(total, index) {
    return -90 + index * wedgeStep(total);
  }

  function wedgePath(total, index, radius) {
    const [x1, y1] = artPoint(radius, wedgeStart(total, index));
    const [x2, y2] = artPoint(radius, wedgeStart(total, index + 1));
    return `M${ART_CX} ${ART_CY} L${x1} ${y1} A${radius} ${radius} 0 0 1 ${x2} ${y2} Z`;
  }

  /* One topping spec, placed once inside every counted wedge. `radius` is a
     share of the radius of the picture and `offset` a share of the half-wedge,
     so one list reads the same whether the shape has three parts or nine. */
  function wedgeToppings(total, filledIndexes, toppings) {
    const half = wedgeStep(total) / 2;

    return filledIndexes
      .map((index) => {
        const center = wedgeStart(total, index) + half;
        return toppings
          .map((topping) => {
            const angle = center + topping.offset * half;
            const [x, y] = artPoint(ART_R * topping.radius, angle);
            const spin = topping.upright ? ` transform="rotate(${round(angle + 90)} ${x} ${y})"` : "";
            const edge = topping.stroke ? ` stroke="${topping.stroke}" stroke-width="2"` : "";
            return `<ellipse cx="${x}" cy="${y}" rx="${topping.rx}" ry="${topping.ry || topping.rx}" fill="${topping.fill}"${edge}${spin} />`;
          })
          .join("");
      })
      .join("");
  }

  // The pale line down the middle of a counted wedge: pith on the orange, and
  // nothing at all on a shape that does not ask for one.
  function wedgeSpokes(total, filledIndexes, spoke) {
    if (!spoke) return "";

    const paths = filledIndexes
      .map((index) => {
        const center = wedgeStart(total, index) + wedgeStep(total) / 2;
        const [x1, y1] = artPoint(ART_R * 0.18, center);
        const [x2, y2] = artPoint(ART_R * 0.76, center);
        return `<path d="M${x1} ${y1} L${x2} ${y2}" />`;
      })
      .join("");

    return `<g fill="none" stroke="${spoke.color}" stroke-width="${spoke.width}" stroke-linecap="round" opacity="${spoke.opacity}">${paths}</g>`;
  }

  function roundArt(cardId, spec) {
    const { total, filled, skin, crust, flesh, shadow, toppings = [], spoke = null } = spec;
    const key = artId(cardId);
    const blankCount = total - filled;
    const filledIndexes = range(blankCount, total);

    // A blank wedge is cut at the full radius, crust and all: a piece that is
    // not counted is gone from the whole picture, not just from its filling.
    const blanks = range(0, blankCount)
      .map(
        (index) =>
          `<path d="${wedgePath(total, index, ART_R)}" fill="${BLANK_FILL}" stroke="${CUT_INK}" stroke-width="5" stroke-linejoin="round" />`,
      )
      .join("");

    const cuts = range(0, total)
      .map((index) => {
        const [x, y] = artPoint(ART_R, wedgeStart(total, index));
        return `<path d="M${ART_CX} ${ART_CY} L${x} ${y}" />`;
      })
      .join("");

    return `
      <svg viewBox="0 0 320 250" role="img" aria-hidden="true">
        <defs>
          <radialGradient id="${key}Flesh" cx="40%" cy="36%" r="70%">
            <stop offset="0" stop-color="${flesh[0]}" />
            <stop offset="1" stop-color="${flesh[1]}" />
          </radialGradient>
          <filter id="${key}Shadow" x="-30%" y="-30%" width="170%" height="180%">
            <feDropShadow dx="0" dy="9" stdDeviation="6" flood-color="${shadow}" flood-opacity=".26" />
          </filter>
        </defs>
        <ellipse cx="160" cy="207" rx="112" ry="17" fill="#b6dce9" opacity=".7" />
        <g filter="url(#${key}Shadow)">
          <circle cx="${ART_CX}" cy="${ART_CY}" r="${ART_R}" fill="${crust || `url(#${key}Flesh)`}" stroke="${skin}" stroke-width="6" />
          ${crust ? `<circle cx="${ART_CX}" cy="${ART_CY}" r="${ART_R - 12}" fill="url(#${key}Flesh)" />` : ""}
          ${blanks}
          <g fill="none" stroke="${CUT_INK}" stroke-width="4" stroke-linecap="round">${cuts}</g>
          ${wedgeSpokes(total, filledIndexes, spoke)}
          <g>${wedgeToppings(total, filledIndexes, toppings)}</g>
          <circle cx="${ART_CX}" cy="${ART_CY}" r="${ART_R}" fill="none" stroke="${CUT_INK}" stroke-width="6" />
        </g>
      </svg>
    `;
  }

  /* ---------------------------------------- section 2's answer in one look --
     A wrong picture is answered with the finished model rather than with a
     lesson: one card, up in front of the child, showing the picture they tapped
     beside the pieces it is made of and the fraction that adds up to. Section 1
     counts a wrong answer out piece by piece, and that is right there - one
     melon, one wrong option, once. Section 2 has four pictures and up to two
     wrong ones per level, so counting each of them out in turn is a long wait
     for a child who has already seen it done. What they need here is the
     answer, not the working.

     All this file works out is what the card says: how many pieces the picture
     has, how many of them count, and what one piece of it looks like on its
     own. app.js puts it up and takes it down.
     ---------------------------------------------------------------------- */

  /* One piece of a picture, drawn plainly. A wedge for the pies, the tarts and
     the fruit, a rounded square for the trays and the bars, a triangle for the
     sandwich - so a token in a tray still reads as a piece of the picture it
     was lifted out of. */
  const PIECE_FACES = {
    wedge: { tag: "path", attrs: { d: "M40 5 74 65Q40 77 6 65Z" } },
    square: { tag: "rect", attrs: { x: 7, y: 13, width: 66, height: 52, rx: 11 } },
    triangle: { tag: "path", attrs: { d: "M9 67 9 7 71 67Z" } },
  };

  // Where a counted piece's number is written - inside the shape, never over
  // one of its edges.
  const PIECE_NUMBER_AT = {
    wedge: { x: 40, y: 57 },
    square: { x: 40, y: 48 },
    triangle: { x: 31, y: 58 },
  };

  /* The four level 1 pictures were drawn by hand, so they are the one thing no
     picture kit spec can be read for. `tint` is the colour a piece of that
     picture is, and it is what the trays are filled with: a token in a tray is
     a piece of that food rather than four pictures' worth of the same
     anonymous counter.

     Each tint is the body of that food, which is also why the sandwich is
     bread and not the lettuce along its edge: these tokens are laid out in the
     pop-up a wrong answer opens, and a green token in front of a child who has
     just answered wrongly reads as a tick. */
  const HAND_DRAWN_PIECES = {
    "chocolate-bar": { shape: "square", tint: "#6e2f13" },
    sandwich: { shape: "triangle", tint: "#eecb83" },
    pizza: { shape: "wedge", tint: "#f2a72d" },
    cookie: { shape: "wedge", tint: "#c9822f" },
  };

  function pieceShapeOf(cardId) {
    const hand = HAND_DRAWN_PIECES[cardId];
    if (hand) return hand.shape;
    return CARD_SHAPES[cardId] === "round" ? "wedge" : "square";
  }

  function pieceTintOf(cardId) {
    const hand = HAND_DRAWN_PIECES[cardId];
    if (hand) return hand.tint;
    const spec = BUILT_ART[cardId];
    return spec.piece ? spec.piece.mid : spec.flesh[1];
  }

  // The artwork of one picture, for the pop-up to show it again at the size a
  // thing being explained deserves.
  function pictureArt(cardId) {
    return ART[cardId] || "";
  }

  /* What the card in front of the child says about one picture. The fraction on
     the level record is the one place the pieces are ever counted for it, so
     the two trays and the fraction card are all read out of that - a picture
     and the numbers under it cannot disagree. */
  function lessonPieces(card) {
    const [filled, total] = card.fraction.split("/").map(Number);
    return { total, filled, shape: pieceShapeOf(card.id), tint: pieceTintOf(card.id) };
  }

  function pieceFaceMarkup(shape, fill) {
    const face = PIECE_FACES[shape];
    const attrs = Object.keys(face.attrs)
      .map((name) => `${name}="${face.attrs[name]}"`)
      .join(" ");
    return `<${face.tag} class="lesson-piece__face" ${attrs} fill="${fill}" />`;
  }

  /* A tray of them. `--i` is the piece's place in the tray and the stylesheet
     pops them in on it: the tray fills in one movement, front to back, rather
     than being counted out one piece at a time. */
  function pieceTrayMarkup(shape, count, outline, tint) {
    return Array.from({ length: count }, (unused, index) => {
      const variant = outline ? "lesson-piece--outline" : "lesson-piece--filled";
      const at = PIECE_NUMBER_AT[shape];
      const number = outline
        ? `<text class="lesson-piece__number" x="${at.x}" y="${at.y}">${index + 1}</text>`
        : "";
      return `<svg class="lesson-piece ${variant}" style="--i: ${index}" viewBox="0 0 80 76" aria-hidden="true">${pieceFaceMarkup(shape, outline ? "#fff" : tint)}${number}</svg>`;
    }).join("");
  }

  /* The tray the pieces are laid out in, lifted from the chocolate bar of
     level 1 so a built picture sits at the same size as a drawn one. */
  const CELL_AREA = { x: 62, y: 30, width: 196, height: 188 };

  function gridArt(cardId, spec) {
    const { cols, rows = 1, filled, piece, plate = "#f5f3ef", shadow, marks = [] } = spec;
    const key = artId(cardId);
    // Wide gaps are what make pieces read as separate pieces, but eight or
    // nine of them across one tray have no room for those, so the gap closes
    // as the count grows.
    const gap = Math.max(cols, rows) > 5 ? 7 : 12;
    const cellWidth = (CELL_AREA.width - (cols - 1) * gap) / cols;
    const cellHeight = (CELL_AREA.height - (rows - 1) * gap) / rows;
    // Every trim below is a share of the piece rather than a fixed number, so
    // a stick one ninth of the tray wide keeps its outline and its inner line
    // instead of being swallowed by them.
    const edge = Math.min(5, Math.max(2.5, Math.min(cellWidth, cellHeight) / 18));
    const inset = round(Math.min(12, cellWidth * 0.16, cellHeight * 0.16));
    const corner = round(Math.min(8, cellWidth / 4));

    const cells = range(0, cols * rows)
      .map((index) => {
        const x = round(CELL_AREA.x + (index % cols) * (cellWidth + gap));
        const y = round(CELL_AREA.y + Math.floor(index / cols) * (cellHeight + gap));
        const width = round(cellWidth);
        const height = round(cellHeight);
        const inner = `x="${round(x + inset)}" y="${round(y + inset)}" width="${round(width - inset * 2)}" height="${round(height - inset * 2)}" rx="${round(corner / 2)}"`;

        if (index >= filled) {
          return `
          <g class="art-piece art-piece--blank">
            <rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${corner}" fill="#fff" stroke="${BLANK_EDGE}" stroke-width="${round(Math.max(2.5, edge - 1))}" />
            <rect ${inner} fill="none" stroke="${BLANK_INNER}" stroke-width="${round(Math.max(2, edge * 0.6))}" />
          </g>`;
        }

        // The highlight along the top of a piece needs somewhere to run; on a
        // stick that thin there is nowhere, and the flecks carry it instead.
        const shine =
          width >= 24
            ? `<path d="M${round(x + 5)} ${round(y + 6)}h${round(width - 10)}" stroke="url(#${key}Shine)" stroke-width="${round(Math.min(6, width / 3))}" stroke-linecap="round" />`
            : "";

        const flecks = marks
          .map((mark) => {
            const radius = round(Math.min(mark.r, cellWidth * 0.3, cellHeight * 0.3));
            const border = mark.stroke ? ` stroke="${mark.stroke}" stroke-width="2"` : "";
            return `<circle cx="${round(x + mark.fx * width)}" cy="${round(y + mark.fy * height)}" r="${radius}" fill="${mark.fill}"${border} />`;
          })
          .join("");

        return `
          <g class="art-piece">
            <rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${corner}" fill="url(#${key}Fill)" stroke="${piece.edge}" stroke-width="${round(edge)}" />
            <rect ${inner} fill="none" stroke="${piece.inner}" stroke-width="${round(Math.max(2, edge - 1))}" />
            ${shine}${flecks}
          </g>`;
      })
      .join("");

    return `
      <svg viewBox="0 0 320 240" role="img" aria-hidden="true">
        <defs>
          <linearGradient id="${key}Fill" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="${piece.light}" />
            <stop offset=".55" stop-color="${piece.mid}" />
            <stop offset="1" stop-color="${piece.dark}" />
          </linearGradient>
          <linearGradient id="${key}Shine" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="${piece.shine}" stop-opacity=".8" />
            <stop offset=".2" stop-color="${piece.shine}" stop-opacity="0" />
          </linearGradient>
          <filter id="${key}Shadow" x="-30%" y="-30%" width="170%" height="180%">
            <feDropShadow dx="0" dy="8" stdDeviation="5" flood-color="${shadow}" flood-opacity=".28" />
          </filter>
        </defs>
        <rect x="44" y="16" width="232" height="208" rx="22" fill="${plate}" />
        <g filter="url(#${key}Shadow)">${cells}</g>
      </svg>
    `;
  }

  /* Every built picture, keyed by the card id the level records ask for. The
     shape in CARD_SHAPES picks the builder and the spec below is what that
     shape needs in order to be drawn; how many parts are counted is written
     here and the fraction it adds up to is written in the level record, which
     is the one place the child is ever told what the picture is worth. */
  const BUILT_ART = {
    /* ----- level 2: three lots of four fifths, against three of five ----- */
    "layer-cake": {
      cols: 1,
      rows: 5,
      filled: 4,
      plate: "#f7f1e6",
      shadow: "#7a5322",
      piece: { light: "#ffe0ab", mid: "#f3bd6f", dark: "#dc9840", edge: "#7a4a1c", inner: "#fff0d2", shine: "#fff6e4" },
      marks: [
        { fx: 0.27, fy: 0.5, r: 5, fill: "#e0506e" },
        { fx: 0.5, fy: 0.5, r: 5, fill: "#e0506e" },
        { fx: 0.73, fy: 0.5, r: 5, fill: "#e0506e" },
      ],
    },
    "wafer-bar": {
      cols: 5,
      filled: 3,
      plate: "#f5efe4",
      shadow: "#7d5626",
      piece: { light: "#ffe9bd", mid: "#f4c67c", dark: "#d69a45", edge: "#8a5a24", inner: "#fff5db", shine: "#fff8e8" },
      marks: [
        { fx: 0.5, fy: 0.28, r: 4, fill: "#d89f57" },
        { fx: 0.5, fy: 0.57, r: 4, fill: "#d89f57" },
        { fx: 0.5, fy: 0.85, r: 4, fill: "#d89f57" },
      ],
    },
    orange: {
      total: 5,
      filled: 4,
      skin: "#a85a08",
      crust: "#e8630b",
      flesh: ["#ffbe57", "#f5820b"],
      shadow: "#a35b0d",
      spoke: { color: "#fff3d6", width: 5, opacity: 0.75 },
      toppings: [{ radius: 0.36, offset: 0, rx: 4, ry: 7, fill: "#fff6df", upright: true }],
    },
    "jelly-tart": {
      total: 5,
      filled: 4,
      skin: "#8a5a1e",
      crust: "#e8b96a",
      flesh: ["#ff6f8b", "#e12f52"],
      shadow: "#8f3a2a",
      toppings: [
        { radius: 0.46, offset: -0.32, rx: 8, fill: "#fff4e6", stroke: "#f0d8bb" },
        { radius: 0.7, offset: 0.34, rx: 6, fill: "#8e2148" },
      ],
    },

    /* ----- level 3: two trays of five eighths, against three of eight and
       five of six ----- */
    "brownie-tray": {
      cols: 4,
      rows: 2,
      filled: 5,
      plate: "#f3ece2",
      shadow: "#3a1c0c",
      piece: { light: "#8c5a2b", mid: "#5f3216", dark: "#3b1d0b", edge: "#2c1408", inner: "#a9703a", shine: "#d79a5e" },
      marks: [
        { fx: 0.5, fy: 0.33, r: 5, fill: "#2f1608" },
        { fx: 0.38, fy: 0.66, r: 4, fill: "#c68a4b" },
      ],
    },
    "granola-bar": {
      cols: 8,
      filled: 5,
      plate: "#f6f0e5",
      shadow: "#7d5322",
      piece: { light: "#f0c987", mid: "#d9a253", dark: "#b57a32", edge: "#7a4c1d", inner: "#f7ddab", shine: "#ffeecb" },
      marks: [
        { fx: 0.5, fy: 0.26, r: 3, fill: "#8a5a28" },
        { fx: 0.5, fy: 0.52, r: 3, fill: "#8a5a28" },
        { fx: 0.5, fy: 0.78, r: 3, fill: "#8a5a28" },
      ],
    },
    "apple-pie": {
      total: 8,
      filled: 3,
      skin: "#8d5a20",
      crust: "#c07a33",
      flesh: ["#f3b45f", "#c9761f"],
      shadow: "#8b5a1e",
      toppings: [
        { radius: 0.46, offset: -0.3, rx: 6, ry: 9, fill: "#c9622a", upright: true },
        { radius: 0.72, offset: 0.32, rx: 5, fill: "#a8461c" },
      ],
    },
    "cheese-wheel": {
      total: 6,
      filled: 5,
      skin: "#8d6414",
      crust: "#e8850f",
      flesh: ["#ffe98f", "#f9cf4a"],
      shadow: "#8d6a14",
      toppings: [
        { radius: 0.44, offset: -0.34, rx: 8, fill: "#e5ac2c" },
        { radius: 0.7, offset: 0.3, rx: 6, fill: "#e5ac2c" },
      ],
    },

    /* ----- level 4: three lots of four ninths, against four of six ----- */
    "candy-pack": {
      cols: 9,
      filled: 4,
      plate: "#f2f6f8",
      shadow: "#1d6d86",
      piece: { light: "#d6f5ff", mid: "#7fd8ef", dark: "#3fb0d0", edge: "#14647e", inner: "#ecfcff", shine: "#ffffff" },
      marks: [
        { fx: 0.5, fy: 0.3, r: 3, fill: "#2f97b5" },
        { fx: 0.5, fy: 0.7, r: 3, fill: "#2f97b5" },
      ],
    },
    "fudge-tray": {
      cols: 3,
      rows: 3,
      filled: 4,
      plate: "#f4ece3",
      shadow: "#4c2712",
      piece: { light: "#c98a5a", mid: "#9a5a2c", dark: "#6b3413", edge: "#4a2410", inner: "#dba875", shine: "#eec49a" },
      marks: [{ fx: 0.5, fy: 0.44, r: 7, fill: "#f0d3ad", stroke: "#b3855a" }],
    },
    "jam-tart": {
      total: 6,
      filled: 4,
      skin: "#7a4a1a",
      crust: "#edc07a",
      flesh: ["#a06ae0", "#6b32a8"],
      shadow: "#4a2a72",
      toppings: [
        { radius: 0.5, offset: -0.3, rx: 6, fill: "#3f1a6b" },
        { radius: 0.74, offset: 0.32, rx: 5, fill: "#dcc6f7" },
      ],
    },
    "berry-pie": {
      total: 9,
      filled: 4,
      skin: "#8a4a1c",
      crust: "#e6b271",
      flesh: ["#ff7d92", "#c9214a"],
      shadow: "#8a2038",
      toppings: [
        { radius: 0.5, offset: -0.15, rx: 5, ry: 7, fill: "#7d0f31", upright: true },
        { radius: 0.74, offset: 0.28, rx: 4, fill: "#ffd0dc" },
      ],
    },
  };

  function buildArt(specs) {
    const built = {};
    Object.keys(specs).forEach((cardId) => {
      const spec = specs[cardId];
      built[cardId] = CARD_SHAPES[cardId] === "round" ? roundArt(cardId, spec) : gridArt(cardId, spec);
    });
    return built;
  }

  const ART = {
    "chocolate-bar": `
      <svg viewBox="0 0 320 240" role="img" aria-hidden="true">
        <defs>
          <linearGradient id="chocolateFill" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#9a4c20" />
            <stop offset=".55" stop-color="#6e2f13" />
            <stop offset="1" stop-color="#431b0d" />
          </linearGradient>
          <linearGradient id="chocolateShine" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#d1844a" stop-opacity=".8" />
            <stop offset=".2" stop-color="#7d3617" stop-opacity="0" />
          </linearGradient>
          <filter id="chocolateShadow" x="-30%" y="-30%" width="170%" height="180%">
            <feDropShadow dx="0" dy="8" stdDeviation="5" flood-color="#43200f" flood-opacity=".28" />
          </filter>
        </defs>
        <rect x="44" y="16" width="232" height="208" rx="22" fill="#f5f3ef" />
        <g filter="url(#chocolateShadow)">
          <g class="chocolate-piece">
            <rect x="62" y="30" width="92" height="88" rx="8" fill="url(#chocolateFill)" stroke="#391608" stroke-width="5" />
            <rect x="74" y="42" width="68" height="63" rx="4" fill="none" stroke="#b96832" stroke-width="4" />
            <path d="M67 36h80" stroke="url(#chocolateShine)" stroke-width="6" stroke-linecap="round" />
          </g>
          <g class="chocolate-piece">
            <rect x="166" y="30" width="92" height="88" rx="8" fill="url(#chocolateFill)" stroke="#391608" stroke-width="5" />
            <rect x="178" y="42" width="68" height="63" rx="4" fill="none" stroke="#b96832" stroke-width="4" />
            <path d="M171 36h80" stroke="url(#chocolateShine)" stroke-width="6" stroke-linecap="round" />
          </g>
          <g class="chocolate-piece">
            <rect x="62" y="130" width="92" height="88" rx="8" fill="url(#chocolateFill)" stroke="#391608" stroke-width="5" />
            <rect x="74" y="142" width="68" height="63" rx="4" fill="none" stroke="#b96832" stroke-width="4" />
            <path d="M67 136h80" stroke="url(#chocolateShine)" stroke-width="6" stroke-linecap="round" />
          </g>
          <g class="empty-piece">
            <rect x="166" y="130" width="92" height="88" rx="8" fill="#fff" stroke="#8b766b" stroke-width="4" />
            <rect x="178" y="142" width="68" height="63" rx="4" fill="none" stroke="#d8d0ca" stroke-width="3" />
          </g>
        </g>
      </svg>
    `,

    sandwich: `
      <svg viewBox="0 0 320 240" role="img" aria-hidden="true">
        <defs>
          <linearGradient id="breadFill" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#fff1c9" />
            <stop offset="1" stop-color="#eecb83" />
          </linearGradient>
          <filter id="sandwichShadow" x="-30%" y="-30%" width="170%" height="180%">
            <feDropShadow dx="0" dy="9" stdDeviation="6" flood-color="#78501e" flood-opacity=".24" />
          </filter>
        </defs>
        <g filter="url(#sandwichShadow)">
          <path d="M76 38H244V206Z" fill="#fff" stroke="#6d5a42" stroke-width="5" stroke-linejoin="round" />
          <path d="M76 38V206H244Z" fill="#58ba49" stroke="#6d5a42" stroke-width="5" stroke-linejoin="round" />
          <path d="M82 195H229L82 48Z" fill="#e94c4f" />
          <path d="M82 183H216L82 49Z" fill="#f2ce37" />
          <path d="M82 38V171L216 206H244Z" fill="url(#breadFill)" stroke="#cf7c25" stroke-width="6" stroke-linejoin="round" />
          <path d="M76 38 244 206" stroke="#6d5a42" stroke-width="5" stroke-linecap="round" />
          <g fill="#d49a55" opacity=".65">
            <circle cx="102" cy="75" r="4" /><circle cx="119" cy="112" r="3" />
            <circle cx="151" cy="145" r="4" /><circle cx="188" cy="181" r="3" />
          </g>
        </g>
      </svg>
    `,

    pizza: `
      <svg viewBox="0 0 320 250" role="img" aria-hidden="true">
        <defs>
          <radialGradient id="pizzaCheese" cx="42%" cy="38%" r="68%">
            <stop offset="0" stop-color="#ffd95f" />
            <stop offset="1" stop-color="#f2a72d" />
          </radialGradient>
          <filter id="pizzaShadow" x="-30%" y="-30%" width="170%" height="180%">
            <feDropShadow dx="0" dy="9" stdDeviation="6" flood-color="#8f5414" flood-opacity=".25" />
          </filter>
        </defs>
        <g filter="url(#pizzaShadow)">
          <circle cx="160" cy="125" r="96" fill="#c87720" stroke="#452514" stroke-width="5" />
          <circle cx="160" cy="125" r="84" fill="url(#pizzaCheese)" />
          <path d="M160 125 160 29 A96 96 0 0 1 243.1 77Z" fill="#fff" stroke="#202b31" stroke-width="5" stroke-linejoin="round" />
          <g fill="none" stroke="#202b31" stroke-width="4" stroke-linecap="round">
            <path d="M160 125V29" />
            <path d="M160 125 243.1 77" />
            <path d="M160 125 243.1 173" />
            <path d="M160 125V221" />
            <path d="M160 125 76.9 173" />
            <path d="M160 125 76.9 77" />
          </g>
          <g fill="#d8442e" stroke="#9c2f20" stroke-width="2">
            <circle cx="110" cy="88" r="11" /><circle cx="112" cy="151" r="11" />
            <circle cx="151" cy="184" r="10" /><circle cx="201" cy="165" r="11" />
            <circle cx="208" cy="111" r="10" />
          </g>
          <g fill="#5a9631">
            <ellipse cx="139" cy="72" rx="7" ry="12" transform="rotate(-30 139 72)" />
            <ellipse cx="92" cy="126" rx="7" ry="12" transform="rotate(35 92 126)" />
            <ellipse cx="184" cy="198" rx="7" ry="12" transform="rotate(65 184 198)" />
          </g>
          <circle cx="160" cy="125" r="96" fill="none" stroke="#202b31" stroke-width="5" />
        </g>
      </svg>
    `,

    cookie: `
      <svg viewBox="0 0 320 250" role="img" aria-hidden="true">
        <defs>
          <radialGradient id="cookieFill" cx="38%" cy="34%" r="70%">
            <stop offset="0" stop-color="#f3b64d" />
            <stop offset="1" stop-color="#bd681e" />
          </radialGradient>
          <filter id="cookieShadow" x="-30%" y="-30%" width="170%" height="180%">
            <feDropShadow dx="0" dy="9" stdDeviation="6" flood-color="#754116" flood-opacity=".27" />
          </filter>
        </defs>
        <g filter="url(#cookieShadow)">
          <circle cx="160" cy="125" r="96" fill="url(#cookieFill)" stroke="#422719" stroke-width="6" />
          <path d="M160 125V29 A96 96 0 0 1 256 125Z" fill="#fff" stroke="#202b31" stroke-width="5" stroke-linejoin="round" />
          <g fill="none" stroke="#202b31" stroke-width="4" stroke-linecap="round">
            <path d="M160 125V29" />
            <path d="M160 125H256" />
            <path d="M160 125V221" />
            <path d="M160 125H64" />
          </g>
          <g fill="#603015" stroke="#3a1c0d" stroke-width="2">
            <circle cx="111" cy="76" r="10" /><circle cx="139" cy="104" r="8" />
            <circle cx="91" cy="137" r="9" /><circle cx="128" cy="169" r="10" />
            <circle cx="188" cy="160" r="9" /><circle cx="216" cy="182" r="10" />
            <circle cx="155" cy="202" r="7" />
          </g>
          <g fill="#e9a23d" opacity=".7">
            <circle cx="87" cy="98" r="4" /><circle cx="145" cy="60" r="4" />
            <circle cx="102" cy="187" r="4" /><circle cx="207" cy="143" r="4" />
          </g>
          <circle cx="160" cy="125" r="96" fill="none" stroke="#202b31" stroke-width="6" />
        </g>
      </svg>
    `,

    /* Levels 2 to 4, built rather than placed by hand. See the picture kit. */
    ...buildArt(BUILT_ART),
  };

  return {
    SECTIONS,
    PAGES,
    MARKUP,
    NUMBER_WORDS,
    numberWord,
    fractionWords,
    melonLayout,
    melonMarkup,
    miniSliceMarkup,
    trayMarkup,
    answersMarkup,
    sliceGraphic,
    lessonPieces,
    pictureArt,
    pieceTrayMarkup,
  };
})();
