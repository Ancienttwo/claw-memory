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

// Text generation provider interface (for consolidation/extraction)
export interface TextGenerator {
  generate(prompt: string): Promise<string | null>;
}

// Consolidation result
export interface ConsolidationResult {
  clusters_found: number;
  memories_merged: number;
  new_memories_created: number;
}

// Session extraction result
export interface ExtractionResult {
  facts_extracted: number;
  memories_created: number;
  skipped_duplicates: number;
}

// Config — QMD only, no Ollama
export interface ClawMemoryConfig {
  dbPath: string;
  qmdPath?: string;
  deduplicationThreshold?: number;
}

export const DEFAULT_CONFIG: ClawMemoryConfig = {
  dbPath: '',
  qmdPath: 'qmd',
  deduplicationThreshold: 0.92,
};
