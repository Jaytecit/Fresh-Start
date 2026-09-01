# Capability ADR — Free (un-motorised) wheels

## Status

Accepted / Implemented

## Goal

Support wheels that roll from body motion and contact friction only — no brain/manual torque channels. Free wheels may appear in any skill area. Walk keeps foot goals free of free wheels except a dedicated **Roll** goal.

## Rapier design

- Same joint-ball collider path as motor wheels (`isWheel`, `wheelMass`, `wheelRadius`, wheel friction / angular damping).
- New optional `JointDef.wheelDrive`: `'motor' | 'free'`. Omit / `'motor'` = legacy motor wheel; `'free'` = passive.
- No new bodies, joints, collision groups, or force models.
- `applyMotorTorques` / `countWheelActuators` only consider motor wheels.
- Still fixed-dt + `resetForces` / `resetTorques` each physics step.
- Constants unchanged (`MOTOR_TORQUE_SCALE`, `WHEEL_*`); free wheels introduce no new magic numbers.

## Explicit non-goals

- Do **not** add axle constraints or separate rim bodies.
- Do **not** step physics with variable/render dt.
- Do **not** introduce unseeded randomness on the eval path.

## Product rules

- Library skill category **Wheeled** is inferred only from motor wheels.
- Walk goals other than `roll` deny designs that include free wheels.
- `roll` scores like wheeled forward distance (same scale as `motor`).
- Boxing / joust divisions forbid **motor** wheels; free wheels are allowed.

## Smoke gate

- `scripts/smoke-tasks.mts` — free-wheel cart under muscle push moves without wheel torque channels; Roll listed under walking; other walk goals deny free wheels.
- `scripts/smoke-skill-categories.mts` — free-only wheels stay `walk_jump`; motor wheels stay `wheeled`.

## Rollback

`featureFlags.freeWheels` — when off, treat `wheelDrive: 'free'` as unmarked (strip at edit/spawn awareness); builder free option hidden.
