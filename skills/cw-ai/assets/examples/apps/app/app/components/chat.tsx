import { useChat } from "@ai-sdk/react";
import type { ChatMessage } from "@cw/api/trpc";
import { AI_NOT_AVAILABLE, AI_TOO_LONG } from "@cw/shared/ai-errors";
import {
  isStaticToolUIPart,
  isTextUIPart,
  isToolUIPart,
  lastAssistantMessageIsCompleteWithToolCalls,
  type FinishReason,
} from "ai";
import { Result } from "better-result";
import { ArrowUpIcon, SquareIcon } from "lucide-react";
import { useEffect, useRef, useState, type ReactElement } from "react";

import { AiResponse } from "~/components/ai-response";
import { PageActionCard, ReplyNotice, ReplyStatus } from "~/components/chat-reply";
import { Bubble, BubbleContent } from "~/components/ui/bubble";
import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "~/components/ui/empty";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "~/components/ui/input-group";
import { Message, MessageContent } from "~/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "~/components/ui/message-scroller";
import { APPEAR } from "~/lib/appear";
import { useHeldHeight } from "~/lib/held-height";
import { operatePage } from "~/lib/operate-page";

const STARTERS = ["Which todos are still open?", "Add a todo called Buy milk"];

type Part = ChatMessage["parts"][number];
type ToolPart = Extract<Part, { type: `tool-${string}` }>;
type Row = { id: string; user: ChatMessage } | { id: string; reply: ChatMessage | undefined };

/**
 * What each tool shows while it runs, in the user's words. The reply's text replaces it.
 * A tool with its own card, such as page control, has no entry: the dots cover it.
 */
const TOOL_STATUS: Partial<Record<ToolPart["type"], string>> = {
  "tool-listTodos": "Checking your todos",
};

/**
 * Where the reply's answer starts: after its last tool call or step. Text before it is a lead-in
 * ("I'll check your todos."), or a failed attempt's text when Retry continued the reply.
 */
function answerStart(message: ChatMessage): number {
  return message.parts.reduce(
    (start, part, index) => (isToolUIPart(part) || part.type === "step-start" ? index + 1 : start),
    0,
  );
}

/** The reply's answer: its text after the last tool call or step. */
function answerText(message: ChatMessage): string {
  return message.parts
    .slice(answerStart(message))
    .filter(isTextUIPart)
    .map((part) => part.text)
    .join("\n\n");
}

/** A tool call that waits for the user: an approval card, or an action the browser runs. */
function waitsForUser(part: Part): part is ToolPart {
  return (
    isToolUIPart(part) && (part.state === "approval-requested" || part.state === "input-available")
  );
}

/** True once the latest step's page actions are settled, so the chat continues by itself. */
function pageActionSettled({ messages }: { messages: ChatMessage[] }): boolean {
  const parts = messages.at(-1)?.parts ?? [];
  const stepStart = parts.reduce(
    (start, part, index) => (part.type === "step-start" ? index + 1 : start),
    0,
  );
  return (
    parts.slice(stepStart).some((part) => part.type === "tool-operatePage") &&
    lastAssistantMessageIsCompleteWithToolCalls({ messages })
  );
}

/** A reply is complete when it hands over to the user or ends with an answer; anything else was cut off. */
function isComplete(message: ChatMessage, finishReason: FinishReason | undefined): boolean {
  return message.parts.some(waitsForUser)
    ? finishReason === "stop" || finishReason === "tool-calls"
    : finishReason === "stop" && answerText(message).trim() !== "";
}

/** The status of the reply's latest tool. It stays until the text arrives, so quick tools don't flicker. */
function latestToolStatus(message: ChatMessage | undefined): string | undefined {
  const tool = message?.parts.filter(isStaticToolUIPart).at(-1);
  return tool && TOOL_STATUS[tool.type];
}

/** A temporary conversation with streaming replies, page control and no saved history. */
export default function Chat({
  onRunningChange,
}: {
  onRunningChange?: (run: { stop: () => void } | undefined) => void;
}): ReactElement {
  const [draft, setDraft] = useState("");
  const [unfinished, setUnfinished] = useState<ReadonlyMap<string, "stopped" | "partial">>(
    () => new Map(),
  );
  const [notice, setNotice] = useState<"length" | "interrupted">();
  const [running, setRunning] = useState<{ id: string; controller: AbortController }>();
  const stopRequested = useRef(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  const decided = useRef(new Set<string>());
  const continued = useRef(new Set<string>());
  const {
    messages,
    setMessages,
    sendMessage,
    regenerate,
    stop,
    status,
    error,
    clearError,
    addToolOutput,
  } = useChat<ChatMessage>({
    throttle: 40,
    sendAutomaticallyWhen: ({ messages: current }) => {
      const last = current.at(-1);
      if (!last || !pageActionSettled({ messages: current })) return false;
      // Continue each settled step once: a continuation that fails before it starts a new step
      // leaves the same step settled, and the SDK would send it again in a loop.
      const step = `${last.id}:${last.parts.length}`;
      if (continued.current.has(step)) return false;
      continued.current.add(step);
      return true;
    },
    onFinish: ({ message, messages: current, isAbort, isError, finishReason }): void => {
      const stoppedByUser = stopRequested.current && isAbort;
      stopRequested.current = false;
      if (!isAbort && !isError && isComplete(message, finishReason)) {
        // A Retry that continues a reply keeps its ID, so a complete answer clears the cut-off mark.
        setUnfinished((previous) => {
          const next = new Map(previous);
          next.delete(message.id);
          return next;
        });
        return;
      }
      setUnfinished((previous) =>
        new Map(previous).set(message.id, stoppedByUser ? "stopped" : "partial"),
      );
      if (stoppedByUser && current.at(-1)?.id !== message.id) {
        setMessages([...current, message]);
      } else if (!stoppedByUser && !isError) {
        setNotice(finishReason === "length" ? "length" : "interrupted");
      }
    },
  });
  const pending = status === "submitted" || status === "streaming";
  const lastMessage = messages.at(-1);
  const lastAssistant = lastMessage?.role === "assistant" ? lastMessage : undefined;
  const tooLong = error?.message === AI_TOO_LONG;
  const unavailable = error?.message === AI_NOT_AVAILABLE;
  // Until the reply's answer arrives, its place shows a running tool's status or three dots.
  const waiting = pending && (!lastAssistant || answerText(lastAssistant).trim() === "");
  const toolStatus = waiting ? latestToolStatus(lastAssistant) : undefined;
  // Only the first unsettled call in a complete reply gets a card; the rest wait their turn, so two runs never overlap.
  const pendingPart =
    status === "ready" && lastAssistant && !unfinished.has(lastAssistant.id)
      ? lastAssistant.parts.find(waitsForUser)
      : undefined;
  const pageCall =
    pendingPart?.type === "tool-operatePage" && pendingPart.state === "input-available"
      ? pendingPart
      : undefined;
  // The SDK can't send past a call without a result, so Send, Retry and New chat wait for it.
  const blocked = pendingPart !== undefined || running !== undefined;
  const showNotice = (error !== undefined || notice !== undefined) && !pending;
  const active = pending || blocked;
  const heldReply = useHeldHeight(active);
  // One row per message. A reply's row takes its key from the person's message before it and appears
  // with the dots, so it stays in place from the first dot to the last word.
  const rows: Row[] = messages.map((message, index) => {
    const previous = messages[index - 1];
    return message.role === "user"
      ? { id: message.id, user: message }
      : { id: previous?.role === "user" ? `${previous.id}-reply` : message.id, reply: message };
  });
  if (lastMessage?.role === "user" && (pending || showNotice)) {
    rows.push({ id: `${lastMessage.id}-reply`, reply: undefined });
  }

  useEffect(() => {
    onRunningChange?.(running && { stop: (): void => running.controller.abort() });
  }, [running, onRunningChange]);

  // A settled card takes its focused button with it: focus returns to the composer, unless it's elsewhere.
  const cardId = pendingPart?.toolCallId;
  useEffect((): (() => void) | undefined => {
    const input = composer.current;
    if (!cardId || !input) return;
    return () => {
      if (document.activeElement === document.body) input.focus();
    };
  }, [cardId]);

  /** Maps a rejected SDK action to the same safe recovery notice as an interrupted reply. */
  function runChatAction(action: () => Promise<void>): Promise<Result<void, "interrupted">> {
    return Result.tryPromise({
      try: action,
      catch: () => {
        setNotice("interrupted");
        return "interrupted" as const;
      },
    });
  }

  /** Settles a page call once: Cancel at once, Approve when the run ends. The run holds until recording its result returns. */
  function decide(toolCallId: string, instruction: string, approved: boolean): void {
    if (decided.current.has(toolCallId)) return;
    decided.current.add(toolCallId);
    const controller = new AbortController();
    if (approved) setRunning({ id: toolCallId, controller });
    const result = approved
      ? operatePage(instruction, controller.signal)
      : Promise.resolve({ success: false, message: "The user cancelled it." });
    void result.then(async (output) => {
      await runChatAction(async () => {
        await addToolOutput({ tool: "operatePage", toolCallId, output });
      });
      setRunning(undefined);
    });
  }

  /** Sends a message unless a reply is running or an action waits; returns whether it was sent. */
  function send(text: string): boolean {
    const content = text.trim();
    if (!content || pending || blocked) return false;
    setNotice(undefined);
    stopRequested.current = false;
    void runChatAction(() => sendMessage({ text: content }));
    return true;
  }

  function stopReply(): void {
    stopRequested.current = true;
    void runChatAction(stop);
  }

  /** Starts over when the history no longer fits the model. */
  function newChat(): void {
    if (blocked) return;
    clearError();
    setNotice(undefined);
    setUnfinished(new Map());
    setMessages([]);
  }

  /**
   * Retries the last turn. A reply that already recorded a tool result continues from it with
   * sendMessage(); regenerate() would drop the whole reply, so the model would propose the action again.
   */
  function retry(): void {
    if (!lastMessage || pending || blocked) return;
    setNotice(undefined);
    stopRequested.current = false;
    const continues = lastAssistant?.parts.some(
      (part) => isToolUIPart(part) && part.state === "output-available",
    );
    void runChatAction(() => (continues ? sendMessage() : regenerate()));
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {messages.length === 0 ? (
        <Empty className="flex-1">
          <EmptyHeader>
            <EmptyTitle>Ask a question</EmptyTitle>
            <EmptyDescription>
              Ask about your todos. This conversation isn’t saved.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent className="flex-row flex-wrap justify-center">
            {STARTERS.map((starter) => (
              <Button
                key={starter}
                variant="outline"
                className="min-h-11 rounded-full"
                onClick={() => {
                  send(starter);
                  composer.current?.focus();
                }}
              >
                {starter}
              </Button>
            ))}
          </EmptyContent>
        </Empty>
      ) : (
        <MessageScrollerProvider autoScroll>
          <MessageScroller className="flex-1">
            <MessageScrollerViewport>
              <MessageScrollerContent className="px-4 pt-6 pb-2">
                {rows.map((row, position) => {
                  if ("user" in row) {
                    return (
                      <MessageScrollerItem key={row.id} messageId={row.id}>
                        <Message align="end">
                          <MessageContent>
                            <Bubble variant="muted" className={APPEAR}>
                              <BubbleContent className="whitespace-pre-wrap">
                                {answerText(row.user)}
                              </BubbleContent>
                            </Bubble>
                          </MessageContent>
                        </Message>
                      </MessageScrollerItem>
                    );
                  }
                  const { reply } = row;
                  const current = position === rows.length - 1;
                  const start = reply ? answerStart(reply) : 0;
                  const shown = (reply?.parts ?? []).flatMap((part, index) =>
                    isTextUIPart(part) && part.text.trim() !== ""
                      ? [{ index, text: part.text }]
                      : [],
                  );
                  const lastText = shown.at(-1)?.index;
                  const texts = shown
                    .map((text) => ({ ...text, gone: text.index < start && text.index !== lastText }))
                    .filter(({ gone }) => current || !gone);
                  const streaming = current && status === "streaming";
                  const cut = streaming || (reply !== undefined && unfinished.has(reply.id));
                  const wasStopped = reply !== undefined && unfinished.get(reply.id) === "stopped";
                  const card = current ? pageCall : undefined;
                  // A past reply with nothing to show takes no space; the current one stays for the whole turn.
                  if (
                    texts.length === 0 &&
                    !card &&
                    !wasStopped &&
                    !(current && (active || showNotice))
                  ) {
                    return null;
                  }
                  return (
                    <MessageScrollerItem key={row.id} messageId={row.id}>
                      <Message align="start">
                        {/* One column: text, then the card or the waiting state, so each takes the place of the one before. */}
                        <MessageContent
                          ref={current ? heldReply : undefined}
                          className="transition-[min-height] duration-300 motion-reduce:transition-none"
                        >
                          {texts.map(({ index, text, gone }) => {
                            const leadIn = index < start;
                            return (
                              <div
                                key={index}
                                inert={gone}
                                className={`grid transition-[grid-template-rows,margin,opacity,translate] duration-300 motion-reduce:transition-none ${gone ? "-mb-2.5 -translate-y-2 grid-rows-[0fr] opacity-0" : "grid-rows-[1fr]"}`}
                              >
                                <div
                                  className={`min-h-0 overflow-hidden ${APPEAR} transition-colors duration-300 ${leadIn ? "text-muted-foreground" : ""}`}
                                >
                                  <AiResponse
                                    text={text}
                                    partial={cut && index === lastText}
                                    isAnimating={streaming && index === lastText}
                                  />
                                </div>
                              </div>
                            );
                          })}
                          {card && (
                            <PageActionCard
                              key={card.toolCallId}
                              instruction={card.input.instruction}
                              running={running?.id === card.toolCallId}
                              onDecide={(approved) =>
                                decide(card.toolCallId, card.input.instruction, approved)
                              }
                              onStop={() => running?.controller.abort()}
                            />
                          )}
                          {current && waiting && <ReplyStatus label={toolStatus} />}
                          {wasStopped && <p className="text-xs text-muted-foreground">Stopped</p>}
                          {current && showNotice && (
                            <ReplyNotice
                              message={
                                tooLong || unavailable
                                  ? error.message
                                  : notice === "length"
                                    ? "The reply ran out of room before it could finish. Try asking for a shorter answer."
                                    : notice === "interrupted"
                                      ? "The reply was interrupted."
                                      : "Could not get a reply. Please try again."
                              }
                              recovery={
                                unavailable
                                  ? undefined
                                  : tooLong
                                    ? { label: "New chat", run: newChat, disabled: blocked }
                                    : { label: "Retry", run: retry, disabled: blocked }
                              }
                            />
                          )}
                        </MessageContent>
                      </Message>
                    </MessageScrollerItem>
                  );
                })}
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton className="size-11" />
          </MessageScroller>
        </MessageScrollerProvider>
      )}
      {/* A small gap above the composer keeps the newest message close to it. */}
      <div className="shrink-0 px-4 pb-4">
        <div className="sr-only" aria-live="polite">
          {pending
            ? (toolStatus ?? "Writing a reply…")
            : running
              ? "Working on the page…"
              : lastAssistant && unfinished.get(lastAssistant.id) === "stopped"
                ? "Reply stopped"
                : ""}
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (send(draft)) setDraft("");
          }}
        >
          <InputGroup>
            <InputGroupTextarea
              ref={composer}
              aria-label="Message"
              placeholder="Write a message…"
              className="max-h-40 min-h-0 p-3"
              value={draft}
              onChange={(event) => setDraft(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
            />
            <InputGroupAddon align="block-end">
              {/* A disabled control dims the whole InputGroup, so Send stays focusable and dims only itself. */}
              <InputGroupButton
                type={pending ? "button" : "submit"}
                size="icon-sm"
                variant={pending ? "outline" : "default"}
                aria-label={pending ? "Stop the reply" : "Send message"}
                className="ml-auto size-11 data-disabled:opacity-50"
                disabled={!pending && (blocked || !draft.trim())}
                focusableWhenDisabled
                onClick={pending ? stopReply : undefined}
              >
                {pending ? <SquareIcon /> : <ArrowUpIcon />}
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
        </form>
      </div>
    </div>
  );
}
