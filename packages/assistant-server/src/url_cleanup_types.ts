export interface UrlCleanupSource {
  id: string;
  sourceId: string;
  sourceUrl: string;
  title: string;
  author?: string;
  markdown: string;
}

export interface UrlCleanupResult {
  id: string;
  sourceId: string;
  markdown?: string;
}

export interface UrlCleanupDependencies {
  authorize: () => Promise<unknown>;
  next: () => Promise<string | undefined>;
  load: (id: string) => Promise<UrlCleanupSource | null>;
  complete: (result: UrlCleanupResult) => Promise<void>;
}

export type UrlCleanupCheckpoint =
  | { phase: 'scan' }
  | { phase: 'load'; id: string }
  | { phase: 'clean'; source: UrlCleanupSource }
  | { phase: 'apply'; result: UrlCleanupResult };
