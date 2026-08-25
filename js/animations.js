/* ===========================================================================
   animations.js - the motion the whole game shares.

   Screen changes, the pieces that fly out of the melon, confetti, and the
   timer bookkeeping that lets a level be torn down mid-animation without
   leaving stray callbacks behind.

   Everything here honours prefers-reduced-motion by finishing instantly
   rather than by doing nothing: a caller that awaits a flight still gets its
   piece placed, just without the journey.
   ======================================================================== */

window.GameAnim = (function buildAnimations() {
  "use strict";

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // How long the board waits behind the dismissed start screen before it
  // arrives. The quiz panel's own fade-in is timed against this.
  const REVEAL_DELAY = reducedMotion ? 50 : 1350;
  const SCREEN_EXIT = reducedMotion ? 20 : 380;
  const SCREEN_ENTER = reducedMotion ? 20 : 420;

  const confettiLayer = document.querySelector("[data-confetti]");
  const burstLayer = document.querySelector("[data-mini-bursts]");

  /* The park's own colours, not a generic carnival: melon pink and melon green,
     leaf, the gold of the panel's sparkles, and the wood of the boards. A
     celebration thrown in the colours of the place it happens in reads as part
     of the game rather than as an effect played over it. */
  const CONFETTI_COLORS = ["#ff5266", "#58ba49", "#6fc23c", "#ffd633", "#c8842f", "#35bcfa"];
  const BURST_COLORS = ["#25aef2", "#ff5266", "#80d82b", "#f7c928", "#a95bea"];
  // The card burst leans green and gold - it is a yes, and it is thrown from
  // the card that earned it - with the brighter carnival colours mixed in so
  // it still reads as confetti rather than as a status light.
  const CARD_BURST_COLORS = [
    "#3ad46f", "#f7c928", "#25aef2", "#ff5266",
    "#80d82b", "#ffa53f", "#a95bea", "#22c98a",
  ];

  /* --------------------------------------------------------------- timers --
     Every delayed step in the game goes through schedule(), so tearing a
     level down can cancel all of them in one call. A callback that has
     already run drops itself from the set.
     ---------------------------------------------------------------------- */

  const activeTimers = new Set();

  function schedule(callback, delay) {
    const timer = window.setTimeout(() => {
      activeTimers.delete(timer);
      callback();
    }, delay);
    activeTimers.add(timer);
    return timer;
  }

  function clearScheduled() {
    activeTimers.forEach((timer) => window.clearTimeout(timer));
    activeTimers.clear();
  }

  function waitFor(delay) {
    return new Promise((resolve) => window.setTimeout(resolve, delay));
  }

  // Re-runs a CSS animation that has already played: the melon pops in on
  // load, and a new level has to be able to replay that.
  function replayAnimation(element) {
    if (!element) return;
    element.style.animation = "none";
    void element.offsetWidth;
    element.style.animation = "";
  }

  /* -------------------------------------------------------------- screens --
     A page change is one movement: the screen that has been answered leaves,
     then the next one arrives. Both states are plain classes, so the
     stylesheet owns the easing and this file only owns the timing.
     ---------------------------------------------------------------------- */

  function mountScreen(root, screen) {
    screen.classList.add("is-entering");
    root.append(screen);
    // Two frames: one for the browser to accept the entering state, one for
    // the transition to have something to move away from.
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => screen.classList.remove("is-entering"));
    });
    return waitFor(SCREEN_ENTER);
  }

  async function unmountScreen(screen) {
    if (!screen) return;
    screen.classList.add("is-leaving");
    await waitFor(SCREEN_EXIT);
    screen.remove();
  }

  /* ------------------------------------------------------- flying pieces --
     A piece leaves the melon and lands in a counting tray. The flight is a
     free-standing copy of the slice: the melon keeps its own geometry, and
     the tray slot is only revealed once the copy has arrived.
     ---------------------------------------------------------------------- */

  function screenPointOf(svg, origin) {
    const matrix = svg.getScreenCTM();

    if (!matrix) {
      const rect = svg.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }

    const point = svg.createSVGPoint();
    point.x = origin.x;
    point.y = origin.y;
    const screenPoint = point.matrixTransform(matrix);
    return { x: screenPoint.x, y: screenPoint.y };
  }

  /* Resolves true when the piece has landed, false when the flight was
     abandoned - a new level, an interrupted lesson - so the caller can stop
     rather than carry on counting into a screen that has moved on. */
  async function flySlice({ source, origin, target, filled, duration, isCurrent }) {
    const current = isCurrent || (() => true);
    if (!current()) return false;

    const targetRect = target.getBoundingClientRect();
    const start = screenPointOf(source, origin);

    // No motion wanted, no layout to measure against, or no Web Animations:
    // place the piece and let the lesson continue.
    if (reducedMotion || targetRect.width === 0 || typeof Element.prototype.animate !== "function") {
      target.classList.add("is-placed");
      return true;
    }

    const flyingPiece = document.createElement("div");
    flyingPiece.className = `flying-slice ${filled ? "flying-slice--filled" : "flying-slice--outline"}`;
    flyingPiece.style.width = `${targetRect.width}px`;
    flyingPiece.style.height = `${targetRect.height}px`;
    flyingPiece.append(window.GamePages.sliceGraphic(filled));
    document.body.append(flyingPiece);

    const sourceRect = source.getBoundingClientRect();
    const startScale = Math.min(3.5, Math.max(1.8, (sourceRect.width * 0.43) / targetRect.width));
    const startLeft = start.x - targetRect.width / 2;
    const startTop = start.y - targetRect.height / 2;
    const endLeft = targetRect.left;
    const endTop = targetRect.top;
    const travelX = endLeft - startLeft;
    const arcHeight = Math.min(105, Math.max(48, Math.abs(travelX) * 0.16));
    const middleLeft = startLeft + travelX * 0.48;
    const middleTop = Math.min(startTop, endTop) - arcHeight;
    const rotation = origin.rotation;

    const animation = flyingPiece.animate(
      [
        {
          opacity: 1,
          transform: `translate3d(${startLeft}px, ${startTop}px, 0) rotate(${rotation}deg) scale(${startScale})`,
          offset: 0,
        },
        {
          opacity: 1,
          transform: `translate3d(${middleLeft}px, ${middleTop}px, 0) rotate(${rotation * 0.42}deg) scale(${Math.max(1.12, startScale * 0.7)})`,
          offset: 0.5,
        },
        {
          opacity: 1,
          transform: `translate3d(${endLeft}px, ${endTop - 7}px, 0) rotate(2deg) scale(1.07)`,
          offset: 0.88,
        },
        {
          opacity: 1,
          transform: `translate3d(${endLeft}px, ${endTop}px, 0) rotate(0deg) scale(1)`,
          offset: 1,
        },
      ],
      {
        duration,
        easing: "cubic-bezier(0.2, 0.78, 0.24, 1)",
        fill: "forwards",
      },
    );

    try {
      await animation.finished;
    } catch {
      flyingPiece.remove();
      return false;
    }

    if (!current()) {
      flyingPiece.remove();
      return false;
    }

    target.classList.add("is-placed");
    flyingPiece.remove();
    return true;
  }

  function clearFlyingSlices() {
    document.querySelectorAll(".flying-slice").forEach((piece) => piece.remove());
  }

  /* ------------------------------------------------------------ rewards -- */

  function confetti() {
    if (reducedMotion || !confettiLayer) return;

    const fragment = document.createDocumentFragment();

    // Half again as many pieces, and bigger ones, because this is the moment
    // the whole level has been working towards - it should fill the screen.
    for (let index = 0; index < 140; index += 1) {
      const piece = document.createElement("span");
      piece.className = "confetti__piece";
      piece.style.left = `${2 + Math.random() * 96}%`;
      piece.style.width = `${10 + Math.random() * 13}px`;
      piece.style.height = `${14 + Math.random() * 20}px`;
      piece.style.setProperty("--x", `${Math.round((Math.random() - 0.5) * 620)}px`);
      piece.style.setProperty("--r", `${Math.round(Math.random() * 1080 - 540)}deg`);
      piece.style.setProperty("--duration", `${1.8 + Math.random() * 1.7}s`);
      piece.style.setProperty("--confetti-color", CONFETTI_COLORS[index % CONFETTI_COLORS.length]);
      piece.style.animationDelay = `${Math.random() * 0.38}s`;
      fragment.append(piece);
    }

    // The moment the confetti is thrown, a ring of light goes out across the
    // whole board with it. The confetti says "well done"; the ring is what
    // makes the screen stop and say it, rather than a shower falling past an
    // otherwise unchanged page.
    const wave = document.createElement("span");
    wave.className = "celebration-wave";
    fragment.append(wave);

    confettiLayer.append(fragment);
    schedule(clearConfetti, 3900);
  }

  function clearConfetti() {
    if (confettiLayer) confettiLayer.replaceChildren();
  }

  // A small ring of particles thrown from the middle of one card, so a correct
  // pick is acknowledged where it happened rather than at the top of the page.
  function miniBurst(element) {
    if (reducedMotion || !burstLayer) return;

    const rect = element.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const fragment = document.createDocumentFragment();

    for (let index = 0; index < 20; index += 1) {
      const angle = (Math.PI * 2 * index) / 20 + Math.random() * 0.18;
      const distance = 55 + Math.random() * 65;
      const particle = document.createElement("span");
      particle.className = "burst-particle";
      particle.style.left = `${centerX - 5}px`;
      particle.style.top = `${centerY - 5}px`;
      particle.style.setProperty("--tx", `${Math.cos(angle) * distance}px`);
      particle.style.setProperty("--ty", `${Math.sin(angle) * distance}px`);
      particle.style.setProperty("--particle-color", BURST_COLORS[index % BURST_COLORS.length]);
      fragment.append(particle);
    }

    burstLayer.append(fragment);
    schedule(clearBursts, 850);
  }

  function clearBursts() {
    if (burstLayer) burstLayer.replaceChildren();
  }

  /* ------------------------------------------------- one card's own burst --
     A correct pick in section 2 is celebrated where it happened, so this is a
     burst and not a shower: every piece starts at the middle of the card, is
     thrown up and out on a wide fan, and then falls - the apex is a keyframe
     of its own, which is what turns a straight line into an arc.

     Three things are mixed so it reads as confetti rather than as particles:
     the pieces come in two shapes (round dots and turning ribbons), every one
     of them gets its own duration and spin, and a soft ring pulses out from
     under them so the card itself is seen to give the burst off.

     Each burst is wrapped in a layer of its own and tidied by removing that
     wrapper, not by emptying the layer they all share. Section 2 hands cards
     over one tap at a time, so two and three bursts are often in the air at
     once - and a shared clear would have the first card's tidy-up sweep the
     third card's confetti out of the sky a third of a second after it was
     thrown.
     ---------------------------------------------------------------------- */

  const CARD_BURST_PIECES = 34;

  function cardConfetti(element) {
    if (!burstLayer || !element) return;

    const rect = element.getBoundingClientRect();
    if (!rect.width) return;

    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const burst = document.createElement("div");
    burst.className = "card-burst";

    // Reduced motion still gets the acknowledgement, as one quiet pulse: the
    // ring is a fade and a scale, not a journey.
    const ring = document.createElement("span");
    ring.className = "card-burst__ring";
    ring.style.left = `${centerX}px`;
    ring.style.top = `${centerY}px`;
    ring.style.setProperty("--ring-size", `${Math.round(rect.width * 0.82)}px`);
    burst.append(ring);

    if (reducedMotion) {
      burstLayer.append(burst);
      schedule(() => burst.remove(), 400);
      return;
    }

    // Scaled off the card, so the burst is the same shape on a phone as on a
    // desktop instead of a puff on one and a cloud on the other. Held under the
    // card's half-height on purpose: the burst has to read as thrown off this
    // picture, and confetti that clears the top of the board reads as belonging
    // to the page instead of to the card.
    const reach = Math.max(80, Math.min(rect.width, rect.height) * 0.6);

    for (let index = 0; index < CARD_BURST_PIECES; index += 1) {
      const piece = document.createElement("span");
      const ribbon = index % 3 !== 0;
      // An even fan with a little jitter: evenly spaced angles keep the burst
      // round, the jitter keeps it from looking like a printed sunburst.
      const spread = (Math.PI * 2 * index) / CARD_BURST_PIECES + (Math.random() - 0.5) * 0.34;
      const distance = reach * (0.5 + Math.random() * 0.58);
      const apex = distance * (0.4 + Math.random() * 0.18);
      // Up is the bias, so the fan opens over the card and comes back down
      // through it rather than sliding sideways out of the picture.
      const lift = reach * (0.3 + Math.random() * 0.32);
      const fall = reach * (0.85 + Math.random() * 0.8);
      const size = ribbon ? 6 + Math.random() * 4 : 7 + Math.random() * 5;
      // Thrown from anywhere in the middle of the card rather than every piece
      // from one point: a point source reads as a spark, a spread one as a
      // handful of confetti.
      const fromX = (Math.random() - 0.5) * rect.width * 0.34;
      const fromY = (Math.random() - 0.5) * rect.height * 0.34;

      piece.className = `card-burst__piece${ribbon ? " card-burst__piece--ribbon" : ""}`;
      piece.style.left = `${(centerX + fromX).toFixed(1)}px`;
      piece.style.top = `${(centerY + fromY).toFixed(1)}px`;
      piece.style.width = `${size.toFixed(1)}px`;
      piece.style.height = `${(ribbon ? size * 2.1 : size).toFixed(1)}px`;
      piece.style.setProperty("--ax", `${Math.round(Math.cos(spread) * apex)}px`);
      piece.style.setProperty("--ay", `${Math.round(Math.sin(spread) * apex - lift)}px`);
      piece.style.setProperty("--tx", `${Math.round(Math.cos(spread) * distance)}px`);
      piece.style.setProperty("--ty", `${Math.round(Math.sin(spread) * distance + fall)}px`);
      piece.style.setProperty("--spin", `${Math.round((Math.random() - 0.5) * 900)}deg`);
      piece.style.setProperty("--burst-color", CARD_BURST_COLORS[index % CARD_BURST_COLORS.length]);
      piece.style.setProperty("--duration", `${(0.95 + Math.random() * 0.55).toFixed(2)}s`);
      piece.style.animationDelay = `${Math.round(Math.random() * 90)}ms`;
      burst.append(piece);
    }

    burstLayer.append(burst);
    // Its own pieces, and only its own: the longest a piece can be in the air
    // is its longest duration plus its longest delay, with a frame or two over.
    schedule(() => burst.remove(), 1750);
  }

  return {
    reducedMotion,
    REVEAL_DELAY,
    schedule,
    clearScheduled,
    waitFor,
    replayAnimation,
    mountScreen,
    unmountScreen,
    flySlice,
    clearFlyingSlices,
    confetti,
    clearConfetti,
    miniBurst,
    cardConfetti,
    clearBursts,
  };
})();
