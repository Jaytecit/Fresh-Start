/**
 * E5.4 — Persistent secret-goal discovery ledger (localStorage).
 */
import type { TaskId } from '../brain/types';
import { secretGoalById, type SecretGoalId } from './definitions';

export interface SecretGoalDiscovery {
  secretGoalId: SecretGoalId;
  discoveredAt: string;
  modelName: string;
  activeTask: TaskId;
  context: 'evolve' | 'replay';
  generation?: number;
}

const STORAGE_KEY = 'freshstart_secret_discoveries_v1';
type Ledger = Record<string, SecretGoalDiscovery>;
const pending = new Map<string, SecretGoalDiscovery>();

function readStored(): Ledger {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw === null) return {};
  const ledger: unknown = JSON.parse(raw);
  if (!ledger || typeof ledger !== 'object' || Array.isArray(ledger)) throw Error('Unreadable trophy cabinet');
  for (const [id, entry] of Object.entries(ledger)) {
    if (!entry || entry.secretGoalId !== id || typeof entry.discoveredAt !== 'string' ||
        typeof entry.modelName !== 'string' || typeof entry.activeTask !== 'string' ||
        (entry.context !== 'replay' && entry.context !== 'evolve')) throw Error('Unreadable trophy entry');
  }
  return ledger as Ledger;
}

export function loadSecretDiscoveries(): Ledger {
  const session: Ledger = Object.fromEntries(pending);
  try { return {...session, ...readStored()}; }
  catch { return session; }
}

export function pendingDiscoveryCount(): number { return pending.size; }

/** Re-read before writing so that trophies already stored by another tab keep their first discovery. */
export function retryPendingDiscoveries(): boolean {
  if (!pending.size) return true;
  try {
    const stored = readStored();
    const merged = {...Object.fromEntries(pending), ...stored};
    localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
    pending.clear();
    return true;
  } catch {
    return false;
  }
}

export function discoveryCount(
  discoveries?: Record<string, SecretGoalDiscovery>,
): number {
  return Object.keys(discoveries ?? loadSecretDiscoveries()).length;
}

export function isSecretDiscovered(
  id: SecretGoalId,
  discoveries?: Record<string, SecretGoalDiscovery>,
): boolean {
  return id in (discoveries ?? loadSecretDiscoveries());
}

/** Award the entire episode in session before attempting a single durable write. */
export function recordDiscoveries(entries: SecretGoalDiscovery[]): SecretGoalDiscovery[] {
  const ledger = loadSecretDiscoveries();
  const fresh: SecretGoalDiscovery[] = [];
  for (const entry of entries) {
    const id = entry.secretGoalId;
    if (!secretGoalById(id) || Object.hasOwn(ledger, id) || pending.has(id)) continue;
    pending.set(id, entry);
    fresh.push(entry);
  }
  retryPendingDiscoveries();
  return fresh;
}

export function recordDiscovery(entry: SecretGoalDiscovery): boolean {
  return recordDiscoveries([entry]).length === 1;
}

export function clearSecretDiscoveries(): void {
  pending.clear();
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

export function listDiscoveries(): SecretGoalDiscovery[] {
  return Object.values(loadSecretDiscoveries()).filter(entry => secretGoalById(entry.secretGoalId)).sort((a, b) =>
    a.discoveredAt.localeCompare(b.discoveredAt),
  );
}
