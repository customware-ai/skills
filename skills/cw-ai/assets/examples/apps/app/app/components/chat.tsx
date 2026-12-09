import { useChat } from "@ai-sdk/react";
import type { ChatMessage } from "@cw/api/trpc";
import { AI_NOT_AVAILABLE, AI_TOO_LONG } from "@cw/shared/ai-errors";
import { isStaticToolUIPart, isTextUIPart, isToolUIPart, type FinishReason } from "ai";
import { Result } from "better-result";
import { ArrowUpIcon, SquareIcon } from "lucide-react";
import { useRef, useState, type ReactElement } from "react";

import { AiResponse } from "~/components/ai-response";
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
import { Spinner } from "~/components/ui/spinner";

const STARTERS = ["Which todos are still open?", "What should I do first today?"];

type ToolPart = Extract<ChatMessage["parts"][number], { type: `tool-${string}` }>;

/**
 * What each tool shows while it runs, in the user's words. The reply's text replaces it.
 * A tool with its own card, such as a support request or page control, has no entry: dots cover it.
 */
const TOOL_STATUS: Partial<Record<ToolPart["type"], string>> = {
  "tool-listTodos": "Checking your todos",
};

/**
 * The reply's answer: text after its last tool call or step. Text before a tool call is "checking…"
 * filler, and a Retry that continues a reply starts a new step, so a failed attempt's text drops out.
 */
function answerText(message: ChatMessage): string {
  const answerStart = message.parts.reduce(
    (start, part, index) => (isToolUIPart(part) || part.type === "step-start" ? index + 1 : start),
    0,
  );
  return message.parts
    .slice(answerStart)
    .filter(isTextUIPart)
    .map((part) => part.text)
    .join("\n\n");
}

/** A tool call that waits for the user: an approval card, or an action the browser runs. */
function waitsForUser(part: ChatMessage["parts"][number]): boolean {
  return (
    isToolUIPart(part) && (part.state === "approval-requested" || part.state === "input-available")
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

/** Three dots where the reply will appear, until something arrives. */
function TypingDots(): ReactElement {
  return (
    <div className="flex h-5 items-center gap-1" aria-hidden="true">
      {["0ms", "150ms", "300ms"].map((delay) => (
        <span
          key={delay}
          className="size-1.5 animate-bounce rounded-full bg-muted-foreground/70 motion-reduce:animate-none"
          style={{ animationDelay: delay }}
        />
      ))}
    </div>
  );
}

/** A live status line in place of the reply, such as a running lookup. */
function StatusLine({ label }: { label: string }): ReactElement {
  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground">
      <Spinner className="size-3.5 motion-reduce:animate-none" />
      <span className="shimmer">{label}</span>
    </p>
  );
}

/** A temporary conversation with streaming replies and no saved history. */
export default function Chat(): ReactElement {
  const [draft, setDraft] = useState("");
  const [unfinished, setUnfinished] = useState<ReadonlyMap<string, "stopped" | "partial">>(
    () => new Map(),
  );
  const [notice, setNotice] = useState<"length" | "interrupted">();
  const stopRequested = useRef(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  const { messages, setMessages, sendMessage, regenerate, stop, status, error, clearError } =
    useChat<ChatMessage>({
      throttle: 40,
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
  // Until the reply's text arrives, its place shows a running tool's status or three dots.
  const waiting = pending && (!lastAssistant || answerText(lastAssistant).trim() === "");
  const toolStatus = waiting ? latestToolStatus(lastAssistant) : undefined;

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

  /** Sends a message unless a reply is running; returns whether it was sent. */
  function send(text: string): boolean {
    const content = text.trim();
    if (!content || pending) return false;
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
    clearError();
    setNotice(undefined);
    setUnfinished(new Map());
    setMessages([]);
  }

  /** Retry only when a turn exists; regenerate rejects for missing turns. */
  function retry(): void {
    if (!messages.length || pending) return;
    setNotice(undefined);
    stopRequested.current = false;
    void runChatAction(() => regenerate());
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {messages.length === 0 ? (
        <Empty className="flex-1">
          <EmptyHeader>
            <EmptyTitle>Ask a question</EmptyTitle>
            <EmptyDescription>
              Answers come from your todos. This conversation isn’t saved.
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
              <MessageScrollerContent className="px-4 py-6">
                {messages.map((message) => {
                  const text = answerText(message);
                  const hasText = text.trim() !== "";
                  const wasStopped = unfinished.get(message.id) === "stopped";
                  if (!hasText && !wasStopped) return null;
                  const streaming = status === "streaming" && message.id === lastAssistant?.id;
                  return (
                    <MessageScrollerItem
                      key={message.id}
                      messageId={message.id}
                      scrollAnchor={message.role === "user"}
                    >
                      <Message align={message.role === "user" ? "end" : "start"}>
                        <MessageContent>
                          {message.role === "user" ? (
                            <Bubble variant="muted">
                              <BubbleContent className="whitespace-pre-wrap">{text}</BubbleContent>
                            </Bubble>
                          ) : (
                            <>
                              {hasText && (
                                <AiResponse
                                  text={text}
                                  partial={streaming || unfinished.has(message.id)}
                                  isAnimating={streaming}
                                />
                              )}
                              {wasStopped && (
                                <p className="text-xs text-muted-foreground">Stopped</p>
                              )}
                            </>
                          )}
                        </MessageContent>
                      </Message>
                    </MessageScrollerItem>
                  );
                })}
                {waiting && (
                  <MessageScrollerItem messageId="reply-status">
                    <Message>
                      <MessageContent>
                        {toolStatus ? <StatusLine label={toolStatus} /> : <TypingDots />}
                      </MessageContent>
                    </Message>
                  </MessageScrollerItem>
                )}
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton className="size-11" />
          </MessageScroller>
        </MessageScrollerProvider>
      )}
      <div className="grid shrink-0 gap-3 p-4">
        <div className="sr-only" aria-live="polite">
          {pending
            ? (toolStatus ?? "Writing a reply…")
            : lastAssistant && unfinished.get(lastAssistant.id) === "stopped"
              ? "Reply stopped"
              : ""}
        </div>
        {(error || notice) && !pending && (
          <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-1">
            <p role="alert" className="text-sm text-destructive">
              {tooLong || unavailable
                ? error.message
                : notice === "length"
                  ? "The reply ran out of room before it could finish. Try asking for a shorter answer."
                  : notice === "interrupted"
                    ? "The reply was interrupted."
                    : "Could not get a reply. Please try again."}
            </p>
            {!unavailable && (
              <Button variant="outline" className="min-h-11" onClick={tooLong ? newChat : retry}>
                {tooLong ? "New chat" : "Retry"}
              </Button>
            )}
          </div>
        )}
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
              className="max-h-40 p-3"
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
                disabled={!pending && !draft.trim()}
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
