# Solemn Sandbox

**A serious environment to carry out silly experiments.**

Build little creatures out of joints, bones, and muscles, drop them into a 2D world, and teach them to walk, jump, climb, fly, race courses, or dance. Designs are yours; brains improve by trying many variations and keeping what works.

Inspired by [Evolution by Keiwan](https://keiwando.com/evolution/).

## What you can do

| Area | What it’s for |
| --- | --- |
| **Build** | Draw joints, bones and muscles, decorate the body, or save a selected assembly in the inspector and insert it into another build. |
| **Library** | Browse **Bodies**, **Trained**, and **Public creations**. **Back to sandbox** returns to your last sandbox mode. |
| **Train** | Pick a goal and course, evolve a brain, play the winner, or compare it with zero drive on the same course and obstacle variations. **Save trained** keeps the winner locally. |
| **Course** | Author flat ground, hills, obstacles, launch pads, score regions, and course markers for practice. |
| **Change setup** | Choose the skill, goal, body, controller and training course. The canvas transport keeps the active tools within reach. **Inspector** opens the detailed controls. |
| **Disco** | When Skill is Disco, the Train tab becomes **Disco**. Load music, route bands to muscles, record / learn dances, run multi-dancer slots. |
| **Trophies** | Collect secret goals unlocked while experimenting. |
| **Combat** | Race, boxing, or joust. Pick corners (this workspace, library trained, or a house dummy) under the canvas. |

A new workspace opens in Build. **Try Pipit** opens the supplied walker in Train. For a direct entry, append `?view=tutorial` for the lightweight tutorial, `?experiment=pipit` for the walker demonstration, or `?workshop=pipit` to edit and train it.

**Tip:** Brace limbs with triangles. Long floppy chains tend to pancake under gravity.

## Quick start

```bat
Solemn.bat
```

Or:

```bash
npm install
npm run dev
```

Open **http://localhost:3001/**.

### Pipit walking experiment

Open **Watch Pipit walk the proving ground** in Tutorial. Press **Walk** to replay the trained two-legged walker, or choose **Zero drive** for a comparison. **Open Pipit in the sandbox** loads the body, brain and editable course into Train. The [bridge and curriculum guide](docs/WALKER.md) covers agent control, retraining and the measured limits of the gait.

### First session

See the short starter guide: [`docs/TUTORIAL.md`](./docs/TUTORIAL.md).

1. Open **Build** and draw joints, connect bones, then connect two bones with a muscle. This workspace's preset and bundled-body catalogs are intentionally empty; you can also import a saved body.
2. Use the strip above the canvas to pick a **Skill**, **Goal**, and **Environment**.
3. Switch to **Train**, press **Evolve**, then **Play best** when a run finishes.
4. **Save trained** from the Train dock; browse **Bodies** and **Trained** in **Library**.
5. After you have a trained elite, use **Share trained** to get a public link (optional: list it in **Public creations**). See [`SHARING.md`](./SHARING.md).

Editor shortcuts: place joints with the joint tool; drag bone/muscle between parts; select to move or multi-select; Undo / Clear body as needed. Name, Save body, and Import/Export live in the Build dock.

---

## For builders & contributors

### Creature model

- **Joints** — massy contact points (circles); can be marked as feet, heads, or wheels.
- **Bones** — hinged capsules between joints, or **rigid struts** for solid frames.
- **Muscles** — always-on springs toward rest length, plus active contract / expand along the bone-to-bone axis.
- **Control** — each actuator channel is `[-1, 1]` (sign = expand/contract, magnitude = strength). Manual, oscillate, or brain-driven.

Physics knobs live in [`src/physics/constants.ts`](src/physics/constants.ts). Simulation steps Rapier at a fixed timestep with force/torque resets each step.

### Learning

Training uses a fixed **MLP** brain and a **genetic algorithm** over weights (and optional body/structure morph genes). Goals and scoring live under `src/brain/` and `src/goals/`. Background: [`docs/BRAIN.md`](./docs/BRAIN.md).

### Physics & open work

Keep physics changes inside the Rapier contract: [`docs/PHYSICS_FIREWALL.md`](./docs/PHYSICS_FIREWALL.md). New Rapier capabilities need an ADR from [`docs/CAPABILITY_ADR_TEMPLATE.md`](./docs/CAPABILITY_ADR_TEMPLATE.md) (accepted ADRs: [`docs/adr/`](./docs/adr/)). Remaining product work lives in [`TASKS.md`](./TASKS.md).

### Smoke tests

After physics-adjacent changes, run:

```bash
npm run smoke:all
```

Suites cover the physics contract (fixed-dt, third-law muscles, determinism), feel (brace / hopper / collapse), evolve progress, tasks/envs, disco dance, training recipes, structure morph, editor selection, raycasts, rigid struts, cloth, sharing, boxing, and jousting.

### Stack

Vite + React + TypeScript + Rapier2D (`@dimforge/rapier2d-compat`).
