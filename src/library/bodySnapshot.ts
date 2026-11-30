import type { CreatureDesign } from '../creature/types';
import type { CreaturePackage } from './creaturePackages';

export interface TrainingBodySource {
  packageId: string;
  name: string;
  revision: number;
  snapshotId: string;
}

/** Includes every physical property and ordered part ID. Names and cosmetic artwork can change independently. */
export function bodySnapshotId(body: CreatureDesign): string {
  const {name: _name, appearance: _appearance, ...physical} = body;
  const json = JSON.stringify(physical, (_key,value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]])) : value);
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(json)) hash = BigInt.asUintN(64,(hash ^ BigInt(byte)) * 0x100000001b3n);
  return 'b1-' + hash.toString(16).padStart(16,'0');
}

export function trainingBodySource(pkg: CreaturePackage | undefined, body: CreatureDesign): TrainingBodySource | undefined {
  if (!pkg) return;
  const snapshotId = bodySnapshotId(body);
  if (bodySnapshotId(pkg.design) !== snapshotId) return;
  return {packageId:pkg.id, name:pkg.displayName, revision:pkg.revision, snapshotId};
}

export function isTrainingBodySource(input: unknown): input is TrainingBodySource {
  if (!input || typeof input !== 'object') return false;
  const ref = input as Partial<TrainingBodySource>;
  return typeof ref.packageId === 'string' && typeof ref.name === 'string' && Number.isSafeInteger(ref.revision) &&
    ref.revision! > 0 && typeof ref.snapshotId === 'string' && /^b1-[0-9a-f]{16}$/.test(ref.snapshotId);
}

export function describeTrainingBody(body: CreatureDesign, packages: CreaturePackage[], source?: TrainingBodySource) {
  const snapshotId=bodySnapshotId(body);
  const matches=packages.flatMap(pkg=>{
    const revisions=[...(Array.isArray(pkg.bodyRevisions) ? pkg.bodyRevisions : []),
      {name:pkg.displayName,revision:pkg.revision,snapshotId:bodySnapshotId(pkg.design)}];
    return revisions.filter(rev=>rev?.snapshotId===snapshotId && typeof rev.name==='string' && Number.isSafeInteger(rev.revision))
      .map(rev=>`${rev.name} r${rev.revision}`);
  });
  return {snapshotId, source:isTrainingBodySource(source) ? source : undefined, matches};
}
