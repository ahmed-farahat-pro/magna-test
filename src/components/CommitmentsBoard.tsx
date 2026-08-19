"use client";

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { toast } from "@/lib/toast";
import { useInFlight } from "@/lib/useInFlight";

// The daily commitments board: pick who you are, list what you're doing today,
// hit send. The submit emails the list to the fixed COMMITMENTS_TO inboxes —
// nothing is stored, so the mail is the only record.

const MEMBER_KEY = "nova_commitments_member";
const MAX_TASKS = 20;
const START_ROWS = 4;

type Sent = { member: string; tasks: number; recipients: string[] };

// ── "Who am I" store ─────────────────────────────────────────────────────────
// Whoever you are is remembered across days — this is a daily habit, not a
// signup. localStorage doesn't exist during SSR, so it's read through
// useSyncExternalStore: the server snapshot is null, and the stored name appears
// on hydration without an effect-then-setState round trip. `memory` mirrors the
// value so the picker still works in private mode, where writes throw.
const listeners = new Set<() => void>();
let memory: string | null = null;

function subscribeMember(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function readMember(): string | null {
  try {
    return window.localStorage.getItem(MEMBER_KEY) ?? memory;
  } catch {
    return memory;
  }
}

function saveMember(name: string) {
  memory = name;
  try {
    window.localStorage.setItem(MEMBER_KEY, name);
  } catch {
    /* private mode — remembered for this tab only */
  }
  for (const fn of listeners) fn();
}

export default function CommitmentsBoard({
  members,
  today,
  configured,
}: {
  members: string[];
  today: string;
  configured: boolean;
}) {
  const stored = useSyncExternalStore(subscribeMember, readMember, () => null);
  // A name that has since left the roster shouldn't stay selected.
  const member = stored && members.includes(stored) ? stored : null;
  const [tasks, setTasks] = useState<string[]>(() => Array(START_ROWS).fill(""));
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<Sent | null>(null);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const focusRow = useRef<number | null>(null);
  const guard = useInFlight();

  // Focus the row that was just inserted by Enter / "Add task".
  useEffect(() => {
    if (focusRow.current === null) return;
    inputs.current[focusRow.current]?.focus();
    focusRow.current = null;
  });

  function pick(name: string) {
    saveMember(name);
    setSent(null);
  }

  function setTask(i: number, value: string) {
    setTasks((prev) => prev.map((t, idx) => (idx === i ? value : t)));
  }

  function addTask(after?: number) {
    setTasks((prev) => {
      if (prev.length >= MAX_TASKS) return prev;
      const at = after === undefined ? prev.length : after + 1;
      const next = [...prev];
      next.splice(at, 0, "");
      focusRow.current = at;
      return next;
    });
  }

  function removeTask(i: number) {
    setTasks((prev) => (prev.length <= 1 ? [""] : prev.filter((_, idx) => idx !== i)));
  }

  function onRowKey(e: KeyboardEvent<HTMLInputElement>, i: number) {
    if (e.key === "Enter") {
      e.preventDefault(); // don't submit — Enter means "next task"
      addTask(i);
    } else if (e.key === "Backspace" && tasks[i] === "" && tasks.length > 1) {
      e.preventDefault();
      focusRow.current = Math.max(0, i - 1);
      removeTask(i);
    }
  }

  const filled = tasks.filter((t) => t.trim()).length;
  const canSubmit = Boolean(member) && filled > 0 && !loading;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    await guard(async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/commitments", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ member, tasks, note: note.trim() || undefined }),
        });
        const json = await res.json();
        if (!res.ok) {
          setError(json?.error?.message ?? "Could not send your commitments.");
          return;
        }
        setSent({
          member: json.member,
          tasks: json.tasks,
          recipients: json.recipients ?? [],
        });
        setTasks(Array(START_ROWS).fill("")); // ready for tomorrow
        setNote("");
        toast.success("Commitments sent");
      } catch {
        setError("Network error. Please try again.");
      } finally {
        setLoading(false);
      }
    });
  }

  const labelCls =
    "mb-1.5 block font-mono text-xs font-medium uppercase tracking-[0.08em] text-[var(--muted-2)]";
  const inputCls =
    "w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-sm text-[var(--ink)] outline-none transition-colors placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/15";

  return (
    <div className="mx-auto w-full max-w-3xl px-6 py-8">
      {!configured && (
        <div
          className="mb-6 rounded-xl border border-[var(--amber-border)] bg-[var(--amber-tint)] p-4"
          role="status"
        >
          <p className="text-sm text-[var(--amber)]">
            <span className="font-semibold">Email isn&apos;t configured yet.</span> Set{" "}
            <code className="font-mono text-xs">SMTP_HOST</code>,{" "}
            <code className="font-mono text-xs">SMTP_USER</code>,{" "}
            <code className="font-mono text-xs">SMTP_PASS</code> and{" "}
            <code className="font-mono text-xs">COMMITMENTS_TO</code> in the Vercel
            project settings — submissions will fail until then.
          </p>
        </div>
      )}

      <form onSubmit={onSubmit} className="flex flex-col gap-6">
        {/* ── Who's submitting ─────────────────────────────────────────────── */}
        <div>
          <span className={labelCls}>Who are you?</span>
          <div className="flex flex-wrap gap-2">
            {members.map((name) => {
              const active = name === member;
              return (
                <button
                  key={name}
                  type="button"
                  onClick={() => pick(name)}
                  aria-pressed={active}
                  className={`rounded-lg border px-4 py-2 text-sm font-medium transition-colors ${
                    active
                      ? "border-[var(--accent)] bg-[var(--accent-tint)] text-[var(--accent-strong)]"
                      : "border-[var(--border)] bg-[var(--surface)] text-[var(--body)] hover:border-[var(--accent-border)]"
                  }`}
                >
                  {name}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-[var(--muted)]">
            Remembered on this device, so tomorrow you only fill in the tasks.
          </p>
        </div>

        {/* ── The tasks ────────────────────────────────────────────────────── */}
        <div>
          <div className="mb-1.5 flex items-end justify-between">
            <span className={`${labelCls} mb-0`}>Today&apos;s tasks</span>
            <span className="font-mono text-xs text-[var(--muted)]">
              {filled}/{MAX_TASKS}
            </span>
          </div>
          <div className="flex flex-col gap-2">
            {tasks.map((task, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="w-6 shrink-0 text-right font-mono text-xs text-[var(--muted)]">
                  {i + 1}
                </span>
                <input
                  ref={(el) => {
                    inputs.current[i] = el;
                  }}
                  value={task}
                  onChange={(e) => setTask(i, e.target.value)}
                  onKeyDown={(e) => onRowKey(e, i)}
                  maxLength={300}
                  placeholder={i === 0 ? "e.g. finish the payments screen" : "Add another task…"}
                  aria-label={`Task ${i + 1}`}
                  className={inputCls}
                />
                <button
                  type="button"
                  onClick={() => removeTask(i)}
                  aria-label={`Remove task ${i + 1}`}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] transition-colors hover:border-[var(--danger)] hover:text-[var(--danger)]"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path
                      d="M6 6l12 12M18 6L6 18"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() => addTask()}
            disabled={tasks.length >= MAX_TASKS}
            className="mt-2.5 ml-8 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--body)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent-strong)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            + Add task
          </button>
          <p className="mt-2 ml-8 text-xs text-[var(--muted)]">
            Press <kbd className="font-mono">Enter</kbd> to jump to the next task.
          </p>
        </div>

        {/* ── Optional note ────────────────────────────────────────────────── */}
        <div>
          <label className={labelCls} htmlFor="note">
            Note <span className="normal-case tracking-normal">(optional)</span>
          </label>
          <textarea
            id="note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            maxLength={1000}
            placeholder="Blockers, anything the team should know…"
            className={`${inputCls} resize-y`}
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={!canSubmit}
            className="inline-flex w-fit items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-5 py-3 text-sm font-semibold text-white transition-all duration-150 hover:-translate-y-0.5 hover:bg-[var(--accent-strong)] active:translate-y-0 disabled:translate-y-0 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {loading ? "Sending…" : "Submit & send by email"}
          </button>
          {!member && (
            <span className="text-xs text-[var(--muted)]">Pick your name to enable sending.</span>
          )}
        </div>
      </form>

      {error && (
        <div
          className="mt-6 rounded-lg border border-[var(--rust-border)] bg-[var(--rust-tint)] p-4"
          role="alert"
        >
          <p className="text-sm text-[var(--rust)]">{error}</p>
        </div>
      )}

      {sent && (
        <div className="animate-fade-up mt-6 rounded-xl border border-[var(--accent-border)] bg-[var(--accent-tint)] p-5">
          <p className="text-sm font-semibold text-[var(--accent-strong)]">
            Sent — {sent.tasks} task{sent.tasks === 1 ? "" : "s"} for {sent.member}, {today}.
          </p>
          {sent.recipients.length > 0 && (
            <p className="mt-1.5 font-mono text-xs text-[var(--accent-strong)]/80">
              Delivered to {sent.recipients.join(" · ")}
            </p>
          )}
          <p className="mt-2 text-xs text-[var(--muted-2)]">
            The board is clear again — come back tomorrow and send the next list.
          </p>
        </div>
      )}
    </div>
  );
}
