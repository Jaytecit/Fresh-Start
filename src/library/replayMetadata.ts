/** Versioned inputs needed to evaluate a trained controller reproducibly. */
export interface ReplayVersionSnapshot {
  environment: number;
  physics: number;
  reward: number;
}

export const CURRENT_REPLAY_VERSIONS: Readonly<ReplayVersionSnapshot> = Object.freeze({
  environment: 2,
  physics: 2,
  reward: 2,
});

export function isReplayVersionSnapshot(value: unknown): value is ReplayVersionSnapshot {
  if (!value || typeof value !== 'object') return false;
  const versions = value as Partial<ReplayVersionSnapshot>;
  return (
    Number.isSafeInteger(versions.environment) && versions.environment! > 0 &&
    Number.isSafeInteger(versions.physics) && versions.physics! > 0 &&
    Number.isSafeInteger(versions.reward) && versions.reward! > 0
  );
}

export function supportsReplayVersions(versions: ReplayVersionSnapshot): boolean {
  return (
    versions.environment === CURRENT_REPLAY_VERSIONS.environment &&
    (versions.physics === 1 || versions.physics === CURRENT_REPLAY_VERSIONS.physics) &&
    (versions.reward === 1 || versions.reward === CURRENT_REPLAY_VERSIONS.reward)
  );
}
