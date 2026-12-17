import { describe, expect, it } from "vitest";

import { classifyNpmView, type NpmViewResult, planRelease, PUBLISH_ORDER } from "./release-plan.ts";

const CONTRACT = PUBLISH_ORDER[0];
const CHAT = PUBLISH_ORDER[1];
const THEME = PUBLISH_ORDER[2];
const FEEDBACK = PUBLISH_ORDER[3];

/** Each package at its own version: the chat pair at 0.18.0, theme and feedback at 0.1.0. */
const VERSION_OF: Record<string, string> = {
  [CONTRACT.name]: "0.18.0",
  [CHAT.name]: "0.18.0",
  [THEME.name]: "0.1.0",
  [FEEDBACK.name]: "0.1.0",
};

type Pkg = (typeof PUBLISH_ORDER)[number];

function published(pkg: Pkg): NpmViewResult {
  const version = VERSION_OF[pkg.name]!;
  return { name: pkg.name, dir: pkg.dir, version, status: 0, stdout: `${version}\n`, stderr: "" };
}

function missing(pkg: Pkg): NpmViewResult {
  const version = VERSION_OF[pkg.name]!;
  const stderr = `npm error code E404\nnpm error 404 No match found for version ${version}`;
  return { name: pkg.name, dir: pkg.dir, version, status: 1, stdout: "", stderr };
}

function authError(pkg: Pkg): NpmViewResult {
  const version = VERSION_OF[pkg.name]!;
  const stderr = "npm error code E401\nnpm error 401 Unauthorized - GET https://registry.npmjs.org";
  return { name: pkg.name, dir: pkg.dir, version, status: 1, stdout: "", stderr };
}

describe("planRelease", () => {
  it("TC1: chat pair published at 0.18.0, theme and feedback missing at 0.1.0 → publishes theme then feedback", () => {
    expect(
      planRelease([published(CONTRACT), published(CHAT), missing(THEME), missing(FEEDBACK)]),
    ).toEqual({ ok: true, toPublish: [THEME.dir, FEEDBACK.dir] });
  });

  it("TC2: all four missing → publishes all four in order; all four published → publishes nothing", () => {
    const allMissing = PUBLISH_ORDER.map(missing);
    expect(planRelease(allMissing)).toEqual({
      ok: true,
      toPublish: [CONTRACT.dir, CHAT.dir, THEME.dir, FEEDBACK.dir],
    });
    const allPublished = PUBLISH_ORDER.map(published);
    expect(planRelease(allPublished)).toEqual({ ok: true, toPublish: [] });
  });

  it("TC3: an E401 on feedback only → the plan fails, publishes nothing, and names feedback at its version", () => {
    const plan = planRelease([published(CONTRACT), published(CHAT), published(THEME), authError(FEEDBACK)]);
    expect(plan.ok).toBe(false);
    if (!plan.ok) {
      expect(plan.message).toContain("E401");
      expect(plan.message).toContain(`${FEEDBACK.name}@0.1.0`);
    }
  });

  it("TC4: an auth error (not 404) → the plan fails and publishes nothing", () => {
    const plan = planRelease([authError(CONTRACT), missing(CHAT), missing(THEME), missing(FEEDBACK)]);
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.message).toContain("E401");
  });

  it("an error on a later package also blocks the earlier ones", () => {
    const plan = planRelease([missing(CONTRACT), authError(CHAT), missing(THEME), missing(FEEDBACK)]);
    expect(plan.ok).toBe(false);
  });
});

describe("classifyNpmView", () => {
  it("exit 0 with a different version printed is an error, not published", () => {
    const result = { ...published(CHAT), stdout: "0.0.9\n" };
    expect(classifyNpmView(result).state).toBe("error");
  });

  it("a 403 is an error, not missing", () => {
    const result = { name: CHAT.name, dir: CHAT.dir, version: "0.18.0", status: 1, stdout: "", stderr: "npm error code E403" };
    expect(classifyNpmView(result).state).toBe("error");
  });

  it("classifies a theme result at theme's own version, not the chat version", () => {
    expect(classifyNpmView(published(THEME)).state).toBe("published");
    expect(classifyNpmView({ ...published(THEME), stdout: "0.18.0\n" }).state).toBe("error");
  });
});

describe("PUBLISH_ORDER", () => {
  it("lists the four packages, chat-contract first", () => {
    expect(PUBLISH_ORDER.map((pkg) => pkg.key)).toEqual(["chatContract", "chat", "theme", "feedback"]);
  });
});
