// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { copyText } from "./clipboard";

type ExecCommand = (commandId: string) => boolean;

/** Replaces `navigator.clipboard` with a stub, or removes it when `writeText` is undefined. */
function stubClipboard(writeText: ((text: string) => Promise<void>) | undefined) {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: writeText === undefined ? undefined : { writeText },
  });
}

function stubExecCommand(impl: ExecCommand) {
  const spy = vi.fn(impl);
  Object.defineProperty(document, "execCommand", { configurable: true, value: spy });
  return spy;
}

describe("copyText", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  afterEach(() => {
    stubClipboard(undefined);
    Reflect.deleteProperty(document, "execCommand");
    vi.restoreAllMocks();
  });

  it("uses the Clipboard API and resolves true without execCommand", async () => {
    const writeText = vi.fn(async () => {});
    stubClipboard(writeText);
    const exec = stubExecCommand(() => true);
    await expect(copyText("echo hi")).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith("echo hi");
    expect(exec).not.toHaveBeenCalled();
  });

  it("falls back to execCommand when the Clipboard API is missing, with the exact text selected", async () => {
    stubClipboard(undefined);
    let selectedText: string | undefined;
    const exec = stubExecCommand((command) => {
      expect(command).toBe("copy");
      const active = document.activeElement as HTMLTextAreaElement;
      selectedText = active.value.substring(active.selectionStart ?? 0, active.selectionEnd ?? 0);
      return true;
    });
    await expect(copyText("a\n\tb\n\nc")).resolves.toBe(true);
    expect(exec).toHaveBeenCalledTimes(1);
    expect(selectedText).toBe("a\n\tb\n\nc");
  });

  it("falls back to execCommand when writeText rejects and resolves its result", async () => {
    stubClipboard(async () => {
      throw new DOMException("denied", "NotAllowedError");
    });
    const exec = stubExecCommand(() => false);
    await expect(copyText("x")).resolves.toBe(false);
    expect(exec).toHaveBeenCalledWith("copy");
  });

  it("resolves false and does not throw when execCommand throws", async () => {
    stubClipboard(undefined);
    stubExecCommand(() => {
      throw new Error("unsupported");
    });
    await expect(copyText("x")).resolves.toBe(false);
  });

  it("leaves no textarea behind and restores focus after the fallback", async () => {
    stubClipboard(undefined);
    stubExecCommand(() => true);
    const button = document.createElement("button");
    document.body.append(button);
    button.focus();
    await copyText("x");
    expect(document.querySelector("textarea")).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("leaves no textarea behind and restores focus when both paths fail", async () => {
    stubClipboard(async () => {
      throw new Error("denied");
    });
    stubExecCommand(() => {
      throw new Error("unsupported");
    });
    const button = document.createElement("button");
    document.body.append(button);
    button.focus();
    await copyText("x");
    expect(document.querySelector("textarea")).toBeNull();
    expect(document.activeElement).toBe(button);
  });
});
