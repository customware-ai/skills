import { lazy, Suspense, type ComponentProps, type ReactElement } from "react";

// Keep Streamdown out of the app's first bundle, but start loading it as soon as an AI screen loads,
// so the first reply doesn't flash as raw Markdown.
const markdown = import("~/components/ai-response-markdown");
const SafeMarkdown = lazy(() => markdown);

/** Renders AI-written text safely; shows it as plain text while the renderer loads. */
export function AiResponse(props: ComponentProps<typeof SafeMarkdown>): ReactElement {
  return (
    <Suspense fallback={<p className="whitespace-pre-wrap wrap-anywhere">{props.text}</p>}>
      <SafeMarkdown {...props} />
    </Suspense>
  );
}
