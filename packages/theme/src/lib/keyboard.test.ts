import { describe, expect, it } from "vitest";

import { modeStep, rowStep, stepIndex } from "./keyboard";

describe("rowStep", () => {
  it("maps the arrow keys and nothing else", () => {
    expect(rowStep("ArrowDown")).toBe(1);
    expect(rowStep("ArrowUp")).toBe(-1);
    expect(rowStep("Enter")).toBeNull();
    expect(rowStep("ArrowLeft")).toBeNull();
  });
});

describe("stepIndex", () => {
  it("moves one row at a time", () => {
    expect(stepIndex(2, 1, 5)).toBe(3);
    expect(stepIndex(2, -1, 5)).toBe(1);
  });

  it("wraps from the last row to the first and back", () => {
    expect(stepIndex(4, 1, 5)).toBe(0);
    expect(stepIndex(0, -1, 5)).toBe(4);
  });

  it("starts at the first row going down and the last going up when no row is current", () => {
    expect(stepIndex(-1, 1, 5)).toBe(0);
    expect(stepIndex(-1, -1, 5)).toBe(4);
  });

  it("returns -1 for an empty list", () => {
    expect(stepIndex(-1, 1, 0)).toBe(-1);
    expect(stepIndex(0, -1, 0)).toBe(-1);
  });
});

describe("modeStep", () => {
  it("maps ArrowRight to 1 and ArrowLeft to -1", () => {
    expect(modeStep("ArrowRight")).toBe(1);
    expect(modeStep("ArrowLeft")).toBe(-1);
  });

  it("maps Home to first and End to last", () => {
    expect(modeStep("Home")).toBe("first");
    expect(modeStep("End")).toBe("last");
  });

  it("maps ArrowUp, ArrowDown, Enter and a letter to null", () => {
    expect(modeStep("ArrowUp")).toBeNull();
    expect(modeStep("ArrowDown")).toBeNull();
    expect(modeStep("Enter")).toBeNull();
    expect(modeStep("a")).toBeNull();
  });

  it("wraps a step from the last mode to the first via stepIndex", () => {
    expect(stepIndex(2, modeStep("ArrowRight") as 1, 3)).toBe(0);
  });

  it("wraps a step from the first mode to the last via stepIndex", () => {
    expect(stepIndex(0, modeStep("ArrowLeft") as -1, 3)).toBe(2);
  });
});
