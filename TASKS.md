# Outstanding work

Porting from the old sandbox is finished. This is the only open-work list.

## November 30 audit

The [implementation and verification ledger](docs/audits/2026-11-30/IMPLEMENTATION.md) covers the 47 findings, the revised workspaces and the shipped Train and Build upgrades. The [public release checks](docs/audits/2026-11-30/IMPLEMENTATION.md#public-release) cover hosted sharing and the iPhone Simulator Safari playthrough. The [original audit](docs/audits/2026-11-30/README.md) retains the starting measurements and reproductions.

## Training

- Progressive limits: after a clear, auto-raise course difficulty (taller tower, wider gap, rougher terrain) for climb and rough-terrain goals.
- Optional extras: **Copy my demo** (seed a pack from a short manual/sine recording) and **Mix goals** (temporary reward blend on the active goal). Race-your-record and messy bodies already ship.
- Cross-skill leftovers: Boxing ↔ Joust suffix transfer, shrinking a combat brain back to Walk, auto recipes that name a Walk-then-Box path without running it as one evolve.



## World / bodies (optional deepen)

- Climb: beam / parkour variants beyond the static step course.
- Rigid struts: plate-style colliders (struts are edge-only fixed joints today).
- Guide rings: motorized prismatic drive; editor snap-to-perpendicular for through-bones; sim paint for the ring collar beyond the editor node glyph.

When a slice ships, delete it from this file. New Rapier body types, joints, materials, or force models still need an ADR (`docs/CAPABILITY_ADR_TEMPLATE.md`) and `npm run smoke:all`.