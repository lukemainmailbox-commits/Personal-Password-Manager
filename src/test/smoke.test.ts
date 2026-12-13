import { describe, it, expect } from 'vitest';

describe('Test harness environment', () => {
  it('exposes Web Crypto API (crypto.subtle and crypto.getRandomValues) under jsdom', () => {
    expect(globalThis.crypto).toBeDefined();
    expect(globalThis.crypto.subtle).toBeDefined();
    expect(typeof globalThis.crypto.subtle.deriveKey).toBe('function');
    expect(typeof globalThis.crypto.subtle.encrypt).toBe('function');
    expect(typeof globalThis.crypto.subtle.decrypt).toBe('function');

    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    expect(bytes.some((b) => b !== 0)).toBe(true);
  });
});
