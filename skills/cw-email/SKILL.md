---
name: cw-email
description: Use when sending transactional emails from a CW Agents app, such as password resets, sign-in links, verification, or notifications.
---

# CW Agents Outbound Email

Send transactional email through the CW Agents outbound email feature. The browser calls the app's own server (normally through tRPC); the server calls the email endpoint so the key never reaches browser bundles, responses or logs.

- Read `projectId` from `.tasks/task.json` (`.tasks/task.md` lists it in frontmatter) and put the real ID in the server constant. If you can't determine it, report that in the task outcome; a placeholder won't work.
- CW Agents injects `CUSTOMWARE_EMAIL_KEY` into the dev sandbox and live app when the org's Outbound email feature is on. If the key is missing, report that outbound email isn't available for this org; never invent credentials or silently switch providers.
- Send exactly `{ to, subject, html, text }`: one recipient address (up to 254 characters), a subject (1–998 characters) and both body versions. The endpoint accepts no attachments, cc/bcc, reply-to, from or templates. Max request: 1 MiB.
- Name the app in the body: the sender is always “Customware AI” <support@customware.ai> and can't be changed.
- Send only transactional messages. Never send bulk mail, marketing or digests to all users, or retry in a loop.
- Give each logical email one `Idempotency-Key` of 1–128 ASCII letters, digits, `-` or `_`, made from the durable record that email belongs to, such as a UUID row ID; hash an ID that can contain other characters. For 90 days the same key and body never send twice: the gateway reads back the saved result. The same key with a different body is refused. A new key is a new email. Never reuse a key after 90 days, or for an email first tried on the old v1 endpoint.
- On failure, log the status, the error code and the `x-request-id` response header to trace the send. Never log the email body or the rest of the gateway's response; content can contain reset links.

## Send from the server

`apps/api/src/services/email.ts`:

```ts
import { z } from "zod";

const PROJECT_ID = "<projectId>"; // Replace with the real ID from .tasks/task.json.
const SEND_URL = `https://agents.customware.ai/api/features/out-email/v1/${PROJECT_ID}/send`;

type Email = { to: string; subject: string; html: string; text: string };
type SendResult = { status: "sent" } | { status: "failed"; message: string } | { status: "unconfirmed" };

const unavailable = "Outbound email isn't available for this org.";
const tooLarge = "Email exceeds 1 MiB.";
const Receipt = z.object({ id: z.string() });
const GatewayError = z.object({ error: z.object({ code: z.string() }) });

const failures: Partial<Record<string, string>> = {
  invalid_json: "Invalid email request.",
  invalid_request: "Invalid email request.",
  unauthorized: "Email authorization failed.",
  feature_off: unavailable,
  project_unavailable: unavailable,
  project_not_found: "Email project not found.",
  body_too_large: tooLarge,
  daily_limit_reached: "Daily email limit reached.",
  send_failed: "Email could not be sent.",
  send_key_conflict: "This send key was used for a different email.",
};

export async function sendEmail(key: string, { to, subject, html, text }: Email): Promise<SendResult> {
  const token = process.env.CUSTOMWARE_EMAIL_KEY;
  if (!token) return { status: "failed", message: unavailable };

  const body = JSON.stringify({ to, subject, html, text });
  if (new TextEncoder().encode(body).length > 1024 * 1024) {
    return { status: "failed", message: tooLarge };
  }

  const response = await fetch(SEND_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "Idempotency-Key": key,
    },
    body,
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  const data: unknown = await response?.json().catch(() => null);
  if (response?.status === 200 && Receipt.safeParse(data).success) return { status: "sent" };

  const code = GatewayError.safeParse(data).data?.error.code;
  console.error("Outbound email not confirmed.", {
    status: response?.status,
    code,
    request_id: response?.headers.get("x-request-id"),
  });
  const message = code !== undefined && Object.hasOwn(failures, code) ? failures[code] : undefined;
  return message ? { status: "failed", message } : { status: "unconfirmed" };
}
```

Branch on the gateway's `error.code`, not the HTTP status: `502` covers both `send_failed` and `send_outcome_unknown`.

- `sent`: the provider accepted the email. That doesn't guarantee delivery.
- `failed`: this request sent nothing. Don't retry it automatically. `daily_limit_reached` means the project used up today's email quota; show the message where safe. That refusal stays recorded on its key, so a later attempt, after 00:00 UTC or when the person asks again, is a new email with a new key.
- `unconfirmed`: no response (a 15 s timeout leaves the outcome unknown), `send_outcome_unknown`, a busy project or a server error. The email may already have gone out. Retry later only with the same key and the exact same body; never resend it under a new key.

## Send a password reset

In the app's tRPC router, use its existing auth and reset services. The helper names below are app-specific. Rate-limit by requester and normalized address to protect the daily quota. Use the same public response and avoid timing differences for unknown accounts or failed sends; queue the reset work if needed to keep lookup and send latency out of the response. Claim the reset job durably before issuing its token, and don't rerun a claimed or `unconfirmed` reset job: a rerun issues a new token, so it is a new email. The person can ask for another link.

```ts
requestPasswordReset: publicProcedure
  .input(z.object({ email: z.string().email() }))
  .mutation(async ({ ctx, input }) => {
    await rateLimitReset(ctx, input.email);
    await enqueuePasswordReset(input.email); // Queue for all addresses, not just known ones.
    return { message: "If the account exists, you'll receive a reset link." };
  }),

// In the server-side reset job:
async function sendPasswordReset(email: string): Promise<void> {
  const account = await findAccountByEmail(email);
  if (!account) return;

  // Generate an expiring, single-use token and store only its hash; the row ID keys this email.
  const { id: resetId, token } = await issueResetToken(account.id);
  const link = new URL("/reset-password", appOrigin); // Trusted server config, not request headers.
  link.searchParams.set("token", token);
  const result = await sendEmail(`password-reset-${resetId}`, {
    to: account.email,
    subject: "Reset your Report Desk password",
    html: `<p>Reset your Report Desk password: <a href="${escapeHtml(link.href)}">Reset password</a>.</p>`,
    text: `Reset your Report Desk password: ${link.href}`,
  });
  if (result.status === "failed") console.error("Password reset email:", result.message);
}
```

## Send a notification

After a report finishes, send to its owner from the server. Return or handle the typed result in the caller; don't accept an arbitrary recipient from the browser.

```ts
return sendEmail(`report-ready-${report.id}`, {
  to: reportOwner.email,
  subject: "Your Report Desk report is ready",
  html: "<p>Your Report Desk report is ready. Sign in to view it.</p>",
  text: "Your Report Desk report is ready. Sign in to view it.",
});
```

Adapt these examples to the app's own setup.
