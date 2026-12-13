export interface PasswordOptions {
  length: number;
  lowercase: boolean;
  uppercase: boolean;
  digits: boolean;
  symbols: boolean;
}

export const CHAR_SETS = {
  lowercase: 'abcdefghijklmnopqrstuvwxyz',
  uppercase: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  digits: '0123456789',
  symbols: '!@#$%^&*()-_=+[]{};:,.?/',
} as const;

export const DEFAULT_PASSWORD_OPTIONS: PasswordOptions = {
  length: 20,
  lowercase: true,
  uppercase: true,
  digits: true,
  symbols: true,
};

function csprngInt(maxExclusive: number): number {
  if (maxExclusive <= 0) {
    throw new RangeError('maxExclusive must be positive.');
  }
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

function pickRandomChar(charset: string): string {
  return charset[csprngInt(charset.length)];
}

export function generatePassword(options: PasswordOptions = DEFAULT_PASSWORD_OPTIONS): string {
  const { length, lowercase, uppercase, digits, symbols } = options;

  if (!Number.isInteger(length) || length < 1) {
    throw new RangeError('Password length must be an integer of at least 1.');
  }

  const enabledSets: string[] = [];
  if (lowercase) enabledSets.push(CHAR_SETS.lowercase);
  if (uppercase) enabledSets.push(CHAR_SETS.uppercase);
  if (digits) enabledSets.push(CHAR_SETS.digits);
  if (symbols) enabledSets.push(CHAR_SETS.symbols);

  if (enabledSets.length === 0) {
    throw new Error('At least one character set must be enabled.');
  }

  const combinedPool = enabledSets.join('');
  const chars: string[] = [];

  // Guarantee at least one character from each enabled set when length permits
  if (length >= enabledSets.length) {
    for (const set of enabledSets) {
      chars.push(pickRandomChar(set));
    }
  }

  while (chars.length < length) {
    chars.push(pickRandomChar(combinedPool));
  }

  // Fisher-Yates shuffle with CSPRNG for uniform distribution
  for (let i = chars.length - 1; i > 0; i--) {
    const j = csprngInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }

  return chars.join('');
}
