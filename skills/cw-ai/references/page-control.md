# Controlling the app with AI

The help chat hands one plain instruction to PageAgent (`@page-agent/core@1.12.4` and `@page-agent/page-controller@1.12.4`, MIT, pinned exactly in the app workspace). PageAgent reads the page in the user's browser and clicks and types until it's done.

This file covers the key points and the traps found in testing, not the whole API. For the rest, read the packages' types and code in `node_modules/@page-agent/`: `core` for the agent's options and result, `page-controller` for how it reads and acts on the page, and `llms` for the request it sends and how it retries.

## How it fits together

1. The docked help chat from [chat.md](chat.md) gets an `operatePage` tool with no `execute`.
2. The user approves the instruction on a card. The browser runs it with [`apps/app/app/lib/operate-page.ts`](../assets/examples/apps/app/app/lib/operate-page.ts), and the result goes back with `addToolOutput`. The chat then continues on its own so the model can report what happened. Continue only after a page action: the SDK's own check also passes after a step of server lookups, so a reply that ends at the step limit would loop.

   ```ts
   sendAutomaticallyWhen: ({ messages }) => {
     const parts = messages.at(-1)?.parts ?? [];
     const lastStep = parts.slice(parts.findLastIndex((part) => part.type === "step-start") + 1);
     return (
       lastStep.some((part) => part.type === "tool-operatePage") &&
       lastAssistantMessageIsCompleteWithToolCalls({ messages })
     );
   },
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

// In streamText, per request:
instructions: `${INSTRUCTIONS} When the user asks you to do something in the app, call operatePage. After it returns, say what happened: a cancelled task didn't run, and a stopped or failed one may be partly done. Today is ${new Date().toLocaleDateString("en-US", { dateStyle: "full" })}.`,
```

**Chat component:**

- Show the card only when the reply has finished (`status === "ready"`). Render the instruction with `AiResponse`; it's model-written.
- Give buttons only to the first unsettled call in the latest reply. The rest wait their turn, so two runs never overlap.
- Settle each call exactly once, so a quick Cancel then Approve can't do both.
- While it runs, replace the buttons with "Working on the page…" and a Stop button that aborts it.
- Block Send, Retry and New chat while a card waits or a run is active. Show the outcome as a fixed muted label, like a lookup.
- If the reply after a page action fails, Retry with `sendMessage()`, which continues from the recorded result. `regenerate()` drops the whole reply, so the model forgets the action and could repeat it.

```tsx
const decided = useRef(new Set<string>());
const [running, setRunning] = useState<{ id: string; controller: AbortController }>();

/** Settles a call once: Cancel at once, Approve when the run ends. */
function decide(toolCallId: string, instruction?: string): void {
  if (decided.current.has(toolCallId)) return;
  decided.current.add(toolCallId);
  if (instruction === undefined) {
    const output = { success: false, message: "The user cancelled it." };
    void runChatAction(() => addToolOutput({ tool: "operatePage", toolCallId, output }));
    return;
  }
  const controller = new AbortController();
  setRunning({ id: toolCallId, controller });
  void operatePage(instruction, controller.signal).then((output) => {
    setRunning(undefined);
    return runChatAction(() => addToolOutput({ tool: "operatePage", toolCallId, output }));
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
- **Model name:** keep PageAgent's `model` option neutral. For names it knows, such as GPT, Claude, Gemini or Qwen, it adds or removes request fields.

## Verify

In the dev sandbox, ask the chat in plain words to:

- fill in and submit a form with a dropdown and a text area;
- filter a list;
- do something you then Cancel;
- start a longer task and press Stop.

Check the saved records and the screen, not just the chat's reply, and run one at 390px width.
