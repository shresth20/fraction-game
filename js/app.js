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

  const { PAGES, MARKUP, numberWord, fractionWords } = pages;
  const reducedMotion = anim.reducedMotion;

  const shell = document.querySelector("[data-shell]");
  const screenRoot = document.querySelector("[data-screen-root]");
  const startScreen = document.querySelector("[data-start-screen]");
  const startButton = document.querySelector("[data-start-button]");
  // Fixed to the corner of the viewport and mounted once, so it is the same
  // button - in the same place - on every screen. See index.html.
  const skipButton = document.querySelector("[data-skip]");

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

  /* ================================================ the sentence, spoken ====
     The instruction arrives a word at a time, in step with the voice reading
     it. Which word is showing is taken from the clip's own `currentTime` on
     every frame rather than from a stagger of CSS delays: a delay guesses, and
     a guess drifts the moment the clip starts late, stalls, or is cut short by
     an early answer. Reading the clip means the words can only ever be where
     the voice is.

     The words are cut here rather than in the markup because section 2's
     sentence has a fraction set into it - splitting the string would take that
     apart. Only text is split; an element child is wrapped whole and takes its
     turn as one word.

     .prompt-word is styled in style.css section 6 and starts at opacity 0, so
     without this the sentence has no words to show and the panel stays blank.
     ====================================================================== */

  function createPromptWords(banner) {
    const title = banner ? banner.querySelector(".prompt-title") : null;
    let words = [];

    function split() {
      if (!title) return;
      // A reset that did not rewrite the sentence keeps the spans it already
      // has - only a genuinely new sentence is cut up again.
      if (title.dataset.wordsFor === title.textContent) {
        words = [...title.querySelectorAll(".prompt-word")];
        return;
      }

      const sentence = title.textContent;

      /* Walks a node's children, cutting text into words and leaving elements
         alone - except that an element which is only a wrapper around text is
         walked into rather than swallowed whole. Section 2's sentence is inside
         a `.prompt-sentence` span, so without that it would come out as a
         single "word" and the whole line would appear at once.

         The fraction set into that sentence is the one element that must stay
         in one piece: it is a numerator over a rule over a denominator, and
         taking it apart would take the fraction apart. */
      function cut(parent) {
        const pieces = [];

        [...parent.childNodes].forEach((node) => {
          if (node.nodeType === Node.TEXT_NODE) {
            // Keeping the separators means the spacing of the sentence survives
            // being taken apart and put back together.
            node.textContent.split(/(\s+)/).forEach((chunk) => {
              if (!chunk) return;
              if (!chunk.trim()) {
                pieces.push(document.createTextNode(chunk));
                return;
              }
              const word = document.createElement("span");
              word.className = "prompt-word";
              word.textContent = chunk;
              pieces.push(word);
            });
            return;
          }

          if (node.nodeType !== Node.ELEMENT_NODE) return;

          if (node.classList.contains("target-fraction")) {
            const held = document.createElement("span");
            held.className = "prompt-word";
            held.append(node);
            pieces.push(held);
            return;
          }

          cut(node);
          pieces.push(node);
        });

        parent.replaceChildren(...pieces);
      }

      cut(title);
      title.dataset.wordsFor = sentence;
      words = [...title.querySelectorAll(".prompt-word")];
    }

    function showTo(ratio) {
      const shown = Math.round(Math.min(1, Math.max(0, ratio)) * words.length);
      words.forEach((word, index) => {
        word.classList.toggle("is-shown", index < shown);
      });
    }

    function showAll() {
      words.forEach((word) => word.classList.add("is-shown"));
    }

    function hideAll() {
      words.forEach((word) => word.classList.remove("is-shown"));
    }

    return { split, showTo, showAll, hideAll };
  }

  function createNarration({ banner, panel, onReleased }) {
    const clip = audio.prompt;
    const promptWords = createPromptWords(banner);
    let token = 0;
    let frame = 0;
    let wordsFallback = 0;
    let released = false;

    // Cut the sentence up now rather than waiting for the voice: the panel is
    // hidden until it is spoken anyway, and a sentence that has not been split
    // yet is a sentence with no words to reveal.
    promptWords.split();

    /* The words follow the clip - so if no clip ever plays, nothing would ever
       reveal them and the instruction would sit there blank. This is the floor
       under that: whatever happens to the audio, the sentence is readable. */
    function armWordsFallback() {
      window.clearTimeout(wordsFallback);
      wordsFallback = window.setTimeout(() => {
        if (!frame) promptWords.showAll();
      }, 1200);
    }

    function setSpeechProgress(value) {
      if (banner) banner.style.setProperty("--speech", value.toFixed(4));
      promptWords.showTo(value);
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
      // The panel is on screen now, so the sentence has to appear whether or
      // not a voice ever turns up to read it word by word.
      armWordsFallback();
      audio.duckTheme(true);
    }

    function release() {
      if (released) return;
      released = true;
      onReleased();
    }

    function hide() {
      if (banner.classList.contains("is-spoken")) return;

      // Whatever the voice got through, the sentence is whole by the time it
      // is folded away - an answer given early must never leave half of it.
      stopTracking();
      window.clearTimeout(wordsFallback);
      promptWords.showAll();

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
      window.clearTimeout(wordsFallback);
      audio.stopPrompt();
      // Re-split first: a verdict may have put a different sentence in the
      // panel, so the words being hidden are the ones standing there now.
      promptWords.split();
      promptWords.hideAll();
      if (banner) banner.style.setProperty("--speech", "0");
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

  /* The instruction panel asks the question and only ever asks it. It is not
     reopened to announce a verdict: the board already says how it went - the
     card turns green or red, a right answer brings the confetti, and a wrong
     one opens the counting lesson - and a panel that unfolds again to repeat
     it in words puts a second thing on screen saying what the first one is
     already showing. What a verdict still owes is an announcement for a screen
     reader, and that is what the `.feedback` paragraph is for. */

  /* BOARD.png grows into the picnic scene, followed by the watermelon. Once
     both have landed, the board can glide into its column and hand attention
     to the instruction panel and answer cards. */
  const BOARD_REVEALED_MS = 900;

  function createSliceQuiz(host, initialPage, api) {
    let page = initialPage;
    let layout = pages.melonLayout(page);

    const dropBoard = host.querySelector(".drop-board");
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
      // Announced, not shown: the board is where a right answer is seen.
      feedback.textContent = `Amazing! ${colored} out of ${pieces} slices are colored.`;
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
      /* The level is built behind the start screen, so the board's bloom is
         replayed only when the child actually enters. It appears in the centre,
         the watermelon grows onto it, and then `is-ready` glides the complete
         board into its column while the instruction and answers arrive.

         `is-dropping` is what makes the card visible at all - `.picture-card`
         sits at opacity 0 until it goes on (style.css section 7), which is why
         a reveal that never sets it leaves the board and the melon unpainted. */
      enter() {
        host.classList.add("is-dropping");
        anim.replayAnimation(dropBoard);
        anim.replayAnimation(watermelon);

        anim.schedule(() => {
          host.classList.add("is-ready");
          narration.startWhenVisible();
        }, reducedMotion ? 0 : BOARD_REVEALED_MS);
      },

      /* A new level of the same section: the board stays, its contents change.
         Only once the answered row is gone is the level torn down. */
      update(nextPage) {
        page = nextPage;
        clearAnswerState();
        narration.reset();
        // The wooden board stays planted. Only the old watermelon softens away;
        // the rebuilt fruit then blooms back in, followed by the new answers.
        // Taking `is-ready` off instead would send the whole board back to its
        // intro size and position between two levels of the same section.
        host.classList.add("is-refreshing");

        anim.schedule(() => {
          rebuild();
          host.classList.remove("is-refreshing");
          anim.replayAnimation(watermelon);
          // Removing the exit state hands opacity straight to the incoming
          // cards' deal animation, so there is no fully-visible flash.
          host.classList.remove("is-answers-leaving");
          narration.startWhenVisible();
        }, reducedMotion ? 20 : 340);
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
     selection to build up and nothing to confirm: a right picture throws a
     burst of confetti of its own, settles to a dimmed green, and is done.

     A wrong picture goes red, shakes, and is then answered by a pop-up: the
     picture again, the pieces it is made of, and the fraction it actually shows -
     which is not the one the level asked for. It is the last screen of section
     1's counting lesson without the counting, because four pictures a level
     counted out one piece at a time is a wait, not a lesson. Nothing is on a
     timer; the child reads it and closes it. Then that picture is taken off the
     board for good and the rest of it is handed back.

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

    // The pop-up a wrong picture is answered with. Built empty by
    // pages.js - see pictureLessonMarkup - and filled in from whichever
    // picture was tapped.
    const lesson = host.querySelector("[data-picture-lesson]");
    const lessonTitle = host.querySelector("[data-lesson-title]");
    const lessonArt = host.querySelector("[data-lesson-art]");
    const numeratorTray = host.querySelector("[data-numerator-tray]");
    const denominatorTray = host.querySelector("[data-denominator-tray]");
    const lessonCard = host.querySelector("[data-lesson-card]");
    const lessonCardTop = host.querySelector("[data-lesson-card-top]");
    const lessonCardBottom = host.querySelector("[data-lesson-card-bottom]");
    const lessonDone = host.querySelector("[data-lesson-done]");

    const cardData = new Map(page.cards.map((card) => [card.id, card]));
    const correctTarget = page.cards.filter((card) => card.correct).length;
    // The correct pictures found so far. Its size against correctTarget is the
    // level's done-or-not, and it is the only progress the level keeps: wrong
    // taps are not counted, because they cost nothing.
    const foundCards = new Set();
    // The wrong pictures that have been explained. A picture is only ever
    // explained once - it leaves the board after - so this is also every card
    // that must stay out of play when the board is handed back.
    const retiredCards = new Set();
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
    // Which picture the pop-up is about, and the token that keeps a pop-up that
    // has been left behind - the level torn down, the board played again - from
    // opening over the board that replaced it.
    let explainedCard = null;
    let lessonRunId = 0;

    /* ------------------------------------------- holding the pictures back --
       The same bargain the slice quiz makes: while the sentence is being read
       the pictures step back - dimmer, a little smaller, not clickable - so
       the voice and the banner have the child to themselves. Locking is both
       visual (a class the stylesheet animates) and real (`disabled`), so a
       focused card cannot be answered from the keyboard either.
       ------------------------------------------------------------------- */

    let cardsLocked = false;

    /* Whether each card can be answered right now, and most of the answer is
       nothing to do with the lock: a found picture and an explained one are out
       of play for good, an answered level is over, and while the pop-up is up
       the board is not the thing being read. So unlocking hands back the cards
       that are still in play, and only those. */
    function refreshCardLocks() {
      cards.forEach((card) => {
        card.disabled =
          cardsLocked || completed || Boolean(explainedCard) || foundCards.has(card) || retiredCards.has(card);
      });
    }

    function setCardsLocked(locked) {
      cardsLocked = locked;
      host.classList.toggle("is-listening", locked);
      refreshCardLocks();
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
       Red and a shake, held long enough to be read, and then the answer card.
       The card keeps its red until it leaves: it is the picture being answered,
       so it is still wearing the verdict it earned when the pop-up puts that
       same picture up in front of the child.
       ------------------------------------------------------------------- */

    // How long the red is left alone before the pop-up opens over it. The shake
    // runs half a second and the mistake needs a beat to register, so nothing
    // else happens until the child has seen what they picked.
    const MISTAKE_HOLD = reducedMotion ? 320 : 900;
    // What the panel's entrance takes, and so how long before the way out of it
    // is handed over. Short enough that it is never a wait.
    const PANEL_OPENING = reducedMotion ? 60 : 340;

    function markWrong(card) {
      // Off and on across a reflow, so the shake plays from its first frame on
      // a card the board has been handed back with - Play again drops the red
      // without dropping the level.
      card.classList.remove("is-wrong");
      void card.offsetWidth;
      card.classList.add("is-wrong");
    }

    /* ---------------------------------------------------- the answer card --
       Not a lesson: the finished model, in one look. The picture that was
       tapped, the pieces it is made of - the ones that count above, all of them
       numbered below - and the fraction that adds up to.

       Section 1 counts a wrong answer out piece by piece, and there it is
       right: one melon, one wrong option, once. Here there are four pictures
       and up to two wrong ones a level, so counting each of them out in turn is
       a long wait for a child who has already watched it done. So nothing is
       animated apart from the panel arriving - the pieces are simply there -
       and the child reads it and closes it.
       ------------------------------------------------------------------- */

    function buildLesson(data, pieces) {
      lessonTitle.textContent = `The ${data.name.toLowerCase()} has ${numberWord(pieces.total)} equal pieces`;
      lessonArt.innerHTML = pages.pictureArt(data.id);

      numeratorTray.style.setProperty("--count", pieces.filled);
      denominatorTray.style.setProperty("--count", pieces.total);
      numeratorTray.innerHTML = pages.pieceTrayMarkup(pieces.shape, pieces.filled, false, pieces.tint);
      denominatorTray.innerHTML = pages.pieceTrayMarkup(pieces.shape, pieces.total, true, pieces.tint);
      numeratorTray.setAttribute("aria-label", `${numberWord(pieces.filled)} pieces shown`);
      denominatorTray.setAttribute("aria-label", `${numberWord(pieces.total)} pieces altogether`);

      lessonCardTop.textContent = pieces.filled;
      lessonCardBottom.textContent = pieces.total;
      lessonCard.setAttribute("aria-label", pages.fractionWords(pieces.filled, pieces.total));
    }

    function explainWrongCard(card, data) {
      const runId = ++lessonRunId;

      explainedCard = card;
      refreshCardLocks();
      buildLesson(data, pages.lessonPieces(data));

      anim.schedule(() => {
        if (runId !== lessonRunId) return;
        lesson.setAttribute("aria-hidden", "false");
        host.classList.add("is-explaining");
        audio.tone(659.25, 0, 0.3, "sine", 0.06);
      }, MISTAKE_HOLD);

      // The way out is handed over once the panel has finished arriving, and
      // not before: a button that is already under the finger as the panel
      // lands is a panel that can be shut before it has been read.
      anim.schedule(() => {
        if (runId !== lessonRunId) return;
        lessonDone.disabled = false;
        lessonDone.focus({ preventScroll: true });
      }, MISTAKE_HOLD + PANEL_OPENING);
    }

    /* The child has read it, so the picture it was about is done with: it
       leaves the board, keeping its grid cell so nothing the child is still
       looking for moves, and the rest of the board is handed back. */
    function closeLesson() {
      lessonRunId += 1;

      const explained = explainedCard;
      explainedCard = null;
      if (explained) retireCard(explained);

      lessonDone.disabled = true;
      host.classList.remove("is-explaining");
      resetLesson();
      refreshCardLocks();

      const waiting = cards.find((card) => !card.disabled);
      if (waiting) waiting.focus({ preventScroll: true });
    }

    // Back to the empty frame pages.js built. The panel is not shown while
    // `is-explaining` is off, so there is nothing to wait for.
    function resetLesson() {
      lesson.setAttribute("aria-hidden", "true");
      lessonArt.innerHTML = "";
      numeratorTray.innerHTML = "";
      denominatorTray.innerHTML = "";
    }

    /* Explained, and so out of play for good. It keeps its red on the way out -
       it leaves wearing the verdict it earned - and it keeps its cell, because
       a board that closes up around a gap moves the pictures the child is
       still looking for. */
    function retireCard(card) {
      retiredCards.add(card);
      card.classList.add("is-retired");
      card.disabled = true;
      card.blur();
    }

    /* ------------------------------------------------------- a right pick --
       The card keeps its green borders and steps back to a third of its
       opacity - answered, still readable, plainly out of play - and throws its
       own burst of confetti from where it sits.
       ------------------------------------------------------------------- */

    function markCorrect(card) {
      foundCards.add(card);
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
      if (cardsLocked || completed || explainedCard || foundCards.has(card) || retiredCards.has(card)) return;

      narration.finish();

      const data = cardData.get(card.dataset.cardId);

      if (!data || !data.correct) {
        markWrong(card);
        audio.wrong(0.82);
        if (data) setFeedback("error", wrongCardMessage(data));
        // A card with no record behind it cannot be explained, so it is simply
        // left red - but that is a board built wrong, not a wrong answer.
        if (data) explainWrongCard(card, data);
        return;
      }

      markCorrect(card);
      if (foundCards.size >= correctTarget) completeLevel();
    }

    function resetLevel() {
      anim.clearScheduled();
      feedbackTimer = 0;
      narration.reset();
      // Any pop-up still opening belongs to the board being put away.
      lessonRunId += 1;
      explainedCard = null;
      resetLesson();
      lessonDone.disabled = true;
      foundCards.clear();
      retiredCards.clear();
      completed = false;
      host.classList.remove("is-complete", "is-next-ready", "is-explaining");
      if (replayButton) replayButton.disabled = true;
      if (lessonNext) lessonNext.disabled = true;
      feedbackPanel.classList.remove("has-feedback", "is-success", "is-error");
      feedback.textContent = "";
      anim.clearConfetti();
      anim.clearBursts();
      audio.stopEffects();

      cards.forEach((card) => {
        card.disabled = false;
        card.classList.remove("is-correct", "is-wrong", "is-retired", "is-dealt");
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
    lessonDone.addEventListener("click", closeLesson);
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
        // A pop-up part way through opening is abandoned rather than finished:
        // the runId it was started with will never be current again, so every
        // step of it that is still queued stops at its own guard.
        lessonRunId += 1;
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
     Section 4 is one continuous experiment rather than four disconnected
     questions. The first answer stays on its tank while that tank moves left,
     the second answer stays on the right, and the same two objects then feed
     the collecting tank. Keeping the phases in one controller makes that
     spatial story literal and gives every delayed pour one place to clean up.

     The last of the four steps is the point of the whole lab, and it is asked
     rather than announced: the water arrives in the collecting tank and the
     tank wears no reading of it. What fraction has been collected is a
     question, put in the same shape as the two before it - the tank on the
     left, two boxes and a pad on the right - and the reading appears only once
     it has been answered. The sum itself is then written out on the screen
     after this one; see createTankEquation.
     ====================================================================== */

  function createTankFlow(host, page, api) {
    /* What the lab can run, and it is not a fixed pair of fractions but a
       shape: two named source tanks, cut the same way, holding water between
       them that one tank can take. Like fractions are the whole condition -
       the pour is counted in bands, and bands of different sizes cannot be
       counted together - and a level that overflows the collecting tank is a
       level whose last question has no answer. Either is a mistake in
       pages.js, so it stops here rather than being drawn wrong. */
    const isSupportedWaterLab =
      Array.isArray(page.sources) &&
      page.sources.length === 2 &&
      page.sources[0].id === "a" &&
      page.sources[1].id === "b" &&
      page.sources.every((source) => Number.isInteger(source.filled) && source.filled >= 1) &&
      page.sources[0].total === page.sources[1].total &&
      page.sources[0].filled + page.sources[1].filled <= page.sources[0].total;

    if (!isSupportedWaterLab) {
      throw new Error("tankFlow needs two like fractions that fit one tank.");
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
    /* The one number pad on the board. It is not inside any entry - there are
       three entries and one pad - so it is looked up here, beside the scene it
       floats over, and aimed at whichever question is open. */
    const keypad = host.querySelector("[data-keypad]");
    const keypadGrip = keypad.querySelector("[data-keypad-grip]");
    const keypadKeys = [...keypad.querySelectorAll(".tank-key")];

    const units = new Map(
      [...host.querySelectorAll("[data-tank-unit]")].map((unit) => [unit.dataset.tankUnit, unit]),
    );
    const taps = new Map(
      [...host.querySelectorAll("[data-tank-tap]")].map((tap) => [tap.dataset.tankTap, tap]),
    );
    const pipes = new Map(
      [...host.querySelectorAll("[data-pipe]")].map((pipe) => [pipe.dataset.pipe, pipe]),
    );
    /* The jars themselves, because in the combining step the jar IS the
       control: the child taps the jar that is glowing and it is carried over
       the collector, tipped up, and set back down empty. */
    const stations = new Map(
      [...host.querySelectorAll("[data-tank-station]")].map((s) => [s.dataset.tankStation, s]),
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
            // Which box the next number goes into, and the only piece of this
            // page's state the child cannot see written down anywhere - so it
            // is drawn on the box itself; see setActiveSlot.
            active: "top",
          },
        ];
      }),
    );

    const total = page.sources[0].total;
    // What the two sources add up to, and so what stands in the collecting
    // tank at the end. Both the last question and the pace of the pour are
    // written from it.
    const collected = page.sources.reduce((sum, source) => sum + source.filled, 0);

    /* Every tank that has a fraction to be written for it, and what the right
       answer for that tank is. The two sources are the level's own record; the
       collecting tank is what they add up to, and it is in this map for one
       reason - the last step asks about it in exactly the same way as the two
       steps before it, so it has to be answerable in exactly the same way. */
    const targets = new Map([
      ...page.sources.map((source) => [source.id, source]),
      ["collector", { id: "collector", label: "The collecting jar", filled: collected, total }],
    ]);

    const initialLevels = new Map([
      ...page.sources.map((source) => [source.id, source.filled]),
      ["collector", 0],
    ]);
    const misses = new Map([...targets.keys()].map((id) => [id, 0]));
    const LAB_STEPS = 5;
    const PHASE_DELAY = reducedMotion ? 40 : 760;
    const WATER_LEAD = reducedMotion ? 20 : 300;
    /* A band at a time, whatever the tanks are cut into - so the water is
       always seen arriving in the countable parts the child just read, rather
       than jumping to the answer.

       That means the pour is as long as the water is deep, and eleven bands
       poured at the pace three bands were poured at is a long wait for nothing
       new. So the beat is the same total run divided by the bands that have to
       go: three bands keep the 720ms the lab was built around, and a finer
       level pours quicker rather than longer. The floor is the point at which
       a band stops reading as a band arriving. */
    const WATER_STEP = reducedMotion ? 50 : Math.max(240, Math.round(2160 / collected));
    const WATER_SETTLE = reducedMotion ? 30 : 430;
    /* Carrying the jar over the collector and setting it back down again. Both
       match the station's own left/top transition in style.css section 10, so
       the beat the juice starts on is the beat the jar arrives on and the beat
       the next jar lights up on is the beat this one lands. */
    const JAR_CARRY = reducedMotion ? 30 : 640;
    const JAR_RETURN = reducedMotion ? 30 : 640;
    let state = "identify-a";
    let destroyed = false;

    function announce(message) {
      live.textContent = "";
      window.requestAnimationFrame(() => {
        if (!destroyed) live.textContent = message;
      });
    }

    /* The lab runs over two screens - the four steps here, and the sum written
       out on the screen after them - so the bar counts all five and does not
       fill up before the section is over. */
    function setLabProgress(current) {
      progressLabel.textContent = `${current} of ${LAB_STEPS}`;
      progressFill.style.width = `${(current / LAB_STEPS) * 100}%`;
      progress.setAttribute("aria-label", `Juice jar activity step ${current} of ${LAB_STEPS}`);
    }

    /* Which jar is asking to be tapped. A jar that is waiting glows and
       breathes - see .tank-station.is-inviting in style.css section 10 - and
       for as long as it is waiting it is a real control: focusable, labelled,
       and answering Enter and Space like the button it is standing in for. */
    function setPourInvite(id) {
      stations.forEach((station, key) => {
        const inviting = key === id;
        station.classList.toggle("is-inviting", inviting);
        if (inviting) {
          station.setAttribute("role", "button");
          station.setAttribute("tabindex", "0");
          station.setAttribute(
            "aria-label",
            `Pour ${key === "a" ? "Jar A" : "Jar B"} into the collecting jar`,
          );
        } else {
          station.removeAttribute("role");
          station.removeAttribute("tabindex");
          station.removeAttribute("aria-label");
        }
      });
    }

    function pourFromStation(id) {
      if (id === "a") pourLeft();
      else if (id === "b") pourRight();
    }

    ["a", "b"].forEach((id) => {
      const station = stations.get(id);
      if (!station) return;
      station.addEventListener("click", () => {
        if (station.classList.contains("is-inviting")) pourFromStation(id);
      });
      station.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        if (!station.classList.contains("is-inviting")) return;
        event.preventDefault();
        pourFromStation(id);
      });
    });

    function filledDescription(label, fill) {
      if (!fill) return `${label} is divided into ${total} equal sections and is empty.`;
      const verb = fill === 1 ? "is" : "are";
      return `${label} is divided into ${total} equal sections; ${fill} of the ${total} sections ${verb} filled with juice.`;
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
        fill ? `The collecting jar is ${fractionWords(fill, total)} full of juice` : "The collecting jar is empty",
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
        // The surface belongs to the top of the water, so it moves with it -
        // see the waterline rule in style.css section 10.
        band.classList.toggle("is-top", number === fill);
      });

      const description = unit.querySelector(`[data-tank-description="${id}"]`);
      if (description) {
        description.textContent = filledDescription(targets.get(id).label, fill);
      }
      // Deliberately not the collecting tank's reading. That fraction is the
      // question the last step of the lab asks, so nothing writes it until it
      // has been answered - see showCollectorReading.
    }

    /* A solved tank keeps its answer beside it - the fraction chip is the only
       label a tank ever wears, and it is only worn once it has been earned. */
    function showAnswerChip(id, visible) {
      const chip = host.querySelector(`[data-answer-chip="${id}"]`);
      if (!chip) return;
      chip.classList.toggle("is-visible", visible);
      chip.setAttribute("aria-hidden", visible ? "false" : "true");
    }

    /* The collecting tank's reading, and it is earned the same way. The figures
       are written into it at the moment it is revealed rather than as the water
       arrives, so the answer is nowhere in the page - not even behind a
       visibility rule - until the child has given it. */
    function showCollectorReading(visible) {
      if (!collectorReading) return;
      if (visible) updateCollectorReading(collected);
      collectorReading.classList.toggle("is-visible", visible);
      collectorReading.setAttribute("aria-hidden", visible ? "false" : "true");
    }

    /* A locked entry is inert: both of its boxes go dead, and a tank that has
       been answered or has not been reached yet cannot be typed in or pressed
       into. The pad follows from that rather than being locked alongside it -
       it belongs to whichever entry is open, so unlocking one is what turns it
       on and locking the last one is what puts it away. */
    function lockEntry(entry, locked) {
      entry.top.disabled = locked;
      entry.bottom.disabled = locked;
      syncKeypad();
    }

    /* ------------------------------------------------------ the number pad --
       One pad, three questions, and it writes into whichever one is open.
       Which box the digit goes into is `entry.active`, and it is shown on the
       box rather than only remembered: the waiting box carries the blue ring,
       so a child who presses 4 knows before pressing it where the 4 is going.

       Nothing is read until it is entered. A digit lands in a box, the box can
       be corrected as often as the child likes, and the fraction is only
       submitted by the pad's Enter key - or by the Enter key of a real
       keyboard, which is the same thing said another way. So a denominator of
       two or three figures is never marked wrong halfway through being
       written: its digits gather in the box until Enter is pressed.
       ---------------------------------------------------------------------- */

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

    /* The question the pad is pointed at, which is simply the one entry that is
       not locked. There is never more than one - the stage rules only ever show
       one set of boxes - so the pad needs no state of its own to know it. */
    function openEntryId() {
      for (const [id, entry] of entries) {
        if (!entry.top.disabled) return id;
      }
      return "";
    }

    /* The pad is on when there is a question open and away when there is not,
       and that is the whole of its visibility: it arrives with the first set of
       boxes and goes when the last fraction has been entered. */
    function syncKeypad() {
      const open = openEntryId();
      keypadKeys.forEach((key) => {
        key.disabled = !open;
      });
      keypadGrip.disabled = !open;
      keypad.classList.toggle("is-idle", !open);
      if (!open) endPadDrag();
      else if (!padPlaced) restKeypad();
    }

    /* How many figures one box holds. A number of more than one figure has to
       be writable - a tank cut into twelve is a twelve on the bottom - so a
       digit joins what is already in the box rather than taking its place.
       Three is the ceiling: it is more than any fraction on this board asks
       for, and a box has to stop somewhere. */
    const MAX_DIGITS = 3;

    /* Every write to a box goes through here, so what the box is carrying is
       always known to the stylesheet: the figures are set smaller as they
       multiply, and three of them still fit inside the same box. */
    function setSlotValue(input, value) {
      input.value = value;
      input.dataset.len = String(value.length);
    }

    function writeDigit(entry, id, part, digit) {
      const input = slotOf(entry, part);
      if (input.disabled) return;
      const box = slotBoxOf(entry, part);

      /* A full box refuses the press rather than pushing its first figure out
         to make room - a number disappearing unasked is worse than a key that
         does nothing - and says so with the same shake the rest of the page
         uses for "not that one". */
      if (input.value.length >= MAX_DIGITS) {
        box.classList.remove("is-full");
        void box.offsetWidth;
        box.classList.add("is-full");
        return;
      }

      // A lone nought is a number on its own but never the front of a longer
      // one, so the next figure replaces it instead of standing behind it.
      setSlotValue(input, input.value === "0" ? digit : input.value + digit);
      entry.form.classList.remove("is-wrong", "is-incomplete");
      box.classList.remove("is-full");

      box.classList.remove("is-filling");
      void box.offsetWidth;
      box.classList.add("is-filling");

      /* The box being written stays the box being written, so 1 then 2 is a
         twelve rather than one over two. It hands on by itself only when it is
         full and the other box is still empty; otherwise the child crosses
         between the boxes by pressing one, or with Enter - see enterAnswer. */
      if (input.value.length >= MAX_DIGITS && !slotOf(entry, otherPart(part)).value) {
        setActiveSlot(entry, otherPart(part));
      }
    }

    function pressKey(digit) {
      const id = openEntryId();
      if (!id) return;
      const entry = entries.get(id);
      writeDigit(entry, id, entry.active, digit);
    }

    function eraseDigit() {
      const id = openEntryId();
      if (!id) return;
      const entry = entries.get(id);
      // Erase in the box that is waiting, and if that one is already empty, in
      // the other - so the eraser is never a key that does nothing. One figure
      // goes at a time, because that is how they were written.
      const part = slotOf(entry, entry.active).value ? entry.active : otherPart(entry.active);
      const input = slotOf(entry, part);
      setSlotValue(input, input.value.slice(0, -1));
      slotBoxOf(entry, part).classList.remove("is-full");
      entry.form.classList.remove("is-wrong", "is-incomplete");
      setActiveSlot(entry, part);
    }

    /* The Enter key, and the only way a fraction is submitted. It is also how
       a number is finished: a box holds as many figures as are pressed into it,
       so Enter on one written box and one empty one moves to the empty one
       instead of reading the fraction. A half-written fraction is not a mistake
       to be marked either - it is not an answer yet - so nothing is scored, the
       boxes keep their own colour, and the miss count is untouched. */
    function enterAnswer() {
      const id = openEntryId();
      if (!id) return;
      const entry = entries.get(id);
      const top = entry.top.value.trim();
      const bottom = entry.bottom.value.trim();
      if (!top || !bottom) {
        const part = top ? "bottom" : "top";
        /* One box written and the other still empty is not half a mistake - it
           is a child who has finished a number - so Enter carries them to the
           empty box and says what goes in it. That is how a number of two or
           three figures is left: the pad no longer moves on by itself after the
           first press, so Enter is the key that says "this one is finished". */
        if (top || bottom) {
          setActiveSlot(entry, part);
          slotOf(entry, part).focus({ preventScroll: true });
          announce(
            part === "bottom"
              ? "Now write the number under the line."
              : "Now write the number above the line.",
          );
          return;
        }
        entry.form.classList.remove("is-incomplete");
        void entry.form.offsetWidth;
        entry.form.classList.add("is-incomplete");
        setActiveSlot(entry, part);
        announce("Write a number in both boxes, then press Enter.");
        return;
      }
      readAnswer(id);
    }

    /* ------------------------------------------------ moving the pad about --
       The pad is the one thing on this board that is dragged, and it is dragged
       as a whole: held by the grip along its top - or by any bare part of the
       pad that is not a key - and set down wherever it is let go, anywhere on
       the screen. The digits are not carried any more; they are pressed.

       It is positioned `fixed` and moved by `transform`, so where it is put is
       a place on the screen rather than a place in the board, and it does not
       travel when the tanks move from one stage to the next. Pointer events
       rather than HTML5 drag and drop, because this game is played on a tablet
       as much as with a mouse and native drag never fires for a finger.
       ---------------------------------------------------------------------- */

    // How far the pad may be pushed off the edge, which is not at all: a pad
    // half off the screen is a pad that cannot be picked up again.
    const PAD_EDGE = 8;
    // One press of an arrow key, for moving the pad without a pointer.
    const PAD_NUDGE = 18;
    // Whether the pad has a place on the screen at all, and whether that place
    // is one the child chose. An untouched pad is re-parked when the screen
    // changes shape; a pad that has been put somewhere stays put.
    let padPlaced = false;
    let padMoved = false;
    let padPos = { x: 0, y: 0 };
    let padDrag = null;

    function clampPad(x, y) {
      const rect = keypad.getBoundingClientRect();
      const maxX = Math.max(PAD_EDGE, window.innerWidth - rect.width - PAD_EDGE);
      const maxY = Math.max(PAD_EDGE, window.innerHeight - rect.height - PAD_EDGE);
      return {
        x: Math.min(Math.max(x, PAD_EDGE), maxX),
        y: Math.min(Math.max(y, PAD_EDGE), maxY),
      };
    }

    function movePad(x, y) {
      padPos = clampPad(x, y);
      keypad.style.transform = `translate(${padPos.x}px, ${padPos.y}px)`;
    }

    /* Where the pad stands before anyone has moved it: off the right-hand edge
       of the screen, level with the middle of it - beside the board rather than
       on top of it, so it covers neither the jars on the left nor the two boxes
       the pad itself writes into. It used to be parked inside the board's own
       right edge, which was clear of the boxes only while the pad was small.
       clampPad keeps it on the screen whatever the screen is. Once the child
       has moved it, this is never called again - where they put it is where it
       stays for the rest of the lab. */
    function restKeypad() {
      const pad = keypad.getBoundingClientRect();
      if (!pad.width) return;
      padPlaced = true;
      movePad(
        window.innerWidth - pad.width - 24,
        (window.innerHeight - pad.height) / 2,
      );
    }

    function beginPadDrag(event) {
      if (padDrag || event.button > 0 || keypadGrip.disabled) return;
      const rect = keypad.getBoundingClientRect();
      padDrag = {
        pointerId: event.pointerId,
        // Held at the point it was taken hold of, so the pad does not jump
        // under the finger the moment it is picked up.
        grabX: event.clientX - rect.left,
        grabY: event.clientY - rect.top,
      };
      padPlaced = true;
      padMoved = true;
      keypad.classList.add("is-dragging");
      /* Capture, so the pad keeps following a finger that has already left it.
         Guarded, because a browser that will not give the capture must leave a
         drag that is merely less forgiving rather than no drag at all. */
      try {
        if (keypadGrip.setPointerCapture) keypadGrip.setPointerCapture(event.pointerId);
      } catch (unused) {
        /* no capture, so the pad follows only while the pointer is over it */
      }
      event.preventDefault();
    }

    function movePadDrag(event) {
      if (!padDrag || event.pointerId !== padDrag.pointerId) return;
      movePad(event.clientX - padDrag.grabX, event.clientY - padDrag.grabY);
    }

    /* The end of a carry: on pointerup, on pointercancel, and whenever the pad
       is put away from under a drag that is still in the air. */
    function endPadDrag(event) {
      if (!padDrag) return;
      if (event && event.pointerId !== undefined && event.pointerId !== padDrag.pointerId) return;
      const { pointerId } = padDrag;
      padDrag = null;
      keypad.classList.remove("is-dragging");
      try {
        if (keypadGrip.hasPointerCapture && keypadGrip.hasPointerCapture(pointerId)) {
          keypadGrip.releasePointerCapture(pointerId);
        }
      } catch (unused) {
        /* the capture has already gone, which is the state this wanted */
      }
    }

    // The same move without a pointer: the grip takes the arrow keys, so a pad
    // in the way can be shifted by a child who is not using a finger or mouse.
    const PAD_ARROWS = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };

    function nudgePad(event) {
      const step = PAD_ARROWS[event.key];
      if (!step) return;
      event.preventDefault();
      const far = event.shiftKey ? 3 : 1;
      padPlaced = true;
      padMoved = true;
      movePad(padPos.x + step[0] * PAD_NUDGE * far, padPos.y + step[1] * PAD_NUDGE * far);
    }

    // The screen has changed shape under the pad, so it is brought back inside
    // it - kept where it was put, only no longer hanging off an edge.
    function repositionPad() {
      if (padMoved && padPlaced) {
        movePad(padPos.x, padPos.y);
        return;
      }
      restKeypad();
    }

    function focusLater(element, delay = PHASE_DELAY) {
      anim.schedule(() => {
        if (!destroyed && element && !element.disabled) element.focus({ preventScroll: true });
      }, delay);
    }

    function validationMessage(id, topText, bottomText) {
      const expected = targets.get(id);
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
      // needs the tank's own parts so the two like fractions can be combined
      // band by band.
      if (top * expected.total === expected.filled * bottom) {
        const parts = fractionWords(2, expected.total);
        return {
          correct: false,
          focus: "bottom",
          message: id === "collector"
            ? `That is equal, but write it in ${parts}, the way the two jars above it are written.`
            : `That is equal, but write it in ${parts} so the jars can be combined.`,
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
        message: "Count the sections filled with orange juice.",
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

      /* The box the mistake is in is emptied and left waiting, so the next
         number - pressed or typed - goes straight into it and the fraction can
         be entered again without anything else being cleared first. */
      const part = verdict.focus === "bottom" ? "bottom" : "top";
      const target = slotOf(entry, part);
      setSlotValue(target, "");
      slotBoxOf(entry, part).classList.remove("is-full");
      setActiveSlot(entry, part);
      target.focus({ preventScroll: true });
    }

    function moveToTankB() {
      if (destroyed) return;
      state = "identify-b";
      lab.dataset.stage = "tank-b";
      setLabProgress(2);
      lockEntry(entries.get("b"), false);
      announce(`Jar A is ${fractionWords(page.sources[0].filled, total)} full of juice. Now find the fraction in Jar B.`);
      focusLater(entries.get("b").top);
    }

    function prepareCombine() {
      if (destroyed) return;
      state = "await-a";
      lab.dataset.stage = "combine";
      setLabProgress(3);
      // The taps are what the jars used to be poured with. The jar is the
      // control now, so they are locked and the stylesheet keeps them and
      // their pipework off this stage.
      taps.get("a").disabled = true;
      taps.get("b").disabled = true;
      setPourInvite("a");
      announce("Both fractions are ready. Tap Jar A to pour it into the collecting jar.");
      focusLater(stations.get("a"));
    }

    /* What follows a fraction being accepted, by the tank it was about: the
       first hands on to the second, the second to the pour, and the collecting
       tank - which is not in here - ends the lab. */
    const AFTER_ANSWER = { a: () => moveToTankB(), b: () => prepareCombine() };

    function acceptFraction(id, entry) {
      const target = targets.get(id);
      state = `solved-${id}`;
      lockEntry(entry, true);
      entry.form.classList.remove("is-wrong");
      entry.form.classList.add("is-correct");
      if (id === "collector") showCollectorReading(true);
      else showAnswerChip(id, true);
      units.get(id).classList.add("is-solved");
      audio.correct(0.74);
      announce(`${target.label} is ${fractionWords(target.filled, total)} full.`);

      anim.schedule(AFTER_ANSWER[id] || completeExperiment, PHASE_DELAY);
    }

    /* The answer is submitted, not overheard. Every route in - the pad's Enter
       key, the Enter key of a real keyboard, the form being submitted by a
       browser that insists on it - ends here, and nothing else does: a fraction
       is read when the child says it is finished and at no other moment. */
    function readAnswer(id) {
      if (state !== `identify-${id}`) return;
      const entry = entries.get(id);
      const top = entry.top.value.trim();
      const bottom = entry.bottom.value.trim();
      if (!top || !bottom) return;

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
      state = "await-b";
      // Jar A goes back to its own place, empty; only once it has landed does
      // Jar B start asking to be tapped, so there is one thing to do at a time.
      stations.get("a").classList.remove("is-pouring-out");
      lab.classList.remove("is-pouring");
      anim.schedule(() => {
        if (destroyed || state !== "await-b") return;
        setPourInvite("b");
        announce(
          `Jar A is empty. The collecting jar is ${fractionWords(page.sources[0].filled, total)} full of juice. Now tap Jar B to pour it in.`,
        );
        stations.get("b").focus({ preventScroll: true });
      }, JAR_RETURN);
    }

    /* One tank emptying into another, a band at a time. The two pours are the
       same movement over different water, so they are the same function: the
       source gives up a band and the collecting tank takes one, as many times
       as the source has bands to give. The total therefore grows 1, 2, 3 -
       counted in the very parts the child has just read - rather than jumping
       from a source to the answer.

       `standing` is what is already in the collecting tank when the pour
       starts, so the second pour carries on counting from where the first one
       left off instead of starting again at one. */
    /* One jar emptying into another, a band at a time. The two pours are the
       same movement over different juice, so they are the same function: the
       jar is lifted over the collector and tipped, the source gives up a band
       and the collecting jar takes one, as many times as the source has bands
       to give. The total therefore grows 1, 2, 3 - counted in the very parts
       the child has just read - rather than jumping from a source to the
       answer.

       `standing` is what is already in the collecting jar when the pour starts,
       so the second pour carries on counting from where the first one left off
       instead of starting again at one.

       Nothing pours until the jar has finished travelling: JAR_CARRY is the
       station's own left/top transition, so the first band leaves the jar on
       the frame it arrives over the collector and tips up. */
    function pour(id, standing, after) {
      const source = targets.get(id);
      const station = stations.get(id);
      state = `pouring-${id}`;
      setPourInvite(null);
      station.classList.add("is-pouring-out");
      lab.classList.add("is-pouring");

      anim.schedule(() => {
        if (destroyed || state !== `pouring-${id}`) return;
        audio.startWater(0.42);
      }, JAR_CARRY);

      for (let band = 1; band <= source.filled; band += 1) {
        anim.schedule(() => {
          if (destroyed || state !== `pouring-${id}`) return;
          setTankFill(id, source.filled - band);
          setTankFill("collector", standing + band);
        }, JAR_CARRY + WATER_LEAD + WATER_STEP * (band - 1));
      }

      // A band's worth of dwell on the last of them before the pour is called
      // finished, so the juice is seen standing where it landed.
      anim.schedule(after, JAR_CARRY + WATER_LEAD + WATER_STEP * source.filled + WATER_SETTLE);
    }

    function pourLeft() {
      if (state !== "await-a") return;
      pour("a", 0, finishLeftPour);
    }

    /* Both tanks are empty and the water has arrived - and that is where the
       pouring stops and the last question starts. Nothing is announced here:
       the plumbing folds away, the collecting tank comes forward with the two
       spent sources above it, and the same two boxes and pad the child has
       used twice already arrive beside it. What is standing in that tank is
       the question, so the tank wears no reading of it. */
    function askCollector() {
      if (destroyed || state !== "pouring-b") return;
      state = "identify-collector";
      audio.stopWater();
      stations.get("b").classList.remove("is-pouring-out");
      setPourInvite(null);
      lab.classList.remove("is-pouring");
      lab.dataset.stage = "collect";
      setLabProgress(4);
      lockEntry(entries.get("collector"), false);
      announce(
        "Both jars have poured into the collecting jar. What fraction of the collecting jar is filled with juice?",
      );
      focusLater(entries.get("collector").top);
    }

    /* The collecting tank has been read, so the experiment is over: the water
       stands where it stands, the fraction the child wrote is beside it - and
       the same sum written out in figures follows straight on. There is no
       confetti and no button to press here: the reading is allowed to stand
       for a beat, and then the next step arrives on its own. */
    function completeExperiment() {
      if (destroyed) return;
      state = "complete";
      lab.dataset.stage = "complete";
      host.classList.add("is-complete");
      if (replayButton) replayButton.disabled = false;
      announce(
        `Great! ${fractionWords(page.sources[0].filled, total)} plus ${fractionWords(page.sources[1].filled, total)} equals ${fractionWords(collected, total)}.`,
      );
      anim.schedule(() => {
        if (destroyed) return;
        api.advance();
      }, reducedMotion ? 200 : 900);
    }

    function pourRight() {
      if (state !== "await-b") return;
      pour("b", page.sources[0].filled, askCollector);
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
      endPadDrag();
      // All three questions, the collecting tank's included, back to unasked.
      entries.forEach((entry, id) => {
        entry.form.reset();
        entry.form.classList.remove("is-correct", "is-wrong", "is-incomplete");
        setActiveSlot(entry, "top");
        lockEntry(entry, id !== "a");
        showAnswerChip(id, false);
        units.get(id).classList.remove("is-solved", "is-counting");
      });
      showCollectorReading(false);

      taps.forEach((tap) => {
        tap.disabled = true;
        tap.classList.remove("is-open");
      });
      // Both jars back on their own spots, neither glowing and neither tipped.
      setPourInvite(null);
      stations.forEach((station) => station.classList.remove("is-pouring-out"));
      pipes.forEach((pipe) => pipe.classList.remove("is-flowing", "is-used"));
      if (replayButton) replayButton.disabled = true;
      if (lessonNext) lessonNext.disabled = true;
      host.classList.add("is-listening");
      narration.start();
      announce("The juice jar activity has restarted. Find the fraction in Jar A.");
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
      // The form has no submit button of its own, and a form of two text boxes
      // is not implicitly submitted by Enter either. Kept all the same, so a
      // browser that does submit it is answered rather than reloading the game.
      entry.form.addEventListener("submit", (event) => {
        event.preventDefault();
        readAnswer(id);
      });

      ["top", "bottom"].forEach((part) => {
        const input = slotOf(entry, part);
        // Tapping a box aims the pad at it, so a number pressed next goes
        // where the child has just pointed.
        input.addEventListener("focus", () => setActiveSlot(entry, part));
        input.addEventListener("pointerdown", () => setActiveSlot(entry, part));
        // A real keyboard writes into the same box under the same rules: digits
        // only, and no more of them than the pad itself would let in.
        setSlotValue(input, input.value.replace(/[^0-9]/g, "").slice(0, MAX_DIGITS));
        input.addEventListener("input", () => {
          setSlotValue(input, input.value.replace(/[^0-9]/g, "").slice(0, MAX_DIGITS));
          entry.form.classList.remove("is-wrong", "is-incomplete");
        });
        // A real keyboard's Enter is the pad's Enter key by another name, so it
        // goes through the same gate - half-written fractions included.
        input.addEventListener("keydown", (event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          enterAnswer();
        });
      });

      setActiveSlot(entry, "top");
    });

    /* The pad, wired once because there is one of it. A key is pressed and
       nothing more - no carry, no drop target - so `click` is the whole of it,
       and a finger, a mouse and the space bar all arrive the same way. */
    keypadKeys.forEach((key) => {
      key.addEventListener("dragstart", (event) => event.preventDefault());
      if (key.dataset.keyEnter !== undefined) {
        key.addEventListener("click", enterAnswer);
        return;
      }
      if (key.dataset.keyErase !== undefined) {
        key.addEventListener("click", eraseDigit);
        return;
      }
      key.addEventListener("click", () => pressKey(key.dataset.keyDigit));
    });

    keypadGrip.addEventListener("pointerdown", beginPadDrag);
    keypadGrip.addEventListener("pointermove", movePadDrag);
    keypadGrip.addEventListener("pointerup", endPadDrag);
    keypadGrip.addEventListener("pointercancel", endPadDrag);
    keypadGrip.addEventListener("keydown", nudgePad);
    keypadGrip.addEventListener("dragstart", (event) => event.preventDefault());
    /* Any bare part of the pad is a grip too - the border, the gaps between the
       keys, the strip under the Enter key - so the pad can be picked up without
       aiming at the bar along its top. A key is not, which is what the guard
       is: a press on a digit writes a digit. */
    keypad.addEventListener("pointerdown", (event) => {
      if (event.target.closest(".tank-key, [data-keypad-grip]")) return;
      beginPadDrag(event);
    });
    keypad.addEventListener("pointermove", movePadDrag);
    keypad.addEventListener("pointerup", endPadDrag);
    keypad.addEventListener("pointercancel", endPadDrag);
    // The board has changed shape, so the pad is brought back inside it.
    window.addEventListener("resize", repositionPad);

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
    entries.forEach((entry, id) => lockEntry(entry, id !== "a"));
    setLabProgress(1);
    if (replayButton) replayButton.disabled = true;
    if (lessonNext) lessonNext.disabled = true;

    return {
      enter() {
        host.classList.add("is-ready", "is-listening");
        announce("What fraction of Jar A is filled with juice?");
        /* The pad cannot be given a resting place until the board has one -
           before this the lab has no size to measure - so it is parked on the
           frame after the page is on stage. */
        window.requestAnimationFrame(repositionPad);
        // Waits on the scene fading in: a voice talking over a board that is
        // not there yet is the one thing this is meant to avoid.
        narration.startWhenVisible();
      },

      destroy() {
        destroyed = true;
        endPadDrag();
        window.removeEventListener("resize", repositionPad);
        narration.reset();
        anim.clearScheduled();
        anim.clearConfetti();
        anim.clearBursts();
        audio.stopWater();
        audio.stopEffects();
      },
    };
  }

  /* ================================================ the sum, written out ==
     The screen the water lab hands the child on to, and the one thing it does
     is write the experiment down.

     Nothing here is answered. The child has already read all three tanks - two
     of them before the pour and the collecting one after it - so this screen
     has no boxes, no pad and no verdict. What it has is the sentence those
     three answers make, built one column at a time: the first tank and its
     fraction, then the plus, then the second tank and its fraction, then the
     equals, then the tank the water arrived in with the two numerators added
     over the denominator that never changed.

     Five beats, in that order, because the order is the lesson: the child sees
     a fraction go under each tank before either sign appears, so the signs land
     on a picture that already means something.

     And then a sixth, which is the answer: the `1` and the `2` in the last
     numerator slide together, the plus closes up between them, and where the
     two of them met a `3` arrives. That movement is the whole point of the
     screen - two numerators becoming one over a denominator that never changed
     - so it is given a beat of its own at the end rather than being the state
     the last column happens to arrive in.
     ====================================================================== */

  function createTankEquation(host, page, api) {
    const [left, right] = page.terms;
    const total = left.total;
    const sum = left.filled + right.filled;

    const live = host.querySelector("[data-equation-live]");
    const grid = host.querySelector("[data-equation-grid]");
    const sumBox = host.querySelector("[data-equation-sum]");
    const totalFraction = host.querySelector("[data-total-fraction]");
    const replayButton = host.querySelector("[data-replay]");
    const lessonNext = host.querySelector("[data-lesson-next]");
    const progress = host.querySelector("[data-progress]");
    const progressLabel = host.querySelector("[data-progress-label]");
    const progressFill = host.querySelector("[data-progress-fill]");

    /* One entry per column of the sentence, holding both of that column's
       cells - the tank above and the figures below - so a beat of the reveal
       is one name rather than two elements that have to be kept in step. */
    const columns = new Map();
    host.querySelectorAll("[data-reveal]").forEach((cell) => {
      const name = cell.dataset.reveal;
      if (!columns.has(name)) columns.set(name, []);
      columns.get(name).push(cell);
    });

    /* The five beats. `note` is the step's place in a rising scale, so the
       sentence is heard being built as well as seen - and `said` is the same
       step for a screen reader, which gets the sentence a phrase at a time
       rather than all at once at the end. */
    const fraction = (filled) => pages.fractionWords(filled, total);
    const STEPS = [
      { name: "a", note: 523.25, said: `${fraction(left.filled)}.` },
      { name: "plus", note: 587.33, said: "plus" },
      { name: "b", note: 659.25, said: `${fraction(right.filled)}.` },
      { name: "equals", note: 698.46, said: "equals" },
      {
        name: "total",
        note: 783.99,
        // What the column says when it arrives, which is not yet the answer:
        // the two numerators, still unadded, over the denominator they share.
        said: `equals ${numberWord(left.filled)} plus ${fraction(right.filled)}.`,
      },
    ];

    /* The first column arrives with the screen rather than a beat after it -
       a board that is empty for a second reads as a board that is broken. The
       four after it are a beat apart, which is about as long as looking at one
       takes. */
    const STEP_LEAD = reducedMotion ? 20 : 240;
    const STEP_DELAY = reducedMotion ? 60 : 880;
    /* Longer than a step, because the last column has to be read as `1+2`
       before it stops being `1+2`. */
    const MERGE_WAIT = reducedMotion ? 80 : 1250;
    // What the slide and the pop take together; the celebration waits on it.
    const MERGE_RUN = reducedMotion ? 40 : 720;
    const LAB_STEPS = 5;
    let destroyed = false;

    function announce(message) {
      live.textContent = "";
      window.requestAnimationFrame(() => {
        if (!destroyed) live.textContent = message;
      });
    }

    /* The bar carries on from the lab screen rather than starting again: the
       four steps there and this one are five steps of one experiment. */
    function setLabProgress(current) {
      progressLabel.textContent = `${current} of ${LAB_STEPS}`;
      progressFill.style.width = `${(current / LAB_STEPS) * 100}%`;
      progress.setAttribute("aria-label", `Juice jar activity step ${current} of ${LAB_STEPS}`);
    }

    /* The two numerators become the one number they add up to. Both states live
       in the same grid cell of the same box, so this changes nothing on the
       board but which of them is showing.

       The fraction around the box is one image with one name, and the name is
       swapped here with the figures - so the column reads as what it says at the
       time it is read, and the answer is not in the page a beat before it is
       shown. */
    const TERMS_LABEL = `${numberWord(left.filled)} plus ${pages.fractionWords(right.filled, total)}`;
    const MERGED_LABEL = pages.fractionWords(sum, total);

    function mergeSum(merged) {
      if (!sumBox) return;
      sumBox.classList.toggle("is-merged", merged);
      // The tank the figures are about is lit with them; which tank that is, is
      // this controller's to say - see the merge block in style.css section 11.
      if (grid) grid.classList.toggle("is-merged", merged);
      if (totalFraction) {
        totalFraction.setAttribute("aria-label", merged ? MERGED_LABEL : TERMS_LABEL);
      }
    }

    /* A column arrives. The figures under an operator are the one thing that is
       never handed to a screen reader - the sign has already been read out of
       the row above it, and reading it twice would put a second plus in the
       middle of the sentence. Those cells carry `data-mute`. */
    function showColumn(name, shown) {
      (columns.get(name) || []).forEach((cell) => {
        cell.classList.toggle("is-shown", shown);
        if (cell.dataset.mute) return;
        cell.setAttribute("aria-hidden", shown ? "false" : "true");
      });
    }

    function finish() {
      if (destroyed) return;
      host.classList.add("is-complete", "is-next-ready");
      if (replayButton) replayButton.disabled = false;
      if (lessonNext) lessonNext.disabled = false;
      audio.celebrate(0.4);
      anim.confetti();
      const wayOn = lessonNext || replayButton;
      if (wayOn) wayOn.focus({ preventScroll: true });
    }

    /* The sentence, built, and then added up. Every beat is scheduled off the
       same clock, so a screen that leaves mid-sentence takes the whole of the
       rest of it with it - anim.clearScheduled in destroy(). */
    function play() {
      STEPS.forEach((step, index) => {
        anim.schedule(() => {
          if (destroyed) return;
          showColumn(step.name, true);
          audio.tone(step.note, 0, 0.22, "sine", 0.05);
          announce(step.said);
        }, STEP_LEAD + STEP_DELAY * index);
      });

      const lands = STEP_LEAD + STEP_DELAY * (STEPS.length - 1);

      anim.schedule(() => {
        if (destroyed) return;
        mergeSum(true);
        // Two notes a fifth apart arriving as one chord: the sound of two
        // things becoming one, under a movement that is two things becoming
        // one.
        audio.tone(523.25, 0, 0.34, "sine", 0.05);
        audio.tone(783.99, 0, 0.34, "triangle", 0.045);
        announce(`${numberWord(left.filled)} plus ${numberWord(right.filled)} is ${numberWord(sum)}. ${pages.fractionWords(sum, total)}.`);
      }, lands + MERGE_WAIT);

      anim.schedule(finish, lands + MERGE_WAIT + MERGE_RUN);
    }

    function restart() {
      anim.clearScheduled();
      anim.clearConfetti();
      anim.clearBursts();
      audio.stopEffects();
      host.classList.remove("is-complete", "is-next-ready");
      if (replayButton) replayButton.disabled = true;
      if (lessonNext) lessonNext.disabled = true;
      STEPS.forEach((step) => showColumn(step.name, false));
      mergeSum(false);
      announce("The sum has restarted.");
      play();
    }

    STEPS.forEach((step) => showColumn(step.name, false));
    mergeSum(false);
    setLabProgress(LAB_STEPS);
    if (replayButton) {
      replayButton.disabled = true;
      replayButton.addEventListener("click", restart);
    }
    if (lessonNext) {
      lessonNext.disabled = true;
      lessonNext.addEventListener("click", () => {
        lessonNext.disabled = true;
        api.advance();
      });
    }

    return {
      enter() {
        host.classList.add("is-ready");
        announce("Here is the sum the juice jar activity made.");
        play();
      },

      destroy() {
        destroyed = true;
        anim.clearScheduled();
        anim.clearConfetti();
        anim.clearBursts();
        audio.stopEffects();
      },
    };
  }

  const CONTROLLERS = {
    sliceQuiz: createSliceQuiz,
    pictureQuiz: createPictureQuiz,
    pairQuiz: createPairQuiz,
    tankFlow: createTankFlow,
    tankEquation: createTankEquation,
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

  /* Whether the way past the section is offered. The button lives in the
     shell rather than in the page, so this is also what hands it back after
     the skip that disabled it: every screen that has somewhere to skip to
     arrives and enables it again. Only the router knows what follows the page
     it is mounting, which is why nothing else touches this. */
  function showSkip(visible) {
    if (!skipButton) return;
    skipButton.hidden = !visible;
    if (visible) skipButton.disabled = false;
  }

  function buildScreen(page) {
    const element = document.createElement("section");
    element.className = `screen screen--${kebab(page.type)}`;
    element.dataset.screen = kebab(page.type);
    element.dataset.pageId = page.id;
    // A water lab run is two pages of one level, and says so - see labLevel
    // in pages.js. Every other page is a level of its own.
    element.setAttribute("aria-label", `${page.sectionTitle}, level ${page.labLevel || page.levelNumber}`);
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

    // Hidden on the last section, where there is nothing left to skip, and
    // until the game has started, where there is nothing to skip from yet.
    showSkip(gameStarted && nextSectionStart(page.pageIndex) !== -1);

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
    showSkip(false);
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
    showSkip(nextSectionStart(pageIndex) !== -1);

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

  // Bound directly: the button is mounted once with the shell, not rebuilt
  // with every screen.
  skipButton.addEventListener("click", () => {
    // One skip per transition. mountPage enables it again on arrival, so the
    // child cannot skip twice through the screen change.
    skipButton.disabled = true;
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
