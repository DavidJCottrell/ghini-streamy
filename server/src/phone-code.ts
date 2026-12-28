import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * The six-digit codes that a phone shows, as in RFC 6238. Every authenticator app, and the Passwords
 * app on an iPhone, makes them from a shared secret and the time.
 */
const STEP_SECONDS = 30;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function newSecret(): string {
  // 20 bytes is what the standard recommends, and it fills whole letters exactly.
  let bits = '';
  for (const byte of randomBytes(20)) bits += byte.toString(2).padStart(8, '0');
  return bits.replace(/.{5}/g, (five) => ALPHABET[Number.parseInt(five, 2)]!);
}

function decode(secret: string): Buffer {
  const bits = [...secret].map((letter) => ALPHABET.indexOf(letter).toString(2).padStart(5, '0')).join('');
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
}

export const currentStep = (): number => Math.floor(Date.now() / 1000 / STEP_SECONDS);

export function codeAt(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hash = createHmac('sha1', decode(secret)).update(counter).digest();
  const number = hash.readUInt32BE(hash[hash.length - 1]! & 15) & 0x7fffffff;
  return String(number % 1_000_000).padStart(6, '0');
}

/**
 * Which moment a code belongs to, or null when it is wrong. Codes just before and after now also
 * count, for a slow typist or a clock that is slightly off. Codes up to `usedStep` were used already.
 */
export function matchingStep(secret: string, code: string, usedStep: number): number | null {
  const typed = Buffer.from(code.replace(/\D/g, ''));
  const now = currentStep();
  for (const step of [now, now - 1, now + 1]) {
    const right = Buffer.from(codeAt(secret, step));
    if (step > usedStep && typed.length === right.length && timingSafeEqual(typed, right)) return step;
  }
  return null;
}

/** Opens the Passwords app on an iPhone, and is also what the square barcode holds. */
export const setupLink = (secret: string, username: string): string =>
  `otpauth://totp/GhiniStreamy:${encodeURIComponent(username)}?secret=${secret}&issuer=GhiniStreamy`;
