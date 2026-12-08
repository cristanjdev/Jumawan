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
