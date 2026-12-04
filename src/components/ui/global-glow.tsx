import { motion, useScroll, useTransform } from "framer-motion";
import { useMotionBudget } from "@/stores/usePerformanceStore";

/**
 * The cyan-blue haze along the bottom of the screen, fading in once the hero is scrolled past.
 *
 * It sits over the whole page while scrolling, so it is kept to one plain layer: both gradients are drawn on a
 * single element whose fade-out at the top is built into the gradients. An earlier version faded two pulsing
 * layers out with a CSS mask, and re-blending that mask every frame halved the frame rate on laptop GPUs.
 */
const GLOW =
  // the haze, already fading out towards the top
  "linear-gradient(to top, rgba(14,116,144,0.21) 0%, rgba(17,105,130,0.13) 25%, rgba(21,94,117,0.07) 50%, rgba(21,94,117,0.018) 75%, transparent 100%)," +
  // a wide blue ellipse just below the bottom edge
  "radial-gradient(70% 67% at 50% calc(100% - 20px), rgba(29,78,216,0.25), rgba(29,78,216,0.12) 45%, rgba(29,78,216,0.04) 75%, transparent)";

export const GlobalGlow = () => {
    const { tier, rich } = useMotionBudget();
    const { scrollY } = useScroll();

    // Start fading in after 50% of the viewport height (mid-Hero)
    // Fully visible by 120% of viewport (start of About).
    // Driven by motion values so scrolling never re-renders React.
    const progress = useTransform(scrollY, (latest) => {
        const vh = window.innerHeight;
        const start = vh * 0.5;
        const end = vh * 1.2;
        return Math.min(1, Math.max(0, (latest - start) / (end - start)));
    });
    const y = useTransform(progress, (p) => 100 - p * 100);

    if (tier === "low") return null;

    return (
        <motion.div
            className="fixed inset-x-0 bottom-0 z-50 pointer-events-none h-[160px] md:h-[240px] w-full"
            style={{ opacity: progress, y }}
        >
            {/* The slow breathing is only an opacity change on this one layer, so the GPU does it without repainting */}
            <div
                className={`absolute inset-0 ${rich ? "animate-pulse" : ""}`}
                style={{ backgroundImage: GLOW, animationDuration: "5s" }}
            />
        </motion.div>
    );
};
