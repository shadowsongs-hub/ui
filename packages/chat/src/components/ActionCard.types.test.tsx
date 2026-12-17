import { describe, expect, it } from "vitest";

import { ActionCard } from "./Thread";

// The props type forbids the pairs of design D8. Each forbidden line is a compile error, and
// `pnpm typecheck` fails when one of them stops being an error.
const noop = async () => {};
const option = [{ id: "O1", text: "Ship it" }];
const row = [{ label: "close_item", text: "Close PROJ-1206" }];

describe("ActionCard prop types", () => {
  it("accepts the calls of today's callers", () => {
    // The playground's Propose card: title, state, Apply, Deny and Undo.
    const propose = <ActionCard title="Rename" state="pending" onApply={noop} onDeny={noop} />;
    // A custom proposal card: labels, Promise callbacks and a children body.
    const roadmap = (
      <ActionCard
        title="Roadmap"
        state="applied"
        labels={{ apply: "Apply", deny: "Deny", denied: "Denied" }}
        onApply={noop}
        onDeny={noop}
        onUndo={noop}
      >
        <p>Body</p>
      </ActionCard>
    );
    expect(propose).toBeTruthy();
    expect(roadmap).toBeTruthy();
  });

  it("accepts the board calls of the decision props", () => {
    const gate = <ActionCard title="Gate" label="Needs your decision" meta="PROJ-1270" state="pending" options={option} onPick={noop} />;
    const approval = <ActionCard title="Approve" label="Needs your OK" state="pending" rows={row} onApply={noop} onDeny={noop} busy />;
    const answer = <ActionCard title="Ask" state="pending" onSend={noop} />;
    const done = <ActionCard title="Done" label="Needs your OK" state="applied" rows={row} result="Applied." onUndo={noop} />;
    expect([gate, approval, answer, done]).toHaveLength(4);
  });

  it("forbids options with the Apply, Deny, Undo, rows or Send props", () => {
    // @ts-expect-error options with onApply
    const a = <ActionCard title="x" state="pending" options={option} onPick={noop} onApply={noop} />;
    // @ts-expect-error options with onDeny
    const b = <ActionCard title="x" state="pending" options={option} onPick={noop} onDeny={noop} />;
    // @ts-expect-error options with onUndo
    const c = <ActionCard title="x" state="applied" options={option} onPick={noop} onUndo={noop} />;
    // @ts-expect-error options with rows
    const d = <ActionCard title="x" state="pending" options={option} onPick={noop} rows={row} />;
    // @ts-expect-error options with onSend
    const e = <ActionCard title="x" state="pending" options={option} onPick={noop} onSend={noop} />;
    expect([a, b, c, d, e]).toHaveLength(5);
  });

  it("forbids onSend with the Apply, Deny, Undo or rows props", () => {
    // @ts-expect-error onSend with onApply
    const a = <ActionCard title="x" state="pending" onSend={noop} onApply={noop} />;
    // @ts-expect-error onSend with onDeny
    const b = <ActionCard title="x" state="pending" onSend={noop} onDeny={noop} />;
    // @ts-expect-error onSend with onUndo
    const c = <ActionCard title="x" state="applied" onSend={noop} onUndo={noop} />;
    // @ts-expect-error onSend with rows
    const d = <ActionCard title="x" state="pending" onSend={noop} rows={row} />;
    expect([a, b, c, d]).toHaveLength(4);
  });

  it("forbids meta without label", () => {
    // @ts-expect-error meta without label
    const a = <ActionCard title="x" state="pending" meta="PROJ-1270" onApply={noop} />;
    expect(a).toBeTruthy();
  });

  it("forbids result with reason", () => {
    // @ts-expect-error result with reason
    const a = <ActionCard title="x" state="refused" reason="Locked" result="Refused." />;
    expect(a).toBeTruthy();
  });
});
