import type {
  AttachmentAdapter,
  CompleteAttachment,
  PendingAttachment,
} from "@assistant-ui/react";

/**
 * Image attachments for the composer. The limits are the operator's ruling and the
 * contract's: 4 images per message, 10 MiB (10 485 760 bytes) each, four image types.
 */

/** The image types a message can carry. The check is on `File.type`, exact match. */
export const IMAGE_ATTACHMENT_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;

/** The most images one message carries. */
export const MAX_ATTACHMENTS = 4;

/** The largest image in bytes. 10 MiB, so it matches the contract's byte count exactly. */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

/** Why a file is not an accepted image. The composer shows the matching label. */
export type AttachmentRejection = "type" | "size";

/** The rejection of one file. Its `reason` picks the composer label. */
export class AttachmentRejectedError extends Error {
  readonly reason: AttachmentRejection;

  constructor(reason: AttachmentRejection, message: string) {
    super(message);
    this.name = "AttachmentRejectedError";
    this.reason = reason;
  }
}

/** The first reason a file is not an accepted image, or null when it is one. */
export function imageRejection(file: { type: string; size: number }): AttachmentRejection | null {
  if (!(IMAGE_ATTACHMENT_TYPES as readonly string[]).includes(file.type)) return "type";
  if (file.size > MAX_ATTACHMENT_BYTES) return "size";
  return null;
}

/** The `accept` string of the file input and the adapter: the four types, comma-separated. */
export const IMAGE_ATTACHMENT_ACCEPT = IMAGE_ATTACHMENT_TYPES.join(",");

const TYPE_MESSAGE = "Only PNG, JPEG, GIF and WebP images can be attached.";
const SIZE_MESSAGE = "Each image must be 10 MB or smaller.";

/** The attachment adapter of `createImageAttachmentAdapter`, typed for its one-shot `add` and `send`. */
export interface ImageAttachmentAdapter extends AttachmentAdapter {
  add(state: { file: File }): Promise<PendingAttachment>;
  send(attachment: PendingAttachment): Promise<CompleteAttachment>;
}

/**
 * The assistant-ui attachment adapter for image attachments. `add` rejects a wrong type or an
 * oversize file with an AttachmentRejectedError, so a direct `composer.addAttachment` is
 * guarded too. `send` keeps the File, for the chat adapter to upload, and adds an object-URL
 * image part that the sent message shows. `remove` revokes that URL.
 */
export function createImageAttachmentAdapter(): ImageAttachmentAdapter {
  return {
    accept: IMAGE_ATTACHMENT_ACCEPT,
    async add({ file }): Promise<PendingAttachment> {
      const rejection = imageRejection(file);
      if (rejection === "type") throw new AttachmentRejectedError("type", TYPE_MESSAGE);
      if (rejection === "size") throw new AttachmentRejectedError("size", SIZE_MESSAGE);
      return {
        id: newAttachmentId(),
        type: "image",
        name: file.name,
        contentType: file.type,
        file,
        status: { type: "requires-action", reason: "composer-send" },
      };
    },
    async send(attachment): Promise<CompleteAttachment> {
      // The sent message's object URL lives for the page's life; the browser frees it on unload.
      // At most 4 per message. assistant-ui calls remove only for attachments not yet complete,
      // so remove revokes only a URL it made.
      const url = URL.createObjectURL(attachment.file);
      return {
        id: attachment.id,
        type: "image",
        name: attachment.name,
        contentType: attachment.contentType,
        file: attachment.file,
        status: { type: "complete" },
        content: [{ type: "image", image: url }],
      };
    },
    async remove(attachment) {
      // A pending attachment has no URL yet. Only a sent one carries the image part.
      const content = (attachment as CompleteAttachment).content ?? [];
      for (const part of content) {
        if (part.type === "image") URL.revokeObjectURL(part.image);
      }
    },
  };
}

let attachmentCounter = 0;

function newAttachmentId(): string {
  attachmentCounter += 1;
  return `image-${Date.now().toString(36)}-${attachmentCounter}`;
}
