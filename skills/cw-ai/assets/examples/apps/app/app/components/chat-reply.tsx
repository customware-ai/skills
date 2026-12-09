// What shows in a reply's place: the waiting states and the action cards.
import { useEffect, useRef, type ReactElement, type ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { Item, ItemContent, ItemFooter, ItemTitle } from "~/components/ui/item";
import { Spinner } from "~/components/ui/spinner";
import { APPEAR } from "~/lib/appear";

/**
 * The frame every action card uses. A card's states change only the title line and the buttons,
 * which keep their height, so the card never changes size while the person looks at it.
 */
export function ActionCard({
  title,
  children,
  buttons,
}: {
  title: ReactNode;
  children: ReactNode;
  buttons: ReactNode;
}): ReactElement {
  return (
    <Item variant="outline" className={APPEAR}>
      <ItemContent>
        <ItemTitle>{title}</ItemTitle>
        {children}
      </ItemContent>
      <ItemFooter className="justify-end">{buttons}</ItemFooter>
    </Item>
  );
}

/** Page control's card: the exact instruction with Approve and Cancel, then the same card running with Stop. */
export function PageActionCard({
  instruction,
  running,
  onDecide,
  onStop,
}: {
  instruction: string;
  running: boolean;
  onDecide: (approved: boolean) => void;
  onStop: () => void;
}): ReactElement {
  const stopButton = useRef<HTMLButtonElement>(null);
  // Approve leaves with the card's buttons: Stop takes focus, so keyboard users keep their place.
  useEffect(() => {
    if (running) stopButton.current?.focus();
  }, [running]);
  return (
    <ActionCard
      title={
        running ? (
          <span className="flex items-center gap-2 font-normal text-muted-foreground">
            <Spinner className="size-3.5 motion-reduce:animate-none" />
            <span className="shimmer">Working on the page…</span>
          </span>
        ) : (
          "Do this on the page?"
        )
      }
      buttons={
        running ? (
          <Button ref={stopButton} variant="outline" className="min-h-11" onClick={onStop}>
            Stop
          </Button>
        ) : (
          <>
            <Button variant="outline" className="min-h-11" onClick={() => onDecide(false)}>
              Cancel
            </Button>
            <Button className="min-h-11" onClick={() => onDecide(true)}>
              Approve
            </Button>
          </>
        )
      }
    >
      <p className="whitespace-pre-wrap wrap-anywhere text-sm">{instruction}</p>
    </ActionCard>
  );
}

/** The waiting state in the reply's place: a running tool's status, or three dots. One line tall either way. */
export function ReplyStatus({ label }: { label: string | undefined }): ReactElement {
  return (
    <div
      className={`flex h-5 items-center text-sm text-muted-foreground ${label ? "gap-2" : "gap-1.5"} ${APPEAR}`}
    >
      {label ? (
        <>
          <Spinner className="size-3.5 motion-reduce:animate-none" />
          <span className="shimmer">{label}</span>
        </>
      ) : (
        ["-400ms", "-200ms", "0ms"].map((delay) => (
          <span
            key={delay}
            aria-hidden="true"
            className="size-2 animate-in rounded-full bg-muted-foreground ease-in-out fade-in-25 slide-in-from-bottom-1 animation-duration-600 direction-alternate repeat-infinite motion-reduce:animate-none"
            style={{ animationDelay: delay }}
          />
        ))
      )}
    </div>
  );
}

/** A problem with the reply, in the reply's place, with its recovery button when there is one. */
export function ReplyNotice({
  message,
  recovery,
}: {
  message: string;
  recovery: { label: string; run: () => void; disabled: boolean } | undefined;
}): ReactElement {
  return (
    <div
      className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-1 ${APPEAR}`}
    >
      <p role="alert" className="text-sm text-destructive">
        {message}
      </p>
      {recovery && (
        <Button
          variant="outline"
          className="min-h-11"
          disabled={recovery.disabled}
          onClick={recovery.run}
        >
          {recovery.label}
        </Button>
      )}
    </div>
  );
}
