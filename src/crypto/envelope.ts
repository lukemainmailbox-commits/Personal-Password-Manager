import {
  VaultFormatError,
  type VaultEnvelope,
  type VaultHeader,
  type VaultPayload,
} from '../types/vault';
import { base64ToBytes } from './encoding';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertNonEmptyBase64(value: unknown, fieldName: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new VaultFormatError(`Missing or empty "${fieldName}" field.`);
  }
  try {
    base64ToBytes(value);
  } catch {
    throw new VaultFormatError(`Invalid base64 encoding in "${fieldName}" field.`);
  }
  return value;
}

export function createEmptyVault(vaultName: string, now: Date = new Date()): VaultPayload {
  const timestamp = now.toISOString();
  return {
    schemaVersion: 1,
    vaultName,
    createdAt: timestamp,
    updatedAt: timestamp,
    entries: [],
  };
}

export function parseVaultEnvelope(rawJson: string): VaultEnvelope {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new VaultFormatError('Vault file is not valid JSON.');
  }

  if (!isRecord(parsed)) {
    throw new VaultFormatError('Vault file must contain a JSON object.');
  }

  if (parsed.format !== 'browser-vault') {
    throw new VaultFormatError('Unsupported vault format.');
  }

  if (parsed.version !== 1) {
    throw new VaultFormatError(`Unsupported vault version: ${String(parsed.version)}.`);
  }

  if (!isRecord(parsed.kdf)) {
    throw new VaultFormatError('Missing KDF metadata.');
  }

  if (parsed.kdf.algorithm !== 'PBKDF2-SHA256') {
    throw new VaultFormatError(`Unsupported KDF algorithm: ${String(parsed.kdf.algorithm)}.`);
  }

  const iterations = parsed.kdf.iterations;
  if (
    typeof iterations !== 'number' ||
    !Number.isInteger(iterations) ||
    !Number.isFinite(iterations) ||
    iterations <= 0
  ) {
    throw new VaultFormatError('Invalid KDF iterations count.');
  }

  const salt = assertNonEmptyBase64(parsed.kdf.salt, 'kdf.salt');

  if (!isRecord(parsed.cipher)) {
    throw new VaultFormatError('Missing cipher metadata.');
  }

  if (parsed.cipher.algorithm !== 'AES-256-GCM') {
    throw new VaultFormatError(`Unsupported cipher algorithm: ${String(parsed.cipher.algorithm)}.`);
  }

  const iv = assertNonEmptyBase64(parsed.cipher.iv, 'cipher.iv');
  const ciphertext = assertNonEmptyBase64(parsed.ciphertext, 'ciphertext');

  return {
    format: 'browser-vault',
    version: 1,
    kdf: {
      algorithm: 'PBKDF2-SHA256',
      iterations,
      salt,
    },
    cipher: {
      algorithm: 'AES-256-GCM',
      iv,
    },
    ciphertext,
  };
}

export function serializeHeaderForAAD(header: VaultHeader | VaultEnvelope): Uint8Array {
  const canonicalHeader: VaultHeader = {
    format: header.format,
    version: header.version,
    kdf: {
      algorithm: header.kdf.algorithm,
      iterations: header.kdf.iterations,
      salt: header.kdf.salt,
    },
    cipher: {
      algorithm: header.cipher.algorithm,
      iv: header.cipher.iv,
    },
  };
  return new Uint8Array(new TextEncoder().encode(JSON.stringify(canonicalHeader)));
}
