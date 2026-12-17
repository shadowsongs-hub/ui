import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { createStore, startStub, type StubFaults, type StubHandle } from "../stub/server";
import { CHECK_NAMES, runConformance, type CheckResult } from "./run";

const SUITE_TIMEOUT_MS = 30_000;

function byName(results: CheckResult[], name: string): CheckResult {
  const found = results.find((r) => r.name === name);
  if (!found) throw new Error(`no result for ${name}`);
  return found;
}

function failingNames(results: CheckResult[]): string[] {
  return results.filter((r) => r.status === "fail").map((r) => r.name);
}

/** Runs the suite against a stub started with the given faults, and closes the stub afterwards. */
async function suiteAgainst(
  faults: StubFaults | undefined,
  withRestart: boolean,
  attachments = false,
): Promise<CheckResult[]> {
  const store = createStore();
  let current: StubHandle = await startStub({ store, faults });
  const port = Number(new URL(current.url).port);
  try {
    const restart = withRestart
      ? async () => {
          await current.close();
          current = await startStub({ store, port, faults });
        }
      : undefined;
    return await runConformance({ baseUrl: current.url, restart, settleTimeoutMs: 10_000, attachments });
  } finally {
    await current.close();
  }
}

/**
 * A streaming proxy in front of a stub. It can add lines to every stream response, and hold every
 * multipart request for `formDelayMs` before it forwards it.
 */
async function startProxy(
  upstream: string,
  edit: { before?: string; after?: string; formDelayMs?: number },
): Promise<{ url: string; close(): Promise<void> }> {
  const server: Server = createServer(async (req: IncomingMessage, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks);
    if (edit.formDelayMs && req.headers["content-type"]?.startsWith("multipart/form-data")) {
      await new Promise((resolve) => setTimeout(resolve, edit.formDelayMs));
    }
    const upstreamRes = await fetch(upstream + req.url, {
      method: req.method,
      headers: req.headers["content-type"] ? { "content-type": req.headers["content-type"] } : undefined,
      body: body.length > 0 ? body : undefined,
    });
    const contentType = upstreamRes.headers.get("content-type") ?? "application/json";
    res.writeHead(upstreamRes.status, { "content-type": contentType });
    if (contentType.includes("x-ndjson") && upstreamRes.body) {
      if (edit.before) res.write(edit.before);
      const reader = upstreamRes.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        res.write(value);
      }
      if (edit.after) res.write(edit.after);
      res.end();
    } else {
      res.end(Buffer.from(await upstreamRes.arrayBuffer()));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

describe("runConformance against the clean stub (4.3)", () => {
  // retry: timing checks can miss on a loaded host (R2).
  it(
    "TC1: with a restart hook and the attachments option, all 15 checks pass",
    { timeout: SUITE_TIMEOUT_MS, retry: 2 },
    async () => {
      const results = await suiteAgainst(undefined, true, true);
      expect(results.map((r) => r.name)).toEqual([...CHECK_NAMES]);
      expect(results.filter((r) => r.status !== "pass"), JSON.stringify(results)).toEqual([]);
    },
  );

  it(
    "TC2: without a restart hook, restart is skip and the other checks pass",
    { timeout: SUITE_TIMEOUT_MS, retry: 2 },
    async () => {
      const results = await suiteAgainst(undefined, false, true);
      expect(byName(results, "restart").status).toBe("skip");
      expect(results.filter((r) => r.name !== "restart").every((r) => r.status === "pass")).toBe(true);
    },
  );

  it(
    "TC3: a request over 1 s fails its check, with the route and the time in the detail",
    async () => {
      const results = await suiteAgainst({ slowRoute: true }, false);
      const readChat = byName(results, "read-chat");
      expect(readChat.status).toBe("fail");
      expect(readChat.detail).toMatch(/GET \/chats\/chat-\d+ took \d+ ms/);
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "TC4: a stream line that is not valid JSON fails send-and-stream, with the line in the detail",
    async () => {
      const stub = await startStub();
      const proxy = await startProxy(stub.url, { before: "this is not json\n" });
      try {
        const results = await runConformance({ baseUrl: proxy.url, settleTimeoutMs: 2_000 });
        const check = byName(results, "send-and-stream");
        expect(check.status).toBe("fail");
        expect(check.detail).toContain("this is not json");
      } finally {
        await proxy.close();
        await stub.close();
      }
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "TC5: a stream event after the terminal event fails send-and-stream",
    async () => {
      const stub = await startStub();
      const proxy = await startProxy(stub.url, { after: '{"type":"text","text":"late"}\n' });
      try {
        const results = await runConformance({ baseUrl: proxy.url, settleTimeoutMs: 2_000 });
        expect(byName(results, "send-and-stream").status).toBe("fail");
      } finally {
        await proxy.close();
        await stub.close();
      }
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "TC6: an unreachable base URL fails every check and runConformance does not throw",
    async () => {
      const results = await runConformance({
        baseUrl: "http://127.0.0.1:1",
        restart: async () => undefined,
        settleTimeoutMs: 300,
        attachments: true,
      });
      expect(results.map((r) => r.name)).toEqual([...CHECK_NAMES]);
      expect(results.every((r) => r.status === "fail")).toBe(true);
    },
    SUITE_TIMEOUT_MS,
  );
});

describe("runConformance against each fault of the stub (4.4)", () => {
  // The slow route is covered in 4.3 (TC3): the 1 s rule fails read-chat and errors, the only checks
  // that read GET /chats/{chatId}.
  it(
    "the detail error shape fails errors",
    async () => {
      const results = await suiteAgainst({ detailErrorShape: true }, false);
      expect(byName(results, "errors").status).toBe("fail");
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "a stream without a terminal event fails send-and-stream",
    async () => {
      const results = await suiteAgainst({ noTerminalEvent: true }, false);
      expect(byName(results, "send-and-stream").status).toBe("fail");
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "a stop that never ends the turn fails stop",
    async () => {
      const results = await suiteAgainst({ stopIgnored: true }, false);
      expect(byName(results, "stop").status).toBe("fail");
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "a stream that does not replay fails reattach and replay-ended",
    async () => {
      const results = await suiteAgainst({ noReplay: true }, false);
      expect(byName(results, "reattach").status).toBe("fail");
      expect(byName(results, "replay-ended").status).toBe("fail");
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "a replay missing one text event fails replay-ended",
    async () => {
      const results = await suiteAgainst({ partialReplay: true }, false);
      expect(byName(results, "replay-ended").status).toBe("fail");
      expect(byName(results, "replay-ended").detail).toMatch(/replay (differs|has)/);
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "a bad scenario event (isError true on done, no text) fails send-and-stream and tool",
    async () => {
      const results = await suiteAgainst({ badScenarioEvents: true }, false);
      expect(byName(results, "send-and-stream").status).toBe("fail");
      expect(byName(results, "tool").status).toBe("fail");
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "a slow turn that ends in about 1 s fails reattach",
    async () => {
      const results = await suiteAgainst({ shortSlow: true }, false);
      expect(byName(results, "reattach").status).toBe("fail");
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "a slow stream with meta after its first text fails stop and reattach",
    async () => {
      const results = await suiteAgainst({ slowMetaLate: true }, false);
      expect(byName(results, "stop").status).toBe("fail");
      expect(byName(results, "reattach").status).toBe("fail");
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "an action without its action event fails action-apply and action-deny",
    async () => {
      const results = await suiteAgainst({ dropActionEvent: true }, false);
      expect(byName(results, "action-apply").status).toBe("fail");
      expect(byName(results, "action-deny").status).toBe("fail");
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "a buffered slow stream fails reattach",
    async () => {
      const results = await suiteAgainst({ bufferedSlow: true }, false);
      expect(byName(results, "reattach").status).toBe("fail");
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "an action_result before its action event fails action-apply and action-deny",
    async () => {
      const results = await suiteAgainst({ actionResultFirst: true }, false);
      expect(byName(results, "action-apply").status).toBe("fail");
      expect(byName(results, "action-deny").status).toBe("fail");
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "a conflict answered before validation still passes errors, and no check fails",
    async () => {
      const results = await suiteAgainst({ conflictBeforeValidation: true }, false);
      expect(byName(results, "errors").status).toBe("pass");
      expect(failingNames(results), JSON.stringify(results)).toEqual([]);
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "a text between the deny action_result and done fails action-deny",
    async () => {
      const results = await suiteAgainst({ denyTextBeforeDone: true }, false);
      expect(byName(results, "action-deny").status).toBe("fail");
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "a tool_result before its tool event fails tool",
    async () => {
      const results = await suiteAgainst({ toolResultFirst: true }, false);
      expect(byName(results, "tool").status).toBe("fail");
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "a clean stub has no failing checks",
    { timeout: SUITE_TIMEOUT_MS, retry: 2 },
    async () => {
      const results = await suiteAgainst(undefined, false);
      expect(failingNames(results)).toEqual([]);
    },
  );

  it(
    "a send reply that takes 700 ms still passes reattach",
    { timeout: SUITE_TIMEOUT_MS, retry: 2 },
    async () => {
      const results = await suiteAgainst({ slowSendMs: 700 }, false);
      expect(byName(results, "reattach").status).toBe("pass");
    },
  );
});

describe("runConformance with reserved characters in ids", () => {
  it(
    "ids with / ? and # are encoded in paths, so every non-restart check passes",
    { timeout: SUITE_TIMEOUT_MS, retry: 2 },
    async () => {
      const stub = await startStub({ idPrefix: "a/b?c#" });
      try {
        const results = await runConformance({ baseUrl: stub.url, settleTimeoutMs: 10_000, attachments: true });
        const ids = [...stub.store.chats.keys(), ...stub.store.turns.keys()];
        expect(ids.length).toBeGreaterThan(0);
        expect(ids.every((id) => id.startsWith("a/b?c#"))).toBe(true);
        expect(byName(results, "restart").status).toBe("skip");
        expect(results.filter((r) => r.name !== "restart" && r.status !== "pass"), JSON.stringify(results)).toEqual([]);
      } finally {
        await stub.close();
      }
    },
  );
});

describe("runConformance attachments check", () => {
  const SKIP_DETAIL = "attachments not requested (pass --attachments to run it)";

  it(
    "TC1: against the stub with attachments true, the check passes",
    { timeout: SUITE_TIMEOUT_MS, retry: 2 },
    async () => {
      const results = await suiteAgainst(undefined, false, true);
      expect(byName(results, "attachments"), JSON.stringify(results)).toMatchObject({ status: "pass" });
    },
  );

  it(
    "TC2: without the option, the check is skipped with the D11 detail",
    { timeout: SUITE_TIMEOUT_MS, retry: 2 },
    async () => {
      const results = await suiteAgainst(undefined, false);
      expect(byName(results, "attachments")).toEqual({ name: "attachments", status: "skip", detail: SKIP_DETAIL });
    },
  );

  it(
    "TC3: the acceptAnyAttachment fault fails the check when the option is on",
    { timeout: SUITE_TIMEOUT_MS, retry: 2 },
    async () => {
      const results = await suiteAgainst({ acceptAnyAttachment: true }, false, true);
      expect(byName(results, "attachments").status).toBe("fail");
    },
  );

  it(
    "TC4: a multipart send over 1 s is recorded as a 1 s rule violation in the check",
    { timeout: SUITE_TIMEOUT_MS, retry: 2 },
    async () => {
      const stub = await startStub();
      const proxy = await startProxy(stub.url, { formDelayMs: 1100 });
      try {
        const results = await runConformance({ baseUrl: proxy.url, settleTimeoutMs: 10_000, attachments: true });
        const check = byName(results, "attachments");
        expect(check.status).toBe("fail");
        expect(check.detail).toMatch(/POST \/chats\/[^ ]+\/turns took \d+ ms \(the limit is 1000 ms\)/);
      } finally {
        await proxy.close();
        await stub.close();
      }
    },
  );

  it(
    "TC5: with the option on, every other check is unchanged against the plain stub",
    { timeout: SUITE_TIMEOUT_MS, retry: 2 },
    async () => {
      const results = await suiteAgainst(undefined, true, true);
      expect(results.filter((r) => r.name !== "attachments" && r.status !== "pass")).toEqual([]);
    },
  );
});
