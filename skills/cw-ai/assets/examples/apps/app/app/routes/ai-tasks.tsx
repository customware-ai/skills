import { AI_NOT_AVAILABLE, AI_TEXT_TOO_LONG } from "@cw/shared/ai-errors";
import type { AppRouter } from "@cw/api/trpc";
import { AI_EMAIL_LIMIT, AI_PROMPT_LIMIT } from "@cw/shared/ai-limits";
import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server";
import { useState, type ComponentProps, type ReactElement, type ReactNode } from "react";

import { AiResponse } from "~/components/ai-response";
import { Button } from "~/components/ui/button";
import { Label } from "~/components/ui/label";
import { Skeleton } from "~/components/ui/skeleton";
import { Spinner } from "~/components/ui/spinner";
import { Textarea } from "~/components/ui/textarea";
import { APPEAR } from "~/lib/appear";
import { trpc } from "~/lib/trpc";

const SAMPLE_EMAIL =
  "Hi, I’m Alex Example (alex@example.com). I was charged twice for test order TEST-0001. Could you correct the invoice today?";

type Results = inferRouterOutputs<AppRouter>["ai"];
type Action = "classify" | "extract" | inferRouterInputs<AppRouter>["ai"]["write"]["task"];

/**
 * A button that shows its own action's pending state. Its label and the pending label share one grid
 * cell, so the button keeps its width and the buttons beside it don't move. The label stays its name.
 */
function ActionButton({
  pending,
  children,
  ...props
}: ComponentProps<typeof Button> & { pending: boolean }): ReactElement {
  return (
    <Button className="min-h-11" size="sm" aria-busy={pending} {...props}>
      <span className="grid">
        <span className={`col-start-1 row-start-1 ${pending ? "opacity-0" : ""}`}>{children}</span>
        <span
          aria-hidden="true"
          className={`col-start-1 row-start-1 flex items-center justify-center gap-2 ${pending ? "" : "invisible"}`}
        >
          <Spinner className="motion-reduce:animate-none" />
          <span className="shimmer">Working…</span>
        </span>
      </span>
    </Button>
  );
}

/** A still placeholder under reduced motion. */
function Placeholder({ className }: { className: string }): ReactElement {
  return <Skeleton aria-hidden="true" className={`motion-reduce:animate-none ${className}`} />;
}

const TEXT_PLACEHOLDER = (
  <div className="space-y-2">
    <Placeholder className="h-4 w-full" />
    <Placeholder className="h-4 w-full" />
    <Placeholder className="h-4 w-2/3" />
  </div>
);

/**
 * One action's result frame. The first run shows a placeholder of the result's shape; after that the
 * frame keeps the last result, dimmed while the next run works. A failure takes the content's place
 * and keeps its size, so nothing below moves. Errors never show raw text.
 */
function ResultArea({
  title,
  pending,
  error,
  placeholder,
  children,
}: {
  title: string;
  pending: boolean;
  error: { message: string; data?: { code?: string } | null } | null;
  placeholder: ReactNode;
  children: ReactNode;
}): ReactElement {
  return (
    <div className={`space-y-2 ${APPEAR}`} aria-busy={pending}>
      <h3 className="font-medium">{title}</h3>
      <div className="grid">
        <div
          className={`col-start-1 row-start-1 transition-opacity duration-300 ${error ? "invisible" : pending && children ? "opacity-50" : ""}`}
        >
          {children ?? placeholder}
        </div>
        {error && (
          <p role="alert" className="col-start-1 row-start-1 text-sm text-destructive">
            {error.data?.code === "FORBIDDEN"
              ? AI_NOT_AVAILABLE
              : error.message === AI_TEXT_TOO_LONG
                ? AI_TEXT_TOO_LONG
                : "Something went wrong. Please try again."}
          </p>
        )}
      </div>
    </div>
  );
}

/** The extracted fields, or the same rows with placeholders while they're extracted. */
function Fields({ fields }: { fields: Results["extract"] | undefined }): ReactElement {
  const line = <Placeholder className="h-5 w-40" />;
  return (
    <dl className="grid gap-2 text-sm">
      <div>
        <dt className="font-medium">Customer</dt>
        <dd className="whitespace-pre-wrap wrap-anywhere">
          {fields ? fields.customerName || "Unknown" : line}
        </dd>
      </div>
      <div>
        <dt className="font-medium">Order</dt>
        <dd className="whitespace-pre-wrap wrap-anywhere">
          {fields ? (fields.orderNumber ?? "None") : line}
        </dd>
      </div>
      <div>
        <dt className="font-medium">Sentiment</dt>
        <dd className="capitalize">{fields ? fields.sentiment : line}</dd>
      </div>
      <div>
        <dt className="font-medium">Summary</dt>
        <dd>
          {fields ? <AiResponse text={fields.summary} /> : <Placeholder className="h-5 w-full" />}
        </dd>
      </div>
    </dl>
  );
}

/** Runs one action at a time on the current email. Each action has its own result frame. */
function EmailTools(): ReactElement {
  const [email, setEmail] = useState(SAMPLE_EMAIL);
  // Frames in the order they were first used, so a new frame only ever appears below the others.
  const [order, setOrder] = useState<Action[]>([]);
  const [shown, setShown] = useState<{
    classify?: Results["classify"];
    extract?: Results["extract"];
    summary?: Results["write"];
    draft?: Results["write"];
  }>({});
  const classify = trpc.ai.classify.useMutation({
    onSuccess: (data) => setShown((previous) => ({ ...previous, classify: data })),
  });
  const extract = trpc.ai.extract.useMutation({
    onSuccess: (data) => setShown((previous) => ({ ...previous, extract: data })),
  });
  const summary = trpc.ai.write.useMutation({
    onSuccess: (data) => setShown((previous) => ({ ...previous, summary: data })),
  });
  const draft = trpc.ai.write.useMutation({
    onSuccess: (data) => setShown((previous) => ({ ...previous, draft: data })),
  });
  const text = email.trim();
  const disabled =
    !text || classify.isPending || extract.isPending || summary.isPending || draft.isPending;

  /** Every action starts here, with the trimmed email. */
  function run(action: Action): void {
    if (disabled) return;
    setOrder((previous) => (previous.includes(action) ? previous : [...previous, action]));
    if (action === "classify") classify.mutate({ email: text });
    else if (action === "extract") extract.mutate({ email: text });
    else (action === "summary" ? summary : draft).mutate({ email: text, task: action });
  }

  const frames: Record<Action, ComponentProps<typeof ResultArea>> = {
    classify: {
      title: "Classification",
      pending: classify.isPending,
      error: classify.error,
      placeholder: <Placeholder className="h-5 w-56" />,
      children: shown.classify && (
        <output className="block text-sm">
          <strong className="capitalize">{shown.classify.team}</strong> ·{" "}
          {shown.classify.replyTodayPercent}% needs a reply today
        </output>
      ),
    },
    extract: {
      title: "Fields",
      pending: extract.isPending,
      error: extract.error,
      placeholder: <Fields fields={undefined} />,
      children: shown.extract && <Fields fields={shown.extract} />,
    },
    summary: {
      title: "Summary",
      pending: summary.isPending,
      error: summary.error,
      placeholder: TEXT_PLACEHOLDER,
      children: shown.summary && <AiResponse text={shown.summary} />,
    },
    draft: {
      title: "Draft reply",
      pending: draft.isPending,
      error: draft.error,
      placeholder: TEXT_PLACEHOLDER,
      children: shown.draft && <AiResponse text={shown.draft} />,
    },
  };
  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-6">
      <h2 className="text-lg font-semibold">Email analysis</h2>
      <Label htmlFor="ai-email">Email</Label>
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          run("classify");
        }}
      >
        <Textarea
          id="ai-email"
          rows={3}
          maxLength={AI_EMAIL_LIMIT}
          value={email}
          onChange={(event) => setEmail(event.currentTarget.value)}
        />
        <div className="flex flex-wrap gap-2">
          <ActionButton type="submit" pending={classify.isPending} disabled={disabled}>
            Classify email
          </ActionButton>
          <ActionButton
            type="button"
            variant="outline"
            pending={extract.isPending}
            disabled={disabled}
            onClick={() => run("extract")}
          >
            Extract fields
          </ActionButton>
          <ActionButton
            type="button"
            variant="outline"
            pending={summary.isPending}
            disabled={disabled}
            onClick={() => run("summary")}
          >
            Summarize
          </ActionButton>
          <ActionButton
            type="button"
            variant="outline"
            pending={draft.isPending}
            disabled={disabled}
            onClick={() => run("draft")}
          >
            Draft reply
          </ActionButton>
        </div>
      </form>
      {order.map((action) => (
        <ResultArea key={action} {...frames[action]} />
      ))}
    </section>
  );
}

/** Generates an in-memory raster image: a square placeholder while it's made (~10 s), then the image. */
function ImageTool(): ReactElement {
  const [prompt, setPrompt] = useState("");
  const [shown, setShown] = useState<{ src: string; prompt: string }>();
  const image = trpc.ai.image.useMutation({
    // A new image replaces the last one only once it's decoded, so the frame never shows a blank or
    // broken image. A failed decode fails the task.
    onSuccess: async (data, variables) => {
      const src = `data:${data.mediaType};base64,${data.base64}`;
      const decoded = new Image();
      decoded.src = src;
      await decoded.decode();
      setShown({ src, prompt: variables.prompt });
    },
  });
  const text = prompt.trim();
  const disabled = !text || image.isPending;
  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-6">
      <h2 className="text-lg font-semibold">Image generation</h2>
      <Label htmlFor="ai-image-prompt">Image prompt</Label>
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!disabled) image.mutate({ prompt: text });
        }}
      >
        <Textarea
          id="ai-image-prompt"
          rows={3}
          maxLength={AI_PROMPT_LIMIT}
          value={prompt}
          onChange={(event) => setPrompt(event.currentTarget.value)}
        />
        <ActionButton type="submit" pending={image.isPending} disabled={disabled}>
          Generate image
        </ActionButton>
      </form>
      {!image.isIdle && (
        <ResultArea
          title="Image"
          pending={image.isPending}
          error={image.error}
          placeholder={<Placeholder className="aspect-square w-full max-w-96 rounded-lg" />}
        >
          {shown && (
            <img
              src={shown.src}
              alt={shown.prompt}
              className="aspect-square w-full max-w-96 rounded-lg object-contain"
            />
          )}
        </ResultArea>
      )}
    </section>
  );
}

export default function AiTasksPage(): ReactElement {
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-2xl font-semibold">AI tasks</h1>
      <EmailTools />
      <ImageTool />
    </div>
  );
}
