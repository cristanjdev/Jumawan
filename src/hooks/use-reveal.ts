import { useReducedMotion, type TargetAndTransition } from "framer-motion";
import { useEffect, useState } from "react";
import { observeReveal } from "@/lib/reveal";
import { REVEAL_EASE } from "@/lib/section-ui";

/** Where an element starts before it reveals (it always fades in from 0 too) */
type RevealFrom = {
  x?: number;
  y?: number;
  scale?: number;
  rotate?: number;
  rotateX?: number;
  rotateY?: number;
  clipPath?: string;
  /** Not animated: set once so 3D turns have depth */
  transformPerspective?: number;
  /** Not animated: the side a swing hinges on (0 = left) */
  originX?: number;
};

/**
 * Entrance styles. Everything but `wipe` moves only transform and opacity, which the GPU composites, so a
 * reveal never makes the page re-layout or repaint while it plays.
 */
export const REVEAL_PRESETS = {
  /** Fade up a little: headings and plain blocks */
  up: { y: 20 },
  /** Slide in from the left / right */
  left: { x: -56 },
  right: { x: 56 },
  /** Rise while tipping back from a slight 3D lean, like a card being dealt onto the table */
  tilt: { y: 28, rotateX: 16, transformPerspective: 1200 },
  /** Swing open from the left edge, like a page turning */
  swing: { x: -16, rotateY: 14, transformPerspective: 1400, originX: 0 },
  /** Grow in from slightly smaller */
  zoom: { scale: 0.9 },
  /** Grow in while turning slightly, settling into place (for something round, like the tools orbit) */
  spin: { scale: 0.86, rotate: -10 },
  /** Rise with a slight grow */
  lift: { y: 26, scale: 0.96 },
  /** Uncover left to right (clip-path: use on one element, e.g. a photo) */
  wipe: { clipPath: "inset(0% 100% 0% 0%)", scale: 1.04 },
} satisfies Record<string, RevealFrom>;

export type RevealPreset = keyof typeof REVEAL_PRESETS;

const AT_REST = { x: 0, y: 0, scale: 1, rotate: 0, rotateX: 0, rotateY: 0, clipPath: "inset(0% 0% 0% 0%)" } as const;

export interface RevealOptions {
  /** Entrance style (default `up`) */
  preset?: RevealPreset;
  /** Shorthand for a custom fade-up: how far below its place it starts, in px (overrides the preset) */
  y?: number;
  /** Shorthand: starting scale, with `y` */
  scale?: number;
  duration?: number;
  /** Delay after it crosses the trigger line, on top of the shared stagger */
  delay?: number;
}

/**
 * An entrance that starts when this element (not its whole section) reaches the trigger line in `lib/reveal`.
 * Spread the result onto a motion element: `const r = useReveal({ preset: "left" }); <motion.li {...r} />`.
 */
export function useReveal({ preset = "up", y, scale, duration = 0.95, delay = 0 }: RevealOptions = {}) {
  const reduce = useReducedMotion();
  const [node, setNode] = useState<Element | null>(null);
  const [stagger, setStagger] = useState<number | null>(null);

  const from: RevealFrom = y !== undefined || scale !== undefined ? { y: y ?? 0, scale: scale ?? 1 } : REVEAL_PRESETS[preset];
  // Chrome counts an element's own clip-path when deciding whether it's on screen, so one clipped shut (wipe)
  // would never count as visible and never reveal: watch its parent, which sits in the same place, instead
  const clips = !reduce && "clipPath" in from;

  useEffect(() => {
    if (!node) return;
    return observeReveal(clips ? (node.parentElement ?? node) : node, setStagger);
  }, [node, clips]);
  const { transformPerspective, originX, ...moving } = from;
  const fixed = { ...(transformPerspective ? { transformPerspective } : {}), ...(originX !== undefined ? { originX } : {}) };

  // Reduced motion: a plain fade, nothing moves
  const hidden: TargetAndTransition = reduce ? { opacity: 0 } : { opacity: 0, ...moving, ...fixed };
  const rest: Record<string, number | string> = {};
  if (!reduce) for (const key of Object.keys(moving) as (keyof typeof AT_REST)[]) rest[key] = AT_REST[key];

  const animate: TargetAndTransition =
    stagger === null
      ? hidden
      : {
          opacity: 1,
          ...rest,
          ...fixed,
          transition: reduce ? { duration: 0.3 } : { duration, delay: delay + stagger, ease: REVEAL_EASE },
          transitionEnd: {
            // Once settled, leave nothing behind: a kept perspective() would hold the element on its own GPU
            // layer for good, and a kept clip-path would cut off shadows, outlines and hover zooms
            ...(transformPerspective ? { transformPerspective: 0 } : {}),
            ...("clipPath" in rest ? { clipPath: "none" } : {}),
          },
        };

  return {
    ref: setNode,
    initial: hidden,
    animate,
    /** True once it has crossed the line, for content that runs its own entrance */
    shown: stagger !== null,
    /** Seconds until the reveal starts (its delay plus the shared stagger) */
    startDelay: delay + (stagger ?? 0),
  };
}
