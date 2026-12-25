import type { LiveEvent } from './api/schemas.js';

type Listener = (event: LiveEvent) => void;

/** Passes live updates to connected apps. */
export class Events {
  private readonly listeners = new Map<Listener, string>();
  private readonly pending = new Map<string, NodeJS.Timeout>();

  subscribe(userId: string, listener: Listener): () => void {
    this.listeners.set(listener, userId);
    return () => this.listeners.delete(listener);
  }

  send(userIds: string[], event: LiveEvent): void {
    for (const [listener, userId] of this.listeners) if (userIds.includes(userId)) listener(event);
  }

  /** A scan can change hundreds of titles, so these are sent at most once a second. */
  announce(type: 'library.changed' | 'review.changed'): void {
    if (this.pending.has(type)) return;
    const timer = setTimeout(() => {
      this.pending.delete(type);
      for (const listener of this.listeners.keys()) listener({ type });
    }, 1000);
    timer.unref();
    this.pending.set(type, timer);
  }
}
