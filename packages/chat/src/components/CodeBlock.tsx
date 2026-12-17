import { createContext, Fragment, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { SyntaxHighlighterProps } from "@assistant-ui/react-markdown";
import { Highlight, Prism, type PrismTheme } from "prism-react-renderer";
import { Check, Copy } from "lucide-react";

import { Button } from "../ui/button.tsx";
import { copyText } from "../lib/clipboard.ts";
import { registerBash } from "../lib/prism-bash.ts";

/** The Copy texts of a code block and of a reply's Copy reply button. Set from `ThreadLabels`. */
export interface CodeBlockLabels {
  readonly copy: string;
  readonly copyCode: string;
  readonly copied: string;
  readonly copyReply: string;
}

export const CODE_BLOCK_DEFAULT_LABELS: CodeBlockLabels = {
  copy: "Copy",
  copyCode: "Copy code",
  copied: "Copied",
  copyReply: "Copy reply",
};

/** Provided by Thread only when `copyAndHighlight` is on. */
export const CodeBlockLabelsContext = createContext<CodeBlockLabels>(CODE_BLOCK_DEFAULT_LABELS);

/** How long "Copied" stays, the same as assistant-ui's `copiedDuration` default. */
const COPIED_MS = 3000;

/**
 * The copied state of one Copy button. `copy` resolves through `copyText`. A copy that succeeds
 * shows `copied` for 3000 ms, and a second copy restarts that time. A failed copy changes nothing.
 */
export function useCopied(): { readonly copied: boolean; readonly copy: (text: string) => Promise<void> } {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(timer.current);
    };
  }, []);

  const copy = useCallback(async (text: string) => {
    const ok = await copyText(text);
    if (!ok || !mounted.current) return;
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), COPIED_MS);
  }, []);

  return { copied, copy };
}

/** The text a fenced block copies: its code, without the newline the fence adds before the closing fence. */
function codeText(code: string): string {
  return code.endsWith("\n") ? code.slice(0, -1) : code;
}

registerBash(Prism);

/** A colour mixed 60% with the foreground, so small text keeps its contrast in every theme. */
const mix = (color: string) => `color-mix(in srgb, ${color} 60%, var(--foreground))`;

/** The token colours. Each one is a theme variable, so light and dark themes both apply. */
const CODE_THEME: PrismTheme = {
  plain: { color: "var(--foreground)" },
  styles: [
    { types: ["comment", "prolog", "doctype", "cdata"], style: { color: "var(--muted-foreground)" } },
    { types: ["function", "builtin", "class-name"], style: { color: mix("var(--primary)") } },
    {
      types: ["string", "char", "attr-value", "url", "regex", "inserted"],
      style: { color: mix("var(--success, var(--primary))") },
    },
    {
      types: ["keyword", "tag", "selector", "atrule", "important", "deleted"],
      style: { color: mix("var(--destructive)") },
    },
    {
      types: ["number", "boolean", "constant", "symbol", "variable", "property", "attr-name"],
      style: { color: mix("var(--warning, var(--primary))") },
    },
  ],
};

/** The tone of a Copy button that shows "Copied". */
const COPIED_TONE_CLASS_NAME = "text-[color:color-mix(in_srgb,var(--success,var(--primary))_60%,var(--foreground))]";

/** The classes of a Copy button, shared by the code block header and the Copy reply row. */
export const COPY_BUTTON_CLASS_NAME = "h-6 gap-1 rounded-md text-xs font-normal";

/** A Copy button. After a copy it reads `copiedText` with a check icon, in the success tone, until the copied state ends. */
export function CopyButton({
  text,
  className,
  idleText,
  idleName,
  copiedText,
  copied,
  onCopy,
  variant = "outline",
}: {
  readonly text: string;
  readonly className: string;
  /** The visible text before a copy. */
  readonly idleText: string;
  /** The accessible name before a copy. */
  readonly idleName: string;
  /** The visible text and accessible name after a copy. */
  readonly copiedText: string;
  readonly copied: boolean;
  readonly onCopy: (text: string) => Promise<void>;
  readonly variant?: "outline" | "ghost";
}) {
  const Icon = copied ? Check : Copy;
  return (
    <Button
      type="button"
      variant={variant}
      size="xs"
      className={`${className} ${copied ? COPIED_TONE_CLASS_NAME : ""}`}
      aria-label={copied ? copiedText : idleName}
      data-copied={copied ? "true" : undefined}
      onClick={() => void onCopy(text)}
    >
      <Icon className="size-3" aria-hidden />
      {copied ? copiedText : idleText}
    </Button>
  );
}

/** A fenced block with the language on the left, a Copy button on the right, and tokens coloured from the theme. */
export function HighlightedCodeBlock({ language, components: { Pre, Code }, code }: SyntaxHighlighterProps) {
  const labels = useContext(CodeBlockLabelsContext);
  const { copied, copy } = useCopied();
  const text = codeText(code);
  return (
    <div className="chat-code-block not-prose my-1 grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] overflow-hidden rounded-lg border bg-[var(--code,var(--muted))]">
      <div className="flex items-center justify-between gap-2 border-b bg-muted py-1 pr-1.5 pl-3">
        {language === "" ? (
          <span />
        ) : (
          <span className="font-mono text-[11px] text-muted-foreground">{language}</span>
        )}
        <CopyButton
          text={text}
          className={`${COPY_BUTTON_CLASS_NAME} bg-background px-2 has-[>svg]:px-2`}
          idleText={labels.copy}
          idleName={labels.copyCode}
          copiedText={labels.copied}
          copied={copied}
          onCopy={copy}
        />
      </div>
      <Highlight prism={Prism} theme={CODE_THEME} code={text} language={language}>
        {({ tokens, getLineProps, getTokenProps }) => (
          // The line scrolls sideways inside the pre. The pre does not wrap it.
          <Pre className="m-0 overflow-x-auto bg-transparent px-3 py-2.5 font-mono text-[12.5px] leading-[19px] whitespace-pre text-foreground">
            <Code>
              {tokens.map((line, lineIndex) => (
                <Fragment key={lineIndex}>
                  {lineIndex === 0 ? null : "\n"}
                  <span {...getLineProps({ line })}>
                    {line.map((token, tokenIndex) => (
                      <span key={tokenIndex} {...getTokenProps({ token })} />
                    ))}
                  </span>
                </Fragment>
              ))}
            </Code>
          </Pre>
        )}
      </Highlight>
    </div>
  );
}
