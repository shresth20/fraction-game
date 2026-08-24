/* ===========================================================================
   app.js - the game orchestrator.

   Three jobs, and nothing else:

     the start screen  hold the game behind one tap, so the font and the voice
                       clip can load and the browser will let audio play.
     the router        walk the pages listed in pages.js, in order.
     the controllers   run one page: wire its buttons, answer a tap, and clean
                       up after itself.

   Markup comes from pages.js, motion from animations.js, sound from audio.js.
   Adding a page type means adding a controller here and a markup builder
   there; adding a level means editing pages.js alone.
   ======================================================================== */

(function runGame() {
  "use strict";

  const pages = window.GamePages;
  const anim = window.GameAnim;
  const audio = window.GameAudio;

  const { PAGES, MARKUP, numberWord } = pages;
  const reducedMotion = anim.reducedMotion;

  const shell = document.querySelector("[data-shell]");
  const screenRoot = document.querySelector("[data-screen-root]");
  const startScreen = document.querySelector("[data-start-screen]");
  const startButton = document.querySelector("[data-start-button]");

  let pageIndex = 0;
  let controller = null;
  let screen = null;
  let gameStarted = false;

  /* ==================================================== spoken prompt =====
     The banner and the voice clip are one unit: the banner appears the moment
     playback actually starts, tracks the clip while it speaks, and folds away
     on "ended". Every callback carries a token, so a stale round - a new
     level, an early answer - can never drive the current one.

     A page whose prompt has no clip still gets a banner; it just cannot time
     its exit to a voice, so it shows and releases immediately.
     ====================================================================== */

  function createNarration({ banner, panel, onReleased }) {
    const clip = audio.prompt;
    let token = 0;
    let frame = 0;
    let released = false;

    function setSpeechProgress(value) {
      banner.style.setProperty("--speech", value.toFixed(4));
    }

    function track() {
      const { currentTime, duration } = clip;
      if (duration > 0) setSpeechProgress(Math.min(1, currentTime / duration));
      frame = window.requestAnimationFrame(track);
    }

    function stopTracking() {
      if (frame) window.cancelAnimationFrame(frame);
      frame = 0;
    }

    function show() {
      banner.classList.remove("is-collapsing", "is-spoken");
      banner.classList.add("is-speaking");
      audio.duckTheme(true);
    }

    function release() {
      if (released) return;
      released = true;
      onReleased();
    }

    function hide() {
      if (banner.classList.contains("is-spoken")) return;

      // The banner leaving is the cue for the options to come forward, so the
      // grow and the fold run together as one movement rather than one after
      // the other.
      release();
      audio.duckTheme(false);

      // Freeze the rendered height so the collapse has a value to animate from.
      banner.style.setProperty("--banner-h", `${banner.offsetHeight}px`);
      banner.classList.add("is-collapsing");
      void banner.offsetHeight;
      banner.classList.remove("is-speaking");
      banner.classList.add("is-spoken");
    }

    function reset() {
      token += 1;
      released = false;
      stopTracking();
      audio.stopPrompt();
      setSpeechProgress(0);
      banner.classList.remove("is-speaking", "is-collapsing", "is-spoken");
      banner.style.removeProperty("--banner-h");
    }

    // Cuts the prompt short when the child answers before the voice finishes.
    function finish() {
      token += 1;
      stopTracking();
      if (clip) clip.pause();
      hide();
    }

    function speakOnFirstInput(round) {
      const begin = () => {
        document.removeEventListener("pointerdown", begin);
        document.removeEventListener("keydown", begin);
        if (round !== token) return;
        clip.play().catch(() => {});
      };

      document.addEventListener("pointerdown", begin);
      document.addEventListener("keydown", begin);
    }

    function start() {
      reset();
      const round = token;

      // No clip on this page: the sentence still has to be readable and the
      // options still have to be answerable.
      if (!clip || !clip.getAttribute("src")) {
        show();
        release();
        return;
      }

      // If playback never starts - autoplay refused, file missing - the
      // question still has to appear; it just cannot time its exit to a voice.
      const safetyReveal = window.setTimeout(() => {
        if (round === token) show();
      }, 900);

      clip.addEventListener(
        "playing",
        () => {
          if (round !== token) return;
          window.clearTimeout(safetyReveal);
          show();
          track();

          // "ended" is what normally releases the options. If it never
          // arrives - a clip with no duration, playback stalling out - this
          // hands them back shortly after the voice should have finished, so
          // the level can still be answered.
          const spoken = clip.duration;
          if (Number.isFinite(spoken) && spoken > 0) {
            window.setTimeout(() => {
              if (round === token) hide();
            }, spoken * 1000 + 1200);
          }
        },
        { once: true },
      );

      clip.addEventListener(
        "error",
        () => {
          if (round !== token) return;
          window.clearTimeout(safetyReveal);
          show();
          release();
        },
        { once: true },
      );

      clip.addEventListener(
        "ended",
        () => {
          if (round !== token) return;
          stopTracking();
          setSpeechProgress(1);
          hide();
        },
        { once: true },
      );

      const attempt = clip.play();
      if (attempt) {
        attempt.catch(() => {
          if (round !== token) return;
          window.clearTimeout(safetyReveal);
          show();
          speakOnFirstInput(round);
        });
      }
    }

    // The quiz panel fades in on a delay, so wait for it: a voice talking over
    // an invisible banner is exactly the thing this is meant to avoid.
    function startWhenVisible() {
      let begun = false;

      const begin = () => {
        if (begun) return;
        begun = true;
        panel.removeEventListener("transitionend", onReveal);
        start();
      };

      function onReveal(event) {
        if (event.target !== panel || event.propertyName !== "opacity") return;
        begin();
      }

      panel.addEventListener("transitionend", onReveal);
      window.setTimeout(begin, reducedMotion ? 60 : 2200);
    }

    return { start, startWhenVisible, reset, finish };
  }

  /* ================================================= slice quiz page ======
     A watermelon cut into equal slices, and four fractions to choose from. A
     right answer is celebrated; a wrong one becomes a guided count of the
     pieces, which is the actual lesson.
     ====================================================================== */

  function createSliceQuiz(host, initialPage, api) {
    let page = initialPage;
    let layout = pages.melonLayout(page);

    const watermelon = host.querySelector(".watermelon");
    const melonBody = host.querySelector("[data-melon-body]");
    const melonTitle = host.querySelector("[data-melon-title]");
    const melonDesc = host.querySelector("[data-melon-desc]");
    const answersWrap = host.querySelector("[data-answers]");
    const feedback = host.querySelector("[data-feedback]");
    const quizContent = host.querySelector("[data-quiz-content]");
    const promptBanner = host.querySelector("[data-prompt-banner]");
    const fractionLesson = host.querySelector("[data-fraction-lesson]");
    const numeratorTray = host.querySelector("[data-numerator-tray]");
    const denominatorTray = host.querySelector("[data-denominator-tray]");
    const lessonCard = host.querySelector("[data-lesson-card]");
    const lessonCardTop = host.querySelector("[data-lesson-card-top]");
    const lessonCardBottom = host.querySelector("[data-lesson-card-bottom]");
    const progress = host.querySelector("[data-progress]");
    const progressLabel = host.querySelector("[data-progress-label]");
    const progressFill = host.querySelector("[data-progress-fill]");
    // One of the two, never both: the footer offers the way on while a page
    // still follows, and the board over again only on the last page of all.
    const lessonNext = host.querySelector("[data-lesson-next]");
    const replayButton = host.querySelector("[data-replay]");

    // The live pieces of whichever level is on screen.
    let extractionCovers = [];
    let blankCovers = [];
    let sliceErasers = [];
    let numeratorSlots = [];
    let denominatorSlots = [];
    let answerButtons = [];

    // True while the prompt is being spoken, and once the level has been
    // answered: both mean the options must not accept a tap.
    let answersLocked = false;
    let levelAnswered = false;
    let lessonRunId = 0;
    let flightDuration = 820;

    const narration = createNarration({
      banner: promptBanner,
      panel: quizContent,
      onReleased: () => setAnswersLocked(false),
    });

    /* --------------------------------------------- holding options back --
       While the sentence is being spoken the four options step back - a
       little smaller, a little quieter, not clickable - so the voice and the
       banner have the child's attention to themselves. Locking is both visual
       (a class the stylesheet animates) and real (`disabled`), so a focused
       option cannot be answered with the keyboard either.
       ------------------------------------------------------------------- */

    function setAnswersLocked(locked) {
      answersLocked = locked;
      host.classList.toggle("is-listening", locked);
      answerButtons.forEach((button) => {
        // Never hand an already-answered card back: the answered state
        // disables the whole row, and unlocking must not undo that.
        button.disabled = locked || levelAnswered;
      });
    }

    function collectLevelParts() {
      extractionCovers = [...melonBody.querySelectorAll("[data-extraction-cover]")];
      blankCovers = [...melonBody.querySelectorAll("[data-blank-cover]")];
      sliceErasers = [...melonBody.querySelectorAll("[data-slice-eraser]")];
      numeratorSlots = [...numeratorTray.querySelectorAll("[data-numerator-slot]")];
      denominatorSlots = [...denominatorTray.querySelectorAll("[data-denominator-slot]")];

      answerButtons = [...answersWrap.querySelectorAll(".answer")];
      answerButtons.forEach((button) => button.addEventListener("click", handleAnswer));

      // A new set of options starts held back: the prompt is about to be read
      // out and nothing should be tappable, or even fully sized, until it has.
      setAnswersLocked(true);

      // Nine slices flying one after another needs a brisker flight than five.
      flightDuration = page.total >= 8 ? 620 : page.total >= 7 ? 700 : 820;
    }

    /* Swaps in everything that comes from the level record. Called for the
       second level onwards; the first arrives already built by pages.js. */
    function rebuild() {
      layout = pages.melonLayout(page);

      melonBody.innerHTML = pages.melonMarkup(layout);
      melonTitle.textContent = `A watermelon divided into ${numberWord(page.total)} slices`;
      melonDesc.textContent = `${numberWord(page.filled)} of the ${numberWord(page.total)} equal slices are colored.`;

      numeratorTray.style.setProperty("--count", page.filled);
      denominatorTray.style.setProperty("--count", page.total);
      numeratorTray.innerHTML = pages.trayMarkup(page.filled, false);
      denominatorTray.innerHTML = pages.trayMarkup(page.total, true);
      numeratorTray.setAttribute("aria-label", `${numberWord(page.filled)} colored pieces`);
      denominatorTray.setAttribute("aria-label", `${numberWord(page.total)} pieces altogether`);

      lessonCardTop.textContent = page.filled;
      lessonCardBottom.textContent = page.total;
      lessonCard.setAttribute("aria-label", pages.fractionWords(page.filled, page.total));

      answersWrap.innerHTML = pages.answersMarkup(page.options);

      progressLabel.textContent = `${page.levelNumber} of ${page.levelCount}`;
      progress.setAttribute("aria-label", `Level ${page.levelNumber} of ${page.levelCount}`);
      progressFill.style.width = `${(page.levelNumber / page.levelCount) * 100}%`;

      collectLevelParts();
    }

    /* ----------------------------------------------------- guided count --
       The pieces leave the melon one at a time and land in the two trays:
       the coloured ones on top, then every piece underneath. What the child
       ends up looking at is the fraction, built from the melon they were
       just asked about.
       ------------------------------------------------------------------- */

    const isCurrentRun = (runId) => () => runId === lessonRunId;

    async function transferSlice({ index, target, filled, runId }) {
      const flight = anim.flySlice({
        source: watermelon,
        origin: layout.sliceOrigins[index],
        target,
        filled,
        duration: flightDuration,
        isCurrent: isCurrentRun(runId),
      });

      await anim.waitFor(reducedMotion ? 0 : 120);
      if (runId !== lessonRunId) return false;

      if (filled) {
        extractionCovers[index].classList.add("is-extracted");
      } else {
        sliceErasers[index].classList.add("is-erased");
      }

      const landed = await flight;
      if (landed) {
        // Landing notes stay synthesised: they are fired by the actual flight
        // completions, so audio and motion cannot drift apart.
        audio.tone(filled ? 520 + index * 45 : 390 + index * 36, 0, 0.16, "sine", 0.055);
      }
      return landed;
    }

    async function runCountingLesson(runId) {
      // Let the two-column layout finish settling before measuring either end
      // of the flight path. This keeps every piece attached to its real source.
      await anim.waitFor(reducedMotion ? 20 : 920);
      if (runId !== lessonRunId) return;

      // A nine-piece melon would drag if every piece kept five-piece pacing.
      const beat = reducedMotion ? 0 : page.total >= 8 ? 70 : 110;

      for (let index = 0; index < numeratorSlots.length; index += 1) {
        const completed = await transferSlice({
          index,
          target: numeratorSlots[index],
          filled: true,
          runId,
        });
        if (!completed || runId !== lessonRunId) return;
        await anim.waitFor(beat);
      }

      fractionLesson.classList.add("has-numerator");
      blankCovers.forEach((cover) => cover.classList.add("is-extracted"));
      audio.tone(698.46, 0, 0.28, "triangle", 0.07);
      // Pause on the fully blank circle before those outlines begin their own
      // transfer to the denominator row.
      await anim.waitFor(reducedMotion ? 20 : 950);
      if (runId !== lessonRunId) return;

      for (let index = 0; index < denominatorSlots.length; index += 1) {
        const completed = await transferSlice({
          index,
          target: denominatorSlots[index],
          filled: false,
          runId,
        });
        if (!completed || runId !== lessonRunId) return;
        await anim.waitFor(beat);
      }

      watermelon.classList.add("is-cleared");
      fractionLesson.classList.add("has-denominator");
      [523.25, 659.25, 783.99].forEach((frequency, index) => {
        audio.tone(frequency, index * 0.09, 0.48, "sine", 0.075);
      });

      // The finished model stays up for as long as the child wants it. Nothing
      // resets on a timer - Next is the only way forward.
      anim.schedule(() => {
        if (runId !== lessonRunId) return;
        showNextButton();
      }, reducedMotion ? 60 : 700);
    }

    function showNextButton() {
      host.classList.add("is-next-ready");
      if (lessonNext) lessonNext.disabled = false;
      if (replayButton) replayButton.disabled = false;
    }

    function clearAnswerState() {
      lessonRunId += 1;
      levelAnswered = false;
      anim.clearScheduled();
      audio.stopEffects();

      answerButtons.forEach((button) => {
        button.disabled = false;
        button.classList.remove("is-correct", "is-wrong", "is-dimmed");
      });

      host.classList.remove("is-transitioning", "is-explaining", "is-celebrating", "is-next-ready");
      fractionLesson.setAttribute("aria-hidden", "true");
      fractionLesson.classList.remove("has-numerator", "has-denominator");
      if (lessonNext) lessonNext.disabled = true;
      if (replayButton) replayButton.disabled = true;
      extractionCovers.forEach((cover) => cover.classList.remove("is-extracted"));
      blankCovers.forEach((cover) => cover.classList.remove("is-extracted"));
      sliceErasers.forEach((eraser) => eraser.classList.remove("is-erased"));
      [...numeratorSlots, ...denominatorSlots].forEach((slot) => slot.classList.remove("is-placed"));
      watermelon.classList.remove("is-cleared");
      anim.clearFlyingSlices();
      feedback.textContent = "";
      feedback.className = "feedback";
      anim.clearConfetti();
    }

    function celebrateCorrectAnswer(selectedButton) {
      const colored = numberWord(page.filled).replace(/^./, (letter) => letter.toUpperCase());
      const pieces = numberWord(page.total);

      answerButtons.forEach((button) => {
        button.disabled = true;
        if (button !== selectedButton) button.classList.add("is-dimmed");
      });

      selectedButton.classList.add("is-correct");
      feedback.textContent = `Amazing! ${colored} out of ${pieces} slices are colored.`;
      feedback.className = "feedback is-success";
      host.classList.add("is-celebrating");
      audio.correct();
      anim.confetti();

      // Next is the only way on, for a right answer as much as a wrong one. It
      // waits for the celebration to land first.
      anim.schedule(() => {
        host.classList.remove("is-celebrating");
        showNextButton();
      }, reducedMotion ? 500 : 2350);
    }

    function explainWrongAnswer(selectedButton) {
      const runId = ++lessonRunId;

      answerButtons.forEach((button) => {
        button.disabled = true;
        if (button !== selectedButton) button.classList.add("is-dimmed");
      });

      selectedButton.classList.add("is-wrong");
      feedback.textContent = "Not quite - let's count the pieces together.";
      feedback.className = "feedback is-error";
      audio.wrong();

      // Hold on the red answer before anything moves. The shake runs 0.46s and
      // the sentence needs a beat to be read, so the board must not start
      // fading until the child has registered that this pick was wrong -
      // otherwise the screen has already changed by the time they look at what
      // they chose.
      const holdOnMistake = reducedMotion ? 400 : 2200;

      anim.schedule(() => {
        if (runId !== lessonRunId) return;
        host.classList.add("is-transitioning");
      }, holdOnMistake);

      anim.schedule(() => {
        if (runId !== lessonRunId) return;
        host.classList.remove("is-transitioning");
        host.classList.add("is-explaining");
        fractionLesson.setAttribute("aria-hidden", "false");
        runCountingLesson(runId);
      }, holdOnMistake + (reducedMotion ? 40 : 330));
    }

    function handleAnswer(event) {
      if (answersLocked) return;

      const selectedButton = event.currentTarget;
      const isCorrect = selectedButton.dataset.correct === "true";

      levelAnswered = true;
      narration.finish();

      if (isCorrect) {
        celebrateCorrectAnswer(selectedButton);
      } else {
        explainWrongAnswer(selectedButton);
      }
    }

    // The old options leave before the new ones arrive. Fading the answered
    // row out first - while it still carries its green or red - means the child
    // sees the set they answered go away, instead of the same four cards
    // silently changing their numbers.
    if (lessonNext) {
      lessonNext.addEventListener("click", () => {
        lessonNext.disabled = true;
        host.classList.add("is-answers-leaving");
        anim.schedule(() => api.advance(), reducedMotion ? 0 : 320);
      });
    }

    // Only ever on the last page of the game, where there is nowhere to go.
    // The same movement Next makes, ending on the level it started from.
    if (replayButton) {
      replayButton.addEventListener("click", () => {
        replayButton.disabled = true;
        host.classList.add("is-answers-leaving");
        anim.schedule(() => instance.update(page), reducedMotion ? 0 : 320);
      });
    }

    collectLevelParts();

    const instance = {
      /* Reveals the board. Called once the screen is on stage - after the
         start screen for the first level, after the page transition later. */
      enter() {
        anim.replayAnimation(watermelon);
        host.classList.add("is-ready");
        narration.startWhenVisible();
      },

      /* A new level of the same section: the board stays, its contents change.
         Only once the answered row is gone is the level torn down. */
      update(nextPage) {
        page = nextPage;
        clearAnswerState();
        narration.reset();
        host.classList.remove("is-ready");

        anim.schedule(() => {
          rebuild();
          anim.replayAnimation(watermelon);
          // Dropping the exit state in the same frame `is-ready` goes on hands
          // opacity straight to the deal-in animation, so there is no flash of
          // a fully visible row between the two.
          host.classList.remove("is-answers-leaving");
          host.classList.add("is-ready");
          narration.startWhenVisible();
        }, reducedMotion ? 20 : 650);
      },

      destroy() {
        lessonRunId += 1;
        narration.reset();
        // clearScheduled() cancels this page's pending tidy-ups too, so the
        // reward layers are emptied here rather than left to a timer that is
        // about to be thrown away.
        anim.clearScheduled();
        anim.clearFlyingSlices();
        anim.clearConfetti();
        anim.clearBursts();
        audio.stopEffects();
      },
    };

    return instance;
  }

  /* =============================================== picture quiz page ======
     A grid of pictures, two or three of them showing the target fraction.

     Every card is judged on its own, the moment it is tapped. There is no
     selection to build up and nothing to confirm: a wrong picture goes red and
     shakes and is then handed straight back, so it can be tried again as often
     as the child likes and no attempt is ever spent. A right picture throws a
     burst of confetti of its own, settles to a dimmed green, and is done.

     The level ends when the last correct picture has been found. Then the
     wrong ones are cleared off the board, leaving only the answer on screen,
     and the way on appears. Only the last level of the section adds the
     full-screen confetti - the earlier ones keep the celebration on the card,
     so the shower means "section finished" rather than "level finished".
     ====================================================================== */

  function createPictureQuiz(host, page, api) {
    const cards = [...host.querySelectorAll("[data-object-card]")];
    const objectGrid = host.querySelector("[data-object-grid]");
    const promptBanner = host.querySelector("[data-prompt-banner]");
    const feedbackPanel = host.querySelector("[data-feedback-panel]");
    const feedback = host.querySelector("[data-feedback]");
    const replayButton = host.querySelector("[data-replay]");
    const lessonNext = host.querySelector("[data-lesson-next]");

    const cardData = new Map(page.cards.map((card) => [card.id, card]));
    const correctTarget = page.cards.filter((card) => card.correct).length;
    // The correct pictures found so far. Its size against correctTarget is the
    // level's done-or-not, and it is the only progress the level keeps: wrong
    // taps are not counted, because they cost nothing.
    const foundCards = new Set();
    // How long a wrong picture wears its red before it is handed back. Long
    // enough to read the shake, short enough that the card is ready again
    // before the child has decided what to try next.
    const WRONG_HOLD = 900;
    // The beats of the ending, each measured from the one before it: the last
    // burst is given the screen to itself, the wrong pictures go, then the
    // shower (last level only), then the way on.
    const FOUND_ALL_PAUSE = 460;
    const CARDS_CLEARING = 620;
    const SHOWER_PAUSE = 780;
    // The full-screen confetti belongs to the end of the section, not the end
    // of a level - so on levels one to three the burst from the card is the
    // whole celebration.
    const showsShower = page.isLastInSection;
    let completed = false;

    /* ------------------------------------------- holding the pictures back --
       The same bargain the slice quiz makes: while the sentence is being read
       the pictures step back - dimmer, a little smaller, not clickable - so
       the voice and the banner have the child to themselves. Locking is both
       visual (a class the stylesheet animates) and real (`disabled`), so a
       focused card cannot be answered from the keyboard either.
       ------------------------------------------------------------------- */

    let cardsLocked = false;

    function setCardsLocked(locked) {
      cardsLocked = locked;
      host.classList.toggle("is-listening", locked);
      cards.forEach((card) => {
        // A found picture is the one thing that stays out of play; a wrong one
        // is never used up, so unlocking hands every other card back.
        card.disabled = locked || completed || foundCards.has(card);
      });
    }

    const narration = createNarration({
      banner: promptBanner,
      panel: objectGrid,
      onReleased: () => setCardsLocked(false),
    });

    /* Feedback is a moment, not a state. It floats over the pictures now, so
       it says its piece and gets out of the way rather than sitting on the
       artwork for the rest of the level. A second answer inside the three
       seconds restarts the countdown instead of stacking another one; the
       colour is left on the panel while it fades, so it leaves wearing what
       it arrived in. */
    const FEEDBACK_LINGER = 3000;
    // Off for now: the red shake and the green borders are carrying the verdict
    // by themselves. Every call site is still here, so this one line brings the
    // panel back. While it is off the board says nothing out loud either - the
    // panel is what the screen reader was reading.
    const SHOW_FEEDBACK = false;
    let feedbackTimer = 0;

    function setFeedback(type, message) {
      window.clearTimeout(feedbackTimer);
      if (!SHOW_FEEDBACK) return;

      feedbackPanel.classList.remove("is-success", "is-error");
      feedbackPanel.classList.add("has-feedback", type === "success" ? "is-success" : "is-error");
      feedback.textContent = message;
      feedbackTimer = anim.schedule(() => {
        feedbackPanel.classList.remove("has-feedback");
      }, FEEDBACK_LINGER);
    }

    function foundAllMessage() {
      const all = correctTarget === 2 ? "both pictures" : `all ${numberWord(correctTarget)} pictures`;
      return `Perfect - ${all} show ${page.target}.`;
    }

    /* One card, one sentence, and it names only the fraction that picture does
       show: that is the whole of the teaching, and it gives nothing away about
       any other card on the board. */
    function wrongCardMessage(data) {
      return `Not the ${data.name.toLowerCase()} - it shows ${data.fraction}.`;
    }

    /* ------------------------------------------------------- a wrong pick --
       Red, a shake, and then the card is simply back. Nothing is disabled and
       nothing is remembered, so the same picture can be tapped again straight
       away - and a tap that lands while it is still red restarts the shake
       rather than being swallowed.
       ------------------------------------------------------------------- */

    const wrongTimers = new Map();

    function markWrong(card) {
      window.clearTimeout(wrongTimers.get(card));
      // Off and on across a reflow, so the shake replays from its first frame
      // on a card that is already wearing it.
      card.classList.remove("is-wrong");
      void card.offsetWidth;
      card.classList.add("is-wrong");

      wrongTimers.set(
        card,
        anim.schedule(() => {
          wrongTimers.delete(card);
          clearWrongMark(card);
        }, WRONG_HOLD),
      );
    }

    /* Dropping the red is a cut, not a dissolve: letting it fade out on the
       card's own transitions runs it back through colours that belong to other
       states. `is-dealt` stops the card replaying its entrance the moment the
       shake stops owning `animation`. */
    function clearWrongMark(card) {
      card.classList.add("is-clearing", "is-dealt");
      card.classList.remove("is-wrong");
      // One reflow with the transitions off, so the new values are simply the
      // values rather than the far end of an animation.
      void card.offsetWidth;
      card.classList.remove("is-clearing");
    }

    function clearAllWrongMarks() {
      wrongTimers.forEach((timer) => window.clearTimeout(timer));
      wrongTimers.clear();
      cards.forEach((card) => {
        if (card.classList.contains("is-wrong")) clearWrongMark(card);
      });
    }

    /* ------------------------------------------------------- a right pick --
       The card keeps its green borders and steps back to a third of its
       opacity - answered, still readable, plainly out of play - and throws its
       own burst of confetti from where it sits.
       ------------------------------------------------------------------- */

    function markCorrect(card) {
      foundCards.add(card);
      window.clearTimeout(wrongTimers.get(card));
      wrongTimers.delete(card);
      card.classList.remove("is-wrong");
      card.classList.add("is-correct", "is-dealt");
      card.setAttribute("aria-pressed", "true");
      card.disabled = true;
      // Focus would keep a ring on a card that is finished with, and on a
      // keyboard run it would sit there for the rest of the level.
      card.blur();
      anim.cardConfetti(card);
      audio.correct(0.85);
    }

    /* --------------------------------------------------- the level is won --
       Every correct picture has been found, so the board is cleared down to the
       answer: the wrong pictures go, and only then is the way on offered. Two
       classes, so the button can wait for the cards to finish leaving - and, on
       the last level, for the shower after them.

       What does not happen is any reflow. The wrong pictures keep their grid
       cells on the way out, so a card the child found stays exactly where they
       found it: the board they are left looking at is the board they answered,
       with the near misses lifted off it.
       ------------------------------------------------------------------- */

    function completeLevel() {
      completed = true;
      clearAllWrongMarks();
      cards.forEach((card) => {
        card.disabled = true;
      });
      setFeedback("success", foundAllMessage());

      anim.schedule(() => {
        // Takes the wrong pictures off the board and glows the fraction.
        host.classList.add("is-complete");

        anim.schedule(() => {
          if (!showsShower) {
            revealWayOn();
            return;
          }

          audio.celebrate();
          anim.confetti();
          anim.schedule(revealWayOn, SHOWER_PAUSE);
        }, CARDS_CLEARING);
      }, FOUND_ALL_PAUSE);
    }

    function revealWayOn() {
      host.classList.add("is-next-ready");
      if (replayButton) replayButton.disabled = false;
      if (lessonNext) lessonNext.disabled = false;
    }

    /* A tap is an answer now, and it is answered on its own. Nothing waits for
       a second card, so nothing about the board can be inferred from a card
       being right or wrong: each one only ever tells the truth about itself. */
    function handleCardSelection(event) {
      const card = event.currentTarget;
      if (cardsLocked || completed || foundCards.has(card)) return;

      narration.finish();

      const data = cardData.get(card.dataset.cardId);

      if (!data || !data.correct) {
        markWrong(card);
        audio.wrong(0.82);
        if (data) setFeedback("error", wrongCardMessage(data));
        return;
      }

      markCorrect(card);
      if (foundCards.size >= correctTarget) completeLevel();
    }

    function resetLevel() {
      anim.clearScheduled();
      feedbackTimer = 0;
      narration.reset();
      wrongTimers.forEach((timer) => window.clearTimeout(timer));
      wrongTimers.clear();
      foundCards.clear();
      completed = false;
      host.classList.remove("is-complete", "is-next-ready");
      if (replayButton) replayButton.disabled = true;
      if (lessonNext) lessonNext.disabled = true;
      feedbackPanel.classList.remove("has-feedback", "is-success", "is-error");
      feedback.textContent = "";
      anim.clearConfetti();
      anim.clearBursts();
      audio.stopEffects();

      cards.forEach((card) => {
        card.disabled = false;
        card.classList.remove("is-correct", "is-wrong", "is-clearing", "is-dealt");
        card.setAttribute("aria-pressed", "false");
        card.style.animation = "none";
      });

      // One reflow with the animation switched off, so the deal-in replays
      // from the start instead of resuming halfway.
      void host.offsetWidth;
      cards.forEach((card) => card.style.removeProperty("animation"));
      cards[0].focus({ preventScroll: true });

      // Played again is played from the top: the prompt is spoken over again,
      // with the pictures held back until it has finished. The board is already
      // on stage this time, so there is no entrance to wait for.
      setCardsLocked(true);
      narration.start();
    }

    cards.forEach((card) => card.addEventListener("click", handleCardSelection));
    setCardsLocked(true);
    if (replayButton) replayButton.addEventListener("click", resetLevel);
    if (lessonNext) {
      lessonNext.addEventListener("click", () => {
        lessonNext.disabled = true;
        api.advance();
      });
    }

    return {
      enter() {
        host.classList.add("is-ready");
        narration.startWhenVisible();
      },

      destroy() {
        narration.reset();
        wrongTimers.forEach((timer) => window.clearTimeout(timer));
        wrongTimers.clear();
        anim.clearScheduled();
        anim.clearConfetti();
        anim.clearBursts();
        audio.stopEffects();
      },
    };
  }

  /* ================================================== pair quiz page ======
     A grid of fractions written out, and the question is which of them are
     LIKE fractions: the ones with the same bottom number.

     The unit of answering is the pair, never the single card and never the
     whole board. A tap selects and nothing more, and can be tapped off again;
     the second tap fills the pair, and the pair is judged at once. Two cards
     that share a bottom number are a pair found - both go green, both throw
     their own confetti, and both are out of play for good. Anything else is
     wrong: both cards go red and shake together, so neither gives away that it
     was half of an answer, and then both are handed back unmarked.

     A level is over when every pair on the board has been found - one on the
     four-card boards, two on the six-card ones. Then the board is cleared down
     to the answer: the fractions that were part of no pair fade away, and only
     after they have gone is the way on offered. The full-screen shower is kept
     for the last level of the section, so it reads as "section finished"
     rather than "level finished".
     ====================================================================== */

  // The bottom number of a written fraction - the whole of this section's
  // lesson, and so the only part of a card the feedback ever names.
  const denominatorOf = (fraction) => fraction.split("/")[1];

  function createPairQuiz(host, page, api) {
    const cards = [...host.querySelectorAll("[data-pair-card]")];
    const pairGrid = host.querySelector("[data-pair-grid]");
    const promptBanner = host.querySelector("[data-prompt-banner]");
    const feedbackPanel = host.querySelector("[data-feedback-panel]");
    const feedback = host.querySelector("[data-feedback]");
    const replayButton = host.querySelector("[data-replay]");
    const lessonNext = host.querySelector("[data-lesson-next]");

    const cardData = new Map(page.cards.map((card) => [card.id, card]));
    // Two cards make a pair, on every board: what changes between levels is
    // how many pairs are hidden in one, not how big a pair is.
    const PAIR_SIZE = 2;
    const pairTarget = new Set(
      page.cards.map((card) => card.pair).filter(Boolean),
    ).size;
    // The pairs found so far. Its size against pairTarget is the level's
    // done-or-not, and it is the only progress the level keeps: wrong attempts
    // are not counted, because they cost nothing.
    const foundPairs = new Set();
    // The cards those pairs were made of - green, dimmed and permanently out
    // of play, which is the one thing unlocking the board must not undo.
    const foundCards = new Set();
    // Tapped, but not yet judged.
    const pendingCards = new Set();
    // How long a wrong pair is left on screen before it clears itself. Long
    // enough to read the shake, short enough not to be a wait.
    const REVEAL_HOLD = 1250;
    // The beats of the ending, each measured from the one before it: the last
    // burst is given the screen to itself, the unpaired fractions go, then the
    // shower (last level only), then the way on.
    const FOUND_ALL_PAUSE = 460;
    const CARDS_CLEARING = 620;
    const SHOWER_PAUSE = 780;
    // The full-screen confetti belongs to the end of the section, not the end
    // of a level - so on levels one to three the bursts thrown by the cards are
    // the whole celebration.
    const showsShower = page.isLastInSection;
    let completed = false;
    let revealing = false;

    /* --------------------------------------------- holding the cards back --
       While the sentence is on screen the fractions step back - dimmer, a
       little smaller, not clickable - so the question has the child to itself.
       Locking is both visual (a class the stylesheet animates) and real
       (`disabled`), so a focused card cannot be answered from the keyboard
       either.
       ------------------------------------------------------------------- */

    let cardsLocked = false;

    function setCardsLocked(locked) {
      cardsLocked = locked;
      host.classList.toggle("is-listening", locked);
      cards.forEach((card) => {
        // A found fraction is the one thing that stays out of play; a wrong
        // pair is never used up, so unlocking hands every other card back.
        card.disabled = locked || completed || revealing || foundCards.has(card);
      });
    }

    const narration = createNarration({
      banner: promptBanner,
      panel: pairGrid,
      onReleased: () => setCardsLocked(false),
    });

    /* Feedback is a moment, not a state: it floats over the cards, says its
       piece and gets out of the way. A second answer inside the linger
       restarts the countdown instead of stacking another one. */
    const FEEDBACK_LINGER = 3000;
    // Off, as in section 2: the red shake and the green borders carry the
    // verdict by themselves. Every call site is still here, so this one line
    // brings the panel back. While it is off the board says nothing out loud
    // either - the panel is what the screen reader was reading.
    const SHOW_FEEDBACK = false;
    let feedbackTimer = 0;

    function setFeedback(type, message) {
      window.clearTimeout(feedbackTimer);
      if (!SHOW_FEEDBACK) return;

      feedbackPanel.classList.remove("is-success", "is-error");
      feedbackPanel.classList.add("has-feedback", type === "success" ? "is-success" : "is-error");
      feedback.textContent = message;
      feedbackTimer = anim.schedule(() => {
        feedbackPanel.classList.remove("has-feedback");
      }, FEEDBACK_LINGER);
    }

    /* Names the rule rather than the cards: what makes a pair a pair is the
       bottom number, and that is the sentence worth hearing again. On a board
       with a pair still to find, this is said for the one just found; the
       message below it is said when there are none left. */
    function pairFoundMessage(picks) {
      return `Yes - both fractions have ${denominatorOf(picks[0].dataset.fraction)} on the bottom.`;
    }

    function foundAllMessage() {
      const bottoms = [...foundCards]
        .map((card) => denominatorOf(card.dataset.fraction))
        .filter((bottom, index, all) => all.indexOf(bottom) === index);
      return pairTarget === 1
        ? `Perfect - both fractions have ${bottoms[0]} on the bottom.`
        : `Perfect - you found the ${bottoms.join("s and the ")}s.`;
    }

    /* One sentence, and it names only what was wrong - naming the card that
       was right would hand over half the answer. So it reads back the bottom
       numbers that failed to match, which is the whole of the teaching. */
    function wrongSetMessage(picks) {
      const bottoms = picks.map((card) => denominatorOf(card.dataset.fraction));
      return `Not this pair - ${bottoms.join(" and ")} are different bottom numbers.`;
    }

    /* --------------------------------------------------- the level is won --
       Every pair has been found, so the board is cleared down to the answer:
       the fractions that were part of no pair fade away, and only then is the
       way on offered. Two classes, so the button can wait for the cards to
       finish leaving - and, on the last level of the section, for the shower
       after them.

       What does not happen is any reflow. The unpaired cards keep their grid
       cells on the way out, so a card the child found stays exactly where they
       found it: the board they are left looking at is the board they answered,
       with the near misses lifted off it.
       ------------------------------------------------------------------- */

    function completeLevel() {
      completed = true;
      cards.forEach((card) => {
        card.disabled = true;
      });
      setFeedback("success", foundAllMessage());

      anim.schedule(() => {
        // Takes the unpaired fractions off the board.
        host.classList.add("is-complete");

        anim.schedule(() => {
          if (!showsShower) {
            revealWayOn();
            return;
          }

          audio.celebrate();
          anim.confetti();
          anim.schedule(revealWayOn, SHOWER_PAUSE);
        }, CARDS_CLEARING);
      }, FOUND_ALL_PAUSE);
    }

    function revealWayOn() {
      host.classList.add("is-next-ready");
      if (replayButton) replayButton.disabled = false;
      if (lessonNext) lessonNext.disabled = false;
    }

    /* ------------------------------------------------------- a right pair --
       Each card keeps its green borders and steps back to a third of its
       opacity - answered, still readable, plainly no longer in play - and
       throws its own burst of confetti from where it sits, exactly as a found
       picture does in section 2. `disabled` is set here and never lifted
       again, so a found fraction cannot be tapped back into a second pair.
       ------------------------------------------------------------------- */

    function markCorrect(card) {
      foundCards.add(card);
      card.classList.remove("is-wrong");
      card.classList.add("is-correct", "is-dealt");
      card.setAttribute("aria-pressed", "true");
      card.disabled = true;
      // Focus would keep a ring on a card that is finished with, and on a
      // keyboard run it would sit there for the rest of the level.
      card.blur();
      anim.cardConfetti(card);
    }

    function markWrong(card) {
      card.classList.remove("is-wrong");
      void card.offsetWidth;
      card.classList.add("is-wrong");
    }

    function setSelected(card, selected) {
      card.classList.toggle("is-selected", selected);
      card.setAttribute("aria-pressed", selected ? "true" : "false");
    }

    /* Dropping a wrong pair is a cut, not a dissolve. Letting the red fade out
       on the card's own transitions runs it back through the blue of the
       selected state on the way to plain white, which reads as the card being
       picked all over again - so the marks come off with transitions switched
       off for the one frame it takes, and `is-dealt` stops the card replaying
       its entrance the moment the shake stops owning `animation`. */
    function clearMarks(marked) {
      marked.forEach((card) => {
        card.classList.add("is-clearing", "is-dealt");
        // is-selected is already off by now; removing it here as well means no
        // route back to the board can leave a card looking chosen.
        card.classList.remove("is-wrong", "is-selected");
        card.setAttribute("aria-pressed", "false");
        // The blue focus ring is the selected colour too, and a card handed
        // back should not be wearing it.
        card.blur();
      });

      // One reflow with the transitions off, so the new values are simply the
      // values rather than the far end of an animation.
      void host.offsetWidth;
      marked.forEach((card) => card.classList.remove("is-clearing"));
    }

    /* Two cards are up, so they are judged - together, and only against each
       other. A pair is a pair when both cards belong to the same group, which
       is to say when they share a bottom number; a card that is half of some
       other pair is worth no more here than a distractor, because a board with
       two answers on it must not reward taking one card from each.

       Anything that is not a pair is wrong as a whole: both cards go red and
       shake, so neither gives away that it was half of an answer, and then
       both are handed back unmarked. */
    function revealSelection() {
      const picks = [...pendingCards];
      const groups = picks.map((card) => cardData.get(card.dataset.cardId).pair);
      const isPair = Boolean(groups[0]) && groups.every((group) => group === groups[0]);

      pendingCards.clear();
      revealing = true;
      cards.forEach((card) => {
        card.disabled = true;
      });
      picks.forEach((card) => setSelected(card, false));

      if (isPair) {
        foundPairs.add(groups[0]);
        picks.forEach(markCorrect);
        audio.correct(0.85);
        revealing = false;

        if (foundPairs.size >= pairTarget) {
          completeLevel();
          return;
        }

        // A pair down and a pair to go: the two cards just found stay where
        // they are, and everything else on the board comes straight back.
        setFeedback("success", pairFoundMessage(picks));
        setCardsLocked(cardsLocked);
        return;
      }

      picks.forEach(markWrong);
      audio.wrong(0.82);
      setFeedback("error", wrongSetMessage(picks));

      anim.schedule(() => {
        clearMarks(picks);
        revealing = false;
        if (completed) return;
        setCardsLocked(cardsLocked);
      }, REVEAL_HOLD);
    }

    /* A tap is a choice, not an answer: it lights the card up and can be
       tapped off again. Only the tap that fills the pair reveals anything, and
       a fast double tap toggles a selection rather than scoring anything. */
    function toggleSelection(card) {
      if (pendingCards.has(card)) {
        pendingCards.delete(card);
        setSelected(card, false);
        audio.tone(392, 0, 0.11, "sine", 0.04);
      } else {
        pendingCards.add(card);
        setSelected(card, true);
        audio.tone(587.33, 0, 0.13, "sine", 0.05);
      }

      if (pendingCards.size >= PAIR_SIZE) revealSelection();
    }

    function handleCardSelection(event) {
      const card = event.currentTarget;
      if (cardsLocked || completed || revealing || foundCards.has(card)) return;

      narration.finish();
      toggleSelection(card);
    }

    function resetLevel() {
      anim.clearScheduled();
      feedbackTimer = 0;
      narration.reset();
      foundPairs.clear();
      foundCards.clear();
      pendingCards.clear();
      completed = false;
      revealing = false;
      host.classList.remove("is-complete", "is-next-ready");
      if (replayButton) replayButton.disabled = true;
      if (lessonNext) lessonNext.disabled = true;
      feedbackPanel.classList.remove("has-feedback", "is-success", "is-error");
      feedback.textContent = "";
      anim.clearConfetti();
      anim.clearBursts();
      audio.stopEffects();

      cards.forEach((card) => {
        card.disabled = false;
        card.classList.remove("is-correct", "is-wrong", "is-selected", "is-clearing", "is-dealt");
        card.setAttribute("aria-pressed", "false");
        card.style.animation = "none";
      });

      // One reflow with the animation switched off, so the deal-in replays
      // from the start instead of resuming halfway.
      void host.offsetWidth;
      cards.forEach((card) => card.style.removeProperty("animation"));
      cards[0].focus({ preventScroll: true });

      // Played again is played from the top, with the cards held back until
      // the prompt has had its moment. The board is already on stage this
      // time, so there is no entrance to wait for.
      setCardsLocked(true);
      narration.start();
    }

    cards.forEach((card) => card.addEventListener("click", handleCardSelection));
    setCardsLocked(true);
    if (replayButton) replayButton.addEventListener("click", resetLevel);
    if (lessonNext) {
      lessonNext.addEventListener("click", () => {
        lessonNext.disabled = true;
        api.advance();
      });
    }

    return {
      enter() {
        host.classList.add("is-ready");
        narration.startWhenVisible();
      },

      destroy() {
        narration.reset();
        anim.clearScheduled();
        anim.clearConfetti();
        anim.clearBursts();
        audio.stopEffects();
      },
    };
  }

  /* ======================================================= tank lab ======
     Section 4 is one continuous experiment rather than three disconnected
     questions. The first answer stays on its tank while that tank moves left,
     the second answer stays on the right, and the same two objects then feed
     the collecting tank. Keeping the phases in one controller makes that
     spatial story literal and gives every delayed pour one place to clean up.
     ====================================================================== */

  function createTankFlow(host, page, api) {
    const isSupportedWaterLab =
      Array.isArray(page.sources) &&
      page.sources.length === 2 &&
      page.sources[0].id === "a" &&
      page.sources[0].filled === 1 &&
      page.sources[0].total === 4 &&
      page.sources[1].id === "b" &&
      page.sources[1].filled === 2 &&
      page.sources[1].total === 4;

    if (!isSupportedWaterLab) {
      throw new Error("tankFlow models the fixed 1/4 + 2/4 water experiment.");
    }

    const lab = host.querySelector("[data-tank-lab]");
    const promptBanner = host.querySelector("[data-prompt-banner]");
    const scene = host.querySelector("[data-tank-scene]");
    const live = host.querySelector("[data-tank-live]");
    const collectorReading = host.querySelector("[data-collector-reading]");
    const replayButton = host.querySelector("[data-replay]");
    const lessonNext = host.querySelector("[data-lesson-next]");
    const progress = host.querySelector("[data-progress]");
    const progressLabel = host.querySelector("[data-progress-label]");
    const progressFill = host.querySelector("[data-progress-fill]");

    const sourceData = new Map(page.sources.map((source) => [source.id, source]));
    const units = new Map(
      [...host.querySelectorAll("[data-tank-unit]")].map((unit) => [unit.dataset.tankUnit, unit]),
    );
    const taps = new Map(
      [...host.querySelectorAll("[data-tank-tap]")].map((tap) => [tap.dataset.tankTap, tap]),
    );
    const pipes = new Map(
      [...host.querySelectorAll("[data-pipe]")].map((pipe) => [pipe.dataset.pipe, pipe]),
    );
    const entries = new Map(
      [...host.querySelectorAll("[data-tank-entry]")].map((form) => {
        const id = form.dataset.tankEntry;
        return [
          id,
          {
            form,
            top: form.querySelector('[data-fraction-part="top"]'),
            bottom: form.querySelector('[data-fraction-part="bottom"]'),
            keys: [...form.querySelectorAll(".tank-key")],
            // Which box the next number goes into, and the only piece of this
            // page's state the child cannot see written down anywhere - so it
            // is drawn on the box itself; see setActiveSlot.
            active: "top",
            // The pair last read, so the auto-check fires on an answer that
            // has changed rather than on every keystroke of the same one.
            checked: "",
          },
        ];
      }),
    );

    const total = page.sources[0].total;
    const initialLevels = new Map([
      ...page.sources.map((source) => [source.id, source.filled]),
      ["collector", 0],
    ]);
    const misses = new Map(page.sources.map((source) => [source.id, 0]));
    const PHASE_DELAY = reducedMotion ? 40 : 760;
    const WATER_LEAD = reducedMotion ? 20 : 300;
    const WATER_STEP = reducedMotion ? 50 : 720;
    const WATER_SETTLE = reducedMotion ? 30 : 430;
    let state = "identify-a";
    let destroyed = false;

    function announce(message) {
      live.textContent = "";
      window.requestAnimationFrame(() => {
        if (!destroyed) live.textContent = message;
      });
    }

    function setLabProgress(current) {
      progressLabel.textContent = `${current} of 3`;
      progressFill.style.width = `${(current / 3) * 100}%`;
      progress.setAttribute("aria-label", `Water lab step ${current} of 3`);
    }

    /* The wheels carry no caption, so what a tap is for is said in the two
       places a caption cannot be read from anyway: the tooltip a pointer finds
       and the label a screen reader announces. */
    function setTapText(id, text, ariaLabel) {
      const tap = taps.get(id);
      tap.title = text;
      tap.setAttribute("aria-label", ariaLabel);
    }

    function filledDescription(label, fill) {
      if (!fill) return `${label} is divided into ${total} equal sections and is empty.`;
      const verb = fill === 1 ? "is" : "are";
      return `${label} is divided into ${total} equal sections; ${fill} of the ${total} sections ${verb} filled.`;
    }

    function updateCollectorReading(fill) {
      if (!collectorReading) return;
      const fraction = collectorReading.querySelector(".tank-chip-fraction");
      if (fraction) {
        fraction.children[0].textContent = fill;
        fraction.children[2].textContent = total;
      }
      collectorReading.setAttribute(
        "aria-label",
        fill ? `The collecting tank is ${fill} fourths full` : "The collecting tank is empty",
      );
    }

    function setTankFill(id, fill) {
      const unit = units.get(id);
      if (!unit) return;
      unit.dataset.fill = String(fill);
      unit.classList.toggle("is-empty", fill === 0);
      unit.querySelectorAll("[data-water-band]").forEach((band) => {
        const number = Number(band.dataset.waterBand);
        band.classList.toggle("is-filled", number <= fill);
      });

      const description = unit.querySelector(`[data-tank-description="${id}"]`);
      if (description) {
        const label = id === "collector" ? "The collecting tank" : sourceData.get(id).label;
        description.textContent = filledDescription(label, fill);
      }
      if (id === "collector") updateCollectorReading(fill);
    }

    /* A solved tank keeps its answer beside it - the fraction chip is the only
       label a tank ever wears, and it is only worn once it has been earned. */
    function showAnswerChip(id, visible) {
      const chip = host.querySelector(`[data-answer-chip="${id}"]`);
      if (!chip) return;
      chip.classList.toggle("is-visible", visible);
      chip.setAttribute("aria-hidden", visible ? "false" : "true");
    }

    /* A locked entry is inert all the way through: the two boxes and every key
       of its pad. A tank that has been answered, or has not been reached yet,
       cannot be typed in, pressed in or dragged into. */
    function lockEntry(entry, locked) {
      entry.top.disabled = locked;
      entry.bottom.disabled = locked;
      entry.keys.forEach((key) => {
        key.disabled = locked;
      });
      if (locked) endDrag();
    }

    /* ------------------------------------------------------ the number pad --
       Three ways in, one destination. A number can be dragged out of the pad
       and dropped on either box, pressed to drop into whichever box is waiting,
       or typed with a real keyboard - and all three land in writeDigit, so all
       three are read the same way.

       Which box is waiting is `entry.active`, and it is shown on the box rather
       than only remembered: the waiting box carries the blue ring, so a child
       who presses 4 knows before pressing it where the 4 is going to go.
       ---------------------------------------------------------------------- */

    const AUTO_CHECK_DELAY = reducedMotion ? 60 : 420;
    const DRAG_THRESHOLD = 7;
    let autoCheckTimer = 0;
    let drag = null;

    function slotOf(entry, part) {
      return part === "bottom" ? entry.bottom : entry.top;
    }

    function slotBoxOf(entry, part) {
      return slotOf(entry, part).closest(".tank-slot");
    }

    function otherPart(part) {
      return part === "top" ? "bottom" : "top";
    }

    function setActiveSlot(entry, part) {
      entry.active = part;
      ["top", "bottom"].forEach((name) => {
        slotBoxOf(entry, name).classList.toggle("is-active", name === part);
      });
    }

    /* Both boxes hold a digit, so the answer is read - no button, and no
       keystroke to say "done". The short wait is there so the second figure of
       a two-figure denominator is not marked wrong before it has been written,
       and so a dropped number is seen to land before the verdict lands on it;
       every fresh change restarts it. */
    function queueAutoCheck(id) {
      window.clearTimeout(autoCheckTimer);
      if (state !== `identify-${id}`) return;
      const entry = entries.get(id);
      const top = entry.top.value.trim();
      const bottom = entry.bottom.value.trim();
      if (!top || !bottom) return;
      if (`${top}/${bottom}` === entry.checked) return;
      autoCheckTimer = window.setTimeout(() => {
        if (!destroyed) readAnswer(id);
      }, AUTO_CHECK_DELAY);
    }

    function writeDigit(entry, id, part, digit) {
      const input = slotOf(entry, part);
      if (input.disabled) return;
      input.value = digit;
      entry.form.classList.remove("is-wrong");

      const box = slotBoxOf(entry, part);
      box.classList.remove("is-filling");
      void box.offsetWidth;
      box.classList.add("is-filling");

      // The next number goes to the empty box if there is one, and otherwise
      // stays where this one went, so a second press corrects it in place.
      setActiveSlot(entry, slotOf(entry, otherPart(part)).value ? part : otherPart(part));
      queueAutoCheck(id);
    }

    function pressKey(id, digit) {
      const entry = entries.get(id);
      if (entry.top.disabled) return;
      writeDigit(entry, id, entry.active, digit);
    }

    function eraseDigit(id) {
      const entry = entries.get(id);
      if (entry.top.disabled) return;
      window.clearTimeout(autoCheckTimer);
      // Erase the box that is waiting, and if that one is already empty, the
      // other - so the eraser is never a key that does nothing.
      const part = slotOf(entry, entry.active).value ? entry.active : otherPart(entry.active);
      slotOf(entry, part).value = "";
      entry.form.classList.remove("is-wrong");
      setActiveSlot(entry, part);
    }

    /* ------------------------------------------------------ picking one up --
       Pointer events rather than HTML5 drag and drop, because this game is
       played on a tablet as much as with a mouse and native drag never fires
       for a finger. What is carried is a copy of the tile appended to <body>,
       the way a slice in flight is - so it is not clipped by the pad it came
       out of - while the tile left behind dims in its place.

       A press that never travelled is not a drag, it is a press: under the
       threshold, pointerup writes into the waiting box instead.
       ---------------------------------------------------------------------- */

    function moveGhost(x, y) {
      if (!drag) return;
      drag.ghost.style.transform =
        `translate(${x - drag.width / 2}px, ${y - drag.height / 2}px) rotate(-4deg) scale(1.12)`;
    }

    function highlightTarget(entry, part) {
      ["top", "bottom"].forEach((name) => {
        slotBoxOf(entry, name).classList.toggle("is-target", name === part);
      });
    }

    // The carried tile has no pointer events of its own, so what is under the
    // finger is the board rather than the thing being dragged over it.
    function slotUnderPoint(entry, x, y) {
      const found = document.elementFromPoint(x, y);
      const box = found && found.closest ? found.closest(".tank-slot") : null;
      if (!box || !entry.form.contains(box)) return "";
      return box.dataset.slot;
    }

    function beginDrag(id, key, event) {
      if (drag || key.disabled || event.button > 0) return;
      const digit = key.dataset.keyDigit;
      if (!digit) return;

      const rect = key.getBoundingClientRect();
      const ghost = document.createElement("div");
      ghost.className = "tank-key-ghost";
      ghost.textContent = digit;
      ghost.style.width = `${rect.width}px`;
      ghost.style.height = `${rect.height}px`;
      // Sized and coloured off the tile it left, digit and all, so what is in
      // the air is that tile rather than a stand-in for it.
      const face = window.getComputedStyle(key);
      ghost.style.fontSize = face.fontSize;
      ghost.style.setProperty("--key-tint", face.getPropertyValue("--key-tint").trim());
      ghost.style.setProperty("--key-bar", face.getPropertyValue("--key-bar").trim());
      document.body.append(ghost);

      drag = {
        id,
        entry: entries.get(id),
        key,
        digit,
        ghost,
        pointerId: event.pointerId,
        width: rect.width,
        height: rect.height,
        startX: event.clientX,
        startY: event.clientY,
        moved: false,
      };
      moveGhost(event.clientX, event.clientY);
      key.classList.add("is-lifted");
      // Capture, so the numbers keep following a finger that has already left
      // the tile it started on.
      if (key.setPointerCapture) key.setPointerCapture(event.pointerId);
    }

    function moveDrag(event) {
      if (!drag || event.pointerId !== drag.pointerId) return;
      const travelled = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
      if (!drag.moved && travelled < DRAG_THRESHOLD) return;
      if (!drag.moved) {
        drag.moved = true;
        drag.ghost.classList.add("is-carried");
      }
      moveGhost(event.clientX, event.clientY);
      highlightTarget(drag.entry, slotUnderPoint(drag.entry, event.clientX, event.clientY));
    }

    /* The end of a carry: on pointerup, on pointercancel, and whenever an
       entry is locked out from under a drag that is still in the air. Only a
       pointerup writes anything - a cancelled carry puts the number back. */
    function endDrag(event) {
      if (!drag) return;
      if (event && event.pointerId !== undefined && event.pointerId !== drag.pointerId) return;

      const { id, entry, key, digit, ghost, moved, pointerId } = drag;
      drag = null;
      ghost.remove();
      key.classList.remove("is-lifted");
      if (key.hasPointerCapture && key.hasPointerCapture(pointerId)) {
        key.releasePointerCapture(pointerId);
      }
      highlightTarget(entry, "");

      if (!event || event.type !== "pointerup") return;
      if (!moved) {
        pressKey(id, digit);
        return;
      }
      const part = slotUnderPoint(entry, event.clientX, event.clientY);
      if (part) writeDigit(entry, id, part, digit);
    }

    function focusLater(element, delay = PHASE_DELAY) {
      anim.schedule(() => {
        if (!destroyed && element && !element.disabled) element.focus({ preventScroll: true });
      }, delay);
    }

    function validationMessage(id, topText, bottomText) {
      const expected = sourceData.get(id);
      const validTop = /^\d+$/.test(topText);
      const validBottom = /^\d+$/.test(bottomText);
      const top = validTop ? Number(topText) : NaN;
      const bottom = validBottom ? Number(bottomText) : NaN;

      if (!validTop || !validBottom || bottom === 0) {
        return {
          correct: false,
          focus: !validTop ? "top" : "bottom",
          message: "Write the filled parts above the line and all equal parts below it.",
        };
      }
      if (top === expected.filled && bottom === expected.total) return { correct: true };

      // Equivalent fractions are mathematically right, but this experiment
      // needs fourths so the two like fractions can be combined band by band.
      if (top * expected.total === expected.filled * bottom) {
        return {
          correct: false,
          focus: "bottom",
          message: `That is equal, but write it in fourths so the tanks can be combined.`,
        };
      }
      if (bottom !== expected.total) {
        return {
          correct: false,
          focus: "bottom",
          message: `Count all the equal sections. There are ${expected.total}.`,
        };
      }
      return {
        correct: false,
        focus: "top",
        message: "Count the blue sections.",
      };
    }

    function showMistake(id, entry, verdict) {
      misses.set(id, misses.get(id) + 1);
      entry.form.classList.remove("is-wrong");
      void entry.form.offsetWidth;
      entry.form.classList.add("is-wrong");
      audio.wrong(0.65);
      announce(verdict.message);

      if (misses.get(id) >= 2) {
        const unit = units.get(id);
        unit.classList.remove("is-counting");
        void unit.offsetWidth;
        unit.classList.add("is-counting");
        anim.schedule(() => unit.classList.remove("is-counting"), reducedMotion ? 30 : 1600);
      }

      /* There is no button to press again, so the box the mistake is in is
         emptied and left waiting: the next number - dropped, pressed or typed
         - goes straight into it, and the answer is read again the moment both
         boxes are full. */
      const part = verdict.focus === "bottom" ? "bottom" : "top";
      const target = slotOf(entry, part);
      target.value = "";
      setActiveSlot(entry, part);
      target.focus({ preventScroll: true });
    }

    function moveToTankB() {
      if (destroyed) return;
      state = "identify-b";
      lab.dataset.stage = "tank-b";
      setLabProgress(2);
      lockEntry(entries.get("b"), false);
      announce("Tank A is one fourth full. Now find the fraction in Tank B.");
      focusLater(entries.get("b").top);
    }

    function prepareCombine() {
      if (destroyed) return;
      state = "await-a";
      lab.dataset.stage = "combine";
      setLabProgress(3);
      taps.get("a").disabled = false;
      taps.get("b").disabled = true;
      setTapText("a", "Open the left tap", "Open the left tank's tap");
      setTapText("b", "Locked", "The right tap is locked until the left tank is empty");
      announce("Both fractions are ready. Open the left tap for Tank A first.");
      focusLater(taps.get("a"));
    }

    function acceptFraction(id, entry) {
      const source = sourceData.get(id);
      state = `solved-${id}`;
      lockEntry(entry, true);
      entry.form.classList.remove("is-wrong");
      entry.form.classList.add("is-correct");
      showAnswerChip(id, true);
      units.get(id).classList.add("is-solved");
      audio.correct(0.74);
      announce(`${source.label} is ${source.filled} fourth${source.filled === 1 ? "" : "s"} full.`);

      anim.schedule(id === "a" ? moveToTankB : prepareCombine, PHASE_DELAY);
    }

    /* The answer is read, not submitted. Every route in - a dropped tile, a
       pressed key, a typed digit, the Enter key on a real keyboard - ends here
       once both boxes hold a digit, and the pair is remembered so the same
       answer is never marked twice over. */
    function readAnswer(id) {
      if (state !== `identify-${id}`) return;
      const entry = entries.get(id);
      const top = entry.top.value.trim();
      const bottom = entry.bottom.value.trim();
      if (!top || !bottom) return;
      entry.checked = `${top}/${bottom}`;

      // Answered, so the voice stops mid-sentence and the banner folds - the
      // child is past the question, as in every other section.
      narration.finish();
      const verdict = validationMessage(id, top, bottom);
      if (!verdict.correct) {
        showMistake(id, entry, verdict);
        return;
      }
      acceptFraction(id, entry);
    }

    function finishLeftPour() {
      if (destroyed || state !== "pouring-a") return;
      audio.stopWater();
      pipes.get("a").classList.remove("is-flowing");
      pipes.get("a").classList.add("is-used");
      state = "await-b";
      taps.get("b").disabled = false;
      setTapText("a", "The left tank is empty", "The left tank's tap is open and the tank is empty");
      setTapText("b", "Open the right tap", "Open the right tank's tap");
      announce("Tank A is empty. The collecting tank is one fourth full. Now open the right tap for Tank B.");
      taps.get("b").focus({ preventScroll: true });
    }

    function pourLeft() {
      if (state !== "await-a") return;
      state = "pouring-a";
      taps.get("a").disabled = true;
      taps.get("a").classList.add("is-open");
      setTapText("a", "Pouring...", "The left tank is pouring into the collecting tank");
      pipes.get("a").classList.add("is-flowing");
      lab.classList.add("is-pouring");
      audio.startWater(0.42);

      anim.schedule(() => {
        if (destroyed || state !== "pouring-a") return;
        setTankFill("a", 0);
        setTankFill("collector", 1);
      }, WATER_LEAD);
      anim.schedule(finishLeftPour, WATER_LEAD + WATER_STEP + WATER_SETTLE);
    }

    function completeExperiment() {
      if (destroyed || state !== "pouring-b") return;
      state = "complete";
      audio.stopWater();
      pipes.get("b").classList.remove("is-flowing");
      pipes.get("b").classList.add("is-used");
      lab.classList.remove("is-pouring");
      setTapText("b", "The right tank is empty", "The right tank's tap is open and the tank is empty");
      lab.dataset.stage = "complete";
      host.classList.add("is-complete", "is-next-ready");
      if (replayButton) replayButton.disabled = false;
      if (lessonNext) lessonNext.disabled = false;
      announce("Great! One fourth plus two fourths equals three fourths.");
      audio.correct(0.82);
      anim.schedule(() => {
        if (destroyed) return;
        audio.celebrate(0.38);
        anim.confetti();
        const wayOn = replayButton || lessonNext;
        if (wayOn) wayOn.focus({ preventScroll: true });
      }, reducedMotion ? 30 : 420);
    }

    function pourRight() {
      if (state !== "await-b") return;
      state = "pouring-b";
      taps.get("b").disabled = true;
      taps.get("b").classList.add("is-open");
      setTapText("b", "Pouring...", "The right tank is pouring into the collecting tank");
      pipes.get("b").classList.add("is-flowing");
      lab.classList.add("is-pouring");
      audio.startWater(0.42);

      // Tank B's two equal bands arrive as two visible beats: 1/4 + 1/4,
      // then one more 1/4. The total therefore grows 1, 2, 3 rather than
      // jumping from the first source straight to the answer.
      anim.schedule(() => {
        if (destroyed || state !== "pouring-b") return;
        setTankFill("b", 1);
        setTankFill("collector", 2);
      }, WATER_LEAD);
      anim.schedule(() => {
        if (destroyed || state !== "pouring-b") return;
        setTankFill("b", 0);
        setTankFill("collector", 3);
      }, WATER_LEAD + WATER_STEP);
      anim.schedule(completeExperiment, WATER_LEAD + WATER_STEP * 2 + WATER_SETTLE);
    }

    function resetExperiment() {
      anim.clearScheduled();
      anim.clearConfetti();
      anim.clearBursts();
      audio.stopEffects();
      audio.stopWater();
      state = "identify-a";
      misses.forEach((unused, id) => misses.set(id, 0));
      lab.dataset.stage = "tank-a";
      setLabProgress(1);
      lab.classList.remove("is-pouring");
      host.classList.remove("is-complete", "is-next-ready");

      initialLevels.forEach((fill, id) => setTankFill(id, fill));
      window.clearTimeout(autoCheckTimer);
      endDrag();
      page.sources.forEach((source) => {
        const entry = entries.get(source.id);
        entry.form.reset();
        entry.form.classList.remove("is-correct", "is-wrong");
        entry.checked = "";
        setActiveSlot(entry, "top");
        lockEntry(entry, source.id !== "a");
        showAnswerChip(source.id, false);
        units.get(source.id).classList.remove("is-solved", "is-counting");
      });

      taps.forEach((tap) => {
        tap.disabled = true;
        tap.classList.remove("is-open");
      });
      setTapText("a", "Open the left tap", "Open the left tank's tap");
      setTapText("b", "Open the right tap", "Open the right tank's tap");
      pipes.forEach((pipe) => pipe.classList.remove("is-flowing", "is-used"));
      if (replayButton) replayButton.disabled = true;
      if (lessonNext) lessonNext.disabled = true;
      host.classList.add("is-listening");
      narration.start();
      announce("The water lab has restarted. Find the fraction in Tank A.");
    }

    /* The first step is spoken, so the banner and the clip are one unit here
       exactly as they are in sections 1 to 3: the sentence arrives when the
       voice starts, fills its bar in step with it, and folds away on "ended" -
       and the board is held back, dimmed and untouchable, until it has. */
    const narration = createNarration({
      banner: promptBanner,
      panel: scene,
      onReleased: () => {
        host.classList.remove("is-listening");
        if (state === "identify-a") focusLater(entries.get("a").top, reducedMotion ? 30 : 220);
      },
    });

    entries.forEach((entry, id) => {
      // Nothing submits this form any more - there is no button in it to do so,
      // and a form of two text boxes is not implicitly submitted by Enter
      // either. Kept all the same, so a browser that does submit it is answered
      // rather than reloading the game.
      entry.form.addEventListener("submit", (event) => {
        event.preventDefault();
        window.clearTimeout(autoCheckTimer);
        readAnswer(id);
      });

      ["top", "bottom"].forEach((part) => {
        const input = slotOf(entry, part);
        // Tapping a box aims the pad at it, so a number pressed next goes
        // where the child has just pointed.
        input.addEventListener("focus", () => setActiveSlot(entry, part));
        input.addEventListener("pointerdown", () => setActiveSlot(entry, part));
        input.addEventListener("input", () => {
          input.value = input.value.replace(/[^0-9]/g, "");
          entry.form.classList.remove("is-wrong");
          queueAutoCheck(id);
        });
        // Enter is a child saying "read it now", so the wait is cut short and
        // the answer is read on the spot.
        input.addEventListener("keydown", (event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          window.clearTimeout(autoCheckTimer);
          readAnswer(id);
        });
      });

      entry.keys.forEach((key) => {
        const digit = key.dataset.keyDigit;
        if (!digit) {
          key.addEventListener("click", () => eraseDigit(id));
          return;
        }
        key.addEventListener("pointerdown", (event) => beginDrag(id, key, event));
        key.addEventListener("pointermove", moveDrag);
        key.addEventListener("pointerup", endDrag);
        key.addEventListener("pointercancel", endDrag);
        // A pointer press is answered by endDrag, so the click it also fires
        // is ignored; a keyboard press fires nothing else, and detail 0 is how
        // that one is told apart.
        key.addEventListener("click", (event) => {
          if (!event.detail) pressKey(id, digit);
        });
        key.addEventListener("dragstart", (event) => event.preventDefault());
      });

      setActiveSlot(entry, "top");
    });

    taps.get("a").addEventListener("click", pourLeft);
    taps.get("b").addEventListener("click", pourRight);
    if (replayButton) replayButton.addEventListener("click", resetExperiment);
    if (lessonNext) {
      lessonNext.addEventListener("click", () => {
        lessonNext.disabled = true;
        api.advance();
      });
    }

    // Everything except the first entry starts inert even before its CSS
    // phase hides it, so tabbing cannot reach a future step.
    lockEntry(entries.get("a"), false);
    lockEntry(entries.get("b"), true);
    setLabProgress(1);
    if (replayButton) replayButton.disabled = true;
    if (lessonNext) lessonNext.disabled = true;

    return {
      enter() {
        host.classList.add("is-ready", "is-listening");
        announce("What fraction of Tank A is filled?");
        // Waits on the scene fading in: a voice talking over a board that is
        // not there yet is the one thing this is meant to avoid.
        narration.startWhenVisible();
      },

      destroy() {
        destroyed = true;
        window.clearTimeout(autoCheckTimer);
        endDrag();
        narration.reset();
        anim.clearScheduled();
        anim.clearConfetti();
        anim.clearBursts();
        audio.stopWater();
        audio.stopEffects();
      },
    };
  }

  const CONTROLLERS = {
    sliceQuiz: createSliceQuiz,
    pictureQuiz: createPictureQuiz,
    pairQuiz: createPairQuiz,
    tankFlow: createTankFlow,
  };

  /* ======================================================= the router =====
     Pages run in the order pages.js lists them. Two levels of the same type
     in the same section swap their contents in place, because that is the
     choreography those levels were designed around; anything else is a screen
     change, and the whole page is replaced.
     ====================================================================== */

  // The index of the first level of the section after `from`, or -1 when the
  // current section is the last one.
  function nextSectionStart(from) {
    const { sectionId } = PAGES[from];
    return PAGES.findIndex((page, index) => index > from && page.sectionId !== sectionId);
  }

  const api = {
    advance() {
      const next = PAGES[pageIndex + 1];
      if (!next) {
        finishGame();
        return;
      }

      const current = PAGES[pageIndex];
      pageIndex += 1;

      // The last of the three is the footer: which button stands in it follows
      // from whether a page comes after this one, and it is built with the
      // screen. Where that answer changes, the screen changes with it rather
      // than the level swapping in place under a button that is now wrong.
      const sameKind =
        next.type === current.type &&
        next.sectionId === current.sectionId &&
        next.isLastPage === current.isLastPage;
      if (sameKind && controller && controller.update) {
        controller.update(next);
        return;
      }

      changeScreen(next);
    },

    /* The skip button. A section is left behind whole, so this never takes the
       in-place update path: changeScreen destroys the level on its way out,
       which is what stops a half-spoken prompt or a pending celebration
       following the child into the next section. */
    skipSection() {
      const target = nextSectionStart(pageIndex);
      if (target === -1) return;
      pageIndex = target;
      changeScreen(PAGES[target]);
    },
  };

  // Page types are camelCase in the data and kebab-case in the stylesheet.
  const kebab = (value) => value.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

  /* Whether this screen's footer offers the way past the section. pages.js
     mounts the button on every page and leaves it hidden, because only the
     router knows what follows the page it is mounting. The strip keeps its
     depth either way - the footer row is a token, not its contents - so
     hiding it moves nothing. */
  function showSkip(host, visible) {
    const button = host.querySelector("[data-skip]");
    if (!button) return;
    button.hidden = !visible;
    if (visible) button.disabled = false;
  }

  function buildScreen(page) {
    const element = document.createElement("section");
    element.className = `screen screen--${kebab(page.type)}`;
    element.dataset.screen = kebab(page.type);
    element.dataset.pageId = page.id;
    element.setAttribute("aria-label", `${page.sectionTitle}, level ${page.levelNumber}`);
    element.innerHTML = MARKUP[page.type](page);
    return element;
  }

  async function changeScreen(page) {
    const leaving = screen;
    const leavingController = controller;

    controller = null;
    screen = null;

    await anim.unmountScreen(leaving);
    if (leavingController) leavingController.destroy();

    await mountPage(page, { animate: true });
  }

  async function mountPage(page, { animate }) {
    audio.setPromptSource(page.prompt && page.prompt.audio);
    shell.dataset.screen = kebab(page.type);

    screen = buildScreen(page);

    // Skip stands in the page's own footer, so it is a new button on every
    // screen - which is also what hands it back after the skip that disabled
    // the last one. Hidden on the last section, where there is nothing left to
    // skip, and until the game has started, where there is nothing to skip
    // from yet.
    showSkip(screen, gameStarted && nextSectionStart(page.pageIndex) !== -1);

    controller = CONTROLLERS[page.type](screen, page, api);

    if (animate) {
      await anim.mountScreen(screenRoot, screen);
      controller.enter();
    } else {
      // The first page is built behind the start screen, so it waits there
      // rather than arriving with a transition of its own.
      screenRoot.append(screen);
    }
  }

  function finishGame() {
    // Nothing follows the last page yet. Leaving it up is the honest end: the
    // child keeps the finished model rather than being dropped somewhere new.
    document.body.classList.add("is-finished");
    if (screen) showSkip(screen, false);
  }

  /* ==================================================== start screen ======
     The first page is built straight away but stays behind the start screen,
     which earns its place twice over. It gives the font and the voice clip
     somewhere to load out of sight, and the tap that dismisses it is a real
     user gesture - which is what browsers require before any audio may play.
     Without it the first level's narration is refused and the game has to wait
     for an unrelated tap to catch up.
     ====================================================================== */

  function revealStartButton() {
    if (startScreen.classList.contains("is-loaded")) return;
    startScreen.classList.add("is-loaded");
    startButton.disabled = false;
    startButton.focus({ preventScroll: true });
  }

  function startGame() {
    if (gameStarted || startButton.disabled) return;
    gameStarted = true;
    // The first page was built behind the start screen, with nothing yet to
    // skip from; now there is.
    showSkip(screen, nextSectionStart(pageIndex) !== -1);

    // Same gesture, every audio path: this opens the WebAudio context used by
    // the counting sounds and starts the theme, while the browser is still
    // treating the tap as user intent.
    audio.prime();

    startScreen.classList.add("is-dismissed");
    window.setTimeout(() => startScreen.remove(), reducedMotion ? 30 : 700);

    // The board's own entrance has already played out behind the start screen,
    // so it is replayed here to land with the rest of the game. Guarded: a skip
    // inside the delay leaves this holding a controller that has already been
    // torn down, and the screen it is arriving on will play its own entrance.
    window.setTimeout(() => {
      if (controller) controller.enter();
    }, anim.REVEAL_DELAY);
  }

  mountPage(PAGES[pageIndex], { animate: false });

  Promise.all([
    // A slow network must never leave a child watching the dots forever.
    Promise.race([
      Promise.all([
        audio.waitForPrompt(),
        document.fonts ? document.fonts.ready.catch(() => {}) : Promise.resolve(),
      ]),
      anim.waitFor(6000),
    ]),
    // ...and a warm cache must not flash the dots past too fast to read.
    anim.waitFor(reducedMotion ? 0 : 650),
  ]).then(revealStartButton);

  // Delegated, because the button it listens for is rebuilt with every screen.
  screenRoot.addEventListener("click", (event) => {
    const button = event.target.closest("[data-skip]");
    if (!button) return;
    // One skip per transition; the next screen arrives with a button of its
    // own, so there is nothing to hand back here.
    button.disabled = true;
    api.skipSection();
  });

  startButton.addEventListener("click", startGame);
  // Anywhere on the screen works, which is what "Tap to begin" promises.
  startScreen.addEventListener("click", startGame);

  document.addEventListener("keydown", (event) => {
    if (gameStarted || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    startGame();
  });
})();
