import Database from 'better-sqlite3';
import * as sqliteVec from 'sqlite-vec';
import { randomUUID } from 'node:crypto';
import type {
  Memory,
  MemoryCategory,
  MemorySource,
  Decision,
  ProfileEntry,
  MemorySearchResult,
  DecisionSearchResult,
  EmbeddingProvider,
  TextGenerator,
  ConsolidationResult,
  ExtractionResult,
} from './types.js';

// Schema SQL
const SCHEMA_SQL = `
-- memories: core memory table
CREATE TABLE IF NOT EXISTS memories (
  id            TEXT PRIMARY KEY,
  content       TEXT NOT NULL,
  category      TEXT NOT NULL DEFAULT 'fact',
  confidence    REAL NOT NULL DEFAULT 0.8,
  importance    INTEGER NOT NULL DEFAULT 5,
  source        TEXT DEFAULT 'explicit',
  tags          TEXT,
  access_count  INTEGER NOT NULL DEFAULT 0,
  last_accessed TEXT,
  is_archived   INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_mem_category ON memories(category) WHERE is_archived = 0;
CREATE INDEX IF NOT EXISTS idx_mem_importance ON memories(importance DESC) WHERE is_archived = 0;
CREATE INDEX IF NOT EXISTS idx_mem_accessed ON memories(last_accessed DESC);

-- FTS5 full-text search index (fallback when embeddings unavailable)
CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
  content, category, tags,
  content='memories',
  content_rowid='rowid'
);

-- Triggers to keep FTS in sync
CREATE TRIGGER IF NOT EXISTS memories_ai AFTER INSERT ON memories BEGIN
  INSERT INTO memories_fts(rowid, content, category, tags)
  VALUES (new.rowid, new.content, new.category, new.tags);
END;

CREATE TRIGGER IF NOT EXISTS memories_ad AFTER DELETE ON memories BEGIN
  INSERT INTO memories_fts(memories_fts, rowid, content, category, tags)
  VALUES ('delete', old.rowid, old.content, old.category, old.tags);
END;

CREATE TRIGGER IF NOT EXISTS memories_au AFTER UPDATE ON memories BEGIN
  INSERT INTO memories_fts(memories_fts, rowid, content, category, tags)
  VALUES ('delete', old.rowid, old.content, old.category, old.tags);
  INSERT INTO memories_fts(rowid, content, category, tags)
  VALUES (new.rowid, new.content, new.category, new.tags);
END;

-- decisions: decision log
CREATE TABLE IF NOT EXISTS decisions (
  id            TEXT PRIMARY KEY,
  title         TEXT NOT NULL,
  context       TEXT,
  options       TEXT NOT NULL,
  selected      TEXT NOT NULL,
  reason        TEXT,
  expected_outcome TEXT,
  actual_outcome TEXT,
  domain        TEXT,
  tags          TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_dec_domain ON decisions(domain);
CREATE INDEX IF NOT EXISTS idx_dec_created ON decisions(created_at DESC);

-- FTS for decisions fallback
CREATE VIRTUAL TABLE IF NOT EXISTS decisions_fts USING fts5(
  title, context, selected, reason,
  content='decisions',
  content_rowid='rowid'
);

CREATE TRIGGER IF NOT EXISTS decisions_ai AFTER INSERT ON decisions BEGIN
  INSERT INTO decisions_fts(rowid, title, context, selected, reason)
  VALUES (new.rowid, new.title, new.context, new.selected, new.reason);
END;

CREATE TRIGGER IF NOT EXISTS decisions_ad AFTER DELETE ON decisions BEGIN
  INSERT INTO decisions_fts(decisions_fts, rowid, title, context, selected, reason)
  VALUES ('delete', old.rowid, old.title, old.context, old.selected, old.reason);
END;

-- user_profile: user profile KV store
CREATE TABLE IF NOT EXISTS user_profile (
  key           TEXT PRIMARY KEY,
  value         TEXT NOT NULL,
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- maintenance_log: maintenance records
CREATE TABLE IF NOT EXISTS maintenance_log (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  task          TEXT NOT NULL,
  details       TEXT,
  completed_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
`;

export class ClawMemoryDB {
  private db: Database.Database;
  private embedding: EmbeddingProvider | null;
  private textGen: TextGenerator | null;
  private vecEnabled = false;
  private dimensions: number;

  constructor(dbPath: string, embedding: EmbeddingProvider | null, dimensions = 768, textGen: TextGenerator | null = null) {
    this.db = new Database(dbPath);
    this.embedding = embedding;
    this.textGen = textGen;
    this.dimensions = dimensions;

    // Enable WAL mode for better concurrent performance
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');

    // Try to load sqlite-vec extension
    try {
      sqliteVec.load(this.db);
      this.vecEnabled = true;
    } catch (err) {
      console.error('[claw-memory] sqlite-vec not available, vector search disabled:', err);
    }

    // Create schema
    this.db.exec(SCHEMA_SQL);

    // Create vector tables if sqlite-vec is available
    if (this.vecEnabled) {
      this.db.exec(`
        CREATE VIRTUAL TABLE IF NOT EXISTS memory_vecs USING vec0(
          id TEXT PRIMARY KEY,
          embedding float[${this.dimensions}]
        );
        CREATE VIRTUAL TABLE IF NOT EXISTS decision_vecs USING vec0(
          id TEXT PRIMARY KEY,
          embedding float[${this.dimensions}]
        );
      `);
    }
  }

  // ============================================================
  // Memory CRUD
  // ============================================================

  async remember(
    content: string,
    category: MemoryCategory = 'fact',
    tags: string[] = [],
    importance = 5,
    source: MemorySource = 'explicit'
  ): Promise<{ id: string; deduplicated: boolean }> {
    const vec = await this.embedding?.generate(content) ?? null;

    // Check for duplicates via vector similarity
    if (vec && this.vecEnabled) {
      const similar = this.vectorSearchMemories(vec, 1);
      if (similar.length > 0 && similar[0].distance !== undefined && similar[0].distance < (1 - 0.92)) {
        // Update existing memory's confidence and access count
        const existing = similar[0];
        this.db.prepare(`
          UPDATE memories
          SET confidence = MIN(1.0, confidence + 0.1),
              access_count = access_count + 1,
              updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
          WHERE id = ?
        `).run(existing.id);
        return { id: existing.id, deduplicated: true };
      }
    }

    // Check for duplicates via FTS if no vector
    if (!vec) {
      const ftsResults = this.ftsSearchMemories(content, 1);
      if (ftsResults.length > 0 && ftsResults[0].score > 0.9) {
        const existing = ftsResults[0];
        this.db.prepare(`
          UPDATE memories
          SET confidence = MIN(1.0, confidence + 0.1),
              access_count = access_count + 1,
              updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
          WHERE id = ?
        `).run(existing.id);
        return { id: existing.id, deduplicated: true };
      }
    }

    const id = randomUUID();
    const tagsJson = JSON.stringify(tags);

    this.db.prepare(`
      INSERT INTO memories (id, content, category, confidence, importance, source, tags)
      VALUES (?, ?, ?, 0.8, ?, ?, ?)
    `).run(id, content, category, importance, source, tagsJson);

    // Insert vector if available
    if (vec && this.vecEnabled) {
      this.db.prepare(`
        INSERT INTO memory_vecs (id, embedding) VALUES (?, ?)
      `).run(id, Buffer.from(vec.buffer));
    }

    return { id, deduplicated: false };
  }

  recall(query: string, limit = 5, category?: MemoryCategory): MemorySearchResult[] {
    // This is the sync wrapper — async embedding happens in the caller
    // For the sync path, use FTS
    return this.ftsSearchMemories(query, limit, category);
  }

  async recallSemantic(query: string, limit = 5, category?: MemoryCategory): Promise<MemorySearchResult[]> {
    const vec = await this.embedding?.generate(query) ?? null;

    if (vec && this.vecEnabled) {
      const results = this.vectorSearchMemories(vec, limit * 2, category);
      // Update access counts
      const now = new Date().toISOString();
      const updateStmt = this.db.prepare(`
        UPDATE memories SET access_count = access_count + 1, last_accessed = ? WHERE id = ?
      `);
      for (const r of results) {
        updateStmt.run(now, r.id);
      }
      return results.slice(0, limit);
    }

    // Fallback to FTS
    const results = this.ftsSearchMemories(query, limit, category);
    const now = new Date().toISOString();
    const updateStmt = this.db.prepare(`
      UPDATE memories SET access_count = access_count + 1, last_accessed = ? WHERE id = ?
    `);
    for (const r of results) {
      updateStmt.run(now, r.id);
    }
    return results;
  }

  forget(memoryId: string): boolean {
    // Delete from vector table first
    if (this.vecEnabled) {
      this.db.prepare('DELETE FROM memory_vecs WHERE id = ?').run(memoryId);
    }
    const result = this.db.prepare('DELETE FROM memories WHERE id = ?').run(memoryId);
    return result.changes > 0;
  }

  getMemory(id: string): Memory | null {
    const row = this.db.prepare('SELECT * FROM memories WHERE id = ?').get(id) as any;
    if (!row) return null;
    return this.rowToMemory(row);
  }

  listRecent(limit = 10, category?: MemoryCategory): Memory[] {
    let sql = 'SELECT * FROM memories WHERE is_archived = 0';
    const params: any[] = [];
    if (category) {
      sql += ' AND category = ?';
      params.push(category);
    }
    sql += ' ORDER BY created_at DESC LIMIT ?';
    params.push(limit);

    const rows = this.db.prepare(sql).all(...params) as any[];
    return rows.map(r => this.rowToMemory(r));
  }

  // ============================================================
  // Decisions
  // ============================================================

  async logDecision(
    title: string,
    options: string[],
    selected: string,
    context?: string,
    reason?: string,
    expectedOutcome?: string,
    domain?: string,
    tags: string[] = []
  ): Promise<string> {
    const id = randomUUID();
    const optionsJson = JSON.stringify(options);
    const tagsJson = JSON.stringify(tags);

    this.db.prepare(`
      INSERT INTO decisions (id, title, context, options, selected, reason, expected_outcome, domain, tags)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, title, context ?? null, optionsJson, selected, reason ?? null, expectedOutcome ?? null, domain ?? null, tagsJson);

    // Generate and store embedding
    const vec = await this.embedding?.generate(`${title} ${selected} ${reason ?? ''}`) ?? null;
    if (vec && this.vecEnabled) {
      this.db.prepare('INSERT INTO decision_vecs (id, embedding) VALUES (?, ?)').run(
        id,
        Buffer.from(vec.buffer)
      );
    }

    return id;
  }

  async searchDecisions(query: string, limit = 5): Promise<DecisionSearchResult[]> {
    const vec = await this.embedding?.generate(query) ?? null;

    if (vec && this.vecEnabled) {
      const rows = this.db.prepare(`
        SELECT d.*, v.distance
        FROM decision_vecs v
        JOIN decisions d ON d.id = v.id
        WHERE v.embedding MATCH ?
          AND k = ?
        ORDER BY v.distance ASC
      `).all(Buffer.from(vec.buffer), limit) as any[];

      return rows.map(r => ({
        ...this.rowToDecision(r),
        score: 1 - (r.distance ?? 0),
        distance: r.distance,
      }));
    }

    // FTS fallback
    const rows = this.db.prepare(`
      SELECT d.*, rank
      FROM decisions_fts fts
      JOIN decisions d ON d.rowid = fts.rowid
      WHERE decisions_fts MATCH ?
      ORDER BY rank
      LIMIT ?
    `).all(query, limit) as any[];

    return rows.map((r, i) => ({
      ...this.rowToDecision(r),
      score: 1 - (i / Math.max(rows.length, 1)),
    }));
  }

  listRecentDecisions(limit = 10, domain?: string): Decision[] {
    let sql = 'SELECT * FROM decisions';
    const params: any[] = [];
    if (domain) {
      sql += ' WHERE domain = ?';
      params.push(domain);
    }
    sql += ' ORDER BY created_at DESC LIMIT ?';
    params.push(limit);

    const rows = this.db.prepare(sql).all(...params) as any[];
    return rows.map(r => this.rowToDecision(r));
  }

  // ============================================================
  // User Profile
  // ============================================================

  getProfile(): ProfileEntry[] {
    return this.db.prepare('SELECT * FROM user_profile ORDER BY key').all() as ProfileEntry[];
  }

  getProfileValue(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM user_profile WHERE key = ?').get(key) as any;
    return row?.value ?? null;
  }

  updateProfile(key: string, value: string): void {
    this.db.prepare(`
      INSERT INTO user_profile (key, value, updated_at)
      VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      ON CONFLICT(key) DO UPDATE SET
        value = excluded.value,
        updated_at = excluded.updated_at
    `).run(key, value);
  }

  deleteProfile(key: string): boolean {
    const result = this.db.prepare('DELETE FROM user_profile WHERE key = ?').run(key);
    return result.changes > 0;
  }

  // ============================================================
  // Context Assembly (for MCP Resources / Skill output)
  // ============================================================

  assembleContext(): string {
    const lines: string[] = [];

    // User profile
    const profile = this.getProfile();
    if (profile.length > 0) {
      lines.push('## User Profile');
      for (const entry of profile) {
        lines.push(`- ${entry.key}: ${entry.value}`);
      }
      lines.push('');
    }

    // Recent memories (last 7 days)
    const recentMemories = this.db.prepare(`
      SELECT * FROM memories
      WHERE is_archived = 0
        AND created_at > datetime('now', '-7 days')
      ORDER BY importance DESC, created_at DESC
      LIMIT 15
    `).all() as any[];

    if (recentMemories.length > 0) {
      lines.push('## Recent Memories (7 days)');
      for (const row of recentMemories) {
        const m = this.rowToMemory(row);
        const age = this.relativeTime(m.created_at);
        lines.push(`- [${m.category}] ${m.content} (${age})`);
      }
      lines.push('');
    }

    // Recent decisions
    const recentDecisions = this.db.prepare(`
      SELECT * FROM decisions
      ORDER BY created_at DESC
      LIMIT 5
    `).all() as any[];

    if (recentDecisions.length > 0) {
      lines.push('## Recent Decisions');
      for (const row of recentDecisions) {
        const d = this.rowToDecision(row);
        const age = this.relativeTime(d.created_at);
        lines.push(`- ${d.title}: chose "${d.selected}"${d.reason ? ` (${d.reason})` : ''} — ${age}`);
      }
      lines.push('');
    }

    return lines.join('\n');
  }

  // ============================================================
  // Maintenance
  // ============================================================

  runMaintenance(): { deduped: number; decayed: number; archived: number } {
    let deduped = 0;
    let decayed = 0;
    let archived = 0;

    // Decay: memories not accessed in 60 days lose importance
    const decayResult = this.db.prepare(`
      UPDATE memories
      SET importance = MAX(1, importance - 1),
          updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
      WHERE is_archived = 0
        AND (last_accessed IS NULL OR last_accessed < datetime('now', '-60 days'))
        AND created_at < datetime('now', '-60 days')
        AND importance > 1
    `).run();
    decayed = decayResult.changes;

    // Archive: low confidence, never accessed, old
    const archiveResult = this.db.prepare(`
      UPDATE memories
      SET is_archived = 1,
          updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
      WHERE is_archived = 0
        AND confidence < 0.3
        AND access_count = 0
        AND created_at < datetime('now', '-30 days')
    `).run();
    archived = archiveResult.changes;

    // Purge: archived for 180+ days
    const toPurge = this.db.prepare(`
      SELECT id FROM memories
      WHERE is_archived = 1
        AND updated_at < datetime('now', '-180 days')
    `).all() as any[];

    for (const row of toPurge) {
      this.forget(row.id);
    }

    // Log maintenance
    this.db.prepare(`
      INSERT INTO maintenance_log (task, details)
      VALUES ('maintenance', ?)
    `).run(JSON.stringify({ deduped, decayed, archived, purged: toPurge.length }));

    return { deduped, decayed, archived };
  }

  // ============================================================
  // Consolidation: cluster similar memories → merge into refined long-term memories
  // ============================================================

  async consolidate(similarityThreshold = 0.85, minClusterSize = 3): Promise<ConsolidationResult> {
    let clusters_found = 0;
    let memories_merged = 0;
    let new_memories_created = 0;

    if (!this.vecEnabled || !this.embedding) {
      return { clusters_found, memories_merged, new_memories_created };
    }

    // Get all active memories
    const allMemories = this.db.prepare(`
      SELECT * FROM memories WHERE is_archived = 0 ORDER BY importance DESC
    `).all() as any[];

    if (allMemories.length < minClusterSize) {
      return { clusters_found, memories_merged, new_memories_created };
    }

    // Find clusters: for each memory, find similar ones
    const processed = new Set<string>();
    const clusters: Memory[][] = [];

    for (const row of allMemories) {
      if (processed.has(row.id)) continue;

      const vec = await this.embedding.generate(row.content);
      if (!vec) continue;

      const similar = this.vectorSearchMemories(vec, 10);
      // Filter to those above threshold and not yet processed
      const cluster = similar.filter(s =>
        s.distance !== undefined &&
        s.distance < (1 - similarityThreshold) &&
        !processed.has(s.id)
      );

      if (cluster.length >= minClusterSize) {
        clusters.push(cluster);
        for (const m of cluster) processed.add(m.id);
        clusters_found++;
      }
    }

    // Merge each cluster
    for (const cluster of clusters) {
      const merged = await this.mergeCluster(cluster);
      if (merged) {
        memories_merged += cluster.length;
        new_memories_created++;
      }
    }

    // Log consolidation
    this.db.prepare(`
      INSERT INTO maintenance_log (task, details)
      VALUES ('consolidation', ?)
    `).run(JSON.stringify({ clusters_found, memories_merged, new_memories_created }));

    return { clusters_found, memories_merged, new_memories_created };
  }

  private async mergeCluster(cluster: Memory[]): Promise<boolean> {
    if (cluster.length === 0) return false;

    // Sort by importance DESC, then confidence DESC
    cluster.sort((a, b) => (b.importance - a.importance) || (b.confidence - a.confidence));
    const primary = cluster[0];
    const others = cluster.slice(1);

    // Collect all unique content pieces
    const allContents = cluster.map(m => m.content);

    // Try LLM-based merging first
    let mergedContent: string | null = null;
    if (this.textGen) {
      const prompt = `Consolidate these related memories into one concise statement that captures all key information. Output ONLY the merged statement, nothing else.\n\nMemories:\n${allContents.map((c, i) => `${i + 1}. ${c}`).join('\n')}`;
      mergedContent = await this.textGen.generate(prompt);
    }

    // Fallback: template-based merge
    if (!mergedContent) {
      if (allContents.length <= 3) {
        mergedContent = allContents.join('; ');
      } else {
        // Keep primary content, append unique details from others
        const primaryWords = new Set(primary.content.toLowerCase().split(/\s+/));
        const extras: string[] = [];
        for (const other of others) {
          const otherWords = other.content.toLowerCase().split(/\s+/);
          const hasNewInfo = otherWords.some(w => w.length > 3 && !primaryWords.has(w));
          if (hasNewInfo) extras.push(other.content);
        }
        mergedContent = extras.length > 0
          ? `${primary.content}. Also: ${extras.join('; ')}`
          : primary.content;
      }
    }

    // Collect all tags
    const allTags = [...new Set(cluster.flatMap(m => m.tags))];
    const maxImportance = Math.max(...cluster.map(m => m.importance));
    const maxConfidence = Math.min(1.0, Math.max(...cluster.map(m => m.confidence)) + 0.1);

    // Delete old memories (and their vectors)
    for (const m of cluster) {
      if (this.vecEnabled) {
        this.db.prepare('DELETE FROM memory_vecs WHERE id = ?').run(m.id);
      }
      this.db.prepare('DELETE FROM memories WHERE id = ?').run(m.id);
    }

    // Insert merged memory
    const newId = randomUUID();
    this.db.prepare(`
      INSERT INTO memories (id, content, category, confidence, importance, source, tags, access_count)
      VALUES (?, ?, ?, ?, ?, 'inferred', ?, ?)
    `).run(
      newId, mergedContent, primary.category, maxConfidence, maxImportance,
      JSON.stringify(allTags), cluster.reduce((sum, m) => sum + m.access_count, 0)
    );

    // Generate and store new vector
    const vec = await this.embedding?.generate(mergedContent) ?? null;
    if (vec && this.vecEnabled) {
      this.db.prepare('INSERT INTO memory_vecs (id, embedding) VALUES (?, ?)').run(
        newId, Buffer.from(vec.buffer)
      );
    }

    return true;
  }

  // ============================================================
  // Session Extraction: parse conversation JSONL → extract facts as memories
  // ============================================================

  async extractFromSession(sessionPath: string): Promise<ExtractionResult> {
    const { readFileSync } = await import('node:fs');
    let facts_extracted = 0;
    let memories_created = 0;
    let skipped_duplicates = 0;

    let lines: string[];
    try {
      const content = readFileSync(sessionPath, 'utf-8');
      lines = content.split('\n').filter(l => l.trim());
    } catch {
      return { facts_extracted, memories_created, skipped_duplicates };
    }

    // Extract user messages from JSONL
    const userStatements: string[] = [];
    for (const line of lines) {
      try {
        const entry = JSON.parse(line);
        if (entry.role === 'user' && typeof entry.content === 'string') {
          userStatements.push(entry.content);
        }
        // Also handle array content format
        if (entry.role === 'user' && Array.isArray(entry.content)) {
          for (const block of entry.content) {
            if (block.type === 'text' && typeof block.text === 'string') {
              userStatements.push(block.text);
            }
          }
        }
      } catch {
        // Skip unparseable lines
      }
    }

    if (userStatements.length === 0) {
      return { facts_extracted, memories_created, skipped_duplicates };
    }

    // Try LLM-based extraction
    if (this.textGen) {
      const sample = userStatements.slice(0, 30).join('\n');
      const prompt = `Extract key facts, preferences, and instructions from these user messages. Output each fact on a separate line, prefixed with its category in brackets. Only include durable facts worth remembering long-term. Skip greetings, questions, and transient conversation.

Categories: [fact] [preference] [instruction] [entity]

Messages:
${sample}

Extracted facts:`;

      const result = await this.textGen.generate(prompt);
      if (result) {
        const factLines = result.split('\n').filter(l => l.trim().startsWith('['));
        for (const factLine of factLines) {
          const categoryMatch = factLine.match(/^\[(\w+)\]\s*(.+)/);
          if (!categoryMatch) continue;

          const category = categoryMatch[1] as MemoryCategory;
          const content = categoryMatch[2].trim();
          if (!content || content.length < 5) continue;

          facts_extracted++;
          const { deduplicated } = await this.remember(content, category, [], 5, 'extracted');
          if (deduplicated) {
            skipped_duplicates++;
          } else {
            memories_created++;
          }
        }
      }
    }

    // Heuristic extraction (always runs as supplement)
    const heuristicFacts = this.heuristicExtract(userStatements);
    for (const { content, category } of heuristicFacts) {
      facts_extracted++;
      const { deduplicated } = await this.remember(content, category, [], 4, 'extracted');
      if (deduplicated) {
        skipped_duplicates++;
      } else {
        memories_created++;
      }
    }

    // Log extraction
    this.db.prepare(`
      INSERT INTO maintenance_log (task, details)
      VALUES ('extraction', ?)
    `).run(JSON.stringify({ session: sessionPath, facts_extracted, memories_created, skipped_duplicates }));

    return { facts_extracted, memories_created, skipped_duplicates };
  }

  private heuristicExtract(statements: string[]): Array<{ content: string; category: MemoryCategory }> {
    const results: Array<{ content: string; category: MemoryCategory }> = [];
    const seen = new Set<string>();

    // Patterns that indicate durable facts
    const patterns: Array<{ regex: RegExp; category: MemoryCategory; transform: (match: RegExpMatchArray, full: string) => string }> = [
      // Identity patterns: "I'm X", "my name is X", "I am X"
      { regex: /(?:my name is|i'?m called|i am)\s+(\w[\w\s]{1,30})/i, category: 'entity', transform: (m) => `User's name is ${m[1].trim()}` },
      // Work patterns: "I work at X", "I'm a X"
      { regex: /i (?:work at|work for|am at)\s+(.{3,40})/i, category: 'fact', transform: (m) => `User works at ${m[1].trim()}` },
      { regex: /i'?m an?\s+([\w\s]{3,30}?)(?:\s+at|\s+for|\.|,|$)/i, category: 'fact', transform: (m) => `User is a ${m[1].trim()}` },
      // Preference patterns: "I prefer X", "I like X", "I use X"
      { regex: /i (?:prefer|like|love|enjoy|use|always use)\s+(.{3,60})/i, category: 'preference', transform: (m) => `User prefers ${m[1].trim()}` },
      // Don't patterns: "don't X", "never X", "stop X"
      { regex: /(?:don'?t|never|stop|avoid)\s+(.{5,60})/i, category: 'instruction', transform: (_, full) => `User instruction: ${full.trim()}` },
      // Timezone/location: "my timezone is", "I'm in"
      { regex: /(?:my timezone is|i'?m in|i live in|based in)\s+(.{2,40})/i, category: 'fact', transform: (m) => `User is based in ${m[1].trim()}` },
      // Language preference
      { regex: /(?:speak|write in|use)\s+(chinese|english|japanese|korean|spanish|french|german|中文|英文)/i, category: 'preference', transform: (m) => `User prefers ${m[1].trim()} language` },
    ];

    for (const stmt of statements) {
      // Skip very short or very long statements (likely not facts)
      if (stmt.length < 10 || stmt.length > 500) continue;
      // Skip questions
      if (stmt.trim().endsWith('?')) continue;

      for (const { regex, category, transform } of patterns) {
        const match = stmt.match(regex);
        if (match) {
          const fact = transform(match, stmt);
          const key = fact.toLowerCase();
          if (!seen.has(key)) {
            seen.add(key);
            results.push({ content: fact, category });
          }
        }
      }
    }

    return results;
  }

  // ============================================================
  // Stats
  // ============================================================

  getStats(): {
    total_memories: number;
    active_memories: number;
    archived_memories: number;
    total_decisions: number;
    profile_entries: number;
    vec_enabled: boolean;
  } {
    const total = (this.db.prepare('SELECT COUNT(*) as c FROM memories').get() as any).c;
    const active = (this.db.prepare('SELECT COUNT(*) as c FROM memories WHERE is_archived = 0').get() as any).c;
    const archived = (this.db.prepare('SELECT COUNT(*) as c FROM memories WHERE is_archived = 1').get() as any).c;
    const decisions = (this.db.prepare('SELECT COUNT(*) as c FROM decisions').get() as any).c;
    const profile = (this.db.prepare('SELECT COUNT(*) as c FROM user_profile').get() as any).c;

    return {
      total_memories: total,
      active_memories: active,
      archived_memories: archived,
      total_decisions: decisions,
      profile_entries: profile,
      vec_enabled: this.vecEnabled,
    };
  }

  close(): void {
    this.db.close();
  }

  // ============================================================
  // Private helpers
  // ============================================================

  private vectorSearchMemories(
    queryVec: Float32Array,
    limit: number,
    category?: MemoryCategory
  ): MemorySearchResult[] {
    let sql: string;
    let params: any[];

    if (category) {
      sql = `
        SELECT m.*, v.distance
        FROM memory_vecs v
        JOIN memories m ON m.id = v.id
        WHERE v.embedding MATCH ?
          AND k = ?
          AND m.is_archived = 0
          AND m.category = ?
        ORDER BY v.distance ASC
      `;
      params = [Buffer.from(queryVec.buffer), limit, category];
    } else {
      sql = `
        SELECT m.*, v.distance
        FROM memory_vecs v
        JOIN memories m ON m.id = v.id
        WHERE v.embedding MATCH ?
          AND k = ?
          AND m.is_archived = 0
        ORDER BY v.distance ASC
      `;
      params = [Buffer.from(queryVec.buffer), limit];
    }

    const rows = this.db.prepare(sql).all(...params) as any[];

    return rows.map(r => {
      const memory = this.rowToMemory(r);
      const similarity = 1 - (r.distance ?? 0);
      const recency = this.recencyScore(memory.created_at);
      const score = 0.5 * similarity + 0.3 * (memory.importance / 10) + 0.2 * recency;
      return { ...memory, score, distance: r.distance };
    });
  }

  private ftsSearchMemories(
    query: string,
    limit: number,
    category?: MemoryCategory
  ): MemorySearchResult[] {
    // Escape FTS5 special characters
    const safeQuery = query.replace(/['"(){}*:^~\-]/g, ' ').trim();
    if (!safeQuery) return [];

    try {
      let sql: string;
      let params: any[];

      if (category) {
        sql = `
          SELECT m.*, fts.rank
          FROM memories_fts fts
          JOIN memories m ON m.rowid = fts.rowid
          WHERE memories_fts MATCH ?
            AND m.is_archived = 0
            AND m.category = ?
          ORDER BY fts.rank
          LIMIT ?
        `;
        params = [safeQuery, category, limit];
      } else {
        sql = `
          SELECT m.*, fts.rank
          FROM memories_fts fts
          JOIN memories m ON m.rowid = fts.rowid
          WHERE memories_fts MATCH ?
            AND m.is_archived = 0
          ORDER BY fts.rank
          LIMIT ?
        `;
        params = [safeQuery, limit];
      }

      const rows = this.db.prepare(sql).all(...params) as any[];
      return rows.map((r, i) => ({
        ...this.rowToMemory(r),
        score: 1 - (i / Math.max(rows.length, 1)),
      }));
    } catch {
      // FTS query parsing can fail on unusual input — return empty
      return [];
    }
  }

  private rowToMemory(row: any): Memory {
    return {
      id: row.id,
      content: row.content,
      category: row.category,
      confidence: row.confidence,
      importance: row.importance,
      source: row.source,
      tags: this.parseTags(row.tags),
      access_count: row.access_count,
      last_accessed: row.last_accessed,
      is_archived: row.is_archived,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  private rowToDecision(row: any): Decision {
    return {
      id: row.id,
      title: row.title,
      context: row.context,
      options: this.parseJsonArray(row.options),
      selected: row.selected,
      reason: row.reason,
      expected_outcome: row.expected_outcome,
      actual_outcome: row.actual_outcome,
      domain: row.domain,
      tags: this.parseTags(row.tags),
      created_at: row.created_at,
    };
  }

  private parseTags(raw: string | null): string[] {
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private parseJsonArray(raw: string | null): string[] {
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [raw];
    } catch {
      return [raw];
    }
  }

  private recencyScore(createdAt: string): number {
    const ageMs = Date.now() - new Date(createdAt).getTime();
    const ageDays = ageMs / (1000 * 60 * 60 * 24);
    // Exponential decay: 1.0 at day 0, ~0.5 at day 7, ~0.1 at day 30
    return Math.exp(-ageDays / 10);
  }

  private relativeTime(isoDate: string): string {
    const diffMs = Date.now() - new Date(isoDate).getTime();
    const diffMins = Math.floor(diffMs / 60000);
    if (diffMins < 1) return 'just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 30) return `${diffDays}d ago`;
    const diffMonths = Math.floor(diffDays / 30);
    return `${diffMonths}mo ago`;
  }
}
