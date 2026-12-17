"use client";

import { AssistantRuntimeProvider, useLocalRuntime } from "@assistant-ui/react";
import { createChatAdapter, Thread } from "@shadowsongs-hub/chat";
import { FeedbackButton, type FeedbackSend } from "@shadowsongs-hub/ui/feedback";
import { ThemeMenu, ThemeProvider } from "@shadowsongs-hub/ui/theme";

// The endpoint is never called: the fixture only proves that the app builds.
const adapter = createChatAdapter({
  endpoint: () => "http://127.0.0.1:9/unused",
  body: (request) => request,
  session: { load: () => null, save: () => {} },
});

const send: FeedbackSend = async () => ({ ok: true });

export default function Page() {
  const runtime = useLocalRuntime(adapter);
  return (
    <ThemeProvider config={{ storagePrefix: "smoke" }}>
      <AssistantRuntimeProvider runtime={runtime}>
        <div className="flex h-screen flex-col">
          <header className="flex justify-end gap-2 p-2">
            <ThemeMenu />
            <FeedbackButton send={send} />
          </header>
          <main className="min-h-0 flex-1">
            <Thread />
          </main>
        </div>
      </AssistantRuntimeProvider>
    </ThemeProvider>
  );
}
