"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
} from "react";

import { Button } from "../ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog.tsx";
import { Textarea } from "../ui/textarea.tsx";
import {
  CLOSE_AFTER_MS,
  IMAGE_TYPES,
  MAX_CHARS,
  MESSAGES,
  MIN_CHARS,
  checkImage,
  imageFromItems,
  messageForStatus,
  tooManyImagesMessage,
  type FeedbackPayload,
  type FeedbackSend,
} from "../lib/feedback.ts";

function readDataUrl(file: File): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(file);
  });
}

interface Status {
  readonly text: string;
  readonly kind: "" | "ok" | "error";
}

const NO_STATUS: Status = { text: "", kind: "" };
const STATUS_CLASS: Record<Status["kind"], string> = {
  "": "text-muted-foreground",
  ok: "text-success",
  error: "text-destructive",
};
const KBD = "rounded-sm bg-muted px-1 font-mono text-xs text-foreground";

export interface FeedbackDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly send: FeedbackSend;
  /** Extra fields for the payload. They are spread last, so they can add or replace fields. */
  readonly context?: () => Record<string, string>;
  /**
   * Opt-in: how many screenshots one report can hold. The default, 1, keeps one screenshot
   * that a new one replaces. Above 1, each new screenshot is added, and the payload also
   * carries `screenshots`.
   */
  readonly maxScreenshots?: number;
}

/**
 * The report-a-problem dialog. The text and the screenshots live here, not in DialogContent,
 * so they survive closing and reopening. A reply to a send from before a close or an earlier
 * open is ignored.
 */
export function FeedbackDialog({
  open,
  onOpenChange,
  send,
  context,
  maxScreenshots = 1,
}: FeedbackDialogProps) {
  const max = Math.max(1, Math.floor(maxScreenshots));
  const multiple = max > 1;
  const [description, setDescription] = useState("");
  const [screenshots, setScreenshots] = useState<string[]>([]);
  const [status, setStatus] = useState<Status>(NO_STATUS);
  const [sending, setSending] = useState(false);
  const [dragover, setDragover] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const session = useRef(0);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const detailsId = useId();

  // Each open starts a new session with a clear status. The text and the screenshots are kept.
  const [shownOpen, setShownOpen] = useState(open);
  if (open !== shownOpen) {
    setShownOpen(open);
    if (open) {
      setStatus(NO_STATUS);
      setSending(false);
    }
  }

  // Each open and each close starts a new session, so a reply to an earlier send is ignored.
  // The text and the screenshots are kept.
  useEffect(() => {
    if (closeTimer.current !== null) clearTimeout(closeTimer.current);
    session.current += 1;
  }, [open]);

  useEffect(
    () => () => {
      if (closeTimer.current !== null) clearTimeout(closeTimer.current);
    },
    [],
  );

  function clearScreenshots() {
    setScreenshots([]);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function removeScreenshot(index: number) {
    setScreenshots((current) => current.filter((_, i) => i !== index));
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  // One screenshot replaces the last one. Several are added up to the maximum, and the files
  // past it are refused with an error line.
  function takeFiles(files: readonly File[]) {
    if (files.length === 0) return;
    const room = multiple ? max - screenshots.length : 1;
    const taken = files.slice(0, Math.max(room, 0));
    for (const file of taken) {
      const error = checkImage(file);
      if (error) {
        setStatus({ text: error, kind: "error" });
        return;
      }
    }
    if (taken.length < files.length) setStatus({ text: tooManyImagesMessage(max), kind: "error" });
    // Read every file first, then add them in one update, so they keep the order they were given.
    void Promise.all(taken.map(readDataUrl)).then((urls) => {
      setScreenshots((current) => (multiple ? [...current, ...urls].slice(0, max) : urls.slice(0, 1)));
      if (taken.length === files.length) setStatus(NO_STATUS);
    });
  }

  // Anywhere in the dialog. Plain text paste is left alone, so it still reaches the textarea.
  function handlePaste(event: ClipboardEvent<HTMLDivElement>) {
    const file = imageFromItems(event.clipboardData?.items);
    if (!file) return;
    event.preventDefault();
    takeFiles([file]);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragover(true);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragover(false);
    const files = Array.from(event.dataTransfer?.files ?? []);
    takeFiles(multiple ? files : files.slice(0, 1));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = description.trim();
    if (text.length < MIN_CHARS) {
      setStatus({ text: MESSAGES.tooShort, kind: "error" });
      textareaRef.current?.focus();
      return;
    }
    const payload: FeedbackPayload = {
      description: text,
      page_url: window.location.href,
      viewport: `${window.innerWidth}x${window.innerHeight}`,
      screenshot: screenshots[0] ?? "",
      ...(multiple ? { screenshots } : {}),
      ...context?.(),
    };
    const sent = session.current;
    setSending(true);
    setStatus({ text: MESSAGES.sending, kind: "" });
    try {
      const result = await send(payload);
      if (sent !== session.current) return;
      if (result.ok) {
        setDescription("");
        clearScreenshots();
        setStatus({ text: MESSAGES.thanks, kind: "ok" });
        closeTimer.current = setTimeout(() => onOpenChange(false), CLOSE_AFTER_MS);
        return;
      }
      setSending(false);
      setStatus({ text: messageForStatus(result.status), kind: "error" });
    } catch {
      if (sent !== session.current) return;
      setSending(false);
      setStatus({ text: MESSAGES.offline, kind: "error" });
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="data-[dragover]:ring-2 data-[dragover]:ring-ring"
        data-dragover={dragover ? "" : undefined}
        onPaste={handlePaste}
        onDragOver={handleDragOver}
        onDragLeave={() => setDragover(false)}
        onDrop={handleDrop}
      >
        <DialogHeader>
          <DialogTitle>Report a problem</DialogTitle>
          <DialogDescription>
            Report a bug or something that looks wrong. We attach this page&apos;s address and your
            window size.
          </DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="grid gap-4">
          <div className="grid gap-2">
            <label htmlFor={detailsId} className="text-sm font-medium">
              Details
            </label>
            {/* autoFocus, not the DialogContent open-autofocus callback: that prop is Radix-only and fails type-check in Base UI apps. */}
            <Textarea
              id={detailsId}
              ref={textareaRef}
              autoFocus
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="What went wrong? What did you expect?"
              maxLength={MAX_CHARS}
              rows={6}
            />
          </div>

          <div className="grid gap-2 text-sm text-muted-foreground">
            {multiple ? (
              <p>
                <strong>Add screenshots (optional, up to {max}).</strong> Close this box, copy an
                area of the screen, then reopen it and paste. Repeat for each screenshot. Your text
                and screenshots stay here while you stay on this page.
              </p>
            ) : (
              <p>
                <strong>Add a screenshot (optional).</strong> Close this box, copy an area of the
                screen, then reopen it and paste. Your text stays here while you stay on this page.
              </p>
            )}
            <ul className="list-disc space-y-1 pl-5">
              <li>
                Mac: <kbd className={KBD}>Cmd + Ctrl + Shift + 4</kbd> copies an area, then{" "}
                <kbd className={KBD}>Cmd + V</kbd> to paste.
              </li>
              <li>
                Windows: <kbd className={KBD}>Win + Shift + S</kbd> copies an area, then{" "}
                <kbd className={KBD}>Ctrl + V</kbd> to paste.
              </li>
            </ul>
            <p>
              Or drop an image here, or{" "}
              <label className="cursor-pointer text-link underline">
                choose a file
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={IMAGE_TYPES.join(",")}
                  multiple={multiple}
                  className="sr-only"
                  onChange={(event) => {
                    const picked = Array.from(event.target.files ?? []);
                    takeFiles(multiple ? picked : picked.slice(0, 1));
                  }}
                />
              </label>
              .
            </p>
            {screenshots.map((shot, index) => (
              <div key={index} className="flex min-w-0 items-start gap-3">
                <img
                  src={shot}
                  alt={multiple ? `Screenshot ${index + 1} to send` : "Screenshot to send"}
                  className="max-h-40 max-w-full min-w-0 rounded-md border object-contain"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                  aria-label={multiple ? `Remove screenshot ${index + 1}` : undefined}
                  onClick={() => removeScreenshot(index)}
                >
                  Remove
                </Button>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <p
              role="status"
              aria-live="polite"
              className={`min-w-0 flex-1 text-sm ${STATUS_CLASS[status.kind]}`}
            >
              {status.text}
            </p>
            <Button
              type="button"
              variant="outline"
              className="shrink-0"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" className="shrink-0" disabled={sending}>
              Send report
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
