import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { ClawMemoryDB, createEmbeddingProvider, createTextGenerator } from '@claw-memory/core';

let _db: ClawMemoryDB | null = null;

/**
 * Get or create the shared DB instance.
 * Uses QMD for both embedding and text generation.
 */
export function getDB(): ClawMemoryDB {
  if (_db) return _db;

  const defaultDir = join(homedir(), '.claw-memory');
  const dbPath = process.env.CLAW_MEMORY_DB ?? join(defaultDir, 'claw-memory.db');

  const dir = dbPath.substring(0, dbPath.lastIndexOf('/'));
  mkdirSync(dir, { recursive: true });

  const qmdPath = process.env.QMD_PATH;
  const embedding = createEmbeddingProvider(qmdPath);
  const textGen = createTextGenerator(qmdPath);
  const dimensions = embedding.dimensions;

  _db = new ClawMemoryDB(dbPath, embedding, dimensions, textGen);
  return _db;
}

/**
 * Parse --key value pairs from argv.
 */
export function parseArgs(argv: string[]): { positional: string[]; flags: Record<string, string> } {
  const positional: string[] = [];
  const flags: Record<string, string> = {};

  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const key = argv[i].slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = 'true';
      }
    } else {
      positional.push(argv[i]);
    }
  }

  return { positional, flags };
}

/**
 * Output JSON result and exit.
 */
export function output(data: unknown): void {
  console.log(JSON.stringify(data, null, 2));
}
