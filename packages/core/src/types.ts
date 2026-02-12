// Memory categories
export type MemoryCategory =
  | 'fact'
  | 'preference'
  | 'instruction'
  | 'entity'
  | 'skill'
  | 'context';

// Memory source types
export type MemorySource = 'explicit' | 'extracted' | 'inferred';

// Decision domains
export type DecisionDomain =
  | 'architecture'
  | 'library'
  | 'deployment'
  | 'design'
  | 'workflow'
  | 'other';

// Core memory record
export interface Memory {
  id: string;
  content: string;
  category: MemoryCategory;
  confidence: number;
  importance: number;
  source: MemorySource;
  tags: string[];
  access_count: number;
  last_accessed: string | null;
  is_archived: number;
  created_at: string;
  updated_at: string;
}

// Decision record
export interface Decision {
  id: string;
  title: string;
  context: string | null;
  options: string[];
  selected: string;
  reason: string | null;
  expected_outcome: string | null;
  actual_outcome: string | null;
  domain: string | null;
  tags: string[];
  created_at: string;
}

// User profile entry
export interface ProfileEntry {
  key: string;
  value: string;
  updated_at: string;
}

// Search result with relevance score
export interface MemorySearchResult extends Memory {
  score: number;
  distance?: number;
}

export interface DecisionSearchResult extends Decision {
  score: number;
  distance?: number;
}

// Input types for creating/updating
export interface RememberInput {
  content: string;
  category?: MemoryCategory;
  tags?: string[];
  importance?: number;
  source?: MemorySource;
}

export interface RecallInput {
  query: string;
  limit?: number;
  category?: MemoryCategory;
}

export interface LogDecisionInput {
  title: string;
  context?: string;
  options: string[];
  selected: string;
  reason?: string;
  expected_outcome?: string;
  domain?: DecisionDomain;
  tags?: string[];
}

// Embedding provider interface
export interface EmbeddingProvider {
  generate(text: string): Promise<Float32Array | null>;
  dimensions: number;
}

// Config
export interface ClawMemoryConfig {
  dbPath: string;
  embeddingProvider?: 'qmd' | 'ollama' | 'none';
  ollamaUrl?: string;
  ollamaModel?: string;
  qmdPath?: string;
  embeddingDimensions?: number;
  deduplicationThreshold?: number;
}

export const DEFAULT_CONFIG: ClawMemoryConfig = {
  dbPath: '',
  embeddingProvider: 'qmd',
  ollamaUrl: 'http://127.0.0.1:11434',
  ollamaModel: 'nomic-embed-text',
  embeddingDimensions: 768,
  deduplicationThreshold: 0.92,
};
