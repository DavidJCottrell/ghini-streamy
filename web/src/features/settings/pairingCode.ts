export const CODE_LENGTH = 6;

/** Whatever was typed or pasted, as the TV shows it: capitals and digits only. */
export function cleanCode(text: string): string {
  return text
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, CODE_LENGTH);
}
