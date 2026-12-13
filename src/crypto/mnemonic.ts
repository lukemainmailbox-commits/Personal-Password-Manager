import { generateMnemonic, validateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english';

export type SeedValidationReason = 'word_count' | 'unknown_words' | 'invalid_checksum';

export interface InvalidSeedWord {
  index: number;
  word: string;
}

export type SeedValidationResult =
  | { valid: true }
  | {
      valid: false;
      reason: 'word_count';
      wordCount: number;
    }
  | {
      valid: false;
      reason: 'unknown_words';
      invalidWords: InvalidSeedWord[];
    }
  | {
      valid: false;
      reason: 'invalid_checksum';
    };

const ENGLISH_WORD_SET = new Set(wordlist);
const EXPECTED_WORD_COUNT = 12;

export function generateSeedPhrase(): string {
  // 128 bits of entropy -> 12 English BIP-39 words
  return generateMnemonic(wordlist, 128);
}

export function normalizeSeedPhrase(phrase: string): string {
  return phrase.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function validateSeedPhrase(phrase: string): SeedValidationResult {
  const normalized = normalizeSeedPhrase(phrase);
  const words = normalized.length === 0 ? [] : normalized.split(' ');

  if (words.length !== EXPECTED_WORD_COUNT) {
    return {
      valid: false,
      reason: 'word_count',
      wordCount: words.length,
    };
  }

  const invalidWords: InvalidSeedWord[] = [];
  for (let i = 0; i < words.length; i++) {
    if (!ENGLISH_WORD_SET.has(words[i])) {
      invalidWords.push({ index: i, word: words[i] });
    }
  }

  if (invalidWords.length > 0) {
    return {
      valid: false,
      reason: 'unknown_words',
      invalidWords,
    };
  }

  if (!validateMnemonic(normalized, wordlist)) {
    return {
      valid: false,
      reason: 'invalid_checksum',
    };
  }

  return { valid: true };
}

function csprngIndex(maxExclusive: number): number {
  const range = 0x100000000;
  const limit = range - (range % maxExclusive);
  const buf = new Uint32Array(1);
  let value: number;
  do {
    crypto.getRandomValues(buf);
    value = buf[0];
  } while (value >= limit);
  return value % maxExclusive;
}

export function pickVerificationIndices(total: number, count: number): number[] {
  if (!Number.isInteger(total) || !Number.isInteger(count) || total < 0 || count < 0 || count > total) {
    throw new RangeError(`Cannot pick ${count} distinct indices from ${total} items.`);
  }
  const pool = Array.from({ length: total }, (_, i) => i);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = csprngIndex(i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count).sort((a, b) => a - b);
}
