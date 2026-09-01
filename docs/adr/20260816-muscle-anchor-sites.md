# Capability ADR — Muscle attachment sites (quarter / half / three-quarter)

## Status

Accepted / Implemented

## Goal

Authors can attach muscles at snapped sites along a hinge bone (**1/4**, **center**, **3/4**) instead of only the bone center, so pulls can produce torque on the capsule.

## Rapier design

- Bodies / colliders / joints / materials involved: existing hinge bone capsules only (no new bodies).
- Collision group bits: unchanged.
- Forces / motors: `addForceAtPoint` on each bone at the world-space attachment point each fixed step (after `resetForces`); equal-opposite pair preserved. Point velocity used for damper.
- New keys in `src/physics/constants.ts`: none (sites are dimensionless fractions).

## Design model

- `MuscleDef.startAnchor?` / `endAnchor?` ∈ `{0.25, 0.5, 0.75}`; omit = `0.5` (legacy).
- Editor snaps cursor projection to nearest site when drawing muscles.

## Explicit non-goals

- Do **not** step physics with variable/render dt.
- Do **not** introduce unseeded randomness on the eval path.
- No continuous free anchors beyond the three sites.

## Smoke gate

- `scripts/smoke-firewall.mts` — third-law via `addForceAtPoint`.
- `scripts/smoke-guide-ring.mts` — off-center muscle rest length / spawn path.

## Rollback

Omit anchors in JSON (defaults to center). No feature flag — additive and backward compatible.
