import { Prism } from "prism-react-renderer";
import { describe, expect, it } from "vitest";

import { registerBash } from "./prism-bash";

/** The token types at the top level of a tokenized line, in order. Plain text is skipped. */
function tokenTypes(code: string): { type: string; content: string }[] {
  const tokens = Prism.tokenize(code, Prism.languages.bash!);
  return tokens.flatMap((token) =>
    typeof token === "string" ? [] : [{ type: token.type, content: String(token.content) }],
  );
}

describe("registerBash", () => {
  it("registers bash with the sh and shell aliases as one grammar", () => {
    registerBash(Prism);
    expect(Prism.languages.bash).toBeDefined();
    expect(Prism.languages.sh).toBe(Prism.languages.bash);
    expect(Prism.languages.shell).toBe(Prism.languages.bash);
  });

  it("marks a command name as a function token", () => {
    registerBash(Prism);
    expect(tokenTypes("git pull --ff-only origin main")).toContainEqual({
      type: "function",
      content: "git",
    });
  });

  it("marks a comment, a builtin and a string", () => {
    registerBash(Prism);
    const tokens = tokenTypes("# note\ncd /opt && echo 'x'");
    expect(tokens).toContainEqual({ type: "comment", content: "# note" });
    expect(tokens).toContainEqual({ type: "builtin", content: "cd" });
    expect(tokens).toContainEqual({ type: "string", content: "'x'" });
  });

  it("keeps the first grammar when called again", () => {
    registerBash(Prism);
    const first = Prism.languages.bash;
    registerBash(Prism);
    expect(Prism.languages.bash).toBe(first);
  });
});
