"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Reveal } from "@/components/ui/reveal";
import { useReveal } from "@/hooks/use-reveal";
import { observeReveal } from "@/lib/reveal";
import {
  BookOpen,
  Cable,
  KeyRound,
  Lightbulb,
  LocateFixed,
  MessagesSquare,
  Nfc,
  QrCode,
  ScanEye,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { useSkillStore, type SkillCategory } from "@/stores/useSkillStore";
import { useSmoothScroll } from "@/hooks/use-smooth-scroll";
import { useChatStore } from "@/components/chatbot/chat-store";
import { useTechIcon } from "@/hooks/use-tech-icon";
import { cn } from "@/lib/utils";

// Skills that are not a product have no logo, so they get a symbol that says what they are. Each symbol is used for
// one skill only; a skill with neither a logo nor an entry here gets its own initial, never a shared placeholder.
// Names the list used earlier are kept too, so a page that still holds them in memory shows the right symbol.
const SYMBOLS: Record<string, LucideIcon> = {
  "logins & permissions": KeyRound,
  "access control": KeyRound,
  permissions: KeyRound,
  "chat assistants": MessagesSquare,
  "chat helper": MessagesSquare,
  chatbot: MessagesSquare,
  "smart suggestions": Lightbulb,
  suggestions: Lightbulb,
  "photo recognition": ScanEye,
  recognition: ScanEye,
  "qr codes": QrCode,
  "real-time updates": Zap,
  "real-time": Zap,
  rfid: Nfc,
  gps: LocateFixed,
  websockets: Cable,
  documentation: BookOpen,
};

// Logos that only come as a single-colour file: drawn through a mask so they can carry the brand colour
const TINTED_LOGOS: Record<string, { src: string; color: string }> = {
  groq: { src: "https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@latest/icons/groq.svg", color: "#F55036" },
};

// A thin edge keeps white logos (Vercel, GitHub) and pale ones (React) visible on the light theme, and black ones (Next.js) on the dark
const LOGO_EDGE =
  "[filter:drop-shadow(0_0_0.5px_rgba(15,23,42,0.9))_drop-shadow(0_0_1px_rgba(15,23,42,0.45))] dark:[filter:drop-shadow(0_0_1.5px_rgba(255,255,255,0.85))]";

const DEPTH_STOPS_DESKTOP = [
  { xPct: 0, scale: 1, opacity: 1 },
  { xPct: 94, scale: 0.78, opacity: 0.7 },
  { xPct: 166, scale: 0.58, opacity: 0.38 },
  { xPct: 224, scale: 0.44, opacity: 0 },
] as const;

// On phones, keep adjacent cards slightly closer and higher-contrast so both left & right neighbors clearly peek in
const DEPTH_STOPS_MOBILE = [
  { xPct: 0, scale: 1, opacity: 1 },
  { xPct: 95, scale: 0.84, opacity: 0.78 },
  { xPct: 172, scale: 0.64, opacity: 0.35 },
  { xPct: 230, scale: 0.48, opacity: 0 },
] as const;

const TURN_SLIDE_MS = 780; // Lenis-matched weighted slide duration (avoids instant snapping)
const AUTOPLAY_DELAY_MS = 4500; // Matches Projects & Certificates rest interval between slides
const AUTOPLAY_SLIDE_MS = 1100; // Matches Projects & Certificates smooth glide duration
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOutQuart = (t: number) => 1 - Math.pow(1 - t, 4);

/** Continuous visual depth pose for any float offset relative to the centered active card */
function sampleSlotPose(offset: number, compact = false) {
  const stops = compact ? DEPTH_STOPS_MOBILE : DEPTH_STOPS_DESKTOP;
  const abs = Math.min(3, Math.abs(offset));
  const sign = offset < 0 ? -1 : 1;
  const lo = Math.floor(abs);
  const hi = Math.min(3, lo + 1);
  const t = abs - lo;
  const a = stops[lo];
  const b = stops[hi];

  return {
    xPct: sign * (a.xPct + (b.xPct - a.xPct) * t),
    scale: a.scale + (b.scale - a.scale) * t,
    opacity: a.opacity + (b.opacity - a.opacity) * t,
    zIndex: Math.max(0, Math.round(30 - abs * 10)),
  };
}

/** Deterministic pseudo-random helper [0, 1) so initial float velocities feel organic and reproducible */
function seededUnit(seed: number) {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

interface MotionImpulse {
  /** Horizontal impulse from carousel dragging / left-right scrolling */
  dx: number;
  /** Vertical impulse from top-bottom page scrolling */
  dy: number;
  tick: number;
}

interface FloatingBody {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  va: number;
  phase: number;
  driftRate: number;
}

interface OrbitMetrics {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

/** Responsive elliptical/circular orbit sized to fit cleanly inside any card viewport */
function computeOrbitMetrics(width: number, height: number, tokenSize: number): OrbitMetrics {
  const cx = width / 2;
  const cy = height / 2;
  const pad = tokenSize / 2 + 6;
  const rx = Math.max(24, Math.min(width * 0.41, width / 2 - pad));
  const ry = Math.max(24, Math.min(height * 0.39, height / 2 - pad));
  return { cx, cy, rx, ry };
}

function SkillGlyph({ skill, iconFor }: { skill: string; iconFor: (tech: string) => string | undefined }) {
  const icon = iconFor(skill);
  const tinted = TINTED_LOGOS[skill.toLowerCase()];
  const Glyph = SYMBOLS[skill.toLowerCase()];

  if (icon) {
    return (
      <img
        src={icon}
        alt=""
        loading="lazy"
        decoding="async"
        draggable={false}
        className={`h-7 w-7 shrink-0 object-contain sm:h-8 sm:w-8 ${LOGO_EDGE}`}
      />
    );
  }
  if (tinted) {
    return (
      <span
        aria-hidden
        className="h-7 w-7 shrink-0 sm:h-8 sm:w-8"
        style={{
          backgroundColor: tinted.color,
          WebkitMaskImage: `url(${tinted.src})`,
          maskImage: `url(${tinted.src})`,
          WebkitMaskSize: "contain",
          maskSize: "contain",
          WebkitMaskRepeat: "no-repeat",
          maskRepeat: "no-repeat",
          WebkitMaskPosition: "center",
          maskPosition: "center",
        }}
      />
    );
  }
  if (Glyph) {
    return <Glyph aria-hidden className="h-7 w-7 shrink-0 text-cyan-600 dark:text-cyan-300 sm:h-8 sm:w-8" strokeWidth={1.8} />;
  }
  return (
    <span
      aria-hidden
      className="flex h-7 w-7 shrink-0 items-center justify-center text-sm font-bold leading-none text-cyan-700 dark:text-cyan-300 sm:h-8 sm:w-8"
    >
      {skill.charAt(0).toUpperCase()}
    </span>
  );
}

/**
 * Responsive zero-gravity icon playground inside each card:
 * - Unhovered: icons float freely, bounce off bounds & each other, and react to both vertical & horizontal scrolling/dragging.
 * - Hovered: icons smoothly pull into a responsive circular orbit and revolve around a clean center readout.
 * - Specific icon hovered: the ring gently pauses, the icon lifts, and its name displays dead-center inside the ring.
 */
function FloatingSkillField({
  skills,
  iconFor,
  organized,
  interactive,
  running,
  reduceMotion,
  motionImpulseRef,
  seedOffset,
  hoveredSkill,
  onHoverSkill,
}: {
  skills: string[];
  iconFor: (tech: string) => string | undefined;
  organized: boolean;
  interactive: boolean;
  running: boolean;
  reduceMotion: boolean;
  motionImpulseRef: MutableRefObject<MotionImpulse>;
  seedOffset: number;
  hoveredSkill: string | null;
  onHoverSkill: (skill: string | null) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const posRefs = useRef<(HTMLDivElement | null)[]>([]);
  const bodiesRef = useRef<FloatingBody[]>([]);
  const sizeRef = useRef({ width: 0, height: 0, tokenSize: 44 });
  const orbitRef = useRef<OrbitMetrics>({ cx: 0, cy: 0, rx: 0, ry: 0 });
  const orbitAngleRef = useRef(-Math.PI / 2);
  const orbitSpeedRef = useRef(0);
  const orbitBlendRef = useRef(0);
  const organizedRef = useRef(organized);
  const wasOrganizedRef = useRef(organized);
  const hoveredSkillRef = useRef<string | null>(hoveredSkill);
  const keyboardFocusRef = useRef<string | null>(null);
  const lastImpulseTickRef = useRef(motionImpulseRef.current.tick);
  const fluidCurrentRef = useRef({ vx: 0, vy: 0 });
  const initializedRef = useRef(false);
  const [orbitVisual, setOrbitVisual] = useState<OrbitMetrics>({ cx: 0, cy: 0, rx: 0, ry: 0 });

  useEffect(() => {
    organizedRef.current = organized;
  }, [organized]);

  useEffect(() => {
    hoveredSkillRef.current = hoveredSkill;
  }, [hoveredSkill]);

  const applyTransforms = useCallback(() => {
    const bodies = bodiesRef.current;
    const { tokenSize } = sizeRef.current;
    const half = tokenSize / 2;

    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      const posEl = posRefs.current[i];
      // Position and tilt go on the icon's own GPU layer in one transform. Tilting an element inside the layer
      // instead made the GPU repaint every icon (and its glow) on every frame the icons turned, which they all
      // do while the page scrolls.
      if (posEl) {
        posEl.style.transform = `translate3d(${(b.x - half).toFixed(2)}px, ${(b.y - half).toFixed(2)}px, 0) rotate(${b.angle.toFixed(2)}deg)`;
      }
    }
  }, []);

  const syncLayout = useCallback(
    (width: number, height: number) => {
      if (width <= 0 || height <= 0) return;
      const tokenSize = width < 235 ? 38 : 44;
      sizeRef.current = { width, height, tokenSize };
      const metrics = computeOrbitMetrics(width, height, tokenSize);
      orbitRef.current = metrics;
      setOrbitVisual((prev) =>
        Math.abs(prev.cx - metrics.cx) < 0.5 &&
        Math.abs(prev.cy - metrics.cy) < 0.5 &&
        Math.abs(prev.rx - metrics.rx) < 0.5 &&
        Math.abs(prev.ry - metrics.ry) < 0.5
          ? prev
          : metrics,
      );

      const radius = tokenSize / 2;
      const pad = 6;
      const count = Math.max(1, skills.length);

      if (!initializedRef.current || bodiesRef.current.length !== skills.length) {
        bodiesRef.current = skills.map((_, i) => {
          const s = seedOffset * 31 + i * 7 + 1;
          const baseTheta = -Math.PI / 2 + (i / count) * Math.PI * 2;
          const ringX = metrics.cx + metrics.rx * Math.cos(baseTheta);
          const ringY = metrics.cy + metrics.ry * Math.sin(baseTheta);
          const dirAngle = seededUnit(s) * Math.PI * 2;
          const speed = 22 + seededUnit(s + 1) * 24;
          const scatterX = reduceMotion ? 0 : (seededUnit(s + 2) - 0.5) * Math.min(76, width * 0.28);
          const scatterY = reduceMotion ? 0 : (seededUnit(s + 3) - 0.5) * Math.min(58, height * 0.3);
          return {
            x: Math.max(radius + pad, Math.min(width - radius - pad, ringX + scatterX)),
            y: Math.max(radius + pad, Math.min(height - radius - pad, ringY + scatterY)),
            vx: Math.cos(dirAngle) * speed,
            vy: Math.sin(dirAngle) * speed,
            angle: reduceMotion ? 0 : (seededUnit(s + 4) - 0.5) * 24,
            va: (seededUnit(s + 5) - 0.5) * 22,
            phase: seededUnit(s + 6) * Math.PI * 2,
            driftRate: 0.7 + seededUnit(s + 7) * 0.8,
          };
        });
        initializedRef.current = true;
      } else {
        bodiesRef.current.forEach((body, i) => {
          if (reduceMotion) {
            const theta = orbitAngleRef.current + (i / count) * Math.PI * 2;
            body.x = metrics.cx + metrics.rx * Math.cos(theta);
            body.y = metrics.cy + metrics.ry * Math.sin(theta);
            body.angle = 0;
          } else {
            body.x = Math.max(radius + pad, Math.min(width - radius - pad, body.x));
            body.y = Math.max(radius + pad, Math.min(height - radius - pad, body.y));
          }
        });
      }

      applyTransforms();
    },
    [skills, seedOffset, reduceMotion, applyTransforms],
  );

  // Measure container responsively
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      syncLayout(el.clientWidth || rect.width, el.clientHeight || rect.height);
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [syncLayout]);

  // Physics loop (only runs while visible in viewport and tab is active)
  useEffect(() => {
    if (reduceMotion) {
      const { cx, cy, rx, ry } = orbitRef.current;
      const count = Math.max(1, bodiesRef.current.length);
      bodiesRef.current.forEach((b, i) => {
        const theta = orbitAngleRef.current + (i / count) * Math.PI * 2;
        b.x = cx + rx * Math.cos(theta);
        b.y = cy + ry * Math.sin(theta);
        b.angle = 0;
      });
      applyTransforms();
      return;
    }

    if (!running) return;

    let rafId = 0;
    let lastTime = performance.now();

    const slot = containerRef.current?.closest<HTMLElement>("[data-skill-slot]");

    const step = (now: number) => {
      const dt = Math.min(0.032, Math.max(0.004, (now - lastTime) / 1000));
      lastTime = now;

      // A card parked out of sight (the outermost slots are fully transparent) skips the physics until it slides in
      if (slot && Number(slot.style.opacity || 1) < 0.02) {
        rafId = requestAnimationFrame(step);
        return;
      }

      const bodies = bodiesRef.current;
      const { width, height, tokenSize } = sizeRef.current;
      const { cx, cy, rx, ry } = orbitRef.current;

      if (bodies.length > 0 && width > 0 && height > 0) {
        const isOrganized = organizedRef.current;
        const justReleased = wasOrganizedRef.current && !isOrganized;
        wasOrganizedRef.current = isOrganized;

        // Continuously blend between free float (0) and revolving circular orbit (1) so hover never snaps
        const blendTarget = isOrganized ? 1 : 0;
        const blendRate = isOrganized ? 3.6 : 4.8;
        orbitBlendRef.current += (blendTarget - orbitBlendRef.current) * (1 - Math.exp(-blendRate * dt));
        if (Math.abs(blendTarget - orbitBlendRef.current) < 0.002) orbitBlendRef.current = blendTarget;
        const blend = orbitBlendRef.current;

        // Smoothly ramp orbital speed up as the ring forms, and softly decelerate to pause on icon hover
        if (blend > 0.01) {
          const targetSpeed = hoveredSkillRef.current ? 0 : 0.34 * blend;
          orbitSpeedRef.current += (targetSpeed - orbitSpeedRef.current) * (1 - Math.exp(-4.5 * dt));
          orbitAngleRef.current += orbitSpeedRef.current * dt;
        } else {
          orbitSpeedRef.current *= Math.exp(-6 * dt);
        }

        // Smoothly buffer horizontal/vertical scroll & drag impulses like a fluid current (no harsh instant jolts)
        const impulse = motionImpulseRef.current;
        if (impulse.tick !== lastImpulseTickRef.current) {
          lastImpulseTickRef.current = impulse.tick;
          fluidCurrentRef.current.vx = Math.max(-120, Math.min(120, fluidCurrentRef.current.vx + impulse.dx * 2.2));
          fluidCurrentRef.current.vy = Math.max(-120, Math.min(120, fluidCurrentRef.current.vy - impulse.dy * 2.0));
        }
        const current = fluidCurrentRef.current;
        const currentDecay = Math.exp(-4.5 * dt);
        current.vx *= currentDecay;
        current.vy *= currentDecay;
        const hasCurrent = Math.abs(current.vx) > 0.3 || Math.abs(current.vy) > 0.3;

        const radius = tokenSize / 2;
        const minX = radius + 6;
        const maxX = Math.max(minX, width - radius - 6);
        const minY = radius + 6;
        const maxY = Math.max(minY, height - radius - 6);
        const minDist = tokenSize + 6;
        const count = bodies.length;

        for (let i = 0; i < count; i++) {
          const b = bodies[i];
          const theta = orbitAngleRef.current + (i / count) * Math.PI * 2;

          if (isOrganized) {
            // Soft, seamless pull from free-floating trajectories onto the revolving elliptical ring
            const targetX = cx + rx * Math.cos(theta);
            const targetY = cy + ry * Math.sin(theta);
            const tvx = -rx * Math.sin(theta) * orbitSpeedRef.current;
            const tvy = ry * Math.cos(theta) * orbitSpeedRef.current;

            const pullStrength = 0.25 + 0.75 * blend;
            const springK = (34 + 62 * blend) * pullStrength;
            const damping = Math.exp(-(6.5 + 5.5 * blend) * dt);
            b.vx = tvx + (b.vx - tvx + (targetX - b.x) * springK * dt) * damping;
            b.vy = tvy + (b.vy - tvy + (targetY - b.y) * springK * dt) * damping;
            b.x += b.vx * dt;
            b.y += b.vy * dt;
            b.angle *= Math.exp(-5.5 * dt);
            b.va *= Math.exp(-6 * dt);

            if (Math.abs(b.angle) < 0.08) b.angle = 0;
          } else {
            // Gentle tangential drift off the orbit back into free zero-G float
            if (justReleased && blend > 0.15) {
              const tangentAngle = theta + Math.PI / 2 + (i % 2 === 0 ? 0.22 : -0.22);
              const push = (22 + (i % 3) * 8) * blend;
              b.vx = b.vx * 0.55 + Math.cos(tangentAngle) * push;
              b.vy = b.vy * 0.55 + Math.sin(tangentAngle) * push;
              b.va += (i % 2 === 0 ? 1 : -1) * (8 + (i % 4) * 3) * blend;
            }

            // React smoothly to both top/bottom page scroll and left/right carousel drag/scroll via buffered fluid current
            if (hasCurrent) {
              const factor = 0.75 + (i % 4) * 0.2;
              b.vx += current.vx * 3.2 * factor * dt;
              b.vy += current.vy * 3.2 * factor * dt;
              b.vx += Math.cos(b.phase + i) * Math.abs(current.vy) * 0.9 * dt;
              b.vy += Math.sin(b.phase + i) * Math.abs(current.vx) * 0.9 * dt;
              const mag = Math.hypot(current.vx, current.vy);
              b.va += (i % 2 === 0 ? 1 : -1) * Math.min(26, mag * 0.65) * dt;
            }

            // Gentle ambient zero-G drift so icons stay smoothly alive
            const t = now * 0.001 * b.driftRate + b.phase;
            b.vx += Math.cos(t) * 14 * dt;
            b.vy += Math.sin(t * 0.85) * 14 * dt;

            // Soft air resistance + gentle speed clamp
            const drag = Math.exp(-0.55 * dt);
            b.vx *= drag;
            b.vy *= drag;
            b.va *= Math.exp(-0.9 * dt);

            const speed = Math.hypot(b.vx, b.vy);
            if (speed > 145) {
              const s = 145 / speed;
              b.vx *= s;
              b.vy *= s;
            } else if (speed < 16) {
              const boost = speed > 0.01 ? 16 / speed : 1;
              b.vx = speed > 0.01 ? b.vx * boost : Math.cos(t) * 18;
              b.vy = speed > 0.01 ? b.vy * boost : Math.sin(t) * 18;
            }

            b.x += b.vx * dt;
            b.y += b.vy * dt;
            b.angle = Math.max(-22, Math.min(22, b.angle + b.va * dt));

            // Elastic container wall bounce
            if (b.x < minX) {
              b.x = minX;
              b.vx = Math.abs(b.vx) * 0.85;
              b.va += (b.vy > 0 ? 1 : -1) * 4;
            } else if (b.x > maxX) {
              b.x = maxX;
              b.vx = -Math.abs(b.vx) * 0.85;
              b.va -= (b.vy > 0 ? 1 : -1) * 4;
            }

            if (b.y < minY) {
              b.y = minY;
              b.vy = Math.abs(b.vy) * 0.85;
              b.va -= (b.vx > 0 ? 1 : -1) * 4;
            } else if (b.y > maxY) {
              b.y = maxY;
              b.vy = -Math.abs(b.vy) * 0.85;
              b.va += (b.vx > 0 ? 1 : -1) * 4;
            }
          }
        }

        // Soft icon-to-icon elastic separation while floating (prevents overlapping clumps)
        if (!isOrganized) {
          for (let i = 0; i < count; i++) {
            for (let j = i + 1; j < count; j++) {
              const a = bodies[i];
              const b = bodies[j];
              const dx = b.x - a.x;
              const dy = b.y - a.y;
              const distSq = dx * dx + dy * dy;
              if (distSq > 0.001 && distSq < minDist * minDist) {
                const dist = Math.sqrt(distSq);
                const nx = dx / dist;
                const ny = dy / dist;
                const overlap = (minDist - dist) * 0.5;
                a.x -= nx * overlap;
                a.y -= ny * overlap;
                b.x += nx * overlap;
                b.y += ny * overlap;

                const rvx = b.vx - a.vx;
                const rvy = b.vy - a.vy;
                const relVel = rvx * nx + rvy * ny;
                if (relVel < 0) {
                  const impulseVal = -relVel * 0.82;
                  a.vx -= impulseVal * nx;
                  a.vy -= impulseVal * ny;
                  b.vx += impulseVal * nx;
                  b.vy += impulseVal * ny;
                }
              }
            }
          }
        }

        applyTransforms();
      }

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [running, reduceMotion, motionImpulseRef, applyTransforms]);

  const showOrbit = interactive && (organized || reduceMotion);

  return (
    <div
      ref={containerRef}
      role="list"
      aria-label="Technologies"
      className="relative mt-4 h-[13rem] w-full flex-1 sm:h-[14rem]"
    >
      {/* Subtle orbital ring guide that blooms in smoothly as icons curve into the circle */}
      {orbitVisual.rx > 0 && (
        <svg
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-0 h-full w-full transition-all duration-700 ease-out",
            showOrbit ? "scale-100 opacity-100" : "scale-90 opacity-0",
          )}
        >
          <ellipse
            cx={orbitVisual.cx}
            cy={orbitVisual.cy}
            rx={orbitVisual.rx}
            ry={orbitVisual.ry}
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            strokeDasharray="3 5"
            className="text-cyan-600/25 dark:text-cyan-400/25"
          />
        </svg>
      )}

      {/* Center-of-ring readout: displays hovered skill name cleanly without ever clipping card edges */}
      <div
        aria-live="polite"
        className={cn(
          "pointer-events-none absolute inset-0 flex items-center justify-center px-14 transition-opacity duration-500 ease-out",
          showOrbit ? "opacity-100" : "opacity-0",
        )}
      >
        <div className="max-w-[11rem] text-center">
          {hoveredSkill ? (
            <span className="inline-block rounded-full border border-cyan-500/35 bg-background/85 px-3 py-1 text-xs font-semibold tracking-tight text-foreground shadow-sm backdrop-blur-sm transition-all duration-300 dark:bg-card/85 sm:text-[13px]">
              {hoveredSkill}
            </span>
          ) : (
            <span className="text-[11px] font-medium tracking-wide text-muted-foreground/65 transition-opacity duration-300">
              <span className="hidden [@media(hover:hover)]:inline">Hover an icon</span>
              <span className="inline [@media(hover:hover)]:hidden">Tap an icon</span>
            </span>
          )}
        </div>
      </div>

      {skills.map((skill, i) => {
        const isHovered = interactive && hoveredSkill === skill;
        const isDimmed = interactive && Boolean(hoveredSkill) && !isHovered;

        return (
          <div
            key={skill}
            role="listitem"
            ref={(el) => {
              posRefs.current[i] = el;
            }}
            style={{ zIndex: isHovered ? 50 : 10 }}
            className="absolute left-0 top-0 will-change-transform"
          >
            <button
              type="button"
              tabIndex={interactive ? 0 : -1}
              aria-label={skill}
              onPointerEnter={(event) => {
                if (interactive && event.pointerType === "mouse") onHoverSkill(skill);
              }}
              onPointerLeave={(event) => {
                if (interactive && event.pointerType === "mouse" && hoveredSkill === skill) onHoverSkill(null);
              }}
              onFocus={(event) => {
                if (interactive && event.currentTarget.matches(":focus-visible")) {
                  keyboardFocusRef.current = skill;
                  onHoverSkill(skill);
                }
              }}
              onBlur={() => {
                if (keyboardFocusRef.current === skill) {
                  keyboardFocusRef.current = null;
                  if (interactive && hoveredSkill === skill) onHoverSkill(null);
                }
              }}
              onClick={(event) => {
                if (!interactive) return;
                event.stopPropagation();
                onHoverSkill(hoveredSkill === skill ? null : skill);
              }}
              className={cn(
                "flex h-11 w-11 items-center justify-center rounded-full bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                interactive ? "cursor-pointer" : "pointer-events-none",
              )}
            >
              <span
                className={cn(
                  "inline-flex items-center justify-center transition-[transform,opacity] duration-300 ease-out",
                  isHovered && "scale-125 opacity-100",
                  isDimmed && "scale-90 opacity-45",
                )}
              >
                <SkillGlyph skill={skill} iconFor={iconFor} />
              </span>
            </button>
          </div>
        );
      })}
    </div>
  );
}

function SkillCard({
  category,
  iconFor,
  titleSize,
  active,
  dragging,
  running,
  reduceMotion,
  motionImpulseRef,
  seedOffset,
  onSelect,
  onOrganizedChange,
}: {
  category: SkillCategory;
  iconFor: (tech: string) => string | undefined;
  titleSize: string;
  active: boolean;
  dragging: boolean;
  running: boolean;
  reduceMotion: boolean;
  motionImpulseRef: MutableRefObject<MotionImpulse>;
  seedOffset: number;
  onSelect: () => void;
  onOrganizedChange?: (organized: boolean) => void;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [organized, setOrganized] = useState(false);
  const [hoveredSkill, setHoveredSkill] = useState<string | null>(null);
  const pointerTypeRef = useRef("mouse");
  const hoverTimerRef = useRef(0);

  const clearHoverTimer = useCallback(() => {
    if (hoverTimerRef.current) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = 0;
    }
  }, []);

  useEffect(() => clearHoverTimer, [clearHoverTimer]);

  // Release organized state & tooltip when card moves off-center or while dragging
  useEffect(() => {
    if (!active || dragging) {
      clearHoverTimer();
      setOrganized(false);
      setHoveredSkill(null);
    }
  }, [active, dragging, clearHoverTimer]);

  // Let the parent carousel pause auto-scroll while the active card's orbital ring is open
  useEffect(() => {
    if (!active) return;
    onOrganizedChange?.(organized);
    return () => {
      onOrganizedChange?.(false);
    };
  }, [active, organized, onOrganizedChange]);

  // On touch screens, tapping outside releases the orbit back to floating
  useEffect(() => {
    if (!organized || pointerTypeRef.current === "mouse") return;
    const onOutside = (event: PointerEvent) => {
      if (!cardRef.current?.contains(event.target as Node)) {
        setOrganized(false);
        setHoveredSkill(null);
      }
    };
    document.addEventListener("pointerdown", onOutside);
    return () => document.removeEventListener("pointerdown", onOutside);
  }, [organized]);

  const canInteract = active && !dragging;

  return (
    <div
      ref={cardRef}
      onPointerDown={(event) => {
        pointerTypeRef.current = event.pointerType;
      }}
      onPointerEnter={(event) => {
        if (canInteract && event.pointerType === "mouse") {
          clearHoverTimer();
          // Brief hover-intent delay so passing cursors don't trigger an abrupt snap
          hoverTimerRef.current = window.setTimeout(() => {
            setOrganized(true);
          }, 120);
        }
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse") {
          clearHoverTimer();
          setHoveredSkill(null);
          hoverTimerRef.current = window.setTimeout(() => {
            setOrganized(false);
          }, 140);
        }
      }}
      onFocus={() => {
        if (canInteract) setOrganized(true);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) {
          setOrganized(false);
          setHoveredSkill(null);
        }
      }}
      onClick={() => {
        if (!active) {
          onSelect();
          return;
        }
        if (pointerTypeRef.current !== "mouse") {
          setOrganized((prev) => {
            if (prev) setHoveredSkill(null);
            return !prev;
          });
        }
      }}
      role={!active ? "button" : undefined}
      tabIndex={!active ? 0 : undefined}
      aria-label={!active ? `Focus ${category.title}` : undefined}
      onKeyDown={
        !active
          ? (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onSelect();
              }
            }
          : undefined
      }
      className={cn(
        "group/card relative h-full w-full select-none",
        !active && !dragging && "cursor-pointer rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
      )}
    >
      <article
        className={cn(
          "relative flex h-full min-h-[19.5rem] flex-col items-center text-center [container-type:inline-size] rounded-2xl border bg-card/60 px-4 py-5 [html[data-perf=high]_&]:bg-card/40 [html[data-perf=high]_&]:backdrop-blur-sm transition-all duration-500 ease-in-out sm:min-h-[22rem] sm:p-7",
          canInteract
            ? "border-border/60 shadow-sm [@media(hover:hover)]:hover:-translate-y-1 [@media(hover:hover)]:hover:border-cyan-400 [@media(hover:hover)]:hover:shadow-[0_0_14px_rgba(34,211,238,0.12)]"
            : "border-border/40",
          !active && !dragging && "hover:border-cyan-400/50",
        )}
      >
        <div className="flex w-full items-center justify-center gap-2 sm:gap-3 [container-type:inline-size]">
          <category.icon className={`h-5 w-5 shrink-0 sm:h-6 sm:w-6 ${category.color}`} strokeWidth={1.75} />
          <h3 className="min-w-0 truncate font-semibold leading-snug tracking-tight text-foreground" style={{ fontSize: titleSize }}>
            {category.title}
          </h3>
        </div>

        {category.description && (
          <p className="mt-2.5 text-[13px] leading-relaxed text-muted-foreground sm:mt-3 sm:text-sm">{category.description}</p>
        )}

        <FloatingSkillField
          skills={category.skills}
          iconFor={iconFor}
          organized={canInteract && organized}
          interactive={canInteract}
          running={running}
          reduceMotion={reduceMotion}
          motionImpulseRef={motionImpulseRef}
          seedOffset={seedOffset}
          hoveredSkill={hoveredSkill}
          onHoverSkill={(skill) => {
            setHoveredSkill(skill);
            if (skill && canInteract) setOrganized(true);
          }}
        />
      </article>
    </div>
  );
}

// What I build, in a tap-and-hold draggable stepped-scale carousel: drag or scroll left/right smoothly just like
// the Projects carousel, and floating icons inside every card react responsively to both horizontal & vertical motion.

export function SkillsSection() {
  const { skillCategories } = useSkillStore();
  const { scrollToSection } = useSmoothScroll();
  const iconFor = useTechIcon();
  const reduceMotion = Boolean(useReducedMotion());

  const sectionRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const cardSlotRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  const [inView, setInView] = useState(false);
  const [pageVisible, setPageVisible] = useState(true);
  // The floating icons and auto-slide hold still while the chat is open (see usePageInFocus)
  const chatOpen = useChatStore((s) => s.open);
  const [anchorVirtual, setAnchorVirtual] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const posRef = useRef(0);
  // Entrance: 0 = side cards stacked behind the centre card, 1 = fanned out to their places (see paintSlots)
  const introRef = useRef(reduceMotion ? 1 : 0);
  const stageReveal = useReveal();
  const dragTargetPosRef = useRef(0);
  const anchorRef = useRef(0);
  const snapFrameRef = useRef(0);
  const dragFollowFrameRef = useRef(0);
  const wheelSnapTimerRef = useRef(0);
  const motionImpulseRef = useRef<MotionImpulse>({ dx: 0, dy: 0, tick: 0 });
  const hoveringStageRef = useRef(false);
  const focusedStageRef = useRef(false);
  const cardOrganizedRef = useRef(false);
  const nextAutoAtRef = useRef(0);

  const resetAutoplay = useCallback(() => {
    nextAutoAtRef.current = Date.now() + AUTOPLAY_DELAY_MS;
  }, []);

  const handleOrganizedChange = useCallback(
    (isOrg: boolean) => {
      cardOrganizedRef.current = isOrg;
      if (!isOrg) resetAutoplay();
    },
    [resetAutoplay],
  );

  // Live tap-and-hold drag tracking (one-by-one turn, matching useDragCarousel on Projects)
  const dragRef = useRef({
    active: false,
    pointerId: -1,
    pointerType: "mouse",
    lockedAxis: null as "x" | "y" | null,
    startX: 0,
    startY: 0,
    startPos: 0,
    startCard: 0,
    lastX: 0,
    lastTime: 0,
    velocity: 0, // px per ms
    hasDragged: false,
  });

  const wheelGestureRef = useRef({
    accum: 0,
    locked: false,
  });

  const total = skillCategories.length;

  /** Push a horizontal/vertical impulse into every card's floating icon physics */
  const pushImpulse = useCallback((dx: number, dy: number) => {
    const clampedX = Math.max(-36, Math.min(36, dx));
    const clampedY = Math.max(-36, Math.min(36, dy));
    if (Math.abs(clampedX) < 0.2 && Math.abs(clampedY) < 0.2) return;
    motionImpulseRef.current = {
      dx: clampedX,
      dy: clampedY,
      tick: motionImpulseRef.current.tick + 1,
    };
  }, []);

  /** Effective pixel drag span for moving 1 full card slot (keeps dragging 1:1 with cursor/finger) */
  const cardDragSpan = useCallback(() => {
    const centerEl = cardSlotRefs.current.get(anchorRef.current);
    const width = centerEl?.offsetWidth || Math.min(window.innerWidth * 0.66, 272);
    return Math.max(190, width * 0.94);
  }, []);

  /** Paint every mounted card slot directly for 120fps drag & snap motion with zero per-frame React renders */
  const paintSlots = useCallback((pos: number) => {
    const compact = typeof window !== "undefined" && window.innerWidth < 640;
    const intro = introRef.current;
    cardSlotRefs.current.forEach((el, virtualSlot) => {
      const offset = virtualSlot - pos;
      const pose = sampleSlotPose(offset, compact);
      if (intro < 1) {
        // Fan out from behind the centre card: side cards slide out, grow and fade in; the centre one grows a little
        const side = Math.min(1, Math.abs(offset));
        pose.xPct *= intro;
        pose.scale *= 1 - (1 - intro) * (0.06 + 0.14 * side);
        pose.opacity *= 1 - side + side * intro;
      }
      el.style.transform = `translate3d(${pose.xPct.toFixed(3)}%, 0, 0) scale(${pose.scale.toFixed(4)})`;
      el.style.opacity = pose.opacity.toFixed(3);
      el.style.zIndex = String(pose.zIndex);
      el.style.pointerEvents = pose.opacity > 0.05 ? "auto" : "none";
    });
  }, []);

  const setVirtualPosition = useCallback(
    (nextPos: number) => {
      posRef.current = nextPos;
      paintSlots(nextPos);
      const rounded = Math.round(nextPos);
      if (rounded !== anchorRef.current) {
        anchorRef.current = rounded;
        setAnchorVirtual(rounded);
      }
    },
    [paintSlots],
  );

  const stopSnapAnimation = useCallback(() => {
    if (snapFrameRef.current) {
      cancelAnimationFrame(snapFrameRef.current);
      snapFrameRef.current = 0;
    }
    if (dragFollowFrameRef.current) {
      cancelAnimationFrame(dragFollowFrameRef.current);
      dragFollowFrameRef.current = 0;
    }
  }, []);

  /** Lenis-style exponential lerp while dragging so cards glide smoothly behind the pointer with subtle weight */
  const ensureDragFollow = useCallback(() => {
    if (dragFollowFrameRef.current) return;
    let lastTime = performance.now();
    const span = cardDragSpan();

    const tick = (now: number) => {
      const dt = Math.min(0.032, Math.max(0.004, (now - lastTime) / 1000));
      lastTime = now;

      const diff = dragTargetPosRef.current - posRef.current;
      if (Math.abs(diff) > 0.0005) {
        const lerpFactor = reduceMotion ? 1 : 1 - Math.exp(-10.5 * dt);
        const stepPos = diff * lerpFactor;
        setVirtualPosition(posRef.current + stepPos);
        const deltaPx = -stepPos * span;
        if (Math.abs(deltaPx) > 0.35) {
          pushImpulse(deltaPx * 0.65, 0);
        }
      }

      if (dragRef.current.active && dragRef.current.hasDragged) {
        dragFollowFrameRef.current = requestAnimationFrame(tick);
      } else {
        dragFollowFrameRef.current = 0;
      }
    };

    dragFollowFrameRef.current = requestAnimationFrame(tick);
  }, [cardDragSpan, reduceMotion, setVirtualPosition, pushImpulse]);

  const animateToVirtual = useCallback(
    (
      target: number,
      duration = TURN_SLIDE_MS,
      ease: (t: number) => number = easeInOutCubic,
    ) => {
      stopSnapAnimation();
      const from = posRef.current;
      const dist = target - from;
      if (Math.abs(dist) < 0.001 || reduceMotion || duration <= 0) {
        setVirtualPosition(target);
        return;
      }

      const start = performance.now();
      let prevPos = from;
      const span = cardDragSpan();

      const tick = (now: number) => {
        const t = Math.max(0, Math.min(1, (now - start) / duration));
        const eased = ease(t);
        const current = from + dist * eased;
        const deltaPx = -(current - prevPos) * span;
        prevPos = current;

        setVirtualPosition(current);
        if (Math.abs(deltaPx) > 0.35) {
          pushImpulse(deltaPx * 0.45, 0);
        }

        if (t < 1) {
          snapFrameRef.current = requestAnimationFrame(tick);
        } else {
          snapFrameRef.current = 0;
          setVirtualPosition(target);
        }
      };

      snapFrameRef.current = requestAnimationFrame(tick);
    },
    [stopSnapAnimation, reduceMotion, setVirtualPosition, cardDragSpan, pushImpulse],
  );

  useEffect(() => {
    return () => {
      stopSnapAnimation();
      window.clearTimeout(wheelSnapTimerRef.current);
    };
  }, [stopSnapAnimation]);

  // Build visible depth slots around `anchorVirtual` (including ±3 offstage buffers so continuous drag never pops)
  const visibleSlots = useMemo(() => {
    if (total === 0) return [];
    const offsets =
      total >= 5 ? [-3, -2, -1, 0, 1, 2, 3] : total >= 3 ? [-2, -1, 0, 1, 2] : total === 2 ? [-1, 0, 1] : [0];
    return offsets.map((offset) => {
      const virtualSlot = anchorVirtual + offset;
      return {
        offset,
        virtualSlot,
        categoryIndex: ((virtualSlot % total) + total) % total,
      };
    });
  }, [anchorVirtual, total]);

  // Keep newly mounted offstage slots painted immediately at the current live `posRef`
  useLayoutEffect(() => {
    paintSlots(posRef.current);
  }, [visibleSlots, paintSlots]);

  // Entrance: the stage fades in with the cards stacked (as any reveal), and they fan out only once it's in the
  // middle of the screen (a centred watch on the inner stage), after a short beat
  const stageShown = stageReveal.shown;
  const [fanDelay, setFanDelay] = useState<number | null>(null);
  useEffect(() => {
    const el = stageRef.current;
    if (!stageShown || !el || introRef.current >= 1) return;
    return observeReveal(el, setFanDelay, { centered: true });
  }, [stageShown]);
  useEffect(() => {
    if (fanDelay === null || introRef.current >= 1) return;
    if (reduceMotion) {
      introRef.current = 1;
      paintSlots(posRef.current);
      return;
    }
    const INTRO_MS = 1200;
    const start = performance.now() + fanDelay * 1000 + 100;
    let frame = 0;
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / INTRO_MS));
      introRef.current = 1 - Math.pow(1 - t, 4); // ease-out quart
      paintSlots(posRef.current);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [fanDelay, reduceMotion, paintSlots]);

  // Re-evaluate compact/desktop depth stops on viewport resize
  useEffect(() => {
    const onResize = () => paintSlots(posRef.current);
    window.addEventListener("resize", onResize, { passive: true });
    return () => window.removeEventListener("resize", onResize);
  }, [paintSlots]);

  // Pause floating physics off-screen or in background tabs
  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          pushImpulse(0, 14);
        }
        setInView(entry.isIntersecting);
      },
      { threshold: 0.05 },
    );
    observer.observe(el);

    const onVisibility = () => setPageVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [pushImpulse]);

  // Vertical page scrolling feeds vertical inertia into the floating icons
  useEffect(() => {
    if (!inView || reduceMotion) return;
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      const dy = y - lastY;
      lastY = y;
      if (Math.abs(dy) > 0.5) {
        pushImpulse(0, dy);
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [inView, reduceMotion, pushImpulse]);

  // Keep slots responsively centered when the viewport resizes
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      if (!dragRef.current.active && !snapFrameRef.current) {
        paintSlots(posRef.current);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [paintSlots]);

  // Horizontal trackpad / wheel scrolling turns strictly one card per swipe with weighted ease-in-out glide
  useEffect(() => {
    const el = stageRef.current;
    if (!el || total <= 1) return;

    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY) || Math.abs(event.deltaX) < 1) return;
      event.preventDefault();

      pushImpulse(-event.deltaX * 0.35, 0);

      const gesture = wheelGestureRef.current;
      window.clearTimeout(wheelSnapTimerRef.current);
      wheelSnapTimerRef.current = window.setTimeout(() => {
        gesture.accum = 0;
        gesture.locked = false;
      }, 420);

      if (gesture.locked) return;
      gesture.accum += event.deltaX;

      if (Math.abs(gesture.accum) >= 40) {
        const dir = gesture.accum > 0 ? 1 : -1;
        gesture.locked = true;
        gesture.accum = 0;
        resetAutoplay();
        animateToVirtual(Math.round(posRef.current) + dir, TURN_SLIDE_MS, easeInOutCubic);
      }
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", onWheel);
      window.clearTimeout(wheelSnapTimerRef.current);
    };
  }, [total, pushImpulse, animateToVirtual, resetAutoplay]);

  // Smooth auto-scroll (matches Projects & Certificates): rests 4.5s then glides 1 card smoothly,
  // pausing automatically on hover, drag, touch-orbit inspection, focus, off-screen, or hidden tab.
  useEffect(() => {
    if (!inView || !pageVisible || chatOpen || reduceMotion || total <= 1) return;
    nextAutoAtRef.current = Date.now() + AUTOPLAY_DELAY_MS;

    const timer = window.setInterval(() => {
      if (
        hoveringStageRef.current ||
        focusedStageRef.current ||
        cardOrganizedRef.current ||
        introRef.current < 1 || // still fanning out (or waiting to)
        dragRef.current.active ||
        snapFrameRef.current ||
        dragFollowFrameRef.current
      ) {
        nextAutoAtRef.current = Math.max(nextAutoAtRef.current, Date.now() + 900);
        return;
      }

      const now = Date.now();
      if (now < nextAutoAtRef.current) return;

      nextAutoAtRef.current = now + AUTOPLAY_DELAY_MS + AUTOPLAY_SLIDE_MS;
      animateToVirtual(Math.round(posRef.current) + 1, AUTOPLAY_SLIDE_MS, easeInOutCubic);
    }, 250);

    return () => window.clearInterval(timer);
  }, [inView, pageVisible, chatOpen, reduceMotion, total, animateToVirtual]);

  // Tap-and-hold drag handlers (mouse & touch — strictly one card per turn, matching useDragCarousel)
  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (total <= 1) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;

    resetAutoplay();
    stopSnapAnimation();
    window.clearTimeout(wheelSnapTimerRef.current);
    wheelGestureRef.current = { accum: 0, locked: false };
    dragTargetPosRef.current = posRef.current;

    dragRef.current = {
      active: true,
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      lockedAxis: event.pointerType === "mouse" ? "x" : null,
      startX: event.clientX,
      startY: event.clientY,
      startPos: posRef.current,
      startCard: Math.round(posRef.current),
      lastX: event.clientX,
      lastTime: performance.now(),
      velocity: 0,
      hasDragged: false,
    };
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active || drag.pointerId !== event.pointerId) return;

    const totalDx = event.clientX - drag.startX;
    const totalDy = event.clientY - drag.startY;

    // On touch screens, determine whether the user is scrolling vertically or dragging horizontally
    if (drag.lockedAxis === null) {
      if (Math.abs(totalDx) < 6 && Math.abs(totalDy) < 6) return;
      if (Math.abs(totalDy) > Math.abs(totalDx)) {
        drag.active = false;
        return;
      }
      drag.lockedAxis = "x";
    }

    if (!drag.hasDragged && Math.abs(totalDx) > 5) {
      drag.hasDragged = true;
      setIsDragging(true);
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // Ignore if capture is unavailable
      }
    }

    if (!drag.hasDragged) return;

    const now = performance.now();
    const dt = now - drag.lastTime;
    const stepDx = event.clientX - drag.lastX;
    if (dt > 0) {
      drag.velocity = stepDx / dt;
      drag.lastX = event.clientX;
      drag.lastTime = now;
    }

    // Track smoothly with weighted lag up to 1 card in either direction, then softly resist
    const span = cardDragSpan();
    const rawDelta = -totalDx / span;
    const dampedDelta =
      Math.abs(rawDelta) <= 1 ? rawDelta : Math.sign(rawDelta) * (1 + (Math.abs(rawDelta) - 1) * 0.22);
    dragTargetPosRef.current = drag.startPos + dampedDelta;
    ensureDragFollow();
  };

  const finishDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active || drag.pointerId !== event.pointerId) return;
    drag.active = false;

    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      try {
        event.currentTarget.releasePointerCapture(event.pointerId);
      } catch {
        // Ignore
      }
    }

    if (!drag.hasDragged) return;
    setIsDragging(false);

    const span = cardDragSpan();
    const swipePx = event.clientX - drag.startX;
    const speed = performance.now() - drag.lastTime < 80 ? Math.abs(drag.velocity) : 0;

    let target = drag.startCard;
    if (Math.abs(swipePx) > 30 || speed > 0.35) {
      const dir = (Math.abs(swipePx) > 30 ? swipePx : drag.velocity) < 0 ? 1 : -1;
      target = drag.startCard + dir;
    }

    const remainingPx = Math.abs(target - posRef.current) * span;
    const isFlick = speed > 0.22;
    const duration = isFlick
      ? Math.min(TURN_SLIDE_MS, Math.max(420, (3.2 * remainingPx) / speed))
      : TURN_SLIDE_MS;

    resetAutoplay();
    animateToVirtual(target, duration, isFlick ? easeOutQuart : easeInOutCubic);
  };

  const handleClickCapture = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (dragRef.current.hasDragged) {
      event.stopPropagation();
      event.preventDefault();
      dragRef.current.hasDragged = false;
    }
  };

  const handleStageKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (total <= 1) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      resetAutoplay();
      animateToVirtual(Math.round(posRef.current) - 1, TURN_SLIDE_MS, easeInOutCubic);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      resetAutoplay();
      animateToVirtual(Math.round(posRef.current) + 1, TURN_SLIDE_MS, easeInOutCubic);
    }
  };

  // Every title uses one size, worked out from the longest, so none wraps and they all match.
  // The title font runs about 0.51em per character (measured), so 0.53 leaves a small margin; the icon and its gap take 2.25rem.
  const longestTitle = useMemo(() => Math.max(1, ...skillCategories.map((c) => c.title.length)), [skillCategories]);
  const titleSize = `clamp(0.8rem, calc((100cqw - 2.25rem) / (${longestTitle} * 0.53)), 1.25rem)`;

  if (total === 0) return null;

  const physicsRunning = inView && pageVisible && !chatOpen && !reduceMotion;

  return (
    <section ref={sectionRef} id="skills" className="relative overflow-hidden py-14 sm:py-24">
      <div className="relative z-10">
        {/* Header - Centered to match Certificates */}
        <div className="container px-4 md:px-6">
          <Reveal className="mx-auto mb-10 flex w-fit flex-col items-center sm:mb-14">
            <h2 className="mb-4 text-center text-[clamp(1.5rem,7.2vw,2.25rem)] font-bold md:text-5xl">
              <span className="text-cyan-400">My Skills</span>
            </h2>
            <p className="mx-auto max-w-2xl text-center text-base font-medium text-muted-foreground sm:text-lg">
              Turning paperwork and spreadsheets into systems people enjoy using
            </p>
          </Reveal>
        </div>

        {/* Tap-and-Hold Draggable Stepped-Scale Carousel Stage */}
        <motion.div ref={stageReveal.ref} initial={stageReveal.initial} animate={stageReveal.animate} className="relative w-full">
          <div
            ref={stageRef}
            role="region"
            aria-roledescription="carousel"
            aria-label="Skill categories — drag left or right to browse"
            tabIndex={0}
            onKeyDown={handleStageKeyDown}
            onPointerEnter={(event) => {
              if (event.pointerType === "mouse") hoveringStageRef.current = true;
            }}
            onPointerLeave={(event) => {
              if (event.pointerType === "mouse") {
                hoveringStageRef.current = false;
                resetAutoplay();
              }
            }}
            onFocus={(event) => {
              if (event.target instanceof HTMLElement && event.target.matches(":focus-visible")) {
                focusedStageRef.current = true;
              }
            }}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node)) {
                if (focusedStageRef.current) {
                  focusedStageRef.current = false;
                  resetAutoplay();
                }
              }
            }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishDrag}
            onPointerCancel={finishDrag}
            onClickCapture={handleClickCapture}
            className={cn(
              "relative mx-auto flex min-h-[24rem] w-full max-w-[1680px] touch-pan-y select-none items-center justify-center overflow-hidden py-6 focus-visible:outline-none sm:min-h-[26rem]",
              total > 1 && (isDragging ? "cursor-grabbing" : "cursor-grab"),
            )}
          >
            {/* The cards fade out at the stage's edges under a gradient of the page colour. A CSS mask did this before, but
                a mask over moving cards is re-blended on every frame, which laptop GPUs couldn't keep up with while scrolling. */}
            <div aria-hidden className="pointer-events-none absolute inset-y-0 left-0 z-40 hidden w-[7%] bg-gradient-to-r from-[var(--surface-bg)] to-transparent md:block" />
            <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 z-40 hidden w-[7%] bg-gradient-to-l from-[var(--surface-bg)] to-transparent md:block" />
            {visibleSlots.map(({ virtualSlot, categoryIndex }) => {
              const category = skillCategories[categoryIndex];
              const isCenter = virtualSlot === anchorVirtual;

              return (
                <div
                  key={virtualSlot}
                  ref={(el) => {
                    if (el) cardSlotRefs.current.set(virtualSlot, el);
                    else cardSlotRefs.current.delete(virtualSlot);
                  }}
                  data-skill-slot
                  className="absolute w-[min(66vw,272px)] will-change-transform sm:w-[395px] lg:w-[420px]"
                >
                  <SkillCard
                    category={category}
                    iconFor={iconFor}
                    titleSize={titleSize}
                    active={isCenter}
                    dragging={isDragging}
                    running={physicsRunning}
                    reduceMotion={reduceMotion}
                    motionImpulseRef={motionImpulseRef}
                    seedOffset={categoryIndex + 1}
                    onSelect={() => {
                      resetAutoplay();
                      const step = virtualSlot > anchorVirtual ? 1 : -1;
                      animateToVirtual(anchorVirtual + step, TURN_SLIDE_MS, easeInOutCubic);
                    }}
                    onOrganizedChange={handleOrganizedChange}
                  />
                </div>
              );
            })}
          </div>
        </motion.div>

        {/* Bottom CTA */}
        <div className="container px-4 md:px-6">
          <div className="mx-auto max-w-6xl">
            <Reveal
              className="mt-12 flex flex-col items-center justify-center gap-6 text-center sm:mt-16 sm:flex-row sm:justify-between sm:text-left"
            >
              <p className="text-lg text-muted-foreground">Want to see these in action?</p>
              <motion.button
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => scrollToSection("projects")}
                className="rounded-full bg-foreground px-8 py-3 font-medium text-background transition-all duration-300 hover:bg-foreground/90"
              >
                View My Projects
              </motion.button>
            </Reveal>
          </div>
        </div>
      </div>
    </section>
  );
}
