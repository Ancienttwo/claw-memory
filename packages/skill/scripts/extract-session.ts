#!/usr/bin/env node
import { getDB, parseArgs, output } from './lib.js';

const { positional } = parseArgs(process.argv.slice(2));

const sessionPath = positional[0];
if (!sessionPath) {
  console.error('Usage: extract-session <path-to-session.jsonl>');
  console.error('  Extracts facts from an OpenClaw conversation session JSONL file.');
  process.exit(1);
}

const db = getDB();
const result = await db.extractFromSession(sessionPath);

output({
  ...result,
  message: result.facts_extracted > 0
    ? `Extracted ${result.facts_extracted} facts: ${result.memories_created} new memories, ${result.skipped_duplicates} duplicates skipped.`
    : 'No extractable facts found in this session.',
});
