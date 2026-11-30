import { BRAIN_HZ, EPISODE_SECONDS, PHASE_CLOCK_HZ, PHASE_CLOCK_HZ_MAX, type BrainHz } from './constants.js';
import type { GoalPriorities } from './goalPriorities';
import { ANTI_SCOOT, ANTI_SCOOT_MAX, FOOT_FRICTION, FOOT_FRICTION_MAX, WORLD_GRIP, WORLD_GRIP_MAX } from '../physics/constants.js';

/** Replays use the exact controller, physics and objective settings of their evaluated episode. */
export interface EvaluationSettings {
  brainHz: BrainHz;
  phaseClockHz: number;
  antiScoot: number;
  footGrip: number;
  worldGrip: number;
  episodeSeconds: number;
  priorities: GoalPriorities | null;
  stopAfterFall: boolean;
  /** Replay the first reward contract's in-air landing zones for historical files. */
  legacyLanding?: true;
}

/** Historical solo playback used 30 Hz, default grip and the unweighted task score. */
export function defaultEvaluation(phaseClockHz = PHASE_CLOCK_HZ): EvaluationSettings {
  return { brainHz: BRAIN_HZ, phaseClockHz, antiScoot: ANTI_SCOOT, footGrip: FOOT_FRICTION,
    worldGrip: WORLD_GRIP, episodeSeconds: EPISODE_SECONDS, priorities: null, stopAfterFall: false };
}

export function isEvaluationSettings(value: unknown): value is EvaluationSettings {
  if (!value || typeof value !== 'object') return false;
  const s = value as Partial<EvaluationSettings>;
  const inRange = (v: unknown, max: number) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max;
  return (s.brainHz === 30 || s.brainHz === 60) && inRange(s.phaseClockHz, PHASE_CLOCK_HZ_MAX) &&
    inRange(s.antiScoot, ANTI_SCOOT_MAX) && inRange(s.footGrip, FOOT_FRICTION_MAX) &&
    inRange(s.worldGrip, WORLD_GRIP_MAX) && typeof s.episodeSeconds === 'number' &&
    Number.isFinite(s.episodeSeconds) && s.episodeSeconds > 0 && typeof s.stopAfterFall === 'boolean' &&
    (s.legacyLanding === undefined || s.legacyLanding === true) &&
    (s.priorities === null || !!s.priorities && Object.keys({distance: 0, speed: 0, upright: 0, dontFall: 0})
      .every(key => inRange(s.priorities![key as keyof GoalPriorities], 1)));
}
