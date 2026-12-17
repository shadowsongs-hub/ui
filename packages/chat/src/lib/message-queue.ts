/**
 * The composer's message queue: the messages a user sends while a reply runs. The types are the
 * public contract. The helpers and the in-memory hook have no DOM, so they are tested on their own.
 */
import { useCallback, useMemo, useRef, useState } from "react";

/** One queued message. The app makes the id. */
export interface ChatQueuedMessage {
  readonly id: string;
  readonly text: string;
}

/**
 * The queue of `Thread`'s `messageQueue` prop. The app owns the items and passes them in. Each
 * action settles, and a rejection shows its reason in the composer.
 */
export interface ChatMessageQueue {
  /** The queued messages, oldest first. The app owns them. */
  readonly items: readonly ChatQueuedMessage[];
  /** Add a message to the end. The app makes the id. */
  readonly onAdd: (text: string) => void | Promise<unknown>;
  /** The user pressed Edit (or ↑). The package already put the text in the composer. Remove it. */
  readonly onEdit: (id: string) => void | Promise<unknown>;
  /** The user pressed Remove. Remove it. */
  readonly onRemove: (id: string) => void | Promise<unknown>;
  /** Empty the queue. Called when the queue sends at the end of a reply, and on Stop. */
  readonly onFlush: () => void | Promise<unknown>;
}

/** The texts of a flushed queue, joined into one message. */
export function joinQueued(texts: readonly string[]): string {
  return texts.join("\n");
}

/** The queued texts, then the composer text, on separate lines. Empty parts are dropped. */
export function mergeIntoComposer(texts: readonly string[], current: string): string {
  return [...texts, current].filter((part) => part !== "").join("\n");
}

/** The queue kept in memory, for `messageQueue={true}`. It lives as long as the thread is mounted. */
export function useMemoryMessageQueue(): ChatMessageQueue {
  const [items, setItems] = useState<readonly ChatQueuedMessage[]>([]);
  const counter = useRef(0);

  const onAdd = useCallback((text: string) => {
    counter.current += 1;
    const id = `q${counter.current}`;
    setItems((current) => [...current, { id, text }]);
  }, []);
  const onEdit = useCallback((id: string) => {
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);
  const onRemove = useCallback((id: string) => {
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);
  const onFlush = useCallback(() => setItems([]), []);

  return useMemo(
    () => ({ items, onAdd, onEdit, onRemove, onFlush }),
    [items, onAdd, onEdit, onRemove, onFlush],
  );
}
