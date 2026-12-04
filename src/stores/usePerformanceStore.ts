import { create } from 'zustand';

/**
 * Adaptive performance tiers.
 *
 * - high:   full effects (parallax, animated nebula/glows, all hero decor)
 * - medium: keeps motion but drops the paint-heavy loops (animated blurs, box-shadow breathing)
 * - low:    no parallax, no blur/backdrop-filter, decorative loops off
 *
 * Smooth wheel scrolling runs on every tier; only the OS reduced-motion setting turns it off.
 *
 * The initial tier comes from hardware hints (CPU cores, memory, and which GPU draws the page: integrated
 * laptop graphics start at `medium`); a lightweight frame monitor, which judges frames against the screen's
 * refresh rate, then downgrades (never upgrades) if the device can't keep up in practice. It only ever steps
 * down to `medium`: `low` (no parallax or blur) is for devices the hardware hints
 * flag as weak, or a deliberate `?perf=low`, so a slow page load can't strip the effects.
 * Override for testing with `?perf=low|medium|high` (`?perf=auto` clears it).
 */
export type PerfTier = 'low' | 'medium' | 'high';

interface PerformanceState {
  tier: PerfTier;
  /** OS-level "reduce motion" preference */
  reduceMotion: boolean;
  setTier: (tier: PerfTier) => void;
  setReduceMotion: (reduce: boolean) => void;
}

const TIERS: PerfTier[] = ['low', 'medium', 'high'];
const OVERRIDE_KEY = 'perf-tier-override';
const SESSION_KEY = 'perf-tier-session';

type NavigatorHints = Navigator & {
  deviceMemory?: number;
  connection?: { saveData?: boolean; effectiveType?: string };
};

const isTier = (value: unknown): value is PerfTier =>
  typeof value === 'string' && (TIERS as string[]).includes(value);

const safeGet = (storage: () => Storage, key: string) => {
  try { return storage().getItem(key); } catch { return null; }
};
const safeSet = (storage: () => Storage, key: string, value: string | null) => {
  try {
    if (value === null) storage().removeItem(key);
    else storage().setItem(key, value);
  } catch { /* storage unavailable */ }
};

const readOverride = (): PerfTier | null => {
  const param = new URLSearchParams(window.location.search).get('perf');
  if (param === 'auto') safeSet(() => localStorage, OVERRIDE_KEY, null);
  else if (isTier(param)) safeSet(() => localStorage, OVERRIDE_KEY, param);

  const stored = safeGet(() => localStorage, OVERRIDE_KEY);
  return isTier(stored) ? stored : null;
};

const detectTier = (): PerfTier => {
  const nav = navigator as NavigatorHints;
  const cores = nav.hardwareConcurrency || 4;
  const memory = nav.deviceMemory; // Chromium only, in GB (capped at 8)
  const connection = nav.connection;

  if (connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType ?? '')) return 'low';
  if (cores <= 2 || (memory !== undefined && memory <= 2)) return 'low';

  const gpu = detectGpu();
  if (gpu === 'software') return 'low';

  let tier: PerfTier = 'high';
  if (cores <= 4 || (memory !== undefined && memory <= 4)) tier = 'medium';

  // Phones: mobile GPUs struggle with large blurs even when the CPU is strong
  const isPhone = window.matchMedia('(pointer: coarse)').matches && window.innerWidth < 768;
  if (isPhone && tier === 'high') tier = 'medium';

  // Laptop graphics built into the CPU (Intel Iris/UHD, AMD Radeon Graphics) can't keep the animated blurs and
  // glows smooth at full-HD and high refresh rates, however fast the CPU is
  if (gpu === 'integrated' && tier === 'high') tier = 'medium';

  return tier;
};

type GpuClass = 'software' | 'integrated' | 'discrete' | 'unknown';

/**
 * What draws the page, from the WebGL renderer name ("ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 ...)").
 * On laptops with two GPUs, Windows runs browsers on the built-in one unless told otherwise, so this is usually
 * the integrated GPU even when a discrete one is fitted.
 */
const detectGpu = (): GpuClass => {
  let renderer = '';
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl', { failIfMajorPerformanceCaveat: false }) as WebGLRenderingContext | null;
    if (!gl) return 'unknown';
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    renderer = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    return 'unknown';
  }
  const r = renderer.toLowerCase();
  if (/swiftshader|llvmpipe|softpipe|basic render|software/.test(r)) return 'software';
  // Apple silicon is integrated but strong enough for every effect
  if (/apple (m\d|gpu)/.test(r)) return 'discrete';
  if (/nvidia|geforce|quadro|rtx|radeon (rx|pro)|arc\(tm\) a\d|arc a\d/.test(r)) return 'discrete';
  if (/intel|radeon(\(tm\))? graphics|vega|radeon \d{3}m|mali|adreno|powervr/.test(r)) return 'integrated';
  return 'unknown';
};

const applyToDocument = (tier: PerfTier) => {
  document.documentElement.dataset.perf = tier;
};

export const usePerformanceStore = create<PerformanceState>((set) => ({
  tier: 'high',
  reduceMotion: false,
  setTier: (tier) => {
    applyToDocument(tier);
    set({ tier });
  },
  setReduceMotion: (reduceMotion) => set({ reduceMotion }),
}));

/**
 * Watches frame pacing while something is actually animating (initial load and
 * active scrolling) and steps the tier down after sustained jank.
 */
const startFrameMonitor = () => {
  const WINDOW_MS = 1000;
  // A window is slow when its frames average half again as long as the screen's refresh interval: under ~40fps
  // on a 60Hz screen, under ~80fps on a 144Hz one (where 50fps looks as choppy as 25 does at 60Hz)
  const SLOW_RATIO = 1.5;
  const MIN_SLOW_FRAME_MS = 12;
  const BAD_WINDOWS_TO_DOWNGRADE = 3;
  const SCROLL_GRACE_MS = 1500;

  let measureUntil = performance.now() + 6000;
  let rafId: number | null = null;
  let last = 0;
  let windowStart = 0;
  let frames = 0;
  let deltas: number[] = [];
  let badWindows = 0;
  // The screen's refresh interval, estimated from the quickest frames seen (even a struggling page hits some)
  let refreshMs = 1000 / 60;
  let refreshKnown = false;

  const resetWindow = (now: number) => {
    windowStart = now;
    frames = 0;
    deltas = [];
  };

  const tick = (now: number) => {
    const { tier, setTier } = usePerformanceStore.getState();
    // The monitor only steps high -> medium; medium and low are left as they are
    if (tier !== 'high') {
      stop();
      return;
    }

    const delta = now - last;
    last = now;

    // Ignore tab switches / throttled frames — they aren't render jank
    if (document.hidden || delta > 250) {
      resetWindow(now);
    } else {
      frames++;
      deltas.push(delta);
      const elapsed = now - windowStart;
      if (elapsed >= WINDOW_MS) {
        const avgFrame = elapsed / frames;
        const quick = deltas.sort((a, b) => a - b)[Math.floor(deltas.length * 0.1)];
        if (quick >= 4 && quick <= 40) {
          refreshMs = refreshKnown ? Math.min(refreshMs, quick) : quick;
          refreshKnown = true;
        }
        const slowFrameMs = Math.max(MIN_SLOW_FRAME_MS, refreshMs * SLOW_RATIO);
        badWindows = avgFrame > slowFrameMs ? badWindows + 1 : 0;
        if (badWindows >= BAD_WINDOWS_TO_DOWNGRADE) {
          const next = TIERS[TIERS.indexOf(tier) - 1];
          setTier(next);
          safeSet(() => sessionStorage, SESSION_KEY, next);
          badWindows = 0;
        }
        resetWindow(now);
      }
    }

    if (now < measureUntil) rafId = requestAnimationFrame(tick);
    else stop();
  };

  const start = () => {
    if (rafId !== null) return;
    last = performance.now();
    resetWindow(last);
    rafId = requestAnimationFrame(tick);
  };

  const stop = () => {
    if (rafId !== null) cancelAnimationFrame(rafId);
    rafId = null;
  };

  const onScroll = () => {
    if (usePerformanceStore.getState().tier !== 'high') {
      window.removeEventListener('scroll', onScroll);
      return;
    }
    measureUntil = Math.max(measureUntil, performance.now() + SCROLL_GRACE_MS);
    start();
  };

  window.addEventListener('scroll', onScroll, { passive: true });
  start();
};

/** Call once before the first render so components mount with the right tier. */
export const initPerformanceTier = () => {
  if (typeof window === 'undefined') return;

  const override = readOverride();

  // Only a measured `medium` is kept; an older build could also save `low`, which would switch smooth scrolling off
  const sessionTier = safeGet(() => sessionStorage, SESSION_KEY);
  const detected = detectTier();
  // A downgrade measured earlier this session wins over the optimistic hardware guess
  const initial = override
    ?? (sessionTier === 'medium' && detected === 'high' ? sessionTier : detected);

  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const { setTier, setReduceMotion } = usePerformanceStore.getState();
  setTier(initial);
  setReduceMotion(reducedMotionQuery.matches);
  reducedMotionQuery.addEventListener('change', (e) => setReduceMotion(e.matches));

  if (!override && initial === 'high') {
    const begin = () => window.setTimeout(startFrameMonitor, 1000);
    if (document.readyState === 'complete') begin();
    else window.addEventListener('load', begin, { once: true });
  }
};

/** Convenience selectors for components */
export const usePerfTier = () => usePerformanceStore((s) => s.tier);

export const useMotionBudget = () => {
  const tier = usePerformanceStore((s) => s.tier);
  const reduceMotion = usePerformanceStore((s) => s.reduceMotion);
  return {
    tier,
    reduceMotion,
    /** scroll-linked parallax transforms */
    parallax: tier !== 'low' && !reduceMotion,
    /** cheap, transform/opacity-only looping decor */
    ambient: tier !== 'low' && !reduceMotion,
    /** paint-heavy loops: animated blurs, box-shadows, blend modes */
    rich: tier === 'high' && !reduceMotion,
  };
};
