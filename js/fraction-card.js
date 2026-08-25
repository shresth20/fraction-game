/* ===========================================================================
   fraction-card.js - building a fraction card.

   Two ways in, one piece of markup:

     FractionCard.html({ ... })    the card as a string, for code that is
                                  already assembling HTML
     FractionCard.create({ ... })  the card as an element, for code that is
                                  putting nodes together

   Both take the same options and produce the same thing, so a card built by one
   is indistinguishable from a card built by the other:

     numerator     the number above the bar          (required)
     denominator   the number below it               (required)
     size          a width in px, or a CSS length    (optional)
     theme         a modifier class suffix           (optional, default green)
     className     any extra classes                 (optional)
     attrs         extra HTML attributes             (optional)

   The card is a <button>, so it is focusable, clickable and keyboard-operable
   without anything being added to it. Where a card is not an answer to be
   picked - a label, a worked example - pass `interactive: false` and it is
   rendered as a plain element with an image role instead.
   ======================================================================== */

window.FractionCard = (function buildFractionCard() {
  "use strict";

  /* Read out rather than shown. A fraction drawn as a numerator over a rule is
     silent to a screen reader, so every card carries the words as well. */
  const ONES = [
    "zero", "one", "two", "three", "four", "five", "six", "seven", "eight",
    "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen",
    "sixteen", "seventeen", "eighteen", "nineteen", "twenty",
  ];

  const PARTS = {
    2: "half", 3: "third", 4: "fourth", 5: "fifth", 6: "sixth", 7: "seventh",
    8: "eighth", 9: "ninth", 10: "tenth", 12: "twelfth",
  };

  function inWords(numerator, denominator) {
    const top = ONES[numerator] || String(numerator);
    const part = PARTS[denominator];
    if (!part) return `${top} over ${ONES[denominator] || denominator}`;
    return `${top} ${part}${numerator === 1 ? "" : "s"}`;
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[character]);
  }

  /* Four stars and three dots. Fixed rather than random: the stylesheet places
     them by their order, so shuffling them here would move them off the corners
     they were placed in. */
  const SPARKLES =
    '<i class="star"></i><i class="star"></i><i class="star"></i>' +
    '<i class="star"></i><i class="dot"></i><i class="dot"></i><i class="dot"></i>';

  function html(options) {
    const settings = options || {};
    const numerator = settings.numerator;
    const denominator = settings.denominator;

    if (numerator === undefined || denominator === undefined) {
      throw new Error("FractionCard needs a numerator and a denominator.");
    }

    const interactive = settings.interactive !== false;
    const tag = interactive ? "button" : "div";
    const theme = settings.theme ? ` fraction-card--${escapeHtml(settings.theme)}` : "";
    const extra = settings.className ? ` ${escapeHtml(settings.className)}` : "";

    // A width, if one was asked for. Bare numbers are taken as pixels; anything
    // else is passed through, so `size: "12rem"` and `size: 260` both work.
    const size = settings.size;
    const width = size === undefined
      ? ""
      : ` style="width:${typeof size === "number" ? `${size}px` : escapeHtml(size)}"`;

    // A button needs a type or it submits whatever form it happens to be in.
    const role = interactive
      ? ' type="button"'
      : ' role="img"';

    const attrs = settings.attrs
      ? ` ${Object.entries(settings.attrs)
          .map(([name, value]) => `${escapeHtml(name)}="${escapeHtml(value)}"`)
          .join(" ")}`
      : "";

    const label = settings.label || inWords(Number(numerator), Number(denominator));

    return `
      <${tag} class="fraction-card${theme}${extra}"${width}${role}${attrs} aria-label="${escapeHtml(label)}">
        <span class="fraction-card__frame">
          <span class="fraction-card__face">
            <span class="sparkles" aria-hidden="true">${SPARKLES}</span>
            <span class="fraction" aria-hidden="true">
              <span class="numerator">${escapeHtml(numerator)}</span>
              <span class="fraction-bar"></span>
              <span class="denominator">${escapeHtml(denominator)}</span>
            </span>
          </span>
        </span>
      </${tag}>
    `;
  }

  function create(options) {
    const holder = document.createElement("div");
    holder.innerHTML = html(options).trim();
    return holder.firstElementChild;
  }

  /* Changes the numbers on a card that is already on the page, without
     rebuilding it - so a card can be re-used across questions and keeps its
     place, its focus and any state it is in. */
  function update(card, numerator, denominator) {
    if (!card) return;
    const top = card.querySelector(".numerator");
    const bottom = card.querySelector(".denominator");
    if (top) top.textContent = numerator;
    if (bottom) bottom.textContent = denominator;
    card.setAttribute("aria-label", inWords(Number(numerator), Number(denominator)));
  }

  return { html, create, update, inWords };
})();
