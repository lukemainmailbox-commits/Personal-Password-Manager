export interface VaultEntry {
  id: string;
  title: string;
  username: string;
  password: string;
  url: string;
  notes: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface VaultPayload {
  schemaVersion: 1;
  vaultName: string;
  createdAt: string;
  updatedAt: string;
  entries: VaultEntry[];
}

export interface VaultKdfMetadata {
  algorithm: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
}

export interface VaultCipherMetadata {
  algorithm: 'AES-256-GCM';
  iv: string;
}

export interface VaultHeader {
  format: 'browser-vault';
  version: 1;
  kdf: VaultKdfMetadata;
  cipher: VaultCipherMetadata;
}

export interface VaultEnvelope extends VaultHeader {
  ciphertext: string;
}

export interface VaultFileRef {
  fileName: string;
  handle: FileSystemFileHandle | null;
}

export class VaultFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VaultFormatError';
  }
}

export class VaultDecryptionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VaultDecryptionError';
  }
}
