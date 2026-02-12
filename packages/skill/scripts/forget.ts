#!/usr/bin/env node
import { getDB, parseArgs, output } from './lib.js';

const { positional } = parseArgs(process.argv.slice(2));

const memoryId = positional[0];
if (!memoryId) {
  console.error('Usage: forget <memory-id>');
  process.exit(1);
}

const db = getDB();
const deleted = db.forget(memoryId);

output({ deleted, message: deleted ? `Memory ${memoryId} deleted.` : `Memory ${memoryId} not found.` });
