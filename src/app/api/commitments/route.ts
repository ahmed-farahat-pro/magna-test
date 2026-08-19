import { ok, fail, newRequestId, tooLarge, clientIp } from "@/lib/http";
import { checkRateLimit } from "@/lib/rateLimit";
import { commitmentSchema, zodDetails } from "@/lib/validation";
import {
  members,
  recipients,
  resolveMember,
  renderCommitmentEmail,
  maskEmail,
} from "@/lib/commitments";
import { mailerConfigured, sendMail } from "@/lib/mailer";
import { logError, logWarn } from "@/lib/log";

// POST /api/commitments — a team member's tasks for the day, emailed straight to
// the fixed COMMITMENTS_TO inboxes. Nothing is persisted: the mail IS the record.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const requestId = newRequestId();
  try {
    if (tooLarge(req, 32_000)) {
      return fail("PAYLOAD_TOO_LARGE", "That's too much text to send.", requestId);
    }

    const body = await req.json().catch(() => null);
    const parsed = commitmentSchema.safeParse(body);
    if (!parsed.success) {
      const details = zodDetails(parsed.error);
      return fail("VALIDATION_ERROR", details[0]?.message ?? "Invalid input.", requestId, {
        details,
      });
    }

    // The submitter picks from the roster — they don't get to invent a name. The
    // canonical spelling from the roster is what goes in the subject line.
    const member = resolveMember(parsed.data.member);
    if (!member) {
      return fail("VALIDATION_ERROR", "That name isn't on the team roster.", requestId, {
        details: [{ path: "member", message: `Expected one of: ${members().join(", ")}` }],
      });
    }

    // Rate limits run AFTER validation, so a typo never eats someone's send
    // budget — only a request that would actually put mail on the wire counts.
    const perPerson = await checkRateLimit(`member:${member}`, "commitments");
    if (!perPerson.ok) {
      return fail(
        "RATE_LIMITED",
        `You've sent several lists already — try again in ${perPerson.retryAfter}s.`,
        requestId,
        { headers: { "retry-after": String(perPerson.retryAfter) } },
      );
    }
    const perIp = await checkRateLimit(clientIp(req), "commitmentsIp");
    if (!perIp.ok) {
      return fail(
        "RATE_LIMITED",
        `Too many submissions from this network. Try again in ${perIp.retryAfter}s.`,
        requestId,
        { headers: { "retry-after": String(perIp.retryAfter) } },
      );
    }

    const to = recipients();
    if (!mailerConfigured() || to.length === 0) {
      logWarn("commitments", requestId, "mail not configured", {
        smtp: mailerConfigured(),
        recipients: to.length,
      });
      return fail(
        "CONFIG_ERROR",
        "Email isn't configured on the server yet — ask the admin to set the SMTP and COMMITMENTS_TO variables.",
        requestId,
      );
    }

    const submittedAt = new Date();
    const { subject, text, html } = renderCommitmentEmail({
      member,
      tasks: parsed.data.tasks,
      note: parsed.data.note,
      submittedAt,
    });

    try {
      await sendMail({ to, subject, text, html });
    } catch (e) {
      logError("commitments", requestId, e, { member, tasks: parsed.data.tasks.length });
      return fail(
        "UPSTREAM_EMAIL_ERROR",
        "The mail server rejected the message. Please try again in a moment.",
        requestId,
        { headers: { "retry-after": "10" } },
      );
    }

    // Masked, not raw: the page is public, so it confirms the config without
    // publishing anyone's address.
    return ok(
      {
        sent: true,
        member,
        tasks: parsed.data.tasks.length,
        recipients: to.map(maskEmail),
        submittedAt: submittedAt.toISOString(),
      },
      requestId,
    );
  } catch (e) {
    logError("commitments", requestId, e);
    return fail("INTERNAL_ERROR", "Something went wrong.", requestId);
  }
}
