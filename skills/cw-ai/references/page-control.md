# Controlling the app with AI

The help chat hands one plain instruction to PageAgent (`@page-agent/core@1.12.4` and `@page-agent/page-controller@1.12.4`, MIT, pinned exactly in the app workspace). PageAgent reads the page in the user's browser and clicks and types until it's done.

This file covers the key points and the traps found in testing, not the whole API. For the rest, read the packages' types and code in `node_modules/@page-agent/`: `core` for the agent's options and result, `page-controller` for how it reads and acts on the page, and `llms` for the request it sends and how it retries.

## How it fits together

1. The docked help chat from [chat.md](chat.md) gets an `operatePage` tool with no `execute`.
2. The user approves the instruction on a card ([look](ui.md#cards-and-running-actions)). The browser runs it with [`apps/app/app/lib/operate-page.ts`](../assets/examples/apps/app/app/lib/operate-page.ts), and the result goes back with `addToolOutput`. The chat then continues on its own so the model can report what happened ([continuing after an action](chat.md#continuing-after-an-action)), with this check. Continue only after a page action: the SDK's own check also passes after a step of server lookups, so a reply that ends at the step limit would loop.

   `pageActionSettled` is true once the latest step (the parts after the last `step-start`) holds a `tool-operatePage` call and `lastAssistantMessageIsCompleteWithToolCalls` passes.

   Example: [`chat.tsx`](../assets/examples/apps/app/app/components/chat.tsx). [`chat.tsx` L86–L97](../assets/examples/apps/app/app/components/chat.tsx#L86-L97)

3. PageAgent calls the app's own route, [`apps/api/src/routes/page-agent.ts`](../assets/examples/apps/api/src/routes/page-agent.ts). The route sets the model and limits and forwards through `gatewayJson`, so the key stays on the server. Mount it with `app.route("/api/page-agent", pageAgent)` behind the app's auth and a per-user rate limit, and add it to the Vite dev proxy next to `/api/chat`.

## Key points

**Chat service:** add the tool, and put today's date in the instructions. Without the date, the model asks "which year?" for "18 December" instead of acting. Use the user's time zone when the app knows it.

The `operatePage` tool has no `execute`: the browser runs it after the user approves. Its input is `{ instruction }` (a trimmed string, 1 to 2,000 characters) and its output is `{ success, message }`. Its description tells the model to write one complete instruction with every value the user gave, and ends "The user approves it before it runs." Per request, after the chat's existing instructions, add: when the user asks you to do something in the app, call `operatePage`; after it returns, say what happened (a cancelled task didn't run, and a stopped or failed one may be partly done); and today's date.

Example: [`apps/api/src/services/chat.ts`](../assets/examples/apps/api/src/services/chat.ts). [`chat.ts` L34](../assets/examples/apps/api/src/services/chat.ts#L34), [`chat.ts` L59–L65](../assets/examples/apps/api/src/services/chat.ts#L59-L65), [`chat.ts` L89–L90](../assets/examples/apps/api/src/services/chat.ts#L89-L90)

**Chat component:**

- Show the approval card only when the reply finished complete (`status === "ready"` and no `unfinished` mark, so not stopped or cut off). The card's look and the running state are in [ui.md](ui.md#cards-and-running-actions).
- Give buttons only to the first unsettled call in the latest reply. The rest wait their turn, so two runs never overlap.
- Settle each call exactly once, so a quick Cancel then Approve can't do both. Cancel settles at once with `{ success: false, message: "The user cancelled it." }`. Approve starts the run with an `AbortController` and settles when the run ends, by recording its result with `addToolOutput` through `runChatAction`; the run state clears once that returns, even if recording failed (the chat then shows its notice). Stop aborts the controller.
- Don't add `operatePage` to `TOOL_STATUS`: the card covers it, then the dots ([ui.md](ui.md#cards-and-running-actions)).

Example: [`chat.tsx`](../assets/examples/apps/app/app/components/chat.tsx). [`chat.tsx` L231–L246](../assets/examples/apps/app/app/components/chat.tsx#L231-L246), [`chat.tsx` L185–L188](../assets/examples/apps/app/app/components/chat.tsx#L185-L188), [`chat-reply.tsx` L33–L82](../assets/examples/apps/app/app/components/chat-reply.tsx#L33-L82)

**Keep the app visible and Stop reachable:** during a run, PageAgent covers the page with a mask at z-index 2147483641, so the chat panel must sit above it or its Stop button is hidden. PageAgent also only acts on elements that are on top at their center, so on phones, where the panel fills the screen, the panel gives way to a small bar with the status and Stop during a run. The panel's z-index, phone bar and disabled Close are in [ui.md](ui.md#the-docked-panel).

The chat reports a run, and how to stop it, to the panel from [`chat-panel.tsx`](../assets/examples/apps/app/app/components/chat-panel.tsx): `Chat` takes an optional `onRunningChange(run)` prop, called whenever the run changes with `{ stop }` (which aborts the run) or `undefined`, and the panel keeps it in state.

Example: [`chat-panel.tsx` L24–L25](../assets/examples/apps/app/app/components/chat-panel.tsx#L24-L25), [`chat-panel.tsx` L78](../assets/examples/apps/app/app/components/chat-panel.tsx#L78), [`chat.tsx` L207](../assets/examples/apps/app/app/components/chat.tsx#L207)

**Control what the agent reads and can do:**

- Mark the chat panel's root `data-page-agent-ignore="true"`. PageAgent leaves it out of what it reads, so the transcript can't steer a run. It still sends the page's URL and title.
- Approval is consent to try, not a limit: a run can do anything the user can do on screen, including confirm dialogs, and page text can try to steer it. The ignore marker only hides things from the agent; it isn't a permission check. Keep the run state where the app's screens can read it, and disable sensitive actions, such as delete, pay, share and change role, while a run is active. The example keeps the run in the panel; lift it to the layout when screens need it. The server still authorizes every action on its own.

**Route:** PageAgent's prompt comes from the browser, so without auth and a rate limit the route runs anyone's prompt on the app's model. PageAgent retries every status except 401 and 403, three tries per step, so the route returns 403 to stop a run and 502 to retry a step. In testing, about 4% of `meta/muse-ember` page calls failed at the provider and passed on retry.

## Look out for

- **Dropdowns and text areas:** PageAgent reads HTML attributes, which never show a select's current choice or a textarea's text. Without the helper's mirror, it can't confirm its own changes and loops. In testing, filtering a list took 20 steps and still reported failure; with the mirror it took 2. The snapshot also cuts attribute values at 20 characters, so a run can't check long text exactly. For custom component-library dropdowns, check that a run can read back what it chose. PageController's `includeAttributes` option adds attributes such as `aria-selected`.
- **Stop isn't instant:** an action already under way, such as a click waiting on its pointer animation, can still land about 0.4 s after Stop. That's why the chat says a stopped task may be partly done.
- **Full page loads end a run:** it lives in the page's memory, so it works across the single-page app's own navigation only.
- **Speed and cost:** each step is one model call with about 4,000 prompt tokens. With `meta/muse-ember` at `medium` reasoning, a form takes 7–10 steps, 30–50 s and about $0.003. That setup passed 10 of 10 test tasks, including an 8-field form, a filter, settings and a cancel; lower efforts weren't tested.
- **Forced tool calls:** PageAgent sends `tool_choice: "required"`. `meta/muse-ember-1.1:free` rejects it with 400 while `meta/muse-ember` accepts it (measured December 2026), so keep the page route on `meta/muse-ember`.
- **Model name:** keep PageAgent's `model` option neutral. For names it knows, such as GPT, Claude, Gemini or Qwen, it adds or removes request fields.

## Verify

In the dev sandbox, ask the chat in plain words to:

- fill in and submit a form with a dropdown and a text area;
- filter a list;
- do something you then Cancel;
- start a longer task and press Stop.

Check the saved records and the screen, not just the chat's reply. For the look of the card, run and phone bar, including a run at 390px width, follow [Check the UI](ui.md#check-the-ui).
