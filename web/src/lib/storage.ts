/** Small settings kept on this device only. Private browsing can refuse storage, so failures are ignored. */
export function readStored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`ghini.${key}`);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function writeStored(key: string, value: unknown): void {
  try {
    localStorage.setItem(`ghini.${key}`, JSON.stringify(value));
  } catch {
    // Nothing useful to do: the setting just does not survive a reload.
  }
}
