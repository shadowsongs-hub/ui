import type { ReactNode } from "react";
import { useAuiState } from "@assistant-ui/react";
import { ChevronRight } from "lucide-react";

import { formatToolGroupSummary, summarizeToolGroup, type ToolGroupCall } from "../lib/tool-groups.ts";
import { StatusIcon, type ToolRowStatus } from "./ToolRow.tsx";

/**
 * One run of adjacent ordinary tool calls, folded into a native `details` that is closed by
 * default. The browser keeps the user's open state on the element, and the stable group key keeps
 * the element mounted while the turn streams. The header is count-first; the rows draw flat inside.
 */
export function ToolGroup({
  indices,
  children,
}: {
  readonly indices: readonly number[];
  readonly children: ReactNode;
}) {
  // The stable content array, not a derived list: a selector that builds an array never settles.
  const content = useAuiState((state) => state.message.content);
  const calls: ToolGroupCall[] = [];
  for (const index of indices) {
    const part = content[index];
    if (part?.type === "tool-call") {
      calls.push({
        toolName: part.toolName,
        args: part.args,
        result: part.result,
        isError: part.isError,
      });
    }
  }
  const summary = summarizeToolGroup(calls);
  const status: ToolRowStatus =
    summary.running > 0 ? "running" : summary.failed > 0 ? "failed" : "done";
  const text = formatToolGroupSummary(summary);
  const separator = text.indexOf(" · ");
  const head = separator === -1 ? text : text.slice(0, separator);
  const tail = separator === -1 ? "" : text.slice(separator + 3);
  const finishedWithFailures = summary.running === 0 && summary.failed > 0;
  return (
    <details
      className="chat-tool-group group/toolgroup my-1.5 min-w-0 overflow-hidden rounded-lg border bg-card text-xs"
      data-status={status}
    >
      <summary className="grid min-h-[38px] min-w-0 cursor-pointer list-none grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 px-[11px] py-[7px] hover:bg-[color-mix(in_srgb,var(--foreground)_4%,transparent)] [&::-webkit-details-marker]:hidden">
        <StatusIcon status={status} />
        <span className="min-w-0 truncate text-[13px] font-medium text-foreground">
          {head}
          {tail === "" ? null : (
            <span className="font-normal text-muted-foreground">{` · ${tail}`}</span>
          )}
        </span>
        {finishedWithFailures ? <span className="sr-only">{`, ${summary.failed} failed`}</span> : null}
        <ChevronRight
          className="size-3.5 shrink-0 text-muted-foreground motion-safe:transition-transform group-open/toolgroup:rotate-90"
          aria-hidden
        />
      </summary>
      <div className="border-t px-1.5 py-1 [&_.chat-tool-row]:my-0 [&_.chat-tool-row]:rounded-md [&_.chat-tool-row]:border-0 [&_.chat-tool-row]:bg-transparent [&_p.chat-tool]:my-0 [&_p.chat-tool]:px-2">
        {children}
      </div>
    </details>
  );
}
