import type { User } from '../../api/types';
import { readStored, writeStored } from '../../lib/storage';

export interface Person {
  username: string;
  displayName: string;
}

const KEY = 'people';
/** The screen is split in two, one half each. */
const REMEMBERED = 2;

/** People who have signed in on this device, so that switching only needs a password. */
export const rememberedPeople = (): Person[] => readStored<Person[]>(KEY, []);

export function rememberPerson({ username, displayName }: User): void {
  const others = rememberedPeople().filter((person) => person.username !== username);
  writeStored(KEY, [{ username, displayName }, ...others].slice(0, REMEMBERED));
}
