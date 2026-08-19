// Daily commitments — roster, recipients and the email body renderer.
//
// Server-only. The page reads the roster in a Server Component and passes only
// the member NAMES to the browser; the recipient addresses never leave the
// server, so publishing the page doesn't publish anyone's inbox.

/** The team, in the order they appear on the board. Override with COMMITMENTS_MEMBERS. */
const DEFAULT_MEMBERS = [
  "Mahmoud",
  "Karim",
  "Farahat",
  "Hamed",
  "Islam",
  "Ziad",
] as const;

/** Split a comma / semicolon / newline separated env value into clean entries. */
function list(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(/[,;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Who can submit. Env wins so the roster changes without a redeploy of code. */
export function members(): string[] {
  const configured = list(process.env.COMMITMENTS_MEMBERS);
  return configured.length ? configured : [...DEFAULT_MEMBERS];
}

/**
 * The roster entry matching `name`, or null. Case/space-insensitive so the wire
 * value doesn't have to be byte-identical, but the *canonical* spelling from the
 * roster is what ends up in the email — a submitter can't choose their own label.
 */
export function resolveMember(name: string): string | null {
  const needle = name.trim().toLowerCase();
  return members().find((m) => m.toLowerCase() === needle) ?? null;
}

/** Fixed inbox list from COMMITMENTS_TO — never anything the client sent. */
export function recipients(): string[] {
  const seen = new Set<string>();
  return list(process.env.COMMITMENTS_TO).filter((addr) => {
    const key = addr.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The team's wall-clock timezone, so "today" means today for *them*, not UTC. */
export function timezone(): string {
  return process.env.COMMITMENTS_TIMEZONE || "Africa/Cairo";
}

/** `ahm•••@gmail.com` — enough to confirm the config, not enough to harvest. */
export function maskEmail(addr: string): string {
  const [local, domain] = addr.split("@");
  if (!domain) return "•••";
  const head = local.slice(0, 3);
  return `${head}${local.length > 3 ? "•••" : ""}@${domain}`;
}

export function formatDate(at: Date, tz = timezone()): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: tz,
  }).format(at);
}

export function formatTime(at: Date, tz = timezone()): string {
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: tz,
    timeZoneName: "short",
  }).format(at);
}

// ── Email rendering ──────────────────────────────────────────────────────────

/** Everything user-supplied passes through here before it reaches the HTML part. */
function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export type Commitment = {
  member: string;
  tasks: string[];
  note?: string;
  submittedAt: Date;
};

export type RenderedEmail = { subject: string; text: string; html: string };

export function renderCommitmentEmail(c: Commitment): RenderedEmail {
  const tz = timezone();
  const day = formatDate(c.submittedAt, tz);
  const time = formatTime(c.submittedAt, tz);

  const subject = `Daily commitments — ${c.member} — ${day}`;

  const text = [
    `${c.member} — daily commitments`,
    `${day} · submitted ${time}`,
    "",
    ...c.tasks.map((t, i) => `${i + 1}. ${t}`),
    ...(c.note ? ["", "Note:", c.note] : []),
    "",
    "— Sent from the Nova commitments board.",
  ].join("\n");

  // Inline styles only, and a light-mode-safe palette: Gmail and Outlook strip
  // <style> blocks and ignore CSS variables, so the app's tokens can't be used.
  const rows = c.tasks
    .map(
      (t, i) => `
        <tr>
          <td style="padding:10px 12px;border-bottom:1px solid #e7ebe6;font:600 13px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;color:#0e7a63;vertical-align:top;width:34px;">${i + 1}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #e7ebe6;font:400 15px/1.55 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#101613;">${esc(t)}</td>
        </tr>`,
    )
    .join("");

  const noteBlock = c.note
    ? `
      <div style="margin-top:18px;padding:14px 16px;background:#f4f7f3;border-left:3px solid #0e7a63;border-radius:6px;">
        <div style="font:600 11px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.08em;text-transform:uppercase;color:#5f6960;margin-bottom:6px;">Note</div>
        <div style="font:400 14px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#3c4a54;white-space:pre-wrap;">${esc(c.note)}</div>
      </div>`
    : "";

  const html = `<!doctype html>
<html><body style="margin:0;padding:24px 12px;background:#eef1ec;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #dde3dc;border-radius:14px;overflow:hidden;">
    <tr>
      <td style="padding:20px 24px;background:linear-gradient(120deg,#0e7a63 0%,#0d9488 45%,#14b8a6 100%);">
        <div style="font:800 18px/1.3 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#ffffff;">${esc(c.member)} — daily commitments</div>
        <div style="margin-top:4px;font:400 13px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;color:#e6f2ec;">${esc(day)} · submitted ${esc(time)}</div>
      </td>
    </tr>
    <tr>
      <td style="padding:20px 24px;">
        <div style="font:600 11px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.08em;text-transform:uppercase;color:#5f6960;margin-bottom:10px;">${c.tasks.length} task${c.tasks.length === 1 ? "" : "s"}</div>
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;border-top:1px solid #e7ebe6;">${rows}</table>
        ${noteBlock}
      </td>
    </tr>
    <tr>
      <td style="padding:14px 24px;background:#fbfdfb;border-top:1px solid #e7ebe6;font:400 12px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#5f6960;">
        Sent automatically from the Nova commitments board.
      </td>
    </tr>
  </table>
</body></html>`;

  return { subject, text, html };
}
