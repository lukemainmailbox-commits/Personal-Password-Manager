export interface ExtensionArchiveNames {
  chrome: string;
  firefox: string;
  source: string;
}

export function buildArchiveFileNames(version: string): ExtensionArchiveNames;
export function shouldIncludeInSourceArchive(relativePath: string): boolean;
