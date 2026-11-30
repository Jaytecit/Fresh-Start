# Pipit walking experiment

With the dev server running, open [the replay](http://127.0.0.1:3001/?experiment=pipit) and press **Walk**. Choose a shorter lesson, pause, reset, or switch to zero drive. [Open the workspace](http://127.0.0.1:3001/?workshop=pipit) to edit Pipit in Build, change the course in Course, or continue from its brain using **Keep training**. The replay also offers a standard trained-model JSON download.

## What the walker learned

Pipit has a triangular chassis and two articulated legs. Four muscles control its hips and knees. The sandbox MLP learns a drive for each muscle from clock phase, foot contact, angular velocity and local terrain grade. Training starts with a stationary controller. A seeded evolutionary search varies the rhythm and feedback weights using the same Rapier simulation as the browser.

Every lesson starts at the original starting line and adds the next section. Advancing requires the ordered course gates, forward lifts from both feet and an upright crossing with both feet beyond the target. A sustained inversion ends the attempt. The search replays earlier lessons before promoting a new controller.

| Lesson | Required crossing | Time with final brain | Rear / front foot lifts |
| --- | --- | ---: | ---: |
| Find a stride | Flat approach to 5 m | 1.73 s | 2 / 1 |
| Step over the curb | 0.24 m raised lip, then cross 12 m | 5.58 s | 5 / 3 |
| Climb and descend | 6 m incline, then cross 23 m | 8.85 s | 9 / 5 |
| Finish the steps | Ascending steps, then cross 33 m | 12.47 s | 15 / 8 |

The native Sprint clock recorded **10.97 s** when the first body part reached the finish after three checkpoints. The final row measures the stricter two-foot crossing. With zero drive the body settled 0.32 m forward in 17 s with zero lifts and zero checkpoints. Moving every obstacle horizontally by −0.50, −0.25, +0.25 or +0.50 m produced **0/4** full-course completions. The demonstrated gait is specific to this layout.

## Train and verify

Run from the repository root after installing its dependencies.

```sh
npm run walker:train
npm run walker:verify
```

Training uses seed 49 and up to 120 generations per lesson. It logs each stage's incoming and promoted performance, then writes `.data/pipit-trained.json` after the final native Sprint replay. `--seed`, `--generations` and `--out` can be passed after `--`. In Windows PowerShell, use `npm.cmd run walker:train -- --seed 49` to forward named arguments. A budget-exhausted run exits with the name of the unfinished lesson. Verification loads the shipped model by default. To check a new model, run `npm run walker:verify -- .data/pipit-trained.json`. The report includes the passive baseline, all four lessons and the four shifted layouts.

The body and obstacle geometry are in `scripts/walker/workshop.mts`, the gait evaluation is in `scripts/walker/trials.mts`, and the editable model with the full course and lesson definitions is in `public/experiments/pipit.json`.

## Agent bridge

`npm run --silent bridge` starts a local JSON-lines session on standard input and output. Send one JSON object per line and read one response. A successful reply has `ok: true` and a `result`. Invalid commands return an error and leave the session open. End input to free the world.

```jsonl
{"op":"reset"}
{"op":"step","ticks":760}
{"op":"reset","lesson":"curb"}
{"op":"step","ticks":30,"actions":[0.5,-0.5,0,0]}
{"op":"observe"}
{"op":"scene"}
{"op":"evolve","population":8,"generations":2,"seconds":5,"seed":49}
```

- **reset** loads the shipped model by default. Supply a native trained-model object as `model`, or a creature design/export as `body`. Override the course with a v2 environment export in `environment`, the solo goal with `task`, or select an authored stage by its `lesson` ID. The response identifies the actuators in action order.
- **step** runs 1–3600 fixed 1/60 s ticks. Supplying an action for each channel switches to manual drive and holds those values across steps. Resetting the model restores its trained controller.
- **observe** returns joint poses and velocities, sensor readings, distance and gate progress. **scene** includes the native render snapshot and course geometry.
- **evolve** runs the sandbox's native genetic algorithm in a separate world, seeded with the loaded brain when present. It returns a complete model in `result.model`. Send that object to **reset** to replay it or write it to a file for **Import trained**.

For scripts that need the full engine API, import `openSandbox` from `src/sim/openSandbox.ts`. It accepts the body, environment, task and optional brain, and returns the same `Simulation` class the application uses. Call its native methods for cohort training, head-to-head matches and other modes. Free `sim.world` when done. The JSON-lines commands cover solo locomotion. The browser workspace exposes the editors, library and other interactive modes.
