import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { useWarningNotice } from '../src/features/player/warnings';

afterEach(() => vi.useRealTimers());

const marks = [{ name: 'A dog dies', seconds: 600, untilSeconds: null }];

test('announces a warning two minutes ahead, once, and again after going back', () => {
  vi.useFakeTimers();
  const { result, rerender } = renderHook((time) => useWarningNotice(time, marks), { initialProps: 0 });
  expect(result.current).toEqual([]);
  rerender(479);
  expect(result.current).toEqual([]);
  rerender(480);
  expect(result.current).toEqual(marks);
  act(() => vi.advanceTimersByTime(12_000));
  expect(result.current).toEqual([]);
  rerender(500);
  expect(result.current).toEqual([]);
  rerender(100);
  rerender(610);
  expect(result.current).toEqual(marks);
  // Skipping past it takes the notice away at once.
  rerender(700);
  expect(result.current).toEqual([]);
});
