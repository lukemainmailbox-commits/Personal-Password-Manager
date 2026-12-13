import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  generatePassword,
  DEFAULT_PASSWORD_OPTIONS,
  CHAR_SETS,
} from '../passwordGen';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('generatePassword (CSPRNG)', () => {
  it('generates a password of the exact requested length', () => {
    for (const length of [8, 16, 32, 64]) {
      const pw = generatePassword({ ...DEFAULT_PASSWORD_OPTIONS, length });
      expect(pw).toHaveLength(length);
    }
  });

  it('respects enabled character sets and excludes disabled sets', () => {
    const digitsOnly = generatePassword({
      length: 40,
      lowercase: false,
      uppercase: false,
      digits: true,
      symbols: false,
    });
    expect(digitsOnly).toMatch(/^[0-9]{40}$/);

    const lettersOnly = generatePassword({
      length: 50,
      lowercase: true,
      uppercase: true,
      digits: false,
      symbols: false,
    });
    expect(lettersOnly).toMatch(/^[a-zA-Z]{50}$/);

    const noSymbols = generatePassword({
      length: 50,
      lowercase: true,
      uppercase: true,
      digits: true,
      symbols: false,
    });
    expect(noSymbols).toMatch(/^[a-zA-Z0-9]{50}$/);
  });

  it('guarantees at least one character from each enabled set when length >= enabledSetCount', () => {
    for (let i = 0; i < 25; i++) {
      const pw = generatePassword({
        length: 4,
        lowercase: true,
        uppercase: true,
        digits: true,
        symbols: true,
      });
      expect(pw).toHaveLength(4);
      expect([...pw].some((ch) => CHAR_SETS.lowercase.includes(ch))).toBe(true);
      expect([...pw].some((ch) => CHAR_SETS.uppercase.includes(ch))).toBe(true);
      expect([...pw].some((ch) => CHAR_SETS.digits.includes(ch))).toBe(true);
      expect([...pw].some((ch) => CHAR_SETS.symbols.includes(ch))).toBe(true);
    }
  });

  it('throws when length < 1 or all character sets are disabled', () => {
    expect(() =>
      generatePassword({ ...DEFAULT_PASSWORD_OPTIONS, length: 0 }),
    ).toThrow();
    expect(() =>
      generatePassword({ ...DEFAULT_PASSWORD_OPTIONS, length: -5 }),
    ).toThrow();
    expect(() =>
      generatePassword({
        length: 16,
        lowercase: false,
        uppercase: false,
        digits: false,
        symbols: false,
      }),
    ).toThrow();
  });

  it('uses crypto.getRandomValues and never calls Math.random', () => {
    const getRandomValuesSpy = vi.spyOn(globalThis.crypto, 'getRandomValues');
    const mathRandomSpy = vi.spyOn(Math, 'random');

    const pw = generatePassword({ ...DEFAULT_PASSWORD_OPTIONS, length: 24 });
    expect(pw).toHaveLength(24);
    expect(getRandomValuesSpy).toHaveBeenCalled();
    expect(mathRandomSpy).not.toHaveBeenCalled();
  });

  it('produces distinct passwords on repeated calls', () => {
    const set = new Set<string>();
    for (let i = 0; i < 10; i++) {
      set.add(generatePassword(DEFAULT_PASSWORD_OPTIONS));
    }
    expect(set.size).toBe(10);
  });
});
