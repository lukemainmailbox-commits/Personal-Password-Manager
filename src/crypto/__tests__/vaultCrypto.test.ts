import { describe, it, expect } from 'vitest';
import {
  encryptVault,
  decryptVault,
  DEFAULT_PBKDF2_ITERATIONS,
  isWebCryptoAvailable,
} from '../vaultCrypto';
import { createEmptyVault } from '../envelope';
import { base64ToBytes, bytesToBase64 } from '../encoding';
import { VaultDecryptionError, type VaultPayload } from '../../types/vault';

const SEED_A =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const SEED_B =
  'legal winner thank year wave sausage worth useful legal winner thank yellow';

const FAST_ITERATIONS = 1_000;

function sampleVault(): VaultPayload {
  const vault = createEmptyVault('Personal Vault 🔐');
  vault.entries.push({
    id: 'entry-1',
    title: 'Café GitHub 🚀',
    username: 'josé@example.com',
    password: 'p@$$w0rd-™-🔑-üñîçødé',
    url: 'https://github.com',
    notes: 'Backup codes &日本語テスト',
    tags: ['dev', 'work'],
    createdAt: vault.createdAt,
    updatedAt: vault.updatedAt,
  });
  return vault;
}

describe('vaultCrypto (AES-256-GCM + PBKDF2-SHA256)', () => {
  it('round-trips a VaultPayload including Unicode characters', async () => {
    const payload = sampleVault();
    const envelope = await encryptVault(payload, SEED_A, { iterations: FAST_ITERATIONS });
    const decrypted = await decryptVault(envelope, SEED_A);
    expect(decrypted).toEqual(payload);
  });

  it('normalizes seed phrases across uppercase and messy whitespace', async () => {
    const payload = sampleVault();
    const envelope = await encryptVault(payload, SEED_A, { iterations: FAST_ITERATIONS });
    const messySeed = `  ${SEED_A.toUpperCase().split(' ').join('   \n  ')}  `;
    const decrypted = await decryptVault(envelope, messySeed);
    expect(decrypted).toEqual(payload);
  });

  it('throws VaultDecryptionError when decrypting with a wrong seed', async () => {
    const payload = sampleVault();
    const envelope = await encryptVault(payload, SEED_A, { iterations: FAST_ITERATIONS });
    await expect(decryptVault(envelope, SEED_B)).rejects.toThrow(VaultDecryptionError);
  });

  it('generates a fresh 12-byte IV and distinct ciphertext on every save', async () => {
    const payload = sampleVault();
    const env1 = await encryptVault(payload, SEED_A, { iterations: FAST_ITERATIONS });
    const env2 = await encryptVault(payload, SEED_A, {
      iterations: FAST_ITERATIONS,
      salt: base64ToBytes(env1.kdf.salt),
    });

    expect(base64ToBytes(env1.cipher.iv)).toHaveLength(12);
    expect(base64ToBytes(env2.cipher.iv)).toHaveLength(12);
    expect(env1.cipher.iv).not.toBe(env2.cipher.iv);
    expect(env1.ciphertext).not.toBe(env2.ciphertext);
  });

  it('generates a random 32-byte salt by default and supports passing an existing salt', async () => {
    const payload = sampleVault();
    const env1 = await encryptVault(payload, SEED_A, { iterations: FAST_ITERATIONS });
    const env2 = await encryptVault(payload, SEED_A, { iterations: FAST_ITERATIONS });

    const salt1 = base64ToBytes(env1.kdf.salt);
    const salt2 = base64ToBytes(env2.kdf.salt);
    expect(salt1).toHaveLength(32);
    expect(salt2).toHaveLength(32);
    expect(env1.kdf.salt).not.toBe(env2.kdf.salt);

    const envReuse = await encryptVault(payload, SEED_A, {
      iterations: FAST_ITERATIONS,
      salt: salt1,
    });
    expect(envReuse.kdf.salt).toBe(env1.kdf.salt);
    expect(await decryptVault(envReuse, SEED_A)).toEqual(payload);
  });

  it('detects tampering when a single byte in ciphertext is flipped', async () => {
    const payload = sampleVault();
    const envelope = await encryptVault(payload, SEED_A, { iterations: FAST_ITERATIONS });
    const tamperedBytes = base64ToBytes(envelope.ciphertext);
    tamperedBytes[0] ^= 0x01;
    const tamperedEnvelope = {
      ...envelope,
      ciphertext: bytesToBase64(tamperedBytes),
    };

    await expect(decryptVault(tamperedEnvelope, SEED_A)).rejects.toThrow(VaultDecryptionError);
  });

  it('detects tampering when header fields bound to AAD are modified', async () => {
    const payload = sampleVault();
    const envelope = await encryptVault(payload, SEED_A, { iterations: FAST_ITERATIONS });

    const tamperedIterations = {
      ...envelope,
      kdf: { ...envelope.kdf, iterations: FAST_ITERATIONS + 1 },
    };
    await expect(decryptVault(tamperedIterations, SEED_A)).rejects.toThrow(VaultDecryptionError);

    const tamperedFormat = {
      ...envelope,
      format: 'tampered-vault',
    } as unknown as typeof envelope;
    await expect(decryptVault(tamperedFormat, SEED_A)).rejects.toThrow(VaultDecryptionError);

    const tamperedVersion = {
      ...envelope,
      version: 2,
    } as unknown as typeof envelope;
    await expect(decryptVault(tamperedVersion, SEED_A)).rejects.toThrow(VaultDecryptionError);
  });

  it('uses PBKDF2-SHA256 with 600,000 iterations by default and round-trips cleanly', async () => {
    expect(DEFAULT_PBKDF2_ITERATIONS).toBe(600_000);
    const payload = createEmptyVault('Default Strength Vault');
    const envelope = await encryptVault(payload, SEED_A);
    expect(envelope.kdf.algorithm).toBe('PBKDF2-SHA256');
    expect(envelope.kdf.iterations).toBe(600_000);
    expect(envelope.cipher.algorithm).toBe('AES-256-GCM');

    const decrypted = await decryptVault(envelope, SEED_A);
    expect(decrypted).toEqual(payload);
  }, 15_000);
});

describe('isWebCryptoAvailable', () => {
  it('returns true when Web Crypto subtle.deriveKey and getRandomValues are functions', () => {
    expect(isWebCryptoAvailable()).toBe(true);
    expect(
      isWebCryptoAvailable({
        crypto: {
          subtle: { deriveKey: () => {} },
          getRandomValues: () => {},
        },
      }),
    ).toBe(true);
  });

  it('returns false when crypto, subtle, deriveKey, or getRandomValues is missing', () => {
    expect(isWebCryptoAvailable({})).toBe(false);
    expect(isWebCryptoAvailable({ crypto: {} })).toBe(false);
    expect(
      isWebCryptoAvailable({
        crypto: { subtle: undefined, getRandomValues: () => {} },
      }),
    ).toBe(false);
    expect(
      isWebCryptoAvailable({
        crypto: { subtle: { deriveKey: 'not-a-fn' }, getRandomValues: () => {} },
      }),
    ).toBe(false);
    expect(
      isWebCryptoAvailable({
        crypto: { subtle: { deriveKey: () => {} }, getRandomValues: null },
      }),
    ).toBe(false);
  });
});
