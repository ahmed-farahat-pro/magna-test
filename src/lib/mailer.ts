import nodemailer, { type Transporter } from "nodemailer";

// SMTP transport (nodemailer), configured entirely from env so no credential is
// ever in the repo. Server-only — never import from a client component.
//
// The transport is cached at module scope: a warm Vercel lambda reuses the same
// connection pool across invocations, and a cold one pays the handshake once.

let cached: Transporter | null | undefined;

/** True when the server has everything it needs to actually send mail. */
export function mailerConfigured(): boolean {
  return Boolean(
    process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS,
  );
}

function smtpPort(): number {
  const raw = Number(process.env.SMTP_PORT);
  return Number.isFinite(raw) && raw > 0 ? raw : 465;
}

/**
 * Implicit TLS on 465, STARTTLS on 587/25. SMTP_SECURE overrides when a provider
 * does something non-standard.
 */
function smtpSecure(): boolean {
  const raw = (process.env.SMTP_SECURE ?? "").trim().toLowerCase();
  if (raw === "true" || raw === "1") return true;
  if (raw === "false" || raw === "0") return false;
  return smtpPort() === 465;
}

/** The envelope sender. Defaults to SMTP_USER so one variable is enough. */
export function mailFrom(): string {
  return process.env.MAIL_FROM || process.env.SMTP_USER || "";
}

function getTransport(): Transporter | null {
  if (cached !== undefined) return cached;
  if (!mailerConfigured()) {
    cached = null;
    return null;
  }
  cached = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: smtpPort(),
    secure: smtpSecure(),
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    // Serverless functions are short-lived and billed by the second — fail fast
    // rather than hang until the platform's own timeout kills the request.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return cached;
}

export type MailInput = {
  to: string[];
  subject: string;
  text: string;
  html: string;
  replyTo?: string;
};

/** Send one message. Throws on SMTP failure — the caller maps it to an envelope. */
export async function sendMail(mail: MailInput): Promise<string> {
  const transport = getTransport();
  if (!transport) throw new Error("SMTP is not configured");
  if (!mail.to.length) throw new Error("No recipients configured");

  const info = await transport.sendMail({
    from: mailFrom(),
    to: mail.to,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    ...(mail.replyTo ? { replyTo: mail.replyTo } : {}),
  });
  return info.messageId;
}

/** Opens a connection and authenticates without sending — used by /api/health. */
export async function verifyMailer(): Promise<boolean> {
  const transport = getTransport();
  if (!transport) return false;
  try {
    await transport.verify();
    return true;
  } catch {
    return false;
  }
}
