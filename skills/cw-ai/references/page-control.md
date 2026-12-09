# Controlling the app with AI

The help chat hands one plain instruction to PageAgent (`@page-agent/core@1.12.4` and `@page-agent/page-controller@1.12.4`, MIT, pinned exactly in the app workspace). PageAgent reads the page in the user's browser and clicks and types until it's done.

This file covers the key points and the traps found in testing, not the whole API. For the rest, read the packages' types and code in `node_modules/@page-agent/`: `core` for the agent's options and result, `page-controller` for how it reads and acts on the page, and `llms` for the request it sends and how it retries.

## How it fits together

1. The docked help chat from [chat.md](chat.md) gets an `operatePage` tool with no `execute`.
2. The user approves the instruction on a card. The browser runs it with [`apps/app/app/lib/operate-page.ts`](../assets/examples/apps/app/app/lib/operate-page.ts), and the result goes back with `addToolOutput`. The chat then continues on its own so the model can report what happened ([continuing after an action](chat.md#continuing-after-an-action)), with this check. Continue only after a page action: the SDK's own check also passes after a step of server lookups, so a reply that ends at the step limit would loop.

   ```ts
   /** True once the latest step's page actions are settled. */
   function pageActionSettled({ messages }: { messages: ChatMessage[] }): boolean {
     const parts = messages.at(-1)?.parts ?? [];
     const stepStart = parts.reduce((start, part, index) => (part.type === "step-start" ? index + 1 : start), 0);
     const lastStep = parts.slice(stepStart);
     return (
       lastStep.some((part) => part.type === "tool-operatePage") &&
       lastAssistantMessageIsCompleteWithToolCalls({ messages })
     );
   }
   ```
3. PageAgent calls the app's own route, [`apps/api/src/routes/page-agent.ts`](../assets/examples/apps/api/src/routes/page-agent.ts). The route sets the model and limits and forwards through `gatewayJson`, so the key stays on the server. Mount it with `app.route("/api/page-agent", pageAgent)` behind the app's auth and a per-user rate limit, and add it to the Vite dev proxy next to `/api/chat`.

## Key points

**Chat service:** add the tool, and put today's date in the instructions. Without the date, the model asks "which year?" for "18 December" instead of acting. Use the user's time zone when the app knows it.

```ts
const PageResult = z.strictObject({ success: z.boolean(), message: z.string() });

operatePage: tool({
  description:
    "Do something in the app on the user's screen: fill in and submit forms, open pages, filter lists, change settings. Write one complete instruction with every value the user gave. The user approves it before it runs.",
  inputSchema: z.strictObject({ instruction: z.string().trim().min(1).max(2_000) }),
  outputSchema: PageResult,
  // No execute: the browser runs it after the user approves.
}),

// In streamText, per request, after the chat's existing instructions (chatInstructions):
instructions: `${chatInstructions} When the user asks you to do something in the app, call operatePage. After it returns, say what happened: a cancelled task didn't run, and a stopped or failed one may be partly done. Today is ${new Date().toLocaleDateString("en-US", { dateStyle: "full" })}.`,
```

**Chat component:**

- Show the approval card only when the reply finished complete (`status === "ready"` and no `unfinished` mark, so not stopped or cut off): an outlined `Item` from the template with the instruction as plain text, exactly as it will run, plus Approve and Cancel. Put the text in a `<p className="whitespace-pre-wrap wrap-anywhere text-sm">` inside `ItemContent`, never in `ItemDescription`, which cuts it to two lines. Put the buttons on their own row below the text, in `<ItemFooter className="justify-end">` with Cancel first and the confirm button last, never in `ItemActions`, which sits beside the text and squeezes it into a narrow column.
- Render the card, and later the widget, as its own `MessageScrollerItem` after the messages, where the dots show. The reply has no answer text yet, so its own row isn't drawn.
- Give buttons only to the first unsettled call in the latest reply. The rest wait their turn, so two runs never overlap.
- Settle each call exactly once, so a quick Cancel then Approve can't do both.
- While it runs, the card becomes a small widget: a `Spinner`, a shimmering "Working on the page…" and a Stop button that aborts it.
- Once a call is settled, its card or widget goes away. The chat's three dots show until the reply says what happened, so don't add `operatePage` to `TOOL_STATUS`.
- Block Send, Retry and New chat while a card waits or a run is active.

```tsx
const decided = useRef(new Set<string>());
const [running, setRunning] = useState<{ id: string; controller: AbortController }>();

type Decision = { approved: false } | { approved: true; instruction: string };

/** Settles a call once: Cancel at once, Approve when the run ends. The run holds until its result is recorded. */
function decide(toolCallId: string, decision: Decision): void {
  if (decided.current.has(toolCallId)) return;
  decided.current.add(toolCallId);
  const controller = new AbortController();
  if (decision.approved) setRunning({ id: toolCallId, controller });
  const result = decision.approved
    ? operatePage(decision.instruction, controller.signal)
    : Promise.resolve({ success: false, message: "The user cancelled it." });
  void result.then(async (output) => {
    await runChatAction(async () => {
      await addToolOutput({ tool: "operatePage", toolCallId, output });
    });
    setRunning(undefined);
  });
}
```

**Keep the app visible and Stop reachable:**

- During a run, PageAgent covers the page with a mask at z-index 2147483641. Give the chat panel a higher z-index (`z-[2147483647]`), or its Stop button sits under the mask.
- PageAgent only acts on elements that are on top at their center. On phones, where the panel fills the screen, shrink it to a small bar with the status and Stop while a run is active.
- Disable the panel's Close button during a run: closing hides Stop, and the Help button sits under the mask.

**Control what the agent reads and can do:**

- Mark the chat panel's root `data-page-agent-ignore="true"`. PageAgent leaves it out of what it reads, so the transcript can't steer a run. It still sends the page's URL and title.
- Approval is consent to try, not a limit: a run can do anything the user can do on screen, including confirm dialogs, and page text can try to steer it. The ignore marker only hides things from the agent; it isn't a permission check. Keep the run state where the app's screens can read it, and disable sensitive actions, such as delete, pay, share and change role, while a run is active.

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

Check the saved records and the screen, not just the chat's reply, and run one at 390px width.
