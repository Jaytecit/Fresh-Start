import type { CreatureDesign } from '../creature/types';
import { jointIsMotorWheel } from '../creature/types.js';
import { normalizeDriveGroup } from './driveGroups.js';
import type { ObsPackFamily, TaskId } from './types';
import { obsPackFamily } from './types.js';
import { LOCOMOTION_CHANNELS } from './locomotionChannels.js';
import {
  LEGACY_RAYCAST_OBS_COUNT,
  RAYCAST_OBS_COUNT,
} from './constants.js';

export const CONTROLLER_MANIFEST_VERSION = 1 as const;
export const CONTROLLER_SEMANTICS_VERSION = 2 as const;

export interface ControllerChannel {
  key: string;
  kind: 'observation' | 'action';
  componentKind: 'body' | 'task' | 'ray' | 'muscle' | 'muscle-group' | 'wheel' | 'padding';
  componentIds: number[];
  meaning: string;
  unit: string;
  range: readonly [number | null, number | null];
  normalization: string;
  sampleRate: 'brain-tick';
  frame?: 'body' | 'world' | 'task';
  actionMode?: 'force' | 'torque' | 'none';
}

export interface ControllerManifest {
  version: typeof CONTROLLER_MANIFEST_VERSION;
  semanticsVersion: 1 | typeof CONTROLLER_SEMANTICS_VERSION;
  family: ObsPackFamily;
  inputs: ControllerChannel[];
  outputs: ControllerChannel[];
  hash: string;
}

const LOCO_KEYS = [
  'body:mean-height', 'body:mean-vx', 'body:mean-vy', 'body:mean-angle',
  'body:mean-angular-velocity', 'body:height-spread', 'body:foot-contact',
  'body:foot-clearance', 'world:terrain-grade', 'body:head-height',
  'clock:phase-sin', 'clock:phase-cos',
] as const;

const FAMILY_EXTRA_KEYS: Record<Exclude<ObsPackFamily, 'loco'>, readonly string[]> = {
  boxing: [
    'boxing:opponent-dx', 'boxing:opponent-dy', 'boxing:opponent-dvx',
    'boxing:opponent-dvy', 'boxing:glove-0-target-dx', 'boxing:glove-0-target-dy',
    'boxing:glove-1-target-dx', 'boxing:glove-1-target-dy', 'boxing:score-delta',
    'boxing:time-remaining', 'boxing:range-quality', 'boxing:closing-speed',
  ],
  jousting: [
    'jousting:opponent-dx', 'jousting:opponent-dy', 'jousting:opponent-dvx',
    'jousting:opponent-dvy', 'jousting:aim-dx', 'jousting:aim-dy',
    'jousting:threat-dx', 'jousting:threat-dy', 'jousting:score-delta',
    'jousting:phase', 'jousting:time-remaining', 'jousting:opponent-upright',
    'jousting:range', 'jousting:closing-speed',
  ],
  dance: [
    'dance:bass', 'dance:low-mid', 'dance:high-mid', 'dance:treble',
    'dance:onset', 'dance:energy', 'dance:energy-lookahead-100ms',
    'dance:onset-lookahead-100ms', 'dance:energy-lookahead-200ms',
    'dance:onset-lookahead-200ms', 'dance:energy-lookahead-400ms',
    'dance:onset-lookahead-400ms',
  ],
};

function observationKeys(family: ObsPackFamily, inputCount: number, version: 1 | 2): string[] {
  const loco = version === 1 ? LOCO_KEYS : LOCOMOTION_CHANNELS.map(channel => channel[0]);
  if (family === 'loco') {
    const keys: string[] = [...loco];
    if (inputCount >= LEGACY_RAYCAST_OBS_COUNT) {
      for (let i = 0; i < 5; i++) keys.push(`ray:${i}:distance`);
    }
    if (inputCount >= RAYCAST_OBS_COUNT) {
      for (let i = 0; i < 5; i++) {
        keys.push(`ray:${i}:reward`, `ray:${i}:penalty`, `ray:${i}:landing`);
      }
    }
    return keys.slice(0, inputCount);
  }
  return [...loco, ...FAMILY_EXTRA_KEYS[family]].slice(0, inputCount);
}

function hashText(value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `fnv1a32:${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

function withHash(manifest: Omit<ControllerManifest, 'hash'>): ControllerManifest {
  const identity = {
    version: manifest.version,
    semanticsVersion: manifest.semanticsVersion,
    family: manifest.family,
    inputs: manifest.inputs.map((c) => c.key),
    outputs: manifest.outputs.map((c) => [c.key, c.componentIds]),
  };
  return { ...manifest, hash: hashText(JSON.stringify(identity)) };
}

function observationChannels(family: ObsPackFamily, inputCount: number, version: 1 | 2): ControllerChannel[] {
  return observationKeys(family, inputCount, version).map((key, index): ControllerChannel => {
    const channel = version === 2 ? LOCOMOTION_CHANNELS[index] : undefined;
    return {
    key,
    kind: 'observation',
    componentKind: key.startsWith('ray:') ? 'ray' : key.startsWith(`${family}:`) ? 'task' : 'body',
    componentIds: [],
    meaning: channel?.[1] ?? key,
    unit: channel?.[2] ?? 'normalized',
    range: channel ? [channel[3], channel[4]] : key.startsWith('ray:') ? [0, 1] : [-1, 1],
    normalization: channel?.[2] ?? 'controller-pack-v1',
    sampleRate: 'brain-tick',
    frame: key.startsWith('world:') ? 'world' : key.includes(':opponent-') ? 'task' : 'body',
    };
  });
}

export function compileControllerManifest(
  design: CreatureDesign,
  opts: { task: TaskId; inputCount: number; outputCount: number; includeWheels: boolean; semanticsVersion?: 1 | 2 },
): ControllerManifest {
  const family = obsPackFamily(opts.task);
  const version = opts.semanticsVersion ?? CONTROLLER_SEMANTICS_VERSION;
  const inputs = observationChannels(family, opts.inputCount, version);

  const outputs: ControllerChannel[] = [];
  const groups = new Map<number, number>();
  for (const muscle of design.muscles) {
    const group = normalizeDriveGroup(muscle.driveGroup);
    if (group !== undefined) {
      const existing = groups.get(group);
      if (existing !== undefined) {
        outputs[existing]!.componentIds.push(muscle.id);
        continue;
      }
    }
    const channel: ControllerChannel = {
      key: group === undefined ? `muscle:${muscle.id}:drive` : `muscle-group:${group}:drive`,
      kind: 'action',
      componentKind: group === undefined ? 'muscle' : 'muscle-group',
      componentIds: [muscle.id],
      meaning: 'muscle force command',
      unit: 'normalized force command',
      range: [-1, 1],
      normalization: 'simulation muscle drive',
      sampleRate: 'brain-tick',
      actionMode: 'force',
    };
    if (group !== undefined) groups.set(group, outputs.length);
    outputs.push(channel);
  }
  if (opts.includeWheels) {
    for (const joint of design.joints) {
      if (!jointIsMotorWheel(joint)) continue;
      outputs.push({
        key: `wheel:${joint.id}:torque`, kind: 'action', componentKind: 'wheel',
        componentIds: [joint.id], meaning: 'wheel torque command', unit: 'normalized torque command',
        range: [-1, 1], normalization: 'simulation wheel drive', sampleRate: 'brain-tick',
        actionMode: 'torque',
      });
    }
  }
  while (outputs.length < opts.outputCount) {
    outputs.push({
      key: `padding:${outputs.length}`, kind: 'action', componentKind: 'padding',
      componentIds: [], meaning: 'unused actuator padding', unit: 'none', range: [0, 0],
      normalization: 'constant zero', sampleRate: 'brain-tick', actionMode: 'none',
    });
  }
  for (const output of outputs) output.componentIds.sort((a, b) => a - b);
  return withHash({
    version: CONTROLLER_MANIFEST_VERSION,
    semanticsVersion: version,
    family,
    inputs: inputs.slice(0, opts.inputCount),
    outputs: outputs.slice(0, opts.outputCount),
  });
}

export function currentControllerManifest(manifest: ControllerManifest): ControllerManifest {
  if (manifest.semanticsVersion === CONTROLLER_SEMANTICS_VERSION) return manifest;
  return withHash({ ...manifest, semanticsVersion: CONTROLLER_SEMANTICS_VERSION,
    inputs: observationChannels(manifest.family, manifest.inputs.length, CONTROLLER_SEMANTICS_VERSION) });
}

export function isControllerManifest(value: unknown): value is ControllerManifest {
  if (!value || typeof value !== 'object') return false;
  const m = value as Partial<ControllerManifest>;
  if (m.version !== 1 || (m.semanticsVersion !== 1 && m.semanticsVersion !== 2) ||
      (m.family !== 'loco' && m.family !== 'boxing' && m.family !== 'jousting' && m.family !== 'dance') ||
      typeof m.hash !== 'string' ||
      !Array.isArray(m.inputs) || !Array.isArray(m.outputs)) return false;
  const valid = (c: unknown): c is ControllerChannel => !!c && typeof c === 'object' &&
    typeof (c as ControllerChannel).key === 'string' && Array.isArray((c as ControllerChannel).componentIds);
  if (!m.inputs.every(valid) || !m.outputs.every(valid)) return false;
  return withHash({ version: 1, semanticsVersion: m.semanticsVersion, family: m.family!, inputs: m.inputs, outputs: m.outputs }).hash === m.hash;
}

export interface ControllerTransferReport {
  preservedInputs: string[];
  addedInputs: string[];
  removedInputs: string[];
  preservedOutputs: string[];
  addedOutputs: string[];
  removedOutputs: string[];
  reboundOutputs: string[];
}

export function actuatorTransferPreview(source: ControllerManifest, target: ControllerManifest): string {
  const identity = (channel: ControllerChannel) => JSON.stringify([channel.key, channel.componentIds,
    channel.actionMode, channel.unit, channel.normalization]);
  const slots = new Map(source.outputs.map((channel, i) => [identity(channel), i]));
  let retained = 0, reordered = 0;
  for (const [index, channel] of target.outputs.entries()) {
    const sourceIndex = slots.get(identity(channel));
    if (sourceIndex === undefined) continue;
    retained++;
    if (sourceIndex !== index) reordered++;
  }
  return `${retained} actuator bindings kept, ${reordered} reordered, ${target.outputs.length - retained} new and ${source.outputs.length - retained} removed.`;
}

export function compareControllerManifests(from: ControllerManifest, to: ControllerManifest): ControllerTransferReport {
  const compare = (a: ControllerChannel[], b: ControllerChannel[]) => {
    const aKeys = new Set(a.map((c) => c.key));
    const bKeys = new Set(b.map((c) => c.key));
    return {
      preserved: b.filter((c) => aKeys.has(c.key)).map((c) => c.key),
      added: b.filter((c) => !aKeys.has(c.key)).map((c) => c.key),
      removed: a.filter((c) => !bKeys.has(c.key)).map((c) => c.key),
    };
  };
  const input = compare(from.inputs, to.inputs);
  const output = compare(from.outputs, to.outputs);
  const oldByKey = new Map(from.outputs.map((c) => [c.key, c.componentIds.join(',')]));
  return {
    preservedInputs: input.preserved, addedInputs: input.added, removedInputs: input.removed,
    preservedOutputs: output.preserved, addedOutputs: output.added, removedOutputs: output.removed,
    reboundOutputs: to.outputs.filter((c) => oldByKey.has(c.key) && oldByKey.get(c.key) !== c.componentIds.join(',')).map((c) => c.key),
  };
}
