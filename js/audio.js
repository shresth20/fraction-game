/* ===========================================================================
   audio.js - every sound the game makes.

   Three kinds of sound, deliberately kept apart:

     the theme    a looping file that starts on the first tap and never stops.
                  It ducks while a prompt is being spoken so the voice is clear.
     the clips    recorded answer and celebration sounds.
     the tones    synthesised notes, fired by the counting lesson. They are
                  triggered by the flights themselves, so sound and motion
                  cannot drift apart.

   Nothing here knows what a level is. Callers ask for a sound; this file owns
   the volumes, the ramps and the browser's autoplay rules.
   ======================================================================== */

window.GameAudio = (function buildAudio() {
  "use strict";

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const prompt = document.querySelector("[data-prompt-audio]");
  const themeMusic = document.querySelector("[data-theme-music]");
  const correctSound = document.querySelector("[data-correct-sound]");
  const wrongSound = document.querySelector("[data-wrong-sound]");
  const confettiSound = document.querySelector("[data-confetti-sound]");

  // The theme is meant to sit under everything, not alongside it - hence a
  // level this low. It drops further still while a prompt is being read out,
  // so the voice never has to compete with it.
  const THEME_VOLUME = 0.085;
  const THEME_VOLUME_DUCKED = 0.026;

  const effects = [correctSound, wrongSound, confettiSound].filter(Boolean);
  const activeOscillators = new Set();
  const audioFades = new Map();
  let audioContext;

  /* --------------------------------------------------------------- fades --
     Volume is ramped rather than set, because a loop that snaps between two
     levels is more noticeable than the change it is making.
     ---------------------------------------------------------------------- */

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

  function rewind(element) {
    try {
      element.currentTime = 0;
    } catch {
      // Seeking before metadata has loaded throws; playback starts at 0 anyway.
    }
  }

  function playClip(element, volume) {
    if (!element) return;
    element.volume = volume;
    rewind(element);
    const attempt = element.play();
    if (attempt) attempt.catch(() => {});
  }

  /* --------------------------------------------------------- web audio --
     Opened from the same gesture that dismisses the start screen, while the
     browser is still treating the tap as user intent.
     ---------------------------------------------------------------------- */

  function getAudioContext() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;

    if (!audioContext) audioContext = new AudioContextClass();
    if (audioContext.state === "suspended") audioContext.resume();
    return audioContext;
  }

  function tone(frequency, startOffset, duration, type = "sine", volume = 0.1) {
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

  /* Silences the sounds that belong to the level being torn down. The theme is
     deliberately not in here: it is the one sound that never stops. */
  function stopEffects() {
    activeOscillators.forEach((oscillator) => {
      try {
        oscillator.stop();
      } catch {
        // The oscillator may already have ended naturally.
      }
    });
    activeOscillators.clear();

    effects.forEach((clip) => {
      clip.pause();
      rewind(clip);
    });
  }

  /* ---------------------------------------------------------------- theme -- */

  // Only ever called from the tap that dismisses the start screen, so the
  // browser counts it as user intent and lets the loop through.
  function startTheme() {
    if (!themeMusic) return;
    themeMusic.volume = 0;
    const attempt = themeMusic.play();
    if (attempt) attempt.catch(() => {});
    // Fading up over a second and a half means the music arrives with the
    // board instead of announcing itself.
    fadeAudio(themeMusic, THEME_VOLUME, 1500);
  }

  function duckTheme(ducked) {
    if (!themeMusic) return;
    // Quick to get out of the voice's way, slow to come back.
    fadeAudio(themeMusic, ducked ? THEME_VOLUME_DUCKED : THEME_VOLUME, ducked ? 300 : 950);
  }

  /* --------------------------------------------------------------- prompt --
     app.js drives the narration element directly - it needs the playing /
     ended / error events to time the banner - so the element is exposed
     rather than wrapped.
     ---------------------------------------------------------------------- */

  function setPromptSource(source) {
    if (!prompt) return;
    const next = source || "";
    // Re-assigning the same src would restart the download for nothing, and
    // the four levels of section 1 all share one clip.
    if (prompt.getAttribute("src") === next) return;
    if (next) {
      prompt.setAttribute("src", next);
    } else {
      prompt.removeAttribute("src");
    }
    prompt.load();
  }

  function waitForPrompt() {
    if (!prompt || !prompt.getAttribute("src")) return Promise.resolve();
    // HAVE_FUTURE_DATA is enough to start speaking; a broken file resolves
    // too, because a missing clip must not hold the start screen shut.
    if (prompt.readyState >= 3) return Promise.resolve();

    return new Promise((resolve) => {
      prompt.addEventListener("canplaythrough", resolve, { once: true });
      prompt.addEventListener("error", resolve, { once: true });
    });
  }

  function stopPrompt() {
    if (!prompt) return;
    prompt.pause();
    rewind(prompt);
  }

  /* ------------------------------------------------------------- effects -- */

  function correct(volume = 0.55) {
    stopEffects();
    playClip(correctSound, volume);
  }

  // The "not quite" cue that opens the guided count.
  function wrong(volume = 0.5) {
    stopEffects();
    playClip(wrongSound, volume);
  }

  // Overlaps on purpose: it lands on top of the celebration clip.
  function celebrate(volume = 0.42) {
    playClip(confettiSound, volume);
  }

  // The one gesture that unlocks every audio path.
  function prime() {
    getAudioContext();
    startTheme();
  }

  return {
    prompt,
    prime,
    tone,
    stopEffects,
    duckTheme,
    setPromptSource,
    waitForPrompt,
    stopPrompt,
    correct,
    wrong,
    celebrate,
  };
})();
