// @vitest-environment jsdom
import { createRef } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ThemeMenu, type ModeSwitchProps } from "./ThemeMenu";
import { ThemeProvider } from "./ThemeProvider";

describe("ThemeMenu", () => {
  it("selects Nord in Dark mode and stores it under the prefix", () => {
    render(
      <ThemeProvider config={{ storagePrefix: "test" }}>
        <ThemeMenu />
      </ThemeProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Theme" }));
    fireEvent.click(screen.getByRole("radio", { name: "Dark" }));
    fireEvent.click(screen.getByRole("option", { name: "Nord" }));

    expect(document.documentElement.dataset.theme).toBe("nord");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(window.localStorage.getItem("test.theme.dark")).toBe("nord");
  });

  it("renders the default mode radios when no mode switch is given", () => {
    render(
      <ThemeProvider config={{ storagePrefix: "test" }}>
        <ThemeMenu />
      </ThemeProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Theme" }));

    expect(screen.getByRole("radio", { name: "Dark" })).toBeTruthy();
  });

  it("renders a custom mode switch in place of the default radios", () => {
    render(
      <ThemeProvider config={{ storagePrefix: "test" }}>
        <ThemeMenu renderModeSwitch={CustomModeSwitch} />
      </ThemeProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Theme" }));
    fireEvent.click(screen.getByRole("button", { name: "Dark" }));

    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(window.localStorage.getItem("test.theme.mode")).toBe("dark");
    expect(document.querySelector("[data-segmented-switch]")).not.toBeNull();
    expect(screen.queryByRole("radio", { name: "Dark" })).toBeNull();
  });

  it("opens from a custom trigger in place of the default button", () => {
    render(
      <ThemeProvider config={{ storagePrefix: "test" }}>
        <ThemeMenu trigger={<button type="button" aria-label="Custom theme" />} />
      </ThemeProvider>,
    );

    expect(screen.queryByRole("button", { name: "Theme" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Custom theme" }));

    expect(screen.getByRole("listbox", { name: "Themes" })).toBeTruthy();
  });

  it("moves focus across the mode radios with Right and Left, wrapping at both ends", () => {
    renderMenu();
    openMenu();
    const light = screen.getByRole("radio", { name: "Light" });
    const dark = screen.getByRole("radio", { name: "Dark" });
    const system = screen.getByRole("radio", { name: "System" });

    light.focus();
    fireEvent.keyDown(light, { key: "ArrowRight" });
    expect(document.activeElement).toBe(dark);
    expect(system.getAttribute("aria-checked")).toBe("true");

    system.focus();
    fireEvent.keyDown(system, { key: "ArrowRight" });
    expect(document.activeElement).toBe(light);

    fireEvent.keyDown(light, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(system);
  });

  it("moves focus to the first and last mode radio with Home and End", () => {
    renderMenu();
    openMenu();
    const light = screen.getByRole("radio", { name: "Light" });
    const system = screen.getByRole("radio", { name: "System" });

    system.focus();
    fireEvent.keyDown(system, { key: "Home" });
    expect(document.activeElement).toBe(light);

    fireEvent.keyDown(light, { key: "End" });
    expect(document.activeElement).toBe(system);
  });

  it("gives tab focus only to the checked mode radio", () => {
    renderMenu();
    openMenu();

    expect(screen.getByRole("radio", { name: "System" }).tabIndex).toBe(0);
    expect(screen.getByRole("radio", { name: "Light" }).tabIndex).toBe(-1);
    expect(screen.getByRole("radio", { name: "Dark" }).tabIndex).toBe(-1);
  });

  it("moves Down from a mode radio to a theme row, not to another radio", () => {
    renderMenu();
    openMenu();
    const light = screen.getByRole("radio", { name: "Light" });

    light.focus();
    fireEvent.keyDown(light, { key: "ArrowDown" });

    expect(document.activeElement?.getAttribute("role")).toBe("option");
  });

  it("renders the default trigger as one button with no button inside it", () => {
    renderMenu();

    const triggers = screen.getAllByRole("button", { name: "Theme" });
    expect(triggers).toHaveLength(1);
    expect(triggers[0].querySelector("button")).toBeNull();
  });

  it("runs a custom trigger's own onClick and still opens the menu", () => {
    const onClick = vi.fn();
    render(
      <ThemeProvider config={{ storagePrefix: "test" }}>
        <ThemeMenu trigger={<button type="button" aria-label="Custom theme" onClick={onClick} />} />
      </ThemeProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Custom theme" }));

    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("listbox", { name: "Themes" })).toBeTruthy();
  });

  it("keeps a custom trigger's own ref and still opens the menu from it", () => {
    const ref = createRef<HTMLButtonElement>();
    render(
      <ThemeProvider config={{ storagePrefix: "test" }}>
        <ThemeMenu trigger={<button type="button" aria-label="Custom theme" ref={ref} />} />
      </ThemeProvider>,
    );

    expect(ref.current).toBe(screen.getByRole("button", { name: "Custom theme" }));
    fireEvent.click(screen.getByRole("button", { name: "Custom theme" }));
    expect(screen.getByRole("listbox", { name: "Themes" })).toBeTruthy();
  });

  it("runs a custom trigger's callback ref cleanup on unmount and still opens the menu", () => {
    const cleanup = vi.fn();
    const ref = vi.fn(() => cleanup);
    const { unmount } = render(
      <ThemeProvider config={{ storagePrefix: "test" }}>
        <ThemeMenu trigger={<button type="button" aria-label="Custom theme" ref={ref} />} />
      </ThemeProvider>,
    );

    expect(ref).toHaveBeenCalledWith(screen.getByRole("button", { name: "Custom theme" }));
    fireEvent.click(screen.getByRole("button", { name: "Custom theme" }));
    expect(screen.getByRole("listbox", { name: "Themes" })).toBeTruthy();

    unmount();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("keeps a custom trigger's own data attribute and class name", () => {
    render(
      <ThemeProvider config={{ storagePrefix: "test" }}>
        <ThemeMenu
          trigger={
            <button type="button" aria-label="Custom theme" data-testid="mine" className="mine" />
          }
        />
      </ThemeProvider>,
    );

    const trigger = screen.getByTestId("mine");
    expect(trigger.getAttribute("aria-label")).toBe("Custom theme");
    expect(trigger.classList.contains("mine")).toBe(true);
  });

  it("still opens the menu when the custom trigger's onClick is undefined", () => {
    const noHandler: (() => void) | undefined = undefined;
    render(
      <ThemeProvider config={{ storagePrefix: "test" }}>
        <ThemeMenu
          trigger={<button type="button" aria-label="Custom theme" onClick={noHandler} />}
        />
      </ThemeProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Custom theme" }));

    expect(screen.getByRole("listbox", { name: "Themes" })).toBeTruthy();
  });
  it("lists only the offered themes, in table order", () => {
    render(
      <ThemeProvider
        config={{ storagePrefix: "test", themes: ["nord", "notion-light", "gruvbox-light", "notion-dark"] }}
      >
        <ThemeMenu />
      </ThemeProvider>,
    );
    openMenu();

    const names = screen.getAllByRole("option").map((option) => option.textContent);
    expect(names).toEqual(["Notion Light", "Gruvbox Light", "Notion Dark", "Nord"]);
  });

  it("hides the theme list and footer when one light and one dark theme are offered", () => {
    render(
      <ThemeProvider config={{ storagePrefix: "test", themes: ["gruvbox-light", "gruvbox-dark"] }}>
        <ThemeMenu />
      </ThemeProvider>,
    );
    openMenu();

    expect(screen.getByRole("radiogroup", { name: "Mode" })).toBeTruthy();
    expect(screen.queryByRole("listbox", { name: "Themes" })).toBeNull();
    expect(screen.queryByText(/^Light:/)).toBeNull();

    fireEvent.click(screen.getByRole("radio", { name: "Dark" }));
    expect(document.documentElement.dataset.theme).toBe("gruvbox-dark");
  });
});

function renderMenu() {
  render(
    <ThemeProvider config={{ storagePrefix: "test" }}>
      <ThemeMenu />
    </ThemeProvider>,
  );
}

function openMenu() {
  fireEvent.click(screen.getByRole("button", { name: "Theme" }));
}

/** A segmented switch with one button per mode, as an app might keep its own. */
function CustomModeSwitch({ value, onValueChange, modes, labels }: ModeSwitchProps) {
  return (
    <div data-segmented-switch="">
      {modes.map((mode) => (
        <button
          key={mode}
          type="button"
          aria-pressed={value === mode}
          onClick={() => onValueChange(mode)}
        >
          {labels[mode]}
        </button>
      ))}
    </div>
  );
}
