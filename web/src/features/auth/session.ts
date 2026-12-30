import { useMutation, useQueryClient } from '@tanstack/react-query';
import { client, unwrap } from '../../api/client';
import { keys } from '../../api/queries';
import type { User } from '../../api/types';
import { rememberPerson } from './people';

/** A name for this device, so it can be recognised in the list of signed-in devices. */
export function deviceName(userAgent = navigator.userAgent): string {
  const device = [
    [/iPhone/, 'iPhone'],
    [/iPad/, 'iPad'],
    [/Android/, 'Android'],
    [/Macintosh/, 'Mac'],
    [/Windows/, 'Windows'],
    [/Linux/, 'Linux'],
  ].find(([pattern]) => (pattern as RegExp).test(userAgent))?.[1];
  const browser = [
    [/Edg\//, 'Edge'],
    [/Firefox\/|FxiOS/, 'Firefox'],
    [/Chrome\/|CriOS/, 'Chrome'],
    [/Safari\//, 'Safari'],
  ].find(([pattern]) => (pattern as RegExp).test(userAgent))?.[1];
  return [browser, device].filter(Boolean).join(' on ') || 'Web browser';
}

/** Forgets everything about whoever was signed in before, so nobody sees another person's progress. */
function useStartSession() {
  const queryClient = useQueryClient();
  return (user: User | null) => {
    if (user) rememberPerson(user);
    queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== keys.me[0] });
    queryClient.setQueryData(keys.me, user);
  };
}

export function useSignIn() {
  const startSession = useStartSession();
  return useMutation({
    mutationFn: (body: { username: string; password: string }) =>
      unwrap(
        client.POST('/api/v1/auth/login', { body: { ...body, client: 'web', deviceName: deviceName() } }),
      ),
    onSuccess: ({ user }) => startSession(user),
  });
}

/** Asks for an account. Nobody is signed in by it: an admin has to approve it first. */
export function useRequestAccount() {
  return useMutation({
    mutationFn: (body: { username: string; displayName: string; password: string }) =>
      unwrap(client.POST('/api/v1/signups', { body })),
  });
}

export function useSetup() {
  const startSession = useStartSession();
  return useMutation({
    mutationFn: (body: { username: string; displayName: string; password: string }) =>
      unwrap(client.POST('/api/v1/setup', { body })),
    onSuccess: ({ user }) => startSession(user),
  });
}

export function useSignOut() {
  const startSession = useStartSession();
  return useMutation({
    mutationFn: () => unwrap(client.POST('/api/v1/auth/logout')),
    onSuccess: () => startSession(null),
  });
}
