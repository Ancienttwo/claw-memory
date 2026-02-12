#!/usr/bin/env node
import { getDB, parseArgs, output } from './lib.js';
import type { MemoryCategory } from '@claw-memory/core';

const { positional, flags } = parseArgs(process.argv.slice(2));

const query = positional[0];
if (!query) {
  console.error('Usage: recall <query> [--limit 5] [--category fact]');
  process.exit(1);
}

const limit = Math.min(parseInt(flags.limit ?? '5', 10), 20);
const category = flags.category as MemoryCategory | undefined;

const db = getDB();
const results = await db.recallSemantic(query, limit, category);

if (results.length === 0) {
  output({ results: [], message: 'No memories found matching your query.' });
} else {
  output({
    results: results.map(r => ({
      id: r.id,
      content: r.content,
      category: r.category,
      importance: r.importance,
      score: Math.round(r.score * 100) / 100,
      tags: r.tags,
      created_at: r.created_at,
    })),
    message: `Found ${results.length} memories.`,
  });
}
