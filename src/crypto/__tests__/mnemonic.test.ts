import { describe, it, expect } from 'vitest';
import {
  generateSeedPhrase,
  normalizeSeedPhrase,
  validateSeedPhrase,
  pickVerificationIndices,
} from '../mnemonic';

// Standard BIP-39 12-word English test vector (all-zero entropy)
const VALID_12_WORDS =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

describe('generateSeedPhrase', () => {
  it('returns exactly 12 space-separated lowercase English BIP-39 words', () => {
    const phrase = generateSeedPhrase();
    const words = phrase.split(' ');
    expect(words).toHaveLength(12);
    expect(phrase).toBe(phrase.toLowerCase());
    expect(validateSeedPhrase(phrase)).toEqual({ valid: true });
  });

  it('produces two different phrases on consecutive calls', () => {
    const p1 = generateSeedPhrase();
    const p2 = generateSeedPhrase();
    expect(p1).not.toBe(p2);
  });
});

describe('normalizeSeedPhrase', () => {
  it('trims, lowercases, and collapses all whitespace to single spaces', () => {
    expect(normalizeSeedPhrase('  Word1   WORD2\nWord3\t')).toBe('word1 word2 word3');
    expect(normalizeSeedPhrase('   ')).toBe('');
  });
});

describe('validateSeedPhrase', () => {
  it('returns { valid: true } for a valid 12-word phrase including messy whitespace and casing', () => {
    expect(validateSeedPhrase(VALID_12_WORDS)).toEqual({ valid: true });
    expect(
      validateSeedPhrase(
        '  ABANDON  abandon\tabandon abandon\nabandon abandon abandon abandon abandon abandon abandon ABOUT  ',
      ),
    ).toEqual({ valid: true });
  });

  it('returns word_count error for wrong word count (e.g. 0, 11, or 13 words)', () => {
    const resEmpty = validateSeedPhrase('   ');
    expect(resEmpty.valid).toBe(false);
    if (!resEmpty.valid) {
      expect(resEmpty.reason).toBe('word_count');
    }

    const eleven = VALID_12_WORDS.split(' ').slice(0, 11).join(' ');
    const res11 = validateSeedPhrase(eleven);
    expect(res11.valid).toBe(false);
    if (!res11.valid) {
      expect(res11.reason).toBe('word_count');
    }

    const thirteen = `${VALID_12_WORDS} about`;
    const res13 = validateSeedPhrase(thirteen);
    expect(res13.valid).toBe(false);
    if (!res13.valid) {
      expect(res13.reason).toBe('word_count');
    }
  });

  it('returns unknown_words error reporting which word and index are invalid', () => {
    const words = VALID_12_WORDS.split(' ');
    words[2] = 'notawordxyz';
    words[9] = 'foobarbaz';
    const res = validateSeedPhrase(words.join(' '));
    expect(res.valid).toBe(false);
    if (!res.valid) {
      expect(res.reason).toBe('unknown_words');
      if (res.reason === 'unknown_words') {
        expect(res.invalidWords).toEqual([
          { index: 2, word: 'notawordxyz' },
          { index: 9, word: 'foobarbaz' },
        ]);
      }
    }
  });

  it('returns invalid_checksum error for 12 valid BIP-39 words with bad checksum', () => {
    // Changing last word from "about" to "abandon" makes all 12 words valid English BIP-39 words but invalid checksum
    const badChecksum =
      'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon';
    const res = validateSeedPhrase(badChecksum);
    expect(res.valid).toBe(false);
    if (!res.valid) {
      expect(res.reason).toBe('invalid_checksum');
    }
  });
});

describe('pickVerificationIndices', () => {
  it('returns 2 distinct 0-based indices within [0, 11]', () => {
    for (let i = 0; i < 30; i++) {
      const indices = pickVerificationIndices(12, 2);
      expect(indices).toHaveLength(2);
      const unique = new Set(indices);
      expect(unique.size).toBe(2);
      for (const idx of indices) {
        expect(Number.isInteger(idx)).toBe(true);
        expect(idx).toBeGreaterThanOrEqual(0);
        expect(idx).toBeLessThan(12);
      }
    }
  });

  it('throws if count exceeds total or is negative', () => {
    expect(() => pickVerificationIndices(12, 13)).toThrow();
    expect(() => pickVerificationIndices(12, -1)).toThrow();
  });
});
