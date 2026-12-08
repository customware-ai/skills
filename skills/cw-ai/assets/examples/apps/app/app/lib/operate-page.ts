import { PageAgentCore } from "@page-agent/core";
import { PageController } from "@page-agent/page-controller";

export type PageResult = { success: boolean; message: string };

const RULES =
  "Before calling done, check that every value the instruction asks for shows on the page; leave values that already match. After submitting a form, check that the page shows it was saved.";

// The page snapshot reads HTML attributes, which never follow a select's choice or a textarea's
// text, so mirror them before each snapshot.
function mirrorLiveValues(): void {
  for (const select of document.querySelectorAll("select")) {
    select.setAttribute(
      "value",
      [...select.selectedOptions].map((option) => option.text).join(", "),
    );
  }
  for (const textarea of document.querySelectorAll("textarea")) {
    textarea.setAttribute("value", textarea.value);
  }
}

/** Runs one approved instruction on the page. Aborting `signal` stops it; it never rejects. */
export async function operatePage(instruction: string, signal: AbortSignal): Promise<PageResult> {
  try {
    const stopped = AbortSignal.any([signal, AbortSignal.timeout(150_000)]);
    if (!stopped.aborted) {
      const pageController = new PageController({ enableMask: true });
      pageController.addEventListener("beforeUpdate", mirrorLiveValues);
      const agent = new PageAgentCore({
        pageController,
        baseURL: "/api/page-agent",
        // A neutral name: PageAgent adds vendor-specific request fields for model names it knows.
        model: "page-agent",
        maxSteps: 20,
        instructions: { system: RULES },
      });
      stopped.addEventListener("abort", () => void agent.stop(), { once: true });
      const result = await agent.execute(instruction).finally(() => agent.dispose());
      if (!stopped.aborted) return { success: result.success, message: result.data };
    }
    const timedOut =
      stopped.reason instanceof DOMException && stopped.reason.name === "TimeoutError";
    return {
      success: false,
      message: timedOut ? "It took too long and was stopped." : "The user stopped it.",
    };
  } catch {
    return { success: false, message: "The page couldn't be operated." };
  }
}
