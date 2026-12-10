"use client";

import { useEffect, useSyncExternalStore } from "react";

type Theme = "light" | "dark";

const storageKey = "hope-color-theme";
const changeEvent = "hope-color-theme-change";
let selectedTheme: Theme | undefined;

function getTheme(): Theme {
  if (selectedTheme) return selectedTheme;

  try {
    return localStorage.getItem(storageKey) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener(changeEvent, onChange);
  return () => window.removeEventListener(changeEvent, onChange);
}

function changeTheme(theme: Theme) {
  selectedTheme = theme;
  try {
    localStorage.setItem(storageKey, theme);
  } catch {
    // The selection still works for this visit when storage is unavailable.
  }
  window.dispatchEvent(new Event(changeEvent));
}

export function ThemeAppearance() {
  const theme = useSyncExternalStore(subscribe, getTheme, () => "light");

  useEffect(() => {
    document.body.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
  }, [theme]);

  return null;
}

export default function ThemeSwitch() {
  const theme = useSyncExternalStore(subscribe, getTheme, () => "light");

  return (
    <div className="theme-switch" role="group" aria-label="Color theme">
      <button
        className="theme-option"
        type="button"
        aria-label="Light"
        aria-pressed={theme === "light"}
        onClick={() => changeTheme("light")}
      >
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="10" cy="10" r="3.2" />
          <path d="M10 2.2v1.5m0 12.6v1.5M2.2 10h1.5m12.6 0h1.5M4.5 4.5l1.1 1.1m8.8 8.8 1.1 1.1m0-11-1.1 1.1m-8.8 8.8-1.1 1.1" />
        </svg>
        <span>Light</span>
      </button>
      <button
        className="theme-option"
        type="button"
        aria-label="Dark"
        aria-pressed={theme === "dark"}
        onClick={() => changeTheme("dark")}
      >
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="M16.5 12.3A7 7 0 0 1 7.7 3.5a7.1 7.1 0 1 0 8.8 8.8Z" />
        </svg>
        <span>Dark</span>
      </button>
    </div>
  );
}
