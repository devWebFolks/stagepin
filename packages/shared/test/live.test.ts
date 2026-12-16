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

  it('refreshes once, at once, on coming back to the tab', async () => {
    hidden = true;
    await vi.advanceTimersByTimeAsync(5_000);
    back();
    await vi.advanceTimersByTimeAsync(0);
    expect(refresh).toHaveBeenCalledTimes(1);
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
