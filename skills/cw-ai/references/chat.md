# Streaming chat

**What:** a chat whose replies stream in, shown as a page or a docked panel, built from the template's shadcn chat components, with Stop, safe Markdown, and an optional read-only tool over the app's data.

**Why this shape:**

- The reply streams over one dedicated Hono route (`streamText(...).toUIMessageStreamResponse()`), read by `useChat` from `@ai-sdk/react`. tRPC doesn't carry the AI SDK stream format; the rest of the app stays on tRPC.
- `streamText` releases the text word by word with `experimental_transform: smoothStream({ chunking: "word" })`. The model sends a short reply in one burst, which otherwise reads as the dots jumping straight to a finished answer.
- The AI SDK carries the conversation end to end: `useChat` sends its UI messages intact, and the server only validates and converts them for the model. Lookups, their results and reasoning stay in the history, so follow-up questions work and each turn resends the same prefix for the provider's prompt cache. Don't rebuild, trim or re-shape messages in between. The text written before a tool call stays in the history, and the page keeps showing it ([ui.md](ui.md#messages-and-replies)).
- The gateway is only a proxy for the key and usage. The OpenRouter provider talks to it as it would to OpenRouter.

The example files in [`assets/examples/`](../assets/examples/) mirror the app's paths. Copy their structure; rename the tool, prompts and copy for the app.

**Packages:** install the pinned versions from [ui.md](ui.md#install).

## Server

`apps/api/src/services/ai-gateway.ts` is shared by every AI feature. It keeps the URL and key server-only, maps failures to typed errors, and logs the gateway's error body. That body carries `code`, `message` and `request_id`, which is how you diagnose a failed call from the server log:

Example: [`apps/api/src/services/ai-gateway.ts`](../assets/examples/apps/api/src/services/ai-gateway.ts). Read it before writing this file, then adapt it to the app.

`packages/shared/src/ai-errors.ts` (shared with the UI):

```ts
export const AI_NOT_AVAILABLE = "This AI feature isn't available for your organization.";
export const AI_TOO_LONG = "This conversation is too long for the AI. Start a new chat.";
export const AI_TEXT_TOO_LONG = "This text is too long for the AI. Shorten it and try again.";
```

`apps/api/src/services/chat.ts`:

- The tool calls the app's existing service and query: allowlisted inputs, parameterized, with a row limit.
- It returns only fields the user may see, because tool results stream to the browser.
- The typed outcome lets the model tell success from failure. Nothing found, such as an unknown name or an empty list, is a successful lookup, not a failure.
- The system prompt makes replies read like a person answering: no "Let me check…" lines, no internal names (organization, project ID, tool names), only the answer, never where it came from. Models still write a lead-in now and then, so the page keeps it until the answer arrives ([ui.md](ui.md#messages-and-replies)).
- `stopWhen` bounds the steps, and `timeout` bounds the whole reply.
- `experimental_download` returns `null` for every file, so the server never fetches a URL the browser put in the history.
- In a read-only chat, the browser can edit the history it sends, but that only changes its own conversation. A tool that writes follows [support-chat.md](support-chat.md). `safeValidateUIMessages` checks each registered tool's parts against its `inputSchema` and `outputSchema`, so give every tool both. It can't prove a result is real, so each tool checks the caller's access itself when the app has users.
- Reasoning streams to the browser with the reply so it can come back in the history. The page doesn't show it, but anyone can read it in the network tab: keep secrets out of the system prompt.

Example: [`apps/api/src/services/chat.ts`](../assets/examples/apps/api/src/services/chat.ts). Read it before writing this file, then adapt it to the app.

`apps/api/src/routes/chat.ts`: put the app's auth check here when it has users. The 10 MiB body limit protects the app's memory and stays under the gateway's 20 MiB. A history over the model's context window is trimmed in the middle by OpenRouter's context compression, which the gateway turns on. When even that can't fit, or the body passes 10 MiB, the page shows `AI_TOO_LONG` with New chat.

```ts
import { AI_TOO_LONG } from "@cw/shared/ai-errors";
import { Result } from "better-result";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";

import { streamChat } from "../services/chat.js";
import { logServerEvent } from "../services/logging.js";

export const chat: Hono = new Hono();

chat.post(
  "/",
  bodyLimit({ maxSize: 10 * 1024 * 1024, onError: (c) => c.text(AI_TOO_LONG, 413) }),
  async (c): Promise<Response> => {
    if (
      c.req.header("Content-Type")?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json"
    ) {
      return c.text("Send a JSON chat request.", 415);
    }
    const body = await Result.tryPromise({
      try: () => c.req.json<{ messages?: unknown }>(),
      catch: () => "INVALID_CHAT" as const,
    });
    if (body.isErr()) return c.text("Invalid chat request.", 400);

    const reply = await streamChat(body.value?.messages, c.req.raw.signal);
    if (reply.isOk()) return reply.value;
    if (reply.error === "INVALID_CHAT") return c.text("Invalid chat request.", 400);
    logServerEvent("error", "Chat could not start.", { code: reply.error }).unwrapOr(undefined);
    return c.text("Chat is unavailable. Please try again.", 503);
  },
);
```

## Client

First complete [ui.md](ui.md): packages installed and `AiResponse` in place.

### The chat: `apps/app/app/components/chat.tsx`

Example: [`apps/app/app/components/chat.tsx`](../assets/examples/apps/app/app/components/chat.tsx). Every chat surface renders this one component: change only the tools, their status labels in `TOOL_STATUS`, the starters and the copy, and keep the behaviours in [ui.md](ui.md#chat). It renders its reply parts from [`chat-reply.tsx`](../assets/examples/apps/app/app/components/chat-reply.tsx) and uses [`lib/appear.ts`](../assets/examples/apps/app/app/lib/appear.ts) and [`lib/held-height.ts`](../assets/examples/apps/app/app/lib/held-height.ts): copy them with it. Support requests ([support-chat.md](support-chat.md)) and page control ([page-control.md](page-control.md)) extend it with cards and [continuing after an action](#continuing-after-an-action).

An interrupted reply ends without an answer, in one of two ways. The SDK reports a normal finish, such as the step limit reached after a tool call: the example checks for answer text, not only `finishReason`, to tell it from a finished answer. Or the SDK rejects recording a card's answer. Both show the interrupted notice. A failed request, such as a dropped connection, is an SDK error instead and shows its own notice ([ui.md](ui.md#messages-and-replies)).

The example chat includes [page control](page-control.md). For a chat without it, remove:

- `services/chat.ts`: the `operatePage` tool, `PageResult` and the page-control sentence of the instructions.
- `lib/operate-page.ts`, and `PageActionCard` in `chat-reply.tsx`.
- `chat.tsx`: the `operatePage` import, the "Add a todo" starter, `pageActionSettled` and the `sendAutomaticallyWhen` option it feeds (keep the option when another card continues the chat), `running`, `decided`, `pageCall`, `decide`, the `onRunningChange` prop and its effect, the card in the reply and the "Working on the page…" announcement. Keep the card focus effect when the chat has other cards.
- `chat-panel.tsx`: the `run` state, the phone status and bar, the run focus effect, and the run conditions on Close and on the panel's phone visibility.

The chat's other behaviours don't depend on them.

### Continuing after an action

An approval card or a page action ends the reply. Once the user answers, the chat continues by itself through `useChat`'s `sendAutomaticallyWhen`. Continue each settled step once: a continuation that fails before it starts a new step, such as a timeout, leaves the same step settled, and the SDK would send it again in a loop. After a failed continuation, Retry with `sendMessage()`, which continues from the recorded answer; otherwise Retry with `regenerate()`. `regenerate()` after a continuation drops the whole reply, so the model would propose the action again.

In `useChat`'s `sendAutomaticallyWhen`, return `false` unless the feature's check (`actionSettled`, or both checks joined with `||`) passes. Keep a ref set of steps keyed by the last message's ID and its part count: return `false` for a step already in the set, otherwise add it and return `true`.

Example: [`chat.tsx`](../assets/examples/apps/app/app/components/chat.tsx). [`chat.tsx` L140–L149](../assets/examples/apps/app/app/components/chat.tsx#L140-L149), [`chat.tsx` L272–L284](../assets/examples/apps/app/app/components/chat.tsx#L272-L284)

### Where it shows

- **Its own page:** [`apps/app/app/routes/chat.tsx`](../assets/examples/apps/app/app/routes/chat.tsx), a lazy route (see the wiring checklist).
- **A panel inside the app**, such as a help chat: [`apps/app/app/components/chat-panel.tsx`](../assets/examples/apps/app/app/components/chat-panel.tsx), rendered once in the main layout, which keeps `open` in state. How it docks and makes room for the page is in [ui.md](ui.md#the-docked-panel).

### Long or saved histories

The example doesn't save conversations; the browser holds the whole history, and the gateway compresses it when it outgrows the model's context window. When the app saves conversations, follow the AI SDK's message persistence pattern: the browser sends only the new message, and the server loads the history and passes the loaded history as `originalMessages` to `toUIMessageStreamResponse` and saves `messages` from its `onEnd`, and Retry must replace the last reply on the server.

## Wiring checklist

The template doesn't ship these; add each one:

1. `packages/shared/package.json` `exports`: `"./ai-errors": "./src/ai-errors.ts"`.
2. `apps/api/src/trpc/router.ts`: `export type { ChatMessage } from "../services/chat.js";`, so the page gets typed tool parts.
3. `apps/api/src/index.ts`: `app.route("/api/chat", chat);` before static serving and the SPA fallback.
4. `apps/app/vite.config.ts` dev proxy: `"/api/chat": "http://localhost:8080"` next to `/trpc`.
5. For a chat page, `apps/app/app/routes.ts`: register it lazily under the main layout, and add a nav link. A panel needs no route; it lazy-loads the chat itself.

```ts
const chatRoute = createRoute({
  getParentRoute: () => layoutRoute,
  path: "/chat",
  // Keep the streaming client and Streamdown out of the initial bundle.
  component: lazyRouteComponent(() => import("./routes/chat")),
});
// routeTree: rootRoute.addChildren([layoutRoute.addChildren([indexRoute, chatRoute])])
```
