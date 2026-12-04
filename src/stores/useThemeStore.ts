import { create } from "zustand";

type Theme = "dark" | "light";

interface ThemeStore {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
}

const getInitialTheme = (): Theme => {
  if (typeof window === "undefined") return "dark";
  const stored = localStorage.getItem("portfolio-theme");
  if (stored === "light" || stored === "dark") return stored;
  return "dark";
};

export const useThemeStore = create<ThemeStore>((set, get) => ({
  theme: getInitialTheme(),
  toggleTheme: () => {
    const next = get().theme === "dark" ? "light" : "dark";
    applyTheme(next, true);
    set({ theme: next });
  },
  setTheme: (theme) => {
    applyTheme(theme, true);
    set({ theme });
  },
}));

let clearSwitchFrame1 = 0;
let clearSwitchFrame2 = 0;

function applyTheme(theme: Theme, atomic = false) {
  const root = document.documentElement;

  if (atomic) {
    if (clearSwitchFrame1) cancelAnimationFrame(clearSwitchFrame1);
    if (clearSwitchFrame2) cancelAnimationFrame(clearSwitchFrame2);
    clearSwitchFrame1 = 0;
    clearSwitchFrame2 = 0;
    root.classList.add("theme-switching");
  }

  root.classList.remove("dark", "light");
  root.classList.add(theme);
  root.style.colorScheme = theme;
  localStorage.setItem("portfolio-theme", theme);

  if (atomic) {
    // Commit all CSS variable changes synchronously on one frame, then wait until
    // React commit + browser paint finish before re-enabling hover transitions.
    void root.offsetHeight;
    clearSwitchFrame1 = requestAnimationFrame(() => {
      clearSwitchFrame1 = 0;
      clearSwitchFrame2 = requestAnimationFrame(() => {
        clearSwitchFrame2 = 0;
        root.classList.remove("theme-switching");
      });
    });
  }
}

// Apply on load
if (typeof window !== "undefined") {
  applyTheme(getInitialTheme(), false);
}
