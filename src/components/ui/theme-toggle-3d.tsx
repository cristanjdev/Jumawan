import { motion, useReducedMotion } from "framer-motion";
import { Moon, Sun } from "lucide-react";
import { useThemeStore } from "@/stores/useThemeStore";
import { cn } from "@/lib/utils";

interface ThemeToggle3DProps {
  className?: string;
}

/**
 * Plain single-icon Light/Dark toggle (no pill track or circle container)
 * with a crisp 3D flip (`rotateY`) transition between Moon and Sun.
 */
export function ThemeToggle3D({ className }: ThemeToggle3DProps) {
  const { theme, toggleTheme } = useThemeStore();
  const reduceMotion = Boolean(useReducedMotion());
  const isDark = theme === "dark";

  const spring = reduceMotion
    ? { duration: 0.14 }
    : { type: "spring" as const, stiffness: 320, damping: 24, mass: 0.85 };

  return (
    <button
      type="button"
      data-theme-toggle=""
      onClick={toggleTheme}
      aria-label={`Switch to ${isDark ? "light" : "dark"} mode`}
      title={`Switch to ${isDark ? "light" : "dark"} mode`}
      className={cn(
        "group relative inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full bg-transparent text-foreground/75 transition-colors duration-200 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        className,
      )}
      style={{ perspective: "240px" }}
    >
      <motion.span
        aria-hidden="true"
        initial={false}
        animate={{ rotateY: isDark ? 180 : 0 }}
        whileTap={reduceMotion ? undefined : { scale: 0.88 }}
        transition={spring}
        className="relative block h-5 w-5"
        style={{ transformStyle: "preserve-3d" }}
      >
        <span
          className="absolute inset-0 flex items-center justify-center"
          style={{
            backfaceVisibility: "hidden",
            WebkitBackfaceVisibility: "hidden",
            transform: "rotateY(0deg)",
          }}
        >
          <Moon className="h-5 w-5 transition-transform duration-200 group-hover:scale-110" strokeWidth={1.9} />
        </span>

        <span
          className="absolute inset-0 flex items-center justify-center"
          style={{
            backfaceVisibility: "hidden",
            WebkitBackfaceVisibility: "hidden",
            transform: "rotateY(180deg)",
          }}
        >
          <Sun className="h-5 w-5 transition-transform duration-200 group-hover:scale-110" strokeWidth={1.9} />
        </span>
      </motion.span>
    </button>
  );
}
