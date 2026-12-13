/**
 * Remembers the CCs the app just wrote, so the pedal's echo of its own traffic
 * is not mistaken for a user change on the unit.
 */
const ECHO_WINDOW_MS = 300;
const resent = new Map<string, number>();

function key(cc: number, value: number): string {
  return `${cc}:${value}`;
}

export function recordOutboundCc(cc: number, value: number): void {
  const now = Date.now();
  resent.set(key(cc, value), now);

  for (const [entry, at] of resent) {
    if (now - at > ECHO_WINDOW_MS) resent.delete(entry);
  }
}

export function isRecentEcho(cc: number, value: number): boolean {
  const at = resent.get(key(cc, value));
  return at !== undefined && Date.now() - at <= ECHO_WINDOW_MS;
}

export function resetEchoGuard(): void {
  resent.clear();
}
