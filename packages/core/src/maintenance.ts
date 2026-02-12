import type { ClawMemoryDB } from './db.js';

let maintenanceTimer: ReturnType<typeof setInterval> | null = null;

/**
 * Start periodic maintenance.
 * Runs every `intervalMs` (default: 6 hours).
 */
export function startMaintenance(db: ClawMemoryDB, intervalMs = 6 * 60 * 60 * 1000): void {
  if (maintenanceTimer) return;

  // Run once on startup (delayed by 30s to not block init)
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
}

/**
 * Stop periodic maintenance.
 */
export function stopMaintenance(): void {
  if (maintenanceTimer) {
    clearInterval(maintenanceTimer);
    maintenanceTimer = null;
  }
}
