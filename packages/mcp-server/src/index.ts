#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import {
  ClawMemoryDB,
  createEmbeddingProvider,
  startMaintenance,
  type MemoryCategory,
  type MemorySource,
} from '@claw-memory/core';

// Initialize DB
const defaultDir = join(homedir(), '.claw-memory');
const dbPath = process.env.DB_PATH ?? process.env.CLAW_MEMORY_DB ?? join(defaultDir, 'claw-memory.db');
mkdirSync(dbPath.substring(0, dbPath.lastIndexOf('/')), { recursive: true });

const providerType = (process.env.CLAW_MEMORY_EMBEDDING ?? process.env.EMBED_PROVIDER ?? 'qmd') as 'qmd' | 'ollama' | 'none';
const embedding = createEmbeddingProvider(providerType, {
  qmdPath: process.env.QMD_PATH,
  ollamaUrl: process.env.OLLAMA_URL,
  ollamaModel: process.env.OLLAMA_MODEL ?? process.env.EMBED_MODEL,
});

const db = new ClawMemoryDB(dbPath, embedding, embedding?.dimensions ?? 768);

// Start maintenance timer
startMaintenance(db);

// Create MCP server
const server = new McpServer({
  name: 'claw-memory',
  version: '1.0.0',
});

// Tool: remember
server.tool(
  'remember',
  'Store information to long-term memory. Use when user shares important facts, preferences, or instructions.',
  {
    content: z.string().describe('The information to remember, as a self-contained statement'),
    category: z.enum(['fact', 'preference', 'instruction', 'entity', 'skill', 'context']).optional().describe('Memory category'),
    tags: z.array(z.string()).optional().describe('Tags for categorization'),
    importance: z.number().min(1).max(10).optional().describe('Importance level 1-10'),
    source: z.enum(['explicit', 'extracted', 'inferred']).optional().describe('How this memory was obtained'),
  },
  async ({ content, category, tags, importance, source }) => {
    const result = await db.remember(
      content,
      (category ?? 'fact') as MemoryCategory,
      tags ?? [],
      importance ?? 5,
      (source ?? 'explicit') as MemorySource
    );
    const msg = result.deduplicated
      ? `Similar memory exists (${result.id}), updated confidence.`
      : `Remembered: "${content}"`;
    return { content: [{ type: 'text', text: JSON.stringify({ ...result, message: msg }) }] };
  }
);

// Tool: recall
server.tool(
  'recall',
  'Semantic search long-term memory. Does not need exact keyword match — searches by meaning.',
  {
    query: z.string().describe('What to search for'),
    limit: z.number().min(1).max(20).optional().describe('Max results (default 5)'),
    category: z.enum(['fact', 'preference', 'instruction', 'entity', 'skill', 'context']).optional().describe('Filter by category'),
  },
  async ({ query, limit, category }) => {
    const results = await db.recallSemantic(query, limit ?? 5, category as MemoryCategory | undefined);
    const formatted = results.map(r => ({
      id: r.id,
      content: r.content,
      category: r.category,
      importance: r.importance,
      score: Math.round(r.score * 100) / 100,
      tags: r.tags,
      created_at: r.created_at,
    }));
    return { content: [{ type: 'text', text: JSON.stringify({ results: formatted, count: formatted.length }) }] };
  }
);

// Tool: forget
server.tool(
  'forget',
  'Delete a memory by ID. Use when user asks to forget something.',
  {
    memoryId: z.string().describe('The memory ID to delete'),
  },
  async ({ memoryId }) => {
    const deleted = db.forget(memoryId);
    return { content: [{ type: 'text', text: JSON.stringify({ deleted }) }] };
  }
);

// Tool: get_profile
server.tool(
  'get_profile',
  'Get the user profile with structured preferences.',
  {},
  async () => {
    const entries = db.getProfile();
    const profile: Record<string, string> = {};
    for (const e of entries) profile[e.key] = e.value;
    return { content: [{ type: 'text', text: JSON.stringify({ profile }) }] };
  }
);

// Tool: update_profile
server.tool(
  'update_profile',
  'Update a user profile field.',
  {
    key: z.string().describe('Profile field name (e.g. name, timezone, language, coding_style)'),
    value: z.string().describe('Field value'),
  },
  async ({ key, value }) => {
    db.updateProfile(key, value);
    return { content: [{ type: 'text', text: JSON.stringify({ updated: true, key, value }) }] };
  }
);

// Tool: list_recent
server.tool(
  'list_recent',
  'List recent memories in reverse chronological order.',
  {
    limit: z.number().min(1).max(50).optional().describe('Max results (default 10)'),
    category: z.enum(['fact', 'preference', 'instruction', 'entity', 'skill', 'context']).optional().describe('Filter by category'),
  },
  async ({ limit, category }) => {
    const results = db.listRecent(limit ?? 10, category as MemoryCategory | undefined);
    const formatted = results.map(m => ({
      id: m.id,
      content: m.content,
      category: m.category,
      importance: m.importance,
      tags: m.tags,
      created_at: m.created_at,
    }));
    return { content: [{ type: 'text', text: JSON.stringify({ results: formatted }) }] };
  }
);

// Tool: log_decision
server.tool(
  'log_decision',
  'Record an important decision with context and reasoning.',
  {
    title: z.string().describe('Decision title'),
    options: z.array(z.string()).describe('Options considered'),
    selected: z.string().describe('Selected option'),
    context: z.string().optional().describe('Decision context/background'),
    reason: z.string().optional().describe('Why this option was chosen'),
    expected_outcome: z.string().optional().describe('Expected outcome'),
    domain: z.enum(['architecture', 'library', 'deployment', 'design', 'workflow', 'other']).optional().describe('Decision domain'),
    tags: z.array(z.string()).optional().describe('Tags'),
  },
  async ({ title, options, selected, context, reason, expected_outcome, domain, tags }) => {
    const id = await db.logDecision(title, options, selected, context, reason, expected_outcome, domain, tags);
    return { content: [{ type: 'text', text: JSON.stringify({ id, message: `Decision logged: "${title}" → ${selected}` }) }] };
  }
);

// Tool: search_decisions
server.tool(
  'search_decisions',
  'Semantic search past decisions. Use to maintain consistency with historical choices.',
  {
    query: z.string().describe('What to search for'),
    limit: z.number().min(1).max(20).optional().describe('Max results (default 5)'),
  },
  async ({ query, limit }) => {
    const results = await db.searchDecisions(query, limit ?? 5);
    const formatted = results.map(d => ({
      id: d.id,
      title: d.title,
      selected: d.selected,
      reason: d.reason,
      domain: d.domain,
      options: d.options,
      context: d.context,
      score: Math.round(d.score * 100) / 100,
      created_at: d.created_at,
    }));
    return { content: [{ type: 'text', text: JSON.stringify({ results: formatted }) }] };
  }
);

// Resource: memory://context
server.resource(
  'memory-context',
  'memory://context',
  { description: 'Auto-assembled memory context with user profile, recent memories, and decisions', mimeType: 'text/plain' },
  async () => {
    const context = db.assembleContext();
    return { contents: [{ uri: 'memory://context', text: context || 'No memory context yet.', mimeType: 'text/plain' }] };
  }
);

// Start server
const transport = new StdioServerTransport();
await server.connect(transport);
console.error('[claw-memory] MCP server started');
