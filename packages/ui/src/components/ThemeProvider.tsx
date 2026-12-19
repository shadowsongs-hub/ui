"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import {
  resolveThemeConfig,
  storageKeys,
  type ThemeConfig,
  type ThemeConfigInput,
} from "../lib/config.ts";
import {
  defaultState,
  resolveTheme,
  selectTheme,
  stateFromStorage,
  type ThemeState,
} from "../lib/state.ts";
import { isDarkTheme, type ThemeId, type ThemeMode } from "../lib/themes.ts";

/**
 * The theme state: the mode, and the preferred light and dark themes. The values persist in
 * localStorage under the config's prefix. `themeInitScript` has already painted the stored
 * theme before this runs, so the provider only takes over after the stored state is read on
 * the client.
 */

interface ThemeValue {
  readonly config: ThemeConfig;
  readonly state: ThemeState;
  /** Selects a theme and persists it. See `selectTheme` for the mode change. */
  readonly select: (id: ThemeId) => void;
  readonly setMode: (mode: ThemeMode) => void;
  /** Shows a theme on the page without saving it. `null` restores the selected theme. */
  readonly preview: (id: ThemeId | null) => void;
}

const ThemeContext = createContext<ThemeValue | null>(null);

const DARK_QUERY = "(prefers-color-scheme: dark)";

/** The stored state, and whether it has been read from storage yet. */
interface ThemeStore {
  readonly state: ThemeState;
  readonly ready: boolean;
}

interface ThemeStoreApi {
  readonly subscribe: (onChange: () => void) => () => void;
  readonly getSnapshot: () => ThemeStore;
  readonly getServerSnapshot: () => ThemeStore;
  readonly save: (state: ThemeState) => void;
}

/**
 * One store per provider, so two providers with different prefixes do not share state. It is
 * read from storage on the first subscribe, which runs after hydration, and every change goes
 * through `save`.
 */
function createThemeStore(config: ThemeConfig): ThemeStoreApi {
  const keys = storageKeys(config);
  // The server snapshot. The first client render uses it too, so the markup matches the server.
  const serverStore: ThemeStore = { state: defaultState(config), ready: false };
  const listeners = new Set<() => void>();
  let store = serverStore;

  /** Reads one key. Storage can be blocked (private mode), so a failure reads as missing. */
  function readStored(key: string): string | null {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  /** Writes the three keys. A failure (blocked or full storage) only loses the persisted value. */
  function writeStored(state: ThemeState): void {
    try {
      window.localStorage.setItem(keys.mode, state.mode);
      window.localStorage.setItem(keys.light, state.light);
      window.localStorage.setItem(keys.dark, state.dark);
    } catch {
      // The theme still applies for this page load.
    }
  }

  return {
    getSnapshot: () => store,
    getServerSnapshot: () => serverStore,
    subscribe(onChange) {
      if (!store.ready) {
        store = { state: stateFromStorage(readStored, config), ready: true };
      }
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    save(state) {
      store = { state, ready: true };
      writeStored(state);
      listeners.forEach((listener) => listener());
    },
  };
}

function subscribeSystemDark(onChange: () => void): () => void {
  const mql = window.matchMedia(DARK_QUERY);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

/** Sets the theme on `<html>`: the `data-theme` attribute and the `dark` class. */
function applyTheme(id: ThemeId): void {
  const root = document.documentElement;
  root.dataset.theme = id;
  root.classList.toggle("dark", isDarkTheme(id));
}

export function ThemeProvider({
  config: input,
  children,
}: {
  readonly config: ThemeConfigInput;
  readonly children: ReactNode;
}) {
  // Resolved and created once per provider instance.
  const [config] = useState(() => resolveThemeConfig(input));
  const [store] = useState(() => createThemeStore(config));
  const { state, ready } = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot,
  );
  const systemDark = useSyncExternalStore(
    subscribeSystemDark,
    () => window.matchMedia(DARK_QUERY).matches,
    () => false,
  );
  const [previewId, setPreviewId] = useState<ThemeId | null>(null);

  const shown = previewId ?? resolveTheme(state, systemDark);
  useEffect(() => {
    if (ready) applyTheme(shown);
  }, [ready, shown]);

  const value: ThemeValue = {
    config,
    state,
    select: (id) => store.save(selectTheme(state, id, config)),
    setMode: (mode) => store.save({ ...state, mode }),
    preview: setPreviewId,
  };

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeValue {
  const value = useContext(ThemeContext);
  if (value === null) throw new Error("useTheme must be used inside ThemeProvider");
  return value;
}
