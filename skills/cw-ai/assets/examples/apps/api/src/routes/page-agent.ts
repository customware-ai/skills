import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";

import { gatewayJson, TEXT_MODEL } from "../services/ai-gateway.js";

const NamedFunction = z.looseObject({
  type: z.literal("function"),
  function: z.looseObject({ name: z.string().min(1) }),
});
const PageAgentRequest = z.object({
  messages: z
    .array(z.strictObject({ role: z.enum(["system", "user"]), content: z.string() }))
    .min(1),
  tools: z.array(NamedFunction).min(1).max(10),
  tool_choice: z.union([z.literal("required"), NamedFunction]),
});
const Completion = z.looseObject({ choices: z.array(z.unknown()).min(1) });

// PageAgent retries every status except 401 and 403: 403 stops the run, 502 retries the step.
const failure = (status: 403 | 502): Response =>
  Response.json({ error: { message: "The AI couldn't operate the page." } }, { status });

/** Mount behind the app's auth and a per-user rate limit: the browser writes PageAgent's prompt. */
export const pageAgent: Hono = new Hono();

pageAgent.post(
  "/chat/completions",
  bodyLimit({ maxSize: 2 * 1024 * 1024, onError: () => failure(403) }),
  async (c): Promise<Response> => {
    if (
      c.req.header("Content-Type")?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json"
    ) {
      return failure(403);
    }
    const body = PageAgentRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!body.success) return failure(403);
    const completion = await gatewayJson("chat/completions", Completion, {
      ...body.data,
      model: TEXT_MODEL,
      parallel_tool_calls: false,
      reasoning: { effort: "medium" },
      max_tokens: 16_000,
    });
    if (completion.isOk()) return c.json(completion.value);
    return failure(completion.error === "GATEWAY_FAILED" ? 502 : 403);
  },
);
