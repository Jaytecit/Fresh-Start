import { creatureGraphError } from './importValidation';
import { isNetworkShape, isTaskId } from './jsonIO';
import { decodeWeights } from './weightEncoding';

export const LIBRARIES = {
  freshstart_assemblies_v1: 'Assemblies',
  freshstart_creature_packages_v1: 'Bodies',
  freshstart_saved_models_v1: 'Trained creatures and brains',
  freshstart_environment_packages_v2: 'Courses',
  freshstart_named_recipes_v1: 'Training recipes',
  freshstart_disco_setups_v1: 'Disco setups',
} as const;
export type LibraryKey = keyof typeof LIBRARIES;
type LibraryRead = { state: 'missing' | 'ready'; entries: unknown[] } |
  { state: 'unreadable' | 'unavailable'; message: string; raw?: string };

function usableRecord(key: LibraryKey, value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  if (key === 'freshstart_named_recipes_v1') {
    return item.kind === 'training_recipe' && typeof item.name === 'string' && !!item.knobs;
  }
  if (typeof item.id !== 'string') return false;
  switch (key) {
    case 'freshstart_assemblies_v1':
      return typeof item.name === 'string' && creatureGraphError(item.design) === null;
    case 'freshstart_creature_packages_v1':
      return typeof item.schemaVersion === 'number' && (item.schemaVersion !== 1 ||
        (typeof item.displayName === 'string' && creatureGraphError(item.design) === null));
    case 'freshstart_environment_packages_v2': {
      const env = item.environment as Record<string, unknown> | undefined;
      return typeof item.schemaVersion === 'number' && (item.schemaVersion !== 2 ||
        (typeof item.displayName === 'string' && typeof env?.name === 'string' && Array.isArray(env.obstacles)));
    }
    case 'freshstart_disco_setups_v1':
      return item.kind === 'disco_setup' && item.version === 1 && typeof item.name === 'string' && Array.isArray(item.slots);
    case 'freshstart_saved_models_v1': {
      if (typeof item.name !== 'string' || typeof item.designFingerprint !== 'string' ||
          !isTaskId(item.task) || !isNetworkShape(item.shape) ||
          typeof item.weightsB64 !== 'string' || !Number.isFinite(item.fitness)) return false;
      const weights = decodeWeights(item.weightsB64);
      return weights.length === item.shape.weightCount && weights.every(Number.isFinite) &&
        (!item.trainedDesign || !creatureGraphError(item.trainedDesign));
    }
  }
}

export function inspectLibrary(key: LibraryKey): LibraryRead {
  let raw: string | null;
  try { raw = localStorage.getItem(key); }
  catch { return { state: 'unavailable', message: `Browser storage for ${LIBRARIES[key]} is unavailable.` }; }
  if (raw === null) return { state: 'missing', entries: [] };
  try {
    const entries: unknown = JSON.parse(raw);
    if (Array.isArray(entries) && entries.every(item => usableRecord(key, item))) {
      return { state: 'ready', entries };
    }
  } catch { /* The original bytes are available for recovery. */ }
  return { state: 'unreadable', raw, message: `${LIBRARIES[key]} has unreadable or unfamiliar data. Open Library to download its original backup.` };
}

export function readLibrary<T>(key: LibraryKey, forUpdate = false): T[] {
  const snapshot = inspectLibrary(key);
  if ('entries' in snapshot) return snapshot.entries as T[];
  if (forUpdate) throw new Error(snapshot.message);
  return [];
}

export function writeLibrary<T>(key: LibraryKey, entries: T[]): void {
  const snapshot = inspectLibrary(key);
  if (!('entries' in snapshot)) throw new Error(snapshot.message);
  try { localStorage.setItem(key, JSON.stringify(entries)); }
  catch { throw new Error(`${LIBRARIES[key]} could not be saved in this browser. Export a file to keep your work.`); }
}

/** Reset only the exact unreadable bytes that the player chose to discard. */
export function resetUnreadableLibrary(key: LibraryKey, expected: string): void {
  const snapshot = inspectLibrary(key);
  if (snapshot.state !== 'unreadable' || snapshot.raw !== expected) {
    throw new Error('The saved library has changed. Check it again before resetting.');
  }
  localStorage.removeItem(key);
}
