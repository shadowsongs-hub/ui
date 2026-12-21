// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FeedbackButton } from "./FeedbackButton.tsx";
import { tooManyImagesMessage, type FeedbackPayload, type FeedbackSendResult } from "../lib/feedback.ts";

const PNG = () => new File(["png"], "shot.png", { type: "image/png" });

function renderButton(send: (payload: FeedbackPayload) => Promise<FeedbackSendResult>, context?: () => Record<string, string>) {
  return render(<FeedbackButton send={send} context={context} />);
}

function openDialog() {
  fireEvent.click(screen.getByRole("button", { name: "Report a problem" }));
}

function typeDetails(text: string) {
  fireEvent.change(screen.getByLabelText("Details"), { target: { value: text } });
}

function submit() {
  fireEvent.click(screen.getByRole("button", { name: "Send report" }));
}

describe("FeedbackDialog", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("takes a pasted image and sends it as a data URL", async () => {
    const send = vi.fn().mockResolvedValue({ ok: true });
    renderButton(send);
    openDialog();
    fireEvent.paste(screen.getByLabelText("Details"), {
      clipboardData: { items: [{ kind: "file", type: "image/png", getAsFile: () => PNG() }] },
    });

    expect(await screen.findByAltText("Screenshot to send")).toBeTruthy();
    typeDetails("The chart is blank");
    submit();
    await waitFor(() => expect(send).toHaveBeenCalled());
    expect(send.mock.calls[0][0].screenshot).toMatch(/^data:image\/png;base64,/);
  });

  it("takes a dropped image", async () => {
    renderButton(vi.fn());
    openDialog();
    fireEvent.drop(screen.getByRole("dialog"), { dataTransfer: { files: [PNG()] } });

    expect(await screen.findByAltText("Screenshot to send")).toBeTruthy();
  });

  it("takes a picked file, and Remove clears it", async () => {
    renderButton(vi.fn());
    openDialog();
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, {
      target: { files: [PNG()] },
    });

    expect(await screen.findByAltText("Screenshot to send")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(screen.queryByAltText("Screenshot to send")).toBeNull();
  });

  it("rejects a file that is not PNG, JPEG or WebP", () => {
    renderButton(vi.fn());
    openDialog();
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, {
      target: { files: [new File(["gif"], "a.gif", { type: "image/gif" })] },
    });

    expect(screen.getByText("Screenshots must be PNG, JPEG or WebP images.")).toBeTruthy();
    expect(screen.queryByAltText("Screenshot to send")).toBeNull();
  });

  it("rejects an image over 5 MB", () => {
    renderButton(vi.fn());
    openDialog();
    const big = PNG();
    Object.defineProperty(big, "size", { value: 5 * 1024 * 1024 + 1 });
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, {
      target: { files: [big] },
    });

    expect(screen.getByText("That image is over 5 MB. Try a smaller area.")).toBeTruthy();
  });

  it("asks for a few words before sending a short description", () => {
    const send = vi.fn();
    renderButton(send);
    openDialog();
    typeDetails("ab");
    submit();

    expect(screen.getByText("Add a few words about what went wrong.")).toBeTruthy();
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    [413, "Your feedback could not be sent. Try again later."],
    [422, "Check the details and the screenshot, then try again."],
    [429, "Too much feedback from your address. Try again later."],
  ])("shows the line for status %i and re-enables submit", async (status, line) => {
    renderButton(vi.fn().mockResolvedValue({ ok: false, status }));
    openDialog();
    typeDetails("The chart is blank");
    submit();

    expect(await screen.findByText(line)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Send report" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows the connection line when the send rejects", async () => {
    renderButton(vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    openDialog();
    typeDetails("The chart is blank");
    submit();

    expect(await screen.findByText("Your feedback could not be sent. Check your connection.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Send report" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows the thanks line, then closes after 1500 ms", async () => {
    vi.useFakeTimers();
    let resolveSend: (result: FeedbackSendResult) => void = () => {};
    renderButton(() => new Promise<FeedbackSendResult>((resolve) => (resolveSend = resolve)));
    openDialog();
    typeDetails("The chart is blank");
    submit();
    await act(async () => {
      resolveSend({ ok: true });
    });

    expect(screen.getByText("Thanks. We received your feedback.")).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(1499);
    });
    expect(screen.getByRole("dialog")).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("ignores a late reply after the dialog was reopened", async () => {
    let resolveSend: (result: FeedbackSendResult) => void = () => {};
    renderButton(() => new Promise<FeedbackSendResult>((resolve) => (resolveSend = resolve)));
    openDialog();
    typeDetails("The chart is blank");
    submit();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    openDialog();
    await act(async () => {
      resolveSend({ ok: true });
    });

    expect(screen.queryByText("Thanks. We received your feedback.")).toBeNull();
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect((screen.getByLabelText("Details") as HTMLTextAreaElement).value).toBe("The chart is blank");
  });

  it("keeps the text and the screenshot when a send resolves after close", async () => {
    let resolveSend: (result: FeedbackSendResult) => void = () => {};
    renderButton(() => new Promise<FeedbackSendResult>((resolve) => (resolveSend = resolve)));
    openDialog();
    fireEvent.paste(screen.getByLabelText("Details"), {
      clipboardData: { items: [{ kind: "file", type: "image/png", getAsFile: () => PNG() }] },
    });
    await screen.findByAltText("Screenshot to send");
    typeDetails("The chart is blank");
    submit();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await act(async () => {
      resolveSend({ ok: true });
    });
    openDialog();

    expect((screen.getByLabelText("Details") as HTMLTextAreaElement).value).toBe("The chart is blank");
    expect(screen.getByAltText("Screenshot to send")).toBeTruthy();
    expect(screen.queryByText("Thanks. We received your feedback.")).toBeNull();
  });

  it("ignores a late 429 after the dialog was reopened", async () => {
    let resolveSend: (result: FeedbackSendResult) => void = () => {};
    renderButton(() => new Promise<FeedbackSendResult>((resolve) => (resolveSend = resolve)));
    openDialog();
    typeDetails("The chart is blank");
    submit();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    openDialog();
    await act(async () => {
      resolveSend({ ok: false, status: 429 });
    });

    expect(screen.queryByText("Too much feedback from your address. Try again later.")).toBeNull();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("keeps plain text paste working", () => {
    renderButton(vi.fn());
    openDialog();
    const notPrevented = fireEvent.paste(screen.getByLabelText("Details"), {
      clipboardData: { items: [{ kind: "string", type: "text/plain", getAsFile: () => null }] },
    });

    expect(notPrevented).toBe(true);
    expect(screen.queryByAltText("Screenshot to send")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("sends the trimmed description, the page, the viewport and the context", async () => {
    const send = vi.fn().mockResolvedValue({ ok: false, status: 500 });
    renderButton(send, () => ({ app_mode: "playground" }));
    openDialog();
    typeDetails("  The chart is blank  ");
    submit();

    await waitFor(() => expect(send).toHaveBeenCalled());
    expect(send.mock.calls[0][0]).toEqual({
      description: "The chart is blank",
      page_url: window.location.href,
      viewport: `${window.innerWidth}x${window.innerHeight}`,
      screenshot: "",
      app_mode: "playground",
    });
  });

  it("focuses the Details textarea on every open, including after Escape", async () => {
    renderButton(vi.fn());
    openDialog();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Details")));
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    openDialog();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Details")));
  });

  it("has the accessible name Report a problem and keeps the text across close and reopen", () => {
    renderButton(vi.fn());
    openDialog();
    typeDetails("The chart is blank");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Report a problem" })).toBeTruthy();
    openDialog();

    expect((screen.getByLabelText("Details") as HTMLTextAreaElement).value).toBe("The chart is blank");
  });

  describe("maxScreenshots (opt-in)", () => {
    const shot = (body: string) => new File([body], `${body}.png`, { type: "image/png" });

    function pasteImage(file: File) {
      fireEvent.paste(screen.getByLabelText("Details"), {
        clipboardData: { items: [{ kind: "file", type: "image/png", getAsFile: () => file }] },
      });
    }

    it("by default a second screenshot replaces the first, and the payload has no screenshots", async () => {
      const send = vi.fn().mockResolvedValue({ ok: true });
      renderButton(send);
      openDialog();
      pasteImage(shot("one"));
      await screen.findByAltText("Screenshot to send");
      pasteImage(shot("two"));
      await waitFor(() =>
        expect((screen.getByAltText("Screenshot to send") as HTMLImageElement).src).toContain(btoa("two")),
      );
      expect(screen.getAllByRole("img")).toHaveLength(1);
      typeDetails("The chart is blank");
      submit();
      await waitFor(() => expect(send).toHaveBeenCalled());
      expect(send.mock.calls[0][0].screenshot).toContain(btoa("two"));
      expect("screenshots" in send.mock.calls[0][0]).toBe(false);
    });

    it("adds each screenshot across close and reopen, and sends them all in order", async () => {
      const send = vi.fn().mockResolvedValue({ ok: true });
      render(<FeedbackButton send={send} maxScreenshots={3} />);
      openDialog();
      pasteImage(shot("one"));
      await screen.findByAltText("Screenshot 1 to send");
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      openDialog();
      pasteImage(shot("two"));
      await screen.findByAltText("Screenshot 2 to send");
      typeDetails("The chart is blank");
      submit();
      await waitFor(() => expect(send).toHaveBeenCalled());
      const payload = send.mock.calls[0][0] as FeedbackPayload;
      expect(payload.screenshots).toHaveLength(2);
      expect(payload.screenshots?.[0]).toContain(btoa("one"));
      expect(payload.screenshots?.[1]).toContain(btoa("two"));
      expect(payload.screenshot).toBe(payload.screenshots?.[0]);
    });

    it("refuses a screenshot past the maximum with an error line", async () => {
      render(<FeedbackButton send={vi.fn()} maxScreenshots={2} />);
      openDialog();
      pasteImage(shot("one"));
      await screen.findByAltText("Screenshot 1 to send");
      pasteImage(shot("two"));
      await screen.findByAltText("Screenshot 2 to send");
      pasteImage(shot("three"));
      expect(screen.getByRole("status").textContent).toBe(tooManyImagesMessage(2));
      expect(screen.queryByAltText("Screenshot 3 to send")).toBeNull();
    });

    it("takes several dropped files up to the maximum", async () => {
      render(<FeedbackButton send={vi.fn()} maxScreenshots={2} />);
      openDialog();
      fireEvent.drop(screen.getByRole("dialog"), {
        dataTransfer: { files: [shot("one"), shot("two"), shot("three")] },
      });
      await screen.findByAltText("Screenshot 2 to send");
      expect(screen.queryByAltText("Screenshot 3 to send")).toBeNull();
      expect(screen.getByRole("status").textContent).toBe(tooManyImagesMessage(2));
    });

    it("keeps the drop order when a later file finishes reading first", async () => {
      const send = vi.fn().mockResolvedValue({ ok: true });
      const Real = globalThis.FileReader;
      // The first file's read ends last.
      class SlowFirst extends Real {
        readAsDataURL(blob: Blob) {
          const delay = (blob as File).name === "one.png" ? 20 : 0;
          setTimeout(() => super.readAsDataURL(blob), delay);
        }
      }
      vi.stubGlobal("FileReader", SlowFirst);
      try {
        render(<FeedbackButton send={send} maxScreenshots={3} />);
        openDialog();
        fireEvent.drop(screen.getByRole("dialog"), { dataTransfer: { files: [shot("one"), shot("two")] } });
        await screen.findByAltText("Screenshot 2 to send");
        typeDetails("The chart is blank");
        submit();
        await waitFor(() => expect(send).toHaveBeenCalled());
        const payload = send.mock.calls[0][0] as FeedbackPayload;
        expect(payload.screenshots?.[0]).toContain(btoa("one"));
        expect(payload.screenshots?.[1]).toContain(btoa("two"));
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it("Remove takes out only that screenshot", async () => {
      render(<FeedbackButton send={vi.fn()} maxScreenshots={3} />);
      openDialog();
      pasteImage(shot("one"));
      await screen.findByAltText("Screenshot 1 to send");
      pasteImage(shot("two"));
      await screen.findByAltText("Screenshot 2 to send");
      fireEvent.click(screen.getByRole("button", { name: "Remove screenshot 1" }));
      const left = screen.getAllByRole("img") as HTMLImageElement[];
      expect(left).toHaveLength(1);
      expect(left[0].src).toContain(btoa("two"));
    });
  });
});
