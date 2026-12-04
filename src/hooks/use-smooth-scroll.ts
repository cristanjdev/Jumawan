import { useCallback } from "react";
import { useLenis } from "lenis/react";

/**
 * An element's distance from the top of the page, from layout alone: headings that haven't faded in yet are
 * still shifted down by their entrance animation, which getBoundingClientRect would count
 */
function pageTop(el: HTMLElement) {
  let top = 0;
  for (let node: HTMLElement | null = el; node; node = node.offsetParent as HTMLElement | null) top += node.offsetTop;
  return top;
}

/**
 * Where the fixed header ends once the page is scrolled. At the very top it is taller (more padding), and it
 * shrinks as soon as the scroll starts, so its height at the moment of the click would be too much.
 */
function headerBottom() {
  const nav = document.querySelector<HTMLElement>("header nav");
  if (!nav) return 0;
  // The scrolled header has 8px of padding above and below the nav from the md breakpoint, none below it
  return nav.offsetHeight + (window.matchMedia("(min-width: 768px)").matches ? 16 : 0);
}

/** Space between the header and a section heading: 16px on short (phone) screens up to 40px on tall ones */
function headingGap() {
  return Math.round(Math.min(40, Math.max(16, window.innerHeight * 0.035)));
}

/**
 * Provides a consistent, Lenis-powered smooth scroll function
 * for navigating to sections or the top of the page.
 */
export function useSmoothScroll() {
  const lenis = useLenis();

  const scrollTo = useCallback(
    (target: string | HTMLElement | number, options?: { offset?: number; duration?: number }) => {
      const { offset = 0, duration } = options ?? {};

      if (lenis) {
        lenis.scrollTo(target, {
          offset,
          ...(duration != null ? { duration } : {}),
        });
      } else {
        // Fallback for edge cases where Lenis isn't available
        if (typeof target === "number") {
          window.scrollTo({ top: Math.max(target + offset, 0), behavior: "smooth" });
        } else {
          const el = typeof target === "string" ? document.getElementById(target.replace("#", "")) : target;
          if (el) {
            const y = el.getBoundingClientRect().top + window.scrollY + offset;
            window.scrollTo({ top: Math.max(y, 0), behavior: "smooth" });
          }
        }
      }
    },
    [lenis]
  );

  const scrollToTop = useCallback(
    (options?: { duration?: number }) => {
      scrollTo(0, { offset: 0, ...options });
    },
    [scrollTo]
  );

  const scrollToSection = useCallback(
    (sectionId: string, options?: { offset?: number; duration?: number }) => {
      const id = sectionId.replace("#", "");
      const section = document.getElementById(id);
      if (!section) return;

      // Land on the section's heading, not the top of its box: sections have different top padding (and Contact
      // centres its content in a full-height box), so aligning the box left a different empty band under the
      // header for each link
      const anchor = section.querySelector<HTMLElement>("h2") ?? section;
      // (clamped to the page, so a section near the bottom doesn't ask for more scroll than there is)
      const targetY = () =>
        Math.min(
          document.documentElement.scrollHeight - window.innerHeight,
          Math.max(0, pageTop(anchor) - headerBottom() - headingGap() + (options?.offset ?? 0)),
        );

      if (!lenis) {
        window.scrollTo({ top: targetY(), behavior: "smooth" });
        return;
      }
      lenis.scrollTo(targetY(), {
        ...(options?.duration != null ? { duration: options.duration } : {}),
        // Images and sections above can finish loading during the scroll and push the heading down: settle on
        // where it ended up
        onComplete: () => {
          const y = targetY();
          if (Math.abs(window.scrollY - y) > 2) lenis.scrollTo(y, { duration: 0.4 });
        },
      });
    },
    [lenis]
  );

  return { scrollTo, scrollToTop, scrollToSection, lenis };
}
