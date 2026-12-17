"use client";

import { useState } from "react";
import { MessageSquareWarning } from "lucide-react";

import { Button } from "../ui/button.tsx";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../ui/tooltip.tsx";
import { FeedbackDialog } from "./FeedbackDialog.tsx";
import type { FeedbackSend } from "../lib/feedback.ts";

/** Header icon button that opens the report-a-problem dialog. */
export function FeedbackButton({
  send,
  context,
  maxScreenshots,
}: {
  /** Sends the payload. Resolve with `{ ok: true }` or `{ ok: false, status }`. Reject on network failure. */
  readonly send: FeedbackSend;
  /** Extra payload fields, for example the app mode. Spread last into the payload. */
  readonly context?: () => Record<string, string>;
  /** Opt-in: how many screenshots one report can hold. Default 1. */
  readonly maxScreenshots?: number;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {/* The provider is here, not only in the tooltip item, because the tooltip primitive has none. */}
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Report a problem" onClick={() => setOpen(true)}>
              <MessageSquareWarning />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Report a problem</TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <FeedbackDialog
        open={open}
        onOpenChange={setOpen}
        send={send}
        context={context}
        maxScreenshots={maxScreenshots}
      />
    </>
  );
}
