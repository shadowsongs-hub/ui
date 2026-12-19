import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

// Real-browser test: jsdom has no CSS, so the painted theme token is read in Chromium with the
// real theme.css and Tailwind classes.
// @ts-expect-error -- side-effect CSS import, handled by the Vite plugin
import "./ThemeMenu.browser.css";
import { ThemeMenu } from "./ThemeMenu";
import { ThemeProvider } from "./ThemeProvider";

// The --background token of [data-theme="gruvbox-dark"] in theme.css.
const GRUVBOX_DARK_BACKGROUND = "#242424";

describe("ThemeMenu with one light and one dark theme offered", () => {
  it("shows only the mode control, and picking Dark paints the dark theme", async () => {
    render(
      <ThemeProvider
        config={{ storagePrefix: "browser-menu", themes: ["gruvbox-light", "gruvbox-dark"] }}
      >
        <ThemeMenu />
      </ThemeProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Theme" }));

    expect(screen.getByRole("radio", { name: "Dark" })).toBeTruthy();
    expect(screen.queryByRole("listbox", { name: "Themes" })).toBeNull();
    expect(screen.queryByText(/^Light:/)).toBeNull();

    fireEvent.click(screen.getByRole("radio", { name: "Dark" }));

    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe("gruvbox-dark");
    });
    const background = getComputedStyle(document.documentElement)
      .getPropertyValue("--background")
      .trim();
    expect(background).toBe(GRUVBOX_DARK_BACKGROUND);
  });
});
