import type { ClawMemoryDB } from './db.js';

let maintenanceTimer: ReturnType<typeof setInterval> | null = null;
let consolidationTimer: ReturnType<typeof setInterval> | null = null;

/**
 * Start periodic maintenance.
 * - Basic maintenance (decay/archive/purge): every `intervalMs` (default: 6 hours)
 * - Consolidation (cluster & merge): every `consolidationIntervalMs` (default: 24 hours)
 */
export function startMaintenance(
  db: ClawMemoryDB,
  intervalMs = 6 * 60 * 60 * 1000,
  consolidationIntervalMs = 24 * 60 * 60 * 1000
): void {
  if (maintenanceTimer) return;

  // Basic maintenance: run once on startup (delayed 30s), then periodic
  setTimeout(() => {
    try {
      const result = db.runMaintenance();
      console.error(`[claw-memory] Maintenance complete: ${JSON.stringify(result)}`);
    } catch (err) {
      console.error('[claw-memory] Maintenance error:', err);
    }
  }, 30_000);

  maintenanceTimer = setInterval(() => {
    try {
      const result = db.runMaintenance();
      console.error(`[claw-memory] Maintenance complete: ${JSON.stringify(result)}`);
    } catch (err) {
      console.error('[claw-memory] Maintenance error:', err);
    }
  }, intervalMs);

  // Consolidation: run once on startup (delayed 2min), then periodic
  setTimeout(async () => {
    try {
      const result = await db.consolidate();
      console.error(`[claw-memory] Consolidation complete: ${JSON.stringify(result)}`);
    } catch (err) {
      console.error('[claw-memory] Consolidation error:', err);
    }
  }, 2 * 60 * 1000);

  consolidationTimer = setInterval(async () => {
    try {
      const result = await db.consolidate();
      console.error(`[claw-memory] Consolidation complete: ${JSON.stringify(result)}`);
    } catch (err) {
      console.error('[claw-memory] Consolidation error:', err);
    }
  }, consolidationIntervalMs);
}

/**
 * Stop all periodic maintenance.
 */
export function stopMaintenance(): void {
  if (maintenanceTimer) {
    clearInterval(maintenanceTimer);
    maintenanceTimer = null;
  }
  if (consolidationTimer) {
    clearInterval(consolidationTimer);
    consolidationTimer = null;
  }
}
