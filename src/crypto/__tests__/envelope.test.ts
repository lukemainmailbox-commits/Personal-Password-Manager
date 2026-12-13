import { describe, it, expect } from 'vitest';
import {
  createEmptyVault,
  parseVaultEnvelope,
  serializeHeaderForAAD,
} from '../envelope';
import { VaultFormatError, type VaultEnvelope } from '../../types/vault';

const VALID_ENVELOPE: VaultEnvelope = {
  format: 'browser-vault',
  version: 1,
  kdf: {
    algorithm: 'PBKDF2-SHA256',
    iterations: 600_000,
    salt: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
  },
  cipher: {
    algorithm: 'AES-256-GCM',
    iv: 'AAAAAAAAAAAAAAAA',
  },
  ciphertext: 'YWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXo=',
};

describe('createEmptyVault', () => {
  it('returns a v1 VaultPayload with vaultName, valid ISO timestamps, and empty entries', () => {
    const vault = createEmptyVault('Personal Vault');
    expect(vault.schemaVersion).toBe(1);
    expect(vault.vaultName).toBe('Personal Vault');
    expect(vault.entries).toEqual([]);
    expect(Number.isNaN(Date.parse(vault.createdAt))).toBe(false);
    expect(Number.isNaN(Date.parse(vault.updatedAt))).toBe(false);
    expect(vault.createdAt).toBe(vault.updatedAt);
  });
});

describe('parseVaultEnvelope', () => {
  it('returns a typed VaultEnvelope for valid v1 JSON', () => {
    const parsed = parseVaultEnvelope(JSON.stringify(VALID_ENVELOPE));
    expect(parsed).toEqual(VALID_ENVELOPE);
  });

  it('throws VaultFormatError for malformed JSON', () => {
    expect(() => parseVaultEnvelope('{not valid json')).toThrow(VaultFormatError);
  });

  it('throws VaultFormatError for non-object JSON values', () => {
    expect(() => parseVaultEnvelope('null')).toThrow(VaultFormatError);
    expect(() => parseVaultEnvelope('[]')).toThrow(VaultFormatError);
    expect(() => parseVaultEnvelope('"hello"')).toThrow(VaultFormatError);
  });

  it('throws VaultFormatError for wrong format', () => {
    const bad = { ...VALID_ENVELOPE, format: 'other-vault' };
    expect(() => parseVaultEnvelope(JSON.stringify(bad))).toThrow(VaultFormatError);
  });

  it('throws VaultFormatError for unsupported version', () => {
    const bad = { ...VALID_ENVELOPE, version: 2 };
    expect(() => parseVaultEnvelope(JSON.stringify(bad))).toThrow(VaultFormatError);
  });

  it('throws VaultFormatError for unsupported kdf.algorithm or invalid kdf.iterations', () => {
    const badAlg = {
      ...VALID_ENVELOPE,
      kdf: { ...VALID_ENVELOPE.kdf, algorithm: 'Argon2id' },
    };
    expect(() => parseVaultEnvelope(JSON.stringify(badAlg))).toThrow(VaultFormatError);

    const zeroIter = {
      ...VALID_ENVELOPE,
      kdf: { ...VALID_ENVELOPE.kdf, iterations: 0 },
    };
    expect(() => parseVaultEnvelope(JSON.stringify(zeroIter))).toThrow(VaultFormatError);

    const negIter = {
      ...VALID_ENVELOPE,
      kdf: { ...VALID_ENVELOPE.kdf, iterations: -100 },
    };
    expect(() => parseVaultEnvelope(JSON.stringify(negIter))).toThrow(VaultFormatError);

    const floatIter = {
      ...VALID_ENVELOPE,
      kdf: { ...VALID_ENVELOPE.kdf, iterations: 100.5 },
    };
    expect(() => parseVaultEnvelope(JSON.stringify(floatIter))).toThrow(VaultFormatError);
  });

  it('throws VaultFormatError for unsupported cipher.algorithm', () => {
    const bad = {
      ...VALID_ENVELOPE,
      cipher: { ...VALID_ENVELOPE.cipher, algorithm: 'AES-128-CBC' },
    };
    expect(() => parseVaultEnvelope(JSON.stringify(bad))).toThrow(VaultFormatError);
  });

  it('throws VaultFormatError when salt, iv, or ciphertext is missing or empty', () => {
    const noSalt = {
      ...VALID_ENVELOPE,
      kdf: { ...VALID_ENVELOPE.kdf, salt: '' },
    };
    expect(() => parseVaultEnvelope(JSON.stringify(noSalt))).toThrow(VaultFormatError);

    const noIv = {
      ...VALID_ENVELOPE,
      cipher: { ...VALID_ENVELOPE.cipher, iv: '' },
    };
    expect(() => parseVaultEnvelope(JSON.stringify(noIv))).toThrow(VaultFormatError);

    const noCiphertext = { ...VALID_ENVELOPE, ciphertext: '' };
    expect(() => parseVaultEnvelope(JSON.stringify(noCiphertext))).toThrow(VaultFormatError);
  });
});

describe('serializeHeaderForAAD', () => {
  it('produces deterministic canonical bytes excluding ciphertext', () => {
    const aad1 = serializeHeaderForAAD(VALID_ENVELOPE);
    const aad2 = serializeHeaderForAAD({
      ...VALID_ENVELOPE,
      ciphertext: 'ZGlmZmVyZW50LWNpcGhlcnRleHQ=',
    });
    expect(aad1).toBeInstanceOf(Uint8Array);
    expect(aad1.byteLength).toBeGreaterThan(0);
    expect(aad1).toEqual(aad2);
  });

  it('changes when any header metadata field changes', () => {
    const base = serializeHeaderForAAD(VALID_ENVELOPE);
    const modifiedIter = serializeHeaderForAAD({
      ...VALID_ENVELOPE,
      kdf: { ...VALID_ENVELOPE.kdf, iterations: 600_001 },
    });
    const modifiedIv = serializeHeaderForAAD({
      ...VALID_ENVELOPE,
      cipher: { ...VALID_ENVELOPE.cipher, iv: 'BBBBBBBBBBBBBBBB' },
    });
    expect(base).not.toEqual(modifiedIter);
    expect(base).not.toEqual(modifiedIv);
  });
});
