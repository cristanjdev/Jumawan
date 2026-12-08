import { useLenis } from "lenis/react";
import { useEffect } from "react";

type LenisWithClasses = {
  isStopped: boolean;
  isLocked: boolean;
  updateClassName: () => void;
  cleanUpClassName: () => void;
};

/**
 * Lenis rewrites `<html>`'s class list each time a scroll starts and ends (`lenis-scrolling`, `lenis-smooth`).
 * Any class change on `<html>` restyles every element on the page (~3,300 here), which shows as a hitch the
 * moment you start scrolling and again when you stop. This keeps only the classes that matter and change
 * rarely: `lenis`, plus `lenis-stopped` / `lenis-locked` while a modal holds the page. Each is toggled on its
 * own, and only when it actually changes.
 */
export function LenisRootClasses() {
  const lenis = useLenis() as unknown as LenisWithClasses | undefined;

  useEffect(() => {
    if (!lenis) return;
    const root = document.documentElement;
    const apply = () => {
      root.classList.toggle("lenis", true);
      root.classList.toggle("lenis-stopped", lenis.isStopped);
      root.classList.toggle("lenis-locked", lenis.isLocked);
      // toggle(token, force) leaves the attribute alone when nothing changes; remove() always rewrites it
      for (const stale of ["lenis-scrolling", "lenis-smooth", "lenis-autoToggle"]) {
        if (root.classList.contains(stale)) root.classList.remove(stale);
      }
    };
    const original = lenis.updateClassName;
    lenis.updateClassName = apply;
    apply();
    return () => {
      lenis.updateClassName = original;
    };
  }, [lenis]);

  return null;
}
