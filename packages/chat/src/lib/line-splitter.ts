/**
 * Turns arbitrary stream chunks into complete lines. A chunk may end mid-line or
 * mid-character, so the bytes go through a streaming decoder and the partial
 * tail waits for the next chunk.
 */
export function createLineSplitter() {
  const decoder = new TextDecoder("utf-8");
  let pending = "";

  function takeLines(text: string): string[] {
    const parts = (pending + text).split("\n");
    pending = parts.pop() ?? "";
    return parts.filter((line) => line.length > 0);
  }

  return {
    /** Feed one chunk. Returns the lines it completed, without the newline. */
    push(chunk: Uint8Array): string[] {
      return takeLines(decoder.decode(chunk, { stream: true }));
    },
    /** Call once the stream ends. Returns the unterminated last line, if any. */
    end(): string[] {
      const rest = pending + decoder.decode();
      pending = "";
      return rest.length > 0 ? [rest] : [];
    },
  };
}
