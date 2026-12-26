import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { watchLink } from './watch-link';

/** A page that can be put behind another app and brought back. */
function fakePage() {
  const listeners = new Set<() => void>();
  const page = {
    visibilityState: 'visible' as DocumentVisibilityState,
    addEventListener: (_: string, fn: () => void) => void listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => void listeners.delete(fn),
  };
  return {
    page: page as unknown as Document,
    listeners,
    show(state: DocumentVisibilityState) {
      page.visibilityState = state;
      listeners.forEach((fn) => fn());
    },
  };
}

function start(answers: (boolean | Error)[] = [], minutes = 10) {
  const p = fakePage();
  const check = vi.fn(() => {
    const a = answers.shift() ?? false;
    return a instanceof Error ? Promise.reject(a) : Promise.resolve(a);
  });
  const onConnected = vi.fn();
  const onExpired = vi.fn();
  const stop = watchLink({
    expiresAt: Date.now() + minutes * 60_000,
    check,
    onConnected,
    onExpired,
    page: p.page,
  });
  return { ...p, check, onConnected, onExpired, stop };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('watchLink', () => {
  it('asks every 3 seconds and stops once connected', async () => {
    const w = start([false, true]);
    await vi.advanceTimersByTimeAsync(3000);
    expect(w.check).toHaveBeenCalledTimes(1);
    expect(w.onConnected).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(3000);
    expect(w.onConnected).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(w.check).toHaveBeenCalledTimes(2);
    expect(w.listeners.size).toBe(0);
  });

  it('is quiet while hidden and asks at once on return', async () => {
    const w = start([true]);
    w.show('hidden');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(w.check).not.toHaveBeenCalled();
    w.show('visible');
    await vi.advanceTimersByTimeAsync(0);
    expect(w.onConnected).toHaveBeenCalledTimes(1);
  });

  it('keeps asking after a lost connection', async () => {
    const w = start([new Error('offline'), true]);
    await vi.advanceTimersByTimeAsync(6000);
    expect(w.onConnected).toHaveBeenCalledTimes(1);
  });

  it('says expired after one last check, then stops', async () => {
    const w = start([], 1);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(w.onExpired).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(w.onExpired).toHaveBeenCalledTimes(1);
    const asked = w.check.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(w.check).toHaveBeenCalledTimes(asked);
  });

  it('counts a message sent just before the code expired', async () => {
    const w = start([true], 10);
    w.show('hidden');
    await vi.advanceTimersByTimeAsync(11 * 60_000);
    w.show('visible');
    await vi.advanceTimersByTimeAsync(0);
    expect(w.onConnected).toHaveBeenCalledTimes(1);
    expect(w.onExpired).not.toHaveBeenCalled();
  });

  it('stops when the page is closed', async () => {
    const w = start([true]);
    w.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(w.check).not.toHaveBeenCalled();
  });
});
