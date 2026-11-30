import { createEnvCamera, type Camera } from '../sim/Camera';
import { multiSelectionFootprint, type EnvSelectable } from './envSelectionOps';
import { terrainPolyline } from './terrainMath';
import { resolveSpawn, type EnvironmentDesign } from './types';

/** Fit authored geometry, spawn and ground with room to place the next object. */
export function frameCourse(env: EnvironmentDesign, width: number, height: number): Camera {
  const spawn = resolveSpawn(env);
  const objects: EnvSelectable[] = [
    {kind: 'spawn'}, ...env.obstacles.map(o => ({kind: 'obstacle' as const, id: o.id})),
    ...(env.markers ?? []).map(m => ({kind: 'marker' as const, id: m.id})),
    ...(env.regions ?? []).map(r => ({kind: 'region' as const, id: r.id})),
    ...(env.tower ? [{kind: 'tower' as const}] : []),
  ];
  const bounds = multiSelectionFootprint(env, objects);
  let left = Math.min(spawn.x - 3, (bounds?.cx ?? spawn.x) - (bounds?.hw ?? 0));
  let right = Math.max(spawn.x + 25, (bounds?.cx ?? spawn.x) + (bounds?.hw ?? 0));
  let bottom = Math.min(0, (bounds?.cy ?? spawn.y) - (bounds?.hh ?? 0));
  let top = Math.max(spawn.y + 8, (bounds?.cy ?? spawn.y) + (bounds?.hh ?? 0));
  if (env.terrain) for (const point of terrainPolyline(env.terrain)) {
    left = Math.min(left, point.x); right = Math.max(right, point.x);
    top = Math.max(top, point.y); bottom = Math.min(bottom, point.y);
  }
  const zoom = Math.max(0.01, Math.min(18, width * .84 / (right - left), height * .76 / (top - bottom)));
  return {...createEnvCamera(), zoom, x: (left + right) / 2, y: bottom + height * .36 / zoom};
}
