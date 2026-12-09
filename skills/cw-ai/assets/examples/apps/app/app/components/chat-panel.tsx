import { MessageCircleQuestion, X } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState, type ReactElement } from "react";

import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { APPEAR } from "~/lib/appear";

// Keep the streaming client and Streamdown out of the initial bundle.
const Chat = lazy(() => import("~/components/chat"));

/**
 * A chat docked on the right of every page. The layout owns `open` so it can make room for the
 * panel; the chat mounts on first open and stays mounted, so closing the panel keeps the conversation.
 */
export function ChatPanel({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}): ReactElement {
  const [hasOpened, setHasOpened] = useState(open);
  if (open && !hasOpened) setHasOpened(true);
  // A page-control run in progress, and how to stop it, as reported by the chat.
  const [run, setRun] = useState<{ stop: () => void }>();
  const helpButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const phoneStop = useRef<HTMLButtonElement>(null);

  // Move focus with the panel, so keyboard users land in it and return to Help after closing.
  useEffect(() => {
    if (hasOpened) (open ? closeButton : helpButton).current?.focus();
  }, [open, hasOpened]);

  // On a phone the panel, and the focused card in it, hides during a run: the bar's Stop takes focus,
  // and it returns to the panel when the bar goes. On wider screens the bar is hidden: the card's Stop
  // keeps focus, and the chat moves it to the composer when the card goes.
  useEffect(() => {
    if (run) phoneStop.current?.focus();
    else if (document.activeElement === document.body) closeButton.current?.focus();
  }, [run]);

  return (
    <>
      {!open && (
        <Button
          ref={helpButton}
          className="fixed right-4 bottom-4 z-40 min-h-11 shadow-lg"
          onClick={() => onOpenChange(true)}
        >
          <MessageCircleQuestion />
          Help
        </Button>
      )}
      {hasOpened && (
        // Above PageAgent's mask (z-index 2147483641), so Stop stays reachable; left out of what the agent reads.
        // During a run on a phone, the panel hides so the person sees the page change; the bar below has Stop.
        <aside
          aria-label="Help chat"
          data-page-agent-ignore="true"
          className={`${open ? "flex" : "hidden"} ${run ? "max-lg:hidden" : ""} fixed inset-0 z-[2147483647] flex-col border-l bg-background lg:left-auto lg:w-[420px]`}
        >
          <header className="flex h-14 shrink-0 items-center justify-between border-b px-4">
            <h2 className="font-semibold">Help</h2>
            <Button
              ref={closeButton}
              variant="ghost"
              size="icon"
              className="size-11"
              aria-label="Close help chat"
              disabled={run !== undefined}
              onClick={() => onOpenChange(false)}
            >
              <X />
            </Button>
          </header>
          <Suspense fallback={<p className="p-4 text-sm text-muted-foreground">Loading…</p>}>
            <Chat onRunningChange={setRun} />
          </Suspense>
        </aside>
      )}
      {/* The chat's own announcements hide with the panel on a phone, so the bar's status is announced here. */}
      <output className="sr-only lg:hidden">{open && run ? "Working on the page…" : ""}</output>
      {open && run && (
        <div
          data-page-agent-ignore="true"
          className={`fixed inset-x-0 bottom-0 z-[2147483647] flex items-center gap-2 border-t bg-background p-3 lg:hidden ${APPEAR}`}
        >
          <Spinner className="size-3.5 motion-reduce:animate-none" />
          <span aria-hidden="true" className="shimmer text-sm">
            Working on the page…
          </span>
          <Button ref={phoneStop} variant="outline" className="ml-auto min-h-11" onClick={run.stop}>
            Stop
          </Button>
        </div>
      )}
    </>
  );
}
