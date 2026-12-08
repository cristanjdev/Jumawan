/**
 * One shared trigger for every scroll reveal on the page.
 *
 * Each element reveals itself (not its whole section) once its top passes a line {@link REVEAL_LINE} of the
 * way down the screen, so it is well inside the viewport when it animates, never off-screen above or below.
 * Elements that cross the line together (cards on one row) are staggered in reading order.
 */

/** Where the trigger line sits, as a share of the screen height from the top */
export const REVEAL_LINE = 0.7;
/** Extra delay per element when several cross the line at once */
const STAGGER_S = 0.12;
const MAX_STAGGER_STEPS = 4;

type Show = (staggerDelay: number) => void;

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
    show(Math.min(i, MAX_STAGGER_STEPS) * STAGGER_S);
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

function getObserver() {
  if (observer) return observer;
  observer = new IntersectionObserver(
    (entries) => {
      const hits = entries.filter((e) => e.isIntersecting).map((e) => e.target);
      if (hits.length) reveal(hits);
    },
    { rootMargin: `0px 0px -${Math.round((1 - REVEAL_LINE) * 100)}% 0px`, threshold: 0 },
  );
  return observer;
}

/* ── Centre trigger: for an element's own entrance that should wait until it's in the middle of the screen ── */

type CenterWatch = { el: Element; at: number; fire: () => void };
const centerWatches = new Set<CenterWatch>();
let centerFrame = 0;

function checkCenters() {
  centerFrame = 0;
  const vh = window.innerHeight;
  const atBottom = window.scrollY + vh >= document.documentElement.scrollHeight - 4;
  for (const w of [...centerWatches]) {
    const r = w.el.getBoundingClientRect();
    if (r.height === 0) continue;
    // Its middle has reached the line, or the page can't scroll any further to bring it there
    // (a few px of slack: stopping right on the line, with sub-pixel rounding, must still count)
    if (r.top + r.height / 2 <= vh * w.at + 4 || (atBottom && r.top < vh)) {
      centerWatches.delete(w);
      w.fire();
    }
  }
  if (centerWatches.size === 0) {
    window.removeEventListener("scroll", scheduleCenters);
    window.removeEventListener("resize", scheduleCenters);
  }
}
function scheduleCenters() {
  if (!centerFrame) centerFrame = requestAnimationFrame(checkCenters);
}

/**
 * Runs `fire` once, when the middle of `el` reaches `at` of the way down the screen (0.5 = the centre).
 * Returns a cleanup.
 */
export function observeCenter(el: Element, fire: () => void, at = 0.5): () => void {
  const watch: CenterWatch = { el, at, fire };
  if (centerWatches.size === 0) {
    window.addEventListener("scroll", scheduleCenters, { passive: true });
    window.addEventListener("resize", scheduleCenters, { passive: true });
  }
  centerWatches.add(watch);
  scheduleCenters();
  return () => {
    centerWatches.delete(watch);
  };
}

/** Watch an element; `show` runs once, with its stagger delay. Returns a cleanup. */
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
