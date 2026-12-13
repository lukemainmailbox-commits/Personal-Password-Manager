import { describe, it, expect } from 'vitest';
import { bytesToBase64, base64ToBytes } from '../encoding';

describe('base64 encoding helpers', () => {
  it('round-trips arbitrary binary bytes 0..255', () => {
    const allBytes = new Uint8Array(256);
    for (let i = 0; i < 256; i++) {
      allBytes[i] = i;
    }
    const encoded = bytesToBase64(allBytes);
    expect(typeof encoded).toBe('string');
    const decoded = base64ToBytes(encoded);
    expect(decoded).toEqual(allBytes);
  });

  it('round-trips empty Uint8Array', () => {
    const empty = new Uint8Array(0);
    expect(base64ToBytes(bytesToBase64(empty))).toEqual(empty);
  });

  it('round-trips random 32-byte salt and 12-byte iv sizes', () => {
    const salt = new Uint8Array(32);
    crypto.getRandomValues(salt);
    expect(base64ToBytes(bytesToBase64(salt))).toEqual(salt);

    const iv = new Uint8Array(12);
    crypto.getRandomValues(iv);
    expect(base64ToBytes(bytesToBase64(iv))).toEqual(iv);
  });

  it('throws on invalid base64 input', () => {
    expect(() => base64ToBytes('%%%not-base64%%%')).toThrow();
  });
});
