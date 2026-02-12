#!/usr/bin/env node
import { getDB, parseArgs, output } from './lib.js';

const { positional, flags } = parseArgs(process.argv.slice(2));
const command = positional[0]; // log | search | recent

const db = getDB();

if (command === 'log') {
  const title = positional[1];
  if (!title || !flags.options || !flags.selected) {
    console.error('Usage: decision log <title> --options "A,B,C" --selected "A" [--reason "..."] [--domain "..."] [--context "..."]');
    process.exit(1);
  }
  const options = flags.options.split(',').map(o => o.trim());
  const id = await db.logDecision(
    title,
    options,
    flags.selected,
    flags.context,
    flags.reason,
    flags['expected-outcome'],
    flags.domain,
    flags.tags ? flags.tags.split(',').map(t => t.trim()) : []
  );
  output({ id, message: `Decision logged: "${title}" → ${flags.selected}` });

} else if (command === 'search') {
  const query = positional[1];
  if (!query) {
    console.error('Usage: decision search <query> [--limit 5]');
    process.exit(1);
  }
  const limit = parseInt(flags.limit ?? '5', 10);
  const results = await db.searchDecisions(query, limit);
  output({
    results: results.map(d => ({
      id: d.id,
      title: d.title,
      selected: d.selected,
      reason: d.reason,
      domain: d.domain,
      score: Math.round(d.score * 100) / 100,
      created_at: d.created_at,
    })),
    message: `Found ${results.length} decisions.`,
  });

} else if (command === 'recent') {
  const limit = parseInt(flags.limit ?? '10', 10);
  const results = db.listRecentDecisions(limit, flags.domain);
  output({
    results: results.map(d => ({
      id: d.id,
      title: d.title,
      selected: d.selected,
      reason: d.reason,
      domain: d.domain,
      created_at: d.created_at,
    })),
    message: `${results.length} recent decisions.`,
  });

} else {
  console.error('Usage: decision <log|search|recent> [args...]');
  process.exit(1);
}
