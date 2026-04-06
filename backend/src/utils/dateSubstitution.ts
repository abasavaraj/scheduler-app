/**
 * Resolves {{DATE_VAR}} tokens in a JSON payload template string.
 *
 * ── Watermark variables (datetime-precision for gap-free incremental processing) ──
 *   {{WATERMARK}}      — ISO datetime of the last successful run (e.g. 2026-02-27T14:30:00.000Z)
 *                        Falls back to yesterday midnight UTC when no run has succeeded yet.
 *   {{WATERMARK_DATE}} — Date-only version of the watermark (YYYY-MM-DD).
 *                        Use when the target API only accepts date strings.
 *   {{WATERMARK_TS}}   — Alias for {{WATERMARK}} (backward compatibility).
 *
 * ── Current-run variables ──
 *   {{NOW}}            — ISO datetime of the current execution trigger.
 *                        Using {{WATERMARK}} as "since" and {{NOW}} as "until" creates
 *                        a perfectly contiguous, no-gap processing window: each run's
 *                        "until" becomes the next run's "since" after success.
 *   {{NOW_DATE}}       — Date of the current execution (alias for {{TODAY}}).
 *
 * ── Calendar variables ──
 *   {{TODAY}}          — Current date (YYYY-MM-DD)
 *   {{YESTERDAY}}      — Yesterday (YYYY-MM-DD)
 *   {{START_OF_MONTH}} — First day of current month
 *   {{END_OF_MONTH}}   — Last day of current month
 *   {{START_OF_WEEK}}  — Monday of current week
 *   {{END_OF_WEEK}}    — Sunday of current week
 */

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function formatDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Format using UTC components — for watermark which is stored as a UTC ISO timestamp. */
function formatDateUTC(d: Date): string {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export interface DateSubstitutionContext {
  /**
   * ISO timestamp of the last successful execution (scheduler.lastSuccessAt).
   * When provided, {{WATERMARK}} / {{WATERMARK_TS}} resolve to this value.
   * When omitted, they fall back to yesterday midnight UTC.
   */
  lastSuccessAt?: string | null;
  /**
   * ISO timestamp of the current execution trigger.
   * Used for {{NOW}} — lets users write:
   *   "since": "{{WATERMARK}}", "until": "{{NOW}}"
   * so each run's window is perfectly contiguous with the previous one.
   */
  triggeredAt?: string;
}

export function resolveDateVariables(
  template: string,
  context: DateSubstitutionContext = {}
): string {
  const now = new Date();

  // Current execution time — {{NOW}} resolves to this
  const nowTs = context.triggeredAt ? new Date(context.triggeredAt) : now;

  // Calendar dates in local timezone (matching Lambda / server timezone)
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);

  const startOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  const endOfMonth   = new Date(today.getFullYear(), today.getMonth() + 1, 0);

  const dayOfWeek    = today.getDay();
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const startOfWeek  = new Date(today);
  startOfWeek.setDate(today.getDate() + diffToMonday);
  const endOfWeek    = new Date(startOfWeek);
  endOfWeek.setDate(startOfWeek.getDate() + 6);

  // Watermark — last successful checkpoint.
  // Default: yesterday midnight UTC so the first-ever run covers the previous day.
  const watermarkTs: Date = context.lastSuccessAt
    ? new Date(context.lastSuccessAt)
    : new Date(Date.UTC(
        yesterday.getFullYear(),
        yesterday.getMonth(),
        yesterday.getDate(),
      ));

  const variables: Record<string, string> = {
    // ── Calendar ────────────────────────────────────────────────────────────
    TODAY:          formatDate(today),
    YESTERDAY:      formatDate(yesterday),
    START_OF_MONTH: formatDate(startOfMonth),
    END_OF_MONTH:   formatDate(endOfMonth),
    START_OF_WEEK:  formatDate(startOfWeek),
    END_OF_WEEK:    formatDate(endOfWeek),

    // ── Watermark ───────────────────────────────────────────────────────────
    // Full ISO datetime — use as "since" for gap-free incremental processing
    WATERMARK:      watermarkTs.toISOString(),
    // Date-only watermark — for APIs that only accept YYYY-MM-DD
    WATERMARK_DATE: formatDateUTC(watermarkTs),
    // Alias kept for backward compatibility
    WATERMARK_TS:   watermarkTs.toISOString(),

    // ── Current run ─────────────────────────────────────────────────────────
    // ISO datetime of this trigger — use as "until" to pair with {{WATERMARK}}
    NOW:            nowTs.toISOString(),
    // Current date — alias for TODAY, for symmetry with {{NOW}}
    NOW_DATE:       formatDate(today),
  };

  return template.replace(/\{\{([A-Z_]+)\}\}/g, (match, key) => {
    return variables[key] ?? match;
  });
}
