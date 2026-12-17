/**
 * Copies text to the clipboard. It uses the Clipboard API when the page has it, and otherwise
 * (a plain-HTTP page, or a refused write) selects the text in a hidden textarea and runs
 * `document.execCommand("copy")`. It resolves true when the text was copied and never throws.
 */
export async function copyText(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard !== undefined) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // A refused write falls through to the textarea copy below.
    }
  }
  return copyWithTextarea(text);
}

/** Selects the text in an off-screen textarea and copies the selection. The focus goes back to where it was. */
function copyWithTextarea(text: string): boolean {
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.top = "0";
  area.style.left = "-9999px";
  area.style.opacity = "0";
  document.body.append(area);
  try {
    area.focus();
    area.select();
    area.setSelectionRange(0, text.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    area.remove();
    previous?.focus();
  }
}
