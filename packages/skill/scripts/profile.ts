#!/usr/bin/env node
import { getDB, parseArgs, output } from './lib.js';

const { flags } = parseArgs(process.argv.slice(2));

const db = getDB();

if (flags.set) {
  // --set key value (value is the next positional)
  const key = flags.set;
  const value = process.argv[process.argv.indexOf('--set') + 2];
  if (!value) {
    console.error('Usage: profile --set <key> <value>');
    process.exit(1);
  }
  db.updateProfile(key, value);
  output({ updated: true, key, value, message: `Profile updated: ${key} = ${value}` });
} else if (flags.get) {
  const value = db.getProfileValue(flags.get);
  output({ key: flags.get, value, message: value ? `${flags.get}: ${value}` : `${flags.get} not set.` });
} else if (flags.delete) {
  const deleted = db.deleteProfile(flags.delete);
  output({ deleted, key: flags.delete, message: deleted ? `Deleted ${flags.delete}` : `${flags.delete} not found.` });
} else {
  // Show full profile
  const entries = db.getProfile();
  if (entries.length === 0) {
    output({ profile: {}, message: 'No profile data yet.' });
  } else {
    const profile: Record<string, string> = {};
    for (const e of entries) {
      profile[e.key] = e.value;
    }
    output({ profile, message: `${entries.length} profile entries.` });
  }
}
