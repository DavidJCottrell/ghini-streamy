import { useQuery } from '@tanstack/react-query';
import { meQuery } from '../api/queries';
import type { User } from '../api/types';

/** The signed-in person. Only for screens behind sign-in, where there always is one. */
export function useMe(): User {
  const { data } = useQuery(meQuery);
  if (!data) throw new Error('useMe was used outside the signed-in part of the app');
  return data;
}
