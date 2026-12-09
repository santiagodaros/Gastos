import { useState, useEffect } from "react";

export type Theme = "dark" | "light";
export type ThemeMode = Theme | "system";

const STORAGE_KEY = "gastos-theme";

function getStoredMode(): ThemeMode {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "dark" || stored === "light" || stored === "system") return stored;
  } catch { /* noop */ }
  return "system"; // default: lo que use el dispositivo
}

const systemTheme = (): Theme =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";

const resolve = (mode: ThemeMode): Theme => (mode === "system" ? systemTheme() : mode);

function applyTheme(theme: Theme) {
  document.documentElement.setAttribute("data-theme", theme);
}

export function useTheme() {
  const [mode, setModeState] = useState<ThemeMode>(getStoredMode);
  const [theme, setTheme] = useState<Theme>(() => resolve(getStoredMode()));

  useEffect(() => {
    const next = resolve(mode);
    setTheme(next);
    applyTheme(next);
    if (mode !== "system") return;
    // en modo sistema, seguir los cambios del dispositivo
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => { const t = resolve("system"); setTheme(t); applyTheme(t); };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [mode]);

  function setMode(next: ThemeMode) {
    setModeState(next);
    try { localStorage.setItem(STORAGE_KEY, next); } catch { /* noop */ }
  }

  function toggleTheme() { setMode(theme === "dark" ? "light" : "dark"); }

  return { theme, mode, setMode, toggleTheme };
}
