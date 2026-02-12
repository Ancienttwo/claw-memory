---
name: claw-memory
description: Intelligent long-term memory with semantic search. Remember facts, preferences, decisions. Recall via semantic or keyword search. Maintain user profile. All data stored locally in SQLite.
metadata: {"openclaw":{"requires":{"bins":["node"],"anyBins":["qmd","ollama"]},"emoji":"🧠"}}
---

# Claw Memory — Intelligent Long-Term Memory

A semantic memory system that gives you persistent, searchable memory across conversations. Unlike MEMORY.md's 2500-char limit, this stores memories in a structured SQLite database with vector search.

## When to Use

- **User shares personal info**: name, preferences, work context → use `remember`
- **User asks "do you remember..."**: → use `recall`
- **Making an important decision**: library choice, architecture → use `log-decision`
- **Starting a new conversation**: → use `context` to load recent memories and profile
- **User says "forget X"**: → use `forget`

## Tools

### remember — Store a memory
```bash
node {baseDir}/scripts/dist/remember.js "User prefers TypeScript over JavaScript" --category preference --importance 7 --tags "coding,language"
```

Arguments:
- `content` (required): The memory to store. Write as a self-contained statement.
- `--category`: fact | preference | instruction | entity | skill | context (default: fact)
- `--importance`: 1-10 (default: 5)
- `--tags`: Comma-separated tags
- `--source`: explicit | extracted | inferred (default: explicit)

### recall — Semantic search memories
```bash
node {baseDir}/scripts/dist/recall.js "programming language preference" --limit 5
```

Arguments:
- `query` (required): What to search for. Works semantically — doesn't need exact keywords.
- `--limit`: Max results (default: 5, max: 20)
- `--category`: Filter by category

### forget — Delete a memory
```bash
node {baseDir}/scripts/dist/forget.js <memory-id>
```

### profile — View or update user profile
```bash
# View full profile
node {baseDir}/scripts/dist/profile.js

# Get a specific key
node {baseDir}/scripts/dist/profile.js --get name

# Set a key-value pair
node {baseDir}/scripts/dist/profile.js --set name "Alice"

# Delete a key
node {baseDir}/scripts/dist/profile.js --delete timezone
```

### decision — Log or search decisions
```bash
# Log a decision
node {baseDir}/scripts/dist/decision.js log "Choose state management" \
  --options "Zustand,Redux,Jotai" \
  --selected "Zustand" \
  --reason "Lightweight, minimal boilerplate" \
  --domain library

# Search past decisions
node {baseDir}/scripts/dist/decision.js search "state management"

# List recent decisions
node {baseDir}/scripts/dist/decision.js recent --limit 10
```

### context — Get assembled memory context
```bash
node {baseDir}/scripts/dist/context.js
```

Returns a formatted summary of user profile, recent memories, and recent decisions. Use at conversation start.

### stats — Memory system statistics
```bash
node {baseDir}/scripts/dist/stats.js
```

### consolidate — Cluster & merge similar memories into refined long-term memories
```bash
node {baseDir}/scripts/dist/consolidate.js --threshold 0.85 --min-cluster 3
```

Arguments:
- `--threshold`: Similarity threshold for clustering (default: 0.85, higher = stricter)
- `--min-cluster`: Minimum cluster size to trigger merge (default: 3)

This runs automatically every 24 hours, but you can trigger it manually. It:
1. Finds clusters of similar memories via vector similarity
2. Uses QMD to generate a consolidated summary (falls back to template merge)
3. Replaces the cluster with one refined, high-quality memory
4. Preserves the highest importance and all tags

### extract-session — Extract facts from a conversation session
```bash
node {baseDir}/scripts/dist/extract-session.js /path/to/session.jsonl
```

Parses an OpenClaw conversation JSONL file and extracts durable facts:
- Uses QMD to intelligently identify facts, preferences, and instructions
- Falls back to heuristic pattern matching (detects "I prefer...", "my name is...", etc.)
- Automatically deduplicates against existing memories

### maintain — Run maintenance manually
```bash
node {baseDir}/scripts/dist/maintain.js
```

## Configuration

Set via environment variables:
- `CLAW_MEMORY_DB`: Path to SQLite database (default: `~/.claw-memory/claw-memory.db`)
- `QMD_PATH`: Path to qmd binary (default: `qmd`)

## Examples

### Remembering user context
```
User: "I'm Alice, I work at Cloudflare on Workers"
→ remember "User's name is Alice" --category entity --importance 8
→ remember "User works at Cloudflare on the Workers team" --category fact --importance 7
→ profile --set name "Alice"
→ profile --set company "Cloudflare"
```

### Recalling information
```
User: "What language do I prefer?"
→ recall "programming language preference"
→ Returns: "User prefers TypeScript over JavaScript" (score: 0.89)
```

### Decision tracking
```
User: "Why did we choose Hono?"
→ decision search "Hono web framework"
→ Returns: Decision log with context, options considered, and reasoning
```
