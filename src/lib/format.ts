/** Joins class names, skipping falsy values. */
export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(" ");
}

const DAY_MS = 86_400_000;

const timeFormatter = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const weekdayFormatter = new Intl.DateTimeFormat(undefined, { weekday: "short" });
const shortDateFormatter = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });
const dateWithYearFormatter = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  year: "numeric",
});
const longDateFormatter = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
});

function toDate(iso: string | null | undefined): Date | null {
  if (!iso) {
    return null;
  }
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Whole calendar days between `date` and `now` (0 = today, 1 = yesterday). Rounded to survive DST shifts. */
function dayDiff(date: Date, now: Date): number {
  return Math.round((startOfDay(now) - startOfDay(date)) / DAY_MS);
}

/** "10:42 AM" - used inside message bubbles. */
export function formatMessageTime(iso: string | null | undefined): string {
  const date = toDate(iso);
  return date ? timeFormatter.format(date) : "";
}

/** Inbox timestamp: time today, "Yesterday", weekday this week, otherwise a short date. */
export function formatListTimestamp(iso: string | null | undefined, now: Date = new Date()): string {
  const date = toDate(iso);
  if (!date) {
    return "";
  }
  const diff = dayDiff(date, now);
  if (diff <= 0) {
    return timeFormatter.format(date);
  }
  if (diff === 1) {
    return "Yesterday";
  }
  if (diff < 7) {
    return weekdayFormatter.format(date);
  }
  return date.getFullYear() === now.getFullYear()
    ? shortDateFormatter.format(date)
    : dateWithYearFormatter.format(date);
}

/** Divider label inside a thread: "Today", "Yesterday", or "Sat, 8 Nov 2026". */
export function formatDayLabel(iso: string | null | undefined, now: Date = new Date()): string {
  const date = toDate(iso);
  if (!date) {
    return "";
  }
  const diff = dayDiff(date, now);
  if (diff <= 0) {
    return "Today";
  }
  if (diff === 1) {
    return "Yesterday";
  }
  return longDateFormatter.format(date);
}

/** True when both timestamps fall on the same local calendar day (used for day dividers). */
export function isSameDay(a: string | null | undefined, b: string | null | undefined): boolean {
  const dateA = toDate(a);
  const dateB = toDate(b);
  if (!dateA || !dateB) {
    return false;
  }
  return startOfDay(dateA) === startOfDay(dateB);
}

/** Friendly phone display. Falls back to "+<digits>" for numbers we have no pattern for. */
export function formatPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  if (digits.length === 11 && digits.startsWith("1")) {
    return `+1 (${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
  }
  return digits ? `+${digits}` : phone;
}

/** Customer name for display; falls back to the formatted phone when the "name" is just a number. */
export function getDisplayName(name: string, phone: string): string {
  const trimmed = name.trim();
  if (trimmed !== "" && /[^\d+\s]/.test(trimmed)) {
    return trimmed;
  }
  return formatPhone(phone || trimmed);
}

/** Up to two initials for avatars; "#" for number-only names. */
export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return "?";
  }
  const first = Array.from(parts[0])[0] ?? "?";
  if (parts.length === 1) {
    return /[0-9+\-_.()]/.test(first) ? "#" : first.toUpperCase();
  }
  const last = Array.from(parts[parts.length - 1])[0] ?? "";
  return `${first}${last}`.toUpperCase();
}

const AVATAR_TONES = [
  "bg-rose-100 text-rose-700",
  "bg-amber-100 text-amber-700",
  "bg-emerald-100 text-emerald-700",
  "bg-sky-100 text-sky-700",
  "bg-violet-100 text-violet-700",
  "bg-fuchsia-100 text-fuchsia-700",
  "bg-teal-100 text-teal-700",
  "bg-indigo-100 text-indigo-700",
] as const;

/** Stable avatar colour classes for a customer, so the same person always gets the same colour. */
export function avatarTone(seed: string): string {
  let hash = 5381;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 33 + seed.charCodeAt(index)) >>> 0;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

export interface WindowState {
  open: boolean;
  /** "5h 12m left", "42m left", "<1m left" or "Window closed". */
  label: string;
}

/** Live label for the 24h customer service window. */
export function formatWindowRemaining(
  windowExpiresAt: string | null | undefined,
  now: Date = new Date()
): WindowState {
  const expires = toDate(windowExpiresAt);
  if (!expires) {
    return { open: false, label: "Window closed" };
  }
  const remaining = expires.getTime() - now.getTime();
  if (remaining <= 0) {
    return { open: false, label: "Window closed" };
  }
  const hours = Math.floor(remaining / 3_600_000);
  const minutes = Math.floor((remaining % 3_600_000) / 60_000);
  if (hours > 0) {
    return { open: true, label: `${hours}h ${minutes}m left` };
  }
  if (minutes > 0) {
    return { open: true, label: `${minutes}m left` };
  }
  return { open: true, label: "<1m left" };
}

/** "99+" for large unread counts so badges never overflow. */
export function formatUnread(count: number): string {
  return count > 99 ? "99+" : String(count);
}

export function truncate(text: string, maxLength: number): string {
  if (text.length <= maxLength) {
    return text;
  }
  return `${text.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}