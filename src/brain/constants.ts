/** Brain tick rate (Keiwan ≈ 30 Hz). Physics stays at FIXED_DT (60 Hz). */
export const BRAIN_HZ = 30;
export const BOXING_OBS_PACK_VERSION = 3;
export const JOUST_OBS_PACK_VERSION = 2;
/** Optional faster control rate — one brain eval per physics step. */
export const BRAIN_HZ_FAST = 60;
export type BrainHz = typeof BRAIN_HZ | typeof BRAIN_HZ_FAST;
export const BRAIN_DT = 1 / BRAIN_HZ;

/**
 * Observation vector length (contact/terrain pack + phase clock).
 * 0–5: body stats · 6 foot contact · 7 foot clearance · 8 terrain grade (G3)
 * · 9 head height · 10–11 sin/cos phase clock (rhythmic prior for flapping/gait)
 */
export const OBS_COUNT = 12;
/** Default open-loop phase frequency for obs[10]/11] (Hz). Train slider may override. */
export const PHASE_CLOCK_HZ = 2.5;
/** 0 = clock off (obs 10–11 stay 0). Max stays well below Nyquist at BRAIN_HZ. */
export const PHASE_CLOCK_HZ_MIN = 0;
export const PHASE_CLOCK_HZ_MAX = 8;

/** Clamp Train rhythm (phase clock) into the slider range; invalid → default. */
export function clampPhaseClockHz(hz: number | null | undefined): number {
  if (hz == null || !Number.isFinite(hz)) return PHASE_CLOCK_HZ;
  const stepped = Math.round(hz * 10) / 10;
  return Math.min(PHASE_CLOCK_HZ_MAX, Math.max(PHASE_CLOCK_HZ_MIN, stepped));
}

/** Dock / HUD label for the phase-clock slider. */
export function formatPhaseClockHz(hz: number): string {
  const v = clampPhaseClockHz(hz);
  if (v <= 0) return 'off';
  return `${v.toFixed(1)} Hz`;
}

/**
 * Optional raycast whiskers appended after OBS_COUNT when enabled.
 * Angles from +X toward +Y (up): forward, forward-up, forward-down, steep-down, down.
 */
export const RAYCAST_RAY_COUNT = 5;
/** Older saved brains contain only the five physical-distance whiskers. */
export const LEGACY_RAYCAST_OBS_COUNT = OBS_COUNT + RAYCAST_RAY_COUNT;
/** Reward, penalty, and landing presence for each physical ray. */
export const RAYCAST_ZONE_KIND_COUNT = 3;
export const RAYCAST_ZONE_OBS_COUNT =
  RAYCAST_RAY_COUNT * RAYCAST_ZONE_KIND_COUNT;
export const RAYCAST_OBS_COUNT =
  LEGACY_RAYCAST_OBS_COUNT + RAYCAST_ZONE_OBS_COUNT;
/** Max cast length (m). Hit distance is normalized by this (miss → 1). */
export const RAYCAST_MAX_DIST = 8;
/** Lift ray origin above mean joint Y so down-rays clear foot colliders. */
export const RAYCAST_ORIGIN_Y_BIAS = 0.35;
/** Ray directions as radians from +X (CCW, +Y up). */
export const RAYCAST_ANGLES_RAD = [
  0,
  Math.PI / 6,
  -Math.PI / 6,
  -Math.PI / 3,
  -Math.PI / 2,
] as const;

/** True for both current semantic-ray brains and legacy physical-only brains. */
export function isRaycastObservationCount(inputCount: number): boolean {
  return (
    inputCount === RAYCAST_OBS_COUNT ||
    inputCount === LEGACY_RAYCAST_OBS_COUNT
  );
}

/**
 * Divisors to keep inputs roughly O(1).
 * height / HEIGHT_SCALE, vel / VEL_SCALE, angVel / ANG_VEL_SCALE, rotation already /π.
 */
export const HEIGHT_SCALE = 3;
export const VEL_SCALE = 8;
export const ANG_VEL_SCALE = 10;
/** Joints with Y below this count as near-ground contacts. */
export const GROUND_CONTACT_Y = 0.45;
/** Foot clearance scale for obs[7]. */
export const FOOT_CLEARANCE_SCALE = 2;

/** Hidden width = clamp(2 * max(in, out), HIDDEN_MIN, HIDDEN_MAX). */
export const HIDDEN_MIN = 8;
export const HIDDEN_MAX = 32;

export const WEIGHT_INIT_SIGMA = 0.5;

/** GA defaults (headless smoke). */
export const POPULATION_SIZE = 40;
export const EPISODE_SECONDS = 20;
/** Sentinel — no wall-clock episode timeout (ends via fall-stop / user Stop). */
export const EPISODE_SECONDS_INFINITE = Number.POSITIVE_INFINITY;
/** Try-length slider bounds (simulated seconds). */
export const EPISODE_SECONDS_MIN = 5;
export const EPISODE_SECONDS_MAX = 300;

/** Clamp try length into the UI slider range (∞ / invalid → max). */
export function clampEpisodeSeconds(seconds: number): number {
  if (!Number.isFinite(seconds)) return EPISODE_SECONDS_MAX;
  return Math.min(
    EPISODE_SECONDS_MAX,
    Math.max(EPISODE_SECONDS_MIN, Math.round(seconds)),
  );
}

/** Format try-length for buttons / HUD. */
export function formatEpisodeSeconds(seconds: number): string {
  if (!Number.isFinite(seconds)) return '∞';
  return `${seconds}s`;
}
export const ELITE_COUNT = 2;
export const TOURNAMENT_SIZE = 3;
export const MUTATION_SIGMA = 0.15;
export const MUTATION_RESET_RATE = 0.05;
export const MAX_GENERATIONS = 100;

/**
 * Live UI evolve (Keiwan-style): watch a batch in real time.
 * Defaults mirror Evolution’s small simultaneous cohort.
 */
export const LIVE_POPULATION_SIZE = 12;
export const LIVE_BATCH_SIZE = 12;
export const LIVE_MAX_GENERATIONS = 100;
/** Non-focused creatures in the batch (Keiwan “hidden” opacity). */
export const GHOST_OPACITY = 0.28;

/** Run-task fall penalty: joint Y below threshold for this many seconds. */
export const FALL_Y_THRESHOLD = 0.12;
export const FALL_TIME_LIMIT = 1.5;
export const FALL_PENALTY = 2;

/**
 * C2.9 score regions.
 * Penalty/bonus `rate` = fitness / second while overlapping.
 * Hazard/reward `rate` = flat fitness delta on first touch.
 * Landing `rate` = heavy touch-once after min airborne time.
 */
export const SCORE_REGION_DEFAULT_PENALTY_RATE = 2;
export const SCORE_REGION_DEFAULT_HAZARD_RATE = 5;
export const SCORE_REGION_DEFAULT_REWARD_RATE = 3;
export const SCORE_REGION_DEFAULT_BONUS_RATE = 0.5;
export const SCORE_REGION_DEFAULT_LANDING_RATE = 12;
export const SCORE_REGION_MIN_RATE = 0;
export const SCORE_REGION_MAX_RATE = 200;
/** Default full size for newly placed regions (world units). */
export const SCORE_REGION_DEFAULT_W = 15;
export const SCORE_REGION_DEFAULT_H = 10;
/** Default landing zone size (wider target). */
export const SCORE_REGION_DEFAULT_LANDING_W = 25;
export const SCORE_REGION_DEFAULT_LANDING_H = 12.5;
/** Seconds of airtime required before a landing zone can credit. */
export const LANDING_MIN_AIR_TIME = 0.25;
/** Extra weight on landing rewards for specialist flight goals. */
export const FLIGHT_LANDING_REWARD_MULT = 1.75;

/**
 * C2.10 course markers (score-only trigger volumes).
 * Default size is a tall thin gate.
 */
export const COURSE_MARKER_DEFAULT_W = 3;
export const COURSE_MARKER_DEFAULT_H = 15;
/**
 * Flat finish bonus when an env has both start and finish and the creature
 * completes the course (any goal). Sprint also adds a time-scale bonus.
 */
export const SPRINT_FINISH_BONUS = 8;
/** Sprint-only: bonus scale / finishTimeSeconds (faster → higher). */
export const SPRINT_FINISH_TIME_SCALE = 40;
/** Fitness per ordered checkpoint on any start+finish course. */
export const SPRINT_CHECKPOINT_BONUS = 1.5;
/** Sprint: fitness per meter of peak forward progress (not end pose). */
export const SPRINT_DIST_SCALE = 0.15;
/**
 * After a fall, keep at least this fraction of travel+checkpoint credit so a
 * mid-episode climb is not wiped by post-fall thrash / tumble.
 */
export const SPRINT_FALL_PROGRESS_FLOOR = 0.5;
/** Priority tilt: meters of travel that saturate the distance slider. */
export const GOAL_PRIORITY_DISTANCE_SCALE = 40;
/** Priority tilt: peak horizontal speed (m/s) that saturates the speed slider. */
export const GOAL_PRIORITY_SPEED_SCALE = 4;
/** Speed task: peak COM speed scale (m/s → fitness). */
export const SPEED_PEAK_SCALE = 4;
/** Speed task: travel contribution. */
export const SPEED_DIST_SCALE = 12;
/** Stay-tall: fitness per second of supported upright posture. */
export const STAY_UPRIGHT_SCALE = 0.35;
/** Hang-time task: air-time weight. */
export const HANG_TIME_SCALE = 0.55;
/** Long-jump: horizontal distance scale. */
export const LONG_JUMP_DIST_SCALE = 6;

/**
 * Foot-lift legitimacy (anti-scoot):
 * - Count plant→clear only when the foot advanced ≥ MIN_STEP_PROGRESS in X.
 * - quality = clamp(footLifts / max(MIN_FOOT_LIFTS, Δx / DISTANCE_PER_LIFT), 0, 1)
 */
export const PLANT_Y = 0.42;
export const LIFT_Y = 0.65;
/** Floor on required lifts so short episodes still need a few steps. */
export const MIN_FOOT_LIFTS = 3;
/** Credited meters of run distance per required foot lift (continuous anti-scoot). */
export const DISTANCE_PER_LIFT = 2;
/** Min forward plant-X advance for a plant→clear to count as a step. */
export const MIN_STEP_PROGRESS = 0.2;

/**
 * Upright posture (marked head): quality = clamp(headY / designedHeadY, 0, 1).
 * Inactive when no head is marked or designedHeadY is below this floor.
 */
export const MIN_DESIGNED_HEAD_Y = 0.5;
/** Floor so a brief crouch/dip does not zero the whole episode. */
export const UPRIGHT_QUALITY_FLOOR = 0.2;

/** Task scoring scales — not physics tunables. */
export const JUMP_HEIGHT_SCALE = 2.5;
export const CLIMB_HEIGHT_SCALE = 3.5;
export const MOTOR_DIST_SCALE = 1;
export const FLIGHT_HEIGHT_SCALE = 4;
/** Mean airborne height divisor — sustains altitude, not one peak flap. */
export const FLIGHT_MEAN_HEIGHT_SCALE = 2.5;
export const FLIGHT_AIR_SCALE = 4;
/** Specialist flight distance / impact scales. */
export const FLIGHT_WING_DIST_SCALE = 10;
export const FLIGHT_GLIDER_DIST_SCALE = 8;
export const FLIGHT_PARA_IMPACT_SCALE = 12;
/** Below this min-joint Y, descending |vy| counts toward hard-landing penalty. */
export const FLIGHT_SOFT_LAND_Y = 1.8;
/** Aero-area at which specialist morphology match reaches 1.0. */
export const FLIGHT_AERO_AREA_FULL = 1.5;
/** Floor morphology scale when the matching aero type is absent. */
export const FLIGHT_AERO_MATCH_FLOOR = 0.25;
/** Rough terrain: forward distance divisor (run-like × lift quality). */
export const ROUGH_DIST_SCALE = 1;

/** Clear-the-bar: height that counts as a clear (meters). */
export const CLEAR_BAR_HEIGHT = 2;
/** Bonus when peak height reaches the bar. */
export const CLEAR_BAR_CLEAR_BONUS = 1.25;
/** Hop series: credit per foot-lift (bounce proxy). */
export const HOP_LIFT_SCALE = 0.35;
/** Hop series: air-time weight. */
export const HOP_AIR_SCALE = 0.2;
/** Soft-cap peak height — taller one-offs are lightly penalized. */
export const HOP_PEAK_SOFT_CAP = 2.5;
export const HOP_PEAK_PENALTY = 0.15;
/** Flight Height goal weights. */
export const FLIGHT_HEIGHT_GOAL_PEAK = 0.55;
export const FLIGHT_HEIGHT_GOAL_MEAN = 0.35;
export const FLIGHT_HEIGHT_GOAL_AIR = 0.1;
/** Flight Distance goal weights. */
export const FLIGHT_DIST_GOAL_TRAVEL = 0.55;
export const FLIGHT_DIST_GOAL_MEAN = 0.25;
export const FLIGHT_DIST_GOAL_AIR = 0.2;
export const FLIGHT_DIST_TRAVEL_SCALE = 10;
/** Motor ramp jump: air + height mix on top of wheeled distance. */
export const MOTOR_RAMP_AIR_SCALE = 0.45;
export const MOTOR_RAMP_HEIGHT_SCALE = 0.3;
/**
 * Motor gap: credit distance past the landing-slab start.
 * `spawnMotorGapCourse` approach ends at x=24, gap 24–36, landing starts at 36.
 */
export const MOTOR_GAP_PAST_X = 36;
export const MOTOR_GAP_DIST_SCALE = 1.2;
