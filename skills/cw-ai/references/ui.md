# AI screens: components, look and the safe response

Do this once per app, before building any AI screen (chat, summaries, drafts, images). Then follow [chat.md](chat.md) or [tasks.md](tasks.md).

## Components

The template already ships shadcn's chat components, built on Base UI like the rest of its UI. Use them; don't install another chat kit or hand-roll what they cover. The [example chat](../assets/examples/apps/app/app/components/chat.tsx) composes them: `MessageScroller*` for the list, `Message` and `Bubble` for messages, `InputGroup*` for the composer, `Empty` for starters, and `Spinner` with the `shimmer` class for a running status. Approval cards use `Item`.

`shimmer` is a Tailwind utility from `shadcn/tailwind.css`, which `app.css` already imports: `<span className="shimmer">Checking your orders</span>`. It sweeps a highlight across the text's own colour, so it works in light and dark mode, and it stops by itself under reduced motion.

## Look

These are the rules every chat follows. The example chat covers the reply; [support-chat.md](support-chat.md) and [page-control.md](page-control.md) add the cards.

- **The user's message is a bubble on the right; the reply is plain text on the left.** `Bubble variant="muted"` for the user, no bubble, card or border around the reply's text. No role labels ("You", "Assistant") and no avatars.
- **The moment the user sends, three dots appear where the reply will be.** The reply's first words replace them in place. There's no separate "Thinking…" line.
- **A plain answer shows only the answer.** Don't show reasoning, and don't leave a line about a lookup above the reply.
- **While a tool runs, the dots become one live status line:** a small spinner and a shimmering label in the user's words ("Checking your orders"), not the tool's name. It stays until the reply's text arrives and then disappears.
- **An action the user must approve gets a card; an agent that works for a while gets a small widget.** For example, page control shows an approval card, then "Working on the page…" with a Stop button while it runs. Once the action settles, the widget goes away, the dots show again, and the reply says what happened. While a card waits or an action runs or has no result yet, Send, Retry and New chat are blocked.
- **Hide text written before a tool call.** Models often write "Let me check…" before calling a tool, and the prompt can't reliably stop it. Show only the text after the reply's last tool call.
- **Send turns into Stop while a reply runs.** A stopped reply keeps its text and a muted "Stopped" note. Any other problem shows as one inline notice with its recovery button ([chat.md](chat.md#client)).
- **Respect reduced motion** (`motion-reduce:animate-none` on dots and spinners), label every icon button, make every target at least 44 by 44 px (`size-11` on icon buttons), and check light, dark and 390px width.
- **A chat inside an existing app, such as a help chat, opens as a docked panel on the right,** at least 420px wide on desktop and full screen on phones. The page beside it stays sharp and usable, because people read their data while they ask about it. Build it as a plain fixed `aside`, not `Sheet` or `Dialog`: those are modal, so they blur the page and block clicks on it. On desktop the page makes room while the panel is open (the layout's main area gets the panel's width as right padding), so nothing hides under it.
- **The button that opens the panel hides while it's open,** and the panel's header has the close button. A floating button left on screen covers the chat's Send and Stop.

## Install

Use pnpm only. From the template root:

```sh
# Every AI feature: the server's gateway module uses both.
pnpm add -w -E @openrouter/ai-sdk-provider@3.1.0
pnpm add -w -E ai@7.0.177 --save-catalog-name default
# A chat:
pnpm --filter @cw/app add -E ai@7.0.177 --save-catalog-name default
pnpm --filter @cw/app add -E @ai-sdk/react@4.0.181
# Any screen that shows model-written prose:
pnpm --filter @cw/app add -E streamdown@2.8.0
```

With Streamdown, import `"streamdown/styles.css"` in `apps/app/app/app.css` after the existing imports and add `@source "../node_modules/streamdown/dist";` so Tailwind sees its classes.

If a component named above is missing from `apps/app/app/components/ui/`, add it with the template's pinned shadcn: `cd apps/app && pnpm exec shadcn add <name>`, answering No to overwrites, then give its functions explicit return types until `pnpm run check` passes.

## Safe response: `AiResponse`

Copy [`ai-response.tsx`](../assets/examples/apps/app/app/components/ai-response.tsx) and [`ai-response-markdown.tsx`](../assets/examples/apps/app/app/components/ai-response-markdown.tsx) into `apps/app/app/components/` unchanged. Model-written prose renders only through `<AiResponse text={…} partial={…} isAnimating={…} />`, because model output can't be trusted with raw HTML. Short values, such as an extracted name, and the exact text of an action the user approves show as plain React text (`whitespace-pre-wrap wrap-anywhere`).

- HTML never renders as HTML, and images are blocked.
- `partial` while a reply is streaming, stopped or cut off: half-written Markdown is repaired and links stay plain text.
- `isAnimating` only on the reply that is still streaming.
- Streamdown starts loading when the AI screen loads, outside the app's first bundle; until it's ready, text shows as plain text.
- Don't add Streamdown's code, maths, diagram or CJK plugins unless the task asks for them.
