import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Check, ChevronRight, X } from "lucide-react";

import { CopyButton, COPY_BUTTON_CLASS_NAME, useCopied } from "./CodeBlock.tsx";
import { formatToolDuration, type ToolDetail } from "../lib/tool-detail.ts";

/** The texts of an expandable tool row. Thread provides them only while `expandableTools` is on. */
export interface ToolRowLabels {
  /** The Copy button of the Command or Args section. */
  readonly copy: string;
  /** The text and accessible name of a Copy button after a copy. */
  readonly copied: string;
  readonly toolCommand: string;
  readonly toolArgs: string;
  readonly toolOutput: string;
  readonly toolErrorOutput: string;
  /** The Copy button of the output section. */
  readonly copyOutput: string;
  /** The meta text of a row whose result has not arrived. */
  readonly toolRunning: string;
}

export const TOOL_ROW_DEFAULT_LABELS: ToolRowLabels = {
  copy: "Copy",
  copied: "Copied",
  toolCommand: "Command",
  toolArgs: "Args",
  toolOutput: "Output",
  toolErrorOutput: "Error output",
  copyOutput: "Copy output",
  toolRunning: "running…",
};

/** The labels of a tool row. Defaults are built in, so a row outside `Thread` still reads. */
export const ToolRowLabelsContext = createContext<ToolRowLabels>(TOOL_ROW_DEFAULT_LABELS);

export type ToolRowStatus = "running" | "done" | "failed";

/** The border of a failed row: the destructive tone at 42%, mixed into the theme border. */
const FAILED_BORDER_CLASS_NAME = "border-[color-mix(in_srgb,var(--destructive)_42%,var(--border))]";

/** The shared tint of a section header: the card, mixed 65% with the background. */
const SECTION_HEADER_CLASS_NAME = "bg-[color-mix(in_srgb,var(--card)_65%,var(--background))]";

/** The input block: the foreground at 2.5% over the background, so it reads as a sunken block. */
const INPUT_PRE_CLASS_NAME = "bg-[color-mix(in_srgb,var(--foreground)_2.5%,var(--background))] max-h-[92px]";

/** The output block is bounded, and scrolls inside the row. */
const OUTPUT_PRE_CLASS_NAME = "max-h-[220px]";

/** The error output: the destructive tone on a 5% destructive tint. */
const ERROR_PRE_CLASS_NAME =
  "max-h-[220px] text-destructive bg-[color-mix(in_srgb,var(--destructive)_5%,var(--background))]";

/**
 * Measures how long a row waits for its result. The clock starts when the row first renders
 * without a result, and stops when one arrives. A row that never saw a running state has no
 * duration, as a restored transcript or a replay that delivers both at once.
 */
function useToolDuration(running: boolean): number | undefined {
  const startedAt = useRef<number | undefined>(undefined);
  const [durationMs, setDurationMs] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (running) {
      startedAt.current ??= performance.now();
      return;
    }
    if (startedAt.current !== undefined) {
      setDurationMs(performance.now() - startedAt.current);
      startedAt.current = undefined;
    }
  }, [running]);
  return durationMs;
}

/** The status mark of a tool row and a tool group header: pulsing dot, check or X. */
export function StatusIcon({ status }: { readonly status: ToolRowStatus }) {
  if (status === "running") {
    return (
      <span className="flex size-3.5 shrink-0 items-center justify-center" aria-hidden>
        <span className="size-[7px] rounded-full bg-primary motion-safe:animate-pulse" />
      </span>
    );
  }
  if (status === "done") {
    return <Check className="size-3.5 shrink-0 text-[color:var(--success,var(--primary))]" aria-hidden />;
  }
  return <X className="size-3.5 shrink-0 text-destructive" aria-hidden />;
}

/** One titled block of the panel: a header with a Copy button, then the text as a scrollable pre. */
function ToolSection({
  title,
  text,
  copyLabel,
  copyState,
  preClassName,
  ruled,
}: {
  readonly title: string;
  readonly text: string;
  readonly copyLabel: string;
  readonly copyState: ReturnType<typeof useCopied>;
  readonly preClassName: string;
  /** A rule above the section, when a section sits before it. */
  readonly ruled: boolean;
}) {
  const labels = useContext(ToolRowLabelsContext);
  return (
    <section className={ruled ? "border-t" : undefined}>
      <div className={`flex items-center justify-between gap-2 border-b py-1 pr-1.5 pl-2.5 ${SECTION_HEADER_CLASS_NAME}`}>
        <span className="text-[10.5px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">{title}</span>
        <CopyButton
          text={text}
          className={`${COPY_BUTTON_CLASS_NAME} px-2 has-[>svg]:px-2`}
          variant="ghost"
          idleText={copyLabel}
          idleName={copyLabel}
          copiedText={labels.copied}
          copied={copyState.copied}
          onCopy={copyState.copy}
        />
      </div>
      <pre
        tabIndex={0}
        aria-label={title}
        className={`m-0 overflow-y-auto px-[11px] py-[9px] font-mono text-[11.5px] leading-normal whitespace-pre-wrap [overflow-wrap:anywhere] ${preClassName}`}
      >
        {text}
      </pre>
    </section>
  );
}

/**
 * An expandable tool row: a native `details`, with a summary of chevron, status, tool name, a
 * truncated preview and the duration, and a panel with the Command or Args and the Output.
 */
export function ToolRow({
  toolName,
  detail,
  status,
}: {
  readonly toolName: string;
  readonly detail: ToolDetail;
  readonly status: ToolRowStatus;
}) {
  const labels = useContext(ToolRowLabelsContext);
  const durationMs = useToolDuration(status === "running");
  const inputCopy = useCopied();
  const outputCopy = useCopied();
  const meta = status === "running" ? labels.toolRunning : durationMs === undefined ? null : formatToolDuration(durationMs);
  return (
    <details
      className={`chat-tool chat-tool-row group my-1.5 min-w-0 overflow-hidden rounded-lg border bg-card text-xs ${status === "failed" ? FAILED_BORDER_CLASS_NAME : ""}`}
      data-status={status}
    >
      <summary
        className={`grid min-h-8 min-w-0 cursor-pointer list-none items-center gap-2 px-2.5 py-1 font-mono hover:bg-[color-mix(in_srgb,var(--foreground)_4%,transparent)] [&::-webkit-details-marker]:hidden ${
          detail.range === null
            ? "grid-cols-[auto_auto_auto_minmax(0,1fr)_auto]"
            : "grid-cols-[auto_auto_auto_minmax(0,1fr)_auto_auto]"
        }`}
      >
        <ChevronRight className="size-3.5 shrink-0 text-muted-foreground motion-safe:transition-transform group-open:rotate-90" aria-hidden />
        <StatusIcon status={status} />
        <span className="shrink-0 text-[11.5px] font-semibold text-foreground">{toolName}</span>
        <span className="min-w-0 truncate text-[11.5px] text-muted-foreground">{detail.preview}</span>
        {detail.range === null ? null : (
          <span className="shrink-0 rounded border bg-muted px-[5px] text-[10.5px] text-muted-foreground">
            {detail.range}
          </span>
        )}
        {meta === null ? null : (
          <span className="ml-auto shrink-0 text-[10.5px] tabular-nums text-muted-foreground">{meta}</span>
        )}
      </summary>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] border-t bg-background font-mono">
        {detail.path === null ? null : (
          <p className="m-0 px-[11px] py-[9px] text-[11.5px] leading-normal whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">
            {detail.path}
          </p>
        )}
        {detail.input === null ? null : (
          <ToolSection
            title={detail.inputKind === "args" ? labels.toolArgs : labels.toolCommand}
            text={detail.input}
            copyLabel={labels.copy}
            copyState={inputCopy}
            preClassName={INPUT_PRE_CLASS_NAME}
            ruled={detail.path !== null}
          />
        )}
        {detail.output === null ? null : (
          <ToolSection
            title={status === "failed" ? labels.toolErrorOutput : labels.toolOutput}
            text={detail.output}
            copyLabel={labels.copyOutput}
            copyState={outputCopy}
            preClassName={status === "failed" ? ERROR_PRE_CLASS_NAME : OUTPUT_PRE_CLASS_NAME}
            ruled={detail.input !== null || detail.path !== null}
          />
        )}
      </div>
    </details>
  );
}
