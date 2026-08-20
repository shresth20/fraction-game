/* ===========================================================================
   Watermelon Fractions - four levels.

   Every level is the same game: a melon cut into `total` equal slices with
   `filled` of them still coloured. Only the numbers change, so the melon, the
   answer buttons and the counting lesson are all built from the level record
   rather than written out by hand.
   ======================================================================== */

const LEVELS = [
  {
    total: 5,
    filled: 4,
    // Which geometric slices are left blank (0 = the slice pointing straight
    // up, then clockwise). Level 1 keeps its original upper-right gap.
    blanks: [1],
    options: ["3/4", "4/5*", "2/3", "2/5"],
  },
  {
    total: 7,
    filled: 2,
    options: ["7/2", "5/7", "2/7*", "2/5"],
  },
  {
    total: 8,
    filled: 3,
    options: ["3/8*", "5/8", "3/5", "8/3"],
  },
  {
    total: 9,
    filled: 4,
    options: ["5/9", "4/5", "9/4", "4/9*"],
  },
];

const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const DENOMINATOR_WORDS = {
  2: "halves",
  3: "thirds",
  4: "fourths",
  5: "fifths",
  6: "sixths",
  7: "sevenths",
  8: "eighths",
  9: "ninths",
};
const ANSWER_COLORS = ["cyan", "pink", "green", "purple"];

const board = document.querySelector("[data-game-board]");
const answersWrap = document.querySelector("[data-answers]");
const feedback = document.querySelector("[data-feedback]");
const fractionLesson = document.querySelector("[data-fraction-lesson]");
const confettiLayer = document.querySelector("[data-confetti]");
const watermelon = document.querySelector(".watermelon");
const melonBody = document.querySelector("[data-melon-body]");
const melonTitle = document.querySelector("[data-melon-title]");
const melonDesc = document.querySelector("[data-melon-desc]");
const numeratorTray = document.querySelector("[data-numerator-tray]");
const denominatorTray = document.querySelector("[data-denominator-tray]");
const lessonCard = document.querySelector("[data-lesson-card]");
const lessonCardTop = document.querySelector("[data-lesson-card-top]");
const lessonCardBottom = document.querySelector("[data-lesson-card-bottom]");
const progress = document.querySelector("[data-progress]");
const progressLabel = document.querySelector("[data-progress-label]");
const progressFill = document.querySelector("[data-progress-fill]");
const quizContent = document.querySelector("[data-quiz-content]");
const promptBanner = document.querySelector("[data-prompt-banner]");
const promptAudio = document.querySelector("[data-prompt-audio]");
const lessonNextButton = document.querySelector("[data-lesson-next]");
const lessonNextLabel = document.querySelector("[data-next-label]");
const startScreen = document.querySelector("[data-start-screen]");
const startButton = document.querySelector("[data-start-button]");
const themeMusic = document.querySelector("[data-theme-music]");
const correctSound = document.querySelector("[data-correct-sound]");
const wrongSound = document.querySelector("[data-wrong-sound]");

// The theme is meant to sit under everything, not alongside it - hence a level
// this low. It drops further still while the prompt is being read out, so the
// voice never has to compete with it.
const THEME_VOLUME = 0.085;
const THEME_VOLUME_DUCKED = 0.026;

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const revealDelay = reducedMotion ? 50 : 1350;
const activeTimers = new Set();
const activeOscillators = new Set();
let audioContext;
let lessonRunId = 0;

// True while the prompt is being spoken, and once the level has been answered:
// both mean the options must not accept a tap.
let answersLocked = false;
let levelAnswered = false;

// Filled in by buildLevel(): the live pieces of whichever level is on screen.
let levelIndex = 0;
let level = LEVELS[0];
let extractionCovers = [];
let blankCovers = [];
let sliceErasers = [];
let numeratorSlots = [];
let denominatorSlots = [];
let answerButtons = [];
let sliceOrigins = [];
let flightDuration = 820;

/* --------------------------------------------------------- melon geometry --
   The melon is a circle at (210, 210). Slice 0 points straight up and the rest
   follow clockwise, so slice i spans the wedge centred on -90 + i * 360/total.
   -------------------------------------------------------------------------- */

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

// Seeds are only scattered across the slices that still have flesh, so a blank
// wedge stays properly blank. Fixed offsets keep the pattern stable per level.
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

function melonMarkup({ total, filledIndexes, blankIndexes, sliceOrder }) {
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

/* ------------------------------------------------------------ level build -- */

function fractionWords(top, bottom) {
  return `${NUMBER_WORDS[top] || top} ${DENOMINATOR_WORDS[bottom] || `over ${bottom}`}`;
}

function miniSliceMarkup(number) {
  const detail = number
    ? `<text class="lesson-slice__number" x="40" y="57">${number}</text>`
    : `<path class="mini-slice__seed" d="M31 41q5-8 9 0-4 7-9 0m17 8q5-8 9 0-4 7-9 0" />`;

  return `
    <path class="mini-slice__flesh" d="M40 5 74 66Q40 78 6 66Z" />
    <path class="mini-slice__rind" d="M6 66Q40 78 74 66L70 59Q40 70 10 59Z" />
    ${detail}
  `;
}

function buildTray(tray, count, outline) {
  tray.style.setProperty("--count", count);
  tray.innerHTML = Array.from({ length: count }, (unused, index) => {
    const slotAttribute = outline ? "data-denominator-slot" : "data-numerator-slot";
    const variant = outline ? "lesson-slice--outline" : "lesson-slice--filled";
    return `<svg class="lesson-slice ${variant}" ${slotAttribute}="${index}" viewBox="0 0 80 76" aria-hidden="true">${miniSliceMarkup(outline ? index + 1 : 0)}</svg>`;
  }).join("");
}

function buildAnswers(options) {
  answersWrap.innerHTML = options
    .map((option, index) => {
      const isCorrect = option.endsWith("*");
      const value = isCorrect ? option.slice(0, -1) : option;
      const [top, bottom] = value.split("/");
      return `
        <button class="answer answer--${ANSWER_COLORS[index]}" type="button" style="--i: ${index}" data-value="${value}"${isCorrect ? ' data-correct="true"' : ""}>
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

  answerButtons = [...answersWrap.querySelectorAll(".answer")];
  answerButtons.forEach((button) => button.addEventListener("click", handleAnswer));

  // A new set of options starts held back: the prompt is about to be read out
  // and nothing should be tappable, or even fully sized, until it has been.
  setAnswersLocked(true);
}

/* ------------------------------------------------- holding the options back --
   While the sentence is being spoken the four options step back - a little
   smaller, a little quieter, not clickable - so the voice and the banner have
   the child's attention to themselves. They come forward again on the single
   event that means "the prompt is done": the banner folding away. Locking is
   both visual (a class the stylesheet animates) and real (`disabled`), so a
   focused option cannot be answered with the keyboard either.
   -------------------------------------------------------------------------- */

function setAnswersLocked(locked) {
  answersLocked = locked;
  board.classList.toggle("is-listening", locked);
  answerButtons.forEach((button) => {
    // Never hand an already-answered card back: the answered state disables the
    // whole row, and unlocking must not undo that.
    button.disabled = locked || levelAnswered;
  });
}

function buildLevel(index) {
  levelIndex = index;
  level = LEVELS[index];

  const { total, filled } = level;
  const blankIndexes = level.blanks
    ? [...level.blanks].sort((a, b) => a - b)
    : Array.from({ length: total - filled }, (unused, offset) => filled + offset);
  const filledIndexes = Array.from({ length: total }, (unused, slice) => slice).filter(
    (slice) => !blankIndexes.includes(slice),
  );
  // Pieces travel to the lesson trays coloured-first, which is exactly the
  // order the covers, the erasers and the tray slots are numbered in.
  const sliceOrder = [...filledIndexes, ...blankIndexes];

  melonBody.innerHTML = melonMarkup({ total, filledIndexes, blankIndexes, sliceOrder });
  melonTitle.textContent = `A watermelon divided into ${NUMBER_WORDS[total] || total} slices`;
  melonDesc.textContent = `${NUMBER_WORDS[filled]} of the ${NUMBER_WORDS[total] || total} equal slices are colored.`;

  extractionCovers = [...melonBody.querySelectorAll("[data-extraction-cover]")];
  blankCovers = [...melonBody.querySelectorAll("[data-blank-cover]")];
  sliceErasers = [...melonBody.querySelectorAll("[data-slice-eraser]")];

  sliceOrigins = sliceOrder.map((slice) => {
    const angle = sliceCenterAngle(total, slice);
    const [x, y] = polar(RIND_RADIUS * 0.53, angle);
    return { x, y, rotation: angle - 90 };
  });

  buildTray(numeratorTray, filled, false);
  buildTray(denominatorTray, total, true);
  numeratorSlots = [...numeratorTray.querySelectorAll("[data-numerator-slot]")];
  denominatorSlots = [...denominatorTray.querySelectorAll("[data-denominator-slot]")];
  numeratorTray.setAttribute("aria-label", `${NUMBER_WORDS[filled]} colored pieces`);
  denominatorTray.setAttribute("aria-label", `${NUMBER_WORDS[total] || total} pieces altogether`);

  lessonCardTop.textContent = filled;
  lessonCardBottom.textContent = total;
  lessonCard.setAttribute("aria-label", fractionWords(filled, total));

  buildAnswers(level.options);

  progressLabel.textContent = `${index + 1} of ${LEVELS.length}`;
  progress.setAttribute("aria-label", `Level ${index + 1} of ${LEVELS.length}`);
  progressFill.style.width = `${((index + 1) / LEVELS.length) * 100}%`;
  lessonNextLabel.textContent = index === LEVELS.length - 1 ? "Finish" : "Next";

  // Nine slices flying one after another needs a brisker flight than five.
  flightDuration = total >= 8 ? 620 : total >= 7 ? 700 : 820;
}

// The melon pops in on load; a new level has to be able to replay that.
function replayMelonEntrance() {
  watermelon.style.animation = "none";
  void watermelon.offsetWidth;
  watermelon.style.animation = "";
}

buildLevel(0);

/* --------------------------------------------------------- start screen --
   The board is built straight away but stays behind the start screen, which
   earns its place twice over. It gives the font and the voice clip somewhere
   to load out of sight, and the tap that dismisses it is a real user gesture -
   which is what browsers require before any audio may play. Without it the
   first level's narration is refused and the game has to wait for an unrelated
   tap to catch up.
   ---------------------------------------------------------------------- */

let gameStarted = false;

function waitForPromptAudio() {
  // HAVE_FUTURE_DATA is enough to start speaking; a broken file resolves too,
  // because a missing clip must not hold the start screen shut.
  if (promptAudio.readyState >= 3) return Promise.resolve();

  return new Promise((resolve) => {
    promptAudio.addEventListener("canplaythrough", resolve, { once: true });
    promptAudio.addEventListener("error", resolve, { once: true });
  });
}

function revealStartButton() {
  if (startScreen.classList.contains("is-loaded")) return;
  startScreen.classList.add("is-loaded");
  startButton.disabled = false;
  startButton.focus({ preventScroll: true });
}

function startGame() {
  if (gameStarted || startButton.disabled) return;
  gameStarted = true;

  // Same gesture, every audio path: this opens the WebAudio context used by the
  // counting sounds and starts the theme, while the browser is still treating
  // the tap as user intent.
  getAudioContext();
  startThemeMusic();

  startScreen.classList.add("is-dismissed");
  window.setTimeout(() => startScreen.remove(), reducedMotion ? 30 : 700);

  window.setTimeout(() => {
    // The melon's pop-in has already played out behind the start screen, so it
    // needs replaying here to land with the rest of the board.
    replayMelonEntrance();
    board.classList.add("is-ready");
    startNarrationWhenVisible();
  }, revealDelay);
}

Promise.all([
  // A slow network must never leave a child watching the dots forever.
  Promise.race([
    Promise.all([
      waitForPromptAudio(),
      document.fonts ? document.fonts.ready.catch(() => {}) : Promise.resolve(),
    ]),
    waitFor(6000),
  ]),
  // ...and a warm cache must not flash the dots past too fast to read.
  waitFor(reducedMotion ? 0 : 650),
]).then(revealStartButton);

startButton.addEventListener("click", startGame);
// Anywhere on the screen works, which is what "Tap to begin" promises.
startScreen.addEventListener("click", startGame);

document.addEventListener("keydown", (event) => {
  if (gameStarted || (event.key !== "Enter" && event.key !== " ")) return;
  event.preventDefault();
  startGame();
});

function schedule(callback, delay) {
  const timer = window.setTimeout(() => {
    activeTimers.delete(timer);
    callback();
  }, delay);
  activeTimers.add(timer);
  return timer;
}

function clearScheduledActions() {
  activeTimers.forEach((timer) => window.clearTimeout(timer));
  activeTimers.clear();
}

/* --------------------------------------------------- spoken prompt banner --
   The banner and the voice clip are one unit: the banner appears the moment
   playback actually starts, tracks the clip while it speaks, and folds away
   on "ended". Every callback carries a token so a stale round (a new level,
   an early answer) can never drive the current one.
   -------------------------------------------------------------------------- */

let narrationFrame = 0;
let narrationToken = 0;

function setSpeechProgress(value) {
  promptBanner.style.setProperty("--speech", value.toFixed(4));
}

function trackNarration() {
  const { currentTime, duration } = promptAudio;
  if (duration > 0) setSpeechProgress(Math.min(1, currentTime / duration));
  narrationFrame = window.requestAnimationFrame(trackNarration);
}

function stopTrackingNarration() {
  if (narrationFrame) window.cancelAnimationFrame(narrationFrame);
  narrationFrame = 0;
}

function showPromptBanner() {
  promptBanner.classList.remove("is-collapsing", "is-spoken");
  promptBanner.classList.add("is-speaking");
  duckThemeMusic(true);
}

function hidePromptBanner() {
  if (promptBanner.classList.contains("is-spoken")) return;

  // The banner leaving is the cue for the options to come forward, so the grow
  // and the fold run together as one movement rather than one after the other.
  setAnswersLocked(false);
  duckThemeMusic(false);

  // Freeze the rendered height so the collapse has a value to animate from.
  promptBanner.style.setProperty("--banner-h", `${promptBanner.offsetHeight}px`);
  promptBanner.classList.add("is-collapsing");
  void promptBanner.offsetHeight;
  promptBanner.classList.remove("is-speaking");
  promptBanner.classList.add("is-spoken");
}

function resetPromptBanner() {
  narrationToken += 1;
  stopTrackingNarration();
  promptAudio.pause();
  try {
    promptAudio.currentTime = 0;
  } catch {
    // Seeking before metadata has loaded throws; playback still starts at 0.
  }
  setSpeechProgress(0);
  promptBanner.classList.remove("is-speaking", "is-collapsing", "is-spoken");
  promptBanner.style.removeProperty("--banner-h");
}

// Cuts the prompt short when the child answers before the voice finishes.
function finishNarration() {
  narrationToken += 1;
  stopTrackingNarration();
  promptAudio.pause();
  hidePromptBanner();
}

function speakOnFirstInput(token) {
  const start = () => {
    document.removeEventListener("pointerdown", start);
    document.removeEventListener("keydown", start);
    if (token !== narrationToken) return;
    promptAudio.play().catch(() => {});
  };

  document.addEventListener("pointerdown", start);
  document.addEventListener("keydown", start);
}

function startNarration() {
  resetPromptBanner();
  const token = narrationToken;

  // If playback never starts - autoplay refused, file missing - the question
  // still has to appear; it just cannot time its exit to a voice.
  const safetyReveal = window.setTimeout(() => {
    if (token === narrationToken) showPromptBanner();
  }, 900);

  promptAudio.addEventListener(
    "playing",
    () => {
      if (token !== narrationToken) return;
      window.clearTimeout(safetyReveal);
      showPromptBanner();
      trackNarration();

      // "ended" is what normally releases the options. If it never arrives -
      // a clip with no duration, playback stalling out - this hands them back
      // shortly after the voice should have finished, so the level can still
      // be answered.
      const spoken = promptAudio.duration;
      if (Number.isFinite(spoken) && spoken > 0) {
        window.setTimeout(() => {
          if (token === narrationToken) hidePromptBanner();
        }, spoken * 1000 + 1200);
      }
    },
    { once: true }
  );

  // No clip at all: the sentence still has to be readable and the options still
  // have to be answerable, so show the banner and release them right away.
  promptAudio.addEventListener(
    "error",
    () => {
      if (token !== narrationToken) return;
      window.clearTimeout(safetyReveal);
      showPromptBanner();
      setAnswersLocked(false);
    },
    { once: true }
  );

  promptAudio.addEventListener(
    "ended",
    () => {
      if (token !== narrationToken) return;
      stopTrackingNarration();
      setSpeechProgress(1);
      hidePromptBanner();
    },
    { once: true }
  );

  const attempt = promptAudio.play();
  if (attempt) {
    attempt.catch(() => {
      if (token !== narrationToken) return;
      window.clearTimeout(safetyReveal);
      showPromptBanner();
      speakOnFirstInput(token);
    });
  }
}

// The quiz panel fades in on a delay, so wait for it: a voice talking over an
// invisible banner is exactly the thing this is meant to avoid.
function startNarrationWhenVisible() {
  let begun = false;

  const begin = () => {
    if (begun) return;
    begun = true;
    quizContent.removeEventListener("transitionend", onReveal);
    startNarration();
  };

  function onReveal(event) {
    if (event.target !== quizContent || event.propertyName !== "opacity") return;
    begin();
  }

  quizContent.addEventListener("transitionend", onReveal);
  window.setTimeout(begin, reducedMotion ? 60 : 2200);
}

function getAudioContext() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;

  if (!audioContext) audioContext = new AudioContextClass();
  if (audioContext.state === "suspended") audioContext.resume();
  return audioContext;
}

function playTone(frequency, startOffset, duration, type = "sine", volume = 0.1) {
  const context = getAudioContext();
  if (!context) return;

  const oscillator = context.createOscillator();
  const gain = context.createGain();
  const start = context.currentTime + startOffset;
  const end = start + duration;

  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + Math.min(0.025, duration / 3));
  gain.gain.exponentialRampToValueAtTime(0.0001, end);

  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(start);
  oscillator.stop(end + 0.02);
  activeOscillators.add(oscillator);
  oscillator.addEventListener("ended", () => activeOscillators.delete(oscillator), { once: true });
}

function stopSounds() {
  activeOscillators.forEach((oscillator) => {
    try {
      oscillator.stop();
    } catch {
      // The oscillator may already have ended naturally.
    }
  });
  activeOscillators.clear();

  // The answer clips belong to the level being torn down. The theme is
  // deliberately not in here: it is the one sound that never stops.
  [correctSound, wrongSound].forEach((clip) => {
    clip.pause();
    try {
      clip.currentTime = 0;
    } catch {
      // Same as above - harmless before metadata is in.
    }
  });
}

/* ------------------------------------------------------- recorded audio --
   The answer clips and the theme are real files rather than oscillators. Volume
   is ramped rather than set, because a loop that snaps between two levels is
   more noticeable than the change it is making.
   ---------------------------------------------------------------------- */

const audioFades = new Map();

function fadeAudio(element, target, duration) {
  const running = audioFades.get(element);
  if (running) window.cancelAnimationFrame(running);

  const from = element.volume;
  const distance = target - from;

  if (!distance || duration <= 0 || reducedMotion) {
    element.volume = target;
    audioFades.delete(element);
    return;
  }

  const startedAt = performance.now();
  const step = () => {
    const progress = Math.min(1, (performance.now() - startedAt) / duration);
    element.volume = Math.min(1, Math.max(0, from + distance * progress));
    if (progress < 1) {
      audioFades.set(element, window.requestAnimationFrame(step));
    } else {
      audioFades.delete(element);
    }
  };

  step();
}

function playClip(element, volume) {
  element.volume = volume;
  try {
    element.currentTime = 0;
  } catch {
    // Rewinding before metadata has loaded throws; playback starts at 0 anyway.
  }
  const attempt = element.play();
  if (attempt) attempt.catch(() => {});
}

// Only ever called from the tap that dismisses the start screen, so the browser
// counts it as user intent and lets the loop through.
function startThemeMusic() {
  themeMusic.volume = 0;
  const attempt = themeMusic.play();
  if (attempt) attempt.catch(() => {});
  // Fading up over a second and a half means the music arrives with the board
  // instead of announcing itself.
  fadeAudio(themeMusic, THEME_VOLUME, 1500);
}

function duckThemeMusic(ducked) {
  // Quick to get out of the voice's way, slow to come back.
  fadeAudio(themeMusic, ducked ? THEME_VOLUME_DUCKED : THEME_VOLUME, ducked ? 300 : 950);
}

function playCorrectSound() {
  stopSounds();
  playClip(correctSound, 0.55);
}

function playExplanationSound() {
  stopSounds();
  // The clip is the "not quite" cue that opens the guided count. Landing sounds
  // stay synthesised - they are triggered by the actual flight completions, so
  // audio and motion cannot drift apart.
  playClip(wrongSound, 0.5);
}

function waitFor(delay) {
  return new Promise((resolve) => window.setTimeout(resolve, delay));
}

function createSliceGraphic(filled) {
  const namespace = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(namespace, "svg");
  svg.setAttribute("viewBox", "0 0 80 76");
  svg.setAttribute("aria-hidden", "true");

  const flesh = document.createElementNS(namespace, "path");
  flesh.setAttribute("class", "mini-slice__flesh");
  flesh.setAttribute("d", "M40 5 74 66Q40 78 6 66Z");

  const rind = document.createElementNS(namespace, "path");
  rind.setAttribute("class", "mini-slice__rind");
  rind.setAttribute("d", "M6 66Q40 78 74 66L70 59Q40 70 10 59Z");

  svg.append(flesh, rind);

  if (filled) {
    const seeds = document.createElementNS(namespace, "path");
    seeds.setAttribute("class", "mini-slice__seed");
    seeds.setAttribute("d", "M31 41q5-8 9 0-4 7-9 0m17 8q5-8 9 0-4 7-9 0");
    svg.append(seeds);
  }

  return svg;
}

function getSliceOrigin(index) {
  const matrix = watermelon.getScreenCTM();
  const origin = sliceOrigins[index];

  if (!matrix) {
    const rect = watermelon.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }

  const point = watermelon.createSVGPoint();
  point.x = origin.x;
  point.y = origin.y;
  const screenPoint = point.matrixTransform(matrix);
  return { x: screenPoint.x, y: screenPoint.y };
}

async function flySlice({ index, target, filled, runId }) {
  if (runId !== lessonRunId) return false;

  const targetRect = target.getBoundingClientRect();
  const start = getSliceOrigin(index);

  if (reducedMotion || targetRect.width === 0 || typeof Element.prototype.animate !== "function") {
    target.classList.add("is-placed");
    return true;
  }

  const flyingPiece = document.createElement("div");
  flyingPiece.className = `flying-slice ${filled ? "flying-slice--filled" : "flying-slice--outline"}`;
  flyingPiece.style.width = `${targetRect.width}px`;
  flyingPiece.style.height = `${targetRect.height}px`;
  flyingPiece.append(createSliceGraphic(filled));
  document.body.append(flyingPiece);

  const melonRect = watermelon.getBoundingClientRect();
  const startScale = Math.min(3.5, Math.max(1.8, (melonRect.width * 0.43) / targetRect.width));
  const startLeft = start.x - targetRect.width / 2;
  const startTop = start.y - targetRect.height / 2;
  const endLeft = targetRect.left;
  const endTop = targetRect.top;
  const travelX = endLeft - startLeft;
  const arcHeight = Math.min(105, Math.max(48, Math.abs(travelX) * 0.16));
  const middleLeft = startLeft + travelX * 0.48;
  const middleTop = Math.min(startTop, endTop) - arcHeight;
  const rotation = sliceOrigins[index].rotation;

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
      duration: flightDuration,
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

  if (runId !== lessonRunId) {
    flyingPiece.remove();
    return false;
  }

  target.classList.add("is-placed");
  flyingPiece.remove();
  playTone(filled ? 520 + index * 45 : 390 + index * 36, 0, 0.16, "sine", 0.055);
  return true;
}

async function transferSlice({ index, target, filled, runId }) {
  const flight = flySlice({ index, target, filled, runId });
  await waitFor(reducedMotion ? 0 : 120);

  if (runId !== lessonRunId) return false;

  if (filled) {
    extractionCovers[index].classList.add("is-extracted");
  } else {
    sliceErasers[index].classList.add("is-erased");
  }

  return flight;
}

async function runCountingLesson(runId) {
  // Let the two-column layout finish settling before measuring either end of
  // the flight path. This keeps every piece attached to its real source.
  await waitFor(reducedMotion ? 20 : 920);
  if (runId !== lessonRunId) return;

  // A nine-piece melon would drag if every piece kept the five-piece pacing.
  const beat = reducedMotion ? 0 : level.total >= 8 ? 70 : 110;

  for (let index = 0; index < numeratorSlots.length; index += 1) {
    const completed = await transferSlice({
      index,
      target: numeratorSlots[index],
      filled: true,
      runId,
    });
    if (!completed || runId !== lessonRunId) return;
    await waitFor(beat);
  }

  fractionLesson.classList.add("has-numerator");
  blankCovers.forEach((cover) => cover.classList.add("is-extracted"));
  playTone(698.46, 0, 0.28, "triangle", 0.07);
  // Pause on the fully blank circle before those outlines begin their own
  // transfer to the denominator row.
  await waitFor(reducedMotion ? 20 : 950);
  if (runId !== lessonRunId) return;

  for (let index = 0; index < denominatorSlots.length; index += 1) {
    const completed = await transferSlice({
      index,
      target: denominatorSlots[index],
      filled: false,
      runId,
    });
    if (!completed || runId !== lessonRunId) return;
    await waitFor(beat);
  }

  watermelon.classList.add("is-cleared");
  fractionLesson.classList.add("has-denominator");
  [523.25, 659.25, 783.99].forEach((frequency, index) => {
    playTone(frequency, index * 0.09, 0.48, "sine", 0.075);
  });

  // The finished model stays up for as long as the child wants it. Nothing
  // resets on a timer - Next is the only way forward.
  schedule(() => {
    if (runId !== lessonRunId) return;
    showNextButton();
  }, reducedMotion ? 60 : 700);
}

function showNextButton() {
  board.classList.add("is-next-ready");
  lessonNextButton.disabled = false;
}

function clearAnswerState() {
  lessonRunId += 1;
  levelAnswered = false;
  clearScheduledActions();
  stopSounds();

  answerButtons.forEach((button) => {
    button.disabled = false;
    button.classList.remove("is-correct", "is-wrong", "is-dimmed");
  });

  board.classList.remove(
    "is-transitioning",
    "is-explaining",
    "is-celebrating",
    "is-next-ready"
  );
  fractionLesson.setAttribute("aria-hidden", "true");
  fractionLesson.classList.remove("has-numerator", "has-denominator");
  lessonNextButton.disabled = true;
  extractionCovers.forEach((cover) => cover.classList.remove("is-extracted"));
  blankCovers.forEach((cover) => cover.classList.remove("is-extracted"));
  sliceErasers.forEach((eraser) => eraser.classList.remove("is-erased"));
  [...numeratorSlots, ...denominatorSlots].forEach((slot) => slot.classList.remove("is-placed"));
  watermelon.classList.remove("is-cleared");
  document.querySelectorAll(".flying-slice").forEach((piece) => piece.remove());
  feedback.textContent = "";
  feedback.className = "feedback";
  confettiLayer.replaceChildren();
}

function makeConfetti() {
  if (reducedMotion) return;

  const colors = ["#25aef2", "#ff5266", "#80d82b", "#f7c928", "#a95bea", "#ff8c3f"];
  const fragment = document.createDocumentFragment();

  for (let index = 0; index < 90; index += 1) {
    const piece = document.createElement("span");
    piece.className = "confetti__piece";
    piece.style.left = `${5 + Math.random() * 90}%`;
    piece.style.width = `${7 + Math.random() * 9}px`;
    piece.style.height = `${10 + Math.random() * 15}px`;
    piece.style.setProperty("--x", `${Math.round((Math.random() - 0.5) * 620)}px`);
    piece.style.setProperty("--r", `${Math.round(Math.random() * 1080 - 540)}deg`);
    piece.style.setProperty("--duration", `${1.8 + Math.random() * 1.7}s`);
    piece.style.setProperty("--confetti-color", colors[index % colors.length]);
    piece.style.animationDelay = `${Math.random() * 0.38}s`;
    fragment.append(piece);
  }

  confettiLayer.append(fragment);
  schedule(() => confettiLayer.replaceChildren(), 3900);
}

function celebrateCorrectAnswer(selectedButton) {
  const colored = NUMBER_WORDS[level.filled].replace(/^./, (letter) => letter.toUpperCase());
  const pieces = NUMBER_WORDS[level.total] || level.total;

  answerButtons.forEach((button) => {
    button.disabled = true;
    if (button !== selectedButton) button.classList.add("is-dimmed");
  });

  selectedButton.classList.add("is-correct");
  feedback.textContent = `Amazing! ${colored} out of ${pieces} slices are colored.`;
  feedback.className = "feedback is-success";
  board.classList.add("is-celebrating");
  playCorrectSound();
  makeConfetti();

  // Next is the only way on, for a right answer as much as a wrong one. It
  // waits for the celebration to land first.
  schedule(() => {
    board.classList.remove("is-celebrating");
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
  playExplanationSound();

  // Hold on the red answer before anything moves. The shake runs 0.46s and the
  // sentence needs a beat to be read, so the board must not start fading until
  // the child has registered that this pick was wrong - otherwise the screen
  // has already changed by the time they look at what they chose.
  const holdOnMistake = reducedMotion ? 400 : 2200;

  schedule(() => {
    if (runId !== lessonRunId) return;
    board.classList.add("is-transitioning");
  }, holdOnMistake);

  schedule(() => {
    if (runId !== lessonRunId) return;
    board.classList.remove("is-transitioning");
    board.classList.add("is-explaining");
    fractionLesson.setAttribute("aria-hidden", "false");
    runCountingLesson(runId);
  }, holdOnMistake + (reducedMotion ? 40 : 330));
}

function handleAnswer(event) {
  if (answersLocked) return;

  const selectedButton = event.currentTarget;
  const isCorrect = selectedButton.dataset.correct === "true";

  levelAnswered = true;
  finishNarration();

  if (isCorrect) {
    celebrateCorrectAnswer(selectedButton);
  } else {
    explainWrongAnswer(selectedButton);
  }
}

// Next always means "on to the next melon", whichever way the level was
// answered. After the last level the game loops back round to level 1.
lessonNextButton.addEventListener("click", () => {
  // The old options leave before the new ones arrive. Fading the answered row
  // out first - while it still carries its green or red - means the child sees
  // the set they answered go away, instead of the same four cards silently
  // changing their numbers. Only once it is gone is the level torn down.
  lessonNextButton.disabled = true;
  board.classList.add("is-answers-leaving");

  schedule(() => {
    clearAnswerState();
    resetPromptBanner();
    board.classList.remove("is-ready");

    schedule(() => {
      buildLevel((levelIndex + 1) % LEVELS.length);
      replayMelonEntrance();
      // Dropping the exit state in the same frame `is-ready` goes on hands
      // opacity straight to the deal-in animation, so there is no flash of a
      // fully visible row between the two.
      board.classList.remove("is-answers-leaving");
      board.classList.add("is-ready");
      startNarrationWhenVisible();
    }, reducedMotion ? 20 : 650);
  }, reducedMotion ? 0 : 320);
});
