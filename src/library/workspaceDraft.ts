import type { EliteBundle } from '../brain/adaptElite';
import type { CreatureDesign } from '../creature/types';
import type { EnvironmentDesign } from '../env/types';
import { GOAL_CATALOG, type GoalId } from '../goals/catalog';
import { SKILL_ORDER, type SkillId } from '../skills/skills';
import { importCreatureJson, importEnvironmentJson, isNetworkShape, isTaskId } from './jsonIO';
import { creatureGraphError } from './importValidation';
import { isEvaluationSettings } from '../brain/evaluationSettings';
import { decodeWeights, encodeWeights } from './weightEncoding';

export interface BodyDraft {
  design: CreatureDesign;
  brain: EliteBundle | null;
  brainLabel: string | null;
  bodyKey: string;
  goal: GoalId;
  skill: SkillId;
}
export interface CourseDraft {
  environment: EnvironmentDesign;
  activeId: string | null;
  sourceId: string | null;
}

const keys = { body: 'solemn.draft.body.v1', course: 'solemn.draft.course.v1', room: 'solemn.draft.room.v1' };
type DraftRoom = 'edit' | 'world' | 'train';
const blocked = new Set<string>();
const pending = new Map<string, string>();
const draftNames: Record<string, string> = { [keys.body]: 'body draft', [keys.course]: 'course draft' };

function read<T>(key: string, parse: (raw: string) => T): T | null {
  let raw: string | null;
  try { raw = localStorage.getItem(key); }
  catch { blocked.add(key); return null; }
  try {
    return raw === null ? null : parse(raw);
  } catch {
    blocked.add(key);
    return null;
  }
}

export function draftRecoveryIssues() {
  return [...pending.keys()].filter(key => key in draftNames).map(key => {
    const name = draftNames[key];
    try {
      const current = localStorage.getItem(key);
      const replace = blocked.has(key) && current !== null;
      return { key, name, current, replace,
        message: replace ? `The existing ${name} could not be opened. Download its original backup before replacing it with your current workspace.`
          : `The current ${name} is waiting to be saved.` };
    } catch {
      return { key, name, current: undefined, replace: false, message: `Browser storage for the ${name} is unavailable.` };
    }
  });
}

/** Replacing an unreadable draft is one atomic write and leaves the original intact on quota failure. */
export function retryDraftSave(key: string, expected: string | null): void {
  const working = pending.get(key);
  if (!draftNames[key] || working === undefined) throw new Error('The current draft has already been saved.');
  if (localStorage.getItem(key) !== expected) throw new Error('The draft changed. Check storage again before replacing it.');
  try { localStorage.setItem(key, working); }
  catch { throw new Error(`The ${draftNames[key]} could not be saved. Your backup is still available.`); }
  blocked.delete(key);
  pending.delete(key);
}

export function readWorkspaceDrafts() {
  const body = read(keys.body, raw => {
    const draft: BodyDraft = JSON.parse(raw, (_key, value) =>
      value && typeof value === 'object' && typeof value.float32 === 'string'
        ? decodeWeights(value.float32) : value);
    const checked = importCreatureJson(JSON.stringify({ kind: 'freshstart-creature', version: 1, design: draft.design }));
    if (!checked.ok || !SKILL_ORDER.includes(draft.skill) || !GOAL_CATALOG.some(g => g.id === draft.goal))
      throw new Error('Invalid body draft');
    const weightsFit = (weights: unknown, shape: unknown) => isNetworkShape(shape) &&
      weights instanceof Float32Array && weights.length === shape.weightCount && weights.every(Number.isFinite);
    const replay = draft.brain?.genome?.replay;
    if (draft.brain && (!weightsFit(draft.brain.genome?.weights, draft.brain.shape) ||
        (replay && (!weightsFit(replay.weights, replay.shape) || creatureGraphError(replay.design) ||
          !isTaskId(replay.task) || !isEvaluationSettings(replay.evaluation) ||
          !importEnvironmentJson(JSON.stringify({kind:'freshstart-environment',version:2,environment:replay.environment})).ok)))) {
      blocked.add(keys.body);
      return {...draft, design:checked.value, brain:null, brainLabel:null};
    }
    return {...draft, design: checked.value};
  });
  const course = read(keys.course, raw => {
    const draft: CourseDraft = JSON.parse(raw);
    const checked = importEnvironmentJson(JSON.stringify({kind: 'freshstart-environment', version: 2, environment: draft.environment}));
    if (!checked.ok) throw new Error('Invalid course draft');
    return {...draft, environment: checked.value};
  });
  const room = read<DraftRoom>(keys.room, raw => raw === 'world' || raw === 'train' ? raw : 'edit') ?? 'edit';
  return {body, course, room};
}

function write(key: string, data: string): void {
  if (blocked.has(key)) {
    pending.set(key, data);
    throw new Error('An existing draft could not be read. Open Library to download its original backup and retry saving.');
  }
  try { localStorage.setItem(key, data); pending.delete(key); }
  catch (error) { pending.set(key, data); throw error; }
}
export function writeBodyDraft(draft: BodyDraft) {
  write(keys.body, JSON.stringify(draft, (_key, value) =>
    value instanceof Float32Array ? {float32: encodeWeights(value)} : value));
}
export function writeCourseDraft(draft: CourseDraft) { write(keys.course, JSON.stringify(draft)); }
export function writeDraftRoom(room: DraftRoom) { write(keys.room, room); }
