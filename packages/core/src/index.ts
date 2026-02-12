export { ClawMemoryDB } from './db.js';
export { QmdEmbeddingProvider, OllamaEmbeddingProvider, createEmbeddingProvider } from './embeddings.js';
export { startMaintenance, stopMaintenance } from './maintenance.js';
export type {
  Memory,
  MemoryCategory,
  MemorySource,
  Decision,
  DecisionDomain,
  ProfileEntry,
  MemorySearchResult,
  DecisionSearchResult,
  RememberInput,
  RecallInput,
  LogDecisionInput,
  EmbeddingProvider,
  ClawMemoryConfig,
} from './types.js';
export { DEFAULT_CONFIG } from './types.js';
