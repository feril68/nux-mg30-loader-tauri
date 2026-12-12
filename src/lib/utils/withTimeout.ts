export class TimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TimeoutError";
  }
}

/**
 * Resolves with `operation`, or rejects with a `TimeoutError` after `ms`.
 *
 * The timer is always cleared, so a fast operation does not leave a pending
 * timer behind. The underlying operation keeps running when the deadline wins:
 * there is no way to cancel work that already crossed the IPC boundary, so callers
 * must treat a timeout as "unknown outcome", not "stopped".
 */
export async function withTimeout<T>(
  operation: Promise<T>,
  ms: number,
  message: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    return await Promise.race([
      operation,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new TimeoutError(message)), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
