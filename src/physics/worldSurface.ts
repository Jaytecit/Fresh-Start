/**
 * Shared view of walkable static geometry for observations and scoring.
 * Physics owns the colliders, but brains also need obstacle-relative support
 * rather than assuming every contact happens at the terrain heightfield.
 */
import { sampleTerrainGrade, sampleTerrainHeight } from '../env/terrainMath.js';
import type { EnvTerrain } from '../env/types';
import { TERRAIN_GRADE_SCALE } from './constants.js';
import type { RAPIER } from './world';

export interface WorldSurfaceVisual {
  x: number;
  y: number;
  hx: number;
  hy: number;
  rot: number;
}

export interface WorldSurfaceContext {
  terrain?: EnvTerrain | null;
  surfaces?: readonly WorldSurfaceVisual[] | null;
  world?: RAPIER.World | null;
}

export interface SampledWorldSurface {
  height: number;
  /** dy/dx, scaled identically to the existing terrain-grade observation. */
  grade: number;
  visual: WorldSurfaceVisual | null;
}

function surfaceAtX(
  v: WorldSurfaceVisual,
  x: number,
  sampleY: number,
  aboveTolerance: number,
): { height: number; grade: number } | null {
  const c = Math.cos(v.rot);
  const s = Math.sin(v.rot);
  const local = [
    { x: -v.hx, y: -v.hy },
    { x: v.hx, y: -v.hy },
    { x: v.hx, y: v.hy },
    { x: -v.hx, y: v.hy },
  ];
  const corners = local.map((p) => ({
    x: v.x + p.x * c - p.y * s,
    y: v.y + p.x * s + p.y * c,
  }));
  let best: { height: number; grade: number } | null = null;
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i]!;
    const b = corners[(i + 1) % corners.length]!;
    const dx = b.x - a.x;
    if (Math.abs(dx) < 1e-8) continue;
    const u = (x - a.x) / dx;
    if (u < -1e-6 || u > 1 + 1e-6) continue;
    const height = a.y + (b.y - a.y) * u;
    if (height > sampleY + aboveTolerance) continue;
    if (!best || height > best.height) {
      best = { height, grade: (b.y - a.y) / dx };
    }
  }
  return best;
}

/** Highest walkable surface at x which is not materially above the sample. */
export function sampleWorldSurface(
  ctx: Pick<WorldSurfaceContext, 'terrain' | 'surfaces'> | null | undefined,
  x: number,
  sampleY = Infinity,
  aboveTolerance = 0.05,
): SampledWorldSurface {
  let height = sampleTerrainHeight(ctx?.terrain, x);
  let grade = sampleTerrainGrade(ctx?.terrain, x);
  let visual: WorldSurfaceVisual | null = null;
  for (const candidate of ctx?.surfaces ?? []) {
    const sampled = surfaceAtX(candidate, x, sampleY, aboveTolerance);
    if (sampled == null || sampled.height <= height) continue;
    height = sampled.height;
    grade = sampled.grade / TERRAIN_GRADE_SCALE;
    visual = candidate;
  }
  return { height, grade, visual };
}

function isWorldCollider(col: RAPIER.Collider): boolean {
  return ((col.collisionGroups() & 0xffff) & 0b0100) !== 0;
}

/** Actual Rapier contact with static world geometry (ground, terrain, objects). */
export function bodyTouchesWorld(
  world: RAPIER.World | null | undefined,
  body: RAPIER.RigidBody,
): boolean {
  if (!world) return false;
  let touching = false;
  for (let i = 0; i < body.numColliders() && !touching; i++) {
    const own = body.collider(i);
    world.contactPairsWith(own, (other) => {
      if (!isWorldCollider(other)) return;
      world.contactPair(own, other, (manifold) => {
        if (manifold.numContacts() > 0) touching = true;
      });
    });
  }
  return touching;
}
