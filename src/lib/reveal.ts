/**
 * One shared trigger for every scroll reveal on the page.
 *
 * Each element reveals itself (not its whole section) once its top passes {@link REVEAL_LINE} of the way down the
 * screen, then waits a short {@link BEAT_S} pause, so it animates where you're looking and settles into view rather
 * than snapping the moment it arrives. Waiting any longer (say, until it's centred) leaves the lower part of the
 * screen blank where you stop scrolling, which reads as missing content (a second row of cards under the first). Elements that cross together (cards on one row) are staggered
 * in reading order.
 *
 * An element can ask for `centered` instead: it waits until its middle reaches {@link CENTER_AT} (the Skills deck
 * fans out only once it's in the middle of the screen).
 *
 * Runs on an IntersectionObserver, so scrolling does no work on the main thread until something crosses.
 */

/** Where an element's top must reach, as a share of the screen height from the top */
export const REVEAL_LINE = 0.75;
/** For `centered` elements: where their middle must reach (a little below the centre: with the section's
 * heading at the top of the screen, that's where its main block sits) */
const CENTER_AT = 0.66;
/** Pause between arriving and starting to animate */
const BEAT_S = 0.15;
/** Extra delay per element when several cross together */
const STAGGER_S = 0.12;
const MAX_STAGGER_STEPS = 4;

type Show = (delay: number) => void;

/** Watched elements and who to tell; several reveals may watch one element (see useReveal's clipping presets) */
const pending = new Map<Element, Set<Show>>();
/** Elements waiting to be centred rather than just past the line */
const centered = new WeakSet<Element>();
let observer: IntersectionObserver | null = null;
let bottomWatch = false;

function reveal(targets: Element[]) {
  const rows = targets.map((el) => ({ el, r: el.getBoundingClientRect() }));
  rows.sort((a, b) => Math.round(a.r.top - b.r.top) || a.r.left - b.r.left);
  rows.forEach(({ el }, i) => {
    const shows = pending.get(el);
    if (!shows) return;
    pending.delete(el);
    observer?.unobserve(el);
    for (const show of shows) show(BEAT_S + Math.min(i, MAX_STAGGER_STEPS) * STAGGER_S);
  });
  if (pending.size === 0) stopBottomWatch();
}

/**
 * At the very end of the page the last elements can't scroll up to the line, so once the page is scrolled
 * to the bottom, everything still waiting that's on screen reveals.
 */
let bottomFrame = 0;
function checkBottom() {
  bottomFrame = 0;
  const atBottom = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4;
  if (!atBottom) return;
  const onScreen = [...pending.keys()].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.top < window.innerHeight && r.bottom > 0 && r.height > 0;
  });
  if (onScreen.length) reveal(onScreen);
}
function onScroll() {
  if (!bottomFrame) bottomFrame = requestAnimationFrame(checkBottom);
}
function startBottomWatch() {
  if (bottomWatch) return;
  bottomWatch = true;
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll, { passive: true });
}
function stopBottomWatch() {
  if (!bottomWatch) return;
  bottomWatch = false;
  window.removeEventListener("scroll", onScroll);
  window.removeEventListener("resize", onScroll);
}

/**
 * Fine steps all the way to fully inside, so the `centered` check below gets re-run as the element moves in.
 * The browser only reports when one of these is crossed: stopping short of 1 would leave any element that needs
 * more than the last step (the Skills deck needs ~90%) waiting forever once smooth scrolling carries it past.
 */
const THRESHOLDS = Array.from({ length: 51 }, (_, i) => i * 0.02);

function getObserver() {
  if (observer) return observer;
  observer = new IntersectionObserver(
    (entries) => {
      const hits: Element[] = [];
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        // The root is the screen above the line, so this is how much of the element is past it
        const past = e.intersectionRect.height;
        if (!centered.has(e.target)) {
          if (past > 0) hits.push(e.target);
          continue;
        }
        // Middle at CENTER_AT = half of it, plus the gap between CENTER_AT and the line, past the line
        // (capped for very tall elements, which can never get that far; 2px of rounding slack)
        const rootH = e.rootBounds?.height ?? window.innerHeight * REVEAL_LINE;
        const vh = rootH / REVEAL_LINE;
        const h = e.boundingClientRect.height;
        const need = Math.min(h / 2 + vh * (REVEAL_LINE - CENTER_AT), h, rootH * 0.9);
        if (past >= need - 2) hits.push(e.target);
      }
      if (hits.length) reveal(hits);
    },
    { rootMargin: `0px 0px -${Math.round((1 - REVEAL_LINE) * 100)}% 0px`, threshold: THRESHOLDS },
  );
  return observer;
}

/**
 * Watch an element; `show` runs once, with its delay (the beat plus any stagger). With `centered`, it waits until
 * the element's middle is near the middle of the screen. Returns a cleanup.
 */
export function observeReveal(el: Element, show: Show, options: { centered?: boolean } = {}): () => void {
  if (typeof IntersectionObserver === "undefined") {
    show(0);
    return () => {};
  }
  if (options.centered) centered.add(el);
  const shows = pending.get(el);
  if (shows) shows.add(show);
  else {
    pending.set(el, new Set([show]));
    getObserver().observe(el);
  }
  startBottomWatch();
  onScroll();
  return () => {
    const left = pending.get(el);
    if (left?.delete(show) && left.size === 0) {
      pending.delete(el);
      observer?.unobserve(el);
    }
    if (pending.size === 0) stopBottomWatch();
  };
}
