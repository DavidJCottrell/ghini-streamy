import { type PointerEvent, useRef, useState } from 'react';

/** Letting go past this distance, or flicking this fast, decides. */
const FAR_ENOUGH_PX = 80;
const FAST_ENOUGH_PX_PER_MS = 0.6;
const FLICK_MIN_PX = 30;
/** Moving less than this is a tap. */
const TAP_PX = 8;

export function swipeDirection(distance: number, milliseconds: number): 'left' | 'right' | null {
  const size = Math.abs(distance);
  const flicked = size >= FLICK_MIN_PX && size / Math.max(1, milliseconds) >= FAST_ENOUGH_PX_PER_MS;
  if (size <= FAR_ENOUGH_PX && !flicked) return null;
  return distance > 0 ? 'right' : 'left';
}

/** Follows a finger or mouse sideways. */
export function useDrag(onSwipe: (direction: 'left' | 'right') => void, onTap: () => void) {
  const start = useRef<{ x: number; at: number; pointer: number } | null>(null);
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);

  const cancel = () => {
    start.current = null;
    setDragging(false);
    setOffset(0);
  };

  return {
    offset,
    dragging,
    handlers: {
      onPointerDown: (event: PointerEvent) => {
        if (start.current || event.button !== 0) return;
        start.current = { x: event.clientX, at: event.timeStamp, pointer: event.pointerId };
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragging(true);
      },
      onPointerMove: (event: PointerEvent) => {
        if (start.current?.pointer === event.pointerId) setOffset(event.clientX - start.current.x);
      },
      onPointerUp: (event: PointerEvent) => {
        if (start.current?.pointer !== event.pointerId) return;
        const distance = event.clientX - start.current.x;
        const direction = swipeDirection(distance, event.timeStamp - start.current.at);
        if (!direction) {
          cancel();
          if (Math.abs(distance) < TAP_PX) onTap();
          return;
        }
        start.current = null;
        setDragging(false);
        onSwipe(direction);
      },
      onPointerCancel: cancel,
    },
  };
}
