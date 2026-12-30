import { describe, expect, it } from "vitest";
import type { ChatErrorCode, ChatEvent } from "../../chat/src/lib/events.ts";
import type { ChatTotal } from "../../chat/src/components/Thread.tsx";
import { contractDocument, SCHEMA_PATH, validate } from "./conformance/schema";

// R1: one sample per ChatEvent variant in events.ts. A new variant without a sample fails typecheck.
const samples: { [K in ChatEvent["type"]]: Extract<ChatEvent, { type: K }> } = {
  meta: { type: "meta", model: "claude-opus" },
  text: { type: "text", text: "hello" },
  tool: { type: "tool", id: "t1", name: "Read", path: "docs/a.md" },
  tool_result: { type: "tool_result", id: "t1", isError: false },
  done: { type: "done", sessionId: "s1", result: "ok", isError: false },
  error: { type: "error", message: "boom", code: "exit" },
  queued: { type: "queued", position: 1 },
  action: { type: "action", id: "a1", name: "Apply", summary: "Write the file" },
  action_result: { type: "action_result", id: "a1", decision: "apply" },
  compact: { type: "compact", trigger: "auto" },
};

// One entry per ChatErrorCode in events.ts. A new code without an entry fails typecheck.
const errorCodes: { [K in ChatErrorCode]: true } = {
  timeout: true,
  aborted: true,
  session_not_found: true,
  exit: true,
  interrupted: true,
};

const TURN_BASE = {
  turnId: "turn-1",
  chatId: "chat-1",
  message: "hi",
  createdAt: "2026-11-06T10:00:00.000Z",
};
const ACTION = { id: "a1", name: "Apply", summary: "Write the file" };
const TURN_ERROR = { code: "exit", message: "agent exited" };
const ENDED = "2026-11-06T10:00:05.000Z";

const turn = (overrides: Record<string, unknown>) => ({
  ...TURN_BASE,
  state: "running",
  endedAt: null,
  pendingAction: null,
  error: null,
  ...overrides,
});

const ROUTES = [
  "post /chats",
  "get /chats/{chatId}",
  "post /chats/{chatId}/turns",
  "get /chats/{chatId}/turns/{turnId}",
  "get /chats/{chatId}/turns/{turnId}/stream",
  "post /chats/{chatId}/turns/{turnId}/stop",
  "post /chats/{chatId}/turns/{turnId}/retry",
  "post /chats/{chatId}/turns/{turnId}/actions/{actionId}",
];

describe("chat-turn.openapi.json document", () => {
  it("TC1: parses as JSON with openapi 3.1.x", () => {
    expect(contractDocument.openapi.startsWith("3.1")).toBe(true);
    expect(SCHEMA_PATH.endsWith("chat-turn.openapi.json")).toBe(true);
  });

  it("TC2: lists exactly the eight D3 routes", () => {
    const found: string[] = [];
    for (const [path, ops] of Object.entries(contractDocument.paths)) {
      for (const method of Object.keys(ops)) found.push(`${method} ${path}`);
    }
    expect(found.sort()).toEqual([...ROUTES].sort());
  });

  it("TC3: a valid TurnState validates in each of the six states", () => {
    const states = [
      turn({ state: "queued" }),
      turn({ state: "running" }),
      turn({ state: "awaiting_action", pendingAction: ACTION }),
      turn({ state: "done", endedAt: ENDED }),
      turn({ state: "failed", endedAt: ENDED, error: TURN_ERROR }),
      turn({ state: "stopped", endedAt: ENDED }),
    ];
    for (const s of states) expect(validate("TurnState", s), JSON.stringify(s)).toEqual({ valid: true, errors: "" });
  });

  it("TC4: awaiting_action with pendingAction null is rejected", () => {
    expect(validate("TurnState", turn({ state: "awaiting_action", pendingAction: null })).valid).toBe(false);
  });

  it("TC5: failed with error null is rejected", () => {
    expect(validate("TurnState", turn({ state: "failed", endedAt: ENDED, error: null })).valid).toBe(false);
  });

  it("TC5b: a non-terminal state with endedAt set, or done with error set, is rejected", () => {
    expect(validate("TurnState", turn({ state: "running", endedAt: ENDED })).valid).toBe(false);
    expect(validate("TurnState", turn({ state: "done", endedAt: ENDED, error: TURN_ERROR })).valid).toBe(false);
  });

  it("TC6: error body {error, code} validates; detail wrapper and missing code are rejected", () => {
    expect(validate("ErrorResponse", { error: "nope", code: "not_found" }).valid).toBe(true);
    expect(validate("ErrorResponse", { detail: { code: "not_found", reason: "x" } }).valid).toBe(false);
    expect(validate("ErrorResponse", { error: "nope" }).valid).toBe(false);
  });

  it("TC7: empty send message and decision 'maybe' are rejected", () => {
    expect(validate("SendTurnRequest", { message: "" }).valid).toBe(false);
    expect(validate("ActionDecisionRequest", { decision: "maybe" }).valid).toBe(false);
    expect(validate("ActionDecisionRequest", { decision: "apply" }).valid).toBe(true);
  });

  it("TC8: info.description states the 1 s rule", () => {
    const description = contractDocument.info.description;
    expect(description.includes("1 s") || description.includes("1000 ms")).toBe(true);
  });
});

describe("ChatEvent schema", () => {
  it("TC1: meta validates", () => {
    expect(validate("ChatEvent", { type: "meta", model: "m" }).valid).toBe(true);
  });

  it("TC1b: done validates with or without commitSha, and rejects a non-string commitSha", () => {
    const done = { type: "done", sessionId: "s1", result: "ok", isError: false };
    expect(validate("ChatEvent", done).valid).toBe(true);
    expect(validate("ChatEvent", { ...done, commitSha: "abc123" }).valid).toBe(true);
    expect(validate("ChatEvent", { ...done, commitSha: 1 }).valid).toBe(false);
  });

  it("TC2: tool validates with and without path", () => {
    expect(validate("ChatEvent", { type: "tool", id: "t1", name: "Read" }).valid).toBe(true);
    expect(validate("ChatEvent", { type: "tool", id: "t1", name: "Read", path: "a.md" }).valid).toBe(true);
    expect(validate("ChatEvent", { type: "tool", id: "t1", name: "Read", inputText: "Read a.md" }).valid).toBe(true);
    expect(validate("ChatEvent", { type: "tool", id: "t1", name: "Read", inputText: 1 }).valid).toBe(false);
  });

  it("TC2b: tool with an object input validates", () => {
    expect(validate("ChatEvent", { type: "tool", id: "t1", name: "TodoWrite", input: { todos: [] } }).valid).toBe(true);
  });

  it("TC2c: tool with a string input is rejected", () => {
    expect(validate("ChatEvent", { type: "tool", id: "t1", name: "Read", input: "x" }).valid).toBe(false);
  });

  it("TC2d: tool without input stays valid", () => {
    expect(validate("ChatEvent", { type: "tool", id: "t1", name: "Read" }).valid).toBe(true);
  });

  it("TC2e: tool with an unknown key stays rejected", () => {
    expect(validate("ChatEvent", { type: "tool", id: "t1", name: "Read", extra: 1 }).valid).toBe(false);
  });

  it("TC2f: tool with a string-valued card validates", () => {
    expect(validate("ChatEvent", { type: "tool", id: "t1", name: "Read", card: { title: "Idea filed", id: "PROJ-1" } }).valid).toBe(true);
  });

  it("TC2g: tool with a non-string card value is rejected", () => {
    expect(validate("ChatEvent", { type: "tool", id: "t1", name: "Read", card: { n: 1 } }).valid).toBe(false);
  });

  it("TC2h: tool with a card that is not an object is rejected", () => {
    expect(validate("ChatEvent", { type: "tool", id: "t1", name: "Read", card: "x" }).valid).toBe(false);
  });

  it("TC2i: tool without card stays valid", () => {
    expect(validate("ChatEvent", { type: "tool", id: "t1", name: "Read" }).valid).toBe(true);
  });

  it("TC2j: tool with path, input, inputText and card validates", () => {
    expect(validate("ChatEvent", { type: "tool", id: "t1", name: "Read", path: "a.md", input: { file: "a.md" }, inputText: "Read a.md", card: { title: "a.md" } }).valid).toBe(true);
  });

  it("tool_result validates with and without the preview fields", () => {
    const base = { type: "tool_result", id: "t1", isError: false };
    expect(validate("ChatEvent", base).valid).toBe(true);
    expect(
      validate("ChatEvent", { ...base, inputText: "Read a.md", resultText: "line 1", resultChars: 120 }).valid,
    ).toBe(true);
  });

  it("tool_result rejects wrong preview field types", () => {
    const base = { type: "tool_result", id: "t1", isError: false };
    expect(validate("ChatEvent", { ...base, inputText: 1 }).valid).toBe(false);
    expect(validate("ChatEvent", { ...base, resultText: 1 }).valid).toBe(false);
    expect(validate("ChatEvent", { ...base, resultChars: "120" }).valid).toBe(false);
    expect(validate("ChatEvent", { ...base, resultChars: 1.5 }).valid).toBe(false);
  });

  it("TC3: error with code interrupted validates; code nope is rejected", () => {
    expect(validate("ChatEvent", { type: "error", message: "x", code: "interrupted" }).valid).toBe(true);
    expect(validate("ChatEvent", { type: "error", message: "x", code: "nope" }).valid).toBe(false);
  });

  it("TC4: action validates", () => {
    expect(validate("ChatEvent", { type: "action", id: "a1", name: "Apply", summary: "s" }).valid).toBe(true);
  });

  it("TC5: action_result validates", () => {
    expect(validate("ChatEvent", { type: "action_result", id: "a1", decision: "deny" }).valid).toBe(true);
  });

  it("TC6: extra field on text is rejected", () => {
    expect(validate("ChatEvent", { type: "text", text: "x", extra: 1 }).valid).toBe(false);
  });

  it("TC7: unknown type is rejected", () => {
    expect(validate("ChatEvent", { type: "unknown" }).valid).toBe(false);
  });

  it("TC1: compact with trigger auto validates", () => {
    expect(validate("ChatEvent", { type: "compact", trigger: "auto" })).toEqual({ valid: true, errors: "" });
  });

  it("TC2: compact with trigger manual validates", () => {
    expect(validate("ChatEvent", { type: "compact", trigger: "manual" }).valid).toBe(true);
  });

  it("compact with trigger idle validates (contract 1.6.0)", () => {
    expect(validate("ChatEvent", { type: "compact", trigger: "idle" }).valid).toBe(true);
  });

  it("TC3: compact with no trigger is rejected", () => {
    expect(validate("ChatEvent", { type: "compact" }).valid).toBe(false);
  });

  it("TC4: compact with trigger 'x' is rejected", () => {
    expect(validate("ChatEvent", { type: "compact", trigger: "x" }).valid).toBe(false);
  });

  it("TC5: compact with an unknown key is rejected", () => {
    expect(validate("ChatEvent", { type: "compact", trigger: "auto", extra: 1 }).valid).toBe(false);
  });

  it("has 10 variants: the 7 of events.ts plus action, action_result and compact", () => {
    const schemas = contractDocument.components.schemas as Record<string, { oneOf?: unknown[] }>;
    expect(schemas.ChatEvent?.oneOf).toHaveLength(10);
  });

  it("ChatErrorCode has the 4 existing codes plus interrupted", () => {
    const schemas = contractDocument.components.schemas as Record<string, { enum?: string[] }>;
    expect([...(schemas.ChatErrorCode?.enum ?? [])].sort()).toEqual(
      ["timeout", "aborted", "session_not_found", "exit", "interrupted"].sort(),
    );
  });
});

/** The parts of a contract schema this test reads. */
interface ContractSchema {
  readonly required?: string[];
  readonly properties?: Record<string, { readonly const?: string }>;
  readonly oneOf?: { readonly $ref: string }[];
}

const CONTRACT_REF = "#/components/schemas/";
const contractSchemas = contractDocument.components.schemas as unknown as Record<string, ContractSchema>;

/** Each ChatEvent variant the contract defines, resolved from its `$ref`. */
function contractVariants(): { type: string; required: string[] }[] {
  return (contractSchemas.ChatEvent?.oneOf ?? []).map((ref) => {
    const name = ref.$ref.replace(CONTRACT_REF, "");
    const schema = contractSchemas[name];
    const type = schema?.properties?.type?.const;
    if (schema === undefined || type === undefined) throw new Error(`${name} has no type const`);
    return { type, required: schema.required ?? [] };
  });
}

describe("events.ts samples", () => {
  it("ChatErrorCode has exactly the codes of the contract's ChatErrorCode enum", () => {
    const schemas = contractDocument.components.schemas as Record<string, { enum?: string[] }>;
    expect([...(schemas.ChatErrorCode?.enum ?? [])].sort()).toEqual(Object.keys(errorCodes).sort());
  });

  it.each(Object.entries(samples))("%s sample validates against ChatEvent", (_type, sample) => {
    expect(validate("ChatEvent", sample)).toEqual({ valid: true, errors: "" });
  });

  it("has a package sample for every contract ChatEvent variant, and no other", () => {
    const contractTypes = contractVariants().map((variant) => variant.type).sort();
    expect(contractTypes).toEqual(Object.keys(samples).sort());
  });

  it("each sample has every key the contract requires for its variant", () => {
    for (const variant of contractVariants()) {
      const sample = samples[variant.type as ChatEvent["type"]];
      for (const key of variant.required) {
        expect(sample, `${variant.type} sample is missing "${key}"`).toHaveProperty(key);
      }
    }
  });

  it("an error body without code is rejected, and an awaiting_action turn with pendingAction null is rejected", () => {
    expect(validate("ErrorResponse", { error: "x" }).valid).toBe(false);
    expect(validate("TurnState", turn({ state: "awaiting_action", pendingAction: null })).valid).toBe(false);
  });
});

describe("ChatState total", () => {
  const STATE = { chatId: "chat-1", latestTurn: null };

  it("TC1: a ChatState with no total validates", () => {
    expect(validate("ChatState", STATE)).toEqual({ valid: true, errors: "" });
  });

  it("TC2: a total with model and costUsd validates", () => {
    expect(validate("ChatState", { ...STATE, total: { model: "opus", costUsd: 1.42 } }).valid).toBe(true);
  });

  it("TC3: a total with all four fields validates", () => {
    const total = { model: "Opus", costUsd: 0.84, effort: "high", tokens: 48200 };
    expect(validate("ChatState", { ...STATE, total }).valid).toBe(true);
  });

  it("TC4: a total without costUsd is rejected", () => {
    expect(validate("ChatState", { ...STATE, total: { model: "opus" } }).valid).toBe(false);
  });

  it("TC5: a negative costUsd is rejected", () => {
    expect(validate("ChatState", { ...STATE, total: { model: "opus", costUsd: -0.01 } }).valid).toBe(false);
  });

  it("TC6: tokens 1.5 is rejected", () => {
    expect(validate("ChatState", { ...STATE, total: { model: "opus", costUsd: 1, tokens: 1.5 } }).valid).toBe(false);
  });

  it("TC7: a total with an unknown key is rejected", () => {
    expect(validate("ChatState", { ...STATE, total: { model: "opus", costUsd: 1, turns: 3 } }).valid).toBe(false);
  });

  it("TC8: the package ChatTotal has the same keys as the contract ChatTotal", () => {
    const sample: Required<ChatTotal> = { model: "Opus", costUsd: 0.84, effort: "high", tokens: 48200 };
    expect(validate("ChatTotal", sample).valid).toBe(true);
    const contract = (contractDocument.components.schemas as unknown as Record<string, ContractObject>)
      .ChatTotal;
    expect(Object.keys(sample).sort()).toEqual(Object.keys(contract?.properties ?? {}).sort());
  });
});

/** The parts of a contract object schema this test reads. */
interface ContractObject {
  readonly properties?: Record<string, unknown>;
}

/** The sendTurn operation, read from the document, for the multipart tests. */
interface ContractOperation {
  requestBody?: {
    content: Record<string, { schema?: { $ref?: string }; encoding?: Record<string, { contentType?: string }> }>;
  };
}
const sendTurn = (contractDocument.paths["/chats/{chatId}/turns"]?.post ?? {}) as ContractOperation;

describe("sendTurn multipart/form-data", () => {
  it("TC1: sendTurn request content lists exactly application/json and multipart/form-data", () => {
    expect(Object.keys(sendTurn.requestBody?.content ?? {}).sort()).toEqual(["application/json", "multipart/form-data"]);
  });

  it("TC2: SendTurnMultipartRequest requires only message", () => {
    expect(contractSchemas.SendTurnMultipartRequest?.required).toEqual(["message"]);
  });

  it("TC3: SendTurnMultipartRequest.attachments allows at most 4 items", () => {
    const attachments = (contractSchemas.SendTurnMultipartRequest?.properties ?? {}) as unknown as Record<string, { maxItems?: number }>;
    expect(attachments.attachments?.maxItems).toBe(4);
  });

  it("TC4: SendTurnMultipartRequest has additionalProperties false", () => {
    expect((contractSchemas.SendTurnMultipartRequest as { additionalProperties?: boolean } | undefined)?.additionalProperties).toBe(false);
  });

  it("TC5: encoding.attachments.contentType names the four image types", () => {
    const encoding = sendTurn.requestBody?.content["multipart/form-data"]?.encoding?.attachments;
    expect(encoding?.contentType).toBe("image/png, image/jpeg, image/gif, image/webp");
  });

  it("TC6: info.version is 1.8.0", () => {
    expect(contractDocument.info.version).toBe("1.8.0");
  });
});
