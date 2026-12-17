// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ThemeProvider, useTheme } from "./ThemeProvider";

/** Shows the stored dark preference and selects Nord when clicked. */
function Probe({ id }: { readonly id: string }) {
  const { state, select } = useTheme();
  return (
    <div>
      <span data-testid={id}>{state.dark}</span>
      <button onClick={() => select("nord")}>{`select ${id}`}</button>
    </div>
  );
}

describe("ThemeProvider", () => {
  it("reads the stored values under its own prefix", () => {
    window.localStorage.setItem("beta.theme.dark", "tokyo-night");
    render(
      <ThemeProvider config={{ storagePrefix: "beta" }}>
        <Probe id="beta" />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("beta").textContent).toBe("tokyo-night");
  });

  it("keeps two providers with different prefixes apart", () => {
    render(
      <>
        <ThemeProvider config={{ storagePrefix: "alpha" }}>
          <Probe id="alpha" />
        </ThemeProvider>
        <ThemeProvider config={{ storagePrefix: "beta" }}>
          <Probe id="beta" />
        </ThemeProvider>
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "select alpha" }));

    expect(window.localStorage.getItem("alpha.theme.dark")).toBe("nord");
    expect(window.localStorage.getItem("beta.theme.dark")).toBeNull();
    expect(screen.getByTestId("alpha").textContent).toBe("nord");
    expect(screen.getByTestId("beta").textContent).toBe("notion-dark");
  });
});
