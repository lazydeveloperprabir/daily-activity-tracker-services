const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function parseDate(value) {
  if (typeof value !== "string" || !DATE_RE.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

export function formatDate(date) {
  return date.toISOString().slice(0, 10);
}

export function addDays(date, days) {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

export function todayUtcDate() {
  return parseDate(new Date().toISOString().slice(0, 10));
}

/** Inclusive day index (1-based) of `day` inside the activity window, or null. */
export function dayIndex(activity, day) {
  const start = activity.startDate;
  const endExclusive = addDays(start, activity.repeatDays);
  if (day < start || day >= endExclusive) return null;
  const diff = Math.round((day.getTime() - start.getTime()) / 86400000);
  return diff + 1;
}
