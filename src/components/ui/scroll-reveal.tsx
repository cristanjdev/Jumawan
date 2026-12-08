"use client";

import { motion, type Variants } from "framer-motion";
import type { ReactNode } from "react";

type RevealDirection = "up" | "down" | "left" | "right" | "fade";

interface ScrollRevealProps {
  children: ReactNode;
  direction?: RevealDirection;
  delay?: number;
  duration?: number;
  distance?: number;
  className?: string;
  once?: boolean;
  amount?: number;
  /** If true, uses stagger container variant instead of single item */
  stagger?: boolean;
  staggerDelay?: number;
}

const getVariants = (
  direction: RevealDirection,
  distance: number,
  duration: number
): Variants => {
  const axis: Record<RevealDirection, { x?: number; y?: number }> = {
    up: { y: distance },
    down: { y: -distance },
    left: { x: distance },
    right: { x: -distance },
    fade: {},
  };

  return {
    hidden: {
      opacity: 0,
      ...axis[direction],
    },
    visible: {
      opacity: 1,
      x: 0,
      y: 0,
      transition: {
        duration,
        ease: [0.16, 1, 0.3, 1],
      },
    },
  };
};

export function ScrollReveal({
  children,
  direction = "up",
  delay = 0.16,
  duration = 0.95,
  distance = 20,
  className,
  once = true,
  amount = 0.2,
  stagger = false,
  staggerDelay,
}: ScrollRevealProps) {
  if (stagger) {
    const containerVariants: Variants = {
      hidden: { opacity: 0 },
      visible: {
        opacity: 1,
        transition: {
          staggerChildren: staggerDelay ?? 0.15,
          delayChildren: delay,
        },
      },
    };

    return (
      <motion.div
        initial="hidden"
        whileInView="visible"
        viewport={{ once, amount, margin: "0px 0px -120px 0px" }}
        variants={containerVariants}
        className={className}
      >
        {children}
      </motion.div>
    );
  }

  const variants = getVariants(direction, distance, duration);

  return (
    <motion.div
      initial="hidden"
      whileInView="visible"
      viewport={{ once, amount, margin: "0px 0px -120px 0px" }}
      variants={variants}
      transition={{ delay }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/** Child item for use inside a stagger ScrollReveal container */
export function ScrollRevealItem({
  children,
  direction = "up",
  distance = 20,
  duration = 0.9,
  className,
}: {
  children: ReactNode;
  direction?: RevealDirection;
  distance?: number;
  duration?: number;
  className?: string;
}) {
  const variants = getVariants(direction, distance, duration);

  return (
    <motion.div variants={variants} className={className}>
      {children}
    </motion.div>
  );
}
