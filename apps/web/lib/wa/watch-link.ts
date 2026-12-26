export const CHECK_EVERY_MS = 3000;

type PageLike = Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>;

/**
 * While a linking code is on screen: asks every 3 seconds whether the phone is connected, and at
 * once when the person comes back to the page. Stops when connected, when the code has expired
 * (after one last check), or when the returned function is called.
 */
export function watchLink({
  expiresAt,
  check,
  onConnected,
  onExpired,
  page = document,
}: {
  /** This device's clock, in ms. */
  expiresAt: number;
  check: () => Promise<boolean>;
  onConnected: () => void;
  onExpired: () => void;
  page?: PageLike;
}): () => void {
  let stopped = false;
  let checking = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    page.removeEventListener('visibilitychange', look);
  };
  const plan = () => {
    clearTimeout(timer);
    timer = setTimeout(look, Math.max(0, Math.min(CHECK_EVERY_MS, expiresAt - Date.now())));
  };
  async function look() {
    // Hidden: coming back starts it again.
    if (stopped || checking || page.visibilityState !== 'visible') return;
    clearTimeout(timer);
    checking = true;
    const expired = Date.now() >= expiresAt;
    // No signal: ask again next time.
    const connected = await check().catch(() => false);
    checking = false;
    if (stopped) return;
    if (connected || expired) {
      stop();
      if (connected) onConnected();
      else onExpired();
      return;
    }
    plan();
  }

  page.addEventListener('visibilitychange', look);
  plan();
  return stop;
}
