/** Meta's customer service window: free-form replies are allowed for 24h after the customer's last message. */
export const SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Returns true if free-form (non-template) messaging is still allowed, i.e. the
 * customer's last inbound message is less than 24 hours old.
 *
 * Exactly 24h counts as closed. An invalid date is treated as closed.
 * `now` is injectable for deterministic tests.
 */
export function isInside24HourWindow(lastInboundTimestamp: Date, now: Date = new Date()): boolean {
  const lastInbound = lastInboundTimestamp.getTime();
  if (Number.isNaN(lastInbound)) {
    return false;
  }
  return now.getTime() - lastInbound < SERVICE_WINDOW_MS;
}

/** When the window closes for a given last-inbound timestamp (stored as `windowExpiresAt`). */
export function computeWindowExpiresAt(lastInboundTimestamp: Date): Date {
  return new Date(lastInboundTimestamp.getTime() + SERVICE_WINDOW_MS);
}

/** Window check based on a stored expiry timestamp. A null expiry means the customer never wrote in. */
export function isWindowOpen(windowExpiresAt: Date | null, now: Date = new Date()): boolean {
  if (!windowExpiresAt || Number.isNaN(windowExpiresAt.getTime())) {
    return false;
  }
  return windowExpiresAt.getTime() > now.getTime();
}