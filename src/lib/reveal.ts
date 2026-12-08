/**
 * One shared trigger for every scroll reveal on the page.
 *
 * Each element reveals itself (not its whole section) once it's centred on the screen: its middle reaches
 * {@link REVEAL_CENTER} of the way down. An element taller than half the screen can't get its middle there while
 * its top still shows, so it goes once {@link TALL_SHOWN} of a screen of it is past that line. A short
 * {@link BEAT_S} pause follows, so it settles into view rather than snapping the moment it arrives. Elements
 * that cross together (cards on one row) are staggered in reading order.
 *
 * Runs on an IntersectionObserver, so scrolling does no work on the main thread until something crosses.
 */

/** Where an element's middle must reach, as a share of the screen height from the top */
export const REVEAL_CENTER = 0.55;
/** For tall elements: how much of them (as a share of the screen height) must be above that line */
const TALL_SHOWN = 0.25;
/** Pause between arriving and starting to animate */
const BEAT_S = 0.15;
/** Extra delay per element when several cross together */
const STAGGER_S = 0.12;
const MAX_STAGGER_STEPS = 4;

type Show = (delay: number) => void;

const pending = new Map<Element, Show>();
let observer: IntersectionObserver | null = null;
let bottomWatch = false;

function reveal(targets: Element[]) {
  const rows = targets.map((el) => ({ el, r: el.getBoundingClientRect() }));
  rows.sort((a, b) => Math.round(a.r.top - b.r.top) || a.r.left - b.r.left);
  rows.forEach(({ el }, i) => {
    const show = pending.get(el);
    if (!show) return;
    pending.delete(el);
    observer?.unobserve(el);
    show(BEAT_S + Math.min(i, MAX_STAGGER_STEPS) * STAGGER_S);
  });
  if (pending.size === 0) stopBottomWatch();
}

/**
 * At the very end of the page the last elements can't scroll up to the centre, so once the page is scrolled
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

/** Fine steps up to half the element, so the "how much is past the line" check below runs often enough */
const THRESHOLDS = Array.from({ length: 26 }, (_, i) => i * 0.02);

function getObserver() {
  if (observer) return observer;
  observer = new IntersectionObserver(
    (entries) => {
      const hits: Element[] = [];
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const rootH = e.rootBounds?.height ?? window.innerHeight * REVEAL_CENTER;
        const vh = rootH / REVEAL_CENTER;
        // The root is the screen above the line, so this is how much of the element is past it.
        // Half of it (its middle is on the line), or a quarter screen for tall ones; 2px of rounding slack.
        const need = Math.min(e.boundingClientRect.height / 2, vh * TALL_SHOWN);
        if (e.intersectionRect.height >= need - 2) hits.push(e.target);
      }
      if (hits.length) reveal(hits);
    },
    { rootMargin: `0px 0px -${Math.round((1 - REVEAL_CENTER) * 100)}% 0px`, threshold: THRESHOLDS },
  );
  return observer;
}

/** Watch an element; `show` runs once, with its delay (the beat plus any stagger). Returns a cleanup. */
export function observeReveal(el: Element, show: Show): () => void {
  if (typeof IntersectionObserver === "undefined") {
    show(0);
    return () => {};
  }
  pending.set(el, show);
  getObserver().observe(el);
  startBottomWatch();
  onScroll();
  return () => {
    if (pending.delete(el)) observer?.unobserve(el);
    if (pending.size === 0) stopBottomWatch();
  };
}
