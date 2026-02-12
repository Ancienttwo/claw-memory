#!/usr/bin/env node
import { getDB, parseArgs, output } from './lib.js';
import type { MemoryCategory, MemorySource } from '@claw-memory/core';

const { positional, flags } = parseArgs(process.argv.slice(2));

const content = positional[0];
if (!content) {
  console.error('Usage: remember <content> [--category fact] [--importance 5] [--tags "a,b"] [--source explicit]');
  process.exit(1);
}

const category = (flags.category ?? 'fact') as MemoryCategory;
const importance = parseInt(flags.importance ?? '5', 10);
const tags = flags.tags ? flags.tags.split(',').map(t => t.trim()) : [];
const source = (flags.source ?? 'explicit') as MemorySource;

const db = getDB();
const result = await db.remember(content, category, tags, importance, source);

if (result.deduplicated) {
  output({ status: 'deduplicated', id: result.id, message: `Similar memory already exists (id: ${result.id}), updated confidence.` });
} else {
  output({ status: 'created', id: result.id, message: `Remembered: "${content}"` });
}
