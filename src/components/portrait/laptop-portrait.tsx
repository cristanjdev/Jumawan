import { useEffect, useRef, useState } from "react";
import { useInView } from "framer-motion";
import { usePageInFocus } from "@/hooks/use-page-visible";
import type { WorkstationController } from "@/lib/workstation-scene";
import { useThemeStore } from "@/stores/useThemeStore";
import type { PortraitProps } from "./types";

/**
 * Floating 3D Studio Desk workstation (Three.js WebGL, lazy-loaded):
 * circular floating platform, dual monitors (live code + vertical portrait displaying the real profile photo),
 * glowing PC tower, ceramic mug, potted plant, gaming chair, and an animated stylized developer.
 * Drag horizontally or hover to orbit; pauses automatically when scrolled away, tab-hidden, or chat is open.
 */
export function LaptopPortrait({ photoUrl, loading, name, role, animated, interactive }: PortraitProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<WorkstationController | null>(null);
  const [failed, setFailed] = useState(false);

  const theme = useThemeStore((s) => s.theme);
  const inFocus = usePageInFocus();
  const inView = useInView(containerRef, { margin: "80px 0px" });
  const active = inFocus && inView;

  // Keep latest values in refs for the async scene initialization
  const latestRef = useRef({ name, role, photoUrl, dark: theme === "dark", animated, interactive, active });
  latestRef.current = { name, role, photoUrl, dark: theme === "dark", animated, interactive, active };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let cancelled = false;

    import("@/lib/workstation-scene")
      .then(({ createWorkstationScene }) => {
        if (cancelled || !containerRef.current) return;
        const cur = latestRef.current;
        const ctrl = createWorkstationScene({
          container: containerRef.current,
          name: cur.name,
          role: cur.role,
          photoUrl: cur.photoUrl,
          dark: cur.dark,
          animated: cur.animated,
          interactive: cur.interactive,
        });
        ctrl.setActive(cur.active);
        controllerRef.current = ctrl;
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });

    return () => {
      cancelled = true;
      controllerRef.current?.dispose();
      controllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    controllerRef.current?.setTheme(theme === "dark");
  }, [theme]);

  useEffect(() => {
    controllerRef.current?.setIdentity(name, role, photoUrl);
  }, [name, role, photoUrl]);

  useEffect(() => {
    controllerRef.current?.setFlags(animated, interactive);
  }, [animated, interactive]);

  useEffect(() => {
    controllerRef.current?.setActive(active);
  }, [active]);

  if (failed) {
    return (
      <div className="relative flex h-[280px] w-[300px] items-center justify-center overflow-hidden rounded-2xl border border-border/50 bg-card/40 p-4 sm:h-[320px] sm:w-[340px]">
        {loading ? (
          <div className="h-full w-full animate-pulse rounded-xl bg-cyan-400/10" />
        ) : (
          <img
            src={photoUrl}
            alt={`${name} - ${role}`}
            className="h-full w-full rounded-xl object-cover object-top"
            draggable={false}
          />
        )}
      </div>
    );
  }

  return (
    <div
      className="relative h-[290px] w-[310px] select-none sm:h-[330px] sm:w-[370px] md:h-[360px] md:w-[420px] lg:h-[400px] lg:w-[480px]"
      aria-label={`Interactive 3D workstation featuring ${name}, ${role}`}
      role="img"
    >
      {/* Subtle grounded shadow beneath the floating platform */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-[3%] left-[14%] right-[14%] h-[11%] rounded-[50%] bg-[radial-gradient(closest-side,rgba(2,20,50,0.34),transparent)] blur-lg dark:bg-[radial-gradient(closest-side,rgba(0,0,0,0.75),transparent)]"
      />
      <div
        ref={containerRef}
        className="relative h-full w-full touch-pan-y cursor-grab active:cursor-grabbing"
      />
    </div>
  );
}
