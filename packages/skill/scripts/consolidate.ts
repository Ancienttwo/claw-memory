#!/usr/bin/env node
import { getDB, parseArgs, output } from './lib.js';

const { flags } = parseArgs(process.argv.slice(2));

const threshold = parseFloat(flags.threshold ?? '0.85');
const minCluster = parseInt(flags['min-cluster'] ?? '3', 10);

const db = getDB();
const result = await db.consolidate(threshold, minCluster);

output({
  ...result,
  message: result.clusters_found > 0
    ? `Consolidated ${result.clusters_found} clusters: merged ${result.memories_merged} memories → ${result.new_memories_created} refined memories.`
    : 'No clusters found to consolidate. Memories are already well-organized.',
});
