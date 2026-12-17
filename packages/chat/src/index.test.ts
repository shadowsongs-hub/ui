import { describe, expect, it } from "vitest";

import * as chat from "./index";
import type { ChatEvent, ChatMessageQueue, ChatQueuedMessage, MessageSlotProps } from "./index";

describe("public API (index.ts)", () => {
  it("TC1: exports the thread and its notices", () => {
    expect(typeof chat.Thread).toBe("function");
    expect(typeof chat.RemoteTurnNotice).toBe("function");
    expect(typeof chat.ToolLine).toBe("function");
  });

  it("TC2: exports the adapter helpers", () => {
    expect(typeof chat.createChatAdapter).toBe("function");
    expect(typeof chat.createFollowStream).toBe("function");
    expect(typeof chat.readActionError).toBe("function");
  });

  it("TC3: exports the action helpers", () => {
    expect(typeof chat.usePendingAction).toBe("function");
    expect(typeof chat.PendingButton).toBe("function");
    expect(typeof chat.ActionCard).toBe("function");
  });

  it("exports the composer input hook", () => {
    expect(typeof chat.useThreadComposerInput).toBe("function");
  });

  it("exports the draft-store helpers (design D5)", () => {
    expect(typeof chat.defaultDraftKey).toBe("function");
    expect(typeof chat.readDraft).toBe("function");
    expect(typeof chat.writeDraft).toBe("function");
    expect(typeof chat.pruneDrafts).toBe("function");
    expect(chat.DRAFT_STORAGE_PREFIX).toBe("shared-chat.draft.");
  });

  it("exports the items panel and its mappers", () => {
    expect(typeof chat.ToolItemsPanel).toBe("function");
    expect(typeof chat.parseToolItems).toBe("function");
    expect(typeof chat.todoWriteItems).toBe("function");
    expect(typeof chat.latestToolItems).toBe("function");
    const config: chat.ToolItemsPanelConfig = { toolName: "TodoWrite", title: "Todos" };
    const item: chat.ToolItem = { title: "t", status: "pending" };
    expect(config.toolName).toBe("TodoWrite");
    expect(item.status).toBe("pending");
  });

  it("exports the image attachment adapter and limits", () => {
    expect(typeof chat.createImageAttachmentAdapter).toBe("function");
    expect(chat.IMAGE_ATTACHMENT_TYPES).toEqual([
      "image/png",
      "image/jpeg",
      "image/gif",
      "image/webp",
    ]);
    expect(chat.MAX_ATTACHMENTS).toBe(4);
    expect(chat.MAX_ATTACHMENT_BYTES).toBe(10_485_760);
  });

  it("exports formatChatTotal", () => {
    expect(typeof chat.formatChatTotal).toBe("function");
  });

  it("exports the side placement type and toolItemsSummary", () => {
    expect(typeof chat.toolItemsSummary).toBe("function");
    const placement: chat.ToolItemsPanelPlacement = "side";
    expect(placement).toBe("side");
  });

  it("exports checklistStatus and the checklist types", () => {
    expect(typeof chat.checklistStatus).toBe("function");
    const checklist: chat.ToolChecklistConfig | undefined = undefined;
    const mark: chat.ToolChecklistMark = "ticked";
    expect(checklist).toBeUndefined();
    expect(mark).toBe("ticked");
  });

  it("TC4: exports the public types", () => {
    const event: ChatEvent | undefined = undefined;
    const slot: MessageSlotProps | undefined = undefined;
    const queued: ChatQueuedMessage | undefined = undefined;
    const queue: ChatMessageQueue | undefined = undefined;
    expect(event).toBeUndefined();
    expect(slot).toBeUndefined();
    expect(queued).toBeUndefined();
    expect(queue).toBeUndefined();
  });

  it("TC5: does not export the private Button or Skeleton", () => {
    const names = Object.keys(chat);
    expect(names).not.toContain("Button");
    expect(names).not.toContain("Skeleton");
    expect((chat as Record<string, unknown>).Button).toBeUndefined();
    expect((chat as Record<string, unknown>).Skeleton).toBeUndefined();
  });
});
