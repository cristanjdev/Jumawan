import { motion, type HTMLMotionProps } from "framer-motion";
import { forwardRef, useMemo, type ForwardedRef } from "react";
import { useReveal, type RevealOptions } from "@/hooks/use-reveal";

function mergeRefs<T>(a: (el: T | null) => void, b: ForwardedRef<T>) {
  return (el: T | null) => {
    a(el);
    if (typeof b === "function") b(el);
    else if (b) b.current = el;
  };
}

/**
 * A `motion.div` that plays its entrance on its own once it's well inside the screen (see `hooks/use-reveal`
 * and `lib/reveal`). Takes every motion.div prop, plus `preset` (up, left, right, tilt, swing, zoom, spin, lift,
 * wipe), `duration` and `delay`.
 */
export const Reveal = forwardRef<HTMLDivElement, HTMLMotionProps<"div"> & RevealOptions>(function Reveal(
  { preset, y, scale, duration, delay, ...props },
  forwarded,
) {
  const { ref, initial, animate } = useReveal({ preset, y, scale, duration, delay });
  const setRef = useMemo(() => mergeRefs<HTMLDivElement>(ref, forwarded), [ref, forwarded]);
  return <motion.div ref={setRef} initial={initial} animate={animate} {...props} />;
});
