export async function acquireStudyWriterLock(sessionId: string, onAvailability: (available: boolean) => void) {
  if (typeof navigator === "undefined" || !("locks" in navigator)) {
    onAvailability(true);
    return () => undefined;
  }
  let release: (() => void) | undefined;
  let acquired = false;
  const held = new Promise<void>((resolve) => { release = resolve; });
  const request = navigator.locks.request(`cospace-study-writer-${sessionId}`, { ifAvailable: true }, async (lock) => {
    acquired = Boolean(lock);
    onAvailability(acquired);
    if (lock) await held;
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  return () => {
    if (acquired) release?.();
    void request.catch(() => undefined);
  };
}
