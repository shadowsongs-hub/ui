export const MAX_BYTES = 5 * 1024 * 1024;
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
/** How long the thanks line shows before the dialog closes. */
export const CLOSE_AFTER_MS = 1500;
export const MIN_CHARS = 3;
export const MAX_CHARS = 5000;

export const MESSAGES = {
  imageType: "Screenshots must be PNG, JPEG or WebP images.",
  imageSize: "That image is over 5 MB. Try a smaller area.",
  tooShort: "Add a few words about what went wrong.",
  sending: "Sending…",
  thanks: "Thanks. We received your feedback.",
  tooMany: "Too much feedback from your address. Try again later.",
  badDetails: "Check the details and the screenshot, then try again.",
  failed: "Your feedback could not be sent. Try again later.",
  offline: "Your feedback could not be sent. Check your connection.",
} as const;

export interface FeedbackPayload {
  description: string;
  page_url: string;
  viewport: string;
  /** "data:image/...;base64,..." or "". With several screenshots, the first one. */
  screenshot: string;
  /** Only when maxScreenshots is above 1: every screenshot, in the order they were added. */
  screenshots?: string[];
  [field: string]: string | string[] | undefined;
}

export type FeedbackSendResult = { ok: true } | { ok: false; status: number };

/** Rejects on network failure. */
export type FeedbackSend = (payload: FeedbackPayload) => Promise<FeedbackSendResult>;

/** The error line when the dialog already holds its maximum number of screenshots. */
export function tooManyImagesMessage(max: number): string {
  return `You can add up to ${max} screenshots. Remove one to add another.`;
}

/** The error line for a picked or pasted file, or null when it is an acceptable screenshot. */
export function checkImage(file: { readonly type: string; readonly size: number }): string | null {
  if (!IMAGE_TYPES.includes(file.type)) return MESSAGES.imageType;
  if (file.size > MAX_BYTES) return MESSAGES.imageSize;
  return null;
}

/** The first clipboard or drop item that holds an image file, or null. */
export function imageFromItems(
  items: ArrayLike<{
    readonly kind: string;
    readonly type: string;
    getAsFile(): File | null;
  }> | null | undefined,
): File | null {
  for (let i = 0; items && i < items.length; i++) {
    const item = items[i];
    if (item.kind === "file" && item.type.startsWith("image/")) return item.getAsFile();
  }
  return null;
}

/** The error line for a failed send. 413 has no line of its own and uses the generic one. */
export function messageForStatus(status: number): string {
  if (status === 429) return MESSAGES.tooMany;
  if (status === 422) return MESSAGES.badDetails;
  return MESSAGES.failed;
}
