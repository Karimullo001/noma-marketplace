const recentCallbacks = new Map<string, number>();

/**
 * Prevents accidental double-tap on inline buttons within windowMs (default 3000ms).
 * Returns true if this callback is fresh, false if it's a duplicate tap.
 */
export function claimCallbackTap(
  chatId: string | number,
  messageId: number | undefined,
  data: string | undefined,
  windowMs = 3000
): boolean {
  if (!messageId || !data) return true;
  const key = `${chatId}:${messageId}:${data}`;
  const now = Date.now();
  const prev = recentCallbacks.get(key);
  if (prev && now - prev < windowMs) {
    return false;
  }
  recentCallbacks.set(key, now);
  if (recentCallbacks.size > 500) {
    for (const [k, ts] of Array.from(recentCallbacks.entries())) {
      if (now - ts > windowMs) recentCallbacks.delete(k);
    }
  }
  return true;
}
