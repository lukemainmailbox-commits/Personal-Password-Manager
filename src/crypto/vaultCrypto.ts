import {
  VaultDecryptionError,
  type VaultEnvelope,
  type VaultHeader,
  type VaultPayload,
} from '../types/vault';
import { base64ToBytes, bytesToBase64 } from './encoding';
import { serializeHeaderForAAD } from './envelope';
import { normalizeSeedPhrase } from './mnemonic';

export const DEFAULT_PBKDF2_ITERATIONS = 600_000;
const SALT_BYTE_LENGTH = 32;
const IV_BYTE_LENGTH = 12;

export interface CryptoGlobalLike {
  crypto?: {
    subtle?: {
      deriveKey?: unknown;
    };
    getRandomValues?: unknown;
  };
}

export function isWebCryptoAvailable(globalObj: CryptoGlobalLike = globalThis): boolean {
  return (
    typeof globalObj.crypto?.subtle?.deriveKey === 'function' &&
    typeof globalObj.crypto?.getRandomValues === 'function'
  );
}

export interface EncryptVaultOptions {
  iterations?: number;
  salt?: Uint8Array;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function randomBytes(length: number): Uint8Array {
  const buf = new Uint8Array(length);
  crypto.getRandomValues(buf);
  return buf;
}

export async function deriveKey(
  seedPhrase: string,
  salt: Uint8Array,
  iterations: number = DEFAULT_PBKDF2_ITERATIONS,
): Promise<CryptoKey> {
  const normalized = normalizeSeedPhrase(seedPhrase);
  const encodedSeed = new TextEncoder().encode(normalized);

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(encodedSeed),
    { name: 'PBKDF2' },
    false,
    ['deriveKey'],
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    {
      name: 'AES-GCM',
      length: 256,
    },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptVault(
  payload: VaultPayload,
  seedPhrase: string,
  options: EncryptVaultOptions = {},
): Promise<VaultEnvelope> {
  const iterations = options.iterations ?? DEFAULT_PBKDF2_ITERATIONS;
  const salt = options.salt ? new Uint8Array(options.salt) : randomBytes(SALT_BYTE_LENGTH);
  const iv = randomBytes(IV_BYTE_LENGTH);

  const header: VaultHeader = {
    format: 'browser-vault',
    version: 1,
    kdf: {
      algorithm: 'PBKDF2-SHA256',
      iterations,
      salt: bytesToBase64(salt),
    },
    cipher: {
      algorithm: 'AES-256-GCM',
      iv: bytesToBase64(iv),
    },
  };

  const aad = serializeHeaderForAAD(header);
  const key = await deriveKey(seedPhrase, salt, iterations);
  const plaintextBytes = new TextEncoder().encode(JSON.stringify(payload));

  const encryptedBuffer = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(aad),
    },
    key,
    toArrayBuffer(plaintextBytes),
  );

  return {
    ...header,
    ciphertext: bytesToBase64(new Uint8Array(encryptedBuffer)),
  };
}

export async function decryptVault(
  envelope: VaultEnvelope,
  seedPhrase: string,
): Promise<VaultPayload> {
  let salt: Uint8Array;
  let iv: Uint8Array;
  let ciphertext: Uint8Array;

  try {
    salt = base64ToBytes(envelope.kdf.salt);
    iv = base64ToBytes(envelope.cipher.iv);
    ciphertext = base64ToBytes(envelope.ciphertext);
  } catch {
    throw new VaultDecryptionError('Vault envelope contains invalid binary fields.');
  }

  const aad = serializeHeaderForAAD(envelope);

  let decryptedBuffer: ArrayBuffer;
  try {
    const key = await deriveKey(seedPhrase, salt, envelope.kdf.iterations);
    decryptedBuffer = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBuffer(iv),
        additionalData: toArrayBuffer(aad),
      },
      key,
      toArrayBuffer(ciphertext),
    );
  } catch {
    throw new VaultDecryptionError(
      'Unable to decrypt vault. Verify your 12-word seed phrase or ensure the vault file has not been modified.',
    );
  }

  try {
    const json = new TextDecoder().decode(decryptedBuffer);
    const parsed = JSON.parse(json) as VaultPayload;
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      parsed.schemaVersion !== 1 ||
      typeof parsed.vaultName !== 'string' ||
      !Array.isArray(parsed.entries)
    ) {
      throw new Error('Invalid decrypted payload structure');
    }
    return parsed;
  } catch {
    throw new VaultDecryptionError('Decrypted vault payload is corrupted.');
  }
}
