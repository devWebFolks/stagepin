// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { watchLive } from '../src/live';

let hidden = false;
let stop: () => void;
const refresh = vi.fn(() => Promise.resolve());

beforeEach(() => {
  vi.useFakeTimers();
  hidden = false;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  refresh.mockReset().mockImplementation(() => Promise.resolve());
  stop = watchLive(refresh);
});
afterEach(() => {
  stop();
  vi.useRealTimers();
});

const back = () => {
  hidden = false;
  document.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(new Event('focus'));
};

describe('watchLive', () => {
  it('refreshes every 15 seconds while the tab is visible, not while it is hidden', async () => {
    await vi.advanceTimersByTimeAsync(30_000);
    expect(refresh).toHaveBeenCalledTimes(2);
    hidden = true;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('refreshes once, at once, on coming back to a tab that is no longer fresh', async () => {
    hidden = true;
    await vi.advanceTimersByTimeAsync(5_000);
    back();
    expect(refresh).not.toHaveBeenCalled();
    hidden = true;
    await vi.advanceTimersByTimeAsync(20_000);
    back();
    await vi.advanceTimersByTimeAsync(0);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('asks less often the longer the page is left alone, and catches up on the first touch', async () => {
    const during = async (ms: number) => {
      const before = refresh.mock.calls.length;
      await vi.advanceTimersByTimeAsync(ms);
      return refresh.mock.calls.length - before;
    };
    expect(await during(60_000)).toBeLessThanOrEqual(4);
    expect(await during(2 * 60_000)).toBeLessThanOrEqual(4);
    expect(await during(7 * 60_000)).toBeLessThanOrEqual(7);
    // Slowed down: the last refresh was a while ago, so a move brings the page up to date.
    stop();
    stop = watchLive(refresh);
    await vi.advanceTimersByTimeAsync(4 * 60_000);
    const slow = refresh.mock.calls.length;
    while (refresh.mock.calls.length === slow) await vi.advanceTimersByTimeAsync(1_000);
    await vi.advanceTimersByTimeAsync(30_000);
    const before = refresh.mock.calls.length;
    expect(before).toBe(slow + 1);
    window.dispatchEvent(new Event('pointermove'));
    expect(refresh).toHaveBeenCalledTimes(before + 1);
    await vi.advanceTimersByTimeAsync(0);
    window.dispatchEvent(new Event('pointermove'));
    expect(refresh).toHaveBeenCalledTimes(before + 1);
  });

  it('keeps to a slower pace when given one', async () => {
    stop();
    stop = watchLive(refresh, 60_000);
    for (let i = 0; i < 12; i++) {
      window.dispatchEvent(new Event('pointermove'));
      await vi.advanceTimersByTimeAsync(10_000);
    }
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('pauses when nobody uses the page and resumes on the first move', async () => {
    await vi.advanceTimersByTimeAsync(11 * 60_000);
    const calls = refresh.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(refresh).toHaveBeenCalledTimes(calls);
    window.dispatchEvent(new Event('pointermove'));
    expect(refresh).toHaveBeenCalledTimes(calls + 1);
  });

  it('never runs two at a time, and carries on after a failure', async () => {
    let fail: (err: Error) => void = () => undefined;
    refresh.mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
    await vi.advanceTimersByTimeAsync(45_000);
    expect(refresh).toHaveBeenCalledTimes(1);
    fail(new Error('offline'));
    await vi.advanceTimersByTimeAsync(15_000);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('stops', async () => {
    stop();
    back();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(refresh).not.toHaveBeenCalled();
  });
});
