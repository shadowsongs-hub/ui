"use client";

import {
  cloneElement,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { Check, Palette } from "lucide-react";

import { useTheme } from "./ThemeProvider.tsx";
import { allowedThemes } from "../lib/config.ts";
import { Button } from "../ui/button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover.tsx";
import { modeStep, rowStep, stepIndex } from "../lib/keyboard.ts";
import { findTheme, THEME_MODES, type ThemeEntry, type ThemeMode } from "../lib/themes.ts";
import { listedThemes, parseMode } from "../lib/state.ts";

const MODE_LABELS: Record<ThemeMode, string> = { light: "Light", dark: "Dark", system: "System" };

/** One run of rows. System mode has two, one per kind. The other modes have one without a heading. */
interface RowGroup {
  readonly heading: string | null;
  readonly themes: readonly ThemeEntry[];
}

/** What a custom mode control gets: the current mode, the picker and the labelled modes. */
export interface ModeSwitchProps {
  /** The current mode. */
  readonly value: ThemeMode;
  /** Call with the picked mode value. An empty string (a deselect) is ignored. */
  readonly onValueChange: (value: string) => void;
  /** The modes in display order. */
  readonly modes: readonly ThemeMode[];
  /** The label of each mode. */
  readonly labels: Readonly<Record<ThemeMode, string>>;
}

/**
 * The top-bar theme menu: a mode control and the theme list. Hovering or focusing a row
 * previews it on the page. Leaving the menu, or closing it, restores the selected theme.
 */
export function ThemeMenu({
  trigger,
  align = "end",
  side,
  renderModeSwitch,
}: {
  /** Replaces the default icon button. An element that renders a button and accepts a ref. */
  readonly trigger?: ReactElement;
  /** Where the menu aligns to the trigger. */
  readonly align?: "start" | "center" | "end";
  /** Which side of the trigger the menu opens on. */
  readonly side?: "top" | "right" | "bottom" | "left";
  /** Renders the mode control instead of the default radio group. */
  readonly renderModeSwitch?: (props: ModeSwitchProps) => ReactNode;
} = {}) {
  const { config, state, select, setMode, preview } = useTheme();
  const [open, setOpen] = useState(false);
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);
  const modeRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const rows = listedThemes(state.mode, config);
  // D6: with one light and one dark theme offered, the theme list and footer have nothing to choose.
  const offered = allowedThemes(config);
  const lightDarkOnly =
    offered.filter((t) => t.kind === "light").length === 1 &&
    offered.filter((t) => t.kind === "dark").length === 1;
  const groups: readonly RowGroup[] =
    state.mode === "system"
      ? [
          {
            heading: "Light theme, when the OS is light",
            themes: rows.filter((t) => t.kind === "light"),
          },
          {
            heading: "Dark theme, when the OS is dark",
            themes: rows.filter((t) => t.kind === "dark"),
          },
        ]
      : [{ heading: null, themes: rows }];

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) preview(null);
  }

  // Up and Down move through the rows from wherever focus is, the mode control included. The
  // rows wrap at both ends. The capture phase runs first, so the mode control does not also
  // move its own focus. Left and Right still move within the mode control.
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = rowStep(event.key);
    if (step === null) return;
    const current = rowRefs.current.indexOf(document.activeElement as HTMLDivElement);
    const next = stepIndex(current, step, rows.length);
    if (next < 0) return;
    event.preventDefault();
    event.stopPropagation();
    rowRefs.current[next]?.focus();
  }

  const lightName = findTheme(state.light)?.name;
  const darkName = findTheme(state.dark)?.name;

  function handleModeChange(value: string) {
    if (value !== "") setMode(parseMode(value, config));
  }

  // Left, Right, Home and End move focus across the mode radios and wrap. Focus moves without
  // selecting. Enter and Space select through the button's click.
  function handleModeKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const step = modeStep(event.key);
    if (step === null) return;
    const current = modeRefs.current.indexOf(event.currentTarget);
    const count = THEME_MODES.length;
    const next =
      step === "first" ? 0 : step === "last" ? count - 1 : stepIndex(current, step, count);
    event.preventDefault();
    modeRefs.current[next]?.focus();
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      {/* D2: ThemeTrigger must stay the literal child. A registry copy rewrote a literal child
          to render= for Base UI. An expression child keeps the Radix slot prop and nests a
          button in a button. */}
      <PopoverTrigger asChild>
        <ThemeTrigger trigger={trigger} />
      </PopoverTrigger>
      <PopoverContent
        align={align}
        side={side}
        className="w-[300px] max-w-[calc(100vw-1rem)] space-y-3 p-3"
        onKeyDownCapture={handleKeyDown}
        onPointerLeave={() => preview(null)}
      >
        <div className="space-y-1.5">
          <p className="text-xs text-muted-foreground">Mode</p>
          {renderModeSwitch ? (
            renderModeSwitch({
              value: state.mode,
              onValueChange: handleModeChange,
              modes: THEME_MODES,
              labels: MODE_LABELS,
            })
          ) : (
            // D1: the mode control is a radio group of Buttons, not ToggleGroup. Radix requires
            // `type` and Base UI rejects it, so no single ToggleGroup call type-checks in both
            // Radix and Base UI. Keep this control free of Radix or Base UI primitives.
            <div role="radiogroup" aria-label="Mode" className="flex w-full">
              {THEME_MODES.map((mode, index) => {
                const checked = mode === state.mode;
                return (
                  <Button
                    key={mode}
                    ref={(el) => {
                      modeRefs.current[index] = el;
                    }}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    tabIndex={checked ? 0 : -1}
                    variant="outline"
                    onClick={() => handleModeChange(mode)}
                    onKeyDown={handleModeKeyDown}
                    className={
                      "flex-1 rounded-none first:rounded-l-md last:rounded-r-md -ml-px first:ml-0 " +
                      "aria-checked:bg-accent aria-checked:font-medium aria-checked:text-accent-foreground"
                    }
                  >
                    {MODE_LABELS[mode]}
                  </Button>
                );
              })}
            </div>
          )}
        </div>

        {lightDarkOnly ? null : (
          <div role="listbox" aria-label="Themes" className="max-h-[60vh] overflow-y-auto">
            {groups.map((group) => (
              <div key={group.heading ?? "all"} role="group" aria-label={group.heading ?? undefined}>
                {group.heading === null ? null : (
                  <p className="px-2 pt-2 pb-1 text-xs text-muted-foreground">{group.heading}</p>
                )}
                {group.themes.map((theme) => {
                  const index = rows.indexOf(theme);
                  const selected = theme.id === (theme.kind === "light" ? state.light : state.dark);
                  return (
                    <div
                      key={theme.id}
                      ref={(el) => {
                        rowRefs.current[index] = el;
                      }}
                      role="option"
                      aria-selected={selected}
                      tabIndex={-1}
                      onClick={() => select(theme.id)}
                      onKeyDown={(event) => {
                        if (event.key !== "Enter") return;
                        event.preventDefault();
                        select(theme.id);
                      }}
                      onFocus={() => preview(theme.id)}
                      // Only while open: the exit animation moves rows under a still pointer, which would
                      // otherwise preview a row after the menu has closed.
                      onPointerEnter={() => {
                        if (open) preview(theme.id);
                      }}
                      className="flex cursor-pointer items-center gap-2.5 rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-accent focus:bg-accent focus:text-accent-foreground"
                    >
                      <span
                        data-theme={theme.id}
                        className="flex h-[18px] w-11 shrink-0 overflow-hidden rounded-sm border"
                      >
                        <span className="flex-1 bg-background" />
                        <span className="flex-1 bg-sidebar" />
                        <span className="flex-1 bg-foreground" />
                        <span className="flex-1 bg-link" />
                      </span>
                      <span className="min-w-0 flex-1 truncate">{theme.name}</span>
                      {selected ? <Check className="size-4 shrink-0" aria-hidden /> : null}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}

        {lightDarkOnly ? null : (
          <p className="border-t pt-2 text-xs text-muted-foreground">
            Light: {lightName} · Dark: {darkName}
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}

/**
 * The menu trigger. With a custom `trigger`, clones it with the popover's props merged in the
 * way Radix Slot does: the trigger's own props win, except that handlers both sides set run
 * (trigger's first, all arguments passed), `className` is joined, `style` is merged, and `ref`
 * is composed so both refs receive the node. Without one, renders the default icon button.
 * `ref` arrives in `props` (React 19).
 */
function ThemeTrigger({ trigger, ...props }: { trigger?: ReactElement } & ComponentProps<"button">) {
  if (!trigger) {
    return (
      <Button variant="ghost" size="icon" aria-label="Theme" {...props}>
        <Palette />
      </Button>
    );
  }
  const own = trigger.props as Record<string, unknown>;
  const incoming = props as Record<string, unknown>;
  // An own prop of undefined does not override the incoming one, as with Radix Slot.
  const merged: Record<string, unknown> = { ...incoming };
  for (const [key, value] of Object.entries(own)) {
    if (value !== undefined) merged[key] = value;
  }
  for (const key of Object.keys(incoming)) {
    const theirs = own[key];
    const ours = incoming[key];
    if (/^on[A-Z]/.test(key) && typeof theirs === "function" && typeof ours === "function") {
      merged[key] = (...args: unknown[]) => {
        theirs(...args);
        ours(...args);
      };
    }
  }
  if (typeof own.className === "string" && typeof incoming.className === "string") {
    merged.className = `${incoming.className} ${own.className}`;
  }
  if (typeof own.style === "object" && own.style !== null && typeof incoming.style === "object") {
    merged.style = { ...incoming.style, ...own.style };
  }
  if (incoming.ref) {
    merged.ref = own.ref ? composeRefsCached(incoming.ref, own.ref) : incoming.ref;
  }
  return cloneElement(trigger, merged);
}

type ComposedRef = (node: unknown) => (() => void) | undefined;

/** The composed ref for each pair of refs, so a re-render keeps the same callback ref. */
const composedRefs = new WeakMap<object, WeakMap<object, ComposedRef>>();

/**
 * Composes two refs into one callback ref, as Radix's composeRefs does. The composed ref is
 * cached per pair. React runs a callback ref's cleanup each time the ref changes, so a new
 * function per render would run the trigger's cleanup on every re-render.
 */
function composeRefsCached(first: unknown, second: unknown): ComposedRef {
  if (!isRefObject(first) || !isRefObject(second)) return composeRefs(first, second);
  let byFirst = composedRefs.get(first);
  if (!byFirst) {
    byFirst = new WeakMap();
    composedRefs.set(first, byFirst);
  }
  let composed = byFirst.get(second);
  if (!composed) {
    composed = composeRefs(first, second);
    byFirst.set(second, composed);
  }
  return composed;
}

/** Callback refs and object refs can key a cache. Other values cannot. */
function isRefObject(ref: unknown): ref is object {
  return typeof ref === "function" || (typeof ref === "object" && ref !== null);
}

/** Calls both refs with the node. Returns a cleanup when either ref returned one. */
function composeRefs(first: unknown, second: unknown): ComposedRef {
  return (node: unknown) => {
    const refs = [first, second];
    const cleanups = refs.map((ref) => setRef(ref, node));
    if (!cleanups.some((cleanup) => typeof cleanup === "function")) return undefined;
    return () => {
      refs.forEach((ref, index) => {
        const cleanup = cleanups[index];
        if (typeof cleanup === "function") cleanup();
        else setRef(ref, null);
      });
    };
  };
}

/**
 * Sets a callback or object ref to `node`. Other values are ignored. Returns what a callback
 * ref returned, which may be a cleanup. Object refs and other values return undefined.
 */
function setRef(ref: unknown, node: unknown): unknown {
  if (typeof ref === "function") {
    return ref(node);
  }
  if (typeof ref === "object" && ref !== null) {
    (ref as { current: unknown }).current = node;
  }
  return undefined;
}
