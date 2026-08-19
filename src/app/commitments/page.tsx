import type { Metadata } from "next";
import CommitmentsBoard from "@/components/CommitmentsBoard";
import { members, formatDate, recipients } from "@/lib/commitments";
import { mailerConfigured } from "@/lib/mailer";

// Read at request time: the roster, the recipients and the SMTP credentials all
// come from env, so changing a Vercel variable takes effect on the next request
// instead of the next build.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Daily commitments — Nova",
  description:
    "The team's daily commitments board: pick your name, list today's tasks, and send them to the leads by email.",
};

export default function CommitmentsPage() {
  // The date is formatted here, in the team's timezone, and passed down as a
  // string — the browser's own clock could be in any zone, and formatting it on
  // both sides would produce a hydration mismatch.
  const today = formatDate(new Date());

  return (
    <div className="flex-1">
      <div className="mx-auto max-w-3xl px-6 pt-8">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--ink)] sm:text-3xl">
            Daily commitments
          </h1>
          <span className="rounded-md border border-[var(--accent-border)] bg-[var(--accent-tint)] px-2.5 py-1 font-mono text-xs font-semibold text-[var(--accent-strong)]">
            {today}
          </span>
        </div>
        <p className="mt-2 max-w-2xl text-[var(--body)]">
          Pick your name, write down what you&apos;re committing to today, and hit
          send — the list goes straight to the leads&apos; inboxes as an email.
          Nothing is stored here.
        </p>
      </div>
      <CommitmentsBoard
        members={members()}
        today={today}
        configured={mailerConfigured() && recipients().length > 0}
      />
    </div>
  );
}
