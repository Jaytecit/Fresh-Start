/**
 * Goal ↔ body fit rules (morphology gates that are not skill-tab scene policy).
 */
import type { TaskId } from '../brain/types';
import {
  jointIsFreeWheel,
  type CreatureDesign,
} from '../creature/types';
import { isFeatureEnabled } from '../port/featureFlags';

/** Walk goals that forbid free (un-motorised) wheels. */
const WALK_GOALS_FORBID_FREE_WHEELS: ReadonlySet<TaskId> = new Set([
  'run',
  'speed',
  'sprint',
  'stay',
  'rough',
]);

export function designHasFreeWheels(design: CreatureDesign): boolean {
  if (!isFeatureEnabled('freeWheels')) return false;
  return design.joints.some((j) => jointIsFreeWheel(j));
}

/**
 * Null when the body may train/compete under this goal; otherwise a short reason.
 * Free wheels are allowed everywhere except classic Walk goals (use Roll).
 */
export function freeWheelDenialForGoal(
  design: CreatureDesign,
  task: TaskId,
): string | null {
  if (!designHasFreeWheels(design)) return null;
  if (!WALK_GOALS_FORBID_FREE_WHEELS.has(task)) return null;
  return 'Free wheels are not allowed on this Walk goal — switch to Roll, or clear free wheels.';
}
