# UI and UX of AI features

These rules apply to every AI feature: chat, the help panel, page control, one-off tasks and images. Read this file before building any AI screen. Each rule names the example code that satisfies it in an `Example:` line; the examples are in [`assets/examples/`](../assets/examples/). The service side lives in [chat.md](chat.md), [support-chat.md](support-chat.md), [page-control.md](page-control.md) and [tasks.md](tasks.md), which link here for the look and behaviour.

## Core rules

1. **Show a waiting state at once, where the result will appear.** Waiting in silence reads as broken, and a result that arrives in a new place makes the page jump.
   - A chat reply: three dots.
   - A lookup: a status line.
   - An approval: a card.
   - An agent run: the card in its running state, with Stop.
   - A one-off task: the button's pending state, plus the result area held at its size.
   - An image (about 10 s): a placeholder at the image's size.

   Example: [`chat-reply.tsx` L84–L107](../assets/examples/apps/app/app/components/chat-reply.tsx#L84-L107), [`chat-reply.tsx` L33–L82](../assets/examples/apps/app/app/components/chat-reply.tsx#L33-L82), [`ai-tasks.tsx` L22–L45](../assets/examples/apps/app/app/routes/ai-tasks.tsx#L22-L45), [`ai-tasks.tsx` L157](../assets/examples/apps/app/app/routes/ai-tasks.tsx#L157), [`ai-tasks.tsx` L266–L273](../assets/examples/apps/app/app/routes/ai-tasks.tsx#L266-L273), [`ai-tasks.tsx` L305–L314](../assets/examples/apps/app/app/routes/ai-tasks.tsx#L305-L314)

2. **Nothing shown is taken back.** Text that flashes and vanishes reads as a glitch. Text stays once shown, except a lead-in line, which collapses once the answer arrives ([Messages and replies](#messages-and-replies)). A waiting element leaves only when the thing it stood for takes its place.

   Example: [`chat.tsx` L59–L68](../assets/examples/apps/app/app/components/chat.tsx#L59-L68), [`chat.tsx` L341–L344](../assets/examples/apps/app/app/components/chat.tsx#L341-L344), [`chat.tsx` L366–L385](../assets/examples/apps/app/app/components/chat.tsx#L366-L385)

3. **No layout shift.** Anything already on screen holds its position while the reply, a card or a result changes. The one movement is inside the current reply: its answer slides up as the lead-in collapses, while the reply's held height keeps the chat above still. Use one of two techniques:
   - **Reserve the space.** Give what will appear its size up front (a placeholder of the result's size, a fixed height), then fade the content in.
   - **Replace in place.** The waiting element holds the exact spot. When it finishes, the next element appears in that same spot, starting at the same top and growing only downward. The dots give way to the answer, a status line gives way to the answer, and a card gives way to the dots this way.

   Plus these:
   - One element's states keep one size. The approval card and its running state have the same height: the title line becomes the status line, and the buttons row becomes a single Stop of the same height.
   - A reply never shrinks mid-turn. When a card gives way to the dots, the reply keeps the card's height, so nothing above it moves. When the turn ends, the reply eases back to its content's height over 300 ms.
   - Never insert anything above what the person is reading.
   - The only movement is new content growing downward at the end, plus that one ease at the end of a turn. While the person is at the end of a chat, it scrolls to keep the newest words in view; once they scroll up to read, nothing moves.

   Example: [`chat-reply.tsx` L33–L82](../assets/examples/apps/app/app/components/chat-reply.tsx#L33-L82), [`held-height.ts` L3–L35](../assets/examples/apps/app/app/lib/held-height.ts#L3-L35), [`chat.tsx` L192–L193](../assets/examples/apps/app/app/components/chat.tsx#L192-L193), [`chat.tsx` L363–L364](../assets/examples/apps/app/app/components/chat.tsx#L363-L364), [`ai-tasks.tsx` L60–L99](../assets/examples/apps/app/app/routes/ai-tasks.tsx#L60-L99), [`ai-tasks.tsx` L135–L136](../assets/examples/apps/app/app/routes/ai-tasks.tsx#L135-L136), [`ai-tasks.tsx` L254–L256](../assets/examples/apps/app/app/routes/ai-tasks.tsx#L254-L256)

4. **Gentle motion.** Elements that appear fade in over about 200 ms (the shared `APPEAR` class: `animate-in fade-in animation-duration-200`). Nothing jumps or slides across. `motion-reduce:animate-none` removes the motion for people who ask for less of it.

   Example: [`appear.ts` L1–L2](../assets/examples/apps/app/app/lib/appear.ts#L1-L2)

5. **Words say what people can ask, do or expect, never what powers it.** See [Empty state and copy](#messages-and-replies).

6. **Accessible and checked.** A polite live region announces progress, every icon button has a label, every target is at least 44 by 44 px (`size-11` on icon buttons), and reduced motion, light and dark mode and 390 px width are all checked ([Check the UI](#check-the-ui)).

   Example: [`chat.tsx` L432–L440](../assets/examples/apps/app/app/components/chat.tsx#L432-L440)

## Setup

Do this once per app, before building any AI screen (chat, summaries, drafts, images). Then follow [chat.md](chat.md) or [tasks.md](tasks.md).

### Components

The template already ships shadcn's chat components, built on Base UI like the rest of its UI. Use them; don't install another chat kit or hand-roll what they cover. The [example chat](../assets/examples/apps/app/app/components/chat.tsx) composes them: `MessageScroller*` for the list, `Message` and `Bubble` for messages, `InputGroup*` for the composer, `Empty` for starters, and `Spinner` with the `shimmer` class for a running status. Approval cards use `Item`.

`shimmer` is a Tailwind utility from `shadcn/tailwind.css`, which `app.css` already imports: `<span className="shimmer">Checking your orders</span>`. It sweeps a highlight across the text's own colour, so it works in light and dark mode, and it stops by itself under reduced motion.

### Install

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

## Chat

Every chat surface renders the one example chat component and keeps the behaviours below. The chat fills a height-bounded flex column. [support-chat.md](support-chat.md) and [page-control.md](page-control.md) extend it with cards and continuing after an action.

### Messages and replies

- **The user's message is a bubble on the right; the reply is plain text on the left.** `Bubble variant="muted"` for the user, no bubble, card or border around the reply's text. No role labels ("You", "Assistant") and no avatars.

  Example: [`chat.tsx` L318–L330](../assets/examples/apps/app/app/components/chat.tsx#L318-L330)

- **While the person is at the end, the chat follows the newest message, which sits a small gap above the composer.**
  - `MessageScrollerProvider autoScroll` keeps the end in view as the reply grows. Once the person scrolls up to read, it stops following and their place holds.
  - Once the chat is long enough to scroll, it ends 8 px above the composer: `pb-2` on the list, and no top padding on the composer's row. The newest words sit next to where the person types, and the history above stays in view.
  - Don't put `scrollAnchor` on the person's message. It pins each new message to the top with an empty spacer below, which leaves most of the screen empty. It also moves the whole transcript whenever the reply's height changes.

  Example: [`chat.tsx` L313](../assets/examples/apps/app/app/components/chat.tsx#L313), [`chat.tsx` L316](../assets/examples/apps/app/app/components/chat.tsx#L316), [`chat.tsx` L430–L431](../assets/examples/apps/app/app/components/chat.tsx#L430-L431)

- **Each message is one row, and a reply's row is keyed by the person's message before it.** It appears with the dots and stays in place from the first dot to the last word: the waiting state, the card, the answer and any notice all render in it. A past reply with nothing to show takes no space.

  Example: [`chat.tsx` L194–L204](../assets/examples/apps/app/app/components/chat.tsx#L194-L204), [`chat.tsx` L349–L357](../assets/examples/apps/app/app/components/chat.tsx#L349-L357)

- **The moment the user sends, three dots appear where the reply will be.** They rise and brighten in a wave. The reply's first words replace them in place. There's no separate "Thinking…" line. The server releases the text word by word ([chat.md](chat.md)), so the answer grows instead of appearing all at once.

  Example: [`chat-reply.tsx` L84–L107](../assets/examples/apps/app/app/components/chat-reply.tsx#L84-L107)

- **A plain answer shows only the answer.** Don't show reasoning.

- **Lead-in text stays until the answer arrives.** Models often write a lead-in line ("I'll check your todos.") before a lookup or action, and the prompt can't reliably stop it. Hiding it when the tool call arrives makes it flash and vanish, so it stays while the tools run: the text before the tool call turns muted (`text-muted-foreground`, colour transition of about 300 ms), with the status line, card or dots below it. When the answer's first words arrive, the lead-in slides up and collapses (about 300 ms; it just goes under reduced motion), leaving only the answer in full colour. Only the latest text stays: a lead-in collapses once later text arrives, and collapsed text never comes back. Past replies show only that text. A reply stopped before its answer keeps its lead-in. Action cards never collapse.

  Example: [`chat.tsx` L59–L68](../assets/examples/apps/app/app/components/chat.tsx#L59-L68), [`chat.tsx` L341–L344](../assets/examples/apps/app/app/components/chat.tsx#L341-L344), [`chat.tsx` L366–L385](../assets/examples/apps/app/app/components/chat.tsx#L366-L385)

- **While a tool runs, the dots become one live status line:** a small spinner and a shimmering label in the user's words ("Checking your orders"), not the tool's name. The answer's first words replace it in place.

  Example: [`chat-reply.tsx` L84–L107](../assets/examples/apps/app/app/components/chat-reply.tsx#L84-L107), [`chat.tsx` L51–L57](../assets/examples/apps/app/app/components/chat.tsx#L51-L57), [`chat.tsx` L179](../assets/examples/apps/app/app/components/chat.tsx#L179)

- **Send turns into Stop while a reply runs.** A stopped reply keeps its text and a muted "Stopped" note.

  Example: [`chat.tsx` L258–L261](../assets/examples/apps/app/app/components/chat.tsx#L258-L261), [`chat.tsx` L398](../assets/examples/apps/app/app/components/chat.tsx#L398)

- **Any other problem shows as one inline notice with its recovery button.**
  - **The reply was interrupted**, with Retry: the reply ended without an answer, such as the step limit reached after a tool call.
  - **Could not get a reply**, with Retry: the request failed, such as a dropped connection or a gateway error.
  - A length notice covers a reply that ran out of output tokens.
  - **New chat** replaces Retry when the conversation no longer fits the model, and there's no Retry when AI isn't available to the organization.

  Example: [`chat.tsx` L399–L418](../assets/examples/apps/app/app/components/chat.tsx#L399-L418), [`chat-reply.tsx` L109–L136](../assets/examples/apps/app/app/components/chat-reply.tsx#L109-L136), [`chat.tsx` L272–L284](../assets/examples/apps/app/app/components/chat.tsx#L272-L284), [`chat.tsx` L263–L270](../assets/examples/apps/app/app/components/chat.tsx#L263-L270)

- **A cut-off reply keeps rendering as `partial`,** so its half-written links never become clickable ([Safe response](#safe-response-airesponse)).

- **The composer starts one line tall:** `min-h-0` on the textarea removes the template's minimum height; its `field-sizing-content` grows it with the text, up to `max-h-40`. Enter sends, Shift+Enter adds a line, and typing with an input method never sends.

  Example: [`chat.tsx` L448–L461](../assets/examples/apps/app/app/components/chat.tsx#L448-L461), [`chat.tsx` L468–L472](../assets/examples/apps/app/app/components/chat.tsx#L468-L472)

- **Starter questions send on tap and leave the composer's text alone.**

  Example: [`chat.tsx` L297–L309](../assets/examples/apps/app/app/components/chat.tsx#L297-L309)

- **A polite live region announces progress to screen readers.**

  Example: [`chat.tsx` L432–L440](../assets/examples/apps/app/app/components/chat.tsx#L432-L440)

- **One session's history stays fast:** the example keeps it in memory, and `MessageScrollerItem` skips layout and paint for messages that are off screen (`content-visibility: auto`). A saved history that keeps growing loads older messages on demand instead ([chat.md](chat.md#long-or-saved-histories)).

- **Empty state and copy never name what powers the chat.** The empty state, starters, replies, cards, statuses and errors say what people can ask, do or expect ("Ask about your todos"), never where answers come from: no Help document, Domain Document, tools or model. The prompt side of this rule is in [chat.md](chat.md#server).

  Example: [`chat.tsx` L289–L295](../assets/examples/apps/app/app/components/chat.tsx#L289-L295)

### Cards and running actions

An action the user must approve gets a card. An agent that works for a while shows the same card in its running state. Page control shows an approval card, then the card running "Working on the page…" with Stop; [support-chat.md](support-chat.md#approval-in-the-page) shows the request card.

- **The card is an outlined `Item`.** Put the exact text the person approves in a `<p className="whitespace-pre-wrap wrap-anywhere text-sm">` inside `ItemContent`, never in `ItemDescription`, which cuts it to two lines: the person must see everything they confirm. Put the buttons on their own row below the text, in `<ItemFooter className="justify-end">` with Cancel first and the confirm button last, never in `ItemActions`, which sits beside the text and squeezes it into a narrow column.

  Example: [`chat-reply.tsx` L9–L31](../assets/examples/apps/app/app/components/chat-reply.tsx#L9-L31)

- **The card renders inside the reply,** after the reply's text, in the same message row. The lead-in text, the card, the dots and the answer flow in one column with one spacing.

  Example: [`chat.tsx` L361–L397](../assets/examples/apps/app/app/components/chat.tsx#L361-L397)

- **The card shows only once the reply has finished complete,** not stopped or cut off ([page-control.md](page-control.md#key-points) says how the chat knows).

- **Only the first unsettled call in the latest reply gets buttons.** The rest wait their turn.

- **While it runs, the card keeps its frame and its height.** The title line becomes the status line (a `Spinner` and a shimmering "Working on the page…"), and the buttons row becomes a single Stop button of the same height, which aborts the run. The card doesn't change size when it changes state. Approve leaves with the buttons, so Stop takes focus: keyboard users keep their place.

  Example: [`chat-reply.tsx` L33–L82](../assets/examples/apps/app/app/components/chat-reply.tsx#L33-L82)

- **When a card or run settles, it goes away and the dots (or the answer) appear in its place** (replace in place, [core rule 3](#core-rules)). The reply keeps the card's height until the turn ends, so the dots and the answer fill the card's space instead of the chat jumping. The dots show until the reply says what happened. An approval tool gets no `TOOL_STATUS` entry: the card covers it, then the dots.

  Example: [`chat.tsx` L177–L179](../assets/examples/apps/app/app/components/chat.tsx#L177-L179), [`chat.tsx` L192–L193](../assets/examples/apps/app/app/components/chat.tsx#L192-L193), [`chat.tsx` L397](../assets/examples/apps/app/app/components/chat.tsx#L397)

- **Send, Retry and New chat are disabled while a card waits or a run is active,** and until an approved action has its result.

  Example: [`chat.tsx` L189–L190](../assets/examples/apps/app/app/components/chat.tsx#L189-L190), [`chat.tsx` L470](../assets/examples/apps/app/app/components/chat.tsx#L470)

- **The support request card** has its own labels and one extra line under a stopped reply: see [support-chat.md](support-chat.md#approval-in-the-page). It uses the same frame as the page-control card.

### The docked panel

A chat inside an existing app, such as a help chat, opens as a docked panel on the right, at least 420 px wide on desktop and full screen on phones. The page beside it stays sharp and usable, because people read their data while they ask about it.

- **Build it as a plain fixed `aside`, not `Sheet` or `Dialog`:** those are modal, so they blur the page and block clicks on it. Give it `aria-label="Help chat"`.

  Example: [`chat-panel.tsx` L58–L80](../assets/examples/apps/app/app/components/chat-panel.tsx#L58-L80)

- **On desktop the page makes room while the panel is open.** The layout's main area gets the panel's width plus the usual gutter as right padding (`lg:pr-[calc(420px+1.5rem)]`), so nothing hides under it.

- **The button that opens the panel hides while it's open,** and the panel's header has the close button. A floating button left on screen covers the chat's Send and Stop. Focus moves to Close when the panel opens and back to the Help button when it closes.

  Example: [`chat-panel.tsx` L30–L33](../assets/examples/apps/app/app/components/chat-panel.tsx#L30-L33), [`chat-panel.tsx` L45–L54](../assets/examples/apps/app/app/components/chat-panel.tsx#L45-L54), [`chat-panel.tsx` L66–L75](../assets/examples/apps/app/app/components/chat-panel.tsx#L66-L75)

- **During an agent run the panel stays above PageAgent's mask,** with `z-[2147483647]`, or its Stop button sits under the mask ([page-control.md](page-control.md#key-points) has the mask's z-index). Mark the panel's root `data-page-agent-ignore="true"` ([why](page-control.md#key-points)).

  Example: [`chat-panel.tsx` L56–L61](../assets/examples/apps/app/app/components/chat-panel.tsx#L56-L61)

- **Close is disabled during a run:** closing hides Stop, and the Help button sits under the mask.

  Example: [`chat-panel.tsx` L66–L75](../assets/examples/apps/app/app/components/chat-panel.tsx#L66-L75)

- **On phones the panel fills the screen and hides the page the agent is changing,** so during a run hide it below `lg` and show a small bar at the bottom with the status and Stop instead: `fixed inset-x-0 bottom-0`, the same z-index and `data-page-agent-ignore`, a `Spinner` with `motion-reduce:animate-none`, the shimmering "Working on the page…" and an outline Stop button with `min-h-11`. On wider screens the docked panel stays, with its running card and Stop. The bar's status is an `output`, so screen readers hear it, and its Stop takes focus, because the focused card just hid with the panel.

  Example: [`chat-panel.tsx` L35–L41](../assets/examples/apps/app/app/components/chat-panel.tsx#L35-L41), [`chat-panel.tsx` L82–L97](../assets/examples/apps/app/app/components/chat-panel.tsx#L82-L97)

## One-off tasks

A summary, draft, extraction, decision or image is one request with one result ([tasks.md](tasks.md)).

- **The button that starts a task shows its pending state at once:** "Working…" with a `Spinner` and the shimmer takes the label's place in the same grid cell, so the button keeps its width and its name, and the other buttons in its form are disabled until it finishes.

  Example: [`ai-tasks.tsx` L22–L45](../assets/examples/apps/app/app/routes/ai-tasks.tsx#L22-L45), [`ai-tasks.tsx` L157](../assets/examples/apps/app/app/routes/ai-tasks.tsx#L157)

- **Each task has its own result frame, with a heading.** Within a section, frames appear in the order first used, so a new frame only ever appears below the others. The first run shows a placeholder of the result's shape; after that the frame keeps the last result, dimmed while the next run works, until the new result replaces it. A failure takes the content's place and keeps at least the frame's size. A blank result is a failure, rejected on the server. Nothing below a frame jumps ([core rule 3](#core-rules)).

  Example: [`ai-tasks.tsx` L60–L99](../assets/examples/apps/app/app/routes/ai-tasks.tsx#L60-L99), [`ai-tasks.tsx` L135–L136](../assets/examples/apps/app/app/routes/ai-tasks.tsx#L135-L136), [`ai-tasks.tsx` L254–L256](../assets/examples/apps/app/app/routes/ai-tasks.tsx#L254-L256)

- **Placeholders hold still under reduced motion:** add `motion-reduce:animate-none` to `Skeleton`, which pulses.

  Example: [`ai-tasks.tsx` L47–L50](../assets/examples/apps/app/app/routes/ai-tasks.tsx#L47-L50)

- **An image (about 10 s) shows a square placeholder at the image's size,** and the image replaces it in place once it's decoded, so the frame never shows a blank or broken image.

  Example: [`ai-tasks.tsx` L266–L273](../assets/examples/apps/app/app/routes/ai-tasks.tsx#L266-L273), [`ai-tasks.tsx` L305–L314](../assets/examples/apps/app/app/routes/ai-tasks.tsx#L305-L314)

- **Errors are friendly text in a `role="alert"` element,** never provider messages ("Something went wrong. Please try again.").

  Example: [`ai-tasks.tsx` L87–L95](../assets/examples/apps/app/app/routes/ai-tasks.tsx#L87-L95)

- **Short values, such as an extracted name, show as plain React text** (`whitespace-pre-wrap wrap-anywhere`).

  Example: [`ai-tasks.tsx` L107–L110](../assets/examples/apps/app/app/routes/ai-tasks.tsx#L107-L110)

- **Structured fields and decisions use semantic HTML:** `output` for the result, `dl`, `dt` and `dd` for labelled fields.

  Example: [`ai-tasks.tsx` L175–L178](../assets/examples/apps/app/app/routes/ai-tasks.tsx#L175-L178), [`ai-tasks.tsx` L105–L128](../assets/examples/apps/app/app/routes/ai-tasks.tsx#L105-L128)

## Safe response: `AiResponse`

Copy [`ai-response.tsx`](../assets/examples/apps/app/app/components/ai-response.tsx) and [`ai-response-markdown.tsx`](../assets/examples/apps/app/app/components/ai-response-markdown.tsx) into `apps/app/app/components/` unchanged. Model-written prose renders only through `<AiResponse text={…} partial={…} isAnimating={…} />`, because model output can't be trusted with raw HTML. Short values, such as an extracted name, and the exact text of an action the user approves show as plain React text (`whitespace-pre-wrap wrap-anywhere`).

- HTML never renders as HTML, and images are blocked.
- `partial` while a reply is streaming, stopped or cut off: half-written Markdown is repaired and links stay plain text.
- `isAnimating` only on the reply that is still streaming.
- Streamdown starts loading when the AI screen loads, outside the app's first bundle; until it's ready, text shows as plain text.
- Don't add Streamdown's code, maths, diagram or CJK plugins unless the task asks for them.

## Check the UI

Record the real app and step through the frames at each send, lookup, card, approval, run end and the reply's end.

- Nothing appears and then vanishes.
- Nothing already on screen moves. The only movement is new content growing downward at the end, and the reply easing back to its content's height when the turn ends.
- At the end of a long chat, new text stays in view. Scrolled up, the reading position holds while a reply streams.
- In a window short enough to scroll, the newest message ends just above the composer after every turn. The chat shows no empty band below it.
- Cards keep their size when they change state.
- A stopped reply keeps its text and shows "Stopped". Cancel on a card and Stop during a run each end in the dots, then a reply that says what happened.
- No reply, starter or empty state names a source (the Help document, tools or the model).

Then check light mode, dark mode, 390 px width and reduced motion. At 390 px, run an agent action and check the phone bar and its Stop.
