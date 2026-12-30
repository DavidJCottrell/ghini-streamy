import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { keys } from '../api/queries';
import type { LiveEvent, SwipeRound } from '../api/types';
import { announceMatch } from '../features/swipe/matchAnnouncer';
import { storeRound } from '../features/swipe/rounds';

const LONGEST_WAIT = 30_000;

export function applyLiveEvent(queryClient: QueryClient, event: LiveEvent): void {
  switch (event.type) {
    case 'groups.changed':
      // Being added to or removed from a group can change everything this device shows.
      void queryClient.invalidateQueries({ queryKey: keys.groups });
      void queryClient.invalidateQueries({ queryKey: keys.swipe });
      void queryClient.invalidateQueries({ queryKey: keys.library });
      void queryClient.invalidateQueries({ queryKey: keys.warnings });
      break;
    case 'signups.changed':
      void queryClient.invalidateQueries({ queryKey: keys.signups });
      // Approving someone adds them to the list of people.
      void queryClient.invalidateQueries({ queryKey: keys.users });
      break;
    case 'library.changed':
      void queryClient.invalidateQueries({ queryKey: keys.library });
      void queryClient.invalidateQueries({ queryKey: keys.status });
      break;
    case 'swipe.round':
      storeRound(queryClient, event.round);
      void queryClient.invalidateQueries({ queryKey: [...keys.swipe, 'rounds'] });
      void queryClient.invalidateQueries({ queryKey: keys.matches(event.round.id) });
      if (event.round.group) {
        void queryClient.invalidateQueries({ queryKey: keys.groupMatches(event.round.group.id) });
      }
      break;
    case 'swipe.match':
      announceMatch({
        roundId: event.roundId,
        movie: event.movie,
        people: queryClient.getQueryData<SwipeRound>(keys.round(event.roundId))?.participants.length,
      });
      void queryClient.invalidateQueries({ queryKey: keys.matches(event.roundId) });
      break;
  }
}

/** Listens to the server for as long as someone is signed in. */
export function useLiveUpdates(): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    let source: EventSource | undefined;
    let timer: number | undefined;
    let failures = 0;
    let missedEvents = false;

    const connect = () => {
      source = new EventSource('/api/v1/events');
      source.onopen = () => {
        failures = 0;
        // Events sent while disconnected are not repeated, so fetch again instead.
        if (missedEvents) {
          void queryClient.invalidateQueries({ queryKey: keys.library });
          void queryClient.invalidateQueries({ queryKey: keys.swipe });
          void queryClient.invalidateQueries({ queryKey: keys.groups });
          void queryClient.invalidateQueries({ queryKey: keys.signups });
        }
        missedEvents = false;
      };
      source.onmessage = (message) => {
        applyLiveEvent(queryClient, JSON.parse(message.data) as LiveEvent);
      };
      source.onerror = () => {
        missedEvents = true;
        // The browser reconnects by itself after a dropped connection, but gives up after an error answer.
        if (source?.readyState !== EventSource.CLOSED) return;
        failures += 1;
        timer = window.setTimeout(connect, Math.min(LONGEST_WAIT, 1000 * 2 ** failures));
      };
    };

    connect();
    return () => {
      window.clearTimeout(timer);
      source?.close();
    };
  }, [queryClient]);
}
