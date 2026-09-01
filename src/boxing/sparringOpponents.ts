/**
 * Versioned Boxing sparring partners.
 * Level 1 is a random-weight dummy; Level 2 is the bundled Rocky Balbobot brain.
 */
import { BOXING_OBS_COUNT } from '../brain/boxingObs';
import { countDesignActuatorChannels } from '../brain/driveGroups';
import { cloneWeights, createRng, makeShape, randomWeights } from '../brain/network';
import type { NetworkShape } from '../brain/types';
import { BOXOBOT } from '../creature/boxoBot';
import { cloneDesign, type CreatureDesign } from '../creature/types';
import rockyBalbobotRaw from '../library/bundled/Rocky_Balbobot.json';
import { importModelJson } from '../library/jsonIO';
import type { BoxingDivisionId } from './divisions';
import { GROUNDED_FIGHTER } from './referenceFighters';

export type SparringOpponentId = 'dummy' | 'rocky-balbobot';

export interface SparringOpponentDef {
  id: SparringOpponentId;
  level: 1 | 2;
  /** Short name without the dummy body suffix. */
  shortLabel: string;
  description: string;
  divisions: readonly BoxingDivisionId[];
}

export const DEFAULT_SPARRING_OPPONENT_ID: SparringOpponentId = 'dummy';

export const SPARRING_OPPONENTS: readonly SparringOpponentDef[] = [
  {
    id: 'dummy',
    level: 1,
    shortLabel: 'Dummy',
    description:
      'Random-weight punching bag. Learn stance, range, and landing hits.',
    divisions: ['upright', 'grounded', 'open-frame'],
  },
  {
    id: 'rocky-balbobot',
    level: 2,
    shortLabel: 'Rocky Balbobot',
    description: 'Trained upright boxer that punches back (Hard).',
    divisions: ['upright', 'open-frame'],
  },
] as const;

const parsedRocky = importModelJson(JSON.stringify(rockyBalbobotRaw));
if (!parsedRocky.ok) {
  throw new Error(`Bundled Rocky Balbobot is invalid: ${parsedRocky.error}`);
}

export const ROCKY_BALBOBOT: CreatureDesign = cloneDesign(parsedRocky.value.design);
export const ROCKY_BALBOBOT_NAME = parsedRocky.value.name;
export const ROCKY_BALBOBOT_FITNESS = parsedRocky.value.fitness;
const ROCKY_BALBOBOT_SHAPE: NetworkShape = { ...parsedRocky.value.shape };
const ROCKY_BALBOBOT_WEIGHTS = parsedRocky.value.weights;

function boxingShapeFor(design: CreatureDesign): NetworkShape {
  const channels = countDesignActuatorChannels(design, true);
  return makeShape(Math.max(channels, 1), BOXING_OBS_COUNT);
}

export function dummySparringDesign(
  divisionId: BoxingDivisionId,
): CreatureDesign {
  if (divisionId === 'grounded') return cloneDesign(GROUNDED_FIGHTER);
  return cloneDesign(BOXOBOT);
}

export function sparringOpponentsForDivision(
  divisionId: BoxingDivisionId,
): readonly SparringOpponentDef[] {
  return SPARRING_OPPONENTS.filter((item) =>
    item.divisions.includes(divisionId),
  );
}

export function normalizeSparringOpponentId(
  divisionId: BoxingDivisionId,
  id: SparringOpponentId,
): SparringOpponentId {
  if (sparringOpponentsForDivision(divisionId).some((item) => item.id === id)) {
    return id;
  }
  return DEFAULT_SPARRING_OPPONENT_ID;
}

export function sparringOpponentLabel(
  id: SparringOpponentId,
  divisionId: BoxingDivisionId,
): string {
  if (id === 'rocky-balbobot') return ROCKY_BALBOBOT_NAME;
  const body = dummySparringDesign(divisionId);
  return `Dummy (${body.name})`;
}

export function sparringSelectValue(id: SparringOpponentId): string {
  return `sparring:${id}`;
}

export function parseSparringSelectValue(
  value: string,
): SparringOpponentId | null {
  if (value === 'sparring:dummy') return 'dummy';
  if (value === 'sparring:rocky-balbobot') return 'rocky-balbobot';
  return null;
}

export interface ResolvedSparringOpponent {
  id: SparringOpponentId;
  name: string;
  level: 1 | 2;
  trained: boolean;
  design: CreatureDesign;
  shape: NetworkShape;
  weights: Float32Array;
}

export function resolveSparringOpponent(
  divisionId: BoxingDivisionId,
  opponentId: SparringOpponentId = DEFAULT_SPARRING_OPPONENT_ID,
  seed = 1,
): ResolvedSparringOpponent {
  const id = normalizeSparringOpponentId(divisionId, opponentId);
  if (id === 'rocky-balbobot') {
    const design = cloneDesign(ROCKY_BALBOBOT);
    const expected = boxingShapeFor(design);
    if (
      expected.inputCount !== ROCKY_BALBOBOT_SHAPE.inputCount ||
      expected.hiddenCount !== ROCKY_BALBOBOT_SHAPE.hiddenCount ||
      expected.outputCount !== ROCKY_BALBOBOT_SHAPE.outputCount ||
      expected.weightCount !== ROCKY_BALBOBOT_SHAPE.weightCount ||
      ROCKY_BALBOBOT_WEIGHTS.length !== ROCKY_BALBOBOT_SHAPE.weightCount
    ) {
      throw new Error('Rocky Balbobot brain does not match its body');
    }
    return {
      id,
      name: ROCKY_BALBOBOT_NAME,
      level: 2,
      trained: true,
      design,
      shape: { ...ROCKY_BALBOBOT_SHAPE },
      weights: cloneWeights(ROCKY_BALBOBOT_WEIGHTS),
    };
  }

  const design = dummySparringDesign(divisionId);
  const shape = boxingShapeFor(design);
  return {
    id: 'dummy',
    name: sparringOpponentLabel('dummy', divisionId),
    level: 1,
    trained: false,
    design,
    shape,
    weights: randomWeights(shape, createRng(seed + 991)),
  };
}
