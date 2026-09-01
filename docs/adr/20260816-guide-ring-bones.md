# Capability ADR — Guide-ring bones (linear bearings)

## Status

Accepted / Implemented

## Goal

Authors can build a **guide bone** whose midpoint is a ring (linear bearing). A second bone can pass through that ring (or **several colinear rings**), stay fixed at a right angle relative to each ring, and **translate** along its own axis until either of its end joints would reach a ring. Guide halves behave like normal hinged bones by default (end joints can move so either half elongates/shortens in span), or lock as **fixed struts** when the ring is marked fixed. Muscles may attach to either or both **hinge** halves.

## Rapier design

- Bodies / colliders / joints / materials involved:
  - **Guide draw** expands into: one new joint ball (`isGuideRing`) at the authored midpoint + two connectors (end→ring, ring→end).
  - **Hinge mode** (`guideRingMode` omit / `hinge`): two normal hinge capsules with revolutes — same materials/damping as ordinary joints/bones.
  - **Fixed mode** (`guideRingMode: 'fixed'`): halves spawn as G8 rigid struts (`JointData.fixed`, no capsule) so the guide is a solid bar with a midspan bearing.
  - **Sliding bone**: ordinary hinge capsule + end revolutes, plus one bearing stack **per** listed guide ring:
    - Helper **carriage** rigid body (no collider, tiny additional mass) spawned at the ring with **identity rotation**.
    - `JointData.fixed` welds carriage→bone (`carriage (0,0)/0` to bone `(0, along)/-boneAngle`) so the carriage tracks the capsule.
    - `JointData.prismatic` ring→carriage with anchors `(0,0)`/`(0,0)` and axis = unit bone direction (both bodies unrotated at spawn, so Rapier’s single local-axis API is valid).
  - Why the carriage: Rapier JS `prismatic(anchor1, anchor2, axis)` applies the same local axis to both bodies. Bone capsules are rotated (`local Y` = bone axis), so a direct ring→bone prismatic misaligned the free axis and the axle fell through the rings.
  - Limits: each prismatic free coordinate clamped so that ring stays between the sliding bone’s end anchors, inset by `GUIDE_RING_SLIDE_STOP_INSET`.
  - Multi-ring note: feasible when rings stay on one axis; the shared bone couples ring orientations. Non-colinear rings overconstrain and are an authoring error.
- Collision group bits: unchanged (`joints=0b0001`, `bones=0b0010`, `world=0b0100`). Limits enforce the stop; creature self-collision remains disabled.
- Forces / motors: none on the prismatic; muscles/aero remain on hinge bone bodies only (including hinge guide halves; not fixed halves).
- New keys in `src/physics/constants.ts`:
  - `GUIDE_RING_SLIDE_STOP_INSET` — shorten prismatic travel so end joints cannot pass the ring.

## Design model

- `JointDef.isGuideRing?: true` marks the ring joint (created at geometric midpoint when drawing a guide).
- `JointDef.guideRingMode?: 'hinge' | 'fixed'` (omit = hinge).
- `BoneDef.slidesThroughJointIds?: number[]` marks a hinge bone that receives a prismatic to each listed ring.
- Legacy `slidesThroughJointId?: number` is still read and normalized to the array form.
- Guide mode and solid struts are mutually exclusive on the draw tool; a bone cannot be `rigid` and sliding.
- Feature flag off: ignore `isGuideRing` / sliding fields (ordinary spawn).

## Explicit non-goals

- Do **not** step physics with variable/render dt.
- Do **not** introduce unseeded randomness on the eval path.
- No motorized prismatic drive (muscles on halves / other bones only).
- No re-centering the ring when end joints move in the editor (asymmetric halves are intentional).
- No change to default collision filters.
- No automatic enforcement that multiple rings stay colinear after authoring (solver will resist misalignment).

## Smoke gate

New script or assertions:

- File: `scripts/smoke-guide-ring.mts`
- npm script: `smoke:guide-ring` (included in `smoke:all`)
- Pass criteria: guide halves flex like hinges; fixed guide stays colinear; sliding bone translates through the ring; end joints do not pass the ring under shove; muscle on a hinge guide half spawns; bone through **two** rings keeps both on-axis; legacy singular id still spawns; missing ring throws; muscle on fixed half rejected; **horizontal axle through three supported fixed rings stays on-axis under gravity** (no fall-through)

## Rollback

How to disable (feature flag key in `src/port/featureFlags.ts`):
`guideRingBones = false` (authored rings spawn as ordinary joints; sliding fields ignored — hinge only).
