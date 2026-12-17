import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AttachmentRejectedError,
  IMAGE_ATTACHMENT_TYPES,
  MAX_ATTACHMENTS,
  MAX_ATTACHMENT_BYTES,
  createImageAttachmentAdapter,
  imageRejection,
} from "./attachments";

/** A file of the given type and size. The bytes past the first are not read. */
function fileOf(name: string, type: string, size: number): File {
  const file = new File(["x"], name, { type });
  Object.defineProperty(file, "size", { value: size });
  return file;
}

describe("attachment limits", () => {
  it("accepts the four image types and caps count and size as the ruling does", () => {
    expect(IMAGE_ATTACHMENT_TYPES).toEqual(["image/png", "image/jpeg", "image/gif", "image/webp"]);
    expect(MAX_ATTACHMENTS).toBe(4);
    expect(MAX_ATTACHMENT_BYTES).toBe(10_485_760);
  });
});

describe("createImageAttachmentAdapter", () => {
  let createObjectURL: ReturnType<typeof vi.fn>;
  let revokeObjectURL: ReturnType<typeof vi.fn>;
  let urlCount = 0;

  beforeEach(() => {
    urlCount = 0;
    createObjectURL = vi.fn(() => {
      urlCount += 1;
      return `blob:test/${urlCount}`;
    });
    revokeObjectURL = vi.fn();
    URL.createObjectURL = createObjectURL as unknown as typeof URL.createObjectURL;
    URL.revokeObjectURL = revokeObjectURL as unknown as typeof URL.revokeObjectURL;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("TC1: add image/png 1 KB gives a pending image attachment with the file", async () => {
    const adapter = createImageAttachmentAdapter();
    const file = fileOf("a.png", "image/png", 1024);
    const pending = await adapter.add({ file });
    expect(pending).toMatchObject({
      type: "image",
      name: "a.png",
      contentType: "image/png",
      file,
      status: { type: "requires-action", reason: "composer-send" },
    });
    expect(typeof pending.id).toBe("string");
  });

  it("TC2: add image/webp of exactly 10485760 bytes is accepted", async () => {
    const adapter = createImageAttachmentAdapter();
    const pending = await adapter.add({
      file: fileOf("big.webp", "image/webp", 10_485_760),
    });
    expect(pending.name).toBe("big.webp");
  });

  it("TC3: add image/png of 10485761 bytes rejects with the size reason", async () => {
    const adapter = createImageAttachmentAdapter();
    const error = await adapter
      .add({ file: fileOf("huge.png", "image/png", 10_485_761) })
      .catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(AttachmentRejectedError);
    expect((error as AttachmentRejectedError).reason).toBe("size");
    expect((error as Error).message).toBe("Each image must be 10 MB or smaller.");
  });

  it("TC4: add image/svg+xml rejects with the type reason", async () => {
    const adapter = createImageAttachmentAdapter();
    const error = await adapter
      .add({ file: fileOf("logo.svg", "image/svg+xml", 100) })
      .catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(AttachmentRejectedError);
    expect((error as AttachmentRejectedError).reason).toBe("type");
  });

  it("TC5: add a file with an empty type rejects with the type reason", async () => {
    const adapter = createImageAttachmentAdapter();
    const error = await adapter
      .add({ file: fileOf("notes", "", 100) })
      .catch((cause: unknown) => cause);
    expect((error as AttachmentRejectedError).reason).toBe("type");
  });

  it("TC6: send gives a complete attachment with the same id, the file and an object-URL image part", async () => {
    const adapter = createImageAttachmentAdapter();
    const file = fileOf("a.gif", "image/gif", 10);
    const pending = await adapter.add({ file });
    const complete = await adapter.send(pending);
    expect(complete.id).toBe(pending.id);
    expect(complete.type).toBe("image");
    expect(complete.status).toEqual({ type: "complete" });
    expect(complete.file).toBe(file);
    expect(complete.content).toEqual([{ type: "image", image: "blob:test/1" }]);
    expect(createObjectURL).toHaveBeenCalledWith(file);
  });

  it("TC7: remove after send revokes the URL it made", async () => {
    const adapter = createImageAttachmentAdapter();
    const pending = await adapter.add({ file: fileOf("a.png", "image/png", 10) });
    const complete = await adapter.send(pending);
    await adapter.remove(complete);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:test/1");
  });

  it("remove of a pending attachment revokes nothing", async () => {
    const adapter = createImageAttachmentAdapter();
    const pending = await adapter.add({ file: fileOf("a.png", "image/png", 10) });
    await adapter.remove(pending);
    expect(revokeObjectURL).not.toHaveBeenCalled();
  });

  it("TC8: accept is the four types joined by a comma", () => {
    expect(createImageAttachmentAdapter().accept).toBe(
      "image/png,image/jpeg,image/gif,image/webp",
    );
  });
});

describe("imageRejection", () => {
  it("returns null for an accepted image and the first failing reason otherwise", () => {
    expect(imageRejection({ type: "image/jpeg", size: 1 })).toBeNull();
    expect(imageRejection({ type: "image/bmp", size: 1 })).toBe("type");
    expect(imageRejection({ type: "image/png", size: MAX_ATTACHMENT_BYTES + 1 })).toBe("size");
  });
});
