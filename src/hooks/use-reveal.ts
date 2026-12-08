import { useReducedMotion, type TargetAndTransition } from "framer-motion";
import { useEffect, useState } from "react";
import { observeReveal } from "@/lib/reveal";
import { REVEAL_EASE } from "@/lib/section-ui";

export interface RevealOptions {
  /** How far below its place it starts, in px */
  y?: number;
  /** Starting scale (1 = none) */
  scale?: number;
  duration?: number;
  /** Delay after it crosses the trigger line, on top of the shared stagger */
  delay?: number;
}

/**
 * Fade-up that starts when this element (not its whole section) reaches the trigger line in `lib/reveal`.
 * Spread the result onto a motion element: `const r = useReveal(); <motion.li {...r} />`.
 */
export function useReveal({ y = 20, scale = 1, duration = 0.95, delay = 0 }: RevealOptions = {}) {
  const reduce = useReducedMotion();
  const [node, setNode] = useState<Element | null>(null);
  const [stagger, setStagger] = useState<number | null>(null);

  useEffect(() => (node ? observeReveal(node, setStagger) : undefined), [node]);

  const hidden: TargetAndTransition = { opacity: 0, y: reduce ? 0 : y, scale: reduce ? 1 : scale };
  const animate: TargetAndTransition =
    stagger === null
      ? hidden
      : {
          opacity: 1,
          y: 0,
          scale: 1,
          transition: reduce ? { duration: 0.3 } : { duration, delay: delay + stagger, ease: REVEAL_EASE },
        };

  return { ref: setNode, initial: hidden, animate };
}
