/** Validation at file boundaries, before cloning or constructing Rapier bodies. */
export function nonFiniteNumberPath(value: unknown): string | null {
  const pending: { value: unknown; path: string }[] = [{ value, path: '$' }];
  while (pending.length) {
    const entry = pending.pop()!;
    if (typeof entry.value === 'number' && !Number.isFinite(entry.value)) {
      return entry.path;
    }
    if (entry.value && typeof entry.value === 'object') {
      for (const [key, child] of Object.entries(entry.value)) {
        pending.push({ value: child, path: `${entry.path}.${key}` });
      }
    }
  }
  return null;
}

type RecordValue = Record<string, unknown>;
function isRecord(value: unknown): value is RecordValue {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function isId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** Allow empty drafts, passive and disconnected bodies; reject ambiguous graphs. */
export function creatureGraphError(value: unknown): string | null {
  if (!isRecord(value)) return 'missing design';
  const tables = new Map<string, Map<number, RecordValue>>();
  for (const kind of ['joints', 'bones', 'muscles']) {
    const items = value[kind];
    if (!Array.isArray(items)) return `missing ${kind}`;
    const table = new Map<number, RecordValue>();
    for (const item of items) {
      if (!isRecord(item) || !isId(item.id)) return `${kind}: invalid id`;
      if (table.has(item.id)) return `${kind}: duplicate id ${item.id}`;
      for (const field of ['mass', 'strength', 'motorStrength', 'aeroArea']) {
        const n = item[field];
        if (n !== undefined && (typeof n !== 'number' || !Number.isFinite(n) || n < 0)) {
          return `${kind} ${item.id}: invalid ${field}`;
        }
      }
      table.set(item.id, item);
    }
    tables.set(kind, table);
  }
  const joints = tables.get('joints')!;
  const bones = tables.get('bones')!;
  for (const j of joints.values()) {
    if (typeof j.x !== 'number' || !Number.isFinite(j.x) ||
        typeof j.y !== 'number' || !Number.isFinite(j.y)) return `joint ${j.id}: invalid position`;
  }
  for (const b of bones.values()) {
    if (!isId(b.startJointId) || !isId(b.endJointId) ||
        !joints.has(b.startJointId) || !joints.has(b.endJointId) ||
        b.startJointId === b.endJointId) return `bone ${b.id}: invalid endpoints`;
    if (b.slidesThroughJointIds !== undefined && !Array.isArray(b.slidesThroughJointIds)) {
      return `bone ${b.id}: invalid guide rings`;
    }
    const rings = [
      ...(Array.isArray(b.slidesThroughJointIds) ? b.slidesThroughJointIds : []),
      ...(b.slidesThroughJointId !== undefined ? [b.slidesThroughJointId] : []),
    ];
    for (const id of rings) {
      if (!isId(id) || !joints.has(id) || id === b.startJointId || id === b.endJointId) {
        return `bone ${b.id}: invalid guide-ring reference`;
      }
    }
  }
  for (const m of tables.get('muscles')!.values()) {
    if (!isId(m.startBoneId) || !isId(m.endBoneId) ||
        !bones.has(m.startBoneId) || !bones.has(m.endBoneId) ||
        m.startBoneId === m.endBoneId) return `muscle ${m.id}: invalid endpoints`;
  }
  return null;
}
